import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as meteofrance from "../src/providers/meteofrance.js";
import { meteoActuelle } from "../src/tools/meteo.js";
import { meteoFrance } from "./contexte.js";

// What meteo_actuelle promises about the rain: what the station measured in the last hour and in the last 6 minutes, at
// the hour of the measure, never « il pleut » once the gauge has stopped. Météo-France's 6-minute file of 22/10/2026
// 05:18 UTC (test/tools.test.ts), copied back over the hour before with rain at Cilaos in the slots a test chooses.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-22T05:25:00Z");
const SLOT = 6 * 60_000;
const CILAOS = "97424410";
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

/** `rain[k]`: the millimetres at Cilaos in the slot k steps before the last one (0 = 05:18 UTC, 09:18 heure de La Réunion). */
async function cacheWith(rain: Record<number, number>) {
  const store = new MemoryStore();
  const at = NOW.getTime();
  const rows = meteofrance.parseCsv(fixture("meteofrance_6min.csv"));
  const last = Date.parse("2026-10-22T05:18:00Z");
  const slots: Record<string, { value: unknown; fetchedAt: number }> = {};
  slots[iso(last + SLOT)] = { value: [], fetchedAt: at };
  for (let k = 0; k < 10; k++) {
    const time = iso(last - k * SLOT);
    slots[time] = { value: rows.map((r) => ({ ...r, time, rr_per: r.rr_per == null ? null : r.id === CILAOS ? (rain[k] ?? 0) : 0 })), fetchedAt: at };
  }
  await store.put("meteofrance:6min", { value: slots, fetchedAt: at });
  await store.put("metar", { value: JSON.parse(fixture("metar.json")), fetchedAt: at });
  return new Cache(store, () => at);
}

beforeEach(() => {
  meteoFrance({ token: "test" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async () => {
    throw new Error("no network in tests");
  });
});
afterEach(() => {
  meteoFrance({});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("meteo_actuelle: the rain the station measured", () => {
  it("rain in the hour that has stopped: the hour's millimetres, and that nothing fell in the last 6 minutes", async () => {
    // 0,6 mm at 08:48 and 0,4 mm at 09:00, nothing at 09:06, 09:12 nor 09:18.
    const r = body(await meteoActuelle(await cacheWith({ 5: 0.6, 3: 0.4 }), "Cilaos", NOW));
    expect(r.stations[0]).toMatchObject({ station: "Cilaos", source: "meteofrance" });
    expect(r.resume).toMatch(/— Cilaos, station officielle de Météo-France \([^)]*\) : [^;()]*1 mm de pluie dans l'heure, plus rien ces 6 dernières minutes[^()]* \(mesuré à 09:18 heure de La Réunion, il y a 7 min\)/);
    expect(r.resume).not.toMatch(/il pleut/);
  });

  it("rain falling now: « il pleut », with the last 6 minutes and the hour", async () => {
    const r = body(await meteoActuelle(await cacheWith({ 0: 0.2, 3: 0.4 }), "Cilaos", NOW));
    expect(r.resume).toMatch(/— Cilaos, station officielle de Météo-France \([^)]*\) : [^;]*il pleut \(0,2 mm en 6 min, 0,6 mm en 1 h\)/);
  });

  it("a dry hour: said dry, never left out", async () => {
    const r = body(await meteoActuelle(await cacheWith({}), "Cilaos", NOW));
    expect(r.resume).toMatch(/— Cilaos, station officielle de Météo-France \([^)]*\) : [^;()]*pas de pluie depuis 1 h/);
  });
});
