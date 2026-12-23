import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { resolvePlace } from "../src/places/resolve.js";
import * as openmeteo from "../src/providers/openmeteo.js";
import { previsionMeteo, previsionMeteoOutil } from "../src/tools/prevision.js";

// The forecast for Cilaos recorded on Thursday 22/10/2026 around 10:00 Réunion time (fixtures of test/prevision).
const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const NOW = new Date("2026-10-22T06:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

async function offlineCache() {
  const store = new MemoryStore();
  const at = NOW.getTime();
  await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: fixture("openmeteo_cilaos.json"), fetchedAt: at });
  await store.put("openmeteo:meta", { value: fixture("openmeteo_meta.json"), fetchedAt: at });
  return new Cache(store, () => at);
}

type Tableau = { colonnes: string[]; lignes: unknown[][]; pour_toutes_les_lignes?: Record<string, unknown> };
const estTableau = (v: unknown): v is Tableau => !!v && typeof v === "object" && "colonnes" in v && "lignes" in v;

/** The rows back from the tables: what the tool says, read as the page reads it. */
function enLignes(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(enLignes);
  if (estTableau(v)) {
    return v.lignes.map((l) => ({
      ...Object.fromEntries(v.colonnes.flatMap((k, i) => (l[i] === null ? [] : [[k, enLignes(l[i])]]))),
      ...v.pour_toutes_les_lignes,
    }));
  }
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enLignes(x)]));
}

beforeEach(() =>
  vi.stubGlobal("fetch", async () => {
    throw new Error("no network in tests");
  }),
);
afterEach(() => vi.unstubAllGlobals());

describe("prevision_meteo, réponse de l'outil", () => {
  it.each([[undefined], ["demain"], ["ce soir"], ["ce week-end"], ["samedi"]])(
    "dit en tableaux, sans rien perdre, ce que la page lit en lignes (%s)",
    async (quand) => {
      const page = body(await previsionMeteo(await offlineCache(), "Cilaos", quand, NOW));
      const outil = body(await previsionMeteoOutil(await offlineCache(), "Cilaos", quand, NOW));
      const { indice_uv_mesure: _p, ...restePage } = page;
      const { indice_uv_mesure: _o, ...resteOutil } = outil;
      expect(enLignes(resteOutil)).toEqual(restePage);
      expect(JSON.stringify(outil).length).toBeLessThanOrEqual(JSON.stringify(page).length);
      // The warnings, said first, and the credits: whole.
      expect(outil.avertissements).toEqual(page.avertissements);
      expect(outil.sources).toEqual(page.sources);
    },
  );

  it("dit les jours et les pas de 3 h en tableaux, plus courts", async () => {
    const page = body(await previsionMeteo(await offlineCache(), "Cilaos", undefined, NOW));
    const outil = body(await previsionMeteoOutil(await offlineCache(), "Cilaos", undefined, NOW));
    expect(estTableau(outil.jours)).toBe(true);
    expect(outil.jours.colonnes).toContain("temperature_max");
    expect(outil.jours.lignes).toHaveLength(page.jours.length);
    expect(estTableau(outil.pas_de_3h)).toBe(true);
    expect(JSON.stringify(outil).length).toBeLessThan(JSON.stringify(page).length * 0.95);
  });

  it("laisse une erreur telle quelle", async () => {
    const page = await previsionMeteo(await offlineCache(), "Lieu qui n'existe pas", undefined, NOW);
    const outil = await previsionMeteoOutil(await offlineCache(), "Lieu qui n'existe pas", undefined, NOW);
    expect(outil).toEqual(page);
  });
});
