import { describe, expect, it } from "vitest";
import { marchesDesJours, periode } from "../src/tools/agenda.js";
import { marchesAnswer } from "../src/tools/marches.js";
import { MARCHES, OSM, marchesDuJour, sansJours } from "../src/vie/marches.js";

// What the markets promise on the paths no test ran: a market is never said open by deduction, a day without market is
// never said « no market », a market whose days no source gives is never dropped nor said closed, and the town hall's
// page is given where nothing is taken from it. The markets bundled in src/vie (OpenStreetMap and the town halls' pages).
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const MON = new Date("2026-11-16T06:00:00Z"); // Monday 16/11/2026, 10:00 at La Réunion
const WEEK = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"];

describe("the markets: what is never said", () => {
  it("never says a market is open, closed or cancelled: its usual day and hours, from a dated source", () => {
    for (const d of WEEK) {
      for (const m of marchesDuJour(d, undefined, new Date(`${d}T06:00:00Z`))) {
        // The place's own name may hold the word (« Place François Mitterrand (parc fermé) »): not a state of the market.
        expect(JSON.stringify({ ...m, adresse: undefined })).not.toMatch(/\bouvert|\bfermé|annulé/i);
        expect(m.d_apres).toMatch(/(relevé|site lu) le \d\d\/\d\d\/\d{4}/);
      }
    }
    const we = marchesDesJours(periode("ce_week_end", new Date("2026-11-20T06:00:00Z")), undefined, true)!;
    expect(we.note).toBe("Marchés forains réguliers, à leur jour habituel d'après leur source (datée) : un jour férié, la météo ou la mairie peuvent les changer. Ils ne sont pas comptés dans nombre.");
  });

  it("says nothing of a day without a market: no « no market » nor « closed », the commune's other days still given", () => {
    // Saint-Paul has none on Tuesday 17/11, three on Wednesday 18/11.
    expect(marchesDuJour("2026-11-17", "Saint-Paul")).toEqual([]);
    expect(marchesDesJours(periode("demain", MON), "Saint-Paul", true)).toBeUndefined();
    expect(marchesDuJour("2026-11-18", "Saint-Paul").map((m) => m.nom)).toEqual(["Marché forain de Plateau Caillou", "Marchés forains de l'Éperon, La Saline et Saint-Gilles-les-Bains"]);
  });

  it("never drops a market whose days no source gives, never makes it a market of the day, and says where they were looked for", () => {
    const tampon = sansJours("Le Tampon").map((m) => m.nom);
    expect(tampon).toEqual(["Marché Couvert du Tampon", "Marché du Belvédère de Bois-Court"]);
    for (const d of WEEK) expect(marchesDuJour(d, "Le Tampon").map((m) => m.nom).filter((n) => tampon.includes(n))).toEqual([]);
    const b = body(marchesAnswer("Le Tampon"));
    const row = b.marches.find((m: { nom: string }) => m.nom === "Marché du Belvédère de Bois-Court");
    expect(row.quand).toMatch(/^jours et heures non donnés par OpenStreetMap, relevé le \d\d\/\d\d\/\d{4}$/);
    expect(b.resume).toContain("Marché du Belvédère de Bois-Court (jours et heures non donnés par OpenStreetMap, relevé le ");
  });
});

describe("annuaire_services_publics, the markets", () => {
  it("says a place unknown is unknown, never « no market »", () => {
    const r = marchesAnswer("Zorglubville");
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe("Lieu introuvable à La Réunion : « Zorglubville ».");
    expect(body(r).resume).toBeUndefined();
  });

  it("sends to the town hall's page where its markets' days are not taken from it", () => {
    // Cilaos's page gives a day without hours: linked, not read.
    const b = body(marchesAnswer("Cilaos"));
    expect(b.mairie).toEqual({ texte: "Jours et horaires des marchés : site de la mairie de Cilaos", site: "https://ville-cilaos.fr/" });
    expect(b.avertissements[0]).toMatch(/^D'après OpenStreetMap, relevé par ses contributeurs, et les sites des mairies : tous les marchés n'y sont pas/);
  });

  it("says a commune without a known market as « none found », with the nearest, never « no market »", () => {
    const b = body(marchesAnswer("Salazie"));
    expect(b.resume).toMatch(/^Aucun marché trouvé à Salazie dans OpenStreetMap ni sur les sites de mairie lus\. Les plus proches : /);
    expect(b.marches.length).toBeGreaterThan(0);
    expect(b.marches.every((m: { distance_km?: number }) => typeof m.distance_km === "number")).toBe(true);
  });

  it("gives each town hall's market with its page's link, and OpenStreetMap's without one", () => {
    const b = body(marchesAnswer("Saint-Paul"));
    const mairie = MARCHES().filter((m) => m.commune === "Saint-Paul" && m.source !== OSM);
    expect(mairie.length).toBeGreaterThan(0);
    for (const m of mairie) expect(b.marches.find((x: { nom: string }) => x.nom === m.nom).lien).toBe(m.lien);
    for (const m of b.marches.filter((x: { source: string }) => x.source === OSM.nom)) expect(m.lien).toBeUndefined();
  });
});
