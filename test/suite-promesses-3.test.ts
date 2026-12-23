import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { resolvePlace } from "../src/places/resolve.js";
import * as climat from "../src/providers/climat.js";
import { IDS, KV_KEY as IRVE_KEY, parseLive, STATIONS } from "../src/providers/irve.js";
import * as openmeteo from "../src/providers/openmeteo.js";
import { parseInfo } from "../src/providers/velos.js";
import { bornesRecharge, FAST_KW } from "../src/tools/bornes.js";
import { historiqueMeteo } from "../src/tools/historique.js";
import { previsionMeteo } from "../src/tools/prevision.js";
import { velosLibreService } from "../src/tools/velos.js";
import { bases, dansLeWorker, horsWorker, meteoFrance } from "./contexte.js";

// What four more tools promise the person on paths no test ran yet: a source that does not answer is said as such and
// the rest of the answer still given, a part of the day asked without a day is today's, a station that does not rent
// is said so, a place unknown is said unknown. The recordings already in test/fixtures.
const text = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const json = (f: string) => JSON.parse(text(f));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const INCONNU = "Lieu introuvable à La Réunion : « Zorglubville ».";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  meteoFrance({});
  horsWorker();
  bases({ climat: undefined, climatHoraire: undefined });
});

describe("prevision_meteo", () => {
  // Open-Meteo's forecast for Cilaos recorded on Thursday 22/10/2026 around 10:00 Réunion time, up to Wednesday 28/10.
  const NOW = new Date("2026-10-22T06:00:00Z");
  async function cilaosOnly() {
    const store = new MemoryStore();
    await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: json("openmeteo_cilaos.json"), fetchedAt: NOW.getTime() });
    await store.put("openmeteo:meta", { value: json("openmeteo_meta.json"), fetchedAt: NOW.getTime() });
    return new Cache(store, () => NOW.getTime());
  }
  beforeEach(() => vi.stubGlobal("fetch", async () => { throw new Error("no network in tests"); }));

  it("says AROME did not answer in the island's round too, with the places it has", async () => {
    meteoFrance({ token: "test" });
    const r = body(await previsionMeteo(await cilaosOnly(), undefined, "demain", NOW));
    expect(r.lieux.map((l: { lieu: string }) => l.lieu)).toEqual(["Cilaos"]);
    expect(r.avertissements).toContain("Le modèle AROME de Météo-France n'a pas répondu : prévision du modèle mondial, moins fine sur l'île.");
  });

  it("reads a part of the day asked without a day as today's, said « ce matin », from the hour asked", async () => {
    const r = body(await previsionMeteo(await cilaosOnly(), "Cilaos", "le matin", NOW));
    // Asked at 10:00: the rest of this morning, never tomorrow's.
    expect(r.resume).toMatch(/^PRÉVISION.* pour Cilaos, ce matin : 9\u00a0h–12\u00a0h /);
    expect(JSON.stringify(r.avertissements ?? [])).not.toMatch(/pas compris|non compris/);
  });

  it("names each day of the weekend with its date", async () => {
    const r = body(await previsionMeteo(await cilaosOnly(), "Cilaos", "ce week-end", NOW));
    expect(r.resume).toMatch(/ pour Cilaos, ce week-end — samedi 24\/10 : .+ ; dimanche 25\/10 : .+\.$/);
  });
});

describe("historique_meteo", () => {
  // Real rows of the archive (scripts/build-climat.py): eight stations, the years 2006, 2025 and 2026 up to 23 October.
  const NOW = new Date("2026-10-24T08:00:00Z");
  const db = new DatabaseSync(":memory:");
  db.exec(text("historique/climat.sql"));
  /** The archive, with the queries on `refused` tables failing. */
  const archive = (...refused: string[]): climat.ClimatDb => ({
    all: async <T>(sql: string, ...params: unknown[]) => {
      if (refused.some((t) => sql.includes(`FROM ${t}`))) throw new Error("down");
      return db.prepare(sql).all(...(params as (string | number)[])) as T[];
    },
  });

  it("says the archive does not answer when it knows the stations and their days do not come", async () => {
    bases({ climat: archive("jours") });
    const r = await historiqueMeteo(new Cache(), "Petite-Île", { jours: 14 }, NOW);
    expect(r.isError).toBe(true);
    expect(body(r)).toEqual({ erreur: "rundata.re n'a pas pu relire sa copie de l'archive des mesures de Météo-France\u00a0: les jours demandés ne sont pas donnés pour le moment.", consulter: "https://meteo.data.gouv.fr/datasets/6569b51ae64326786e4e8e1a" });
  });

  it("still gives the days measured when the records do not come, with no record made up", async () => {
    bases({ climat: archive("records") });
    const a = body(await historiqueMeteo(new Cache(), "Petite-Île", { jours: 14 }, NOW));
    expect(a.jours).toHaveLength(14);
    expect(a.resume).toMatch(/^Petite-Île, du 10\/10\/2026 au 23\/10\/2026 : 1 mm de pluie/);
    expect(a.records).toBeUndefined();
  });

  it("still gives yesterday's day when the hourly archive does not answer, never an hour made up", async () => {
    bases({ climat: archive(), climatHoraire: { all: async () => { throw new Error("down"); } } });
    const a = body(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-23" }, NOW));
    expect(a.jours).toHaveLength(1);
    expect(a.jours[0].date).toBe("23/10/2026");
    expect(a.heure_par_heure).toBeUndefined();
    expect(a.resume).not.toContain("Heure par heure");
  });
});

describe("bornes_recharge", () => {
  // La Réunion's rows of the national live file of 24/10/2026 at 00:37 UTC.
  const NOW = new Date("2026-10-24T00:40:00Z");
  const LIVE = parseLive(text("irve_dynamique.csv"), IDS, new Date("2026-10-24T00:37:00Z"));
  const cache = () => (dansLeWorker({ [IRVE_KEY]: () => LIVE }), new Cache(new MemoryStore(), () => NOW.getTime()));

  it("gives only fast chargers when asked, the nearest first, and says none is within 3 km", async () => {
    const r = body(await bornesRecharge(cache(), "Cilaos", true, NOW));
    expect(r.resume).toMatch(/^Borne de recharge rapide la plus proche de Cilaos : /);
    expect(r.stations.length).toBeGreaterThan(0);
    for (const s of r.stations) expect(s.points.some((p: { puissance_kw: number }) => p.puissance_kw >= FAST_KW)).toBe(true);
    expect(r.note).toBe("Aucune borne de recharge rapide à moins de 3 km de Cilaos : voici les plus proches.");
  });

  it("says a place unknown is unknown, never the island's stations", async () => {
    const r = await bornesRecharge(cache(), "Zorglubville", false, NOW);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe(INCONNU);
  });
});

describe("velos_libre_service", () => {
  // Altervélo's stations on the night of 23 to 24/10/2026: « Stade de Terre Sainte » does not rent, takes bikes back.
  const NOW = new Date("2026-10-23T20:35:00Z");
  const stations = parseInfo(json("altervelo_station_information.json").data.stations);
  const status = json("altervelo_station_status.json").data.stations as { station_id: string; is_returning: boolean }[];
  const STADE = "stn_BPBfnhFT8z8LgjajN8qQgS";
  function cache(st = status) {
    const store = new MemoryStore();
    void store.put("velos:info", { value: stations, fetchedAt: NOW.getTime() });
    void store.put("velos:status", { value: st, fetchedAt: NOW.getTime() });
    return new Cache(store, () => NOW.getTime());
  }

  it("says a station that does not rent, and whether a bike can still be left there", async () => {
    const r = body(await velosLibreService(cache(), "station Stade de Terre Sainte", NOW));
    expect(r.resume).toBe("Station Altervélo Stade de Terre Sainte (Saint-Pierre) : pas de location en ce moment (dépôt possible).");
    // The same station taking no bike back either (one field changed): closed.
    const shut = status.map((s) => (s.station_id === STADE ? { ...s, is_returning: false } : s));
    expect(body(await velosLibreService(cache(shut), "station Stade de Terre Sainte", NOW)).resume).toBe("Station Altervélo Stade de Terre Sainte (Saint-Pierre) : fermée.");
  });

  it("says a place unknown is unknown", async () => {
    const r = await velosLibreService(cache(), "Zorglubville", NOW);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe(INCONNU);
  });
});
