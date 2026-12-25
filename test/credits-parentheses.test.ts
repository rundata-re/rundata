import { describe, expect, it } from "vitest";
import { credits } from "../src/web/pages.js";

const c = (source: string, licence: string) => ({ source, licence, attribution: source });

describe("a page's sources", () => {
  it("say a licence after a dash when the names before it end with a parenthesis, never two side by side", () => {
    // One name.
    expect(credits([c("Altitudes du sol (RGE ALTI, service d'altimétrie de la Géoplateforme)", "Licence Ouverte Etalab 2.0")])).toBe(
      "Altitudes du sol (RGE ALTI, service d&#39;altimétrie de la Géoplateforme)\u00a0— Licence Ouverte Etalab 2.0",
    );
    // A licence that holds parentheses of its own.
    expect(credits([c("Observations aéroport (METAR)", "Données OMM diffusées librement (NOAA, domaine public)")])).toBe(
      "Observations aéroport (METAR)\u00a0— Données OMM diffusées librement (NOAA, domaine public)",
    );
  });

  it("never let the licence of a group read as one more name", () => {
    expect(credits([c("Météo-France", "Licence Ouverte Etalab 2.0"), c("Production d'électricité (EDF SEI)", "Licence Ouverte Etalab 2.0")])).toBe(
      "Météo-France, Production d&#39;électricité (EDF SEI)\u00a0— Licence Ouverte Etalab 2.0",
    );
    // A group whose last name ends otherwise: as before.
    expect(credits([c("Bus (GTFS-RT)", "Licence Ouverte Etalab 2.0"), c("Météo-France", "Licence Ouverte Etalab 2.0")])).toBe("Bus (GTFS-RT), Météo-France (Licence Ouverte Etalab 2.0)");
  });

  it("put a licence's note in parentheses after it, never as a source of its own", () => {
    const lic = "Licence Ouverte Etalab 2.0\u00a0; Météo-France La Réunion : bulletin affiché tel quel, avec son accord écrit du 27/10/2026";
    expect(credits([c("Vigilance (Météo-France)", lic)])).toBe(
      "Vigilance (Météo-France)\u00a0— Licence Ouverte Etalab 2.0 (Météo-France La Réunion : bulletin affiché tel quel, avec son accord écrit du 27/10/2026)",
    );
    expect(credits([c("Vigilance", lic)])).toBe(`Vigilance (${lic})`);
  });
});
