import { describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { UpstreamError } from "../src/types.js";

// Two isolates (each its own memory) in front of one durable store, as the Worker's KV.
describe("Cache.island, a read that fails after another one succeeded", () => {
  it("keeps the newer copy written meanwhile, instead of writing the failure over it with the older one", async () => {
    let t = 1_000_000;
    const now = () => t;
    const kv = new MemoryStore();
    const isolate = () => new Cache(new MemoryStore(), now, false, kv);
    await isolate().island("feux:ile", 1800, async () => "22:53");
    t += 47 * 60_000;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // The slow read starts first, and fails once the quick one has written its copy.
      let fail!: () => void;
      const slow = isolate().island("feux:ile", 1800, () => new Promise<string>((_, reject) => (fail = () => reject(new UpstreamError("nasa_firms", "The operation was aborted due to timeout")))));
      await new Promise((r) => setTimeout(r, 0));
      const quick = await isolate().island("feux:ile", 1800, async () => "23:40");
      expect(quick).toMatchObject({ value: "23:40", stale: false });
      t += 15_000;
      fail();
      expect(await slow).toMatchObject({ value: "23:40", stale: false });
      // Seven minutes later, another isolate gets the 23:40 copy, said fresh, without asking the source.
      t += 7 * 60_000;
      const load = vi.fn(async () => "jamais");
      expect(await isolate().island("feux:ile", 1800, load)).toMatchObject({ value: "23:40", stale: false });
      expect(load).not.toHaveBeenCalled();
      expect(log.mock.calls.some((c) => String(c[0]).startsWith("lecture sans aboutir, copie plus récente lue ailleurs servie : feux:ile"))).toBe(true);
      expect(err.mock.calls.some((c) => String(c[0]).includes("sans réponse : feux:ile"))).toBe(false);
    } finally {
      log.mockRestore();
      err.mockRestore();
    }
  });

  it("still writes the failure when no newer copy was written", async () => {
    let t = 1_000_000;
    const now = () => t;
    const kv = new MemoryStore();
    const isolate = () => new Cache(new MemoryStore(), now, false, kv);
    await isolate().island("feux:ile", 1800, async () => "22:53");
    t += 47 * 60_000;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const silent = async (): Promise<string> => {
        throw new UpstreamError("nasa_firms", "timeout");
      };
      expect(await isolate().island("feux:ile", 1800, silent)).toMatchObject({ value: "22:53", stale: true });
      // The breaker holds for the other isolates: the source is not asked again.
      t += 60_000;
      const load = vi.fn(async () => "neuf");
      expect(await isolate().island("feux:ile", 1800, load)).toMatchObject({ value: "22:53", stale: true });
      expect(load).not.toHaveBeenCalled();
    } finally {
      err.mockRestore();
    }
  });
});
