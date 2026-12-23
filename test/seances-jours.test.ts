import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { PLANIFIES } from "../src/providers/agenda.js";
import { agenda } from "../src/tools/agenda.js";
import { agendaPage } from "../src/web/agenda.js";
import { buildAgenda } from "../src/web/data.js";

// A guided visit given twice a day for the holidays, then once on the 31st: 17 dates, more than a row lists
// (« aussi …, et 8 autres »). The page put it on its first five dates only, and had no 31st at all, where the tool,
// asked that day, gave it.
const NOW = new Date("2026-12-23T06:00:00Z");
const TITRE = "Visite guidée de la Maison Carrère";
const JOURS = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
const seances = JOURS.flatMap((d) => [
  { debut: `${d}T10:00`, fin: `${d}T10:45` },
  ...(d < "2026-12-31" ? [{ debut: `${d}T14:30`, fin: `${d}T15:15` }] : []),
]);
const visite = { id: "maison-carrere-visite", titre: TITRE, seances, lieu: "Maison Carrère, 14 Rue de Paris, 97400 Saint-Denis", commune: "Saint-Denis", categories: ["Visite"], lien: "https://azenda.re/visite/maison-carrere/", publie_par: "Azenda.re" };
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

async function cache() {
  const store = new MemoryStore();
  const kept = (v: unknown) => ({ value: v, fetchedAt: NOW.getTime() - 60_000 });
  await store.put(PLANIFIES, kept({ "agenda:azenda": kept([visite]) }));
  return new Cache(store, () => NOW.getTime());
}

/** The page's day cards: « 2026-12-31 » → how many times the visit is in it. */
function joursDeLaPage(page: string): Map<string, number> {
  const out = new Map<string, number>();
  const days = page.slice(page.indexOf('<div id="jours">'));
  for (const card of days.split('<li class="card">').slice(1)) {
    const m = /<h3>\S+ <span class="jm">(\d+) (\S+)<\/span>/.exec(card);
    if (!m) break;
    const mois = MOIS.indexOf(m[2]) + 1;
    const jour = `${mois === 12 ? 2026 : 2027}-${String(mois).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    // The weather of the same days comes after, in cards of its own.
    if (out.has(jour)) break;
    out.set(jour, card.split(`>${TITRE}</a>`).length - 1);
  }
  return out;
}

describe("an event of more than five dates, on each of its days", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("pas de réseau");
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is on /evenements every day the tool gives it, the 31st included, with its sessions of that day", async () => {
    const c = await cache();
    const page = agendaPage("https://rundata.re", { value: await buildAgenda(c, NOW), fetchedAt: NOW }, NOW);
    const jours = joursDeLaPage(page);
    for (const d of JOURS) {
      const outil = body(await agenda(c, undefined, d, undefined, NOW));
      const fois = (outil.evenements ?? []).filter((e: { titre: string }) => e.titre === TITRE).length;
      expect(fois, `outil, ${d}`).toBe(1);
      // Twice that day on the page, as the source gives it: 10:00 and 14:30, the 31st at 10:00 only.
      expect(jours.get(d), `page, ${d}`).toBe(d < "2026-12-31" ? 2 : 1);
    }
  });

  it("keeps the row's short list of dates, and leaves the whole list out of the tool's answer", async () => {
    const c = await cache();
    const outil = body(await agenda(c, undefined, "a_venir", undefined, NOW));
    const e = outil.evenements.find((x: { titre: string }) => x.titre === TITRE);
    expect(e.autres_dates).toHaveLength(5);
    expect(e.autres_dates.at(-1)).toBe("et 12 autres");
    expect(e.toutes_dates).toBeUndefined();
    // The tool's days count it on each of them, the 31st too.
    const j31 = outil.par_jour.jours.find((j: { jour: string }) => j.jour.includes("31/12"));
    expect(j31.nombre).toBe(1);
    const page = agendaPage("https://rundata.re", { value: await buildAgenda(c, NOW), fetchedAt: NOW }, NOW);
    // The day pages say, under its first session of a day, the dates after that day: 15 after the 23rd.
    expect(page).toContain("et 11 autres");
  });
});
