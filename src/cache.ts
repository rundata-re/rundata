/**
 * Upstream cache shared by every user of the server.
 *
 * Each source is fetched at most once per `freshSeconds`, whatever the number of questions: one METAR call
 * serves everyone for five minutes. When the source is down, the last good copy is served with `stale: true`
 * (its measurement times say how old it is), and failures are remembered for a minute (longer for a source that
 * stays down for days) so that an outage does not turn every question into a new request against a server that is
 * already struggling.
 */
import { costOf, isScheduled, later, partOfLoad } from "./budget.js";
import { cacheTally } from "./metrics.js";
import { attendu } from "./attentes.js";

import { callDeadline, noteLecture, withSource } from "./lectures.js";
import { EN_MAINTENANCE, UpstreamError, why } from "./types.js";
import { familyOf, RENDU_LISIBLE, RENDU_REVISION, sourceRevision } from "./web/revisions.js";

/**
 * The shape of what the stores keep (a source's answer, a page's copy), in the keys of the data center's cache and of
 * the shared copies in KV (worker.ts, web/partagees.ts). Raised only by a change that makes the new code unable to read
 * an entry the old code wrote (a field renamed, removed, or newly required): a deploy then starts from empty stores.
 * Any other deploy keeps them, so that the data centers stay warm. A copy that still breaks a page is caught there
 * (web/site.ts) and built again. A page's copy is built again at its first view after the deploy that raises its
 * family's revision (`outdated`).
 */
export const CACHE_FORMAT = "2";

export interface CacheEntry {
  value: unknown;
  fetchedAt: number;
  /** For a page's copy: the subrequests its build took (budget.ts), for the isolates that have not built it yet. */
  cost?: number;
  /** For a page's copy or a listed source's entry: the revision of the code that built it (`stampOf`). */
  version?: string;
  /** The source it was read from, when it was one (lectures.ts `withSource`). */
  from?: string;
  /**
   * When its refresh last failed, and the source that did not answer, if it said: until the breaker closes (`breakerMs`),
   * this copy is served at once, by every process that reads the store, rather than the source being asked again.
   * `depuis`: the first failure of this outage; `dit`: when it was last said as an error (`OUTAGE_SAID_MS`).
   * `illisible`: the source answered, and our read of it failed (`illisible`): never said as a source that does not answer.
   * `maintenance`: the source sent us to its maintenance page (`enMaintenance`).
   */
  echec?: { at: number; source?: string; depuis?: number; dit?: number; illisible?: true; maintenance?: true };
}

/**
 * A page's copy (web/data.ts): the answer of the code that built it, wording and links included. A deploy keeps the
 * stores, so such a copy outlives the code that built it.
 */
export const isCopy = (key: string) => key.startsWith("web:");

/**
 * What a page's copy built by the code of `version` (server.ts) is stamped with: its family's revision
 * (web/revisions.ts, #272), or the version itself for a family not listed there. A source's entry: its source's
 * revision (SOURCE_REVISION), nothing for a source not listed. Nothing when the code has no version (tests, Node).
 */
export const stampOf = (key: string, version: string | undefined) => {
  if (version == null) return undefined;
  if (!isCopy(key)) {
    const revision = sourceRevision(key);
    return revision != null ? `source-${revision}` : undefined;
  }
  const revision = RENDU_REVISION[familyOf(key)];
  return revision != null ? `rendu-${revision}` : version;
};

/**
 * Whether `entry`, kept under `key`, is a page's copy or a source's entry stamped otherwise than the code of `version`
 * stamps it (#269, #272): due at once, whatever its age, so that a page shows what its code says from the first view
 * after the deploy that changed it. It stays the copy served if its build fails, and a page's while its build is too slow
 * for the view (web/data.ts `snapshot`). A copy written before the stamps were kept has none: built again once.
 */
export const outdated = (key: string, entry: { version?: string } | undefined, version: string | undefined) =>
  entry != null && stampOf(key, version) != null && entry.version !== stampOf(key, version);

/**
 * Whether `entry`, a page's copy kept under `key`, is of a revision below its family's floor (RENDU_LISIBLE), or has no
 * stamp where its family has one: never served, not even while its build fails. Never where the code has no version.
 */
export const unreadable = (key: string, entry: { version?: string } | undefined, version: string | undefined) => {
  const floor = isCopy(key) ? RENDU_LISIBLE[familyOf(key)] : undefined;
  if (entry == null || version == null || floor == null) return false;
  const revision = /^rendu-(\d+)$/.exec(entry.version ?? "")?.[1];
  return revision == null || Number(revision) < floor;
};

/**
 * The small views kept beside a copy, by the copy's key: written with it in the data center's stores, its time, stamp
 * and cost with it, so that a page that needs a few fields of a large copy reads the view (`peek` of its key), as
 * current as the copy. A copy written before its view existed has none: its readers find nothing, as without a copy,
 * until it is built again. A change of a view's function raises the copy's family's revision (web/revisions.ts).
 */
const VIEWS = new Map<string, { key: string; f: (value: any) => unknown }>();
const VIEWED = new Map<string, string>();
export function keepView<T, U>(key: string, derivedKey: string, f: (value: T) => U): void {
  VIEWS.set(key, { key: derivedKey, f });
  VIEWED.set(derivedKey, key);
}
/** The key of the copy whose view is kept under `key`, if it is one. */
export const viewSource = (key: string) => VIEWED.get(key);
/** The view of `e`, a copy kept under `key`, with its time, stamp and cost; undefined when it has none or it cannot be made (an odd copy). */
export function viewOf<E extends { value: unknown }>(key: string, e: E): { key: string; entry: E } | undefined {
  const v = VIEWS.get(key);
  if (!v) return undefined;
  try {
    return { key: v.key, entry: { ...e, value: v.f(e.value) } };
  } catch {
    return undefined;
  }
}

/** Where entries live: process memory on Node; memory in front of the Cloudflare cache in the Worker. */
export interface CacheStore {
  /** `freshAfter`: an entry fetched since then will do, so slower stores need not be asked (nor paid for). */
  get(key: string, freshAfter?: number): Promise<CacheEntry | undefined>;
  /** `keepSeconds`: how long a store that drops its entries (the Worker's KV) keeps this one, rather than its default. */
  put(key: string, entry: CacheEntry, keepSeconds?: number): Promise<void>;
}

export class MemoryStore implements CacheStore {
  private entries = new Map<string, CacheEntry>();
  async get(key: string) {
    return this.entries.get(key);
  }
  async put(key: string, entry: CacheEntry) {
    this.entries.set(key, entry);
  }
}

/**
 * Several stores, fastest first, written together. A store is only asked when the ones before it have nothing
 * fresh enough, and the newest entry wins; what a slower store had is copied into the faster ones. In the Worker,
 * isolate memory answers without I/O while the shared edge cache lets one isolate's fetch serve the others.
 */
export class TieredStore implements CacheStore {
  private stores: CacheStore[];
  constructor(...stores: CacheStore[]) {
    this.stores = stores;
  }
  async get(key: string, freshAfter?: number) {
    let newest: CacheEntry | undefined;
    let from = 0;
    for (let i = 0; i < this.stores.length; i++) {
      const e = await this.stores[i].get(key, freshAfter);
      // The same copy in two stores: the one that says a later failed refresh (`echec`), so that the breaker holds.
      if (e && (!newest || e.fetchedAt > newest.fetchedAt || (e.fetchedAt === newest.fetchedAt && (e.echec?.at ?? 0) > (newest.echec?.at ?? 0)))) {
        newest = e;
        from = i;
      }
      if (newest && freshAfter != null && newest.fetchedAt >= freshAfter) break;
    }
    if (newest) for (let i = 0; i < from; i++) await this.stores[i].put(key, newest);
    return newest;
  }
  async put(key: string, entry: CacheEntry, keepSeconds?: number) {
    await Promise.all(this.stores.map((s) => s.put(key, entry, keepSeconds)));
  }
  /** The slowest store, which the isolates share (the data center's cache in the Worker): where a claim is written. */
  get shared(): CacheStore {
    return this.stores[this.stores.length - 1];
  }
}

/** `store`'s entries under `prefix`: kept apart from the other entries of the same store (the Worker's KV). */
class Prefixed implements CacheStore {
  constructor(private store: CacheStore, private prefix: string) {}
  get(key: string, freshAfter?: number) {
    return this.store.get(`${this.prefix}${key}`, freshAfter);
  }
  put(key: string, entry: CacheEntry, keepSeconds?: number) {
    return this.store.put(`${this.prefix}${key}`, entry, keepSeconds);
  }
}

/**
 * Whether `error` says the source answered and our read of it failed, rather than a source that does not answer: an
 * error of our code (a page or a file in a shape it does not read), or a refusal of the site (HTTP 4xx: a page moved, an
 * access refused, ours to follow). No answer, the network, a delay past, an HTTP 5xx or 408: the source does not answer.
 * On 01/12/2026, a text of Météo-France's vigilance in a shape our code did not read was said for hours as « Météo-France
 * ne répond pas », when it did.
 */
export const illisible = (error: unknown): boolean =>
  !(error instanceof UpstreamError) || (error.status != null && error.status >= 400 && error.status < 500 && error.status !== 408);

/**
 * A collector's copy kept after its read failed with `error`: `echec`, when the read first failed (kept as it was), and
 * `echec_illisible` when the source answered and our read of it failed (`illisible`), so that the page and the tool say
 * which. Undefined when the copy already says this failure (nothing to write), or when there is no copy.
 */
export function copieEnEchec<T extends { echec?: string; echec_illisible?: true }>(before: T | null | undefined, error: unknown, now: Date): T | undefined {
  if (!before) return undefined;
  const unread = illisible(error);
  if (before.echec && !!before.echec_illisible === unread) return undefined;
  const { echec_illisible: _, ...rest } = before;
  return { ...rest, echec: before.echec ?? now.toISOString(), ...(unread && { echec_illisible: true as const }) } as T;
}

/** The last good copy, served because `error` stopped its refresh: with the source that did not answer, if it said. */
const lastCopy = <T>(hit: CacheEntry, error: unknown): Cached<T> =>
  illisible(error) ? copyOf(hit, undefined, false, true) : enCopie(copyOf(hit, (error as UpstreamError).source), enMaintenance(error));
/** The copy of an entry whose last refresh failed (`echec`), said as that failure was. */
const failedCopy = <T>(hit: CacheEntry & { echec: NonNullable<CacheEntry["echec"]> }, source = hit.echec.source ?? hit.from): Cached<T> =>
  hit.echec.illisible ? copyOf(hit, undefined, false, true) : enCopie(copyOf(hit, source), !!hit.echec.maintenance);
/** Whether `error` is a source that sent us to its maintenance page (http.ts). */
const enMaintenance = (error: unknown) => error instanceof UpstreamError && error.code === EN_MAINTENANCE;
/** A last copy, said as served because its source is in maintenance when it is. */
const enCopie = <T>(c: Cached<T>, maintenance: boolean): Cached<T> => (maintenance ? { ...c, maintenance: true } : c);
/**
 * The last good copy, served with `source` said as the one that did not answer, or, `tardive`, that was too slow for
 * the answer (its read goes on after it), or, `illisible`, whose source answered and our read of it failed.
 */
const copyOf = <T>(hit: CacheEntry, source?: string, tardive?: boolean, unread?: boolean): Cached<T> =>
  ({ value: hit.value as T, fetchedAt: new Date(hit.fetchedAt), stale: true, ...(source && { source }), ...(tardive && { tardive: true as const }), ...(unread && { illisible: true as const, ...(hit.from && { from: hit.from }) }) });

export interface Cached<T> {
  value: T;
  fetchedAt: Date;
  /** True when the source failed and this is the last good copy. */
  stale: boolean;
  /** With `stale`: the id of the source that did not answer, when its error said it (an UpstreamError). */
  source?: string;
  /** With `stale`: its source sent us to its maintenance page (http.ts EN_MAINTENANCE). */
  maintenance?: true;
  /** With `stale`: the source did not fail, it was too slow for the tool call's time (lectures.ts `callDeadline`). */
  tardive?: true;
  /**
   * With `stale` (or `failedAt`, from `peek`): the source answered, and our read of it failed (`illisible`); `from`, when
   * known, names it. Never said as a source that does not answer.
   */
  illisible?: true;
  /** The source it was read from, when it was one: a fresh copy and a last copy of the same source tell their parts apart. */
  from?: string;
  /** What its build took, when it was measured (`peek` only). */
  cost?: number;
  /** A page's copy built by another version of the code (`outdated`, `peek` only). */
  outdated?: boolean;
  /** With `outdated`: what it is stamped with, none for a copy written before the stamps were kept. */
  stamp?: string;
  /** When its last refresh failed (`echec`), ms: the breaker holds it until `breakerMs` after (`peek` only). */
  failedAt?: number;
}

const FAILURE_BACKOFF_SECONDS = 60;
/** How long a question's claim to read the sources of a missing copy holds (`claim`). */
export const CLAIM_SECONDS = 60;
/** How long a claim is left before it is read back: another isolate's, written meanwhile, wins. */
const CLAIM_SETTLE_MS = 150;
// The longest a source that failed with a copy in the stores is left alone (its copy served at once): a source fresh for
// less is asked again as often as it is fresh, one fresh for longer (a list, a day's file) no later than this.
const BREAKER_MAX_SECONDS = 15 * 60;
/** How long a failed refresh is left alone: as long as the entry is fresh, within the back-off and the longest above. */
export const breakerMs = (freshSeconds: number, backoffSeconds = FAILURE_BACKOFF_SECONDS) =>
  Math.max(backoffSeconds, Math.min(BREAKER_MAX_SECONDS, freshSeconds)) * 1000;
// The warnings (Météo-France's vigilance, the cyclones): never served from a copy only because their source was slow for
// a tool call's time (lectures.ts); the answer waits for them, so that a copy is only ever one of a source that failed.
const ALWAYS_WAITED = (key: string) => key === "vigilance" || key.startsWith("cyclones:");
// The invocation ran out of subrequests: not the source's fault, so not remembered against it.
const OUT_OF_BUDGET = /Too many subrequests/;
// A source that does not answer is said as an error when it falls, then once an hour while it stays down (a plain log
// line in between), and once when it answers again with how long it was down: a source down for 14 hours (Vigicrues,
// HTTP 525, 05-06/11/2026) wrote 171 error lines, one each scheduled event, among about a dozen of the code's own over
// the same 3 days. The dashboard's error count and its table of first words read these lines.
const OUTAGE_SAID_MS = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();
// Bundles kept in memory per process; older ones (an AROME run replaced by the next) are dropped.
const MAX_BUNDLES = 8;

/**
 * Entries kept together as one entry of a store: one read and at most one write per question, however many entries
 * it uses. In the Worker every read or write of a shared store is a subrequest, and subrequests are limited.
 */
export interface Bundle {
  /** Whether the entry is there, however old, unless stamped with another revision (`outdated`). No I/O. */
  has(key: string): boolean;
  /** The entry and how long ago it was stored, in ms, however old, unless stamped with another revision. No I/O. */
  peek(key: string): (CacheEntry & { ageMs: number }) | undefined;
  /** Stores `value` under `key` (written by `save`). */
  set(key: string, value: unknown): void;
  /** As `Cache.get`, within the bundle. */
  get<T>(key: string, freshSeconds: number, load: () => Promise<T>): Promise<Cached<T>>;
  /** Forgets the entries `keep` rejects (not written by itself). */
  drop(keep: (key: string) => boolean): void;
  /** Writes the bundle back if something was added. */
  save(): Promise<void>;
}

interface BundleState {
  entries: Record<string, CacheEntry>;
  syncedAt: number;
  /** Its read of the store under way: a second caller meanwhile waits for it rather than getting the bundle empty. */
  syncing?: Promise<void>;
}

export class Cache {
  private inflight = new Map<string, Promise<Cached<unknown>>>();
  private failures = new Map<string, { at: number; error: unknown }>();
  private bundles = new Map<string, BundleState>();
  /** The stores, then `durable` behind them (`island`). */
  private wide: CacheStore;
  /** The island's copies in the durable store (the Worker's KV), behind `wide`; none when there is no durable store. */
  private lectures?: CacheStore;

  /**
   * `dedupe` lets concurrent questions share one upstream request. The Worker turns it off: there, a request
   * awaiting a fetch started by another request fails if that other request is cancelled first.
   * `durable` holds the bundles that must outlive the data center's cache (the Worker's KV: written by the
   * scheduled prefetch in one data center, read by questions in all of them).
   * `version`: the code's (server.ts); each page's copy is stamped with its family's revision (`stampOf`), and a copy
   * stamped otherwise is built again (`outdated`).
   */
  constructor(
    private store: CacheStore = new MemoryStore(),
    private now: () => number = Date.now,
    private dedupe = true,
    private durable: CacheStore = store,
    readonly version?: string,
  ) {
    this.lectures = durable === store ? undefined : new Prefixed(durable, "lecture:");
    this.wide = this.lectures ? new TieredStore(store, this.lectures) : store;
  }

  /**
   * Writes `e` under `key` in the data center's stores, and the copy's view (`keepView`) beside it, with its time, stamp
   * and cost. A view that cannot be made (an odd copy) or written (past the invocation's subrequests) waits for the
   * copy's next write.
   */
  private async put(key: string, e: CacheEntry): Promise<void> {
    await this.store.put(key, e);
    const v = viewOf(key, e);
    if (v) await this.store.put(v.key, v.entry).catch(() => undefined);
  }

  /** The time the stores are read at, ms (its clock: tests set it). */
  time(): number {
    return this.now();
  }

  /**
   * Writes `value` under `key` in the data center's stores, made now and stamped as this code's copies of `key` are: an
   * entry that no build makes, written as it is (web/accueil-tuiles.ts).
   */
  async putValue(key: string, value: unknown): Promise<void> {
    const version = stampOf(key, this.version);
    await this.store.put(key, { value, fetchedAt: this.now(), ...(version != null && { version }) });
  }

  /**
   * `backoffSeconds`: how long a failure is remembered (in this process) before the source is asked again. `behindSilent`:
   * once the source is found silent, its next try goes on after the answer, the last copy served (`serve`). `insist`: the
   * source is asked even when a read failed a moment ago (the breaker and the back-off are not looked at).
   */
  get<T>(key: string, freshSeconds: number, load: () => Promise<T>, backoffSeconds = FAILURE_BACKOFF_SECONDS, behindSilent = false, graceSeconds?: number, insist = false): Promise<Cached<T>> {
    // Noted for a slow view's line (attentes.ts): what the request waited for.
    return attendu(key, (async () => {
      const hit = await this.store.get(key, this.now() - freshSeconds * 1000);
      return this.noted(key, freshSeconds, await this.serve(key, hit, freshSeconds, load, (e) => this.put(key, e), backoffSeconds, behindSilent, graceSeconds, insist));
    })());
  }

  /**
   * As `get`, for a copy a collector wrote in the Worker's KV with the time it read its source (`lu`: carburants:prix,
   * irve:etat, eau:ile, the prefecture's releases): the answer's freshness (lectures.ts) is that time, the data's, not
   * the time this store was read, which may be hours later when the collector stopped. What is returned is unchanged.
   * `source`: the producer the collector read (its `SourceInfo.id`), none for a copy of several (eau:ile): the answer's
   * warning names it when the copy is served for lack of time, as a copy, not as a slow source (fraicheur.ts).
   */
  async getCopy<T>(key: string, freshSeconds: number, load: () => Promise<T>, lu: (value: T) => string | undefined, source?: string): Promise<Cached<T>> {
    const hit = await attendu(key, this.store.get(key, this.now() - freshSeconds * 1000));
    const c = await attendu(key, this.serve(key, hit, freshSeconds, load, (e) => this.put(key, e)));
    const at = Date.parse(lu(c.value) ?? "");
    const said = Number.isNaN(at) ? c : { ...c, fetchedAt: new Date(Math.min(at, c.fetchedAt.getTime())) };
    // Read from KV, the copy has no source of its own (`withSource` sees none): without `source`, a copy served for lack
    // of time was said unnamed (06/11/2026, the prefecture's).
    const late = c.stale && c.tardive && !c.source;
    this.noted(key, freshSeconds, source ? { ...said, from: c.from ?? source, ...(late && { source }) } : said, late && !!source);
    return c;
  }

  /**
   * As `get`, for a source read whole for the island under one key, with the durable store (the Worker's KV), which
   * every data center reads, behind memory and the data center's cache: what is read goes there, and a failed refresh
   * (`echec`) too. An isolate or a data center that has not read it yet (a scheduled event, a question) takes the copy
   * another one read rather than asking the source again, and a source that does not answer is left alone by all of
   * them until its breaker closes, not only by the data center that found it silent (26/10/2026, in 50 minutes: NASA
   * FIRMS's fires read 8 times for 30 minutes of freshness, CAMS's UV 8 times for an hour, the prefecture's list 3
   * times in one minute).
   * `keepSeconds`: how long KV keeps it, when longer than its default (kv.ts): what does not change, kept for its freshness.
   * `behindSilent`: as `get`'s, for a source found silent.
   */
  async island<T>(key: string, freshSeconds: number, load: () => Promise<T>, keepSeconds?: number, behindSilent = false): Promise<Cached<T>> {
    const hit = await this.wide.get(key, this.now() - freshSeconds * 1000);
    return this.noted(key, freshSeconds, await this.serve(key, hit, freshSeconds, load, (e) => this.wide.put(key, e, keepSeconds), FAILURE_BACKOFF_SECONDS, behindSilent, undefined, false, undefined, (after) => this.wide.get(key, after)));
  }

  /**
   * As `island`, for a source too slow to be read while someone waits (Vigicrues Réunion's 29 gauges, 15 s and more):
   * only the scheduled event reads it. Every other invocation is served the copy it left in the stores, however old,
   * with its time, and as the copy of a silent source when that read failed; the source is asked there only when the
   * stores have none. `load` is given the copy it replaces, for what a read in parts did not bring back.
   * `breakerSeconds`: how long a failed read is left alone before the scheduled event asks again, in place of `breakerMs`
   * (up to 15 min), for a safety source whose server answers again within minutes.
   */
  async islandRead<T>(key: string, freshSeconds: number, load: (before?: T) => Promise<T>, breakerSeconds?: number): Promise<Cached<T>> {
    const hit = await this.wide.get(key, this.now() - freshSeconds * 1000);
    if (hit && !isScheduled() && !unreadable(key, hit, this.version)) {
      cacheTally().hits++;
      return this.noted(key, freshSeconds, hit.echec ? failedCopy<T>({ ...hit, echec: hit.echec }) : { value: hit.value as T, fetchedAt: new Date(hit.fetchedAt), stale: false, ...(hit.from && { from: hit.from }) });
    }
    // No copy (after a deploy that can no longer read the last one, or before the first event): one question reads the
    // sources, the others are told it is under way rather than asking them too (five pages read the water's eleven
    // sites within ten seconds on 20/11/2026).
    if (!isScheduled() && !(await this.claim(key))) {
      throw new Error(`${key} : lecture déjà en cours ailleurs, pas de copie à servir`);
    }
    return this.noted(key, freshSeconds, await this.serve(key, hit, freshSeconds, () => load(hit?.value as T | undefined), (e) => this.wide.put(key, e), FAILURE_BACKOFF_SECONDS, false, undefined, false, breakerSeconds, (after) => this.wide.get(key, after)));
  }

  /**
   * As `get`, from the entry the caller has just read (`peek`, or an older `get`) instead of reading the stores again:
   * served if fresh enough, else loaded, the entry being the copy served if the source fails. `islandEvery` (seconds):
   * written to the durable store too, for a copy every data center serves (web/data.ts ISLAND_PAGES), unless the durable
   * store already has one built less than that before (`islandPut`).
   */
  async getFrom<T>(key: string, have: Cached<T> | undefined, freshSeconds: number, load: () => Promise<T>, islandEvery?: number): Promise<Cached<T>> {
    const hit = have && { value: have.value, fetchedAt: have.fetchedAt.getTime(), ...(have.cost != null && { cost: have.cost }), ...(have.from && { from: have.from }), ...(!have.outdated && { version: stampOf(key, this.version) }) };
    const put = islandEvery != null ? (e: CacheEntry) => this.islandPut(key, e, islandEvery) : (e: CacheEntry) => this.put(key, e);
    return this.noted(key, freshSeconds, await this.serve(key, hit, freshSeconds, load, put));
  }

  /**
   * Puts a page's copy in this data center's stores, and in the durable store (the Worker's KV) unless it has one built
   * less than `everySeconds` before this one, read just before: two data centers that built the same page within those
   * seconds write it once, its write counted in the budget (BUDGET.md). KV takes up to a minute to show a write
   * everywhere, so two builds a few seconds apart in two data centers may still both write.
   */
  private async islandPut(key: string, e: CacheEntry, everySeconds: number): Promise<void> {
    await this.put(key, e);
    if (!this.lectures) return;
    const there = await this.lectures.get(key).catch(() => undefined);
    if (there && there.fetchedAt > e.fetchedAt - everySeconds * 1000) return;
    await this.lectures.put(key, e);
  }

  /**
   * Whether this invocation may read the sources of `key`'s missing copy: true for the first to write its mark in the
   * store the isolates share (the data center's cache), and to find it there a moment later; false while another's
   * mark is less than CLAIM_SECONDS old. Two isolates writing within CLAIM_SETTLE_MS of each other: the later one's
   * mark is read back by both. Two data centers each have their own cache: they may both read, once a minute at most.
   * Where questions share one read (`dedupe`: Node, the tests), always true.
   */
  async claim(key: string): Promise<boolean> {
    if (this.dedupe) return true;
    const shared = this.store instanceof TieredStore ? this.store.shared : this.store;
    const mark = `claim:${key}`;
    const there = await shared.get(mark).catch(() => undefined);
    if (there && this.now() - there.fetchedAt < CLAIM_SECONDS * 1000) return false;
    const token = `${this.now()}-${Math.random().toString(36).slice(2)}`;
    await shared.put(mark, { value: token, fetchedAt: this.now() }, CLAIM_SECONDS).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, CLAIM_SETTLE_MS));
    const back = await shared.get(mark).catch(() => undefined);
    return !back || back.value === token;
  }

  /** Forgets the failure remembered under `key`, so that it is asked again at once (tools/agenda.ts: one more try). */
  forget(key: string): void {
    this.failures.delete(key);
  }

  /** Tells the tool call being answered, if any, what it was served (lectures.ts): its answer says how fresh it is. */
  private noted<T>(key: string, freshSeconds: number, c: Cached<T>, copie = false): Cached<T> {
    noteLecture({ key, fetchedAt: c.fetchedAt.getTime(), stale: c.stale, freshSeconds, ...(c.source && { source: c.source }), ...(c.tardive && { tardive: true }), ...(c.illisible && { illisible: true }), ...(c.from && { from: c.from }), ...(copie && { copie: true }) });
    return c;
  }

  /**
   * The newest entry stored under `key`, however old, without loading it. `freshAfter` (a time, ms): an entry fetched
   * since then in a faster store will do, so slower stores (the data center's cache, a subrequest each) are asked only
   * otherwise. `islandWithinMs`: for a copy of the island (web/data.ts ISLAND_PAGES), the durable store (the Worker's
   * KV) asked last, as `island` does, but waited for that long at most: past it, the data center's copy, however old,
   * is the answer (a read of KV may take seconds, 09/11/2026), and what KV gives later is not waited for. The newer of
   * the two is put in the data center's stores. `islandAloneMs`: that wait when the data center has no copy at all,
   * or none made since `uselessBefore` (a time, ms: one its reader would not use), where giving up means a whole build
   * or no copy at all (web/data.ts `snapshot`). A read past `islandWithinMs` is logged with its time.
   */
  async peek<T>(key: string, freshAfter?: number, islandWithinMs?: number, islandAloneMs = islandWithinMs, uselessBefore?: number): Promise<Cached<T> | undefined> {
    let hit = await this.store.get(key, freshAfter);
    if (islandWithinMs != null && this.lectures && !(hit && freshAfter != null && hit.fetchedAt >= freshAfter)) {
      const useless = !!hit && uselessBefore != null && hit.fetchedAt < uselessBefore;
      const waitMs = hit && !useless ? islandWithinMs : islandAloneMs!;
      const t = Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<"late">((resolve) => (timer = setTimeout(() => resolve("late"), waitMs)));
      const read = this.lectures.get(key).catch(() => undefined);
      const won = await Promise.race([read, late]);
      clearTimeout(timer);
      const far = won === "late" ? undefined : won;
      // How long KV took, when longer than the short wait: what the waits above are set from (21/11/2026).
      if (won === "late" || Date.now() - t > islandWithinMs) {
        const said = (ms: number, what: string) => console.log(`copie de l'île lue en ${ms} ms : ${key}, ${what}, ${!hit ? "aucune copie au centre de données" : useless ? "copie du centre de données trop vieille" : "copie du centre de données là"}, attente ${waitMs} ms`);
        if (won !== "late") said(Date.now() - t, far ? "servie" : "absente");
        else void read.then((e) => said(Date.now() - t, e ? "arrivée trop tard" : "absente, trop tard"));
      }
      if (far && (!hit || far.fetchedAt > hit.fetchedAt)) {
        hit = far;
        await this.put(key, far).catch(() => undefined);
      }
    }
    if (unreadable(key, hit, this.version)) return undefined;
    return hit && { value: hit.value as T, fetchedAt: new Date(hit.fetchedAt), stale: false, ...(hit.cost != null && { cost: hit.cost }), ...(outdated(key, hit, this.version) && { outdated: true, ...(hit.version && { stamp: hit.version }) }), ...(hit.echec && { failedAt: hit.echec.at, ...(hit.echec.illisible && { illisible: true as const }) }) };
  }

  /** The value kept under `key` in the durable store (the Worker's KV), however old: what must outlive a deploy. */
  async kept<T>(key: string): Promise<Cached<T> | undefined> {
    const hit = await this.durable.get(key);
    return hit && { value: hit.value as T, fetchedAt: new Date(hit.fetchedAt), stale: true };
  }

  /** Keeps `value` under `key` in the durable store; `keepSeconds`: how long, when longer than its default (kv.ts). */
  async keep(key: string, value: unknown, keepSeconds?: number): Promise<void> {
    await this.durable.put(key, { value, fetchedAt: this.now() }, keepSeconds);
  }

  /**
   * The bundle stored under `key`. The copy in memory is merged with the stored one when it is older than
   * `syncSeconds`, so that another isolate's additions arrive; two isolates saving at the same time may lose one's
   * additions, which are then fetched again later.
   */
  async bundle(key: string, syncSeconds: number, durable = false): Promise<Bundle> {
    const store = durable ? this.durable : this.store;
    let state = this.bundles.get(key);
    if (!state) {
      state = { entries: {}, syncedAt: -Infinity };
      this.bundles.set(key, state);
      if (this.bundles.size > MAX_BUNDLES) this.bundles.delete(this.bundles.keys().next().value!);
    }
    // On a fresh isolate, a second caller while the first waited for the store got the bundle empty: the scheduled
    // event building /evenements beside other copies had none of its agendas (03/12/2026). It now waits for that read.
    // The first caller awaits the store itself, as before: an extra step there reorders the subrequests of questions
    // short of them (test/budget.test.ts, the ECMWF's cold forecast at 40).
    if (state.syncing) await state.syncing;
    else if (this.now() - state.syncedAt >= syncSeconds * 1000) {
      const s = state;
      s.syncedAt = this.now();
      let synced!: () => void;
      s.syncing = new Promise<void>((resolve) => (synced = resolve));
      try {
        const stored = (await store.get(key))?.value as Record<string, CacheEntry> | undefined;
        for (const [k, e] of Object.entries(stored ?? {})) {
          if (!s.entries[k] || e.fetchedAt > s.entries[k].fetchedAt) s.entries[k] = e;
        }
      } finally {
        s.syncing = undefined;
        synced();
      }
    }
    const s = state;
    let added = false;
    // An entry is kept under `key|entry` for its revision (SOURCE_REVISION of the entry's own key, `sourceRevision`):
    // one stamped otherwise than this code stamps it is not there for `has` and `peek`, and is read again by `get`
    // (served while that read fails, as `Cache.get` does), as an entry outside a bundle.
    const full = (k: string) => `${key}|${k}`;
    const current = (k: string) => k in s.entries && !outdated(full(k), s.entries[k], this.version);
    return {
      has: (k) => current(k),
      peek: (k) => (current(k) ? { ...s.entries[k], ageMs: this.now() - s.entries[k].fetchedAt } : undefined),
      set: (k, value) => {
        const version = stampOf(full(k), this.version);
        s.entries[k] = { value, fetchedAt: this.now(), ...(version != null && { version }) };
        added = true;
      },
      get: async <T>(k: string, freshSeconds: number, load: () => Promise<T>) =>
        this.noted(full(k), freshSeconds, await attendu(full(k), this.serve(full(k), s.entries[k], freshSeconds, load, async (e) => {
          s.entries[k] = e;
          added = true;
        }))),
      drop: (keep) => {
        for (const k of Object.keys(s.entries)) if (!keep(k)) delete s.entries[k];
      },
      save: async () => {
        if (!added) return;
        added = false;
        await store.put(key, { value: s.entries, fetchedAt: this.now() });
      },
    };
  }

  private async serve<T>(
    key: string,
    hit: CacheEntry | undefined,
    freshSeconds: number,
    load: () => Promise<T>,
    put: (e: CacheEntry) => Promise<void>,
    backoffSeconds = FAILURE_BACKOFF_SECONDS,
    behindSilent = false,
    graceSeconds?: number,
    insist = false,
    breakerSeconds?: number,
    latest?: (after: number) => Promise<CacheEntry | undefined>,
  ): Promise<Cached<T>> {
    // A copy the code can no longer read is not one: built as if there were none, and nothing to serve if that fails.
    if (unreadable(key, hit, this.version)) hit = undefined;
    if (hit && this.now() - hit.fetchedAt < freshSeconds * 1000 && !outdated(key, hit, this.version)) {
      cacheTally().hits++;
      return { value: hit.value as T, fetchedAt: new Date(hit.fetchedAt), stale: false, ...(hit.from && { from: hit.from }) };
    }
    cacheTally().loads++;
    // The breaker: another process found the source silent a moment ago and wrote it in the stores.
    const breaker = breakerSeconds != null ? breakerSeconds * 1000 : breakerMs(freshSeconds, backoffSeconds);
    if (!insist && hit?.echec && this.now() - hit.echec.at < breaker) return failedCopy<T>({ ...hit, echec: hit.echec });
    const failed = this.failures.get(key);
    if (!insist && failed && this.now() - failed.at < backoffSeconds * 1000) {
      if (hit) return lastCopy<T>(hit, failed.error);
      throw failed.error;
    }
    let pending = this.dedupe ? this.inflight.get(key) : undefined;
    if (!pending) {
      pending = this.refresh(key, hit, freshSeconds, load, put, latest);
      if (this.dedupe) this.inflight.set(key, pending);
    }
    // A source found silent at its last try, past its breaker (`behindSilent`): the next try goes on after the answer, the
    // last copy served with its time. The scheduled event still waits for it.
    const silent = hit?.echec ?? failed;
    if (behindSilent && hit && silent && !isScheduled()) {
      later(pending.catch(() => undefined));
      if (hit.echec) return failedCopy<T>({ ...hit, echec: hit.echec });
      return failed ? lastCopy<T>(hit, failed.error) : copyOf<T>(hit, hit.from);
    }
    // A copy past its freshness but within `graceSeconds`: served at once, as the copy it is, the read going on after the
    // answer (`later`) for the next views. The scheduled event still waits for it.
    if (graceSeconds != null && hit && !isScheduled() && this.now() - hit.fetchedAt < graceSeconds * 1000 && !outdated(key, hit, this.version)) {
      later(pending.catch(() => undefined));
      return { value: hit.value as T, fetchedAt: new Date(hit.fetchedAt), stale: true, ...(hit.from && { from: hit.from }) };
    }
    // A tool call past its time (lectures.ts) does not wait for a source it has a copy of: the copy is its answer, said
    // as such, and the read ends after it, its result stored for the next question.
    const until = hit && !ALWAYS_WAITED(key) ? callDeadline() : undefined;
    if (until == null) return pending as Promise<Cached<T>>;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), Math.max(0, until - Date.now()))));
    const got = await Promise.race([pending as Promise<Cached<T>>, late]);
    clearTimeout(timer);
    if (got) return got;
    later(pending.catch(() => undefined));
    console.log(`lecture trop lente pour la réponse : ${key}, copie du ${new Date(hit!.fetchedAt).toISOString()} servie`);
    // Slow, unless its last read already failed: a source silent for hours is said not to answer (26/10, the IPGP's).
    return hit!.echec ? failedCopy<T>({ ...hit!, echec: hit!.echec }) : copyOf<T>(hit!, hit!.from, true);
  }

  private async refresh<T>(
    key: string,
    hit: CacheEntry | undefined,
    freshSeconds: number,
    load: () => Promise<T>,
    put: (e: CacheEntry) => Promise<void>,
    latest?: (after: number) => Promise<CacheEntry | undefined>,
  ): Promise<Cached<T>> {
    try {
      const { value: read, spent } = await partOfLoad(() => withSource(load));
      const { value, from } = read;
      // A part of the reading refused for the budget (budget.ts `unlessSpent`): the copy before, if it is less than
      // twice its freshness old, served as it is rather than replaced by one with that part missing for as long as it
      // is fresh. Older, the reading is kept as it is: a reading always short of budget at the same place still
      // replaces its copy, which is never served for ever.
      if (spent && hit && this.now() - hit.fetchedAt < 2 * freshSeconds * 1000) throw new Error(`Too many subrequests: a part of ${key} refused, the copy before served`);
      // A page's build is measured under its key (budget.ts `measured`): what it took goes with its copy.
      const cost = costOf(key);
      const entry: CacheEntry = { value, fetchedAt: this.now(), ...(cost != null && { cost }), ...(stampOf(key, this.version) != null && { version: stampOf(key, this.version) }), ...(from && { from }) };
      await put(entry);
      this.failures.delete(key);
      const down = hit?.echec;
      if (down?.source) {
        const since = down.depuis ?? down.at;
        console.error(`source ${down.source} revenue : ${key}, sans réponse depuis ${iso(since)} (${Math.round((entry.fetchedAt - since) / 60_000)} min)`);
      }
      return { value, fetchedAt: new Date(entry.fetchedAt), stale: false, ...(from && { from }) };
    } catch (error) {
      // Another process read the source while this read was failing, and wrote its copy (`latest`, the shared stores read
      // again): that copy is served, and kept. Writing the failure over it would put back the older copy for as long as
      // the breaker holds (28/12/2026, NASA FIRMS's fires: read at 23:40:45, the 22:53 copy back at 23:41:00 until 23:56).
      const newer = hit && latest ? await latest(hit.fetchedAt + 1).catch(() => undefined) : undefined;
      if (hit && newer && newer.fetchedAt > hit.fetchedAt && !newer.echec && !unreadable(key, newer, this.version)) {
        console.log(`lecture sans aboutir, copie plus récente lue ailleurs servie : ${key}, copie du ${iso(newer.fetchedAt)}`, why(error));
        if (this.now() - newer.fetchedAt < freshSeconds * 1000) return { value: newer.value as T, fetchedAt: new Date(newer.fetchedAt), stale: false, ...(newer.from && { from: newer.from }) };
        return lastCopy<T>(newer, error);
      }
      if (!OUT_OF_BUDGET.test(String((error as Error)?.message ?? error))) {
        const now = this.now();
        this.failures.set(key, { at: now, error });
        // The outage this failure belongs to, if the copy says one: a refresh that worked writes a copy without it.
        const before = hit?.echec;
        const since = before?.depuis ?? before?.at ?? now;
        const said = before && (before.dit ?? before.at);
        const loud = !(error instanceof UpstreamError) || said === undefined || now - said >= OUTAGE_SAID_MS;
        // The source answered, but reading it failed (its page changed shape…): ours to mend, said in the logs only.
        if (!(error instanceof UpstreamError)) console.error(`lecture sans aboutir : ${key}`, why(error));
        // A copy to fall back on: the breaker opens for every process of the store (`serve`), said once in the logs, as
        // an error when the source falls and once an hour after (OUTAGE_SAID_MS).
        else if (hit) (loud ? console.error : console.log)(`source ${error.source} sans réponse : ${key}, copie du ${iso(hit.fetchedAt)} servie${before ? `, en panne depuis ${iso(since)}` : ""}`, why(error));
        if (hit) await put({ ...hit, echec: { at: now, ...(error instanceof UpstreamError && { source: error.source }), depuis: since, dit: loud ? now : said, ...(illisible(error) && { illisible: true as const }), ...(enMaintenance(error) && { maintenance: true as const }) } }).catch(() => undefined);
      }
      if (hit) return lastCopy<T>(hit, error);
      throw error;
    } finally {
      this.inflight.delete(key);
    }
  }
}
