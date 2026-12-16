import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, type Cached, MemoryStore, TieredStore } from "../src/cache.js";
import { EMPLOI_TUILE, emploiLive, emploiTuile, type EmploiAnswer } from "../src/web/emploi.js";
import { homePage, type HomeLive } from "../src/web/home.js";
import { site } from "../src/web/site.js";

// The home page's tile reads a small view of /emploi's copy, and says the same as with the whole copy.
const O = "https://rundata.re";
const NOW = new Date("2026-12-15T06:20:00Z");
const SOURCES = [{ source: "Choisir le service public", licence: "Licence Ouverte", attribution: "DGAFP" }];
const offre = (i: number) => ({ titre: `Agent d'accueil ${i}`, employeur: "Mairie", commune: "Saint-Denis", publiee_le: "14/12/2026", lien: `https://choisirleservicepublic.gouv.fr/offre-emploi/${i}` });
const ANSWERS: [string, EmploiAnswer][] = [
  ["des offres", { resume: "12 offres", nombre: 12, offres: Array.from({ length: 12 }, (_, i) => offre(i)) as never, couverture: "État, territoriale, hospitalière", sources: SOURCES, lu: "2026-12-15T06:00:00.000Z", total_site: { nombre: 40, lu_a: "15/12/2026 06:00", lien: "https://x" }, cpf: { themes: [] } as never }],
  ["une seule", { resume: "1 offre", nombre: 1, offres: [offre(1)] as never, couverture: "État", sources: SOURCES, lu: "2026-12-15T06:00:00.000Z" }],
  ["aucune", { resume: "", nombre: 0, offres: [], couverture: "État", sources: SOURCES }],
  ["pas encore lues", { resume: "", nombre: 0, offres: [], couverture: "État", sources: SOURCES, prochaine: "2026-12-15T07:00:00.000Z" }],
];

afterEach(() => vi.useRealTimers());

describe("the home page's job tile", () => {
  it("says the same from the view as from the whole copy, without the offers", () => {
    for (const [name, whole] of ANSWERS) {
      const view = emploiTuile(whole);
      expect(view.offres, name).toEqual([]);
      expect(view.cpf, name).toBeUndefined();
      expect(JSON.stringify(view).length, name).toBeLessThan(400);
      const at = (value: EmploiAnswer) => ({ value, fetchedAt: new Date(NOW.getTime() - 60_000) }) as Cached<EmploiAnswer>;
      expect(emploiLive(at(view)), name).toEqual(emploiLive(at(whole)));
      expect(homePage(O, { emploi: at(view) } as unknown as HomeLive, NOW), name).toBe(homePage(O, { emploi: at(whole) } as unknown as HomeLive, NOW));
    }
  });

  it("is what a view of / reads, never the whole copy", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const store = new MemoryStore();
    const c = new Cache(new TieredStore(new MemoryStore(), store), () => Date.now(), false);
    await c.get("web:emploi", 300, async () => ANSWERS[0][1]);
    expect((await store.get(EMPLOI_TUILE))?.value).toEqual(emploiTuile(ANSWERS[0][1]));
    const asked: string[] = [];
    const get = store.get.bind(store);
    store.get = async (key: string, freshAfter?: number) => (asked.push(key), get(key, freshAfter));
    const html = await (await site(new Request(`${O}/`), new Cache(new TieredStore(new MemoryStore(), store), () => Date.now(), false), () => {}, NOW))!.text();
    expect(html).toContain("12 offres");
    expect(asked).toContain(EMPLOI_TUILE);
    expect(asked).not.toContain("web:emploi");
  });
});
