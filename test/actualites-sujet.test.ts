import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { actualites, sujetMatcher } from "../src/tools/actualites.js";

// Saturday 24/10/2026 at 12:05 in La Réunion, the fixtures of test/actualites.test.ts.
const NOW = new Date("2026-10-24T08:05:00Z");
const fixture = (f: string) => readFileSync(new URL(`./fixtures/actualites/${f}`, import.meta.url), "utf8");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());

function file(url: string): string | undefined {
  if (new URL(url).hostname === "www.lequotidien.re") return "quotidien.html";
  if (url.includes("clicanoo")) return "clicanoo.xml";
  if (url.includes("imazpress.com/sitemap-news")) return "imaz_news.xml";
  if (url.includes("imazpress.com/selection-de-la-redaction")) return "imaz_live.html";
  if (url.includes("freedom")) return "freedom.xml";
  if (url.includes("parallelesud")) return "parallelesud.xml";
  if (url.includes("temoignages")) return "temoignages.xml";
  if (url.includes("reunion.gouv.fr")) return "prefecture.html";
}

describe("actualites: a subject of empty or too short words", () => {
  beforeEach(() =>
    vi.stubGlobal("fetch", async (url: string) => {
      const f = file(url);
      return f ? new Response(fixture(f)) : new Response("", { status: 503 });
    }),
  );
  afterEach(() => vi.unstubAllGlobals());

  it("is said not understood, with every piece of news, never a subject found inside a word (« le » in « électricité »)", async () => {
    const all = body(await actualites(cache(), undefined, undefined, undefined, NOW));
    for (const sujet of ["le", "à", "la", "de la", "des", "les infos", "actualités"]) {
      const b = body(await actualites(cache(), undefined, sujet, undefined, NOW));
      expect(b.sujet_non_compris, sujet).toBe(`« ${sujet} » n'a pas été compris : toutes les informations sont données.`);
      expect(b.resume, sujet).toBe(all.resume);
      expect(b.infos, sujet).toEqual(all.infos);
    }
  });

  it("keeps the short subjects that say something: eau, EDF, ARS, RN2, and a subject behind an article", async () => {
    for (const [sujet, nom] of [
      ["eau", "eau et électricité"],
      ["EDF", "eau et électricité"],
      ["ARS", "santé"],
      ["RN2", "routes et circulation"],
      ["la route", "routes et circulation"],
      ["les manifestations", "manifestations et blocages"],
    ]) {
      expect(sujetMatcher(sujet)?.nom, sujet).toBe(nom);
      const b = body(await actualites(cache(), undefined, sujet, undefined, NOW));
      expect(b.sujet_non_compris, sujet).toBeUndefined();
      expect(b.resume, sujet).toContain(`(${nom})`);
    }
    // Free words still looked for in the headlines, the empty ones dropped.
    expect(sujetMatcher("les bichiques")?.nom).toBe("« les bichiques »");
  });
});

describe("actualites: several words that name a subject", () => {
  // Imaz Press's headline of 30/12/2026, put in its feed of 24/10/2026: a riot only named, under no subject.
  const TITRE = "Une nouvelle garantie émeute obligatoire dans les contrats d'assurance dès le 1er janvier";
  const LIEN = "https://imazpress.com/selection-de-la-redaction/garantie-emeute";
  let titre = TITRE;
  const avec = (xml: string) => {
    const url = `<url><loc>${LIEN}</loc><news:news><news:publication><news:name>Imaz Press Réunion</news:name><news:language>fr</news:language></news:publication><news:publication_date>2026-10-24T11:55:00+04:00</news:publication_date><news:title>${titre}</news:title></news:news></url>`;
    expect(xml).toContain("<url>");
    return xml.replace("<url>", () => `${url}<url>`);
  };
  beforeEach(() => {
    titre = TITRE;
    vi.stubGlobal("fetch", async (url: string) => {
      const f = file(url);
      return f ? new Response(f === "imaz_news.xml" ? avec(fixture(f)) : fixture(f)) : new Response("", { status: 503 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const ask = async (sujet?: string, lieu?: string) => body(await actualites(cache(), lieu, sujet, undefined, NOW));

  it("gives the articles whose headline has all the words, first and said apart, then the subject as before (31/12/2026)", async () => {
    const seul = await ask("émeute");
    const b = await ask("garantie émeute");
    expect(b.infos[0]).toMatchObject({ titre: TITRE, lien: LIEN });
    expect(b.infos[0].sujets).toBeUndefined();
    expect(b.infos.slice(1)).toEqual(seul.infos.slice(0, b.infos.length - 1));
    expect(b.resume).toBe(`Avec les mots « garantie émeute » dans le titre, 1 information des dernières 24 h\u00a0: aujourd'hui à 11:55 (Imaz Press) : « ${TITRE} ». ${seul.resume}`);
    // The words in any order, with their articles and in the plural of the headline.
    for (const q of ["la garantie émeute", "émeute garantie", "assurance émeute", "contrat émeute"]) expect((await ask(q)).infos[0].lien, q).toBe(LIEN);
    // Never a word found inside another (« rat » in « contrats »), nor when one of them is missing.
    for (const q of ["rats émeute", "trats émeute", "garantie émeute Tampon"]) expect(await ask(q), q).toEqual(seul);
  });

  it("changes nothing for one word, a subject's name or an article already under the subject", async () => {
    const tous = await ask();
    for (const q of ["mobilisation", "route", "meteo", "volcan", "eau", "securite", "sante", "politique", "culture", "sport", "émeute", "la route", "eau et électricité", "manifestations et blocages", "routes et circulation"]) {
      const b = await ask(q);
      expect(b.resume, q).not.toContain("Avec les mots");
      expect(b.infos.some((i: { lien: string }) => i.lien === LIEN), q).toBe(false);
    }
    expect(tous.infos.some((i: { lien: string }) => i.lien === LIEN)).toBe(true);
    titre = "Émeutes au Chaudron : la garantie de l'État demandée";
    const b = await ask("garantie émeute");
    expect(b.resume).not.toContain("Avec les mots");
    expect(b.infos.filter((i: { lien: string }) => i.lien === LIEN)).toHaveLength(1);
  });

  it("asks the place of them too", async () => {
    expect((await ask("garantie émeute", "Saint-Pierre")).infos.some((i: { lien: string }) => i.lien === LIEN)).toBe(false);
    titre = "Saint-Pierre : la garantie émeute expliquée aux commerçants";
    const b = await ask("garantie émeute", "Saint-Pierre");
    expect(b.infos[0].lien).toBe(LIEN);
    expect(b.resume).toMatch(/^Avec les mots « garantie émeute » dans le titre, 1 information des dernières 24 h mentionne Saint-Pierre\u00a0: aujourd'hui à 11:55 \(Imaz Press\) : « Saint-Pierre : la garantie émeute expliquée aux commerçants »\. /);
  });
});
