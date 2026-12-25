/**
 * What each MCP request asked and how it was answered, for the metrics (metrics.ts): the JSON-RPC method, the tool, the
 * client's own name from its initialize, the names of the arguments, the place understood, the outcome, the time, the
 * subrequests and the cache. Read from the body, which the endpoint parses once here and hands to the transport, and
 * from the answers the transport sends. The values of the arguments are not kept, except the place: as the gazetteer
 * understood it, or the text asked when it did not understand it, since those are what the resolver is improved from.
 */
import type { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import type { JSONRPCMessage } from "@modelcontextprotocol/server";
import { stopwatch, type Hit, type Recorder } from "./metrics.js";
import { communeAt, resolvePlace, wholeIsland } from "./places/resolve.js";

/** One JSON-RPC message of a request. */
export interface Asked {
  id?: string | number;
  method: string;
  tool?: string;
  /** The names of the arguments, sorted. */
  args?: string;
  lieu?: string;
  /** A postal address was given (annuaire_services_publics, the collège of an address): its value is never kept. */
  adresse?: boolean;
  client?: string;
  clientVersion?: string;
  protocol?: string;
}

// The keys of the 2026-07-28 envelope (CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY of the SDK).
const CLIENT_INFO = "io.modelcontextprotocol/clientInfo";
const PROTOCOL = "io.modelcontextprotocol/protocolVersion";
const short = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
const record = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The messages of a parsed request body (one message or a batch); what is not a JSON-RPC message is left out. */
export function asked(body: unknown): Asked[] {
  const out: Asked[] = [];
  for (const m of Array.isArray(body) ? body : [body]) {
    const { id, method, params } = record(m);
    if (typeof method !== "string") continue;
    const a: Asked = { method: method.slice(0, 64) };
    if (typeof id === "string" || typeof id === "number") a.id = id;
    const p = record(params);
    if (method === "tools/call") {
      a.tool = short(p.name, 64);
      const args = record(p.arguments);
      a.args = Object.keys(args).filter((k) => /^[\w-]{1,30}$/.test(k)).sort().join(",").slice(0, 120);
      if (typeof args.lieu === "string" && args.lieu.trim()) a.lieu = args.lieu;
      if (typeof args.adresse === "string" && args.adresse.trim()) a.adresse = true;
    } else if (method === "initialize") {
      const info = record(p.clientInfo);
      a.client = short(info.name, 60);
      a.clientVersion = short(info.version, 30);
      a.protocol = short(p.protocolVersion, 20);
    }
    // 2026-07-28: no initialize, each request says its client and version in its `_meta` envelope.
    const meta = record(p._meta);
    if (meta[CLIENT_INFO] || meta[PROTOCOL]) {
      const info = record(meta[CLIENT_INFO]);
      a.client = short(info.name, 60);
      a.clientVersion = short(info.version, 30);
      a.protocol = short(meta[PROTOCOL], 20);
    }
    out.push(a);
  }
  return out;
}

// Coordinates, even outside the island, are never kept as written: they could be someone's home.
const COORDINATES = /^\s*-?\d{1,3}(?:[.,]\d+)?\s*[,; ]\s*-?\d{1,3}/;

// Nor a postal address: a number followed by a kind of street (« 12 rue des Lilas », « 4 bis chemin Bœuf Mort »,
// « 7, lot. Les Hibiscus ») is kept as « adresse ».
const ADDRESS = /(?:^|[^\p{L}\d])\d{1,4}\s*(?:bis|ter|[a-d])?\s*,?\s*(?:rue|ruelle|chemin|ch|all[ée]e|impasse|imp|avenue|av|boulevard|bd|route|rte|lot|lotissement|villa|r[ée]sidence|r[ée]s|cit[ée]|place|square|quai|sentier|voie|passage|lieu[- ]dit|hameau)(?![\p{L}])/iu;

/** The place asked, as the gazetteer understands it: its name and commune, or the text asked if it does not. */
export function understood(lieu: string): Pick<Hit, "detail" | "place" | "commune"> {
  // « La Réunion » alone: the whole island, which the tools take as no place given (server.ts), never a place not
  // understood: a tool failing then is an « erreur », not a « lieu inconnu » (24/11/2026).
  if (wholeIsland(lieu)) return { detail: "toute l'île", place: "île" };
  const r = resolvePlace(lieu);
  if (r?.correspondance === "coordonnees") return { detail: "coordonnées", place: "coordonnées", commune: communeAt(r.lieu.lon, r.lieu.lat) };
  if (r) return { detail: r.lieu.nom, place: "résolu", commune: r.lieu.commune };
  if (COORDINATES.test(lieu)) return { detail: "coordonnées hors de l'île", place: "inconnu" };
  if (ADDRESS.test(lieu)) return { detail: "adresse", place: "inconnu" };
  return { detail: lieu.trim().slice(0, 60), place: "inconnu" };
}

/**
 * The place of a call that gave a postal address: its commune alone, as the gazetteer understands the place, and
 * « adresse »; never the address, nor the place as written (it may hold the address too).
 */
export function withAddress(lieu: string | undefined): Pick<Hit, "detail" | "place" | "commune"> {
  const commune = lieu ? understood(lieu).commune : undefined;
  return { detail: commune ?? "", place: "adresse", commune };
}

type Measures = ReturnType<ReturnType<typeof stopwatch>>;

interface Answer extends Measures {
  outcome: string;
  message?: string;
  size?: number;
  /** The tool refused its arguments (its schema, before it ran): `message` says why. */
  refus?: true;
}

/**
 * What the SDK answers to arguments its schema refuses, as a tool's error: « Input validation error: Invalid arguments
 * for tool annuaire_services_publics: quoi: Invalid input: expected string, received undefined ». Its words name the
 * arguments and our schema's bounds, never the values given (zod 4).
 */
const REFUS = /^(?:MCP error -32602: )?Input validation error: Invalid arguments for tool [\w-]+: /;

/** What the answer to a request says: its outcome, and the length of a tool's text. */
export function answer(message: JSONRPCMessage): Omit<Answer, keyof Measures> | undefined {
  if ("error" in message) return { outcome: `rpc ${message.error.code}`, message: message.error.message.slice(0, 160) };
  if (!("result" in message)) return undefined;
  const result = message.result as { isError?: boolean; content?: { text?: unknown }[] };
  const size = Array.isArray(result.content) ? result.content.reduce((n, c) => n + (typeof c?.text === "string" ? c.text.length : 0), 0) : undefined;
  // Arguments refused: why, kept (28/11/2026: annuaire_services_publics called with « type » instead of « quoi »,
  // recorded « erreur » in 0 ms with nothing to tell it). A tool's own error answer is never kept.
  const first = result.isError && Array.isArray(result.content) ? result.content[0]?.text : undefined;
  if (typeof first === "string" && REFUS.test(first)) return { outcome: "erreur", message: first.replace(REFUS, "").slice(0, 160), size, refus: true };
  return { outcome: result.isError ? "erreur" : "ok", size };
}

/**
 * Follows one request to the MCP endpoint: `read` its parsed body, `attach` the transport once the server is connected,
 * then `done` with the HTTP status records one hit per message (or one for the request, when it has none).
 */
export function watch(request: Request, record: Recorder) {
  const measure = stopwatch();
  const header = request.headers.get("mcp-protocol-version")?.slice(0, 20) || undefined;
  const answers = new Map<string | number, Answer>();
  // The calls that found nothing, and those whose place their source does not know, as the server tells them (vide.ts).
  const empty = new Set<string | number>();
  const unknown = new Set<string | number>();
  let messages: Asked[] = [];
  let failure: string | undefined;
  return {
    read(body: unknown) {
      messages = asked(body);
    },
    attach(transport: WebStandardStreamableHTTPServerTransport) {
      const send = transport.send.bind(transport);
      transport.send = (message, options) => {
        const a = "id" in message ? answer(message) : undefined;
        if (a) answers.set((message as { id: string | number }).id, { ...a, ...measure() });
        return send(message, options);
      };
      // The transport says why it refuses a request (bad protocol version, not JSON…) here, before answering 4xx.
      const onerror = transport.onerror;
      transport.onerror = (err) => {
        failure = err.message.slice(0, 160);
        onerror?.(err);
      };
    },
    /** The SDK's handler (2026-07-28) says why it refused a request, as the transport does. */
    failed(err: Error) {
      failure ??= err.message.slice(0, 160);
    },
    /** The answer of the SDK's handler (2026-07-28), or a refusal of the transport, a JSON body: read from a copy, the response left whole. */
    async answered(response: Response) {
      if (!response.headers.get("content-type")?.includes("application/json")) return;
      const body: unknown = await response.clone().json().catch(() => undefined);
      for (const message of Array.isArray(body) ? body : [body]) {
        if (!message || typeof message !== "object" || !("id" in message)) continue;
        const a = answer(message as JSONRPCMessage);
        if (a) answers.set((message as { id: string | number }).id, { ...a, ...measure() });
        // A refusal's message as the client reads it, rather than the error thrown before it (the SDK 2's transport
        // tells JSON.parse's own words, « Expected property name… », where the answer says « Parse error: Invalid JSON »).
        if (a?.message && response.status >= 400) failure = a.message;
      }
    },
    /** The server's word that the call `id` found nothing: recorded « vide » rather than « ok ». */
    vide(id: string | number) {
      empty.add(id);
    },
    /** The server's word that the place of call `id` does not exist for its source: « lieu inconnu » rather than « erreur ». */
    inconnu(id: string | number) {
      unknown.add(id);
    },
    /** `copie`: answered from the app's copy (appli.ts), the transport never ran. */
    done(status: number, message?: string, copie = false) {
      const refused = status >= 400;
      const error = refused ? (message ?? failure) : undefined;
      if (!messages.length) {
        record({ kind: "rpc", name: request.method, ok: !refused, protocol: header, outcome: refused ? `http ${status}` : "ok", message: error, ...measure() });
        return;
      }
      for (const m of messages) {
        if (m.method === "notifications/initialized") continue; // follows every initialize: nothing to learn
        const a = m.id !== undefined ? answers.get(m.id) : undefined;
        const place = m.adresse ? withAddress(m.lieu) : m.lieu ? understood(m.lieu) : {};
        let outcome = a?.outcome ?? (refused ? `http ${status}` : "ok");
        if (outcome === "erreur" && (place.place === "inconnu" || (m.id !== undefined && unknown.has(m.id)))) outcome = "lieu inconnu";
        // In the Worker's log too, where Analytics Engine is not read (Loki): the tool and why, never a value.
        if (a?.refus) console.log(`arguments refusés : ${m.tool ?? m.method} : ${a.message}`);
        if (outcome === "ok" && m.id !== undefined && empty.has(m.id)) outcome = "vide";
        const { ms, subrequests, cacheHits, cacheLoads } = a ?? measure();
        record({
          kind: m.method === "tools/call" ? "mcp" : "rpc",
          name: m.tool ?? m.method,
          ...place,
          // An answer without anything found is still an answer, not an error (double1).
          ok: outcome === "ok" || outcome === "vide",
          method: m.method,
          client: m.client,
          clientVersion: m.clientVersion,
          protocol: m.protocol ?? header,
          outcome,
          message: a?.message ?? error,
          args: m.args,
          ms,
          subrequests,
          cacheHits,
          cacheLoads,
          size: a?.size,
          copie: copie || undefined,
        });
      }
    },
  };
}
