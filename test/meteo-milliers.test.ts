import { describe, expect, it } from "vitest";
import { ecartsCourts } from "../src/tools/format.js";
import { fit } from "../src/tools/representativeness.js";
import { leadOf } from "../src/web/en-chiffres.js";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";

const NOW = new Date("2026-12-10T05:42:00Z");
// The summit and a station 1 270 m below it, as /meteo/piton-de-la-fournaise shows them.
const sommet = { nom: "Piton de la Fournaise", lon: 55.7137, lat: -21.2443, altitude_m: 2632 } as never;
const basse = { id: "97416465", nom: "Plaine des Palmistes", lon: 55.627, lat: -21.134, altitude_m: 1362 } as never;

describe("a station's height gap, its thousands written as the site writes them", () => {
  it("shows « 1 270 m plus bas » on /meteo/piton-de-la-fournaise, in the station's warning", () => {
    const { avertissements, pertinence } = fit(sommet, basse);
    const station = { station: "Plaine des Palmistes", source: "Météo-France", altitude_m: 1362, distance_km: 15.2, heure_mesure: "10/12 09:36", age_min: 6, mesures: { temperature: "18,2 °C" }, avertissements };
    const value = { meteo: { resume: "", stations: [station], sources: [] } };
    const html = placePage("https://rundata.re", pageOf("piton-de-la-fournaise")!, { value, fetchedAt: NOW, stale: false } as never, NOW);
    expect(html).toContain("La station est 1 270 m plus bas que Piton de la Fournaise");
    expect(html).not.toMatch(/\b1270 m/);
    // The few words the pages say beside the station's name read it back.
    expect(ecartsCourts({ pertinence, avertissements })).toContain("1 270 m plus bas");
  });

  it("writes it so in the measured line", () => {
    expect(leadOf({ nom: "Plaine des Palmistes", alt: 1362, d: 15.2 }, { nom: "Piton de la Fournaise", alt: 2632 }))
      .toContain("et 1 270 m plus bas :");
  });
});
