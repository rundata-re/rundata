import { describe, expect, it } from "vitest";
import type { StationNow } from "../src/web/data.js";
import { stationsMap } from "../src/web/meteo-carte.js";
import { apresNom, metres, nomDitAltitude, stationItem, stationsList } from "../src/web/pages.js";
import { accueilCarte } from "../src/web/accueil-carte.js";
import { communePage } from "../src/web/commune.js";
import { demos, homePage } from "../src/web/home.js";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";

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

// The same name on the home page, its map, a place's page and a commune's: said once, and the altitude still said for the others.
describe("altitude d'une station dont le nom la porte, hors de /meteo", () => {
  const live = (l: StationNow[]) => ({ meteo: { value: { stations: l, toutes: l, mer: [], sources: [], indisponibles: [] }, fetchedAt: now, stale: false } }) as never;
  const haut = st("Plaine des Cafres (1 560 m)", 1563);

  it("ne la redit ni dans la bulle de la carte de l'accueil, ni dans sa question d'exemple", () => {
    const home = homePage("https://rundata.re", live([haut, gillot]), now);
    expect(home).toContain('data-tp="Plaine des Cafres (1 560 m)"');
    expect(home).not.toMatch(/1\s563\s*m/);
    expect(home).toContain(`data-tp="Gillot · ${metres(8)}"`);
    const demo = demos(live([haut, gillot]), now)[0];
    expect(demo.answer).toContain("Plaine des Cafres (1 560 m).");
    expect(demo.answer).not.toMatch(/1\s563\s*m/);
    expect(demos(live([gillot]), now)[0].answer).toContain(`Saint-Denis Gillot, à ${metres(8)} d'altitude.`);
  });

  it("ne la redit pas dans la bulle de la carte du tableau de bord de l'accueil", () => {
    const s = { ...st("Cilaos (1 197 m)", 1199), id: "97424410" };
    const carte = accueilCarte(live([s]), now) ?? "";
    expect(carte).toContain('data-tp="Cilaos (1 197 m)"');
    expect(carte).not.toMatch(/1\s199\s*m/);
    expect(accueilCarte(live([{ ...st("Cilaos", 1199), id: "97424410" }]), now)).toContain(`data-tp="Cilaos · ${metres(1199)}"`);
  });

  const lieu = (nom: string, altitude_m: number) => ({
    value: {
      meteo: { resume: "", stations: [{ station: nom, source: "Météo-France", altitude_m, distance_km: 6.1, heure_mesure: "25/12 13:50", age_min: 10, mesures: { temperature: "18,2 °C" }, avertissements: [] }], sources: [] },
      prevision: { resume: "", jours: [{ jour: "vendredi 25/12", temperature_min: "15 °C", temperature_max: "22 °C" }], avertissements: [], sources: [] },
    },
    fetchedAt: now, stale: false,
  }) as never;

  it("ne la redit ni sur la page d'un lieu, ni dans la tuile météo d'une commune", () => {
    const page = placePage("https://rundata.re", pageOf("saint-paul")!, lieu("Le Guillaume (850 m)", 852), now);
    expect(page).toContain("Le Guillaume (850 m)");
    expect(page).not.toMatch(/852\s*m/);
    expect(placePage("https://rundata.re", pageOf("saint-paul")!, lieu("Le Port", 9), now)).toMatch(/9\s*m d&#39;altitude/);
    const tuile = communePage("https://rundata.re", pageOf("saint-paul")!, { place: lieu("Le Guillaume (850 m)", 852), commune: null }, now);
    expect(tuile).toContain("Le Guillaume (850 m)");
    expect(tuile).not.toMatch(/852\s*m/);
    expect(communePage("https://rundata.re", pageOf("saint-paul")!, { place: lieu("Le Port", 9), commune: null }, now)).toContain(`station Le Port (${metres(9)}, à 6,1 km)`);
  });
});
