import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { buildRandonnees, type RandonneesAnswer, type TrailItem } from "../src/web/data.js";
import { COMMUNES, communePage } from "../src/web/commune.js";
import { communeHikes, communeTrails, SENTIERS_TUILE } from "../src/web/liens.js";
import { pageOf } from "../src/web/places.js";
import { gardee } from "../src/web/sitemap-gardees.js";

// The trails of the sitemap had one page in one click from the home page that led to them, /randonnees and its whole
// list: the commune's hiking tile now names a few of its own, those people look for, the closed first. A second way in,
// useful to who lives there, and no block of links: three at most, with their state of the day.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/onf/${f}`, import.meta.url), "utf8");
const O = "https://rundata.re";
const NOW = new Date("2026-10-24T04:00:00Z");
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());
const rows = (html: string) => [...html.matchAll(/<li><span><a href="\/sentiers\/([^"]+)">([^<]*)<\/a> <small>([^<]*)<\/small><\/span> <span class="(q-[a-z]+)">([^<]*)<\/span><\/li>/g)];

describe("the commune's hiking tile", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async (url: string) => {
      const file = url.includes("/5/query") ? "sentiers.json" : url.includes("/4/query") ? "routes.json" : "couche.json";
      return new Response(fixture(file), { headers: { "content-type": "application/json" } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("names up to three of the commune's trails, those of the sitemap before the others, the closed first then alphabetically, with the state of the same copy", async () => {
    const hikes = { value: await buildRandonnees(cache(), NOW), fetchedAt: NOW, stale: false };
    const all = hikes.value.secteurs.flatMap((z) => z.sentiers);
    let named = 0;
    let withClosed = 0;
    for (const c of COMMUNES) {
      const tile = communeHikes(c, hikes, NOW);
      const mine = all.filter((t) => t.communes.includes(c.nom) && t.etat !== "inconnu");
      const kept = mine.filter((t) => t.slug);
      const listed = kept.filter((t) => gardee(`/sentiers/${t.slug}`));
      if (!kept.length) {
        expect(tile?.more, c.nom).toBeUndefined();
        continue;
      }
      const list = rows(tile!.more!);
      expect(list.length, c.nom).toBe(Math.min(SENTIERS_TUILE, kept.length));
      named += list.length;
      const states = list.map((m) => m[5]);
      // The closed first: no open one before a closed one.
      expect(states.join(","), c.nom).toMatch(/^((en\u00a0partie )?fermé,)*((en\u00a0partie )?fermé|ouvert)?(,ouvert)*$/);
      // One closed at least where the commune has one: the tile says how many are.
      if (kept.some((t) => t.etat === "fermé")) {
        withClosed++;
        expect(states[0], c.nom).toMatch(/fermé$/);
      }
      // One off the sitemap only where those of the sitemap do not fill the tile, or for its closed trail.
      expect(list.filter((m) => gardee(`/sentiers/${m[1]}`)).length, c.nom).toBeGreaterThanOrEqual(Math.min(SENTIERS_TUILE - 1, listed.length));
      for (const [, slug, nom, small, cls, state] of list) {
        // Running through the commune, as the tile counts « sur N dans la commune ».
        const t = mine.find((x) => x.slug === slug)!;
        expect(t, `${c.nom} ${slug}`).toBeDefined();
        expect(nom.replaceAll("&#39;", "'")).toBe(t.nom);
        // Its state the copy's, as /randonnees and the trail's page say it: never « ouvert » made up.
        expect(state).toBe(t.etat === "fermé" ? (t.partiel ? "en\u00a0partie fermé" : "fermé") : "ouvert");
        expect(cls).toBe(t.etat === "fermé" ? "q-mauvaise" : "q-bonne");
        expect(small).toMatch(/^\d+(,\d)? km( · \+\d[\d ]* m)?$/);
      }
      // The state's date is the tile's: « d'après la carte de l'ONF du … ».
      expect(tile!.live!.detail, c.nom).toContain("d'après la carte de l'ONF");
    }
    // The fixture's map names trails of the list in most communes, closed ones in some.
    expect(named).toBeGreaterThan(30);
    expect(withClosed).toBeGreaterThan(3);
  });

  it("orders by the state then alphabetically, a trail off the list only to fill the tile, and leaves out one with no page or with no state", () => {
    const t = (slug: string | undefined, etat: string, partiel?: boolean) => ({ k: slug ?? "x", nom: slug ?? "Sans page", slug, commune: "Cilaos", communes: ["Cilaos"], km: 2, etat, ...(partiel ? { partiel } : {}), boucle: false, randonnees: [] }) as TrailItem;
    const picked = communeTrails([
      t("tour-du-rond", "ouvert"),
      t("sentier-des-branles", "ouvert"),
      t("pas-un-sentier-de-la-liste", "fermé"),
      t(undefined, "fermé"),
      t("cilaos-bras-sec-par-bras-de-benjoin", "fermé", true),
      t("sentier-tapage", "fermé"),
      // Of the list, but with no state (out of the ONF's hands): never named, never said open.
      t("chemin-de-la-riviere-des-remparts", "inconnu"),
    ]);
    expect(picked.map((x) => x.slug)).toEqual(["cilaos-bras-sec-par-bras-de-benjoin", "sentier-des-branles", "tour-du-rond"]);
    // Two of the list: a third, off it, closed, comes first.
    expect(communeTrails([t("tour-du-rond", "ouvert"), t("sentier-des-branles", "ouvert"), t("sentier-tapage", "fermé")]).map((x) => x.slug)).toEqual(["sentier-tapage", "sentier-des-branles", "tour-du-rond"]);
    // Three of the list, all open, and one off it closed, as at La Possession: the closed one takes a place.
    expect(communeTrails([t("tour-du-rond", "ouvert"), t("sentier-des-branles", "ouvert"), t("sentier-berenice", "ouvert"), t("sentier-tapage", "fermé"), t("sentier-mario", "fermé")]).map((x) => x.slug)).toEqual(["sentier-mario", "sentier-berenice", "sentier-des-branles"]);
  });

  it("keeps its text of today without a copy of the trails, or with none that has a page in the commune: no empty list", () => {
    expect(communeHikes(pageOf("cilaos")!, null)).toEqual({ nom: "Randonnée à Cilaos", href: "/randonnees/cilaos" });
    const one = { k: "s1", nom: "Sentier A", commune: "Cilaos", communes: ["Cilaos"], km: 3, etat: "ouvert", boucle: false, randonnees: [] };
    const hikes = { value: { randonnees: [], secteurs: [{ secteur: "Cilaos", communes: ["Cilaos"], sentiers: [one] }], lignes: [], fermes: 0, suivis: 1, sources: [] } as unknown as RandonneesAnswer, fetchedAt: NOW, stale: false };
    const tile = communeHikes(pageOf("cilaos")!, hikes, NOW)!;
    expect(tile.more).toBeUndefined();
    expect(tile.live!.valeur).toBe("1 sentier ouvert");
  });

  it("gives a trail without a known length its name and its state only, never « 0 km »", () => {
    const gol = { k: "s1", nom: "Route Forestière du Gol (RF61)", slug: "route-forestiere-du-gol-rf61", commune: "L'Étang-Salé", communes: ["L'Étang-Salé"], km: 0, etat: "fermé", boucle: false, randonnees: [] };
    const hikes = { value: { randonnees: [], secteurs: [{ secteur: "Littoral", communes: ["L'Étang-Salé"], sentiers: [gol] }], lignes: [], fermes: 1, suivis: 1, sources: [] } as unknown as RandonneesAnswer, fetchedAt: NOW, stale: false };
    const more = communeHikes(pageOf("l-etang-sale")!, hikes, NOW)!.more!;
    expect(more).toContain("Route Forestière du Gol (RF61)</a>");
    expect(more).toContain('<span class="q-mauvaise">fermé</span>');
    expect(more).not.toMatch(/\bkm\b|<small><\/small>/);
  });

  it("shows the list in the tile on the commune's page, the tile on a whole row", async () => {
    const hikes = { value: await buildRandonnees(cache(), NOW), fetchedAt: NOW, stale: false };
    const p = pageOf("cilaos")!;
    const html = communePage(O, p, { place: null, randonnees: hikes } as never, NOW);
    // The tile, from its opening to the next one's: its list holds <li>s of its own.
    const at = html.lastIndexOf('<li class="tile', html.indexOf(">Randonnée à Cilaos<"));
    const end = html.indexOf('<li class="tile', at + 1);
    const whole = html.slice(at, end);
    const tile = [whole, whole.slice(0, whole.indexOf(">")), whole] as const;
    const mine = hikes.value.secteurs.flatMap((z) => z.sentiers).filter((t) => t.communes.includes("Cilaos") && t.etat !== "inconnu");
    expect(rows(tile[2]).map((m) => m[1])).toEqual(communeTrails(mine).map((t) => t.slug));
    expect(rows(tile[2]).length).toBeGreaterThan(0);
    expect(tile[1]).toMatch(/--s2:2/);
  });
});
