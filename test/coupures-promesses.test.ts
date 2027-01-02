import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { coupuresEau } from "../src/tools/coupures.js";

// What coupures_eau promises the person about the hours of a cut: the hours the notice gives, and only those, never an
// end it does not say. The distributors' and towns' notices as read on 24/10/2026 (test/coupures.test.ts).
const fixture = (f: string) => readFileSync(new URL(`./fixtures/avis-eau/${f}`, import.meta.url), "utf8");
const communeFile = (url: string) =>
  /saintphilippe|ville-cilaos/.test(url) ? "vide.json" : /trois-bassins|petite-ile|ville-saintesuzanne|letampon|saintjoseph|mairie-avirons/.test(url) ? "vide.xml" : undefined;
const NOW = new Date("2026-10-24T04:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = (now = NOW) => new Cache(new MemoryStore(), () => now.getTime());

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (url: string) => {
    const file = url.includes("dioneo") ? "dioneo.xml" : url.includes("runeo") ? "runeo.xml" : url.includes("possession") ? "possession.xml"
      : url.includes("lacreole") ? "lacreole.html" : url.includes("saintemarie") ? "saintemarie.json" : url.includes("saintleu") ? "saintleu.json" : communeFile(url) ?? "cirest.json";
    return new Response(fixture(file));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("coupures_eau: the hours of a cut, as the notice gives them", () => {
  it("a notice that gives only its start: « à partir du », and no end made up", async () => {
    // CIREST, 15/10/2026: « coupure d'eau pour réparation de fuite, vendredi 16 octobre… à partir de 8h30 », no hour of return.
    const now = new Date("2026-10-16T02:00:00Z");
    const b = body(await coupuresEau(cache(now), "La Plaine-des-Palmistes", now));
    expect(b.resume).toContain("La Plaine-des-Palmistes, coupure d’eau pour réparation de fuite, vendredi 16 octobre, à partir du vendredi 16/10 à 08:30 (Rue des songes, Impasse des songes et 4 autres voies)");
    const row = b.avis.find((a: { titre: string }) => /réparation de fuite/.test(a.titre));
    expect(row.lien).toMatch(/^https:\/\/www\.cirest\.fr\//);
    expect(row.coupure).toEqual({ de: "vendredi 16/10 à 08:30" });
    expect(JSON.stringify(row)).not.toMatch(/jusqu|remise en eau prévue|terminée|en cours/);
  });

  it("a notice that gives only its end: « jusqu'au », never a start", async () => {
    // Sainte-Marie, CISE Réunion's notice of 29/07/2026 relayed by the town: water back « à partir de 18 heures ».
    const now = new Date("2026-07-29T06:00:00Z");
    const b = body(await coupuresEau(cache(now), "Sainte-Marie", now));
    expect(b.resume).toMatch(/^\d+ avis récents? ou à venir à Sainte-Marie\u00a0: Communiqué CISE Réunion, jusqu'au mercredi 29\/07 à 18:00 \(Rue Jean XXIII, Rue Ravine Rose et 10 autres voies, et toutes les voies adjacentes\)/);
    expect(b.resume).not.toContain("à partir du mercredi 29/07");
    expect(b.avis_lus_sur).toEqual({ publie_par: "la ville de Sainte-Marie", distributeur: "CISE Réunion", lien: "https://www.ville-saintemarie.re/?s=CISE" });
  });

  it("a place it does not know: an error that says so, never the notices of another commune", async () => {
    const r = await coupuresEau(cache(), "Saint-Machin", NOW);
    expect(r.isError).toBe(true);
    const b = body(r);
    expect(b.erreur).toBe("Lieu introuvable à La Réunion : « Saint-Machin ».");
    expect(b.avis).toBeUndefined();
    expect(b.resume).toBeUndefined();
  });
});
