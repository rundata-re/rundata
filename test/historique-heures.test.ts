import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Cache } from "../src/cache.js";
import { enHeures } from "../src/tools/historique-heures.js";
import { historiqueMeteo } from "../src/tools/historique.js";
import { bases } from "./contexte.js";

// An hourly archive made up, as scripts/build-climat-h.py writes it: what is counted is known by construction.
const NOW = new Date("2027-01-02T15:30:00Z");
type Opts = NonNullable<Parameters<typeof historiqueMeteo>[2]>;
let db: DatabaseSync;
let sqls: string[] = [];

/** A station measuring `valeur(field, date, hour of the file)` every hour of its months, trailing nulls dropped. */
function station(id: string, nom: string, [lat, lon, alt]: [number, number, number], champs: string[], [y0, y1]: [number, number], valeur: (f: string, d: string, h: number) => number | null, fin = 202701) {
  db.prepare("INSERT INTO postes VALUES (?,?,?,?,?,?,?,?)").run(id, nom, lat, lon, alt, y0 * 100 + 1, Math.min(fin, y1 * 100 + 12), champs.join(","));
  for (let y = y0; y <= y1; y++) {
    for (let m = 1; m <= 12 && y * 100 + m <= fin; m++) {
      const n = y * 100 + m === 202701 ? 2 : new Date(Date.UTC(y, m, 0)).getUTCDate();
      const data = Object.fromEntries(champs.map((f) => [f, Array.from({ length: n * 24 }, (_, i) =>
        valeur(f, `${y}-${String(m).padStart(2, "0")}-${String(Math.floor(i / 24) + 1).padStart(2, "0")}`, i % 24))]));
      db.prepare("INSERT INTO heures VALUES (?,?,?)").run(id, y * 100 + m, JSON.stringify(data));
    }
  }
}

beforeAll(() => {
  db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE postes (poste TEXT PRIMARY KEY, nom TEXT, lat REAL, lon REAL, alt INTEGER, debut INTEGER, fin INTEGER, params TEXT) WITHOUT ROWID; CREATE TABLE heures (poste TEXT, mois INTEGER, data TEXT, PRIMARY KEY (poste, mois)) WITHOUT ROWID;");
  // Gillot, 2014 to 2 January 2027. Rain: 1 mm every day in the hour that ends at 16 h, and a few hours apart.
  // Temperature: 20 °C, 31 °C at 13 h and 14 h. 2016 not measured from May. Gust 10 m/s.
  const pluie: Record<string, number> = { "2018-01-01 0": 50, "2019-03-01 0": 7, "2019-02-28 23": 6, "2027-01-02 0": 9, "2026-12-24 5": 80 };
  station("97418110", "GILLOT-AEROPORT", [-20.8922, 55.5287, 8], ["RR1", "T", "FXI"], [2014, 2027], (f, d, h) => {
    if (d >= "2016-05-01" && d <= "2016-12-31") return null;
    if (f === "RR1") return pluie[`${d} ${h}`] ?? (h === 16 ? 1 : 0);
    return f === "FXI" ? 10 : h === 13 || h === 14 ? 31 : 20;
  });
  // Cilaos: 15 °C, 25 °C at noon from 2011.
  station("97424410", "CILAOS", [-21.1365, 55.4733, 1197], ["T"], [2005, 2027], (_f, d, h) => (h === 12 ? (d >= "2011" ? 25 : 22) : 15));
  // Hauts de Sainte-Rose: 18 °C, but for the spring of 2004, 34 °C.
  station("97419320", "HAUTS DE SAINTE-ROSE", [-21.1552, 55.7447, 820], ["T"], [2003, 2026], (_f, d) => (d >= "2004-03-02" && d <= "2004-05-03" ? 34 : 18));
  // The one station with the sunshine, far from Saint-Philippe.
  station("97407520", "LE PORT", [-20.9462, 55.2817, 9], ["INS"], [2015, 2027], (_f, _d, h) => (h >= 8 && h <= 17 ? (h === 10 ? 50 : 30) : 0));
});
beforeEach(() => {
  sqls = [];
  bases({
    climat: { all: async () => { throw new Error("la base par jour n'est pas lue"); } },
    climatHoraire: { all: async <T>(sql: string, ...p: unknown[]) => { sqls.push(sql); return db.prepare(sql).all(...(p as string[])) as T[]; } },
  });
});
afterEach(() => bases({ climat: undefined, climatHoraire: undefined }));

// biome-ignore lint/suspicious/noExplicitAny: the answer is JSON
const ask = async (lieu: string | undefined, o: Opts): Promise<any> => JSON.parse((await historiqueMeteo(new Cache(), lieu, o, NOW)).content[0].text);
// biome-ignore lint/suspicious/noExplicitAny: a table or its rows
const rows = (t: any): any[] => (Array.isArray(t) ? t : t.lignes.map((l: unknown[]) => Object.fromEntries(t.colonnes.map((c: string, i: number) => [c, l[i]]))));

describe("historique_meteo, statistiques par heure", () => {
  it("ne prend que les questions par heure", () => {
    expect(enHeures({ mesure: "temperature" })).toBe(true);
    expect(enHeures({ mesure: "pluie", par: "heure" })).toBe(true);
    expect(enHeures({ mesure: "pluie" }, "heure")).toBe(true);
    expect(enHeures({ mesure: "tmax", au_moins: 30 })).toBe(false);
    expect(enHeures({ mesure: "pluie", par: "mois" }, "jour")).toBe(false);
  });

  it("dit l'heure où il pleut le plus, en heure de La Réunion, l'heure où la pluie est tombée", async () => {
    const r = await ask("Sainte-Marie", { mesure: "pluie", par: "heure" });
    const t = rows(r.par_heure);
    expect(t).toHaveLength(24);
    // The file's 16 h is what fell from 15 h to 16 h.
    expect(t[15]).toMatchObject({ heure: "15\u00a0h à 16\u00a0h", jours_ou_il_pleut_pourcent: 100 });
    expect(t[16].part_de_la_pluie_pourcent).toBe(0);
    expect(r.resume).toContain("Il tombe le plus de pluie : de 15\u00a0h à 16\u00a0h (");
    expect(r.resume).toContain("Il pleut le plus souvent : de 15\u00a0h à 16\u00a0h (100\u00a0% des jours)");
    // 2016 is out: a third of its hours. And 2027 is under way.
    expect(r.resume).toContain("sur 12 années complètes");
    expect(r.limites.join(" ")).toContain("2014, 2015 et 2017 à 2026");
    expect(r.station.nom).toContain("Gillot");
    expect(r.total.heures_mesurees).toBeGreaterThan(100_000);
  });

  it("range la pluie de 0 h au jour, au mois et à l'année où elle est tombée", async () => {
    const r = await ask("Gillot", { mesure: "pluie", detail: "heure", au_moins: 5 });
    const ans = Object.fromEntries(rows(r.par_annee).map((l) => [l.annee, l.heures]));
    expect(ans[2017]).toBe(1);
    expect(ans[2018]).toBe(0);
    expect(r.heures_les_plus_hautes).toContain("31/12/2017, de 23\u00a0h à 24\u00a0h : 50\u00a0mm");
    // 28 February 22 h to 24 h: two hours in a row across the month's end.
    expect(r.plus_longue_suite).toEqual({ heures: 2, du: "28/02/2019 à 22\u00a0h", au: "28/02/2019 à 24\u00a0h" });
    // The day before, whole: what fell in its last hour is at 0 h of today. Nothing of today.
    expect(r.heures_les_plus_hautes.some((l: string) => l.startsWith("01/01/2027, de 23\u00a0h à 24\u00a0h : 9\u00a0mm"))).toBe(true);
    expect(r.periode.au).toBe("01/01/2027");
    expect(r.heures_les_plus_hautes[0]).toBe("24/12/2026, de 4\u00a0h à 5\u00a0h : 80\u00a0mm (mesure récente)");
  });

  it("compte les heures à 30 °C par an, sans les années incomplètes", async () => {
    const r = await ask("Sainte-Marie", { mesure: "temperature", au_moins: 30, du: "2015-01-01", au: "2017-12-31" });
    expect(r.total).toEqual({ heures: 2 * (365 + 121 + 365), heures_mesurees: 24 * (365 + 121 + 365), annees_completes: 2 });
    expect(r.resume).toContain("En moyenne 730 heures par an sur 2 années complètes.");
    expect(rows(r.par_annee).find((l) => l.annee === "2016")).toMatchObject({ heures: 242, note: "incomplète" });
    expect(r.limites.join(" ")).toContain("Heure de La Réunion");
    expect(r.station).toMatchObject({ pertinence: "bonne" });
  });

  it("par heure de la journée, la température est celle de l'heure juste, tmax et tmin la valent", async () => {
    const r = await ask("Gillot", { mesure: "tmax", par: "heure" });
    expect(r.resume).toContain("Le plus chaud en moyenne : à 13\u00a0h (31\u00a0°C), à 14\u00a0h (31\u00a0°C)");
    const s = await ask("Gillot", { mesure: "temperature", par: "heure", au_moins: 30 });
    expect(rows(s.par_heure)[13]).toEqual({ heure: "13\u00a0h", heures_par_an: 365.2 });
  });

  it("sans année complète, compte toutes les heures mesurées et le dit", async () => {
    const r = await ask("Gillot", { mesure: "pluie", par: "heure", du: "2025-02-01", au: "2025-02-28" });
    expect(r.resume).toContain("sur 672 heures mesurées, sans année complète");
    expect(rows(r.par_heure)[15].part_de_la_pluie_pourcent).toBe(100);
    expect(r.limites.join(" ")).toContain("peut tenir à la saison");
  });

  it("dit le changement de niveau d'une série quand des années complètes des deux côtés sont comparées", async () => {
    const r = await ask("Cilaos", { mesure: "temperature", au_moins: 25, par: "decennie" });
    expect(r.resume).toContain("change vers 2011 (contrôle de rundata.re) : ne pas comparer les décennies");
    expect((await ask("Cilaos", { mesure: "temperature", au_moins: 25, du: "2012" })).resume).not.toContain("change vers");
    expect((await ask("Cilaos", { mesure: "temperature", par: "mois" })).resume).not.toContain("change vers");
  });

  it("écarte les températures impossibles des Hauts de Sainte-Rose, et le dit", async () => {
    const r = await ask("Hauts de Sainte-Rose", { mesure: "temperature", au_moins: 30 });
    expect(r.resume).toContain("aucune heure mesurée à ce seuil par cette station");
    expect(r.limites.join(" ")).toContain("du 2 mars au 3 mai 2004 écartées");
  });

  it("ne lit qu'une station, et refuse toute l'île en disant pourquoi et que faire", async () => {
    await ask("Gillot", { mesure: "pluie", par: "heure" });
    expect(sqls.filter((x) => x.includes("FROM heures"))).toHaveLength(1);
    sqls = [];
    for (const lieu of [undefined, "La Réunion", "toute l'île"]) expect((await ask(lieu, { mesure: "pluie", par: "heure" })).erreur).toContain("se font à une station");
    expect(sqls).toHaveLength(0);
  });

  it("ne prête pas à un lieu le soleil d'une station à l'autre bout de l'île", async () => {
    const r = await ask("Saint-Philippe", { mesure: "soleil", par: "heure" });
    expect(r.resume).toContain("Aucune station ne mesure heure par heure la durée de soleil dans l'heure assez près de Saint-Philippe");
    expect(r.par_heure).toBeUndefined();
    expect((await ask("Le Port", { mesure: "soleil", par: "heure" })).resume).toContain("Le plus de soleil : de 9\u00a0h à 10\u00a0h (50\u00a0min)");
  });

  it("dit ce qui manque, une période d'avant 2000, des seuils inversés et une archive muette", async () => {
    expect((await ask("Gillot", { par: "heure" })).erreur).toContain("Il manque « mesure »");
    expect((await ask("Gillot", { mesure: "temperature", au_moins: 30, au: "1990" })).erreur).toContain("commence en 2000");
    expect((await ask("Gillot", { mesure: "temperature", au_moins: 30, au_plus: 20 })).erreur).toContain("Seuils inversés");
    bases({ climat: { all: async () => [] }, climatHoraire: { all: async () => { throw new Error("D1"); } } });
    expect((await ask("Gillot", { mesure: "pluie", par: "heure" })).erreur).toContain("ne répond pas");
  });
});
