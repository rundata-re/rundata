import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { counted, SCHEDULED_BUDGET, scheduled } from "../src/budget.js";
import { LIST_RETRY_SECONDS, systemesDeLaTache } from "../src/providers/cyclones.js";

// 18 and 19/12/2026: GDACS's API answered HTTP 400 when its own database connections were all in use, and answered again
// within minutes; the recent list was only asked again after the cache's breaker, 20 min and more later.
const T0 = Date.parse("2026-12-19T01:00:00Z");
const MIN = 60_000;
const fixture = (f: string) => readFileSync(new URL(`./fixtures/cyclones/${f}`, import.meta.url));
const POOL = JSON.stringify({ message: "Timeout expired. The timeout period elapsed prior to obtaining a connection from the pool. This may have occurred because all pooled connections were in use and max pool size was reached." });

let gdacsDown = false;
const recentReads: string[] = [];

function stubGdacs() {
  vi.stubGlobal("fetch", async (input: string | Request) => {
    const u = typeof input === "string" ? input : input.url;
    const url = new URL(u);
    if (url.hostname !== "www.gdacs.org" || !url.pathname.includes("geteventlist")) return new Response("", { status: 503 });
    // The seasons' read starts on 1 July of the previous season; the recent list a few days back.
    if (!url.searchParams.get("fromDate")?.endsWith("-07-01")) recentReads.push(u);
    if (gdacsDown) return new Response(POOL, { status: 400 });
    return new Response(fixture(url.searchParams.has("pagenumber") ? "liste_page2.json" : "liste_page1.json"));
  });
}

async function turn(cache: Cache, at: number): Promise<void> {
  await counted(SCHEDULED_BUDGET, async () => {
    scheduled();
    await systemesDeLaTache(cache, new Date(at), "test").catch(() => undefined);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  gdacsDown = false;
  recentReads.length = 0;
});

describe("the recent list of GDACS after a failed read", () => {
  it("is asked again at the scheduled event's next turn, not after the cache's breaker", async () => {
    stubGdacs();
    let now = T0;
    const cache = new Cache(new MemoryStore(), () => now);
    await turn(cache, now);
    expect(recentReads).toHaveLength(1);

    // Its copy past its 30 min: read again, GDACS out of connections.
    now = T0 + 31 * MIN;
    gdacsDown = true;
    await turn(cache, now);
    expect(recentReads).toHaveLength(2);

    // The next turn, 5 min later: GDACS asked again, and the list read once it answers.
    now += 5 * MIN;
    gdacsDown = false;
    await turn(cache, now);
    expect(recentReads).toHaveLength(3);
    const copy = await cache.peek<unknown[]>("cyclones:liste");
    expect(copy?.fetchedAt.getTime()).toBe(now);
    expect(copy?.stale).toBe(false);
  });

  it("is left alone less than a turn, so a read past its time still waits for the next one", () => {
    // A failure is dated from the end of its read, up to 45 s after its turn began; turns come every 5 minutes.
    expect(LIST_RETRY_SECONDS * 1000).toBeLessThan(5 * MIN - 45_000);
    expect(LIST_RETRY_SECONDS).toBeGreaterThanOrEqual(60);
  });
});

describe("the breaker of every other copy read by the scheduled event", () => {
  it("still leaves a failed source alone 15 min", async () => {
    let now = T0;
    const cache = new Cache(new MemoryStore(), () => now);
    let reads = 0;
    let down = false;
    const load = async () => {
      reads++;
      if (down) throw new Error("source muette");
      return { n: reads };
    };
    const read = () =>
      counted(SCHEDULED_BUDGET, async () => {
        scheduled();
        return cache.islandRead("autre:liste", 30 * 60, load).catch(() => undefined);
      });
    await read();
    now += 31 * MIN;
    down = true;
    await read();
    expect(reads).toBe(2);
    down = false;
    now += 5 * MIN;
    await read();
    now += 9 * MIN;
    await read();
    expect(reads).toBe(2);
    now += 1 * MIN + 1000;
    await read();
    expect(reads).toBe(3);
  });
});
