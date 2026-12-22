import { describe, expect, it, vi } from "vitest";
import { Cache } from "../src/cache.js";
import { resolvePlace } from "../src/places/resolve.js";
import { annuaireTool } from "../src/tools/annuaire.js";
import * as bornes from "../src/vie/bornes-tco.js";
import { decheteriesPage } from "../src/web/decheteries.js";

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

  it("are on /decheteries with the same count, the same sentence and the same landmarks as the tool", async () => {
    const page = decheteriesPage("https://rundata.re", null, NOW);
    expect(page).toContain('<section id="bornes"');
    expect(page).toContain(`647 points d&#39;apport, d&#39;après le TCO (data.tco.re, fiche du 30/11/2026). ${bornes.KIND_UNKNOWN}`);
    for (const c of ["la-possession", "le-port", "les-trois-bassins", "saint-leu", "saint-paul"]) expect(page).toContain(`<section id="bornes-${c}"`);
    const r = body(await annuaireTool(new Cache(), "conteneur à verre", "Le Port", NOW));
    for (const p of r.bornes_apport.filter((p: { repere_du_tco?: string }) => p.repere_du_tco && !/['&<>"]/.test(p.repere_du_tco))) {
      expect(page).toContain(`«\u00a0${p.repere_du_tco}\u00a0»`);
    }
    expect((page.match(/<li>/g) ?? []).length).toBeGreaterThanOrEqual(647);
    // After the other communes, before the link to the collection days; each district folded, the landmark on its own line.
    expect(page.indexOf('id="h-ailleurs"')).toBeLessThan(page.indexOf('<section id="bornes"'));
    expect(page.indexOf('<section id="bornes"')).toBeLessThan(page.indexOf("Les jours de collecte de votre rue"));
    const districts = new Set(bornes.POINTS.map((p) => `${p.commune}|${p.quartier ?? ""}`)).size;
    expect((page.match(/<details class="sous-pli"><summary><h3>[^<]+<\/h3> <small>· \d+\u00a0points?<\/small><\/summary>/g) ?? []).length).toBe(districts);
    expect(page).not.toMatch(/ · <span class="note">repère/);
  });
});
