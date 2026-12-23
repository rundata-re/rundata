import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { PLANIFIES } from "../src/providers/agenda.js";
import { agendaPage } from "../src/web/agenda.js";
import { buildAgenda } from "../src/web/data.js";
import { weekendPage } from "../src/web/evenements.js";

// A guided visit twice a day for the holidays, once on the 31st. Each of its sessions repeated the row's long
// « aussi …, et 8 autres », twice a card, and the 31st listed the days before it.
const NOW = new Date("2026-12-23T06:00:00Z");
const TITRE = "Visite guidée de la Maison Carrère";
const JOURS = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
const seances = JOURS.flatMap((d) => [
  { debut: `${d}T10:00`, fin: `${d}T10:45` },
  ...(d < "2026-12-31" ? [{ debut: `${d}T14:30`, fin: `${d}T15:15` }] : []),
]);
const visite = { id: "maison-carrere-visite", titre: TITRE, seances, lieu: "Maison Carrère, 14 Rue de Paris, 97400 Saint-Denis", commune: "Saint-Denis", categories: ["Visite"], lien: "https://azenda.re/visite/maison-carrere/", publie_par: "Azenda.re" };
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

async function cache() {
  const store = new MemoryStore();
  const kept = (v: unknown) => ({ value: v, fetchedAt: NOW.getTime() - 60_000 });
  await store.put(PLANIFIES, kept({ "agenda:azenda": kept([visite]) }));
  return new Cache(store, () => NOW.getTime());
}

/** The « aussi … » of each of the visit's rows, card by card: « 31 décembre » → [undefined] (one row, no « aussi »). */
function aussiParCarte(page: string): Map<string, (string | undefined)[]> {
  const out = new Map<string, (string | undefined)[]>();
  const days = page.slice(page.indexOf('<div id="jours">'));
  for (const card of days.split('<li class="card">').slice(1)) {
    const m = /<h3>[^<]*?(?:<span class="jm">)?(\d+) (\S+?)</.exec(card) ?? /<h3>(\S+)/.exec(card);
    if (!m) break;
    const jour = m.length > 2 && MOIS.includes(m[2]) ? `${m[1]} ${m[2]}` : m[1];
    if (out.has(jour)) break;
    const rows = card.split("<li data-g=").slice(1).filter((r) => r.includes(`>${TITRE}</a>`));
    out.set(jour, rows.map((r) => /· aussi ([^<]*?) · /.exec(r.replaceAll(" ", " "))?.[1]));
  }
  return out;
}

describe("the other dates of an event on the day pages", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("pas de réseau");
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("are said once a day, under the first session, and only those after that day", async () => {
    const c = await cache();
    const cartes = aussiParCarte(agendaPage("https://rundata.re", { value: await buildAgenda(c, NOW), fetchedAt: NOW }, NOW));
    expect(cartes.get("24 décembre")).toEqual([
      "vendredi 25/12 de 10:00 à 10:45, vendredi 25/12 de 14:30 à 15:15, samedi 26/12 de 10:00 à 10:45, samedi 26/12 de 14:30 à 15:15, et 9 autres",
      undefined,
    ]);
    expect(cartes.get("30 décembre")).toEqual(["jeudi 31/12 de 10:00 à 10:45", undefined]);
    // Its last day: nothing after it, and not the days before.
    expect(cartes.get("31 décembre")).toEqual([undefined]);
    for (const [jour, rows] of cartes) {
      if (!jour.includes("décembre")) continue;
      expect(rows.filter(Boolean).length, jour).toBeLessThanOrEqual(1);
      expect(rows.slice(1).every((x) => x === undefined), jour).toBe(true);
    }
  });

  it("are so on the weekend's page too, among the weekend's dates it lists", async () => {
    const c = await cache();
    const page = weekendPage("https://rundata.re", { value: await buildAgenda(c, NOW), fetchedAt: NOW }, NOW);
    const days = page.slice(page.indexOf('<div id="jours">')).split('<li class="card">').slice(1);
    const aussi = (jour: RegExp) => days.find((d) => jour.test(d))!.split("<li data-g=").slice(1).filter((r) => r.includes(`>${TITRE}</a>`)).map((r) => /· aussi ([^<]*?) · /.exec(r.replaceAll("\u00a0", " "))?.[1]);
    expect(aussi(/<h3>Samedi/)).toEqual(["dimanche 27/12 de 10:00 à 10:45, dimanche 27/12 de 14:30 à 15:15", undefined]);
    expect(aussi(/<h3>Dimanche/)).toEqual([undefined, undefined]);
  });
});
