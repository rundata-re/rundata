import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { counted } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { resolvePlace } from "../src/places/resolve.js";
import * as arome from "../src/providers/arome.js";
import * as ensemble from "../src/providers/ensemble.js";
import * as openmeteo from "../src/providers/openmeteo.js";
import * as uv from "../src/providers/uv.js";
import * as uvMf from "../src/providers/uv-mf.js";
import { readTiff } from "../src/tiff.js";
import { UpstreamError } from "../src/types.js";
import { AROME_WAIT_MS, MAXIMALES_AROME, UV_DEMAIN_ATTENDU, previsionMeteo } from "../src/tools/prevision.js";
import { dansLeWorker, horsWorker, meteoFrance } from "./contexte.js";

// Grids recorded from the AROME outre-mer run of 21/10/2026 18:00 UTC: the step starting 22/10 08:00 UTC
// (12:00 in Réunion), and the run's first hour for the terrain height.
const tif = (f: string) => readFileSync(new URL(`./fixtures/arome/${f}.tif`, import.meta.url));
const json = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const ensIle = () => ensemble.parse(json("openmeteo_ens_ile.json"), json("openmeteo_ens_meta.json").last_run_initialisation_time * 1000);
const RUN = new Date("2026-10-21T18:00:00Z");
const STEP = new Date("2026-10-22T08:00:00Z");
const NOW = new Date("2026-10-22T06:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const H = 3600_000;

// The hourly maximum, not recorded that day: the temperature of 12:00 raised by 1.5 °C at 13:00 and by 2 °C at 14:00.
const warmer = (by: number) => { const g = arome.parseGrid(tif("t2m")); return { ...g, values: g.values.map((v) => (v == null ? null : v + by)) }; };

const relief = () => arome.relief(arome.parseGrid(tif("ps")), arome.parseGrid(tif("pmsl")), arome.parseGrid(tif("t2m0")));

/** The run, its terrain and the one recorded step are cached; ECMWF for Cilaos too. */
async function offlineCache(listAgeMs = 0) {
  const store = new MemoryStore();
  const at = NOW.getTime();
  const listed = at - listAgeMs;
  await store.put("arome:calculs", { value: { liste: { value: [RUN.toISOString()], fetchedAt: listed } }, fetchedAt: listed });
  const bundle: Record<string, { value: unknown; fetchedAt: number }> = { relief: { value: arome.pack(relief()), fetchedAt: at } };
  const fields: [string, string, number][] = [["temperature", "t2m", 0], ["nuages", "cloud", 1], ["rafales", "gust", 2], ["pluie", "rain3h", 3], ["foudre", "lightning3h", 3]];
  for (const [field, file, h] of fields) {
    bundle[arome.gridKey(field, new Date(STEP.getTime() + h * H))] = { value: arome.pack(arome.parseGrid(tif(file))), fetchedAt: at };
  }
  bundle[arome.gridKey("maxi1", new Date(STEP.getTime() + H))] = { value: arome.pack(warmer(1.5)), fetchedAt: at };
  bundle[arome.gridKey("maxi2", new Date(STEP.getTime() + 2 * H))] = { value: arome.pack(warmer(2)), fetchedAt: at };
  await store.put(arome.bundleKey(RUN), { value: bundle, fetchedAt: at });
  await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: json("openmeteo_cilaos.json"), fetchedAt: at });
  await store.put("openmeteo:meta", { value: json("openmeteo_meta.json"), fetchedAt: at });
  await store.put("uv:ile", { value: uv.parse(json("cams_uv.json")), fetchedAt: at });
  await store.put(ensemble.KEY, { value: ensIle(), fetchedAt: at });
  return new Cache(store, () => at);
}

afterEach(() => {
  vi.unstubAllGlobals();
  meteoFrance({});
});

const noNetwork = () => vi.stubGlobal("fetch", async () => { throw new Error("no network in tests"); });

describe("readTiff", () => {
  it("reads the WCS grid: 27 × 23 points from 55.2 E, 20.85 S, every 0.025°", () => {
    const r = readTiff(tif("t2m"));
    expect(r).toMatchObject({ width: 27, height: 23, x0: 55.2 });
    expect(r.y0).toBeCloseTo(-20.85, 6);
    expect(r.dx).toBeCloseTo(0.025, 6);
    expect(r.values).toHaveLength(27 * 23);
    const v = r.values.filter((x): x is number => x != null);
    expect(Math.min(...v)).toBeGreaterThan(10); // °C, not Kelvin
    expect(Math.max(...v)).toBeLessThan(30);
  });
});

describe("relief", () => {
  it("finds the island's mountains from the pressure fields", () => {
    const z = relief();
    const max = Math.max(...z.values.map((v) => v ?? 0));
    expect(max).toBeGreaterThan(2000);
    expect(max).toBeLessThan(3100);
    expect(z.values[0]).toBeLessThan(20); // north-west corner, at sea
  });
});

describe("newestRun", () => {
  it("takes the latest run listed", () => {
    const caps = ["2026-10-21T12.00.00Z", "2026-10-21T18.00.00Z", "2026-10-21T06.00.00Z"]
      .map((r) => `<wcs:CoverageId>TEMPERATURE__SPECIFIC_HEIGHT_LEVEL_ABOVE_GROUND___${r}</wcs:CoverageId>`).join("");
    expect(arome.newestRun(caps)?.toISOString()).toBe("2026-10-21T18:00:00.000Z");
  });
});

describe("atPlace", () => {
  it("gives the hourly maximum of the step where it was read, brought to the place's altitude like the temperature", () => {
    const t2m = arome.parseGrid(tif("t2m"));
    const none = { nuages: null, rafales: null, pluie: null, foudre: null, base: null, sommet: null, maxi3: null };
    const d: arome.AromeData = {
      run: RUN,
      relief: relief(),
      steps: [
        { start: STEP, run: RUN, grids: { ...none, temperature: t2m, maxi1: warmer(1.5), maxi2: warmer(2) } },
        { start: new Date(STEP.getTime() + 3 * H), run: RUN, grids: { ...none, temperature: t2m, maxi1: null, maxi2: null } },
      ],
      later: 0,
    };
    const [noon, afternoon] = arome.atPlace(d, resolvePlace("Cilaos")!.lieu).hours;
    expect(noon.temperature_max! - noon.temperature!).toBeCloseTo(2, 1);
    expect(afternoon).not.toHaveProperty("temperature_max");
  });
});

describe("weatherCode", () => {
  it.each([
    [0, 10, 0, 0], [0, 90, 0, 3], [1, 90, 0, 61], [5, 90, 0, 63], [20, 100, 0, 65], [5, 90, 1, 95], [null, null, null, null],
  ])("rain %s mm, cloud %s %%, lightning %s → %s", (rain, cloud, lightning, code) => {
    expect(arome.weatherCode(rain, cloud, lightning)).toBe(code);
  });
});

describe("prevision_meteo with AROME", () => {
  it("answers this afternoon in Cilaos from AROME, ECMWF taking over the step not loaded", async () => {
    meteoFrance({ token: "test" });
    noNetwork();
    const r = body(await previsionMeteo(await offlineCache(), "Cilaos", "cet après-midi", NOW));
    expect(r.nature).toBe("prevision");
    // The resume says a forecast and nothing more: the model, its run and its relay are in modele and avertissements.
    expect(r.resume).toMatch(/^PRÉVISION \(pas une mesure\) pour Cilaos/);
    expect(r.modele).toMatchObject({ nom: "AROME outre-mer de Météo-France", maille_km: 2.5, run_du_modele: "21/10 22:00" });
    expect(r.modele.relais[0].nom).toMatch(/^IFS/);
    expect(r.avertissements[0]).toMatch(/\(AROME outre-mer de Météo-France, puis IFS/);
    expect(r.pas_de_3h.map((s: { heures: string; modele: string }) => [s.heures, s.modele])).toEqual([
      ["jeudi 22/10 12\u00a0h–15\u00a0h", "AROME outre-mer de Météo-France"],
      ["jeudi 22/10 15\u00a0h–18\u00a0h", "IFS HRES du Centre européen (ECMWF)"],
    ]);
    // Brought down from the model's terrain (about 1 600 m there) to the village, 1 209 m: warmer than the raw grid.
    const t = Number(r.pas_de_3h[0].temperature.replace(",", ".").replace(" °C", ""));
    expect(t).toBeGreaterThan(20);
    expect(t).toBeLessThan(25);
    const w = r.avertissements.join(" ");
    expect(w).toMatch(/pas une mesure/);
    expect(w).toMatch(/microclimats/);
    expect(w).toMatch(/vigilance officielle/);
    expect(w).toMatch(/relief du modèle est à 1\u202f\d{3} m : les températures sont ramenées à l'altitude de Cilaos \(1\u202f209 m\)/);
    expect(r.jours[0].modeles).toMatch(/AROME outre-mer de Météo-France de 12\u00a0h à 15\u00a0h/);
    // The day's highest is the model's hourly maximum from 12 to 14 h, 2 °C above 12 h here, not the temperature at 12 h.
    expect(Number(r.jours[0].temperature_max.replace(",", ".").replace(" °C", ""))).toBeGreaterThanOrEqual(t + 1.5);
    // The UV index comes from its own forecast, credited and explained apart.
    expect(r.jours[0].indice_uv_max).toMatch(/^\d+ \((faible|modéré|élevé|très élevé|extrême)\)$/);
    expect(w).toMatch(/Indice UV, pour le plus fort de la journée.*PRÉVISION de Copernicus CAMS/);
    // And by 3-hour step, the highest of its three hours in the same forecast (avis n° 32), said in the summary too;
    // none in tomorrow's steps while its day's index is to come (27/12/2026).
    const auj = r.pas_de_3h.filter((s: { heures: string }) => s.heures.startsWith(`${r.jours[0].jour} `));
    const dem = r.jours[1] ? r.pas_de_3h.filter((s: { heures: string }) => s.heures.startsWith(`${r.jours[1].jour} `)) : [];
    expect(auj.length).toBeGreaterThan(0);
    expect(auj.map((s: { indice_uv?: string }) => s.indice_uv)).toEqual(auj.map(() => expect.stringMatching(/^\d+ \((faible|modéré|élevé|très élevé|extrême)\)$/)));
    expect(dem.map((s: { indice_uv?: string }) => s.indice_uv)).toEqual(dem.map(() => undefined));
    expect(r.resume).toContain(`UV ${r.pas_de_3h[0].indice_uv}`);
    // Its source said in each step and each day, next to the step's model (AROME, Météo-France): read alone, a step
    // gave its UV index as Météo-France's.
    for (const s of r.pas_de_3h as { modele?: string; source_uv?: string }[]) expect(s.source_uv, s.modele).toBe("Copernicus CAMS");
    expect(r.pas_de_3h.some((s: { modele?: string }) => /Météo-France/.test(s.modele ?? ""))).toBe(true);
    expect(r.jours[0].source_uv).toBe("Copernicus CAMS");
    expect(r.sources.map((s: { source: string }) => s.source)).toEqual([arome.SOURCE.nom, openmeteo.SOURCE.nom, uv.SOURCE.nom]);
    // AROME's maxima run low: said beside the days, measured, not among the warnings, and the figures not corrected.
    expect(r.maximales_arome).toBe(MAXIMALES_AROME);
    expect(MAXIMALES_AROME).toMatch(/^Les maximales prévues par AROME sont en général plus basses que les mesures : environ 1,4 °C de moins en moyenne, 2 à 3 °C sur les côtes ouest et sud, 3 à 3,5 °C au Maïdo et à la Plaine des Chicots, 4 à 5 °C à Cilaos et à Palmiste-Rouge \(51 stations Météo-France, du 10\/11 au 31\/12\/2026\)\. Les minimales étaient justes à 1 °C près du 29\/10 au 04\/11\/2026\.$/);
    expect(r.avertissements).not.toContain(MAXIMALES_AROME);
    // A day past AROME's 48 hours: its figures are ECMWF's, nothing said of AROME's maxima.
    const sunday = body(await previsionMeteo(await offlineCache(), "Cilaos", "dimanche", NOW));
    expect(sunday.jours.map((j: { jour: string }) => j.jour)).toEqual(["dimanche 25/10"]);
    expect(sunday.maximales_arome).toBeUndefined();
    // The tour of the island, from AROME too.
    expect(body(await previsionMeteo(await offlineCache(), undefined, "cet après-midi", NOW)).maximales_arome).toBe(MAXIMALES_AROME);
    expect(r.couverture).toContain("4 calculs par jour (0, 6, 12 et 18 h UTC), disponibles environ 7 heures après");
  });

  it("downloads at most the budget of grids for one question, nearest steps first", async () => {
    meteoFrance({ token: "test" });
    const grid = tif("t2m");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      if (!String(url).includes("GetCoverage")) throw new Error("no network in tests");
      urls.push(String(url));
      return new Response(grid);
    });
    const r = body(await previsionMeteo(await offlineCache(), "Cilaos", undefined, NOW));
    // Whole steps only: five grids each, seven for the morning's with their cloud layer, nine for 9 h with its maximum.
    expect(urls.length).toBeLessThanOrEqual(arome.MAX_NEW_GRIDS);
    expect(urls.length).toBeGreaterThan(arome.MAX_NEW_GRIDS - 9);
    // The hourly maximum of 11 and 12 h, in the step of 9 h.
    const maxima = urls.filter((u) => u.includes("coverageid=MAXIMUM_TEMPERATURE__SPECIFIC_HEIGHT_LEVEL_ABOVE_GROUND___2026-10-21T18.00.00Z&") && u.includes("subset=height(2)"));
    expect(maxima.map((u) => u.match(/time\(([^)]+)\)/)![1])).toEqual(expect.arrayContaining(["2026-10-22T07:00:00Z", "2026-10-22T08:00:00Z"]));
    // The step under way (9h) and the next ones; 12h was cached already.
    expect(urls.some((u) => u.includes("time(2026-10-22T05:00:00Z)"))).toBe(true);
    expect(r.pas_de_3h[0]).toMatchObject({ heures: "jeudi 22/10 9\u00a0h–12\u00a0h", modele: "AROME outre-mer de Météo-France" });
    expect(r.modele.nom).toBe("AROME outre-mer de Météo-France");
  });

  it("answers from ECMWF, said as such, when AROME is not ready in time, and loads its grids after the response", async () => {
    meteoFrance({ token: "test" });
    const grid = tif("t2m");
    let slow = true;
    vi.stubGlobal("fetch", async (url: string) => {
      if (!String(url).includes("GetCoverage") || !slow) throw new Error("no network in tests");
      await new Promise((r) => setTimeout(r, 300));
      return new Response(grid);
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    const c = await offlineCache();
    const t0 = Date.now();
    const { value, settled } = await counted(200, () => previsionMeteo(c, "Cilaos", undefined, NOW, 50));
    expect(Date.now() - t0).toBeLessThan(250);
    const r = body(value);
    expect(r.resume).toMatch(/^PRÉVISION \(prévision AROME pas encore chargée\u00a0; pas une mesure\)/);
    expect(r.modele.nom).toMatch(/^IFS HRES/);
    // ECMWF's figures: nothing said of AROME's maxima.
    expect(r.maximales_arome).toBeUndefined();
    expect(r.avertissements.join(" ")).not.toMatch(/n'a pas répondu/);
    // The grids keep loading after the response, within the same invocation: the next question has them.
    await settled();
    slow = false;
    const next = body(await previsionMeteo(c, "Cilaos", undefined, NOW, 50));
    expect(next.modele.nom).toBe("AROME outre-mer de Météo-France");
    expect(next.pas_de_3h[0]).toMatchObject({ heures: "jeudi 22/10 9\u00a0h–12\u00a0h", modele: "AROME outre-mer de Météo-France" });
    expect(AROME_WAIT_MS).toBe(4000);
    vi.restoreAllMocks();
  });

  it("falls back to ECMWF alone, saying so, when AROME does not answer", async () => {
    meteoFrance({ token: "test" });
    noNetwork();
    const store = new MemoryStore();
    await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: json("openmeteo_cilaos.json"), fetchedAt: NOW.getTime() });
    const r = body(await previsionMeteo(new Cache(store, () => NOW.getTime()), "Cilaos", "demain", NOW));
    expect(r.modele.nom).toMatch(/^IFS HRES/);
    expect(r.avertissements.join(" ")).toMatch(/AROME de Météo-France n'a pas répondu/);
  });

  it("says AROME answering and not read apart from an AROME that does not answer (01/12/2026)", async () => {
    meteoFrance({ token: "test" });
    const store = new MemoryStore();
    await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: json("openmeteo_cilaos.json"), fetchedAt: NOW.getTime() });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    // Its list refused (HTTP 404): the service answered.
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    const refused = body(await previsionMeteo(new Cache(store, () => NOW.getTime()), "Cilaos", "demain", NOW));
    expect(refused.modele.nom).toMatch(/^IFS HRES/);
    expect(refused.avertissements).toContain("Le modèle AROME de Météo-France répond, mais rundata.re n'arrive pas à lire sa prévision\u00a0: prévision du modèle mondial, moins fine sur l'île.");
    expect(refused.avertissements.join(" ")).not.toContain("n'a pas répondu");
    // A list that names no run (a page in a shape our read does not know): our read failed, said so too.
    vi.stubGlobal("fetch", async () => new Response("<html>maintenance</html>", { status: 200 }));
    const empty = await arome.prepare(new Cache(new MemoryStore(), () => NOW.getTime()), [STEP]).catch((e: unknown) => e);
    expect(empty).toBeInstanceOf(Error);
    expect(empty).not.toBeInstanceOf(UpstreamError);
    expect(String(empty)).toMatch(/arome: liste des calculs \(GetCapabilities\) : aucun calcul dans la liste du service/);
    // The service silent (no answer): said as before.
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const silent = body(await previsionMeteo(new Cache(store, () => NOW.getTime() + 2 * H), "Cilaos", "demain", NOW));
    expect(silent.avertissements.join(" ")).toMatch(/AROME de Météo-France n'a pas répondu/);
    errors.mockRestore();
  });

  it("says the forecast service answering and not read, its previous forecast served, apart from one that does not answer (01/12/2026)", async () => {
    const store = new MemoryStore();
    await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: json("openmeteo_cilaos.json"), fetchedAt: NOW.getTime() - 2 * 86_400_000 });
    await store.put("openmeteo:meta", { value: json("openmeteo_meta.json"), fetchedAt: NOW.getTime() });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("", { status: 400 }));
    const r = body(await previsionMeteo(new Cache(store, () => NOW.getTime()), "Cilaos", "demain", NOW));
    expect(r.avertissements).toContain("Le service de prévision répond, mais rundata.re n'arrive pas à lire sa dernière prévision\u00a0: prévision précédente, plus ancienne.");
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const silent = body(await previsionMeteo(new Cache(store, () => NOW.getTime() + 2 * H), "Cilaos", "demain", NOW));
    expect(silent.avertissements).toContain("Service de prévision momentanément injoignable : prévision précédente, plus ancienne.");
    errors.mockRestore();
  });

  it("does not ask AROME for days beyond its 48 hours", async () => {
    meteoFrance({ token: "test" });
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(String(url));
      throw new Error("no network in tests");
    });
    const r = body(await previsionMeteo(await offlineCache(), "Cilaos", "dans 3 jours", NOW));
    expect(r.modele.nom).toMatch(/^IFS HRES/);
    expect(urls).toEqual([]);
  });
});

describe("a run listed before all its hours are out", () => {
  // The 0 h UTC run of 22/10 answered up to 23/10 03:00 UTC excluded (404 after), the 18 h UTC run before it in full.
  const NEWEST = "2026-10-22T00.00.00Z";
  const BEFORE = "2026-10-21T18.00.00Z"; // RUN
  const MISSING_FROM = Date.parse("2026-10-23T03:00:00Z");
  const START = Date.parse("2026-10-22T07:20:00Z");
  let asked: { run: string; time: number }[];

  function partialRun() {
    asked = [];
    meteoFrance({ token: "test" });
    vi.stubGlobal("fetch", async (url: string) => {
      const u = decodeURIComponent(String(url));
      if (u.includes("GetCapabilities")) {
        return new Response([BEFORE, NEWEST].map((r) => `<x>TEMPERATURE__SPECIFIC_HEIGHT_LEVEL_ABOVE_GROUND___${r}</x>`).join(""));
      }
      if (!u.includes("GetCoverage")) throw new Error("no network in tests");
      const run = u.match(/___(\d{4}-\d\d-\d\dT\d\d\.\d\d\.\d\dZ)/)![1];
      const time = Date.parse(u.match(/time\(([^)]+)\)/)![1]);
      asked.push({ run, time });
      if (run === NEWEST && time >= MISSING_FROM) return new Response("not found", { status: 404 });
      const tif = u.includes("PRESSURE__GROUND") ? "ps" : u.includes("MEAN_SEA_LEVEL") ? "pmsl" : "t2m";
      return new Response(readFileSync(new URL(`./fixtures/arome/${tif}.tif`, import.meta.url)));
    });
  }

  async function cacheAt(clock: { now: number }) {
    const store = new MemoryStore();
    await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: json("openmeteo_cilaos.json"), fetchedAt: START });
    await store.put("openmeteo:meta", { value: json("openmeteo_meta.json"), fetchedAt: START });
    await store.put("uv:ile", { value: uv.parse(json("cams_uv.json")), fetchedAt: START });
    await store.put(ensemble.KEY, { value: ensIle(), fetchedAt: START });
    return new Cache(store, () => clock.now);
  }

  it("takes the hours not out yet from the run before, and says so", async () => {
    partialRun();
    const clock = { now: START };
    const r = body(await previsionMeteo(await cacheAt(clock), "Cilaos", "demain", new Date(START)));
    expect(r.resume).toMatch(/^PRÉVISION \(pas une mesure\) pour Cilaos/);
    expect(r.modele).toMatchObject({ nom: "AROME outre-mer de Météo-France", run_du_modele: "22/10 04:00" });
    expect(r.modele.calculs_suivants).toEqual([{ run_du_modele: "21/10 22:00", a_partir_de: "23/10 06:00" }]);
    // Midnight to 6h from the newest run, then the run before, then ECMWF. Cold, the question's 40 grids reach 15h,
    // the run not out yet costing one try (the 15h step had none left when each grid in flight was tried): the steps of
    // the night and of the morning take two more each for the cloud layer, those of 9 and 12 h two more for the hourly
    // maximum (the prefetch fills the rest).
    const models = r.pas_de_3h.map((s: { heures: string; modele: string }) => s.modele);
    expect(models).toHaveLength(8);
    expect(models.slice(0, 5).every((m: string) => m.startsWith("AROME"))).toBe(true);
    expect(models.slice(5).every((m: string) => /^IFS/.test(m))).toBe(true);
    expect(r.avertissements.join(" ")).toMatch(/calcul d'AROME de 22\/10 04:00 n'est pas encore entièrement publié .* à partir de 23\/10 06:00, les valeurs viennent du calcul de 21\/10 22:00/);
    expect(asked.some((a) => a.run === BEFORE)).toBe(true);
  });

  it("does not ask again for the missing hours for a while, then does", async () => {
    partialRun();
    const clock = { now: START };
    const c = await cacheAt(clock);
    await previsionMeteo(c, "Cilaos", "demain", new Date(START));
    const late = () => asked.filter((a) => a.run === NEWEST && a.time >= MISSING_FROM).length;
    const first = late();
    // One try of the step's latest grid, not the grids in flight when the first 404 came back (7 on 03/11).
    expect(first).toBe(1);

    clock.now = START + 5 * 60_000;
    const before = asked.length;
    await previsionMeteo(c, "Cilaos", "demain", new Date(clock.now));
    expect(late()).toBe(first); // the missing hours not tried again
    expect(asked.length - before).toBeLessThanOrEqual(12); // at most the steps the first question had no room for, 15h and 18h

    // Tried again 10 minutes later: the hours of a run come out over an hour and a half.
    clock.now = START + 11 * 60_000;
    await previsionMeteo(c, "Cilaos", "demain", new Date(clock.now));
    expect(late()).toBeGreaterThan(first);
  });

  it("is not an error in the logs", async () => {
    partialRun();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const logs = vi.spyOn(console, "log").mockImplementation(() => {});
    await previsionMeteo(await cacheAt({ now: START }), "Cilaos", "demain", new Date(START));
    expect(errors).not.toHaveBeenCalled();
    // The hour tried: the latest grid of the first step not out (03:00 is missing, so 05:00 is).
    expect(logs).toHaveBeenCalledWith(expect.stringMatching(/pas encore publié à partir de 2026-10-23T05:00:00Z/));
    errors.mockRestore();
    logs.mockRestore();
  });
});

describe("the run list", () => {
  it("is used as it is when old and the service does not answer in time", async () => {
    meteoFrance({ token: "test" });
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    // Two hours old: past the questions' freshness, so they ask, fail, and keep it.
    const r = body(await previsionMeteo(await offlineCache(2 * H), "Cilaos", "cet après-midi", NOW));
    expect(r.modele.nom).toBe("AROME outre-mer de Météo-France");
  });

  it("says which request failed when there is none to fall back on", async () => {
    meteoFrance({ token: "test" });
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(arome.prepare(new Cache(new MemoryStore(), () => NOW.getTime()), [STEP])).rejects.toThrow(
      /^arome: liste des calculs \(GetCapabilities\) : The operation was aborted due to timeout$/,
    );
    errors.mockRestore();
  });
});

describe("prevision_meteo with Météo-France's UV index", () => {
  afterEach(() => horsWorker());

  it("gives the day's highest from Météo-France when its copy has the day, the 3-hour steps from CAMS, each with its source", async () => {
    meteoFrance({ token: "test" });
    noNetwork();
    // A copy of Météo-France's index over the island: 11.4 everywhere today (22/10), nothing tomorrow.
    const copie: uvMf.Copie = { calcul: "2026-10-22T00:00:00Z", lu: "2026-10-22T08:30:00.000Z", lat1: -20.8, lon1: 55.15, pas: 0.025, ni: 31, nj: 27,
      jours: { "2026-10-22": new Array(31 * 27).fill(114) } };
    dansLeWorker({ [uvMf.KV_KEY]: copie });
    const r = body(await previsionMeteo(await offlineCache(), "Cilaos", undefined, NOW));
    expect(r.jours[0]).toMatchObject({ indice_uv_max: "11 (extrême)", source_uv: "Météo-France" });
    // Tomorrow, which the copy lacks: to come, never CAMS's (27/12/2026); the day after, CAMS's, said as such.
    expect(r.jours[1]).toMatchObject({ indice_uv_attendu: UV_DEMAIN_ATTENDU });
    expect(r.jours[1].indice_uv_max).toBeUndefined();
    expect(r.jours[2].source_uv).toBe("Copernicus CAMS");
    for (const s of r.pas_de_3h as { indice_uv?: string; source_uv?: string }[]) if (s.indice_uv) expect(s.source_uv).toBe("Copernicus CAMS");
    const w = r.avertissements.join(" ");
    // Only the day Météo-France's copy has is said as its own, and when tomorrow's comes.
    expect(w).toContain(`Indice UV maximal prévu ${r.jours[0].jour} : PRÉVISION de Météo-France`);
    expect(w).not.toMatch(/aujourd'hui et demain : PRÉVISION de Météo-France/);
    expect(w).toContain("Indice UV de demain\u00a0: pas encore de chiffre. Celui de Météo-France pour le lendemain arrive chaque jour vers 13\u00a0h, heure de La Réunion.");
    expect(w).toMatch(/Les autres jours et chaque créneau de 3\u00a0h \(le plus fort de ses heures\)\u00a0: PRÉVISION de Copernicus CAMS/);
    const sources = r.sources.map((s: { source: string }) => s.source);
    expect(sources).toContain(uvMf.SOURCE.nom);
    expect(sources).toContain(uv.SOURCE.nom);
    expect(JSON.stringify(r.sources)).toContain("Licence Ouverte Etalab 2.0");
  });
});
