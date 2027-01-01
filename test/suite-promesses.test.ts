import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { parse } from "../src/providers/atmo.js";
import { actualites } from "../src/tools/actualites.js";
import { qualiteAir } from "../src/tools/air.js";
import { crues } from "../src/tools/crues.js";
import { cyclones } from "../src/tools/cyclones.js";
import { sentiersRandonnee } from "../src/tools/sentiers.js";
import { meteoFrance } from "./contexte.js";

// What the next five tools by use promise the person when a source is silent or a place is outside the cases already
// tested: a source that does not answer is said as such, with where to look, never read as « nothing happens »; a place
// unknown is said unknown. The recordings already in test/fixtures.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = (now: Date, store = new MemoryStore()) => new Cache(store, () => now.getTime());

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("actualites: the media silent", () => {
  it("says the media do not answer, for the island and for a commune, never « nothing reported »", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const now = new Date("2026-10-24T08:05:00Z");
    for (const lieu of [undefined, "Saint-Pierre"]) {
      const r = await actualites(cache(now), lieu, undefined, undefined, now);
      expect(r.isError, String(lieu)).toBe(true);
      expect(body(r)).toEqual({ erreur: "Les médias ne répondent pas pour le moment.", consulter: "https://www.clicanoo.re/" });
    }
  });
});

describe("cyclones: the prefecture's cyclone section not read", () => {
  // Météo-France's vigilance with the island in orange cyclone alert; the prefecture's section, last read at 09:30.
  const now = new Date("2026-10-24T06:00:00Z");
  async function answer(illisible: boolean) {
    meteoFrance({ token: "test" });
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("geteventlist") ? new Response(fixture(`cyclones/${url.includes("pagenumber=2") ? "liste_page2.json" : "liste_page1.json"}`)) : new Response("", { status: 503 }));
    const store = new MemoryStore();
    await store.put("vigilance", { value: { emise: "2026-10-24T05:00:00Z", zones: { VIGI974: { 10: [{ couleur: 3, debut: "2026-10-23T12:00:00Z" }] } }, suivi: [] }, fetchedAt: now.getTime() });
    await store.put("prefecture:communiques:rubrique", { value: { communiques: [], rubrique_non_lue: true, ...(illisible && { rubrique_illisible: true }), lu_le: "2026-10-24T05:30:00Z" }, fetchedAt: now.getTime() });
    return body(await cyclones(cache(now, store), undefined, now));
  }
  afterEach(() => meteoFrance({}));

  it("says right after the alert that a decision of the prefecture may be missing, with the hour of its last read", async () => {
    const silent = "La rubrique cyclone du site de la préfecture n'a pas répondu à la dernière lecture de rundata.re (le 24/10 à 09:30) : une décision publiée depuis peut manquer ici.";
    const b = await answer(false);
    expect(b.resume.startsWith(`ALERTE CYCLONIQUE orange, « je me prépare » : danger dans les 24 heures. ${silent} `)).toBe(true);
    expect(b.injoignable).toBe(silent);
  });

  it("tells a section that answers but cannot be read from one that does not answer", async () => {
    const b = await answer(true);
    expect(b.injoignable).toBe("La rubrique cyclone du site de la préfecture répond, mais rundata.re n'a pas pu la lire à sa dernière lecture (le 24/10 à 09:30) : une décision publiée depuis peut manquer ici.");
    expect(b.resume).toContain(b.injoignable);
  });
});

describe("crues_rivieres: Vigicrues silent", () => {
  const now = new Date("2026-10-23T23:52:00Z");
  it("says Vigicrues does not answer, with its site, for the island, a commune and a river, never a level", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    for (const lieu of [undefined, "Saint-Paul", "rivière des Galets"]) {
      const r = await crues(cache(now), lieu, now);
      expect(r.isError, String(lieu)).toBe(true);
      const b = body(r);
      expect(b.erreur).toBe("Vigicrues Réunion ne répond pas pour le moment.");
      expect(b.consulter).toBe("https://www.vigicrues-reunion.re");
      expect(b.resume).toBeUndefined();
    }
  });
});

describe("sentiers_randonnee: a commune outside the cirques", () => {
  const now = new Date("2026-10-24T04:00:00Z");
  beforeEach(() =>
    vi.stubGlobal("fetch", async (url: string) =>
      new Response(fixture(`onf/${url.includes("/5/query") ? "sentiers.json" : url.includes("/4/query") ? "routes.json" : "couche.json"}`), { headers: { "content-type": "application/json" } })));

  it("counts the commune's own trails, closed first, and those the ONF does not manage as of unknown state", async () => {
    const b = body(await sentiersRandonnee(cache(now), "Sainte-Rose", now));
    expect(b.resume).toContain("À Sainte-Rose : 8 sentiers fermés, 18 ouverts, 3 hors gestion ONF (état non connu).");
    expect(b.autour.sentiers_fermes).toHaveLength(8);
    expect(b.autour.sentiers_ouverts_en_tout).toBe(18);
    expect(b.autour.hors_gestion_onf).toHaveLength(3);
  });

  it("warns first of a hike of the commune that goes through a closed trail", async () => {
    const b = body(await sentiersRandonnee(cache(now), "Sainte-Rose", now));
    expect(b.resume.startsWith("ATTENTION : Sentier Littoral Est emprunte 1 sentier fermé : Sentier Anse des Cascades la Source. Un sentier fermé est interdit : ne pas s'y engager, prendre une variante ouverte ou renoncer.")).toBe(true);
    expect(b.avertissement).toBeDefined();
  });

  it("says a commune with no closed trail as such, « au Tampon », never a closure it does not know", async () => {
    const b = body(await sentiersRandonnee(cache(now), "Le Tampon", now));
    expect(b.resume.startsWith("Au Tampon : 0 sentier fermé, 14 ouverts (dont 3 en partie, le reste sans état connu), 4 hors gestion ONF (état non connu).")).toBe(true);
    expect(b.autour.sentiers_fermes).toEqual([]);
    expect(b.avertissement).toBeUndefined();
  });
});

describe("qualite_air: a place unknown, Atmo silent", () => {
  const now = new Date("2026-10-23T05:00:00Z");

  it("says a place it does not know as unknown, never the index of another commune", async () => {
    const store = new MemoryStore();
    await store.put("atmo:974", { value: parse(JSON.parse(fixture("atmo_974.json").toString())), fetchedAt: now.getTime() });
    const r = await qualiteAir(cache(now, store), "Zorglubville", now);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe("Lieu introuvable à La Réunion : « Zorglubville ».");
    expect(body(r).resume).toBeUndefined();
  });

  it("says Atmo's index does not answer for a commune, with Atmo Réunion's site", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const r = await qualiteAir(cache(now), "Saint-Denis", now);
    expect(r.isError).toBe(true);
    expect(body(r)).toEqual({ erreur: "L'indice de qualité de l'air ne répond pas pour le moment.", consulter: "https://atmo-reunion.net" });
  });
});
