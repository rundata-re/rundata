import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { KV_KEEP_SECONDS, type KvBinding, KvStore } from "../src/kv.js";
import { ALTI_SECONDS, decode, enChaine, gpx, measure, portionsOf, RANDONNEES, routePieces, SENTIERS, sentier, traceOnf } from "../src/providers/traces.js";
import { AIRES_A_SAVOIR, horsCarte, REPERE_KEY, type RepereCarte, repere, repereOf, routesNamed, secteur, sentiersRandonnee } from "../src/tools/sentiers.js";
import * as aires from "../src/traces/aires.js";
import { avecRecouvrements, type Carte, KEY as onfKey } from "../src/providers/sentiers.js";
import { buildRandonnees, buildRoute, buildTrail, routeGpx, trailGpx } from "../src/web/data.js";
import { tracePage } from "../src/web/domains.js";
import { echappe } from "../src/web/html.js";
import { descriptionSentier, profilDit, titreSentier } from "../src/web/parcours.js";
import { chiffresRandonnee, reliefOf, traceRandonnee } from "../src/tools/parcours.js";
import { SECTEURS as SECTEURS_RANDO } from "../src/traces/secteurs.js";

// The ONF's map on 24/10/2026 (test/fixtures/onf), one trail of it at full resolution (one point in twenty kept) with
// its altitudes from the IGN, and the hikes of OpenStreetMap bundled in src/traces/traces.json.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-24T04:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());
const BOT = { headers: { "user-agent": "Googlebot" } };

describe("traces GPS", () => {
  let asked: string[];
  let down: RegExp | undefined;
  // The ONF trails to show closed, whatever the map of the day says.
  let shut: RegExp | undefined;
  // The trail's own trace closed on weekdays, open on weekends by its notice.
  let weekend: boolean;
  // The same, by a notice with its last day (30/10/26), as the Sentier de Montplaisir's.
  let weekendFin: boolean;
  // The ONF trails taken off the map of the day.
  let gone: RegExp | undefined;
  // The ONF trails closed on a second section of theirs, the first open: closed in part.
  let partly: RegExp | undefined;
  // The Bloc's trace as the ONF's layer gave the Cage aux Lions' (09/12/2026): in three sections, out of order, the
  // middle one backwards; « écart »: its second half moved 1 km east, a trace that is not one walk.
  let sections: "melangees" | "ecart" | undefined;
  // The IGN's altitude of each point of the Bloc's trace, by its coordinates: the same ground whatever the order asked.
  const BLOC = JSON.parse(fixture("traces/onf_le-bloc-piton-des-neiges.json")).features[0].geometry.paths[0] as [number, number][];
  const ALT = new Map<string, number>(BLOC.map(([lon, lat], i) => [`${lon.toFixed(6)}|${lat.toFixed(6)}`, JSON.parse(fixture("traces/ign_le-bloc-piton-des-neiges.json")).elevations[i] as number]));
  // The Sentier Jacky Inard as the ONF and the IGN gave it on 13/12/2026, whole: its trace and the altitudes of its points.
  const JACKY_LON = (JSON.parse(fixture("traces/onf_sentier-jacky-inard.json")).features[0].geometry.paths[0][0][0] as number).toFixed(6);
  const map = () => {
    const m = JSON.parse(fixture("onf/sentiers.json"));
    if (gone) m.features = m.features.filter((f: { attributes: { WS_NomIti: string } }) => !gone!.test(f.attributes.WS_NomIti));
    for (const f of m.features) {
      if (shut?.test(String(f.attributes.WS_NomIti))) Object.assign(f.attributes, { WS_Statut: "Sentier fermé", WS_InfCaus: "Éboulement", WS_InfDate: "Réouverture prévue le 15/11/2026" });
    }
    for (const f of m.features.filter((x: { attributes: { WS_NomIti: string } }) => partly?.test(x.attributes.WS_NomIti))) {
      m.features.push({ ...f, attributes: { ...f.attributes, WS_Statut: "Sentier fermé", WS_InfCaus: "Éboulement" } });
    }
    return JSON.stringify(m);
  };
  beforeEach(() => {
    // The pages read the clock themselves: the day of the fixtures, or a reopening « le 15/11/2026 » is of a past year
    // from 01/01/2027 and said with the day of the ONF's map.
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    asked = [];
    down = undefined;
    shut = undefined;
    weekend = false;
    weekendFin = false;
    sections = undefined;
    gone = undefined;
    partly = undefined;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      // The ONF's and the IGN's requests only: work an earlier file left running in this process asks its own sources
      // meanwhile, such as the FFVL's or Météo-France's (24/11/2026, a loaded machine).
      if (url.includes("geopf.fr") || url.includes("/query")) asked.push(url);
      if (down?.test(url)) return new Response("", { status: 503 });
      if (url.includes("geopf.fr")) {
        const asked = JSON.parse(String(init?.body)) as { resource: string; lon: string; lat: string };
        expect(asked.resource).toBe("ign_rge_alti_wld");
        if (asked.lon.startsWith(JACKY_LON)) return new Response(fixture("traces/ign_sentier-jacky-inard.json"));
        if (!sections) return new Response(fixture("traces/ign_le-bloc-piton-des-neiges.json"));
        const lats = asked.lat.split("|");
        // A point moved 1 km east keeps its ground's altitude: only the gap breaks the trace.
        return new Response(JSON.stringify({ elevations: asked.lon.split("|").map((lon, i) => ALT.get(`${lon}|${lats[i]}`) ?? ALT.get(`${(Number(lon) - 0.01).toFixed(6)}|${lats[i]}`) ?? -99999) }));
      }
      if (url.includes("/5/query") && url.includes("WS_NomIti+IN")) {
        if (gone?.test(decodeURIComponent(url.replace(/\+/g, " ")))) return new Response(JSON.stringify({ features: [] }));
        if (decodeURIComponent(url.replace(/\+/g, " ")).includes("Sentier Jacky Inard")) return new Response(fixture("traces/onf_sentier-jacky-inard.json"));
        const t = JSON.parse(fixture("traces/onf_le-bloc-piton-des-neiges.json"));
        if (sections) {
          const [f] = t.features;
          const p = f.geometry.paths[0] as [number, number][];
          const part = (a: number, b: number, back = false) => ({ ...f, geometry: { paths: [back ? p.slice(a, b).reverse() : p.slice(a, b)] } });
          t.features = sections === "melangees"
            ? [part(40, 61), part(0, 21), part(20, 41, true)]
            : [part(0, 31), { ...f, geometry: { paths: [p.slice(30).map(([lon, lat]) => [Math.round((lon + 0.01) * 1e6) / 1e6, lat])] } }];
        }
        for (const f of t.features) if (weekend) Object.assign(f.attributes, { WS_Statut: "Sentier fermé", WS_InfCaus: "Fermé du lundi au vendredi, ouvert le week-end", WS_InfDate: "02/01/27" });
        for (const f of t.features) if (weekendFin) Object.assign(f.attributes, { WS_Statut: "Sentier fermé", WS_InfCaus: "Travaux d'exploitation forestière", WS_InfDate: "Fermé jusqu'au 30/10/26 inclus - Sentier ouvert les samedis et dimanches durant cette période" });
        return new Response(JSON.stringify(t));
      }
      if (url.includes("/5/query")) return new Response(map());
      if (url.includes("/4/query")) return new Response(fixture("onf/routes.json"));
      if (url.includes("arcgis")) return new Response(fixture("onf/couche.json"));
      return new Response("", { status: 404 });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("bundles the hikes of OpenStreetMap with their altitudes and the ONF trails they follow", () => {
    const pdn = RANDONNEES.find((r) => r.slug === "sentier-du-piton-des-neiges")!;
    expect(pdn).toMatchObject({ nom: "Sentier du Piton des Neiges", sentiers_onf: ["Le Bloc - Piton des Neiges"] });
    const pieces = routePieces(pdn);
    expect(pieces[0][0].lon).toBeCloseTo(55.483, 2);
    // Recomputed from the bundle, the climb is the build's; the length, from the line before simplifying, a little more.
    const m = measure(pieces);
    expect(m).toMatchObject({ dplus: pdn.dplus, dmoins: pdn.dmoins, alt_max: pdn.alt_max });
    expect(m.km).toBeGreaterThan(pdn.km * 0.93);
    expect(pdn.alt_max).toBeGreaterThan(3000);
    expect(pdn.dplus).toBeGreaterThan(1500);
    expect(decode("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
    expect(SENTIERS["Le Bloc - Piton des Neiges"]).toMatchObject({ slug: "le-bloc-piton-des-neiges", onf: ["Le Bloc - Piton des Neiges"] });
    expect(RANDONNEES.map((r) => r.slug)).toContain("gr-r2");
  });

  it("writes a GPX 1.1 file with its source and licence", () => {
    const g = gpx({
      nom: "A & B",
      description: "d",
      page: "https://rundata.re/x",
      auteur: "© les contributeurs d'OpenStreetMap",
      licence: "https://opendatacommons.org/licenses/odbl/1-0/",
      pieces: [[{ lon: 55.5, lat: -21.1, ele: 1200.5 }, { lon: 55.51, lat: -21.11 }]],
      now: NOW,
    });
    expect(g).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1" creator="rundata.re"/);
    expect(g).toContain("<name>A &amp; B</name>");
    expect(g).toContain(`<copyright author="© les contributeurs d'OpenStreetMap"><license>https://opendatacommons.org/licenses/odbl/1-0/</license></copyright>`);
    expect(g).toContain(`<trkpt lat="-21.1" lon="55.5"><ele>1200.5</ele></trkpt>\n<trkpt lat="-21.11" lon="55.51"></trkpt>`);
    expect(g).toContain(`<bounds minlat="-21.11" minlon="55.5" maxlat="-21.1" maxlon="55.51"/>`);
  });

  it("gives a hike's climb, descent and altitudes as its page says them, the GR R2's pieces end to end", async () => {
    const say = async (slug: string, asked: string) => {
      const r = RANDONNEES.find((x) => x.slug === slug)!;
      const page = await buildRoute(cache(), r, NOW);
      const tool = body(await sentiersRandonnee(cache(), asked, NOW)).randonnees.find((x: { randonnee: string }) => x.randonnee === r.nom);
      return { page, tool };
    };
    const { page, tool } = await say("sentier-du-piton-des-neiges", "la trace du Piton des Neiges");
    expect(page.profil_casse).toBeUndefined();
    expect(tool).toMatchObject({ denivele_positif_m: page.dplus, denivele_negatif_m: page.dmoins, altitude_min_m: page.alt_min, altitude_max_m: page.alt_max });
    // Of one series, the profile's: climb minus descent is the arrival minus the start.
    expect(Math.abs(page.dplus! - page.dmoins! - (page.profil[page.profil.length - 1].ele - page.profil[0].ele))).toBeLessThanOrEqual(10);
    // The GR R2 of OpenStreetMap, its pieces given longest first: end to end, from Saint-Denis as OpenStreetMap draws it,
    // its figures on its page and in the tool (none until 09/12/2026, its pieces read as 23 km apart).
    const gr = await say("gr-r2", "le GR R2");
    expect(gr.page.profil_casse).toBeUndefined();
    expect(gr.page).toMatchObject({ dplus: 9580, dmoins: 9592, alt_min: 35, alt_max: 2491 });
    expect(gr.page.profil[0].ele).toBeLessThan(100);
    expect(gr.page.depart!.lat).toBeGreaterThan(-20.95);
    expect(Math.abs(gr.page.dplus! - gr.page.dmoins! - (gr.page.profil[gr.page.profil.length - 1].ele - gr.page.profil[0].ele))).toBeLessThanOrEqual(10);
    expect(gr.tool).toMatchObject({ denivele_positif_m: 9580, denivele_negatif_m: 9592, altitude_min_m: 35, altitude_max_m: 2491 });
    expect(gr.tool.profil_partiel).toBeUndefined();
  });

  it("puts a hike's pieces end to end, leaves out a duplicate and a variant, and says when its figures leave a variant out", async () => {
    // The six hikes whose pieces read as more than 200 m apart until 09/12/2026, their figures from their main trace.
    const want: Record<string, [number, number]> = {
      "gr-r2": [9580, 9592], pr4: [439, 345], "boucle-moulin-kader": [139, 176],
      "la-boucle-des-trous-blancs": [173, 302], "promenade-des-pitons": [81, 85], "sentier-du-trou-de-fer": [62, 201],
    };
    for (const [slug, [up, down]] of Object.entries(want)) {
      const r = RANDONNEES.find((x) => x.slug === slug)!;
      expect(chiffresRandonnee(r), slug).toMatchObject({ dplus: up, dmoins: down });
      expect(chiffresRandonnee(r).profil_casse, slug).toBeUndefined();
    }
    // No hike of the bundle is left without figures.
    expect(RANDONNEES.filter((r) => chiffresRandonnee(r).profil_casse).map((r) => r.slug)).toEqual([]);
    // The Sentier du Trou de Fer: a piece of 550 m lying on the main one, a variant of 1.85 km that leaves it and comes back.
    const r = RANDONNEES.find((x) => x.slug === "sentier-du-trou-de-fer")!;
    const t = traceRandonnee(r);
    expect(routePieces(r)).toHaveLength(3);
    expect(t.doublons).toEqual([1]);
    expect(t.variantes_km.map((x) => Math.round(x * 100) / 100)).toEqual([1.85]);
    expect(t.principal).toHaveLength(1);
    const said = "Profil et dénivelé du tracé principal (4,1\u00a0km), sans la variante de 1,9\u00a0km.";
    const page = await buildRoute(cache(), r, NOW);
    // Its length too is the main trace's (6,5 km in the bundle = 4,1 + the variant + the duplicate), wherever it is said.
    expect(page).toMatchObject({ km: 4.1, dplus: 62, dmoins: 201, profil_partiel: said });
    const html = tracePage("https://rundata.re", "randonnee", r.slug, r.nom, { value: page, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain(`<figcaption class="note soft">${said}</figcaption>`);
    expect(html).toContain("<dt>Longueur</dt><dd>4,1 km</dd>");
    expect(html).toContain("En 4,1\u00a0km, il monte de 62\u00a0m et descend de 201\u00a0m au total.");
    expect(html).not.toMatch(/6,5\s*km/);
    const card = (await buildRandonnees(cache(), NOW)).randonnees.find((x) => x.slug === r.slug);
    expect(card).toMatchObject({ km: 4.1, dplus: 62, dmoins: 201 });
    const tool = body(await sentiersRandonnee(cache(), "le Sentier du Trou de Fer", NOW)).randonnees.find((x: { randonnee: string }) => x.randonnee === r.nom);
    expect(tool).toMatchObject({ longueur_km: 4.1, denivele_positif_m: 62, denivele_negatif_m: 201, profil_partiel: said });
    // Its map keeps every piece; its GPX the variant, not the duplicate.
    expect(page.lignes.filter((l) => l.etat === "")).toHaveLength(3);
    const g = await routeGpx(cache(), "https://rundata.re", r, NOW);
    expect(g.match(/<trkseg>/g)).toHaveLength(2);
    expect(g).toContain("4,1 km, dénivelé +62 m / -201 m");
    // A spur left out shortens the Promenade des Pitons; a hike that leaves nothing out keeps the bundle's length.
    expect(traceRandonnee(RANDONNEES.find((x) => x.slug === "promenade-des-pitons")!).km).toBe(3.2);
    expect(RANDONNEES.filter((x) => traceRandonnee(x).km !== x.km).map((x) => x.slug)).toEqual(["promenade-des-pitons", "sentier-du-trou-de-fer"]);
    // A hike whose figures leave nothing out says nothing of it.
    expect((await buildRoute(cache(), RANDONNEES.find((x) => x.slug === "gr-r2")!, NOW)).profil_partiel).toBeUndefined();
  });

  it("finds a hike by its name and gives its trace, its climb and the state of its trails", async () => {
    expect(routesNamed("la trace du Piton des Neiges").map((r) => r.nom)).toEqual(["Sentier du Piton des Neiges"]);
    const b = body(await sentiersRandonnee(cache(), "la trace du Piton des Neiges", NOW));
    expect(b.randonnees[0]).toMatchObject({
      randonnee: "Sentier du Piton des Neiges",
      etat: "tronçons suivis par l'ONF ouverts",
      troncons_onf: [{ sentier: "Le Bloc - Piton des Neiges", etat: "ouvert" }],
      trace_gpx: "https://rundata.re/randonnees/sentier-du-piton-des-neiges.gpx",
    });
    expect(b.resume).toMatch(/^Sentier du Piton des Neiges \(OpenStreetMap\) : 7,8 km, 1\u202f709\u00a0m de dénivelé positif\u00a0; tronçons suivis par l'ONF ouverts\u00a0; trace GPS https:\/\/rundata\.re\/randonnees\/sentier-du-piton-des-neiges\.gpx\./);
    expect(b.sentiers_nommes.find((s: { sentier: string }) => s.sentier === "Le Bloc - Piton des Neiges")).toMatchObject({
      etat: "ouvert",
      trace_gpx: "https://rundata.re/sentiers/le-bloc-piton-des-neiges.gpx",
      page: "https://rundata.re/sentiers/le-bloc-piton-des-neiges",
    });
    expect(routesNamed("GR R2").map((r) => r.slug)).toEqual(["gr-r2"]);
  });

  it("finds a hike by its name in the singular or the plural, with or without « Boucle des » (« Margosier », 12/12/2026)", () => {
    for (const q of ["Margosier", "Margosiers", "Boucle des Margosiers", "boucle du margosier"]) expect(routesNamed(q).map((r) => r.nom), q).toEqual(["Boucle des Margosiers"]);
    expect(routesNamed("la trace du Piton des Neiges").map((r) => r.nom)).toEqual(["Sentier du Piton des Neiges"]);
  });

  it("names the closed trails of a hike", async () => {
    const r2 = RANDONNEES.find((r) => r.slug === "gr-r2")!;
    // One of its trails closed on the ONF's map: none was in the map of 24/10, and the state was never checked.
    shut = new RegExp(`^${r2.sentiers_onf[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
    const b = body(await sentiersRandonnee(cache(), "trace GR R2", NOW));
    const closed = b.randonnees[0].troncons_onf.filter((t: { etat: string }) => t.etat === "fermé");
    expect(b.randonnees[0].troncons_onf).toHaveLength(r2.sentiers_onf.length);
    expect(closed.length).toBeGreaterThan(0);
    expect(b.randonnees[0].etat).toMatch(/^\d+ tronçons? fermés? : /);
  });

  it("gives the hikes with a trace around a place, and the trace of each open trail", async () => {
    const b = body(await sentiersRandonnee(cache(), "Cilaos", NOW));
    expect(b.autour.randonnees_avec_trace.map((r: { randonnee: string }) => r.randonnee)).toContain("Sentier du Piton des Neiges");
    expect(b.autour.sentiers_ouverts.find((s: { sentier: string }) => s.sentier === "Le Bloc - Piton des Neiges")).toMatchObject({ trace_gpx: "https://rundata.re/sentiers/le-bloc-piton-des-neiges.gpx" });
  });

  it("serves an ONF trail's GPX: its line and state from the ONF, its altitudes from the IGN, in two requests once the map is read", async () => {
    const c = cache();
    await repere(c);
    asked.length = 0;
    const res = await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges.gpx"), c);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/gpx+xml; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="le-bloc-piton-des-neiges.gpx"');
    // A file to download, never a page in the search engines' index (Search Console, 20/11/2026).
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const g = await res.text();
    expect(g.match(/<trkpt /g)).toHaveLength(61);
    expect(g).toContain(`<trkpt lat="-21.123471" lon="55.483276"><ele>1371.5</ele></trkpt>`);
    expect(g).toMatch(/État d'après la carte de l'ONF le \d\d\/\d\d\/\d{4} à \d\d:\d\d : ouvert\./);
    expect(g).toContain(`<copyright author="ONF La Réunion"></copyright>`);
    expect(asked).toHaveLength(2);
    // The second download is served from the cache.
    await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges.gpx"), c);
    expect(asked).toHaveLength(2);
  });

  it("serves a hike's GPX from the bundle, with OpenStreetMap's licence and the trails' state", async () => {
    const res = await handle(new Request("https://rundata.re/randonnees/sentier-du-piton-des-neiges.gpx"), cache());
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const g = await res.text();
    expect(g).toContain("<name>Sentier du Piton des Neiges</name>");
    expect(g).toContain("<license>https://opendatacommons.org/licenses/odbl/1-0/</license>");
    expect(g).toMatch(/Sentiers de l'ONF le \d\d\/\d\d\/\d{4} à \d\d:\d\d : tronçons suivis par l'ONF ouverts\./);
    expect(g).toMatch(/<ele>\d+<\/ele>/);
    expect(asked.some((u) => u.includes("geopf"))).toBe(false);
  });

  it("shows a page per trail and per hike, with the map, the profile and the download", async () => {
    const page = await (await handle(new Request("https://rundata.re/randonnees/sentier-du-piton-des-neiges", BOT), cache())).text();
    expect(page).toContain("<h1>Sentier du Piton des Neiges</h1>");
    expect(page).toContain(`href="/randonnees/sentier-du-piton-des-neiges.gpx" download`);
    expect(page).toContain(`<svg class="map terrain zoom"`);
    expect(page).toContain(`<svg class="profile"`);
    expect(page).toContain(`<a href="/sentiers/le-bloc-piton-des-neiges">Le Bloc - Piton des Neiges</a>`);
    const trail = await (await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges", BOT), cache())).text();
    expect(trail).toContain("<title>Le Bloc - Piton des Neiges (Cilaos)\u00a0: 7,6\u00a0km</title>");
    expect(trail).toContain(`<a href="/randonnees/sentier-du-piton-des-neiges">Sentier du Piton des Neiges</a>`);
    expect((await handle(new Request("https://rundata.re/sentiers/nulle-part.gpx"), cache())).status).toBe(404);
  });

  it("never says « ouvert » a trail the ONF's map no longer lists: not on its map of the day, the official map, a deviation's main trail and its state, on the page, its copy and the tool", async () => {
    // 24/11/2026: the Trou de Fer's deviation gone from the ONF's map, the Trou de Fer closed; its page still said
    // « Ouvert d'après la carte de l'ONF du 23/11 » from the trace kept. The deviation has since left the bundle
    // (14/12/2026): a trail of the bundle taken off the fixture's map stands for it.
    gone = /^Variante de la Mare aux Cerfs$/;
    shut = /^Sentier du Trou de Fer$/;
    const t = sentier("variante-de-la-mare-aux-cerfs")!;
    const c = cache();
    const d = await buildTrail(c, t, NOW);
    expect(d.etat).toMatch(/^Plus sur la carte de l'ONF du \d\d\/\d\d\u00a0: état non connu$/);
    expect(d.ferme).toBe(false);
    expect(d.troncons).toEqual([]);
    expect(d.lignes.every((l) => l.etat === "inconnu")).toBe(true);
    expect(d.hors_carte).toEqual({
      texte: expect.stringMatching(/^Variante de la Mare aux Cerfs n'est plus sur la carte de l'ONF du \d\d\/\d\d\u00a0: son état n'est pas connu ici, ni ouvert ni fermé\. Voir la carte officielle de l'ONF avant de partir\.$/),
      carte_officielle: expect.stringContaining("onf.fr"),
    });
    // A deviation off the map, on the same map: its main trail and that one's state, with its page.
    const dev = "Sentier du Trou de Fer - déviation par RF Fleurs Jaunes";
    const map = (await c.peek<Carte>(onfKey))!.value;
    expect(horsCarte(dev, { onf: [dev] }, { ...map, sentiers: map.sentiers.filter((s) => s.nom !== dev) })).toMatchObject({
      texte: expect.stringMatching(/^Sentier du Trou de Fer - déviation par RF Fleurs Jaunes n'est plus sur la carte de l'ONF du \d\d\/\d\d\u00a0: son état n'est pas connu ici, ni ouvert ni fermé\. C'est une déviation du Sentier du Trou de Fer, fermé d'après la même carte\u00a0: Éboulement\. Voir la carte officielle de l'ONF avant de partir\.$/),
      principal: { sentier: "Sentier du Trou de Fer", etat: "fermé", cause: "Éboulement", precision: "Réouverture prévue le 15/11/2026", page: "https://rundata.re/sentiers/sentier-du-trou-de-fer" },
    });
    const page = await (await handle(new Request("https://rundata.re/sentiers/variante-de-la-mare-aux-cerfs", BOT), cache())).text();
    expect(page).not.toMatch(/Ouvert d'après/);
    expect(page).toContain("n&#39;est plus sur la carte de l&#39;ONF du");
    expect(page).toMatch(/<a href="https:\/\/www\.onf\.fr\/[^"]+" rel="noopener">carte officielle de l(&#39;|')ONF<\/a>/);
    // The tool, asked by the trail's name: the same sentence, never the trail as open.
    const b = body(await sentiersRandonnee(cache(), "Variante de la Mare aux Cerfs", NOW));
    expect(b.hors_carte).toEqual([{ sentier: t.nom, ...d.hors_carte }]);
    expect(b.resume.startsWith(d.hors_carte!.texte)).toBe(true);
    expect(JSON.stringify(b.autour?.sentiers_ouverts ?? [])).not.toContain("Mare aux Cerfs");
    // A trail on the map is as before.
    gone = undefined;
    expect((await buildTrail(cache(), t, NOW)).hors_carte).toBeUndefined();
  });

  it("says each reception area of the ONF once, under its own name, with the tool's words on its codes, on the page and in the tool", async () => {
    // 09/12/2026: « Piton Sec - RF Piton Guichard (à 0,1 km) » twice in a row on the Sentier des Trous Blancs' page (the
    // ONF's layer has it 3 times), and « RF05 - Pas des Sables PK 17500 m sur RF Volcan » with no word on « RF » nor « PK ».
    const named = (nom: string) => aires.AIRES.filter((x) => x.nom === nom);
    const guichard = named("Piton Sec - RF Piton Guichard");
    expect(guichard).toHaveLength(3);
    // A line through the three points: the area is said once, at its nearest.
    expect(aires.along(guichard.map((x) => [x.lon, x.lat]), 0.3).filter((x) => x.nom === "Piton Sec - RF Piton Guichard")).toEqual([{ ...guichard[0], distance_km: 0 }]);
    // Every list of areas says a name at most once: along a line, around a point, in a commune.
    const all = aires.AIRES.map((x) => [x.lon, x.lat] as [number, number]);
    for (const x of [aires.along(all, 0.3), aires.near(guichard[0].lon, guichard[0].lat, 50), ...["Saint-Joseph", "La Plaine-des-Palmistes", "Saint-Paul", "Le Tampon"].map(aires.inCommune)]) {
      expect(new Set(x.map((a) => a.nom)).size).toBe(x.length);
    }
    expect(aires.along(all, 0.3)).toHaveLength(new Set(aires.AIRES.map((x) => x.nom)).size);
    // The ONF's name as it writes it, never rewritten.
    const sables = named("RF05 - Pas des Sables PK 17500 m sur RF Volcan");
    expect(sables).toHaveLength(1);
    expect(aires.along([[sables[0].lon, sables[0].lat]], 0.3).map((x) => x.nom)).toContain("RF05 - Pas des Sables PK 17500 m sur RF Volcan");
    // The tool says its words on the codes with its areas; the page says its own areas, and the words on the codes once
    // for every page, on /randonnees, with the same map's date.
    expect(AIRES_A_SAVOIR).toMatch(/^Aires d'accueil de l'ONF, sous le nom que leur donne sa carte des sentiers \(mise à jour le \d\d\/\d\d\/\d{4}\), codes compris : « RF » désigne une route forestière, et « pk » le point kilométrique sur cette route\./);
    const c = cache();
    const page = await (await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges", BOT), c)).text();
    const sec = page.slice(page.indexOf('<section aria-labelledby="h-parcours">'), page.indexOf("</section>", page.indexOf('aria-labelledby="h-parcours"')));
    expect(sec.replace(/\s/g, " ")).toContain("Aires d&#39;accueil de l&#39;ONF à moins de 300 m");
    expect(page).not.toContain("codes compris");
    const date = /mise à jour le (\d\d\/\d\d\/\d{4})/.exec(AIRES_A_SAVOIR)![1];
    const hub = (await (await handle(new Request("https://rundata.re/randonnees", BOT), c)).text()).replace(/\s/g, " ").replace(/&#39;/g, "'");
    expect(hub).toContain(`Les aires d'accueil portent le nom que leur donne la carte des sentiers de l'ONF (mise à jour le ${date}), codes compris : « RF » désigne une route forestière`);
    const b = body(await sentiersRandonnee(c, sentier("le-bloc-piton-des-neiges")!.nom, NOW));
    expect(b.aires_accueil.a_savoir).toBe(AIRES_A_SAVOIR);
  });

  it("says its method once, on /randonnees, and keeps on each page its own figures, one line of sources and every safety rule", async () => {
    // 24/12/2026: three paragraphs the same on every page (the GPX, the communes and places, the reception areas' codes)
    // weighed more than each page's own words; they are said once on /randonnees, the safety rules stay on each page.
    const c = cache();
    const words = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
    const text = (h: string) => words(h.slice(h.indexOf("<main"), h.indexOf("</main>")));
    const SECURITE = [
      "Un sentier fermé l'est par arrêté préfectoral ou décision de l'ONF : s'y engager est interdit et dangereux, même avec une trace.",
      "Vérifier la vigilance météo avant de partir : par fortes pluies, les ravines montent vite et la préfecture ferme d'autres sentiers.",
      "Une trace ne remplace ni le balisage ni une carte. Urgence en montagne : 112.",
    ];
    for (const [path, sources] of [
      ["/sentiers/le-bloc-piton-des-neiges", "Sources : carte des sentiers de l'ONF, relief de l'IGN, routes et lieux-dits d'OpenStreetMap et de l'IGN, communes de geo.api.gouv.fr."],
      ["/randonnees/sentier-du-piton-des-neiges", "Sources : itinéraire relevé par les contributeurs d'OpenStreetMap, état des sentiers de l'ONF, relief de l'IGN, lieux-dits d'OpenStreetMap et de l'IGN, communes de geo.api.gouv.fr."],
    ] as const) {
      const page = await (await handle(new Request(`https://rundata.re${path}`, BOT), c)).text();
      const t = text(page);
      expect(t, path).toContain("Le parcours en détail");
      for (const gone of ["La trace GPX s'ouvre", "Communes : contours", "codes compris", "RGE ALTI"]) expect(t, `${path} : ${gone}`).not.toContain(gone);
      expect(t, path).toContain(`${sources} Comment lire une fiche →`);
      expect(page.match(/<a href="\/randonnees#lire-fiche">Comment lire une fiche\u00a0→<\/a>/g), path).toHaveLength(1);
      for (const rule of SECURITE) expect(t, `${path} : ${rule}`).toContain(rule);
      // A hike may cross closed trails: said on its page, in a whole sentence, before the safety rules.
      const croise = "Cet itinéraire peut emprunter des sentiers fermés : voir leur état ci-dessus.";
      if (path.startsWith("/randonnees/")) expect(t.indexOf(croise), path).toBeGreaterThan(-1);
      if (path.startsWith("/randonnees/")) expect(t.indexOf(croise), path).toBeLessThan(t.indexOf(SECURITE[0]));
      else expect(t, path).not.toContain(croise);
    }
    const hub = await (await handle(new Request("https://rundata.re/randonnees", BOT), c)).text();
    const main = hub.slice(hub.indexOf("<main"), hub.indexOf("</main>"));
    expect(main).toContain('<section aria-labelledby="lire-fiche">');
    // Folded (closed) with its title in the summary: the fiches' #lire-fiche link opens it (UNFOLD_SCRIPT, as for #h-lire).
    expect(main).toContain('<details class="pli"><summary><h2 id="lire-fiche">Comment lire une fiche sentier</h2></summary>');
    const bloc = words(main.slice(main.indexOf('aria-labelledby="lire-fiche"')));
    for (const said of ["La trace GPX est celle de l'ONF, à pleine résolution.", "modèle de terrain de l'IGN (RGE ALTI)", "Les fiches d'itinéraire suivent la trace complète", "situés à moins de 300 m de la trace et à moins de 150 m de son altitude.", "se renseigner auprès de l'ONF."]) {
      expect(bloc, said).toContain(said);
    }
  });

  it("gives each open trail around a place, or found by its length, the climb and descent of its page, from the trace its page read", async () => {
    const c = cache();
    const t = sentier("le-bloc-piton-des-neiges")!;
    // Before its page: the bundle's figures, no read of the ONF more for the tool.
    const row = (b: { autour?: { sentiers_ouverts: { sentier: string }[] }; sentiers_ouverts?: { sentier: string }[] }) => (b.autour?.sentiers_ouverts ?? b.sentiers_ouverts)!.find((s) => s.sentier === t.nom);
    expect(row(body(await sentiersRandonnee(c, "Cilaos", NOW)))).toMatchObject({ denivele_positif_m: SENTIERS[t.nom].dplus, denivele_negatif_m: SENTIERS[t.nom].dmoins });
    const before = asked.length;
    const d = await buildTrail(c, t, NOW);
    // 1 699 / 11 m in the bundle, from its whole trace; 1 693 / 0 m on its page, from the fixture's one point in twenty.
    expect([SENTIERS[t.nom].dplus, SENTIERS[t.nom].dmoins, d.dplus, d.dmoins]).toEqual([1699, 11, 1693, 0]);
    // After: its page's, in the list around a place and in the list by length, as for the trail asked by its name.
    const pageSays = { denivele_positif_m: d.dplus, denivele_negatif_m: d.dmoins };
    const reads = asked.length;
    expect(row(body(await sentiersRandonnee(c, "Cilaos", NOW)))).toMatchObject(pageSays);
    expect(row(body(await sentiersRandonnee(c, undefined, NOW, { longueur_min_km: SENTIERS[t.nom].km, longueur_max_km: SENTIERS[t.nom].km })))).toMatchObject(pageSays);
    expect(body(await sentiersRandonnee(c, t.nom, NOW)).sentiers_nommes[0]).toMatchObject(pageSays);
    expect(asked.length).toBe(reads);
    expect(reads).toBeGreaterThan(before);
    // A trace its page read broken: neither climb nor descent, as its page, never the bundle's.
    sections = "ecart";
    const casse = cache();
    expect((await buildTrail(casse, t, NOW)).profil_casse).toBe("écart");
    for (const b of [body(await sentiersRandonnee(casse, "Cilaos", NOW)), body(await sentiersRandonnee(casse, undefined, NOW, { longueur_min_km: SENTIERS[t.nom].km, longueur_max_km: SENTIERS[t.nom].km }))]) {
      const r = row(b)!;
      expect(r).toMatchObject({ sentier: t.nom, trace_gpx: "https://rundata.re/sentiers/le-bloc-piton-des-neiges.gpx" });
      expect(r).not.toHaveProperty("denivele_positif_m");
      expect(r).not.toHaveProperty("denivele_negatif_m");
    }
  });

  it("gives an open trail whose page was not read the climb and descent its page will say: the bundle's, computed as its page", async () => {
    // 13/12/2026: 707 m in the tool's list around L'Entre-Deux, 624 m on its page, before the bundle followed its page.
    const t = sentier("sentier-jacky-inard")!;
    const tool = body(await sentiersRandonnee(cache(), "L'Entre-Deux", NOW)).autour.sentiers_ouverts.find((s: { sentier: string }) => s.sentier === t.nom);
    // No trace of it kept: the tool read neither the ONF's trace nor the IGN.
    expect(asked.some((u) => u.includes("geopf") || u.includes("Jacky"))).toBe(false);
    const d = await buildTrail(cache(), t, NOW);
    expect([tool.denivele_positif_m, tool.denivele_negatif_m]).toEqual([d.dplus, d.dmoins]);
    expect([d.dplus, d.dmoins, d.alt_min, d.alt_max]).toEqual([624, 269, SENTIERS[t.nom].alt_min, SENTIERS[t.nom].alt_max]);
  });

  it("says an end is the highest or lowest point only at its very height, the « Altitudes » box's, else the top beside it", () => {
    // The Cascade de Bras Rouge's case: its top (1 263 m) 100 m before its end (1 261 m), within 2 % of its length.
    const profil = (fin: number) => [{ km: 0, ele: 893 }, { km: 2, ele: 1100 }, { km: 4.9, ele: 1263 }, { km: 5, ele: fin }];
    const dit = (fin: number) => profilDit("Le sentier", { km: 5, dplus: 459, dmoins: 372, alt_min: 893, alt_max: 1263, profil: profil(fin) })!.replace(/\s/g, " ");
    expect(dit(1261)).toContain("Le sentier part à 893 m d'altitude, son point le plus bas, et arrive à 1 261 m, juste sous son point le plus haut (1 263 m).");
    expect(dit(1263)).toContain("et arrive à 1 263 m, son point le plus haut.");
    // The highest figure said is the box's, whatever the end.
    for (const fin of [1261, 1263]) expect(dit(fin)).toContain("1 263 m");
    // A low point just after the start, lower than it: said with its kilometre, never the start « son point le plus bas ».
    const bas = profilDit("Le sentier", { km: 5, alt_min: 880, alt_max: 1263, profil: [{ km: 0, ele: 893 }, { km: 0.05, ele: 880 }, { km: 5, ele: 1263 }] })!.replace(/\s/g, " ");
    expect(bas).toContain("Le sentier part à 893 m d'altitude et arrive à 1 263 m, son point le plus haut, avec un point bas à 880 m au km 0,1.");
    // A loop: its start is its top only at the box's height, else its top is said with its kilometre.
    const boucle = (fin: number) => profilDit("Le sentier", { km: 5, boucle: true, alt_min: 893, alt_max: 1263, profil: [{ km: 0, ele: 1261 }, { km: 0.05, ele: 1263 }, { km: 2.5, ele: 893 }, { km: 5, ele: fin }] })!.replace(/\s/g, " ");
    expect(boucle(1261)).toContain("Le sentier part et revient à 1 261 m d'altitude, avec un point haut à 1 263 m au km 0,1 et un point bas à 893 m au km 2,5.");
    const sommet = profilDit("Le sentier", { km: 5, boucle: true, alt_min: 893, alt_max: 1263, profil: [{ km: 0, ele: 1263 }, { km: 2.5, ele: 893 }, { km: 5, ele: 1263 }] })!.replace(/\s/g, " ");
    expect(sommet).toContain("Le sentier part et revient à 1 263 m d'altitude, avec un point bas à 893 m au km 2,5.");
  });

  it("tells each trail's course in words of its own: profile, communes and places, the ONF's map, the trails around with their state, the reception areas", async () => {
    // 08/12/2026: two trails' pages shared 92 % of their words, about 30 words of each being its own.
    shut = /^Le Bloc - Mare à Joseph$/;
    // Closed on one section of two: « en partie fermé », as its own page says it, never « fermé ».
    partly = /^Sentier des Sources$/;
    const c = cache();
    const page = await (await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges", BOT), c)).text();
    const sec = page.slice(page.indexOf('<section aria-labelledby="h-parcours">'), page.indexOf("</section>", page.indexOf('aria-labelledby="h-parcours"')));
    const text = sec.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).toContain("Le parcours en détail");
    // Spaces as read (« \s » takes the no-break ones too).
    expect(text).toMatch(/La trace va de 1 372 m d&#39;altitude, son point le plus bas, à 3 065 m, son point le plus haut\./);
    // Climb, descent and the ends from one series, the profile's: climb minus descent is the arrival minus the start.
    expect(text).toMatch(/Dans ce sens, elle monte de 1 693 m au total en 7,6 km\./);
    expect(text).toMatch(/Le kilomètre le plus raide, du km 0 au km 1, monte de 527 m, soit 52 % en moyenne\./);
    expect(text).toContain("Altitude au fil du parcours : 1 372 m au début de la trace, 1 898 m au km 1, 2 246 m au km 2, 2 606 m au km 3, 2 843 m au km 4, 3 065 m à la fin.");
    expect(sec).toContain('<a href="/communes/cilaos">Cilaos</a>');
    expect(text).toMatch(/Il traverse 3 communes, dans cet ordre : Cilaos , Saint-Benoît et Salazie \./);
    expect(text).toMatch(/En chemin, il passe près de .*Caverne Dufour \(2 480 m\)/);
    expect(text).toMatch(/Sur la carte de l&#39;ONF du \d\d\/\d\d, il est ouvert sur toute sa longueur\./);
    // The trails around: their state on the same map, the one closed said so, each linked to its page.
    expect(text).toMatch(/À moins de 2 km de la trace, 14 autres sentiers suivis par l&#39;ONF, dont 1 fermé et 1 en partie fermé sur la carte du \d\d\/\d\d ; les 12 plus proches :/);
    expect(sec).toMatch(/<a href="\/sentiers\/le-bloc-mare-a-joseph">Le Bloc - Mare à Joseph<\/a>, à moins de 100 m, fermé/);
    expect(sec).toContain('<a href="/sentiers/sentier-des-sources">Sentier des Sources</a>, à\u00a01,6\u00a0km, en partie fermé</li>');
    expect(sec).not.toContain('href="/sentiers/le-bloc-piton-des-neiges"');
    expect(text).toContain("Aires d&#39;accueil de l&#39;ONF à moins de 300 m : Cilaos - RD241 - Le Bloc (à moins de 100 m), Cilaos - Le Bloc - La Dalle (à 0,1 km)");
    // The tool, asked the trail by its name: the same communes, places and trails around, from the same trace and map.
    const b = body(await sentiersRandonnee(c, sentier("le-bloc-piton-des-neiges")!.nom, NOW));
    const pc = b.sentiers_nommes[0].parcours;
    expect(pc.communes).toEqual(["Cilaos", "Saint-Benoît", "Salazie"]);
    // Within 300 m and 150 m of its altitude, without lodgings, trails nor the reception areas (said apart).
    expect(pc.lieux_proches).toEqual({ a_moins_de_km: 0.3, lieux: [{ nom: "Ravine des Prunes", altitude_m: 1718 }, { nom: "Caverne Dufour", altitude_m: 2480 }, { nom: "Sommet Nord PN", altitude_m: 3052 }] });
    expect(text).toContain("En chemin, il passe près de la Ravine des Prunes (1 718 m), Caverne Dufour (2 480 m) et Sommet Nord PN (3 052 m).");
    // Its figures as its page says them.
    expect(b.sentiers_nommes[0]).toMatchObject({ denivele_positif_m: 1693, denivele_negatif_m: 0, altitude_max_m: 3065 });
    for (const x of pc.lieux_proches.lieux as { nom: string; altitude_m?: number }[]) expect(text).toContain(`${x.nom.replace(/'/g, "&#39;")} (${x.altitude_m!.toLocaleString("fr-FR").replace(/\s/g, " ")} m)`);
    expect(pc.sentiers_autour).toMatchObject({ a_moins_de_km: 2, nombre: 14, fermes: 1, en_partie_fermes: 1 });
    expect(pc.sentiers_autour.plus_proches).toContainEqual({ sentier: "Sentier des Sources", distance_km: 1.6, etat: "en partie fermé", page: "https://rundata.re/sentiers/sentier-des-sources" });
    expect(pc.sentiers_autour.plus_proches[0]).toEqual({ sentier: "Le Bloc - Mare à Joseph", distance_km: 0, etat: "fermé", page: "https://rundata.re/sentiers/le-bloc-mare-a-joseph" });
    expect(pc.sentiers_autour.plus_proches).toHaveLength(12);
    // A hike: the same course, as an itinerary, without the trails around (they are its own, listed above).
    const hike = await (await handle(new Request("https://rundata.re/randonnees/sentier-du-piton-des-neiges", BOT), cache())).text();
    expect(hike).toMatch(/L&#39;itinéraire part (et revient )?à/);
    expect(hike).not.toContain("sentiers suivis par l&#39;ONF");
  });

  it("builds a trail's page from a small index of the ONF's map, its date and the trails gone from it, never from the whole map", async () => {
    gone = /^Variante de la Mare aux Cerfs$/;
    const c = cache();
    const asked: string[] = [];
    const get = c.get.bind(c);
    c.get = ((key: string, ...rest: Parameters<Cache["get"]>[1][]) => (asked.push(key), (get as (...a: unknown[]) => unknown)(key, ...rest))) as Cache["get"];
    const t = sentier("variante-de-la-mare-aux-cerfs")!;
    const other = sentier("le-bloc-piton-des-neiges")!;
    const [d] = [await buildTrail(c, t, NOW), await buildTrail(c, other, NOW)];
    // The map read once, by the index's build; each page then reads only the index.
    expect(asked.filter((k) => k === onfKey)).toEqual([onfKey]);
    expect(asked.filter((k) => k === REPERE_KEY)).toHaveLength(2);
    const map = (await c.peek<Carte>(onfKey))!;
    const index = (await c.peek<RepereCarte>(REPERE_KEY))!.value;
    // The trail taken off, and the fixture's other trails missing from it, never one on it.
    expect(Object.keys(index.hors)).toContain(t.nom);
    expect(Object.keys(index.hors)).not.toContain(other.nom);
    expect(Object.keys(index.hors).every((n) => !map.value.sentiers.some((s) => SENTIERS[n].onf.includes(s.nom)))).toBe(true);
    expect(index).toEqual(repereOf(avecRecouvrements(map.value), map.fetchedAt));
    expect(JSON.stringify(index).length).toBeLessThan(JSON.stringify(map.value).length / 15);
    // Said as the map's, its date and when it was read.
    expect(d.carte_lue).toBe(map.fetchedAt.toISOString());
    expect(d.carte_mise_a_jour).toBe(map.value.mise_a_jour);
  });

  it("says a trail closed on weekdays as the map classes it, its notice beside it, in its copy and its GPX the same on Sunday 23:59 and Monday 00:01", async () => {
    weekend = true;
    const t = sentier("le-bloc-piton-des-neiges")!;
    const etat = "Fermé sur la carte de l'ONF\u00a0; ouvert le samedi et le dimanche d'après l'avis de l'ONF\u00a0: « Fermé du lundi au vendredi, ouvert le week-end » · 02/01/27";
    const [sunday, monday] = [new Date("2026-11-01T19:59:00Z"), new Date("2026-11-01T20:01:00Z")];
    const copies = await Promise.all([sunday, monday].map((at) => buildTrail(new Cache(new MemoryStore(), () => at.getTime()), t)));
    for (const c of copies) expect(c).toMatchObject({ etat, ferme: true });
    const gpx = await Promise.all([sunday, monday].map((at) => trailGpx(new Cache(new MemoryStore(), () => at.getTime()), "https://rundata.re", t, at)));
    for (const g of gpx) expect(g).toContain(` : ${etat}.`);
    // Only the GPX's own dates differ: when it was made.
    const undated = (g: string) => g.replace(/le \d\d\/\d\d\/\d{4} à \d\d:\d\d|<time>[^<]*<\/time>/g, "");
    expect(undated(gpx[0])).toBe(undated(gpx[1]));
    expect(gpx[0]).toContain(`<desc>${etat}.</desc>`);
  });

  it("past a weekend notice's last day, quotes it in the copy and the GPX, and its waypoint says the trail is forbidden again", async () => {
    weekendFin = true;
    const t = sentier("le-bloc-piton-des-neiges")!;
    const avis = "« Fermé jusqu'au 30/10/26 inclus - Sentier ouvert les samedis et dimanches durant cette période » · Travaux d'exploitation forestière";
    const active = `Fermé sur la carte de l'ONF\u00a0; ouvert le samedi et le dimanche d'après l'avis de l'ONF\u00a0: ${avis}`;
    const past = `Fermé sur la carte de l'ONF\u00a0; avis de l'ONF\u00a0: ${avis}`;
    // Friday 30/10 23:59 in La Réunion, its last day; Saturday 31/10 00:01.
    const [last, after] = [new Date("2026-10-30T19:59:00Z"), new Date("2026-10-30T20:01:00Z")];
    const at = (d: Date) => new Cache(new MemoryStore(), () => d.getTime());
    expect(await buildTrail(at(last), t, last)).toMatchObject({ etat: active, ferme: true });
    expect(await buildTrail(at(after), t, after)).toMatchObject({ etat: past, ferme: true });
    const [before, then] = await Promise.all([last, after].map((d) => trailGpx(at(d), "https://rundata.re", t, d)));
    expect(before).toContain(`<desc>${active}.</desc>`);
    expect(then).toContain(` : ${past}.`);
    expect(then).toContain(`<desc>${past}. S'y engager est interdit.</desc>`);
    expect(then).not.toContain("ouvert le samedi et le dimanche");
  });

  it("warns first, everywhere, when a hike crosses a closed trail", async () => {
    shut = /^Le Bloc - Piton des Neiges$/;
    const bloc = "Le Bloc - Piton des Neiges";
    const r2 = RANDONNEES.find((r) => r.slug === "gr-r2")!;
    expect(r2.sentiers_onf).toContain(bloc);

    // The tool: the closure opens the summary, and has its own field.
    const b = body(await sentiersRandonnee(cache(), "la trace du GR R2", NOW));
    expect(b.resume).toMatch(/^ATTENTION : GR R2 emprunte \d+ sentiers? fermés? : .*Le Bloc - Piton des Neiges \(Éboulement\)/);
    expect(b.avertissement.sentiers_fermes).toContainEqual({
      sentier: bloc, cause: "Éboulement", reouverture: "Réouverture prévue le 15/11/2026",
      page: "https://rundata.re/sentiers/le-bloc-piton-des-neiges", randonnees: ["GR R2"],
    });

    // The GPX: a waypoint where the hike enters the closed trail, before the track.
    const g = await (await handle(new Request("https://rundata.re/randonnees/gr-r2.gpx"), cache())).text();
    const start = portionsOf(r2, bloc)[0][0];
    expect(g).toContain(`<wpt lat="${start.lat}" lon="${start.lon}"><ele>${start.ele}</ele><name>FERMÉ : Le Bloc - Piton des Neiges – Éboulement</name>` +
      `<desc>Sentier fermé d'après la carte de l'ONF : Éboulement (Réouverture prévue le 15/11/2026). S'y engager est interdit.</desc><sym>Danger Area</sym><type>danger</type></wpt>`);
    expect(g.indexOf("<wpt")).toBeLessThan(g.indexOf("<trk>"));

    // The hike's page: a red band above the map and the download, the closed stretch drawn on the map.
    const page = await (await handle(new Request("https://rundata.re/randonnees/gr-r2", BOT), cache())).text();
    expect(page).toContain("Attention\u00a0: ");
    expect(page).toMatch(/<li><a href="\/sentiers\/le-bloc-piton-des-neiges">Le Bloc - Piton des Neiges<\/a>\u00a0: Éboulement · Réouverture prévue le 15\/11\/2026<\/li>/);
    expect(page.indexOf("alarm-band")).toBeLessThan(page.indexOf("Télécharger le GPX"));
    expect(page.indexOf("alarm-band")).toBeLessThan(page.indexOf(`<svg class="map terrain zoom"`));
    expect(page).toContain(`<path class="trk ferme"`);
    expect(page).toContain(`<a href="/randonnees">Randonnée</a>`);

    // The hikers' page: the card says it, and the closures are listed above the hikes.
    const hub = await (await handle(new Request("https://rundata.re/randonnees", BOT), cache())).text();
    const card = hub.slice(hub.indexOf(`<a href="/randonnees/gr-r2">GR R2</a></h3>`) - 300, hub.indexOf(`href="/randonnees/gr-r2.gpx"`));
    expect(card).toContain(`class="card hike closed"`);
    expect(card).toContain(`<a href="/sentiers/le-bloc-piton-des-neiges">Le Bloc - Piton des Neiges</a>\u00a0: Éboulement`);
    expect(hub).toMatch(/\d+ itinéraires coupés par une fermeture<\/h3>/);

    // The closures' page: the closed trail with the hikes it cuts.
    const list = await (await handle(new Request("https://rundata.re/sentiers", BOT), cache())).text();
    expect(list).toMatch(/Coupe\u00a0: (<a href="\/randonnees\/[a-z0-9-]+">[^<]+<\/a>, )*<a href="\/randonnees\/gr-r2">GR R2<\/a>/);
    expect(list).toContain(`<a class="btn sun" href="/randonnees">`);
  });

  it("finds hikes by length and climb around a place", async () => {
    const b = body(await sentiersRandonnee(cache(), "Cilaos", NOW, { longueur_min_km: 5, longueur_max_km: 15 }));
    for (const r of b.autour.randonnees_avec_trace ?? []) expect(r.longueur_km).toBeGreaterThanOrEqual(5);
    for (const s of b.autour.sentiers_ouverts) expect(s.longueur_km).toBeLessThanOrEqual(15);
    expect(b.autour.sentiers_ouverts.length).toBeGreaterThan(0);
    // Both bounds on both lists, and some left out: without them, some are shorter or longer.
    type Km = { longueur_km: number };
    const inside = (l: Km[]) => l.every((x) => x.longueur_km >= 5 && x.longueur_km <= 15);
    const all = body(await sentiersRandonnee(cache(), "Cilaos", NOW));
    const got: Km[] = [...(b.autour.randonnees_avec_trace ?? []), ...b.autour.sentiers_ouverts];
    const before: Km[] = [...(all.autour.randonnees_avec_trace ?? []), ...all.autour.sentiers_ouverts];
    expect(inside(got)).toBe(true);
    expect(inside(before)).toBe(false);
    const island = body(await sentiersRandonnee(cache(), undefined, NOW, { denivele_max_m: 300 }));
    expect(island.randonnees_avec_trace.every((r: { denivele_positif_m: number }) => r.denivele_positif_m <= 300)).toBe(true);
    expect(island.sentiers_ouverts.every((s: { denivele_positif_m: number }) => s.denivele_positif_m <= 300)).toBe(true);
  });

  it("puts each trail in its area", () => {
    expect(secteur(55.424, -21.069).secteur).toBe("Mafate");
    expect(secteur(55.388, -21.07).secteur).toBe("Hauts de l'Ouest");
    expect(secteur(55.475, -21.13).secteur).toBe("Cilaos");
    expect(secteur(55.7, -21.23).secteur).toBe("Volcan");
    expect(secteur(55.45, -20.9).secteur).toBe("Nord");
  });

  it("shows every hike and trail on the hikers' page, light enough for a phone", async () => {
    const res = await handle(new Request("https://rundata.re/randonnees", BOT), cache());
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain("<h1>Randonnée à La Réunion");
    expect(page).toContain(`<svg id="hmap" class="map terrain hikes"`);
    expect(page.match(/<g class="rte">.*?<\/g>/)![0].match(/<path data-k="r\d+"/g)).toHaveLength(RANDONNEES.length);
    expect(page).toContain(`<form id="rf" class="card filter" hidden`);
    expect(page.match(/<details class="card sect">/g)!.length).toBeGreaterThanOrEqual(8);
    // Every hike and trail is in the list, with what the filter reads.
    expect(page.match(/<li class="card hike/g)).toHaveLength(RANDONNEES.length);
    expect(page).toMatch(/<li data-k="s\d+" data-km="[\d.]+"( data-dp="\d+")?( data-e="[fi]")?( data-b="1")?><span><a href="\/sentiers\//);
    expect(page.length).toBeLessThan(300_000);
  });

  it("says when the ONF does not answer, rather than a file without its state", async () => {
    down = /arcgis/;
    const res = await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges.gpx"), cache());
    expect(res.status).toBe(503);
  });

  it("gives every trail and every route its sector, computed with the traces", () => {
    const names = new Set(SECTEURS_RANDO.map((x) => x.nom));
    for (const t of Object.values(SENTIERS)) expect(names.has(t.secteur!)).toBe(true);
    expect(SENTIERS["Aurère - Îlet à Malheur"].secteur).toBe("Mafate");
    expect(SENTIERS["Le Bloc - Piton des Neiges"].secteur).toBe("Cilaos");
    // A crossing of the island has no sector of its own, but the ones it runs through.
    const r2 = RANDONNEES.find((r) => r.slug === "gr-r2")!;
    expect(r2.secteur).toBeUndefined();
    expect(r2.secteurs).toEqual(expect.arrayContaining(["Mafate", "Volcan"]));
    expect(RANDONNEES.find((r) => r.slug === "gr-r3")!.secteur).toBe("Mafate");
  });

  it("has a page per sector, its closed trails first, linked from the hikers' page", async () => {
    shut = /^Aurère - Îlet à Malheur$/;
    const res = await handle(new Request("https://rundata.re/randonnees/mafate", BOT), cache());
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain("<title>Randonnée Mafate\u00a0: traces GPS · La Réunion (974)</title>");
    expect(page).toContain('<h1>Randonnée à Mafate</h1>');
    expect(page).toContain(`<li><a href="/randonnees">Randonnée</a></li><li aria-current="page">Mafate</li>`);
    // The map of the day has 5 closed there (La Nouvelle - Maison Laclos in part, under another name); the one closed here is among them, with why.
    expect(page).toContain(`id="h-fermes">6 sentiers fermés à Mafate</h2>`);
    expect(page).toContain(`<li><a href="/sentiers/aurere-ilet-a-malheur">Aurère - Îlet à Malheur</a>\u00a0: Éboulement · Réouverture prévue le 15/11/2026</li>`);
    expect(page).toContain(`href="/randonnees/gr-r3"`);
    expect(page).toContain("ravitaillés par hélicoptère");
    expect(page).toContain(`<a href="/randonnees/mafate" aria-current="page" aria-label="Randonnée à Mafate">Mafate</a>`);
    expect((await handle(new Request("https://rundata.re/randonnees/nulle-part", BOT), cache())).status).toBe(404);
    const hub = await (await handle(new Request("https://rundata.re/randonnees", BOT), cache())).text();
    expect(hub).toContain(`<a href="/randonnees/sud-sauvage" aria-label="Randonnée dans le Sud sauvage">Sud sauvage</a>`);
  });

  it("says a reopening of a past year as the ONF's, with the day of its map, from the first of January", async () => {
    shut = /^(Le Bloc - Piton des Neiges|Aurère - Îlet à Malheur)$/;
    const lire = async (iso: string) => {
      vi.setSystemTime(new Date(iso));
      const c = new Cache(new MemoryStore(), () => Date.now());
      const read = async (path: string) => (await handle(new Request(`https://rundata.re${path}`, BOT), c)).text();
      return { gpx: await read("/randonnees/gr-r2.gpx"), secteur: await read("/randonnees/mafate") };
    };
    const reouverture = "Réouverture prévue le 15/11/2026";
    const carte = `${reouverture} (d'après la carte de l'ONF du 20/10/2026)`;
    const dansLaPage = (x: string) => `Aurère - Îlet à Malheur</a>\u00a0: Éboulement · ${x.replace(/'/g, "&#39;")}</li>`;
    // 31/12/2026 at 23:59 in La Réunion, then two minutes later.
    const avant = await lire("2026-12-31T19:59:00Z");
    expect(avant.gpx).toContain(`Éboulement (${reouverture}). S'y engager est interdit.`);
    expect(avant.secteur).toContain(dansLaPage(reouverture));
    const apres = await lire("2026-12-31T20:01:00Z");
    expect(apres.gpx).toContain(`Éboulement (${carte}). S'y engager est interdit.`);
    expect(apres.secteur).toContain(dansLaPage(carte));
  });

  it("gives each trail's page its own title and description, from its figures and the ONF's map", async () => {
    const page = async () => (await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges", BOT), cache())).text();
    const open = await page();
    expect(open).toContain("<title>Le Bloc - Piton des Neiges (Cilaos)\u00a0: 7,6\u00a0km</title>");
    expect(open).toContain(`<meta name="description" content="Le Bloc - Piton des Neiges, Cilaos\u00a0: 7,6\u00a0km de 1\u202f372 à\u00a03\u202f065\u00a0m, trace GPX de l&#39;ONF et état du sentier d&#39;après la carte de l&#39;ONF du 20/10.">`);
    // Open: no state in its title, which a search engine keeps for days; closed: its title says so, and its preview keeps saying it first, without offering its trace.
    weekendFin = true;
    const shut = await page();
    expect(shut).toContain("<title>Le Bloc - Piton des Neiges (Cilaos)\u00a0: 7,6\u00a0km, fermé</title>");
    expect(shut).toMatch(/<meta name="description" content="Fermé sur la carte de l&#39;ONF/);
    expect(shut).not.toMatch(/<meta name="description"[^>]*trace GPX de l/);
    // The climb, then the commune give way within 60 characters; a datum missing, its part is left out.
    const pc = { communes: ["Les Avirons"], lieux: [], aires: [] };
    const ouvert = [{ etat: "ouvert" }];
    expect(titreSentier({ km: 0.3, dplus: 52, troncons: ouvert, parcours: pc }, "Sentier Mario", 60)).toBe("Sentier Mario (Les Avirons) : 0,3 km, 52\u00a0m de montée");
    expect(titreSentier({ km: 7.6, dplus: 1692, troncons: ouvert, parcours: pc }, "Le Bloc - Piton des Neiges", 60)).toBe("Le Bloc - Piton des Neiges (Les Avirons) : 7,6 km");
    expect(titreSentier({ km: 7.6, dplus: 1692, troncons: ouvert, parcours: pc }, "Le Bloc - Piton des Neiges", 80)).toBe("Le Bloc - Piton des Neiges (Les Avirons) : 7,6 km, 1\u202f692\u00a0m de montée");
    expect(titreSentier({ km: 2, dplus: 0, troncons: [{ etat: "fermé" }, { etat: "ouvert" }], parcours: pc }, "Chemin", 60)).toBe("Chemin (Les Avirons) : 2 km, en partie fermé");
    expect(titreSentier({ km: 2, troncons: [{ etat: "inconnu" }] }, "Chemin (RF18)", 60)).toBe("Chemin (RF18) : 2 km");
    expect(titreSentier({ km: 2, troncons: ouvert, parcours: pc }, "Chemin (RF18)", 60, "sentier ONF")).toBe("Chemin (RF18) (sentier ONF, Les Avirons) : 2 km");
    expect(titreSentier({ km: 2, troncons: ouvert }, "x".repeat(60), 60)).toBeUndefined();
    const d = { genre: "sentier", km: 0.3, alt_min: 120, alt_max: 172, troncons: ouvert, carte_mise_a_jour: "2026-12-08T06:00:00Z" };
    expect(descriptionSentier(d, "Sentier Mario", "Sud", 160)).toBe("Sentier Mario, Sud : 0,3 km de 120 à 172\u00a0m, trace GPX de l'ONF et état du sentier d'après la carte de l'ONF du 08/12.");
    expect(descriptionSentier({ ...d, alt_min: undefined }, "Sentier Mario", "Sud", 160)).toBeUndefined();
    expect(descriptionSentier(d, "Sentier Mario", undefined, 160)).toBeUndefined();
    expect(descriptionSentier({ ...d, troncons: [{ etat: "fermé" }] }, "Sentier Mario", "Sud", 160)).toBeUndefined();
  });

  it("tells a trace given in sections out of order as one walk, and says nothing of a broken one's climb", async () => {
    const page = async () => (await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges", BOT), cache())).text();
    const said = (h: string) => h.slice(h.indexOf('aria-labelledby="h-parcours"')).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const whole = said(await page());
    // Out of order and backwards: the same walk, its sections chained, the same words as from the one section.
    sections = "melangees";
    const mixed = await page();
    for (const s of ["La trace va de 1 372 m d&#39;altitude, son point le plus bas, à 3 065 m, son point le plus haut.", "Dans ce sens, elle monte de 1 693 m au total en 7,6 km.", "1 372 m au début de la trace, 1 898 m au km 1"]) {
      expect(whole).toContain(s);
      expect(said(mixed)).toContain(s);
    }
    expect(mixed).toContain("<title>Le Bloc - Piton des Neiges (Cilaos)\u00a0: 7,6\u00a0km</title>");
    // Its GPX: the sections in the same order, from the same start.
    const gpx = await (await handle(new Request("https://rundata.re/sentiers/le-bloc-piton-des-neiges.gpx"), cache())).text();
    expect(gpx.indexOf('lat="-21.123471" lon="55.483276"')).toBeLessThan(gpx.indexOf("<ele>"));
    // Broken by a gap: no profile, no climb in its title, its header or its preview; never a figure said wrong.
    sections = "ecart";
    const broken = await page();
    expect(said(broken)).not.toMatch(/La trace va de|part à|monte de|Altitude au fil/);
    expect(broken).not.toContain('<svg class="profile"');
    expect(broken).toMatch(/<title>Le Bloc - Piton des Neiges \(Cilaos\)\u00a0: \d+,\d\u00a0km<\/title>/);
    // (The download's note still credits the IGN for « dénivelés »: a source, not a figure.)
    expect(broken).not.toMatch(/m de dénivelé|de montée|d&#39;altitude/);
  });

  it("chains the ONF's sections and keeps their relief to one series, on the traces of six trails read on 09/12/2026", () => {
    // Each as rundata.re served its GPX on 09/12/2026, its sections in the order the ONF's layer gave them.
    const cases = JSON.parse(fixture("traces/profils-2997.json")) as Record<string, [number, number, number][][]>;
    const got = Object.fromEntries(Object.entries(cases).map(([nom, secs]) => {
      const { chaine, ecarts_km } = enChaine(secs.map((p) => ({ points: p.map(([lon, lat, ele]) => ({ lon, lat, ele })) })), { lon: secs[0][0][0], lat: secs[0][0][1] });
      const pts = chaine.flatMap((x) => x.points);
      const r = reliefOf(chaine.map((x) => x.points), ecarts_km)!;
      // Climb minus descent is the arrival minus the start, within the 10 m a turn counts from.
      expect(Math.abs(r.dplus - r.dmoins - (pts[pts.length - 1].ele! - pts[0].ele!))).toBeLessThanOrEqual(10);
      return [nom, { ...r, depart: Math.round(pts[0].ele!), arrivee: Math.round(pts[pts.length - 1].ele!) }];
    }));
    expect(got["Sentier de la Cage aux Lions"]).toEqual({ dplus: 1926, dmoins: 0, alt_min: 98, alt_max: 2030, depart: 98, arrivee: 2030 });
    expect(got["Sentier de Duvernay"]).toMatchObject({ depart: 1406, arrivee: 1904, alt_min: 1368, alt_max: 1904 });
    expect(got["Sentier Mollaret"]).toMatchObject({ depart: 703, arrivee: 1648 });
    expect(got["Sentier d'Ilet Alcipe"]).toMatchObject({ depart: 1340, arrivee: 1519 });
    for (const nom of ["Sentier de la Cage aux Lions", "Sentier de Duvernay", "Sentier Mollaret", "Sentier d'Ilet Alcipe"]) expect(got[nom].casse).toBeUndefined();
    // Two of its six sections 440 and 590 m from the others: not one walk.
    expect(got["Sentier d'interprétation de la Pointe de la Table"].casse).toBe("écart");
    // Eight sections, two of them 255 m and 1,1 km from the rest (its title said 286 m of climb, its profile a 2 890 m top
    // at km 9 beside a 2 147 m low at km 8,9).
    expect(got["Sentier du Grand Bord"].casse).toBe("écart");
    // The checks themselves: a jump between two points, a kilometre steeper than 60 %.
    const line = (eles: number[], step_km: number) => [eles.map((ele, i) => ({ lon: 55.5 + (i * step_km) / 100, lat: -21.1, ele }))];
    expect(reliefOf(line([1000, 1005, 1200, 1205], 0.02))!.casse).toBe("saut");
    expect(reliefOf(line([1000, 1350, 1700], 0.5))!.casse).toBe("pente");
    expect(reliefOf(line([1000, 1250, 1500], 0.5))!.casse).toBeUndefined();
  });

  it("says a trail's sector in its title, its trail and its first sentence", async () => {
    const page = await (await handle(new Request("https://rundata.re/sentiers/aurere-ilet-a-malheur", BOT), cache())).text();
    // Its own title names the commune its trace starts in, its climb and altitudes those of its trace's profile (every
    // trace of this file is the Bloc's, at Cilaos); its description, the sector.
    expect(page).toContain("<title>Aurère - Îlet à Malheur (Cilaos)\u00a0: 1,9\u00a0km, 1\u202f693\u00a0m de montée</title>");
    expect(page).toContain(`<meta name="description" content="Aurère - Îlet à Malheur, Mafate\u00a0: 1,9\u00a0km de 1\u202f372 à\u00a03\u202f065\u00a0m, trace GPX de l&#39;ONF et état du sentier d&#39;après la carte de l&#39;ONF du 20/10.">`);
    expect(page).toContain(`<li><a href="/randonnees/mafate">Mafate</a></li><li aria-current="page">Aurère - Îlet à Malheur</li>`);
    expect(page).toMatch(/<p class="lead part-of">Sentier de l'ONF à Mafate, sur le <a href="\/randonnees\/gr-r2">GR R2<\/a> et le <a href="\/randonnees\/gr-r3">GR R3<\/a>\./);
  });
});

describe("a trail's altitudes from the IGN", () => {
  let ign: number;
  // The ONF's trace with its first point moved by about 10 m, as when the ONF redraws a trail.
  let moved: boolean;
  beforeEach(() => {
    ign = 0;
    moved = false;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      if (u.hostname === "data.geopf.fr") {
        ign++;
        return new Response(fixture("traces/ign_le-bloc-piton-des-neiges.json"));
      }
      if (u.pathname.endsWith("/FeatureServer/5/query")) {
        const t = JSON.parse(fixture("traces/onf_le-bloc-piton-des-neiges.json"));
        if (moved) t.features[0].geometry.paths[0][0][0] += 0.0001;
        return new Response(JSON.stringify(t));
      }
      return new Response("", { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  // The Worker's KV, with the time each entry was asked to live.
  const kv = () => {
    const entries = new Map<string, { value: string; ttl?: number }>();
    const binding: KvBinding = {
      get: async (k) => (entries.has(k) ? JSON.parse(entries.get(k)!.value) : null),
      put: async (k, value, o) => void entries.set(k, { value, ttl: o?.expirationTtl }),
    };
    return { entries, binding };
  };
  // A data center: its own memory, KV shared with the others.
  const center = (k: KvBinding) => new Cache(new MemoryStore(), () => NOW.getTime(), false, new KvStore(k));
  const T = sentier("le-bloc-piton-des-neiges")!;
  const ign_keys = (k: ReturnType<typeof kv>) => [...k.entries.keys()].filter((x) => x.startsWith("lecture:ign:"));

  it("are kept a year in KV under the trace's fingerprint, and another data center reads them there", async () => {
    const k = kv();
    const first = (await traceOnf(center(k.binding), T)).value;
    expect(ign).toBe(1);
    expect(first.troncons[0].points[0].ele).toBe(1371.5);
    const [key] = ign_keys(k);
    expect(key).toMatch(/^lecture:ign:le-bloc-piton-des-neiges:[0-9a-f]{16}$/);
    expect(k.entries.get(key)!.ttl).toBe(ALTI_SECONDS);
    expect(ALTI_SECONDS).toBe(365 * 86400);
    const second = (await traceOnf(center(k.binding), T)).value;
    expect(ign).toBe(1);
    expect(second.troncons[0].points.map((p) => p.ele)).toEqual(first.troncons[0].points.map((p) => p.ele));
  });

  it("are read again once when the ONF changes the trace, under another key", async () => {
    const k = kv();
    await traceOnf(center(k.binding), T);
    moved = true;
    await traceOnf(center(k.binding), T);
    await traceOnf(center(k.binding), T);
    expect(ign).toBe(2);
    expect(ign_keys(k)).toHaveLength(2);
  });

  it("leave KV's three days to the other entries", async () => {
    const k = kv();
    await center(k.binding).island("feux:ile", 1800, async () => [1]);
    await new KvStore(k.binding).put("arome:x", { value: 1, fetchedAt: NOW.getTime() });
    expect(k.entries.get("lecture:feux:ile")!.ttl).toBe(KV_KEEP_SECONDS);
    expect(k.entries.get("arome:x")!.ttl).toBe(KV_KEEP_SECONDS);
    expect(KV_KEEP_SECONDS).toBe(3 * 24 * 3600);
  });
});
