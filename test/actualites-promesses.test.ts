import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { actualites } from "../src/tools/actualites.js";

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

describe("actualites: promises never exercised", () => {
  const asked: string[] = [];
  beforeEach(() => {
    asked.length = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      const f = file(url);
      return f ? new Response(fixture(f)) : new Response("", { status: 503 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("an unknown name too short to be looked for in the articles: unknown at once, with the advice, no media read", async () => {
    const r = await actualites(cache(), "Xyz", undefined, undefined, NOW);
    expect(r.isError).toBe(true);
    const b = body(r);
    expect(b.erreur).toBe("Lieu introuvable à La Réunion : « Xyz ».");
    expect(b.conseil).toMatch(/^Donner une commune \(Saint-Paul, Cilaos…\)/);
    expect(b.resume).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it("a subject with no useful word: said not understood, and every piece of news given, never a filter made up", async () => {
    const all = body(await actualites(cache(), undefined, undefined, undefined, NOW));
    for (const sujet of ["de la", "et ou"]) {
      const b = body(await actualites(cache(), undefined, sujet, undefined, NOW));
      expect(b.sujet_non_compris, sujet).toBe(`« ${sujet} » n'a pas été compris : toutes les informations sont données.`);
      expect(b.resume, sujet).toBe(all.resume);
      expect(b.infos, sujet).toEqual(all.infos);
      expect(b.sujets_possibles.length, sujet).toBeGreaterThan(5);
    }
    // A subject understood is not said misunderstood.
    expect(body(await actualites(cache(), undefined, "volcan", undefined, NOW)).sujet_non_compris).toBeUndefined();
  });
});
