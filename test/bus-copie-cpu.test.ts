import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import * as transit from "../src/providers/transit.js";
import { buildBus } from "../src/web/data.js";
import { proche } from "../src/web/site.js";
import { bases, horsWorker } from "./contexte.js";

// The rows of the database for Saint-Pierre's bus station, as in test/trajet.test.ts (GTFS of 23/10/2026).
const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/rows.json", import.meta.url), "utf8")) as Record<
  string,
  { passes?: { id: number }[]; patterns?: { id: number }[]; pattern_stops?: { id: number }[] }
>;
/** A database of those rows that counts its reads. */
function counted() {
  const reads: string[] = [];
  /** The patterns read, each time it is: `${feed}:${id}`. */
  const patterns: string[] = [];
  const db: transit.TransitDb = {
    all: async <T>(sql: string, keys: unknown) => {
      reads.push(/FROM passes/.test(sql) ? "passes" : "patterns");
      if (!/FROM passes/.test(sql)) patterns.push(...(JSON.parse(String(keys)) as [string, number][]).map(([f, id]) => `${f}:${id}`));
      return (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) =>
        (/FROM passes/.test(sql) ? rows[feed]?.passes : rows[feed]?.patterns)?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? [],
      ) as T[];
    },
  };
  return { db, reads, patterns };
}
// Friday 23/10/2026, 07:30 in La Réunion.
const NOW = new Date("2026-10-23T03:30:00Z");

afterEach(() => horsWorker());

describe("the copy of /bus, every 5 minutes", () => {
  it("reads the stations' timetables once for a database, and gives the departures of the moment at each copy", async () => {
    const { db, reads, patterns } = counted();
    bases({ transit: db });
    const first = await buildBus(NOW);
    expect(reads.filter((r) => r === "passes").length).toBe(1);
    expect(patterns.length).toBeGreaterThan(0);
    const pierre = (d: Awaited<ReturnType<typeof buildBus>>) => d.gares.find((g) => g.commune === "Saint-Pierre")!.departs;
    expect(pierre(first).length).toBeGreaterThan(0);
    // Every 5 minutes for 3 hours: the passes never read again, a pattern only once, when it first comes into the hours
    // looked at; the departures of each moment.
    let last = first;
    for (let m = 5; m <= 180; m += 5) last = await buildBus(new Date(NOW.getTime() + m * 60_000));
    expect(reads.filter((r) => r === "passes").length).toBe(1);
    expect(new Set(patterns).size).toBe(patterns.length);
    expect(pierre(last).length).toBeGreaterThan(0);
    expect(pierre(last)[0].heure).not.toBe(pierre(first)[0].heure);
    // Another database (a new isolate, another test): read again, the same departures as the first copy.
    const other = counted();
    bases({ transit: other.db });
    const again = await buildBus(NOW);
    expect(other.reads.filter((r) => r === "passes").length).toBe(1);
    expect(again.gares).toEqual(first.gares);
  });

  it("keeps nothing of a read that failed: the next copy reads again", async () => {
    let fail = true;
    const { db, reads } = counted();
    const flaky: transit.TransitDb = { all: async <T>(sql: string, ...p: unknown[]) => { if (fail) throw new Error("D1 indisponible"); return db.all<T>(sql, ...p); } };
    bases({ transit: flaky });
    await expect(buildBus(NOW)).rejects.toThrow();
    fail = false;
    const d = await buildBus(NOW);
    expect(reads.length).toBeGreaterThanOrEqual(2);
    expect(d.gares.find((g) => g.commune === "Saint-Pierre")!.departs.length).toBeGreaterThan(0);
  });
});

describe("the page of a stop, by its commune", () => {
  it("is the same page as in the list of all, which keeps the order of the stops' first groups", () => {
    const stops = transit.GROUPS.flatMap((g) => g.ids).length;
    for (let id = 0; id < stops; id += 7) {
      const p = transit.pageOfStop(id);
      expect(p).toBeDefined();
      expect(transit.stopPages().get(p!.slug)).toBe(p);
    }
    const order: string[] = [];
    for (const g of transit.GROUPS) {
      const s = transit.pageOfStop(g.ids[0])!.slug;
      if (!order.includes(s)) order.push(s);
    }
    expect([...transit.stopPages().keys()]).toEqual(order);
  });
});

describe("an address not found, written another way", () => {
  it("is never looked for among the sitemap's pages under a trip's address, which none of them is", () => {
    expect(proche("/bus/trajet/alterneo/828/0_51061427")).toBeUndefined();
    expect(proche("/Bus/Trajet/carjaune/1/x")).toBeUndefined();
    // The others still are.
    expect(proche("/Meteo")).toBe("/meteo");
  });
});
