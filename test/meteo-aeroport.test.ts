import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as meteofrance from "../src/providers/meteofrance.js";
import type { MetarJson } from "../src/providers/metar.js";
import { meteoActuelle } from "../src/tools/meteo.js";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";
import { meteoFrance } from "./contexte.js";

// Heavy rain at Gillot (METAR « +RA »): said by meteo_actuelle, never on /meteo/<lieu>, whose two cards are the
// Météo-France stations; the METAR, at the same spot as Gillot's, came third or not at all.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-22T05:20:00Z");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const O = "https://rundata.re";

const metar = (obsTime: string, wx: string | null): MetarJson => ({
  icaoId: "FMEE", obsTime: Date.parse(obsTime) / 1000, temp: 27, dewp: 21, wdir: 90, wspd: 10, altim: 1018, wxString: wx,
  clouds: [{ cover: "BKN", base: 1500 }], rawOb: `FMEE 220500Z 09010KT 9999 ${wx ?? ""} BKN015 27/21 Q1018`,
});

/** Météo-France's 6-minute package of 22/10 at 05:18, and Gillot's METAR. */
async function cache(rows: MetarJson[]): Promise<Cache> {
  const store = new MemoryStore();
  const at = NOW.getTime();
  const mf = meteofrance.parseCsv(fixture("meteofrance_6min.csv"));
  await store.put("meteofrance:6min", { value: { [iso(Date.parse("2026-10-22T05:18:00Z"))]: { value: mf, fetchedAt: at } }, fetchedAt: at });
  await store.put("metar", { value: rows, fetchedAt: at });
  await store.put("ffvl:releves", { value: [], fetchedAt: at });
  return new Cache(store, () => at);
}

type Station = { station: string; source: string; aeroport?: { station: string; source: string; heure_mesure: string; mesures: Record<string, string> } };

beforeEach(() => {
  meteoFrance({ token: "test" });
  vi.stubGlobal("fetch", async () => {
    throw new Error("no network in tests");
  });
});
afterEach(() => {
  meteoFrance({});
  vi.unstubAllGlobals();
});

describe("le temps présent de l'aéroport, à côté de la station Météo-France au même endroit", () => {
  it("est dans la copie des pages, sur la station de Gillot parmi les deux affichées, et sur la page", async () => {
    const d = body(await meteoActuelle(await cache([metar("2026-10-22T05:00:00Z", "+RA")]), "Sainte-Marie", NOW, "jour"));
    const shown = (d.stations as Station[]).filter((s) => s.source !== "metar").slice(0, 2);
    const gillot = shown.find((s) => s.aeroport);
    expect(gillot?.source).toBe("meteofrance");
    expect(gillot!.aeroport).toEqual({
      station: "Saint-Denis Gillot (aéroport Roland-Garros)", source: "metar", heure_mesure: "22/10 09:00",
      mesures: { temps_present: "pluie forte", ciel: "très nuageux" },
    });
    // Its network credited.
    expect(d.sources.map((s: { source: string }) => s.source).join(" ")).toMatch(/METAR|aéroport/i);
    const html = placePage(O, pageOf("sainte-marie")!, { value: { meteo: d }, fetchedAt: NOW, stale: false } as never, NOW);
    expect(html).toContain("Temps : pluie forte");
    expect(html).toContain("Ciel : très nuageux");
    expect(html).toContain("Relevé à l&#39;aéroport (METAR) le 22/10 à 09:00.");
  });

  it("dit la note sans accord à faire, même quand seul le ciel est relevé", async () => {
    const d = body(await meteoActuelle(await cache([metar("2026-10-22T05:00:00Z", null)]), "Sainte-Marie", NOW, "jour"));
    const gillot = (d.stations as Station[]).find((s) => s.aeroport);
    expect(gillot!.aeroport!.mesures).toEqual({ ciel: "très nuageux" });
    const html = placePage(O, pageOf("sainte-marie")!, { value: { meteo: d }, fetchedAt: NOW, stale: false } as never, NOW);
    expect(html).toContain("Ciel : très nuageux");
    expect(html).not.toContain("Temps :");
    expect(html).toContain("Relevé à l&#39;aéroport (METAR) le 22/10 à 09:00.");
    expect(html).not.toMatch(/Observés/);
  });

  it("n'est pas répété par l'outil quand l'aéroport est déjà dans sa liste, et y est sinon", async () => {
    const d = body(await meteoActuelle(await cache([metar("2026-10-22T05:00:00Z", "+RA")]), "Sainte-Marie", NOW));
    const st = d.stations as Station[];
    const listed = st.some((s) => s.source === "metar");
    expect(st.some((s) => s.aeroport)).toBe(!listed);
    expect(JSON.stringify(d)).toContain("pluie forte");
  });

  it("n'est pas dit quand l'observation est ancienne, ni quand l'aéroport ne dit ni temps ni ciel", async () => {
    const old = body(await meteoActuelle(await cache([metar("2026-10-22T02:00:00Z", "+RA")]), "Sainte-Marie", NOW, "jour"));
    expect((old.stations as Station[]).some((s) => s.aeroport)).toBe(false);
    const rien = { ...metar("2026-10-22T05:00:00Z", null), clouds: [] };
    const d = body(await meteoActuelle(await cache([rien]), "Sainte-Marie", NOW, "jour"));
    expect((d.stations as Station[]).some((s) => s.aeroport)).toBe(false);
  });

  it("n'est jamais sur une station loin de l'aéroport (Cilaos)", async () => {
    const d = body(await meteoActuelle(await cache([metar("2026-10-22T05:00:00Z", "+RA")]), "Cilaos", NOW, "jour"));
    expect((d.stations as Station[]).some((s) => s.aeroport)).toBe(false);
  });
});
