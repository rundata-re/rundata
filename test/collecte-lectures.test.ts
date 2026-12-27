import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore, TieredStore } from "../src/cache.js";
import * as tco from "../src/providers/tco-communiques.js";
import { site } from "../src/web/site.js";
import { horsWorker, meteoFrance } from "./contexte.js";

const O = "https://rundata.re";
const NOW = new Date("2026-12-27T08:00:00Z");

/** The data center's cache, each read taking 100 ms, as a read of KV does when the data center has no copy. */
class Slow extends MemoryStore {
  log: string[] = [];
  async get(key: string) {
    this.log.push(`début ${key}`);
    await new Promise((r) => setTimeout(r, 100));
    this.log.push(`fin ${key}`);
    return super.get(key);
  }
}

beforeEach(() => vi.stubGlobal("fetch", async () => new Response("", { status: 404 })));
afterEach(() => {
  vi.unstubAllGlobals();
  horsWorker();
});

describe("/collecte reads what it shows during the view", () => {
  it("reads the TCO's notices alongside the vigilance's banner, not after it", async () => {
    // Météo-France's keys given: the banner reads the vigilance's copy, as in the Worker.
    meteoFrance({ applicationId: "test" });
    const edge = new Slow();
    const cache = new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false);
    const r = (await site(new Request(`${O}/collecte`), cache, () => {}, NOW))!;
    expect(r.status).toBe(200);
    const tcoStart = edge.log.indexOf(`début ${tco.KEY}`);
    expect(tcoStart).toBeGreaterThanOrEqual(0);
    // The TCO's copy asked before the vigilance's read is over: the two waits overlap.
    const vigilance = edge.log.indexOf("fin vigilance");
    expect(vigilance).toBeGreaterThanOrEqual(0);
    expect(tcoStart).toBeLessThan(vigilance);
  });

  it("reads no TCO notice on a commune's page outside the TCO", async () => {
    const edge = new Slow();
    const cache = new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false);
    const r = (await site(new Request(`${O}/collecte/saint-denis`), cache, () => {}, NOW))!;
    expect(r.status).toBe(200);
    expect(edge.log).not.toContain(`début ${tco.KEY}`);
  });
});
