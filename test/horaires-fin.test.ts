import { afterEach, describe, expect, it } from "vitest";
import * as transit from "../src/providers/transit.js";
import { lineDay, linesNamed, timetablesEnded, transports } from "../src/tools/transports.js";
import { linePages } from "../src/web/ligne.js";
import { linePage } from "../src/web/ligne-page.js";
import { bases } from "./contexte.js";

// Estival's timetables of the bundle run to 31/12/2026 (its GTFS 2026, published on 27/01/2026). Without the next ones,
// the days after are said past the published timetables, never with a departure guessed, nor « les autres semaines ».
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const est = transit.NETWORKS.estival;
const [l1] = linesNamed("1", "estival");
const pats = transit.patternsOf(l1);
const FIN = "les horaires publiés d'Estival s'arrêtent au jeudi 31 décembre 2026, et rundata.re n'a pas encore trouvé ceux d'après : aucun départ n'est donné au-delà";
// Monday 04/01/2027 and Friday 01/01/2027 (a public holiday too), 7h30 in La Réunion.
const MON = new Date("2027-01-04T03:30:00Z");
const NEW_YEAR = new Date("2027-01-01T03:30:00Z");
const day = (now: Date) => {
  const d = new Date(now.getTime() + 4 * 3600_000);
  return { ymd: Number(d.toISOString().slice(0, 10).replace(/-/g, "")), weekday: (d.getUTCDay() + 6) % 7 };
};

afterEach(() => bases({ transit: undefined }));

describe("past the published timetables", () => {
  it("knows Estival's last day from its calendars", () => {
    expect(est.valide_jusqu_au).toBe("20261231");
    expect(timetablesEnded(pats, day(new Date("2026-12-31T03:30:00Z")))).toBeUndefined();
    expect(timetablesEnded(pats, day(MON))).toBe(FIN);
    // A network whose calendars run on (Car Jaune's, to August 2027) is never said ended.
    expect(timetablesEnded(transit.patternsOf(linesNamed("E1", "carjaune")[0]), day(MON))).toBeUndefined();
  });

  it("knows it from the calendars of a network whose GTFS gives no end (Kar'Ouest: 15/02/2027)", () => {
    expect(transit.NETWORKS.karouest.valide_jusqu_au).toBeNull();
    expect(transit.publishedUntil("karouest")).toBe("20270215");
    const p = transit.patternsOf(transit.ROUTES.findIndex(([n]) => n === "karouest"));
    for (const now of [MON, new Date("2027-02-15T19:30:00Z")]) expect(timetablesEnded(p, day(now))).toBeUndefined();
    for (const at of ["2027-02-15T20:30:00Z", "2027-03-01T03:30:00Z"])
      expect(timetablesEnded(p, day(new Date(at)))).toBe(FIN.replace("d'Estival", "de Kar'Ouest").replace("jeudi 31 décembre 2026", "lundi 15 février 2027"));
    // Citalis's calendars, given no end either, run to July 2027: its lines are not said ended.
    expect(transit.NETWORKS.citalis.valide_jusqu_au).toBeNull();
    expect(transit.publishedUntil("citalis")).toBe("20270704");
    expect(timetablesEnded(transit.patternsOf(transit.ROUTES.findIndex(([n]) => n === "citalis")), day(MON))).toBeUndefined();
    expect(transit.publishedUntil("estival")).toBe("20261231");
  });

  it("says it for a line, on the 1st of January before the holiday, and on its page", async () => {
    bases({ transit: { all: async () => [] } });
    for (const now of [NEW_YEAR, MON]) {
      const r = body(await transports(undefined, "estival 1", now));
      expect(r.resume).toBe(`Ligne 1 (Pôle Sanitaire Est - École Quartier Francais), Estival : ${FIN}.`);
      expect(r.resume).not.toMatch(/jour férié|autres semaines|deux semaines/);
      expect(r.reseaux[0].horaires_valables_jusqu_au).toBe("20261231");
    }
    const p = [...linePages().values()].find((x) => x.reseau === "estival" && x.ligne === "1")!;
    const html = linePage("https://rundata.re", p, await lineDay(p.routes, MON), MON);
    expect(html).toContain(`<p>Aucun départ : ${FIN.replace(/'/g, "&#39;")}.</p>`);
    expect(html).not.toContain("deux semaines qui viennent");
  });

  it("says it at a stop all of whose lines are past their timetables", async () => {
    const g = transit.GROUPS.find((x) => x.reseau === "estival" && x.ids.includes(transit.ENDS[pats[0]][1]))!;
    bases({
      transit: {
        all: async <T>(sql: string) => (/FROM passes/.test(sql)
          ? g.ids.map((id) => ({ feed: est.feed, id: id - est.first_stop, passes: JSON.stringify(pats.map((q) => [q - est.first_pattern, 0])) }))
          : []) as T[],
      },
    });
    const r = body(await transports(`${g.nom} estival`, undefined, MON));
    expect(r.resume).toMatch(new RegExp(`^Arrêt ${g.nom} \\(${g.commune}, Estival\\) : aucun départ aujourd'hui, lundi 4 janvier : ${FIN}\\.`));
    expect(r.resume).not.toMatch(/Prochains départs|autres semaines/);
  });
});
