import { describe, expect, it } from "vitest";
import type { Cached } from "../src/cache.js";
import { COMMUNES, communePage } from "../src/web/commune.js";
import { TEXTES } from "../src/web/communes-textes.js";
import type { CommuneData } from "../src/web/data.js";
import * as ecoles from "../src/vie/ecoles.js";
import { CSS } from "../src/web/style.js";
import { INSEE } from "../src/places/insee.js";
import gazetteer from "../src/places/gazetteer.json" with { type: "json" };
import populations from "../scripts/populations-insee.json" with { type: "json" };

const ORIGIN = "https://rundata.re";
const NOW = new Date("2026-11-20T06:00:00Z");
const live = { place: null, commune: { value: { sources: [] }, fetchedAt: NOW, stale: false } as unknown as Cached<CommuneData> };
/**
 * A paragraph's text as written: the page escapes it and adds no tag inside but the spelled-out acronyms
 * (`<abbr title="Agence régionale de santé">ARS</abbr>`), so those keep their word and the entities are decoded.
 */
const ABBR = /<abbr title="[^"<>]*">([^<]*)<\/abbr>/g;
const plain = (html: string) => html.replace(ABBR, "$1").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
/** The commune's own block, after « en ce moment » (review of the pages of 23/12/2026: the first screen was an encyclopedia's). */
const under = (page: string) => page.match(/<section class="en-bref" aria-labelledby="h-commune">(.*?)<\/section>/s)![1];

// WCAG 1.4.3 contrast, from the theme's colours as style.ts writes them.
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("a commune's own text", () => {
  it("is in the page's grey, not the night band's, readable in both themes", () => {
    // It sits on the page since « en ce moment » came first: the band's grey on the light page read 1.55:1.
    expect(CSS).toContain(".en-bref .lead{color:var(--muted)}.en-bref .lead b{color:var(--ink)}");
    const themes = new Set([...CSS.matchAll(/--bg:(#[0-9a-f]{6});[^}]*?--muted:(#[0-9a-f]{6});/g)].map(([, bg, muted]) => `${bg} ${muted}`));
    expect(themes.size).toBe(2);
    for (const [bg, muted] of [...themes].map((t) => t.split(" "))) expect(ratio(muted, bg)).toBeGreaterThan(4.5);
    // The rule weighs more than .lead alone, written before it.
    expect(CSS.indexOf(".lead{font-size:1.14rem;color:var(--on-night-muted)")).toBeLessThan(CSS.indexOf(".en-bref .lead{"));
  });

  it("follows « en ce moment » on each of the 24 pages, word for word, what the page gathers folded", () => {
    expect(Object.keys(TEXTES).sort()).toEqual(COMMUNES.map((c) => c.slug).sort());
    for (const [slug, [qui, page]] of Object.entries(TEXTES)) {
      const c = COMMUNES.find((x) => x.slug === slug)!;
      const band = under(communePage(ORIGIN, c, live, NOW));
      const page0 = communePage(ORIGIN, c, live, NOW);
      const [p1, p2] = [...band.matchAll(/<p class="(lead)">(.*?)<\/p>/gs)].map((m) => [m[1], plain(m[2])]);
      expect([slug, band.replace(ABBR, "$1").match(/<p class="lead">[^<]*<\/p>/g)?.length]).toEqual([slug, 2]);
      expect(p1).toEqual(["lead", qui]);
      expect(p2).toEqual(["lead", page]);
      expect(plain(band)).toContain(`<h2 id="h-commune">${c.nom} en bref</h2>`);
      expect(band).toMatch(/<details class="plus"><summary>Ce que rassemble cette page<\/summary><p class="lead">/);
      // After the moment, before the yearly figures; the title followed by its hook alone.
      expect(page0.indexOf('id="h-now"')).toBeLessThan(page0.indexOf('id="h-commune"'));
      expect(page0).toMatch(/<\/h1>\s*<p class="hook">La fiche .*: la mairie, les écoles/);
      // Fixed words: no figure of the moment, the same page after page.
      expect(band).not.toMatch(/°C|mesurés <b>/);
    }
  });

  /**
   * The schools, collèges and lycées a text says, by type: « 84 écoles », « un collège », « le lycée ». Letters and
   * digits told by Unicode (`\p{L}`), not `\b`, which sees « é » or « è » as no letter.
   */
  const counted = (text: string) => {
    const said = { ecole: 0, college: 0, lycee: 0 };
    const types = { école: "ecole", collège: "college", lycée: "lycee" } as const;
    for (const m of text.matchAll(/(?<![\p{L}\d])(\d+|un|le) (école|collège|lycée)s?(?!\p{L})/giu)) said[types[m[2].toLowerCase() as keyof typeof types]] = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    return said;
  };

  it("reads the counts in the plural and in the singular", () => {
    expect(counted("6 écoles, un collège et un lycée.")).toEqual({ ecole: 6, college: 1, lycee: 1 });
    expect(counted("21 écoles, 3 collèges et le lycée.")).toEqual({ ecole: 21, college: 3, lycee: 1 });
    expect(counted("Le collège, le lycée, une école")).toEqual({ ecole: 0, college: 1, lycee: 1 });
  });

  it("counts the schools, collèges and lycées the page lists, from the same directory", () => {
    for (const [slug, paragraphs] of Object.entries(TEXTES)) {
      const c = COMMUNES.find((x) => x.slug === slug)!;
      const listed = Object.fromEntries((["ecole", "college", "lycee"] as const).map((k) => [k, ecoles.inCommune(c.nom).filter((e) => e.type === k).length]));
      expect([slug, counted(plain(paragraphs.join(" ")))]).toEqual([slug, listed]);
    }
  });

  describe("the populations", () => {
    const officielles = Object.values(populations.communes);
    const population = (nom: string) => officielles.find((c) => c.nom === nom)!.population;
    const texte = (c: { slug: string }) => TEXTES[c.slug].join(" ").replace(/\u00a0/g, " ");

    it("are INSEE's, one for each of the 24 communes", () => {
      expect(Object.fromEntries(Object.entries(populations.communes).map(([code, c]) => [c.nom, code]))).toEqual(INSEE);
      expect(officielles.reduce((n, c) => n + c.population, 0)).toBe(901_673);
    });

    it("are said once in each text, with their year, and are the gazetteer's", () => {
      for (const c of COMMUNES) {
        const dites = [...texte(c).matchAll(/(\d[\d ]*) habitants([^,.:]*)/g)].map((m) => [m[1], m[2].trim()]);
        const dite = String(population(c.nom)).replace(/(?=(\d{3})$)/, " ");
        expect([c.slug, dites.map(([n, suite]) => `${n} habitants ${suite.slice(0, `en ${populations.annee} d'après l'INSEE`.length)}`)]).toEqual([c.slug, [`${dite} habitants en ${populations.annee} d'après l'INSEE`]]);
      }
      const gaz = gazetteer.places.filter((p) => p.type === "commune").map((p) => [p.nom, (p as { population?: number }).population]);
      expect(gaz.sort()).toEqual(officielles.map((c) => [c.nom, c.population]).sort());
    });

    it("give the ranks the texts say", () => {
      const rangs = [...officielles].sort((a, b) => b.population - a.population).map((c) => c.nom);
      const dits: [string, string, number][] = [
        ["Saint-Denis", "sa commune la plus peuplée", 1], ["Saint-Paul", "la deuxième par sa population", 2],
        ["Saint-Pierre", "la troisième commune de La Réunion par sa population", 3], ["Saint-André", "la plus peuplée des communes de l'Est et la cinquième de l'île", 5],
        ["Saint-Louis", "ce qui en fait la sixième de l'île", 6], ["Cilaos", "la commune la moins peuplée de l'île", 24],
      ];
      for (const [nom, mots, rang] of dits) {
        expect(texte(COMMUNES.find((c) => c.nom === nom)!)).toContain(mots);
        expect([nom, rangs.indexOf(nom) + 1]).toEqual([nom, rang]);
      }
    });
  });
});
