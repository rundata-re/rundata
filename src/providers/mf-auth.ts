/**
 * Access to the Météo-France APIs (portail-api.meteofrance.fr), shared by the observations and the AROME model:
 * one application, one OAuth token. The portal voids a token as soon as a new one is issued, so each provider taking
 * its own would void the other's, and so would each Worker isolate: in the Worker the token is kept in KV (`share`),
 * written only when it is renewed, and every isolate keeps it in memory, reading KV only at its first need, once it
 * expires, or after a 401.
 */
import { count, perInvocation } from "../budget.js";
import { contexte, secret, type Secrets } from "../contexte.js";
import { delai, USER_AGENT } from "../http.js";
import { UpstreamError, why } from "../types.js";

const TOKEN_URL = "https://portail-api.meteofrance.fr/token";

export interface Credentials {
  /** The application's permanent "Application ID" (base64 of key:secret), traded for one-hour OAuth tokens. */
  applicationId?: string;
  /** The portal's long-lived "API Key", sent as the `apikey` header. */
  apiKey?: string;
  /** A one-hour OAuth token, for trying things out. */
  token?: string;
}

// The secrets the OAuth token in memory was issued with: the Worker keeps the same ones in an isolate; others (a
// test's), and that token is not used.
let oauthDe: Secrets | undefined;

/** The application's keys, as the Worker's secrets give them (contexte.ts `secret`), read when they are needed. */
function identifiants(): Credentials {
  const de = contexte().secrets;
  if (de !== oauthDe) {
    oauth = undefined;
    checked = 0;
    oauthDe = de;
  }
  return { applicationId: secret("meteofranceApplication"), apiKey: secret("meteofranceCle"), token: secret("meteofranceJeton") };
}

export function enabled(): boolean {
  const c = identifiants();
  return Boolean(c.applicationId || c.apiKey || c.token);
}

/** A token and the time (ms) it is reused until: 5 minutes before it expires. */
export interface Token {
  value: string;
  until: number;
}

/** Where the token is shared by every isolate (worker.ts: the Worker's KV). */
export interface TokenStore {
  get(): Promise<Token | null>;
  put(t: Token, ttlSeconds: number): Promise<void>;
}

/** The token's key in KV. */
export const KV_KEY = "meteofrance:jeton";

let oauth: Token | undefined;
let issued = 0;
/** Tokens this isolate asked the portal for so far: each one voids the others' (said by the scheduled event's log). */
export const tokensIssued = () => issued;

/** The token shared through the Worker's store (contexte.ts), read and written here, counted here; without it, each isolate keeps its own. */
function partage(): TokenStore | undefined {
  const kv = contexte().brut;
  return kv && {
    get: async () => (await kv.get(KV_KEY, "json")) as Token | null,
    put: (t, ttl) => kv.put(KV_KEY, JSON.stringify(t), { expirationTtl: ttl }),
  };
}

/** The shared token, or null: KV not set, not answering, or holding none. One subrequest. */
async function stored(): Promise<Token | null> {
  const store = partage();
  if (!store) return null;
  count(1, "read");
  checked = Date.now();
  try {
    const t = await store.get();
    return t && typeof t.value === "string" && typeof t.until === "number" ? t : null;
  } catch (err) {
    console.error("jeton Météo-France : KV illisible", why(err));
    return null;
  }
}

/** A token from the portal, written to KV for the other isolates; `reason` is said in the log, to count them. */
async function newToken(source: string, reason: string): Promise<string> {
  let res: Response;
  count();
  issued++;
  console.log(`jeton Météo-France pris (${reason}, ${source})`);
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${identifiants().applicationId}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": USER_AGENT,
      },
      body: "grant_type=client_credentials",
      signal: delai(15_000),
    });
  } catch (err) {
    throw new UpstreamError(source, `jeton : ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) throw new UpstreamError(source, `jeton : HTTP ${res.status}`, res.status);
  const j = (await res.json()) as { access_token: string; expires_in?: number };
  const keep = (j.expires_in ?? 3600) - 300;
  oauth = { value: j.access_token, until: Date.now() + keep * 1000 };
  const store = partage();
  if (store) {
    try {
      count(1, true);
      await store.put(oauth, Math.max(60, keep));
    } catch (err) {
      console.error("jeton Météo-France : écriture KV impossible", why(err));
    }
  }
  return j.access_token;
}

/** The token held in memory, else KV's when it is still good, else a new one. */
async function first(source: string): Promise<string> {
  if (oauth && Date.now() < oauth.until) return mayBeReplaced(oauth) ? replaced(oauth, source) : oauth.value;
  const kept = await stored();
  if (kept && Date.now() < kept.until) {
    oauth = kept;
    return kept.value;
  }
  return newToken(source, !contexte().brut ? "sans KV" : kept ? "jeton de KV échu" : "aucun jeton dans KV");
}

/**
 * How long before KV's token is due the scheduled event takes the next one (`keepFresh`): more than the 5 minutes
 * between two events, and than the 15 minutes the AROME run list is kept.
 */
export const RENEW_BEFORE_MS = 15 * 60_000;

/**
 * When the token held may have been replaced in KV by the scheduled event (`keepFresh`, at most RENEW_BEFORE_MS plus one
 * 5-minute step before it is due), KV is read again before it is used, unless this isolate read it in the last minute. The portal
 * voids the old token as soon as the new one is issued: from 15 to 22/12/2026, every 401 came within 14 minutes of a
 * renewal, 224 questions, and 36 % of those served an older copy of their reading (9 % without a 401). The 401's
 * retry (`after401`) stays for KV's delay between places and for tokens taken outside the scheduled event.
 */
export const REPLACED_WINDOW_MS = RENEW_BEFORE_MS + 5 * 60_000;
const RECHECK_MS = 60_000;
let checked = 0;

/** Whether KV is to be read again before `held` is used; else it is used as is, without waiting for anything. */
function mayBeReplaced(held: Token): boolean {
  const now = Date.now();
  return held.until - now <= REPLACED_WINDOW_MS && now - checked >= RECHECK_MS && !!contexte().brut;
}

async function replaced(held: Token, source: string): Promise<string> {
  const kept = await stored();
  if (kept && kept.value !== held.value && Date.now() < kept.until) {
    oauth = kept;
    console.log(`jeton Météo-France relu dans KV avant son remplacement (${source})`);
    return kept.value;
  }
  return held.value;
}

/**
 * For the Worker's scheduled event: the next token taken before KV's is due, so that a question never waits for the
 * portal (about 16 s for « aucun jeton dans KV » on 03/11 at 23:00). The new token voids the one other isolates hold:
 * their next request answers 401 and they read KV's (`after401`), as when a question took it. One KV read when this
 * isolate holds no token good for 15 minutes more; a token and a KV write about every 40 minutes.
 */
export async function keepFresh(source: string): Promise<"gardé" | "renouvelé" | null> {
  if (!identifiants().applicationId || !contexte().brut) return null;
  if (oauth && oauth.until - Date.now() > RENEW_BEFORE_MS) return "gardé";
  const kept = await stored();
  if (kept && kept.until - Date.now() > RENEW_BEFORE_MS) {
    oauth = kept;
    return "gardé";
  }
  // Still good while the next one is asked: held if the portal fails (`held`), as `first` would take it.
  if (kept && Date.now() < kept.until) oauth = kept;
  await newToken(source, kept ? "renouvelé avant son échéance" : "aucun jeton dans KV");
  return "renouvelé";
}

/**
 * Whether a read can be made without taking a token first: the isolate holds a good one (`keepFresh` just kept or
 * renewed it), or none is needed (a key or a fixed token). For the scheduled event's step that must not take one.
 */
export function held(): boolean {
  return !identifiants().applicationId || (oauth != null && Date.now() < oauth.until);
}

/** After a 401 with `failed`: KV's token when another isolate wrote a newer one, else a new one. */
async function after401(source: string, failed: string, fresh: () => Promise<string>): Promise<string> {
  const kept = await stored();
  if (kept && kept.value !== failed && Date.now() < kept.until) {
    oauth = kept;
    console.log(`jeton Météo-France relu dans KV après un 401 (${source})`);
    return kept.value;
  }
  return fresh();
}

/**
 * Authentication for the requests of one question. The token is looked for at most once per question, and a new one
 * taken after a 401 at most once: another isolate taking its own token makes ours answer 401. After a 401, KV is read
 * again first: a token another isolate wrote there is tried before a new one is taken. The promises are shared by
 * every Météo-France source of the question (stations, vigilance and radar asked together would otherwise each take a
 * token and void each other's), but never with another request: a Worker must not await another request's I/O.
 */
export function session(source: string) {
  const shared = perInvocation("mf-auth", () => {
    let current: Promise<string> | undefined;
    let fresh: Promise<string> | undefined;
    const renewals = new Map<string, Promise<string>>();
    const renewed = () => (fresh ??= newToken(source, "après un 401"));
    return {
      token: () => (current ??= first(source)),
      /** The token to try after `failed` was refused: `failed` itself when there is none left to try. */
      renew: (failed: string) => {
        if (!renewals.has(failed)) renewals.set(failed, fresh ? fresh : after401(source, failed, renewed));
        return renewals.get(failed)!;
      },
    };
  });
  return { source, ...shared };
}

export type Session = ReturnType<typeof session>;

type Getter<T> = (source: string, url: string, timeoutMs: number, headers: Record<string, string>) => Promise<T>;

/** One authenticated GET, tried again on a 401 with KV's token if it is newer, then with a new one. */
export async function download<T>(url: string, s: Session, get: Getter<T>, timeoutMs = 20_000): Promise<T> {
  const c = identifiants();
  if (!c.applicationId) {
    const headers: Record<string, string> = c.apiKey
      ? { apikey: c.apiKey }
      : { Authorization: `Bearer ${c.token}` };
    return get(s.source, url, timeoutMs, headers);
  }
  let token = await s.token();
  for (;;) {
    try {
      return await get(s.source, url, timeoutMs, { Authorization: `Bearer ${token}` });
    } catch (err) {
      if (!(err instanceof UpstreamError && err.status === 401)) throw err;
      const next = await s.renew(token);
      if (next === token) throw err;
      token = next;
    }
  }
}
