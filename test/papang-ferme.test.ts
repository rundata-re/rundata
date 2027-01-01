import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as transit from "../src/providers/transit.js";
import { findStops, linesNamed, searchStops, stopPageDepartures, transports } from "../src/tools/transports.js";
import { stopPage } from "../src/web/arret.js";
import { busPage, lienNom } from "../src/web/domains.js";
import { answer, itinerairePage } from "../src/web/itineraire.js";
import { bases } from "./contexte.js";

// The cable car closes from 11 to 29/01/2027 (citalis.re, 27/12/2026) while its GTFS runs every day to 2028. Its rows of
// the D1 database, one trip in twenty.
const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/papang.json", import.meta.url), "utf8")) as Record<string, Record<string, { id: number }[]>>;
const fake: transit.TransitDb = {
  all: async <T>(sql: string, keys: unknown) => {
    const table = /FROM passes/.test(sql) ? "passes" : /FROM pattern_stops/.test(sql) ? "pattern_stops" : "patterns";
    return (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) => rows[feed]?.[table]?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? []) as T[];
  },
};
beforeEach(() => bases({ transit: fake }));
afterEach(() => bases({ transit: undefined }));

const O = "https://rundata.re";
const LIEN = transit.FERMETURES.papang.lien;
const SERA = "Le téléphérique Papang sera fermé du lundi 11 au vendredi 29 janvier 2027 inclus, pour sa maintenance. Des navettes de bus Citalis desserviront ses cinq stations. Reprise prévue le samedi 30 janvier à partir de 06:00, sous réserve de la fin des travaux.";
const EST = SERA.replace("sera fermé", "est fermé").replace("desserviront", "desservent");
const NAVETTES = lienNom(LIEN, "Horaires des navettes sur citalis.re");
/** 08:00 in La Réunion. */
const le = (jour: string) => new Date(`${jour}T04:00:00Z`);
const plain = (x: string) => x.replaceAll("&#39;", "'").replaceAll("\u00a0", " ");
const tool = async (q: string | undefined, ligne: string | undefined, now: Date) => JSON.parse(plain((await transports(q, ligne, now)).content[0].text));
const P = [...transit.stopPages().values()].find((p) => p.groups.some((g) => g.reseau === "papang" && g.nom === "Bancoul"))!;
const page = async (now: Date) => {
  const d = await stopPageDepartures(P.groups, now);
  return { d, html: plain(stopPage(O, P, d, now)) };
};

describe("the cable car closed by its announcement, while its timetables run on", () => {
  it("has no trip from the first day closed to the last, and runs again the day after", () => {
    const runs = [20270110, 20270111, 20270129, 20270130].map((d) => transit.serviceRuns("papang", 0, d, 0));
    expect(runs).toEqual([true, false, false, true]);
    expect(transit.closedOn("citalis", 20270115)).toBe(false);
  });

  it("says it on a station's page before, with its departures, and during, without them", async () => {
    const avant = await page(le("2027-01-04"));
    expect(avant.d.departs.length).toBeGreaterThan(0);
    expect(avant.html).toContain(`<p class="note">${SERA}<br>${NAVETTES}</p>`);
    for (const jour of ["2027-01-11", "2027-01-29"]) {
      const { d, html } = await page(le(jour));
      expect(d.departs.filter((x) => x.reseau === "Téléphérique Papang")).toEqual([]);
      expect(html).toContain(`<p>${EST}<br>${NAVETTES}</p>`);
      // « Aucun départ aujourd'hui » once, not « Pas de départ prévu… » under it.
      expect(d.aucun).toContain("Aucun départ aujourd'hui");
      expect(html).not.toContain("Pas de départ prévu");
    }
    // Without it, the page still says that none is left.
    const { d } = await page(le("2027-01-11"));
    expect(plain(stopPage(O, P, { ...d, aucun: undefined }, le("2027-01-11")))).toContain("Pas de départ prévu dans les prochaines heures.");
    const apres = await page(le("2027-01-30"));
    expect(apres.d.departs.length).toBeGreaterThan(0);
    expect(apres.html).not.toContain("fermé du");
  });

  it("says it in the tool, for a station and for the line, never as a day the timetables leave out", async () => {
    const station = await tool("téléphérique Bancoul", undefined, le("2027-01-11"));
    expect(station.resume).toContain(`aucun départ aujourd'hui, lundi 11 janvier. ${EST}`);
    expect(station.resume).not.toContain("d'après les horaires publiés");
    expect(station).toMatchObject({ departs: [], fermetures: [LIEN] });
    expect((await tool("téléphérique Bancoul", undefined, le("2027-01-04"))).resume).toContain(SERA);

    const loin = await tool(undefined, "PAP1", le("2027-01-11"));
    expect(loin.resume).toContain(`n'a aucun départ dans les deux semaines qui viennent. ${EST}`);
    const fin = await tool(undefined, "PAP1", le("2027-01-25"));
    expect(fin.resume).toContain(`aucun départ aujourd'hui, lundi 25 janvier. ${EST} Prochaine journée de service, samedi 30 janvier`);
    expect((await tool(undefined, "PAP1", le("2027-01-04"))).resume).toContain(SERA);
    expect((await tool(undefined, "PAP1", le("2027-01-30"))).resume).not.toContain("fermé");
  });

  it("says it for a trip on a day closed only", async () => {
    const trajet = async (jour: string) => {
      const r = await answer({ de: "Papang Bancoul", a: "Papang Chaudron", jour, heure: "08:00", arrivee: false }, le("2027-01-04"));
      return { n: r.search!.trajets.length, html: plain(itinerairePage(O, r, undefined, le("2027-01-04"))) };
    };
    const ouvert = await trajet("2027-01-08");
    expect(ouvert.n).toBeGreaterThan(0);
    expect(ouvert.html).not.toContain("fermé du");
    const ferme = await trajet("2027-01-12");
    expect(ferme.n).toBe(0);
    expect(ferme.html).toContain(SERA);
    expect((await tool("Papang Bancoul vers Papang Chaudron", undefined, le("2027-01-12"))).trajet_en_bus).toContain(EST);
  });

  it("says it on /bus, under the cable car alone, until the last day", () => {
    const data = { value: { gares: [], reseaux: ["Citalis", "Téléphérique Papang"].map((nom) => ({ nom, exploitant: "CINOR", lignes: 1 })), sources: [] }, fetchedAt: le("2027-01-04"), stale: false };
    const bus = (jour: string) => plain(busPage(O, data as unknown as Parameters<typeof busPage>[1], le(jour)));
    expect(bus("2027-01-04").split(`<br><span class="note">${SERA}<br>${NAVETTES}</span>`)).toHaveLength(2);
    expect(bus("2027-01-29")).toContain(EST);
    expect(bus("2027-01-30")).not.toContain("fermé du");
  });
});

describe("the cable car by its name", () => {
  const nom = (i: number) => transit.ROUTES[i][1];

  it("is its one line, with its closure: « Papang », « téléphérique Papang »", async () => {
    for (const ligne of ["Papang", "papang", "ligne Papang", "téléphérique Papang", "le téléphérique", "Téléphérique de Papang", "PAP1"]) {
      expect(linesNamed(ligne).map(nom), ligne).toEqual(["PAP1"]);
      const avant = await tool(undefined, ligne, le("2027-01-04"));
      expect(avant.resume, ligne).toContain("Ligne PAP1");
      expect(avant.resume, ligne).toContain(SERA);
      expect((await tool(undefined, ligne, le("2027-01-12"))).resume, ligne).toContain(EST);
    }
  });

  it("is its five stations in place of a stop, on the site's search too", async () => {
    for (const arret of ["Papang", "téléphérique Papang", "le téléphérique Papang", "téléphérique Papang, Saint-Denis"]) {
      expect(findStops(arret).groups.map((g) => g.reseau), arret).toEqual(Array(5).fill("papang"));
      expect(searchStops(arret), arret).toHaveLength(5);
    }
    const avant = await tool("téléphérique Papang", undefined, le("2027-01-04"));
    expect(avant.resume).toContain(SERA);
    expect(avant.departs.length).toBeGreaterThan(0);
    expect(new Set(avant.departs.map((d: { ligne: string }) => d.ligne))).toEqual(new Set(["PAP1"]));
    expect(await tool("téléphérique Papang", undefined, le("2027-01-12"))).toMatchObject({ departs: [], fermetures: [LIEN] });
    // One station, no longer said to lack the word « papang ».
    expect((await tool("téléphérique Papang Bancoul", undefined, le("2027-01-04"))).avertissement).toBeUndefined();
  });

  it("is the line at a stop it shares with the buses", async () => {
    const r = await tool("Bancoul, Saint-Denis", "Papang", le("2027-01-04"));
    expect(r.resume).toContain("Ligne PAP1");
    expect(r.resume).toContain("Elle s'arrête à Bancoul (Saint-Denis)");
    expect(r.resume).toContain(SERA);
    expect(r.ligne_introuvable).toBeUndefined();
    for (const station of ["Bois de Nèfles", "Moufia", "Campus", "Chaudron"]) {
      expect((await tool(`${station}, Saint-Denis`, "Papang", le("2027-01-04"))).resume.toLowerCase()).toContain(`elle s'arrête à ${station.toLowerCase()} (saint-denis).`);
    }
    expect((await tool("Bancoul, Saint-Denis", "Papang", le("2027-01-12"))).resume).toContain(EST);
  });

  it("leaves the other networks named alone, and the streets of its name, as they were", () => {
    for (const reseau of ["Citalis", "Car Jaune", "Estival", "Alternéo"]) {
      expect(linesNamed(reseau), reseau).toEqual([]);
      expect(searchStops(reseau), reseau).toEqual([]);
    }
    expect(linesNamed("S1 Car Jaune").map(nom)).toContain("S1");
    expect(findStops("Rue des Papangues").groups.map((g) => g.reseau)).not.toContain("papang");
  });
});
