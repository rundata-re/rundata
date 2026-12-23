import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { inMemory } from "../src/hdf5.js";
import * as viirs from "../src/providers/viirs.js";
import { agenda, matcher, periode } from "../src/tools/agenda.js";
import { qualiteEau, tapSentence } from "../src/tools/eau.js";
import { historiqueMeteo } from "../src/tools/historique.js";
import { SATELLITES, temperatureMer } from "../src/tools/mer.js";
import { restrictionsEau } from "../src/tools/secheresse.js";
import { parseAscii } from "./sst.js";
import { bases } from "./contexte.js";

// What five more tools by use promise the person on paths no test ran yet: a place unknown is said unknown, a source
// that does not answer is said as such, a commune without restriction is said without one, a measure says its day.
// The recordings already in test/fixtures.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = (now: Date, store = new MemoryStore()) => new Cache(store, () => now.getTime());
const INCONNU = "Lieu introuvable à La Réunion : « Zorglubville ».";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  bases({ climat: undefined, climatHoraire: undefined });
});

describe("restrictions_eau: a newer order of VigiEau's that leaves out a commune", () => {
  // VigiEau's zones of 24/10/2026, Saint-Joseph's alone kept, in force from 01/12/2026: later than the order written by
  // hand, so VigiEau's levels alone.
  const raw = JSON.parse(String(fixture("vigieau/zones_974.json"))) as { code: string; arrete?: Record<string, unknown> }[];
  const later = raw.filter((z) => z.code === "04_974_12").map((z) => ({ ...z, arrete: { ...z.arrete, dateDebutValidite: "2026-12-01" } }));
  const now = new Date("2026-12-05T08:00:00Z");
  beforeEach(() => vi.stubGlobal("fetch", async () => new Response(JSON.stringify(later), { headers: { "content-type": "application/json" } })));

  it("says no restriction for a commune the order leaves out, with the order's day and VigiEau to check", async () => {
    const b = body(await restrictionsEau(cache(now), "Saint-Paul"));
    expect(b.resume).toBe("Aucune restriction d'eau en vigueur à Saint-Paul.");
    expect(b.arrete_du).toBe("01/12/2026");
    expect(b.consulter).toBe("https://vigieau.gouv.fr");
    expect(b.niveaux).toBeUndefined();
    expect(b.restrictions_eau_du_robinet).toBeUndefined();
  });

  it("names only the communes still under restriction for the island", async () => {
    expect(body(await restrictionsEau(cache(now), undefined)).resume).toBe("Sécheresse à La Réunion (arrêté en vigueur depuis le 01/12/2026). Eau du robinet : crise à Saint-Joseph.");
  });

  it("says a place unknown is unknown, never « no restriction »", async () => {
    const r = await restrictionsEau(cache(now), "Zorglubville");
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe(INCONNU);
    expect(body(r).resume).toBeUndefined();
  });
});

describe("temperature_mer", () => {
  beforeEach(() => vi.stubGlobal("fetch", async () => { throw new Error("offline"); }));

  it("says the satellites and the waves do not answer for the island when nothing is kept, with no figure", async () => {
    const now = new Date("2026-11-08T20:30:00Z");
    const r = await temperatureMer(cache(now), undefined, now);
    expect(r.isError).toBe(true);
    const b = body(r);
    expect(b.erreur).toBe("Les sources satellite (NOAA) et la prévision des vagues ne répondent pas pour le moment, et rien n'est en cache.");
    expect(b.resume).toBeUndefined();
    expect(JSON.stringify(b)).not.toMatch(/\d °C/);
  });

  it("says a place unknown is unknown", async () => {
    const now = new Date("2026-11-08T20:30:00Z");
    const r = await temperatureMer(cache(now), "Zorglubville", now);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe(INCONNU);
  });

  it("says the satellite's pass of the night before « hier », with its hour at La Réunion", async () => {
    // NOAA-20's pass of 8 November at 01:39, La Réunion, read on the 9th at 00:30.
    const now = new Date("2026-11-08T20:30:00Z");
    const b = readFileSync(new URL("./fixtures/viirs_l3u_n20.nc", import.meta.url));
    const p = await viirs.readPass(inMemory(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), "N20", Date.parse("2026-11-07T21:30:00Z"));
    const store = new MemoryStore();
    await store.put(viirs.KEY, { value: { passages: [p!], sondes: [] }, fetchedAt: now.getTime() - 300_000 });
    await store.put(SATELLITES, { value: [{ source: "acspo", jours: [parseAscii(String(fixture("acspo.ascii")), "2026-11-06")], lu: now.getTime() }], fetchedAt: now.getTime() });
    const r = body(await temperatureMer(cache(now, store), "Saint-Pierre", now));
    expect(r.mesure).toMatchObject({ produit: "passage du satellite", heure_mesure: "08/11 01:39", jour_mesure: "2026-11-08", quand: "hier à 01:39" });
    expect(r.resume).toContain("mesurée par satellite (passage d'hier à 01:39, NOAA-20, point de mesure à 1,2 km).");
  });
});

describe("evenements", () => {
  const now = new Date("2026-10-24T04:00:00Z"); // Saturday 24 October, 08:00 at La Réunion

  it("says a place unknown is unknown, before reading any agenda", async () => {
    const fetch = vi.fn(async () => new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const r = await agenda(cache(now), "Zorglubville", undefined, undefined, now);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe(INCONNU);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads « après-demain » as the day after tomorrow, never as « demain »", () => {
    expect(periode("après-demain soir", now)).toEqual({ du: "2026-10-26", au: "2026-10-26", soir: true, nom: "après-demain soir" });
    expect(periode("apres_demain", now)).toEqual({ du: "2026-10-26", au: "2026-10-26", soir: false, nom: "après-demain" });
  });

  it("reads « la semaine prochaine » as next Monday to Sunday, asked on a Sunday or midweek", () => {
    const week = { du: "2026-10-26", au: "2026-11-01", soir: false, nom: "la semaine prochaine" };
    expect(periode("la semaine prochaine", new Date("2026-10-25T04:00:00Z"))).toEqual(week);
    expect(periode("next week", new Date("2026-10-21T04:00:00Z"))).toEqual(week);
  });

  it("filters nothing out on a subject made of small words only", () => {
    expect(matcher("de la")).toBeNull();
  });
});

describe("historique_meteo", () => {
  const now = new Date("2026-10-24T08:00:00Z");

  it("says its copy of the archive is not read, with where to look, for the island and a place", async () => {
    bases({ climat: { all: async () => { throw new Error("down"); } } });
    for (const lieu of [undefined, "Cilaos"]) {
      const r = await historiqueMeteo(cache(now), lieu, { jours: 7 }, now);
      expect(r.isError).toBe(true);
      expect(body(r)).toEqual({ erreur: "rundata.re n'a pas pu relire sa copie de l'archive des mesures de Météo-France\u00a0: les jours demandés ne sont pas donnés pour le moment.", consulter: "https://meteo.data.gouv.fr/datasets/6569b51ae64326786e4e8e1a" });
    }
  });

  it("says a date it does not understand, with the forms it reads", async () => {
    bases({ climat: { all: async () => { throw new Error("not asked"); } } });
    const r = await historiqueMeteo(cache(now), "Cilaos", { du: "hier soir" }, now);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe("Date non comprise : écrire « 2026-10-01 », « 01/10/2026 », « 2026-10 » (un mois) ou « 2006 » (une année).");
  });

  it("says a place unknown is unknown", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(String(fixture("historique/climat.sql")));
    bases({ climat: { all: async <T>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...(params as (string | number)[])) as T[] } });
    const r = await historiqueMeteo(cache(now), "Zorglubville", { jours: 7 }, now);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe(INCONNU);
  });
});

describe("qualite_eau", () => {
  const now = new Date("2026-10-24T08:00:00Z");

  it("says a place unknown is unknown", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const r = await qualiteEau(cache(now), "Zorglubville", undefined, now);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe(INCONNU);
  });

  it("says a network without analysis for 6 months as such, never « conforme »", () => {
    const s = tapSentence({ reseau: "CILAOS BOURG", analyses_6_mois: 0 } as Parameters<typeof tapSentence>[0], "à Cilaos");
    expect(s).toBe("Pas d'analyse publiée depuis 6 mois pour le réseau CILAOS BOURG à Cilaos.");
  });
});
