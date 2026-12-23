import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { enTableaux } from "../src/tools/format.js";
import { pourOutil, sentiersRandonnee } from "../src/tools/sentiers.js";

// The ONF's map of the trails on 24/10/2026 (fixtures of test/sentiers).
const fixture = (f: string) => readFileSync(new URL(`./fixtures/onf/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-24T04:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());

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

describe("sentiers_randonnee, réponse de l'outil", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async (url: string) => {
      const file = url.includes("/5/query") ? "sentiers.json" : url.includes("/4/query") ? "routes.json" : "couche.json";
      return new Response(fixture(file), { headers: { "content-type": "application/json" } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const CAS: [string, Parameters<typeof sentiersRandonnee>][] = [
    ["île", [cache(), undefined, NOW]],
    ["Mafate", [cache(), "Mafate", NOW]],
    ["Cilaos", [cache(), "Cilaos", NOW]],
    ["Maïdo", [cache(), "Maïdo", NOW]],
    ["RF8", [cache(), "RF8", NOW]],
    ["canyons de Cilaos", [cache(), "Cilaos", NOW, undefined, false, true]],
    ["en famille à Saint-Paul", [cache(), "Saint-Paul", NOW, undefined, true]],
    ["10 km", [cache(), undefined, NOW, { longueur_min_km: 9, longueur_max_km: 11 }]],
  ];

  it.each(CAS)("dit en tableaux, sans rien perdre, ce que la page lit en lignes (%s)", async (_, args) => {
    const page = body(await sentiersRandonnee(...args));
    const outil = body(await pourOutil(sentiersRandonnee(...args)));
    expect(enLignes(outil)).toEqual(page);
    expect(JSON.stringify(outil).length).toBeLessThanOrEqual(JSON.stringify(page).length);
    // The warning, said first, and the credits: whole.
    expect(outil.avertissement).toEqual(page.avertissement);
    expect(outil.sources).toEqual(page.sources);
  });

  it("dit une fois l'état des sentiers fermés de l'île, et garde leurs traces et leurs pages", async () => {
    const outil = body(await pourOutil(sentiersRandonnee(cache(), undefined, NOW)));
    const page = body(await sentiersRandonnee(cache(), undefined, NOW));
    const t = outil.fermes_par_commune.colonnes ? null : outil.fermes_par_commune[0].sentiers_fermes;
    expect(t).not.toBeNull();
    expect(t.pour_toutes_les_lignes).toEqual({ etat: "fermé" });
    expect(t.colonnes).toEqual(expect.arrayContaining(["sentier", "trace_gpx", "page"]));
    expect(t.colonnes).not.toContain("etat");
    expect(JSON.stringify(outil).length).toBeLessThan(JSON.stringify(page).length * 0.9);
  });

  it("garde une erreur telle quelle", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const r = await pourOutil(sentiersRandonnee(cache(), undefined, NOW));
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toMatch(/ne répond pas/);
  });
});

describe("enTableaux", () => {
  const ligne = (n: number) => ({ sentier: `Sentier ${n}`, etat: "fermé", longueur_km: n, ...(n % 2 ? { cause: "Éboulement" } : {}), randonnees: [`PR${n}`] });
  it("met en tableau deux lignes plates ou plus, et dit une fois le texte commun à toutes", () => {
    const rows = [1, 2, 3, 4].map(ligne);
    expect(enTableaux({ l: rows })).toEqual({
      l: {
        colonnes: ["sentier", "longueur_km", "cause", "randonnees"],
        lignes: [["Sentier 1", 1, "Éboulement", ["PR1"]], ["Sentier 2", 2, null, ["PR2"]], ["Sentier 3", 3, "Éboulement", ["PR3"]], ["Sentier 4", 4, null, ["PR4"]]],
        pour_toutes_les_lignes: { etat: "fermé" },
      },
    });
  });
  it("laisse une ligne seule, des lignes qui portent un objet, des lignes plus courtes que leur tableau, et les clés gardées", () => {
    expect(enTableaux([ligne(1)])).toEqual([ligne(1)]);
    const imbriquees = [1, 2, 3].map((n) => ({ ...ligne(n), parcours: { communes: ["Cilaos"] } }));
    expect(enTableaux(imbriquees)).toEqual(imbriquees);
    expect(enTableaux([{ a: 1 }, { b: 2 }])).toEqual([{ a: 1 }, { b: 2 }]);
    const rows = [1, 2, 3, 4].map(ligne);
    expect(enTableaux({ sources: rows }, new Set(["sources"]))).toEqual({ sources: rows });
  });
});
