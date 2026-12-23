import { describe, expect, it } from "vitest";
import type { Cached } from "../src/cache.js";
import type { AgendaAnswer, CyclonesAnswer, HomeData, TraficAnswer } from "../src/web/data.js";
import { agendaPage } from "../src/web/agenda.js";
import { carburantsPage } from "../src/web/carburants.js";
import { cyclonesLive, cyclonesPage } from "../src/web/cyclones.js";
import { busPage } from "../src/web/domains.js";
import { homePage } from "../src/web/home.js";
import { seaPage } from "../src/web/mer-page.js";
import { meteoPage } from "../src/web/meteo-page.js";
import { sentiersPage } from "../src/web/sentiers.js";
import { traficPage } from "../src/web/trafic.js";
import { volcanPage } from "../src/web/volcan.js";

// What the most read pages promise a reader when their source is silent, their copy old or their list empty:
// the hour of the copy, who said it with the link, and never an absence the site did not read.

const O = "https://rundata.re";
const NOW = new Date("2026-12-23T08:00:00Z"); // 12:00 in La Réunion
const YESTERDAY = new Date("2026-12-22T05:30:00Z"); // 09:30 in La Réunion
const copy = <T>(value: T, fetchedAt = NOW, stale = false): Cached<T> => ({ value, fetchedAt, stale }) as Cached<T>;
const main = (h: string) => h.slice(h.indexOf("<main"), h.indexOf("</main>"));
const text = (h: string) => main(h).replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

describe("a page whose source has not answered yet", () => {
  const pages: [string, string, string, RegExp][] = [
        ["/meteo", meteoPage(O, null, NOW), "Les mesures se chargent", /\d+(,\d)? ?°C|pas de mesure/],
    ["/mer", seaPage(O, null, NOW), "Les mesures satellite se chargent", /eau à \d+/],
    ["/evenements", agendaPage(O, null, NOW), "L'agenda se charge", /Aucun événement|aucun événement trouvé/],
    ["/bus", busPage(O, null, NOW), "Les horaires se chargent", /Pas de départ|Aucun départ/],
    ["/sentiers", sentiersPage(O, null, NOW), "L'état des sentiers se charge", /\d+ sentiers? fermés?|tous ouverts/],
    ["/volcan", volcanPage(O, null, NOW), "Les données du volcan se chargent", /Aucun séisme|\d+ séismes?/],
    ["/cyclones", cyclonesPage(O, null, NOW), "Le suivi des cyclones se charge", /aucun système actif|Pas de système/i],
  ];

  it.each(pages)("%s says it is loading, and asks to reload", (_path, page, loading) => {
    expect(text(page)).toContain(`${loading} : rechargez la page dans quelques secondes.`);
  });

  it.each(pages)("%s invents no measure and no absence", (_path, page, _loading, invented) => {
    expect(text(page)).not.toMatch(invented);
  });

  it("/ says each tile is loading, with no figure in its place", () => {
    const t = text(homePage(O, null, NOW));
    expect(t).toMatch(/Météo → Se met à jour : rechargez la page dans quelques secondes\./);
    expect(t).toMatch(/Volcan → Se met à jour : rechargez la page dans quelques secondes\./);
    expect(t).not.toMatch(/\d+(,\d)? ?°C|Aucun séisme|aucun système actif/);
  });

  it("/trafic says the late buses are loading, not that none is late", () => {
    const t = text(traficPage(O, null, NOW));
    expect(t).not.toMatch(/Pas de départ suivi|Aucun des \d+ départs/);
    expect(t).toContain("rechargez la page dans quelques secondes.");
  });

  it("/carburants, without prices, says they are unavailable and links the prefecture", () => {
    const page = main(carburantsPage(O, null, NOW));
    expect(page).toContain("Les prix des carburants ne sont pas disponibles pour le moment : voir la préfecture (");
    expect(page).toContain(`<a href="https://www.reunion.gouv.fr/Actualites/Communiques-de-presse" rel="noopener"`);
    expect(text(carburantsPage(O, null, NOW))).not.toMatch(/\d,\d{2} ?€ ?(\/ ?l|le litre)/i);
  });
});

describe("/trafic, the late buses", () => {
  const trafic = (bus: unknown) => traficPage(O, copy({ bus, routes_forestieres: null, sources: [] } as unknown as TraficAnswer), NOW);

  it("with departures followed and none late, says how many were followed", () => {
    const t = text(trafic({ retards: [], suivis: 7, temps_reel: [{ reseau: "Car Jaune", heure: "23/12 11:58" }], alertes: [] }));
    expect(t).toMatch(/Aucun des 7 départs suivis en direct n'a plus de \d+ min de retard\./);
    expect(t).toContain("Flux en direct : Car Jaune le 23/12 à 11:58.");
    expect(t).not.toContain("Pas de départ suivi en direct");
  });

  it("with no departure followed, says so, never « aucun retard »", () => {
    const t = text(trafic({ retards: [], suivis: 0, temps_reel: [], alertes: [] }));
    expect(t).toContain("Pas de départ suivi en direct en ce moment.");
    expect(t).not.toMatch(/Aucun des \d+ départs/);
  });

  it("with the live feed silent, says it does not answer", () => {
    expect(text(trafic(null))).toContain("Le flux en direct des bus ne répond pas pour le moment.");
  });
});

describe("/evenements, a status said by the news", () => {
  const row = {
    titre: "Concert de maloya au Kerveguen",
    quand: "samedi 26/12 de 19:30 à 22:00",
    date: "2026-12-26T19:30",
    lieu: "Kerveguen",
    commune: "Saint-Pierre",
    genres: ["concert"],
    publie_par: "Mairie de Saint-Pierre",
    lien: "https://www.saintpierre.re/agenda/concert",
  };
  const agenda = (r: object) =>
    agendaPage(O, copy({ resume: "", nombre: 1, evenements: [r], couverture: "", a_savoir: "", sources: [], ce_week_end: [] } as unknown as AgendaAnswer), NOW);

  it("says who said it was cancelled, with the link, to check", () => {
    const page = agenda({ ...row, statut: "ANNULÉ", statut_d_apres: { media: "Imaz Press", lien: "https://www.ipreunion.com/y" } });
    expect(page).toContain(`<small class="said">annulé d'après <a href="https://www.ipreunion.com/y" rel="noopener"`);
    expect(page).toContain(">Imaz Press</a></small>");
  });

  it("says a postponement's new day and the news that told it", () => {
    const page = agenda({ ...row, statut: "REPORTÉ", reporte_au: "samedi 09/01", statut_d_apres: { media: "Clicanoo", lien: "https://www.clicanoo.re/x" } });
    expect(page).toContain(`<small class="said">reporté au samedi 09/01 d'après <a href="https://www.clicanoo.re/x" rel="noopener"`);
  });

  it("said by its organiser alone, shows the badge and names no news", () => {
    const page = agenda({ ...row, statut: "ANNULÉ" });
    expect(page).toContain(`<span class="badge">ANNULÉ</span>`);
    expect(page).not.toContain("d'après <a");
  });
});

describe("the cyclones tile of the home page", () => {
  const cyclones = (v: Partial<CyclonesAnswer>) => cyclonesLive(copy({ systemes_actifs: [], ...v } as CyclonesAnswer));

  it("a system followed by the CMRS, not yet active, says the CMRS said it", () => {
    const live = cyclones({ suivi_cmrs: [{ systeme: "Zone perturbée n° 3" }] } as never);
    expect(live).toEqual({ valeur: "1 système suivi", detail: "Zone perturbée n° 3, d'après le CMRS" });
  });

  it("no season read: no tile, never « aucun système actif »", () => {
    expect(cyclones({})).toBeUndefined();
  });

  it("a season read with nothing active says it, with the season's name", () => {
    const live = cyclones({ saison_en_cours: { nom: "2026-2027", systemes: [] } } as never);
    expect(live).toEqual({ valeur: "aucun système actif", detail: "saison 2026-2027" });
  });
});

describe("/meteo, a station without temperature", () => {
  const station = (over: object) => ({ nom: "Piton Sainte-Rose", source: "meteofrance", lon: 55.8, lat: -21.1, altitude_m: 400, time: "2026-12-23T07:54:00Z", stale: false, ...over });
  const item = (s: object, fetchedAt = NOW) => {
    const page = meteoPage(O, copy({ stations: [s], toutes: [s], sources: [], indisponibles: [], mer: [] } as unknown as HomeData, fetchedAt), NOW);
    const at = page.indexOf('<li class="st tgt" id="');
    return page.slice(at, page.indexOf("</li>", at));
  };

  it("shows a dash in the list, never a temperature", () => {
    const li = item(station({ temperature: null, vent: 12 }));
    expect(li).toContain(`<span class="t na">—</span>`);
    expect(li).not.toMatch(/\d ?°/);
  });

  it("an old measure says its day, not only its hour", () => {
    const li = item(station({ temperature: 24.2, time: YESTERDAY.toISOString() }), YESTERDAY);
    expect(li).toContain("22/12");
    expect(li).toContain("09:30");
  });
});

describe("an old copy says its hour", () => {
  it("/cyclones, read yesterday, says when, not « en ce moment »", () => {
    const page = cyclonesPage(O, copy({ resume: "Aucun système tropical actif d'après le CMRS.", systemes_actifs: [], a_savoir: "Le CMRS publie ses avis.", sources: [] } as unknown as CyclonesAnswer, YESTERDAY, true), NOW);
    expect(text(page)).toContain("Mis à jour le 22/12 à 09:30.");
  });
});
