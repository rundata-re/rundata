import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Cache } from "../src/cache.js";
import { depuisChargement, enStats, SAUTS } from "../src/tools/historique-stats.js";
import { historiqueMeteo } from "../src/tools/historique.js";
import { bases } from "./contexte.js";

// An archive made up, as scripts/build-climat.py writes it: what is counted is known by construction.
const NOW = new Date("2027-01-02T15:30:00Z");
type Opts = NonNullable<Parameters<typeof historiqueMeteo>[2]>;
let db: DatabaseSync;
let sqls: string[] = [];

const jour = (d: string) => Math.round((Date.parse(d) - Date.UTC(+d.slice(0, 4), 0, 1)) / 86_400_000);
const longueur = (y: number) => jour(`${y}-12-31`) + 1;

/** A station measuring `base` every day of its years, but for `sauf` (a date → its value, null for none). */
function station(id: string, nom: string, [lat, lon, alt]: [number, number, number], champs: Record<string, number>, [y0, y1]: [number, number], sauf: Record<string, Record<string, number | null>> = {}, fin = "2026-12-31") {
  db.prepare("INSERT INTO postes VALUES (?,?,?,?,?,?,?,?)").run(id, nom, lat, lon, alt, y0, y1, Object.keys(champs).join(","));
  for (let y = y0; y <= y1; y++) {
    const data: Record<string, (number | null)[]> = {};
    for (const [f, base] of Object.entries(champs)) {
      const col = new Array<number | null>(y === +fin.slice(0, 4) ? jour(fin) + 1 : longueur(y)).fill(base);
      for (const [d, v] of Object.entries(sauf[f] ?? {})) if (+d.slice(0, 4) === y) col[jour(d)] = v;
      data[f] = col;
    }
    db.prepare("INSERT INTO jours VALUES (?,?,?)").run(id, y, JSON.stringify(data));
  }
}
const plage = (du: string, n: number, v: number | null) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [new Date(Date.parse(du) + i * 86_400_000).toISOString().slice(0, 10), v]));

beforeAll(() => {
  db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE postes (poste TEXT PRIMARY KEY, nom TEXT, lat REAL, lon REAL, alt INTEGER, debut INTEGER, fin INTEGER, params TEXT) WITHOUT ROWID; CREATE TABLE jours (poste TEXT, annee INTEGER, data TEXT, PRIMARY KEY (poste, annee)) WITHOUT ROWID; CREATE TABLE records (poste TEXT PRIMARY KEY, jusqu_a INTEGER, data TEXT) WITHOUT ROWID;");
  // Gillot, 1990 to 2026: 25 °C, and the days set apart. 2003 half measured, 12 of its days at 36 °C.
  station("97418110", "GILLOT-AEROPORT", [-20.8922, 55.5287, 8], { TX: 25, TN: 20, RR: 0, FXI: 10, INST: 480 }, [1990, 2026], {
    TX: { ...plage("1995-02-01", 4, 35), "1995-02-10": 35.5, "2010-12-31": 35, "2011-01-01": 35.2, ...plage("2003-01-01", 12, 36), ...plage("2003-03-01", 200, null), "2026-12-24": 38 },
    RR: { "2006-02-20": 300, "2006-03-01": 100, "2006-07-01": 40, "2007-01-01": 50 },
    FXI: { "2007-02-25": 41.7 },
    INST: { "2001-01-01": 720 },
  });
  // Cilaos, whose level of maximum temperatures jumps about 2011 (SAUTS).
  station("97424410", "CILAOS", [-21.1365, 55.4715, 1197], { TX: 22, TN: 10, RR: 1 }, [1990, 2026], { TN: { "2024-05-24": 4, "2024-07-01": 3, "2024-10-06": 5, "2025-07-01": 2 }, TX: { "1995-02-02": 35 } });
  // Hauts de Sainte-Rose: temperatures left out from September 1997 to March 1999.
  station("97419320", "HAUTS DE SAINTE-ROSE", [-21.17, 55.76, 820], { TN: 18 }, [1996, 2000], { TN: { "1999-03-18": 5.5, "1999-03-19": 5.5, "1999-08-01": 12 } });
  // Saint-Denis ville, closed in 1975.
  station("97411102", "SAINT-DENIS VILLE", [-20.8783, 55.4483, 5], { TN: 22 }, [1926, 1928], { TN: { "1927-01-17": 31 } });
});
beforeEach(() => {
  sqls = [];
  bases({ climat: { all: async <T>(sql: string, ...params: unknown[]) => { sqls.push(sql); return db.prepare(sql).all(...(params as (string | number)[])) as T[]; } } });
});
afterEach(() => bases({ climat: undefined }));

const demander = async (lieu: string | undefined, o: Opts, cache = new Cache()) => {
  const r = await historiqueMeteo(cache, lieu, o, NOW);
  return { ...JSON.parse(r.content[0].text.replace(/[\u00a0\u202f]/g, " ")), isError: (r as { isError?: boolean }).isError };
};
const rang = (t: { colonnes: string[]; lignes: unknown[][] }, cle: unknown) => {
  const l = t.lignes.find((x) => x[0] === cle)!;
  return Object.fromEntries(t.colonnes.map((c, i) => [c, l[i]]));
};

describe("historique_meteo with mesure: the days beyond a threshold", () => {
  it("counts them over the island, days and days-stations apart, with the stations that measured each year", async () => {
    const r = await demander(undefined, { mesure: "tmax", au_moins: 35 });
    // 4 + 1 + 2 + 12 + 1 days at Gillot, 1 at Cilaos the same day as one of them.
    expect(r.total).toMatchObject({ jours: 20, jours_station: 21, stations_au_seuil: 2, stations_qui_ont_mesure: 2 });
    expect(rang(r.par_annee, "1995")).toEqual({ annee: "1995", jours: 5, jours_station: 6, stations_qui_mesuraient: 2 });
    expect(r.par_annee.lignes).toHaveLength(37);
    expect(r.resume).toContain("La Réunion, température maximale du jour d'au moins 35 °C, du 01/01/1990 au 31/12/2026 : 20 jours, à 2 des 2 stations qui ont mesuré (21 jours-station).");
    expect(r.limites.join(" ")).toContain("ce décompte ne montre pas une évolution du climat");
    expect(r.jours_les_plus_hauts).toHaveLength(10);
    expect(r.autres).toBe("11 autres jours-station");
    expect(r.plus_longue_suite).toEqual({ jours: 12, du: "01/01/2003", au: "12/01/2003", station: "Saint-Denis Gillot (aéroport)" });
  });

  it("says a young measure may still be corrected, and never calls it an official record", async () => {
    const r = await demander(undefined, { mesure: "tmax", au_moins: 35 });
    expect(r.jours_les_plus_hauts[0]).toBe("24/12/2026, Saint-Denis Gillot (aéroport) : 38 °C (mesure récente)");
    expect(r.resume).toContain("le 24/12/2026 (mesure récente, que Météo-France peut encore corriger)");
    expect(r.limites.join(" ")).toContain("pas des records officiels");
    expect((await demander(undefined, { mesure: "tmax", au_moins: 35, au: "2025" })).resume).not.toContain("récente");
  });

  it("says none was measured, never that it did not happen", async () => {
    const ile = await demander(undefined, { mesure: "tmax", au_moins: 45 });
    expect(ile.resume).toBe("La Réunion, température maximale du jour d'au moins 45 °C, du 01/01/1990 au 31/12/2026 : aucun jour mesuré à ce seuil par ces 2 stations.");
    expect(ile).not.toHaveProperty("par_annee");
    expect((await demander("Gillot", { mesure: "tmax", au_moins: 45 })).resume).toContain("aucun jour mesuré à ce seuil par cette station.");
  });

  it("keeps the years half measured and the year under way out of the means and the extremes, and marks them", async () => {
    const r = await demander("Gillot", { mesure: "tmax", au_moins: 35 });
    expect(rang(r.par_annee, "2003")).toMatchObject({ jours: 12, jours_mesures: 165, note: "incomplète" });
    // 8 days (without the 12 of 2003) over 36 whole years.
    expect(r.resume).toContain("En moyenne 0,2 jours par an sur 36 années complètes.".replace("jours", "jour"));
    expect(r.extremes.le_plus_de_jours).toEqual(["1995 : 5 jours", "2026 : 1 jour", "2011 : 1 jour"]);
    expect(r.extremes.le_moins_de_jours).toEqual(["0 jour : 32 années"]);
    expect(r.limites.join(" ")).toContain("moins de 90 %");
    const enCours = await historiqueMeteo(new Cache(), "Gillot", { mesure: "tmax", au_moins: 35 }, new Date("2026-12-31T08:00:00Z"));
    expect(rang(JSON.parse(enCours.content[0].text).par_annee, "2026").note).toBe("en cours");
  });

  it("runs across the new year, and a day not measured cuts the run", async () => {
    const r = await demander("Gillot", { mesure: "tmax", au_moins: 35, du: "2010", au: "2011" });
    expect(r.plus_longue_suite).toEqual({ jours: 2, du: "31/12/2010", au: "01/01/2011" });
    expect(r.total).toEqual({ jours: 2, jours_mesures: 730 });
  });

  it("gives the cold of each year its first and last day", async () => {
    const r = await demander("Cilaos", { mesure: "tmin", au_plus: 5 });
    expect(rang(r.par_annee, "2024")).toMatchObject({ jours: 3, premier: "24/05", dernier: "06/10" });
    expect(r.jours_les_plus_bas[0]).toBe("01/07/2025 : 2 °C");
    expect(r.resume).toContain("d'au plus 5 °C");
  });

  it("takes both thresholds as a range, and the gusts in km/h, the sun in hours", async () => {
    expect((await demander("Gillot", { mesure: "tmax", au_moins: 35.1, au_plus: 35.6 })).total.jours).toBe(2);
    expect((await demander("Gillot", { mesure: "rafale", au_moins: 150 })).jours_les_plus_hauts).toEqual(["25/02/2007 : 150 km/h"]);
    expect((await demander("Gillot", { mesure: "soleil", au_moins: 12 })).jours_les_plus_hauts).toEqual(["01/01/2001 : 12 h"]);
    // The dry days: counted, their « 0 mm » not listed.
    const secs = await demander("Gillot", { mesure: "pluie", au_plus: 0 });
    expect(secs.total.jours).toBe(secs.total.jours_mesures - 4);
    expect(secs).not.toHaveProperty("jours_les_plus_bas");
    expect(secs.mesure).toBe("pluie du jour de 0 mm");
  });
});

describe("historique_meteo with mesure: by decade, season and month", () => {
  it("says by decade where the level of the series jumps, and only there", async () => {
    const r = await demander("Cilaos", { mesure: "tmax", par: "decennie" });
    const phrase = "Le niveau de cette série change vers 2011 (contrôle de rundata.re) : ne pas comparer les décennies avant et après.";
    expect(r.resume).toContain(phrase);
    expect(r.limites).toContain(phrase);
    expect(r.par_decennie.lignes.map((l: unknown[]) => l[0])).toEqual(["1990-1999", "2000-2009", "2010-2019", "2020-2029"]);
    for (const o of [{ mesure: "tmin", par: "decennie" }, { mesure: "tmin" }, { mesure: "tmax", par: "mois" }] as Opts[]) expect((await demander("Cilaos", o)).limites.join(" ")).not.toContain("change vers");
    expect((await demander("Gillot", { mesure: "tmax", par: "decennie" })).limites.join(" ")).toContain("Une station déplacée");
    expect(SAUTS.tmax).not.toHaveProperty("97418110");
  });

  it("says it by year and by season too, when whole years of both sides of the jump are asked", async () => {
    for (const [par, mot] of [["annee", "années"], ["saison", "saisons"]] as const) {
      const r = await demander("Cilaos", { mesure: "tmax", au_moins: 30, par });
      const phrase = `Le niveau de cette série change vers 2011 (contrôle de rundata.re) : ne pas comparer les ${mot} avant et après.`;
      expect(r.resume).toContain(phrase);
      expect(r.limites).toContain(phrase);
    }
    for (const par of ["annee", "saison", "decennie"] as const)
      for (const p of [{ du: "2012" }, { du: "1990", au: "2010" }]) {
        const r = await demander("Cilaos", { mesure: "tmax", par, ...p });
        expect(r.resume + r.limites.join(" "), `${par} ${p.du}`).not.toContain("change vers");
      }
  });

  it("marks in the summary a decade of fewer than five whole years", async () => {
    const r = await demander("Gillot", { mesure: "tmax", par: "decennie", du: "1999", au: "2023" });
    expect(r.resume).toMatch(/1990-1999 25 \(1 année\) ; 2000-2009 25 ; 2010-2019 25 ; 2020-2029 25 \(4 années\)\./);
  });

  it("means a decade over its whole years", async () => {
    const r = await demander("Gillot", { mesure: "tmax", au_moins: 35, par: "decennie" });
    expect(rang(r.par_decennie, "2000-2009")).toMatchObject({ jours_par_an: 0, annees_completes: 9 });
    expect(rang(r.par_decennie, "1990-1999")).toMatchObject({ jours_par_an: 0.5, annees_completes: 10 });
  });

  it("sums the rain of a season from November to April, in the year it ends", async () => {
    const r = await demander("Gillot", { mesure: "pluie", par: "saison" });
    expect(rang(r.par_saison, "novembre 2005 à avril 2006")).toMatchObject({ cumul_mm: 400, jours_mesures: 181 });
    expect(rang(r.par_saison, "mai à octobre 2006").cumul_mm).toBe(40);
    expect(rang(r.par_saison, "novembre 2006 à avril 2007").cumul_mm).toBe(50);
    expect(rang(r.par_saison, "novembre 2026 à avril 2027").note).toBe("en cours");
    expect(rang(r.par_saison, "novembre 1989 à avril 1990").note).toBe("incomplète");
    expect(r.extremes.novembre_a_avril.les_plus_hautes[0]).toBe("novembre 2005 à avril 2006 : 400 mm");
    expect(r.extremes.mai_a_octobre.les_plus_hautes[0]).toBe("mai à octobre 2006 : 40 mm");
  });

  it("means each month of the year over its whole months", async () => {
    const r = await demander("Gillot", { mesure: "pluie", par: "mois" });
    expect(r.par_mois.lignes).toHaveLength(12);
    expect(rang(r.par_mois, "février")).toMatchObject({ annees_completes: 37, le_plus_haut: "300 en 2006" });
  });
});

describe("historique_meteo with mesure: what is left out or kept with a word", () => {
  it("leaves out Hauts de Sainte-Rose's nights of 1997 to 1999, and says so when the question would count them", async () => {
    const r = await demander("Hauts de Sainte-Rose", { mesure: "tmin", au_plus: 12 });
    expect(r.jours_les_plus_bas).toEqual(["01/08/1999 : 12 °C"]);
    expect(r.limites.join(" ")).toContain("de septembre 1997 à mars 1999 écartées");
    // 1998, wholly left out, was measured.
    expect(r.limites.join(" ")).not.toContain("Aucune mesure en");
    expect((await demander(undefined, { mesure: "tmin", au_plus: 6 })).limites.join(" ")).toContain("Hauts de Sainte-Rose");
    expect((await demander(undefined, { mesure: "tmin", au_plus: 4 })).limites.join(" ")).not.toContain("Hauts de Sainte-Rose");
  });
  it("keeps Saint-Denis's nights of 1915 to 1927 with a word", async () => {
    const r = await demander(undefined, { mesure: "tmin", au_moins: 29 });
    expect(r.jours_les_plus_hauts).toEqual(["17/01/1927, Saint-Denis Ville : 31 °C"]);
    expect(r.limites.join(" ")).toContain("minimales de 1915 à 1927");
  });
});

describe("historique_meteo with mesure: the question and its cost", () => {
  it("says what is missing rather than answer something else", async () => {
    for (const o of [{ au_moins: 35 }, { au_plus: 5 }, { par: "decennie" }] as Opts[]) {
      const r = await demander("Cilaos", o);
      expect(r.isError).toBe(true);
      expect(r.erreur).toContain("Il manque « mesure »");
    }
    expect((await demander(undefined, { mesure: "tmax", au_moins: 30, au_plus: 20 })).erreur).toContain("Seuils inversés");
    expect((await demander("Paris", { mesure: "tmax" })).isError).toBe(true);
    expect(sqls.filter((x) => x.includes("json_extract"))).toHaveLength(0);
  });

  it("says a place without a long series has a short or an ended one", async () => {
    const r = await demander("Hauts de Sainte-Rose", { mesure: "tmin" });
    expect(r.resume).toContain("Cette série s'arrête le 31/12/2000.");
    expect(r.resume).toContain("Série courte : 2 années complètes seulement.");
  });

  it("keeps the place's own station when it misses some years of a short period, or for less than a year", async () => {
    station("97424499", "CILAOS ESSAI", [-21.16, 55.49, 1190], { FXI: 10 }, [2015, 2026]);
    station("97424498", "CILAOS TROUEE", [-21.1365, 55.4715, 1197], { FXI: 12 }, [2015, 2026], { FXI: { ...plage("2017-01-01", 200, null), ...plage("2019-01-01", 200, null) } });
    try {
      for (const p of [{ du: "2015" }, { du: "2026-03", au: "2026-05" }]) {
        const r = await demander("Cilaos", { mesure: "rafale", ...p });
        expect(r.station.distance_km, p.du).toBeLessThan(1);
        expect(r.resume).not.toContain("Série courte");
      }
    } finally {
      db.exec("DELETE FROM postes WHERE poste IN ('97424498','97424499'); DELETE FROM jours WHERE poste IN ('97424498','97424499')");
    }
  });

  it("reads one field, a row per station and year, and keeps the island's answer until the next load", async () => {
    const cache = new Cache();
    const un = await demander(undefined, { mesure: "pluie", au_moins: 50 }, cache);
    expect(sqls.filter((x) => x.includes("json_extract(data, '$.RR')"))).toHaveLength(1);
    expect(sqls.join()).not.toContain("json_each");
    expect(await demander("toute l'île", { mesure: "pluie", au_moins: 50 }, cache)).toEqual(un);
    expect(sqls.filter((x) => x.includes("json_extract"))).toHaveLength(1);
    await demander(undefined, { mesure: "pluie", au_moins: 51 }, cache);
    expect(sqls.filter((x) => x.includes("json_extract"))).toHaveLength(2);
    // 15:30 UTC: half an hour after the last load of the day; 07:30, since the one of the day before.
    expect(depuisChargement(NOW)).toBe(1800);
    expect(depuisChargement(new Date("2027-01-03T07:30:00Z"))).toBe(16.5 * 3600);
  });

  it("never gives a period over the island the answer kept for another", async () => {
    const cache = new Cache();
    const soir = new Date("2026-12-31T15:30:00Z");
    const fin = async (p: Opts) => JSON.parse((await historiqueMeteo(cache, undefined, { mesure: "tmax", au_moins: 20, ...p }, soir)).content[0].text).periode.au;
    // Two ends in the year under way, then up to yesterday, said or not, and the last days.
    expect(await fin({ du: "2026", au: "2026-03" })).toBe("31/03/2026");
    expect(await fin({ du: "2026", au: "2026-05" })).toBe("31/05/2026");
    expect(await fin({ du: "2026-01-01" })).toBe("30/12/2026");
    expect(await fin({ au: "2026-03" })).toBe("31/03/2026");
    expect(await fin({})).toBe("30/12/2026");
    expect(await fin({ au: "2026-05-10" })).toBe("10/05/2026");
    const debut = async (jours: number) => JSON.parse((await historiqueMeteo(cache, undefined, { mesure: "tmax", au_moins: 20, jours }, soir)).content[0].text).periode.du;
    expect([await debut(10), await debut(20)]).toEqual(["21/12/2026", "11/12/2026"]);
    // Up to yesterday, said or not: one answer.
    const lues = () => sqls.filter((x) => x.includes("json_extract")).length;
    const avant = lues();
    expect(await fin({ du: "2026-01-01", au: "2026-12-30" })).toBe("30/12/2026");
    expect(lues()).toBe(avant);
  });

  it("leaves the questions without mesure as they were: no statistics read, ten years at most", async () => {
    expect(enStats({})).toBe(false);
    const r = await demander("Gillot", { du: "2006-02", au: "2006-03" });
    expect(r.pluie.total_mm).toBe(400);
    expect(sqls.some((x) => x.includes("json_extract"))).toBe(false);
    expect((await demander("Gillot", { du: "1990", au: "2026" })).erreur).toContain("Période trop longue");
  });
});
