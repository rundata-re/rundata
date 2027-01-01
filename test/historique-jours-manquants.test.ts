import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { Cache } from "../src/cache.js";
import { historiqueMeteo, stationHistory } from "../src/tools/historique.js";
import type { HistoriqueAnswer } from "../src/web/data.js";
import { graphes } from "../src/web/historique-graphes.js";
import { historiqueLive, historiquePage } from "../src/web/historique.js";
import { type StationData, stationPage } from "../src/web/station.js";
import { bases } from "./contexte.js";

// Real rows of the archive up to 23 October 2026, Cilaos's (97424410) cut where a test says so.
const NOW = new Date("2026-10-24T08:00:00Z");
const CILAOS = "97424410";
afterEach(() => bases({ climat: undefined, climatHoraire: undefined }));

/** The archive without `poste`'s days from `du` to `au` (days of 2026, 1 = 1 January), in `fields`. */
function sans(poste: string, du: number, au: number, fields = ["RR", "TX", "TN", "INST", "SIGMA"]) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./fixtures/historique/climat.sql", import.meta.url), "utf8"));
  const row = db.prepare("SELECT data FROM jours WHERE poste = ? AND annee = 2026").get(poste) as { data: string };
  const data = JSON.parse(row.data) as Record<string, (number | null)[]>;
  for (const f of fields) data[f] = data[f]?.map((v, i) => (i + 1 >= du && i + 1 <= au ? null : v));
  db.prepare("UPDATE jours SET data = ? WHERE poste = ? AND annee = 2026").run(JSON.stringify(data), poste);
  bases({ climat: { all: async <T>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...(params as (string | number)[])) as T[] } });
}
const json = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// 1 October is the 274th day of 2026, 23 October the 296th.
const OCT = 273;

describe("the normal of a period with days not measured", () => {
  it("stands on the days measured alone, and the sentence says how many", async () => {
    sans(CILAOS, 0, 0);
    const entier = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-06", au: "2026-10-17", detail: "jour" }, NOW));
    sans(CILAOS, OCT + 18, OCT + 23);
    const a = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-06", au: "2026-10-23", detail: "jour" }, NOW));
    expect(a.stations[0].station).toBe("Cilaos");
    // Twelve days of the eighteen: the same figures as the twelve asked alone.
    expect(a.pluie).toMatchObject({ jours_mesures: 12, jours_periode: 18, total_mm: entier.pluie.total_mm, normale_mm: entier.pluie.normale_mm, rapport_a_la_normale: entier.pluie.rapport_a_la_normale });
    expect(a.resume).toContain(`12 jours mesurés sur 18, normale ≈ ${entier.pluie.normale_mm} mm pour ces 12 jours)`);
    expect(entier.resume).not.toContain("mesurés sur");
    expect(entier.temperatures.jours_periode).toBeUndefined();
  });

  it("counts each field's own days: temperatures missing in a colder month do not pull their normal down", async () => {
    // August and September asked; the temperatures of August not measured, its rain measured.
    sans(CILAOS, 213, 236, ["TX", "TN"]);
    const a = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-08-01", au: "2026-09-30" }, NOW));
    const sept = json(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-09-01", au: "2026-09-30" }, NOW));
    expect(a.pluie.jours_mesures).toBe(61);
    const t = a.temperatures;
    expect(t.jours_mesures_maximales).toBeLessThan(61);
    expect(t.jours_periode).toBe(61);
    expect(a.resume).toMatch(/normale [\d,]+ °C, \d+ jours mesurés sur 61\)/);
    const pleine = (() => (sans(CILAOS, 0, 0), historiqueMeteo(new Cache(), "Cilaos", { du: "2026-08-01", au: "2026-09-30" }, NOW)))();
    expect(t.maximales_normale).toBeGreaterThan(json(await pleine).temperatures.maximales_normale);
    expect(t.maximales_normale).toBeLessThanOrEqual(sept.temperatures.maximales_normale);
  });

  it("gives each month against its days measured, and says which months have days missing", async () => {
    sans(CILAOS, 11, 31, ["RR"]);
    const h = (await stationHistory(new Cache(), CILAOS, NOW))!;
    const [jan, fev] = h.annee.mois;
    expect(jan.jours_mesures).toMatchObject({ pluie: 10 });
    expect(jan.jours_periode).toBe(31);
    expect(fev.jours_mesures?.pluie).toBeUndefined();
    sans(CILAOS, 0, 0);
    const plein = (await stationHistory(new Cache(), CILAOS, NOW))!.annee.mois[0];
    expect(jan.pluie_normale_mm! / plein.pluie_normale_mm!).toBeCloseTo(10 / 31, 1);
  });

  it("writes the normal and the days of a month on two lines of the station's page, never joined by a comma", async () => {
    sans(CILAOS, 11, 31, ["RR"]);
    const historique = await stationHistory(new Cache(), CILAOS, NOW);
    const d = { id: CILAOS, nom: "Cilaos", altitude_m: 1197, heures: [], historique } as unknown as StationData;
    const html = stationPage("https://rundata.re", { value: d, fetchedAt: NOW, stale: false }, CILAOS, NOW);
    const jan = html.match(/<tr><td>Janvier.*?<\/tr>/)![0];
    expect(jan).toMatch(/<small>normale [\d\u202f\u00a0]+<\/small> <small>10 jours sur\u00a031<\/small>/);
  });

  it("gives no percentage below 60 % of the days, the rain and its days still said", async () => {
    sans(CILAOS, OCT - 6, OCT + 10, ["RR"]);
    const r = (await stationHistory(new Cache(), CILAOS, NOW))!.trente.resume as { pluie: Record<string, unknown> };
    expect(r.pluie).toMatchObject({ jours_mesures: 13, jours_periode: 30 });
    expect(r.pluie.rapport_a_la_normale).toBeUndefined();
    expect(r.pluie.normale_mm).toBeGreaterThan(0);
  });
});

describe("/historique with days not measured", () => {
  const island = async () => json(await historiqueMeteo(new Cache(), undefined, { series: true }, NOW)) as HistoriqueAnswer;
  const page = (d: HistoriqueAnswer) => historiquePage("https://rundata.re", { value: d, fetchedAt: NOW, stale: false }, NOW);

  it("says the days measured beside the station's figures, and nothing where none is missing", async () => {
    sans(CILAOS, OCT + 19, OCT + 23);
    const d = await island();
    expect(d.resume).toMatch(/Cilaos : [\d,]+ mm \(25 jours mesurés sur 30, normale \d+ pour ces 25 jours\)/);
    const ligne = (nom: string) => page(d).match(new RegExp(`<tr><th[^>]*>${nom}.*?</tr>`))![0];
    expect(ligne("Cilaos")).toContain("25 jours mesurés sur\u00a030");
    expect(ligne("Saint-Denis")).not.toContain("mesurés sur");
    const seule = { ...d, stations: d.stations.filter((s) => s.station === "Cilaos") };
    expect(historiqueLive({ value: seule, fetchedAt: NOW, stale: false }, NOW)!.detail).toContain("25 jours mesurés sur 30");
  });

  it("does not add up the normal of a day not measured in the rain's chart", async () => {
    // A gap in the middle: the dotted line stays level over it.
    sans(CILAOS, OCT + 5, OCT + 9, ["RR"]);
    const d = await island();
    const c = d.stations.find((s) => s.station === "Cilaos")!;
    const dit = graphes({ ...d, stations: [c] }).match(/mm mesurés, ([\d,]+) mm pour la normale/)![1];
    expect(Math.abs(Number(dit.replace(",", ".")) - c.pluie!.normale_mm!)).toBeLessThan(1.5);
  });
});
