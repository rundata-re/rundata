import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { MAX_BYTES } from "../src/bin/check-sources.js";
import { coastwatch, parseAscii } from "./sst.js";
import { SATELLITES, TOUR, temperatureMer } from "../src/tools/mer.js";

// Waves recorded from Open-Meteo (MFWAM and WAM), the grid of ACSPO, and a week of NOAA Coral Reef Watch in alert: the
// longest words of the coral levels.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const NOW = new Date("2026-10-22T06:00:00Z");

beforeEach(() =>
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("marine-api.open-meteo")) return new Response(fixture(u.includes("meteofrance_wave") ? "openmeteo_houle_mf.json" : "openmeteo_houle.json"));
    if (u.includes("dhw_5km")) return new Response(fixture("coraux_dhw_5km_7j.csv"));
    const pub = coastwatch(u, init);
    if (pub) return pub;
    throw new Error(`unexpected ${u}`);
  }));
afterEach(() => vi.unstubAllGlobals());

async function withSea() {
  const store = new MemoryStore();
  await store.put(SATELLITES, { value: [{ source: "acspo", jours: [parseAscii(String(fixture("acspo.ascii")), "2026-10-21")], lu: NOW.getTime() }], fetchedAt: NOW.getTime() });
  return new Cache(store, () => NOW.getTime());
}

describe("the size of temperature_mer", () => {
  it("keeps a beach's answer, sharks and corals included, well under the ceiling the daily check of the sources sets", async () => {
    const cache = await withSea();
    // The server adds about 600 bytes (citer, lien, fraicheur, serveur, the warnings' spaces): 1 500 kept for them and
    // for longer days, a day's mean of several days ago or a source down.
    const max = MAX_BYTES["temperature_mer (Saint-Gilles)"] - 1_500;
    for (const lieu of ["Saint-Gilles", ...TOUR]) {
      const r = await temperatureMer(cache, lieu, NOW);
      const bytes = new TextEncoder().encode(r.content[0].text).length;
      expect(bytes, lieu).toBeLessThanOrEqual(max);
    }
  });

  it("tells the connector once what is the same for several points, the pages each block whole", async () => {
    const cache = await withSea();
    const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
    const ile = body(await temperatureMer(cache, undefined, NOW));
    // The points' nature once, when it is the same for all; each point keeps its measure, day, source and place.
    expect(ile.nature_des_points).toBe("mesure_satellite");
    // The six points as a table: the field names once, a row per point, null where a point lacks one.
    expect(ile.points.colonnes).not.toContain("nature");
    expect(ile.points.colonnes).toEqual(expect.arrayContaining(["lieu", "temperature_eau", "source", "jour_mesure", "position"]));
    const rows = ile.points.lignes.map((l: unknown[]) => Object.fromEntries(ile.points.colonnes.map((c: string, i: number) => [c, l[i]])));
    for (const p of rows.filter((x: { temperature_eau?: string }) => x.temperature_eau)) expect(p.source && p.jour_mesure && p.position).toBeTruthy();
    // The pages: the same points, as objects with their nature.
    const pagePoints = body(await temperatureMer(cache, undefined, NOW, false)).points;
    expect(pagePoints.map((p: Record<string, unknown>) => p.lieu)).toEqual(rows.map((p: Record<string, unknown>) => p.lieu));
    // A pool's hours and what is forbidden there, in its line of the zones word for word, not again beside it.
    const r = ile.risque_requin;
    for (const h of r.horaires_des_zones) {
      expect(h).not.toHaveProperty("ouverture");
      expect(h.source && h.lien).toBeTruthy();
    }
    const outil = ile;
    const page = body(await temperatureMer(cache, undefined, NOW, false));
    expect(page.risque_requin.horaires_des_zones.length).toBeGreaterThan(0);
    for (const h of outil.risque_requin.horaires_des_zones) expect(page.risque_requin.horaires_des_zones.find((x: { zone: string }) => x.zone === h.zone)).toMatchObject(h);
    for (const h of page.risque_requin.horaires_des_zones) {
      expect(outil.risque_requin.zones.some((z: string) => z.includes(h.ouverture) && z.includes(h.interdit))).toBe(true);
    }
    // The pages read the block whole, as before.
    expect(page.risque_requin.horaires_des_zones.every((h: { ouverture?: string }) => h.ouverture)).toBe(true);
    expect(page).not.toHaveProperty("nature_des_points");
  });
});
