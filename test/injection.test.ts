import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as transit from "../src/providers/transit.js";
import { findStops, stopPageDepartures } from "../src/tools/transports.js";
import { searchPage, stopPage } from "../src/web/arret.js";
import { terrainPage } from "../src/web/terrain.js";
import { accueilCarte } from "../src/web/accueil-carte.js";
import { productionChart } from "../src/web/electricite-carte.js";
import { legende } from "../src/web/carte-legende.js";
import { communeNames } from "../src/web/carte-communes.js";
import { antennesPage } from "../src/web/antennes.js";
import { tripGonePage, tripPage } from "../src/web/trajet.js";
import { linePage } from "../src/web/ligne-page.js";
import { traficPage } from "../src/web/trafic.js";
import { answer, itinerairePage, journeyForm } from "../src/web/itineraire.js";
import { carburantsPage } from "../src/web/carburants.js";
import { aller } from "../src/web/aller.js";
import type { TraficAnswer } from "../src/web/data.js";
import { Cache, type Cached, MemoryStore } from "../src/cache.js";
import { type ActualitesAnswer, type AgendaAnswer, buildSecheresse, type ElectriciteAnswer, type RandonneesAnswer, type SentiersAnswer, type TraceAnswer } from "../src/web/data.js";
import { agendaPage } from "../src/web/agenda.js";
import { actualitesPage, bornesPage, busPage, coupuresPage, courantItem, daePage, eauPage, electriciteCommune, electricitePage, noticeCard, randonneesPage, secheressePage, tracePage, velosPage } from "../src/web/domains.js";
import { concertsPage, weekendPage } from "../src/web/evenements.js";
import { pointsSvg } from "../src/web/evenements-carte.js";
import { type Fiche, fichePage, fichePassee } from "../src/web/fiche-evenement.js";
import { copies, layout, lienAdresse, meteoLive, stationItem, stationsList, vigilanceLive } from "../src/web/pages.js";
import { vigilancePage } from "../src/web/vigilance-page.js";
import * as mf from "../src/providers/vigilance.js";
import { coupuresCommunePage } from "../src/web/coupures.js";
import { pageOf, PAGES } from "../src/web/places.js";
import { cyclonesLive, cyclonesPage } from "../src/web/cyclones.js";
import { alertePage } from "../src/web/alerte-cyclone.js";
import * as pref from "../src/providers/prefecture.js";
import type { Info } from "../src/providers/actualites.js";
import { airLive, airPage } from "../src/web/air.js";
import { cruesLive, cruesPage } from "../src/web/crues.js";
import { seaPage } from "../src/web/mer-page.js";
import { merHistoriquePage } from "../src/web/mer-historique.js";
import { pageUv, type Simulation } from "../src/web/uv-moufia.js";
import { placePage } from "../src/web/lieu-page.js";
import type { Evenement } from "../src/providers/agenda.js";
import type { Communique } from "../src/providers/tco-communiques.js";
import { resume, type Resume } from "../src/tools/resume.js";
import { annuaireSection, associationsPage } from "../src/web/associations.js";
import { gererPage } from "../src/web/propositions.js";
import type { Ligne } from "../src/propositions.js";
import type { VolcanAnswer } from "../src/web/data.js";
import { volcanPage } from "../src/web/volcan.js";
import { aujourdhuiPage } from "../src/web/aujourdhui.js";
import { collectePage } from "../src/web/collecte.js";
import { decheteriesPage } from "../src/web/decheteries.js";
import { sansReponsePage } from "../src/web/sans-reponse.js";
import { marchesPage } from "../src/web/marches-publics.js";
import { chiffresPage } from "../src/web/chiffres.js";
import { chiffres, inventaire } from "../src/chiffres.js";
import { toutesLesSources } from "../src/server.js";
import { avisForm } from "../src/web/avis.js";
import { avisPage } from "../src/web/avis-envoi.js";
import { SITES as DECHETERIES } from "../src/vie/decheteries.js";
import { lienNom } from "../src/web/domains.js";
import { meteoPage } from "../src/web/meteo-page.js";
import { STATIONS, stationPage } from "../src/web/station.js";
import { historiquePage } from "../src/web/historique.js";
import { secteurPage } from "../src/web/randonnees.js";
import { sentiersPage } from "../src/web/sentiers.js";
import { SECTEURS } from "../src/traces/secteurs.js";
import { sportPage } from "../src/web/sport.js";
import { communePage } from "../src/web/commune.js";
import { ecolesPage } from "../src/web/ecoles.js";
import { enfantsCommunePage, enfantsPage } from "../src/web/enfants.js";
import type { Cyclone } from "../src/providers/prefecture.js";
import { type EmploiAnswer, emploiPage } from "../src/web/emploi.js";
import type { EnfantsAnswer, SportAnswer } from "../src/web/data.js";
import { bases, cles } from "./contexte.js";
import { calendrierPage } from "../src/web/calendrier.js";
import { feuxPage } from "../src/web/feux.js";
import { demos, homePage } from "../src/web/home.js";
const donnerTransit = (d?: transit.TransitDb) => bases({ transit: d });

/**
 * The pages that show a text read elsewhere (an event's title, a headline, a stop's name), rendered with that text set
 * to a trap: none of it may come out as a tag or leave its attribute. They escape it by hand today (map.ts `esc`); the
 * pages moved to `html\`…\`` (web/html.ts) keep this test, and each page moved adds its case here.
 */
const PIEGE = `Fête <script>alert(1)</script><img src=x onerror=alert(2)> "du" l'île & co`;
/** The trap as it shows once escaped, between tags or in an attribute. */
const ECHAPPE = "Fête &lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(2)&gt; &quot;du&quot; l&#39;île &amp; co";

/** `v` with the texts under the keys `cles` replaced by the trap, at every depth. */
function piege<T>(v: T, cles: Set<string>, valeur = PIEGE): T {
  if (Array.isArray(v)) return v.map((x) => piege(x, cles, valeur)) as T;
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cles.has(k) && typeof x === "string" ? valeur : piege(x, cles, valeur)])) as T;
  return v;
}

/**
 * The page's structured data (`<script type="application/ld+json">`) carries the text as JSON: there, a `<` is written
 * `\u003c`, so the text can never close the block, and it must read back as the very text. The rest of the page is HTML.
 */
function horsJsonLd(page: string): string {
  return page.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (_, json: string) => {
    expect(json).not.toMatch(/<|<!--/);
    expect(JSON.stringify(JSON.parse(json))).not.toBe("");
    return "";
  });
}

function sansInjection(complete: string): void {
  const page = horsJsonLd(complete);
  expect(page).not.toContain("<script>alert(1)");
  expect(page).not.toContain("<img src=x");
  expect(page).not.toMatch(/onerror=alert\(2\)>/);
  expect(page).not.toContain(`"du"`);
  // The text is shown, escaped: the page did read it.
  expect(page).toContain(ECHAPPE);
}

const copie = <T>(nom: string): T => JSON.parse(readFileSync(new URL(`./fixtures/pages/copie-${nom}.json`, import.meta.url), "utf8")) as T;
const O = "https://rundata.re";

describe("a text read elsewhere, trapped, never comes out as a tag", () => {
  it("in the events' titles, venues, prices and publishers (/evenements, the weekend)", () => {
    // The agenda's copy of 24/10/2026, as test/agenda.test.ts builds it from its agendas.
    const now = new Date("2026-10-24T04:00:00Z");
    const value = piege(copie<AgendaAnswer>("agenda"), new Set(["titre", "lieu", "prix", "publie_par", "description"]));
    sansInjection(agendaPage(O, { value, fetchedAt: now, stale: false }, now));
    sansInjection(weekendPage(O, { value, fetchedAt: now, stale: false }, now));
  });

  it("on the concerts' page, tonight's and day by day, and on the map's points of the venues", () => {
    const now = new Date("2026-10-24T04:00:00Z");
    const value = piege(copie<AgendaAnswer>("agenda"), new Set(["titre", "lieu", "prix", "publie_par", "description", "couverture"]));
    sansInjection(concertsPage(O, { value, fetchedAt: now, stale: false }, now));
    const point = { lon: 55.45, lat: -20.9, lieu: PIEGE, titre: PIEGE, nombre: 1, lien: "https://exemple.re/a", source: PIEGE };
    const svg = pointsSvg([point as never], "#jours");
    expect(svg).not.toContain("<script>alert(1)");
    expect(svg).not.toContain("<img src=x");
    expect(svg).toContain(ECHAPPE);
  });

  it("in the events' links, never one that runs a script (/evenements)", () => {
    // An agenda's link is put in an href: escaped, « javascript:… » would still run on a tap. The page writes « # » instead.
    const now = new Date("2026-10-24T04:00:00Z");
    const value = piege(copie<AgendaAnswer>("agenda"), new Set(["lien", "billetterie"]), " JavaScript:alert(3)");
    // Nor in the structured data, whose `url` search engines follow: the event is given there without it.
    const page = agendaPage(O, { value, fetchedAt: now, stale: false }, now);
    expect(page).not.toMatch(/javascript:/i);
    expect(horsJsonLd(page)).toContain('href="#"');
    expect(page).toContain('"@type":"Event"');
  });

  it("on an event's page, to come and over: its title, day, place, price, text, source and who publishes it", () => {
    const now = new Date("2026-10-24T04:00:00Z");
    const cles = new Set(["titre", "quand", "lieu", "prix", "publie_par", "description", "source", "annonce", "reporte_au", "media"]);
    const value = piege(copie<AgendaAnswer>("agenda"), cles);
    const r = { ...value.evenements[0], statut: "REPORTÉ", reporte_au: PIEGE, statut_d_apres: { media: PIEGE, lien: "https://exemple.re/a" }, autres_dates: [PIEGE] } as typeof value.evenements[number];
    sansInjection(fichePage(O, r, { value, fetchedAt: now, stale: false }, undefined));
    const passe = { titre: PIEGE, date: "2026-10-01T10:00", lieu: PIEGE, commune: "Saint-Paul", publie_par: PIEGE, lien: "https://exemple.re/b", fiche: "abcdabcd" } as unknown as Fiche;
    sansInjection(fichePassee(O, passe));
  });

  it("in the water cuts' notices (/coupures-eau) and the power cuts' (a commune's tile)", () => {
    const now = new Date("2026-10-24T04:00:00Z");
    const avis = { titre: PIEGE, communes: ["Saint-Paul"], distributeur: PIEGE, publie_le: PIEGE, lien: "https://exemple.re/a", texte: PIEGE, precision: PIEGE, coupure: { de: "24/10 08:00", a: "24/10 12:00", etat: PIEGE }, secteurs: [PIEGE], secteurs_complets: true };
    const value = { resume: "", avis: [avis, { ...avis, forme: "image" }, { ...avis, secteurs_complets: false, lieu: PIEGE }], couverture: "", a_savoir: "", sources: [], communes_suivies: ["Saint-Paul"], avis_lus_le: "2026-10-24T03:50:00Z" };
    sansInjection(coupuresPage(O, { value: value as never, fetchedAt: now, stale: false }, now));
    for (const pdf of [undefined, true]) {
      const li = courantItem({ texte: `${PIEGE} dans l'avis`, lien: "https://exemple.re/b", nature: "programmée", pdf } as never);
      expect(li).not.toContain("<script>alert(1)");
      expect(li).toContain(ECHAPPE);
    }
  });

  it("on a commune's water page: its last notices, the networks of its tap water, its drought and the works' orders", () => {
    const now = new Date("2026-10-24T04:00:00Z");
    const at = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as Cached<T>;
    const p = PAGES.find((x) => x.commune && x.nom === "Sainte-Suzanne")!;
    const coupures = {
      resume: "", avis: [], couverture: PIEGE, a_savoir: "", sources: [], communes_suivies: [],
      derniers_avis: { "Sainte-Suzanne": [{ publie: "2026-10-20T05:00:00Z", titre: PIEGE, distributeur: PIEGE, lien: "https://exemple.re/a" }] },
      arretes_sainte_suzanne: { note: "", arretes: [{ arrete: PIEGE, lieu: PIEGE, du: PIEGE, au: PIEGE, etat: "en cours", lien: "https://exemple.re/b" }], lu_le: PIEGE, lien: "https://exemple.re/c" },
    };
    const secheresse = { resume: "", communes: [{ commune: "Sainte-Suzanne", eau_du_robinet: PIEGE }], arrete: { numero: PIEGE, signe_le: PIEGE, publie: "", lien: "https://exemple.re/d", remplace: "" }, echelle: "", a_savoir: "", sources: [], interdits: [] };
    const eau = { communes: [{ commune: "Sainte-Suzanne", reseaux_detail: [{ reseau: PIEGE, quartiers: [PIEGE], derniere_analyse: "2026-10-01", conclusion: PIEGE }], non_conformes_6_mois: 0, analyses_6_mois: 1, a_surveiller: [], prelevements: [] }], a_savoir: "", sources: [] };
    const page = coupuresCommunePage(O, p, { coupures: at(coupures as never), secheresse: at(secheresse as never), eau: at(eau as never) }, now);
    sansInjection(page);
    // Each place where a text read elsewhere is shown.
    expect(page).toContain(`<a href="https://exemple.re/a" rel="noopener">${ECHAPPE}</a>`);
    expect(page).toContain(`Réseau ${ECHAPPE}`);
    expect(page).toContain(`Arrêté ${ECHAPPE}`);
  });

  it("in the drought's levels, order and uses (/secheresse)", async () => {
    // VigiEau's zones of 24/10/2026, as test/secheresse.test.ts reads them, then every text read elsewhere set to the trap.
    const vigieau = readFileSync(new URL("./fixtures/vigieau/zones_974.json", import.meta.url), "utf8");
    vi.stubGlobal("fetch", async () => new Response(vigieau, { headers: { "content-type": "application/json" } }));
    const d = await buildSecheresse(new Cache(new MemoryStore()));
    vi.unstubAllGlobals();
    const value = {
      ...d, resume: PIEGE, vigieau: PIEGE, a_savoir: PIEGE,
      arrete_plus_recent: { texte: PIEGE, lien: "https://exemple.re/p.pdf" },
      arrete: { numero: PIEGE, signe_le: PIEGE, en_vigueur_depuis: PIEGE, publie: "", lien: "https://exemple.re/a.pdf", remplace: "" },
      communes: d.communes.map((c, i) => ({ ...c, commune: i ? c.commune : PIEGE, nappes: i === 1 ? PIEGE : c.nappes, vigieau_differe: [{ ressource: "eau du robinet", arrete: "crise", vigieau: PIEGE }] })),
      interdits: d.interdits.map((x) => ({ ...x, communes: [...x.communes, PIEGE], restrictions: [...x.restrictions, { usage: PIEGE, restriction: PIEGE }] })),
    };
    const page = secheressePage(O, { value, fetchedAt: new Date(), stale: false });
    sansInjection(page);
    // Each place where a text read elsewhere is shown.
    expect(page).toContain(`<b>${ECHAPPE}</b> <a href="https://exemple.re/p.pdf">`);
    expect(page).toContain(`arrêté préfectoral ${ECHAPPE} du ${ECHAPPE}</a>, en vigueur depuis le ${ECHAPPE}.`);
    expect(page).toContain(`<p class="note" style="color:var(--on-night-muted)">${ECHAPPE}</p>`);
    expect(page).toMatch(new RegExp(`<th scope="row" class="tgt" id="[^"]*">${ECHAPPE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</th>`));
    expect(page).toContain(`<span class="lvl" style="--c:#868e96">${ECHAPPE}</span>`);
    expect(page).toContain(`VigiEau\u00a0: ${ECHAPPE}</small>`);
    expect(page).toContain(`<th scope="row">${ECHAPPE}</th>`);
    expect(page).toContain(`>${ECHAPPE}</td>`);
    expect(page).toContain(`, ${ECHAPPE}</small></th>`);
    expect(page).toContain(`<p class="note">${ECHAPPE}</p>`);
    expect(secheressePage(O, { value: { ...value, communes: [], interdits: [] }, fetchedAt: new Date(), stale: false })).toContain(`<p class="lead">${ECHAPPE}</p>`);
  });

  it("in the headlines (/actualites)", () => {
    // The news' copy of 24/10/2026, as test/actualites.test.ts builds it from the media's feeds.
    const now = new Date("2026-10-24T08:05:00Z");
    const value = piege(copie<ActualitesAnswer>("actualites"), new Set(["titre"]));
    sansInjection(actualitesPage(O, { value, fetchedAt: now, stale: false }, now));
  });

  it("in the news' summaries, media, live blog and coverage (/actualites)", () => {
    const now = new Date("2026-10-24T08:05:00Z");
    const value = piege(copie<ActualitesAnswer>("actualites"), new Set(["resume", "media", "couverture", "a_savoir"]));
    const page = actualitesPage(O, { value, fetchedAt: now, stale: false }, now);
    sansInjection(page);
    // The live blog's medium in its heading, and the one that says it follows the day.
    expect(page).toContain(`Le direct de ${ECHAPPE}</h2>`);
    expect(page).toContain(`<b>${ECHAPPE} suit la journée en direct</b>`);
  });

  describe("in Météo-France's texts (/vigilance) and the vigilance's banner on every page", () => {
    const now = new Date("2026-02-10T06:00:00Z");
    const periode = (couleur: number) => ({ couleur, debut: "2026-02-10T04:00:00Z", fin: "2026-02-10T16:00:00Z" });
    // An orange heavy rain in the north and a yellow on its coast, as a bulletin of Météo-France gives them.
    const zones = Object.fromEntries(Object.keys(mf.ZONES).filter((z) => z !== mf.ISLAND).map((z) => [z, { 12: [periode(1)], 1: [periode(1)] }]));
    zones["VIGI974-11"] = { 12: [periode(3)], 1: [periode(2)] };
    const bulletin = (suivi: { titre: string; texte: string; zone?: string }[]) =>
      ({ value: { emise: "2026-02-10T05:00:00Z", zones, suivi }, fetchedAt: new Date("2026-02-10T05:55:00Z"), stale: false }) as unknown as Parameters<typeof vigilancePage>[1];

    it("in the follow-up's texts and zones", () => {
      sansInjection(vigilancePage(O, bulletin([{ titre: "Fortes pluies/Orages", texte: PIEGE, zone: PIEGE }]), now));
    });

    it("in the follow-up's titles, which may break after their « / »", () => {
      const page = vigilancePage(O, bulletin([{ titre: PIEGE, texte: "Pluies soutenues." }]), now);
      expect(page).not.toContain("<script>alert(1)");
      expect(page).not.toContain("<img src=x");
      expect(page).toContain("Fête &lt;script&gt;alert(1)&lt;/<wbr>script&gt;&lt;img src=x onerror=alert(2)&gt; &quot;du&quot;");
    });

    it("in the banner's sentence, its short line for a phone and when it was read, on the home page and on /vigilance", () => {
      // A phenomenon the banner has no short name for goes in the short line as Météo-France names it.
      const alerte = { couleur: 3, texte: PIEGE, lue: PIEGE, court: { couleur: "orange", phenomenes: ["Fortes pluies / orages", PIEGE], zones: ["VIGI974-11"] } };
      for (const path of ["/", "/vigilance"]) {
        const page = layout(O, { title: "t", description: "d", path, jsonld: [], alerte } as unknown as Parameters<typeof layout>[1], "", "");
        sansInjection(page);
        expect(page).toContain(`⚠ ${ECHAPPE} · ${ECHAPPE}</span>`);
      }
    });
  });

  describe("in the names of the stops and the directions of the buses (/bus/arret)", () => {
    const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/rows.json", import.meta.url), "utf8")) as Record<
      string,
      { passes?: { id: number }[]; patterns?: { id: number }[]; pattern_stops?: { id: number }[] }
    >;
    const fake: transit.TransitDb = {
      all: async <T>(sql: string, keys: unknown) =>
        (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) =>
          (/FROM passes/.test(sql) ? rows[feed]?.passes : /FROM pattern_stops/.test(sql) ? rows[feed]?.pattern_stops : rows[feed]?.patterns)
            ?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? [],
        ) as T[],
    };
    beforeEach(() => donnerTransit(fake));
    afterEach(() => donnerTransit(undefined));
    // Friday 23/10/2026, 7h30, at Saint-Pierre's bus station, as test/arret.test.ts.
    const now = new Date("2026-10-23T03:30:00Z");

    it("on a stop's page", async () => {
      const p = transit.pageOfStop(findStops("gare routière Saint-Pierre").groups.find((g) => g.reseau === "carjaune")!.ids[0])!;
      const d = await stopPageDepartures(p.groups, now);
      expect(d.departs.length).toBeGreaterThan(0);
      sansInjection(stopPage(O, piege(p, new Set(["nom", "commune"])), piege(d, new Set(["headsign", "arret", "nom", "ligne"])), now));
    });

    it("on the search for a stop, whose words are the visitor's", () => {
      const found = findStops("gare routière Saint-Pierre").groups.map((g) => transit.pageOfStop(g.ids[0])!).filter(Boolean);
      sansInjection(searchPage(O, PIEGE, found.map((p) => piege(p, new Set(["nom", "commune"])))));
      sansInjection(searchPage(O, PIEGE, []));
    });
  });
});

/** The /volcan copy the volcano's tests read. */
const volcanCopie = () => JSON.parse(readFileSync(new URL("./fixtures/pages/volcan_seismes.json", import.meta.url), "utf8")) as VolcanAnswer;

describe("on /volcan, a text read elsewhere, trapped, never comes out as a tag", () => {
  it("in the OVPF's posts, the words of the release on the Enclos and the state read, quiet or in an alert", () => {
    const now = new Date("2026-10-24T11:10:00Z");
    const copy = volcanCopie();
    // A post whose first image was read: its text goes through the same trap.
    copy.publications_ovpf![0] = { ...copy.publications_ovpf![0], texte_lu_dans_l_image: "Communiqué lu\n\nSecond paragraphe" };
    const value = piege(copy, new Set(["texte", "mots", "resume", "titre", "texte_lu_dans_l_image"]));
    sansInjection(volcanPage(O, { value, fetchedAt: now, stale: false }, now));
    const alerte = { ...value, etat: { ...value.etat!, niveau_orsec: "Alerte 1" } } as VolcanAnswer;
    // During an alert, the media's headlines about the volcano too.
    const info = { titre: "Piton de la Fournaise", resume: "volcan", media: "Un média", quand: "24/10 14:00", publie: "2026-10-24T10:00:00Z", lien: "https://www.clicanoo.re/a" };
    const news = piege({ en_direct: [info], infos: [] }, new Set(["titre", "media", "quand"]));
    sansInjection(volcanPage(O, { value: alerte, fetchedAt: now, stale: false }, now, undefined, news as unknown as ActualitesAnswer));
  });
});

describe("a text typed or read for the clubs' space, trapped, never comes out as a tag", () => {
  const ligne = (over: Partial<Ligne> = {}) => ({
    id: 3, t: Date.parse("2026-10-25T08:00:00Z") / 1000, etat: "publie", titre: PIEGE, date: "2026-11-27", debut: "20:00", fin: null, repete: "semaine",
    jusqu_au: "2026-12-20", commune: "Saint-Paul", lieu: PIEGE, organisateur: PIEGE, description: PIEGE, prix: PIEGE, lien: null, email: "x@example.org",
    contact_public: PIEGE, derniere_date: "2026-12-20", motif: PIEGE, reporte_au: null, correction: null, ...over,
  }) as Ligne;

  it("on a proposed event's own page: its title, place, organiser, public contact and the reason given", () => {
    const now = new Date("2026-11-07T10:00:00Z");
    sansInjection(gererPage(O, ligne(), "/associations/proposition/x", { kind: "page" }, now));
    sansInjection(gererPage(O, ligne({ etat: "refuse" }), "/associations/proposition/x", { kind: "page" }, now));
    sansInjection(gererPage(O, ligne(), "/associations/proposition/x", { kind: "page", faux: { f: new URLSearchParams({ titre: PIEGE, lieu: PIEGE }), erreurs: ["date"] } }, now));
  });

  it("in the directory of the declared associations: their title and object, and the words searched", () => {
    const liste = [{ id: "W1", titre: PIEGE, objet: PIEGE, insee: "97415", creee: "1999-01-01", site: null }];
    sansInjection(annuaireSection({ maj: "2026-11-01", mot: PIEGE, page: 1, trouve: { liste, total: 1 } }));
  });
});

/** The sports' page with every text read elsewhere `t` and every link `lien`: matches, results, standings, the Grand Raid, the towns' programmes. */
function sportPiege(t: string, lien: string): SportAnswer {
  const match = { epreuve: t, quand: "samedi 05/12 à 09:00", sport: "volley-ball", competition: t, lieu: t, detail: t, autre_date: t, etat: "à venir", lien };
  return {
    resume: "", non_couvert: t, sources: [], sports_a_venir: ["volley-ball", t],
    a_venir: [match, { ...match, competition: undefined }], resultats: [{ ...match, score: t }, { ...match, competition: undefined, score: t }],
    // More lines than a page shows unfolded: each championship is folded, its name said apart.
    classements: [{ competition: t, lien, lignes: Array.from({ length: 9 }, (_, i) => ({ place: i + 1, equipe: t, joues: 2, points: 3 })) }, { competition: t, lien, lignes: [] }],
    grand_raid: { dates: t, edition: t, lien, courses: [{ course: t, statut: t, depart: t, partants: 2, podium: [t], podium_femmes: [t, t] }] },
    programmes_a_savoir: t, programmes_communes: [{ titre: t, lien, commune: t, source: t, dates: t }],
  } as unknown as SportAnswer;
}

/** Public jobs with every text read elsewhere `t` and every link `lien`: a single offer, a line of several, the CPF's themes. */
function emploiPiege(t: string, lien: string, now: Date): EmploiAnswer {
  const une = { intitule: t, employeur: t, metier: t, nature: t, commune: t, lien, publiee_le: "2026-11-20", date_limite: t };
  // A title that may break inside (« Directeur(-trice) »): the link is then named by its whole text.
  const coupable = { ...une, intitule: `Directeur(-trice) ${t}`, date_limite: "2026-12-20" };
  const plusieurs = { intitule: t, employeur: t, domaine: t, nature: t, commune: "Saint-Paul", nombre_offres: 2, references: [{ reference: t, publiee_le: "2026-11-20", lien }, { reference: `${t}_2`, publiee_le: "2026-11-21", lien }] };
  return {
    resume: "", nombre: 3, offres: [une, coupable, plusieurs] as never, couverture: t, sources: [], lu: now.toISOString(),
    cpf: { nombre: 10, lu: now.toISOString(), themes: [{ theme: t, formations: 3 }] } as never,
  };
}

describe("on /sport and /emploi, a text read elsewhere, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T08:00:00Z");
  it("in the sports' matches, results, standings, Grand Raid and towns' programmes", () => {
    sansInjection(sportPage(O, { value: sportPiege(PIEGE, "https://example.org/a"), fetchedAt: now, stale: false }, now));
  });
  it("in the public jobs' offers, their references and the CPF's themes", () => {
    sansInjection(emploiPage(O, { value: emploiPiege(PIEGE, "https://example.org/a", now), fetchedAt: now, stale: false }, now));
  });
});

/**
 * A commune's day whose every text read elsewhere is `t` and every link read elsewhere `lien`: the measure and its station,
 * the vigilance, the sea, the air, the power, the calendar, the town hall's hours, the roads, the news, the water's
 * notices, the events, the markets and the fuel.
 */
function journeePiegee(r: Resume, t: string, lien: string): Resume {
  const item = { titre: t, lien, quand: t, media: t };
  return {
    ...r,
    resume: t,
    meteo: { mesure: { station: t, heure_mesure: "2026-10-24 15:10", distance_km: 1, altitude_m: 10, mesures: { temperature: t } }, prevision: { aujourd_hui: { jour: t, periode: t, temperature_min: "20 °C", temperature_max: "28 °C", ciel_en_journee: t, pluie: t }, demain: { jour: t, temperature_min: "20 °C", temperature_max: "28 °C" } } },
    vigilance: { maintenant: t, au_dessus_du_vert: false, vagues_submersion: t, alerte_cyclonique: t, ecoles: t },
    mer: { temperature_eau: t, mesure: t },
    air: { qualite: t, indice_atmo: 2, polluants: [t] },
    electricite: { avertissement: t },
    calendrier: { jour_ferie: t, vacances_scolaires: t },
    mairie: { etat: `${t} (${t})`, telephone: "0262 00 00 00" },
    circulation: { ...r.circulation, infos_routes: [item], routes_ile: [{ titre: t, lien, source: t, heure: t }], bus: [{ reseau: t, titre: t }] },
    actualites: [item],
    coupures_eau: { avis: [{ titre: t, lien, ne_pas_boire: true }], partage: { texte: t } },
    evenements_du_jour: { liste: [{ titre: t, lien, statut: t, quand: t, lieu: t, prix: t, source: t }], sites_lus: [] },
    marches_du_jour: { liste: [{ nom: t, lien, horaires_aujourd_hui: t, adresse: t, d_apres: t }], permanents: [{ nom: t, lien, horaires: t, adresse: t }], heures_non_trouvees: [{ nom: t, lien, manque: t }], jours_non_trouves: [{ nom: t, lien, manque: t }] },
    carburants: { prix_maximum: t },
    non_inclus: [{ partie: t, raison: "pas de copie récente", outil: "x", page: "https://rundata.re/x" }],
  } as unknown as Resume;
}

describe("on a commune's day, a text read elsewhere, trapped, never comes out as a tag", () => {
  it("in each of its blocks", () => {
    const now = new Date("2026-10-24T11:10:00Z");
    const p = pageOf("saint-paul")!;
    sansInjection(aujourdhuiPage(O, p, journeePiegee(resume(p, {} as never, now) as Resume, PIEGE, "https://example.org/a"), null));
  });
});

/** A commune's copies, each text `t` and each link `lien`: its town hall, its buses and their alerts, its bikes, its point-justice, its sea. */
function communePiegee(t: string, lien: string, now: Date) {
  const c = (value: unknown) => ({ value, fetchedAt: now, stale: false });
  const office = { nom: t, insee: "97415", adresse: t, telephone: t, lon: 55.27, lat: -21.01, horaires: [], fiche: lien };
  return {
    place: c({ mer: { mesure: { temperature_eau: t, jour_mesure: t } } }),
    // A holiday today, the town hall then said probably closed.
    calendrier: c({ resume: t, jours_feries: { aujourd_hui: t, prochains: [], note: t }, sources: [] }),
    commune: c({
      mairie: office,
      bus: { gare: false, arrets: [{ nom: t, reseau: t, page: t }], departs: [{ heure: "09:10", dans_min: 10, ligne: t, direction: t, reseau: t, arret: t }], alertes: [{ reseau: t, titre: t, detail: t }] },
      velos: [{ nom: t, commune: "Saint-Paul", velos_electriques: 3, maj: "07:55", lat: -21.34, lon: 55.49 }],
      justice: { lieu: office, dans_la_commune: 0, km: 3 },
      sources: [],
    }),
  } as never;
}

describe("on a commune's page, a text read elsewhere, trapped, never comes out as a tag", () => {
  it("in its town hall, its buses, its bikes, its point-justice and its sea", () => {
    const now = new Date("2026-11-28T05:00:00Z");
    sansInjection(communePage(O, pageOf("saint-paul")!, communePiegee(PIEGE, "https://example.org/a", now), now));
  });
});

/** The cyclone's phase de sauvegarde, the prefecture's end of the alert and its release on the reopening, titled `t` and linked to `lien`. */
function sauvegarde(t: string, lien: string) {
  const at = (local: string) => new Date(`${local}+04:00`).toISOString().replace(".000", "");
  const v = mf.parse({
    update_time: at("2026-10-24T06:00:00"),
    timelaps: { domain_ids: [{ domain_id: mf.ISLAND, phenomenon_items: [{ phenomenon_id: mf.CYCLONE, timelaps_items: [{ color_id: 6, begin_time: at("2026-10-24T06:00:00") }] }] }] },
  });
  const decision = { decision: { niveau: "levee", titre: t, lien, jour: "2026-10-24" }, reouverture: { titre: t, lien, jour: "2026-10-24" } } as unknown as Cyclone;
  return { data: { value: v, fetchedAt: new Date("2026-10-24T10:00:00Z"), stale: false }, decision };
}

/** The children's activities, each text `t` and each link `lien`, in Saint-Paul this weekend and later. */
function activitesEnfants(t: string, lien: string): EnfantsAnswer {
  // An age the page reads as a range is shown as the source words it.
  const row = { titre: t, date: "2026-10-24", quand: t, commune: "Saint-Paul", lieu: t, source: t, statut: t, lien, age: `de 3 à 6 ans ${t}` };
  return { evenements: [row, { ...row, date: "2026-10-30", source: undefined, publie_par: t }], ce_week_end: [row] } as unknown as EnfantsAnswer;
}

describe("on /ecoles-cyclone and /enfants, a text read elsewhere, trapped, never comes out as a tag", () => {
  const now = new Date("2026-10-24T10:00:00Z");
  it("in the prefecture's releases cited on the schools' page, and the note on its section not read", () => {
    const { data, decision } = sauvegarde(PIEGE, "https://example.org/a");
    sansInjection(ecolesPage(O, data, now, undefined, decision, PIEGE));
  });
  it("in the children's activities, on the island's page and on a commune's", () => {
    const value = activitesEnfants(PIEGE, "https://example.org/a");
    sansInjection(enfantsPage(O, { value, fetchedAt: now, stale: false }, now));
    sansInjection(enfantsCommunePage(O, pageOf("saint-paul")!, { value, fetchedAt: now, stale: false }, now));
  });
});

/** The live pages of the island's networks (power, buses, bikes, charging stations, water) with every text read elsewhere set to `t`, their links to `lien`. */
function reseauxPieges(t: string, lien: string, now: Date) {
  const c = (value: unknown) => ({ value, fetchedAt: now, stale: false }) as never;
  const electricite = c({
    resume: t, avertissements: [t], sources: [],
    production: { heure_mesure: "28/11 08:55 heure de La Réunion", age_min: 5, total_mw: 400, renouvelable_pct: 60, statut: t, parts: [{ filiere: t, mw: 240, part_pct: 60, renouvelable: true }] },
    meteo_electricite: { maintenant: { de: "28/11 09:00", signal: t }, mis_a_jour: t, periodes_de_tension: [{ quand: t, signal: t }], jusqu_au: t, explication: t },
    coupures_annoncees: { a_savoir: t, depannage: t, injoignable: [{ texte: `${t} voir son site.`, site: lien }], avis: [{ texte: t, lien, nature: "programmée", commune: "Saint-Paul" }] },
  });
  const depart = { heure: "09:10", dans_min: 10, ligne: t, direction: t, reseau: t, temps_reel: t };
  const bus = c({
    reseaux: [{ nom: t, lignes: 3, exploitant: t }], sources: [], temps_reel: [{ reseau: t, heure: "28/11 08:59" }],
    gares: [{ commune: "Saint-Pierre", arrets: [{ reseau: t, nom: t }, { reseau: t, nom: t, page: "saint-pierre/gare" }], departs: [depart, { ...depart, temps_reel: undefined, retard_min: 2 }] }],
    alertes: [{ reseau: t, lignes: [t], titre: t, detail: `${t}.` }],
  });
  const velos = c({ stations: [{ nom: t, commune: "Saint-Pierre", velos_electriques: 3, trottinettes: 1, places_libres: 2, maj: "08:55", lat: -21.34, lon: 55.49 }], communes: [{ commune: "Saint-Pierre", velos_disponibles: 3 }], service: t, donnees: t, sources: [] });
  const borne = { id: t, station: t, commune: "Saint-Paul", puissance_max_kw: 50, prises: [t], horaires: t, lon: 55.27, lat: -21.01, adresse: t, libres: 1, total: 2 };
  const bornes = c({ stations: [borne], communes: [{ commune: "Saint-Paul", points: 2, stations: 1 }], recharge: t, donnees: t, avertissement: t, sources: [] });
  const site = { site: t, commune: "Saint-Paul", lon: 55.22, lat: -21.08, qualite_dernier_prelevement: "moyenne", classement: `${t} (saison 2026)`, dernier_prelevement: "26/11/2026", derniers_prelevements: [{ enterocoques_100ml: t, e_coli_100ml: t }], mauvais_sur_12_mois: 1 };
  const eau = c({
    baignades: [site], lu: now.toISOString(), a_savoir: "", sources: [{ source: t, licence: t, attribution: t }], ne_pas_boire: { "Saint-Paul": { dit: t, lien } },
    communes: [{ commune: "Saint-Paul", reseaux: 2, analyses_6_mois: 4, non_conformes_6_mois: 1, derniere_analyse: "2026-11-20", a_surveiller: [{ reseau: t, quartiers: t, non_conformes_6_mois: 1, non_conformites: [{ date: t, depassements: [t] }] }] }],
  });
  return { electricite, bus, velos, bornes, eau };
}

describe("on the island's networks' pages, a text read elsewhere, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T05:00:00Z");
  const d = reseauxPieges(PIEGE, "https://exemple.re/a", now);
  it("on /electricite: the production, EDF's signal, its periods, the power cuts and the sites that did not answer", () => sansInjection(electricitePage(O, d.electricite, now)));
  it("on /electricite with no period of strain ahead: the date it was announced until", () => {
    const e = reseauxPieges(PIEGE, "https://exemple.re/a", now).electricite as unknown as { value: { meteo_electricite: { periodes_de_tension: unknown[] } } };
    e.value.meteo_electricite.periodes_de_tension = [];
    const page = electricitePage(O, e as never, now);
    expect(page).toContain("Pas de période de tension prévue");
    sansInjection(page);
  });
  it("on /bus: the networks, the stations' stops, the departures, the real-time feed and the traffic alerts", () => sansInjection(busPage(O, d.bus, now)));
  it("on /velos and /bornes: the stations, their plugs and hours, and the notes of the data", () => {
    sansInjection(velosPage(O, d.velos, now));
    sansInjection(bornesPage(O, d.bornes, now));
  });
  it("on /eau: the beaches, their results and classification, the tap water's networks and the notices not to drink", () => sansInjection(eauPage(O, d.eau, now)));
});

/** The hikers' pages (/randonnees, a trail's, a hike's) with every text read elsewhere set to `t`, their links to `lien`. */
function randoPieges(t: string, lien: string, now: Date) {
  const c = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as never;
  const ferme = { sentier: t, slug: "sentier-a", cause: t, precision: t };
  const randonnees = c({
    randonnees: [
      { k: "r1", nom: t, slug: "rando-a", km: 8.5, dplus: 600, dmoins: 600, alt_max: 2000, boucle: true, secteur: t, fermes: [ferme, { sentier: t, cause: t }], inconnus: [], avis: [t], onf: 2 },
      { k: "r2", nom: t, slug: "rando-b", km: 4, dplus: 100, dmoins: 900, boucle: false, secteur: t, fermes: [], inconnus: [t], onf: 2 },
    ],
    secteurs: [{ secteur: t, communes: [t, t], sentiers: [
      { k: "s1", nom: t, slug: "sentier-a", commune: t, communes: [t], km: 3, dplus: 200, dmoins: 50, etat: "fermé", partiel: true, cause: t, precision: t, boucle: false, randonnees: [{ nom: t, slug: "rando-a" }, { nom: t, slug: "rando-b" }] },
      { k: "s2", nom: t, commune: t, communes: [t], km: 2, etat: "ouvert", boucle: true, randonnees: [] },
    ] }],
    lignes: [], fermes: 1, suivis: 2, carte_mise_a_jour: "27/11/2026 (ONF)", carte_lue: "2026-11-28T04:00:00Z", sources: [],
    hauts: [{ titre: `Mer de nuages ${t}`, ligne: t, resume: `${t}${t}`, fenetres: [], prevision: t, mise_en_garde: t, nom: t, slug: "maido", enclos: true }],
  });
  const troncons = [{ sentier: t, etat: "fermé", cause: t, precision: t, page: lien }, { sentier: t, etat: t, cause: t, page: lien }, { sentier: t, etat: "fermé", cause: t }, { etat: "ouvert" }];
  const base = { nom: t, km: 6, dplus: 400, dmoins: 380, alt_min: 1200, alt_max: 1600, boucle: false, lignes: [], profil: [], sources: [], carte_mise_a_jour: "27/11/2026 (ONF)", carte_lue: "2026-11-28T04:00:00Z" };
  const sentier = c({
    ...base, slug: "sentier-a", genre: "sentier", etat: t, ferme: true, troncons, randonnees: [{ nom: t, slug: "rando-a" }], fermes: [], inconnus: [],
    hors_carte: { texte: `${t} déviation du ${t}, voir la carte officielle de l'ONF.`, carte_officielle: lien, principal: { sentier: t, etat: "ouvert", page: lien } },
  });
  const rando = c({
    ...base, slug: "rando-a", genre: "randonnee", etat: t, ferme: false, troncons, randonnees: [{ nom: t, slug: "rando-b" }],
    fermes: [{ sentier: t, cause: t, precision: t, page: lien }], inconnus: [{ sentier: t, page: lien }, { sentier: t }],
    routes_fermees: { routes: [{ route: t, cause: t }, { route: t }], lu: t },
  });
  return { randonnees, sentier, rando };
}

/** A copy of /sentiers with every text read elsewhere set to `t`, and the closed trails' pages to `lien`. */
function sentiersPieges(t: string, lien: string, now: Date): Cached<SentiersAnswer> {
  const value: SentiersAnswer = {
    resume: t, a_savoir: [t], sources: [], points: [], suivis: 2, sans_etat: 1, randonnees: [], carte_mise_a_jour: `${t} (ONF)`, carte_lue: "2026-11-28T04:00:00Z",
    fermes_par_commune: [{ commune: t, sentiers_fermes: [{ sentier: t, cause: t, precision: t, page: lien, randonnees: [{ nom: t, slug: "rando-a" }, { nom: t, slug: "rando-b" }] }, { sentier: t }] }],
    routes_forestieres_fermees: [{ route: t, circulation: "interdite", cause: t, precision: t }],
    feux: { detections: [{ lat: -21.1, lon: 55.5, t: "2026-11-28T03:00:00Z", satellite: t, confiance: "forte", frp_mw: 3, lieu: t, commune: t }], satellites: [t], lu: "2026-11-28T04:30:00Z" },
  } as SentiersAnswer;
  return { value, fetchedAt: now, stale: false };
}

describe("on the hikers' pages, a text read elsewhere, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T05:00:00Z");
  const d = randoPieges(PIEGE, "https://exemple.re/a", now);
  it("on /randonnees: the hikes, their closed trails and notices, the sectors' trails and the cloud sea of the Hauts", () => sansInjection(randonneesPage(O, d.randonnees, now)));
  it("on a trail's page: its state, its sections, the hikes it is part of and the map it is no longer on", () => sansInjection(tracePage(O, "sentier", "sentier-a", PIEGE, d.sentier, now)));
  it("on the page of a trail in a sector: the sentence that names the hikes it is on", () => {
    const page = tracePage(O, "sentier", "aurere-ilet-a-malheur", PIEGE, d.sentier, now);
    expect(page).toContain("Sentier de l'ONF ");
    sansInjection(page);
  });
  it("on a hike's page: its closed trails, those of unknown state and the forest roads closed by its start", () => sansInjection(tracePage(O, "randonnee", "rando-a", PIEGE, d.rando, now)));
  it("on a sector's page: its closed trails, the hikes they cut, its hikes, its trails and the weather of its page", () => {
    const s = SECTEURS.find((x) => x.slug === "mafate")!;
    const v = (randoPieges(PIEGE, "https://exemple.re/a", now).randonnees as unknown as { value: RandonneesAnswer }).value;
    v.secteurs[0].secteur = s.nom;
    v.randonnees[0].slug = "canalisation-des-orangers";
    v.randonnees[1].slug = "gr-r3";
    v.carte_mise_a_jour = `${PIEGE} (ONF)`;
    const t = PIEGE;
    const meteo = { value: {
      meteo: { stations: [{ station: t, heure_mesure: t, altitude_m: 2200, distance_km: 1.5, pertinence: "forte", mesures: { temperature: t, pluie_1h: t } }] },
      prevision: { jours: [{ jour: "samedi 28/11", periode: t, temperature_min: t, temperature_max: t, ciel_en_journee: t }, { jour: t, temperature_min: t, temperature_max: t }] },
    }, fetchedAt: now, stale: false } as never;
    const page = secteurPage(O, s, { value: v, fetchedAt: now, stale: false }, meteo, now);
    expect(page).toContain("Itinéraires coupés");
    expect(page).toContain("Prévision, pas une mesure");
    sansInjection(page);
  });
  it("on /sentiers: the closed trails by commune, the hikes they cut, the forest roads and the fires seen by satellite", () => sansInjection(sentiersPage(O, sentiersPieges(PIEGE, "/sentiers/a", now), now)));
  it("a name read elsewhere with « $& » or « $' » in it stays a text: never a pattern of the replacement", () => {
    const v = (randoPieges("x", "https://exemple.re/a", now).sentier as unknown as { value: TraceAnswer }).value;
    v.hors_carte = { texte: "Le Bras $& Rouge : déviation du Bras $' Noir, voir la carte officielle de l'ONF.", carte_officielle: "https://exemple.re/carte?a=1&b=$&", principal: { sentier: "Bras $' Noir", etat: "ouvert", page: "/sentiers/b" } };
    const page = tracePage(O, "sentier", "sentier-a", "x", { value: v, fetchedAt: now, stale: false }, now);
    expect(page).toContain(`Le Bras $&amp; Rouge : déviation du <a href="/sentiers/b">Bras $&#39; Noir</a>, voir la <a href="https://exemple.re/carte?a=1&amp;b=$&amp;" rel="noopener">carte officielle de l&#39;ONF</a>.`);
  });
});

describe("on /defibrillateurs, a text of the national list, trapped, never comes out as a tag", () => {
  it("the commune, the place, its address, where it is in the building and on which floor", () => {
    const now = new Date("2026-11-28T05:00:00Z");
    const t = PIEGE;
    const liste = [{ lieu: t, adresse: t, acces: "extérieur, accès à toute heure", emplacement: t, etage: t, lat: -21.1, lon: 55.4 }, { lieu: t, adresse: t, acces: "accès réservé", lat: -21.1, lon: 55.4 }];
    const value = { total: 3, urgence: t, communes: [{ commune: t, lon: 55.4, lat: -21.1, nombre: 3, toute_heure: 1, liste }] };
    sansInjection(daePage(O, { value, fetchedAt: now, stale: false } as never, now));
  });
});

describe("a link read elsewhere never runs a script", () => {
  // Escaped, « javascript:… » would still run on a tap: a link of another site goes through href() (web/html.ts), which
  // writes « # » for a scheme that is not the web's, a mail or a phone. Elsewhere (a filter's key in data-k) the link
  // is only a text, escaped.
  const J = " JavaScript:alert(3)";
  const sansScript = (page: string) => {
    expect(horsJsonLd(page)).not.toMatch(/(href|src)="\s*javascript:/i);
    expect(page).toContain('href="#"');
  };

  it("on the island's networks' pages: a power cut's notice, a site that did not answer, a notice not to drink", () => {
    const now = new Date("2026-11-28T05:00:00Z");
    const d = reseauxPieges("x", J, now);
    sansScript(electricitePage(O, d.electricite, now));
    sansScript(eauPage(O, d.eau, now));
  });

  it("on the hikers' pages: a trail's section, the trail of a deviation, the ONF's official map", () => {
    const now = new Date("2026-11-28T05:00:00Z");
    const d = randoPieges("x", J, now);
    sansScript(tracePage(O, "sentier", "sentier-a", "x", d.sentier, now));
    sansScript(tracePage(O, "randonnee", "rando-a", "x", d.rando, now));
    sansScript(sentiersPage(O, sentiersPieges("x", J, now), now));
  });

  it("in the headlines, the live pages and the prefecture's releases (/actualites)", () => {
    const now = new Date("2026-10-24T08:05:00Z");
    const value = piege(copie<ActualitesAnswer>("actualites"), new Set(["lien"]), J);
    sansScript(actualitesPage(O, { value, fetchedAt: now, stale: false }, now));
  });

  it("on an event's page, its announcement, its tickets and the medium that says it is cancelled", () => {
    const now = new Date("2026-10-24T04:00:00Z");
    const value = piege(copie<AgendaAnswer>("agenda"), new Set(["lien", "billetterie"]), J);
    const r = { ...value.evenements[0], statut: "ANNULÉ", statut_d_apres: { media: "Un média", lien: J } } as typeof value.evenements[number];
    sansScript(fichePage(O, r, { value, fetchedAt: now, stale: false }, undefined));
  });

  it("in a water cut's notice, and a power cut's on /electricite and a commune's tile", () => {
    const avis = { titre: "Coupure d'eau", communes: ["Saint-Louis"], distributeur: "runéo", publie_le: "20/11/2026 à 09:40", lien: J, texte: "Coupure." };
    sansScript(noticeCard(avis as never));
    sansScript(courantItem({ texte: "Coupure de courant.", lien: J, nature: "programmée" } as never));
    const now = new Date("2026-11-20T06:30:00Z");
    const avisCourant = [{ texte: "…", commune: "Saint-André", nature: "programmée", lien: J, creneaux: [{ jour: "2026-11-23", de: "09:00", a: "12:30", secteurs: [] }] }];
    const copy = { value: { coupures_annoncees: { avis: avisCourant }, sources: [] }, fetchedAt: now, stale: false } as unknown as Cached<ElectriciteAnswer>;
    sansScript(electriciteCommune(copy, "Saint-André", now).foot ?? "");
  });

  it("in the clubs' next dates (/associations) and the sports' agendas, matches and towns' programmes (/sport)", () => {
    const e = { titre: "Tournoi", commune: "Saint-Paul", publie_par: "Un club", lien: J } as unknown as Evenement;
    sansScript(associationsPage(O, { clubs: 1, evenements: 1, prochains: [{ e, quand: "samedi 05/12" }] }));
    const now = new Date("2026-11-28T08:00:00Z");
    const value = {
      resume: "", non_couvert: "", sources: [], resultats: [], classements: [],
      a_venir: [{ epreuve: "Tournoi", quand: "samedi 05/12 à 09:00", sport: "volley-ball", etat: "à venir", lien: J }],
      programmes_communes: [{ titre: "Programme sportif", lien: J, commune: "La Possession", source: "la mairie", dates: "samedi 05/12" }],
    } as unknown as SportAnswer;
    const page = sportPage(O, { value, fetchedAt: now, stale: false }, now);
    expect(page).toContain(">Programme sportif<");
    expect(page).toContain(">Tournoi<");
    sansScript(page);
  });

  it("on a commune's page: its town hall's and its point-justice's records", () => {
    const now = new Date("2026-11-28T05:00:00Z");
    sansScript(communePage(O, pageOf("saint-paul")!, communePiegee("x", J, now), now));
  });

  it("on /ecoles-cyclone and /enfants: the prefecture's releases and the children's activities", () => {
    const now = new Date("2026-10-24T10:00:00Z");
    const { data, decision } = sauvegarde("x", J);
    sansScript(ecolesPage(O, data, now, undefined, decision));
    const value = activitesEnfants("x", J);
    sansScript(enfantsPage(O, { value, fetchedAt: now, stale: false }, now));
    sansScript(enfantsCommunePage(O, pageOf("saint-paul")!, { value, fetchedAt: now, stale: false }, now));
  });

  it("on /sport and /emploi: matches, standings, the Grand Raid, the towns' programmes and the public jobs' offers", () => {
    const now = new Date("2026-11-28T08:00:00Z");
    sansScript(sportPage(O, { value: sportPiege("x", J), fetchedAt: now, stale: false }, now));
    sansScript(emploiPage(O, { value: emploiPiege("x", J, now), fetchedAt: now, stale: false }, now));
  });

  it("in the TCO's releases on the collection (/collecte) and the waste centres (/decheteries)", () => {
    const now = new Date("2026-11-28T08:00:00Z");
    const c = (sujet: Communique["sujet"]): Communique => ({ titre: "Collectes de rattrapage", lien: J, publie: "2026-11-27T06:00:00Z", jusqu_au: "2026-11-30T20:00:00Z", sujet, communes: ["Saint-Paul"] });
    sansScript(collectePage(O, now, undefined, undefined, [c("collecte")]));
    const dechets = { sites: [], avis: [c("decheterie")], sources: [] };
    sansScript(decheteriesPage(O, { value: dechets, fetchedAt: now, stale: false } as never, now));
  });

  it("on a commune's day: the roads, the news, the cut notices, the events and the markets", () => {
    const now = new Date("2026-10-24T11:10:00Z");
    const p = pageOf("saint-paul")!;
    sansScript(aujourdhuiPage(O, p, journeePiegee(resume(p, {} as never, now) as Resume, "x", J), null));
  });

  it("in a town hall's site under the markets (a commune's day) and its page on service-public.fr (a commune's page)", () => {
    const now = new Date("2026-10-24T11:10:00Z");
    const p = pageOf("saint-pierre")!;
    const r = resume(p, {} as never, now) as Resume;
    const page = aujourdhuiPage(O, p, { ...r, marches_du_jour: { liste: [], mairie: { texte: "Jours et horaires des marchés : site de la mairie", site: J } } } as Resume, null);
    expect(page).toContain("site de la mairie →");
    sansScript(page);
    sansScript(lienNom(J, "Fiche service-public.fr", ' rel="noopener"'));
  });

  it("on /volcan: the OVPF's posts, the last eruption and the prefecture's release, quiet or in an alert", () => {
    const now = new Date("2026-10-24T11:10:00Z");
    const value = piege(volcanCopie(), new Set(["lien"]), J);
    sansScript(volcanPage(O, { value, fetchedAt: now, stale: false }, now));
    const alerte = { ...value, etat: { ...value.etat!, niveau_orsec: "Alerte 1" } } as VolcanAnswer;
    const news = { en_direct: [{ titre: "Piton de la Fournaise", resume: "volcan", media: "Un média", quand: "24/10 14:00", publie: "2026-10-24T10:00:00Z", lien: J }], infos: [] };
    sansScript(volcanPage(O, { value: alerte, fetchedAt: now, stale: false }, now, undefined, news as unknown as ActualitesAnswer));
  });

  it("in a declared association's site (the directory under /associations)", () => {
    const liste = [{ id: "W1", titre: "Club", objet: "Sport.", insee: "97415", creee: "1999-01-01", site: J }];
    sansScript(annuaireSection({ maj: "2026-11-01", mot: "club", page: 1, trouve: { liste, total: 1 } }));
  });
});

describe("on the pages of the measures, a text read from the stations' networks, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T05:00:00Z");
  const t = PIEGE;
  const c = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as never;

  it("on /meteo: the coldest station, a station not answering, the sea off a beach and the records of the stations of reference", () => {
    const st = (nom: string, temperature: number) => ({ nom, source: "meteofrance", lon: 55.52, lat: -20.89, altitude_m: 10, time: "2026-11-28T04:54:00Z", stale: false, temperature });
    const home = { stations: [st("Saint-Denis-Gillot", 26.1), st(t, 12.4)], toutes: [], sources: [], indisponibles: [t], mer: [{ nom: t, valeur: 25.1, jour: "2026-11-27" }] };
    const historique = { records_reference: [{ station: t, zone: t, depuis: 1952, temperature_max: { valeur: 35.2, date: t } }], periode: { du: "29/10/2026", au: t } };
    const page = meteoPage(O, c(home), now, undefined, historique as never);
    expect(page).toContain("Momentanément indisponible");
    sansInjection(page);
  });

  it("on /meteo: the coldest and the warmest stations measured, under the island's figure", () => {
    const st = (nom: string, temperature: number) => ({ nom, source: "meteofrance", lon: 55.52, lat: -20.89, altitude_m: 10, time: "2026-11-28T04:54:00Z", stale: false, temperature });
    for (const stations of [[st("Saint-Denis-Gillot", 26.1), st(t, 12.4)], [st("Le Maïdo", 12.4), st(t, 26.1)]]) {
      const page = meteoPage(O, c({ stations, toutes: stations, sources: [], indisponibles: [], mer: [] }), now);
      expect(page).toContain("mesurés sous abri par les stations de l'île");
      sansInjection(page);
    }
  });

  it("on a station's page: its rain against the normal, the months of its year and its records", () => {
    const historique = {
      depuis: 1952, jusqu_au: "2026-11-27",
      trente: { du: "2026-10-29", au: "2026-11-27", resume: {}, jours: [{ date: "27/11/2026", tmin: 18, tmax: 27, pluie_mm: 2 }] },
      annee: { annee: 2026, resume: { pluie: { total_mm: 500, jours_de_pluie: 50, jours_mesures: 300, rapport_a_la_normale: t } }, mois: [{ mois: `${t} 2026`, pluie_mm: 50, tmax_moyenne: 28 }] },
      records: { temperature_max: { valeur: 35.2, date: t } },
    };
    const page = stationPage(O, c({ id: "97418110", nom: "Saint-Denis Gillot (aéroport)", altitude_m: 8, heures: [], historique }), "97418110", now);
    expect(page).toContain("Mois par mois en 2026");
    sansInjection(page);
  });

  it("on /historique: the stations and their climate, the notes, and yesterday hour by hour", () => {
    const value = {
      resume: "", sources: [], a_savoir: [t],
      periode: { du: "29/10/2026", au: "27/11/2026", jours: 30 },
      stations: [{ zone: t, station: t, altitude_m: 10, lon: 55.52, lat: -20.89, pluie: { total_mm: 20, jours_de_pluie: 3, normale_mm: 60, rapport_a_la_normale: "33 %" } }],
      heures: { resume: t, heure_par_heure: { stations: [{ station: t, mesure: "heure par heure : vent" }], heures: [{ heure: t, temperature: 24, vent_kmh: 12, vent_de: t }] } },
    };
    const page = historiquePage(O, c(value), now);
    expect(page).toContain("Hier et cette nuit à Saint-Denis");
    sansInjection(page);
  });
});

describe("on a place's weather page, a text read from the stations, the sea and the forecast, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T05:00:00Z");
  const t = PIEGE;
  const c = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as never;
  const st = (o: object = {}) => ({ station: t, source: "Météo-France", altitude_m: 9, distance_km: 6.1, direction: t, heure_mesure: t, age_min: 6, mesures: { temperature: t, vent_moyen: t, [t]: t }, avertissements: [t], ...o });

  it("on a coast: the stations, the amateur one, since midnight, the sea, the forecast, the UV measured and the month's landmarks", () => {
    const value = {
      meteo: {
        resume: "", sources: [],
        stations: [st(), st({ amateur: true, source: "autre", credit: t })],
        temperature_depuis_minuit: { station: t, distance_km: 3, periode: t, maximum: { valeur: 29, unite: t, quand: t }, minimum: { valeur: 20, unite: "°C", quand: t }, avertissements: [t] },
      },
      mer: { resume: t, sources: [], mesure: { temperature_eau: t, jour_mesure: "2026-11-27", distance_km: 3 }, houle_mesuree: { bouee: t, mesuree_a: t } },
      prevision: {
        resume: "", avertissements: [], sources: [],
        modele: { nom: t, maille_km: 2.5, run_du_modele: t },
        jours: [{ jour: t, periode: t, temperature_min: t, temperature_max: t, ciel_en_journee: t, pluie: t, rafales_max: t, indice_uv_max: t, confiance: t, confiance_pourquoi: `les scénarios divergent : ${t} d'écart sur le maximum` }],
        indice_uv_mesure: { resume: t, incertitude: t, citation: `${t} javascript:alert(3)`, lien: "javascript:alert(3)" },
      },
      reperes: { poste: "97415590", station: t, distance_km: 6.1, mois: 10, periode: t, normale: { tx: 29.1, tn: 21.4, rr: 22 } },
    };
    const page = placePage(O, pageOf("saint-paul")!, c(value), now);
    for (const block of ["Station amateur la plus proche", "Depuis minuit", "Température de la mer", "Prévision météo", "indice UV mesuré au Moufia", "Repères"]) expect(page).toContain(block);
    expect(page).not.toContain('href="javascript:');
    sansInjection(page);
  });

  it("in the Hauts: an old measure, the cloud sea and the sky of the night", () => {
    const value = {
      meteo: { resume: "", sources: [], stations: [st({ age_min: 600 })] },
      prevision: {
        resume: "", avertissements: [], sources: [], jours: [],
        mer_de_nuages: { titre: t, ligne: t, resume: t, fenetres: [], prevision: t, mise_en_garde: t },
        ciel_de_nuit: { titre: t, ligne: t, resume: t, fenetres: [], prevision: t, mise_en_garde: t },
      },
    };
    const page = placePage(O, pageOf("maido")!, c(value), now);
    for (const block of ["Ce n&#39;est pas le temps qu&#39;il fait maintenant", 'id="mer-de-nuages"', 'id="ciel-cette-nuit"']) expect(page).toContain(block);
    sansInjection(page);
  });
});

describe("on the pages of the sea, a text read from the buoys, the gauges, the satellites and the team's files, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T05:00:00Z");
  const n = now.getTime();
  const t = PIEGE;
  const c = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as never;

  it("on /mer: the beaches, the buoys and their curves, the satellite's days, the tides, the swell and the corals", () => {
    const ch = { derniere: 1.2, le: n - 3600_000, sur_24h: 0.3, max_7j: { valeur: 2, le: n - 86400_000 }, periode: { jours: 30, moyenne: 1, min: 0.5, max: 2 } };
    const courbe = {
      nom: t, debut: n - 7 * 86400_000, debut_t: n - 30 * 86400_000, hauteur: [1, 1.2], hmax: [2, 2.1], periode: [7, 8], temperature: [26, 26.5],
      hauteur_selon: t, periode_selon: t, chiffres: { hauteur: ch, hmax: ch, periode: ch, temperature: { ...ch, derniere: 26 } },
      prevision: { source: "x", modele: t, hauteur: [1], periode: [7], premier: 0, pas: 1, periode_moyenne: true },
    };
    const value = {
      plages: [{ nom: t, commune: t, lon: 55.27, lat: -21.05, valeur: 26.4, jour: "2026-11-27", heure: "2026-11-27T10:00:00Z", distance_km: 3, houle: { hauteur_m: 1.2, maintenant: t, heure: t, max: t, max_jour: t, modele: t } }],
      bouees: [{ bouee: t, t: n - 1800_000, mesuree_a: "28/11 08:30", hauteur_significative: t, venant: t, vague_max: t, periode: t, temperature_eau: t }],
      maree: [{ maregraphe: t, hauteur_m: 0.6, tendance: t, heure_mesure: t, derniers_extremes: [{ type: t, heure: t, hauteur_m: 0.7 }], avertissement: t, age_texte: t }],
      courbes: {
        bouees: [courbe, { ...courbe, nom: `${t} 2`, prevision: undefined, chiffres: { hauteur: { ...ch, le: n - 5 * 3600_000 } } }],
        satellite: { points: [{ nom: t, km: 2.1, sst: [26, 27] }], chiffres: [ch], ecart: [0.3], jours: ["2026-11-26", "2026-11-27"] },
        satellite_lu: "2026-11-28T04:00:00Z",
      },
      sources: [],
    };
    const reef = c({ jour: "2026-11-27", jours: ["2026-11-27"], points: [{ nom: t, niveau: 1, dhw: 1.5, sst: 27.1 }] });
    const page = seaPage(O, c(value), now, undefined, reef);
    for (const block of ["Les bouées en courbes", "plus rien depuis", "La houle prévue près de chaque plage", "La marée en ce moment", 'id="h-coraux"', 'id="h-satellite-courbes"']) expect(page).toContain(block);
    sansInjection(page);
  });

  it("on /mer/historique: the satellite's points and the buoys, their records and the same day of the other years; before the import, its note", () => {
    const pt = (source: string) => ({
      source, point: "p", nom: t, lat: -21, lon: 55.3, credit: t, du: 2003, au: 2026, annees: 23, jours: 8000, dernier: "2026-11-27",
      records: [{ nom: t, valeur: 30, le: "2020-03-01", dit: t }], moyenne: { nom: t, par_jour: Array(366).fill(26) },
      ce_jour_la: { jour: "11-28", valeurs: [{ annee: 2020, valeur: 26 }], moyenne: 26 },
      par_an: [{ annee: 2020, moyenne: 26, jours: 360 }, { annee: 2021, moyenne: 26.5, jours: 360 }],
      par_mois: [1, 1.2, null, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.1, 2.2], annee_en_cours: { annee: 2026, valeurs: [26, 27] },
    });
    const page = merHistoriquePage(O, c({ importe: true, jour: "2026-11-28", points: [pt("crw"), pt("candhis")] }), now);
    for (const block of ["La température de la mer depuis", "La houle depuis", "un mois vide n'a pas assez de jours mesurés"]) expect(page).toContain(block);
    sansInjection(page);
    expect(merHistoriquePage(O, c({ importe: false, jour: "2026-11-28", points: [] }), now)).toContain('<a href="/mer#h-courbes">la page mer</a>');
  });

  it("on the internal page of the UV index: the team's texts, its places and its days", () => {
    const sansEspace = "<img/src=x/onerror=alert(2)>";
    const cles = new Set(["titre", "genere_le", "a", "b", "nom", "donnees", "licence", "origine", "validite", "uvi_b_recale", "pourquoi", "ciel", "source", "condition", "lieu"]);
    const d = piege({
      meta: {
        titre: "", genere_le: "", methode: { a: "", b: "" }, sources: [{ nom: "", donnees: "", licence: "" }], limites: [t],
        recalage: { k: 0.9, uvi_b_recale: "", origine: "", validite: "" },
      },
      courbes: [{ lieu: "", date: "2025-12-19", pourquoi: "", colonnes: ["t", "uvi_a", "uvi_b"], lignes: [["2025-12-19T04:15Z", 4, 5], ["2025-12-19T08:15Z", 12, 14]] }],
      jours: [{ date: "2025-12-19", lieu: "", ciel: "", o3: 280, midi_t: "2025-12-19T08:15Z", midi_sza: 3, midi_a: 12, midi_b: 14, midi_b_recale: 12.6, midi_cams: 13, midi_cams_ciel_clair: 13.5, midi_uve40: null, max_b: 14.2, max_b_t: "2025-12-19T08:05Z", max_b_recale: 12.8 }],
      derive_mois: [{ lieu: "", mois: "2025-11", jours: 20, rapport_p90: 1.2, rapport_median: 1.1 }, { lieu: "", mois: "2026-02", jours: 20, rapport_p90: 1.1, rapport_median: 1 }],
      reference_sol: {
        bentham: { source: "", condition: "", licence: "", stats: { [`bentham: ${t} SZA ${t}`]: { n: 3, mediane: 1.1, q25: 1, q75: 1.2 }, "bentham: x SZA 20-30 matin": { n: 3, mediane: 1.1, q25: 1, q75: 1.2 }, [`bentham: x SZA ${sansEspace} matin`]: { n: 3, mediane: 1.1, q25: 1, q75: 1.2 } }, colonnes: ["t", "uvi_b", "uvi_bentham"], lignes: [["2025-06-25T05:45Z", 2.8, 2.5]] },
        kipp_lacy: { source: "", licence: "", stats: { [t]: { [t]: { n: 10, mediane: 1.3, q25: 1.2, q75: 1.4 } } } },
      },
      stats: { [t]: { n: 1, mediane: 1, q25: 1, q75: 1 } },
    }, cles) as unknown as Simulation;
    // A place's id and a band of angles are cut at their first space: a trap without one.
    d.jours.push({ ...d.jours[0], lieu: sansEspace, date: "2025-11-19" });
    const page = pageUv(d);
    expect(page).not.toContain(sansEspace);
    for (const block of ["Face au Bentham", "Dérive, mois par mois", "Tous les jours"]) expect(page).toContain(block);
    sansInjection(page);
  });
});

describe("on the pages of the air and of the rivers, a text read from Atmo Réunion, the LCSQA, the sensors, Vigicrues and the news, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T06:00:00Z");
  const t = PIEGE;
  // Without a space, so that a text cut at its first space still carries it whole.
  const s = "<img/src=x/onerror=alert(2)>";
  const c = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as never;
  const communes = [
    { commune: t, niveau: 3, qualite: t, polluants: [t], sous_indices: { ozone: 3, "particules PM10": 7 } },
    { commune: `${t} 2`, niveau: 1, qualite: t, polluants: [], sous_indices: { ozone: 1 } },
  ];
  const air = {
    resume: t, echeance: "2026-11-28", nature: t, diffusion: t, communes, avertissements: [], sources: [],
    demain: { resume: t, echeance: "2026-11-29", nature: t, diffusion: t, communes },
  };
  const mesures = {
    valeurs: [
      { station: "Montgaillard", commune: t, polluant: "particules PM10", valeur: 20, unite: t, heure: "10:00", type: t, retard: t },
      { station: "Luther King", commune: t, polluant: "particules PM10", valeur: 30, unite: t, heure: "09:00", type: t },
      { station: t, commune: t, polluant: t, valeur: 5, unite: t, heure: t, type: t, retard: t },
    ],
    lu_par_rundata: `28/11/2026 ${s}`, source: t,
  };

  it("on /air: the forecast, tomorrow's, the sub-indices, the measures at the stations and the sensors' readings", () => {
    const amateurs = { lu_par_rundata: `28/11/2026 ${s}`, lecture_ancienne: t, valeurs: [{ commune: t, pm2_5: 3, pm10: 5, mesurees: t, reseau: t }], lectures_impossibles: [t] };
    const page = airPage(O, c({ ...air, mesures_aux_stations: mesures, capteurs_amateurs: amateurs }), now);
    for (const block of ["Air prévu aujourd'hui", "Sous-indice de chaque polluant", 'id="h-demain-air"', "Mesuré aux stations d'Atmo Réunion", "non étalonné", "Montgaillard"]) expect(page).toContain(block);
    sansInjection(page);
  });

  it("on /air without a measure: the forecast in words; the sensors none, or not read", () => {
    const sans = airPage(O, c({ ...air, capteurs_amateurs: { aucun: t } }), now);
    expect(sans).toContain("Une prévision d'Atmo Réunion pour la journée");
    expect(sans).toContain("Brancher un capteur</a>");
    sansInjection(sans);
    const echec = airPage(O, c({ ...air, capteurs_amateurs: { echec: t } }), now);
    expect(echec).toContain("Capteurs amateurs");
    sansInjection(echec);
    sansInjection(airLive(c(air), now)!.detail);
  });

  const station = { station: t, riviere: t, commune: t, hauteur_m: 1.2, tendance_30_min: "en hausse", heure_mesure: "28/11 09:50", debit_m3s: 3, crues_de_reference: [{ nom: t, hauteur_m: 3, debit_m3s: null }] };
  const crues = {
    resume: t, sources: [],
    vigilance_crues: { active: true, bulletin: 5, date: "2026-11-28T05:00:00Z", observations: t, anticipation: t, rivieres: [{ nom: t, couleur: "jaune", precedente: t }, { nom: `${t} 2`, couleur: "orange", precedente: "vert" }] },
    stations: [station, { station: `${t} b`, riviere: t, commune: t, hauteur_m: null, avertissement: t }, { station: `${t} c`, riviere: `${t} 2`, commune: t, hauteur_m: null }],
  };

  it("on /crues: the vigilance's bulletin and rivers, the gauges and their floods, and the news on the fords", () => {
    const page = cruesPage(O, c(crues), now, undefined, { annonces: [{ titre: t, lien: t, source: t, heure: t }], lue: now });
    for (const block of ["Ce que dit le bulletin", "À venir", "au bulletin précédent", "En hausse sur la dernière demi-heure", "Une station n'a pas de mesure récente", "Crues de référence", "Carte officielle"]) expect(page).toContain(block);
    sansInjection(page);
    sansInjection(cruesLive(c(crues), now)!.detail);
  });

  it("on /crues once the vigilance is over, and the home page's tile when a gauge rises", () => {
    const fin = cruesPage(O, c({ ...crues, vigilance_crues: { active: false, aucun_bulletin_depuis: t, rivieres: [{ nom: t, couleur: "vert", precedente: t }] } }), now);
    expect(fin).toContain("Dernier bulletin le");
    sansInjection(fin);
    sansInjection(cruesLive(c({ ...crues, vigilance_crues: undefined }), now)!.detail);
  });
});

describe("on the pages of the cyclones, a text read from GDACS, the RSMC's bulletins and the prefecture, trapped, never comes out as a tag", () => {
  const now = new Date("2026-11-28T06:00:00Z");
  const t = PIEGE;
  const c = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as never;
  const saison = (nom: string) => ({ nom, systemes: [{ nom: t, du: t, au: t, centre: t, rapport: t }] });
  const base = { resume: t, a_savoir: t, phases_alerte: t, saison: t, officiel: t, consulter: {}, sources: [], saison_en_cours: saison(t), saison_precedente: saison(t) };

  it("on /cyclones while a system is active: its card, the path it travelled, the alert and the seasons", () => {
    const value = {
      ...base, alerte_cyclonique: t,
      systemes_actifs: [{ nom: t, stade: t, dernier_avis: t, centre: t, rapport: t }],
      parcours: [{ nom: t, stade: t, heure: "2026-11-28T04:00:00Z", points: [[55, -15], [56, -16]], premier: 3, dernier: 6, manquent: 1 }],
    };
    const page = cyclonesPage(O, c(value), now);
    for (const block of ["Dernier avis du CMRS", "le chemin déjà parcouru", "le chemin commence à l", 'id="h-saison"', 'id="h-saison-prec"']) expect(page).toContain(block);
    sansInjection(page);
    sansInjection(cyclonesLive(c(value))!.detail);
  });

  it("on /cyclones while the RSMC follows a system GDACS does not list yet, and in calm weather", () => {
    const suivi = { ...base, suivi_cmrs: [{ systeme: t, stade: t, dernier_avis: t, source: t }] };
    const page = cyclonesPage(O, c(suivi), now);
    expect(page).toContain("Systèmes suivis");
    sansInjection(page);
    sansInjection(cyclonesLive(c(suivi))!.detail);
    const calme = cyclonesPage(O, c(base), now);
    expect(calme).toContain("Aucun système dans le bassin en ce moment");
    sansInjection(calme);
    sansInjection(cyclonesLive(c(base))!.detail);
  });

  it("on /alerte-cyclone: the prefecture's release and the note on its section not read", () => {
    const v = mf.parse({ update_time: "2026-11-28T02:00:00Z", timelaps: { domain_ids: [{ domain_id: mf.ISLAND, phenomenon_items: [{ phenomenon_id: mf.CYCLONE, timelaps_items: [] }] }] } });
    const release = { titre: `Cyclone ${t} : déclenchement de l'alerte rouge « Je me confine » à 19h00`, lien: "https://www.reunion.gouv.fr/x", publie: "2026-11-28T05:00:00Z", media: t, heure: false, communes: [], lieux: [], sujets: [] } as unknown as Info;
    const decision = pref.decisionOf([release])!;
    const page = alertePage(O, c(v), now, undefined, { decision }, t);
    expect(page).toContain("communiqué de la préfecture");
    sansInjection(page);
    // The end of the alert said by a release: its words in the state's own sentence.
    const levee = pref.decisionOf([{ ...release, titre: `Cyclone ${t} : levée de l'alerte cyclonique` } as Info])!;
    const fin = alertePage(O, c(v), now, undefined, { decision: levee });
    expect(fin).toContain("Alerte levée, d&#39;après le communiqué de la préfecture");
    sansInjection(fin);
  });
});

describe("on the pages of transport, a text read from the networks, the ONF, the media, the prefecture or typed by the visitor, trapped, never comes out as a tag", () => {
  const now = new Date("2026-10-23T03:30:00Z");
  const t = PIEGE;
  const c = <T>(value: T) => ({ value, fetchedAt: now, stale: false }) as never;
  const gare = findStops("gare routière Saint-Pierre").groups.find((g) => g.reseau === "carjaune")!.ids[0];

  it("on a trip's page, its stops followed live, and once the trip is gone", () => {
    const at = now.getTime();
    const stops = [
      { id: gare, nom: t, commune: t, at, annonce: at + 180_000 },
      { id: gare + 1, nom: t, commune: t, at: at + 600_000, annonce: at + 540_000 },
      { id: gare + 2, nom: t, commune: t, at: at + 900_000, saute: true },
    ];
    const run = { reseau: "carjaune", ligne: t, nom_reseau: t, origine: t, direction: t, jour: 20261023, arrets: stops, depart: at, arrivee: at + 900_000 };
    for (const direct of [{ etat: "suivi", flux: at }, { etat: "absent", flux: at }, { etat: "muet" }, undefined]) {
      const page = tripPage(O, "/bus/trajet/carjaune/1/x", { ...run, direct } as never, gare, now);
      expect(page).toContain("arrêt choisi");
      sansInjection(page);
    }
    sansInjection(tripPage(O, "/bus/trajet/carjaune/1/x", { ...run, supprime: true, direct: { etat: "suivi", flux: at } } as never, undefined, now));
    sansInjection(tripPage(O, "/bus/trajet/carjaune/1/x", { ...run, arrets: undefined } as never, undefined, now));
    const stop = transit.pageOfStop(gare)!;
    sansInjection(tripGonePage(O, "/bus/trajet/carjaune/1/x", t, undefined, false, piege(stop, new Set(["nom"]))));
  });

  it("on a line's page, its directions, other routes and stops", () => {
    const stop = { ...transit.stop(gare), nom: t, commune: t };
    const day = { ahead: 1, d: { ymd: 20261024, weekday: 5 }, today: { ymd: 20261023, weekday: 4 }, sens: [{ out: { direction: t, autres_parcours: [t] }, list: [stop, { ...stop, id: gare + 1 }], starts: [25_200, 28_800] }] };
    const page = linePage(O, { slug: "carjaune/s1", reseau: "carjaune", ligne: t, nom: t, routes: [] }, day as never, now);
    expect(page).toContain("Autres parcours");
    sansInjection(page);
  });

  it("on /trafic: the buses late, the networks' notices, the forest roads, the media and the route du Littoral", () => {
    const annonce = { etat: "fermée", media: t, prefecture: false, publie: "2026-10-23T02:00:00Z", heure: true, lien: "https://exemple.re/a" };
    const d = {
      bus: { retards: [{ gare: t, reseau: t, ligne: t, direction: t, heure: "07:40", retard_min: 6 }], suivis: 4, temps_reel: [{ reseau: t, heure: "07:29" }], alertes: [{ reseau: t, titre: t, detail: t }] },
      routes_forestieres: { interdites: [{ route: t, cause: t, precision: t }], principales: [{ route: t, circulation: t, cause: t, precision: t }], mise_a_jour: "2026-10-23" },
      medias: [{ titre: t, lien: "https://exemple.re/b", source: t, heure: "2026-10-23T02:30:00Z" }],
      littoral: { annonces: [annonce, { ...annonce, etat: "4 voies", prefecture: true }], age_h: 1 },
      sources: [],
    } as unknown as TraficAnswer;
    const page = traficPage(O, c(d), now);
    expect(page).toContain("Route du Littoral");
    sansInjection(page);
    // The vigilance in force, the Enclos as the prefecture words it, and links that are not the web's.
    const ailleurs = "javascript:alert(3)";
    const autre = { ...d, enclos: { communique: { mots: t, jour: "2026-10-22", lien: "https://exemple.re/c" } }, medias: [{ ...d.medias![0], lien: ailleurs, heure: t }],
      littoral: { annonces: [{ ...annonce, lien: ailleurs }], age_h: 1 } } as TraficAnswer;
    const piegee = traficPage(O, c(autre), now, { couleur: 3, texte: t, court: { couleur: "orange", phenomenes: ["Fortes pluies / orages"], zones: ["Est"] } } as never);
    expect(piegee).toContain("accès à l");
    expect(piegee).not.toContain(ailleurs);
    sansInjection(piegee);
  });

  it("on the search for a journey: the words typed, in the form and in the answer", async () => {
    const asked = { de: t, a: t, jour: "", heure: "", arrivee: false };
    expect(journeyForm(asked)).not.toContain(`value="${t}"`);
    sansInjection(itinerairePage(O, { asked, quand: "", passee: true }, undefined, now));
    sansInjection(itinerairePage(O, await answer(asked, now), undefined, now));
  });

  describe("on the journeys found, the networks' words for their lines and directions", () => {
    const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/itineraire.json", import.meta.url), "utf8")) as Record<string, Record<string, { id: number }[]>>;
    const fake: transit.TransitDb = {
      all: async <T>(sql: string, keys: unknown) => {
        const table = /FROM passes/.test(sql) ? "passes" : /FROM pattern_stops/.test(sql) ? "pattern_stops" : "patterns";
        return (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) => rows[feed]?.[table]?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? []) as T[];
      },
    };
    beforeEach(() => donnerTransit(fake));
    afterEach(() => donnerTransit(undefined));

    it("in each step, and in the words understood", async () => {
      const r = await answer({ de: "Petite-Île", a: "aéroport Roland-Garros", jour: "2026-11-02", heure: "18:00", arrivee: true }, new Date("2026-10-31T10:00:00Z"));
      expect(r.search?.trajets.length).toBeGreaterThan(0);
      for (const j of r.search!.trajets) for (const l of j.legs) Object.assign(l, { ligne: t, direction: t, reseau: t });
      Object.assign(r.de!, { nom: t });
      Object.assign(r.a!, { nom: t });
      const page = itinerairePage(O, { ...r, quand: t }, undefined, new Date("2026-10-31T10:00:00Z"));
      expect(page).toContain("correspondance");
      sansInjection(page);
    });
  });

  it("on /carburants: the release's title, the products and their notes", () => {
    const prix = { depuis: "2026-10-01", precedent_depuis: "2026-09-01", titre: t, lien: "https://www.reunion.gouv.fr/x", lu: "2026-10-01T04:00:00Z",
      produits: [{ produit: "Gazole", unite: t, prix_eur: 1.8, precedent_eur: 1.7, note: t }, { produit: t, unite: "litre", prix_eur: 2, note: t }] };
    const page = carburantsPage(O, c(prix), new Date("2026-10-10T04:00:00Z"));
    expect(page).toContain("communiqué de la préfecture");
    sansInjection(page);
    expect(carburantsPage(O, c({ ...prix, lien: "javascript:alert(3)" }), new Date("2026-10-10T04:00:00Z"))).not.toContain("javascript:");
  });

  it("on the « Y aller » button: the place's name, address and town", () => {
    sansInjection(aller({ nom: t, lat: -21.3, lon: 55.4, adresse: t, ou: t }));
    sansInjection(aller({ nom: t, lat: -21.3, lon: 55.4 }, true));
  });
});

describe("on the fiche of an address and on /antennes, a text read from the sources or typed by the visitor, trapped, never comes out as a tag", () => {
  const t = PIEGE;
  const ailleurs = "javascript:alert(3)";
  const fiche = {
    lieu: { label: t, lon: 55.27, lat: -21.01, precision: t, insee: "97415" },
    avertissement: t,
    altitude_m: 12,
    cadastre: { idu: t, section: t, numero: t, contenance_m2: 612 },
    urbanisme: { zone: t, libelle: t, type: t, document: t, approuve_le: t, voir_le_reglement: ailleurs },
    marche_immobilier: { perimetre: t, depuis: t, maisons: { ventes: t, prix_m2_median: t, prix_median: t }, appartements: { ventes: 2, note: t }, sur_la_voie: { voie: t, note: t } },
    loyers_d_annonce: { commune: "Saint-Paul", maison: { logement: t, loyer_m2_charges_comprises: t, intervalle_95: t } },
    internet_dans_la_commune: { au: t, eligibles_a_la_fibre: t },
    antennes_a_moins_de_500_m: {
      note: t,
      antennes_mobiles: { fichier_du: t, supports: 2, puissance: t, plus_proches: [{ distance_m: t, support_n: t, support: t, hauteur_m: t, operateurs: [{ operateur: t, azimuts: t, systemes: [{ systeme: t, etat: t, mise_en_service: t, azimuts: t }] }] }] },
    },
    couverture_mobile_declaree: { trimestre: t, situation_au: t, note: t, operateurs: [{ operateur: t, internet_4g: t, appels: t }] },
    risques: {
      plans_de_prevention: [{ plan: t, au_point: t, approuve_ou_revise_le: t, voir_sur_la_carte: ailleurs }],
      catastrophes_naturelles: { arretes_dans_la_commune: t, derniers: [{ evenement: t, du: t, au: t }] },
      mouvements_de_terrain_recenses: { nombre: t },
      seisme: t, radon: t, cyclone_et_volcan: t,
    },
    sources: [{ source: t, licence: t }],
  };

  it("on a fiche: the point, the parcel, the PLU, the risks, the sales, the rents, the fibre, the antennas and the coverage", () => {
    const page = terrainPage(O, t, { fiche } as never);
    for (const block of ["Lieu incertain", 'id="h-cadastre"', 'id="h-plu"', 'id="h-risques"', 'id="h-prix"', 'id="h-loyers"', 'id="h-fibre"', 'id="h-antennes"', 'id="h-couverture"', 'id="h-sources"']) expect(page).toContain(block);
    expect(page).not.toContain(ailleurs);
    sansInjection(page);
  });

  it("on a fiche of a commune, a street, the sales not read, and an address not found with its streets of a near name", () => {
    const vague = { ...fiche, cadastre: undefined, risques: undefined, risques_dans_la_commune: { plans_de_prevention: t, seisme: t }, marche_immobilier: t, couverture_mobile_declaree: { note: t, non_calculee: t } };
    delete (vague as Record<string, unknown>).cadastre;
    sansInjection(terrainPage(O, t, { fiche: vague } as never));
    const muette = { ...fiche, marche_immobilier: { secteur: t, sur_la_voie: { voie: t, non_lues: t } } };
    sansInjection(terrainPage(O, t, { fiche: muette } as never));
    const page = terrainPage(O, t, { erreur: { voies_proches: [t] } } as never);
    expect(page).toContain("Voies au nom proche");
    sansInjection(page);
  });

  it("on /antennes: the mobile sites out of service, as the Arcep's file names them", () => {
    const site = { operateur: t, commune: t, insee: "97415", lon: 55.27, lat: -21.01, voix: false, data: false, voix_g: "2", raison: t, debut: "2026-11-20", fin: "2026-11-30" };
    const now = new Date("2026-11-29T06:00:00Z");
    const page = antennesPage(O, { value: { fichier_du: "2026-11-29", lu: now.toISOString(), sites: [site, { ...site, voix: true }] }, fetchedAt: now, stale: false } as never, now);
    expect(page).toContain("Sites mobiles hors service");
    sansInjection(page);
  });

  it("on a fiche: the parcel, the PLU and the sales said by the source in a sentence, the antennas counted in a text, the point found in another commune", () => {
    const muet = `ventes non lues\u00a0: ${t}, heure de La Réunion`;
    const phrases = {
      ...fiche,
      lieu: { ...fiche.lieu, insee: t },
      cadastre: t,
      urbanisme: t,
      marche_immobilier: muet,
      antennes_a_moins_de_500_m: { ...fiche.antennes_a_moins_de_500_m, antennes_mobiles: { ...fiche.antennes_a_moins_de_500_m.antennes_mobiles, supports: t } },
      couverture_mobile_declaree: { note: t, non_calculee: t },
    };
    const page = terrainPage(O, "3 rue de la Gare, 97460 Saint-Paul", { fiche: phrases } as never);
    expect(page).toContain("Lieu incertain");
    sansInjection(page);
    sansInjection(terrainPage(O, t, { fiche: { ...fiche, marche_immobilier: { secteur: muet, sur_la_voie: { voie: t, note: t } } } } as never));
  });
});

describe("on /decheteries and /collecte, a text read from the TCO's or the CASUD's feeds, trapped, never comes out as a tag", () => {
  const t = PIEGE;
  const now = new Date("2026-11-28T08:00:00Z");
  const avis = (sujet: Communique["sujet"]): Communique => ({ titre: t, lien: "javascript:alert(3)", publie: "2026-11-27T06:00:00Z", jusqu_au: "2026-11-30T20:00:00Z", sujet, communes: ["Saint-Paul", t] });

  it("on /decheteries: the skips full and accepted as the staff said, a site not read, and the notices that close a site", () => {
    const [a, b] = DECHETERIES;
    const etats = [
      { lien: a.lien, maj: new Date(now.getTime() - 3600_000).toISOString(), accepte: { [t]: false, [`${t} bis`]: true } },
      { lien: b.lien, maj: "2026-11-20T08:00:00Z", accepte: { [t]: true } },
    ];
    const page = decheteriesPage(O, { value: { etats, avis: [avis("decheterie")], absents: [], sources: [] }, fetchedAt: now, stale: false } as never, now);
    expect(page).toContain("Benne pleine");
    expect(page).not.toContain("javascript:alert(3)");
    sansInjection(page);
  });

  it("on /collecte and a commune's collection page: the TCO's notices of a collection put off", () => {
    for (const commune of [undefined, "Saint-Paul"]) {
      const page = collectePage(O, now, commune, undefined, [avis("collecte")]);
      expect(page).toContain('role="note"');
      expect(page).not.toContain("javascript:alert(3)");
      sansInjection(page);
    }
  });
});

describe("on /sites-sans-reponse, /marches-publics, /chiffres and the feedback form, a text read elsewhere or typed by the visitor, trapped, never comes out as a tag", () => {
  const t = PIEGE;
  const ailleurs = "javascript:alert(3)";
  const now = new Date("2026-11-29T06:00:00Z");
  const T = Math.floor(now.getTime() / 1000);

  it("on /sites-sans-reponse: the site's name, its theme, what is missing and its page", () => {
    const row = (statut: "injoignable" | "bloque" | "revenu", hote: string, extra = {}) => ({
      hote, url: `https://${hote}/`, nom: t, theme: t, manque: t, page: ailleurs, sources: [], statut,
      premier_echec: T - 86_400, dernier_essai: T - 3_600, constat: "delai", revenu_le: null, n403: 0, verifier: null, ...extra,
    });
    const page = sansReponsePage(O, [row("injoignable", "a.re"), row("bloque", "b.re"), row("revenu", "c.re", { revenu_le: T }), row("injoignable", "d.re", { page: null })], T);
    expect(page).toContain("Répondent de nouveau");
    expect(page).not.toContain(`href="${ailleurs}`);
    sansInjection(page);
  });

  it("on /marches-publics: the notice's object, buyer, kinds, commune and link", () => {
    const a = { id: "1", objet: t, acheteur: t, types: [t], parution: "2026-11-20", limite: "2026-12-10", lien: ailleurs, commune: "Saint-Paul" };
    const page = marchesPage(O, { value: { nombre: 2, avis: [a, { ...a, id: "2", commune: undefined, communeAcheteur: t }], sources: [] }, fetchedAt: now, stale: false } as never, now);
    expect(page).toContain("Saint-Paul");
    expect(page).not.toContain(`href="${ailleurs}`);
    sansInjection(page);
  });

  it("on /chiffres: the sources, their producers, licences and domains, and the words of the counts", () => {
    const sources = toutesLesSources();
    const cles = new Set(["nom", "licence", "domaine", "cadence", "la_plus_lue", "compte_le", "incomplet"]);
    const c = piege(chiffres(sources, undefined, now, 31), cles);
    const inv = piege(inventaire(sources), cles).map((d) => ({ ...d, sources: d.sources.map((x) => ({ ...x, producteurs: [t], url: ailleurs })) }));
    const moment = { ...c.en_ce_moment, evenements_deux_semaines: { nombre: 3, compte_le: c.compte_le, incomplet: t } };
    const par_domaine = c.par_domaine.map((d, i) => ({ ...d, producteurs: [t], page: i ? ailleurs : undefined }));
    const page = chiffresPage(O, { ...c, en_ce_moment: moment, licences: { [t]: 1 }, licences_ouvertes: [t], par_domaine } as never, inv);
    expect(page).not.toContain(`href="${ailleurs}`);
    sansInjection(page);
  });

  it("on the feedback form given back: what was typed, its kind and its page", () => {
    sansInjection(avisPage(O, `/meteo${t}`, { message: t, type: t, refus: { issue: "erreur", gardee: true } }));
    sansInjection(avisForm(t, { message: t, type: "manque", refus: { issue: "limite", gardee: true } }));
  });
});

describe("on /calendrier and /feux, a text read elsewhere, trapped, never comes out as a tag", () => {
  const t = PIEGE;
  const now = new Date("2026-10-24T04:00:00Z");

  it("on /calendrier: the holidays, the school breaks and the sun", () => {
    const lu = JSON.parse(readFileSync(new URL("./fixtures/pages/calendrier.json", import.meta.url), "utf8"));
    const value = piege(lu, new Set(["date", "nom", "note", "lieu", "lever", "coucher", "duree_du_jour"]));
    const pause = { nom: t, debut: t, reprise_des_cours: t };
    // A holiday's name and its date trapped one at a time, each first in turn: the next one is said apart.
    const nomPiege = { nom: t, date: "dimanche 1er novembre 2026", dans_jours: 9 }, datePiegee = { nom: "Toussaint", date: t, dans_jours: 19 };
    for (const prochains of [[nomPiege, datePiegee], [datePiegee, nomPiege]]) {
      const page = calendrierPage(O, { value: { ...value, jours_feries: { ...value.jours_feries, aujourd_hui: t, prochains }, vacances_scolaires: { ...value.vacances_scolaires, en_cours: pause, a_venir: [pause], note: t },
        annees_scolaires: [{ annee: t, vacances: [{ nom: t, debut: "2026-10-17", reprise: "2026-11-02" }, { nom: t, debut: "2026-12-19" }] }] }, fetchedAt: now } as never, now);
      expect(page).toContain("Vacances scolaires en cours");
      sansInjection(page);
    }
  });

  it("on /feux: the hot spots' places, satellites and communes, and the closed trails", () => {
    cles({ firms: "key" });
    try {
      const fires = { satellites: [t], muets: [{ nom: t, dernier_jour: "2026-10-20" }], detections: [{ lat: -21.07, lon: 55.38, t: "2026-10-24T02:30:00Z", satellite: t, confiance: "forte", frp_mw: 12, lieu: t, commune: t }], fetchedAt: now };
      const sentiers = { value: { resume: "", fermes_par_commune: [{ commune: t, sentiers_fermes: [{ sentier: t }] }], routes_forestieres_fermees: [], a_savoir: [], sources: [], points: [], suivis: 351, randonnees: [], carte_mise_a_jour: t }, fetchedAt: now, stale: false };
      const page = feuxPage(O, { fires, sentiers } as never, now);
      expect(page).toContain("point chaud détecté");
      sansInjection(page);
    } finally {
      cles({ firms: undefined });
    }
  });
});

describe("on the maps, a key's words and a commune's address, trapped, never come out as a tag", () => {
  const t = PIEGE;

  it("in a map's key: each mark's words, its figure and its colours", () => {
    const formes = ["rond", "pastille", "anneau", "triangle", "point", "aplat"] as const;
    const cles = [...formes.map((forme) => ({ forme, couleur: t, texte: t, encre: t, dit: t })), { forme: "rond" as const, couleur: t, texte: t, grand: true, dit: t }];
    const out = legende(cles);
    expect(out.split(ECHAPPE).length - 1).toBeGreaterThanOrEqual(cles.length * 2);
    sansInjection(out);
  });

  it("in the communes' names: the address of each one's page", () => {
    for (const listed of [false, true]) {
      const out = communeNames(() => t, listed);
      expect(out).toContain(`href="${ECHAPPE}"`);
      sansInjection(out);
    }
  });
});

describe("on the home page's island and /electricite's chart, a text read elsewhere, trapped, never comes out as a tag", () => {
  const t = PIEGE;

  it("on the home page's island: the outings, the stations, the sea, the air, the trails and the roads", () => {
    const now = new Date("2026-11-10T06:30:00Z");
    const cached = <T>(value: T) => ({ value, fetchedAt: new Date("2026-11-10T06:00:00Z"), stale: false }) as never;
    const station = (nom: string, temperature: number, lon: number, lat: number) => ({
      id: nom, nom, source: "meteofrance", lon, lat, altitude_m: 10, time: "2026-11-10T06:00:00Z", stale: false, temperature,
    });
    const stations = [station(`${t} 1`, 24.4, 55.5281, -20.8919), station(`${t} 2`, 15.1, 55.4719, -21.1336), station(`${t} 3`, 10.2, 55.5719, -21.2061)];
    const page = accueilCarte({
      meteo: cached({ stations, toutes: stations, sources: [], indisponibles: [], mer: [{ nom: t, valeur: 26.2, jour: "2026-11-09" }] }),
      air: cached({ communes: [{ commune: "Le Port", niveau: 2, polluants: [t] }], diffusion: t }),
      sentiers: cached({ suivis: 300, points: [{ nom: t, lon: 55.533, lat: -21.06 }], fermes_par_commune: [{ commune: "Salazie", sentiers_fermes: [{ sentier: t }] }], routes_forestieres_fermees: [], routes_points: [] }),
      agenda: cached({ lus_le: "2026-11-10T05:45:00Z", evenements: [{ titre: t, date: "2026-11-10T19:00", commune: "Le Port", source: t }] }),
      volcan: cached({ etat: { niveau_orsec: `Alerte 1 ${t}`, eruption_en_cours: false } }),
    }, now);
    expect(page).not.toBeNull();
    sansInjection(page!);
  });

  it("on /electricite's chart: EDF's time of update", () => {
    const j = { debut: "2026-10-30T21:20:00.000Z", points: [[0, 200, 80, 280], [60, 210, 70, 280]] as [number, number, number, number][], mis_a_jour: `29/11 ${t}` };
    const page = productionChart(j);
    expect(page).toContain("(mise à jour le 29/11 à Fête &lt;script&gt;");
    sansInjection(page);
  });
});

describe("on the home page, the news and the sample exchanges, trapped, never come out as a tag", () => {
  const t = PIEGE;
  const now = new Date("2026-11-10T06:30:00Z");
  const cached = <T>(value: T) => ({ value, fetchedAt: new Date("2026-11-10T06:20:00Z"), stale: false }) as never;

  it("in « En ce moment sur l'île »: each headline's title, medium, communes and address", () => {
    const row = (min: number) => ({ titre: t, media: t, lien: "javascript:alert(3)", publie: new Date(now.getTime() - min * 60_000).toISOString(), il_y_a: `${min} min`, communes: [t] });
    const actualites = cached({ infos: [row(5), row(6)], total: 2, en_direct: [row(1), row(2), row(3), row(4)], prefecture: [], chaud: false, indisponible: [], couverture: "", a_savoir: "", sources: [] });
    const page = homePage("https://rundata.re", { meteo: null, actualites }, now);
    expect(page).toContain("En ce moment sur l'île");
    expect(page).not.toContain('href="javascript:');
    expect(page.split(`${ECHAPPE} · ${ECHAPPE}`).length - 1).toBeGreaterThanOrEqual(3);
    sansInjection(page);
  });

  it("in the sample exchanges: a station, a bus line, an energy source and the volcano's level", () => {
    const station = { id: "x", nom: t, source: "meteofrance", lon: 55.5, lat: -21.1, altitude_m: 10, time: "2026-11-10T06:00:00Z", stale: false, temperature: 12.3, vent_kmh: 10, vent_dir_deg: 90 };
    const depart = { heure: "11:00", dans_min: 30, ligne: t, direction: t, reseau: t, arret: t };
    const live = {
      meteo: cached({ stations: [station], toutes: [station], sources: [], indisponibles: [], mer: [] }),
      bus: cached({ gares: [{ commune: t, arrets: [], departs: [depart, { ...depart, heure: "11:30", dans_min: 60 }] }], reseaux: [], sources: [] }),
      electricite: cached({ production: { heure_mesure: "10/11 10:15", age_min: 15, total_mw: 300, renouvelable_pct: 50, statut: "", parts: [{ filiere: t, mw: 200, part_pct: 66 }, { filiere: t, mw: 100, part_pct: 33 }] } }),
      volcan: cached({ etat: { niveau_orsec: `Alerte 1 ${t}`, eruption_en_cours: false }, seismes: { sous_le_volcan: { "7_jours": 3 }, lus_jusqu_au: t } }),
    };
    const all = demos(live as never, now);
    expect(all.length).toBe(4);
    for (const d of all) {
      const out = `${d.question} ${d.call} ${d.answer}`;
      // The volcano's level is said in small letters (« en alerte 1 »).
      expect(out.toLowerCase(), d.call).toContain(ECHAPPE.toLowerCase());
      expect(out).not.toContain("<script>alert(1)");
      expect(out).not.toContain("<img src=x");
      expect(out).not.toContain(`"du"`);
    }
  });

  it("in the sample exchange on the volcano, during an eruption", () => {
    const live = { volcan: cached({ etat: { niveau_orsec: `Alerte 2 ${t}`, eruption_en_cours: true }, seismes: { sous_le_volcan: { "7_jours": 3 }, lus_jusqu_au: t } }) };
    const volcan = demos(live as never, now).find((d) => d.call.startsWith("volcan"));
    expect(volcan?.answer).toContain(`(niveau ORSEC : Alerte 2 ${ECHAPPE})`);
    expect(volcan?.answer).not.toContain("<script>alert(1)");
  });
});

describe("in the frame of every page and its shared pieces, a text read elsewhere, trapped, never comes out as a tag", () => {
  const t = PIEGE;
  const now = new Date("2026-11-30T10:00:00Z");
  const station = { nom: t, source: "meteofrance", lon: 55.45, lat: -20.9, altitude_m: 120, time: "2026-11-30T09:54:00Z", stale: false, temperature: 25.5 };

  it("in the page's head and footer: its title, description, referrer and feed", () => {
    const head = { title: t, description: t, path: "/x", jsonld: [], referrer: t, rss: { title: t, href: t, hint: t, link: t } };
    const page = layout("https://rundata.re", head as unknown as Parameters<typeof layout>[1], "", "<p>x</p>");
    sansInjection(page);
    // The title, its two copies for the networks, the feed's three words and its link: each escaped where it stands.
    expect(page).toContain(`<title>${ECHAPPE}</title>`);
    expect(page).toContain(`<meta property="og:title" content="${ECHAPPE}">`);
    expect(page).toContain(`<meta name="referrer" content="${ECHAPPE}">`);
    expect(page).toContain(`title="${ECHAPPE}" href="${ECHAPPE}">`);
    expect(page).toContain(`>${ECHAPPE}</a></p>`);
  });

  it("in the list of the stations and a station's line: its name and its commune", () => {
    const amateur = { ...station, source: "meteor_oi", amateur: true as const };
    const list = stationsList([station, amateur] as never, now);
    sansInjection(list);
    expect(list).toContain(`data-n="${ECHAPPE}"`);
    // A Météo-France station whose page the site has: its name, written as its link.
    const lie = stationsList([{ ...station, id: STATIONS[0].id }] as never, now);
    sansInjection(lie);
    expect(lie).toContain(`">${ECHAPPE}<span class="sr"> (station)</span></a></h3>`);
    const item = stationItem(station as never, now);
    sansInjection(item);
    expect(item).toContain(`<h4>${ECHAPPE} <small>`);
  });

  it("in the weather's tile: the names of the coldest and the warmest stations", () => {
    const data = { value: { stations: [station, { ...station, temperature: 30, altitude_m: 10 }], toutes: undefined, mer: [] }, fetchedAt: now, stale: false };
    const tile = meteoLive(data as never, now)!;
    expect(tile.detail).toContain(ECHAPPE);
    expect(tile.detail).not.toContain("<script>alert(1)");
  });

  it("in the vigilance's tile: the zone a bulletin names", () => {
    const v = { emise: "2026-11-30T09:00:00Z", zones: { [t]: { 4: [{ couleur: 3, debut: "2026-11-30T08:00:00Z", fin: "2026-11-30T20:00:00Z" }] } }, suivi: [] };
    const tile = vigilanceLive({ value: v, fetchedAt: now, stale: false } as never, now)!;
    expect(tile.detail).toContain("Fête &lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(2)&gt; &quot;du&quot; l&#39;île &amp; co)");
    expect(tile.detail).not.toContain("<script>alert(1)");
  });

  it("in an address written out and a button that copies a text", () => {
    const lien = lienAdresse("https://rundata.re/x", t);
    expect(lien).toContain(`aria-label="${ECHAPPE}"`);
    // The address itself too: a quote in it never closes the attribute.
    expect(lienAdresse(`https://rundata.re/x?q=${t}`, "rundata.re")).toContain(`href="https://rundata.re/x?q=${ECHAPPE}"`);
    expect(lien).not.toContain("<script>alert(1)");
    const bouton = copies(t, t, t);
    expect(bouton).toBe(` data-copie="${ECHAPPE}" data-ok="${ECHAPPE}" data-non="${ECHAPPE}"`);
  });
});
