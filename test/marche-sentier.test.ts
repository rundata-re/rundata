/** An ONF trail's figures from one walk, whatever its sections, and what they count or leave out (src/tools/marche.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import type { Carte } from "../src/providers/sentiers.js";
import { type CasSentier, measure, type Point, sentier, SENTIERS, type TraceOnf } from "../src/providers/traces.js";
import { chiffresDits, marcher } from "../src/tools/marche.js";
import { fits, sentiersRandonnee } from "../src/tools/sentiers.js";
import { boutsSentier } from "../src/traces/bouts.js";
import { buildRandonnees, buildTrail, trailGpx } from "../src/web/data.js";
import { randonneesPage, tracePage } from "../src/web/domains.js";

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
      // The ONF draws less than 50 m of it: 0 km, and nothing else has that length.
      expect(t.cas === "bout", nom).toBe(t.km === 0);
      if (t.cas === "boucle" || t.cas === "reseau" || t.cas === "bout") {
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
    routes: [{ nom: "Route Forestière de la Roche Écrite (RF01)", circulation: "Circulation autorisée", longueur_km: 10, points: [[55.45, -20.95], [55.44, -20.97]] }],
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

  it("un bout de moins de 50 m (Route Forestière du Gol) : ni « 0 km », ni montée, ni profil, et la phrase qui le dit", async () => {
    const t = sentier("route-forestiere-du-gol-rf61")!;
    const points: Point[] = [{ lon: 55.364314, lat: -21.279921, ele: 6.8 }, { lon: 55.364252, lat: -21.280059, ele: 6.1 }];
    await cache.get(`onf:trace:${t.slug}`, 3600, async () => ({ nom: t.nom, troncons: [{ statut: "fermé", points }] }) as unknown as TraceOnf);
    const d = await buildTrail(cache, t, NOW);
    expect(d).toMatchObject({ km: 0, profil: [] });
    const brut = tracePage("https://rundata.re", "sentier", t.slug, t.nom, { value: d, fetchedAt: NOW, stale: false }, NOW).replaceAll("&#39;", "'");
    const h = plat(brut);
    expect(h).toContain("<title>Route Forestière du Gol (RF61) : fermé");
    expect(h).toContain('<meta name="description" content="Fermé. Route Forestière du Gol (RF61) (Littoral, La Réunion).');
    expect(h).toContain("La carte de l'ONF en dessine moins de 50 m : rundata.re ne donne ni longueur, ni dénivelé, ni profil.");
    expect(h).not.toMatch(/\b0 km|<dt>Longueur|<dt>Dénivelé|id="h-profil"|n'est pas une boucle|id="h-bouts"/);
    const g = plat(await trailGpx(cache, "https://rundata.re", t, NOW));
    expect(g).toContain("longueur non connue. État");
    expect(g).not.toMatch(/\b0 km|dénivelé/);
    const r = JSON.parse((await sentiersRandonnee(cache, "Route Forestière du Gol", NOW)).content[0].text).sentiers_nommes.find((x: { sentier: string }) => x.sentier === t.nom);
    expect(r.chiffres_precision).toBe(chiffresDits(t));
    expect(r.longueur_km ?? r.denivele_positif_m).toBeUndefined();
    // Its ends would be those of the 17 m drawn, said as the trail's.
    expect(r.parcours?.bouts).toBeUndefined();
    const dit = JSON.stringify(JSON.parse((await sentiersRandonnee(cache, t.nom, NOW)).content[0].text));
    expect(dit).toContain("Route Forestière du Gol (RF61) : ouvert.");
    expect(dit).not.toContain("n'est pas une boucle");
  });

  it("la route du Gol ouverte : aucun filtre de longueur ne la prend, et sa description n'annonce pas de profil", async () => {
    const GOL = "Route Forestière du Gol (RF61)";
    expect(carte.sentiers.find((x) => x.nom === GOL)?.statut).toBe("ouvert");
    // At most 0,1 km: the answer's list is whole, not cut at its first ten.
    const { autour } = JSON.parse((await sentiersRandonnee(cache, "L'Étang-Salé", NOW, { longueur_max_km: 0.1 })).content[0].text);
    expect(autour.sentiers_ouverts.map((x: { sentier: string }) => x.sentier)).toEqual(["Piste du Gouffre d'Étang-Salé"]);
    for (const f of [{ longueur_max_km: 5 }, { longueur_min_km: 0 }, { longueur_min_km: 0, longueur_max_km: 5 }]) {
      expect(fits(f, 0), JSON.stringify(f)).toBe(false);
      expect(fits(f, 0.1), JSON.stringify(f)).toBe(true);
    }
    expect(fits(undefined, 0)).toBe(true);

    const t = sentier("route-forestiere-du-gol-rf61")!;
    const points: Point[] = [{ lon: 55.364314, lat: -21.279921, ele: 6.8 }, { lon: 55.364252, lat: -21.280059, ele: 6.1 }];
    await cache.get(`onf:trace:${t.slug}`, 3600, async () => ({ nom: t.nom, troncons: [{ statut: "ouvert", points }] }) as unknown as TraceOnf);
    const d = await buildTrail(cache, t, NOW);
    const h = plat(tracePage("https://rundata.re", "sentier", t.slug, t.nom, { value: d, fetchedAt: NOW, stale: false }, NOW).replaceAll("&#39;", "'"));
    const description = h.match(/name="description" content="([^"]*)"/)![1];
    expect(description).toMatch(/^Route Forestière du Gol \(RF61\) \(.*Trace GPS à télécharger \(GPX\)\.$/);
  });

  it("le filtre de /randonnees : une longueur non connue sort de chaque distance, et reste sous « toutes »", async () => {
    const h = randonneesPage("https://rundata.re", { value: await buildRandonnees(cache, NOW), fetchedAt: NOW, stale: false }, NOW).replaceAll("&#39;", "'");
    const script = h.match(/<script[^>]*>(\(\(\)=>\{const f=document\.getElementById\("rf"\).*?)<\/script>/s)![1];
    const items = [...h.matchAll(/<li [^>]*?data-k="[^>]*>(?:(?!<\/li>).)*/gs)].map(([li]) => ({
      dataset: Object.fromEntries([...li.slice(0, li.indexOf(">")).matchAll(/data-(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]])) as Record<string, string>,
      textContent: [...li.matchAll(/>([^<]+)/g)].map((m) => m[1]).join(" "), closest: () => null, hidden: false,
    }));
    let run = () => {};
    const f = { hidden: true, q: { value: "" }, km: { value: "0-1e9" }, dp: { value: "0-1e9" }, ouv: { checked: false }, bo: { value: "" }, addEventListener: (e: string, g: () => void) => { if (e === "input") run = g; } };
    const note = { textContent: "" };
    new Function("document", "location", script)({
      getElementById: (id: string) => (id === "rf" ? f : id === "rf-n" ? note : { addEventListener: () => {} }),
      querySelectorAll: (q: string) => (q === "li[data-k]" ? items : []),
    }, {});
    const gol = items.find((x) => x.textContent.includes("(RF61)"))!;
    const court = items.find((x) => x.textContent.includes("Piste du Gouffre"))!;
    const vus = (v: string) => { f.km.value = v; run(); return [!gol.hidden, !court.hidden]; };
    expect(gol.dataset.km).toBeUndefined();
    expect(vus("0-1e9")).toEqual([true, true]);
    expect(vus("0-5")).toEqual([false, true]);
    expect(vus("5-10")).toEqual([false, false]);
    expect(vus("20-1e9")).toEqual([false, false]);
  });

  it("un sentier au nom de route forestière se trouve par son nom entier ou son code, quand aucune route n'a ce code", async () => {
    const dit = async (q: string) => JSON.parse((await sentiersRandonnee(cache, q, NOW)).content[0].text);
    // No road of the map has their code (01/01/2027); RF27, RF30 and RF61 were closed.
    for (const nom of ["Chemin route forestière de Bois Blanc (RF18)", "Piste Forestière de la Plaine des Merles (RF21)", "Route Forestière de la Léocadie (RF27)",
      "Route Forestière de la Source (RF30)", "Route Forestière du Piton Textor (RF46)", "Route Forestière du Chalet des Pâtres (RF49)",
      "Route Forestière du Piton des Neiges (RF50)", "Route Forestière du Gol (RF61)", "Route Forestière de l'Eden (RF80)"]) {
      const code = nom.match(/RF\d+/)![0];
      for (const q of [nom, code, code.replace("RF", "RF ")]) expect((await dit(q)).sentiers_nommes?.map((x: { sentier: string }) => x.sentier), q).toContain(nom);
    }
    for (const q of ["RF99", "Route Forestière du Gol (RF99)"]) {
      const r = await dit(q);
      expect(r.resume, q).toContain("Pas de route forestière « RF99 » sur la carte de l'ONF.");
      expect(r.sentiers_nommes, q).toBeUndefined();
    }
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
