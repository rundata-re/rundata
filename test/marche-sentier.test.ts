/** An ONF trail's figures from one walk, whatever its sections, and what they count or leave out (src/tools/marche.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import type { Carte } from "../src/providers/sentiers.js";
import { type CasSentier, measure, type Point, sentier, SENTIERS, type TraceOnf } from "../src/providers/traces.js";
import { chiffresDits, marcher } from "../src/tools/marche.js";
import { sentiersRandonnee } from "../src/tools/sentiers.js";
import { boutsSentier } from "../src/traces/bouts.js";
import { buildTrail } from "../src/web/data.js";
import { tracePage } from "../src/web/domains.js";

const plat = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
/** Points given in hundreds of metres east and north of a place, with their altitude. */
const pts = (...xs: [number, number, number][]): Point[] => xs.map(([x, y, ele]) => ({ lon: 55.5 + (x * 100) / 103_850, lat: -21.1 + (y * 100) / 111_195, ele }));
const sec = (...xs: [number, number, number][]) => ({ points: pts(...xs) });
const km = (pieces: Point[][]) => Math.round(measure(pieces).km * 10) / 10;
const bout = (x: number, y: number) => pts([x, y, 0])[0];

describe("un parcours d'un bout à l'autre", () => {
  it("a. un chemin dessiné deux fois compte une fois", () => {
    const aller = sec([0, 0, 100], [5, 0, 150], [10, 0, 200]);
    const m = marcher([aller, { points: [...aller.points].reverse() }], undefined, [bout(0, 0), bout(10, 0)]);
    expect(km(m.pieces)).toBe(1);
    expect(m.relief).toEqual({ dplus: 100, dmoins: 0, alt_min: 100, alt_max: 200 });
    // The map and the GPX keep every section.
    expect(m.troncons).toHaveLength(2);
  });

  it("b. avec une variante, le chemin le plus court, du bout le plus bas", () => {
    const m = marcher([
      sec([15, 0, 300], [10, 0, 200]), sec([10, 0, 200], [7, 8, 400], [5, 0, 150]), sec([10, 0, 200], [5, 0, 150]), sec([0, 0, 100], [5, 0, 150]),
    ], "variante", [bout(15, 0), bout(0, 0)]);
    expect(km(m.pieces)).toBe(1.5);
    expect(m.relief).toEqual({ dplus: 200, dmoins: 0, alt_min: 100, alt_max: 300 });
    expect(m.troncons[0].points[0].ele).toBe(100);
  });

  it("joint un tronçon qui arrive au milieu d'un autre, et deux bouts à moins de 30 m, jamais plus loin", () => {
    const long = sec([0, 0, 100], [10, 0, 200]);
    const m = marcher([long, sec([5, 0, 150], [5, 3, 180]), sec([5, 3.2, 182], [5, 6, 210])], undefined, [bout(0, 0), bout(5, 6)]);
    expect(km(m.pieces)).toBe(1.1);
    // 100 m apart: no walk, the sections end to end as before.
    expect(marcher([long, sec([11, 0, 210], [20, 0, 300])], undefined, [bout(0, 0), bout(20, 0)]).pieces).toHaveLength(2);
    // Ends of the bundle the lines of the day no longer reach.
    expect(marcher([long, sec([10, 0, 200], [20, 0, 300])], undefined, [bout(0, 0), bout(40, 0)]).pieces).toHaveLength(2);
  });

  it("c, d. sans parcours unique : ni montée ni profil, les altitudes gardées", () => {
    for (const cas of ["boucle", "reseau"] as CasSentier[]) {
      expect(marcher([sec([0, 0, 100], [5, 0, 150]), sec([5, 0, 150], [5, 9, 420])], cas).relief).toMatchObject({ casse: "parcours", alt_min: 100, alt_max: 420 });
    }
  });
});

describe("les sentiers du paquet", () => {
  const de = (slug: string) => sentier(slug)!;
  it("chacun son cas et sa longueur", () => {
    expect(de("la-nouvelle-maison-laclos")).toMatchObject({ cas: "variante", km: 3.7 });
    expect(de("sentier-des-trous-blancs")).toMatchObject({ cas: "variante", km: 2.1 });
    expect(de("sentier-du-gol")).toMatchObject({ cas: "boucle", km: 3.3 });
    expect(de("sentier-botanique-de-notre-dame-de-la-paix")).toMatchObject({ cas: "boucle", km: 1.4 });
    // Each of its sections is in the ONF's layer twice.
    expect(de("sentier-du-grand-bord")).toMatchObject({ cas: "reseau", km: 9 });
    expect(de("boucle-de-diore")).toMatchObject({ km: 1.5 });
    expect(de("boucle-de-diore").cas).toBeUndefined();
  });

  it("une montée ou aucune, selon le cas, et la phrase qui le dit", () => {
    for (const [nom, t] of Object.entries(SENTIERS)) {
      const f = boutsSentier(t.slug)!.forme;
      if (f === "branches" || f === "autre") expect(t.cas, nom).toBe("reseau");
      if (f === "raquette") expect(t.cas, nom).toBe("raquette");
      if (t.cas === "boucle" || t.cas === "reseau") {
        expect(t.dplus ?? t.dmoins, nom).toBeUndefined();
        expect(t.alt_max, nom).toBeTypeOf("number");
      } else if (t.cas) expect(t.dplus, nom).toBeTypeOf("number");
      expect(!!chiffresDits(t), nom).toBe(!!t.cas);
    }
    expect(plat(chiffresDits({ cas: "variante" })!)).toBe("Ces chiffres vont d'un bout à l'autre par le chemin le plus court. L'ONF dessine aussi une variante.");
    expect(plat(chiffresDits({ cas: "boucle" })!)).toBe("Ce sentier a une boucle en chemin : la longueur compte tous ses tronçons, une seule fois chacun. rundata.re ne donne ni montée ni profil.");
    expect(plat(chiffresDits({ cas: "reseau" })!)).toBe("Ce sentier n'a pas un parcours unique : la longueur compte tous ses tronçons, une seule fois chacun. rundata.re ne donne ni montée ni profil.");
    expect(chiffresDits({ cas: "raquette", dplus: 12 })).toBe("La longueur, la montée et la descente comptent une seule fois la partie commune à l'aller et au retour.");
    expect(chiffresDits({ cas: "raquette" })).toBe("La longueur compte une seule fois la partie commune à l'aller et au retour.");
  });
});

describe("la fiche et l'outil", () => {
  const NOW = new Date();
  const carte: Carte = {
    mise_a_jour: NOW.toISOString(),
    sentiers: Object.values(SENTIERS).map((s) => ({ nom: s.onf[0], statut: "ouvert", longueur_km: s.km, points: boutsSentier(s.slug)!.bouts.map((b): [number, number] => [b.lon, b.lat]) })),
    routes: [],
  };
  let cache: Cache;
  beforeEach(async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    cache = new Cache(new MemoryStore());
    await cache.get("onf:sentiers", 3600, async () => carte);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each(["sentier-du-gol", "sentier-du-grand-bord"])("%s : la phrase, les altitudes, ni montée ni profil", async (slug) => {
    const t = sentier(slug)!;
    const ends = boutsSentier(slug)!.bouts;
    const a = ends[0] ?? { lon: 55.39, lat: -21.08 };
    const b = ends[1] ?? { lon: 55.4, lat: -21.09 };
    const points: Point[] = [{ lon: a.lon, lat: a.lat, ele: 1700 }, { lon: b.lon, lat: b.lat, ele: 1900 }];
    await cache.get(`onf:trace:${slug}`, 3600, async () => ({ nom: t.nom, troncons: [{ statut: "ouvert", points }, { statut: "ouvert", points: [...points].reverse() }] }) as unknown as TraceOnf);
    const d = await buildTrail(cache, t, NOW);
    expect(d).toMatchObject({ km: t.km, alt_min: 1700, alt_max: 1900, profil: [] });
    expect(d.dplus).toBeUndefined();
    const h = plat(tracePage("https://rundata.re", "sentier", slug, t.nom, { value: d, fetchedAt: NOW, stale: false }, NOW).replaceAll("&#39;", "'"));
    expect(h).toContain(plat(chiffresDits(t)!));
    expect(h).not.toMatch(/Dénivelé positif|id="h-profil"|Ce sentier n'est pas une boucle/);
    const r = JSON.parse((await sentiersRandonnee(cache, t.nom, NOW)).content[0].text).sentiers_nommes.find((x: { sentier: string }) => x.sentier === t.nom);
    expect(r).toMatchObject({ longueur_km: t.km, altitude_max_m: 1900, chiffres_precision: chiffresDits(t) });
    expect(r.denivele_positif_m).toBeUndefined();
  });

  it("le parcours en détail va d'un bout à l'autre, « km » jamais séparé de son chiffre", async () => {
    const slug = "la-nouvelle-maison-laclos";
    const t = sentier(slug)!;
    const [x, y] = boutsSentier(slug)!.bouts;
    // The walk in two sections, then the whole way drawn again the other way, a little aside.
    const au = (k: number, ele: number, dx = 0): Point => ({ lon: x.lon + (y.lon - x.lon) * k + dx, lat: x.lat + (y.lat - x.lat) * k, ele });
    const troncons = [[au(0, 1512), au(0.5, 1379)], [au(0.5, 1379), au(1, 1441)], [au(1, 1441), au(0.7, 1400, 0.001), au(0.3, 1450, 0.001), au(0, 1512)]].map((points) => ({ statut: "ouvert", points }));
    await cache.get(`onf:trace:${slug}`, 3600, async () => ({ nom: t.nom, troncons }) as unknown as TraceOnf);
    const d = await buildTrail(cache, t, NOW);
    const h = tracePage("https://rundata.re", "sentier", slug, t.nom, { value: d, fetchedAt: NOW, stale: false }, NOW).replaceAll("&#39;", "'");
    const detail = h.slice(h.indexOf('id="h-parcours"'));
    expect(plat(detail)).toMatch(/La trace va de 1 441 m d'altitude à 1 512 m, son point le plus haut, avec un point bas à 1 379 m au km 1,2\./);
    // Under the figures, and there only.
    expect(plat(h.slice(h.indexOf("</dl>"), h.indexOf("</dl>") + 200))).toContain("L'ONF dessine aussi une variante.");
    expect(detail).not.toContain("L'ONF dessine aussi une variante.");
    expect(detail).toMatch(/km\u00a0\d/);
    expect(detail).not.toMatch(/km \d/);
  });

  it("un sentier sans montée connue ne passe pas le filtre de dénivelé", async () => {
    const noms = async (f: object) => (JSON.parse((await sentiersRandonnee(cache, undefined, NOW, { longueur_min_km: 9, longueur_max_km: 9, ...f })).content[0].text).sentiers_ouverts as { sentier: string }[]).map((x) => x.sentier);
    expect(await noms({})).toContain("Sentier du Grand Bord");
    expect(await noms({ denivele_max_m: 5000 })).not.toContain("Sentier du Grand Bord");
  });
});
