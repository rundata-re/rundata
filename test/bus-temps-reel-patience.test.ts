import { afterEach, describe, expect, it, vi } from "vitest";
import { counted, PAGE_BUDGET, SCHEDULED_BUDGET, scheduled } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { realtime, RT_PATIENCE_MS, RT_TIMEOUT_MS } from "../src/providers/gtfsrt.js";

const T0 = new Date("2026-12-29T03:00:00Z").getTime();

afterEach(() => vi.restoreAllMocks());

/** The delays given to a network's feed from an empty cache, and the lines logged, the feed taking `takes` ms. */
async function read(event: boolean, takes = 0): Promise<{ delays: number[]; logged: string[] }> {
  vi.restoreAllMocks();
  const delays: number[] = [];
  const logged: string[] = [];
  let clock = T0;
  vi.spyOn(Date, "now").mockImplementation(() => clock);
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => (delays.push(ms), timeout(ms)));
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => ((clock += takes), new Response(new Uint8Array(0))));
  vi.spyOn(console, "log").mockImplementation((line: string) => void logged.push(line));
  const cache = new Cache(new MemoryStore(), () => T0, false);
  const { value } = await counted(event ? SCHEDULED_BUDGET : PAGE_BUDGET, async () => {
    if (event) scheduled();
    return realtime(cache, "carjaune");
  });
  expect(value?.stale).toBe(false);
  return { delays, logged: logged.filter((l) => typeof l === "string" && l.startsWith("flux ")) };
}

// 28 and 29/12/2026, 06:50 to 07:50 in La Réunion: each try of the scheduled event cut at 4 s for 25 to 35 minutes.
describe("a network's real-time feed in the scheduled event (providers/gtfsrt.ts `realtime`)", () => {
  it("is waited for 15 s there, which nobody waits for", async () => {
    expect(RT_PATIENCE_MS).toBe(15_000);
    expect((await read(true)).delays).toEqual([15_000]);
  });

  it("keeps 4 s for a visit or a question, which someone waits for", async () => {
    expect((await read(false)).delays).toEqual([RT_TIMEOUT_MS]);
  });

  it("says how long it took when a view would have given up on it, and only then", async () => {
    expect((await read(true, 6_200)).logged).toEqual(["flux gtfs_rt_reunion rt:carjaune lu en 6200 ms, au-delà des 4000 ms d'une visite"]);
    expect((await read(true, 1_300)).logged).toEqual([]);
    expect((await read(false, 6_200)).logged).toEqual([]);
  });
});
