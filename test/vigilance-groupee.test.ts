import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as mf from "../src/providers/vigilance.js";
import { parPhenomene, vigilanceMeteo } from "../src/tools/vigilance.js";
import { communePage } from "../src/web/commune.js";
import { pageOf } from "../src/web/places.js";
import { CSS } from "../src/web/style.js";
import { vigilancePage } from "../src/web/vigilance-page.js";
import { unzip } from "../src/zip.js";
import { meteoFrance } from "./contexte.js";

// The real flow of 22/10/2026, with what the bulletin of 23/12/2026 said: yellow heat on the whole island the next
// day, yellow rain and storms in the North and the East for the evening.
const zip = readFileSync(new URL("./fixtures/vigilance_om.zip", import.meta.url));
const NOW = new Date("2026-10-22T15:00:00Z");
const LAND = ["VIGI974-11", "VIGI974-12", "VIGI974-13", "VIGI974-14", "VIGI974-15"];

async function bulletin(): Promise<mf.Vigilance> {
  const buf = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  const f = await unzip(buf, (n) => n.endsWith("_FMEE_.txt") && n !== "CDPV87_FMEE_.txt");
  const v = mf.parse(JSON.parse(f.get("CDPV95_FMEE_.txt")!), JSON.parse(f.get("CDPV96_FMEE_.txt")!));
  for (const z of LAND)
    v.zones[z][6] = [
      { couleur: 1, debut: "2026-10-22T10:00:00Z", fin: "2026-10-23T03:00:00Z" },
      { couleur: 2, debut: "2026-10-23T03:00:00Z", fin: "2026-10-23T14:00:00Z" },
    ];
  for (const z of ["VIGI974-11", "VIGI974-12"])
    v.zones[z][12] = [
      { couleur: 2, debut: "2026-10-22T14:34:00Z", fin: "2026-10-22T18:00:00Z" },
      { couleur: 1, debut: "2026-10-22T18:00:00Z" },
    ];
  return v;
}

beforeAll(() => meteoFrance({ token: "test" }));
afterAll(() => meteoFrance({}));

describe("vigilance groupée : un titre par phénomène, ses zones et ses heures", () => {
  it("groupe les zones de même couleur et de mêmes heures, « toute l'île » pour les 5", async () => {
    const g = parPhenomene(await bulletin());
    expect(g.phenomenes).toEqual([
      { phenomene: "Fortes pluies / orages", couleur: "jaune", max: 2, lignes: [{ zones: "Nord et Est", couleur: "jaune", max: 2, heures: ["jaune le 22/10 de 18:34 à 22:00"] }] },
      { phenomene: "Fortes chaleurs", couleur: "jaune", max: 2, lignes: [{ zones: "toute l'île", couleur: "jaune", max: 2, heures: ["jaune le 23/10 de 07:00 à 18:00"] }] },
    ]);
    expect(g.sans_vigilance).toEqual(["Vents forts"]);
  });

  it("la page : le niveau, puis un titre par phénomène, les verts sur une ligne, puis le cyclone et le bulletin", async () => {
    const v = await bulletin();
    const page = vigilancePage("https://rundata.re", { value: v, fetchedAt: NOW, stale: false }, NOW);
    const order = [
      '<p class="big vh vab vg2">Vigilance jaune</p>',
      '<h2><span class="vg vg2">Vigilance jaune</span> Fortes pluies / orages</h2><ul><li><b>Nord et Est</b> : jaune le 22/10 de 18:34 à 22:00</li></ul>',
      "<h2><span class=\"vg vg2\">Vigilance jaune</span> Fortes chaleurs</h2><ul><li><b>Toute l&#39;île</b> : jaune le 23/10 de 07:00 à 18:00</li></ul>",
      '<p class="vstate">Vents forts : pas de vigilance.</p>',
      "alerte cyclonique · ",
      "Bulletin de Météo-France émis le",
    ];
    // Each one after the one before, in the page's band (the head's description says the cyclone too).
    const band = page.slice(page.indexOf('<div class="status vig">'));
    const at = order.map((x) => band.indexOf(x));
    expect(at.every((i) => i >= 0), JSON.stringify(at)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // Each zone's communes said once, in the list of zones, never under each phenomenon.
    expect(page.split("Saint-Denis, Sainte-Marie").length - 1).toBe(1);
  });

  it("l'outil dit la même chose, sans répéter les communes", async () => {
    const store = new MemoryStore();
    void store.put("vigilance", { value: await bulletin(), fetchedAt: NOW.getTime() });
    const b = JSON.parse((await vigilanceMeteo(new Cache(store, () => NOW.getTime()), undefined, NOW)).content[0].text);
    expect(b.niveau_global).toBe("jaune");
    expect(b.resume).toMatch(
      /^Vigilance jaune\. Fortes pluies \/ orages — Nord et Est : jaune le 22\/10 de 18:34 à 22:00\. Fortes chaleurs — toute l'île : jaune le 23\/10 de 07:00 à 18:00\. Vents forts : pas de vigilance\. Pas d'alerte cyclonique en cours\. Bulletin du /,
    );
    expect(b.phenomenes.map((p: { phenomene: string }) => p.phenomene)).toEqual(["Fortes pluies / orages", "Fortes chaleurs"]);
    expect(b.pas_de_vigilance).toEqual(["Vents forts"]);
    expect(JSON.stringify(b)).not.toContain("Saint-Denis");
  });
});

describe("vigilance groupée : la liste des zones et une zone verte", () => {
  // The same bulletin, its heat left out in the Sud: a zone where all is green.
  async function sudVert(): Promise<mf.Vigilance> {
    const v = await bulletin();
    v.zones["VIGI974-14"][6] = [{ couleur: 1, debut: "2026-10-22T10:00:00Z" }];
    return v;
  }

  it("chaque carte de zone a son nom et son état dans un même paragraphe, jamais trois cases de grille", async () => {
    const page = vigilancePage("https://rundata.re", { value: await sudVert(), fetchedAt: NOW, stale: false }, NOW);
    const cards = [...page.matchAll(/<li class="card tgt" id="[^"]+">([\s\S]*?)<\/li>/g)].map((m) => m[1]);
    expect(cards).toHaveLength(5);
    for (const c of cards) expect(c).toMatch(/^<p class="vz"><b>[^<]+<\/b> : [^<]+<\/p><p class="note">[^<]+<\/p>$/);
    // A .card is a grid: the zone's cards are blocks, their paragraphs one under the other.
    expect(CSS).toContain(".vzl .card{display:block");
    expect(cards).toContain('<p class="vz"><b>Sud</b> : pas de vigilance</p><p class="note">Saint-Pierre, Le Tampon, L&#39;Entre-Deux, Saint-Louis, Cilaos, L&#39;Étang-Salé, Les Avirons, Petite-Île</p>');
  });

  it("une zone verte se dit « pas de vigilance », sur la page et dans l'outil ; « vigilance verte » reste au niveau de l'île", async () => {
    const store = new MemoryStore();
    void store.put("vigilance", { value: await sudVert(), fetchedAt: NOW.getTime() });
    const cache = new Cache(store, () => NOW.getTime());
    const lieu = JSON.parse((await vigilanceMeteo(cache, "Saint-Pierre", NOW)).content[0].text);
    expect(lieu.resume).toContain("zone Sud (où se trouve Saint-Pierre) : pas de vigilance.");
    expect(JSON.stringify(lieu.resume)).not.toMatch(/: vert\b|vigilance verte/i);
    // All green: the island's level in Météo-France's word.
    const vert = await bulletin();
    for (const z of LAND) for (const id of [6, 12]) vert.zones[z][id] = [{ couleur: 1, debut: "2026-10-22T10:00:00Z" }];
    const page = vigilancePage("https://rundata.re", { value: vert, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toContain("Vigilance verte");
    expect(page).not.toMatch(/<b>(?:Nord|Est|Sud|Sud-Est|Ouest)<\/b> : vert/);
  });

  it("la tuile Vigilance d'une commune d'une zone verte dit « pas de vigilance », jamais « verte »", async () => {
    const page = communePage("https://rundata.re", pageOf("saint-pierre")!, { place: null, vigilance: { value: await sudVert(), fetchedAt: NOW, stale: false } }, NOW);
    // A commune's tiles have no category class: the one that leads to /vigilance.
    const tile = page.match(/<li class="tile">(?:(?!<\/li>).)*?href="\/vigilance">Vigilance<\/a>.*?<\/li>/s)![0];
    // The tile's line as served, with the soft hyphens the typography adds to a long word in a narrow tile.
    expect(tile).toContain('<p class="tv">Zone Sud : <span class="vg vg1">pas de <span class="mc">vi\u00adgi\u00adlance</span></span></p>');
    expect(tile.replace(/\u00ad/g, "")).not.toMatch(/\bverte?\b/);
  });
});

describe("vigilance groupée : les côtes en plusieurs lignes", () => {
  const COAST = Object.keys(mf.ZONES).filter((z) => z !== mf.ISLAND && !LAND.includes(z));
  const jaune = [{ couleur: 2, debut: "2026-10-22T14:00:00Z", fin: "2026-10-22T20:00:00Z" }];
  const orange = [{ couleur: 3, debut: "2026-10-22T16:00:00Z", fin: "2026-10-22T22:00:00Z" }];
  async function vagues(couleurs: (typeof jaune | undefined)[]): Promise<mf.Vigilance> {
    const v = await bulletin();
    COAST.forEach((z, i) => {
      v.zones[z] = { ...(v.zones[z] ?? {}) };
      if (couleurs[i]) v.zones[z][9] = couleurs[i]!;
      else delete v.zones[z][9];
    });
    return v;
  }
  const lignes = (v: mf.Vigilance) => parPhenomene(v).phenomenes.find((p) => p.phenomene === "Vagues-submersion")!.lignes;

  it("dit « le reste du littoral » pour la plus longue quand les 8 côtes y sont, à la place de sa couleur", async () => {
    expect(COAST).toHaveLength(8);
    // 3 coasts orange, the 5 others yellow.
    const v = await vagues(COAST.map((_, i) => (i < 3 ? orange : jaune)));
    const l = lignes(v);
    expect(l.map((x) => [x.zones, x.couleur])).toEqual([[expect.stringMatching(/^côte .+, côte .+ et côte .+$/), "orange"], ["le reste du littoral", "jaune"]]);
    const page = vigilancePage("https://rundata.re", { value: v, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toContain("<li><b>Le reste du littoral</b> : jaune du 22/10 18:00 au 23/10 00:00</li>");
    // The longest orange: the worst first, even « le reste » at the top, the coasts named right after.
    const w = lignes(await vagues(COAST.map((_, i) => (i < 3 ? jaune : orange))));
    expect(w.map((x) => [x.zones, x.couleur])).toEqual([["le reste du littoral", "orange"], [expect.stringMatching(/^côte /), "jaune"]]);
    // A single coast yellow, the 7 others orange: « le reste du littoral » orange first, then the coast named.
    const seule = await vagues(COAST.map((_, i) => (i === 7 ? jaune : orange)));
    expect(lignes(seule).map((x) => [x.zones, x.couleur])).toEqual([["le reste du littoral", "orange"], [expect.stringMatching(/^côte [^,]+$/), "jaune"]]);
    const page2 = vigilancePage("https://rundata.re", { value: seule, fetchedAt: NOW, stale: false }, NOW);
    expect(page2.indexOf("<li><b>Le reste du littoral</b> : orange")).toBeGreaterThan(0);
    expect(page2.indexOf("<li><b>Le reste du littoral</b> : orange")).toBeLessThan(page2.indexOf("<li><b>Côte "));
  });

  it("garde les noms quand une côte n'a rien, et « tout le littoral » pour les 8 sur une ligne", async () => {
    const l = lignes(await vagues(COAST.map((_, i) => (i < 5 ? jaune : undefined))));
    expect(l).toHaveLength(1);
    expect(l[0].zones).toMatch(/^(côte .+, ){4}|^côte .+ et côte /);
    expect(l[0].zones).not.toContain("reste");
    expect(lignes(await vagues(COAST.map(() => jaune))).map((x) => x.zones)).toEqual(["tout le littoral"]);
    // One coast alone on its line and the 7 others: never « le reste » for a single coast.
    const un = lignes(await vagues(COAST.map((_, i) => (i === 0 ? orange : jaune))));
    expect(un.map((x) => x.zones)).toEqual([expect.stringMatching(/^côte /), "le reste du littoral"]);
  });
});
