import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore, TieredStore } from "../src/cache.js";
import type { Row } from "../src/web/fiche-evenement.js";
import { type Kv, kvKey, oublierEcritures, SHARED, SharedFallback } from "../src/web/partagees.js";
import { site } from "../src/web/site.js";

// What an earlier file wrote to KV, kept by partagees.ts as an isolate keeps it: forgotten, as in an isolate of this file's own.
beforeAll(oublierEcritures);
afterEach(() => vi.unstubAllGlobals());

const NOW = new Date("2026-11-20T10:00:00Z");
const KEY = "web:enfants";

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

const atelier = {
  titre: "Atelier contes pour les petits",
  quand: "samedi 21/11 à 10:00",
  date: "2026-11-21T10:00",
  lieu: "Médiathèque",
  commune: "Saint-Pierre",
  genres: ["enfants"],
  publie_par: "Mairie de Saint-Pierre",
  lien: "https://www.saintpierre.re/agenda/contes",
  fiche: "5a6b7c8d",
} as Row;

describe("the children's pages, kept by the scheduled event", () => {
  it("is a shared copy every 30 minutes, beside the others", () => {
    expect(SHARED.find((s) => s.key === KEY)).toMatchObject({ every: 30, alongside: true });
  });

  it("gives a person the island's copy at once in a data center that has none, never waiting for the agendas", async () => {
    // Every source silent for ever: a view that waited for the agendas would answer after 4 s without the events.
    vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
    const t = NOW.getTime();
    const kv = new FakeKv();
    const entry = { value: { evenements: [atelier], ce_week_end: [atelier] }, fetchedAt: t - 20 * 60_000 };
    await kv.put(kvKey(KEY), JSON.stringify(entry), { metadata: { fetchedAt: entry.fetchedAt } } as never);
    const cache = new Cache(new TieredStore(new MemoryStore(), new SharedFallback(new MemoryStore(), kv, () => t)), () => t, false);
    const headers = { accept: "text/html", "user-agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" };
    const started = Date.now();
    const res = (await site(new Request("https://rundata.re/enfants/saint-pierre", { headers }), cache, () => {}, NOW))!;
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(atelier.titre);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
