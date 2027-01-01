import { describe, expect, it } from "vitest";
import * as transit from "../src/providers/transit.js";
import { findStops, searchStops } from "../src/tools/transports.js";
import { GARES } from "../src/web/data.js";

const first = (q: string) => {
  const g = findStops(q).groups[0];
  return `${g.nom} (${g.reseau})`;
};

describe("a stop asked by its exact name comes first, whatever its network (live check of 24/11/2026)", () => {
  it("gives first the stop of that exact name, among stops of other networks that match as well", () => {
    // Kar'Ouest's « Pôle d'Echanges » came after Car Jaune's « Pôle d'Échanges Le Port », and the tool's page was Car Jaune's.
    // Kar'Ouest names it « Pôle d'Echanges du Port » since its timetables of 31/12/2026.
    expect(first("Pôle d'Echanges du Port")).toBe("Pôle d'Echanges du Port (karouest)");
    expect(first("Gare Saint Louis")).toBe("Gare Saint-Louis (alterneo)");
  });

  it("keeps the other network's stop when it is the one named exactly", () => {
    expect(first("Pôle d'Échanges Le Port")).toBe("Pôle d'Échanges Le Port (carjaune)");
    expect(first("Gare de St-Louis")).toBe("Gare de St-Louis (carjaune)");
  });

  it("still gives both stops, each with its own page", () => {
    expect(findStops("Pôle d'Echanges").groups.map((g) => g.reseau).sort()).toEqual(["carjaune", "karouest"]);
  });
});

describe("a stop asked by its exact name and its commune (live check of 01/01/2027)", () => {
  const names = (q: string) => findStops(q).groups.map((g) => `${g.nom} (${g.reseau})`);

  it("gives « Station Chaudron », not « Chaudron » and « Stade du Chaudron »", () => {
    for (const q of ["Station Chaudron", "Station Chaudron, Saint-Denis", "Station Chaudron (Saint-Denis)", "station chaudron à Saint-Denis", "prochain bus à l'arrêt Station Chaudron, Saint-Denis"]) {
      expect(names(q).slice(0, 2), q).toEqual(["Station Chaudron (carjaune)", "Station Chaudron (citalis)"]);
      expect(findStops(q).autres?.some((g) => g.nom === "Station Chaudron"), q).toBe(false);
      expect(searchStops(q)[0].slug, q).toBe("saint-denis/station-chaudron");
    }
    // Within the network asked.
    expect(names("Citalis Station Chaudron, Saint-Denis")[0]).toBe("Station Chaudron (citalis)");
  });

  it("keeps the answers of a name that is no stop's, or the stop's own already", () => {
    expect(names("gare routière, Saint-Pierre")).toEqual(["Gare de St-Pierre (carjaune)", "Gare de Saint-Pierre (alterneo)", "Gare Routière de St Pierre (carsud)"]);
    expect(names("Chaudron")).toEqual(["Chaudron (carjaune)", "Stade du Chaudron (citalis)"]);
    expect(names("plage de Boucan")).toEqual(["Boucan-Canot (carjaune)", "Boucan-Canot (karouest)"]);
  });

  it("finds a stop whose name holds another commune's", () => {
    for (const q of ["Chemin Saint-Paul", "Chemin Saint-Paul, Saint-Leu"]) {
      expect(findStops(q).groups.map((g) => [g.nom, g.commune]), q).toEqual([["Chemin Saint-Paul", "Saint-Leu"]]);
      expect(searchStops(q)[0].slug, q).toBe("saint-leu/chemin-saint-paul");
    }
  });

  it("takes a commune alone for the commune, never for the stop of its name", () => {
    expect(transit.GROUPS.some((g) => g.nom === "Entre-Deux" && g.commune === "Saint-Leu")).toBe(true);
    expect(findStops("Entre-Deux").groups.every((g) => g.commune === "Entre-Deux")).toBe(true);
    expect(findStops("Entre-Deux").near).not.toEqual([]);
    expect(findStops("car jaune à La Plaine-des-Palmistes").near).not.toEqual([]);
  });

  it("holds for every stop named with a word the search leaves out", () => {
    const said = transit.GROUPS.filter((g) => /\b(station|gare|routi[eè]re|ligne|quand|passe|les)\b/i.test(g.nom));
    expect(said.length).toBeGreaterThan(100);
    const faux = said.filter((g) => {
      const f = findStops(`${g.nom}, ${g.commune}`).groups[0];
      return !(f.commune === g.commune && transit.expandedName(f) === transit.expandedName(g));
    });
    expect(faux.map((g) => `${g.nom}, ${g.commune}`)).toEqual([]);
  });

  it("leaves the stations of /bus in their order, Car Jaune's stop first", () => {
    expect(GARES.map((q) => findStops(q).groups[0].commune)).toEqual(["Saint-Denis", "Saint-Pierre", "Saint-Paul", "Le Tampon", "Saint-André", "Saint-Benoît", "Saint-Louis", "Saint-Joseph"]);
    expect(names(GARES[0])).toEqual(["Gare de St-Denis (carjaune)", "Gare Routière (citalis)"]);
    expect(names(GARES[2])[0]).toBe("Gare de St-Paul (carjaune)");
  });
});
