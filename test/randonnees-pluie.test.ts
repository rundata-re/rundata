import { describe, expect, it } from "vitest";
import { secteurPage } from "../src/web/randonnees.js";
import { SECTEURS } from "../src/traces/secteurs.js";

// The rain on a sector's weather card is said as on the place's weather page: the duration once, and « pas de pluie
// depuis 1 h » rather than « 0 mm ».
const now = new Date("2026-12-25T10:00:00Z");
const mafate = SECTEURS.find((s) => s.slug === "mafate")!;
const carte = (mesures: Record<string, string>) => {
  const lieu = {
    value: { meteo: { resume: "", stations: [{ station: "Le Port", source: "meteofrance", altitude_m: 9, distance_km: 6.1, heure_mesure: "25/12 13:50", age_min: 10, pertinence: "forte", mesures: { temperature: "18,2 °C", ...mesures }, avertissements: [] }], sources: [] } },
    fetchedAt: now, stale: false,
  } as never;
  const page = secteurPage("https://rundata.re", mafate, null, lieu, now).split(/<[^>]*>/).join("").replaceAll("&#39;", "'");
  const at = page.indexOf("mesurés");
  return page.slice(at, at + 200);
};

describe("the rain on a sector's weather card", () => {
  it("says no rain for 0 mm in the hour, without a second duration", () => {
    const c = carte({ pluie_1h: "0 mm en 1 h" });
    expect(c).toContain("à 6,1 km), pas de pluie depuis 1\u00a0h.");
    expect(c).not.toContain("0 mm");
    expect(c).not.toContain("pluie sur une heure");
  });

  it("says the rain of the hour once", () => {
    expect(carte({ pluie_1h: "2,4 mm en 1 h" })).toContain("2,4\u202fmm de pluie dans l'heure.");
    expect(carte({ pluie_1h: "0,4 mm" })).toContain("0,4\u202fmm de pluie dans l'heure.");
  });

  it("says first that it rains now", () => {
    expect(carte({ pluie_6min: "0,2 mm en 6 min", pluie_1h: "1,4 mm en 1 h" })).toContain("il pleut\u00a0: 0,2\u202fmm en 6\u00a0min.");
  });

  it("says nothing of the rain the station does not measure", () => {
    expect(carte({})).toContain("à 6,1 km).");
  });
});
