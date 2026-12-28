// The days around the turn of a year: what is said just before and just after midnight on the 31/12.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { datesIn } from "../src/providers/agenda.js";
import { dayOf } from "../src/providers/salles.js";
import { periode } from "../src/tools/agenda.js";
import type { AgendaAnswer } from "../src/web/data.js";
import { GENRES } from "../src/web/agenda.js";
import { eventsMap } from "../src/web/evenements-carte.js";
import { breaks } from "../src/providers/calendrier.js";
import { calendrier } from "../src/tools/calendrier.js";
import { readCopies, resume } from "../src/tools/resume.js";
import { aujourdhuiPage } from "../src/web/aujourdhui.js";
import { buildCalendrier } from "../src/web/data.js";
import { calendrierLive, calendrierPage } from "../src/web/calendrier.js";
import { pageOf } from "../src/web/places.js";
import { holidays } from "../src/feries.js";

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

const T1 = new Date("2026-12-31T19:30:00Z"); // 31/12, 23:30 in La Réunion
const T2 = new Date("2026-12-31T20:30:00Z"); // 01/01, 00:30 in La Réunion
const SAINT_PAUL = pageOf("saint-paul")!;

/** The holidays as calendrier.api.gouv.fr gives them, of the year and the next. */
const apiFeries = (y: number) => {
  const all: Record<string, string> = {};
  for (const yy of [y, y + 1]) for (const [d, n] of holidays(yy)) all[d] = n === "jour de l'an" ? "1er janvier" : n;
  return all;
};
function cacheAt(now: Date) {
  const store = new MemoryStore();
  const y = Number(new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 4));
  void store.put("calendrier:scolaire", { value: breaks(fixture("calendrier_scolaire.json").results), fetchedAt: now.getTime() });
  void store.put(`calendrier:feries:${y}`, { value: y === 2026 ? fixture("jours_feries.json") : apiFeries(y), fetchedAt: now.getTime() });
  return new Cache(store, () => now.getTime());
}

const copies = (now: Date, cal: unknown, calAt = now) => {
  const c = <T>(value: T, at = new Date(now.getTime() - 60_000)) => ({ value, fetchedAt: at, stale: false });
  return {
    commune: c({
      sources: [{ source: "Annuaire", licence: "LO", attribution: "x" }],
      mairie: { nom: "Mairie de Saint-Paul", insee: "97415", adresse: "1 place", lon: null, lat: null, fiche: "", telephone: "0262 45 90 00", horaires: [{ de: "lundi", a: "vendredi", plages: [["07h30", "12h00"], ["13h00", "16h00"]] }] },
      bus: { gare: true, arrets: [], departs: [], alertes: [] },
    }),
    calendrier: c(cal, calAt),
  };
};

beforeEach(() => {
  vi.stubGlobal("fetch", async () => {
    throw new Error("pas de réseau");
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the turn of the year (31/12/2026 → 01/01/2027)", () => {
  it("says the town hall closed on the 01/01 between midnight and the calendar's next copy", async () => {
    const now = new Date("2026-12-31T20:05:00Z"); // 01/01, 00:05: the copy of 18:10 is refused (sameDay), the next is at 00:10
    const before = new Date("2026-12-31T14:10:00Z");
    const cal = await buildCalendrier(cacheAt(before), before);
    const c = copies(now, cal, before);
    const held: Record<string, unknown> = { meteo: null, air: null, mer: null, electricite: null, actualites: null, trafic: null, coupures: null, agenda: null, dechets: null, courant: null, volcan: null, commune: c.commune, calendrier: c.calendrier };
    const { copies: lues, leftOut } = await readCopies(new Cache(new MemoryStore(), () => now.getTime()), SAINT_PAUL, SAINT_PAUL, now, undefined, Promise.resolve(null), held as never);
    const r = resume(SAINT_PAUL, lues, now, leftOut);
    expect(r.mairie?.jour_ferie).toBe("Aujourd'hui est férié (Jour de l'an) : la mairie est sans doute fermée, à vérifier auprès d'elle.");
    expect(r.mairie?.etat).toBeUndefined();
    const html = aujourdhuiPage("https://rundata.re", SAINT_PAUL, r, null);
    expect(html).not.toContain("ouvre à 07:30");
  });

  it("never gives today's holiday as the next one (« dans 0 jour » on the 01/01)", async () => {
    const at = new Date("2026-12-31T20:10:00Z"); // the copy of the day, 00:10
    const cal = await buildCalendrier(cacheAt(at), at);
    const data = { value: cal, fetchedAt: at, stale: false } as never;
    const page = calendrierPage("https://rundata.re", data, T2);
    expect(page).toContain(`<p class="lead">Aujourd'hui est férié : <b>Jour de l&#39;an</b>.</p>`);
    expect(page).toContain(`<p class="lead">Prochain jour férié : <b>lundi de Pâques</b>, lundi 29 mars 2027 (dans 87 jours).</p>`);
    expect(JSON.stringify(calendrierLive(data, T2))).not.toContain("dans 0");
  });

  it("says « dans 1 jour » on the eve of a holiday", async () => {
    const b = body((await calendrier(cacheAt(T1), "Saint-Paul", T1)) as never);
    expect(b.resume).toContain("Prochain jour férié : Jour de l'an, vendredi 1er janvier 2027 (dans 1 jour).");
  });
});

describe("an agenda's days around the turn of the year", () => {
  const T3 = new Date("2027-01-04T06:00:00Z"); // 04/01/2027, 10:00 in La Réunion

  it("dates a day without its year in the coming year, or in the one just past", () => {
    expect(datesIn("samedi 2 janvier à 20h", T1)[0].debut).toBe("2027-01-02T20:00");
    // A page that still lists the 31/12 in January: 2026, never 31/12/2027.
    expect(datesIn("jeudi 31 décembre", T2)[0].debut).toBe("2026-12-31");
    expect(datesIn("Du 24 au 31 décembre", T3).map((x) => [x.debut, x.fin])).toEqual([["2026-12-24", "2026-12-31"]]);
    expect(datesIn("Du 26 décembre au 2 janvier", T3).map((x) => [x.debut, x.fin])).toEqual([["2026-12-26", "2027-01-02"]]);
    expect(dayOf(2, 1, "2026-12-31")).toBe("2027-01-02");
    expect(dayOf(31, 12, "2027-01-01")).toBe("2026-12-31");
    expect(dayOf(31, 12, "2027-01-04")).toBe("2026-12-31");
    expect(dayOf(15, 11, "2027-01-15")).toBe("2026-11-15");
  });

  it("asked a day without its year just past, gives that day, not next year's", () => {
    expect(periode("31/12", T2)).toMatchObject({ du: "2026-12-31", au: "2026-12-31" });
    expect(periode("2/01", T3)).toMatchObject({ du: "2027-01-02" });
    expect(periode("2/01", T1)).toMatchObject({ du: "2027-01-02" });
    expect(periode("20/12", T3)).toMatchObject({ du: "2027-12-20" });
  });

  it("keeps on the map's « Ce soir » the New Year's Eve party still going at 00:30, as the tool's ce_soir", () => {
    type Row = NonNullable<AgendaAnswer["evenements"]>[number];
    const r = { titre: "Réveillon", date: "2026-12-31T20:00", quand: "du jeudi 31/12/2026 à 20:00 au vendredi 01/01/2027 à 02:00", genres: ["soirée"], lien: "https://example.re/reveillon", commune: "Saint-Paul" } as unknown as Row;
    for (const now of [T1, T2]) {
      const html = eventsMap([r], [], GENRES, now, "");
      expect(html).not.toBe("");
      expect(html).not.toContain("Rien de trouvé ce soir");
    }
    // Over at 02:00.
    expect(eventsMap([r], [], GENRES, new Date("2026-12-31T22:30:00Z"), "")).toBe("");
  });
});
