import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { counted, SCHEDULED_BUDGET } from "../src/budget.js";
import { Cache, MemoryStore, TieredStore } from "../src/cache.js";
import * as tco from "../src/providers/tco-communiques.js";
import { type Kv, oublierEcritures, SHARED, SHARED_AFTER, SharedFallback, warmShared } from "../src/web/partagees.js";

// What an earlier file wrote to KV, kept by partagees.ts as an isolate keeps it: forgotten, as in an isolate of this file's own.
beforeAll(oublierEcritures);

// The TCO's feed as read on 26/11/2026, one collection put off among ten posts.
const FEED = readFileSync(new URL("./fixtures/tco_feed.xml", import.meta.url), "utf8");
const NOW = new Date("2026-11-06T09:00:00+04:00");
const entry = () => [...SHARED, ...SHARED_AFTER].find((s) => s.key === tco.KEY);

/** A KV namespace in memory. */
class FakeKv implements Kv {
  data = new Map<string, string>();
  async get(key: string) {
    const v = this.data.get(key);
    return v ? JSON.parse(v) : null;
  }
  async put(key: string, value: string) {
    this.data.set(key, value);
  }
  async list({ prefix }: { prefix: string }) {
    return { keys: [...this.data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
  }
}

/** A data center's cache as the Worker builds it (worker.ts): memory, then the data center's cache with KV behind. */
const center = (kv: Kv, at: Date) => new Cache(new TieredStore(new MemoryStore(), new SharedFallback(new MemoryStore(), kv, () => at.getTime())), () => at.getTime(), false);

// How many times the TCO's site was asked for its feed.
let asked = 0;
beforeEach(() => {
  asked = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    if (new URL(String(url)).hostname !== "www.tco.re") return new Response("", { status: 404 });
    asked++;
    return new Response(FEED);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the TCO's notices kept by the scheduled event", () => {
  it("is read every hour by the scheduled event, alongside the others: its site is slow", () => {
    expect(entry()).toMatchObject({ every: tco.SHARED_EVERY, alongside: true });
    expect(tco.SHARED_EVERY * 60).toBeLessThan(tco.FRESH_SECONDS);
  });

  it("is one copy for every data center: a view in another one reads it, never the feed", async () => {
    const kv = new FakeKv();
    const at = new Date(NOW.getTime() - 50 * 60_000);
    const warmed = await counted(SCHEDULED_BUDGET, () => warmShared(center(kv, at), kv, at, [entry()!]));
    expect(warmed.value.written).toEqual([tco.KEY]);
    expect(asked).toBe(1);
    // /collecte in a data center that never read the feed, 50 minutes later.
    asked = 0;
    const r = await tco.communiques(center(kv, NOW));
    expect(asked).toBe(0);
    expect(r.fetchedAt).toEqual(at);
    expect(tco.running(r.value, NOW, "collecte", "Saint-Leu")).toHaveLength(1);
  });

  it("is read from the TCO's site, as before, when the scheduled event no longer keeps it", async () => {
    const kv = new FakeKv();
    const at = new Date(NOW.getTime() - 3 * 3600_000);
    await warmShared(center(kv, at), kv, at, [entry()!]);
    asked = 0;
    const r = await tco.communiques(center(kv, NOW));
    expect(asked).toBe(1);
    expect(r.fetchedAt).toEqual(NOW);
  });
});
