import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as transit from "../src/providers/transit.js";
import { networksEnded, transports } from "../src/tools/transports.js";
import { answer, itinerairePage } from "../src/web/itineraire.js";
import { bases } from "./contexte.js";

// Estival's published timetables end on 31/12/2026, Kar'Ouest's on 15/02/2027, the other networks' run on. Past that day, a trip
// one of the two may serve is never said to have « plus aucun » bus: rundata.re has not the next timetables.
// Rows of the D1 database read by the searches below, from the networks' GTFS (scripts/build-transit.py).
const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/horaires-fin.json", import.meta.url), "utf8")) as Record<string, Record<string, { id: number }[]>>;
const fake: transit.TransitDb = {
  all: async <T>(sql: string, keys: unknown) => {
    const table = /FROM passes/.test(sql) ? "passes" : /FROM pattern_stops/.test(sql) ? "pattern_stops" : "patterns";
    return (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) => rows[feed]?.[table]?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? []) as T[];
  },
};
beforeEach(() => bases({ transit: fake }));
afterEach(() => bases({ transit: undefined }));

// Asked on Thursday 31/12/2026, 08:00 in La Réunion, for the days after; the tool searches its own day, at 09:00.
const NOW = new Date("2026-12-31T04:00:00Z");
const DAYS = ["2027-01-01", "2027-01-04"];
const plain = (x: string) => x.replaceAll("&#39;", "'").replaceAll("\u00a0", " ");
const page = async (de: string, a: string, jour: string, now = NOW) => plain(itinerairePage("https://rundata.re", await answer({ de, a, jour, heure: "09:00", arrivee: false }, now), undefined, now));
const tool = async (de: string, a: string, jour: string) => JSON.parse(plain((await transports(`${de} vers ${a}`, undefined, new Date(`${jour}T05:00:00Z`))).content[0].text));
const fin = (of: string, le = "jeudi 31 décembre 2026") => `es horaires publiés ${of} s'arrêtent au ${le}, et rundata.re n'a pas encore trouvé ceux d'après`;
const MAYBE = " : des bus peuvent rouler ce jour-là sans être affichés ici.";

/** A trip of a network past its timetables, on its page (asked at `now`) and in the tool: they end, never « plus aucun ». */
async function saysTheyEnd(de: string, a: string, jour: string, now: Date, said: string) {
  const p = await page(de, a, jour, now);
  expect(p).toContain(`<p>Aucun trajet trouvé. L${said}${MAYBE}</p>`);
  expect(p).not.toContain("Plus aucun trajet");
  const t = await tool(de, a, jour);
  expect(t.trajet_en_bus).toContain(`Aucun trajet trouvé. L${said}${MAYBE}`);
  expect(t.trajet_en_bus).not.toContain("Plus aucun trajet");
  expect(t).not.toHaveProperty("trajets");
}

describe("a trip searched past a network's published timetables", () => {
  for (const jour of ["2027-02-16", "2027-02-19"]) {
    it(`says they end, not that no bus is left: Saint-Gilles-les-Bains → Le Guillaume, ${jour}`, () =>
      saysTheyEnd("Saint-Gilles-les-Bains", "Le Guillaume", jour, new Date("2027-02-15T04:00:00Z"), fin("de Kar'Ouest", "lundi 15 février 2027")));
  }

  for (const jour of DAYS) {
    it(`says they end, not that no bus is left: Salazie → Saint-André, ${jour}`, () => saysTheyEnd("Salazie", "Saint-André", jour, NOW, fin("d'Estival")));

    it(`keeps Car Jaune's journeys and says some may be missing: Saint-André → airport, ${jour}`, async () => {
      const p = await page("Gare routière, Saint-André", "aéroport Roland-Garros", jour);
      expect(p).toContain(`<p class="note">Il peut manquer des trajets : l${fin("d'Estival")}.</p><ul class="plain trajets">`);
      expect(p).toContain("(Car Jaune)");
      const t = await tool("Gare routière, Saint-André", "aéroport Roland-Garros", jour);
      expect(t.avertissement).toBe(`Il peut manquer des trajets : l${fin("d'Estival")}.`);
      expect(t.trajets.length).toBeGreaterThan(0);
    });

    for (const [de, a] of [["aéroport Roland-Garros", "Petit Marché"], ["Saint-Pierre", "Le Tampon"]]) {
      it(`changes nothing where neither network runs: ${de} → ${a}, ${jour}`, async () => {
        const p = await page(de, a, jour);
        expect(p).toContain('<section id="trajets"');
        expect(p).not.toMatch(/s'arrêtent au|Il peut manquer|Aucun trajet trouvé/);
        const t = await tool(de, a, jour);
        expect(t.trajets?.length ?? t.trajet_en_bus).toBeTruthy();
        expect(t).not.toHaveProperty("avertissement");
        expect(JSON.stringify(t)).not.toMatch(/s'arrêtent au/);
      });
    }
  }

  it("says nothing on the last day itself, and each network's own last day when they differ", () => {
    expect(networksEnded(["estival", "karouest", "carjaune"], 20261231)).toBeUndefined();
    // CarSud's own calendars leave the 1st of January out: a day without a bus, not the end of its timetables.
    expect(networksEnded(["carsud", "alterneo", "carjaune"], 20270101)).toBeUndefined();
    expect(plain(networksEnded(["estival", "karouest", "carjaune"], 20270101)!)).toBe(`l${fin("d'Estival")}`);
    expect(plain(networksEnded(["alterneo", "karouest"], 20270301)!)).toBe(
      "les horaires publiés de Kar'Ouest s'arrêtent au lundi 15 février 2027, ceux d'Alternéo au dimanche 28 février 2027, et rundata.re n'a pas encore trouvé ceux d'après",
    );
  });
});
