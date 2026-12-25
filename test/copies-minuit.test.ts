import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { PLANIFIES } from "../src/providers/agenda.js";
import { agendaLive, agendaPage } from "../src/web/agenda.js";
import { buildAgenda, snapshot, type AgendaAnswer } from "../src/web/data.js";

// A page built before midnight in La Réunion and read after: never yesterday's day said as today's. The copy of the
// agenda writes the day of Azenda.re's read; a copy of the day before is not served past the wait, even by a page that
// passes no `old`; the home page's « ce week-end » is the weekend of the view.
const BUILT = new Date("2026-12-31T19:45:00Z"); // 31/12 at 23:45
const READ = new Date("2026-12-31T20:10:00Z"); // 01/01 at 00:10
const AZENDA_READ = new Date("2026-12-31T06:19:00Z").getTime(); // 31/12 at 10:19
const texte = (page: string) => page.split(/<[^>]*>/).join("").replaceAll(" ", " ");
afterEach(() => vi.unstubAllGlobals());

describe("a page built on 31/12 at 23:45, read on 01/01 at 00:10", () => {
  it("says the day of Azenda.re's read, « lu le 31/12 à 10:19 », never « lu à 10:19 » alone; on the 31/12 « lu à 10:19 »", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("pas de réseau");
    });
    const store = new MemoryStore();
    const kept = (v: unknown) => ({ value: v, fetchedAt: AZENDA_READ });
    const concert = { id: "https://azenda.re/musique/tiroule-karaoke/", titre: "Tiroule Karaoké", seances: [{ debut: "2027-01-02T19:30" }], lieu: "Chez Tiroule (Ouest)", categories: ["Musique"], lien: "https://azenda.re/musique/tiroule-karaoke/", publie_par: "Azenda.re" };
    await store.put(PLANIFIES, kept({ "agenda:azenda": kept([concert]) }));
    const copy = { value: await buildAgenda(new Cache(store, () => BUILT.getTime()), BUILT), fetchedAt: BUILT };

    const apres = texte(agendaPage("https://rundata.re", copy, READ));
    expect(apres).toContain("Tiroule Karaoké Chez Tiroule (Ouest) · Source : Azenda.re, lu le 31/12 à 10:19");
    expect(apres).not.toMatch(/Azenda\.re, lu à/);

    const avant = texte(agendaPage("https://rundata.re", copy, new Date("2026-12-31T19:50:00Z")));
    expect(avant).toContain("Tiroule Karaoké Chez Tiroule (Ouest) · Source : Azenda.re, lu à 10:19");
    expect(avant).not.toContain("Azenda.re, lu le");
  });

  it("is not served past the wait by a page that passes no `old`: the page goes without its live block, the next view has the new one", async () => {
    const store = new MemoryStore();
    await store.put("web:agenda", { value: "veille", fetchedAt: BUILT.getTime() });
    const c = new Cache(store, () => READ.getTime());
    const slow = () => new Promise<string>((r) => setTimeout(() => r("du jour"), 30));
    const later: Promise<unknown>[] = [];
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const first = await snapshot(c, "web:agenda", slow, (p) => later.push(p), READ, 5);
    const said = log.mock.calls.map((x) => String(x[0]));
    log.mockRestore();
    expect(first).toBeNull();
    expect(said.some((x) => x.startsWith("copie refusée pour son âge : web:agenda") && x.endsWith(", d'avant minuit"))).toBe(true);
    await Promise.all(later);
    expect((await snapshot(c, "web:agenda", slow, () => {}, READ, 5))?.value).toBe("du jour");
  });
});

describe("the home page's tile « ce week-end », of a copy of Sunday read on Monday", () => {
  const row = (titre: string, date: string, quand: string) => ({ titre, date, quand, genres: [], commune: "Saint-Paul" });
  const copy = (fetchedAt: Date) => ({
    value: { nombre: 2, evenements: [], ce_week_end: [row("Kabar du dimanche", "2027-01-03T18:00", "dimanche 03/01 à 18:00"), row("Concert du samedi suivant", "2027-01-09T20:00", "samedi 09/01 à 20:00")] } as unknown as AgendaAnswer,
    fetchedAt,
  });
  const dimanche = new Date("2027-01-03T19:50:00Z"); // Sunday 03/01 at 23:50
  const lundi = new Date("2027-01-03T20:10:00Z"); // Monday 04/01 at 00:10

  it("names the weekend's event on Sunday, never the weekend gone by on Monday", () => {
    expect(agendaLive(copy(dimanche), dimanche)?.detail).toContain("ce week-end : Kabar du dimanche");
    const monday = agendaLive(copy(dimanche), lundi)!.detail;
    expect(monday).not.toContain("Kabar du dimanche");
    expect(monday).toContain("ce week-end : Concert du samedi suivant");
  });
});
