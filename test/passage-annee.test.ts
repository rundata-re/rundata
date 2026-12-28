import { describe, expect, it } from "vitest";
import { since, etatDe } from "../src/tools/bornes.js";
import { instantOf } from "../src/tools/fraicheur.js";
import { period, TODAY } from "../src/tools/historique.js";
import { stationRow } from "../src/tools/velos.js";

// Réunion time is UTC+4: 31/12/2026 23:30 there is 19:30Z, 01/01/2027 00:30 is 20:30Z on 31/12.
const RE = (s: string) => new Date(Date.parse(`${s}+04:00`));
const VEILLE = RE("2026-12-31T23:30:00");
const MINUIT_PASSE = RE("2027-01-01T00:30:00");
const LUNDI = RE("2027-01-04T10:00:00");

describe("the year change, 31/12/2026 → 01/01/2027", () => {
  it("a day without its year is the nearest one: next year's just before midnight, last year's after it", () => {
    expect(instantOf("01/01 00:10", VEILLE)).toBe(RE("2027-01-01T00:10:00").getTime());
    expect(instantOf("02/01", VEILLE)).toBe(RE("2027-01-02T00:00:00").getTime());
    expect(instantOf("31/12 23:20", MINUIT_PASSE)).toBe(RE("2026-12-31T23:20:00").getTime());
    expect(instantOf("31/12 23:20", LUNDI)).toBe(RE("2026-12-31T23:20:00").getTime());
    // A date with its year is taken as written.
    expect(instantOf("01/01/2026", VEILLE)).toBe(RE("2026-01-01T00:00:00").getTime());
    // Far from the change, nothing moves: tomorrow is this year's, a December date read in June last year's.
    expect(instantOf("16/06", RE("2026-06-15T12:00:00"))).toBe(RE("2026-06-16T00:00:00").getTime());
    expect(instantOf("20/12", RE("2026-06-15T12:00:00"))).toBe(RE("2025-12-20T00:00:00").getTime());
  });

  it("a charging point's state of 31/12 read just after midnight keeps its time", () => {
    const etat = RE("2026-12-31T23:40:00").toISOString();
    expect(since(etat, MINUIT_PASSE)).toBe("31/12 23:40");
    expect(etatDe(etat, MINUIT_PASSE)).toBe("du 31/12 23:40");
    expect(since(etat, LUNDI)).toBe("31/12 23:40");
    // A state of another year over a month old: its day and year.
    expect(since(RE("2026-11-20T08:00:00").toISOString(), LUNDI)).toBe("20/11/2026");
    expect(since(RE("2027-01-04T09:12:00").toISOString(), LUNDI)).toBe("09:12");
  });

  it("a bike station's last report says its day", () => {
    const s = { id: "1", nom: "IUT", commune: "Saint-Pierre", lon: 55.5, lat: -21.3, velos: 2, trottinettes: 0, location: true, retour: true, maj: RE("2026-12-31T23:55:00").toISOString() };
    expect(stationRow(s).maj).toBe("31/12 23:55");
  });

  it("history: « 01/01 » asked on 01/01 is today, not the 01/01 of last year", () => {
    expect(period(MINUIT_PASSE, undefined, "01/01")).toEqual({ erreur: TODAY });
    expect(period(VEILLE, undefined, "31/12")).toEqual({ erreur: TODAY });
    // Yesterday, 31/12, is still 2026's; a day in the future is last year's.
    expect(period(MINUIT_PASSE, undefined, "31/12")).toEqual({ du: "2026-12-31", au: "2026-12-31" });
    expect(period(MINUIT_PASSE, undefined, "15/01")).toEqual({ du: "2026-01-15", au: "2026-01-15" });
    // With today's hours, today itself.
    expect(period(MINUIT_PASSE, undefined, "01/01", undefined, true)).toEqual({ du: "2027-01-01", au: "2027-01-01" });
  });
});
