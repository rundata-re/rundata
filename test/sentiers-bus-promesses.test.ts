import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import type * as transit from "../src/providers/transit.js";
import { sentiersRandonnee } from "../src/tools/sentiers.js";
import { transports } from "../src/tools/transports.js";
import * as canyons from "../src/vie/canyons.js";
import * as marmailles from "../src/vie/marmailles.js";
import { bases } from "./contexte.js";

// What sentiers_randonnee and transports promise where no test went: a commune that is not a cirque for the walks and the
// canyons, a line that does not exist, the timetables that do not answer.

const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text.replaceAll(" ", " "));

describe("sentiers_randonnee, a commune that is not a cirque", () => {
  // The ONF's map of the trails on 24/10/2026, as test/sentiers.test.ts reads it.
  const fixture = (f: string) => readFileSync(new URL(`./fixtures/onf/${f}`, import.meta.url), "utf8");
  const NOW = new Date("2026-10-24T04:00:00Z");
  const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());
  beforeEach(() => {
    vi.stubGlobal("fetch", async (url: string) => {
      const file = url.includes("/5/query") ? "sentiers.json" : url.includes("/4/query") ? "routes.json" : "couche.json";
      return new Response(fixture(file), { headers: { "content-type": "application/json" } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("for a family, gives the walks of that commune and no other, said « À Saint-Paul »", async () => {
    const b = body(await sentiersRandonnee(cache(), "Saint-Paul", NOW, undefined, true));
    const own = marmailles.SENTIERS.filter((m) => marmailles.communeOf(m) === "Saint-Paul").map((m) => m.nom).sort();
    expect(own.length).toBeGreaterThan(1);
    expect(b.sentiers_marmailles.zone).toBe("À Saint-Paul");
    expect(b.sentiers_marmailles.nombre).toBe(own.length);
    expect(b.sentiers_marmailles.sentiers.map((s: { sentier: string }) => s.sentier).sort()).toEqual(own);
    expect(b.sentiers_marmailles.sentiers.every((s: { commune: string; distance_km?: number }) => s.commune === "Saint-Paul" && s.distance_km === undefined)).toBe(true);
    expect(b.resume).toContain(`À Saint-Paul : ${own.length} sentiers marmailles`);
    // The walk on a closed ONF trail still said first.
    expect(b.resume).toMatch(/^ATTENTION : La boucle de Grand Bord emprunte un sentier fermé par l'ONF/);
  });

  it("for canyoning, counts the canyons of that commune only, never said open", async () => {
    const b = body(await sentiersRandonnee(cache(), "Saint-Joseph", NOW, undefined, false, true));
    const n = canyons.CANYONS.filter((c) => canyons.communeOf(c) === "Saint-Joseph").length;
    expect(n).toBeGreaterThan(1);
    expect(b.resume).toContain(`À Saint-Joseph : ${n} canyons recensés par le Parc national, inventaire sans date.`);
    expect(b.resume).toMatch(/^L'inventaire ne dit pas si un canyon est autorisé/);
    expect(JSON.stringify(b.canyons)).not.toMatch(/"commune":"(?!Saint-Joseph")/);
  });
});

describe("transports, nothing found or nothing read", () => {
  const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/rows.json", import.meta.url), "utf8")) as Record<string, Record<string, { id: number }[]>>;
  const fake: transit.TransitDb = {
    all: async <T>(sql: string, keys: unknown) =>
      (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) =>
        (/FROM passes/.test(sql) ? rows[feed]?.passes : /FROM pattern_stops/.test(sql) ? rows[feed]?.pattern_stops : rows[feed]?.patterns)
          ?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? [],
      ) as T[],
  };
  const down = { all: async () => { throw new Error("base injoignable"); } } as unknown as transit.TransitDb;
  const NOW = new Date("2026-10-23T03:30:00Z");
  afterEach(() => {
    bases({ transit: undefined });
    vi.restoreAllMocks();
  });

  it("a line no network has: says it, with how to name one, not an error", async () => {
    bases({ transit: fake });
    const r = await transports(undefined, "ZZ9", NOW);
    expect(r).not.toHaveProperty("isError");
    expect(body(r)).toMatchObject({
      resume: "Aucune ligne « ZZ9 » dans les horaires publiés des réseaux de La Réunion.",
      conseil: "Donner le nom de la ligne comme le réseau l'écrit (« S1 », « O1X », « 2 ») et son réseau (« Car Jaune »).",
    });
    expect(body(r).sources.length).toBeGreaterThan(0);
  });

  it.each([
    ["a stop", "gare routière Saint-Pierre"],
    ["a trip", "de gare de Saint-Pierre à gare de Saint-Denis"],
  ])("the timetables silent, for %s: an error that says so, never « aucun départ »", async (_what, asked) => {
    bases({ transit: down });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await transports(asked, undefined, NOW);
    expect(r.isError).toBe(true);
    expect(body(r)).toEqual({ erreur: "Les horaires de bus ne répondent pas pour le moment.", conseil: "Réessayer dans un instant." });
  });

  it("the same trip with the timetables read gives its journeys, from the times planned by the networks", async () => {
    bases({ transit: fake });
    expect(body(await transports("de gare de Saint-Pierre à gare de Saint-Denis", undefined, NOW)).resume).toBe(
      "Trajets en bus de l'arrêt Gare de Saint-Pierre à l'arrêt Gare de Saint-Denis, aujourd'hui, à partir de 07:30, d'après les horaires prévus par les réseaux : 2 trouvés, le premier part à 07:30 et arrive à 11:11.",
    );
  });
});
