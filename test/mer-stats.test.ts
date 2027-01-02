import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache } from "../src/cache.js";
import * as mh from "../src/providers/mer-historique.js";
import { compterMer, type QuestionMer } from "../src/tools/mer-stats.js";
import { histoireMer, temperatureMer } from "../src/tools/mer.js";
import { bases } from "./contexte.js";

// The archive as the database held it on 22/11/2026: the satellite off Saint-Gilles, the buoys of Saint-Pierre
// (2000-2010) and Vincendo (2004-2009), one field or two of each, whole.
const ARCHIVE = JSON.parse(readFileSync(new URL("./fixtures/mer-archive-261122.json", import.meta.url), "utf8")) as { points: (string | number)[][]; jours: [string, string, number, Record<string, (number | null)[]>][] };
const SCHEMA = readFileSync(new URL("../scripts/mer.sql", import.meta.url), "utf8");
const NOW = new Date("2027-01-02T14:00:00Z");

const lues: string[] = [];
function donner(plus: [string, string, number, Record<string, (number | null)[]>][] = []) {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  const pt = db.prepare("INSERT INTO mer_points VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const p of ARCHIVE.points) pt.run(...p);
  const j = db.prepare("INSERT OR REPLACE INTO mer_jour VALUES (?, ?, ?, ?)");
  for (const [s, p, a, d] of [...ARCHIVE.jours, ...plus]) j.run(s, p, a, JSON.stringify(d));
  bases({ climat: { all: async <T>(sql: string, ...params: unknown[]) => { lues.push(sql); return db.prepare(sql).all(...(params as string[])) as T[]; } } });
}
afterEach(() => {
  bases({ climat: undefined });
  lues.length = 0;
  vi.unstubAllGlobals();
});

const cache = () => new Cache(undefined, () => NOW.getTime());
async function dire(lieu: string | undefined, q: QuestionMer) {
  const r = (await temperatureMer(cache(), lieu, NOW, true, q)) as { content: { text: string }[]; isError?: boolean };
  return { ...(JSON.parse(r.content[0].text) as Record<string, any>), isError: r.isError };
}
/** A table of the answer as rows again. */
const lignes = (t: { colonnes: string[]; lignes: unknown[][] }) => t.lignes.map((l) => Object.fromEntries(t.colonnes.map((c, i) => [c, l[i]]))) as Record<string, any>[];
const plain = (s: string) => s.replace(/\u00a0|\u202f/g, " ");

describe("temperature_mer over the whole archive of the sea", () => {
  it("counts the days of each year the water off Saint-Gilles was at 29 °C or more, the days measured beside", async () => {
    donner();
    const r = await dire("Saint-Gilles", { mesure: "eau", au_moins: 29 });
    const an = Object.fromEntries(lignes(r.par_annee).map((l) => [l.annee, l]));
    expect([2019, 2022, 2023, 2024, 2025].map((y) => an[y].jours)).toEqual([38, 0, 0, 0, 57]);
    expect(an[2025].jours_mesures).toBe(365);
    // Two reads of the database, one field of one source.
    expect(lues).toHaveLength(2);
    // Above 29 °C: the day at 29.00 exactly left out.
    const plus = await dire("Saint-Gilles", { mesure: "eau", au_moins: 29.01 });
    expect(lignes(plus.par_annee).find((l) => l.annee === "2019")!.jours).toBe(37);
    expect(plain(r.resume)).toContain("En moyenne 8,4 jours par an sur 23 années complètes. Années complètes, le plus de jours : 2025 : 57 jours, 2019 : 38 jours, 2016 : 21 jours");
    expect(r.jours_les_plus_hauts).toHaveLength(10);
    expect(r.plus_longue_suite).toEqual({ jours: 49, du: "28/01/2025", au: "17/03/2025" });
    // Where the satellite looks: in the summary too, not in the warnings only.
    expect(plain(r.resume)).toMatch(/^Au large de Saint-Gilles \(satellite, maille de 5 km à [\d,]+ km de Saint-Gilles-les-Bains, pas le lagon\)/);
    expect(r.limites[0]).toContain("Ce n'est ni la température à la plage, ni celle du lagon.");
    // The answer alone: nothing of the sea now.
    expect(r).not.toHaveProperty("risque_requin");
  });

  it("marks a year half measured and the current one, in the summary and the table, and compares neither", async () => {
    donner([["crw", "saint-gilles", 2027, { sst: [29.5] }]]);
    const r = await dire("Saint-Gilles", { mesure: "eau", au_moins: 29 });
    const an = Object.fromEntries(lignes(r.par_annee).map((l) => [l.annee, l]));
    expect(an[2026]).toMatchObject({ jours_mesures: 320, note: "incomplète" });
    expect(an[2027]).toMatchObject({ jours: 1, jours_mesures: 1, note: "en cours" });
    expect(an[2025].note).toBeNull();
    expect(plain(r.resume)).toContain("Année en cours, hors comparaison : 2027, 1 jour sur 1 jour mesuré.");
    expect(plain(r.resume)).toContain("Années incomplètes, hors comparaison : 2026 (320 jours mesurés).");
    expect(r.extremes.compares).toBe(23);
    // A decade too short, and the one not over.
    const d = await dire("Saint-Pierre", { mesure: "houle_max", au_moins: 2.5, par: "decennie" });
    expect(plain(d.resume)).toMatch(/À lire avec prudence : 2000-2009 \(1 année complète seulement\), 2010-2019 \(aucune année complète\)\./);
    expect(lignes((await dire("Saint-Gilles", { mesure: "eau", par: "decennie" })).par_decennie).at(-1)).toMatchObject({ decennie: "2020-2029", annees_completes: 6, note: "en cours" });
  });

  it("marks 2026 as long as the series has not finished it, though nine days in ten are measured", async () => {
    // 358 days, up to 24/12: the live archive of 02/01/2027.
    donner([["crw", "saint-gilles", 2026, { sst: Array.from({ length: 358 }, () => 27) }]]);
    const r = await dire("Saint-Gilles", { mesure: "eau", au_moins: 29 });
    expect(r.periode.au).toBe("24/12/2026");
    expect(plain(r.resume)).toContain("du 01/01/2003 au 24/12/2026");
    expect(lignes(r.par_annee).find((l) => l.annee === "2026")).toMatchObject({ jours_mesures: 358, note: "incomplète, mesurée jusqu'au 24/12/2026" });
    expect(plain(r.resume)).toContain("Années incomplètes, hors comparaison : 2026 (358 jours mesurés, jusqu'au 24/12/2026).");
    expect(r.extremes.compares).toBe(23);
    const ile = await dire(undefined, { mesure: "eau", au_moins: 29 });
    expect(plain(ile.resume)).toContain("du 01/01/2003 au 24/12/2026");
    expect(plain(ile.resume)).toContain("Hors comparaison : 2026 (incomplète, mesurée jusqu'au 24/12/2026, 358 jours mesurés).");
    // Its last day read: whole, compared with the others.
    donner([["crw", "saint-gilles", 2026, { sst: Array.from({ length: 365 }, () => 27) }]]);
    const f = await dire("Saint-Gilles", { mesure: "eau", au_moins: 29 });
    expect(lignes(f.par_annee).find((l) => l.annee === "2026")!.note ?? null).toBeNull();
    expect(f.extremes.compares).toBe(24);
  });

  it("gives the months of high waves at Saint-Pierre as a share of the days measured, the day's highest and its mean apart", async () => {
    donner();
    const r = await dire("Saint-Pierre", { mesure: "houle_max", au_moins: 2.5, par: "mois" });
    const m = Object.fromEntries(lignes(r.par_mois).map((l) => [l.mois, l]));
    expect(m.juin).toMatchObject({ jours: 55, jours_mesures: 193, part_des_jours_mesures_pct: 28.5 });
    expect(m.juillet).toMatchObject({ jours: 57, jours_mesures: 200, part_des_jours_mesures_pct: 28.5 });
    expect(m.janvier).toMatchObject({ jours: 5, jours_mesures: 223, part_des_jours_mesures_pct: 2.2 });
    expect(plain(r.resume)).toContain("seuil atteint au moins une fois dans la journée");
    expect(plain(r.resume)).toContain("la plus grande part des jours mesurés : juillet : 28,5 %, juin : 28,5 %");
    const moy = await dire("Saint-Pierre", { mesure: "houle_moyenne", au_moins: 2.5, par: "mois" });
    expect(lignes(moy.par_mois).find((l) => l.mois === "juin")!.part_des_jours_mesures_pct).toBe(13);
    expect(moy.resume).toContain("seuil atteint en moyenne sur la journée");
  });

  it("says the years of a buoy, that it stopped, and the others near it without comparing them", async () => {
    donner();
    const r = await dire("Saint-Pierre", { mesure: "houle_max", au_moins: 2.5 });
    expect(r.periode).toEqual({ du: "26/09/2000", au: "16/11/2010" });
    expect(r.bouee.nom).toBe("Saint-Pierre");
    expect(r.autres_bouees[0]).toMatch(/^Vincendo \(2004 à 2009/);
    expect(r.resume).toContain("Cette bouée ne mesure plus depuis le 16/11/2010");
    expect(r.limites).toContain("Deux bouées n'ont pas mesuré les mêmes années : ne pas comparer leurs nombres de jours.");
    expect(r.extremes).toBeUndefined();
    expect(r.resume).toContain("Trop peu d'années complètes pour les comparer.");
    // Over the island: each buoy on its own line with its years, no sum and no rank between them.
    const ile = await dire(undefined, { mesure: "houle_max", au_moins: 2.5 });
    expect(plain(ile.resume)).toContain("Saint-Pierre (2000 à 2010) : 314 jours sur 2 390 mesurés");
    expect(ile.resume).toContain("ne pas comparer leurs nombres de jours");
    expect(ile).not.toHaveProperty("total");
    // No buoy near: said, with those there are.
    expect((await dire("Saint-Denis", { mesure: "houle_max", au_moins: 2.5 })).resume).toMatch(/^Aucune bouée n'a mesuré la houle à moins de 25 km de ce lieu\. Les plus proches : /);
  });

  it("gives the season from November to April to the year it ends in, and a run of days across the new year", () => {
    const rows: mh.Colonne[] = [
      { point: "x", annee: 2023, data: JSON.stringify(Array.from({ length: 365 }, (_, i) => (i >= 363 ? 30 : 20))) },
      { point: "x", annee: 2024, data: JSON.stringify(Array.from({ length: 366 }, (_, i) => (i < 3 ? 30 : i === 59 ? null : 20))) },
    ];
    const c = compterMer(rows, { au_moins: 30 }, "saison");
    expect(c.serie).toMatchObject({ n: 5 });
    expect(c.unites.get(2024 * 2)).toMatchObject({ k: 5, n: 61 + 31 + 28 + 31 + 30 });
    // 29 February not measured: not a day counted.
    expect(c.mesures).toBe(365 + 365);
  });

  it("says no day at a threshold never reached, and lists the lowest days for « au plus » alone", async () => {
    donner();
    const r = await dire("Saint-Gilles", { mesure: "eau", au_moins: 35 });
    expect(plain(r.resume)).toContain("aucun jour à ce seuil sur 8 716 mesurés");
    expect(r).not.toHaveProperty("extremes");
    const f = await dire("Saint-Gilles", { mesure: "eau", au_plus: 23.5 });
    expect(f.jours_les_plus_bas).toBeDefined();
    expect(f).not.toHaveProperty("jours_les_plus_hauts");
  });

  it("tells what the question lacks, and never an empty archive for a database that fails", async () => {
    donner();
    expect(await dire("Saint-Gilles", { au_moins: 29 })).toMatchObject({ isError: true, erreur: expect.stringContaining("Il manque « mesure »") });
    expect(await dire("Saint-Gilles", { mesure: "eau", au_moins: 30, au_plus: 20 })).toMatchObject({ isError: true, erreur: expect.stringContaining("Seuils inversés") });
    expect(await dire("Saint-Gilles", { mesure: "eau", date: "2019-03-15" })).toMatchObject({ isError: true, erreur: expect.stringContaining("ne vont pas ensemble") });
    vi.spyOn(console, "error").mockImplementation(() => {});
    bases({ climat: { all: async () => { throw new Error("D1 down"); } } });
    expect(await dire("Saint-Gilles", { mesure: "eau", au_moins: 29 })).toMatchObject({ isError: true, erreur: expect.stringContaining("ne répond pas pour le moment") });
  });

  it("leaves the answers without `mesure` as they were", async () => {
    donner();
    vi.stubGlobal("fetch", async () => { throw new Error("no network"); });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const avant = await histoireMer(cache(), NOW, undefined, { date: "2019-03-15" });
    const vides = { mesure: undefined, au_moins: undefined, au_plus: undefined, par: undefined };
    expect(await histoireMer(cache(), NOW, undefined, { date: "2019-03-15", ...vides })).toEqual(avant);
    const sans = await temperatureMer(cache(), "Saint-Gilles", NOW, true);
    expect(await temperatureMer(cache(), "Saint-Gilles", NOW, true, { date: undefined, historique: undefined, ...vides })).toEqual(sans);
  });
});
