import { describe, expect, it } from "vitest";
import { DAES } from "../src/providers/dae.js";
import { access, aPied, defibrillateurs, daeRow, etage, loin, nomDae, autreCommune } from "../src/tools/dae.js";
import { daeCouche } from "../src/web/couches.js";
import { buildDae } from "../src/web/data.js";
import { daePage } from "../src/web/domains.js";
import { deadAnchors, doubleIds, mapLinks } from "./cartes.js";

const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

describe("défibrillateurs", () => {
  it("bundles the island's devices, each in one of the 24 communes", () => {
    expect(DAES.length).toBeGreaterThan(1000);
    expect(new Set(DAES.map((d) => d.commune)).size).toBe(24);
    expect(DAES.every((d) => !/\s-\s[A-Z0-9]*\d{5,}/.test(d.nom))).toBe(true);
  });

  it("leads from each commune's marker to its card", async () => {
    const page = daePage("https://rundata.re", { value: await buildDae(), fetchedAt: new Date(), stale: false });
    expect(mapLinks(page)).toHaveLength(24);
    expect(mapLinks(page).find((l) => l.href === "#c-cilaos")?.label).toMatch(/^Cilaos : \d+ défibrillateurs, voir le détail$/);
    expect(deadAnchors(page)).toEqual([]);
    expect(doubleIds(page)).toEqual([]);
    // The island's total under the map, as the home page writes it, « 1\u202f271 », never « 1271 ».
    expect(DAES.length).toBeGreaterThan(999);
    expect(page).toContain(`<p class="dae-compte">${String(DAES.length).replace(/(\d)(?=(\d{3})+$)/g, "$1\u202f")} défibrillateurs déclarés`);
  });

  it("writes a name in capitals as people read it, its sigles, codes and places kept", () => {
    expect(nomDae("FEAR - SAINT PAUL")).toBe("FEAR - Saint-Paul");
    expect(nomDae("FRED PA-1")).toBe("Fred PA-1");
    expect(nomDae("DAE-CASINO DE ST GILLES")).toBe("DAE-Casino de St Gilles");
    expect(nomDae("DAE CRR SUD MUZIK")).toBe("DAE CRR Sud Muzik");
    expect(nomDae("LECLERC - BRAS PANON")).toBe("Leclerc - Bras-Panon");
    // The medico-social sigles, and the companies' forms.
    expect(nomDae("DAE SAMSAH AUSTRAL")).toBe("DAE SAMSAH Austral");
    expect(nomDae("CSAPA SAINT PAUL")).toBe("CSAPA Saint-Paul");
    expect(nomDae("SELARL MAYER TANAPIN")).toBe("SELARL Mayer Tanapin");
    // An article after a full word starts a name.
    expect(nomDae("SUEZ AGENCE LES CUVES")).toBe("Suez Agence Les Cuves");
    expect(nomDae("ECOLE MONTESSORI LES VACOAS")).toBe("École Montessori Les Vacoas");
    expect(nomDae("SAS LE FOUQUET")).toBe("SAS Le Fouquet");
    // And after « - »: it starts a part of the name.
    expect(nomDae("STATION SERVICE - LES SABLES")).toBe("Station Service - Les Sables");
    expect(nomDae("LECLERC - LE PORTAIL ST LEU")).toBe("Leclerc - Le Portail St Leu");
    // One word: a sigle or a brand, as written.
    expect(nomDae("INSPE")).toBe("INSPE");
    // Written with lowercase letters by its operator: as written.
    expect(nomDae("OLA Energy Moulin Joli")).toBe("OLA Energy Moulin Joli");
    expect(nomDae("CEVA LA REUNION Cambaie")).toBe("CEVA LA REUNION Cambaie");
    // Part by part between « - »: a part in capitals of two words or more as above, the others as written.
    expect(nomDae("LYCEE POLYVALENT LES TAMARINS - Loge")).toBe("Lycée Polyvalent Les Tamarins - Loge");
    expect(nomDae("SELARL DUPONT-MARTIN - Accueil")).toBe("SELARL Dupont-Martin - Accueil");
    expect(nomDae("Mairie annexe - ACCUEIL")).toBe("Mairie annexe - ACCUEIL");
    // « ST » and a commune: as INSEE writes it; « St » and its words otherwise.
    expect(nomDae("Cabinet AGCR - ST ANDRE")).toBe("Cabinet AGCR - Saint-André");
    expect(nomDae("Cabinet AGCR - STE MARIE")).toBe("Cabinet AGCR - Sainte-Marie");
    expect(nomDae("Pharmacie - ST TROPEZ")).toBe("Pharmacie - St Tropez");
    // « BAT », a building: kept as written.
    expect(nomDae("Siège social - BAT A")).toBe("Siège social - BAT A");
    // All in capitals: the name as a whole, its last word too.
    expect(nomDae("ECOLE DES FLAMBOYANTS - ACCUEIL")).toBe("École des Flamboyants - Accueil");
  });

  it("writes a device's floor as people read it, never « étage » before a text that says it", () => {
    // A number: the floor, the ground floor, a level below ground.
    expect([etage("1"), etage("1 er"), etage("1er étage"), etage("1 er étage"), etage("5"), etage("2ème étage")]).toEqual(
      ["1er étage", "1er étage", "1er étage", "1er étage", "5e étage", "2e étage"]);
    expect([etage("0"), etage("-1")]).toEqual(["rez-de-chaussée", "niveau -1"]);
    // The ground floor however written, and what follows it.
    expect([etage("RDC"), etage("REZ DE CHAUSEE"), etage("rez de chaussée"), etage("rez-de-chaussée")]).toEqual(Array(4).fill("rez-de-chaussée"));
    expect([etage("RDC - Bât B"), etage("RDC Salle commune"), etage("RDC PHARMACIE")]).toEqual(
      ["rez-de-chaussée - Bât B", "rez-de-chaussée - Salle commune", "rez-de-chaussée - Pharmacie"]);
    // Any other text as written; in capitals as people read it, its sigles kept, a word parted from its number.
    expect([etage("quelques marches"), etage("Bureau Administratif")]).toEqual(["quelques marches", "Bureau Administratif"]);
    expect([etage("BUREAU BAT A"), etage("NIVEAU2 ACCUEIL")]).toEqual(["Bureau BAT A", "Niveau 2 Accueil"]);
    expect([etage(undefined), etage(" ")]).toEqual([undefined, undefined]);
    // The tool, the list by commune and the map's layer say it so.
    const d = DAES.find((x) => x.etage === "1")!;
    expect(daeRow(d).etage).toBe("1er étage");
    expect(daeCouche([d], "2026-11-07").objets[0].infos).toMatchObject({ etage: "1er étage" });
  });

  it("puts no « étage » before the floor on /defibrillateurs", async () => {
    const page = daePage("https://rundata.re", { value: await buildDae(), fetchedAt: new Date(), stale: false });
    expect(page).not.toMatch(/étage (?:\d|1er|rez|REZ|RDC)/);
    expect(page).toContain(" · 1er étage</small>");
  });

  it("says a distance from 1 km in kilometres and a walk from an hour in hours", () => {
    expect([loin(0.64), loin(0.995), loin(1.19), loin(6.36)]).toEqual(["640\u00a0m", "1\u00a0km", "1,2\u00a0km", "6,4\u00a0km"]);
    expect([aPied(59), aPied(60), aPied(103), aPied(125)]).toEqual(["59\u00a0min", "1\u00a0h", "1\u00a0h\u00a043", "2\u00a0h\u00a005"]);
    // Far from any device: its distance as the crow flies, no walk (the straight line crosses the mountain), its name as people read it.
    // What follows the distance (the device's access) comes from the weekly list, so it is not read here.
    const r = body(defibrillateurs("Piton des Neiges"));
    expect(r.resume).toMatch(/, à \d+,\d\u00a0km à vol d'oiseau, /);
    expect(r.resume).not.toMatch(/à pied|\d{4} m|\d{3} min/);
    expect(r.defibrillateurs.every((d: { a_pied?: string }) => d.a_pied === undefined)).toBe(true);
    expect(r.defibrillateurs.every((d: { lieu: string }) => /\p{Ll}/u.test(d.lieu))).toBe(true);
  });

  it("says every distance as the crow flies, a walk only under a kilometre, and the road when the device is in another commune", () => {
    // Bellevue (Salazie): the third device is in Cilaos, 9,6 km away through the Piton des Neiges.
    const bellevue = body(defibrillateurs("Bellevue"));
    expect(bellevue.resume).toContain("(Salazie), à 3,2\u00a0km à vol d'oiseau, ");
    expect(bellevue.resume).not.toMatch(/à pied|une autre commune/);
    const cilaos = bellevue.defibrillateurs.find((d: { adresse: string }) => d.adresse.endsWith("Cilaos"));
    expect(cilaos).toMatchObject({ distance_m: 9590, distance: "9,6\u00a0km à vol d'oiseau", autre_commune: "À Cilaos, une autre commune\u00a0: par la route, le trajet peut être bien plus long que la distance à vol d'oiseau." });
    expect(cilaos).not.toHaveProperty("a_pied_min");
    expect(cilaos.a_pied).toBeUndefined();
    // In town: a walk, with its condition.
    const town = body(defibrillateurs("Saint-Denis"));
    expect(town.resume).toMatch(/\(Saint-Denis\), à \d+\u00a0m à vol d'oiseau, environ \d+\u00a0min à pied si le chemin est direct, /);
    expect(town.resume).toMatch(/Accessible à toute heure : .+, à \d+\u00a0m à vol d'oiseau\./);
    // A device in another commune first: said after it.
    expect(autreCommune("Saint-Paul", "Le Port")).toBe("Au Port, une autre commune\u00a0: par la route, le trajet peut être bien plus long que la distance à vol d'oiseau.");
    expect([autreCommune("Saint-Denis", "Saint-Denis"), autreCommune("", "Cilaos")]).toEqual([undefined, undefined]);
  });

  it("says how a device can be reached", () => {
    expect(access({ nom: "", adresse: "", commune: "", lon: 0, lat: 0, exterieur: true, acces_libre: true, horaires: "24 h/24, 7 j/7" })).toBe("à l'extérieur, accessible à toute heure");
    // Outside without Géo'DAE's « 24/7 »: maybe at the reception of a site that closes (Hibiscus, La Saline-les-Bains).
    expect(access({ nom: "", adresse: "", commune: "", lon: 0, lat: 0, exterieur: true, acces_libre: true })).toBe("à l'extérieur, horaires d'accès non déclarés");
    const hibiscus = DAES.find((d) => d.nom.includes("Hibiscus"))!;
    expect([hibiscus.exterieur, hibiscus.horaires]).toEqual([true, undefined]);
    expect(access(hibiscus)).not.toMatch(/toute heure|24 h/);
    expect(access({ nom: "", adresse: "", commune: "", lon: 0, lat: 0, exterieur: false, acces_libre: false, horaires: "24 h/24, 7 j/7" })).toBe("accessible 24 h/24");
    expect(access({ nom: "", adresse: "", commune: "", lon: 0, lat: 0, exterieur: false, acces_libre: true })).toBe("en accès libre aux heures d'ouverture du lieu");
  });

  it("gives the nearest ones, nearest first, after the emergency numbers", () => {
    const b = body(defibrillateurs("Cilaos"));
    expect(b.resume).toMatch(/^Arrêt cardiaque : appeler le 15 ou le 112\. Défibrillateur le plus proche \(Cilaos\) : /);
    const d = b.defibrillateurs.map((x: { distance_m: number }) => x.distance_m);
    expect(d).toEqual([...d].sort((x, y) => x - y));
    expect(b.defibrillateurs[0].carte).toMatch(/^https:\/\/www\.openstreetmap\.org\//);
    expect(b.urgence).toMatch(/massage cardiaque/);
  });
});

describe("where to learn first aid", () => {
  it("is linked in the answer and on the page alike, nothing of the Protection civile's page copied", async () => {
    const lien = "https://formations.protection-civile.org/formation-psc/";
    for (const r of [body(defibrillateurs(undefined)), body(defibrillateurs("Saint-Pierre"))]) {
      expect(r.se_former).toEqual({ texte: "Se former aux premiers secours (PSC1) : Protection civile", lien });
    }
    const page = daePage("https://rundata.re", { value: await buildDae(), fetchedAt: new Date(), stale: false });
    expect(page).toContain(`<p>Se former aux premiers secours (PSC1) : <a href="${lien}">Protection civile</a>.</p>`);
    // The call and the device come first: the link is under the list, never on the first screen.
    expect(page.indexOf(lien)).toBeGreaterThan(page.indexOf('id="h-dae"'));
  });
});
