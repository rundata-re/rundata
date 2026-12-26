import { describe, expect, it } from "vitest";
import { BALISES } from "../src/providers/ffvl.js";
import { STATIONS_974 } from "../src/providers/meteofrance-stations.js";
import type { StationNow } from "../src/web/data.js";
import { project } from "../src/web/map.js";
import { stationId } from "../src/web/pages.js";
import { discR, MARQUES_K, nudge, stationsMap } from "../src/web/meteo-carte.js";

// Every station of /meteo's map can be touched where it is seen: in each layer, its dot's centre and at least half of
// its dot (69 points of a 9 × 9 grid inside the disc) have no other station's mark over them, its touch area included.
// The marks are drawn in their order, the last on top, as the browser draws and hit-tests an SVG; a layer hidden by the
// page's CSS (display:none) catches nothing. The map is drawn at the same scale at every width (its viewBox): the same
// share at 320 and 390 px, in the page and in full screen.

const at = "2026-11-07T05:12:00Z";
// The stations the map drew in each layer on 07/11/2026 at 09:12 (1.0.452): 46 temperatures, 55 rain gauges, 20 winds; less the Pioupiou beacon of Cambaie, no longer read since 09/11/2026: 19 winds.
const LIVE = {
  t: "bagatelle beauvallon bellecombe-jacob bellevue-bras-panon bois-de-nefles-saint-paul bois-rouge bras-pistolet bras-sec chaudron cilaos colimacons colorado dos-d-ane grand-coude grand-galet grand-ilet gros-piton-sainte-rose hauts-de-sainte-rose la-crete la-nouvelle le-baril le-dimitile le-guillaume le-port le-tevelave le-tremblet mare-a-vieille-place menciol palmiste-rouge petite-france piton-bloc piton-maido piton-saint-leu plaine-des-cafres plaine-des-chicots plaine-des-makes plaine-des-palmistes pointe-des-trois-bassins pont-d-yves pont-mathurin saint-benoit saint-denis-gillot-aeroport saint-francois saint-joseph saint-leu saint-pierre-pierrefonds-aeroport",
  p: "bagatelle beauvallon bellecombe-jacob bellevue-bras-panon belouve bois-de-nefles-saint-paul bois-rouge bras-pistolet bras-sec chaudron chemin-de-ceinture cilaos colimacons colorado commerson dos-d-ane grand-coude grand-galet grand-ilet gros-piton-sainte-rose hauts-de-sainte-rose ilet-a-cordes ilet-a-vidot la-crete la-nouvelle le-baril le-brule-val-fleuri le-dimitile le-guillaume le-port le-tevelave le-tremblet menciol montauban palmiste-rouge petite-france piton-bloc piton-maido piton-saint-leu plaine-des-cafres plaine-des-chicots plaine-des-fougeres plaine-des-makes plaine-des-palmistes pointe-des-trois-bassins pont-d-yves pont-mathurin saint-benoit saint-denis-gillot-aeroport saint-francois saint-joseph saint-leu saint-pierre-pierrefonds-aeroport salazie-village takamaka-pk-12",
  v: "balise-de-kelonia balise-du-maido balise-du-trou-d-eau bellecombe-jacob bellevue-bras-panon cilaos colimacons gros-piton-sainte-rose le-baril le-port petite-france piton-maido plaine-des-cafres plaine-des-palmistes pointe-des-trois-bassins pont-mathurin saint-benoit saint-denis-gillot-aeroport saint-pierre-pierrefonds-aeroport",
};
// The rain gauges of Météo-France on 26/12/2026, their mm of the hour ending at 16:00 and 18:00 (the replay's hours,
// /meteo/rejeu-24h.json): id without « 974 », mm.
const PLUIE_2612: Record<string, string> = {
  "2026-12-26T12:00:00Z": "01520:21.6 02240:0.8 03410:8.4 04540:0 05420:0 06220:0 07520:0 08560:0 08580:0.4 09210:0 09240:0 10202:0 10238:0 10250:0.2 10265:1 11132:0 11146:2.8 11150:21.8 11155:4.4 11164:0.6 11170:0 12302:0 12340:35.5 12384:0 13520:0.6 13542:0.4 13580:8.7 14409:25.3 15516:24.1 15536:17.3 15541:5.5 15557:12.7 15566:0.4 15590:0 16463:0 17340:0 17360:0.2 18110:0 18170:0 19320:0 19350:0 19380:0 20150:0 20180:1.4 21210:0 21220:0 21240:0 21260:0 21265:0 22440:1.8 24450:0.8 24460:2.4",
  "2026-12-26T14:00:00Z": "01520:1.4 02240:10.8 03410:0 04540:0 05420:0 06220:0 07520:1 08560:0 08580:0.2 09210:0 09240:0 10202:0 10238:0 10250:0 10265:6.8 11132:5.3 11146:42.4 11150:27.6 11155:23.1 11170:2.2 12302:0.2 12340:0 12384:0 13520:0 13542:0 13580:0.4 14409:0 15516:2 15536:0.8 15541:0 15557:0.4 15566:0.2 15590:0 16463:0 17340:0 17360:0 18110:0 18170:35.1 19320:0 19350:0.2 19380:0 20150:0.2 20180:16.3 21210:0 21220:0 21240:0.6 21260:0 21265:0 22440:0 24450:0 24460:0",
};
const PLACES = [
  ...STATIONS_974.map(([id, nom, lat, lon, altitude_m]) => ({ id, nom, lat, lon, altitude_m, source: "meteofrance" })),
  ...BALISES.map((b) => ({ id: String(b.id), nom: b.nom, lat: b.lat, lon: b.lon, altitude_m: b.altitude_m, source: "ffvl" })),
];
/** The stations of `sets` (ids by layer, « tous » for every Météo-France station), each with the measures of its layers. */
function stations(sets: Record<"t" | "p" | "v", string | "tous">, rain: (i: number) => number): StationNow[] {
  const has = (l: "t" | "p" | "v", s: { nom: string; source: string }) =>
    sets[l] === "tous" ? s.source === "meteofrance" : sets[l].split(" ").includes(stationId(s.nom).slice(3));
  return PLACES.map((s, i) => ({
    ...s, time: at, stale: false,
    ...(has("t", s) && { temperature: 12 + (i % 17) }),
    ...(has("p", s) && { pluie_1h: rain(i) }),
    ...(has("v", s) && { vent: 5 + (i % 30), direction: (i * 47) % 360 }),
  })).filter((s) => s.temperature != null || s.pluie_1h != null || s.vent != null);
}

type Shape = { owner: string; layer: string; kind: "hit" | "dot" | "pill"; x: number; y: number; r: number };
/**
 * The marks of the stations' group, in the order they are drawn: circles with their white edge, wind pills. Where they
 * are seen: the page scales each mark by MARQUES_K about its station's place (its group's transform-origin, --mk), the
 * map's frame taking the radar's sea.
 */
function shapes(svg: string): Shape[] {
  const sts = svg.slice(svg.indexOf('<g class="sts sts-of">'), svg.indexOf('<g class="rj-st">'));
  const out: Shape[] = [];
  for (const a of sts.split('<a class="mk').slice(1)) {
    const owner = /href="#([^"]+)"/.exec(a)![1];
    for (const g of a.split('<g class="mo" style="transform-origin:').slice(1)) {
      const [, ox, oy] = /^(-?[\d.]+)px (-?[\d.]+)px/.exec(g)!.map(Number);
      const seen = (kind: Shape["kind"], layer: string, x: number, y: number, r: number) =>
        out.push({ owner, layer, kind, x: ox + (x - ox) * MARQUES_K, y: oy + (y - oy) * MARQUES_K, r: r * MARQUES_K });
      for (const m of g.matchAll(/<circle class="(hit|sh) l-([tpv])" cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="([\d.]+)"([^>]*)>/g)) {
        const stroke = /stroke-width:(\d+)/.exec(m[6]);
        // The page's white edge (4) on a dot, or the hollow dot's own stroke; none on a touch area.
        const edge = m[1] === "hit" ? 0 : stroke ? +stroke[1] / 2 : 2;
        seen(m[1] === "hit" ? "hit" : "dot", m[2], +m[3], +m[4], +m[5] + edge);
      }
      for (const m of g.matchAll(/<g class="sh l-v wv"><rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="96" height="48" rx="24"\/>/g))
        seen("pill", "v", +m[1] + 46, +m[2] + 24, 24);
    }
  }
  return out;
}
/** A pill is the line between its two round ends (x - 22, x + 26, as large as seen), 24 around it, and its white edge. */
const inside = (s: Shape, x: number, y: number) =>
  s.kind === "pill" ? Math.hypot(x - Math.min(Math.max(x, s.x - 22 * MARQUES_K), s.x + 26 * MARQUES_K), y - s.y) <= s.r + 1.5 * MARQUES_K : Math.hypot(x - s.x, y - s.y) <= s.r;
/** For each station's dot of a layer, the points of its disc where it is on top, of how many, and at its centre. */
function onTop(svg: string, layer: string) {
  const all = shapes(svg).filter((s) => s.layer === layer);
  const top = (x: number, y: number) => all.findLast((s) => inside(s, x, y))?.owner;
  return all.filter((s) => s.kind !== "hit").map((d) => {
    let n = 0, on = 0;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
      const x = d.x - d.r + (2 * d.r * (i + 0.5)) / 9, y = d.y - d.r + (2 * d.r * (j + 0.5)) / 9;
      if (Math.hypot(x - d.x, y - d.y) > d.r) continue;
      n++;
      if (top(x, y) === d.owner) on++;
    }
    const by = all.findLast((s) => s.owner !== d.owner && inside(s, d.x, d.y));
    return { st: d.owner, on, n, centre: top(d.x, d.y) === d.owner, by: by && `${by.owner} ${by.kind} r${by.r} @${by.x},${by.y} / ${d.x},${d.y}` };
  });
}

const RAINS: [string, (i: number) => number][] = [
  ["pas de pluie", () => 0],
  ["petites pluies", (i) => (i % 3 ? 0 : 0.4)],
  ["averses", (i) => [0, 0.4, 2.5, 12.6, 0, 31][i % 6]],
];
// The stations of 07/11, and every Météo-France station measuring temperature and rain (the winds of 07/11).
const SETS: [string, Record<"t" | "p" | "v", string>][] = [["07/11", LIVE], ["toutes", { t: "tous", p: "tous", v: LIVE.v }]];
const CASES: [string, StationNow[]][] = SETS.flatMap(([n, set]) => RAINS.map(([r, rain]): [string, StationNow[]] => [`${n}, ${r}`, stations(set, rain)]));

describe("stations' map: every dot touched where it is seen", () => {
  it("the stations of 07/11 are all found", () => {
    for (const l of ["t", "p", "v"] as const) expect(stations(LIVE, () => 0).filter((s) => (l === "t" ? s.temperature : l === "p" ? s.pluie_1h : s.vent) != null).length, l).toBe(LIVE[l].split(" ").length);
  });
  for (const [name, list] of CASES) {
    it(`each layer, ${name}`, () => {
      const svg = stationsMap(list);
      const bad: string[] = [];
      for (const layer of ["t", "p", "v"]) {
        const got = onTop(svg, layer);
        // The 19 winds of 07/11, the fewest of the three layers.
        expect(got.length, layer).toBeGreaterThanOrEqual(19);
        bad.push(...got.filter((g) => !g.centre || 2 * g.on < g.n).map((g) => `${layer} ${g.st} ${g.on}/${g.n}${g.centre ? "" : " centre"} ${g.by}`));
      }
      expect(bad).toEqual([]);
    });
  }

  it("a dot never leaves its place by more than its radius, and only when it would cover another", () => {
    for (const [name, list] of CASES) {
      const svg = stationsMap(list);
      const marks = shapes(svg);
      for (const s of list) {
        const [x, y] = project(s.lon, s.lat);
        for (const m of marks.filter((m) => m.owner === stationId(s.nom) && m.kind === "dot" && m.layer === "t"))
          expect(Math.hypot(m.x - x, m.y - y), `${name} ${s.nom}`).toBeLessThanOrEqual(m.r - 2 + 0.5);
      }
    }
    // Two dots 18 units apart (Grand-Coude, Grand-Galet): just touching, half the way each.
    expect(nudge([[100, 100], [100, 118]], [17, 17])).toEqual([[100, 92], [100, 126]]);
    // Apart already: unmoved; on the same place: side by side, each by its radius at most.
    expect(nudge([[100, 100], [140, 100]], [17, 17])).toEqual([[100, 100], [140, 100]]);
    expect(nudge([[100, 100], [100, 100]], [17, 17])).toEqual([[83, 100], [117, 100]]);
    // Three on one place: each stops at its radius at most, the room left kept.
    const three: [number, number][] = [[100, 100], [100, 100], [100, 100]];
    for (const [i, [x, y]] of nudge(three, [17, 17, 17]).entries()) expect(Math.hypot(x - three[i][0], y - three[i][1])).toBeLessThanOrEqual(17.5);
    expect(discR()).toBe(17);
  });

  it("no rain disc, rain dot or wind pill covers another station's, beyond their white edges", () => {
    // A shower over the north and the middle of the island (26/12/2026 at 16:00 and 18:00): at the marks' first size in
    // the frame with the sea, nine discs over each other on a phone, and a white dot over the « 1 » of a « 1,4 ».
    const real = Object.entries(PLUIE_2612).map(([at, gauges]): [string, StationNow[]] => [`26/12 ${at}`, gauges.split(" ").map((g) => {
      const [id, mm] = g.split(":"), [, nom, lat, lon, altitude_m] = STATIONS_974.find((s) => s[0] === `974${id}`)!;
      return { id: `974${id}`, nom, lat, lon, altitude_m, source: "meteofrance", time: at, stale: false, pluie_1h: +mm };
    })]);
    const bad: string[] = [];
    for (const [name, list] of [...CASES, ...real]) {
      const marks = shapes(stationsMap(list)).filter((s) => s.kind !== "hit");
      for (const layer of ["p", "v"]) {
        const of = marks.filter((m) => m.layer === layer);
        for (const [i, a] of of.entries()) for (const b of of.slice(i + 1)) {
          if (a.owner === b.owner) continue;
          // A pill is the line between its two round ends (x - 22, x + 26), 24 around it.
          const end = (p: Shape, x: number) => Math.min(Math.max(x, p.x - 22 * MARQUES_K), p.x + 26 * MARQUES_K);
          const d = a.kind === "pill" && b.kind === "pill" ? Math.hypot(Math.max(0, Math.abs(a.x - b.x) - 48 * MARQUES_K), a.y - b.y)
            : a.kind === "pill" ? Math.hypot(b.x - end(a, b.x), b.y - a.y) : b.kind === "pill" ? Math.hypot(a.x - end(b, a.x), a.y - b.y)
            : Math.hypot(a.x - b.x, a.y - b.y);
          // Their white edges (2 units each, as large as seen) may lie over each other, and the rounding of their places (1).
          const over = a.r + b.r - d;
          if (over > 5 * MARQUES_K) bad.push(`${name} ${layer} ${a.owner}/${b.owner} ${(over / MARQUES_K).toFixed(1)}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("each touch area is shown with its layer", () => {
    const svg = stationsMap(CASES[0][1]);
    expect(svg).not.toContain('<circle class="hit" ');
    expect(svg).toMatch(/<circle class="hit l-t" cx="\d+" cy="\d+" r="\d+" style="fill:transparent;stroke:none"\/>/);
    expect(svg).toMatch(/<circle class="hit l-p" /);
    expect(svg).toMatch(/<circle class="hit l-v" /);
  });
});
