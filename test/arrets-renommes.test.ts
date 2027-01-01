import { expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { stopPages } from "../src/providers/transit.js";
import { ARRETS_RENOMMES } from "../src/web/arret.js";
import { site } from "../src/web/site.js";

// 31/12/2026: Kar'Ouest's new timetables renamed stops, the hub of Le Port among them, whose pages had links to them.
it("a stop its network renamed leads from its old address to its page of today", async () => {
  const now = new Date("2027-01-02T04:00:00Z");
  const cache = new Cache(new MemoryStore(), () => now.getTime(), false);
  for (const [avant, apres] of Object.entries(ARRETS_RENOMMES)) {
    expect(stopPages().has(avant), avant).toBe(false);
    expect(stopPages().has(apres), apres).toBe(true);
    const r = (await site(new Request(`https://rundata.re/bus/arret/${avant}?ref=mcp`), cache, () => {}, now))!;
    expect([r.status, r.headers.get("location")]).toEqual([301, `/bus/arret/${apres}?ref=mcp`]);
  }
});
