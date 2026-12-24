import { runInNewContext, Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as meteofrance from "../src/providers/meteofrance.js";
import { autour, averse, CUMULS_LOADER, cumulsScript, cumulsScriptPath, cumulsSection, deStation, heuresPluvio, phrases, pluvio, somme } from "../src/web/pluie-cumuls.js";
import { site } from "../src/web/site.js";

const H = 3_600_000;
const M5 = 300_000;
/** Images of 5 minutes ending at t0 + 5 min, …, their starts and ends. */
const spans = (t0: number, n: number) => ({ de: Array.from({ length: n }, (_, i) => t0 + i * M5), a: Array.from({ length: n }, (_, i) => t0 + (i + 1) * M5) });

describe("the shower around a place", () => {
  it("starts after the last hour without rain, and ends with the last wet image", () => {
    const { de, a } = spans(0, 40);
    // Wet at 0-2, dry 3-14 (an hour), wet 15-20 with 30 minutes dry inside, dry after.
    const wet = Array.from({ length: 40 }, (_, i) => i <= 2 || (i >= 15 && i <= 20) || (i >= 27 && i <= 29));
    for (let i = 21; i <= 26; i++) wet[i] = false;
    expect(averse(wet, de, a)).toEqual({ de: 15 * M5, fin: 30 * M5 });
  });

  it("is longer than the images when no hour of them is dry, and is none without rain", () => {
    const { de, a } = spans(0, 30);
    const wet = Array.from({ length: 30 }, (_, i) => i % 6 !== 0);
    expect(averse(wet, de, a)).toEqual({ de: null, fin: 30 * M5 });
    expect(averse(Array(30).fill(false), de, a)).toBeNull();
  });

  it("does not count a gap in the images as dry", () => {
    const { de, a } = spans(0, 20);
    const wet: (boolean | null)[] = Array(20).fill(false);
    wet[19] = true;
    for (let i = 5; i < 18; i++) wet[i] = null;
    // 13 images missing, then 5 dry: less than an hour known to be dry, before the data's start.
    expect(averse(wet, de, a)).toEqual({ de: null, fin: 20 * M5 });
  });
});

describe("the rain fallen", () => {
  it("adds up the lame d'eau of the images ending in the length, and counts the minutes no image with mm covers", () => {
    const mm = (v: number[]) => Float32Array.from(v);
    const ims: [number, number, Float32Array | null][] = [
      [0, M5, mm([1, 0, NaN])],
      [M5, 2 * M5, null],
      [2 * M5, 3 * M5, mm([0.5, 2, NaN])],
      [3 * M5, 4 * M5, mm([0.25, NaN, NaN])],
    ];
    const [out, miss] = somme(ims, 3, 0, 4 * M5);
    expect([...out.slice(0, 2)]).toEqual([1.75, 2]);
    expect(out[2]).toBeNaN();
    expect(miss).toBe(5);
    // From the second image on: the first is left out.
    expect(somme(ims, 3, M5, 4 * M5)[0][0]).toBe(0.75);
  });

  it("takes from the rain gauge the whole hours of the length only, none when one is not measured", () => {
    const fin = 10 * H;
    const rr = [1, 2, 3, 4];
    expect(pluvio(rr, fin, 7.5 * H, fin)).toEqual([7, 8 * H, 10 * H]);
    expect(pluvio(rr, fin, 9.5 * H, fin)).toBeNull();
    expect(pluvio([1, null, 3, 4], fin, 6 * H, fin)).toEqual([null, 6 * H, 10 * H]);
  });

  it("takes the gauge's own last 24 hours for « 24 h », not the hours left by the radar's images", () => {
    // Le Baril, 02/12/2026: the radar from 12:20 the day before, the gauge's last hour 11:00; « 24 h » said 13:00 to 11:00.
    const fin = 11 * H, to = fin + 80 * 60_000, from = to - 24 * H + 60 * 60_000;
    const rr = Array.from({ length: 24 }, () => 1);
    expect(heuresPluvio(rr, fin, "24", from, to)).toEqual([24, fin - 24 * H, fin]);
    expect(heuresPluvio(rr, fin, "3", from, to)).toEqual([3, fin - 3 * H, fin]);
    // Since the start of a shower: the whole hours within it, as before.
    expect(heuresPluvio(rr, fin, "a", fin - 2.5 * H, to)).toEqual(pluvio(rr, fin, fin - 2.5 * H, to));
    expect(cumulsScript()).toContain("pv=(g&&heuresPluvio(g.rr,gf,m,from,to))||null");
    expect(cumulsScript()).toContain(`heuresPluvio=${heuresPluvio}`);
    // The radar's sentence says its window, « du 01/12 à 12:20 au 02/12 à 12:20 », not « sur les 24 dernières heures ».
    expect(cumulsScript()).toContain(`:" "+span(from,to);`);
    expect(cumulsScript()).not.toContain("dernières heures");
  });

  it("looks for the shower within a disc of cells, cut by the grid's edge", () => {
    expect(autour(5, 5, 20, 20, 1)).toEqual([85, 104, 105, 106, 125]);
    expect(autour(0, 0, 20, 20, 1)).toEqual([0, 1, 20]);
  });
});

describe("/meteo's « Pluie tombée »", () => {
  it("is a title in the page, hidden until its script, asked near it, writes the map and the Météo-France stations", () => {
    const html = cumulsSection();
    expect(html).toContain(`data-cumuls="${cumulsScriptPath()}" hidden`);
    expect(html).not.toContain("<option");
    expect(html.length).toBeLessThan(1000);
    const js = cumulsScript();
    // The map and the places are written into the script as a string whose < > & / are escaped.
    expect(js.match(/\\u003coption /g)!.length).toBe(meteofrance.stations().length);
    expect(js).toContain("\\u003eLe Tévelave\\u003c\\u002foption\\u003e");
    expect(js).not.toMatch(/<\/|\u2028|\u2029/);
    // Both scripts are valid JavaScript.
    expect(() => new Script(js)).not.toThrow();
    expect(() => new Script(CUMULS_LOADER)).not.toThrow();
  });

  it("opened on an anchor below it, asks nothing near it until the page is loaded and the scroll has stopped", () => {
    const run = (hash: string, after: boolean | null) => {
      const ev: Record<string, () => void> = {};
      const timers: (() => void)[] = [];
      const seen = { observed: 0, scripts: 0 };
      const cu = { hidden: true, dataset: { cumuls: "/meteo/cumuls.js" }, compareDocumentPosition: () => (after ? 4 : 2) };
      const ctx = {
        location: { hash },
        scrollY: 0,
        document: {
          readyState: "interactive",
          getElementById: (id: string) => (id === "pluie-tombee" ? cu : id === "h-faq" && after !== null ? {} : null),
          createElement: () => ({}),
          head: { append: () => void seen.scripts++ },
        },
        window: { IntersectionObserver: true },
        IntersectionObserver: class { observe() { seen.observed++; } disconnect() {} },
        addEventListener: (e: string, f: () => void) => void (ev[e] = f),
        setTimeout: (f: () => void) => void timers.push(f),
      };
      runInNewContext(`var window=this;${CUMULS_LOADER}`, ctx);
      const tick = (y: number) => { ctx.scrollY = y; timers.shift()!(); };
      return { ctx, cu, ev, seen, tick };
    };
    // No anchor: watched at once, as before.
    const plain = run("", null);
    expect(plain.cu.hidden).toBe(false);
    expect(plain.seen.observed).toBe(1);
    // An anchor below it: nothing before the page's load, nothing while the scroll moves, then watched once it stood still.
    const low = run("#h-faq", true);
    expect(low.seen.observed).toBe(0);
    low.ev.load();
    for (const y of [400, 2000, 6000, 8675]) low.tick(y);
    expect(low.seen.observed).toBe(0);
    low.tick(8675);
    low.tick(8675);
    expect(low.seen.observed).toBe(0);
    low.tick(8675);
    expect(low.seen.observed).toBe(1);
    expect(low.seen.scripts).toBe(0);
    // An anchor above it, or one the page does not have: watched as soon as the page is loaded.
    for (const [hash, after] of [["#h-faq", false], ["#nulle-part", null]] as const) {
      const r = run(hash, after);
      expect(r.seen.observed).toBe(0);
      r.ev.load();
      expect(r.seen.observed).toBe(1);
    }
  });

  it("keeps a target below it in place while its map is drawn, when the browser does not, until the visitor's first gesture", () => {
    const run = (hash: string, after: boolean | null) => {
      const ev: Record<string, () => void> = {};
      const timers: (() => void)[] = [];
      const seen = { scrolls: [] as number[], observers: 0, behavior: "" };
      let near: ((e: { isIntersecting: boolean }[]) => void) | undefined;
      let resized: (() => void) | undefined;
      const target = { top: 80, getBoundingClientRect: () => ({ top: target.top }) };
      const cu = { hidden: true, dataset: { cumuls: "/meteo/cumuls.js" }, compareDocumentPosition: () => (after ? 4 : 2) };
      const ctx = {
        location: { hash },
        scrollY: 3000,
        document: {
          readyState: "complete",
          getElementById: (id: string) => (id === "pluie-tombee" ? cu : id === "communes" && after !== null ? target : null),
          createElement: () => ({}),
          head: { append: () => {} },
        },
        window: { IntersectionObserver: true, ResizeObserver: true },
        IntersectionObserver: class { constructor(f: typeof near) { near = f; } observe() {} disconnect() {} },
        ResizeObserver: class { constructor(f: () => void) { resized = f; seen.observers++; } observe() { resized!(); } disconnect() {} },
        scrollBy: (o: { top: number; behavior: string }) => { seen.scrolls.push(o.top); seen.behavior = o.behavior; target.top -= o.top; },
        addEventListener: (e: string, f: () => void) => void (ev[e] = f),
        setTimeout: (f: () => void) => void timers.push(f),
      };
      runInNewContext(`var window=this;${CUMULS_LOADER}`, ctx);
      // The scroll stands still (3 readings), the section is watched, the visitor is near it: its script is asked.
      for (let i = 0; i < 4 && timers.length; i++) timers.shift()!();
      near!([{ isIntersecting: true }]);
      const grow = (moved: number) => { target.top += moved; resized?.(); };
      return { ev, seen, target, grow };
    };
    // A target below it, the browser without scroll anchoring: the page follows the target, by what it moved.
    const sans = run("#communes", true);
    expect(sans.seen.observers).toBe(1);
    expect(sans.seen.scrolls).toEqual([]);
    sans.grow(160);
    sans.grow(608);
    expect(sans.seen.scrolls).toEqual([160, 608]);
    expect(sans.seen.behavior).toBe("instant");
    expect(sans.target.top).toBe(80);
    // The browser kept it (scroll anchoring): nothing more.
    sans.grow(0);
    expect(sans.seen.scrolls).toHaveLength(2);
    // After the visitor's first gesture, the page is theirs.
    sans.ev.wheel();
    sans.grow(300);
    expect(sans.seen.scrolls).toHaveLength(2);
    // No anchor, or one above it: nothing kept.
    expect(run("", null).seen.observers).toBe(0);
    expect(run("#communes", false).seen.observers).toBe(0);
  });

  it("serves its script at its address, kept a year", async () => {
    const res = await site(new Request(`https://rundata.re${cumulsScriptPath()}`), new Cache(new MemoryStore()), () => {});
    expect(res!.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await res!.text()).toBe(cumulsScript());
  });
});

describe("the block's lines, the measure first", () => {
  const mm = (v: number) => `${v.toLocaleString("fr-FR")} mm`;
  const span = (a: number, b: number) => `de ${a / H}:00 à ${b / H}:00`;
  const words = (p: (string | [string, string])[]) => p.map((x) => (typeof x === "string" ? x : x[0])).join("");

  it("says the rain gauge's whole hours in bold, the radar's estimate below, without the gap sentence when they agree", () => {
    const [gras, petit] = phrases("Cilaos", "de Cilaos", 3.2, " sur les 3 dernières heures", [3, 9 * H, 12 * H], 3.1, NaN, "", mm, span);
    expect(gras).toBe("Cilaos : 3 mm mesurés au pluviomètre de 9:00 à 12:00.");
    expect(petit).toEqual([" Le radar de Météo-France estime 3,2 mm au même endroit sur les 3 dernières heures : une estimation du radar, pas la mesure du pluviomètre."]);
  });

  it("adds the gap sentence, with the two official links, from 5 mm and twice the other on the same hours, a zero counting", () => {
    const [, petit] = phrases("Cilaos", "de Cilaos", 1, " sur la dernière heure", [0, 11 * H, 12 * H], 6, NaN, " Il manque 15 min d'images.", mm, span);
    expect(words(petit)).toBe(" Le radar de Météo-France estime 1 mm au même endroit sur la dernière heure : une estimation du radar, pas la mesure du pluviomètre. Il manque 15 min d'images." +
      " Sur les mêmes heures, le pluviomètre a mesuré 0 mm et le radar estime 6 mm. Le pluviomètre mesure en un point ; le radar estime d'en haut, par carrés d'environ 550 m." +
      " Un chiffre bas ne veut pas dire qu'il n'a pas plu fort tout près : avant de traverser une ravine ou un radier, voyez la vigilance et le niveau des rivières.");
    expect(petit.filter((x) => typeof x !== "string")).toEqual([["vigilance", "/vigilance"], ["niveau des rivières", "/crues"]]);
    // Below 5 mm, or less than twice, or the radar not seeing those hours: no gap sentence.
    for (const [x, yp] of [[0, 4.9], [5, 9], [8, NaN]]) expect(phrases("Cilaos", "de Cilaos", 1, "", [x, 0, H], yp, NaN, "", mm, span)[1]).toHaveLength(1);
    expect(phrases("Cilaos", "de Cilaos", 1, "", [10, 0, H], 5, NaN, "", mm, span)[1]).toHaveLength(6);
  });

  it("puts the radar in bold, with « estimés », when the gauge has no whole hour or misses one", () => {
    expect(phrases("Le Port", "du Port", 2.4, " depuis le début de l'averse, aujourd'hui à 14:05", null, NaN, NaN, "", mm, span)).toEqual([
      "Le Port : 2,4 mm estimés par le radar depuis le début de l'averse, aujourd'hui à 14:05.",
      [" Une estimation, pas une mesure. Le pluviomètre du Port donne la pluie heure par heure : pas encore d'heure entière sur cette durée."],
    ]);
    expect(phrases("Le Port", "du Port", 2.4, "", [null, 9 * H, 12 * H], NaN, NaN, "", mm, span)[1]).toEqual([" Une estimation, pas une mesure. Le pluviomètre du Port n'a pas mesuré toutes les heures de cette durée."]);
  });

  it("keeps the rain gauge in bold when rain fell after its last published hour, the radar's later millimetres below", () => {
    const recent = phrases("Le Port", "du Port", 4, " sur les 3 dernières heures", [0.5, 9 * H, 11 * H], 0.4, 1, "", mm, span, 12 * H);
    expect(recent).toEqual([
      "Le Port : 0,5 mm mesurés au pluviomètre de 9:00 à 11:00.",
      [" Le radar de Météo-France estime 4 mm au même endroit sur les 3 dernières heures, dont 1 mm de 11:00 à 12:00, après la dernière heure publiée du pluviomètre : une estimation du radar, pas la mesure du pluviomètre."],
    ]);
    // Less than 1 mm since: no « dont ».
    expect(phrases("Le Port", "du Port", 4, " sur les 3 dernières heures", [0.5, 9 * H, 11 * H], 0.4, 0.9, "", mm, span, 12 * H)[1])
      .toEqual([" Le radar de Météo-France estime 4 mm au même endroit sur les 3 dernières heures : une estimation du radar, pas la mesure du pluviomètre."]);
  });

  it("leaves the radar's sentence at normal size, right under the measure, from 5 mm after the gauge's last published hour", () => {
    const [gras, petit, sous] = phrases("Le Port", "du Port", 12, " sur les 3 dernières heures", [0.5, 9 * H, 11 * H], 0.4, 11.5, " Il manque 15 min d'images.", mm, span, 12 * H);
    expect(gras).toBe("Le Port : 0,5 mm mesurés au pluviomètre de 9:00 à 11:00.");
    expect(sous).toBe("Le radar de Météo-France estime 12 mm au même endroit sur les 3 dernières heures, dont 11,5 mm de 11:00 à 12:00, après la dernière heure publiée du pluviomètre : une estimation du radar, pas la mesure du pluviomètre.");
    expect(petit).toEqual([" Il manque 15 min d'images."]);
    // Just under 5 mm: the radar stays below, in small, and there is no third line.
    expect(phrases("Le Port", "du Port", 6, "", [0.5, 9 * H, 11 * H], 0.4, 4.9, "", mm, span, 12 * H)).toHaveLength(2);
  });

  it("says when the radar has no estimate at the place, in either case", () => {
    expect(phrases("Cilaos", "de Cilaos", NaN, " sur la dernière heure", [2, 11 * H, 12 * H], NaN, NaN, "", mm, span)[1]).toEqual([" Le radar de Météo-France n'a pas d'estimation au même endroit sur la dernière heure."]);
    expect(phrases("Cilaos", "de Cilaos", NaN, " sur la dernière heure", null, NaN, NaN, " Pas de pluie vue.", mm, span)).toEqual([
      "Cilaos : pas d'estimation du radar sur la dernière heure.",
      [" Le pluviomètre de Cilaos donne la pluie heure par heure : pas encore d'heure entière sur cette durée. Pas de pluie vue."],
    ]);
  });

  it("names the rain gauge with its article, elided before a vowel", () => {
    expect(["Le Port", "Les Avirons - CIRAD", "Aurère", "Îlet à Cordes", "Étang Saint-Leu - CIRAD", "Cilaos", "La Nouvelle"].map(deStation))
      .toEqual(["du Port", "des Avirons - CIRAD", "d'Aurère", "d'Îlet à Cordes", "d'Étang Saint-Leu - CIRAD", "de Cilaos", "de La Nouvelle"]);
    // In the menu of the page's script, escaped as its other attributes (inScript).
    expect(cumulsScript()).toContain(`data-de=\\"d\\u0026#39;Aurère\\"`);
  });

  it("is written into the page's script as it is", () => {
    expect(cumulsScript()).toContain(`phrases=${phrases}`);
  });
});
