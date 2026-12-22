import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as edf from "../src/providers/edf.js";
import { electricite } from "../src/tools/electricite.js";

// What electricite promises beyond the figures: EDF's own word of a cyclonic situation, the hour of the production it
// gives when EDF's latest read failed, and where to look when EDF answers nothing. EDF's open data of 23/10/2026 around
// 03:15 heure de La Réunion (test/electricite.test.ts).
const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const NOW = new Date("2026-10-22T23:20:00Z");
const mix = () => { const { _id, _i, _rand, _score, _updatedAt, jour, ...m } = fixture("edf_mix.json").results[0]; return m as edf.Mix; };
const hours = () => fixture("edf_signal.json").results as { cyclone_en_cours: boolean }[];
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  // EDF's datasets and the mairies' notices: nothing answers.
  vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("electricite: what EDF says, and when", () => {
  it("EDF's cyclonic situation is said in the answer, beside the signal", async () => {
    const store = new MemoryStore();
    void store.put("edf:mix", { value: mix(), fetchedAt: NOW.getTime() });
    // The signal of that night, as EDF flags its hours during a cyclone (its field « cyclone_en_cours »).
    void store.put("edf:signal", { value: hours().map((h) => ({ ...h, cyclone_en_cours: true })), fetchedAt: NOW.getTime() });
    const r = body(await electricite(new Cache(store, () => NOW.getTime()), NOW));
    expect(r.resume).toContain("EDF signale une situation cyclonique.");
    expect(r.meteo_electricite.cyclone_en_cours).toBe(true);
  });

  it("says nothing of a cyclone EDF does not flag", async () => {
    const store = new MemoryStore();
    void store.put("edf:mix", { value: mix(), fetchedAt: NOW.getTime() });
    void store.put("edf:signal", { value: hours(), fetchedAt: NOW.getTime() });
    const r = body(await electricite(new Cache(store, () => NOW.getTime()), NOW));
    expect(r.resume).not.toContain("cyclon");
    expect(r.meteo_electricite.cyclone_en_cours).toBe(false);
  });

  it("EDF's latest line not read: the production of the day's copy, at the hour of its own line", async () => {
    const at = new Date("2026-10-31T01:30:00Z");
    const line = { date: "2026-10-31T05:25:00+04:00", stockage: 0, diesel: 107.7, turbines_combustion: 13.9, bioenergies: 51.3, charbon: 76.5, photovoltaique: 3.8, total: 253.2, hydraulique: 25.2, eolien: 4.6, statut: "Estimé" };
    const store = new MemoryStore();
    void store.put("edf:journee", { value: { lignes: [{ ...line, date: "2026-10-31T05:20:00+04:00" }, line] }, fetchedAt: at.getTime() });
    const r = body(await electricite(new Cache(store, () => at.getTime()), at));
    expect(r.production.heure_mesure).toBe("31/10 05:25 heure de La Réunion");
    expect(r.resume).toMatch(/^Production d'électricité à 05:25 \(il y a 5 min\) : 253 MW/);
  });

  it("nothing from EDF and no copy: no production figure made up", async () => {
    const r = body(await electricite(new Cache(new MemoryStore(), () => NOW.getTime()), NOW));
    expect(r.production).toBeUndefined();
    expect(r.resume).not.toMatch(/\d MW|renouvelable à \d/);
    // The towns' sites it could not read are named as such, never taken for « no cut announced ».
    expect(r.coupures_annoncees.avis).toEqual([]);
    expect(r.coupures_annoncees.injoignable.length).toBeGreaterThan(0);
    expect(r.resume).toContain("rundata.re n'a pas pu lire ce qu'il publie");
  });
});
