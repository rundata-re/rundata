import { describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { PLANIFIES, planifiees } from "../src/providers/agendas-planifies.js";
import { buildAgenda } from "../src/web/data.js";

/** KV, which answers after a moment. */
class Lent extends MemoryStore {
  override async get(k: string) {
    await new Promise((r) => setTimeout(r, 20));
    return super.get(k);
  }
}

const NOW = new Date("2026-12-03T11:15:00Z");
const CONCERT = { id: "https://azenda.re/musique/tiroule-karaoke/", titre: "Tiroule Karaoké", seances: [{ debut: "2026-12-05T19:30" }], lieu: "Chez Tiroule (Ouest)", categories: ["Musique"], lien: "https://azenda.re/musique/tiroule-karaoke/", publie_par: "Azenda.re" };

async function kv() {
  const store = new Lent();
  await store.put(PLANIFIES, { value: { "agenda:azenda": { value: [CONCERT], fetchedAt: NOW.getTime() - 5 * 60_000 } }, fetchedAt: NOW.getTime() });
  return new Cache(store, () => NOW.getTime());
}

describe("the planned agendas' bundle asked twice at once by a fresh isolate", () => {
  it("gives the second caller its entries too, not an empty bundle while KV answers the first", async () => {
    const cache = await kv();
    const first = planifiees(cache);
    // Read at once, as a copy does, while KV may still be answering the first.
    expect((await planifiees(cache)).peek("agenda:azenda")?.value).toEqual([CONCERT]);
    expect((await first).peek("agenda:azenda")?.value).toEqual([CONCERT]);
    // Once read, the next caller has it at once, as before.
    expect((await planifiees(cache)).peek("agenda:azenda")?.value).toEqual([CONCERT]);
  });

  it("lists the planned agendas' events on /evenements when its copy is built beside another that reads them", async () => {
    // As the scheduled event builds the events page's copy beside the others (03/12/2026: every planned agenda said
    // « première lecture dans quelques minutes » on /evenements, Azenda.re's concerts missing, the questions having them).
    globalThis.fetch = (async () => {
      throw new Error("pas de réseau");
    }) as typeof fetch;
    const cache = await kv();
    const [x, y] = await Promise.all([buildAgenda(cache, NOW), buildAgenda(cache, NOW)]);
    for (const page of [x, y]) expect((page.evenements ?? []).map((e) => e.titre)).toContain("Tiroule Karaoké");
  });
});
