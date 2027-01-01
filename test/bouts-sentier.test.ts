/** An ONF trail's two ends in words, whether it comes back, and the way back said only when all it takes is open (src/tools/bouts.ts). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import type { Carte, Statut } from "../src/providers/sentiers.js";
import { SENTIERS, sentier } from "../src/providers/traces.js";
import { type Bouts, nomBout, retourDit } from "../src/tools/bouts.js";
import { parcoursOf, type Pt } from "../src/tools/parcours.js";
import { repereOf, sentiersRandonnee } from "../src/tools/sentiers.js";
import { boutsSentier, enBoucle } from "../src/traces/bouts.js";
import type { TraceAnswer } from "../src/web/data.js";
import { tracePage } from "../src/web/domains.js";

const NOW = new Date("2027-01-01T06:00:00Z");
const plat = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
/** The ONF's map with every trail of the bundle open, but those said otherwise; roads closed to traffic by name. */
const carte = (autres: Record<string, Statut> = {}, fermees: string[] = []): Carte => ({
  mise_a_jour: "2026-12-30T06:00:00Z",
  sentiers: Object.entries(SENTIERS).map(([nom, s]) => ({ nom: s.onf[0], statut: autres[nom] ?? "ouvert", longueur_km: s.km, points: boutsSentier(s.slug)!.bouts.map((b): [number, number] => [b.lon, b.lat]) })),
  routes: fermees.map((nom) => ({ nom, circulation: "Circulation interdite", longueur_km: 1, points: [] })),
});
/** A trail's line from one end to the other, with the altitudes given. */
const ligne = (slug: string, ...alts: number[]): Pt[] => boutsSentier(slug)!.bouts.map((b, i): Pt => (alts[i] != null ? [b.lon, b.lat, alts[i]] : [b.lon, b.lat]));
const bouts = (slug: string, l: Pt[], c = carte()) => parcoursOf([l], sentier(slug)!.nom, slug, repereOf(c, NOW)).bouts;
const FRANCIA = "sentier-francoise-francia";

describe("les deux bouts d'un sentier", () => {
  it("dit ce que chaque bout rejoint, le bas d'abord, sans dire d'où partir", () => {
    // Drawn from the top: the lower end is still said first.
    const b = bouts(FRANCIA, ligne(FRANCIA, 1316, 1601).reverse())!;
    expect(b.bouts.map((x, i) => [nomBout(b, i), x.alt, x.touche])).toEqual([
      ["Bout du bas", 1316, [{ nom: "Route des Cryptomérias", slug: "route-des-cryptomerias", etat: "ouvert" }]],
      ["Bout du haut", 1601, [{ nom: "Sentier de Cambour", slug: "sentier-de-cambour", etat: "ouvert" }]],
    ]);
    expect(plat(retourDit(b))).toBe("Ce sentier n'est pas une boucle : ses deux bouts sont à 1,6 km l'un de l'autre à vol d'oiseau. L'ONF ne dit pas de quel bout partir. rundata.re ne trouve pas de boucle de 15 km ou moins par les autres sentiers et routes de l'ONF.");
  });

  it("ne dit un retour que si tout ce qu'il emprunte est ouvert", () => {
    const s = "roche-ancree-grand-place";
    const dit = (c: Carte) => plat(retourDit(bouts(s, ligne(s), c)!));
    expect(dit(carte())).toMatch(/Un retour à pied relie ses deux bouts sur la carte de l'ONF, par Tour de Grand Place, Sentier Tifane et Cayenne - Roche Ancrée : 6,6 km en tout/);
    // Closed: said so, and only then.
    const ferme = dit(carte({ "Sentier Tifane": "fermé" }));
    expect(ferme).not.toContain("Un retour à pied");
    expect(ferme).toContain("passe par un sentier que l'ONF donne fermé : ne pas le prendre.");
    // Closed in part: a section closed, another open.
    const c = carte();
    c.sentiers.push({ ...c.sentiers.find((x) => x.nom === "Sentier Tifane")!, statut: "fermé" });
    expect(dit(c)).toContain("passe par un sentier que l'ONF donne fermé en partie : ne pas le prendre.");
    // Out of the ONF's management: its state is not known, never « fermé ».
    const inconnu = dit(carte({ "Sentier Tifane": "hors gestion ONF" }));
    expect(inconnu).toContain("passe par un sentier ou une route dont rundata.re ne peut pas dire s'il est ouvert à pied : il n'est pas proposé ici.");
    expect(inconnu).not.toMatch(/fermé|Un retour à pied/);
    // The trail itself closed: no way back spoken of at all.
    expect(dit(carte({ "Roche Ancrée - Grand Place": "fermé" }))).not.toMatch(/retour|boucle de/);
    // A road closed to traffic: the ONF does not say closed on foot, nor does the page.
    const t = "sentier-de-grande-terre";
    expect(retourDit(bouts(t, ligne(t))!)).toContain("Route Forestière du Tévelave (RF06)");
    const route = bouts(t, ligne(t), carte({}, ["Route Forestière du Tévelave (RF06)"]))!;
    expect(route).toMatchObject({ sans_retour: "inconnu" });
    expect(retourDit(route)).not.toContain("fermé");
  });

  it("un sentier à variante : un retour existe, sa longueur n'est pas connue, jamais « ne trouve pas de boucle »", () => {
    for (const s of ["la-nouvelle-maison-laclos", "sentier-des-trous-blancs"]) {
      const b = bouts(s, ligne(s))!;
      expect(b, s).toMatchObject({ sans_retour: "variante" });
      expect(plat(retourDit(b)), s).toContain("Un retour existe sur la carte de l'ONF, mais ce sentier a une variante : la longueur de la boucle n'est pas connue, elle n'est pas proposée ici.");
      expect(retourDit(b), s).not.toMatch(/ne trouve pas de boucle|Un retour à pied/);
    }
  });

  it("ne propose pas un retour dont la montée n'est pas connue", () => {
    for (const { slug } of Object.values(SENTIERS)) for (const r of boutsSentier(slug)!.retours) expect(r.dplus, slug).toBeTypeOf("number");
    expect(plat(retourDit({ forme: "simple", bouts: [], ecart_m: 1500, sans_retour: "montee" } satisfies Bouts))).toContain("sa montée n'est pas connue : il n'est pas proposé ici.");
  });

  it("sans l'état de la carte, ne dit ni « ouvert » ni retour", () => {
    const s = "roche-ancree-grand-place";
    const b = parcoursOf([ligne(s)], sentier(s)!.nom, s, null).bouts!;
    expect(b.retour).toBeUndefined();
    expect(b.sans_retour).toBeUndefined();
    expect(b.bouts.flatMap((x) => x.touche.map((v) => v.etat))).toEqual(expect.arrayContaining([undefined]));
    expect(JSON.stringify(b)).not.toContain("ouvert");
  });

  it("se tait quand l'ONF a redessiné le sentier", () => {
    const [a, z] = ligne(FRANCIA);
    expect(bouts(FRANCIA, [a, [z[0] + 0.002, z[1]]])).toBeUndefined();
  });

  it("reconnaît une boucle, et une boucle au bout d'un chemin, pas un demi-tour au bout d'une piste", () => {
    for (const s of ["tour-de-grand-place", "sentier-du-piton-d-enchaing"]) expect(enBoucle(s), s).toBe(true);
    for (const s of [FRANCIA, "piste-dfci-de-la-glaciere", "route-de-l-aire-d-accueil-de-mamode-camp"]) expect(enBoucle(s), s).toBe(false);
    const s = "sentier-theophile";
    expect(plat(retourDit(bouts(s, [...ligne(s), [55.3915, -21.0435]])!))).toBe("Ce sentier se termine par une boucle : on revient par le même bout.");
  });

  it("chaque sentier du paquet a ses bouts, et chaque retour tient dans 15 km", () => {
    for (const { slug } of Object.values(SENTIERS)) {
      const b = boutsSentier(slug)!;
      expect(b, slug).toBeDefined();
      if (b.forme === "simple") expect(b.bouts, slug).toHaveLength(2);
      for (const r of b.retours) {
        expect(r.km, slug).toBeLessThanOrEqual(15);
        for (const v of [...r.par, ...r.prend]) if ("slug" in v) expect(sentier(v.slug), v.slug).toBeDefined();
      }
    }
  });
});

describe("la fiche et l'outil disent la même chose", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("sur la page : les deux bouts, leurs liens et la trace sans « départ »", () => {
    const l = ligne(FRANCIA, 1316, 1601);
    const d = {
      nom: "Sentier Françoise Francia", slug: FRANCIA, genre: "sentier", km: 1.8, dplus: 284, dmoins: 0, alt_min: 1316, alt_max: 1601, etat: "Ouvert d'après l'ONF", ferme: false,
      troncons: [{ etat: "ouvert" }], lignes: [{ etat: "ouvert", points: l.map(([x, y]) => [x, y]) }], profil: [{ km: 0, ele: 1316 }, { km: 1.8, ele: 1601 }],
      randonnees: [], fermes: [], inconnus: [], sources: [], parcours: parcoursOf([l], "Sentier Françoise Francia", FRANCIA, repereOf(carte(), NOW)),
    } as unknown as TraceAnswer;
    const h = tracePage("https://rundata.re", "sentier", FRANCIA, d.nom, { value: d, fetchedAt: NOW, stale: false }, NOW);
    const sec = h.slice(h.indexOf('aria-labelledby="h-bouts"'), h.indexOf('aria-labelledby="h-parcours"'));
    expect(sec).toContain('il rejoint <a href="/sentiers/route-des-cryptomerias">Route des Cryptomérias</a> (ouvert)');
    expect(sec).toContain('<a href="/sentiers/sentier-de-cambour">Sentier de Cambour</a> (ouvert)');
    expect(sec).toContain("https://www.openstreetmap.org/?mlat=-21.02349&amp;mlon=55.36325#map=17/-21.02349/55.36325");
    // Two paragraphs, and each link on its own line, without the coordinates (the tool keeps them).
    expect(sec).toMatch(/de quel bout partir\.<\/p>\s*<p>rundata\.re ne trouve pas de boucle/);
    expect(sec.match(/\.<br><a [^>]+>Voir ce point sur la carte\u00a0↗<\/a><\/li>/g)).toHaveLength(2);
    expect(sec).not.toContain("21,02349");
    expect(h).not.toContain("Le sentier part");
    expect(h).toContain("début de la trace");
  });

  it("dans l'outil, quand un sentier est demandé par son nom", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    const cache = new Cache(new MemoryStore());
    await cache.get("onf:sentiers", 3600, async () => carte());
    const r = JSON.parse((await sentiersRandonnee(cache, "Sentier Françoise Francia", new Date())).content[0].text);
    expect(plat(r.resume)).toContain("Ce sentier n'est pas une boucle");
    expect(plat(r.resume)).toContain("rejoint Route des Cryptomérias (ouvert)");
    const b = r.sentiers_nommes[0].parcours.bouts;
    expect(b.points.map((x: { rejoint: { nom: string }[] }) => x.rejoint[0].nom)).toEqual(["Route des Cryptomérias", "Sentier de Cambour"]);
    expect(b.points[0]).toMatchObject({ lat: -21.02349, lon: 55.36325 });
    expect(b.points[0].carte).toContain("openstreetmap.org");
  });
});
