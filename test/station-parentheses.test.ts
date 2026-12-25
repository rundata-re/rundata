import { describe, expect, it } from "vitest";
import { communePage } from "../src/web/commune.js";
import { placePage } from "../src/web/lieu-page.js";
import { entreParentheses, metres } from "../src/web/pages.js";
import { pageOf } from "../src/web/places.js";
import { secteurPage } from "../src/web/randonnees.js";
import { SECTEURS } from "../src/traces/secteurs.js";

// A station whose name ends with a parenthesis of its own, « Le Guillaume (850 m) », « Saint-Pierre Pierrefonds
// (aéroport) »: what is said of it follows after a comma, never in a second parenthesis beside the first.
const now = new Date("2026-12-25T10:00:00Z");
const lieu = (station: string, altitude_m: number) => ({
  value: {
    meteo: { resume: "", stations: [{ station, source: "meteofrance", altitude_m, distance_km: 6.1, heure_mesure: "25/12 13:50", age_min: 10, pertinence: "forte", mesures: { temperature: "18,2 °C" }, avertissements: [] }], sources: [] },
    prevision: { resume: "", jours: [{ jour: "vendredi 25/12", temperature_min: "15 °C", temperature_max: "22 °C" }], avertissements: [], sources: [] },
  },
  fetchedAt: now, stale: false,
}) as never;
// The page's words, its tags left out: checked for phrases, never handed on as HTML.
const texte = (page: string) => page.split(/<[^>]*>/).join("").replaceAll("&#39;", "'");
const commune = (station: string, m: number) => texte(communePage("https://rundata.re", pageOf("saint-paul")!, { place: lieu(station, m), commune: null }, now));
const place = (station: string, m: number) => texte(placePage("https://rundata.re", pageOf("saint-paul")!, lieu(station, m), now));
const mafate = SECTEURS.find((s) => s.slug === "mafate")!;
const secteur = (station: string, m: number) => texte(secteurPage("https://rundata.re", mafate, null, lieu(station, m), now));

describe("what is said after a station's name", () => {
  it("goes in parentheses, or after a comma when the name ends with its own", () => {
    expect(entreParentheses("Le Port", ["9 m", "à 6,1 km"])).toBe(" (9 m, à 6,1 km)");
    expect(entreParentheses("Le Guillaume (850 m)", ["à 6,1 km"])).toBe(", à 6,1 km");
    expect(entreParentheses("Le Guillaume (850 m)", [])).toBe("");
  });

  it("on a commune's weather tile", () => {
    expect(commune("Le Guillaume (850 m)", 852)).toContain("station Le Guillaume (850 m), à 6,1 km, mesuré");
    expect(commune("Saint-Pierre Pierrefonds (aéroport)", 21)).toContain(`station Saint-Pierre Pierrefonds (aéroport), ${metres(21)}, à 6,1 km, mesuré`);
    expect(commune("Le Port", 9)).toContain(`station Le Port (${metres(9)}, à 6,1 km), mesuré`);
  });

  it("on a place's page", () => {
    expect(place("Le Guillaume (850 m)", 852)).toContain("par la station Le Guillaume (850 m), station officielle de Météo-France, à 6,1 km.");
    expect(place("Saint-Pierre Pierrefonds (aéroport)", 21)).toContain(`par la station Saint-Pierre Pierrefonds (aéroport), station officielle de Météo-France, ${metres(21)} d'altitude, à 6,1 km.`);
    expect(place("Le Port", 9)).toContain(`par la station Le Port (station officielle de Météo-France, ${metres(9)} d'altitude, à 6,1 km).`);
  });

  it("on a sector's page of hikes, where the altitude its name says is not said again", () => {
    expect(secteur("Le Guillaume (850 m)", 852)).toContain("par la station Le Guillaume (850 m), à 6,1 km.");
    expect(secteur("Le Port", 9)).toContain("par la station Le Port (9 m, à 6,1 km).");
  });

  it("is never two parentheses side by side", () => {
    for (const page of [commune, place, secteur].flatMap((f) => [f("Le Guillaume (850 m)", 852), f("Saint-Pierre Pierrefonds (aéroport)", 21)])) {
      expect(page).not.toMatch(/(m|aéroport)\)\s*\(/);
    }
  });
});
