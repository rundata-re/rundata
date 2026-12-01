import { afterEach, describe, expect, it, vi } from "vitest";
import { copieEnEchec } from "../src/cache.js";
import * as cpf from "../src/providers/cpf.js";
import { ficheDonnees, nonLues } from "../src/tools/terrain.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { UpstreamError } from "../src/types.js";

// A site that does not answer (no answer, HTTP 5xx) and a site that answers while our read of it fails (HTTP 4xx, a page
// our code does not read) are said apart, in the copies the collectors keep as in the words of the tools.
const NOW = new Date("2026-12-01T10:00:00Z");

describe("a collector's copy after a failed read", () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));
  const before = { lu: "2026-11-30T10:00:00.000Z", formations: [] as cpf.Formation[] };

  it("keeps when the read first failed, and says whether the source answered", () => {
    expect(copieEnEchec(null, new Error("x"), NOW)).toBeUndefined();
    const b = copieEnEchec(before, new Error("page dans une forme inattendue"), NOW)!;
    expect(b).toEqual({ ...before, echec: NOW.toISOString(), echec_illisible: true });
    // The same failure again: nothing to write.
    expect(copieEnEchec(b, new Error("encore"), new Date("2026-12-01T11:00:00Z"))).toBeUndefined();
    // Then the source stops answering: the flag goes, the first failure's time stays.
    const later = new Date("2026-12-01T12:00:00Z");
    expect(copieEnEchec(b, new UpstreamError("cpf", "HTTP 503", 503), later)).toEqual({ ...before, echec: NOW.toISOString() });
  });

  it("cpf: HTTP 503 is a catalogue that does not answer, HTTP 404 a read that failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const writes: cpf.Copie[] = [];
    const write = async (c: cpf.Copie) => void writes.push(c);
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(cpf.collect(before, write, NOW)).rejects.toThrow();
    expect(writes.at(-1)).toEqual({ ...before, echec: NOW.toISOString() });
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await expect(cpf.collect(writes.at(-1)!, write, new Date("2026-12-01T11:00:00Z"))).rejects.toThrow();
    expect(writes.at(-1)).toEqual({ ...before, echec: NOW.toISOString(), echec_illisible: true });
    expect(writes).toHaveLength(2);
  });
});

describe("terrain: the sales not read", () => {
  it("says the services answered when every read of them failed", () => {
    expect(nonLues(["Cerema", "Etalab"], NOW)).toBe("ventes non lues : ni le Cerema ni Etalab n'ont répondu le 01/12 à 14:00, heure de La Réunion ; réessayer plus tard");
    expect(nonLues(["Cerema", "Etalab"], NOW, true)).toBe("ventes non lues : le Cerema et Etalab ont répondu, mais rundata.re n'a pas pu lire leur réponse le 01/12 à 14:00, heure de La Réunion ; réessayer plus tard");
    expect(nonLues(["Etalab"], NOW, true)).toBe("ventes non lues : Etalab a répondu, mais rundata.re n'a pas pu lire sa réponse le 01/12 à 14:00, heure de La Réunion ; réessayer plus tard");
  });
});

describe("terrain: the address base", () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));
  const ask = async (status: number) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => new Response("", { status: String(url).includes("geocodage") ? status : 503 }));
    return (await ficheDonnees(new Cache(new MemoryStore(), () => NOW.getTime()), "12 rue des Essais", NOW)).erreur?.erreur;
  };

  it("says « plus tard » when it answered and our read failed, « dans un instant » when it did not answer", async () => {
    expect(await ask(404)).toBe("La Base adresse nationale (géocodage de la Géoplateforme) a répondu, mais rundata.re n'a pas pu lire sa réponse\u00a0: adresse non lue, réessayer plus tard.");
    expect(await ask(503)).toBe("La Base adresse nationale (géocodage de la Géoplateforme) n'a pas répondu\u00a0: adresse non lue, réessayer dans un instant.");
  });
});
