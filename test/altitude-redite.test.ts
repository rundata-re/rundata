import { describe, expect, it } from "vitest";
import type { StationNow } from "../src/web/data.js";
import { stationsMap } from "../src/web/meteo-carte.js";
import { apresNom, nomDitAltitude, stationItem, stationsList } from "../src/web/pages.js";

const now = new Date("2026-12-25T10:00:00Z");
const st = (nom: string, altitude_m: number, amateur?: true): StationNow => ({
  nom, source: amateur ? "wunderground" : "meteofrance", lon: 55.45, lat: -21.1, altitude_m, time: "2026-12-25T09:50:00Z", stale: false, temperature: 28.4, ...(amateur && { amateur }),
});
const nefles = st("Bois-de-Nèfles (350 m)", 351, true);
const gillot = st("Saint-Denis Gillot", 8);

// A station whose name already says its altitude: « Bois-de-Nèfles (350 m) · 351 m » said it twice.
describe("altitude d'une station dont le nom la porte déjà", () => {
  it("reconnaît le nom qui finit par son altitude, et seulement lui", () => {
    expect(nomDitAltitude("Bois-de-Nèfles (350 m)")).toBe(true);
    expect(nomDitAltitude("Piton (1 200 m)")).toBe(true);
    expect(nomDitAltitude("Saint-Denis Gillot")).toBe(false);
    expect(nomDitAltitude("Plaine des Cafres (aéroport)")).toBe(false);
    expect(apresNom(gillot.nom, 8)).toBe(" · 8 m");
    expect(apresNom(nefles.nom, 351)).toBe("");
  });

  it("ne la redit ni dans la bulle de la carte et le nom lu, ni dans la liste", () => {
    const carte = stationsMap([nefles, gillot]);
    expect(carte).toContain('data-tp="Bois-de-Nèfles (350 m)"');
    expect(carte).not.toContain("351 m");
    expect(carte).toContain('data-tp="Gillot · 8 m"');
    const liste = stationsList([nefles, gillot], now);
    expect(liste).not.toContain("351 m");
    expect(liste).toMatch(/<p class="ou">[^<]*· 8 m<\/p>/);
    expect(stationItem(nefles, now)).not.toContain("351 m");
    expect(stationItem(gillot, now)).toContain("<small>8 m</small>");
  });
});
