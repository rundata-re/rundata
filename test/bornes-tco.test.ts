import { describe, expect, it, vi } from "vitest";
import { Cache } from "../src/cache.js";
import { resolvePlace } from "../src/places/resolve.js";
import { annuaireTool } from "../src/tools/annuaire.js";
import * as bornes from "../src/vie/bornes-tco.js";
import { runInNewContext } from "node:vm";
import { anchorOf, decheteriesPage, POINTS_SCRIPT, pointsFile, pointsOf, pointsPath, type Quartier } from "../src/web/decheteries.js";

const NOW = new Date("2026-12-22T10:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// No live state read: the points are bundled, the skips' state is not what is tested here.
vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));

describe("the TCO's points of voluntary drop-off", () => {
  it("are the dataset's 647 points in the five communes of the West, each in the West, with its number of bins", () => {
    expect(bornes.POINTS).toHaveLength(647);
    expect(new Set(bornes.POINTS.map((p) => p.id)).size).toBe(647);
    expect(bornes.COMMUNES.toSorted()).toEqual(["La Possession", "Le Port", "Les Trois-Bassins", "Saint-Leu", "Saint-Paul"]);
    for (const p of bornes.POINTS) {
      expect(p.bornes).toBeGreaterThanOrEqual(1);
      expect(p.lon > 55.2 && p.lon < 55.5 && p.lat > -21.3 && p.lat < -20.85, p.id).toBe(true);
    }
    expect(bornes.UPDATED).toBe("2026-11-30");
  });

  it("are given by the tool nearest first, with their distance, the TCO's landmark as written and the sentence on the kind", async () => {
    const r = body(await annuaireTool(new Cache(), "où jeter mes bouteilles en verre", "Saint-Gilles-les-Bains", NOW));
    expect(r.bornes_apport).toHaveLength(5);
    const d = r.bornes_apport.map((p: { distance_km: number }) => p.distance_km);
    expect(d).toEqual(d.toSorted((x: number, y: number) => x - y));
    const at = resolvePlace("Saint-Gilles-les-Bains")!.lieu;
    const near = bornes.nearest(at.lon, at.lat, 5);
    expect(r.bornes_apport.map((p: { lat: number }) => p.lat)).toEqual(near.map((p) => p.lat));
    expect(r.resume).toContain(bornes.KIND_UNKNOWN);
    expect(r.resume).toMatch(/^Bornes d'apport volontaire les plus proches de Saint-Gilles-les-Bains, d'après le TCO \(data\.tco\.re, fiche du 30\/11\/2026\)\u00a0: /);
    expect(r.avertissements).toContain(bornes.KIND_UNKNOWN);
    expect(r.sources.map((s: { id?: string; nom?: string }) => JSON.stringify(s)).join(" ")).toContain("Bornes d'apport volontaire du Territoire de l'Ouest");
    // Never a kind of waste per point: the TCO does not say it.
    for (const p of r.bornes_apport) expect(Object.keys(p).toSorted()).toEqual(["bornes", "commune", "distance_km", "lat", "lon", "quartier", "repere_du_tco", "rue"].filter((k) => k in p).toSorted());
    expect(JSON.stringify(r.bornes_apport)).not.toMatch(/"(?:type|dechet|flux)"/);
  });

  it("are given for a word alone, as the tool's description says (quoi = « verre », « textile »)", async () => {
    for (const quoi of ["verre", "textile", "vêtements", "emballages"]) {
      const r = body(await annuaireTool(new Cache(), quoi, "Saint-Paul", NOW));
      expect(r.bornes_apport, quoi).toHaveLength(5);
      expect(r.resume, quoi).toContain(bornes.KIND_UNKNOWN);
    }
  });

  it("are not given for a déchèterie's question, nor outside the West", async () => {
    expect(body(await annuaireTool(new Cache(), "encombrants", "Saint-Paul", NOW)).bornes_apport).toBeUndefined();
    expect(body(await annuaireTool(new Cache(), "où jeter mon verre", "Saint-Denis", NOW)).bornes_apport).toBeUndefined();
  });

  it("are on /decheteries under each commune's one title, asked when opened, with the same count, sentence and landmarks as the tool", async () => {
    const page = decheteriesPage("https://rundata.re", null, NOW);
    expect(page).toContain('<section id="bornes"');
    expect(page).toContain(`647 points d&#39;apport, d&#39;après le TCO (data.tco.re, fiche du 30/11/2026). ${bornes.KIND_UNKNOWN}`);
    let total = 0;
    for (const c of bornes.COMMUNES) {
      const slug = anchorOf(c);
      const n = bornes.POINTS.filter((p) => p.commune === c).length;
      // In the commune's own block (after its title, before the block ends), no title of its own; linked from #bornes.
      const block = page.slice(page.indexOf(`<section id="${slug}"`), page.indexOf("</section>\n", page.indexOf(`<section id="bornes-${slug}"`) + 1));
      expect(block).toContain(`<section id="bornes-${slug}" class="pts-c"><details class="sous-pli" data-points="${pointsPath(c)}"><summary><b>Bornes d'apport volontaire</b> <small>· ${n}\u00a0points d'apport</small></summary>`);
      expect(page).toContain(`<li><a href="#bornes-${slug}">${c}</a> · ${n}\u00a0points d'apport</li>`);
      // Its file, at its hashed address, kept a year; an old address a few minutes; never indexed.
      const r = pointsFile(pointsPath(c))!;
      expect(r.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(r.headers.get("x-robots-tag")).toBe("noindex");
      const l = (await r.json()) as Quartier[];
      expect(l.map((q) => q.q).length).toBe(new Set(bornes.POINTS.filter((p) => p.commune === c).map((p) => p.quartier ?? "")).size);
      total += l.reduce((k, q) => k + q.l.length, 0);
      expect(pointsFile(`/decheteries/points-${slug}-ancien.json`)!.headers.get("cache-control")).toBe("public, max-age=300");
    }
    expect(total).toBe(647);
    expect(pointsFile("/decheteries/points-saint-denis-1.json")).toBeNull();
    expect(pointsFile("/decheteries")).toBeNull();
    // The tool's landmarks, word for word, in the file of their commune.
    const r = body(await annuaireTool(new Cache(), "conteneur à verre", "Le Port", NOW));
    const port = JSON.stringify(pointsOf("Le Port"));
    for (const p of r.bornes_apport.filter((p: { commune: string; repere_du_tco?: string }) => p.commune === "Le Port" && p.repere_du_tco)) {
      expect(port).toContain(JSON.stringify(`repère du TCO\u00a0: «\u00a0${p.repere_du_tco}\u00a0»`).slice(1, -1));
    }
    // No longer in the page: it made most of its weight.
    expect(page).not.toContain("repère du TCO");
    expect(page.indexOf('<section id="bornes"')).toBeLessThan(page.indexOf('id="h-ailleurs"'));
    expect(page).toContain(POINTS_SCRIPT);
  });

  it("are written by the page's script as text, each district folded; a failure said, and asked again", async () => {
    // A small DOM: enough for the script (createElement, textContent, append, replaceChildren, details and their toggle).
    class El {
      tag: string; className = ""; children: (El | string)[] = []; dataset: Record<string, string> = {}; open = false; parentElement: El | null = null; on: Record<string, () => void> = {};
      constructor(tag: string) { this.tag = tag; }
      set textContent(t: string) { this.children = [t]; }
      get textContent(): string { return this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join(""); }
      append(...c: (El | string)[]) { for (const x of c) { if (typeof x !== "string") x.parentElement = this; this.children.push(x); } }
      replaceChildren(...c: (El | string)[]) { this.children = []; this.append(...c); }
      querySelector(q: string): El | null { return q === ".pts" ? box : q === ":scope>details[data-points]" ? (this === section ? fold : null) : null; }
      closest(q: string): El | null { return q === "details" ? outer : null; }
      addEventListener(e: string, f: () => void) { this.on[e] = f; }
    }
    const outer = new El("details"), section = new El("section"), fold = new El("details"), box = new El("div");
    fold.dataset.points = pointsPath("Le Port");
    fold.append(box);
    section.append(fold);
    outer.append(section);
    let reponse: () => Response = () => pointsFile(pointsPath("Le Port"))!;
    const asked: string[] = [];
    const ctx = {
      document: { createElement: (t: string) => new El(t), querySelectorAll: () => [fold], getElementById: (id: string) => (id === "bornes-le-port" ? section : null) },
      location: { hash: "" },
      addEventListener: () => {},
      fetch: async (u: string) => { asked.push(u); return reponse(); },
    };
    runInNewContext(POINTS_SCRIPT, ctx);
    const settle = () => new Promise((r) => setTimeout(r, 0));
    // Closed: nothing asked. Opened: the file asked once, its districts written.
    expect(asked).toEqual([]);
    fold.open = true;
    fold.on.toggle();
    fold.on.toggle();
    await settle();
    expect(asked).toEqual([pointsPath("Le Port")]);
    const l = pointsOf("Le Port");
    expect(box.children).toHaveLength(l.length);
    const d0 = box.children[0] as El;
    expect(d0.tag).toBe("details");
    expect(d0.className).toBe("sous-pli");
    const [sum, ul] = d0.children as El[];
    expect(sum.textContent).toBe(`${l[0].q} ${l[0].n}`);
    expect(ul.children.map((li) => (li as El).textContent)).toEqual(l[0].l.map((p) => p.t + (p.r ?? "")));
    // A landmark is text, in its own span.
    const avec = l.flatMap((q) => q.l).findIndex((p) => p.r);
    expect(avec).toBeGreaterThan(-1);
    // A failure: said in the fold, and asked again on the next opening.
    const fold2 = new El("details"), box2 = new El("div");
    fold2.dataset.points = pointsPath("Saint-Leu");
    fold2.querySelector = (q: string) => (q === ".pts" ? box2 : null);
    ctx.document.querySelectorAll = () => [fold2];
    reponse = () => new Response("", { status: 503 });
    runInNewContext(POINTS_SCRIPT, ctx);
    fold2.open = true;
    fold2.on.toggle();
    await settle();
    expect(box2.textContent).toBe("La liste n'a pas pu être chargée\u00a0: réessayez.");
    reponse = () => pointsFile(pointsPath("Saint-Leu"))!;
    fold2.on.toggle();
    await settle();
    expect(box2.children).toHaveLength(pointsOf("Saint-Leu").length);
    // A link to #bornes-le-port opens the fold and its commune.
    fold.open = false;
    ctx.location.hash = "#bornes-le-port";
    ctx.document.querySelectorAll = () => [];
    runInNewContext(POINTS_SCRIPT, ctx);
    expect(fold.open).toBe(true);
    expect(outer.open).toBe(true);
  });
});
