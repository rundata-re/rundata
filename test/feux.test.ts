import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted, onCopy } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import * as feux from "../src/providers/feux.js";
import { block, muets, QUIET, URGENCE } from "../src/tools/feux.js";
import { sentiersRandonnee } from "../src/tools/sentiers.js";
import { vigilanceMeteo } from "../src/tools/vigilance.js";
import type { RandonneesAnswer, SentiersAnswer } from "../src/web/data.js";
import { sentiersPage } from "../src/web/sentiers.js";
import { feuxDescription, feuxPage, heroFeux } from "../src/web/feux.js";
import { site } from "../src/web/site.js";
import { communeHikes } from "../src/web/liens.js";
import { pageOf } from "../src/web/places.js";
import { deadAnchors, doubleIds, mapLinks, tabStops } from "./cartes.js";
import { cles, meteoFrance } from "./contexte.js";

// Three VIIRS lists in FIRMS's column format: NOAA-20 saw two hot pixels above Saint-Paul (06:30 and 01:50, Réunion
// time), NOAA-21 one two days old, Suomi NPP nothing.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const onf = (f: string) => readFileSync(new URL(`./fixtures/onf/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-24T04:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());
const FILES: Record<string, string> = { VIIRS_NOAA20_NRT: "firms_viirs_noaa20.csv", VIIRS_NOAA21_NRT: "firms_viirs_noaa21.csv", VIIRS_SNPP_NRT: "firms_viirs_snpp.csv" };

let asked: string[] = [];
// FIRMS's last day of data of each product: every satellite publishing, unless a test says otherwise.
const ALL_LIVE = "data_id,min_date,max_date\nVIIRS_SNPP_NRT,2026-08-01,2026-10-24\nVIIRS_NOAA20_NRT,2026-08-01,2026-10-24\nVIIRS_NOAA21_NRT,2026-08-01,2026-10-24\n";
let dispo = ALL_LIVE;
function upstream(url: string, quiet = false): Response {
  const host = new URL(url).hostname;
  if (host === "firms.modaps.eosdis.nasa.gov") {
    asked.push(url);
    if (url.includes("/data_availability/")) return new Response(dispo);
    const source = Object.keys(FILES).find((s) => url.includes(`/${s}/`))!;
    return new Response(quiet ? fixture(FILES.VIIRS_SNPP_NRT) : fixture(FILES[source]));
  }
  if (host.endsWith(".arcgis.com")) {
    const file = url.includes("/5/query") ? "sentiers.json" : url.includes("/4/query") ? "routes.json" : "couche.json";
    return new Response(onf(file), { headers: { "content-type": "application/json" } });
  }
  throw new Error(`unexpected ${url}`);
}

beforeEach(() => {
  asked = [];
  dispo = ALL_LIVE;
  vi.stubGlobal("fetch", async (url: string) => upstream(String(url)));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  cles({ firms: undefined });
  meteoFrance({});
});

describe("fires seen by satellite", () => {
  it("are nothing at all without FIRMS's key: no request, no block, no line in the logs", async () => {
    const errors = vi.spyOn(console, "error");
    expect(await feux.feuxNow(cache(), NOW)).toBeNull();
    const r = body(await sentiersRandonnee(cache(), "Maïdo", NOW));
    expect(r.feux_detectes).toBeUndefined();
    expect(r.resume).not.toMatch(/feu/i);
    expect(asked).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("reads the three VIIRS satellites in one go, keeps the last 24 hours, and caches them for the island", async () => {
    cles({ firms: "key" });
    const c = cache();
    const f = (await feux.feuxNow(c, NOW))!;
    expect(asked).toHaveLength(feux.COST);
    expect(asked[0]).toBe("https://firms.modaps.eosdis.nasa.gov/api/data_availability/csv/key/ALL");
    // Two days: FIRMS's « 1 » is the UTC day only, from 04:00 at La Réunion; the 24 hours are cut here.
    expect(asked[1]).toBe("https://firms.modaps.eosdis.nasa.gov/api/area/csv/key/VIIRS_SNPP_NRT/55.2,-21.4,55.85,-20.85/2");
    expect(f.satellites).toEqual(["Suomi NPP", "NOAA-20", "NOAA-21"]);
    // The one of 22/10 is past the day; the newest first, its hour read from « 230 ».
    expect(f.detections.map((d) => [d.t, d.confiance, d.commune])).toEqual([
      ["2026-10-24T02:30:00.000Z", "forte", "Saint-Paul"],
      ["2026-10-23T21:50:00.000Z", "moyenne", "Saint-Paul"],
    ]);
    expect(f.detections[0].frp_mw).toBe(12.4);
    await feux.feuxNow(c, NOW);
    expect(asked).toHaveLength(feux.COST);
  });

  it("is built only with twice its cost left, and keeps the satellites that answered", async () => {
    cles({ firms: "key" });
    const { value } = await counted(2 * feux.COST - 1, () => feux.feuxNow(cache(), NOW));
    expect(value).toBeNull();
    expect(asked).toEqual([]);

    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => (new URL(String(url)).pathname.includes("/VIIRS_NOAA21_NRT/") ? new Response("", { status: 500 }) : upstream(String(url))));
    const f = (await feux.feuxNow(cache(), NOW))!;
    expect(f.satellites).toEqual(["Suomi NPP", "NOAA-20"]);
  });

  it("leaves out a satellite FIRMS has nothing of for more than a day, said apart, and asks all when it cannot tell", async () => {
    cles({ firms: "key" });
    dispo = ALL_LIVE.replace("VIIRS_SNPP_NRT,2026-08-01,2026-10-24", "VIIRS_SNPP_NRT,2026-08-01,2026-10-21");
    const f = (await feux.feuxNow(cache(), NOW))!;
    expect(asked.some((u) => u.includes("/VIIRS_SNPP_NRT/"))).toBe(false);
    expect(f.satellites).toEqual(["NOAA-20", "NOAA-21"]);
    expect(f.muets).toEqual([{ nom: "Suomi NPP", dernier_jour: "2026-10-21" }]);
    // Said in the tool's block, in sentiers_randonnee's answer as built, and on /feux beside the satellites read.
    expect(muets(f)).toBe("Suomi NPP ne publie plus depuis le 21/10.");
    expect(block(f, NOW).satellites_muets).toBe("Suomi NPP ne publie plus depuis le 21/10.");
    expect(block({ ...f, muets: undefined }, NOW).satellites_muets).toBeUndefined();
    const hikes = body(await sentiersRandonnee(cache(), undefined, NOW));
    expect(hikes.feux_detectes.satellites).toEqual(["NOAA-20", "NOAA-21"]);
    expect(hikes.feux_detectes.satellites_muets).toBe("Suomi NPP ne publie plus depuis le 21/10.");
    const page = feuxPage("https://rundata.re", { fires: f, sentiers: null } as never, NOW);
    expect(page).toMatch(/<p class="note">Satellites lus : NOAA-20, NOAA-21, le \d\d\/\d\d à \d\d:\d\d\. Suomi NPP ne publie plus depuis le 21\/10\.<\/p>/);
    // Yesterday's data (UTC) is not silent: the day's passes may not be out yet.
    expect(feux.silent("2026-10-23", NOW)).toBe(false);
    expect(feux.silent("2026-10-22", NOW)).toBe(true);
    expect(feux.silent(undefined, NOW)).toBe(false);
    asked = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => (String(url).includes("/data_availability/") ? new Response("", { status: 500 }) : upstream(String(url))));
    const all = (await feux.feuxNow(cache(), NOW))!;
    expect(all.satellites).toEqual(["Suomi NPP", "NOAA-20", "NOAA-21"]);
    expect(all.muets).toBeUndefined();
  });

  it("go first in the hikers' answer near them, with the label and the emergency numbers", async () => {
    cles({ firms: "key" });
    const r = body(await sentiersRandonnee(cache(), "Maïdo", NOW));
    expect(r.resume).toMatch(/^Point chaud détecté par satellite près (?:du|de la|de l'|des|de) [^,]+ \(Saint-Paul\), le 24\/10 à 06:30, confiance forte \(2 détections dans le secteur\) : détection satellite, faux positifs possibles, pas forcément un feu\. Vous voyez un feu \? Appelez le 18 ou le 112\. La carte : https:\/\/rundata\.re\/feux\./);
    expect(r.feux_detectes.urgence).toBe(URGENCE);
    expect(r.feux_detectes.detections[0]).toMatchObject({ quand: "06:30", commune: "Saint-Paul", confiance: "forte", satellite: "NOAA-20" });
    expect(r.feux_detectes.detections[0].distance_km).toBeLessThan(10);
    expect(r.sources.map((s: { source: string }) => s.source)).toContain(feux.SOURCE.nom);
  });

  it("say a quiet day as such, without claiming there is no fire", async () => {
    cles({ firms: "key" });
    vi.stubGlobal("fetch", async (url: string) => upstream(String(url), true));
    const r = body(await sentiersRandonnee(cache(), undefined, NOW));
    expect(r.feux_detectes.resume).toBe(QUIET);
    expect(r.feux_detectes.detections).toBeUndefined();
    expect(r.resume).not.toMatch(/feu/i);
  });

  it("add one line to the vigilance, only when something was seen", async () => {
    meteoFrance({ applicationId: "test" });
    const withVigilance = () => {
      const store = new MemoryStore();
      void store.put("vigilance", { value: { emise: "2026-10-24T02:00:00Z", zones: {}, suivi: [] }, fetchedAt: NOW.getTime() });
      return new Cache(store, () => NOW.getTime());
    };
    cles({ firms: "key" });
    const r = body(await vigilanceMeteo(withVigilance(), undefined, NOW));
    expect(r.feux_detectes).toMatch(/^2 points chauds détectés par satellite ces dernières 24 h, le dernier près (?:du|de la|de l'|des|de) .+ \(Saint-Paul\) le 24\/10 à 06:30, confiance forte : détection satellite, faux positifs possibles, pas forcément un feu\. Vous voyez un feu \? Appelez le 18 ou le 112\. La carte : https:\/\/rundata\.re\/feux\./);
    vi.stubGlobal("fetch", async (url: string) => upstream(String(url), true));
    expect(body(await vigilanceMeteo(withVigilance(), undefined, NOW)).feux_detectes).toBeUndefined();
  });
});

describe("fires on the site", () => {
  const seen: feux.Feux = {
    satellites: ["NOAA-20"],
    detections: [
      { lat: -21.07, lon: 55.38, t: "2026-10-24T02:30:00Z", satellite: "NOAA-20", confiance: "forte", frp_mw: 12, lieu: "Le Maïdo", commune: "Saint-Paul" },
      { lat: -21.07, lon: 55.39, t: "2026-10-23T19:00:00Z", satellite: "NOAA-20", confiance: "faible", frp_mw: 2, lieu: "Le Maïdo", commune: "Saint-Paul" },
    ],
  };
  const sentiers = (f?: feux.Feux & { lu?: string }) => ({
    value: { resume: "", fermes_par_commune: [], routes_forestieres_fermees: [], a_savoir: [], sources: [], points: [], suivis: 351, randonnees: [], ...(f ? { feux: f } : {}) } as SentiersAnswer,
    fetchedAt: NOW,
    stale: false,
  });

  it("have their section on /sentiers, first when there are some, with the emergency numbers and the map's points", () => {
    const html = sentiersPage("https://rundata.re", sentiers({ ...seen, lu: "2026-10-24T04:00:00Z" }), NOW);
    expect(html).toContain('<h2 id="h-feux">Feux de végétation vus par satellite</h2>');
    expect(html).toContain("<p><b>Vous voyez un feu ? Appelez le 18 ou le 112.</b></p>");
    expect(html).toContain("Point chaud détecté près du Maïdo, le 24/10 à 06:30 · confiance forte");
    expect(html).toContain("Point chaud détecté près du Maïdo, le 23/10 à 23:00 · confiance faible");
    expect(html.indexOf('id="h-feux"')).toBeLessThan(html.indexOf('id="h-fermes"'));
    // The hot spot's triangle in brown-red (charter of the maps), drawn in the legend as on the map, then the sources.
    expect(html).toMatch(/<path class="sh" d="M[\d.]+ [\d.]+L[\d.]+ [\d.]+H[\d.]+Z" fill="#7c2d12"\/>/);
    expect(html).toContain('<path d="M0 -36L35 28H-35Z" fill="#7c2d12"/></svg>Point chaud détecté par satellite, pas forcément un feu.<span class="sr">\u00a0</span></span>');
    expect(html).toContain('<span class="mls">Carte de l&#39;ONF. Points chauds : données des satellites de la NASA, lues le 24/10 à 08:00.</span>');
    // Their place in the bubble only: written on the map, it was cut by the frame and laid over the crosses.
    expect(html).not.toMatch(/class="mn">Point chaud détecté/);
    expect(html).not.toContain("#e8590c");
  });

  it("lead from the map to their line, and each closed trail to its line on /sentiers", () => {
    const trail = { nom: "Sentier de la Glacière", lon: 55.42, lat: -21.05 };
    const s = sentiers(seen);
    s.value.points = [trail];
    // Across two communes, listed under each: one anchor, on the first.
    s.value.fermes_par_commune = [
      { commune: "Saint-Paul", sentiers_fermes: [{ sentier: trail.nom, cause: "éboulement" }] },
      { commune: "La Possession", sentiers_fermes: [{ sentier: trail.nom }] },
    ] as SentiersAnswer["fermes_par_commune"];
    const html = sentiersPage("https://rundata.re", s, NOW);
    expect(mapLinks(html).map((l) => l.href)).toEqual(["#t-sentier-de-la-glaciere", "#f-1", "#f-2"]);
    expect(mapLinks(html)[0].label).toBe("Sentier de la Glacière : sentier fermé, voir le détail");
    expect(mapLinks(html)[1].label).toMatch(/^Point chaud vu par satellite : Point chaud détecté près du Maïdo, le 24\/10 à 06:30 · confiance forte[^"]*, voir le détail$/);
    expect(deadAnchors(html)).toEqual([]);
    expect(doubleIds(html)).toEqual([]);

    cles({ firms: "key" });
    const page = feuxPage("https://rundata.re", { fires: { ...seen, fetchedAt: NOW }, sentiers: s }, NOW);
    expect(mapLinks(page).map((l) => l.href)).toEqual(["/sentiers#t-sentier-de-la-glaciere", "#f-1", "#f-2"]);
    // Out of the Tab order: the fires are listed below, and the closed trails reached by the link above the map.
    expect(tabStops(page)).toBe(0);
    const all = '<a href="/sentiers">Tous les sentiers fermés, commune par commune →</a>';
    expect(page.split(all)).toHaveLength(2);
    expect(page.indexOf(all)).toBeLessThan(page.indexOf('<svg class="map'));
    expect(deadAnchors(page)).toEqual([]);
    expect(doubleIds(page)).toEqual([]);
  });

  it("say a quiet day after the closed trails, and nothing at all without the key", () => {
    const quiet = sentiersPage("https://rundata.re", sentiers({ satellites: ["NOAA-20"], detections: [] }), NOW);
    expect(quiet).toContain("Aucun point chaud détecté par satellite ces dernières 24 h. Les nuages et les heures entre deux passages peuvent en masquer.");
    expect(quiet).toContain("Appelez le 18 ou le 112");
    expect(quiet.indexOf('id="h-feux"')).toBeGreaterThan(quiet.indexOf('id="h-fermes"'));
    const none = sentiersPage("https://rundata.re", sentiers(), NOW);
    expect(none).not.toContain("h-feux");
    expect(none).not.toContain("feux de végétation");
  });

  it("are on the commune's hiking tile, with the emergency numbers", () => {
    const hikes = { value: { randonnees: [], secteurs: [{ secteur: "Hauts de l'Ouest", communes: ["Saint-Paul"], sentiers: [{ k: "s1", nom: "Sentier du Maïdo", commune: "Saint-Paul", communes: ["Saint-Paul"], km: 3, etat: "ouvert", boucle: false, randonnees: [] }] }], lignes: [], fermes: 0, suivis: 1, sources: [], feux: seen } as RandonneesAnswer, fetchedAt: NOW, stale: false };
    const tile = communeHikes(pageOf("saint-paul")!, hikes, NOW)!;
    expect(tile.live!.detail).toMatch(/^2 points chauds détectés par satellite, le dernier le 24\/10 à 06:30 \(faux positifs possibles\) · <b>Vous voyez un feu \? Appelez le 18 ou le 112\.<\/b> · sur 1 dans la commune, d'après la carte de l'ONF/);
    // The map's date from the ONF, else when we read it.
    expect(communeHikes(pageOf("saint-paul")!, { ...hikes, value: { ...hikes.value, carte_mise_a_jour: "2026-10-27T05:00:00.000Z" } }, NOW)!.live!.detail).toMatch(/sur 1 dans la commune, d'après la carte de l'ONF du 27\/10$/);
    expect(communeHikes(pageOf("saint-paul")!, { ...hikes, value: { ...hikes.value, carte_lue: "2026-10-24T03:00:00.000Z" } }, NOW)!.live!.detail).toMatch(/d'après la carte de l'ONF lue le 24\/10$/);
    // A commune with no trail of the ONF still says its fire.
    const port = communeHikes(pageOf("le-port")!, { ...hikes, value: { ...hikes.value, feux: { satellites: [], detections: [{ ...seen.detections[0], commune: "Le Port" }] } } }, NOW)!;
    expect(port.live).toEqual({ valeur: "Point chaud", detail: "point chaud détecté par satellite le 24/10 à 06:30 (faux positifs possibles) · <b>Vous voyez un feu ? Appelez le 18 ou le 112.</b>" });
    expect(communeHikes(pageOf("le-port")!, { ...hikes, value: { ...hikes.value, feux: undefined } }, NOW)).toBeUndefined();
  });
});

describe("the fires' page", () => {
  const at = (t: string, lieu = "Le Maïdo"): feux.Detection => ({ lat: -21.07, lon: 55.38, t, satellite: "NOAA-20", confiance: "forte", frp_mw: 12, lieu, commune: "Saint-Paul" });
  const page = (path: string) => site(new Request(`https://rundata.re${path}`, { headers: { accept: "text/html" } }), cache(), () => {}, NOW);

  it("says how many, the newest and where, in its description, and never « 0 » when it could not see", () => {
    const two = { satellites: ["NOAA-20"], detections: [at("2026-10-24T02:30:00Z"), at("2026-10-23T19:00:00Z")] };
    expect(feuxDescription(two, NOW)).toBe("2 points chauds vus par satellite en 24 h à La Réunion (974), le dernier vu le 24/10 à 06:30 près du Maïdo. Faux positifs possibles. Un feu ? 18 ou 112.");
    expect(feuxDescription({ satellites: [], detections: [at("2026-10-23T19:00:00Z")] }, NOW)).toBe("1 point chaud vu par satellite en 24 h à La Réunion (974), le 23/10 à 23:00 près du Maïdo. Faux positifs possibles. Un feu ? 18 ou 112.");
    const long = feuxDescription({ satellites: [], detections: [at("2026-10-24T02:30:00Z", "Ravine des Chèvres et Grand Bassin du Bras de la Plaine"), at("2026-10-24T01:00:00Z")] }, NOW);
    expect(long).toBe("2 points chauds vus par satellite en 24 h à La Réunion (974), le dernier vu le 24/10 à 06:30. Faux positifs possibles. Un feu ? 18 ou 112.");
    // A quiet day with the time it was read: the preview stays in the message it was sent in.
    expect(feuxDescription({ satellites: ["NOAA-20"], detections: [], fetchedAt: NOW }, NOW)).toBe("Aucun point chaud détecté par satellite à La Réunion (974) dans les 24 h avant le 24/10 à 08:00. Les nuages peuvent en masquer. Un feu ? 18 ou 112.");
    expect(feuxDescription(null, NOW)).not.toMatch(/\b0\b|Aucun/);
  });

  it("without the key: says the detection is not active, stays out of the search engines and the sitemap", async () => {
    const html = await (await page("/feux"))!.text();
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain("La détection des feux par satellite n&#39;est pas encore active sur <span class=\"ident\">rundata.re</span>.");
    expect(html).toContain("<b>Vous voyez un feu\u00a0? Appelez le 18 ou le 112.</b>");
    expect(html).not.toMatch(/Aucun feu|0 feu/);
    expect(asked).toEqual([]);
    expect(await (await page("/sitemap.xml"))!.text()).not.toContain("/feux");
  });

  it("builds the closed trails for a robot or the pass that dates the pages, in a data center without their copy", async () => {
    cles({ firms: "key" });
    const visit = (c: Cache) => site(new Request("https://rundata.re/feux", { headers: { accept: "text/html" } }), c, () => {}, NOW);
    // A visitor: the page at once, the trails said loading, as before.
    expect(await (await visit(cache()))!.text()).toContain("L'état des sentiers se charge");
    // On copies (a search engine's robot, the pass of web/dates-releve.ts): never « se charge », which kept it undated.
    const { value: r } = await counted(200, () => (onCopy(), visit(cache())));
    const html = await r!.text();
    expect(html).not.toContain("L'état des sentiers se charge");
    expect(html).toMatch(/<h2 id="h-sentiers">Les sentiers fermés par l'ONF<\/h2>\s*<div class="card">(?!<p>L)/);
  });

  it("with it: the map, the list, the closed trails and the vigilance, worded for the site, and in the sitemap", async () => {
    cles({ firms: "key" });
    const r = (await page("/feux"))!;
    const html = await r.text();
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(html).toContain("<title>Feux de forêt\u00a0: détections satellite 24\u00a0h · La Réunion (974)</title>");
    expect(html).toContain('<h1>Feux de végétation à La Réunion, vus par satellite</h1>');
    expect(html).not.toContain("noindex");
    expect(html).toContain('<meta name="description" content="2 points chauds vus par satellite en 24\u00a0h à La Réunion (974), le dernier vu le 24/10 à\u00a006:30 près du Maïdo.');
    expect(html).toContain('<h2 id="h-feux">Les feux des dernières 24\u00a0h</h2>');
    expect(html).toContain("Point chaud détecté près du Maïdo");
    expect(html).toContain(`<h2 id="h-sentiers">Les sentiers fermés par l'ONF</h2>`);
    expect(html).toContain('<h2 id="h-vigilance">La vigilance Météo-France</h2>');
    expect(html).toContain("Votre IA, branchée sur les feux");
    // No question to an assistant on this emergency page (UX review, 04/11/2026): the connector, at its foot, stays.
    expect(html).not.toContain('class="askbox"');
    expect(html).toContain('fill="#7c2d12"/></svg>Point chaud détecté par satellite, pas forcément un feu.<span class="sr">\u00a0</span></span>');
    expect(html).toMatch(/<span class="mls">Croix\s: sentiers fermés par l&#39;ONF, pas des feux\. Points chauds\s: données des satellites de la NASA, lues le 24\/10 à\s08:00\.<\/span>/);
    // The first screen (wording validated on 06/11/2026): the hot spots of 24 hours, when they were read, what a satellite sees.
    expect(html).toContain('<p class="pill"><span class="dot"></span>Satellites de la NASA · 24\u00a0h</p>');
    expect(html).toContain("<div class=\"now\"><span class=\"big\">2</span><p>points chauds détectés par satellite dans les 24\u00a0h avant le 24/10 à\u00a008:00.</p></div>\n    <p>Un satellite voit des points chauds (feu, brûlage, toit très chaud), pas forcément des feux. Les nuages et les heures entre deux passages peuvent en cacher.</p>\n    <p class=\"lead\"><b>Vous voyez un feu\u00a0? Appelez le 18 ou le 112.</b></p>");
    expect(await (await page("/sitemap.xml"))!.text()).toContain("<loc>https://rundata.re/feux</loc>");
    // The satellites not answering: said, not kept.
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    const down = (await page("/feux"))!;
    expect(down.headers.get("cache-control")).toBe("no-store");
    const downHtml = await down.text();
    expect(downHtml).toContain("Le service de la NASA ne répond pas pour le moment\u00a0: rechargez la page dans quelques minutes.");
    expect(downHtml).toContain("<b>Vous voyez un feu\u00a0? Appelez le 18 ou le 112.</b>");
  });

  it("says the hot spots as a satellite sees them, none with « détecté par satellite », never « pas de feu »", () => {
    const read = { satellites: ["NOAA-20"], fetchedAt: NOW };
    expect(heroFeux({ ...read, detections: [] })).toEqual({ big: "Aucun point chaud", then: "détecté par satellite dans les 24 h avant le 24/10 à 08:00." });
    expect(heroFeux({ ...read, detections: [at("2026-10-24T02:30:00Z")] })).toEqual({ big: "1", then: "point chaud détecté par satellite dans les 24 h avant le 24/10 à 08:00." });
    expect(heroFeux({ ...read, detections: [at("2026-10-24T02:30:00Z"), at("2026-10-23T19:00:00Z")] })).toEqual({ big: "2", then: "points chauds détectés par satellite dans les 24 h avant le 24/10 à 08:00." });
    // A quiet day: « Aucun point chaud » in big, before the map; the legend says it again beside the crosses.
    cles({ firms: "key" });
    const quiet = feuxPage("https://rundata.re", { fires: { ...read, detections: [] }, sentiers: null }, NOW);
    expect(quiet).toMatch(/<div class="status"><p class="big">Aucun point chaud<\/p><p class="lead">détecté par satellite dans les 24\sh avant le 24\/10 à\s08:00\.<\/p><\/div>/);
    expect(quiet.indexOf('<p class="big">')).toBeLessThan(quiet.indexOf('<svg class="map'));
    expect(quiet).toMatch(/Croix\s: sentiers fermés par l&#39;ONF, pas des feux\. Aucun point chaud détecté par satellite \(données des satellites de la NASA, lues le 24\/10 à\s08:00\)\./);
    expect(quiet).not.toContain("Lu le");
  });

  it("is linked from /sentiers and from a commune's tile when there is a fire", () => {
    const f: feux.Feux = { satellites: ["NOAA-20"], detections: [at("2026-10-24T02:30:00Z")] };
    const s = { value: { resume: "", fermes_par_commune: [], routes_forestieres_fermees: [], a_savoir: [], sources: [], points: [], suivis: 1, randonnees: [], feux: f } as SentiersAnswer, fetchedAt: NOW, stale: false };
    expect(sentiersPage("https://rundata.re", s, NOW)).toContain('<a href="/feux">La carte des feux des dernières 24 h →</a>');
    const hikes = { value: { randonnees: [], secteurs: [], lignes: [], fermes: 0, suivis: 0, sources: [], feux: f } as RandonneesAnswer, fetchedAt: NOW, stale: false };
    expect(communeHikes(pageOf("saint-paul")!, hikes, NOW)!.foot).toBe('<a href="/feux">Voir la carte des feux →</a>');
  });

  it("never logs the key", async () => {
    cles({ firms: "secret-key" });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => {
      throw new Error(`failed ${url}`);
    });
    expect(await feux.feuxNow(cache(), NOW)).toBeNull();
    expect(errors).toHaveBeenCalled();
    expect(JSON.stringify(errors.mock.calls)).not.toContain("secret-key");
  });
});
