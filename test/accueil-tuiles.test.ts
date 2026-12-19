import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, type CacheEntry, type Cached, MemoryStore, TieredStore } from "../src/cache.js";
import { ecrireTuiles, GROUPEES, GROUPEES_FORME, GROUPEES_MAX_MS, lireTuiles, TUILES_GROUPEES, type TuilesLues } from "../src/web/accueil-tuiles.js";
import { EMPLOI_TUILE, type EmploiAnswer } from "../src/web/emploi.js";
import { homePage, type HomeLive } from "../src/web/home.js";
import { HOME_TILES, site } from "../src/web/site.js";

// The home page's quiet tiles read from one copy: each with its own copy's time, and the tiles one by one whenever that
// copy cannot be used.
const O = "https://rundata.re";
// 15/12/2026 at 10:20 in La Réunion.
const NOW = new Date("2026-12-15T06:20:00Z");
const VERSION = "1.0.1300";
const SOURCES = [{ source: "Choisir le service public", licence: "Licence Ouverte", attribution: "DGAFP" }];
const EMPLOI: EmploiAnswer = { resume: "12 offres", nombre: 12, offres: [], couverture: "État, territoriale, hospitalière", sources: SOURCES, lu: "2026-12-15T06:00:00.000Z" };
const VIEWS: Record<string, string> = { "web:emploi": EMPLOI_TUILE, "web:volcan": "web:volcan:etat" };
// What each quiet tile's copy holds, as its page writes it: no stations for the chargers, no notice for the markets, no
// rainfall report yet: those three say the time of their copy.
const VALUES: Record<string, unknown> = {
  "web:calendrier": {},
  "web:bus": { gares: [] },
  "web:velos": {},
  "web:bornes": { stations: [] },
  "web:sport": {},
  "web:historique": { stations: [] },
  "web:agenda": { nombre: 4, ce_week_end: [] },
  "web:emploi": EMPLOI,
  "web:marches-publics": { avis: [], nombre: 0 },
};

/** The data center's cache, counting its reads by key. */
class Edge extends MemoryStore {
  reads: string[] = [];
  async get(key: string) {
    this.reads.push(key);
    return super.get(key);
  }
}

const center = (edge: Edge, clock: { t: number }, version = VERSION) => new Cache(new TieredStore(new MemoryStore(), edge), () => clock.t, false, undefined, version);

/**
 * Every quiet tile's copy in the data center's cache (the others have none here), each of its own time, stamped as
 * `cache`'s code stamps it; the jobs' as its view, one with a failed refresh noted and one with its cost.
 */
async function copies(edge: Edge, cache: Cache, clock: { t: number }) {
  const at = clock.t;
  for (const [i, key] of HOME_TILES.entries()) {
    if (!GROUPEES.has(key)) continue;
    clock.t = NOW.getTime() - (i + 1) * 60_000;
    await cache.putValue(VIEWS[key] ?? key, VALUES[key]);
  }
  clock.t = at;
  const agenda = (await edge.get("web:agenda"))!;
  await edge.put("web:agenda", { ...agenda, cost: 17, echec: { at: NOW.getTime() - 30_000, source: "agenda" } } as CacheEntry);
  await edge.put("web:sport", { ...(await edge.get("web:sport"))!, cost: 9 });
  edge.reads = [];
}

const peek = (cache: Cache) => (k: string) => cache.peek<any>(VIEWS[k] ?? k, NOW.getTime() - 300_000);

async function write(cache: Cache, lues: TuilesLues, h: HomeLive = {} as HomeLive) {
  const pending: Promise<unknown>[] = [];
  ecrireTuiles(cache, HOME_TILES, lues, h, NOW, (p) => pending.push(p));
  await Promise.all(pending);
}

afterEach(() => vi.restoreAllMocks());

describe("the home page's grouped tiles", () => {
  it("give each tile its copy as it is, with its own time, and the page says the same as from the copies", async () => {
    const edge = new Edge();
    const clock = { t: NOW.getTime() };
    await copies(edge, center(edge, clock), clock);
    // A first view reads the tiles one by one, then writes the grouped copy after its answer.
    const first = await lireTuiles(center(edge, clock), HOME_TILES, peek(center(edge, clock)), NOW);
    expect(first.groupees).toBe(false);
    clock.t = NOW.getTime() + 60_000;
    await write(center(edge, clock), first);
    const kept = (await edge.get(TUILES_GROUPEES))!;
    expect(kept.fetchedAt).toBe(NOW.getTime() + 60_000);
    expect(Object.keys((kept.value as { tuiles: object }).tuiles).sort()).toEqual([...GROUPEES].sort());
    // Two minutes later, another isolate: the quiet tiles from it, one read; the others one by one, as before.
    clock.t = NOW.getTime() + 120_000;
    edge.reads = [];
    const c = center(edge, clock);
    const next = await lireTuiles(c, HOME_TILES, peek(c), NOW);
    expect(next.groupees).toBe(true);
    expect(edge.reads.filter((k) => GROUPEES.has(k) || k === EMPLOI_TUILE)).toEqual([]);
    expect(edge.reads.filter((k) => k === TUILES_GROUPEES)).toHaveLength(1);
    // None of the tiles that may say an alert or a safety instruction is in it: each read alone, at each view.
    const SURETE = ["web:volcan", "web:cyclones", "web:crues", "web:coupures", "web:eau", "web:electricite", "web:secheresse", "web:trafic", "web:actualites", "web:sentiers", "web:air"];
    expect(HOME_TILES.filter((k) => !GROUPEES.has(k)).sort()).toEqual([...SURETE].sort());
    for (const k of SURETE) expect(edge.reads, k).toContain(VIEWS[k] ?? k);
    // Each copy the same as read alone: its time (not the grouped copy's), its cost and its failed refresh.
    expect(next.copies).toEqual(first.copies);
    const agenda = next.copies[HOME_TILES.indexOf("web:agenda")]!;
    expect(agenda.fetchedAt).toEqual(new Date(NOW.getTime() - (HOME_TILES.indexOf("web:agenda") + 1) * 60_000));
    expect(agenda.fetchedAt.getTime()).not.toBe(kept.fetchedAt);
    expect(agenda).toMatchObject({ cost: 17, failedAt: NOW.getTime() - 30_000 });
    // The page from them, word for word.
    const h = (lues: TuilesLues) => Object.fromEntries(HOME_TILES.map((k, i) => [k.slice(4).replace("marches-publics", "marches"), lues.copies[i] ?? null])) as unknown as HomeLive;
    const fromCopies = homePage(O, h(first), NOW);
    expect(homePage(O, h(next), NOW)).toBe(fromCopies);
    expect(fromCopies).toContain("12 offres");
    // The chargers' tile says the time of its copy, 10:11, not the grouped copy's, 10:21.
    const bornes = /<li class="tile k-bornes[^"]*">(.*?)<\/li>/s.exec(fromCopies)![1];
    expect(bornes).toContain("10:11");
    expect(bornes).not.toContain("10:21");
  });

  it("is what a view of / reads in place of the quiet tiles, and the view answers with them", async () => {
    const edge = new Edge();
    const clock = { t: NOW.getTime() };
    await copies(edge, center(edge, clock), clock);
    const pending: Promise<unknown>[] = [];
    const view = async () => (await site(new Request(`${O}/`), center(edge, clock), (p) => pending.push(p), NOW))!;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const first = await (await view()).text();
    await Promise.all(pending);
    expect(edge.reads).toContain(EMPLOI_TUILE);
    expect(await edge.get(TUILES_GROUPEES)).toBeDefined();
    edge.reads = [];
    const r = await view();
    const text = await r.text();
    expect(edge.reads).toContain(TUILES_GROUPEES);
    expect(edge.reads.filter((k) => GROUPEES.has(k) || k === EMPLOI_TUILE)).toEqual([]);
    expect(text).toContain("12 offres");
    expect(text).toBe(first);
    expect(errors.mock.calls.filter((c) => /tuiles|rendu impossible/.test(String(c[0])))).toEqual([]);
  });

  it("is not used, and the tiles are read one by one without an error, when it is of another form, of another version, unreadable, partial, too old or of yesterday", async () => {
    const edge = new Edge();
    const clock = { t: NOW.getTime() };
    await copies(edge, center(edge, clock), clock);
    const alone = await lireTuiles(center(edge, clock), HOME_TILES, peek(center(edge, clock)), NOW);
    await write(center(edge, clock), alone);
    const good = (await edge.get(TUILES_GROUPEES))!;
    const value = good.value as { forme: number; tuiles: Record<string, unknown> };
    const { "web:bus": _, ...partial } = value.tuiles;
    const cases: [string, CacheEntry, number?][] = [
      ["d'une autre forme", { ...good, value: { ...value, forme: GROUPEES_FORME + 1 } }],
      ["sans forme", { ...good, value: { tuiles: value.tuiles } }],
      ["illisible", { ...good, value: "<html>" }],
      ["vide", { ...good, value: null }],
      ["des tuiles illisibles", { ...good, value: { ...value, tuiles: { ...value.tuiles, "web:bus": { fetchedAt: "hier" } } } }],
      ["partielle", { ...good, value: { ...value, tuiles: partial } }],
      ["d'une autre version", { ...good, value: { ...value, version: "1.0.1299" } }],
      ["trop vieille", { ...good, fetchedAt: NOW.getTime() - GROUPEES_MAX_MS - 1 }],
      // Written at 23:58 in La Réunion, read at 00:05: the words of the day would be yesterday's.
      ["d'hier", { ...good, fetchedAt: Date.parse("2026-12-15T19:58:00Z") }, Date.parse("2026-12-15T20:05:00Z")],
    ];
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [name, entry, at] of cases) {
      await edge.put(TUILES_GROUPEES, entry);
      const now = new Date(at ?? NOW.getTime());
      clock.t = now.getTime();
      const c = center(edge, clock);
      const lues = await lireTuiles(c, HOME_TILES, (k) => c.peek<any>(VIEWS[k] ?? k, now.getTime() - 300_000), now);
      expect(lues.groupees, name).toBe(false);
      expect(lues.copies, name).toEqual(alone.copies);
      // The whole page too: answered with the tiles, kept as usual, nothing said wrong.
      edge.reads = [];
      const r = (await site(new Request(`${O}/`), center(edge, clock), () => {}, now))!;
      expect(r.status, name).toBe(200);
      expect(await r.text(), name).toContain("12 offres");
      expect(edge.reads, name).toContain(EMPLOI_TUILE);
    }
    // Nothing said of the tiles nor of the page (the weather's copy, which no source builds here, says its own).
    expect(errors.mock.calls.filter((c) => /tuiles|rendu impossible/.test(String(c[0])))).toEqual([]);
  });

  it("is not written from a view that lacks a quiet tile or read one of another version", async () => {
    const edge = new Edge();
    const clock = { t: NOW.getTime() };
    await copies(edge, center(edge, clock), clock);
    const lues = await lireTuiles(center(edge, clock), HOME_TILES, peek(center(edge, clock)), NOW);
    const without = { ...lues, copies: lues.copies.map((c, i) => (HOME_TILES[i] === "web:velos" ? undefined : c)) };
    await write(center(edge, clock), without);
    expect(await edge.get(TUILES_GROUPEES)).toBeUndefined();
    const older = { ...lues, copies: lues.copies.map((c, i) => (HOME_TILES[i] === "web:sport" ? ({ ...c!, outdated: true } as Cached<any>) : c)) };
    await write(center(edge, clock), older);
    expect(await edge.get(TUILES_GROUPEES)).toBeUndefined();
  });
});
