import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as boamp from "../src/providers/marches-publics.js";
import * as appels from "../src/providers/tco-appels.js";
import { HOSTS } from "../src/providers/tco.js";
import { annuaireTool, branche } from "../src/tools/annuaire.js";
import { appelsTcoBlock, AUCUN_APPEL_TCO, buildMarches } from "../src/tools/marches-publics.js";
import { marchesPage } from "../src/web/marches-publics.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

// The TCO's dataset « Appel à projet » as its portal gave it on 22/12/2026: twelve entries, one still open (festivals,
// until 23/12).
const FIXTURE = readFileSync(new URL("./fixtures/tco-appels.json", import.meta.url), "utf8");
// 22/12 at 18:00 at La Réunion: the festivals' call is open until the next day.
const NOW = new Date("2026-12-22T14:00:00Z");
const FESTIVALS = "Appels A Projet : dispositifs de soutien aux festivals";

/** The portal answers with the fixture, or `body`; the BOAMP's copy is in KV, without notices. */
function setup(body = FIXTURE, asked: string[] = []) {
  vi.stubGlobal("fetch", async (u: string) => (asked.push(String(u)), new Response(body)));
  dansLeWorker({ [boamp.KV_KEY]: () => ({ lu: NOW.toISOString(), avis: [], ecartes: [] }) });
  return new Cache(new MemoryStore(), () => NOW.getTime());
}
const ask = async (cache: Cache, quoi: string, lieu?: string) => JSON.parse((await annuaireTool(cache, quoi, lieu, NOW)).content[0]!.text);

describe("the TCO's calls (« Appel à projet »)", () => {
  afterEach(() => {
    horsWorker();
    vi.unstubAllGlobals();
  });

  it("keeps each entry's title as written, its last day and its page on tco.re, and shows only those not past", () => {
    const all = appels.parse(JSON.parse(FIXTURE));
    expect(all).toHaveLength(12);
    expect(all[0]).toEqual({ titre: FESTIVALS, lien: expect.stringMatching(/^https:\/\/www\.tco\.re\/appel_a_projets\//), fin: "2026-12-23", publication: "2026-11-23" });
    expect(all.map((a) => a.titre)).toContain("APPEL A PROJETS 2027 - BEKALI");
    expect(appels.ouverts(all, NOW).map((a) => a.titre)).toEqual([FESTIVALS]);
    // Its last day at La Réunion: still open at 23:30 on 23/12, closed at 00:30 on 24/12.
    expect(appels.ouverts(all, new Date("2026-12-23T19:30:00Z"))).toHaveLength(1);
    expect(appels.ouverts(all, new Date("2026-12-23T20:30:00Z"))).toHaveLength(0);
    // Never a page off tco.re, nor an entry without its last day; entities written out.
    const odd = appels.parse({ results: [
      { titre: "Ailleurs", lien: "https://exemple.fr/x", date_fin_de_validite: "2027-01-10" },
      { titre: "Sans fin", lien: "https://www.tco.re/a" },
      { titre: "L&rsquo;appel", lien: "https://www.tco.re/b", date_fin_de_validite: "2027-01-10" },
    ] });
    expect(odd).toEqual([{ titre: "L’appel", lien: "https://www.tco.re/b", fin: "2027-01-10" }]);
  });

  it("reads the portal's second name when the first does not answer", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      asked.push(String(u));
      if (String(u).startsWith(HOSTS[0])) throw new TypeError("fetch failed");
      return new Response(FIXTURE);
    });
    const c = await appels.appels(new Cache(new MemoryStore(), () => NOW.getTime()));
    expect(c.value).toHaveLength(12);
    expect(asked.map((u) => new URL(u).origin)).toEqual([...HOSTS]);
  });

  it("are on /marches-publics with their title, last day and link, under their own heading, the TCO credited", async () => {
    const cache = setup();
    const d = await buildMarches(cache, NOW);
    expect(d.tco?.appels.map((a) => a.titre)).toEqual([FESTIVALS]);
    expect(d.sources.map((s) => s.source)).toContain(appels.SOURCE.nom);
    const p = marchesPage("https://rundata.re", { value: d, fetchedAt: NOW, stale: false }, NOW);
    expect(p).toContain(`<h2 id="h-tco">Appels à projets et avis du <abbr title="Territoire de la Côte Ouest">TCO</abbr> (Territoire de la Côte Ouest)</h2>`);
    expect(p).toContain(FESTIVALS);
    expect(p).toContain("jusqu&#39;au 23/12</span>");
    expect(p).toMatch(/href="https:\/\/www\.tco\.re\/appel_a_projets\/[^"]+"/);
    expect(p).not.toContain("BEKALI");
    // After the notices, before what is covered.
    expect(p.indexOf('id="h-tco"')).toBeGreaterThan(p.indexOf('id="h-marches"'));
    expect(p.indexOf('id="h-tco"')).toBeLessThan(p.indexOf('id="h-couv"'));
  });

  it("are given by the tool for the island and the West, the same entries, never for another commune", async () => {
    const island = await ask(setup(), "marchés publics");
    expect(island.appels_du_tco).toEqual([{ titre: FESTIVALS, jusqu_au: "23/12/2026", lien: expect.stringMatching(/^https:\/\/www\.tco\.re\//) }]);
    expect(island.resume).toContain("Au TCO, 1 appel à projets ou avis ouvert, d'après son portail de données lu le 22/12 à 18:00\u00a0: voir appels_du_tco.");
    expect(JSON.stringify(island.sources)).toContain(appels.SOURCE.nom);
    const west = await ask(setup(), "appel à projets", "Saint-Paul");
    expect(west.appels_du_tco).toHaveLength(1);
    const north = await ask(setup(), "marchés publics", "Saint-Denis");
    expect(north.appels_du_tco).toBeUndefined();
    expect(north.resume).not.toContain("TCO");
    expect(JSON.stringify(north.sources)).not.toContain(appels.SOURCE.nom);
  });

  it("say when none is open, on the page and in the tool; nothing when the portal does not answer", async () => {
    const later = new Date("2026-12-24T06:00:00Z");
    const cache = setup();
    const d = await buildMarches(cache, later);
    expect(d.tco?.appels).toEqual([]);
    expect(marchesPage("https://rundata.re", { value: d, fetchedAt: later, stale: false }, later)).toContain(`${AUCUN_APPEL_TCO}, d'après son portail de données lu le 22/12 à 18:00.</p>`);
    const r = JSON.parse((await annuaireTool(setup(), "marchés publics", undefined, later)).content[0]!.text);
    expect(r.resume).toContain(`${AUCUN_APPEL_TCO}, d'après son portail de données lu`);
    expect(r.appels_du_tco).toBeUndefined();
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    dansLeWorker({ [boamp.KV_KEY]: () => ({ lu: NOW.toISOString(), avis: [], ecartes: [] }) });
    const down = await buildMarches(new Cache(new MemoryStore(), () => NOW.getTime()), NOW);
    expect(down.tco).toBeUndefined();
    expect(marchesPage("https://rundata.re", { value: down, fetchedAt: NOW, stale: false }, NOW)).not.toContain('id="h-tco"');
  });

  it("say « 1 appel … ouvert » for one and « N appels … ouverts » for several, never « appel(s) »", () => {
    const appel = (i: number) => ({ titre: `Appel ${i}`, lien: `https://www.tco.re/appel_a_projets/${i}`, fin: "2026-12-30" });
    const one = appelsTcoBlock({ appels: [appel(1)], lu: NOW.toISOString() });
    expect(one.appels_du_tco_resume).toBe("Au TCO, 1 appel à projets ou avis ouvert, d'après son portail de données lu le 22/12 à 18:00\u00a0: voir appels_du_tco.");
    const three = appelsTcoBlock({ appels: [appel(1), appel(2), appel(3)], lu: NOW.toISOString() });
    expect(three.appels_du_tco_resume).toBe("Au TCO, 3 appels à projets ou avis ouverts, d'après son portail de données lu le 22/12 à 18:00\u00a0: voir appels_du_tco.");
    expect(three.appels_du_tco).toHaveLength(3);
    for (const r of [one, three]) expect(r.appels_du_tco_resume).not.toContain("(s)");
  });

  it("are asked by « appel à projets » and « avis de concertation », which go to the public procurement", () => {
    for (const q of ["appel à projets", "appels à projets du TCO", "appel à candidature", "avis de concertation", "concertation préalable"]) expect(branche(q), q).toBe("marches_publics");
  });
});
