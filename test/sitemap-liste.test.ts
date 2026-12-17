import { enLigne } from "../src/web/alertes-drapeau.js";
import { describe, expect, it } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { gardee, NOMBRE } from "../src/web/sitemap-gardees.js";
import { lien } from "../src/tools/citer.js";
import { COMMUNES } from "../src/web/commune.js";
import { avisLus } from "../src/web/coupures.js";
import { resolvePlace } from "../src/places/resolve.js";

const O = "https://rundata.re";
const get = (path: string) => new Request(`${O}${path}`, { headers: { accept: "text/html" } });
async function sitemap(store = new MemoryStore()): Promise<string[]> {
  const xml = await (await handle(get("/sitemap.xml"), new Cache(store))).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].slice(O.length) || "/");
}

const NOINDEX = '<meta name="robots" content="noindex, follow">';

// Pages off the list: a commune's day, its children's page, its elections, a stop, a place's weather, a weather station,
// a past cyclone, trails and a hike, the sea's history, and the water cuts of a commune whose distributor is not read.
const HORS_LISTE = [
  "/aujourdhui/cilaos", "/enfants/les-avirons", "/communes/petite-ile/elections", "/meteo/les-avirons", "/meteo/station/97418110",
  "/cyclones/dina-2002", "/sentiers/sentier-mario", "/sentiers/sentier-tapage", "/sentiers/sentier-du-cratere-dolomieu",
  "/randonnees/boucle-des-margosiers", "/coupures-eau/entre-deux",
];

describe("the list of the pages the search engines may index", () => {
  it("is the sitemap, but for the pages not open here, and nothing else", async () => {
    const urls = await sitemap();
    // 56 head pages and 3 more (the companies' space, the week-end's and the concerts' events), 24 communes, 23 water
    // cuts, 23 collections, 3 children's, 7 weather, 19 hikes, 50 trails.
    expect(NOMBRE).toBe(208);
    // Less /feux with no FIRMS key here, /entreprises not announced, and the alerts while they are closed.
    expect(urls).toHaveLength(NOMBRE - 2 - (enLigne() ? 0 : 1));
    for (const u of ["/feux", "/entreprises"]) expect(urls, u).not.toContain(u);
    expect(urls.filter((u) => !gardee(u))).toEqual([]);
    expect(new Set(urls).size).toBe(urls.length);
    for (const u of ["/", "/meteo", "/communes/les-avirons", "/meteo/maido", "/collecte/saint-paul", "/enfants/saint-leu", "/randonnees/mafate", "/sentiers/chemin-de-la-riviere-des-remparts", "/terrain", "/en", "/evenements/concerts", "/evenements/ce-week-end"]) expect(urls, u).toContain(u);
    expect(urls.filter((u) => u.startsWith("/communes/"))).toHaveLength(24);
    for (const u of HORS_LISTE) expect(urls, u).not.toContain(u);
  });

  it("puts every page off the list in noindex, still online, its links kept, and none of the list", async () => {
    for (const u of HORS_LISTE) {
      const r = await handle(get(u), new Cache(new MemoryStore()));
      expect(r.status, u).toBe(200);
      expect(await r.text(), u).toContain(NOINDEX);
      // « follow »: nothing in the header says otherwise.
      expect(r.headers.get("x-robots-tag") ?? "", u).not.toContain("nofollow");
    }
    for (const u of ["/", "/a-propos", "/communes/cilaos", "/coupures-eau/cilaos", "/sentiers/sentier-berenice", "/meteo/maido", "/evenements/concerts"]) {
      const r = await handle(get(u), new Cache(new MemoryStore()));
      expect(r.status, u).toBe(200);
      expect(await r.text(), u).not.toContain('<meta name="robots"');
    }
  });

  it("keeps a commune's water cuts page in one state, by its distributor and never by the day's cuts", async () => {
    for (const p of COMMUNES) expect(gardee(`/coupures-eau/${p.slug}`), p.slug).toBe(avisLus(p.nom));
    // A cut in force at Saint-Paul, one over at Saint-Leu, water not to drink at Salazie: the same pages as without.
    const store = new MemoryStore();
    const cut = (communes: string[], etat: string) => ({ communes, coupure: { etat } });
    await store.put("web:coupures", { value: { avis: [cut(["Saint-Paul"], "en cours"), cut(["Saint-Leu"], "terminée")], ne_pas_boire: ["Salazie"], communes_suivies: [] }, fetchedAt: Date.now() });
    expect(await sitemap(store)).toEqual(await sitemap());
  });

  it("sends a place that says what another says to the other for good, and the tools' link with it (places.ts PRINCIPAL)", async () => {
    const r = await handle(get("/meteo/l-hermitage?ref=x"), new Cache(new MemoryStore()));
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe("/meteo/saint-gilles-les-bains?ref=x");
    const other = await handle(get("/meteo/saint-gilles-les-bains"), new Cache(new MemoryStore()));
    expect(other.status).toBe(200);
    expect(await other.text()).not.toContain('content="noindex');
    // The tools still know the place, and give the page the address leads to.
    expect(resolvePlace("L'Hermitage")).toBeTruthy();
    expect(lien("meteo_actuelle", { lieu: { trouve: "L'Hermitage", commune: "Saint-Paul" } })).toBe(`${O}/meteo/saint-gilles-les-bains?ref=mcp`);
  });
});
