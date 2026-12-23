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
