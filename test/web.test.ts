import { enLigne as alertesEnLigne } from "../src/web/alertes-drapeau.js";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { coastwatch } from "./sst.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { failed, handle } from "../src/app.js";
import { stopPages } from "../src/providers/transit.js";
import { PAGE_BUDGET, count, counted, later, left } from "../src/budget.js";
import { Cache, MemoryStore, stampOf, TieredStore, type CacheEntry } from "../src/cache.js";
import * as mf from "../src/providers/vigilance.js";
import * as feux from "../src/providers/feux.js";
import { alerteOf, buildHome, buildPlace, buildSea, type SeaData, snapshot, withoutForecast } from "../src/web/data.js";
import * as coraux from "../src/providers/coraux.js";
import { buildSatellites, SATELLITES } from "../src/tools/mer.js";
import { connecteurPage } from "../src/web/connecteur.js";
import { homePage } from "../src/web/home.js";
import { communesPage } from "../src/web/commune.js";
import { VERSION } from "../src/server.js";
import { COVERAGE as SEA_COVERAGE } from "../src/tools/mer.js";
import { MOTIF_PATH } from "../src/web/fonds.js";
import { DESCRIPTION_MAX, vigilanceLive } from "../src/web/pages.js";
import { placePage } from "../src/web/lieu-page.js";
import { vigilancePage } from "../src/web/vigilance-page.js";
import { seaPage } from "../src/web/mer-page.js";
import { meteoPage } from "../src/web/meteo-page.js";
import { CSS, FONT_PATH, STYLE_PATH } from "../src/web/style.js";
import { PAGES, pageOf, PRINCIPAL } from "../src/web/places.js";
import { homeWaits, htmlFor, isReader, site } from "../src/web/site.js";
import { NOMBRE as SITEMAP_NOMBRE } from "../src/web/sitemap-gardees.js";
import { unzip } from "../src/zip.js";
import { RANDONNEES, SENTIERS } from "../src/providers/traces.js";
import { SECTEURS as SECTEURS_RANDO } from "../src/traces/secteurs.js";
import { PASSES } from "../src/historique/cyclones-passes.js";
import { STATIONS } from "../src/web/station.js";
import { esc, islandMap, RELIEF_LEGER, RELIEF_LEGER_W, RELIEF_PATH, RELIEF_SCRIPT } from "../src/web/map.js";
import { cles, meteoFrance } from "./contexte.js";

// What a process's pages remember (data.ts, the refreshes under way; budget.ts, what the builds took): this file's own
// modules, as in the new isolates its tests start.
await vi.hoisted(async () => (await import("./modules-neufs.js")).modulesNeufs());

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const NOW = new Date("2026-10-22T06:00:00Z");
const RUN = "2026-10-21T18.00.00Z";
const html = (path: string) => new Request(`https://rundata.re${path}`, { headers: { accept: "text/html" } });

function overLimit() {
  if (left() < 0) throw new Error("Too many subrequests by single Worker invocation");
}

/** The data center's cache, shared by the isolates there; each read or write is a subrequest. */
class EdgeLike extends MemoryStore {
  async get(key: string) {
    count();
    overLimit();
    return super.get(key);
  }
  async put(key: string, entry: CacheEntry) {
    count(1, true); // as the Worker's store (worker.ts): a write may use the part of the budget kept for writes
    return super.put(key, entry);
  }
}

/** As EdgeLike, counting the reads of each key. */
class ReadsByKey extends EdgeLike {
  reads = new Map<string, number>();
  async get(key: string) {
    this.reads.set(key, (this.reads.get(key) ?? 0) + 1);
    return super.get(key);
  }
}

const isolate = (edge = new EdgeLike(), kv = new MemoryStore()) =>
  new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false, kv);

function upstream(url: string, init?: RequestInit): Response {
  if (url.includes("/token")) return Response.json({ access_token: "t", expires_in: 3600 });
  if (url.includes("DPPaquetObs")) return new Response(fixture("meteofrance_6min.csv"));
  if (url.includes("DPVigilance")) return new Response(fixture("vigilance_om.zip"));
  if (url.includes("aviationweather")) return new Response(fixture("metar.json"));
  if (url.includes("data.gouv.fr/api/1/datasets/r/047b2ab9")) return new Response(fixture("ffvl_releves.json"));
  const pub = coastwatch(url, init);
  if (pub) return pub;
  if (url.includes("erdMH1sstd1day")) return new Response(fixture("modis.csv"));
  if (url.includes("marine-api.open-meteo")) return new Response(fixture(url.includes("meteofrance_wave") ? "openmeteo_houle_mf.json" : "openmeteo_houle.json"));
  if (new URL(url).hostname === "firms.modaps.eosdis.nasa.gov") return new Response(fixture("firms_viirs_noaa20.csv"));
  if (new URL(url).hostname.endsWith(".arcgis.com")) return new Response(fixture(`onf/${url.includes("/5/query") ? "sentiers" : url.includes("/4/query") ? "routes" : "couche"}.json`));
  if (url.includes("air-quality-api.open-meteo")) return new Response(fixture("cams_uv.json"));
  if (url.includes("open-meteo.com/data")) return new Response(fixture("openmeteo_meta.json"));
  if (url.includes("open-meteo")) return new Response(fixture("openmeteo_cilaos.json"));
  if (url.includes("api-lannuaire")) {
    // The fixture holds the town halls of the whole island; the API answers for the commune asked.
    const insee = decodeURIComponent(url).match(/code_insee_commune="(\d+)"/)?.[1];
    const all = JSON.parse(String(fixture("annuaire_mairie.json")));
    return Response.json({ ...all, results: all.results.filter((r: { code_insee_commune: string }) => !insee || r.code_insee_commune === insee) });
  }
  if (url.includes("GetCapabilities")) return new Response(`<x>TEMPERATURE__SPECIFIC_HEIGHT_LEVEL_ABOVE_GROUND___${RUN}</x>`);
  if (url.includes("GetCoverage")) {
    const tif = url.includes("PRESSURE__GROUND") ? "ps" : url.includes("MEAN_SEA_LEVEL") ? "pmsl" : "t2m";
    return new Response(fixture(`arome/${tif}.tif`));
  }
  throw new Error(`unexpected ${url}`);
}

beforeEach(() => {
  meteoFrance({ applicationId: "test" });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    overLimit();
    return upstream(String(url), init);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  meteoFrance({});
});

/** A page as a Worker serves it: counted, background work awaited within the same invocation. */
async function serve(cache: Cache, path: string) {
  const pending: Promise<unknown>[] = [];
  const { value, used, settled } = await counted(PAGE_BUDGET, async () => {
    const r = (await site(html(path), cache, (p) => pending.push(p), NOW))!;
    await Promise.all(pending);
    return r;
  });
  // Past the budget a subrequest is refused, never counted in `used`: `refused` says whether the page fitted.
  return { r: value, text: await value.text(), used, refused: (await settled()).refused };
}

describe("the budget of subrequests", () => {
  /** As the Worker serves it: the work after the response awaited, its subrequests counted against `budget`. */
  async function within(cache: Cache, path: string, budget: number) {
    const { value, settled } = await counted(budget, () => handle(html(path), cache, later));
    const total = await settled();
    return { status: value.status, text: await value.text(), ...total };
  }
  const PATHS = ["/", "/meteo", "/vigilance", "/mer", "/aujourdhui/saint-leu", "/communes", "/communes/saint-paul", "/communes/petite-ile", `/meteo/${PAGES[0].slug}`, "/evenements", "/trafic", "/actualites", "/sport", "/bus", "/randonnees", "/presse"];

  it("never goes past it, the work after the response included, and every page still answers", async () => {
    for (const budget of [0, 6, 18]) {
      const cache = isolate();
      for (const path of PATHS) {
        const r = await within(cache, path, budget);
        expect(r.status, `${path} with ${budget}`).toBeLessThan(500);
        expect(r.text, `${path} with ${budget}`).toContain("</html>");
        expect(r.used, `${path} with ${budget}`).toBeLessThanOrEqual(budget);
      }
    }
  }, 30_000); // 48 pages built: about 2 s alone, past 5 s on a loaded machine.

  it("stays within it with the fires seen by satellite, cold, on the pages that build them", async () => {
    cles({ firms: "key" });
    try {
      for (const budget of [0, 6, 18, PAGE_BUDGET]) {
        const cache = isolate();
        for (const path of ["/sentiers", "/randonnees", "/feux", "/communes/saint-paul", "/vigilance"]) {
          const r = await within(cache, path, budget);
          expect(r.status, `${path} with ${budget}`).toBeLessThan(500);
          expect(r.used, `${path} with ${budget}`).toBeLessThanOrEqual(budget);
        }
      }
      const r = await within(isolate(), "/sentiers", PAGE_BUDGET);
      expect(r.text).toContain('<h2 id="h-feux">Feux de végétation vus par satellite</h2>');
    } finally {
      cles({ firms: undefined });
    }
  });

  it("serves a commune's page cold, with its forecast, within it", async () => {
    const r = await within(isolate(), "/communes/saint-paul", PAGE_BUDGET);
    expect(r.status).toBe(200);
    expect(r.used + r.refused).toBeGreaterThan(0);
    expect(r.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(r.refused).toBe(0);
  });
});

describe("home page", () => {
  it("renders the live block from the stations, within the Worker's subrequests, and then from cache", async () => {
    const edge = new EdgeLike();
    const cold = await serve(isolate(edge), "/");
    expect(cold.r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(cold.text).toContain("<h1>La Réunion <span class=\"n974\">974</span> en direct</h1>");
    // The hero's island carries the temperatures measured now.
    // Each temperature leads to its station's row on the weather page; its bubble, said the same way to a screen
    // reader, gives the station, its altitude, the value to the tenth, and when and by whom it was measured.
    expect(cold.text).toMatch(/<figure class="hero-map ile"><svg class="map defs"[^]*?<svg class="map relief hm hm-tel" viewBox="[^"]+" role="group"[^]*?<a class="mk" href="\/meteo#st-[a-z0-9-]+" aria-label="[^"]+ · [\d\u202f]+\u202fm : \d+(,\d)?\u202f°C, mesurée (le \d\d\/\d\d )?à[\s\u00a0]\d\d:\d\d par [^"]+, voir le détail" data-h="meteo" data-tp="[^"]+ · [\d\u202f]+\u202fm" data-tv="\d+(,\d)?\u202f°C" data-td="mesurée (le \d\d\/\d\d )?à[\s\u00a0]\d\d:\d\d par [^"]+"><circle class="hit"[^>]+\/><title>[^<]+<\/title><circle class="sh"/);
    expect(cold.text).toContain('<a class="mtip" data-mtip hidden aria-hidden="true" tabindex="-1" href="/meteo">');
    expect(cold.text).toMatch(/<span class="ident">meteo_<wbr>actuelle\(lieu:<\/span> "[^"]+"\)<\/p>\s*<p class="bubble ai">\d+(,\d)?\u202f°C, mesurés le \d\d\/\d\d à\u00a0\d\d:\d\d/);
    expect(cold.text).toContain("Piton Maïdo");
    expect(cold.text).toMatch(/mesuré le \d\d\/\d\d à\u00a0\d\d:\d\d/);
    // No badge above the title since the top was made lighter (04/11/2026): the map's caption says when its subjects were read.
    expect(cold.text).not.toContain("En direct · <b>");
    expect(cold.text).toMatch(/<figcaption><span class="cap"><span class="dot"><\/span>Lu (à\u00a0\d\d:\d\d|le \d\d\/\d\d à[\u00a0 ]\d\d:\d\d|entre \d\d:\d\d et \d\d:\d\d|entre le \d\d\/\d\d à[\u00a0 ]\d\d:\d\d et le \d\d\/\d\d à[\u00a0 ]\d\d:\d\d)\u00a0· /);
    expect(cold.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(cold.refused).toBe(0);
    // Another isolate of the same data center: the weather from the edge, and the oldest of the other tiles brought up
    // to date afterwards, still within the limit.
    const warm = await serve(isolate(edge), "/");
    expect(warm.text).toContain("Piton Maïdo");
    expect(warm.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(warm.refused).toBe(0);
  });

  it("serves its weather's copy as it is and reads nothing of its refresh, nor of the tiles', before its answer", async () => {
    const edge = new EdgeLike();
    await serve(isolate(edge), "/");
    // 20 minutes later, the same day: the copy is served as it is, its refresh after the answer.
    const later20 = new Date(NOW.getTime() + 20 * 60_000);
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      asked.push(String(url));
      return upstream(String(url), init);
    });
    const pending: Promise<unknown>[] = [];
    const cache = new Cache(new TieredStore(new MemoryStore(), edge), () => later20.getTime(), false, new MemoryStore());
    const { value, settled } = await counted(PAGE_BUDGET, async () => (await site(html("/"), cache, (p) => pending.push(p), later20))!, undefined, true);
    const text = await value.text();
    expect(text).toContain("Piton Maïdo");
    // Before the answer: at most the vigilance, which the banner waits for as before.
    expect(asked.filter((u) => !u.includes("DPVigilance") && !u.includes("/token"))).toEqual([]);
    expect(pending.length).toBeGreaterThan(0);
    // Once the response is given, the weather is read again.
    await settled();
    await Promise.all(pending);
    expect(asked.some((u) => u.includes("DPPaquetObs"))).toBe(true);
  });

  it("still waits, within a view, for a copy made before midnight and for an assistant's refresh", async () => {
    // A copy of yesterday: every view waits for the new one, up to WAIT_MS (web/data.ts `snapshot`).
    let t = new Date("2026-10-21T19:50:00Z").getTime(); // 23:50 in La Réunion
    const c = new Cache(new MemoryStore(), () => t);
    let n = 0;
    const build = async () => ++n;
    await snapshot(c, "web:meteo", build, () => {}, new Date(t));
    t = NOW.getTime();
    const yesterday = await counted(PAGE_BUDGET, () => snapshot(c, "web:meteo", build, () => {}, NOW), undefined, true);
    expect(yesterday.value?.value).toBe(2);
    // An assistant's fetcher waits up to 800 ms for the refresh of a copy 20 minutes old, as before.
    t = NOW.getTime() + 20 * 60_000;
    const reader = new Request("https://rundata.re/", { headers: { "user-agent": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot" } });
    const w = homeWaits(reader);
    const read = await counted(PAGE_BUDGET, () => snapshot(c, "web:meteo", build, () => {}, new Date(t), w.meteo, w.reader), undefined, true);
    expect(read.value?.value).toBe(3);
  });

  it("takes the sea from the copy of /mer, however old, and never asks the satellites itself, nor does a place on the coast", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      overLimit();
      asked.push(String(url));
      return upstream(String(url), init);
    });
    const satellites = () => asked.filter((u) => u.includes("coastwatch.noaa.gov/pub/") || u.includes("/erddap/"));
    // No copy of /mer yet: the page goes without the sea rather than ask NOAA.
    const bare = await serve(isolate(), "/meteo");
    expect(bare.text).toContain("Piton Maïdo");
    expect(bare.text).not.toContain("Par satellite, le");
    expect(satellites()).toEqual([]);
    // The grids the scheduled event shared, and the copy of /mer it made from them three hours ago: Saint-Leu's reading
    // of 19 October.
    const edge = new EdgeLike();
    await edge.put(SATELLITES, { value: (await counted(PAGE_BUDGET, () => buildSatellites(isolate(), NOW))).value, fetchedAt: NOW.getTime() - 3600_000 });
    asked.length = 0;
    const sea = (await counted(PAGE_BUDGET, () => buildSea(isolate(edge), NOW))).value;
    expect(satellites()).toEqual([]);
    const leu = sea.plages.find((b) => b.nom === "Saint-Leu")!;
    Object.assign(leu, { valeur: 26.4, jour: "2026-10-19" });
    for (const b of sea.plages) if (b !== leu && b.jour) b.jour = "2026-10-18";
    await edge.put("web:mer", { value: sea, fetchedAt: NOW.getTime() - 3 * 3600_000 });
    const { text } = await serve(isolate(edge), "/meteo");
    expect(text).toMatch(/<li><span>Saint-Leu<\/span> <b>26,4[^<]*°C<\/b><\/li>/);
    // Every day of the readings shown, not the newest alone: the other beaches are of 18 October.
    expect(text).toContain("Par satellite, les 18 et 19/10.");
    // Under the section's h2 « La mer au large », never a second heading of the same words, white on the white card.
    expect(text.match(/La mer au large</g)).toHaveLength(1);
    expect(satellites()).toEqual([]);
    // The page of a place on the coast reads the shared grids too.
    const place = await serve(isolate(edge), "/meteo/saint-leu");
    expect(place.text).toMatch(/Au large, le \d\d\/10/);
    expect(satellites()).toEqual([]);
  });

  it("never asks the satellites from /mer either, when its copy is rebuilt after a view", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      overLimit();
      asked.push(String(url));
      return upstream(String(url), init);
    });
    // The corals' grid (providers/coraux.ts), read at the view once a day, is not one of the satellites' grids.
    const satellites = () => asked.filter((u) => (u.includes("coastwatch.noaa.gov/pub/") || u.includes("/erddap/")) && !u.includes("dhw_5km"));
    // Without the shared grids, and with them three hours old beside a copy of /mer as old: the page is rebuilt from them.
    expect((await serve(isolate(), "/mer")).text).toContain("Boucan-Canot");
    expect(satellites()).toEqual([]);
    const grids = (await counted(PAGE_BUDGET, () => buildSatellites(isolate(), NOW))).value;
    asked.length = 0;
    const edge = new EdgeLike();
    await edge.put(SATELLITES, { value: grids, fetchedAt: NOW.getTime() - 3 * 3600_000 });
    await edge.put("web:mer", { value: { plages: [], sources: [] }, fetchedAt: NOW.getTime() - 3 * 3600_000 });
    const cache = isolate(edge);
    await serve(cache, "/mer");
    expect((await cache.peek<SeaData>("web:mer"))!.value.plages.some((b) => b.valeur != null)).toBe(true);
    expect(satellites()).toEqual([]);
  });

  it("keeps the last copy's readings, with their day, while the satellites' grids are not shared yet", async () => {
    // Right after the deploy that shares them: the scheduled event has not built them yet, and a view rebuilds /mer.
    const edge = new EdgeLike();
    const old: SeaData = { plages: [{ nom: "Saint-Leu", commune: "Saint-Leu", lon: 55.28, lat: -21.17, valeur: 25.1, jour: "2026-10-20", heure: "2026-10-20T09:49:00Z", distance_km: 0.3 }], sources: [{ source: "Température de surface de la mer par satellite (NOAA ACSPO L3S)", licence: "Domaine public (NOAA)", attribution: "NOAA" }] };
    await edge.put("web:mer", { value: old, fetchedAt: NOW.getTime() - 3 * 3600_000 });
    const cache = isolate(edge);
    await serve(cache, "/mer");
    const sea = (await cache.peek<SeaData>("web:mer"))!;
    expect(sea.fetchedAt.getTime()).toBe(NOW.getTime());
    expect(sea.value.plages.find((b) => b.nom === "Saint-Leu")).toMatchObject({ valeur: 25.1, jour: "2026-10-20", heure: "2026-10-20T09:49:00Z", houle: expect.anything() });
    expect(sea.value.sources.map((s) => s.source)).toContain(old.sources[0].source);
  });

  it("gives the home page's sea the corals a view of /mer kept in KV, each beach its nearest point, without asking NOAA", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      asked.push(String(url));
      return upstream(String(url), init);
    });
    // The grid a view of /mer read yesterday, in KV: Saint-Gilles' reef on alert, the other two points without stress.
    const reef: coraux.Coraux = { jour: "2026-10-18", jours: 7, points: coraux.POINTS.map((p, i) => ({ ...p, niveau: i === 0 ? 3 : 0, dhw: 0, sst: 26 })) };
    const kv = new MemoryStore();
    // The island's copies are under « lecture: » in KV (cache.ts).
    await kv.put(`lecture:${coraux.KEY}`, { value: reef, fetchedAt: NOW.getTime() - 20 * 3600_000 });
    const edge = new EdgeLike();
    const old: SeaData = {
      plages: [
        { nom: "Saint-Leu", commune: "Saint-Leu", lon: 55.28, lat: -21.17, valeur: 25.1, jour: "2026-10-20", heure: "2026-10-20T09:49:00Z", distance_km: 0.3 },
        { nom: "Saint-Benoît", commune: "Saint-Benoît", lon: 55.71, lat: -21.03, valeur: 24.8, jour: "2026-10-20", distance_km: 1.2 },
      ],
      sources: [],
    };
    await edge.put("web:mer", { value: old, fetchedAt: NOW.getTime() - 3 * 3600_000 });
    const sea = (await counted(PAGE_BUDGET, () => buildSea(isolate(edge, kv), NOW))).value;
    expect(sea.coraux).toEqual(reef);
    expect(asked.filter((u) => u.includes("dhw_5km"))).toEqual([]);
    // The home page's weather reads that copy: each beach with its pass and the level of its nearest point.
    await edge.put("web:mer", { value: sea, fetchedAt: NOW.getTime() });
    const home = (await counted(PAGE_BUDGET, () => buildHome(isolate(edge), NOW))).value;
    expect(home.mer.find((m) => m.nom === "Saint-Leu")).toMatchObject({ heure: "2026-10-20T09:49:00Z", coraux: { niveau: 3, jour: "2026-10-18" } });
    expect(home.mer.find((m) => m.nom === "Saint-Benoît")).toMatchObject({ coraux: { niveau: 0, jour: "2026-10-18" } });
    expect(home.mer.find((m) => m.nom === "Saint-Benoît")).not.toHaveProperty("heure");
    // No grid kept: no corals, and the copy is made all the same.
    const bare = (await counted(PAGE_BUDGET, () => buildSea(isolate(new EdgeLike()), NOW))).value;
    expect(bare).not.toHaveProperty("coraux");
  });

  it("reads no tile from the data center's cache on a warm isolate whose copies are fresh", async () => {
    // Every tile's copy fresh in the data center's cache, as other isolates left them, and the weather's too.
    const edge = new ReadsByKey();
    // With the views of /volcan's and /emploi's copies the banner and the tiles read, written with them (web/data.ts
    // `volcanEtat`, web/emploi.ts `emploiTuile`).
    for (const key of ["web:meteo", "web:actualites", "web:volcan", "web:volcan:etat", "web:air", "web:electricite", "web:calendrier", "web:bus", "web:trafic", "web:velos", "web:bornes", "web:eau", "web:sentiers", "web:secheresse", "web:coupures", "web:sport", "web:cyclones", "web:historique", "web:agenda", "web:crues", "web:emploi", "web:emploi:tuile", "web:marches-publics"]) {
      await edge.put(key, { value: {}, fetchedAt: NOW.getTime() });
    }
    const cache = isolate(edge);
    // These copies are empty: the page is served without them (site.ts), only the reads matter here.
    await serve(cache, "/");
    // The weather's build reads the copy of /mer for the sea, as a source and not as a tile.
    const tileReads = () => [...edge.reads].filter(([k]) => k.startsWith("web:") && k !== "web:meteo" && k !== "web:mer").reduce((a, [, n]) => a + n, 0);
    // Two of them for the public jobs and markets, their page's copy (06/11/2026).
    expect(tileReads()).toBe(20);
    // The same isolate a minute later: the tiles from its memory.
    edge.reads.clear();
    await serve(cache, "/");
    expect(tileReads()).toBe(0);
  });

  it("reads a page's copy from the data center's cache once, also when it is old and refreshed", async () => {
    const edge = new ReadsByKey();
    await isolate(edge).get("web:meteo", 3600, async () => ({ vieille: true }));
    // An hour later in a new isolate: the copy is served, then built again after the response.
    await edge.put("web:meteo", { value: (await edge.get("web:meteo"))!.value, fetchedAt: NOW.getTime() - 3600_000 });
    edge.reads.clear();
    const pending: Promise<unknown>[] = [];
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await snapshot(isolate(edge), "web:meteo", async () => ({ neuve: true }), (p) => pending.push(p), NOW);
    await Promise.all(pending);
    errors.mockRestore();
    expect(edge.reads.get("web:meteo")).toBe(1);
    expect((await edge.get("web:meteo"))!.value).toEqual({ neuve: true });
  });

  it("still explains everything when no data is there yet", () => {
    const page = homePage("https://rundata.re", null, NOW);
    expect(page).toContain("Se met à jour");
    expect(page).toContain("https://rundata.re/mcp");
    expect(page).toContain('<link rel="canonical" href="https://rundata.re/">');
    const ld = page.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1];
    expect(JSON.parse(ld).map((x: { "@type": string }) => x["@type"])).toEqual(["WebSite", "Organization", "SoftwareApplication"]);
    // Every category: a tile, and a link in the menu.
    for (const name of ["Météo", "Vigilance", "Mer", "Volcan", "Bus", "Qualité de l&#39;air", "Électricité", "Calendrier", "Services publics", "Terrain et risques"]) {
      expect(page).toContain(`${name}</`);
    }
    expect(page).toMatch(/<a class="k-[a-z-]+" href="\/electricite"><span class="kb">/);
    // The menu: every category, with its icon, the current one marked.
    expect(meteoPage("https://rundata.re", null, NOW)).toMatch(/<a class="k-meteo" href="\/meteo" aria-current="page"><span class="kb"><svg[^]*?<\/svg><\/span> <span class="gn">Météo<\/span><\/a>/);
    expect(placePage("https://rundata.re", pageOf("cilaos")!, null, NOW)).toMatch(/<a class="k-meteo" href="\/meteo" aria-current="page">/);
    expect(page).toMatch(/<a class="k-velos" href="\/velos"><span class="kb">/);
  });

  it("tells ChatGPT users how to refresh the list of tools it keeps, on /mcp, where the home page leads", () => {
    const page = connecteurPage("https://rundata.re");
    for (const words of ["<b>Des outils manquent ?</b>", "<b>Paramètres → Intégrations → Plugins</b>", "<b>Actualiser les outils</b>", "<b>Supprimer l'application</b>"]) expect(page).toContain(words);
  });

  it("carries the tags that link previews read", () => {
    const page = homePage("https://rundata.re", null, NOW);
    for (const tag of ['property="og:image" content="https://rundata.re/og.png?v=', 'property="og:image:width" content="1200"',
      'name="twitter:card" content="summary_large_image"', 'property="og:locale" content="fr_FR"']) expect(page).toContain(tag);
    expect(page.match(/<title>(.*?)<\/title>/)![1].length).toBeLessThanOrEqual(65);
    // The title names what people look for; the AI stays in the h1 and the description.
    expect(page).toContain("<title>La Réunion (974) en direct : météo, routes, rando, sorties</title>");
    expect(page).toContain('property="og:title" content="La Réunion (974) en direct : météo, routes, rando, sorties"');
    expect(page).toMatch(/name="description" content="[^"]*974/);
    for (const link of ["https://www.facebook.com/rundata.re", "https://www.instagram.com/rundata.re/", "https://www.threads.com/@rundata.re", "https://www.whatsapp.com/channel/0029VbEDFav5Ui2agqGyG63Q", "https://glama.ai/mcp/servers/rundata-re/rundata", "https://github.com/rundata-re/rundata", "https://www.data.gouv.fr/reuses/"]) expect(page).toContain(`href="${link}`);
  });

  it("keep every description within what search engines show", () => {
    const desc = (html: string) => html.match(/name="description" content="([^"]*)"/)![1].replace(/&#39;|&amp;|&quot;/g, "'");
    const pages = [homePage("https://rundata.re", null, NOW), seaPage("https://rundata.re", null, NOW), meteoPage("https://rundata.re", null, NOW),
      ...PAGES.map((p) => placePage("https://rundata.re", p, null, NOW))];
    for (const page of pages) expect(desc(page).length, desc(page)).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });
});

describe("place pages", () => {
  it("read the measurements, the sea and the forecast at the same time, not one after the other", async () => {
    // Each source answers in 40 ms. Read one after the other, a cold build of a coastal place's weather took the
    // measurements' time, then the sea's, then the forecast's: 4.8 s from here, with the FFVL's beacons alone at 1.8 s
    // (24/11/2026), past the 4 s a person waits (WAIT_MS).
    const seen: { url: string; start: number; end: number }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      overLimit();
      const start = performance.now();
      await new Promise((r) => setTimeout(r, 40));
      seen.push({ url: String(url), start, end: performance.now() });
      return upstream(String(url), init);
    });
    const p = pageOf("saint-paul")!;
    const built = await counted(PAGE_BUDGET, () => buildPlace(isolate(), p, NOW));
    expect(built.value.meteo).toBeDefined();
    expect(built.value.mer).toBeDefined();
    expect(built.value.prevision).toBeDefined();
    const first = (re: RegExp) => Math.min(...seen.filter((x) => re.test(x.url)).map((x) => x.start));
    const balises = seen.filter((x) => x.url.includes("data.gouv.fr/api/1/datasets/r/047b2ab9"));
    expect(balises.length).toBeGreaterThan(0);
    const mesures = Math.max(...balises.map((x) => x.end));
    expect(first(/marine-api\.open-meteo/)).toBeLessThan(mesures);
    expect(first(/air-quality-api\.open-meteo/)).toBeLessThan(mesures);
    expect(built.used).toBeLessThanOrEqual(PAGE_BUDGET);
  });

  it("one per commune and per famous place, all resolved", () => {
    expect(PAGES.filter((p) => p.commune)).toHaveLength(24);
    expect(pageOf("cilaos")?.place.nom).toBe("Cilaos");
    expect(pageOf("piton-de-la-fournaise")?.place.altitude_m).toBeGreaterThan(2000);
    expect(new Set(PAGES.map((p) => p.slug)).size).toBe(PAGES.length);
  });

  it("show the measurement and the labelled forecast cold within the budget, and warm from one read", async () => {
    const edge = new EdgeLike();
    const cold = await serve(isolate(edge), "/meteo/cilaos");
    expect(cold.text).toContain("<h1>Météo à Cilaos</h1>");
    expect(cold.text).toContain("Dernière mesure près de Cilaos");
    expect(cold.text).not.toContain("Température de la mer à Cilaos");
    expect(cold.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(cold.refused).toBe(0);
    // Cold, the budget holds the stations and the forecast too (FORECAST_MIN_LEFT in web/data.ts no longer bites).
    expect(cold.text).toContain("Prévision, pas une mesure");
    const next = await counted(PAGE_BUDGET, () => buildPlace(isolate(edge), pageOf("cilaos")!, NOW));
    expect(next.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect((await next.settled()).refused).toBe(0);
    const built = placePage("https://rundata.re", pageOf("cilaos")!, { value: next.value, fetchedAt: NOW, stale: false }, NOW);
    expect(built).toContain("Dernière mesure près de Cilaos");
    expect(built).toContain("Prévision, pas une mesure");
    // The UV index of each day, from its own forecast (CAMS), credited with the others.
    expect(built).toMatch(/<p>UV : \d+ \((faible|modéré|élevé|très élevé|extrême)\)<\/p>/);
    expect(built).toContain("Indice UV du modèle du service Copernicus");
    const warm = await serve(isolate(edge), "/meteo/cilaos");
    // Its copy, the vigilance, the hikers' page's copy for the state of the hikes around, and the volcano's banner.
    expect(warm.used).toBeLessThanOrEqual(4);
  });

  it("says above the figure a measure older than 90 min at the view, with its day and time, never its age", () => {
    // The copy built at 10:00 with a measure of 9:54 (06:00Z), read at once and 2 h later.
    const station = { station: "Cilaos", source: "Météo-France", altitude_m: 1197, heure_mesure: "22/10 09:54", age_min: 6, mesures: { temperature: "17,2 °C" }, avertissements: [] };
    const page = (now: Date) => placePage("https://rundata.re", pageOf("cilaos")!, { value: { meteo: { resume: "", stations: [station], sources: [] } }, fetchedAt: NOW, stale: false } as never, now);
    const note = "<p class=\"note\">Dernière mesure lue à la station Cilaos : le 22/10 à 09:54. Ce n&#39;est pas le temps qu&#39;il fait maintenant.</p><div class=\"now\">";
    expect(page(NOW)).not.toContain("Dernière mesure lue");
    // 90 min exactly: not yet.
    expect(page(new Date(NOW.getTime() + 84 * 60_000))).not.toContain("Dernière mesure lue");
    expect(page(new Date(NOW.getTime() + 2 * 3600_000))).toContain(note);
    expect(page(new Date(NOW.getTime() + 2 * 3600_000))).not.toMatch(/Dernière mesure lue[^<]*il y a/);
  });

  it("give the sea temperature on the coast", async () => {
    const { text, used, refused } = await serve(isolate(), "/meteo/saint-leu");
    expect(text).toContain("Température de la mer à Saint-Leu");
    expect(used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(refused).toBe(0);
  });

  it("answer an unknown place with a 404 that links to the others", async () => {
    const r = (await site(html("/meteo/paris"), isolate(), () => {}, NOW))!;
    expect(r.status).toBe(404);
    const text = await r.text();
    expect(text).toContain('href="/meteo/saint-denis"');
    expect(text).toContain('<ul class="chips"><li><a href="/meteo">Météo</a></li>');
  });
});

describe("commune pages", () => {
  it("give every category for the commune, cold within the limit, warm from a few reads", async () => {
    const edge = new EdgeLike();
    const cold = await serve(isolate(edge), "/communes/saint-leu");
    expect(cold.r.status).toBe(200);
    expect(cold.text).toContain(`<h1>Saint-Leu\u00a0: la fiche de la commune</h1>`);
    expect(cold.text).toContain(`<p class="pill">Fiche de la commune</p>`);
    expect(cold.text).toContain(`<title>Saint-Leu, La Réunion (974)\u00a0: mairie, écoles, élections</title>`);
    expect(cold.text).toContain(`<p class="hook">La fiche de Saint-Leu\u00a0: la mairie, les écoles, les médecins, les élections, le logement, et les données du moment.</p>`);
    expect(cold.text).not.toMatch(/sur une (seule )?page/);
    expect(cold.text).toMatch(/<h3><a href="\/meteo\/saint-leu">Météo<span class="sr"> à Saint-Leu<\/span><\/a><\/h3><p class="tv">\d+(,\d)?\u00a0°C<\/p>/);
    // The zone of Météo-France named, never the commune coloured, and « Vigilance » said once.
    expect(cold.text).toMatch(/<h3><a href="[^"]+">Vigilance(<span class="sr">[^<]*<\/span>)?<\/a><\/h3><p class="tv">Zone Ouest[ \u00a0]: /);
    expect(cold.text).toContain("Saint-Leu est dans cette zone de Météo-France");
    expect(cold.text).toMatch(/<h3>Mairie<\/h3><p class="tv">(Ouverte|Fermée) à[ \u00a0]\d\d:\d\d<\/p>/);
    expect(cold.text).toContain("Mer"); // on the coast
    // Its description says its role, the lasting record, within 160 characters.
    const meta = cold.text.match(/<meta name="description" content="([^"]*)"/)![1];
    expect(meta.replace(/\u00a0/g, " ")).toBe("Saint-Leu (La Réunion, 974) : la mairie et ses horaires, les écoles, les médecins, les élections, le logement ; météo, air et bus en direct.");
    expect(meta.length).toBeLessThanOrEqual(160);
    expect(cold.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(cold.refused).toBe(0);
    const warm = await serve(isolate(edge), "/communes/saint-leu");
    expect(warm.text).toMatch(/<h3>Mairie<\/h3><p class="tv">(Ouverte|Fermée) à[ \u00a0]\d\d:\d\d<\/p>/);
    // One read per tile's copy, the hikes, the outings and the open public tenders included, and the volcano's banner.
    expect(warm.used).toBeLessThanOrEqual(19);
  });

  it("have their day on a page of its own, cold within the limit, warm from a few reads", async () => {
    const edge = new EdgeLike();
    const cold = await serve(isolate(edge), "/aujourdhui/saint-leu");
    console.log("DEBUG used", cold.used, (cold.text.match(/<section[^>]*>[^]{0,300}/g) ?? []).slice(0, 3).join("\n---\n"));
    expect(cold.r.status).toBe(200);
    expect(cold.text).toContain("<h1>La journée à Saint-Leu</h1>");
    expect(cold.text).toContain('<link rel="canonical" href="https://rundata.re/aujourdhui/saint-leu">');
    expect(cold.text).toContain('href="/communes/saint-leu"');
    // The weather is built at once; the rest only read, and named with its page while it has no copy.
    expect(cold.text).toMatch(/mesurés le \d\d\/\d\d à\u00a0\d\d:\d\d par la station/);
    expect(cold.text).toContain("<span class=\"ident\">rundata.re</span> ne mesure pas les bouchons");
    expect(cold.text).toMatch(/Pas de copie récente pour\u00a0: .*<a href="\/coupures-eau\/saint-leu">coupures d&#39;eau<\/a>/);
    expect(cold.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(cold.refused).toBe(0);
    // Another isolate: a read for each copy and the vigilance, and the oldest copy missing brought up to date when it fits.
    const warm = await serve(isolate(edge), "/aujourdhui/saint-leu");
    expect(warm.used).toBeLessThanOrEqual(20);
    expect((await serve(isolate(), "/aujourdhui/maido")).r.status).toBe(404);
    expect((await serve(isolate(edge), "/communes/saint-leu")).text).toContain('<a class="btn glass" href="/aujourdhui/saint-leu">La journée à Saint-Leu\u00a0: eau, vigilance, météo, sorties\u00a0→</a>');
    // Without a commune: the list of the communes, to the address it had always.
    const bare = await serve(isolate(), "/aujourdhui");
    expect(bare.r.status).toBe(301);
    expect(bare.r.headers.get("location")).toBe("/communes");
    expect((await serve(isolate(), "/aujourdhui/")).r.headers.get("location")).toBe("/communes");
  });

  it("leave the sea out in the Hauts, and only exist for the 24 communes", async () => {
    const { text } = await serve(isolate(), "/communes/cilaos");
    expect(text).not.toContain(`<h3><a href="/mer">Mer</a></h3>`);
    for (const path of ["/communes/maido", "/communes/paris"]) {
      expect((await site(html(path), isolate(), () => {}, NOW))!.status).toBe(404);
    }
  });

  it("give every station of the list a page, the CIRAD's too, before the place pages of /meteo", async () => {
    expect((await site(html("/meteo/station/00000000"), isolate(), () => {}, NOW))!.status).toBe(404);
    const r = (await site(html("/meteo/station/97418110"), isolate(), () => {}, NOW))!;
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("<h1>Gillot <span class=\"n974\">aéroport</span></h1>");
    const cirad = STATIONS.find((s) => / - CIRAD$/.test(s.nom))!;
    const c = (await site(html(`/meteo/station/${cirad.id}`), isolate(), () => {}, NOW))!;
    expect(c.status).toBe(200);
    expect(await c.text()).toContain(`<h1>${esc(cirad.nom.replace(/ - CIRAD$/, ""))} <span class="n974">CIRAD</span></h1>`);
  });

  it("are listed by zone, and linked from the menu, the home page and the weather pages", async () => {
    const list = (await serve(isolate(), "/communes")).text;
    expect(list.match(/<li><a href="\/communes\/[a-z-]+"/g)).toHaveLength(24);
    expect(list).toContain(`<a class="k-communes" href="/communes" aria-current="page">`);
    expect(homePage("https://rundata.re", null, NOW)).toContain(`href="/communes/saint-paul"`);
    expect((await serve(isolate(), "/meteo/saint-paul")).text).toContain(`href="/communes/saint-paul"`);
    // Its water, on its own page.
    expect((await serve(isolate(), "/communes/saint-paul")).text).toContain(`<h3><a href="/coupures-eau/saint-paul">Eau</a></h3>`);
  });
});

describe("what crawlers and previews fetch", () => {
  it("serves /chiffres from the code before any copy, its counts of the sources left out", async () => {
    const r = await handle(new Request("https://rundata.re/chiffres"), isolate());
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain("<h1><span class=\"ident\">rundata.<wbr class=\"adr\">re</span> en chiffres</h1>");
    expect(html).toContain("sources publiques lues");
    expect(html).not.toContain("stations météo lues");
  });

  it("robots.txt points to the sitemap, which lists every page", async () => {
    const robots = await (await handle(new Request("https://rundata.re/robots.txt"), isolate())).text();
    expect(robots).toContain("Sitemap: https://rundata.re/sitemap.xml");
    const map = await (await handle(new Request("https://rundata.re/sitemap.xml"), isolate())).text();
    // Only the pages of the list (web/sitemap-gardees.ts, counted in test/sitemap-liste.test.ts):
    // the head pages, the 24 communes, their water where the page is indexable, and the trails, hikes and places people
    // look for. Less /feux, with no FIRMS key here, /entreprises, not announced, and /alertes while the alerts are
    // closed. No weather station's page, no stop's.
    expect(map.match(/<loc>/g)).toHaveLength(SITEMAP_NOMBRE - 2 - (alertesEnLigne() ? 0 : 1));
    expect(map).not.toContain("<loc>https://rundata.re/meteo/station/97418110</loc>");
    expect(map).not.toContain("<loc>https://rundata.re/bus/arret/");
    expect(map).toContain("<loc>https://rundata.re/enfants</loc>");
    expect(map).toContain("<loc>https://rundata.re/sites-sans-reponse</loc>");
    expect(map).toContain("<loc>https://rundata.re/chiffres</loc>");
    expect(map).toContain("<loc>https://rundata.re/randonnees/mafate</loc>");
    expect(map).toContain("<loc>https://rundata.re/sentiers/chemin-de-la-riviere-des-remparts</loc>");
    expect(map).toContain("<loc>https://rundata.re/communes</loc>");
    expect(map).toContain("<loc>https://rundata.re/communes/saint-paul</loc>");
    expect(map).toContain("<loc>https://rundata.re/meteo</loc>");
    expect(map).toContain("<loc>https://rundata.re/volcan</loc>");
    expect(map).toContain("<loc>https://rundata.re/bornes</loc>");
    expect(map).toContain("<loc>https://rundata.re/confidentialite</loc>");
    expect(map).toContain("<loc>https://rundata.re/baignade</loc>");
    expect(map).toContain("<loc>https://rundata.re/nouveautes</loc>");
    expect(map).toContain("<loc>https://rundata.re/vigilance</loc>");
    expect(map).toContain("<loc>https://rundata.re/meteo/maido</loc>");
  });

  it("serves the privacy policy and the terms, linked from every page's footer", async () => {
    for (const path of ["/confidentialite", "/conditions"]) {
      const r = await handle(new Request(`https://rundata.re${path}`), isolate());
      expect(r.status).toBe(200);
      const html = await r.text();
      expect(html).toContain(`<link rel="canonical" href="https://rundata.re${path}">`);
      expect(html).toContain('href="/confidentialite"');
      expect(html).toContain('<span class="adrweb">contact@<wbr class="adr">rundata.<wbr class="adr">re</span>');
    }
  });

  it("says the service is free, not that it is non-commercial, in the terms", async () => {
    const html = await (await handle(new Request("https://rundata.re/conditions"), isolate())).text();
    expect(html).toContain("<span class=\"ident\">rundata.re</span> est un service gratuit\u00a0: un site et un connecteur MCP");
    expect(html).not.toContain("non commercial");
  });

  // Files of public/, served by Cloudflare before the Worker (no request billed), with the headers of public/_headers.
  const asset = (path: string) => new Uint8Array(readFileSync(new URL(`../public${path}`, import.meta.url)));
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");

  it("has a 1200×630 PNG for link previews, and the flag as favicon", async () => {
    const png = asset("/og.png");
    expect(png.length).toBeLessThan(300_000);
    const view = new DataView(png.buffer);
    expect([view.getUint32(0), view.getUint32(16), view.getUint32(20)]).toEqual([0x89504e47, 1200, 630]);
    expect(headers).toContain("/og.png\n  Cache-Control: public, max-age=604800\n");
    // Not in the Worker any more: Cloudflare answers before it.
    expect(await site(new Request("https://rundata.re/og.png"), new Cache(), () => {})).toBeNull();
    const icon = await handle(new Request("https://rundata.re/favicon.svg"), isolate());
    expect(await icon.text()).toContain("#e3262d");
  });

  it("lays the island's relief under the hero map, a WebP kept for good, light on a phone", async () => {
    const page = homePage("https://rundata.re", null);
    // The full file named in the page, the home page's first screen: wider than the light one even on a phone, which
    // the script would replace after the load (RELIEF_SCRIPT). Any other map: no file in the page, the script names it.
    expect(page).toMatch(new RegExp(`<image data-relief width="1000"[^>]* href="${RELIEF_PATH}"/>`));
    expect(page).not.toContain(RELIEF_LEGER);
    expect(page).not.toMatch(/<image href="\/relief-/);
    expect(page).toContain(RELIEF_SCRIPT);
    const other = islandMap({ label: "La Réunion" });
    expect(other).toContain('<image data-relief width="1000"');
    expect(other).not.toContain("/relief-");
    for (const [path, most] of [[RELIEF_PATH, 250_000], [RELIEF_LEGER, 60_000]] as const) {
      const webp = asset(path);
      expect(new TextDecoder().decode(webp.slice(8, 12))).toBe("WEBP");
      expect(webp.length).toBeLessThan(most);
      expect(await site(new Request(`https://rundata.re${path}`), new Cache(), () => {})).toBeNull();
    }
    // The light one as wide as RELIEF_SCRIPT says (VP8 or VP8L header: the width is read where each format keeps it).
    const light = asset(RELIEF_LEGER);
    const chunk = new TextDecoder().decode(light.slice(12, 16));
    const width = chunk === "VP8X" ? 1 + (light[24] | (light[25] << 8) | (light[26] << 16)) : chunk === "VP8 " ? (light[26] | (light[27] << 8)) & 0x3fff : 1 + ((light[21] | (light[22] << 8)) & 0x3fff);
    expect(width).toBe(RELIEF_LEGER_W);
    expect(headers).toContain("/relief-*\n  Cache-Control: public, max-age=31536000, immutable\n");
  });

  it("has the headings' font where the pages ask for it, kept for good", async () => {
    const woff2 = asset(FONT_PATH);
    expect(new TextDecoder().decode(woff2.slice(0, 4))).toBe("wOF2");
    expect(woff2.length).toBeLessThan(80_000);
    expect(headers).toContain("/font/*\n  Cache-Control: public, max-age=31536000, immutable\n");
    expect(await site(new Request(`https://rundata.re${FONT_PATH}`), new Cache(), () => {})).toBeNull();
  });

  it("keeps the demonstration video for the ChatGPT plugin review at an unlisted address, not indexed", async () => {
    const [name, ...others] = readdirSync(new URL("../public/demo/", import.meta.url));
    expect(others).toEqual([]);
    const mp4 = asset(`/demo/${name}`);
    // Named after its content, as public/presse/: a new video gets a new address.
    expect(name).toBe(`rundata-re-chatgpt.${createHash("sha256").update(mp4).digest("hex").slice(0, 10)}.mp4`);
    expect(new TextDecoder().decode(mp4.slice(4, 8))).toBe("ftyp");
    expect(mp4.length).toBeLessThan(5_000_000);
    expect(headers).toContain("/demo/*\n  Cache-Control: public, max-age=31536000, immutable\n  X-Content-Type-Options: nosniff\n  X-Robots-Tag: noindex\n");
    expect(await site(new Request(`https://rundata.re/demo/${name}`), new Cache(), () => {})).toBeNull();
    const map = await (await handle(new Request("https://rundata.re/sitemap.xml"), isolate())).text();
    expect(map).not.toContain("/demo/");
  });

  it("serves the stylesheet apart, kept a year at its address, and no page copies it any more", async () => {
    const page = homePage("https://rundata.re", null);
    expect(page).toContain(`<link rel="stylesheet" href="${STYLE_PATH}">`);
    expect(page).not.toContain("<style");
    expect(STYLE_PATH).toMatch(/^\/style-[0-9a-z]+\.css$/);
    const res = await handle(new Request(`https://rundata.re${STYLE_PATH}`), isolate());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe(CSS);
    // A page of an earlier version (a copy kept offline, a version still rolling out) gets today's, a few minutes only.
    const old = await site(new Request("https://rundata.re/style-0.css"), new Cache(), () => {});
    expect(old!.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await old!.text()).toBe(CSS);
    // Its addresses, the font's and the contour lines' (web/fonds.ts), are absolute: read the same from the file as from the page.
    // A fragment alone (the home map's glow, url(#hm-glow)) names an element of the page, not a file.
    expect([...CSS.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]).filter((u) => !u.startsWith("#"))).toEqual([FONT_PATH, MOTIF_PATH, MOTIF_PATH]);
  });

  it("gives command-line clients one line and crawlers the page, both named rundata.re, the footer's version led to the news", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    const curl = await handle(new Request("https://rundata.re/", { headers: { "user-agent": "curl/8.5", accept: "*/*" } }), new Cache());
    expect(await curl.text()).toBe(`rundata.re ${VERSION} — serveur MCP de La Réunion (974), en direct.\nPoint d'accès MCP : https://rundata.re/mcp\n`);
    const bot = await handle(new Request("https://rundata.re/", { headers: { "user-agent": "Googlebot/2.1", accept: "*/*" } }), new Cache());
    expect(bot.headers.get("content-type")).toContain("text/html");
    const html = await bot.text();
    expect(html).toContain(`<p><span class="ident">rundata.re</span>, version <a href="/nouveautes">${VERSION}</a> · `);
    expect(html).not.toContain("reunion-temps-reel");
  });
});

describe("page data", () => {
  it("builds a place's copy again a minute on when it lacks its forecast, not after five", async () => {
    let t = NOW.getTime();
    const cache = new Cache(new TieredStore(new MemoryStore(), new MemoryStore()), () => t, false);
    let builds = 0;
    // Cold, the forecast did not fit; every later build has it.
    const build = async () => (builds++ ? { meteo: {}, prevision: { jours: [] } } : { meteo: {} });
    const view = async () => {
      const pending: Promise<unknown>[] = [];
      const got = await snapshot(cache, "web:lieu:essai", build, (p) => pending.push(p), new Date(t), undefined, false, withoutForecast);
      await Promise.all(pending);
      return got;
    };
    expect((await view())!.value).not.toHaveProperty("prevision");
    // Thirty seconds on: as it is.
    t += 30_000;
    await view();
    expect(builds).toBe(1);
    // A minute and a half on: built again after the response, and the next view has the forecast.
    t += 60_000;
    await view();
    expect(builds).toBe(2);
    expect((await view())!.value).toHaveProperty("prevision");
    // Complete, it waits the usual five minutes.
    t += 90_000;
    await view();
    expect(builds).toBe(2);
  });

  /**
   * A build too long for the wait of a view, ended only when the test lets it go: the wait runs out first whatever the
   * load of the machine. A build of 30 ms against a wait of 5 ms lost that race once in a full run (25/12/2026), the
   * machine busy between the start of the build and the start of the wait.
   */
  function held<T>(value: T) {
    let release!: () => void;
    const open = new Promise<void>((r) => (release = r));
    return { build: async () => (await open, value), release };
  }

  it("is sent without its live block when it takes too long, and finished in the background", async () => {
    const c = new Cache(new MemoryStore(), () => NOW.getTime());
    const later: Promise<unknown>[] = [];
    const { build, release } = held(42);
    expect(await snapshot(c, "k", build, (p) => later.push(p), NOW, 5)).toBeNull();
    release();
    await Promise.all(later);
    expect((await snapshot(c, "k", build, () => {}, NOW, 5))?.value).toBe(42);
  });

  it("built before its family's revision was raised, is served at once at the first view after the deploy, built again behind", async () => {
    const store = new MemoryStore();
    // Stamped with a revision older than any in web/revisions.ts.
    await store.put("web:agenda", { value: "ancienne", fetchedAt: NOW.getTime() - 60_000, version: "rendu-0" });
    const c = new Cache(store, () => NOW.getTime(), false, undefined, "2.0.0");
    const later: Promise<unknown>[] = [];
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect((await snapshot(c, "web:agenda", async () => "nouvelle", (p) => later.push(p), NOW))?.value).toBe("ancienne");
    log.mockRestore();
    await Promise.all(later);
    expect((await snapshot(c, "web:agenda", async () => "autre", () => {}, NOW))?.value).toBe("nouvelle");
    // The daily check of the sources waits for the new drawing.
    await store.put("web:agenda", { value: "ancienne", fetchedAt: NOW.getTime() - 60_000, version: "rendu-0" });
    const check = new Cache(store, () => NOW.getTime(), false, undefined, "2.0.0");
    expect((await snapshot(check, "web:agenda", async () => "nouvelle", () => {}, NOW, undefined, true))?.value).toBe("nouvelle");
  });

  // 29/10/2026: « L'actualité se charge : rechargez la page » on /actualites at the first view after the deploy of #471,
  // which raised its revision, its copy of 3 minutes before still there.
  describe("built again after a deploy, too long for the wait", () => {
    /** A view of a page whose copy, if any, is `ageMs` old and stamped `version`, then the view after its build. */
    async function views(ageMs?: number, version?: string) {
      const store = new MemoryStore();
      if (ageMs != null) await store.put("web:lieu:essai", { value: "ancienne", fetchedAt: NOW.getTime() - ageMs, ...(version && { version }) });
      const c = new Cache(store, () => NOW.getTime(), false, undefined, "2.0.0");
      const later: Promise<unknown>[] = [];
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const { build, release } = held("nouvelle");
      const first = await snapshot(c, "web:lieu:essai", build, (p) => later.push(p), NOW, 5);
      const said = log.mock.calls.map((x) => String(x[0])).filter((x) => x.startsWith("copie ancienne"));
      log.mockRestore();
      release();
      await Promise.all(later);
      return { first, said, next: (await snapshot(c, "web:lieu:essai", build, () => {}, NOW, 5))?.value };
    }

    it("serves the copy of another revision as it is, said in the log and not kept, its build going on behind", async () => {
      const { first, said, next } = await views(3 * 60_000, "rendu-0");
      expect(first).toMatchObject({ value: "ancienne", outdated: true });
      // Its time, as the page says it (« Mis à jour à … »): the copy's, not the view's.
      expect(first!.fetchedAt.getTime()).toBe(NOW.getTime() - 3 * 60_000);
      expect(htmlFor(first)["cache-control"]).toBe("no-store");
      expect(said).toEqual([`copie ancienne servie pendant la construction : web:lieu:essai, révision rendu-0→${stampOf("web:lieu:essai", "2.0.0")}, âge 3 min`]);
      expect(next).toBe("nouvelle");
      // A copy written before the stamps were kept: the same, said « sans ».
      expect((await views(20 * 60_000)).said).toEqual([`copie ancienne servie pendant la construction : web:lieu:essai, révision sans→${stampOf("web:lieu:essai", "2.0.0")}, âge 20 min`]);
      // A page from its own fresh copy is kept, as before.
      expect(htmlFor({ value: 1, fetchedAt: NOW, stale: false })["cache-control"]).toBe("public, max-age=60");
    });

    it("does not serve a copy more than 24 hours old: what its page says in the present would be wrong", async () => {
      for (const version of ["rendu-0", stampOf("web:lieu:essai", "2.0.0")]) {
        const { first, said, next } = await views(25 * 3600_000, version);
        expect(first, version).toBeNull();
        expect(said).toEqual([]);
        expect(next).toBe("nouvelle");
      }
    });

    it("says the page is loading when there is no copy at all, as before", async () => {
      const { first, said, next } = await views();
      expect(first).toBeNull();
      expect(said).toEqual([]);
      expect(next).toBe("nouvelle");
    });
  });

  it("is waited for by the fetchers of AI assistants and search engines, not by people", () => {
    const ua = (a: string) => new Request("https://rundata.re/", { headers: { "user-agent": a } });
    expect(isReader(ua("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot"))).toBe(true);
    expect(isReader(ua("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)"))).toBe(true);
    expect(isReader(ua("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"))).toBe(false);
  });

  it("is waited for by the assistants' fetchers and their search robots, not by the crawlers that train a model", () => {
    const ua = (a: string) => new Request("https://rundata.re/", { headers: { "user-agent": a } });
    for (const a of [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
      "meta-externalfetcher/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
    ])
      expect(isReader(ua(a)), a).toBe(true);
    for (const a of [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.1; +https://openai.com/gptbot)",
      "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
    ])
      expect(isReader(ua(a)), a).toBe(false);
  });

  it("is refreshed before the answer for an AI assistant, after it for a person", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    let n = 0;
    const build = async () => ++n;
    await snapshot(c, "k", build, () => {}, new Date(t));
    t += 10 * 60_000;
    expect((await snapshot(c, "k", build, () => {}, new Date(t), 1000, true))?.value).toBe(2);
  });

  it("is served old and refreshed after the response", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    let n = 0;
    const build = async () => ++n;
    await snapshot(c, "k", build, () => {}, new Date(t));
    t += 10 * 60_000;
    const later: Promise<unknown>[] = [];
    expect((await snapshot(c, "k", build, (p) => later.push(p), new Date(t)))?.value).toBe(1);
    await Promise.all(later);
    expect((await snapshot(c, "k", build, () => {}, new Date(t)))?.value).toBe(2);
  });
});

describe("vigilance and sea pages", () => {
  async function vigilanceSample() {
    const zip = fixture("vigilance_om.zip");
    const files = await unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer, (n) => n.endsWith("_FMEE_.txt"));
    return mf.parse(JSON.parse(files.get("CDPV95_FMEE_.txt")!), JSON.parse(files.get("CDPV96_FMEE_.txt")!));
  }

  it("shows the vigilance zone by zone, without a banner when all is green", async () => {
    const { r, text, used, refused } = await serve(isolate(), "/vigilance");
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(text).toContain("Pas d'alerte cyclonique");
    expect(text).toContain("Votre commune est dans quelle zone");
    expect(text).toContain("Sud-Est");
    expect(text).toContain("Ce que dit Météo-France");
    // A title of two phenomena goes to the next line after its « / » at 200 %, not inside « Orages ».
    expect(text).toContain("<h3>Fortes pluies/<wbr>Orages</h3>");
    expect(text).not.toContain('class="alerte');
    expect(used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(refused).toBe(0);
  });

  it("puts a banner on every page while something is above green", async () => {
    const v = structuredClone(await vigilanceSample());
    v.zones[mf.ISLAND][mf.CYCLONE] = [{ couleur: 3, debut: "2026-10-22T00:00:00Z" }];
    const a = alerteOf(v, NOW)!;
    expect(a).toEqual({ couleur: 3, texte: expect.stringContaining("ALERTE CYCLONIQUE orange"), ecoles: true, court: { cyclone: 3, prevue: false } });
    expect(homePage("https://rundata.re", null, NOW, a)).toContain('<div class="alerte vg vg3" data-court role="status">');
    // On a phone, one line to /vigilance; the sentence stays for wider screens.
    expect(homePage("https://rundata.re", null, NOW, a)).toContain('<a class="ligne" href="/vigilance"><span aria-hidden="true">⚠</span><span class="txt">Alerte cyclonique orange du préfet</span><span aria-hidden="true">→</span></a><a class="ligne" href="/ecoles-cyclone"><span class="txt">Écoles et crèches fermées</span><span aria-hidden="true">→</span></a><div class="wrap">');
    expect(homePage("https://rundata.re", null, NOW, a)).toContain('<a href="/ecoles-cyclone">Écoles fermées →</a>');
    const page = vigilancePage("https://rundata.re", { value: v, fetchedAt: NOW, stale: false }, NOW, a);
    expect(page).toContain("Alerte cyclonique orange");
    expect(page).not.toContain("Voir la vigilance zone par zone");
    v.zones[mf.ISLAND][mf.CYCLONE] = [];
    v.zones["VIGI974-12"][12] = [{ couleur: 2, debut: "2026-10-22T00:00:00Z" }];
    expect(alerteOf(v, NOW)?.texte).toBe("Vigilance Météo-France : jaune fortes pluies / orages (Est).");
    expect(alerteOf(v, NOW)?.court).toEqual({ couleur: "jaune", phenomenes: ["Fortes pluies / orages"], zones: [mf.ZONES["VIGI974-12"]] });
    // The worst colour's phenomena and zones only, each once.
    v.zones["VIGI974-11"] = { 12: [{ couleur: 2, debut: "2026-10-22T00:00:00Z" }], 1: [{ couleur: 1, debut: "2026-10-22T00:00:00Z" }] };
    expect(alerteOf(v, NOW)?.court).toMatchObject({ couleur: "jaune", phenomenes: ["Fortes pluies / orages"] });
    expect(new Set((alerteOf(v, NOW)?.court as { zones: string[] }).zones)).toEqual(new Set([mf.ZONES["VIGI974-11"], mf.ZONES["VIGI974-12"]]));
  });

  it("never says « 2 jours de retard »: a measure appears the next day at the earliest, later on cloudy days", async () => {
    const sea = (await serve(isolate(), "/mer")).text;
    expect(sea).toContain("publiée au plus tôt le lendemain");
    const place = (await serve(isolate(), "/meteo/saint-leu")).text;
    expect(place).toContain("du jour indiqué (une mesure paraît au plus tôt le lendemain)");
    for (const said of [sea, place, SEA_COVERAGE]) expect(said).not.toMatch(/jours? de (retard|décalage)/);
  });

  it("gives the sea temperature beach by beach, and the swell forecast apart", async () => {
    // The satellites' grids, which the scheduled event shares.
    const edge = new EdgeLike();
    await edge.put(SATELLITES, { value: (await counted(PAGE_BUDGET, () => buildSatellites(isolate(), NOW))).value, fetchedAt: NOW.getTime() });
    const cache = isolate(edge);
    const { text, used, refused } = await serve(cache, "/mer");
    expect(text).toContain("La mer à La Réunion\u00a0: température, houle et marée");
    expect(text).toMatch(/<title>Mer\u00a0: houle, température de l(&#39;|')eau, marée · La Réunion \(974\)<\/title>/);
    expect(text).toContain("Boucan-Canot");
    expect(text).toContain('href="/meteo/saint-paul"');
    expect(text).toMatch(/\d+,\d °C/);
    // The swell: labelled a forecast, on each beach's line, and on the map in the estimates' colour.
    const plages = text.slice(text.indexOf('id="h-plages"'), text.indexOf("</details>", text.indexOf('id="h-plages"')));
    expect(plages.match(/houle prévue /g)).toHaveLength(14);
    expect(plages).toMatch(/houle prévue \d+(,\d)?\u202fm vers \d+\u00a0h, jusqu'à\u00a0\d+(,\d)?\u202fm /);
    expect(used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(refused).toBe(0);
    // A coastal commune's tile says it too, from the same copy.
    const saintLeu = await serve(cache, "/communes/saint-leu");
    expect(saintLeu.text).toMatch(/houle prévue\u00a0: \d+(,\d)?\u202fm/);
  });
});

describe("a commune's RSS feed", () => {
  /** The feed as a reader gets it: the subrequests of the response alone, then the work left for after it. */
  async function feed(cache: Cache, path: string) {
    const pending: Promise<unknown>[] = [];
    const { value, used } = await counted(PAGE_BUDGET, () => site(html(path), cache, (p) => pending.push(p), NOW));
    const text = await value!.text();
    await Promise.all(pending);
    return { r: value!, text, used };
  }
  const answer = (value: unknown) => async () => value;

  it("is read from the pages' copies, never built for the feed, and kept a few minutes", async () => {
    const edge = new EdgeLike();
    // Cold: the vigilance as every page has it; the other copies are not there yet, so it is kept a minute only.
    const cold = await feed(isolate(edge), "/communes/saint-paul.rss");
    expect(cold.r.status).toBe(200);
    expect(cold.r.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8");
    expect(cold.r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(cold.text).toContain("<title>Saint-Paul : alertes · rundata.re</title>");
    expect(cold.text).not.toMatch(/Sentier fermé|Piton de la Fournaise/);

    // The pages' copies there (another isolate of the data center): read, and nothing else is fetched.
    const cache = isolate(edge);
    await cache.get("web:coupures", 300, answer({ resume: "", avis: [], couverture: "", a_savoir: "", sources: [], communes_suivies: [] }));
    await cache.get("web:randonnees", 300, answer({ randonnees: [], secteurs: [{ secteur: "Ouest", communes: ["Saint-Paul"], sentiers: [{ k: "s1", nom: "Sentier du Maïdo", commune: "Saint-Paul", communes: ["Saint-Paul"], km: 3, etat: "fermé", cause: "Éboulis", boucle: false, randonnees: [] }] }], lignes: [], fermes: 1, suivis: 1, sources: [] }));
    await cache.get("web:volcan", 300, answer({ resume: "", etat: { eruption_en_cours: false, niveau_orsec: "Alerte 1" }, avertissements: [], sources: [] }));
    vi.stubGlobal("fetch", async (url: string) => {
      throw new Error(`the feed fetched ${url}`);
    });
    const warm = await feed(cache, "/communes/saint-paul.rss");
    expect(warm.r.headers.get("cache-control")).toBe("public, max-age=300");
    expect(warm.text).toContain("<title>Sentier fermé : Sentier du Maïdo</title>");
    expect(warm.text).toContain("<title>Piton de la Fournaise : Alerte 1</title>");
    expect(warm.used).toBeLessThanOrEqual(4);
  });

  it("is announced on the commune's page and linked in its footer", async () => {
    const { text } = await serve(isolate(), "/communes/le-port");
    expect(text).toContain('<link rel="alternate" type="application/rss+xml" title="Le Port : alertes · rundata.re" href="/communes/le-port.rss">');
    expect(text).toContain('<a href="/communes/le-port.rss" title="À ajouter dans une application de lecture de flux (Feedly, NetNewsWire…)">🔔 Les alertes du Port par RSS</a>');
    // Only there.
    expect((await serve(isolate(), "/mer")).text).not.toContain("application/rss+xml");
  });

  it("has none for a place that is not a commune", async () => {
    expect((await feed(isolate(), "/communes/maido.rss")).r.status).toBe(404);
    expect((await feed(isolate(), "/communes/paris.rss")).r.status).toBe(404);
  });
});

describe("a copy the code can no longer read", () => {
  it("leaves the page without its live block, not kept, and builds the copy again after the response", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const cache = isolate();
    // A copy written by older code, fresh: the page would otherwise serve it as it is.
    await cache.get("web:mer", 3600, async () => ({ ancienne: true }));
    const { r, text } = await serve(cache, "/mer");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(text).toContain("</html>");
    expect(errors.mock.calls.some((c) => String(c[0]).startsWith("page /mer : rendu impossible"))).toBe(true);
    // Built again after the response: the next view has a copy it can read, and is kept again.
    expect((await cache.peek<object>("web:mer"))!.value).not.toHaveProperty("ancienne");
    const next = await serve(cache, "/mer");
    expect(next.r.headers.get("cache-control")).toBe("public, max-age=60");
    errors.mockRestore();
  });

  it("builds it again only once the response is given", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const cache = isolate();
    await cache.get("web:mer", 3600, async () => ({ ancienne: true }));
    const asked = vi.spyOn(cache, "get");
    const rebuilt = () => asked.mock.calls.filter((c) => c[0] === "web:mer" && c[1] === 0).length;
    const pending: Promise<unknown>[] = [];
    const { value, settled } = await counted(PAGE_BUDGET, async () => {
      const r = (await site(html("/mer"), cache, (p) => pending.push(p), NOW))!;
      await new Promise((t) => setTimeout(t, 20));
      return r;
    }, undefined, true);
    expect(value.headers.get("cache-control")).toBe("no-store");
    // Before the answer: the page's own reads only, its copy not built again.
    expect(rebuilt()).toBe(0);
    expect((await cache.peek<object>("web:mer"))!.value).toHaveProperty("ancienne");
    await settled();
    await Promise.all(pending);
    expect(rebuilt()).toBe(1);
    expect((await cache.peek<object>("web:mer"))!.value).not.toHaveProperty("ancienne");
    errors.mockRestore();
  });

  it("does the same on a page of many copies, the home page", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const cache = isolate();
    await cache.get("web:meteo", 3600, async () => ({ ancienne: true }));
    const { r, text } = await serve(cache, "/");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(text).toContain("</html>");
    expect(errors.mock.calls.some((c) => String(c[0]).startsWith("page / : rendu impossible"))).toBe(true);
    errors.mockRestore();
  });

  it("turns anything else that throws into a short page, never kept, and a line in the log", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = failed("/communes/saint-paul", new Error("champ absent"));
    expect(r.status).toBe(500);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.text()).toContain("Page indisponible pour un instant");
    expect(errors).toHaveBeenCalledWith(`erreur : /communes/saint-paul (version ${VERSION})`, expect.stringContaining("champ absent"));
    errors.mockRestore();
  });
});

describe("the maps lead to what they show", () => {
  const anchors = (page: string, prefix: string) =>
    [...(page.match(/<svg class="map[^]*?<\/svg>/g) ?? []).join("").matchAll(/<a class="(?:mk|zn|sp)(?: [^"]*)?" href="([^"]+)" aria-label="([^"]+)"/g)]
      .filter(([, href]) => href.startsWith(prefix))
      .map(([, href, label]) => ({ href, label }));
  const ids = (page: string) => new Set([...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));

  it("takes each station of the weather map and of the home page's island to its row on /meteo, which exists", async () => {
    const cache = isolate();
    const meteo = (await serve(cache, "/meteo")).text;
    const here = anchors(meteo, "#");
    // One marker per station, each to its row: every station that measured, not the tour alone.
    expect(here).toHaveLength(meteo.match(/<li class="st tgt"/g)!.length);
    expect(here.length).toBeGreaterThan(40);
    const rows = ids(meteo);
    expect(here.filter((a) => !rows.has(a.href.slice(1)))).toEqual([]);
    expect(here.filter((a) => !/^[^:]+\s·\s[\d\s]+m\s:\s.+, mesures du \d\d\/\d\d à \d\d:\d\d par .+, voir le détail$/.test(a.label))).toEqual([]);
    // The rows can be reached under the sticky header, and say so for a moment when reached.
    expect(meteo).toMatch(/<li class="st tgt" id="st-[a-z0-9-]+" /);

    const home = (await serve(cache, "/")).text;
    const there = anchors(home, "/meteo#");
    // The island's three temperature stations, once in each of its two layouts (phone and wide screen).
    expect(there).toHaveLength(6);
    expect(there.filter((a) => !rows.has(a.href.slice("/meteo#".length)))).toEqual([]);
  });

  it("shows the vigilance as Météo-France publishes it, without a map of the communes, and takes each of /communes to its page", async () => {
    const zip = fixture("vigilance_om.zip");
    const files = await unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer, (n) => n.endsWith("_FMEE_.txt"));
    const v = mf.parse(JSON.parse(files.get("CDPV95_FMEE_.txt")!), JSON.parse(files.get("CDPV96_FMEE_.txt")!));
    const page = vigilancePage("https://rundata.re", { value: v, fetchedAt: NOW, stale: false }, NOW);
    // Météo-France's display as it publishes it: no map of ours coloured commune by commune, its link at the head of the page.
    expect(page).not.toMatch(/<svg class="map/);
    expect(anchors(page, "#")).toEqual([]);
    expect(page.indexOf('<a href="https://vigilance.meteofrance.fr/fr/la-reunion" rel="noopener">Consulter le site officiel de Météo-France</a>')).toBeLessThan(page.indexOf('id="h-zones"'));
    // Its 5 land zones, phenomenon by phenomenon.
    const cards = ids(page);
    for (const z of ["z-nord", "z-est", "z-sud-est", "z-sud", "z-ouest"]) expect(cards.has(z)).toBe(true);
    // Green said only when Météo-France issued it on all the land, on the page and the home page's tile.
    expect(page).toContain("Aucune vigilance particulière à La Réunion");
    expect(vigilanceLive({ value: v, fetchedAt: NOW, stale: false }, NOW)?.valeur).toContain("vert");
    const bare = structuredClone(v);
    for (const z of ["VIGI974-11", "VIGI974-12", "VIGI974-13", "VIGI974-14", "VIGI974-15"]) delete bare.zones[z];
    const none = vigilancePage("https://rundata.re", { value: bare, fetchedAt: NOW, stale: false }, NOW);
    expect(none).not.toContain("Aucune vigilance particulière");
    expect(none).toContain('<p class="big vh">Pas de vigilance émise</p>');
    expect(vigilanceLive({ value: bare, fetchedAt: NOW, stale: false }, NOW)).toMatchObject({ valeur: "Pas de vigilance émise" });

    const communes = communesPage("https://rundata.re");
    // Each commune once: its name (carte-communes.ts), its shape left to the mouse.
    const links = anchors(communes, "/communes/");
    expect(links).toHaveLength(24);
    const slugs = new Set(PAGES.filter((p) => p.commune).map((p) => `/communes/${p.slug}`));
    expect(links.filter((a) => !slugs.has(a.href))).toEqual([]);
    expect(links.find((a) => a.href === "/communes/saint-pierre")?.label).toBe("Saint-Pierre, voir sa page");
  });

  it("keeps a map without links an image", () => {
    const place = placePage("https://rundata.re", pageOf("cilaos")!, null, NOW);
    expect(place).toMatch(/<svg class="map terrain" viewBox="[^"]+" role="img"/);
    expect(place).not.toMatch(/<svg class="map[^]*?<a class="(mk|zn)"[^]*?<\/svg>/);
  });
});
