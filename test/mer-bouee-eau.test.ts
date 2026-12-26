import { describe, expect, it } from "vitest";
import { boueeEau, releveBlock } from "../src/tools/mer.js";
import { communePage } from "../src/web/commune.js";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";

// The water off a place: the nearest buoy that measured it within 6 hours first, the satellite after, in the tool
// (test/houle-mesuree.test.ts), on the place's page and in the commune's sea tile, in the same order.
const now = new Date("2026-12-26T06:30:00Z");
const t = now.getTime() - 70 * 60_000;
const bouee = (nom: string, at = t) => ({ t: at, nature: "mesure", bouee: nom, reseau: "Candhis (Cerema)", mesuree_a: "26/12 09:20", temperature_eau: "28,8 °C" });

describe("la température de l'eau près d'un lieu : la bouée d'abord", () => {
  it("takes the nearest buoy that measured the water within 6 hours and 25 km, on any coast", () => {
    const sp = pageOf("saint-pierre")!.place;
    expect(boueeEau([bouee("Saint-Pierre (large)"), bouee("Sainte-Marie")], sp, now)).toMatchObject({ b: { bouee: "Saint-Pierre (large)" } });
    expect(boueeEau([bouee("Sainte-Marie")], pageOf("sainte-marie")!.place, now)?.b.bouee).toBe("Sainte-Marie");
    // Six hours and a minute: not the sea of now. Without a temperature: not its water.
    expect(boueeEau([bouee("Saint-Pierre (large)", now.getTime() - 6 * 3600_000 - 60_000)], sp, now)).toBeUndefined();
    expect(boueeEau([{ ...bouee("Saint-Pierre (large)"), temperature_eau: undefined }], sp, now)).toBeUndefined();
    // Saint-Paul is more than 25 km from either buoy: its satellite only.
    expect(boueeEau([bouee("Saint-Pierre (large)"), bouee("Sainte-Marie")], pageOf("saint-paul")!.place, now)).toBeUndefined();
  });

  it("is said first on the place's page, the satellite after, as in the tool's résumé", () => {
    const resume = "Eau de mer près de Saint-Pierre : 28,8 °C, MESURÉE à la bouée Saint-Pierre (large) du Cerema, à 2,9 km, le 26/12 à 09:20. Par satellite : 28,1 °C (passage de cette nuit à 01:39, NOAA-20, point de mesure à 3,3 km).";
    const data = {
      value: { mer: {
        resume,
        eau_mesuree_bouee: { bouee: "Saint-Pierre (large)", distance_km: 2.9, mesuree_a: "26/12 09:20", temperature_eau: "28,8 °C" },
        mesure: { temperature_eau: "28,1 °C", jour_mesure: "2026-12-26", distance_km: 3.3 },
        sources: [],
      } },
      fetchedAt: now, stale: false,
    } as never;
    const page = placePage("https://rundata.re", pageOf("saint-pierre")!, data, now);
    const sea = page.slice(page.indexOf('id="h-mer"'));
    const boueeAt = sea.indexOf("Bouée Saint-Pierre (large), à 09:20");
    const satAt = sea.indexOf("Satellite, le 26/12");
    expect(boueeAt).toBeGreaterThan(0);
    expect(satAt).toBeGreaterThan(boueeAt);
    expect(sea).toContain("Température : d'abord la bouée Saint-Pierre (large) du Cerema, au large, à l'heure dite");
    // Without the buoy: the satellite alone, as before.
    const sans = placePage("https://rundata.re", pageOf("saint-pierre")!, { value: { mer: { resume: "Eau de mer près de Saint-Pierre : 28,1 °C, mesurée par satellite.", mesure: { temperature_eau: "28,1 °C", jour_mesure: "2026-12-26", distance_km: 3.3 }, sources: [] } }, fetchedAt: now, stale: false } as never, now);
    expect(sans).toContain("Au large, le 26/12");
    expect(sans).not.toContain("d'abord la bouée");
  });

  it("is the value of the commune's sea tile, the satellite said after it", () => {
    const mer = { value: { plages: [{ nom: "Saint-Pierre", commune: "Saint-Pierre", valeur: 28.1, jour: "2026-12-26" }], bouees: [bouee("Saint-Pierre (large)")], maree: [], sources: [] }, fetchedAt: now, stale: false } as never;
    const page = communePage("https://rundata.re", pageOf("saint-pierre")!, { place: null, commune: null, mer }, now);
    expect(page).toMatch(/28,8[\s\u00a0\u202f]*°C[\s\S]{0,400}bouée Saint-Pierre \(large\), à 09:20 · satellite[\s\u00a0]: 28,1[\s\u00a0\u202f]*°C/);
    expect(page).not.toContain("bouée du Cerema à");
  });

  it("keeps the buoy and the satellite above the cut of three lines, the forecast waves cut after them", () => {
    const tile = (houle: boolean) => communePage("https://rundata.re", pageOf("saint-pierre")!, { place: null, commune: null, mer: { value: { plages: [{ nom: "Saint-Pierre", commune: "Saint-Pierre", valeur: 28.1, jour: "2026-12-26", ...(houle ? { houle: { hauteur_m: 1.6 } } : {}) }], bouees: [bouee("Saint-Pierre (large)")], maree: [], sources: [] }, fetchedAt: now, stale: false } as never }, now);
    // At 320 px with the text at 200 %, a detail of three lines hid « satellite : 28,1 °C »: it is said whole, above the rest.
    expect(tile(true)).toMatch(/<p class="td all tete">bouée Saint-Pierre \(large\), à 09:20 · satellite[\s\u00a0]: 28,1[\s\u00a0\u202f]*°C<\/p><p class="td">houle prévue[\s\u00a0]: 1,6[\s\u00a0\u202f]*m<\/p>/);
    // Nothing after them: no empty detail.
    expect(tile(false)).toMatch(/satellite[\s\u00a0]: 28,1/);
    expect(tile(false)).not.toMatch(/satellite[\s\u00a0]: 28,1[^<]*<\/p><p class="td">/);
  });

  it("says the buoy to the tenth even on a whole degree, as the satellite beside it", () => {
    const releve = (temperature: number | null) => ({ nom: "Saint-Pierre (large)", lat: -21.36, lon: 55.46, t, temperature } as never);
    // « 29 °C » beside « satellite : 28,3 °C » read less precise than the satellite.
    expect(releveBlock(releve(29)).temperature_eau).toBe("29,0\u00a0°C");
    expect(releveBlock(releve(28.84)).temperature_eau).toBe("28,8\u00a0°C");
    expect(releveBlock(releve(28.96)).temperature_eau).toBe("29,0\u00a0°C");
    expect(releveBlock(releve(null)).temperature_eau).toBeUndefined();
    const tile = communePage("https://rundata.re", pageOf("saint-pierre")!, { place: null, commune: null, mer: { value: { plages: [{ nom: "Saint-Pierre", commune: "Saint-Pierre", valeur: 28.3, jour: "2026-12-26" }], bouees: [{ ...bouee("Saint-Pierre (large)"), temperature_eau: releveBlock(releve(29)).temperature_eau }], maree: [], sources: [] }, fetchedAt: now, stale: false } as never }, now);
    expect(tile).toMatch(/29,0[\s\u00a0\u202f]*°C[\s\S]{0,400}satellite[\s\u00a0]: 28,3[\s\u00a0\u202f]*°C/);
  });

  it("says the satellite to the tenth beside the buoy, and leaves the tile without a buoy rounded", () => {
    const tile = (valeurs: number[], avecBouee: boolean) => communePage("https://rundata.re", pageOf("saint-pierre")!, { place: null, commune: null, mer: { value: { plages: valeurs.map((valeur, i) => ({ nom: `Plage ${i}`, commune: "Saint-Pierre", valeur, jour: "2026-12-26" })), bouees: avecBouee ? [bouee("Saint-Pierre (large)")] : [], maree: [], sources: [] }, fetchedAt: now, stale: false } as never }, now);
    // 28.5 rounded to 29 would read warmer than the buoy's 28.8.
    expect(tile([28.5], true)).toMatch(/à 09:20 · satellite[\s\u00a0]: 28,5[\s\u00a0\u202f]*°C/);
    expect(tile([28.46, 28.93], true)).toMatch(/à 09:20 · satellite[\s\u00a0]: 28,5 à 28,9[\s\u00a0\u202f]*°C/);
    expect(tile([28.5], false)).toMatch(/>29[\s\u00a0\u202f]*°C</);
    expect(tile([28.46, 28.93], false)).toMatch(/28 à 29[\s\u00a0\u202f]*°C/);
  });
});
