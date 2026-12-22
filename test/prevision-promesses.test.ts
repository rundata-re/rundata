import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { resolvePlace } from "../src/places/resolve.js";
import * as openmeteo from "../src/providers/openmeteo.js";
import { previsionMeteo } from "../src/tools/prevision.js";

// What prevision_meteo promises about the day asked: the day it understood, said with its date; a question it did not
// understand, said so; a period past the model's last day, said so. Open-Meteo's forecast for Cilaos recorded on
// Thursday 22/10/2026 around 10:00 Réunion time (test/prevision.test.ts), up to Wednesday 28/10.
const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const RECORDED = new Date("2026-10-22T06:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

async function offlineCache() {
  const store = new MemoryStore();
  const at = RECORDED.getTime();
  await store.put(openmeteo.cacheKey(resolvePlace("Cilaos")!.lieu), { value: fixture("openmeteo_cilaos.json"), fetchedAt: at });
  await store.put("openmeteo:meta", { value: fixture("openmeteo_meta.json"), fetchedAt: at });
  return new Cache(store, () => at);
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async () => {
    throw new Error("no network in tests");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("prevision_meteo: the day asked", () => {
  it("« après-demain » is the day after tomorrow, named with its date", async () => {
    const r = body(await previsionMeteo(await offlineCache(), "Cilaos", "après-demain", RECORDED));
    expect(r.resume).toMatch(/^PRÉVISION \(pas une mesure\) pour Cilaos, après-demain \(samedi 24\/10\) : /);
    expect(r.jours.map((j: { jour: string }) => j.jour)).toEqual(["samedi 24/10"]);
    expect(r.pas_de_3h[0].heures).toBe("samedi 24/10 0 h–3 h");
  });

  it("a « quand » it does not understand: said in the warnings, and the next hours and days given", async () => {
    const r = body(await previsionMeteo(await offlineCache(), "Cilaos", "quand les poules auront des dents", RECORDED));
    expect(r.avertissements).toContain("« quand les poules auront des dents » n'a pas été compris : voici les prochaines 24 h et les jours suivants.");
    expect(r.jours).toHaveLength(7);
    expect(r.resume).toMatch(/^PRÉVISION \(pas une mesure\) pour Cilaos — aujourd'hui : /);
  });

  it("a night that runs past the model's last day: the hours it has, and where the model stops", async () => {
    // Wednesday 28/10 at 10:00: « cette nuit » is 21 h to 6 h, the model stops at midnight.
    const now = new Date("2026-10-28T06:00:00Z");
    const r = body(await previsionMeteo(await offlineCache(), "Cilaos", "cette nuit", now));
    expect(r.avertissements).toContain("Le modèle ne va que jusqu'au mercredi 28/10.");
    expect(r.resume).toMatch(/^PRÉVISION \(pas une mesure\) pour Cilaos, cette nuit : 21 h–24 h /);
    expect(r.pas_de_3h).toHaveLength(1);
    expect(r.resume).not.toMatch(/jeudi 29\/10/);
  });
});
