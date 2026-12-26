import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import type { HomeData, StationNow } from "../src/web/data.js";
import { apart, esc, H, inScript, KM, NOMS_SCRIPT, project, W } from "../src/web/map.js";
import {
  aheadOf,
  ago,
  ALT_PATH,
  badlyEnough,
  bands,
  bandsRows,
  blend,
  communeOf,
  daysOf,
  discR,
  fieldRows,
  gaugeField,
  GRIDS_KEPT,
  HACHURES_DITES,
  landBreeze,
  lapse,
  METEO_SCRIPT,
  momentAt,
  pace,
  PLUVIO_ALT_M,
  PLUVIO_ANCRE,
  PLUVIO_CREDIT_AM,
  PLUVIO_KM,
  PLUVIO_LEGENDE,
  pluvioLive,
  PLUVIO_MOT,
  pluvioBands,
  pluvioZone,
  prepPlan,
  RADAR_SOUS,
  rainPill,
  rejeuScript,
  rejeuScriptPath,
  meteoVariant,
  MARQUES_K,
  MER_X,
  MER_Y,
  shownAt,
  soften,
  softenRows,
  stationsMap,
  trailOf,
  veilRows,
  VENT_DE,
  ventDe,
  ventText,
  windAt,
  windPill,
} from "../src/web/meteo-carte.js";
import { METEOR_CREDIT, stationId } from "../src/web/pages.js";
import { meteoPage } from "../src/web/meteo-page.js";
import { MARGE } from "../src/web/pluie-radar.js";
import { CSS } from "../src/web/style.js";
import { site } from "../src/web/site.js";

const NOW = new Date("2026-10-22T05:30:00Z");
const at = "2026-10-22T05:18:00Z";

const st = (o: Partial<StationNow> & { nom: string }): StationNow => ({
  source: "meteofrance", lon: 55.5, lat: -21.1, altitude_m: 10, time: at, stale: false, ...o,
});

// Stations of the tour (named on the map) and others (dots), with and without each measure.
const GILLOT = st({ nom: "Saint-Denis Gillot (aéroport)", id: "97418110", lon: 55.528667, lat: -20.892167, altitude_m: 8, temperature: 27.9, vent: 18, direction: 70, rafales: 21, pluie_1h: 0 });
const PLAINE = st({ nom: "Plaine des Cafres", id: "97422440", lon: 55.572833, lat: -21.209167, altitude_m: 1560, temperature: 17.2, vent: 12, direction: 95, pluie_1h: 2.4 });
const BRAS_SEC = st({ nom: "Bras-Sec", id: "97422445", lon: 55.525167, lat: -21.205667, altitude_m: 1210, temperature: 19.1, pluie_1h: 0.4 });
const PLUVIO = st({ nom: "Bélouve", id: "97421260", lon: 55.5365, lat: -21.060833, altitude_m: 1500, pluie_1h: 0 });
const BALISE = st({ nom: "Balise du Port", source: "ffvl", id: "999", lon: 55.29, lat: -20.98, altitude_m: 20, vent: 22, direction: 200 });
const ALL = [GILLOT, PLAINE, BRAS_SEC, PLUVIO, BALISE];

const links = (html: string) => [...html.matchAll(/<a class="mk([^"]*)" href="([^"]+)"/g)].map((m) => ({ cls: m[1], href: m[2] }));

describe("the wind and the commune of a station", () => {
  it("says where the wind comes from in words, on 8 points, never abbreviated", () => {
    expect(ventText({ ...GILLOT, direction: 70 })).toBe("vent d'est 18 km/h, rafales 21 km/h");
    expect(ventText({ ...GILLOT, direction: 350, rafales: undefined })).toBe("vent du nord 18 km/h");
    expect(ventText({ ...GILLOT, direction: 225 })).toMatch(/^vent du sud-ouest /);
    expect(ventText({ ...GILLOT, direction: 270 })).toMatch(/^vent d'ouest /);
    // Calm: no direction measured, the speed alone.
    expect(ventText({ ...GILLOT, vent: 0, direction: undefined, rafales: undefined })).toBe("vent 0 km/h");
    expect(ventText(PLUVIO)).toBeUndefined();
  });

  it("says no direction it does not have, nor one for a calm: never « undefined » nor a north read from a null", () => {
    expect(ventDe(95, 12, VENT_DE)).toBe("d'est ");
    expect(ventDe(359, 12, VENT_DE)).toBe("du nord ");
    expect(ventDe(-45, 12, VENT_DE)).toBe("du nord-ouest ");
    for (const d of [undefined, null, Number.NaN, "variable"]) expect(ventDe(d, 12, VENT_DE)).toBe("");
    // A calm has no direction, even when a beacon gives one.
    expect(ventDe(90, 0, VENT_DE)).toBe("");
    expect(ventDe(90, undefined, VENT_DE)).toBe("");
    expect(ventText({ ...GILLOT, direction: null as never, rafales: undefined })).toBe("vent 18\u202fkm/h");
    expect(ventText({ ...GILLOT, direction: "variable" as never, rafales: undefined })).toBe("vent 18\u202fkm/h");
    expect(ventText({ ...BALISE, vent: 0 })).toBe("vent 0\u202fkm/h");
    expect(windPill({ ...GILLOT, direction: undefined })).not.toContain('class="ar"');
  });

  it("puts the wind and the rain of a tile in small pills, said in full to a screen reader and on hover", () => {
    const w = windPill(GILLOT);
    // An arrow where the wind goes: from 70°, towards 250°.
    expect(w).toContain(`style="transform:rotate(250deg)"`);
    expect(w).toContain(`18 km/h</span>`);
    expect(w).toContain(`<span class="sr">${esc("vent d'est 18 km/h, rafales 21 km/h")}</span>`);
    expect(windPill({ ...GILLOT, vent: 0, direction: undefined, rafales: undefined })).not.toContain("<svg");
    expect(windPill(PLUVIO)).toBe("");
    expect(rainPill(PLAINE)).toContain(`<span class="pl wet" title="${esc("2,4 mm de pluie dans l'heure")}">`);
    expect(rainPill(GILLOT)).toContain(`<span class="sr">${esc("pas de pluie mesurée depuis 1 h")}</span>`);
    expect(rainPill({ ...GILLOT, pluie_1h: undefined, pluie_6min: 0.2 })).toContain(esc("0,2\u202fmm de pluie ces 6 dernières minutes"));
    expect(rainPill(BALISE)).toBe("");
  });

  it("finds a Météo-France station's commune from its INSEE code, another's from the nearest Météo-France station", () => {
    expect(communeOf(GILLOT, ALL)).toBe("Sainte-Marie");
    expect(communeOf(PLAINE, ALL)).toBe("Le Tampon");
    expect(communeOf(PLUVIO, ALL)).toBe("Salazie");
    // The beacon has no INSEE code: Gillot, the nearest Météo-France station of the list, gives its commune.
    expect(communeOf(BALISE, [GILLOT, PLAINE, BALISE])).toBe("Sainte-Marie");
  });
});

describe("the map of every station on /meteo", () => {
  it("leads to /carte, its view of the weather now, under its legend", () => {
    expect(stationsMap(ALL)).toContain('<a class="wx-k" href="/carte#meteo">La météo avec les rivières, les sentiers et le volcan, sur une seule carte →</a></figcaption>');
  });

  it("draws one link per station for every measure, each to its row, hidden where the measure shown is missing", () => {
    const html = stationsMap(ALL);
    const l = links(html);
    expect(l.map((x) => x.href).sort()).toEqual(ALL.map((s) => `#${stationId(s.nom)}`).sort());
    expect(html).toContain("la dernière mesure de 5 des 5 stations météo, le 22/10 à 09:18");
    const of = (href: string) => l.find((x) => x.href === href)!.cls;
    expect(of("#st-plaine-des-cafres")).toBe(" has-t has-p has-v");
    expect(of("#st-belouve")).toBe(" has-p");
    // The wind beacon measures the wind alone: on the map under the wind only.
    expect(of(`#${stationId(BALISE.nom)}`)).toBe(" has-v");
    // The bubble's value for each measure, and the time and source said with the right agreement.
    expect(html).toContain(`data-tvt="${esc("17,2 °C")}"`);
    expect(html).toContain(`data-tvp="${esc("2,4 mm en 1 h")}"`);
    expect(html).toContain(`data-tvp="${esc("pas de pluie mesurée en 1 h")}"`);
    expect(html).toContain(`data-td="${esc("mesurée le 22/10 à 09:18 par Météo-France")}"`);
    expect(html).toContain(esc("Plaine des Cafres · 1 560 m : 17,2 °C, 2,4 mm en 1 h, vent d'est 12 km/h, mesures du 22/10 à 09:18 par Météo-France, voir le détail"));
    expect(ventText(PLAINE)).toBe("vent d'est 12\u202fkm/h");
    expect(html).toContain(`data-tvv="${esc(ventText(PLAINE)!)}"`);
  });

  it("animates the wind between the anemometers in the browser, with the measures on top, and says the movement is no measure", () => {
    const html = stationsMap(ALL);
    expect(html).toContain(`<label for="wxl-v">Vent</label>`);
    // Where each wind goes, in km/h along the map's x and y (y down): from 70°, Gillot's goes west and a little south.
    const [x, y] = project(GILLOT.lon, GILLOT.lat);
    const data = JSON.parse(html.match(/data-vent="([^"]+)"/)![1].replaceAll("&quot;", '"')) as number[][];
    expect(data).toHaveLength(3);
    const g = data.find((d) => d[0] === x && d[1] === y)!;
    expect(g[2]).toBeCloseTo(-18 * Math.sin((70 * Math.PI) / 180), 1);
    expect(g[3]).toBeCloseTo(18 * Math.cos((70 * Math.PI) / 180), 1);
    expect(g[2]).toBeLessThan(0);
    // Two canvases, the speed's veil and the particles, never a picture made in the page.
    expect(html).toContain(`<canvas class="flux" `);
    expect(html).not.toContain("data:");
    // The measure in a pill: an arrow where the wind goes (from 200°, towards 20°) and the speed.
    expect(html).toMatch(/<g class="sh l-v wv">[^]*?rotate\(20\)"\/><text [^>]*>22<\/text><\/g>/);
    expect(html).toContain("3 anémomètres, vent moyen mesuré en km/h, le plus récent le 22/10 à 09:18. La flèche montre où va le vent (un vent d'est vient de l'est). Entre les stations, le mouvement et les couleurs sont <b>estimés</b> à partir des stations voisines : ce n'est pas une mesure.");
    // The rain layer asks the radar's grid when first shown, with a place in its legend for what the radar sees.
    expect(html).toMatch(new RegExp(`<canvas class="voile" data-pluie="/meteo/pluie-radar.json\\?g=27" data-pz="[^"]+" data-alt="${ALT_PATH}" `));
    // The radar's legend first, then the rose zones': the radar's scale never read as theirs.
    expect(html).toContain(`Point blanc : pas de pluie mesurée. <span data-radar hidden></span> <span class="pz-now" hidden> En rose`);
    expect(html).toContain(`</a></span></span> <span class="rj-lg">`);
    // No anemometer: no tab, no canvas, no script data.
    expect(stationsMap([BALISE])).toContain("1 anémomètre, vent moyen");
    const calm = stationsMap([BRAS_SEC, PLUVIO]);
    expect(calm).not.toContain(`id="wxl-v"`);
    expect(calm).not.toContain("data-vent");
  });

  it("moves apart wind pills that would cover each other, each tied to its place, and leaves the others on theirs", () => {
    // Two anemometers 600 m apart, as Pointe des Trois-Bassins and the FFVL's beacon of the Trou d'Eau.
    const pointe = st({ nom: "Pointe des Trois-Bassins", lon: 55.2386, lat: -21.0978, vent: 5, direction: 120 });
    const trou = st({ nom: "Balise du Trou d'Eau", source: "ffvl", id: "1012", lon: 55.2441, lat: -21.1013, vent: 1, direction: 78 });
    const html = stationsMap([GILLOT, pointe, trou]);
    const rects = [...html.matchAll(/<g class="sh l-v wv"><rect x="([\d.-]+)" y="([\d.-]+)"/g)].map((m) => [+m[1] + 46, +m[2] + 24]);
    expect(rects).toHaveLength(3);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      expect(Math.abs(rects[i][0] - rects[j][0]) >= 96 || Math.abs(rects[i][1] - rects[j][1]) >= 48).toBe(true);
    }
    // Set aside, not one above the other: the room above and below stays for « Saint-Paul » on a phone.
    const [g0, g1] = project(GILLOT.lon, GILLOT.lat).map(Math.round);
    const moved = rects.filter(([x, y]) => x !== g0 || y !== g1);
    expect(moved).toHaveLength(2);
    expect(Math.abs(moved[0][0] - moved[1][0])).toBeGreaterThanOrEqual(96);
    // Gillot, alone, on its place; the two others each tied to theirs, under every pill, in the wind's layer only.
    expect(rects).toContainEqual(project(GILLOT.lon, GILLOT.lat).map(Math.round));
    const ties = html.match(/<g class="l-v wt" aria-hidden="true">(.*?)<\/g>/)![1];
    // A white line on a night edge, and a white dot on the place.
    expect(ties.match(/<line class="o" /g)).toHaveLength(2);
    expect(ties.match(/<line class="i" /g)).toHaveLength(2);
    for (const s of [pointe, trou]) expect(ties).toContain(`<circle cx="${project(s.lon, s.lat)[0]}" cy="${project(s.lon, s.lat)[1]}" r="9"/>`);
    expect(html.indexOf(`class="l-v wt"`)).toBeLessThan(html.indexOf(`class="sh l-v wv"`));
    expect(stationsMap(ALL)).not.toContain(`class="l-v wt"`);
    expect(CSS).toContain(".wxmap .wt .o{stroke:#0b1f36;");
    expect(CSS).toContain(".wxmap .wt .i{stroke:#fff;");
    // No name of a place on a line or a dot.
    expect(NOMS_SCRIPT).toContain(",.wt line,.wt circle\")");
  });

  it("moves apart rain discs with their figure that would cover each other, each tied to its place, the small dots left on theirs", () => {
    // Two rain gauges 600 m apart under a downpour, and a third with a little rain: a small dot without its figure.
    const a = st({ nom: "Pluviomètre A", id: "1", lon: 55.55, lat: -21.05, pluie_1h: 7.5 });
    const b = st({ nom: "Pluviomètre B", id: "2", lon: 55.555, lat: -21.052, pluie_1h: 6.9 });
    const c = st({ nom: "Pluviomètre C", id: "3", lon: 55.4, lat: -21.2, pluie_1h: 0.3 });
    const html = stationsMap([a, b, c]);
    const discs = [...html.matchAll(/<circle class="sh l-p" cx="([\d.-]+)" cy="([\d.-]+)" r="34"/g)].map((m) => [+m[1], +m[2]]);
    expect(discs).toHaveLength(2);
    // Their edges 16 units apart at least, as the home page's rounds (#607).
    expect(Math.hypot(discs[0][0] - discs[1][0], discs[0][1] - discs[1][1])).toBeGreaterThanOrEqual(68 + 16);
    // The figure moves with its disc.
    for (const [x, y] of discs) expect(html).toMatch(new RegExp(`<text class="mv l-p" x="${x}" y="${y + 11}">`));
    // The small dot on its place.
    const [cx, cy] = project(c.lon, c.lat);
    expect(html).toContain(`<circle class="sh l-p" cx="${cx}" cy="${cy}" r="17"`);
    // Each moved disc tied to its place, in the rain's layer only, under every disc.
    const ties = html.match(/<g class="l-p wt" aria-hidden="true">(.*?)<\/g>/)![1];
    expect(ties.match(/<line class="o" /g)).toHaveLength(2);
    for (const s of [a, b]) expect(ties).toContain(`<circle cx="${project(s.lon, s.lat)[0]}" cy="${project(s.lon, s.lat)[1]}" r="9"/>`);
    expect(html.indexOf(`class="l-p wt"`)).toBeLessThan(html.indexOf(`class="sh l-p"`));
    // Far from each other, no line.
    expect(stationsMap(ALL)).not.toContain(`class="l-p wt"`);
  });

  it("draws a figure of 4 characters or more at the same size, in a wider disc (« 12,3 »), set apart at its size", () => {
    const a = st({ nom: "Pluviomètre A", id: "1", lon: 55.45, lat: -21.05, pluie_1h: 12.3 });
    const b = st({ nom: "Pluviomètre B", id: "2", lon: 55.455, lat: -21.052, pluie_1h: 6.9 });
    const c = st({ nom: "Pluviomètre C", id: "3", lon: 55.35, lat: -21.2, pluie_1h: 104.5 });
    const html = stationsMap([a, b, c]);
    const disc = (v: string) => {
      const m = html.match(new RegExp(`<circle class="sh l-p" cx="([\\d.-]+)" cy="([\\d.-]+)" r="(\\d+)" fill="[^"]+"/><text class="mv l-p" x="([\\d.-]+)" y="([\\d.-]+)">${v}</text>`))!;
      expect(+m[4]).toBe(+m[1]);
      expect(+m[5]).toBe(+m[2] + 11);
      return { x: +m[1], y: +m[2], r: +m[3] };
    };
    const [da, db, dc] = [disc("12,3"), disc("6,9"), disc("104,5")];
    expect([da.r, db.r, dc.r]).toEqual([49, 34, 59]);
    // The figure never smaller: no size of its own.
    expect(html).not.toMatch(/class="mv l-p"[^>]*style=/);
    // Two neighbours 500 m apart, set apart by their own sizes, their edges 16 units apart at least.
    expect(Math.max(Math.abs(da.x - db.x) - da.r - db.r, Math.abs(da.y - db.y) - da.r - db.r)).toBeGreaterThanOrEqual(16);
    expect(discR()).toBe(17);
    expect(discR("6,2")).toBe(34);
    expect(discR("12,3")).toBe(49);
    expect(discR("−10°")).toBe(49);
  });

  it("leaves the rain's small dots free, the disc moved off them, unless it would then cover more", () => {
    // A disc of 4 characters with a small dot at 900 m and a dry gauge at 1 km: both left free, and so are their places,
    // each under its own dot (the two dots, 1,3 km apart, moved apart by less than their radius: nudge()).
    const a = st({ nom: "Pluviomètre A", id: "1", lon: 55.5, lat: -21.1, pluie_1h: 12.3 });
    const b = st({ nom: "Pluviomètre B", id: "2", lon: 55.508, lat: -21.1, pluie_1h: 0.3 });
    const c = st({ nom: "Pluviomètre C", id: "3", lon: 55.5, lat: -21.109, pluie_1h: 0 });
    const html = stationsMap([a, b, c]);
    const m = html.match(/<circle class="sh l-p" cx="([\d.-]+)" cy="([\d.-]+)" r="49"/)!;
    // On the page each mark is scaled by MARQUES_K about its station's place (--mk): compared where they are seen.
    const seen = (s: typeof a, x: number, y: number) => {
      const [x0, y0] = project(s.lon, s.lat);
      return [x0 + (x - x0) * MARQUES_K, y0 + (y - y0) * MARQUES_K];
    };
    const [dx, dy] = seen(a, +m[1], +m[2]);
    for (const s of [b, c]) {
      const [x0, y0] = project(s.lon, s.lat);
      const link = html.slice(html.indexOf(`href="#${stationId(s.nom)}"`));
      const [, x, y] = /<circle class="sh l-p" cx="([\d.-]+)" cy="([\d.-]+)" r="/.exec(link)!.map(Number);
      expect(Math.hypot(x - x0, y - y0), s.nom).toBeLessThanOrEqual(17);
      // The dot (19 with its edge), the disc's white edge and some air, all as large as seen: never touching (less a
      // unit seen, the places drawn rounded to the unit).
      const [sx, sy] = seen(s, x, y), gap = (49 + 25 - 1) * MARQUES_K;
      expect(Math.abs(dx - sx) >= gap || Math.abs(dy - sy) >= gap, s.nom).toBe(true);
    }
    // Without a dot to avoid, apart() is as it was: the other maps do not change.
    const one = [{ lon: 55.5, lat: -21.1, label: "", name: "a", round: true }];
    expect(apart(one)).toEqual([project(55.5, -21.1)]);
    expect(apart(one, [98], 1, [98], [[...project(55.508, -21.1), 19]])).not.toEqual([project(55.5, -21.1)]);
  });

  it("keeps a summit's name inside the frame and off the markers, else does not show it (« Piton de la Fournaise », « 3 070 m » at 1280)", () => {
    expect(NOMS_SCRIPT).toContain("inn=(b)=>b[0]>=vb.x+e&&");
    expect(NOMS_SCRIPT).toContain("free=(b)=>inn(b)&&");
    // Else a place inside the frame that covers no marker's shape (a disc, a pill), the fewest lines and dots; else no name.
    // A disc as a disc, not its square, and the name's own box less 1 px (a line of text is taller than its letters): a
    // name may stand by its side.
    expect(NOMS_SCRIPT).toContain("raw=(d)=>[B[0]+d[0]+u,B[1]+d[1]+u,B[2]+d[0]-u,B[3]+d[1]-u]");
    expect(NOMS_SCRIPT).toContain('if(e.matches(".mk .sh,.kt"))hard.push(e.tagName==="circle"?[b.x+b.width/2,b.y+b.height/2,b.width/2]:box(b,0))');
    expect(NOMS_SCRIPT).toContain("ok=ds.filter((d)=>inn(at2(d))&&!hard.some((o)=>cut(raw(d),o))),go=ds.find((d)=>free(at2(d)))||(ok.length?");
    expect(NOMS_SCRIPT).toContain('if(!go){ts.forEach((t)=>t.style.display="none");return}');
    // The summits' names only: the names of communes and places (the maps of the roads, of electricity…) are placed
    // after them, by code that reads none of it.
    const end = NOMS_SCRIPT.indexOf("busy.push(...marks)");
    expect(end).toBeGreaterThan(0);
    for (const w of ["hard", "cut(", "raw(", "ok=ds"]) expect(NOMS_SCRIPT.lastIndexOf(w)).toBeLessThan(end);
    // Shown again when the map changes, if a place is free then.
    expect(NOMS_SCRIPT).toContain('ts.forEach((t,i)=>{t.style.display="";');
  });

  it("lays the same marks out once per isolate, the wind pills of /meteo too, and hands each page its own copy of where they are", () => {
    // Twelve wind pills over the north coast, one width, as /meteo's from one copy to the next: the whole page's CPU went
    // to laying them out again at each view (some 400 ms, 23/12/2026).
    const winds = Array.from({ length: 12 }, (_, i) => ({ lon: 55.3 + i * 0.02, lat: -20.9 - (i % 3) * 0.01, label: "", name: `v${i}` }));
    const first = apart(winds, winds.map(() => 96), 3);
    first[0][0] = -1;
    const abs = vi.spyOn(Math, "abs");
    try {
      const again = apart(winds, winds.map(() => 96), 3);
      expect(abs).not.toHaveBeenCalled();
      expect(again[0][0]).not.toBe(-1);
      expect(again.slice(1)).toEqual(first.slice(1));
    } finally {
      abs.mockRestore();
    }
  });

  it("sets two pills on one place one above the other, unless asked to set them aside (the wind's)", () => {
    const two = [{ lon: 55.5, lat: -21.1, label: "", name: "a" }, { lon: 55.5, lat: -21.1, label: "", name: "b" }];
    const [a, b] = apart(two, [96, 96]);
    expect(a[0]).toBe(b[0]);
    const [c, d] = apart(two, [96, 96], 3);
    expect(c[1]).toBe(d[1]);
    expect(Math.abs(c[0] - d[0])).toBeGreaterThanOrEqual(96);
  });

  it("leaves a wind without its direction out of where the air goes, and keeps a calm in", () => {
    const sans = st({ nom: "Sans direction", lon: 55.4, lat: -21.0, vent: 14 });
    const calme = st({ nom: "Calme", lon: 55.6, lat: -21.3, vent: 0 });
    const html = stationsMap([GILLOT, sans, calme]);
    const data = JSON.parse(html.match(/data-vent="([^"]+)"/)![1].replaceAll("&quot;", '"')) as number[][];
    expect(data.map((d) => d.slice(0, 2))).toEqual([project(GILLOT.lon, GILLOT.lat), project(calme.lon, calme.lat)]);
    expect(data[1].slice(2)).toEqual([0, 0]);
    // Still a measure of the map and of its legend.
    expect(html).toContain("3 anémomètres, vent moyen");
    expect(html).toMatch(/<g class="sh l-v wv"><rect [^>]*\/><circle [^>]*\/><text [^>]*>14<\/text><\/g>/);
    // No direction at all: the measures without the movement.
    const seul = stationsMap([sans]);
    expect(seul).toContain(`id="wxl-v"`);
    expect(seul).not.toContain("data-vent");
  });

  describe("the land breeze, at night", () => {
    // 23:00 in La Réunion; 09:18 the morning before, by day.
    const NUIT = "2026-10-22T19:00:00Z";
    const cote = (nom: string, lon: number, lat: number, direction: number, o: Partial<StationNow> = {}) => st({ nom, lon, lat, altitude_m: 10, vent: 8, direction, time: NUIT, ...o });
    // Each coast's wind goes to its sea: the north's from 160°, the east's from 230°, the south's from 10°; the west's, from 40°, along its coast.
    const nuit = [cote("Nord", 55.53, -20.89, 160), cote("Est", 55.71, -21.03, 230), cote("Sud", 55.42, -21.32, 10), cote("Ouest", 55.29, -20.94, 40)];
    const breeze = " La nuit, l'air descend des pentes vers la mer (brise de terre). ";

    it("is said when the coast's winds go to the sea on two sides of the island at least", () => {
      expect(landBreeze(nuit)).toBe(true);
      expect(stationsMap(nuit)).toContain(`(un vent d'est vient de l'est).${breeze}Entre les stations`);
      expect(landBreeze(nuit.slice(1, 3))).toBe(true);
    });

    it("is not said by day, nor on one side alone: the trade wind blows to the western sea", () => {
      expect(landBreeze(nuit.map((s) => ({ ...s, time: at })))).toBe(false);
      expect(stationsMap(nuit.map((s) => ({ ...s, time: at })))).not.toContain("brise de terre");
      // The trade wind at night, from 110°: on the east, north and south coasts it comes from the sea or along them.
      const alize = nuit.map((s) => ({ ...s, direction: 110 }));
      expect(landBreeze(alize)).toBe(false);
      expect(landBreeze(nuit.slice(2))).toBe(false);
    });

    it("counts the coast's live winds only: not the heights, an old measure, a calm or a wind without its direction", () => {
      const [n, e, s] = nuit;
      expect(landBreeze([n, { ...e, altitude_m: 1500 }])).toBe(false);
      expect(landBreeze([n, { ...e, stale: true }])).toBe(false);
      expect(landBreeze([n, { ...e, vent: 0 }])).toBe(false);
      expect(landBreeze([n, { ...e, direction: undefined }])).toBe(false);
      // Most of a side's: one wind to the sea against two from it is not the side's.
      expect(landBreeze([n, e, cote("Est 2", 55.7, -21.0, 70), cote("Est 3", 55.72, -21.06, 90)])).toBe(false);
      expect(landBreeze([n, e, s, cote("Est 2", 55.7, -21.0, 70)])).toBe(true);
    });
  });

  it("writes the values of the tour's stations only, the others as dots told by the bubble", () => {
    const html = stationsMap(ALL);
    expect(html).toContain(`<text class="mv l-t" `);
    expect(html).toMatch(/<text class="mv l-t" [^>]*>28°<\/text>/);
    expect(html).toMatch(/<text class="mv l-t" [^>]*>17°<\/text>/);
    expect(html).not.toMatch(/<text class="mv l-t" [^>]*>19°<\/text>/);
    // Rain of 1 mm or more is written everywhere; less, at a station of the tour only.
    expect(html).toMatch(/<text class="mv l-p" [^>]*>2,4<\/text>/);
    expect(html).not.toMatch(/<text class="mv l-p" [^>]*>0,4<\/text>/);
  });

  it("estimates between the stations in the browser, from the temperatures measured and the altitudes' file, and says it is no measure", () => {
    const html = stationsMap(ALL);
    // The stations with a temperature only: x, y on the map, altitude, temperature.
    const data = [GILLOT, PLAINE, BRAS_SEC].map((s) => [...project(s.lon, s.lat), s.altitude_m, s.temperature]);
    expect(html).toContain(`data-voile="${esc(JSON.stringify(data))}"`);
    expect(html).toContain(`data-alt="${ALT_PATH}"`);
    expect(existsSync(new URL(`../public${ALT_PATH}`, import.meta.url))).toBe(true);
    // A canvas, never a picture made in the page: the site's policy allows none (img-src 'self').
    expect(html).toContain(`<canvas class="voile" `);
    expect(html).not.toContain("data:");
    // The legend's words are the page's own, written as they are (no value of a source in them).
    expect(html).toContain("Température mesurée sous abri à 3 des 5\u00a0stations, la plus récente le 22/10 à 09:18. Entre les stations, les couleurs sont <b>estimées selon l'altitude</b> : ce n'est pas une mesure.");
  });

  it("says one station in the singular, and leaves out the tab of a measure no station has", () => {
    const html = stationsMap([PLAINE, { ...BRAS_SEC, pluie_1h: undefined }]);
    expect(html).toContain("1 pluviomètre, pluie de la dernière heure");
    const rainOnly = stationsMap([PLUVIO]);
    expect(rainOnly).not.toContain(`id="wxl-t"`);
    expect(rainOnly).toContain(`<input type="radio" name="wxl" id="wxl-p" class="on" checked>`);
    expect(stationsMap([GILLOT])).toContain(`<input type="radio" name="wxl" id="wxl-t" class="on" checked>`);
  });

  it("says the rain of the last 6 minutes in the legend, while no station has the hour yet; the tab « Pluie » either way", () => {
    const hour = stationsMap(ALL);
    expect(hour).toContain(`<label for="wxl-p">Pluie</label>`);
    expect(hour).toContain("4 pluviomètres, pluie de la dernière heure en mm, la plus récente le 22/10 à 09:18. Point blanc : pas de pluie mesurée.");
    const six = stationsMap(ALL.map((s) => ({ ...s, pluie_6min: s.pluie_1h, pluie_1h: undefined })));
    expect(six).toContain(`<label for="wxl-p">Pluie</label>`);
    expect(six).not.toContain("Pluie 6");
    expect(six).toContain("4 pluviomètres, pluie des 6 dernières minutes seulement, en mm, la plus récente le 22/10 à 09:18 : l'heure complète n'est pas encore disponible.");
    expect(six).toContain(`data-tvp="${esc("2,4\u202fmm ces 6 dernières minutes")}"`);
  });
});

describe("the page /meteo with every station", () => {
  const home = (toutes?: StationNow[]): HomeData => ({
    stations: [GILLOT, PLAINE], toutes, sources: [], indisponibles: [],
    mer: [{ nom: "Plage de Boucan Canot", valeur: 25.4, jour: "2026-10-21", distance_km: 2 }],
  });
  const page = (toutes?: StationNow[]) => meteoPage("https://rundata.re", { value: home(toutes), fetchedAt: NOW, stale: false }, NOW);

  it("draws the rose zones live too, with their hour, gives the radar and the rain gauges a box each, ticked, and says how they are worked out", () => {
    const html = stationsMap(ALL);
    // The official rain gauges of the newest time, in the map's units, with their mm and altitude.
    const pz = JSON.parse(html.match(/data-pz="([^"]+)"/)![1].replace(/&quot;/g, '"')) as number[][];
    expect(pz).toHaveLength(4);
    expect(pz).toContainEqual([...project(PLAINE.lon, PLAINE.lat).map((x) => Math.round(x * 10) / 10), 2.4, 1560]);
    // Their legend with the hour's ends, in La Réunion's time (05:18Z is 09:18), and the link to the FAQ, hidden until drawn.
    expect(html).toContain(`<span class="pz-now" hidden> En rose\u00a0: la pluie de 08:18–09:18 autour des pluviomètres de Météo-France`);
    // The site's rule for hours: minutes as « 08:18 », a whole hour as « 2 h », a span with no space around its dash.
    expect(pluvioLive("2026-11-15T23:00:00Z")).toContain("la pluie de 2\u00a0h–3\u00a0h autour");
    expect(html).toContain(`<span data-radar hidden></span> <span class="pz-now" hidden>`);
    expect(html).toContain(`<a href="#h-zones-roses">Comment c&#39;est calculé →</a></span></span>`);
    // Every gauge of the newest time dry: nothing, even with rain an hour before.
    expect(stationsMap([GILLOT, PLUVIO])).not.toContain("data-pz=");
    expect(stationsMap([GILLOT, { ...PLAINE, time: "2026-10-22T04:18:00Z" }])).not.toContain("pz-now");
    // The two boxes, on the rain's tab only; there without a rain gauge too, the radar's layer being always there.
    expect(html).toContain(`<div class="wxchk wxpv" data-js hidden><label class="amchk"><input type="checkbox" id="wx-rd" checked> Radar</label><label class="amchk"><input type="checkbox" id="wx-pv" checked> Pluviomètres</label></div>`);
    expect(stationsMap([BALISE])).toContain("wx-rd");
    expect(CSS).toContain(".wxpv{justify-content:flex-start}.wxmap:not(:has(#wxl-p:checked)) .wxpv{display:none}");
    expect(CSS).toContain(".wxmap:not(.rj-g):has(#wx-rd:not(:checked)) :is(.l-p [data-pluie],.l-p .flux,[data-radar],.lg-p .gp){display:none}");
    expect(CSS).toContain(".wxmap.rj-g:has(#wx-pv:not(:checked)) .l-p :is([data-pluie],.flux){display:none}");
    expect(CSS).toContain(".lg-p :is(.pz-now,.rj-pz){display:block;margin-top:.4rem}.wxmap:has(#wx-pv:not(:checked)) :is(.pvz,.pz-now,.rj-pz){display:none}.wxmap.rejeu:not(.rj-fin) .pvl{display:none}");
    // Live, drawn as in the replay once the land's grid is read, again at each size; in the replay, the word and the
    // legend follow the boxes.
    expect(METEO_SCRIPT).toContain(`plZone=${pluvioZone},plBands=${pluvioBands}`);
    expect(METEO_SCRIPT).toContain(`if(PLD.length)land().then(rose,()=>{});`);
    expect(METEO_SCRIPT).toContain(`paint();rose();`);
    expect(() => new Function(METEO_SCRIPT)).not.toThrow();
    const js = rejeuScript();
    expect(js).toContain(`const R=K.p.length>0&&ck("wx-rd"),G=K.g.length>0&&ck("wx-pv");s.hidden=!R&&!G;`);
    expect(js).toContain(`else if(!pR){w=pV&&BA(d)!=="7j"?"pluviomètres":"";`);
    expect(js).toContain(`a.href="#h-zones-roses";a.textContent="Comment c'est calculé →";`);
    // In the replay too, the rose zones' legend after the radar's.
    expect(js).toContain(`else sp.append(" "+PZL+" ",a);el.append(sp)}return PZO};`);
    expect(js).toContain(`for(const id of["wx-rd","wx-pv"]){const i=document.getElementById(id);if(i)i.addEventListener("change",()=>{if(J){sayP();show()}})}`);
    expect(() => new Function(js)).not.toThrow();
    // The FAQ's question, with its anchor, in the page and its FAQPage.
    const p = page(ALL);
    expect(p).toContain(`<h4 id="h-zones-roses">Comment sont calculées les zones roses de la pluie\u00a0?</h4><p>Les zones roses estiment la pluie de l'heure affichée autour des pluviomètres de Météo-France, et des stations amateur quand la case «\u00a0Stations amateur\u00a0» est cochée. Chaque pluviomètre compte jusqu'à 5\u00a0km`);
    expect(p).toContain(`C'est une estimation, qui peut se tromper\u00a0:`);
    expect(PLUVIO_ANCRE).toBe("h-zones-roses");
    expect(p).toContain(`"name":"Comment sont calculées les zones roses de la pluie\u00a0?"`);
  });

  it("adds the amateur stations' rain to the rose zones once their box is ticked, with their legend and the association's credit", () => {
    // MétéoR-OI's station at 05:14, 4 minutes from the rain gauges' newest time; another 20 minutes off is left out.
    const am = (o: Partial<StationNow> & { nom: string }) => st({ source: "meteor_oi", amateur: true, ...o });
    const TBL = am({ nom: "École du Tremblet", id: "TBL105", lon: 55.8, lat: -21.32, altitude_m: 105, pluie_1h: 8.9, time: "2026-10-22T05:14:00Z" });
    const OLD = am({ nom: "Terre Rouge", id: "TRG170", lon: 55.51, lat: -21.34, altitude_m: 170, pluie_1h: 3, time: "2026-10-22T04:58:00Z" });
    const html = stationsMap([...ALL, TBL, OLD]);
    const pzAm = JSON.parse(html.match(/data-pz-am="([^"]+)"/)![1].replace(/&quot;/g, '"')) as number[][];
    expect(pzAm).toEqual([[...project(55.8, -21.32).map((x) => Math.round(x * 10) / 10), 8.9, 105]]);
    // The legend, official or with them as the box says (lg-of, lg-am), the credit as the association asked, its link.
    expect(html).toContain(`<span class="pz-now" hidden> <span class="lg-of">En rose\u00a0: la pluie de 08:18–09:18 autour des pluviomètres de Météo-France qui en ont mesuré`);
    expect(html).toContain(`<span class="lg-am">En rose\u00a0: la pluie de 08:18–09:18 autour des pluviomètres de Météo-France et des stations amateur qui en ont mesuré, jusqu&#39;à 5\u00a0km, avec un ton par force de pluie, comme pour le radar. Elle n&#39;est mesurée qu&#39;au pluviomètre ou à la station\u00a0: autour, c&#39;est une estimation. Données\u00a0: <a href="https://www.meteor-oi.re`);
    expect(PLUVIO_CREDIT_AM).toBe(METEOR_CREDIT.replace("Données :", "Données\u00a0:"));
    expect(html).toContain(`${PLUVIO_CREDIT_AM}.</span> <a href="#h-zones-roses">Comment c&#39;est calculé →</a></span>`);
    // Every official rain gauge dry, an amateur station wet: the zones are written, for the box.
    const dry = stationsMap([GILLOT, { ...PLUVIO, time: at }, TBL]);
    expect(dry).toContain("data-pz=");
    expect(dry).toContain("data-pz-am=");
    // Without them, as before.
    expect(stationsMap(ALL)).not.toContain("data-pz-am");
    expect(stationsMap(ALL)).not.toContain("lg-am\">En rose");
    // Live: their points added while the box is ticked, each way worked out once, drawn again when it changes.
    expect(METEO_SCRIPT).toContain(`PLA=pr.dataset.pzAm?JSON.parse(pr.dataset.pzAm):[],PLB=document.getElementById("wx-am")`);
    expect(METEO_SCRIPT).toContain(`plZone(PLD.concat(am?PLA:[])`);
    expect(METEO_SCRIPT).toContain(`if(PLN)PLN.hidden=!z;`);
    expect(METEO_SCRIPT).toContain(`if(PLA.length&&PLB)PLB.addEventListener("change",rose);`);
    expect(() => new Function(METEO_SCRIPT)).not.toThrow();
    // In the replay, the file's am the same way, with their legend and the credit built of links.
    const js = rejeuScript();
    expect(js).toContain(`for(const s of st.concat(pzA()))`);
    expect(js).toContain(`SA=J.heures&&J.heures.am||[];`);
    expect(js).toContain(`if(pa)sp.append(" "+PZLA+" Données\u00a0: ",ln("https://www.meteor-oi.re`);
    expect(js).toContain(`{const i=document.getElementById("wx-am");if(i)i.addEventListener("change",()=>{if(J&&SA.length){PZG.clear();PZI.clear();PZK="";show()}})}`);
    expect(() => new Function(js)).not.toThrow();
    // The FAQ says that their hour can be 10 minutes off.
    expect(page(ALL)).toContain(`Celle d'une station amateur peut être décalée de 10\u00a0minutes au plus\u00a0: sa pluie de 06:08 à 07:08, par exemple, compte pour 6\u00a0h–7\u00a0h. C'est une estimation`);
  });

  it("puts the map at the top, the stations' list in the middle, the sea and the forecasts below", () => {
    const html = page(ALL);
    const map = html.indexOf(`<figure class="card mapcard airmap wxmap">`);
    const list = html.indexOf(`<div class="stgroupes" id="stl">`);
    const sea = html.indexOf(`id="h-mer"`);
    const forecast = html.indexOf(`id="h-communes"`);
    expect(map).toBeGreaterThan(0);
    expect(html.indexOf('<div class="wrap corps">')).toBeGreaterThan(map);
    expect(list).toBeGreaterThan(map);
    expect(sea).toBeGreaterThan(list);
    expect(forecast).toBeGreaterThan(sea);
    // The map's full screen: its block, the tabs' bar the button joins, its script after the map.
    expect(html).toContain(`<div class="wxbox"><figure class="card mapcard airmap wxmap"><div class="wxbar"><div class="tabs aqtabs"`);
    const pe = html.indexOf('className="pe-b"');
    expect(pe).toBeGreaterThan(map);
    expect(html.slice(pe - 2000, pe)).toContain('"boite":".wxbox","carte":".wxmap","barre":".wxbar","panneau":[],"legende":".wxmap\\u003efigcaption"');
    expect(html.match(/<li class="st tgt"/g)).toHaveLength(5);
    expect(html).toContain(esc("Les 5 stations, de la côte aux sommets"));
    expect(html).toContain("Pour chaque commune, les cirques, le volcan et les plages : la mesure de la station qui représente le mieux le lieu (proche, à une altitude voisine, du même versant) et la prévision sur 7 jours, aujourd'hui compris");
    // Both under one licence, written once after them.
    expect(html).toContain(esc("IGN, RGE ALTI, pour les altitudes des couleurs estimées, Météo-France, lame d'eau radar, pour la pluie estimée (Licence Ouverte 2.0)"));
    // The replay bar (the validated words): hidden without a script, no length chosen, its script asked on a first touch.
    expect(html).toContain(`<div class="rj" data-rejeu="${rejeuScriptPath()}" data-fin="${ALL.reduce((m, x) => (x.time > m ? x.time : m), "")}" hidden><div class="tabs" role="radiogroup" aria-labelledby="rjd-n"><span class="tabs-n" id="rjd-n">Revoir :</span>` +
      `<input type="radio" name="rjd" id="rjd-6h" value="6h"><label for="rjd-6h">6\u00a0h</label><input type="radio" name="rjd" id="rjd-24h" value="24h"><label for="rjd-24h">24\u00a0h</label>` +
      `<input type="radio" name="rjd" id="rjd-7j" value="7j"><label for="rjd-7j">7\u00a0jours</label></div><button type="button" class="rj-b" aria-label="Lire les 6\u00a0dernières heures">▶ Lire</button>` +
      `<button type="button" class="rj-v" aria-label="Vitesse de lecture\u00a0: ×1">×1</button>` +
      `<input type="range" min="0" max="1" step="any" value="1" aria-label="Moment affiché sur la carte" hidden>` +
      `<label class="rj-plus"><input type="checkbox"> Plus d'images</label><select class="rj-j" aria-label="Choisir un jour" hidden><option value="">Choisir un jour</option></select><span class="rj-q" hidden></span>` +
      `<span class="rj-ko" hidden>L'historique n'a pas pu être chargé : la carte reste sur la dernière mesure. <button type="button">Réessayer</button></span><span class="sr" aria-live="polite"></span></div>`);
    // In the bottom left corner of the frame with the sea (-216, 1112), at the marks' size (MARQUES_K, 1.2).
    expect(html).toContain(`<g class="rj-st"></g><g class="rj-t" aria-hidden="true"><text class="rj-d" x="-187" y="975"></text><text class="rj-h" x="-187" y="1052"></text><text class="rj-s" x="-187" y="1100"></text></g>`);
    expect([-MER_X, H + MER_Y, MARQUES_K]).toEqual([-216, 1112, 1.2]);
    // A replay legend for each layer, the temperatures' too.
    expect(html.match(/<span class="lg lg-[tpv](?: on)?"><span class="lg-now">/g)).toHaveLength(3);
    expect(html.match(/<span class="rj-lg"><\/span>/g)).toHaveLength(3);
    // The bar just under the map, before the legends: on a phone, the map and the slider in one screen.
    expect(html.indexOf('<figcaption class="note"><div class="rj"')).toBeGreaterThan(0);
  });

  it("folds the list by micro-region, each fold with its count and its temperatures; filters and sorts it, with its script on /meteo alone", () => {
    const many = Array.from({ length: 14 }, (_, i) => st({ nom: `Station ${String.fromCharCode(65 + i)}`, id: `974111${String(i).padStart(2, "0")}`, altitude_m: i * 100, temperature: 25 - i / 2 }));
    const html = page(many);
    expect(html).toContain(`<div class="stgroupes" id="stl"><details class="pli stz" data-r="Nord"><summary><h3>Nord</h3> <span class="stzn">10\u00a0stations, de 20,5\u202f°C à 25\u202f°C</span></summary><ul class="stations">`);
    expect(html).toContain(`<details class="pli stz" data-r="Les Hauts"><summary><h3>Les Hauts, à 1\u202f000\u202fm et plus</h3> <span class="stzn">4\u00a0stations, de 18,5\u202f°C à 20\u202f°C</span></summary>`);
    expect(html).not.toMatch(/Voir les \d+ stations/);
    expect(html).toContain(`<button type="button" id="stp">La station la plus proche de moi</button>`);
    // Next to the button, the promise already made on the other pages that use the position.
    expect(html).toContain(`<span id="stpm" role="status"></span></p><p class="note stpn">Votre position ne quitte pas votre appareil.</p>`);
    // The station found marked like a link's target, still with no motion when the reader asks for none.
    expect(CSS).toContain(".stations li.stv{scroll-margin-top:5.5rem;animation:tgt 2.4s ease-out}");
    // The message brought into view under the sticky header; said again in the station's row when both do not fit.
    expect(CSS).toContain(".sttools .stp{scroll-margin-top:5.5rem}");
    expect(CSS).toContain(".stations li .stvd{display:block;font-size:.9rem;color:var(--muted)}");
    // The message « La plus proche : X, à N km » on its own line under the button, a little space once it says something.
    expect(CSS).toContain(".sttools #stpm{display:block}.sttools #stpm:not(:empty){margin-top:.3rem}");
    // A phone on its side (under 30em high): the header no longer sticks, so no room kept for it above a target.
    expect(CSS).toContain("@media (max-height:29.99em){header.top{position:relative}html{scroll-padding-top:.5rem}:is(.tgt,.stations li.stv,.sttools .stp,html #alertes-precedentes){scroll-margin-top:0}}");
    // The page rule for the previous alerts on /volcan (one id) comes later in the sheet: the phone-on-its-side rule must still win, by coming after it or by weighing more.
    const couche = CSS.indexOf("@media (max-height:29.99em){");
    const alertes = CSS.lastIndexOf("#alertes-precedentes{scroll-margin-top");
    const cibles = /@media \(max-height:29\.99em\)\{[^@]*?:is\(([^)]*)\)\{scroll-margin-top:0\}/.exec(CSS)?.[1] ?? "";
    expect(alertes).toBeGreaterThan(-1);
    expect(couche > alertes || cibles.split(",").includes("html #alertes-precedentes")).toBe(true);
    expect(CSS).toContain("@media (prefers-reduced-motion:reduce){.tgt:target,.stations li.stv{animation:none;box-shadow:0 0 0 3px var(--accent)}}");
    expect(html).toContain(`<span id="sttri">Trier par</span>`);
    expect(html.split(METEO_SCRIPT)).toHaveLength(2);
    // « Comment lire cette page » and the questions folded, their words still in the page.
    expect(html).toContain(`<details class="pli"><summary><h2 id="h-lire-faq">Comment lire cette page et questions fréquentes</h2></summary>`);
    expect(html).toContain(`<h3 id="h-lire">Comment lire cette page</h3>`);
    expect(html).toContain(`<h3 id="h-faq">Questions fréquentes</h3>`);
    // On a wide screen, the text on the left stays at the top, whatever the caption under the map holds during a replay.
    expect(html).toContain(`<div class="wrap intro haut">`);
    expect(CSS).toContain(`@media (min-width:58rem){.intro{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr)}.intro.haut{align-items:start}}`);
    expect(() => new Function(METEO_SCRIPT)).not.toThrow();
    // What the radar sees, said by the script once its grid has come: rain, none, or an image too old to show.
    expect(METEO_SCRIPT).toContain(`"En couleur\u00a0: la pluie estimée par le radar de Météo-France "+at_(j.fin)+"\u00a0; "+fo()`);
    // One colour a class, the same in both themes, from blue to red: the legend says which way.
    expect(METEO_SCRIPT).toContain(`const fo=()=>"du bleu pour la pluie faible au rouge pour la plus forte.";`);
    expect(METEO_SCRIPT).toContain(`"Le radar de Météo-France ne voit pas de pluie "+at_(j.fin)+"."`);
    expect(METEO_SCRIPT).toContain(`" et n'est pas affichée."`);
    // The hatches' sentence comes after a hatched square, styled by the page, which ties it to the hatches on the map.
    expect(METEO_SCRIPT).toContain(`w.append(i,"\u00a0"+BW);el.append(" ",w,bad.slice(BW.length+1))`);
    expect(METEO_SCRIPT).toContain(`BW="Hachures",BAD=" "+BW+"\u00a0: zones que le radar voit mal, où la pluie peut être manquée."`);
    // Said from 100 land cells seen badly only (the validated choice, 2/11/2026); the hatches are drawn from the first.
    expect(HACHURES_DITES).toBe(100);
    expect(METEO_SCRIPT).toContain(`bad=enough(L,j.mal_vu,${HACHURES_DITES})?BAD:"";`);
    // 300 cells, the first 200 on land: sea cells seen badly do not count.
    const land = Uint8Array.from({ length: 300 }, (_, k) => (k < 200 ? 1 : 0));
    const mal = (onLand: number) => "1".repeat(onLand) + "0".repeat(200 - onLand) + "1".repeat(100);
    expect(badlyEnough(land, mal(99), HACHURES_DITES)).toBe(false);
    expect(badlyEnough(land, mal(100), HACHURES_DITES)).toBe(true);
    expect(badlyEnough(land, mal(0), 1)).toBe(false);
    expect(badlyEnough(land, mal(1), 1)).toBe(true);
    expect(CSS).toContain(".wxmap .hsw{");
    expect(CSS).not.toContain(".hsv");
    // The radar's scale before the sentence, from its first class to its last: one colour a class, the same in both
    // themes (26/12/2026), four blues getting deeper, then the warm colours, red last (« the radar's colours » below).
    const TI: string[][] = JSON.parse(METEO_SCRIPT.match(/const TI=(\[\[[^\]]*\],\[[^\]]*\]\])/)![1]);
    const sum = (c: string) => [1, 3, 5].reduce((n, i) => n + parseInt(c.slice(i, i + 2), 16), 0);
    for (const t of TI) {
      expect(t).toHaveLength(8);
      expect(t).toEqual(TI[0]);
      for (const c of t.slice(0, 4)) expect(parseInt(c.slice(5, 7), 16)).toBeGreaterThan(Math.max(parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16)));
      for (let i = 1; i < 4; i++) expect(sum(t[i]) < sum(t[i - 1])).toBe(true);
      for (let i = 5; i < 8; i++) expect(sum(t[i]) < sum(t[i - 1])).toBe(true);
    }
    const KA: number[][][] = JSON.parse(METEO_SCRIPT.match(/KA=(\[\[\[.*?\]\]\])/)![1]);
    for (const t of KA) expect(t.map((c) => c[3])).toEqual(Array(8).fill(1));
    expect(METEO_SCRIPT).toContain(`SC=["0,1\u202fmm\\u002fh","plus de 32\u202fmm\\u002fh"]`);
    // On its own line, above the sentence.
    expect(METEO_SCRIPT).toContain(`s.className="lgs lgr"`);
    expect(CSS).toContain(".wxmap .lgr{display:flex;");
    expect(METEO_SCRIPT).toContain(`if(t.startsWith("En couleur"))el.prepend(scale(mm))`);
    // More drops as it rains harder, about ten times more in the strongest class than in the lightest.
    expect(METEO_SCRIPT).toContain(`DN=[3,4,6,8,12,16,23,32]`);
    expect(METEO_SCRIPT).toContain(`Wt=[0,...DN]`);
    for (const words of [`"hier à "`, `b.textContent="Chargement…"`, `b.textContent="▶ Lire"`]) {
      expect(METEO_SCRIPT).toContain(words);
    }
    // The replay's own script is not in the page: it is asked on a first touch of the bar.
    expect(METEO_SCRIPT).not.toContain("❚❚ Pause");
    expect(CSS).toContain(".wxmap.rejeu:not(.rj-fin) :is(.lg-now,.sts,.mtip){display:none}");
    expect(CSS).toContain("@media (prefers-reduced-motion:reduce){.wxmap :is(.rj-b,.rj-v){display:none}}");
  });

  it("dates a measure of another day in the list, and says it old", () => {
    const html = page([GILLOT, { ...BRAS_SEC, time: "2026-10-21T15:00:00Z" }]);
    expect(html).toContain(`<span class="when"><span class="sr">mesurée le\u00a0</span>21/10 <span class="sr">à\u00a0</span>19:00 (ancienne)</span>`);
  });

  it("gives today's day too to a screen reader and to a page read as text, the time alone seen", () => {
    const html = page([GILLOT, BRAS_SEC]);
    expect(html).toContain(`<span class="when"><span class="sr">mesurée le 22/10 à\u00a0</span>09:18</span>`);
    expect(html).not.toMatch(/<span class="when">\d\d:\d\d/);
  });

  it("keeps the former page for a copy made before every station was kept", () => {
    const html = page(undefined);
    expect(html).not.toContain("wxmap");
    expect(html).toContain(esc("La mer au large"));
    expect(html).not.toContain(METEO_SCRIPT);
  });
});

describe("the map's layers in Safari", () => {
  // In a foreignObject, Safari paints what has a layer of its own (a positioned element, a canvas drawn on the
  // graphics card) unscaled, below and right of the map, over the legend and the text (iPhone, 29/10).
  it("stacks a layer's canvases without positioning them", () => {
    const rules = [...CSS.replace(/\/\*[^]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => /\.wxmap [^,]*(\.vt|canvas|\.voile|\.flux)/.test(sel));
    expect(rules.map(([, sel]) => sel.trim())).toEqual(expect.arrayContaining([".wxmap .vt", ".wxmap .vt canvas", ".wxmap .voile"]));
    for (const [, sel, body] of rules) expect(`${sel.trim()} ${body}`).not.toMatch(/position:|transform|will-change/);
    expect(CSS).toContain(".wxmap .vt{display:grid;grid-template:100%/100%;");
  });

  it("draws the map's canvases by the processor, the canvases made off the page alone otherwise", () => {
    expect(METEO_SCRIPT).toContain(`const c2d=(c)=>c.getContext("2d",{willReadFrequently:true});`);
    expect(METEO_SCRIPT.match(/c2d\(/g)!.length).toBeGreaterThanOrEqual(5);
    for (const line of METEO_SCRIPT.split("\n")) {
      for (const [, canvas] of line.matchAll(/(\w+)\.getContext\("2d"\)/g)) expect(line).toContain(`${canvas}=document.createElement("canvas")`);
    }
  });
});

describe("the station bubble on /meteo's map", () => {
  it("is placed against the map's figure, which is its containing block (not the page's top)", () => {
    const html = stationsMap([st({ nom: "Le Port", temperature: 26.5 })]);
    // The script computes the bubble's left and top from its parent's box: the figure.
    expect(html).toMatch(/^<figure class="card mapcard airmap wxmap">[\s\S]*<a class="mtip" data-mtip[\s\S]*<\/figure>$/);
    expect(CSS).toContain(".wxmap{position:relative}");
  });
});

describe("the replay bar's own script", () => {
  it("is served at its address, kept a year there, a script the page's policy lets run ('self')", async () => {
    const get = (p: string) => site(new Request(`https://rundata.re${p}`), new Cache(new MemoryStore()), () => {});
    const res = (await get(rejeuScriptPath()))!;
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await res.text()).toBe(rejeuScript());
    // Another version's address (a copy of the page kept offline) gets today's for a few minutes only.
    expect((await get("/meteo/rejeu-ancien.js"))!.headers.get("cache-control")).toBe("public, max-age=300");
    expect(rejeuScriptPath()).toMatch(/^\/meteo\/rejeu-\w+\.js$/);
  });

  it("says the validated words, plays in 12 s (24 s over 24 hours and 7 days), and never says « temps réel » nor « prévision »", () => {
    const js = rejeuScript();
    expect(() => new Function(js)).not.toThrow();
    for (const words of [`"❚❚ Pause"`, `"↻ Relire"`, `"▶ Lire"`, `"Mettre en pause"`, `"Relire"`, `"Chargement…"`, `"Lire la journée du "`, `"Lire les 24 dernières heures"`, `"Lire les 7 derniers jours"`,
      `w="mesuré"`, `w="estimé"`, `w="estimé par radar"`, `", pluie estimée par le radar"`, `", pluie estimée par le radar entre ses images de "+hmm(r.a.t)+" et de "+hmm(r.z.t)`, `w="dernière mesure"`, `", estimé entre les mesures de "+hmm(r.a.t)+" et de "+hmm(r.z.t)`, `w="estimé entre les pluviomètres"`, `", estimée entre les pluviomètres"`,
      `"Historique gardé depuis le "+dm(S)+" à "+hmm(S)+"."`, `". Pas d'image radar de "`, `PL={"6h":12000,"24h":24000,"7j":24000,"24h+":54000,"7j+":96000,"jour":54000}`,
      `"Température sous abri de "+x+" de Météo-France, une mesure par heure.`, `" de Météo-France, une mesure par heure. Entre eux, le mouvement et les couleurs sont estimés : ce n'est pas une mesure. Les aéroports et les balises de vent ne sont pas dans ce rejeu."`,
      `.lg-now .lgs`]) {
      expect(js).toContain(words);
    }
    expect(js).not.toMatch(/temps r[ée]el|prévision/i);
    // The data it is given (the stations named on the map, the colours) cannot close a script.
    expect(js).not.toContain("</");
  });
});

describe("the rain's animation and its replay", () => {
  // The frames a loop draws at the rAF times given, and how far each moves (k, in frames of 1/30 s), as STEP does.
  const frames = (times: number[], fps?: number) => {
    let last = 0,
      nx = 0;
    const out: number[] = [];
    for (const t of times) {
      const p = pace(t, last, nx, fps);
      if (!p) continue;
      out.push(p[0]);
      nx = p[1];
      last = t;
    }
    return out;
  };
  const loop = METEO_SCRIPT.match(/const pace=([^]*?),loop=\(t\)=>\{raf=requestAnimationFrame\(loop\);(.*?)o\.frame\(k\)\};/)!;
  const tick = rejeuScript().match(/const pace=([^]*?),tick=\(t\)=>\{raf=requestAnimationFrame\(tick\);const was=last;(.*?)const dt=/)!;

  it("draws 30 frames a second on a 60 Hz screen never quite even, a 120 Hz one and a capture stepped at 1/30 s", () => {
    // The animations and the replay step alike, with pace as its text, as frames() does.
    expect(tick[1]).toBe(loop[1]);
    expect(tick[2]).toBe("const p=pace(t,last,nx,FD);if(!p)return;const k=p[0];nx=p[1];last=t;");
    expect(loop[1]).toBe(String(pace));
    expect(loop[2]).toBe("const p=pace(t,last,nx);if(!p)return;const k=p[0];nx=p[1];last=t;");
    // The functions taken as their text need nothing of the module around them.
    expect(METEO_SCRIPT + rejeuScript()).not.toContain("__name");
    // 60 Hz, each frame up to 0.6 ms early or late: every other one, never two skipped (a frame at 32 ms at least made 15).
    const jitter = Array.from({ length: 600 }, (_, i) => 1000 + (i * 1000) / 60 + (i % 2 ? -0.6 : 0.6) * ((i * 7) % 3 === 0 ? 1 : -1));
    const k60 = frames(jitter);
    expect(k60.length).toBeGreaterThanOrEqual(299);
    expect(k60.length).toBeLessThanOrEqual(301);
    for (const k of k60.slice(1)) expect(k).toBeCloseTo(1, 1);
    expect(frames(Array.from({ length: 1200 }, (_, i) => 1000 + (i * 1000) / 120)).length).toBe(300);
    // Stepped at exactly 1/30 s, as the Reel's capture does: every step a frame, each moving one frame.
    const stepped = frames(Array.from({ length: 300 }, (_, i) => 1000 + (i * 1000) / 30));
    expect(stepped).toHaveLength(300);
    for (const k of stepped.slice(1)) expect(k).toBeCloseTo(1, 6);
    // A late frame moves things as far as the time gone by, never more than 100 ms' worth.
    expect(frames([1000, 1100])[1]).toBeCloseTo(3, 6);
    expect(frames([1000, 2000])[1]).toBeCloseTo(3, 6);
  });

  it("draws the replay 60 frames a second for a device that keeps up: every frame of a 60 Hz screen, every other of a 120 Hz one", () => {
    // 60 Hz, each frame up to 0.6 ms early or late: every one, each moving half a frame of 1/30 s.
    const jitter = Array.from({ length: 600 }, (_, i) => 1000 + (i * 1000) / 60 + (i % 2 ? -0.6 : 0.6) * ((i * 7) % 3 === 0 ? 1 : -1));
    const k60 = frames(jitter, 60);
    expect(k60).toHaveLength(600);
    for (const k of k60.slice(1)) expect(k).toBeCloseTo(0.5, 1);
    // 120 Hz, as an iPhone's screen: 60 a second, never 120.
    expect(frames(Array.from({ length: 1200 }, (_, i) => 1000 + (i * 1000) / 120), 60)).toHaveLength(600);
    // Every 1/30 s, 30: never more than the screen gives.
    expect(frames(Array.from({ length: 300 }, (_, i) => 1000 + (i * 1000) / 30), 60)).toHaveLength(300);
    const js = rejeuScript();
    // 60 for a device that keeps up with IMAGES_FAST and with 60 frames a second at the time each took; 30 at every play's start.
    expect(js).toContain(`FD=!D6&&IM>7&&keepsUp(CW,slow,V*ips("p")/kk(ips("p"),IM,NR()),0.6,25,60)?60:30}return IM};`);
    expect(js).toContain(`PN++;FD=30;FW.length=0;`);
    // Fewer than 50 drawn a second over the last 30 frames: 30 for the rest of the visit; fewer than 25, 7 images too.
    expect(js).toContain(`if(FW.length===30){const s=FW.reduce((a,b)=>a+b,0);if(s>30e3/25){DN=true;IM=7;FD=30}else if(FD>30&&s>30e3/50){FD=30;D6=true}}`);
  });

  it("keeps the drops falling when the replay's image changes, born in each of the two faded by its share", () => {
    // Drops born in the image drawn, or in one of the two, as much as it shows.
    expect(METEO_SCRIPT).toContain(`s=Z&&Z.n&&(!A.n||Math.random()<f)?Z:A`);
    expect(METEO_SCRIPT).toContain(`P=[dist(A),dist(Z),f]`);
    // An image that changes draws the layer again and moves no drop; only rain after none starts the animation, and a
    // still picture is drawn again with its image for those who ask for less motion.
    expect(METEO_SCRIPT).toContain(`const turn=(was,nw)=>{if(cw)paint();if(!was&&moving()||nw&&calm())o.again()}`);
    expect(METEO_SCRIPT.match(/mix:\(a,z,f,el,gr,tr,wm,nx\)=>\{[^\n]*/)![0]).not.toContain("o.again");
    // A drop at its end is born again, or leaves when the rain wants fewer; those lacking come a tenth at a time.
    expect(METEO_SCRIPT).toContain(`if((p.a+=k)>p.m){if(ds.length>n||!born(p))ds.splice(i,1)}`);
    expect(METEO_SCRIPT).toContain(`Math.ceil(n/10)`);
    // The two images faded added, each by its share (fadeOf, test/pluie-mouvement.test.ts): no dip half way.
    expect(METEO_SCRIPT).toContain(`else{const e=fadeOf(mx[2]);\nx.globalCompositeOperation="lighter";x.globalAlpha=1-e;x.drawImage(cv(mx[0]),0,0);x.globalAlpha=e;`);
  });

  it("keeps the same legend under the map for the whole replay, the time being on the map", () => {
    // The user, 01/11/2026: « garde le même texte pour la légende, c'est inutile de changer le texte selon l'image ».
    // Written once for the file played; the images drawn without a word.
    expect(rejeuScript()).toContain(`const lp=lg("p");if(lp)lp.replaceChildren();sayP();`);
    expect(rejeuScript()).toContain(`if(R||G)RJ.p.say(s,{r:R,de:R&&K.p.some((k)=>k.e.de),g:G,wm:rm?0:wm(),pannes:R?[...new Set(K.p.flatMap((k)=>k.e.pannes||[]))]:[]})};`);
    expect(METEO_SCRIPT).not.toContain(`say_(n,`);
    expect(METEO_SCRIPT).toContain(`gap:(e,el,gr)=>{if(ok(gr))empty(gr.w,gr.h)},`);
    expect(METEO_SCRIPT).toContain(`clear:()=>{if(d)empty(d.w,d.h)},`);
    // The hatches, how long they linger; the radars out of order at some point of the play; the drops, for every hour.
    expect(METEO_SCRIPT).toContain(`" "+BW+"\u00a0: zones que le radar a mal vues"+(o.wm?" "+ago(o.wm):"")+", où la pluie peut être manquée.",(o.pannes.length?" "+radars(o.pannes,1):"")+" "+gd(1))`);
    expect(METEO_SCRIPT).toContain(`+" en défaut"+(part?" pendant une partie du rejeu":"")+", selon`);
    // A gap in the radar's images, said under the time on the map.
    expect(rejeuScript()).toContain(`else if(r&&r.gap){w="pas d'image radar";said+=". Pas d'image radar de "`);
    // Said only where the rain cannot fade across the hole, or nothing follows it; an image missed, faded across, and said
    // between which images when paused (playing, the word stays put: no word blinking at every image missed).
    expect(rejeuScript()).toContain(`const r=at("p"),h=TR.find(([a,z])=>T>a&&T<z&&(!r||z>K.p[K.p.length-1].t));if(h){once("g"+h[0],()=>RJ.p.gap(h[2],el,gr));return{gap:h}}`);
    expect(rejeuScript()).toContain(`else if(r&&l==="p"&&r.a&&TR.some(([a,z])=>a>=r.a.t&&z<=r.z.t)){const x="entre les images radar de "+hmm(r.a.t)+" et de "+hmm(r.z.t);w=playing?"estimé par radar":x;said+=", pluie "+x}`);
  });

  it("writes both dates when the hours shown cross midnight in La Réunion, on the map", () => {
    const at = (d: number, h: number, m: number) => Date.UTC(2026, 9, d, h - 4, m);
    // 23 h 15 – 0 h 15 in the night of 31/10 to 01/11 (01/11 at 06:36, on an iPhone): never « 01/11 » alone.
    expect(daysOf(at(31, 23, 15), at(32, 0, 15), false)).toBe("31/10 – 01/11");
    // Within a day, one date; over 7 days, with the day of the week; a moment, its own date.
    expect(daysOf(at(31, 14, 15), at(31, 15, 15), false)).toBe("31/10");
    expect(daysOf(at(31, 22, 0), at(32, 1, 0), true)).toBe("sam. 31/10 – dim. 01/11");
    expect(daysOf(0, at(31, 10, 45), false)).toBe("31/10");
    expect(rejeuScript()).toContain(`days=${daysOf};`);
    expect(rejeuScript()).toContain(`hd.textContent=d!=="6h"||dm(S)!==dm(E)?days(!end&&de,t,BA(d)==="7j"||d==="jour"):"";`);
  });

  it("writes the time of a radar image during the replay, never a minute between two, the next one from half way", () => {
    const shown = shownAt;
    expect(rejeuScript()).toContain(`const shown=${shownAt},days=${daysOf};`);
    const at = (h: number, m: number) => Date.UTC(2026, 9, 31, h - 4, m);
    const a = { t: at(10, 45) }, z = { t: at(10, 50) };
    // 10:46, 10:47 and 10:47:29 show the image of 10:45; 10:47:30 and after, the one of 10:50, which the legend names then.
    for (const m of [46, 47, 47.49]) expect(shown(at(10, m), { a, z, f: (m - 45) / 5 }, "p")).toBe(a.t);
    for (const m of [47.5, 48, 49.9]) expect(shown(at(10, m), { a, z, f: (m - 45) / 5 }, "p")).toBe(z.t);
    expect(rejeuScript()).toContain(`t=end?E:shown(T,r,l)`);
    expect(rejeuScript()).toContain(`trail(shown(T,r,l)),wm(),nxt(r.z))`);
    expect(METEO_SCRIPT).toContain(`n=f<.5?A:Z`);
    // On an image, its time; between two hours of the stations, the moment, said « estimé ».
    expect(shown(at(10, 46), { m: a }, "p")).toBe(a.t);
    expect(shown(at(10, 20), { a: { t: at(10, 0) }, z: { t: at(11, 0) }, f: 1 / 3 }, "t")).toBe(at(10, 20));
  });

  it("spreads the radar's cells smoothly, never in steps, and veils where the radars see badly", () => {
    expect(METEO_SCRIPT).toContain(`tg.drawImage(t,0,0,j.w,j.h,0,0,t.width,t.height)`);
    expect(METEO_SCRIPT).toContain(`softenRows(q.b.data,q.s,W,H,1,q.p,q.r,r)`);
    expect(METEO_SCRIPT).toContain(`c.fillStyle="rgba(255,255,255,.3)"`);
    // Every 12 px, twice the hatches' former spacing, their dark line darker than at first (the user, 31/10/2026).
    expect(METEO_SCRIPT).toContain(`t.width=t.height=12`);
    expect(METEO_SCRIPT).toContain(`["rgba(11,31,54,.62)",1.4,0]`);
  });

  it("lets where the radars saw badly linger during a play, fading over two seconds of it, and says how long before the time shown", () => {
    const at = (m: number) => m * 6e4, W = 60;
    // As the replay's script does: TRAIL of the play, an hour of radar over 6 hours; none for less motion.
    expect(rejeuScript()).toContain(`const keep=${trailOf},tw=()=>d==="6h"?DU[d]*TRAIL/PL[d]:d==="24h+"||d==="jour"?36e5:0,trail=(s)=>rm||!tw()?null:keep(sub("p"),T,s,tw()),wm=`);
    expect(rejeuScript()).toContain(`TRAIL=2000`);
    expect((216e5 * 2000) / 12000).toBe(at(W));
    const trail = (T: number, s: number) => trailOf(IMG.map((m) => ({ t: at(m), e: m })), T, s, at(W)) as [number, number][];
    // And as the rain's script does, each image's grid where the radars saw badly.
    expect(METEO_SCRIPT).toContain(`const blend=${blend},veils=(A,Z,f,tr)=>{const za=bad(Z);if(!O||O.length!==za.length)O=new Float32Array(za.length);
return blend(bad(A),za,A===Z,f,tr&&tr.map(([j,w])=>[bad(j),w]),O)};`);
    type G = { a: number[] };
    const bad = (g: G) => Object.assign(Float32Array.from(g.a), { z: !g.a.some(Boolean) });
    const veils = (A: G, Z: G, f: number, tr: [G, number][] | null) =>
      blend(bad(A), bad(Z), A === Z, f, tr && tr.map(([j, w]): [ReturnType<typeof bad>, number] => [bad(j), w]), new Float32Array(A.a.length));
    // An image of the radar every 5 minutes, each seeing badly in its own cell alone (cell n for the image at 5n).
    const IMG = Array.from({ length: 25 }, (_, n) => n * 5);
    const grid = (m: number) => ({ a: IMG.map((x) => (x === m ? 1 : 0)) });
    // The trail at 62 min, its time shown 60: the images of the hour before 60, each from 1 at its time down to 0.
    const t62 = trail(at(62), at(60))!;
    expect(t62.map(([e]) => e)).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]);
    for (const [e, w] of t62) expect(w).toBeCloseTo(1 - (62 - e) / W, 6);
    // A whole play, frame by frame: a zone is on the map only if the radar saw it badly on an image of the hour before
    // the time shown, that time in (wording validated on 31/10/2026); and the zone of the image shown is all there.
    for (let T = at(2); T < at(120); T += 6e4 / 7) {
      const i = Math.floor(T / at(5)), a = IMG[i] * 6e4, z = IMG[i + 1] * 6e4, f = (T - a) / (z - a);
      const s = shownAt(T, { a: { t: a }, z: { t: z }, f }, "p");
      const O = veils(grid(IMG[i]), grid(IMG[i + 1]), f, trail(T, s).map(([e, w]): [G, number] => [grid(e), w]));
      IMG.forEach((m, n) => {
        const v = O ? O[n] : 0;
        if (v > 0) expect(at(m) <= s && at(m) > s - at(W)).toBe(true);
        if (at(m) === s && T - s < at(W)) expect(v).toBeGreaterThan(0);
      });
    }
    // Without a trail (less motion), the two images faded.
    const near = (got: Float32Array, want: number[]) => expect([...got]).toEqual(want.map((v) => expect.closeTo(v, 6)));
    const A = { a: [1, 0, 0] }, Z = { a: [0, 1, 0] }, old = { a: [0, 0, 1] };
    near(veils(A, Z, 0.25, null)!, [0.75, 0.25, 0]);
    near(veils(A, Z, 0.75, [[old, 0.4], [A, 0.9]])!, [0.9, 0.5, 0.4]);
    near(veils(Z, Z, 0, [[A, 0.5]])!, [0.5, 1, 0]);
    expect(veils({ a: [0, 0, 0] }, { a: [0, 0, 0] }, 0.5, [[{ a: [0, 0, 0] }, 1]])).toBeNull();
    // The legend says how long before the time shown (the validated words, a no-break space between figure and unit).
    expect(METEO_SCRIPT).toContain(`const ago=${ago};`);
    expect([30, 60, 120, 240].map(ago)).toEqual(["au cours des 30\u00a0minutes précédentes", "au cours de l'heure précédente", "au cours des 2\u00a0heures précédentes", "au cours des 4\u00a0heures précédentes"]);
  });
});

describe("the rain's edges, its drops and the wind", () => {
  // An image of w by h pixels whose red is each pixel's value.
  const img = (red: number[]) => Uint8ClampedArray.from(red.flatMap((r) => [r, 0, 0, 255]));
  const PAL = [[100, 150, 230, 0.6], [20, 40, 130, 0.9]], EDGE = [10, 30, 80, 1];

  it("draws the rain in clear-cut blues, a line of ink around it, nothing outside", () => {
    // A row from dry to heavy, a step of 28 (the radar's class times 28) every 4 pixels.
    const red = [0, 0, 0, 0, 7, 14, 21, 28, 35, 42, 49, 56, 56, 56, 56];
    const o = bands(img(red), new Uint8ClampedArray(red.length * 4), red.length, 1, PAL, EDGE, 28, 0.5);
    const px = (i: number) => [...o.slice(i * 4, i * 4 + 4)];
    // Outside the rain (under half the first class), nothing; where it starts, the line, its outer side half seen;
    // then the blue of each class, never between two.
    for (const i of [0, 1, 2, 3, 4]) expect(px(i)[3]).toBe(0);
    expect(px(5)).toEqual([...EDGE.slice(0, 3), 128]);
    expect(px(8)).toEqual([100, 150, 230, 153]);
    expect(px(13)).toEqual([20, 40, 130, 230]);
    // From 0.4 of the first class, the rain starts sooner: its line more seen there.
    expect(bands(img(red), new Uint8ClampedArray(red.length * 4), red.length, 1, PAL, EDGE, 28, 0.4)[5 * 4 + 3]).toBeGreaterThan(200);
    expect(METEO_SCRIPT).toContain(`const bands=${bands},soften=${soften};`);
    // No inner named function in what the page embeds: the build would wrap it in a helper the page does not have.
    for (const m of ["M1", "M2", "M3"] as const) expect(meteoVariant(m)).not.toContain("__name");
    expect(rejeuScript()).not.toContain("__name");
    expect(METEO_SCRIPT).toContain(`bandsRows(q.s,q.o.data,cw,ch,KA[dk?1:0],[...INK[dk?1:0],1],28,0.4,q.y,y)`);
  });

  it("rounds the radar's cells before cutting them, a lone cell kept", () => {
    // A lone cell of the first class spread 4 times, smoothly (a peak 4 pixels wide each way): blurred, its middle stays
    // over where the rain starts (0.4 of the class), its corners fall under.
    const w = 13, red = Array.from({ length: w * w }, (_, k) => 28 * Math.max(0, 1 - Math.abs((k % w) - 6) / 4) * Math.max(0, 1 - Math.abs(((k / w) | 0) - 6) / 4));
    const a = soften(img(red), w, w, 1);
    expect(a[(6 * w + 6) * 4]).toBeGreaterThan(28 * 0.4);
    expect(a[(6 * w + 6) * 4]).toBeLessThan(28);
    expect(a[(4 * w + 4) * 4]).toBeLessThan(28 * 0.4);
    expect(a[(6 * w + 6) * 4 + 3]).toBe(255);
  });

  it("leans each drop with the wind of the anemometers less than 15 km away, and lets it fall straight without one", () => {
    const ws = [[100, 100, -20, 0], [130, 100, -10, 10]];
    // Next to the first anemometer, its wind; 40 units away, both; past the reach, none: straight down.
    expect(windAt(100, 100, ws, 50)![0]).toBeCloseTo(-20, 0);
    const mid = windAt(115, 100, ws, 50)!;
    expect(mid[0]).toBeCloseTo(-15, 5);
    expect(mid[1]).toBeCloseTo(5, 5);
    expect(windAt(400, 400, ws, 50)).toBeNull();
    expect(METEO_SCRIPT).toContain(`const wat=${windAt};`);
    // The drops over the sea too: the canvas runs past the island by the radar's margin on each side (MER_X, MER_Y).
    expect(METEO_SCRIPT).toContain(`wat(p.x*${W + 2 * MER_X}/cw-${MER_X},p.y*${H + 2 * MER_Y}/ch-${MER_Y},WS,`);
    expect(METEO_SCRIPT).toMatch(/wat\(p\.x\*\d+(\.\d+)?\/cw-\d+(\.\d+)?,p\.y\*\d+(\.\d+)?\/ch-\d+(\.\d+)?,WS,\d+(\.\d+)?\)/);
    // M1: down the screen, leaning 0.75° a km/h of east-west wind, 30° at most, the way the wind goes; straight without one.
    const m1 = meteoVariant("M1");
    expect(m1).toContain(`const t=w?Math.min(30,Math.abs(w[0])*0.75)*Math.PI/180:0;p.dx=w?Math.sign(w[0])*Math.sin(t):0;p.dy=Math.cos(t)`);
    // Each drop drawn back along its way, from where it is.
    expect(m1).not.toContain(`if(q>=2)`);
    expect(METEO_SCRIPT).toContain(`g.moveTo(p.x,p.y);g.lineTo(p.x-p.dx*p.l,p.y-p.dy*p.l)`);
    expect(METEO_SCRIPT).toContain(`p.x+=p.dx*p.v*k;p.y+=p.dy*p.v*k`);
    // M2 (the page's) and M3, seen from above: the way the wind goes, north or south too, in 16 directions, from 2 km/h;
    // faster as it blows harder. M3 a splash where a tenth of them end.
    const m3 = meteoVariant("M3");
    for (const s of [METEO_SCRIPT, m3]) expect(s).toContain(`p.v=(30+30*Math.min(q,50)/50)/30;if(q>=2){const s=Math.PI*2/16,a=Math.round(Math.atan2(w[1],w[0])/s)*s;p.dx=Math.cos(a);p.dy=Math.sin(a)}else{p.dx=0;p.dy=1}};`);
    expect(m3).toContain(`SP.push({x:p.x,y:p.y,a:0});if(ds.length>n||!born(p))ds.splice(i,1)`);
    expect(METEO_SCRIPT).not.toContain("SP.push");
    // In the replay, the anemometers of the image's hour.
    expect(rejeuScript()).toContain(`RJ.p.wind(b?(b.i<0?RJ.v&&RJ.v.live:sx("v",b.i)):null,b&&b.t)`);
    expect(METEO_SCRIPT).toContain(`back:()=>{const was=moving();mx=null;WS=WL;`);
  });

  it("halves the drops on a phone whose frames take over 30 ms, then holds them still", () => {
    // The median of 30 frames: over 30 ms, half the drops; again, none move (the map's own frames stop too).
    expect(METEO_SCRIPT).toContain(`FT.push(performance.now()-t0);if(FT.length===30){FT.sort((a,b)=>a-b);if(FT[15]>30){QF=QF===1?.5:0;if(!QF)o.again()}FT=[]}`);
    expect(METEO_SCRIPT).toContain(`Math.round(n*cw*ch/(A.j.w*A.j.h)/1e4*QF)`);
    expect(METEO_SCRIPT).toContain(`const moving=()=>!hush()&&QF>0&&`);
  });

  it("stops the drops with a button, and leaves them out of the replay in the variant without", () => {
    expect(METEO_SCRIPT).toContain(`className="gp";gl();gb.addEventListener("click",()=>{stop=!stop;gl();o.again()})`);
    expect(METEO_SCRIPT).toContain(`hush=()=>!true&&!!RJ.on`);
    expect(meteoVariant("M2", false)).toContain(`hush=()=>!false&&!!RJ.on`);
  });

  it("says what the drops show and the wind they follow, in the validated words; none when they are left out", () => {
    const words = (verb: string) => `const gd=(all)=>(all?!true:hush())?"":"Les gouttes sont un effet visuel\u00a0: plus la pluie est forte, plus elles sont nombreuses et grosses"+(all?", et elles ${verb} dans le sens du vent estimé d'après les anémomètres de Météo-France les plus proches, mesuré chaque heure. Loin de tout anémomètre, ou quand le vent de l'heure n'est pas connu, elles tombent droit.":WT==null?". Le vent de cette heure n'est pas connu\u00a0: elles tombent droit.":
", et elles ${verb} dans le sens du vent estimé d'après les anémomètres "+(WT==="live"?"les plus proches, à leur dernière mesure.":"de Météo-France les plus proches, à "+hm(new Date(WT).toISOString())+".")+" Loin de tout anémomètre, elles tombent droit.");`;
    expect(METEO_SCRIPT).toContain(words("vont"));
    expect(meteoVariant("M1")).toContain(words("penchent"));
    // A replay without drops does not speak of them.
    expect(meteoVariant("M2", false)).toContain(`const gd=(all)=>(all?!false:hush())?"":`);
    expect(rejeuScript()).toContain(`sx("v",b.i)):null,b&&b.t)`);
    // Bigger and longer as it rains harder.
    expect(METEO_SCRIPT).toContain(`p.w=DW[c-1];p.l=DL[c-1];`);
  });

  it("asks more images on « Plus d'images », or for a device that keeps up, never on a connection that saves data or is slow", () => {
    const js = rejeuScript();
    // The finer files of 24 hours and 7 days, and a day's.
    expect(js).toContain(`"24h+":"/meteo/rejeu-24h-5min.json?g=27","7j+":"/meteo/rejeu-7j-15min.json?g=27"},JP="/meteo/rejeu-jour-JOUR.json?g=27"`);
    // 288 images in 54 s and 672 in 96 s: 5 and 7 new images of rain a second, faded into each other the whole way.
    const PL = { "24h+": 54_000, "7j+": 96_000, jour: 54_000 }, DU = { "24h+": 864e5, "7j+": 6048e5, jour: 864e5 }, ST = { "24h+": 3e5, "7j+": 9e5, jour: 3e5 };
    expect((Object.keys(PL) as (keyof typeof PL)[]).map((m) => DU[m] / ST[m] * 1e3 / PL[m])).toEqual([16 / 3, 7, 16 / 3]);
    expect(js).toContain(`SN={"6h":6e4,"24h":18e4,"7j":6e5,"24h+":0,"7j+":0,jour:0}`);
    expect(js).toContain(`slow=!!cx&&(cx.saveData||/2g|3g/.test(cx.effectiveType||"")),nps=(m)=>DU[m]/ST[m]*1e3/PL[m],can=(m)=>keepsUp(CW,slow,ne(nps(m)),0.6,25),`);
    // Measured in a play of the rain over 6 or 24 hours only, unless more images were asked or refused.
    expect(js).toContain(`MZ=!CW&&!USER&&!slow&&(d==="6h"||d==="24h")&&lay()==="p"`);
    // The finer file asked at once, swapped in once the play stops (at its end or paused): a play never changes its pace.
    expect(js).toContain(`if(!USER&&can("24h+")){FINE=true;box.checked=true;sel.hidden=false;if(d==="24h")RJ.go("24h",2)}`);
    expect(js).toContain(`.then((j)=>{if(WK!==key||swap&&!j.radar)return;if(swap===2&&playing){SW=1;return}`);
    expect(js).toContain(`if(say)ann.textContent=show();if(SW){SW=0;RJ.go(BA(d),2)}};`);
    // The box unticked while its finer file comes: the file shown asked again, the finer one dropped when it comes (WK).
    expect(js).toContain(`if(swap&&(!J||key===DK)){if(J)WK=key;return}WK=key;`);
    // Another length or day asked forgets the waiting swap, before its stop can ask it.
    expect(js).toContain(`if(!swap){SW=0;stop(false);d=m;`);
    // A page kept from before has neither the box nor the days: the script still runs.
    expect(js).toContain(`box=rb.querySelector(".rj-plus input")||document.createElement("input"),sel=rb.querySelector(".rj-j")||document.createElement("select"),`);
    // The box, asked: the same length swapped at the same moment.
    expect(js).toContain(`box.addEventListener("change",()=>{USER=true;MZ=false;FINE=box.checked;`);
    // At the end of a play, the end of the finer file: « Relire » stays, never a last bit to play.
    expect(js).toContain(`const t=T,te=T>=E,old=[J,d,DK];`);
    expect(js).toContain(`if(swap){T=te?E:Math.max(S,Math.min(E,t));`);
    // A day: from its midnight, without the live map at its end.
    expect(js).toContain(`lo=d==="jour"?J0:E-DU[d]`);
    expect(js).toContain(`const end=T>=E&&d!=="jour";`);
  });

  it("plays the 24 hours a quarter of an hour at a time, the strongest rain of the hour up to it, and says so", () => {
    expect(rejeuScript()).toContain(`const ST={"6h":3e5,"24h":9e5,"7j":36e5,"24h+":3e5,"7j+":9e5,jour:3e5}`);
    // « 14 h 15 » off the hour, « 14 h » on it.
    expect(METEO_SCRIPT).toContain(`const hx=(t)=>{const x=loc(t),m=x.getUTCMinutes();return x.getUTCHours()+"\u00a0h"+(m?"\u00a0"+p2(m):"")}`);
    // The replay's hours on the map by the site's rule: « 14:15–15:15 » off the hour, « 14 h–15 h » on it.
    expect(rejeuScript()).toContain(`hx=(a,z)=>{const x=lx(a),y=lx(z);return x.getUTCMinutes()||y.getUTCMinutes()?p2(x.getUTCHours())+":"+p2(x.getUTCMinutes())+"–"+p2(y.getUTCHours())+":"+p2(y.getUTCMinutes()):x.getUTCHours()+"\u00a0h–"+y.getUTCHours()+"\u00a0h"};`);
    // The legend says it once, the hours being on the map: an hour's, or 3 hours' for the radar's week.
    expect(METEO_SCRIPT).toContain(`(o.de?"à chaque endroit, la pluie la plus forte vue par le radar de Météo-France pendant les heures écrites sur la carte":"la pluie estimée par le radar de Météo-France à l'heure écrite sur la carte")`);
    expect(rejeuScript()).toContain(`de:R&&K.p.some((k)=>k.e.de)`);
    // The 7 days: the radar's week for the hours the file has (rejeu.ts), the rain gauges' windows ended before its first.
    expect(rejeuScript()).toContain(`if(l==="p"&&(BA(d)!=="7j"||J.radar&&T>=RT)){const gr=J.radar`);
    expect(rejeuScript()).toContain(`if(J.radar)for(const e of J.radar.entrees)if(e.trou)TR.push([Date.parse(e.de),Date.parse(e.a),e]);else K.p.push({t:Date.parse(e.fin),e});`);
    expect(rejeuScript()).toContain(`if(BA(d)==="7j"){const r0=K.p.length?Date.parse(K.p[0].e.de||K.p[0].e.fin):Infinity;K.g=windows().filter((k)=>k.end<=r0)}}RT=K.p.length?K.p[0].t:Infinity;`);
    // The hatches linger over the images of 5 minutes only: an hour's image is already where the radars saw badly in its hour.
    expect(rejeuScript()).toContain(`trail=(s)=>rm||!tw()?null:keep(`);
    expect(rejeuScript()).toContain(`hh.textContent=!end&&de?hx(de,t):hmm(t)`);
    // Faded from one image to the next all the time, never held then switched (the user, 01/11/2026).
    expect(rejeuScript()).not.toContain("ease");
    expect(rejeuScript()).toContain(`return moment(k,T,playing?0:SN[d],((l==="p"&&GP[d]||72e5)+6e4)*n)`);
  });

  it("draws the rain around the gauges within their reach, as flat as the radar's, at their altitude, none around a dry one", () => {
    const cl = [0.2, 2, 8, 20];
    const cls = (z: Float32Array) => Array.from(z.filter((_, i) => i % 2 === 0)).join("");
    const mm = (z: Float32Array) => Array.from(z.filter((_, i) => i % 2 === 1));
    // 11 land cells at 100 m (level 9 of 12.5 m), a gauge of 33.7 mm at the first, 5 cells of reach: rain up to the
    // fifth cell only, as strong there as at the gauge (never paler with distance); the sea (0) never.
    const L = [...Array(11).fill(9), 0];
    const one = pluvioZone([[0, 0, 33.7, 100]], L, 12, 1, 5, 500, 12.5, cl);
    expect(cls(one)).toBe("111110000000");
    expect(mm(one).slice(0, 5).every((v) => Math.abs(v - 33.7) < 1e-4)).toBe(true);
    // A dry gauge alone: nothing; a dry one beside a wet one pulls the rain down between them.
    expect(cls(pluvioZone([[0, 0, 0, 100]], L, 12, 1, 5, 500, 12.5, cl))).toBe("0".repeat(12));
    const two = mm(pluvioZone([[0, 0, 10, 100], [4, 0, 0, 100]], L, 12, 1, 5, 500, 12.5, cl));
    expect(two[0]).toBeGreaterThan(9.8);
    expect(two[2]).toBeLessThan(8);
    // 500 m or more above the gauge: nothing (the coast's rain does not climb the volcano).
    const up = [9, 9, 49, 49, 0];
    expect(cls(pluvioZone([[0, 0, 33.7, 100]], up, 5, 1, 5, 500, 12.5, cl))).toBe("11000");
    expect(cls(pluvioZone([], L, 12, 1, 5, 500, 12.5, cl))).toBe("0".repeat(12));
    // Drawn at 4 pixels a cell: opaque tones with clear-cut steps, a line around, nothing outside or on the sea.
    const pal = [[1, 1, 1], [2, 2, 2], [3, 3, 3], [4, 4, 4]], edge = [9, 9, 9];
    const g = 12, Lg = Array(g * g).fill(9);
    for (let k = 0; k < g; k++) Lg[k * g + g - 1] = 0;
    const zg = pluvioZone([[3, 6, 33.7, 100], [6, 6, 5, 100]], Lg, g, g, 4, 500, 12.5, cl);
    const o = pluvioBands(zg, g, g, g * 4, g * 4, cl, pal, edge);
    const px = (x: number, y: number) => Array.from(o.slice((y * g * 4 + x) * 4, (y * g * 4 + x) * 4 + 4));
    const seen = new Set<string>();
    for (let y = 0; y < g * 4; y++) for (let x = 0; x < g * 4; x++) {
      const [r, , , a] = px(x, y);
      if (a === 255 && r >= 1 && r <= 4) seen.add(String(r));
    }
    expect(px(3 * 4 + 1, 6 * 4 + 1)).toEqual([4, 4, 4, 255]);
    expect([...seen].sort()).toEqual(["2", "3", "4"]);
    expect(px(0, 0)[3]).toBe(0);
    expect(px(g * 4 - 1, 6 * 4)[3]).toBe(0);
    let line = 0;
    for (let x = 0; x < g * 4; x++) if (px(x, 6 * 4 + 1)[0] === 9) line++;
    expect(line).toBeGreaterThan(0);
    // In the replay of 6 and 24 hours, under the radar, never over 7 days; its legend and word as validated.
    const js = rejeuScript();
    expect(js).toContain(`zone=${pluvioZone},pzBands=${pluvioBands}`);
    expect(js).toContain(`"r":${PLUVIO_KM / KM},"a":${PLUVIO_ALT_M},"m":12.5`);
    expect(js).toContain(`const pr=RJ.p&&BA(d)!=="7j"&&st.concat(SA).some((s)=>s.rr&&s.rr.some((v)=>v>0))&&fig.querySelector("canvas[data-pluie]");`);
    expect(js).toContain(`pr.before(PZC)`);
    expect(js).toContain(`else if(po&&pV&&w==="estimé par radar"){w=PZW;`);
    expect(js).not.toContain("__name");
    expect(() => new Function(js)).not.toThrow();
    expect(PLUVIO_LEGENDE).toBe("En rose\u00a0: la pluie de l'heure autour des pluviomètres de Météo-France qui en ont mesuré, jusqu'à 5\u00a0km, avec un ton par force de pluie, comme pour le radar. Elle n'est mesurée qu'au pluviomètre\u00a0: autour, c'est une estimation.");
    expect(PLUVIO_MOT).toBe("radar et pluviomètres");
  });

  it("says under the rain's legend what the radar misses, live and in the replay, with its dates and share", () => {
    expect(RADAR_SOUS).toBe("Le radar sous-estime la pluie, surtout dans l'Est, le Sud-Est et les hauts\u00a0: du 01 au 13/11, il a vu en médiane 17\u00a0% de la pluie mesurée par les pluviomètres de Météo-France. Là où il ne montre rien, il peut pleuvoir fort\u00a0: les pluviomètres font foi.");
    expect(METEO_SCRIPT).toContain(`if(down)el.append(down);el.append(" "+${inScript(RADAR_SOUS)});el.hidden=false};`);
    // Its words reach the script escaped, as every other datum of it (no « </ », no line separator).
    expect(METEO_SCRIPT).toContain("du 01 au 13\\u002f11");
  });

  it("spreads the week's rain gauges between them by 3 hours, one every hour, said estimated, without their dots", () => {
    // Four land cells in a row, a gauge at each end: 1.5 mm in the 3 hours and dry; the sea (0) left dry.
    const cl = [0.1, 0.5, 1, 2, 4, 8, 16, 32];
    expect(gaugeField([[0, 0, 1.5], [3, 0, 0]], [1, 1, 1, 1, 0], 5, 1, cl, 10)).toBe("33100");
    expect(gaugeField([], [1, 1], 2, 1, cl, 10)).toBe("00");
    // A dry gauge keeps its surroundings dry, and nothing is said far from every gauge: 5 mm at one end of 21 cells, 5
    // cells of reach, the rest dry (the evening of 31/10/2026: Saint-Pierre dry, the gauges of the north and east wet).
    expect(gaugeField([[0, 0, 0], [20, 0, 5]], Array(21).fill(1), 21, 1, cl, 5)).toBe("0".repeat(16) + "55555");
    expect(rejeuScript()).toContain(`field(pts,gr.L,gr.w,gr.h,${JSON.stringify(cl)},${Math.round((10 / KM) * 10) / 10}*sc)`);
    // The island's scale in the radar's grid, the sea's margin left out on each side.
    expect(rejeuScript()).toContain(`sc=(gr.w-2*${MARGE})/${W}`);
    expect(rejeuScript()).toContain(`field=${gaugeField}`);
    expect(METEO_SCRIPT).toContain(`const g="la pluie mesurée par les pluviomètres de Météo-France pendant les heures écrites sur la carte, étalée entre eux par calcul",
e=" Entre deux pluviomètres, c'est une estimation, pas une mesure\u00a0: une averse qui tombe loin d'eux peut manquer.";`);
    // Before the radar's first image, in the same blues, in mm over 3 hours.
    expect(METEO_SCRIPT).toContain(`(o.g?" Aux heures sans image du radar, "+g+" (mêmes couleurs, de "+SM[0]+" à "+SM[1]+")."+e:"")`);
    expect(METEO_SCRIPT).toContain(`plus de 32\u202fmm en 3\u00a0h`);
    // The time and the legend: the 3 hours drawn, switched half way between two, never ahead of the map.
    expect(rejeuScript()).toContain(`r=at("g");const k=r?r.m||(r.f<.5?r.a:r.z):null;if(gr){blow(k?k.t:T);`);
    // 3 hours ending at each round hour, each drawn whole at its middle.
    expect(rejeuScript()).toContain(`const w=[i-2,i-1,i];if(st.some((s)=>three(s,{w})!=null))k.push({t:th(i)-54e5,end:th(i),i,w})`);
    // No gauge's dot on the map while it plays (the user, 01/11/2026: « beaucoup trop chargé »), nor its sentence.
    expect(rejeuScript()).not.toContain(`ring("rr")`);
    expect(rejeuScript()).not.toContain("Point blanc");
  });
});

describe("the replay played at an even pace", () => {
  // Images of the radar 15 minutes apart, the snap of 24 hours (3 minutes) when paused.
  const m = (x: number) => x * 6e4, k = [{ t: m(0) }, { t: m(15) }, { t: m(30) }, { t: m(45) }], SN = m(3), GAP = m(61);

  it("moves the picture on through every image while playing, and lands on an image within its snap when paused", () => {
    // Playing (snap 0): between two images all the way, f from 0 to 1 without a step at the image, never held on it.
    const f = (T: number) => {
      const r = momentAt(k, T, 0, GAP);
      return r && "a" in r ? k.indexOf(r.a) + r.f : r ? k.indexOf(r.m) : NaN;
    };
    const steps = [];
    for (let T = m(10); T < m(35); T += m(0.25)) steps.push(f(T + m(0.25)) - f(T));
    for (const d of steps) expect(d).toBeCloseTo(1 / 60, 6);
    expect(momentAt(k, m(16), 0, GAP)).toEqual({ a: k[1], z: k[2], f: 1 / 15 });
    // Paused: on the image within 3 minutes either side of it, as the slider lands.
    expect(momentAt(k, m(16), SN, GAP)).toEqual({ m: k[1] });
    expect(momentAt(k, m(28), SN, GAP)).toEqual({ m: k[2] });
    expect(momentAt(k, m(22.5), SN, GAP)).toEqual({ a: k[1], z: k[2], f: 0.5 });
    // Before the first image by more than the snap, nothing; after the last, the last; across a long hole, nothing.
    expect(momentAt(k, -m(4), SN, GAP)).toBeNull();
    expect(momentAt(k, -m(2), SN, GAP)).toEqual({ m: k[0] });
    expect(momentAt(k, m(50), 0, GAP)).toEqual({ m: k[3] });
    expect(momentAt(k, m(20), 0, m(10))).toBeNull();
    expect(momentAt([], m(20), 0, GAP)).toBeNull();
    // The replay's script chooses its moments so, the snap only paused.
    expect(rejeuScript()).toContain(`const moment=${momentAt},at=(l)=>{`);
    expect(rejeuScript()).toContain(`return moment(k,T,playing?0:SN[d],`);
  });

  it("keeps the play's clock on the time gone by, a slow frame caught up", () => {
    expect(lapse(1000, 0)).toBe(0);
    expect(lapse(1033, 1000)).toBe(33);
    // A frame of 180 ms moves the play by 180 ms (pace counted 100 at most: the play slowed at each slow frame).
    expect(lapse(1180, 1000)).toBe(180);
    expect(lapse(5000, 1000)).toBe(250);
    expect(rejeuScript()).toContain(`const lapse=${lapse};`);
    expect(rejeuScript()).toContain(`const dt=lapse(t,was);`);
  });

  it("makes the next images ready before the play reaches them, the next pair first", () => {
    expect(aheadOf(k, k[1], 2)).toEqual([k[1], k[2], k[3]]);
    expect(aheadOf(k, k[2], 3)).toEqual([k[2], k[3]]);
    expect(aheadOf(k, { t: 1 }, 3)).toEqual([]);
    expect(aheadOf(null, k[0], 3)).toEqual([]);
    const p = prepPlan(4);
    expect(p.slice(0, 5)).toEqual([["g", 0], ["s", 0], ["g", 1], ["s", 1], ["p", 1]]);
    // Each image read and smoothed before the way to it, each once.
    for (const [s, i] of p.filter(([s]) => s === "p")) {
      expect(p.findIndex(([a, b]) => a === "s" && b === i)).toBeLessThan(p.findIndex(([a, b]) => a === s && b === i));
      expect(p.findIndex(([a, b]) => a === "s" && b === i - 1)).toBeLessThan(p.findIndex(([a, b]) => a === s && b === i));
    }
    expect(new Set(p.map((x) => x.join())).size).toBe(p.length);
    expect(p.filter(([s]) => s === "p")).toHaveLength(3);
    // The replay asks for them as the image ahead changes, playing; a page kept from before has no ahead.
    expect(rejeuScript()).toContain(`if(playing&&RJ.p.ahead&&nz&&nz!==AZ){AZ=nz;RJ.p.ahead(ahead(sub("p"),nz,3).map((x)=>x.e),gr)}`);
    expect(rejeuScript()).toContain(`if(playing&&RJ.p.ahead&&gz&&gz!==AZ){AZ=gz;RJ.p.ahead(ahead(sub("g"),gz,3).map((x)=>()=>rain(x)),gr)}`);
    expect(METEO_SCRIPT).toContain(`const prepPlan=${prepPlan};`);
    // Playing on from the picture shown, two images not ready leave it there; the textures dropped with the layer.
    expect(METEO_SCRIPT).toContain(`if(RJ.pl&&mx&&(A.fin===mx[0].fin||A.fin===mx[1].fin)&&!fit(A,Z,N)){HP=[a,z,f,el,gr,tr,wm,nx];need(A,Z,N);return}`);
    expect(rejeuScript()).toContain(`AZ=null;if(RJ.p&&RJ.p.flush)RJ.p.flush();`);
    expect(METEO_SCRIPT).toContain(`flush:()=>{AQ=[];HP=null;NK="";FQ.clear();if(GL)for(const t of TX.values())GL.deleteTexture(t);TX.clear()}`);
    // The work a slice of about 7 ms at a time, when idle, or as soon as it can without requestIdleCallback (Safari).
    expect(METEO_SCRIPT).toContain(`self.requestIdleCallback?requestIdleCallback(f,{timeout:120}):setTimeout(f,0)`);
    expect(METEO_SCRIPT).toContain(`const dl=performance.now()+7;`);
  });

  it("spreads and washes an image a few lines at a time as all at once", () => {
    const W = 40, H = 36, a = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) a[i * 4] = ((i * 7919) % 9) * 28;
    const whole = soften(a.slice(), W, H, 1), part = a.slice(), t = new Float32Array(W * H);
    for (let pass = 0; pass < 4; pass++) {
      const n = pass % 2 ? W : H;
      for (let j = 0; j < n; j += 5) expect(softenRows(part, t, W, H, 1, pass, j, j + 5)).toBe(j + 5 >= n);
    }
    expect(part).toEqual(whole);
    const PAL = [[200, 220, 250, 0.4], [100, 150, 230, 0.6], [40, 80, 200, 0.8]], EDGE = [20, 40, 90, 1];
    const all = bands(whole, new Uint8ClampedArray(W * H * 4), W, H, PAL, EDGE, 28, 0.4), rows = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y += 7) bandsRows(whole, rows, W, H, PAL, EDGE, 28, 0.4, y, y + 7);
    expect(rows).toEqual(all);
    expect(all.some((v) => v > 0)).toBe(true);
  });

  it("keeps a play's images for the next, as many as about 40 MB hold", () => {
    expect(METEO_SCRIPT).toContain(`const KP=(j)=>Math.max(16,Math.floor(4e7/(26*j.w*j.h)));`);
    // The radar's grid, 125 × 112: 109 images, the 94 of 24 hours all kept.
    expect(Math.max(16, Math.floor(4e7 / (26 * 125 * 112)))).toBe(109);
    expect(METEO_SCRIPT).toContain(`if(j){Dg.delete(e);Dg.set(e,j);return j}`);
    expect(METEO_SCRIPT).toContain(`if(Dg.size>KP(j))Dg.delete(Dg.keys().next().value)`);
    // The veil kept with its image; a context lost, its textures gone with it.
    expect(METEO_SCRIPT).toContain(`const bad=(j)=>{let a=j.bd;if(a)return a;`);
    expect(METEO_SCRIPT).toContain(`GC.addEventListener("webglcontextlost",(e)=>{e.preventDefault();TX.clear();GU[2]=null;GL=++GX>2?false:null});`);
  });

  it("makes the temperature's and the wind's grids of the hours to come between the frames, a few rows at a time as all at once", () => {
    // A grid of 12 × 9, the sea in its first column; three stations off the altitude's line, or three anemometers.
    const w = 12, h = 9, a = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) a[i * 4] = i % w ? 1 + ((i * 37) % 200) : 0;
    const p = [[1.5, 2, 1.2], [8, 6.5, -0.8], [4, 4, 0.3]], q = () => ({ k: 24, b: -0.0065, p, T: new Float32Array(w * h) });
    const whole = q(), part = q();
    expect(veilRows(whole, a, w, h, 0, h, 12.5)).toBe(h);
    for (let y = 0; y < h; y += 2) expect(veilRows(part, a, w, h, y, y + 2, 12.5)).toBe(Math.min(h, y + 2));
    expect(part.T).toEqual(whole.T);
    // The sea left at 0; one station alone: the altitude's line and its rest everywhere.
    expect(whole.T[0]).toBe(0);
    const one = { k: 24, b: -0.0065, p: [[3, 3, 2]], T: new Float32Array(w * h) };
    veilRows(one, a, w, h, 0, h, 12.5);
    expect(one.T[13]).toBeCloseTo(24 - 0.0065 * (a[13 * 4] - 1) * 12.5 + 2, 4);
    const wind = [[2, 2, 10, -5], [9, 7, -3, 4]], f = () => ({ p: wind, U: new Float32Array(w * h), V: new Float32Array(w * h) });
    const fw = f(), fp = f();
    expect(fieldRows(fw, w, h, 0, h)).toBe(h);
    for (let y = 0; y < h; y += 4) fieldRows(fp, w, h, y, y + 4);
    expect([fp.U, fp.V]).toEqual([fw.U, fw.V]);
    expect(fw.U[2 * w + 2]).toBeCloseTo((10 * 2 + -3 / (49 + 25 + 0.5)) / (2 + 1 / (49 + 25 + 0.5)), 4);
    // The page's grids made either way: at once (grid), or until a time and given once made (part).
    expect(METEO_SCRIPT).toContain(`const rows=${veilRows},part=(st)=>{`);
    expect(METEO_SCRIPT).toContain(`return(dl)=>{while(y<h){y=rows(q,a,w,h,y,y+4,`);
    expect(METEO_SCRIPT).toContain(`);if(y<h&&performance.now()>dl)return undefined}return q.T}},grid=(st)=>part(st)(Infinity);`);
    expect(METEO_SCRIPT).toContain(`RJ.t={live:live(),now,grid,part,show:paint,`);
    expect(METEO_SCRIPT).toContain(`const rows=${fieldRows},part=(sx)=>{`);
    expect(METEO_SCRIPT).toContain(`return(dl)=>{while(y<h){y=rows(q,w,h,y,y+4);if(y<h&&performance.now()>dl)return undefined}return[q.U,q.V]}},field=(sx)=>part(sx)(Infinity);`);
    expect(METEO_SCRIPT).toContain(`RJ.v={live:live(),now,grid:field,part,show:set,`);
    // Playing, the replay asks for the next two hours as the hour ahead changes, between its frames (about 7 ms when
    // idle); an hour begun is finished in its frame, never made twice; a page kept from before has no part.
    const r = rejeuScript();
    expect(r).toContain(`const hz=r&&(r.z||r.m);if(playing&&RJ[l].part&&hz)hours(l,hz);`);
    expect(r).toContain(`for(const x of ahead(sub(l),nz,2)){const key=l+x.i;if(x.i>=0&&!G.has(key)&&!HJ.has(key)){HJ.set(key,RJ[l].part(sx(l,x.i)));HQ.push(key)}}`);
    expect(r).toContain(`self.requestIdleCallback?requestIdleCallback(f,{timeout:120}):setTimeout(f,0)`);
    expect(r).toContain(`const hwork=()=>{HT=0;const dl=performance.now()+7;`);
    expect(r).toContain(`if(g===undefined){const j=HJ.get(key);g=j?j(Infinity):RJ[l].grid(sx(l,k.i));HJ.delete(key)}gkeep(key,g);return g};`);
    // The last used kept: the 25 hours of 24 hours of both layers; a file read again, none of the former kept or asked.
    expect(GRIDS_KEPT).toBeGreaterThanOrEqual(2 * 25);
    expect(r).toContain(`const gkeep=(key,g)=>{G.delete(key);G.set(key,g);if(G.size>${GRIDS_KEPT})G.delete(G.keys().next().value)};`);
    expect(r).toContain(`G.clear();HQ=[];HJ.clear();HZ={};`);
  });
});

describe("the radar's colours", () => {
  it("go from four blues to yellow, oranges and the alerts' red for the strongest class alone, the same in both themes", async () => {
    const { RAIN_SCALE } = await import("../src/web/meteo-carte.js");
    expect(RAIN_SCALE).toHaveLength(8);
    // Red (a red well above its green and blue) on the last class only.
    const red = RAIN_SCALE.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))).map(([r, g, b]) => r > 200 && g < 80 && b < 80);
    expect(red).toEqual([false, false, false, false, false, false, false, true]);
    expect(METEO_SCRIPT).toContain(`TI=${JSON.stringify([RAIN_SCALE, RAIN_SCALE])}`);
    // The legend in clear-cut steps, a colour a class, never blended from blue into yellow.
    expect(METEO_SCRIPT).toContain(`TI[dark()?1:0].map((c,n,a)=>c+" "+n*100/a.length+"% "+(n+1)*100/a.length+"%")`);
  });
});
