import { enLigne } from "../src/web/alertes-drapeau.js";
import { describe, expect, it } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { coupureSansCours, gardee, mince, MINCES_LE, NOMBRE, NOMBRE_MINCES } from "../src/web/sitemap-gardees.js";
import { lien } from "../src/tools/citer.js";
import { resolvePlace } from "../src/places/resolve.js";

const O = "https://rundata.re";
const get = (path: string) => new Request(`${O}${path}`, { headers: { accept: "text/html" } });
async function sitemap(store = new MemoryStore()): Promise<string[]> {
  const xml = await (await handle(get("/sitemap.xml"), new Cache(store))).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].slice(O.length) || "/");
}

// Pages left out of the sitemap by the validated list of 24/11/2026: a commune's day, its children's page, its elections, a
// stop of Saint-Pierre, a stop of the old sitemap, a place's weather.
const RETIREES = ["/aujourdhui/cilaos", "/enfants/les-avirons", "/communes/petite-ile/elections", "/bus/arret/saint-pierre/pierrefonds", "/bus/arret/les-avirons/gare-des-avirons", "/meteo/les-avirons"];

describe("the sitemap from 24/11/2026, the validated list of that day", () => {
  it("holds the 251 pages kept, but for those not served here, and nothing else", async () => {
    const urls = await sitemap();
    // 231 kept, less /feux with no FIRMS key here. 893 before. 230 from 24/11/2026: a deviation the ONF took off its
    // map, its page no longer a trail's state. 231 the same day: Le Tampon's water cuts, its notices read; 232: Saint-Joseph's; 237: the waste collection of the CIREST's five communes with calendars; 240 (26/11/2026): the CINOR's three; 244 the same day: the CASUD's four; 245 (27/11/2026): the alerts on the phone,
    // only once they are open; 251 (29/11/2026): the CIVIS's six.
    expect(NOMBRE).toBe(251);
    expect(urls).not.toContain("/sentiers/sentier-du-trou-de-fer-deviation-par-rf-fleurs-jaunes");
    // Less, from 08/12/2026, the 48 thin trails (below).
    expect(urls).toHaveLength(NOMBRE - 1 - (enLigne() ? 0 : 1) - NOMBRE_MINCES);
    expect(urls).not.toContain("/feux");
    expect(urls.filter((u) => !gardee(u))).toEqual([]);
    expect(new Set(urls).size).toBe(urls.length);
    // The home page, the head pages, the 24 communes, the water cuts whose page is indexable, and what people look for.
    for (const u of ["/", "/meteo", "/communes/les-avirons", "/coupures-eau/les-avirons", "/coupures-eau/petite-ile", "/meteo/maido", "/meteo/saint-gilles-les-bains", "/collecte/saint-paul", "/enfants/saint-leu", "/randonnees/mafate", "/sentiers/chemin-de-la-riviere-des-remparts", "/terrain", "/en"]) expect(urls, u).toContain(u);
    expect(urls.filter((u) => u.startsWith("/communes/"))).toHaveLength(24);
    // 23 since 24/11/2026: Saint-Joseph, its notices read; L'Entre-Deux alone left out. All of them without the copy of
    // the notices: an unknown is never « no cut » (below).
    expect(urls.filter((u) => u.startsWith("/coupures-eau/"))).toHaveLength(23);
    // No stop, no event's page, no elections, no past cyclone, no day of a commune.
    expect(urls.filter((u) => /^\/(bus|evenements|cyclones|aujourdhui)\/|\/elections$/.test(u))).toEqual([]);
    for (const u of RETIREES) expect(urls, u).not.toContain(u);
    expect(urls).not.toContain("/meteo/l-hermitage");
    expect(urls).not.toContain("/entreprises");
  });

  it("keeps the pages left out online, and out of noindex", async () => {
    for (const u of RETIREES) {
      expect(gardee(u), u).toBe(false);
      const r = await handle(get(u), new Cache(new MemoryStore()));
      expect(r.status, u).not.toBe(404);
      expect(r.headers.get("x-robots-tag") ?? "", u).not.toContain("noindex");
      // Not put in noindex for it; a stop's page is, here only, with no timetables to read.
      if (!u.startsWith("/bus/")) expect(await r.text(), u).not.toMatch(/<meta name="robots" content="[^"]*noindex/);
    }
  });

  it("sends a place that says what another says to the other for good, and the tools' link with it (places.ts PRINCIPAL)", async () => {
    const r = await handle(get("/meteo/l-hermitage?ref=x"), new Cache(new MemoryStore()));
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe("/meteo/saint-gilles-les-bains?ref=x");
    const other = await handle(get("/meteo/saint-gilles-les-bains"), new Cache(new MemoryStore()));
    expect(other.status).toBe(200);
    expect(await other.text()).not.toContain('content="noindex"');
    // The tools still know the place, and give the page the address leads to.
    expect(resolvePlace("L'Hermitage")).toBeTruthy();
    expect(lien("meteo_actuelle", { lieu: { trouve: "L'Hermitage", commune: "Saint-Paul" } })).toBe(`${O}/meteo/saint-gilles-les-bains?ref=mcp`);
  });
});

describe("the thin pages Google did not index, out of the sitemap from 08/12/2026 without noindex", () => {
  it("leaves out the 48 trails not indexed and never shown in 28 days, keeps those seen or indexed, and the pages online", async () => {
    const urls = await sitemap();
    expect(MINCES_LE).toBe("2026-12-08");
    expect(NOMBRE_MINCES).toBe(48);
    expect(urls.filter((u) => u.startsWith("/sentiers/"))).toHaveLength(97 - 48);
    // Not indexed, no impression: out. The only trail clicked in 28 days, indexed; one seen 1 to 3 times, not indexed: in.
    for (const u of ["/sentiers/sentier-mario", "/sentiers/sentier-tapage", "/sentiers/sentier-du-cratere-dolomieu"]) {
      expect(mince(u), u).toBe(true);
      expect(urls, u).not.toContain(u);
      const r = await handle(get(u), new Cache(new MemoryStore()));
      expect(r.status, u).toBe(200);
      expect(r.headers.get("x-robots-tag") ?? "", u).not.toContain("noindex");
      expect(await r.text(), u).not.toMatch(/<meta name="robots" content="[^"]*noindex/);
    }
    for (const u of ["/sentiers/sentier-de-la-cage-aux-lions", "/sentiers/sentier-berenice", "/sentiers/chemin-de-la-riviere-des-remparts"]) expect(urls, u).toContain(u);
    // The hikes, the communes and the head pages as before.
    expect(urls.filter((u) => u.startsWith("/randonnees/"))).toHaveLength(18);
  });

  it("leaves out a commune's water cuts page when the copy of the notices names no cut for it, but for those seen", async () => {
    // The copy of the notices: a cut in force at Saint-Paul, one over at Saint-Leu, water not to drink at Salazie.
    const store = new MemoryStore();
    const cut = (communes: string[], etat: string) => ({ communes, coupure: { etat } });
    await store.put("web:coupures", { value: { avis: [cut(["Saint-Paul"], "en cours"), cut(["Saint-Leu"], "terminée")], ne_pas_boire: ["Salazie"], communes_suivies: [] }, fetchedAt: Date.now() });
    const urls = (await sitemap(store)).filter((u) => u.startsWith("/coupures-eau/"));
    // Saint-Paul and Salazie by the copy; L'Entre-Deux (left out before, noindex) stays out; Le Tampon, seen in
    // Google's results, and Les Avirons, a head page of the search check, whatever the copy says.
    expect(urls.sort()).toEqual(["/coupures-eau/le-tampon", "/coupures-eau/les-avirons", "/coupures-eau/saint-paul", "/coupures-eau/salazie"]);
    expect(coupureSansCours("/coupures-eau/saint-leu", new Set(["saint-paul"]))).toBe(true);
    expect(coupureSansCours("/coupures-eau/saint-leu", undefined)).toBe(false);
    expect(coupureSansCours("/coupures-eau/entre-deux", new Set())).toBe(false);
    expect(coupureSansCours("/communes/saint-leu", new Set())).toBe(false);
  });
});
