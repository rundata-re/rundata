import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { counted } from "../src/budget.js";
import { Cache } from "../src/cache.js";
import * as climat from "../src/providers/climat.js";
import { STATIONS_974, VEILLE, type Veille } from "../src/providers/meteofrance-stations.js";
import * as meteorOi from "../src/providers/meteor-oi.js";
import * as uv from "../src/providers/uv.js";
import * as uvm from "../src/providers/uv-mesure.js";
import { LICENCES } from "../src/providers/autorisations.js";
import { historiqueMeteo, nothing, parseDate, period, TODAY } from "../src/tools/historique.js";
import { lien } from "../src/tools/citer.js";
import { hourlyLead, pageNote } from "../src/web/historique.js";
import { resolvePlace } from "../src/places/resolve.js";
import { pluieDabord } from "../src/tools/representativeness.js";
import { bases, dansLeWorker, horsWorker } from "./contexte.js";
const donnerClimat = (d?: climat.ClimatDb, horaire?: climat.ClimatDb) => bases({ climat: d, climatHoraire: horaire });

// Real rows of the archive (scripts/build-climat.py): eight stations, the years 2006, 2025 and 2026 up to 23 October.
const NOW = new Date("2026-10-24T08:00:00Z");
let db: DatabaseSync;

beforeAll(() => {
  db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./fixtures/historique/climat.sql", import.meta.url), "utf8"));
});
afterEach(() => donnerClimat(undefined));

function plug() {
  let queries = 0;
  donnerClimat({
    all: async <T>(sql: string, ...params: unknown[]) => {
      queries++;
      return db.prepare(sql).all(...(params as (string | number)[])) as T[];
    },
  });
  return () => queries;
}

const json = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

describe("the period asked", () => {
  it("reads days, months and years, and ends yesterday", () => {
    expect(parseDate("01/10", false, "2026-10-23")).toBe("2026-10-01");
    expect(parseDate("01/12", false, "2026-10-23")).toBe("2025-12-01");
    expect(parseDate("2026-02", true, "2026-10-23")).toBe("2026-02-28");
    expect(parseDate("2006", false, "2026-10-23")).toBe("2006-01-01");
    expect(period(NOW, 14)).toEqual({ du: "2026-10-10", au: "2026-10-23" });
    expect(period(NOW, undefined, "2026-10")).toEqual({ du: "2026-10-01", au: "2026-10-23" });
    expect(period(NOW, undefined, "2026-10-24")).toHaveProperty("erreur");
    expect(period(NOW, undefined, "1950", "2000")).toHaveProperty("erreur");
  });
});

describe("historique_meteo", () => {
  it("says it is not there without the archive", async () => {
    const r = await historiqueMeteo(new Cache(), "Cilaos", {}, NOW);
    expect(r.isError).toBe(true);
  });

  it("takes rain, temperatures and sunshine from the best station for each, day by day", async () => {
    const queries = plug();
    const a = json(await historiqueMeteo(new Cache(), "Petite-Île", { jours: 14 }, NOW));
    expect(a.periode).toEqual({ du: "10/10/2026", au: "23/10/2026", jours: 14 });
    expect(a.stations.map((s: { station: string; mesure: string }) => [s.station, s.mesure])).toEqual([
      ["Saint-Pierre Pierrefonds (aéroport)", "pluie, températures et rafales"],
      ["Pont-Mathurin", "ensoleillement"],
      // 285 m below the place: the rain gauge above it too.
      ["Bras-Long", "pluie, à une autre altitude"],
    ]);
    expect(a.jours).toHaveLength(14);
    expect(a.jours[13]).toEqual({ date: "23/10/2026", pluie_mm: 0, tmin: 21.4, tmax: 28.6, soleil_h: 7.4, soleil_pct: 59, rafale_max_kmh: 44 });
    expect(a.pluie).toMatchObject({ total_mm: 1, jours_de_pluie: 1, normale_mm: 8 });
    expect(a.temperatures).toMatchObject({ maximales_moyenne: 28, maximales_normale: 27.6 });
    expect(a.ensoleillement).toMatchObject({ jours_gris: 2, jours_mesures: 14 });
    expect(a.resume).toMatch(/^Petite-Île, du 10\/10\/2026 au 23\/10\/2026 : 1 mm de pluie/);
    // Its records since 1999, the years after the stored ones included.
    expect(a.records.rafale_max_kmh).toEqual({ valeur: 180, date: "22/01/2002" });
    expect(a.records.par_mois[0].mois).toBe("octobre");
    expect(a.nature).toBe("mesure");
    // 4, and 2 for the « Repères » of the page (reperesMois: its station's records and recent days).
    expect(queries()).toBeLessThanOrEqual(6);
  });

  it("gives the rain also above the place when its rain gauge is more than 150 m below it, never instead of it", async () => {
    plug();
    // Petite-Île (306 m), from 1 to 23 October 2026: Pierrefonds, 285 m below, had 2 mm; Bras-Long, 204 m above, 12,7 mm.
    const a = json(await historiqueMeteo(new Cache(), "Petite-Île", { du: "01/10/2026", au: "23/10/2026" }, NOW));
    expect(a.stations[0]).toMatchObject({ station: "Saint-Pierre Pierrefonds (aéroport)", mesure: "pluie, températures et rafales", ecart_altitude_m: -285 });
    expect(a.pluie.total_mm).toBe(2);
    expect(a.pluie_autre_altitude).toMatchObject({ station: "Bras-Long", altitude_m: 510, distance_km: 16.8, ecart_altitude_m: 204, total_mm: 12.7, jours_mesures: 23 });
    expect(a.stations.map((s: { station: string; mesure: string }) => [s.station, s.mesure])).toContainEqual(["Bras-Long", "pluie, à une autre altitude"]);
    expect(a.resume).toContain("Saint-Pierre Pierrefonds (aéroport) est 285\u00a0m plus bas que Petite-Île\u00a0; plus haut, à Bras-Long (510\u00a0m, 16,8\u00a0km, direction NNO), 12,7\u00a0mm de pluie sur la même période.");
    // Within 150 m, one station as before.
    const c = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "01/10/2026", au: "23/10/2026" }, NOW));
    expect(c.pluie_autre_altitude).toBeUndefined();
  });

  it("answers for one day, years back", async () => {
    plug();
    const a = json(await historiqueMeteo(new Cache(), "Sainte-Marie", { du: "24/10/2006" }, NOW));
    expect(a.jours).toEqual([{ date: "24/10/2006", pluie_mm: 0.6, tmin: 21.4, tmax: 27.3, soleil_h: 7.8, soleil_pct: 62, rafale_max_kmh: 40 }]);
    // Météo-France's day of rain, from 10 h to 10 h the next day, said: the hours of the day may show none of it.
    expect(a.resume).toMatch(/le 24\/10\/2006 : 0,6 mm de pluie à Saint-Denis Gillot \(aéroport\), du 24\/10 10\u00a0h au 25\/10 10\u00a0h\u00a0; minimale 21,4 °C, maximale 27,3 °C/);
  });

  it("goes month by month over a longer period, each against its normal", async () => {
    plug();
    const a = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2025-01", au: "2026-09" }, NOW));
    expect(a.jours).toBeUndefined();
    expect(a.mois).toHaveLength(21);
    expect(a.mois[0]).toMatchObject({ mois: "janvier 2025" });
    expect(a.mois[0].pluie_normale_mm).toBeGreaterThan(100);
  });

  describe("the UV index measured at Moufia, the days gone (avis n° 38)", () => {
    const row = (vals: Record<number, number>) => Array.from({ length: 24 }, (_, h) => vals[h] ?? null);
    const etat: uvm.Etat = { essai: NOW.getTime(), lu: NOW.getTime(), debut: "2026-10-20", heures: { "2026-10-20": row({ 11: 9.4, 12: 11.2 }), "2026-10-21": row({ 12: 10.1 }), "2026-10-23": row({ 10: 12.3 }) } };
    const cams = readFileSync(new URL("./fixtures/cams_uv.json", import.meta.url), "utf8");
    afterEach(() => {
      horsWorker();
      vi.unstubAllGlobals();
    });
    const plugAll = (secret: string | undefined) => {
      plug();
      dansLeWorker({ [uvm.KEY]: async () => etat }, { solardb: secret });
      vi.stubGlobal("fetch", async (input: string | URL | Request) => {
        const u = new URL(input instanceof Request ? input.url : String(input));
        if (u.hostname !== "air-quality-api.open-meteo.com") throw new TypeError(`unexpected ${u.hostname}`);
        return new Response(cams, { headers: { "content-type": "application/json" } });
      });
    };

    it("near Saint-Denis, gives each day's highest and its hours from the series' start, before CAMS's estimate, with ENERGY-Lab's credit", async () => {
      plugAll("jeton-de-test");
      const a = json(await historiqueMeteo(new Cache(), "Saint-Denis", { jours: 14 }, NOW));
      expect(a.indice_uv_mesure.debut_de_la_serie).toBe("20/10/2026");
      expect(a.indice_uv_mesure.jours.map((j: { jour: string }) => j.jour)).toEqual(["20/10/2026", "21/10/2026", "23/10/2026"]);
      expect(a.indice_uv_mesure.jours[2]).toEqual({ jour: "23/10/2026", indice_uv_max: "12 (extrême)", heure_du_max: "entre 10 h et 11 h", heures: { "11 h": 12.3 } });
      expect(a.indice_uv_mesure.jours_sans_mesure).toEqual(["22/10/2026"]);
      expect(a.resume).toMatch(/ Indice UV MESURÉ au Moufia \(Saint-Denis\), à \d+ km : jusqu'à 12 \(extrême\) le 23\/10\/2026, entre 10 h et 11 h\. Mesures gardées depuis le 20\/10\/2026 seulement : rien avant\. Indice UV estimé par le modèle Copernicus CAMS, pas mesuré : /);
      expect(a.sources.map((s: { source: string }) => s.source)).toEqual(expect.arrayContaining([uvm.SOURCE.nom, uvm.SOURCE_OZONE.nom, uv.SOURCE.nom]));
      expect(a.indice_uv_estime.nature).toBe("estimation du modèle, pas une mesure");
    });

    it("adds no phrase when no day asked is in the series, the block alone saying why", async () => {
      plugAll("jeton-de-test");
      const a = json(await historiqueMeteo(new Cache(), "Saint-Denis", { du: "2026-10-01", au: "2026-10-12" }, NOW));
      expect(a.resume).not.toContain("MESURÉ au Moufia");
      expect(a.indice_uv_mesure).toMatchObject({ debut_de_la_serie: "20/10/2026", jours: [] });
      expect(a.indice_uv_mesure.a_savoir).toContain("aucune mesure avant ce jour");
    });

    it("says nothing of it farther away, without the token, or for the page's hours", async () => {
      plugAll("jeton-de-test");
      const far = json(await historiqueMeteo(new Cache(), "Cilaos", { jours: 14 }, NOW));
      expect(far.indice_uv_mesure).toBeUndefined();
      expect(JSON.stringify(far.sources)).not.toContain(uvm.SOURCE.nom);
      const page = json(await historiqueMeteo(new Cache(), "Saint-Denis", { jours: 14, uvMesure: false }, NOW));
      expect(page.indice_uv_mesure).toBeUndefined();
      plugAll(undefined);
      const sans = json(await historiqueMeteo(new Cache(), "Saint-Denis", { jours: 14 }, NOW));
      expect(sans.indice_uv_mesure).toBeUndefined();
      expect(sans.resume).not.toContain("MESURÉ au Moufia");
    });
  });

  describe("the UV index of the days gone (avis n° 33)", () => {
    // CAMS's hours from 18 to 26 October 2026 (fixtures/cams_uv.json), the copy `past_days` gives.
    const cams = readFileSync(new URL("./fixtures/cams_uv.json", import.meta.url), "utf8");
    const asked: string[] = [];
    const answer = (ok: boolean) =>
      vi.stubGlobal("fetch", async (input: string | URL | Request) => {
        const u = new URL(input instanceof Request ? input.url : String(input));
        if (u.hostname !== "air-quality-api.open-meteo.com") throw new TypeError(`unexpected ${u.hostname}`);
        asked.push(u.search);
        return ok ? new Response(cams, { headers: { "content-type": "application/json" } }) : new Response("", { status: 502 });
      });
    afterEach(() => {
      vi.unstubAllGlobals();
      asked.length = 0;
    });

    it("gives each day's highest at the place's cell, said an estimate of Copernicus CAMS, never a measure", async () => {
      plug();
      answer(true);
      const a = json(await historiqueMeteo(new Cache(), "Petite-Île", { jours: 14 }, NOW));
      expect(asked).toHaveLength(1);
      expect(new URLSearchParams(asked[0]).get("past_days")).toBe(String(uv.PAST_DAYS));
      const cell = uv.at(uv.parse(JSON.parse(cams)), 55.505, -21.355)!;
      // The days of the period CAMS has: 18 to 23 October, not today's.
      expect(a.indice_uv_estime).toEqual({
        nature: "estimation du modèle, pas une mesure",
        source_uv: "Copernicus CAMS",
        jours: ["18", "19", "20", "21", "22", "23"].map((d) => ({ jour: `${d}/10/2026`, indice_uv_max: `${cell.max[`2026-10-${d}`]} (${uv.level(cell.max[`2026-10-${d}`])})` })),
        a_savoir: "L'indice le plus haut de chaque jour, estimé par le modèle (maille de 45 km), pas mesuré.",
      });
      expect(a.resume).toMatch(/ Indice UV estimé par le modèle Copernicus CAMS, pas mesuré : jusqu'à \d+ \([^)]+\) le \d\d\/10\/2026\.$/);
      expect(JSON.stringify(a.indice_uv_estime)).not.toMatch(/(?<!pas )mesuré|mesure de l'indice UV au/);
      expect(a.sources.map((s: { source: string }) => s.source)).toContain(uv.SOURCE.nom);
      // Credited by a name that holds for a day gone too: never « prévu ».
      expect(JSON.stringify(a.sources)).not.toMatch(/UV prévu/);
      // The measures stay what they were.
      expect(a.nature).toBe("mesure");
      expect(a.jours).toHaveLength(14);
    });

    it("says one day's alone, and nothing when CAMS does not answer or the days are older than its copy", async () => {
      plug();
      answer(true);
      const one = json(await historiqueMeteo(new Cache(), "Petite-Île", { du: "22/10/2026" }, NOW));
      expect(one.indice_uv_estime.jours).toHaveLength(1);
      expect(one.resume).toMatch(/pas mesuré : \d+ \([^)]+\) le 22\/10\/2026\.$/);
      asked.length = 0;
      const old = json(await historiqueMeteo(new Cache(), "Sainte-Marie", { du: "24/10/2006" }, NOW));
      expect(old.indice_uv_estime).toBeUndefined();
      expect(asked).toEqual([]);
      answer(false);
      const down = json(await historiqueMeteo(new Cache(), "Petite-Île", { jours: 14 }, NOW));
      expect(down.indice_uv_estime).toBeUndefined();
      expect(down.jours).toHaveLength(14);
      expect(down.sources.map((s: { source: string }) => s.source)).not.toContain(uv.SOURCE.nom);
    });
  });

  it("tours the island's climates without a place, in one read", async () => {
    const queries = plug();
    const { value } = await counted(50, async () => json(await historiqueMeteo(new Cache(), undefined, {}, NOW)));
    expect(value.stations.map((s: { zone: string }) => s.zone)).toEqual([
      "nord (Saint-Denis)", "ouest (côte sous le vent)", "sud (Saint-Pierre)", "est (au vent)", "Hauts (Plaine des Cafres)", "cirque de Cilaos",
    ]);
    expect(value.stations[0].pluie).toMatchObject({ total_mm: 16.8, normale_mm: 43, rapport_a_la_normale: "39 %" });
    expect(value.resume).toMatch(/^La Réunion du 24\/09\/2026 au 23\/10\/2026/);
    expect(queries()).toBe(2);
  });
});

describe("historique_meteo, hour by hour", () => {
  // Real rows of the hourly archive (scripts/build-climat-h.py): Cilaos, Gillot and Plaine des Palmistes, October 2026 up to the 24th at 8 h.
  let hdb: DatabaseSync;
  beforeAll(() => {
    hdb = new DatabaseSync(":memory:");
    hdb.exec(readFileSync(new URL("./fixtures/historique/climat-h.sql", import.meta.url), "utf8"));
  });
  const both = () => {
    let queries = 0;
    const of = (d: DatabaseSync) => ({
      all: async <T>(sql: string, ...params: unknown[]) => {
        queries++;
        return d.prepare(sql).all(...(params as (string | number)[])) as T[];
      },
    });
    donnerClimat(of(db), of(hdb));
    return () => queries;
  };

  it("says yesterday hour by hour: when the sun shone, the coldest and warmest hours, the strongest gust", async () => {
    both();
    const a = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-23" }, NOW));
    expect(a.resume).toContain("Heure par heure (station Cilaos) — 23/10 : pas de pluie\u00a0; soleil entre 8 h et 14 h\u00a0; 10,8 °C à 5 h, 25,8 °C à 12 h\u00a0; rafale max 27 km/h vers 13 h");
    expect(a.heure_par_heure.heures).toHaveLength(24);
    expect(a.heure_par_heure.heures[12]).toMatchObject({ heure: "23/10 12 h", temperature: 25.8, soleil_min: 56, vent_de: "SO" });
    expect(a.heure_par_heure.par_jour[0]).toMatchObject({ pluie_mm: 0, heures_ensoleillees: 6, tmax: { valeur: 25.8, heure: "12 h" } });
    expect(a.sources.map((x: { source: string }) => x.source).join()).toMatch(/horaires/);
  });

  it("sends today to meteo_actuelle when its first hours are asked, never « no station »", async () => {
    both();
    const a = json(await historiqueMeteo(new Cache(), "Saint-Pierre", { du: "2026-10-24" }, NOW));
    expect(a.resume).toContain(TODAY);
    expect(a.resume).not.toMatch(/Aucune station|lendemain/);
    expect(a.a_savoir[0]).toContain("Pour aujourd'hui depuis minuit (température la plus haute et la plus basse, pluie), voir meteo_actuelle");
  });

  it("says the archive's notes without the assistant's words", async () => {
    // 24/11/2026, /historique online: « …voir meteo_actuelle ; pour les jours à venir, prevision_meteo » in the list of notes.
    both();
    const a = json(await historiqueMeteo(new Cache(), "Saint-Pierre", { du: "2026-10-20" }, NOW));
    const notes = a.a_savoir.map(pageNote).join("\n");
    expect(notes).not.toMatch(/meteo_actuelle|prevision_meteo|hier_provisoire|detail/);
    expect(notes).toContain('Pour aujourd&#39;hui depuis minuit (température la plus haute et la plus basse, pluie), et pour les jours à venir, voir <a href="/meteo">la page Météo</a>.');
    expect(notes).toContain("hier est donné à titre provisoire");
  });

  it("names the rainy hours, each value being the hour that ends then", async () => {
    both();
    const a = json(await historiqueMeteo(new Cache(), "Plaine des Palmistes", { du: "2026-10-21" }, NOW));
    expect(a.resume).toContain("pluie entre 1 h et 2 h, entre 12 h et 15 h, entre 16 h et 18 h, entre 21 h et 22 h (4,4 mm, dont 1,8 mm en une heure, entre 14 h et 15 h)");
    expect(a.heure_par_heure.par_jour[0].heures_de_pluie).toContain("15 h : 1,8 mm");
  });

  it("gives last night, today up to the last hour published", async () => {
    both();
    const a = json(await historiqueMeteo(new Cache(), "Sainte-Marie", { du: "2026-10-24" }, NOW));
    expect(a.erreur).toBeUndefined();
    expect(a.heure_par_heure.stations[0].station).toBe("Saint-Denis Gillot (aéroport)");
    expect(a.heure_par_heure.heures.at(-1).heure).toBe("24/10 8 h");
    expect(a.resume).toContain("24/10 (jour incomplet, publié jusqu'à 8 h) : ");
    expect(a.heure_par_heure.jusqu_a).toBe("24/10/2026 8 h");
  });

  it("says a day cut short by the hours not published yet is incomplete, with its last hour, never as the whole day", async () => {
    both();
    // 25/10 at 1 h: yesterday's file stops at 8 h until the next one comes out.
    const night = new Date("2026-10-24T21:00:00Z");
    const a = json(await historiqueMeteo(new Cache(), "Sainte-Marie", { du: "2026-10-23", au: "2026-10-24", detail: "heure" }, night));
    expect(a.heure_par_heure.jusqu_a).toBe("24/10/2026 8 h");
    expect(a.heure_par_heure.heures.at(-1).heure).toBe("24/10 8 h");
    const [whole, cut] = a.heure_par_heure.par_jour;
    expect(whole.jour_incomplet).toBeUndefined();
    expect(cut).toMatchObject({ date: whole.date.replace("23", "24"), jusqu_a: "8 h" });
    expect(cut.jour_incomplet).toMatch(/^mesures publiées jusqu'à 8 h seulement : .*pas pour la journée entière$/);
    expect(a.resume).toContain("24/10 (jour incomplet, publié jusqu'à 8 h) : ");
    expect(a.resume).not.toMatch(/23 h\)|jusqu'à 23 h/);
  });

  it("says a day with no hour published yet is not published, with no figure for it", async () => {
    both();
    // 25/10 at 0 h 30, a period ending today: none of its hours is published yet.
    const night = new Date("2026-10-24T20:30:00Z");
    const a = json(await historiqueMeteo(new Cache(), "Sainte-Marie", { du: "2026-10-23", au: "2026-10-25", detail: "heure" }, night));
    const none = a.heure_par_heure.par_jour.at(-1);
    // Its date and why, nothing else: no total, no mean, no extreme.
    expect(none).toEqual({ date: "25/10/2026", jour_incomplet: "aucune heure de ce jour n'est encore publiée" });
    expect(a.resume).toContain("25/10 : pas encore publié");
    expect(a.resume).not.toMatch(/25\/10 : (?!pas encore publié)/);
    expect(a.heure_par_heure.jusqu_a).toBe("24/10/2026 8 h");
  });

  it("never calls a past day incomplete when its station falls silent early: a gap, not hours still to be published", async () => {
    both();
    // The same hours (none after 24/10 8 h) read days later.
    const later = json(await historiqueMeteo(new Cache(), "Sainte-Marie", { du: "2026-10-23", au: "2026-10-24", detail: "heure" }, new Date("2026-10-28T08:00:00Z")));
    expect(later.heure_par_heure.par_jour.map((d: { jour_incomplet?: string }) => d.jour_incomplet)).toEqual([undefined, undefined]);
    expect(later.resume).not.toContain("jour incomplet");
  });

  it("leaves the hours out over a longer period, or when asked by day", async () => {
    both();
    const long = json(await historiqueMeteo(new Cache(), "Cilaos", { jours: 14 }, NOW));
    expect(long.heure_par_heure).toBeUndefined();
    const forced = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-17", au: "2026-10-23", detail: "heure" }, NOW));
    expect(forced.heure_par_heure.heures).toHaveLength(7 * 24);
    const daily = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-23", detail: "jour" }, NOW));
    expect(daily.heure_par_heure).toBeUndefined();
  });

  it("stays within a few queries", async () => {
    const queries = both();
    await counted(50, async () => historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-22", au: "2026-10-23" }, NOW));
    // Daily: stations, years, records and the year after them; hourly: stations, months.
    expect(queries()).toBe(6);
  });
});

describe("station names", () => {
  it("are written as people write them", () => {
    expect(climat.stationName("97418110", "GILLOT-AEROPORT")).toBe("Saint-Denis Gillot (aéroport)");
    expect(climat.stationName("x", "PLAINE DES CAFRES")).toBe("Plaine des Cafres");
    expect(climat.stationName("x", "ST-LEU")).toBe("Saint-Leu");
    expect(climat.stationName("x", "ILET A VIDOT")).toBe("Ilet à Vidot");
  });

  it("cites the place's weather page for yesterday alone, loaded too: /historique shows no single day", async () => {
    plug();
    const loaded = json(await historiqueMeteo(new Cache(), "Saint-Pierre", { jours: 1 }, NOW));
    expect(loaded.hier_provisoire).toBeUndefined();
    expect(loaded.resume).not.toMatch(/pas encore|n'est pas disponible/);
    expect(lien("historique_meteo", loaded)).toBe("https://rundata.re/meteo/saint-pierre?ref=mcp");
    // A week, or a day before yesterday: /historique as before.
    expect(lien("historique_meteo", json(await historiqueMeteo(new Cache(), "Saint-Pierre", { jours: 7 }, NOW)))).toBe("https://rundata.re/historique?ref=mcp");
    expect(lien("historique_meteo", json(await historiqueMeteo(new Cache(), "Saint-Pierre", { du: "2026-10-20", au: "2026-10-20" }, NOW)))).toBe("https://rundata.re/historique?ref=mcp");
  });
});

describe("nothing measured", () => {
  const now = new Date("2026-10-25T02:27:00+04:00");
  const LOADED = "Météo-France publie les mesures d'un jour le lendemain, d'habitude dans la matinée, et rundata.re les charge vers midi (heure de La Réunion), ou dans l'après-midi quand Météo-France publie plus tard";
  it("says that yesterday is not loaded yet, with the last day loaded, never that no station measured", () => {
    expect(nothing("Saint-Denis", { du: "2026-10-24", au: "2026-10-24" }, now, "2026-10-23")).toBe(
      `Les mesures du 24/10/2026 ne sont pas encore disponibles : ${LOADED}. Dernier jour disponible : 23/10/2026. Pour maintenant, meteo_actuelle.`,
    );
    expect(nothing("Saint-Denis", { du: "2026-10-22", au: "2026-10-24" }, now, "2026-10-22")).toMatch(/^Les mesures du 23\/10\/2026 au 24\/10\/2026 ne sont pas encore disponibles .* Dernier jour disponible : 22\/10\/2026\./);
    // Nothing read at all: no last day to give, and no « no station » either.
    expect(nothing("Saint-Denis", { du: "2026-10-24", au: "2026-10-24" }, now)).toBe(
      `Les mesures du 24/10/2026 ne sont peut-être pas encore disponibles : ${LOADED}. Réessayer plus tard\u00a0; pour maintenant, meteo_actuelle.`,
    );
  });
  it("sends today to meteo_actuelle, which has it since midnight, never « tomorrow » nor « no station »", async () => {
    expect(nothing("Saint-Pierre", { du: "2026-10-25", au: "2026-10-25" }, now, "2026-10-23")).toBe(TODAY);
    expect(TODAY).not.toMatch(/demain|lendemain/);
    expect(nothing("Saint-Pierre", { du: "2026-10-24", au: "2026-10-25" }, now, "2026-10-23")).toMatch(/Dernier jour disponible : 23\/10\/2026\. Pour maintenant, meteo_actuelle\. Aujourd'hui n'est pas dans cette archive/);
    // Without the hourly archive, today is outside the period: the same words.
    plug();
    expect(json(await historiqueMeteo(new Cache(), "Saint-Pierre", { du: "2026-10-25" }, now)).erreur).toBe(TODAY);
  });
  it("says that no station measured over an older or longer period, or when the days asked are loaded", () => {
    expect(nothing("Mafate", { du: "2026-10-01", au: "2026-10-20" }, now, "2026-10-24")).toBe("Aucune station ne mesurait à Mafate ou près de là sur cette période.");
    expect(nothing("Mafate", { du: "2026-09-25", au: "2026-10-24" }, now)).toMatch(/^Aucune station/);
    expect(nothing("Mafate", { du: "2026-10-24", au: "2026-10-24" }, now, "2026-10-24")).toMatch(/^Aucune station/);
  });
  it("answers « hier » before the day is loaded: the last day, no hint to donner_avis", async () => {
    const queries = plug();
    const a = json(await historiqueMeteo(new Cache(), "Saint-Denis", { du: "2026-10-24" }, now));
    expect(a.resume.trim()).toBe(`Les mesures du 24/10/2026 ne sont pas encore disponibles : ${LOADED}. Dernier jour disponible : 23/10/2026. Pour maintenant, meteo_actuelle.`);
    expect(a.signaler).toBeUndefined();
    // The last day comes from the rows already read: no query more.
    expect(queries()).toBe(2);
    // Three days up to yesterday: the two loaded, and the third said pending.
    const b = json(await historiqueMeteo(new Cache(), "Saint-Denis", { jours: 3 }, now));
    expect(b.jours.map((d: { date: string }) => d.date)).toEqual(["22/10/2026", "23/10/2026", "24/10/2026"]);
    expect(b.resume).toMatch(/ Les mesures du 24\/10\/2026 ne sont pas encore disponibles : .* Dernier jour disponible : 23\/10\/2026\.$/);
    // Today: never « hier » as the last day published, nor « tomorrow »: meteo_actuelle has it since midnight.
    expect(period(now, undefined, "2026-10-25")).toEqual({ erreur: TODAY });
    expect(period(now, undefined, "2026-10-27")).toEqual({ erreur: `Pas encore de mesure pour cette date : ${LOADED}. Pour aujourd'hui, voir meteo_actuelle.` });
  });

  // The day before as the scheduled event kept it at 00:20 (providers/meteofrance.ts keepVeille).
  const kept = async (stations: Veille["stations"], jour = "2026-10-24") => {
    const c = new Cache();
    await c.keep(VEILLE, { jour, complet: true, stations } satisfies Veille);
    return c;
  };

  it("gives yesterday 0 h to 24 h from the hourly readings until the day is loaded, as the hours added up", async () => {
    plug();
    const c = await kept({ "97418110": { rr: 3.2, tn: 21.4, tx: 27.9 }, "97416463": { rr: 0 } });
    const a = json(await historiqueMeteo(c, "Saint-Denis", { du: "2026-10-24" }, now));
    // Known since 00:20: never « not available yet » beside it, nor Météo-France's daily value.
    expect(a.resume.trim()).toBe(
      "Hier, 24/10/2026 de 0 h à 24 h (heure de La Réunion), cumul des mesures horaires de Météo-France, pas la valeur quotidienne officielle\u00a0: " +
        "pluie 3,2 mm, températures de 21,4 °C à 27,9 °C à Saint-Denis Gillot (aéroport).",
    );
    expect(a.hier_provisoire).toMatchObject({
      jour: "24/10/2026", periode: "0 h–24 h, heure de La Réunion", nature: "cumul des mesures horaires",
      pluie: { mm: 3.2, station: "Saint-Denis Gillot (aéroport)", altitude_m: 8 },
      temperatures: { min: 21.4, max: 27.9, station: "Saint-Denis Gillot (aéroport)" },
    });
    expect(a.hier_provisoire.a_savoir).toContain("pas la valeur quotidienne officielle de climatologie, qui compte la pluie de 10 h à 10 h le lendemain");
    expect(a.signaler).toBeUndefined();
    // Météo-France's own day, 10 h to 10 h, is said with it.
    expect(a.a_savoir).toContain("La pluie d'un jour est celle tombée de 10 h ce jour-là à 10 h le lendemain (heure de La Réunion), comme Météo-France la compte.");
    expect(a.sources.map((s: { source: string }) => s.source)).toContain("Stations Météo-France (mesures toutes les 6 minutes)");
    // /historique has nothing of that day yet; the place's weather page shows it (« provisoire »): that page is cited.
    expect(lien("historique_meteo", a)).toBe("https://rundata.re/meteo/saint-denis?ref=mcp");
    // With days loaded besides it, /historique, which shows them.
    plug();
    const b = json(await historiqueMeteo(await kept({ "97418110": { rr: 3.2, tn: 21.4, tx: 27.9 } }), "Saint-Denis", { jours: 3 }, now));
    expect(b.hier_provisoire).toBeDefined();
    expect(lien("historique_meteo", b)).toBe("https://rundata.re/historique?ref=mcp");
  });

  it("gives yesterday's rain hour by hour at every gauge of a commune, while the hourly archive has not got it", async () => {
    plug();
    // Made-up hours (index 0: 00:00 to 01:00), at Saint-Philippe's two gauges.
    const h = (wet: Record<number, number>) => Array.from({ length: 24 }, (_, k) => wet[k] ?? 0);
    const c = await kept({
      "97417340": { rr: 41.6, rr_h: h({ 6: 7.9, 7: 33.7 }) },
      "97417360": { rr: 0.4, rr_h: h({ 7: 0.4 }) },
    });
    const a = json(await historiqueMeteo(c, "Saint-Philippe", { du: "2026-10-24" }, now));
    expect(a.hier_heure_par_heure.stations).toEqual([
      { station: "Le Tremblet", pluie_mm: 41.6, heures_de_pluie: ["entre 6 h et 7 h : 7,9 mm", "entre 7 h et 8 h : 33,7 mm"] },
      { station: "Le Baril", pluie_mm: 0.4, heures_de_pluie: ["entre 7 h et 8 h : 0,4 mm"] },
    ]);
    expect(a.resume).toContain(
      "Pluie d'hier heure par heure, 24/10/2026, cumul des mesures horaires de Météo-France aux pluviomètres de Saint-Philippe : " +
        "Le Tremblet 41,6 mm (entre 6 h et 7 h : 7,9 mm, entre 7 h et 8 h : 33,7 mm)\u00a0; Le Baril 0,4 mm (entre 7 h et 8 h : 0,4 mm). Les autres heures, pas de pluie mesurée.",
    );
    // A day kept before its hours were: the day only, as before.
    const b = json(await historiqueMeteo(await kept({ "97417340": { rr: 41.6 } }), "Saint-Philippe", { du: "2026-10-24" }, now));
    expect(b.hier_heure_par_heure).toBeUndefined();
    expect(b.hier_provisoire.pluie.mm).toBe(41.6);
  });

  it("takes the temperatures from the nearest station that has all their hours, when the rain's station has not", async () => {
    plug();
    const c = await kept({ "97418110": { rr: 0.4, tx: 28.1 }, "97418123": { rr: 0.6, tn: 21.9, tx: 28.4 } });
    const a = json(await historiqueMeteo(c, "Saint-Denis", { du: "2026-10-24" }, now));
    expect(a.resume).toMatch(/officielle\u00a0: pluie 0,4 mm à Saint-Denis Gillot \(aéroport\), températures de 21,9 °C à 28,4 °C à La Mare - CIRAD\.$/);
    expect(a.hier_provisoire.pluie.station).toBe("Saint-Denis Gillot (aéroport)");
    expect(a.hier_provisoire.temperatures).toMatchObject({ min: 21.9, max: 28.4, station: "La Mare - CIRAD" });
    // The rain alone when no station has every hour of both temperatures.
    const r = json(await historiqueMeteo(await kept({ "97418110": { rr: 0.4, tx: 28.1 } }), "Saint-Denis", { du: "2026-10-24" }, now));
    expect(r.resume).toMatch(/officielle\u00a0: pluie 0,4 mm à Saint-Denis Gillot \(aéroport\)\.$/);
    expect(r.hier_provisoire).not.toHaveProperty("temperatures");
  });

  it("gives the rain at the nearest gauge, 354 m higher, and the temperatures at the best-placed station: Colimaçons", async () => {
    plug();
    // As read on 21/11/2026 for the 20th: 11,2 mm at Colimaçons (7 mm from 15 h to 16 h), 3,4 mm at Piton Saint-Leu.
    // The temperature's 3 km per 100 m put Piton Saint-Leu, 9,1 km away, before the gauge 1,6 km from the place.
    const h = (wet: Record<number, number>) => Array.from({ length: 24 }, (_, k) => wet[k] ?? 0);
    const c = await kept({
      "97413520": { rr: 11.2, rr_h: h({ 14: 1.6, 15: 7, 16: 2.6 }) },
      "97413580": { rr: 3.4, rr_h: h({ 15: 3.4 }), tn: 19.8, tx: 27.1 },
      "97413550": { tn: 20.6, tx: 28.3 },
    });
    const a = json(await historiqueMeteo(c, "Colimaçons", { du: "2026-10-24" }, now));
    expect(a.hier_heure_par_heure.stations).toEqual([
      { station: "Colimaçons", pluie_mm: 11.2, heures_de_pluie: ["entre 14 h et 15 h : 1,6 mm", "entre 15 h et 16 h : 7 mm", "entre 16 h et 17 h : 2,6 mm"] },
    ]);
    expect(a.hier_provisoire.pluie).toMatchObject({ mm: 11.2, station: "Colimaçons", distance_km: 1.6, altitude_m: 798 });
    // The altitude is still said, as a warning, beside the gauge.
    expect(a.hier_provisoire.pluie.avertissements[0]).toMatch(/^La station est 354 m plus haut que Les Colimaçons/);
    expect(a.hier_provisoire.temperatures).toMatchObject({ min: 20.6, max: 28.3, station: "Étang Saint-Leu - CIRAD", distance_km: 4.1 });
    expect(a.resume).toMatch(/officielle\u00a0: pluie 11,2 mm à Colimaçons, températures de 20,6 °C à 28,3 °C à Étang Saint-Leu - CIRAD\./);
    expect(a.resume).not.toContain("Piton Saint-Leu");
  });

  it("ranks the rain gauges by distance and 1 km per 100 m (pluieDabord), not by the temperature's 3 km", () => {
    const order = (lieu: string, ids: string[]) => {
      const p = resolvePlace(lieu)!.lieu;
      return STATIONS_974.filter(([id]) => ids.includes(id))
        .map(([id, nom, lat, lon, altitude_m]) => ({ nom, r: pluieDabord(p, { source: "meteofrance", id, nom, lat, lon, altitude_m, variables: [] }) }))
        .sort((u, v) => u.r - v.r).map((x) => x.nom);
    };
    // Colimaçons, 1,6 km and 354 m up, before Piton Saint-Leu, 9,1 km away and 86 m up.
    expect(order("Colimaçons", ["97413520", "97413580"])).toEqual(["Colimaçons", "Piton Saint-Leu"]);
    // The altitude still counts: Saint-Denis by the sea reads Le Chaudron, not Le Colorado 668 m up, though nearer.
    const denis = resolvePlace("Saint-Denis")!.lieu;
    const [chaudron, colorado] = ["Chaudron", "Colorado"].map((n) => STATIONS_974.find(([, nom]) => nom === n)!);
    const r = (x: typeof chaudron) => pluieDabord(denis, { source: "meteofrance", id: x[0], nom: x[1], lat: x[2], lon: x[3], altitude_m: x[4], variables: [] });
    expect(r(chaudron)).toBeLessThan(r(colorado));
  });

  it("gives yesterday at each station of the island's tour, until the day is loaded", async () => {
    plug();
    const c = await kept({ "97418110": { rr: 3.2, tn: 21.4, tx: 27.9 }, "97416463": { rr: 0, tn: 19.8, tx: 26.5 }, "97424410": { tn: 12.1, tx: 22 } });
    const a = json(await historiqueMeteo(c, undefined, { jours: 7 }, now));
    expect(a.resume).toContain(
      " Hier, 24/10/2026 de 0 h à 24 h, cumul des mesures horaires de Météo-France, pas la valeur quotidienne officielle\u00a0: " +
        "Saint-Denis Gillot (aéroport) 3,2 mm\u00a0; Saint-Pierre Pierrefonds (aéroport) 0 mm\u00a0; ",
    );
    expect(a.resume).not.toMatch(/pas encore disponibles/);
    expect(a.hier_provisoire.nature).toBe("cumul des mesures horaires");
    expect(a.hier_provisoire.stations[0]).toEqual({ zone: "nord (Saint-Denis)", station: "Saint-Denis Gillot (aéroport)", pluie_mm: 3.2, temperature_min: 21.4, temperature_max: 27.9 });
    expect(a.sources.map((s: { source: string }) => s.source)).toContain("Stations Météo-France (mesures toutes les 6 minutes)");
    // Not kept for that day: « not yet », as before.
    const none = json(await historiqueMeteo(await kept({ "97418110": { rr: 3.2 } }, "2026-10-23"), undefined, { jours: 7 }, now));
    expect(none.hier_provisoire).toBeUndefined();
    expect(none.resume).toMatch(/pas encore disponibles/);
  });

  it("gives no provisional day once yesterday is loaded, nor one kept for another day", async () => {
    plug();
    const loaded = json(await historiqueMeteo(await kept({ "97418110": { rr: 3.2 } }, "2026-10-23"), "Saint-Denis", { du: "2026-10-23" }, new Date("2026-10-24T08:00:00Z")));
    expect(loaded.hier_provisoire).toBeUndefined();
    const other = json(await historiqueMeteo(await kept({ "97418110": { rr: 3.2 } }, "2026-10-23"), "Saint-Denis", { du: "2026-10-24" }, now));
    expect(other.hier_provisoire).toBeUndefined();
    expect(other.resume).not.toMatch(/cumul des mesures horaires/);
  });
});

describe("MétéoR-OI's days", () => {
  const at = new Date("2026-11-19T08:00:00Z");
  // Marla's days as the pass of 23:53 kept them (providers/meteor-oi.ts ajouterJour).
  const withDays = async () => {
    const c = new Cache();
    let j = meteorOi.ajouterJour(undefined, "2026-11-16", { MDM1570: { pluie_mm: 4.2, tmin: 9.8, tmax: 19.4, jusqu_a: "23:50" } });
    j = meteorOi.ajouterJour(j, "2026-11-17", { MDM1570: { pluie_mm: 11.5, tmin: 10.1, tmax: 17.9, jusqu_a: "23:50" } });
    j = meteorOi.ajouterJour(j, "2026-11-18", { MDM1570: { pluie_mm: 0, tmin: 8.7, tmax: 20.3, jusqu_a: "23:53" } });
    await c.keep(meteorOi.JOURS_KEY, j);
    return c;
  };

  it("gives an amateur station's days last, never first, with the association's credit and link, from its first day kept", async () => {
    plug();
    const a = json(await historiqueMeteo(await withDays(), "Marla", { du: "2026-11-15", au: "2026-11-18", detail: "jour" }, at));
    // After Météo-France's sentence, never before it.
    expect(a.resume.startsWith("Les mesures du 15/11/2026 au 18/11/2026 ne sont pas encore disponibles")).toBe(true);
    expect(a.resume.endsWith(
      " Aussi, station amateur (MétéoR-OI), fiabilité non vérifiée, à Marla (1570\u00a0m, 0,5\u00a0km, direction NO)\u00a0: 15,7\u00a0mm de pluie, températures de 8,7\u00a0°C à 20,3\u00a0°C " +
        "du 16/11/2026 au 18/11/2026, de minuit à minuit (Données : MétéoR-OI, licence CC BY-NC 4.0, https://www.meteor-oi.re).",
    )).toBe(true);
    expect(Object.keys(a).at(-1)).toBe("station_amateur");
    expect(a.station_amateur).toEqual({
      station: "Marla", nature: "station amateur (MétéoR-OI), fiabilité non vérifiée", altitude_m: 1570, distance_km: 0.5, direction: "NO",
      du: "16/11/2026", au: "18/11/2026", jours: 3, jours_mesures: 3, pluie_mm: 15.7, temperature_min: 8.7, temperature_max: 20.3,
      a_savoir: "Jour compté de minuit à minuit (heure de La Réunion), comme l'association le compte, relevé à 23:53\u00a0: les 7 dernières minutes de chaque jour au moins y manquent. Jours gardés par rundata.re depuis le 16/11/2026.",
      credit: "Données : MétéoR-OI, licence CC BY-NC 4.0", lien: "https://www.meteor-oi.re", licence: "https://creativecommons.org/licenses/by-nc/4.0/deed.fr",
    });
    // Placed as the association's map places it: no coordinates.
    expect(JSON.stringify(a.station_amateur)).not.toMatch(/lat|lon/);
    expect(a.sources.map((x: { attribution: string }) => x.attribution)).toEqual(["Météo-France", "Données : MétéoR-OI, licence CC BY-NC 4.0"]);
  });

  it("reads nothing more for a period before its first day, and gives nothing once the agreement is withdrawn", async () => {
    plug();
    const c = await withDays();
    let reads = 0;
    const kept = c.kept.bind(c);
    c.kept = (async (key: string) => (key === meteorOi.JOURS_KEY && reads++, kept(key))) as typeof c.kept;
    expect(json(await historiqueMeteo(c, "Marla", { du: "2026-10-01", au: "2026-10-23", detail: "jour" }, at)).station_amateur).toBeUndefined();
    expect(reads).toBe(0);
    const l = LICENCES[meteorOi.AUTORISATION];
    const before = l.etat;
    l.etat = "retiree";
    try {
      expect(json(await historiqueMeteo(c, "Marla", { du: "2026-11-16", au: "2026-11-18", detail: "jour" }, at)).station_amateur).toBeUndefined();
      expect(reads).toBe(0);
    } finally {
      l.etat = before;
    }
  });

  it("never gives a station of « faible » pertinence, nor one that kept too few of the days asked", async () => {
    plug();
    // Saint-Denis: no MétéoR-OI station near enough.
    expect(json(await historiqueMeteo(await withDays(), "Saint-Denis", { du: "2026-11-16", au: "2026-11-18", detail: "jour" }, at)).station_amateur).toBeUndefined();
    const c = new Cache();
    await c.keep(meteorOi.JOURS_KEY, meteorOi.ajouterJour(undefined, "2026-11-16", { MDM1570: { pluie_mm: 4.2, jusqu_a: "23:50" } }));
    // One day kept of three asked since the first: under 60 %.
    const few = { ...(await c.kept<meteorOi.Jours>(meteorOi.JOURS_KEY))!.value, debut: "2026-11-10" };
    await c.keep(meteorOi.JOURS_KEY, few);
    expect(json(await historiqueMeteo(c, "Marla", { du: "2026-11-16", au: "2026-11-18", detail: "jour" }, at)).station_amateur).toBeUndefined();
  });
});


describe("the hour by hour of /historique, said to the visitors", () => {
  it("sends today to /meteo, never to the assistant's tool, and leaves the stations to the eyebrow and the note", () => {
    // 24/11/2026, /historique online: « …sont dans meteo_actuelle (stations Météo-France, heure par heure) » shown as is.
    const resume = `Heure par heure (station Chaudron, à 5,2 km ; Saint-Denis Gillot (aéroport), à 8,5 km) — 23/11 : pas de pluie. ${TODAY}`;
    const lead = hourlyLead(resume);
    expect(lead).not.toMatch(/meteo_actuelle|prevision_meteo|Heure par heure/);
    expect(lead).toMatch(/^23\/11 : pas de pluie\. Aujourd'hui n'est pas encore dans cette archive/);
    expect(lead).toContain('<a href="/meteo">la page Météo</a>.');
    expect(hourlyLead("Heure par heure (station Chaudron, à 5,2 km) — 23/11 : pas de pluie.")).toBe("23/11 : pas de pluie.");
  });
});
