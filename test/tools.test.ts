import { PAGE_BUDGET, counted } from "../src/budget.js";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore, TieredStore } from "../src/cache.js";
import { parseCsv } from "../src/providers/acspo.js";
import { coastwatch, parseAscii } from "./sst.js";
import * as meteofrance from "../src/providers/meteofrance.js";
import { SATELLITES, satellitesEvery, temperatureMer } from "../src/tools/mer.js";
import { coverage, meteoActuelle } from "../src/tools/meteo.js";
import { resume } from "../src/tools/resume.js";
import { aujourdhuiPage } from "../src/web/aujourdhui.js";
import { communePage } from "../src/web/commune.js";
import { esc } from "../src/web/map.js";
import { placePage } from "../src/web/lieu-page.js";
import { PAGES } from "../src/web/places.js";
import { a, ailleurs, communeDite } from "../src/tools/format.js";
import { meteoFrance } from "./contexte.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-18T19:20:00Z");

/** A cache already holding the recorded upstream answers, so that no test touches the network. */
async function offlineCache({ acspoCached = true, acspoDay = "2026-10-16", copyAgeMs = 0 } = {}) {
  const store = new MemoryStore();
  const at = NOW.getTime();
  // The FFVL's beacons, their last readings at 19:16.
  const releves = (JSON.parse(fixture("ffvl_releves.json")) as { date: string }[]).map((r) => ({ ...r, date: "2026-10-18T19:16:00Z" }));
  await store.put("metar", { value: JSON.parse(fixture("metar.json")), fetchedAt: at });
  await store.put("ffvl:releves", { value: releves, fetchedAt: at });
  // The satellites' grids as the scheduled event shares them (tools/mer.ts SATELLITES): temperature_mer reads them there.
  const lu = at - copyAgeMs;
  const satellites = [
    ...(acspoCached ? [{ source: "acspo", jours: [parseAscii(fixture("acspo.ascii"), acspoDay)], lu }] : []),
    { source: "modis", jours: parseCsv(fixture("modis.csv"), "sstMasked"), lu },
  ];
  await store.put(SATELLITES, { value: satellites, fetchedAt: lu });
  return new Cache(store, () => at);
}

const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

describe("meteo_actuelle", () => {
  it("answers for a beach with the nearest wind and the nearest temperature", async () => {
    const r = body(await meteoActuelle(await offlineCache(), "plage de l'Hermitage", NOW));
    expect(r.lieu.trouve).toBe("Plage de l'Ermitage-les-Bains");
    expect(r.resume).toMatch(/Balise du Trou d'Eau, balise de vent de la FFVL \(3,5/);
    expect(r.resume).toMatch(/°C/);
    expect(r.stations[0]).toMatchObject({ heure_mesure: "18/10 23:16", age_min: 4 });
  });

  it("warns that the coast does not speak for Cilaos", async () => {
    const r = body(await meteoActuelle(await offlineCache(), "Cilaos", NOW));
    expect(r.stations.every((s: { pertinence: string }) => s.pertinence === "faible")).toBe(true);
    expect(r.resume).toMatch(/Attention/);
  });

  // The time zone is said once for the whole answer, in the `fraicheur` the server adds (serveur.test.ts).
  it("says no time zone in each station, and a station's warnings only when there are some", async () => {
    for (const lieu of ["Saint-Denis", "Cilaos", undefined]) {
      const r = body(await meteoActuelle(await offlineCache(), lieu, NOW));
      for (const s of r.stations) {
        expect(s, lieu).not.toHaveProperty("fuseau");
        if ("avertissements" in s) expect(s.avertissements.length, lieu).toBeGreaterThan(0);
      }
    }
    // Cilaos is far from its stations: their warnings are still said.
    expect(body(await meteoActuelle(await offlineCache(), "Cilaos", NOW)).stations[0].avertissements[0]).toMatch(/^La station est/);
  });

  it("tours the island without a place", async () => {
    const r = body(await meteoActuelle(await offlineCache(), undefined, NOW));
    // The 2 airports and the FFVL's beacons that read.
    expect(r.stations.map((s: { source: string }) => s.source)).toEqual(["metar", "metar", "ffvl", "ffvl", "ffvl"]);
  });

  it("says a place off the island is not in La Réunion, and a word taken for part of a name first", async () => {
    const paris = await meteoActuelle(await offlineCache(), "Paris", NOW);
    expect(paris.isError).toBe(true);
    expect(body(paris).erreur).toBe("«\u00a0Paris\u00a0» n'est pas à La Réunion\u00a0: ces données ne couvrent que La Réunion.");
    const r = body(await meteoActuelle(await offlineCache(), "France", NOW));
    expect(r.resume).toMatch(/^«\u00a0France\u00a0» compris comme Petite France \(localite, Saint-Paul\), dont le nom ne correspond qu'en partie\u00a0: le dire à l'utilisateur\. Mesures les plus proches de Petite France/);
    expect(r.lieu.avertissement).toMatch(/^«\u00a0France\u00a0» compris comme Petite France/);
  });

  it("says when a place is unknown", async () => {
    const r = await meteoActuelle(await offlineCache(), "Tombouctou", NOW);
    expect(r.isError).toBe(true);
  });
});

describe("temperature_mer", () => {
  // Offline: what the cache does not hold (the swell's forecast) must not wait on the network; a test may stub its own.
  beforeEach(() =>
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    }));
  afterEach(() => vi.unstubAllGlobals());

  it("gives the satellite reading with its date and its caveats", async () => {
    const r = body(await temperatureMer(await offlineCache(), "Hermitage", NOW));
    expect(r.mesure).toMatchObject({ nature: "mesure_satellite", jour_mesure: "2026-10-16", age_jours: 2 });
    expect(r.resume).toMatch(/^Eau de mer près de la plage de l'Ermitage-les-Bains\u00a0: \d+(,\d)? °C, mesurée par satellite \(moyenne du 16\/10, il y a 2 jours, point de mesure à \d+(,\d)? km\)\./);
    expect(r.avertissements).toContain(
      "Mesure du 16/10, il y a 2 jours\u00a0: ce n'est pas la température d'aujourd'hui. Une mesure par satellite paraît le lendemain, " +
        "et les jours de nuages il n'y en a pas\u00a0: la dernière peut donc dater de plusieurs jours.",
    );
  });

  it("counts the age in calendar days at La Réunion, and says « hier » for yesterday's", async () => {
    // 16 October read on the 19th at 01:00, La Réunion: three days, though less than 72 hours.
    const night = new Date("2026-10-18T21:00:00Z");
    const late = body(await temperatureMer(await offlineCache(), "Hermitage", night));
    expect(late.resume).toContain("mesurée par satellite (moyenne du 16/10, il y a 3 jours, ");
    // The 17th read on the 18th: yesterday's, without the clouds.
    const r = body(await temperatureMer(await offlineCache({ acspoDay: "2026-10-17" }), "Hermitage", NOW));
    expect(r.resume).toContain("mesurée par satellite (moyenne d'hier, 17/10, ");
    expect(r.avertissements).toContain("Mesure d'hier (17/10)\u00a0: ce n'est pas la température d'aujourd'hui. Une mesure par satellite paraît le lendemain.");
  });

  it("gives age_jours and the words the same age, in calendar days at La Réunion, on both sides of midnight", async () => {
    const cache = await offlineCache({ acspoDay: "2026-11-06" });
    const at = async (iso: string) => body(await temperatureMer(cache, "Hermitage", new Date(iso)));
    // The 6th read on the 8th at 03:19, La Réunion: two days, though 24-hour spans from noon UTC on the 6th count one.
    const r = await at("2026-11-07T23:19:00Z");
    expect(r.mesure).toMatchObject({ jour_mesure: "2026-11-06", age_jours: 2 });
    expect(r.resume).toContain("mesurée par satellite (moyenne du 06/11, il y a 2 jours, ");
    expect(r.avertissements).toContain(
      "Mesure du 06/11, il y a 2 jours : ce n'est pas la température d'aujourd'hui. Une mesure par satellite paraît le lendemain, " +
        "et les jours de nuages il n'y en a pas : la dernière peut donc dater de plusieurs jours.",
    );
    // The last minute of the 7th, La Réunion: yesterday's, one day; the first minute of the 8th: two days.
    const before = await at("2026-11-07T19:59:00Z");
    expect(before.mesure.age_jours).toBe(1);
    expect(before.resume).toContain("mesurée par satellite (moyenne d'hier, 06/11, ");
    const after = await at("2026-11-07T20:00:00Z");
    expect(after.mesure.age_jours).toBe(2);
    expect(after.resume).toContain("mesurée par satellite (moyenne du 06/11, il y a 2 jours, ");
  });

  it("gives each point of the coast its day and age", async () => {
    const r = body(await temperatureMer(await offlineCache(), undefined, NOW));
    expect(r.resume).toMatch(/^Eau de mer, MESURÉE par satellite\u00a0: Plage de Boucan-Canot\u00a0: \d+(,\d)? °C \(moyenne du 16\/10, il y a 2 jours\)\u00a0; /);
  });

  it("falls back to MODIS when the copy was made with the NOAA CoastWatch server down", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("down");
    });
    const r = body(await temperatureMer(await offlineCache({ acspoCached: false }), "Saint-Leu", NOW));
    // The measure's product is said once, in its sources.
    expect(r.mesure).toMatchObject({ nature: "mesure_satellite" });
    expect(r.mesure.source).toBeUndefined();
    expect(r.sources[0].source).toMatch(/MODIS/);
  });

  it("answers from the copy of /mer however old, and never asks the satellites itself", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(String(url));
      throw new Error("offline");
    });
    // The corals' grid (providers/coraux.ts), read by the tool once a day, is not one of the satellites' grids.
    const satellites = () => asked.filter((u) => (u.includes("coastwatch.noaa.gov/pub/") || u.includes("/erddap/")) && !u.includes("dhw_5km"));
    // In the Worker, where the scheduled event shares the grids; a copy of 7 hours: it has not refreshed it since.
    const inWorker = async <T,>(f: () => Promise<T>) => (await counted(PAGE_BUDGET, f)).value;
    const cache = await offlineCache({ copyAgeMs: 7 * 3600_000 });
    const place = body(await inWorker(() => temperatureMer(cache, "Saint-Leu", NOW)));
    expect(place.mesure).toMatchObject({ nature: "mesure_satellite", jour_mesure: "2026-10-16" });
    const tour = body(await inWorker(() => temperatureMer(cache, undefined, NOW)));
    expect(tour.resume).toMatch(/^Eau de mer, MESURÉE par satellite : Plage de Boucan-Canot : \d+(,\d)? °C \(moyenne du 16\/10, il y a 2 jours\)/);
    // Dated by the day measured, not by rundata.re's read of the copy (18/10 16:20), which fraicheur says as the read.
    expect(tour.mis_a_jour).toBeUndefined();
    expect(tour.jour_mesure).toBe("2026-10-16");
    // Without a copy, no measure rather than a wait on NOAA.
    const bare = new Cache(new MemoryStore(), () => NOW.getTime());
    expect((await inWorker(() => temperatureMer(bare, "Saint-Leu", NOW))).isError).toBe(true);
    expect(satellites()).toEqual([]);
  });

  it("asks the stores again for grids kept in memory over half an hour, rather than keep them 3 hours", async () => {
    const at = NOW.getTime();
    // In this isolate's memory, the grids of 40 minutes ago; in the data center's cache, the newer ones the scheduled
    // event shared since. (On 25 October 2026 an isolate kept a copy of 19:10 without the grids until 19:38.)
    const memory = new MemoryStore();
    const edge = new MemoryStore();
    const grids = (day: string, lu: number) => ({ value: [{ source: "acspo", jours: [parseAscii(fixture("acspo.ascii"), day)], lu }], fetchedAt: lu });
    await memory.put(SATELLITES, grids("2026-10-15", at - 40 * 60_000));
    await edge.put(SATELLITES, grids("2026-10-16", at - 60_000));
    const cache = new Cache(new TieredStore(memory, edge), () => at, false);
    const r = body((await counted(PAGE_BUDGET, () => temperatureMer(cache, "Saint-Leu", NOW))).value);
    expect(r.mesure).toMatchObject({ nature: "mesure_satellite", jour_mesure: "2026-10-16" });
    // The newer ones are kept in memory: the next answers ask no store for half an hour.
    expect((await memory.get(SATELLITES))!.fetchedAt).toBe(at - 60_000);
  });

  it("brings the grids up to date after the answer outside the Worker, where no scheduled event runs (Node)", async () => {
    // ACSPO's day only: no granule of the satellite's passes, no MODIS.
    const ranges: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (String(url).includes("/l3s/")) ranges.push(String((init?.headers as Record<string, string>).Range));
      if (String(url).includes("/l3s/")) return coastwatch(String(url), init)!;
      throw new Error("offline");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    let now = NOW.getTime();
    const cache = new Cache(new MemoryStore(), () => now);
    // A range of the day's file after each answer, more than ten minutes apart, until the day is read. Each range is
    // decoded and written after the answer: within vi.waitFor's default second alone, not always on a loaded machine
    // (24/11/2026, two cores kept busy beside the suite), hence 10 s, and 60 s for the test.
    const late = { timeout: 10_000 };
    let mesure: unknown;
    for (let i = 0; i < 20 && !mesure; i++) {
      const asked = ranges.length;
      mesure = body(await temperatureMer(cache, "Saint-Leu", new Date(now))).mesure;
      if (i === 0) expect(mesure).toBeUndefined();
      if (mesure) break;
      await vi.waitFor(() => expect(ranges.length).toBe(asked + 1), late);
      await vi.waitFor(async () => expect((await cache.peek(SATELLITES))?.fetchedAt.getTime()).toBe(now), late);
      now += 11 * 60_000;
    }
    expect(mesure).toMatchObject({ nature: "mesure_satellite", produit: "moyenne du jour", jour_mesure: "2026-10-17" });
    expect(ranges.length).toBeGreaterThan(5);
    expect(new Set(ranges).size).toBe(ranges.length);
  }, 60_000);

  it("reads the grids again after half an hour while ACSPO lacks the day it should have, else after 3 hours", () => {
    const at = new Date("2026-10-25T12:09:00Z"); // the 24th is due
    const acspoDay = (date: string) => [{ source: "acspo", jours: [{ date, pixels: [] }], lu: at.getTime() }];
    expect(satellitesEvery(acspoDay("2026-10-24"), at)).toBe(180);
    expect(satellitesEvery(acspoDay("2026-10-22"), at)).toBe(30);
    // ACSPO down when they were read: MODIS alone.
    expect(satellitesEvery([{ source: "modis", jours: [{ date: "2026-10-24", pixels: [] }], lu: at.getTime() }], at)).toBe(30);
    expect(satellitesEvery(undefined, at)).toBe(180);
  });

  it("does not invent a sea temperature for Cilaos", async () => {
    const r = body(await temperatureMer(await offlineCache(), "Cilaos", NOW));
    expect(r.mesure).toBeUndefined();
    expect(r.resume).toMatch(/Pas de mesure/);
  });
});

describe("meteo_actuelle with the Météo-France stations", () => {
  const MF_NOW = new Date("2026-10-22T05:25:00Z");
  const SLOT = 6 * 60_000;
  const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

  /** The recorded 05:18 slot, copied back over the hour before, with a little rain at Cilaos. */
  // With the wind beacons too (Kélonia at Saint-Leu, the Trou d'Eau at Saint-Paul…): wind only, no temperature.
  async function mfCache(beacons = false) {
    const store = new MemoryStore();
    const at = MF_NOW.getTime();
    const rows = meteofrance.parseCsv(fixture("meteofrance_6min.csv"));
    const last = Date.parse("2026-10-22T05:18:00Z");
    const slots: Record<string, { value: unknown; fetchedAt: number }> = {};
    slots[iso(last + SLOT)] = { value: [], fetchedAt: at }; // not published yet
    for (let k = 0; k < 10; k++) {
      const time = iso(last - k * SLOT);
      const rain = (id: string) => (id === "97424410" && (k === 0 || k === 3) ? 0.2 * (k + 1) : 0);
      const value = rows.map((r) => ({ ...r, time, rr_per: r.rr_per == null ? null : rain(r.id) }));
      slots[time] = { value, fetchedAt: at };
    }
    await store.put("meteofrance:6min", { value: slots, fetchedAt: at });
    await store.put("metar", { value: JSON.parse(fixture("metar.json")), fetchedAt: at });
    if (beacons) {
      const releves = (JSON.parse(fixture("ffvl_releves.json")) as { date: string }[]).map((r) => ({ ...r, date: iso(at - 4 * 60_000) }));
      await store.put("ffvl:releves", { value: releves, fetchedAt: at });
    }
    return new Cache(store, () => at);
  }

  beforeEach(() => {
    meteoFrance({ token: "test" });
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests");
    });
  });
  afterEach(() => {
    meteoFrance({});
    vi.unstubAllGlobals();
  });

  it("answers for Cilaos from the Cilaos station, with the rain", async () => {
    const r = body(await meteoActuelle(await mfCache(), "Cilaos", MF_NOW));
    expect(r.stations[0]).toMatchObject({ station: "Cilaos", source: "meteofrance", pertinence: "bonne", age_min: 7 });
    expect(r.resume).toMatch(/il pleut \(0,2 mm en 6 min, 1 mm en 1 h\)/);
    // Counted in the answer's reading, as /meteo counts them in its title: never a number written in the code.
    // A place's answer says the networks only, the detail left to sources_donnees (7,8 KB on 20 and 21/11/2026).
    expect(r.couverture).toBe("Les 56\u00a0stations qui ont mesuré dans cette lecture\u00a0: Météo-France (toutes les 6 min), les 2 aéroports (METAR), les balises de vent de la FFVL et l'association MétéoR Océan Indien (toutes les 5 min). Le détail\u00a0: sources_donnees.");
    expect(new TextEncoder().encode(r.couverture).length).toBeLessThanOrEqual(300);
    expect(coverage(56)).toMatch(/^Les 56\u00a0stations qui ont mesuré dans cette lecture\u00a0: celles de Météo-France, de la côte aux sommets/);
    // sources_donnees reads no station: no number.
    expect(coverage()).toMatch(/^Les stations de Météo-France, de la côte aux sommets/);
  });

  it("answers for a summit from the highest stations, not from the coast", async () => {
    const r = body(await meteoActuelle(await mfCache(), "Piton des Neiges", MF_NOW));
    const [first, second] = r.stations as { station: string; altitude_m: number }[];
    expect(first.altitude_m).toBeGreaterThan(1500);
    expect(second.altitude_m).toBeGreaterThan(1500);
    expect(r.resume).not.toMatch(/Gillot/);
  });

  it("answers for Sainte-Rose with its stations by relevance first, never a « moyenne » before a « bonne »", async () => {
    // The order itself is fixed on a place at a given altitude (representativeness.test.ts).
    const r = body(await meteoActuelle(await mfCache(), "Sainte-Rose", MF_NOW));
    const rank = r.stations.map((s: { pertinence: string }) => ["bonne", "moyenne", "faible"].indexOf(s.pertinence));
    expect(rank.length).toBeGreaterThan(2);
    expect(rank).toEqual([...rank].sort((a: number, b: number) => a - b));
  });

  it("names the same station first on /meteo, /aujourdhui, the commune's page and in the summary, for the 24 communes", async () => {
    const named = (html: string) => /par la station <b>([^<]+)<\/b>/.exec(html)?.[1];
    for (const p of PAGES.filter((x) => x.commune)) {
      const meteo = body(await meteoActuelle(await mfCache(true), p.lieu, MF_NOW, false));
      const copy = { value: { meteo }, fetchedAt: MF_NOW, stale: false };
      const r = resume(p, { meteo: copy } as never, MF_NOW);
      const head = r.meteo?.mesure?.station;
      expect(head, p.nom).toBeDefined();
      expect(named(placePage("https://rundata.re", p, copy, MF_NOW)), `/meteo/${p.slug}`).toBe(esc(head!));
      // A station of another commune says where it stands (« Bellevue Bras-Panon à Bras-Panon » for Salazie).
      const dite = communeDite(r.meteo!.mesure!, p.nom);
      expect(aujourdhuiPage("https://rundata.re", p, r, copy), `/aujourdhui/${p.slug}`).toContain(`par la station ${esc(head!)}${dite ? ` ${esc(a(dite))}` : ""} (`);
      expect(r.resume, p.nom).toContain(`(station ${head}${ailleurs(r.meteo!.mesure!, p.nom)})`);
      expect(named(communePage("https://rundata.re", p, { place: copy } as never, MF_NOW)), `/communes/${p.slug}`).toBe(esc(head!));
      // The tool's summary says it too, in its first two stations.
      expect(meteo.stations.slice(0, 2).map((s: { station: string }) => s.station), p.nom).toContain(head);
      // Never a station first when a better one has a temperature.
      const warm = meteo.stations.filter((s: { mesures: { temperature?: string } }) => s.mesures.temperature);
      const rank = (s: { pertinence: string }) => ["bonne", "moyenne", "faible"].indexOf(s.pertinence);
      expect(rank(warm.find((s: { station: string }) => s.station === head)), p.nom).toBe(Math.min(...warm.map(rank)));
    }
  });

  it("says, for Salazie, that its station with a temperature stands in Bras-Panon, and how far", async () => {
    // Seen on /aujourdhui/salazie on 04/11/2026: « 24,6 °C mesurés à 14:18 (station Bellevue Bras-Panon) », without its commune.
    // 9 km since 24/11/2026: Salazie is located at its town hall (scripts/build-gazetteer.py TOWN_HALLS), 620 m west.
    const p = PAGES.find((x) => x.slug === "salazie")!;
    const meteo = body(await meteoActuelle(await mfCache(true), p.lieu, MF_NOW, false));
    expect(meteo.stations.map((s: { station: string; commune: string }) => [s.station, s.commune])).toContainEqual(["Bellevue Bras-Panon", "Bras-Panon"]);
    const copy = { value: { meteo }, fetchedAt: MF_NOW, stale: false };
    const r = resume(p, { meteo: copy } as never, MF_NOW);
    expect(r.meteo!.mesure).toMatchObject({ station: "Bellevue Bras-Panon", commune: "Bras-Panon", distance_km: 9 });
    // Its name says its commune already: the distance only.
    expect(r.resume).toMatch(/ mesurés à \d\d:\d\d \(station Bellevue Bras-Panon, à 9 km\)/);
    expect(aujourdhuiPage("https://rundata.re", p, r, copy)).toContain("par la station Bellevue Bras-Panon (480 m, à 9 km)");
    expect(communePage("https://rundata.re", p, { place: copy } as never, MF_NOW)).toContain("par la station <b>Bellevue Bras-Panon</b>, à 9 km");
    expect(placePage("https://rundata.re", p, copy, MF_NOW)).toContain("par la station <b>Bellevue Bras-Panon</b> (");
    // A name that does not say it: its commune too (Beauvallon, Saint-Benoît, for Bras-Panon).
    const bp = PAGES.find((x) => x.slug === "bras-panon")!;
    const bpMeteo = body(await meteoActuelle(await mfCache(true), bp.lieu, MF_NOW, false));
    const bpDay = resume(bp, { meteo: { value: { meteo: bpMeteo }, fetchedAt: MF_NOW, stale: false } } as never, MF_NOW);
    expect(bpDay.meteo!.mesure).toMatchObject({ station: "Beauvallon", commune: "Saint-Benoît" });
    expect(bpDay.resume).toMatch(/\(station Beauvallon à Saint-Benoît, à \d+(,\d)? km\)/);
    // A station of the commune itself says nothing more (Météo-France gives the commune by the id: 97415590 is in Saint-Paul).
    const sp = PAGES.find((x) => x.slug === "saint-paul")!;
    const spMeteo = body(await meteoActuelle(await mfCache(true), sp.lieu, MF_NOW, false));
    const spDay = resume(sp, { meteo: { value: { meteo: spMeteo }, fetchedAt: MF_NOW, stale: false } } as never, MF_NOW);
    expect(spDay.resume).not.toMatch(/\(station [^)]* (?:à|au) Saint-Paul,/);
  });

  it("tours the island with a fixed selection, without the airport twice", async () => {
    const r = body(await meteoActuelle(await mfCache(), undefined, MF_NOW));
    expect(r.stations).toHaveLength(10);
    expect(r.stations.map((s: { station: string }) => s.station)).toContain("Piton Maïdo");
    expect(r.stations.map((s: { station: string }) => s.station)).toContain("Gros Piton Sainte-Rose");
    expect(r.stations.some((s: { source: string }) => s.source === "metar")).toBe(false);
  });

  it("renews the OAuth token once when another copy of the server voided it", async () => {
    meteoFrance({ applicationId: "app" });
    const tokens = ["old", "new"];
    let tokenCalls = 0;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.endsWith("/token")) {
        tokenCalls++;
        return Response.json({ access_token: tokens.shift(), expires_in: 3600 });
      }
      const ok = (init.headers as Record<string, string>).Authorization === "Bearer new";
      return ok ? new Response(fixture("meteofrance_6min.csv")) : new Response("", { status: 401 });
    });
    // As in the Worker, where the stations and the radar of one question share their token.
    const { value } = await counted(Infinity, () => meteoActuelle(new Cache(new MemoryStore(), () => MF_NOW.getTime()), "Cilaos", MF_NOW));
    expect(body(value).stations[0].station).toBe("Cilaos");
    expect(tokenCalls).toBe(2);
  });
});
