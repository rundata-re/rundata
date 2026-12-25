import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { counted } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { audience, category, device, feedReader, FROM_SITE, HEBERGEURS, ILE, language, META_ASN, origin, PAGES_BUS, point, teamVisit, visitor, type Hit } from "../src/metrics.js";
import { TRIP_PATH } from "../src/tools/transports.js";
import { STOP_PATH } from "../src/web/domains.js";
import { answer, asked, understood, withAddress } from "../src/usage.js";
import { lieuIntrouvable, rienTrouve, withVide } from "../src/vide.js";
import { fichiers } from "./contexte.js";

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://rundata.re/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

async function hitsOf(request: Request): Promise<{ hits: Hit[]; response: Response }> {
  const hits: Hit[] = [];
  const response = await handle(request, new Cache(), () => {}, (h) => hits.push(h));
  return { hits, response };
}

describe("MCP messages, as recorded", () => {
  it("reads the method, the tool, the argument names and the client of each message", () => {
    expect(asked({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "claude-ai", version: "0.1.0" }, capabilities: {} } }))
      .toEqual([{ id: 1, method: "initialize", client: "claude-ai", clientVersion: "0.1.0", protocol: "2025-06-18" }]);
    expect(asked([
      { jsonrpc: "2.0", id: "a", method: "tools/call", params: { name: "prevision_meteo", arguments: { quand: "demain", lieu: "Cilaos" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 3, method: "tools/list" },
    ])).toEqual([
      { id: "a", method: "tools/call", tool: "prevision_meteo", args: "lieu,quand", lieu: "Cilaos" },
      { method: "notifications/initialized" },
      { id: 3, method: "tools/list" },
    ]);
  });

  it("keeps out what is not a JSON-RPC message, and strange argument names", () => {
    expect(asked(null)).toEqual([]);
    expect(asked({ hello: 1 })).toEqual([]);
    expect(asked([1, "x", { method: 2 }])).toEqual([]);
    expect(asked({ id: 1, method: "tools/call", params: { name: "x", arguments: { "a b": 1, ok: 2 } } })[0].args).toBe("ok");
    expect(asked({ id: 1, method: "initialize", params: { clientInfo: "?" } })[0]).toEqual({ id: 1, method: "initialize", client: undefined, clientVersion: undefined, protocol: undefined });
  });

  it("keeps the place understood, and the text only when it was not", () => {
    expect(understood("plage de l'Hermitage")).toEqual({ detail: "Plage de l'Ermitage-les-Bains", place: "résolu", commune: "Saint-Paul" });
    expect(understood("  Zzyzx Qwrt  ")).toEqual({ detail: "Zzyzx Qwrt", place: "inconnu" });
    expect(understood("x".repeat(100)).detail).toHaveLength(60);
    expect(understood("-21.05, 55.22")).toEqual({ detail: "coordonnées", place: "coordonnées", commune: "Saint-Paul" });
    expect(understood("48.8566, 2.3522")).toEqual({ detail: "coordonnées hors de l'île", place: "inconnu" });
  });

  it("keeps a postal address it does not understand as « adresse », never as written", () => {
    for (const lieu of ["12 rue des Zzyzx", "4 bis chemin Qwrt Zzyzx", "7, lot. Les Zzyzx", "Zzyzx, 15 allée des Qwrt", "103 Rés. Zzyzx", "2 impasse Qwrt", "21 av. Zzyzx", "8 lieu-dit Qwrt"]) {
      expect(understood(lieu)).toEqual({ detail: "adresse", place: "inconnu" });
    }
    // A place without a house number is not an address, and stays as asked, to learn to understand it.
    for (const lieu of ["Zzyzx Qwrt", "rue Zzyzx", "Zzyzx 2", "Qwrt 974 Zzyzx", "Zzyzx des 3 Qwrt"]) {
      expect(understood(lieu)).toEqual({ detail: lieu, place: "inconnu" });
    }
  });

  it("reads the outcome of an answer", () => {
    expect(answer({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "abc" }] } })).toEqual({ outcome: "ok", size: 3 });
    expect(answer({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: "introuvable" }] } })).toEqual({ outcome: "erreur", size: 11 });
    expect(answer({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Tool x not found" } })).toEqual({ outcome: "rpc -32602", message: "Tool x not found" });
  });
});

describe("MCP endpoint, as recorded", () => {
  it("records initialize with the client's name, and tools/list, but not notifications/initialized", async () => {
    const init = await hitsOf(post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "claude-ai", version: "0.1.0" }, capabilities: {} } }));
    expect(init.response.status).toBe(200);
    expect((await init.response.json()).result.capabilities.tools).toEqual({ listChanged: false });
    expect(init.hits).toMatchObject([{ kind: "rpc", name: "initialize", method: "initialize", client: "claude-ai", clientVersion: "0.1.0", protocol: "2025-06-18", outcome: "ok", ok: true }]);
    const list = await hitsOf(post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "mcp-protocol-version": "2025-06-18" }));
    expect(list.hits).toMatchObject([{ kind: "rpc", name: "tools/list", protocol: "2025-06-18", outcome: "ok" }]);
    const note = await hitsOf(post({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(note.response.status).toBe(202);
    expect(note.hits).toEqual([]);
  });

  it("records a tool call with its outcome, its size, and a place it did not understand", async () => {
    const { hits } = await hitsOf(post({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "temperature_mer", arguments: { lieu: "Zzyzx Qwrt" } } }));
    expect(hits).toMatchObject([{ kind: "mcp", name: "temperature_mer", method: "tools/call", detail: "Zzyzx Qwrt", place: "inconnu", outcome: "lieu inconnu", ok: false, args: "lieu" }]);
    expect(hits[0].size).toBeGreaterThan(0);
    const unknown = await hitsOf(post({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "nimporte", arguments: {} } }));
    expect(unknown.hits[0]).toMatchObject({ kind: "mcp", name: "nimporte", ok: false });
    expect(unknown.hits[0].outcome).toMatch(/^(rpc -32602|erreur)$/);
  });

  it("records why a tool refused its arguments, in its point and in the log, never a value given", async () => {
    // 28/11/2026: annuaire_services_publics called with « type » instead of « quoi », « erreur » in 0 ms and nothing else.
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { hits } = await hitsOf(post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "annuaire_services_publics", arguments: { lieu: "Saint-Paul", type: "piscine" } } }));
      expect(hits).toMatchObject([{ kind: "mcp", name: "annuaire_services_publics", outcome: "erreur", ok: false, args: "lieu,type", message: "quoi: Invalid input: expected string, received undefined" }]);
      const big = await hitsOf(post({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "historique_meteo", arguments: { lieu: "Saint-Denis", jours: 98765 } } }));
      expect(big.hits[0]).toMatchObject({ outcome: "erreur", message: "jours: Too big: expected number to be <=3650" });
      const logged = log.mock.calls.map((c) => String(c[0]));
      expect(logged).toContain("arguments refusés : annuaire_services_publics : quoi: Invalid input: expected string, received undefined");
      expect(JSON.stringify([hits, big.hits, logged])).not.toMatch(/piscine|98765/);
    } finally {
      log.mockRestore();
    }
    // A tool's own error answer is still never kept.
    expect(answer({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: "Input validation, à refaire" }] } })).toEqual({ outcome: "erreur", size: 27 });
  });

  it("never keeps nor logs a postal address given to a tool: the commune alone, and « adresse »", async () => {
    // The collège of the address is looked up, in the commune's file, as the Worker does.
    fichiers({ json: async <T>(path: string) => JSON.parse(readFileSync(`public${path}`, "utf8")) as T });
    const adresse = "41 avenue de la Commune de Paris";
    const call = (id: number, lieu: string) => post({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "annuaire_services_publics", arguments: { quoi: "collège", lieu, adresse } } });
    const logs = ["log", "info", "warn", "error", "debug"].map((k) => vi.spyOn(console, k as "log"));
    try {
      expect(asked({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "annuaire_services_publics", arguments: { quoi: "collège", lieu: "Le Port", adresse } } })).toEqual([
        { method: "tools/call", id: 1, tool: "annuaire_services_publics", args: "adresse,lieu,quoi", lieu: "Le Port", adresse: true },
      ]);
      expect(withAddress("Le Port")).toEqual({ detail: "Le Port", place: "adresse", commune: "Le Port" });
      // The address typed in the place too: neither is kept.
      expect(withAddress(`${adresse}, Le Port`).detail).not.toContain("Commune de Paris");
      expect(withAddress("Zzyzx Qwrt")).toEqual({ detail: "", place: "adresse", commune: undefined });
      for (const [id, lieu] of [[2, "Le Port"], [3, `${adresse} Le Port`]] as const) {
        const { hits } = await hitsOf(call(id, lieu));
        expect(hits).toHaveLength(1);
        expect(hits[0]).toMatchObject({ kind: "mcp", name: "annuaire_services_publics", place: "adresse", args: "adresse,lieu,quoi", outcome: "ok" });
        // What Analytics Engine receives (metrics.ts), and every line logged. Measured numbers (duration, size) are
        // blanked: a request that took 41 ms is not the house number.
        const written = JSON.stringify([hits, point(hits[0], { who: "assistant", country: "RE", from: "", audience: "assistant", language: "" })], (_k, v: unknown) => (typeof v === "number" ? 0 : v));
        for (const part of ["41", "Commune de Paris", "avenue"]) expect(written).not.toContain(part);
      }
      const logged = JSON.stringify(logs.flatMap((l) => l.mock.calls));
      expect(logged).not.toContain("Commune de Paris");
    } finally {
      for (const l of logs) l.mockRestore();
      fichiers();
    }
  });

  it("records why a request was refused, with its protocol header", async () => {
    // A version before 2026-07-28 that the server does not know (the probes send 1999-01-01): the 2025 path's refusal.
    const { hits, response } = await hitsOf(post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "mcp-protocol-version": "1999-01-01" }));
    expect(response.status).toBe(400);
    expect(hits).toMatchObject([{ kind: "rpc", name: "tools/list", protocol: "1999-01-01", outcome: "http 400", ok: false }]);
    expect(hits[0].message).toContain("Unsupported protocol version: 1999-01-01");
    // A later one is the per-request envelope's era: the SDK asks for the envelope, -32602 (26/11/2026).
    const later = await hitsOf(post({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "mcp-protocol-version": "2099-01-01" }));
    expect(later.response.status).toBe(400);
    expect(later.hits).toMatchObject([{ kind: "rpc", name: "tools/list", protocol: "2099-01-01", outcome: "rpc -32602", ok: false }]);
    expect(later.hits[0].message).toContain("missing the required per-request envelope");
    const garbage = await hitsOf(post("{not json"));
    expect(garbage.response.status).toBe(400);
    expect(garbage.hits).toMatchObject([{ kind: "rpc", name: "POST", outcome: "http 400", message: "Parse error: Invalid JSON" }]);
  });

  it("records « vide » a call that found nothing, still answered without error", async () => {
    const store = new MemoryStore();
    void store.put("annuaire:974:observatoire", { value: [], fetchedAt: Date.now() });
    const call = (id: number, quoi: string) => post({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "annuaire_services_publics", arguments: { quoi } } });
    const hits: Hit[] = [];
    await handle(call(4, "observatoire"), new Cache(store), () => {}, (h) => hits.push(h));
    expect(hits).toMatchObject([{ kind: "mcp", name: "annuaire_services_publics", outcome: "vide", ok: true }]);
    // The server's word is joined to the call by its id; it is not a hit of its own.
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBeUndefined();
  });

  it("records « lieu inconnu » an address the address base does not know, not « erreur »", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { headers: { "content-type": "application/json" } }));
    try {
      const { hits } = await hitsOf(post({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "fiche_terrain", arguments: { adresse: "Zzyzx Qwrt Vblm" } } }));
      expect(hits).toMatchObject([{ kind: "mcp", name: "fiche_terrain", place: "adresse", outcome: "lieu inconnu", ok: false }]);
      expect(hits).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("answers GET with 405 at once, and records it", async () => {
    const { hits, response } = await hitsOf(new Request("https://rundata.re/mcp", { headers: { accept: "text/event-stream" } }));
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST, OPTIONS");
    expect(hits).toMatchObject([{ kind: "rpc", name: "GET", outcome: "http 405", message: "Method not allowed." }]);
  });

  it("counts the subrequests of a call within a counted invocation", async () => {
    const hits: Hit[] = [];
    await counted(50, () => handle(post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "sources_donnees", arguments: {} } }), new Cache(), () => {}, (h) => hits.push(h)));
    expect(hits[0]).toMatchObject({ subrequests: 0, cacheHits: 0, cacheLoads: 0 });
    expect(hits[0].ms).toBeGreaterThanOrEqual(0);
    // A tool that reads its source: each request it sends, counted.
    let sent = 0;
    vi.stubGlobal("fetch", async () => {
      sent++;
      return new Response("", { status: 503 });
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await counted(50, () => handle(post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "qualite_air", arguments: {} } }), new Cache(), () => {}, (h) => hits.push(h)));
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
    expect(sent).toBeGreaterThan(0);
    expect(hits[1].subrequests).toBe(sent);
  });
});

describe("Questions left without an answer", () => {
  it("counts the mark of the tool called only, never one of a tool it gathers", async () => {
    const gathering = await withVide("resume_du_jour", async () => {
      rienTrouve("evenements");
      lieuIntrouvable("fiche_terrain");
      return 1;
    });
    expect(gathering).toEqual({ value: 1, vide: false, inconnu: false });
    expect((await withVide("fiche_terrain", async () => lieuIntrouvable("fiche_terrain"))).inconnu).toBe(true);
    expect((await withVide("evenements", async () => rienTrouve("evenements"))).vide).toBe(true);
    // A page built from the same code: nothing to mark, nothing thrown.
    expect(() => rienTrouve("evenements")).not.toThrow();
  });
});

describe("Page views and the data point", () => {
  it("writes where a page view came from: the campaign's channel, a page of the site, another site", () => {
    const page = new URL("https://rundata.re/meteo");
    expect(origin("https://www.google.com/", page)).toBe("www.google.com");
    // From a page of the site: the visit's next page, never its way in.
    expect(origin("https://rundata.re/", page)).toBe(FROM_SITE);
    expect(FROM_SITE).toBe("interne");
    expect(origin(null, page)).toBe("");
    expect(origin("pas une adresse", page)).toBe("");
    // The channel of a shared link wins over the referer, cleaned of what is not a word.
    expect(origin("https://m.facebook.com/", new URL("https://rundata.re/?ref=fbg-radar974"))).toBe("ref:fbg-radar974");
    expect(origin("https://rundata.re/", new URL("https://rundata.re/?ref=fb%3Cx%3E"))).toBe("ref:fbx");
  });

  it("tells a person from a script dressed as a browser", () => {
    const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36";
    expect(audience(new Headers({ "user-agent": chrome, "accept-language": "fr-FR,fr;q=0.9", "sec-fetch-mode": "navigate" }))).toBe("humain");
    expect(audience(new Headers({ "user-agent": chrome }))).toBe("robot probable");
    expect(audience(new Headers({ "user-agent": "Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0" }))).toBe("assistant");
    expect(audience(new Headers({ "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }))).toBe("robot");
    expect(language("fr-RE,fr;q=0.9,en;q=0.8")).toBe("fr");
    expect(language(null)).toBe("");
    expect(category("/")).toBe("accueil");
    expect(category("/meteo/cilaos")).toBe("meteo/*");
    expect(category("/vigilance/")).toBe("vigilance");
  });

  it("counts a browser on the bus pages crawlers read as a probable robot: every trip, and a stop from outside the island", () => {
    // As in November 2026: a current Chrome with every header a person's sends, a referer from the site included.
    const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    const h = new Headers({ "user-agent": chrome, "accept-language": "zh-CN,zh;q=0.9", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin", "sec-ch-ua": '"Chromium";v="154"', referer: "https://rundata.re/bus/arret/saint-paul/raphias" });
    const trip = `${TRIP_PATH}/karouest/1524/461641`;
    const stop = `${STOP_PATH}/saint-paul/raphias`;
    expect(audience(h, 4134, { path: trip, country: "CN" })).toBe("robot probable");
    expect(audience(h, undefined, { path: trip, country: ILE })).toBe("robot probable");
    expect(audience(h, 4134, { path: stop, country: "CN" })).toBe("robot probable");
    expect(audience(h, undefined, { path: stop, country: "US" })).toBe("robot probable");
    // A person of the island on a stop's page, and anyone on any other page, is still a person.
    expect(audience(h, undefined, { path: stop, country: ILE })).toBe("humain");
    expect(audience(h, 4134, { path: "/bus", country: "CN" })).toBe("humain");
    expect(audience(h, 4134, { path: "/sentiers/cilaos", country: "CN" })).toBe("humain");
    // Without the page (a signal, the stop's kept feed): as before.
    expect(audience(h, 4134)).toBe("humain");
    // The paths are the site's own.
    expect([PAGES_BUS.trajet, PAGES_BUS.arret]).toEqual([`${TRIP_PATH}/`, `${STOP_PATH}/`]);
  });

  it("counts Perplexity's crawler as a robot, and its fetch for a person as an assistant", () => {
    const bot = "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)";
    const user = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)";
    expect([visitor(bot), audience(new Headers({ "user-agent": bot }))]).toEqual(["Perplexity robot", "robot"]);
    expect([visitor(user), audience(new Headers({ "user-agent": user }))]).toEqual(["Perplexity", "assistant"]);
  });

  it("counts Meta checking a shared link as a robot: a browser from Meta's network, not a person", () => {
    // As on 28/10/2026, in the same seconds as facebookexternalhit: Chrome's User-Agent, English, from facebook.com.
    const desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.8976.12 Safari/537.36";
    const android = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
    const browser = { "accept-language": "en-US,en;q=0.9", "sec-fetch-mode": "navigate", "sec-ch-ua-mobile": "?1", referer: "https://www.facebook.com/" };
    for (const ua of [desktop, android]) {
      const h = new Headers({ "user-agent": ua, ...browser });
      expect([visitor(ua, META_ASN), audience(h, META_ASN), device(h, META_ASN)]).toEqual(["Meta", "robot", ""]);
      // The same browser from another network (Cloudflare's, or none known): a person.
      expect([visitor(ua, 13335), audience(h, 13335)]).toEqual(["navigateur", "humain"]);
      expect([visitor(ua), audience(h), device(h)]).toEqual(["navigateur", "humain", "mobile"]);
    }
    // Its crawler is Meta's whatever the network, and a declared robot keeps its name.
    expect(visitor("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)")).toBe("Meta");
    expect(visitor("Mozilla/5.0 (compatible; Googlebot/2.1)", META_ASN)).toBe("Google");
    // The team stays the team.
    expect(audience(new Headers({ "user-agent": `${android} rundata-interne`, ...browser }), META_ASN)).toBe("interne");
  });

  it("counts a browser from a cloud network as a probable robot, in any country", () => {
    // As on 30/10/2026 after the 11:30 Facebook post: Meta's checker, Chrome on Windows 10, from AS16509.
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
    const h = new Headers({ "user-agent": ua, "accept-language": "en-US,en;q=0.9", "sec-fetch-mode": "navigate", referer: "https://www.facebook.com/" });
    expect(HEBERGEURS).toEqual([16509, 14618, 45102, 150436, 212238, 55286, 24940, 31898, 43515, 396982, 8075, 55990, 136907, 45090, 132203, 62874, 18779]);
    expect([visitor(ua, 16509), audience(h, 16509)]).toEqual(["navigateur", "robot probable"]);
    expect([visitor(ua, 14618), audience(h, 14618)]).toEqual(["navigateur", "robot probable"]);
    // Amazon's cloud outside the United States too, as the visit from France of 28/10 (a VPN or a hosted browser).
    const fr = new Headers({ "user-agent": ua, "accept-language": "fr-FR,fr;q=0.9", "sec-fetch-mode": "navigate", referer: "https://www.weezevent.com/" });
    expect(audience(fr, 16509)).toBe("robot probable");
    // As on 04/11/2026: Chrome from Alibaba's cloud in Singapore, in English, without a referer.
    const sg = new Headers({ "user-agent": ua, "accept-language": "en-US,en;q=0.9", "sec-fetch-mode": "navigate" });
    expect([visitor(ua, 45102), audience(sg, 45102)]).toEqual(["navigateur", "robot probable"]);
    // A home network stays a person (AS37002, Réunicable), and so does a browser whose network is unknown.
    expect(audience(h, 37002)).toBe("humain");
    expect(audience(fr)).toBe("humain");
    // The team and Meta's network keep their answer.
    expect(audience(new Headers({ "user-agent": `${ua} rundata-interne` }), 16509)).toBe("interne");
    expect(audience(h, META_ASN)).toBe("robot");
  });

  it("writes the team's visits « interne »: its scripts, its marked phones and the address that marks them", () => {
    const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const human = { "accept-language": "fr-FR", "sec-fetch-mode": "navigate" };
    const page = new URL("https://rundata.re/meteo");
    // A capture script dressed as an iPhone, with the team's word added.
    expect(visitor(`${phone} rundata-interne`)).toBe("interne");
    expect(audience(new Headers({ "user-agent": `${phone} rundata-interne`, ...human }))).toBe("interne");
    expect(teamVisit(new Headers({ "user-agent": `${phone} rundata-interne` }), page)).toBe(true);
    // The user's phone: its service worker's header, or the address that marks it.
    expect(teamVisit(new Headers({ "user-agent": phone, "rundata-equipe": "1", ...human }), page)).toBe(true);
    expect(teamVisit(new Headers({ "user-agent": phone, ...human }), new URL("https://rundata.re/?interne=1"))).toBe(true);
    // Anyone else, unmarking included, stays a visitor like before.
    expect(teamVisit(new Headers({ "user-agent": phone, ...human }), page)).toBe(false);
    expect(teamVisit(new Headers({ "user-agent": phone, "rundata-equipe": "0" }), new URL("https://rundata.re/?interne=0"))).toBe(false);
    expect(audience(new Headers({ "user-agent": phone, ...human }))).toBe("humain");
    const p = point({ kind: "page", name: "/meteo", ok: true }, { who: "interne", country: "RE", from: "", audience: "interne", language: "fr" });
    expect([p.blobs[3], p.blobs[8]]).toEqual(["interne", "interne"]);
  });

  it("writes the device of a person's page view: phone, tablet or computer", () => {
    const of = (ua: string, hints: Record<string, string> = {}) => device(new Headers({ "user-agent": ua, ...hints }));
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const pixel = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36";
    const galaxyTab = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36";
    const ipad = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36";
    expect(of(iphone)).toBe("mobile");
    expect(of(pixel, { "sec-ch-ua-mobile": "?1" })).toBe("mobile");
    expect(of(galaxyTab, { "sec-ch-ua-mobile": "?0" })).toBe("tablette");
    expect(of(ipad)).toBe("tablette");
    expect(of(windows, { "sec-ch-ua-mobile": "?0" })).toBe("ordinateur");
    // Chrome's reduced User-Agent on a phone still says « Mobile »; the hint alone is enough.
    expect(of(windows, { "sec-ch-ua-mobile": "?1" })).toBe("mobile");
    // Robots and assistants have no device, even dressed as a phone.
    expect(of("Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36 (compatible; Googlebot/2.1)")).toBe("");
    expect(of(`${iphone} rundata-interne`)).toBe("");
    const visit = { who: "navigateur", country: "RE", from: "", audience: "humain", language: "fr", device: "mobile" };
    expect(point({ kind: "page", name: "/meteo", ok: true }, visit).blobs[11]).toBe("mobile");
    expect(point({ kind: "flux", name: "/communes/le-port.rss", ok: true }, visit).blobs[11]).toBe("");
    expect(point({ kind: "mcp", name: "meteo_actuelle", ok: false, message: "lieu manquant" }, visit).blobs[11]).toBe("lieu manquant");
  });

  it("keeps the first six columns where older queries read them", () => {
    const visit = { who: "Claude", country: "RE", from: "ref:fb", audience: "", language: "" };
    const p = point({ kind: "mcp", name: "meteo_actuelle", detail: "Cilaos", ok: true, method: "tools/call", outcome: "ok", args: "lieu", place: "résolu", commune: "Cilaos", ms: 120, subrequests: 3, cacheHits: 2, cacheLoads: 1, size: 900 }, visit);
    expect(p.indexes).toEqual(["mcp"]);
    expect(p.blobs.slice(0, 6)).toEqual(["mcp", "meteo_actuelle", "Cilaos", "Claude", "RE", "ref:fb"]);
    expect(p.blobs.slice(6)).toEqual(["tools/call", "", "", "", "ok", "", "lieu", "résolu", "Cilaos"]);
    expect(p.doubles).toEqual([1, 120, 3, 2, 1, 900]);
    const page = point({ kind: "page", name: "/meteo/cilaos", ok: true, status: 200, ms: 30 }, { ...visit, audience: "humain", language: "fr" });
    expect(page.blobs.slice(6, 10)).toEqual(["meteo/*", "fr", "humain", "200"]);
  });
});

describe("Feeds, as recorded", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names the reader and reads how many subscribers it fetches for", () => {
    expect(feedReader("Feedly/1.0 (+http://www.feedly.com/fetcher.html; 12 subscribers; like FeedFetcher-Google)")).toEqual({ name: "Feedly", subscribers: 12 });
    expect(feedReader("Mozilla/5.0 (compatible; inoreader.com; 3 subscribers)")).toEqual({ name: "Inoreader", subscribers: 3 });
    expect(feedReader("NewsBlur Feed Fetcher - 1 subscriber - https://www.newsblur.com/site/123/x")).toEqual({ name: "NewsBlur", subscribers: 1 });
    expect(feedReader("Feedbin feed-id:1373711 - 5 subscribers")).toEqual({ name: "Feedbin", subscribers: 5 });
    // An app on someone's phone or computer: one reader.
    expect(feedReader("NetNewsWire (RSS Reader; https://netnewswire.com/)")).toEqual({ name: "NetNewsWire", subscribers: 1 });
    expect(feedReader("Mozilla/5.0 (compatible; Miniflux/2.2.1; +https://miniflux.app)")).toEqual({ name: "Miniflux", subscribers: 1 });
    expect(feedReader("Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0").name).toBe("navigateur");
    expect(feedReader("curl/8.5.0").name).toBe("curl");
  });

  it("writes a feed apart from the page views: its reader in blob4, its subscribers in double6", () => {
    const visit = { who: "Feedly/1.0", country: "US", from: "", audience: "", language: "" };
    const p = point({ kind: "flux", name: "/communes/saint-paul.rss", ok: true, status: 200, reader: "Feedly", subscribers: 12, ms: 8, subrequests: 4 }, visit);
    expect(p.indexes).toEqual(["flux"]);
    expect(p.blobs.slice(0, 6)).toEqual(["flux", "/communes/saint-paul.rss", "", "Feedly", "US", ""]);
    expect(p.blobs.slice(6, 10)).toEqual(["communes/*", "", "", "200"]);
    expect(p.doubles).toEqual([1, 8, 4, 0, 0, 12]);
    expect(point({ kind: "flux", name: "/communes/le-port.rss", ok: true }, visit).doubles[5]).toBe(1);
  });

  it("records the RSS route as a feed, never as a page", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    const ua = { "user-agent": "Mozilla/5.0 (compatible; inoreader.com; 3 subscribers)" };
    const { hits, response } = await hitsOf(new Request("https://rundata.re/communes/saint-paul.rss", { headers: ua }));
    expect(response.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ kind: "flux", name: "/communes/saint-paul.rss", ok: true, status: 200, reader: "Inoreader", subscribers: 3 });
    // The page of the commune stays a page.
    const page = await hitsOf(new Request("https://rundata.re/communes/saint-paul", { headers: { ...ua, accept: "text/html" } }));
    expect(page.hits.map((h) => h.kind)).toEqual(["page"]);
  });
});
