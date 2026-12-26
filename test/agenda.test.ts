import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_BUDGET, SCHEDULED_BUDGET, count, counted, left, scheduled } from "../src/budget.js";
import { Cache, MemoryStore, TieredStore, type CacheEntry } from "../src/cache.js";
import { ACTUS_MAIRIES, AGENDAS, CIREST, SAINT_DENIS_OPENAGENDA, servis, COVERED, DEPARTEMENT_AGENDA, DEPARTEMENT_PAGES, LIGUE_VOLLEY, OTI_EST, SOURCES_LUES, SPORTSREGIONS, communeOf, departementFiche, departementListe, parseCirest, parseDepartement, parseDrupalNews, programmeSportif, programmesSportifs, datesIn, lead, parseBrasPanon, finEtangSale, ETANG_SALE_PAGES, parseEtangSale, parseIntraMuros, parseOpenAgenda, parseOtiEst, parsePetiteIle, parseRss, parseSaintBenoit, parseSalazie, parseSalazieNews, parseSpipNews, parseSportsregions, parseTribe, lieuDit, matchsLigue, tribeUrl, parseWpNews, salazieItems, toLocal } from "../src/providers/agenda.js";
import { annonceEvenement, extrait, premiere } from "../src/providers/agenda-mots.js";
import { parseBisik, SOURCE as SALLES_SOURCE } from "../src/providers/salles.js";
import { ID as CONNECTEURS_ID } from "../src/providers/agenda-connecteurs.js";
import { ID as PROPOSITIONS_ID } from "../src/providers/agenda-propositions.js";
import { agenda, AGENDAS_LUS, COUVERTURE, COUVERTURE_OUTIL, MAIRIES_ACTUALITES, type EventRow, ficheDe, LISTED_OUTIL, gather, inPeriod, MAIRIES_LUES, matcher, order, periode, plannedDue, refreshPlanned, repris, rienAnnonce, sourcesServies, when, MARCHES_REGULIERS, longRun, nombreDuJour, occurrences, parJour } from "../src/tools/agenda.js";
import { FICHE_REUNION_FR, mentionReunionFr, noteReunionFr, RESUME_REUNION_FR } from "../src/tools/non-repris.js";
import { handle } from "../src/app.js";
import { buildAgenda } from "../src/web/data.js";
import { agendaHours, agendaPage } from "../src/web/agenda.js";
import { CSS } from "../src/web/style.js";
import { mesure } from "../src/web/mesure.js";
import { SOURCE_REVISION } from "../src/web/revisions.js";
import { withVide } from "../src/vide.js";
import { withLectures } from "../src/lectures.js";
import { fraicheur } from "../src/tools/fraicheur.js";
import { localTime } from "../src/geo.js";
import { communeEvents } from "../src/web/liens.js";
import { pageOf } from "../src/web/places.js";

// « 2026-10-24T12:05 » → « le 24/10 à 12:05 », the form of the reads.
const leLocal = (l: string) => `le ${l.slice(8, 10)}/${l.slice(5, 7)} à ${l.slice(11, 16)}`;

// The communes' sites read, as once they have agreed (test/autorisations.test.ts for what is said until then): AGENDAS too,
// made when agenda.ts loads.
await vi.hoisted(async () => (await import("./autorisees.js")).chargeesToutesAccordees());

// The agendas on Saturday 24/10/2026 in the morning: the Fête de l'ail at Petite-Île (23 to 25), a concert tonight at
// Les Trois-Bassins, the Dragon Boat festival tomorrow at Le Port, the Koupe Kartié next Saturday at Saint-Gilles.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/agenda/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-24T04:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());
// The same, with the copies of Le Séchoir, L'Étang-Salé, Sainte-Marie and the Théâtre Luc Donat, which only the scheduled
// event reads, written by it: as a view read them before, its other agendas left without a copy.
const plannedCache = async (c = cache(), at = NOW) => {
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (/lesechoir|letangsale|ville-saintemarie\.re\/wp-json\/tribe|theatrelucdonat/.test(url) ? real(url, init) : Promise.resolve(new Response("", { status: 503 }))));
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await refreshPlanned(c, at);
  } finally {
    err.mockRestore();
    vi.stubGlobal("fetch", real);
  }
  return c;
};

const bytes = (f: string) => readFileSync(new URL(`./fixtures/agenda/${f}`, import.meta.url));

function file(url: string, form?: string): string | undefined {
  // The pages of two of the shows on both TÉAT stages; the others do not answer.
  if (url.includes("yannick-noah")) return "teat_yannick-noah.html";
  if (url.includes("seetickets.fr/booder")) return "seetickets_booder.html";
  if (url.endsWith("teat.re/programmation/")) return form?.includes("Plein") ? "teat_plein-air.html" : "teat_champ-fleuri.html";
  if (url.includes("citedesarts")) return url.includes("debut_programmation") ? "citedesarts_2.html" : "citedesarts_1.html";
  if (url.includes("kabardock")) return "kabardock.html";
  if (url.includes("bisik")) return "bisik.html";
  if (url.includes("theatrelucdonat")) return url.endsWith("/prog") ? "luc-donat-saison.html" : "luc-donat.html";
  if (url.includes("cdnoi")) return "cdnoi.html";
  if (url.includes("lespas")) return "lespas.html";
  if (url.includes("lesechoir")) return "sechoir.json";
  if (url.includes("saint-andre")) return "rss_saint-andre.xml";
  // Saint-Paul's export, read alone: its API answers 404 since 06/11/2026.
  if (url.includes("mairie-saintpaul")) return "ics_saint-paul.ics";
  if (url.includes("ville-port")) return "tribe_le-port.json";
  if (url.includes("trois-bassins")) return "tribe_trois-bassins.json";
  if (url.includes("lrvb.re")) return "tribe_lrvb.json";
  if (url.includes("saintphilippe.re")) return "actus_saint-philippe.json";
  if (url.includes("ville-cilaos.fr")) return "actus_cilaos.json";
  // Sainte-Marie and Salazie on Sunday 25/10/2026 at 22:03: nothing to come, in their agendas as in their news.
  if (url.includes("ville-saintemarie.re/wp-json/tribe")) return "tribe_sainte-marie.json";
  if (url.includes("ville-saintemarie.re/wp-json/wp")) return "actus_sainte-marie.json";
  if (url.includes("ville-salazie.fr/category/10-agenda")) return "salazie_agenda.html";
  if (url.includes("ville-salazie.fr/category/actualites")) return "salazie_actus.html";
  if (url.includes("saintjoseph.re")) return "rss_saint-joseph.xml";
  if (url.includes("letampon")) return "rss_le-tampon.xml";
  // Saint-Denis's and Saint-Pierre's news, read on 20/11/2026 at 03:16.
  if (url.includes("saintdenis.re")) return "rss_saint-denis.xml";
  if (url.includes("saintpierre.re")) return "rss_saint-pierre.xml";
  if (url.includes("saintlouis.re/actualites")) return "rss_saint-louis-actus.xml";
  if (url.includes("saintlouis")) return "rss_saint-louis.xml";
  if (url.includes("saintleu.re")) return "actus_saint-leu.json";
  if (url.includes("plainedespalmistes.fr/wp-json/wp/v2/agenda")) return "agenda_plaine-des-palmistes.json";
  if (url.includes("plainedespalmistes.fr/wp-json/wp/v2/actus")) return "actus_plaine-des-palmistes.json";
  if (url.includes("lapossession")) return "rss_la-possession.xml";
  // L'Étang-Salé's list, and the pages of three of its events over a period, read on 06/11/2026; the others do not answer.
  if (url.includes("letangsale")) return url.includes("?limit=") ? "etang-sale.html" : /\/(758|769|773)-/.exec(url) ? `etang-sale_${/\/(758|769|773)-/.exec(url)![1]}.html` : undefined;
  if (url.includes("petite-ile")) return "petite-ile.html";
  if (url.includes("braspanon")) return url.endsWith("/2026/11") ? "bras-panon_2026-11.html" : url.endsWith("/2026/10") ? "bras-panon_2026-10.html" : undefined;
  if (url.includes("saint-benoit")) return "saint-benoit.html";
  if (url.includes("reunionest")) return "oti-est.html";
  // The CIREST's articles naming a médiathèque, and the Département's agenda with the pages of its two events, read on
  // 31/10/2026 at 15:40 and 15:47.
  if (url.includes("cirest.fr")) return "cirest_mediatheques.json";
  // The TCO's agenda, its first page read on 24/11/2026 at 23:23.
  if (url.includes("tco.re")) return "agenda-tco-2411.html";
  if (url.includes("departement974.fr/agenda/")) return `departement_${url.split("/agenda/")[1]}.html`;
  if (url.endsWith("departement974.fr/agenda")) return "departement_agenda.html";
  // Azenda.re's feed and the page of one of its announcements, read on 03/12/2026 at 10:13 and 10:16.
  if (url === "https://azenda.re/feed/") return "azenda-feed.xml";
  // Its other announcements' pages, not read that day: the same page, so that a reading of the scheduled event lands.
  if (url.startsWith("https://azenda.re/")) return "azenda-christophe-zoogones.html";
  if (url.includes("50316469")) return "openagenda_cinor.json";
  if (url.includes("32570974")) return "openagenda_otnord.json";
  if (url.includes("88167337")) return "openagenda_saint_denis-3011.json";
  // The clubs' calendar on Sunday 25/10/2026: four pages.
  if (url.includes("sportsregions")) return `sportsregions_${/[?&]page=(\d+)/.exec(url)?.[1] ?? "1"}.html`;
}
const PORTAIL = "https://portail.sportsregions.fr/reunion/calendrier-clubs-sportifs-en-reunion";
/** One club event in the portal's JSON-LD, as its pages write it. */
const ld = (name: string, startDate: string, club: string, postalCode = "97410", url = `https://club.example/evenements/${encodeURIComponent(name)}-${startDate}`) =>
  `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "SportsEvent", name, startDate, endDate: startDate.slice(0, 10), location: { "@type": "Place", name: club, address: { "@type": "PostalAddress", addressLocality: "SAINT PIERRE", postalCode } }, organizer: { "@type": "SportsOrganization", name: club }, sport: "Badminton", url })}</script>`;

describe("the dates of an event", () => {
  it("say both years when a period runs over two, and none otherwise", () => {
    expect(when({ debut: "2026-05-23", fin: "2027-05-22" })).toBe("du samedi 23/05/2026 au samedi 22/05/2027");
    expect(when({ debut: "2026-12-31T21:00", fin: "2027-01-01T04:00" })).toBe("du jeudi 31/12/2026 à 21:00 au vendredi 01/01/2027 à 04:00");
    expect(when({ debut: "2026-10-29", fin: "2026-11-02" })).toBe("du jeudi 29/10 au lundi 02/11");
    expect(when({ debut: "2026-10-30T20:00" })).toBe("vendredi 30/10 à 20:00");
  });
});

describe("agenda", () => {
  let down: RegExp | undefined;
  // Hosts that answer 404: a site that answers, our read refused.
  let refused: RegExp | undefined;
  let asked: string[];
  let read: string[];
  beforeEach(() => {
    down = undefined;
    refused = undefined;
    asked = [];
    read = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      asked.push(new Headers(init?.headers).get("User-Agent") ?? "");
      read.push(String(url));
      if (refused?.test(new URL(url).hostname)) return new Response("", { status: 404 });
      const f = file(url, typeof init?.body === "string" ? init.body : undefined);
      return f && !down?.test(url) ? new Response(bytes(f)) : new Response("", { status: 503 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reads the dates written in a text", () => {
    const pub = new Date("2026-10-01T08:00:00Z");
    expect(datesIn("Du 5 au 10 octobre 2026, la Semaine Bleue", pub)).toEqual([{ debut: "2026-10-05", fin: "2026-10-10" }]);
    expect(datesIn("Les 5, 12, 19 et 26 octobre 2026 Permanences", pub).map((s) => s.debut)).toEqual(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"]);
    expect(datesIn("Dimanche 4 octobre 2026 … ce Dimanche 4 octobre 2026, de 6h à 14h, pour une", pub)).toEqual([{ debut: "2026-10-04T06:00", fin: "2026-10-04T14:00" }]);
    expect(datesIn("19 et 20 désanm : Fèt Kaf", new Date("2025-12-19T09:00:00Z")).map((s) => s.debut)).toEqual(["2025-12-19", "2025-12-20"]);
    expect(datesIn("les vendredi 18 et samedi 19 septembre 2026", pub).map((s) => s.debut)).toEqual(["2026-09-18", "2026-09-19"]);
    expect(datesIn("du 30 octobre au 2 novembre", pub)).toEqual([{ debut: "2026-10-30", fin: "2026-11-02" }]);
    // Announced in December for early January: next year.
    expect(datesIn("3 janvier : bal", new Date("2026-12-20T08:00:00Z"))).toEqual([{ debut: "2027-01-03" }]);
    expect(datesIn("Rien de daté ici", pub)).toEqual([]);
  });

  it("reads a start time alone after the day, and no hour but a start's (Le Tampon, 24/11/2026)", () => {
    const pub = new Date("2026-11-10T08:00:00Z");
    expect(datesIn("le samedi 28 novembre 2026, sur deux sites. SIDR des 400 : à partir de 8h, sous le chapiteau", pub)).toEqual([{ debut: "2026-11-28T08:00" }]);
    expect(datesIn("Vendredi 27 novembre 2026 dès 19h30 au kiosque", pub)).toEqual([{ debut: "2026-11-27T19:30" }]);
    expect(datesIn("Concert le 27 novembre 2026 à 20h", pub)).toEqual([{ debut: "2026-11-27T20:00" }]);
    // A span still wins, as before; a number of hours or a range of days has no start time.
    expect(datesIn("Samedi 28 novembre 2026, à partir de 8h, de 9h à 12h", pub)).toEqual([{ debut: "2026-11-28T09:00", fin: "2026-11-28T12:00" }]);
    expect(datesIn("Du 24 au 28 novembre 2026 à partir de 8h", pub)).toEqual([{ debut: "2026-11-24", fin: "2026-11-28" }]);
    expect(datesIn("Samedi 28 novembre 2026 : 24h de la BD", pub)).toEqual([{ debut: "2026-11-28" }]);
  });

  it("keeps the hours a mairie typed, whatever time zone its site claims", () => {
    // Saint-Paul's site says Europe/Paris; its page shows « 8h00 » for these morning sessions.
    const [e] = parseTribe(JSON.parse(fixture("tribe_saint-paul.json")), "Mairie de Saint-Paul", "Saint-Paul");
    expect(e.seances).toEqual([{ debut: "2026-10-27T08:00", fin: "2026-10-27T12:00" }]);
    expect(communeOf("TROIS BASSINS")).toBe("Les Trois-Bassins");
    expect(communeOf("St Paul")).toBe("Saint-Paul");
  });

  it("places a show without a venue in its field where its text says, not at the site's own hall", () => {
    // Le Séchoir's evening session of « Bouches Cousues », 05/11/2026: no venue in the API, the Théâtre des Sables in the text.
    const read = parseTribe(JSON.parse(fixture("sechoir.json")), "Le Séchoir", "Saint-Leu", "Le Séchoir");
    const evening = read.find((e) => /BOUCHES COUSUES/i.test(e.titre) && e.seances[0].debut.endsWith("T20:00"))!;
    expect(evening).toMatchObject({ lieu: "Théâtre des Sables", commune: "L'Étang-Salé" });
    // A venue in its field is kept (Le K, Saint-Leu).
    expect(read.filter((e) => e.lieu?.startsWith("Le K"))).not.toHaveLength(0);
    expect(read.filter((e) => e.lieu?.startsWith("Le K")).every((e) => e.commune === "Saint-Leu")).toBe(true);
    expect(lieuDit("Jeudi 05 novanm à 20h Théâtre des Sables (L’Étang-Salé) 1h Tout public")).toEqual({ lieu: "Théâtre des Sables", commune: "L'Étang-Salé" });
    expect(lieuDit("Concert à 20h au kiosque (gratuit)")).toBeUndefined();
    expect(lieuDit("Un spectacle (L'Étang-Salé) à voir")).toBeUndefined();
  });

  it("reads the matches the volley league's weekend text lists, each under its pool, and none from another text", () => {
    // The league's championships of 06-07/11/2026 (one event, no organizer nor venue).
    const [e] = parseTribe(JSON.parse(fixture("lrvb_championnats.json")), LIGUE_VOLLEY.nom, undefined);
    expect(e.matchs).toHaveLength(22);
    expect(e.matchs).toContainEqual({ poule: "R1F", date: "2026-11-06T20:30", domicile: "TGV", exterieur: "VBC SD", gymnase: "12 ÈME KM" });
    expect(e.matchs).toContainEqual({ poule: "R1F", date: "2026-11-07T20:30", domicile: "VBC ST LEU", exterieur: "RCO", gymnase: "CENTRE VILLE" });
    expect(new Set(e.matchs!.map((m) => m.poule)).size).toBeGreaterThan(1);
    // A match before any pool, and another event's text: none.
    expect(matchsLigue("Samedi 07/11/26 à 20:30 — VBC ST LEU // RCO au gymnase: CENTRE VILLE")).toEqual([]);
    expect(matchsLigue("Concert du King, vendredi 06/11/26 à 20:30 au kiosque")).toEqual([]);
    const other = parseTribe(JSON.parse(fixture("sechoir.json")), "Le Séchoir", "Saint-Leu", "Le Séchoir");
    expect(other.every((x) => x.matchs === undefined)).toBe(true);
  });

  it("asks a WordPress agenda for the events ending from today on: the day before, as the API ignores the time", async () => {
    // The API rounds `ends_after` to 23:59:59 of the day it is given: with today, a show ending tonight was left out.
    // The day before, La Réunion's, in the morning as in the evening (01:30 and 21:30 there on Thursday 05/11/2026).
    const tail = "&end_date=2026-12-20&per_page=50";
    expect(tribeUrl("https://www.lesechoir.com", new Date("2026-11-04T21:30:00Z"))).toBe(`https://www.lesechoir.com/wp-json/tribe/events/v1/events?ends_after=2026-11-04${tail}`);
    expect(tribeUrl("https://www.lesechoir.com", new Date("2026-11-05T17:30:00Z"))).toBe(`https://www.lesechoir.com/wp-json/tribe/events/v1/events?ends_after=2026-11-04${tail}`);
    // Still Wednesday 04/11 at 23:30 in La Réunion (19:30 UTC): the day before is Tuesday.
    expect(tribeUrl("https://www.lesechoir.com", new Date("2026-11-04T19:30:00Z"))).toContain("ends_after=2026-11-03&");
    const at = new Date("2026-11-05T03:30:00Z");
    const url = tribeUrl("https://lrvb.re", at);
    expect(url).toBe("https://lrvb.re/wp-json/tribe/events/v1/events?ends_after=2026-11-04&end_date=2026-12-20&per_page=50");
    expect(url).not.toContain("start_date");
    // The league's site as it answers that query: its championships from 04/11 18:00 to 07/11 23:00, with their matches.
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => (urls.push(String(u)), String(u).includes("ends_after=") ? new Response(bytes("lrvb_championnats.json")) : new Response("", { status: 503 })));
    const got = await LIGUE_VOLLEY.load(new Cache(new MemoryStore(), () => at.getTime()), at);
    expect(urls).toEqual([url]);
    expect(got.value).toHaveLength(1);
    expect(got.value[0].seances[0]).toEqual({ debut: "2026-11-04T18:00", fin: "2026-11-07T23:00" });
    expect(got.value[0].matchs).toContainEqual({ poule: "R1F", date: "2026-11-06T20:30", domicile: "TGV", exterieur: "VBC SD", gymnase: "12 ÈME KM" });
  });

  it("shows a WordPress agenda's show of tonight until it is over, and no session already over today", () => {
    // Le Séchoir as read on 05/11/2026: « Bouches Cousues » at 13:30 for schools (left out) and at 20:00 for all.
    const read = parseTribe(JSON.parse(fixture("sechoir.json")), "Le Séchoir", "Saint-Leu", "Le Séchoir");
    const bouches = read.filter((e) => /BOUCHES COUSUES/i.test(e.titre));
    expect(bouches.map((e) => e.seances[0].debut)).toEqual(["2026-11-05T20:00"]);
    const today = (utc: string) => inPeriod(bouches[0], periode("aujourd'hui", new Date(utc)), new Date(utc));
    // 16:00, 20:30 and 21:30 in La Réunion.
    expect(today("2026-11-05T12:00:00Z")).toEqual([{ debut: "2026-11-05T20:00", fin: "2026-11-05T21:00" }]);
    expect(today("2026-11-05T16:30:00Z")).toHaveLength(1);
    expect(today("2026-11-05T17:30:00Z")).toEqual([]);
    // An event over before today, as the site may still send it: never shown.
    const past = read.find((e) => /TAN ROUGE/i.test(e.titre))!;
    const now = new Date("2026-11-05T12:00:00Z");
    expect(inPeriod(past, periode(undefined, now), now)).toEqual([]);
  });

  it("counts an event of several days on each of its days, those of more than a week apart, as the pages count", async () => {
    // Saturday 24/10/2026 at 08:00: the weekend is Saturday and Sunday.
    const r = body(await agenda(cache(), undefined, "ce_week_end", undefined, NOW, 300));
    const rows: EventRow[] = r.evenements;
    expect(rows).toHaveLength(r.nombre);
    const jours = parJour(rows, "2026-10-24", "2026-10-25");
    // The fixture's weekend, its figures written out: a rule changed in the tool and its pages is seen here.
    expect(r.par_jour.jours).toEqual([
      { jour: "samedi 24/10", nombre: 16, aussi_en_cours: 7 },
      { jour: "dimanche 25/10", nombre: 4, aussi_en_cours: 7 },
    ]);
    expect(jours.map(nombreDuJour)).toEqual([16, 4]);
    expect(r.par_jour.a_savoir).toContain("compte pour chacun de ses jours");
    // What runs over both days is counted on the Sunday too, not only on the day it begins.
    const both = rows.filter((e) => occurrences(e).some((o) => o.du <= "2026-10-24" && o.au >= "2026-10-25" && !longRun(o)));
    expect(both.length).toBeGreaterThan(0);
    expect(both.every((e) => jours[1].evenements.some((x) => x.r === e))).toBe(true);
    expect(jours[1].aussi.length + jours[0].aussi.length).toBeGreaterThan(0);
    // A single day has no days to count.
    expect(body(await agenda(cache(), undefined, "aujourd_hui", undefined, NOW)).par_jour).toBeUndefined();
  });

  it("keeps a venue's position when a WordPress agenda gives one, and only the pages' copies carry it", async () => {
    const site = JSON.parse(fixture("tribe_saint-paul.json"));
    const at = (v: object) => parseTribe({ events: [{ ...site.events[0], venue: { venue: "Complexe sportif de Plateau Caillou", city: "Saint-Paul", ...v } }] }, "Mairie de Saint-Paul", "Saint-Paul")[0];
    expect([at({ geo_lat: -21.02965, geo_lng: 55.2697 }), at({ geo_lat: "-21.02965", geo_lng: "55.2697" })].map((e) => [e.lat, e.lon])).toEqual([[-21.02965, 55.2697], [-21.02965, 55.2697]]);
    // Not given, empty, or not on the island: none.
    for (const v of [{}, { geo_lat: "", geo_lng: "" }, { geo_lat: 0, geo_lng: 0 }, { geo_lat: 48.85, geo_lng: 2.35 }]) expect(at(v)).not.toHaveProperty("lat");
    // The CINOR's OpenAgenda gives each place's, La Possession's RSS some (its site read here as once it agrees): never
    // in the tool's answer, in the copy of /evenements.
    expect(JSON.stringify(body(await agenda(cache(), undefined, undefined, undefined, NOW)))).not.toContain('"position"');
    const copy = await buildAgenda(cache(), NOW);
    const placed = (copy.evenements ?? []).filter((r) => r.position);
    expect(placed.length).toBeGreaterThan(0);
    expect(new Set(placed.map((r) => r.publie_par))).toEqual(new Set(["CINOR", "Ville de La Possession"]));
    expect(placed.every((r) => r.position!.lat < -20.8 && r.position!.lon > 55.15)).toBe(true);
  });

  it("reads the volley league's tournaments, their place « à venir » as the league says", async () => {
    const { value } = await LIGUE_VOLLEY.load(cache(), NOW);
    expect(value.map((e) => [e.titre, e.seances, e.lieu, e.commune, e.publie_par])).toEqual([
      ["King Saison 6 Solo étape 2", [{ debut: "2026-11-01" }], "lieu à venir (voir la page de la Ligue)", undefined, "Ligue réunionnaise de volley-ball"],
      ["Green 3X3 Etape 4", [{ debut: "2026-11-08" }], "lieu à venir (voir la page de la Ligue)", undefined, "Ligue réunionnaise de volley-ball"],
      ["King Saison 6 Duo étape 2", [{ debut: "2026-12-06" }], "lieu à venir (voir la page de la Ligue)", undefined, "Ligue réunionnaise de volley-ball"],
    ]);
    expect(value[0].lien).toBe("https://lrvb.re/calendrier2/king-saison-6-solo-etape-2/");
    // An agenda of the whole island: it covers no commune.
    expect(AGENDAS).toContain(LIGUE_VOLLEY);
    expect(COVERED).not.toContain(undefined);
  });

  // 26/12/2026: petite-ile.re did not answer from 24/12 at 16:11. Its agenda, read at the question, served its copy for 47
  // hours: /evenements said « d'après les agendas lus le 24/12 à 16:11 », the tool dated its answer by it, and neither
  // named it among the agendas without a recent read.
  it("names an agenda read at the question whose readings fail since its copy, and leaves its time out of the answer's", async () => {
    let t = NOW.getTime();
    const store = new MemoryStore();
    const at = () => new Cache(store, () => t);
    // The scheduled event's agendas, never read here, are named whatever happens: only Petite-Île's line is looked at.
    const petite = (b: { non_lus?: string[] }) => (b.non_lus ?? []).filter((x) => x.startsWith("Ville de Petite-Île"));
    expect(petite(body(await agenda(at(), "Petite-Île", undefined, undefined, NOW)))).toEqual([]);
    t += 47 * 3600_000;
    down = /petite-ile/;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const later = new Date(t);
      const said = "Ville de Petite-Île : lu le 24/10 à 08:00, sans succès depuis (dernier essai le 26/10 à 07:00)";
      const b = body(await agenda(at(), "Petite-Île", undefined, undefined, later));
      expect(petite(b)).toEqual([said]);
      expect(b.resume).toContain("sans lecture récente : Ville de Petite-Île, lu le 24/10 à 08:00, sans succès depuis (dernier essai le 26/10 à 07:00)");
      // Its events still given, the answer dated by the agendas read since.
      expect(b.evenements.some((e: { publie_par: string }) => e.publie_par === "Ville de Petite-Île")).toBe(true);
      const copy = await buildAgenda(at(), later);
      expect(copy.lus_le).toBe(later.toISOString());
      const html = agendaPage("https://rundata.re", { value: copy, fetchedAt: later, stale: false }, later);
      expect(html).toContain("Ville de Petite-Île, lu le 24/10 à 08:00, sans succès depuis (dernier essai le 26/10 à 07:00)");
      expect(html).toContain("Agendas sans lecture récente : ");
      expect(html).not.toContain("agendas lus le 24/10 à 08:00");
      // Read again: no longer said.
      down = undefined;
      t += 3600_000;
      expect(petite(body(await agenda(at(), "Petite-Île", undefined, undefined, new Date(t))))).toEqual([]);
    } finally {
      err.mockRestore();
      log.mockRestore();
    }
  });

  describe("an agenda read by the scheduled event (the volley league)", () => {
    let urls: string[];
    let league: () => Response;
    const KING = "King Saison 6 Solo étape 2";
    // The mairies' news, read by the scheduled event too, and Salazie's agenda before the league: their sites answer.
    const MAIRIES = ["saint_philippe", "cilaos", "saint_joseph", "saint_denis", "saint_pierre", "saint_louis_actus", "saint_leu", "plaine_des_palmistes_agenda", "plaine_des_palmistes_actus", "sainte_marie_actus", "salazie_actus"];
    const titles = (b: { evenements?: { titre: string }[] }) => (b.evenements ?? []).map((e) => e.titre);
    const entry = async (store: MemoryStore) => ((await store.get("agendas:planifies"))?.value as Record<string, CacheEntry> | undefined)?.["agenda:lrvb"];
    const isLeague = (u: string) => new URL(u).hostname === "lrvb.re";
    beforeEach(() => {
      urls = [];
      league = () => new Response(bytes("tribe_lrvb.json"));
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        urls.push(url);
        if (isLeague(url)) return league();
        const f = file(url, typeof init?.body === "string" ? init.body : undefined);
        return f ? new Response(bytes(f)) : new Response("", { status: 503 });
      });
    });

    it("is read there only, once an hour, and its copy served to the questions for 48 hours", async () => {
      let t = NOW.getTime();
      const store = new MemoryStore();
      const at = () => new Cache(store, () => t);
      // A question never reads it, and says it has not been read yet while there is no copy (just put online).
      const before = body(await agenda(at(), undefined, undefined, undefined, NOW));
      expect(urls.some(isLeague)).toBe(false);
      expect(before.indisponible).toBeUndefined();
      expect(before.non_lus).toContain("Ligue réunionnaise de volley-ball : première lecture dans quelques minutes");
      expect(titles(before)).not.toContain(KING);
      expect(await refreshPlanned(at(), NOW)).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "etang_sale", "cirest", "cirest_evenements", "tco", "departement", "azenda", "lrvb", ...MAIRIES, "sportsregions", "luc_donat"], gardes: [], reportes: [], trop_vieilles: [] });
      expect(urls.filter(isLeague)).toHaveLength(1);
      // Another isolate serves it, with the time it was read.
      const after = body(await agenda(at(), undefined, undefined, "King", NOW));
      expect(after.evenements.find((e: { titre: string }) => e.titre === KING)).toMatchObject({ lieu: "lieu à venir (voir la page de la Ligue)", lu_le: expect.stringContaining("08:00") });
      // Not again within the hour.
      t += 30 * 60_000;
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: [], gardes: [], reportes: [], trop_vieilles: [] });
      expect(urls.filter(isLeague)).toHaveLength(1);
      const read = body(await agenda(at(), undefined, undefined, undefined, NOW));
      expect(read.non_lus).toBeUndefined();
      expect(read.resume).not.toContain("sans lecture récente");
      // Past 48 hours unread, it is not served any more, and said with the time of its last reading, never left out.
      t = NOW.getTime() + 49 * 3600_000;
      const late = body(await agenda(at(), undefined, undefined, "King", new Date(t)));
      expect(titles(late)).not.toContain(KING);
      expect(late.indisponible).toBeUndefined();
      const since = `dernière lecture ${leLocal(toLocal(NOW.toISOString()))}`;
      expect(late.non_lus).toContain(`Ligue réunionnaise de volley-ball : ${since}`);
      // In the summary, only a commune's own: the whole island's are in the field.
      expect(late.resume).not.toContain("sans lecture récente");
      // For a commune: its own agendas, said in the summary too, and those of the whole island, not the other communes'.
      const leu = body(await agenda(at(), "Saint-Leu", undefined, undefined, new Date(t)));
      expect(leu.non_lus).toEqual(expect.arrayContaining([`Le Séchoir : ${since}`, `Ville de Saint-Leu : ${since}`, `Ligue réunionnaise de volley-ball : ${since}`]));
      expect(leu.non_lus.some((x: string) => x.startsWith("Ville de Saint-Louis"))).toBe(false);
      // Le Séchoir, in Saint-Leu, read by the scheduled event as well, and the TCO's agenda, which covers it.
      expect(leu.resume).toContain(`sans lecture récente : Le Séchoir, ${since}\u00a0; Agenda des manifestations de l'Ouest (TCO), ${since}\u00a0; Ville de Saint-Leu, ${since} (voir non_lus).`);
      // La Plaine-des-Palmistes' agenda and news, one source name: named once.
      const plaine = body(await agenda(at(), "La Plaine-des-Palmistes", undefined, undefined, new Date(t)));
      expect(plaine.non_lus.filter((x: string) => x.startsWith("Ville de La Plaine-des-Palmistes"))).toHaveLength(1);
    });

    it("is not served from a copy read under another revision of its source, and read again at the next scheduled event", async () => {
      let t = NOW.getTime();
      const store = new MemoryStore();
      // The Worker's caches carry the code's version: the copies are stamped with their source's revision.
      const at = () => new Cache(store, () => t, false, undefined, "2.0.0");
      await refreshPlanned(at(), NOW);
      const n = SOURCE_REVISION["agenda:lrvb"] ?? SOURCE_REVISION.agenda;
      expect((await entry(store))?.version).toBe(`source-${n}`);
      // The copy as the code before the one that raised the revision left it, half an hour ago.
      const bundle = (await store.get("agendas:planifies"))!;
      const stale = { ...(bundle.value as Record<string, CacheEntry>)["agenda:lrvb"], version: `source-${n - 1}` };
      await store.put("agendas:planifies", { ...bundle, value: { ...(bundle.value as Record<string, CacheEntry>), "agenda:lrvb": stale } });
      t += 30 * 60_000;
      expect(titles(body(await agenda(at(), undefined, undefined, "King", new Date(t))))).not.toContain(KING);
      // Within the hour, only it is read again; then served.
      expect((await refreshPlanned(at(), new Date(t))).lus).toEqual(["lrvb"]);
      expect((await entry(store))?.version).toBe(`source-${n}`);
      expect(titles(body(await agenda(at(), undefined, undefined, "King", new Date(t))))).toContain(KING);
    });

    it("says its last reading failed, and when, when it has no copy to keep", async () => {
      const store = new MemoryStore();
      const at = () => new Cache(store, () => NOW.getTime());
      league = () => new Response("", { status: 503 });
      expect((await refreshPlanned(at(), NOW)).gardes).toEqual(["lrvb"]);
      const b = body(await agenda(at(), undefined, undefined, undefined, NOW));
      expect(b.non_lus).toEqual([`Ligue réunionnaise de volley-ball : dernière lecture sans succès (${leLocal(toLocal(NOW.toISOString()))})`]);
    });

    it("marks a reading refused (404) as a site that answers but is not read, a 503 as one without answer (01/12/2026)", async () => {
      const failure = async (store: MemoryStore) => ((await store.get("agendas:planifies"))?.value as Record<string, CacheEntry>)["echec:lrvb"]?.value;
      const store = new MemoryStore();
      const at = () => new Cache(store, () => NOW.getTime());
      league = () => new Response("", { status: 404 });
      expect((await refreshPlanned(at(), NOW)).gardes).toEqual(["lrvb"]);
      expect(await failure(store)).toBe("illisible");
      const b = body(await agenda(at(), undefined, undefined, undefined, NOW));
      expect(b.non_lus).toEqual([`Ligue réunionnaise de volley-ball : dernière lecture sans succès (${leLocal(toLocal(NOW.toISOString()))})`]);
      expect(b.illisibles).toEqual(["Ligue réunionnaise de volley-ball"]);
      const silent = new MemoryStore();
      const again = () => new Cache(silent, () => NOW.getTime());
      league = () => new Response("", { status: 503 });
      await refreshPlanned(again(), NOW);
      expect(await failure(silent)).toBe(true);
      expect(body(await agenda(again(), undefined, undefined, undefined, NOW)).illisibles).toBeUndefined();
    });

    // 28/11/2026: the Département's site answered 503 « en maintenance » from 26/11 at 22:00; its copy, served 48 hours,
    // was in neither non_lus nor the page's notes, as if read again.
    it("says its readings fail since, while its copy is still served, in the tool and on /evenements", async () => {
      let t = NOW.getTime();
      const store = new MemoryStore();
      const at = () => new Cache(store, () => t);
      await refreshPlanned(at(), NOW);
      t += 2 * 3600_000;
      league = () => new Response("", { status: 503 });
      expect((await refreshPlanned(at(), new Date(t))).gardes).toEqual(["lrvb"]);
      const said = `Ligue réunionnaise de volley-ball : lu ${leLocal(toLocal(NOW.toISOString()))}, sans succès depuis (dernier essai ${leLocal(toLocal(new Date(t).toISOString()))})`;
      expect(said).toContain("lu le 24/10 à 08:00, sans succès depuis (dernier essai le 24/10 à 10:00)");
      const b = body(await agenda(at(), undefined, undefined, "King", new Date(t)));
      expect(titles(b)).toContain(KING);
      expect(b.non_lus).toEqual([said]);
      const html = agendaPage("https://rundata.re", { value: await buildAgenda(at(), new Date(t)), fetchedAt: new Date(t), stale: false }, new Date(t));
      expect(html).toContain("Agendas sans lecture récente : Ligue réunionnaise de volley-ball, lu le 24/10 à 08:00, sans succès depuis (dernier essai le 24/10 à 10:00). Leurs événements peuvent manquer ici.");
      // Read again: no longer said.
      t += 3600_000;
      league = () => new Response(bytes("tribe_lrvb.json"));
      expect((await refreshPlanned(at(), new Date(t))).lus).toContain("lrvb");
      expect(body(await agenda(at(), undefined, undefined, undefined, new Date(t))).non_lus).toBeUndefined();
    });

    it("keeps its copy and its time when the reading fails or finds nothing", async () => {
      let t = NOW.getTime();
      const store = new MemoryStore();
      const at = () => new Cache(store, () => t);
      await refreshPlanned(at(), NOW);
      const first = await entry(store);
      expect((first?.value as unknown[]).length).toBe(3);
      t += 2 * 3600_000;
      league = () => new Response("", { status: 503 });
      // 06:00 UTC: the Département's hour, its agenda read again too.
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "departement", "azenda", ...MAIRIES, "luc_donat"], gardes: ["lrvb"], reportes: [], trop_vieilles: [] });
      expect(await entry(store)).toEqual(first);
      // Not tried again at each scheduled event: only once its next reading is due, an hour after the failure.
      const tries = urls.filter(isLeague).length;
      t += 55 * 60_000;
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: [], gardes: [], reportes: [], trop_vieilles: [] });
      expect(urls.filter(isLeague)).toHaveLength(tries);
      t += 5 * 60_000;
      league = () => new Response(JSON.stringify({ events: [] }));
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "etang_sale", "azenda", ...MAIRIES, "luc_donat"], gardes: ["lrvb"], reportes: [], trop_vieilles: [] });
      expect(await entry(store)).toEqual(first);
      // Finding nothing counts as a failure too: not read again within the hour; past it, read, and the copy replaced.
      t += 30 * 60_000;
      league = () => new Response(bytes("tribe_lrvb.json"));
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: [], gardes: [], reportes: [], trop_vieilles: [] });
      t += 30 * 60_000;
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "azenda", "lrvb", ...MAIRIES, "luc_donat"], gardes: [], reportes: [], trop_vieilles: [] });
      const second = await entry(store);
      expect(second?.fetchedAt).toBe(t);
      // Still failing two days on: the copy, no longer served, is said too old in the scheduled event's log (the clubs'
      // calendar, read every six hours, is read again). Saint-Leu's news, its one event past by then, find nothing in
      // its list of articles: a reading, which replaces their copy. At 09:00 UTC, out of its hour, the Département's agenda
      // is not read, its copy said too old as well (no scheduled event ran in its four hours since).
      t += 49 * 3600_000;
      league = () => new Response("", { status: 503 });
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "etang_sale", "cirest", "cirest_evenements", "tco", "azenda", ...MAIRIES, "sportsregions", "luc_donat"], gardes: ["lrvb"], reportes: [], trop_vieilles: ["departement", "lrvb"] });
      expect(await entry(store)).toEqual(second);
    });

    // 30/11/2026: the TCO's agenda, read on 28/11 at 21:00 with one event that day, found nothing to come from the next
    // reading on, rightly. Its copy, every event past, was kept as if the site had gone blank, and dated the answers
    // « lus le 28/11 à 21:00 » for 42 hours, said in neither non_lus nor the page's notes.
    it("replaces a copy whose events are all past by a reading that finds nothing, and keeps one with an event to come", async () => {
      const DAY = new Date("2026-12-06T04:00:00Z"); // 08:00 in La Réunion, the day of the league's last tournament
      const DUO = "King Saison 6 Duo étape 2";
      let t = DAY.getTime();
      const store = new MemoryStore();
      const at = () => new Cache(store, () => t);
      expect((await refreshPlanned(at(), new Date(t))).lus).toContain("lrvb");
      const first = await entry(store);
      expect((first?.value as { titre: string }[]).map((e) => e.titre)).toContain(DUO);
      // The same day, a reading that finds nothing: the tournament is still to come, the copy is kept, and served.
      t += 2 * 3600_000;
      league = () => new Response(JSON.stringify({ events: [] }));
      expect((await refreshPlanned(at(), new Date(t))).gardes).toEqual(["lrvb"]);
      expect(await entry(store)).toEqual(first);
      expect(titles(body(await agenda(at(), undefined, undefined, "King", new Date(t))))).toContain(DUO);
      // The next day, the tournament past: nothing to come is what the site says. The copy is replaced, read at that hour.
      t = new Date("2026-12-07T06:00:00Z").getTime();
      const out = await refreshPlanned(at(), new Date(t));
      expect(out.lus).toContain("lrvb");
      expect(out.gardes).not.toContain("lrvb");
      const second = await entry(store);
      expect(second?.value).toEqual([]);
      expect(second?.fetchedAt).toBe(t);
      expect(body(await agenda(at(), undefined, undefined, undefined, new Date(t))).non_lus ?? []).not.toContainEqual(expect.stringContaining("volley"));
    });

    it("serves a mairie's news an hour and fifty minutes, and replaces them with a reading of its list that finds no event", async () => {
      let t = NOW.getTime();
      const store = new MemoryStore();
      const at = () => new Cache(store, () => t);
      const CILAOS = ACTUS_MAIRIES.find((a) => a.id === "cilaos")!;
      const AVC = "Journée de prévention de l’AVC à Cilaos le 28 octobre 2026";
      const copy = async () => ((await store.get("agendas:planifies"))?.value as Record<string, CacheEntry> | undefined)?.["agenda:cilaos"];
      const said = async () => body(await agenda(at(), "Cilaos", undefined, undefined, new Date(t)));
      let site: (() => Response) | undefined;
      const base = globalThis.fetch;
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => (new URL(url).hostname === "ville-cilaos.fr" && site ? site() : base(url, init)));
      vi.spyOn(console, "error").mockImplementation(() => {});
      await refreshPlanned(at(), NOW);
      expect(titles(await said())).toContain(AVC);
      // Its site down: served for an hour and fifty minutes after its last reading, then no longer, said read without
      // success at its try that failed after it (as sites_sans_reponse), never kept for 48 hours.
      site = () => new Response("", { status: 503 });
      t += 65 * 60_000;
      expect((await refreshPlanned(at(), new Date(t))).gardes).toEqual(["cilaos"]);
      t += 40 * 60_000;
      expect(titles(await said())).toContain(AVC);
      t += 10 * 60_000;
      const late = await said();
      expect(titles(late)).not.toContain(AVC);
      expect(late.non_lus).toContain(`${CILAOS.nom} : dernière lecture sans succès (${leLocal(toLocal(new Date(NOW.getTime() + 65 * 60_000).toISOString()))})`);
      // A page that is not its list of articles (a maintenance page) is no reading: the copy kept.
      site = () => new Response("<html><body>Site en maintenance</body></html>");
      t += 10 * 60_000;
      expect((await refreshPlanned(at(), new Date(t))).gardes).toEqual(["cilaos"]);
      expect(((await copy())?.value as unknown[]).length).toBe(1);
      // Its list read again, the article taken off: the copy replaced at once, nothing served, nothing said missing.
      site = () => Response.json([]);
      t += 65 * 60_000;
      expect((await refreshPlanned(at(), new Date(t))).lus).toContain("cilaos");
      expect([((await copy())?.value as unknown[]).length, (await copy())?.fetchedAt]).toEqual([0, t]);
      const after = await said();
      expect(titles(after)).not.toContain(AVC);
      expect(after.non_lus ?? []).not.toContainEqual(expect.stringContaining(CILAOS.nom));
    });

    it("writes when it failed even if it read nothing else, so that the next scheduled events, in other isolates, do not try again", async () => {
      let t = NOW.getTime();
      class Counting extends MemoryStore {
        puts = 0;
        async put(key: string, e: CacheEntry) {
          this.puts++;
          return super.put(key, e);
        }
      }
      const store = new Counting();
      const at = () => new Cache(store, () => t);
      await refreshPlanned(at(), NOW);
      // The league's copy two hours old, the others fresh: the league is the only one due.
      const stored = (await store.get("agendas:planifies"))!;
      const entries = stored.value as Record<string, CacheEntry>;
      entries["agenda:lrvb"] = { ...entries["agenda:lrvb"], fetchedAt: NOW.getTime() - 2 * 3600_000 };
      await store.put("agendas:planifies", stored);
      const copy = await entry(store);
      store.puts = 0;
      t += 5 * 60_000;
      league = () => new Response("", { status: 503 });
      expect(await refreshPlanned(at(), new Date(t))).toEqual({ lus: [], gardes: ["lrvb"], reportes: [], trop_vieilles: [] });
      expect(store.puts).toBe(1);
      expect(await entry(store)).toEqual(copy);
      // A new isolate at each scheduled event: not tried again within the hour, and nothing written.
      const tries = urls.filter(isLeague).length;
      for (let i = 0; i < 11; i++) {
        t += 5 * 60_000;
        expect((await refreshPlanned(at(), new Date(t))).gardes).toEqual([]);
      }
      expect(urls.filter(isLeague)).toHaveLength(tries);
      // Read again once it answers: the failure forgotten with the new copy, in the same write.
      league = () => new Response(bytes("tribe_lrvb.json"));
      t += 5 * 60_000;
      store.puts = 0;
      expect((await refreshPlanned(at(), new Date(t))).lus).toContain("lrvb");
      expect(store.puts).toBe(1);
      expect(Object.keys((await store.get("agendas:planifies"))?.value as Record<string, CacheEntry>)).not.toContain("echec:lrvb");
    });

    it("reads nothing and writes nothing when the invocation cannot pay for its reading and the write", async () => {
      class Counting extends MemoryStore {
        puts = 0;
        async put(key: string, e: CacheEntry) {
          this.puts++;
          return super.put(key, e);
        }
      }
      const store = new Counting();
      const { value } = await counted(PAGE_BUDGET, async () => {
        count(left() - 5); // what the scheduled event did before: 5 left, KEEP_LEFT 4 of them
        return refreshPlanned(new Cache(store, () => NOW.getTime()), NOW);
      });
      expect(value).toEqual({ lus: [], gardes: [], reportes: ["sainte_marie", "salazie", "saint_louis", "sechoir", "etang_sale", "cirest", "cirest_evenements", "tco", "departement", "azenda", "lrvb", ...MAIRIES, "sportsregions", "luc_donat"], trop_vieilles: [] });
      expect(urls).toEqual([]);
      expect(store.puts).toBe(0);
    });

    it("is kept in KV: read once an hour whatever the data center the scheduled event runs in, served in all of them", async () => {
      let t = NOW.getTime();
      // Each data center its own cache, KV shared by all.
      const kv = new MemoryStore();
      const [edgeA, edgeB] = [new MemoryStore(), new MemoryStore()];
      const at = (edge: MemoryStore) => new Cache(edge, () => t, true, kv);
      // A copy left in a data center's cache before, by an earlier version: not served, and dropped there.
      const before = NOW.getTime() - 3 * 3600_000;
      await edgeB.put("agendas", { value: { "agenda:lrvb": { value: [{ id: "x", titre: "Tournoi d'avant", seances: [{ debut: "2026-11-01" }], categories: [], lien: "https://lrvb.re/x", publie_par: "Ligue réunionnaise de volley-ball" }], fetchedAt: before } }, fetchedAt: before });
      expect((await refreshPlanned(at(edgeA), NOW)).lus).toContain("lrvb");
      expect(await edgeA.get("agendas:planifies")).toBeUndefined();
      // A question answered in the other data center serves it, with the time it was read.
      expect(titles(body(await agenda(at(edgeB), undefined, undefined, "King", NOW)))).toContain(KING);
      expect(titles(body(await agenda(at(edgeB), undefined, undefined, "Tournoi", NOW)))).not.toContain("Tournoi d'avant");
      expect(Object.keys((await edgeB.get("agendas"))?.value as Record<string, CacheEntry>)).not.toContain("agenda:lrvb");
      // The next scheduled events, in either data center, do not read it again within the hour; past it, once.
      t += 5 * 60_000;
      expect(await refreshPlanned(at(edgeB), new Date(t))).toEqual({ lus: [], gardes: [], reportes: [], trop_vieilles: [] });
      t += 50 * 60_000;
      expect((await refreshPlanned(at(edgeA), new Date(t))).lus).toEqual([]);
      t += 10 * 60_000;
      expect((await refreshPlanned(at(edgeB), new Date(t))).lus).toContain("lrvb");
      expect(urls.filter(isLeague)).toHaveLength(2);
    });

    it("reads the Département's agenda again only between 06:00 and 07:00 and between 18:00 and 19:00 UTC, once, even with a copy too old", async () => {
      let t = NOW.getTime();
      const store = new MemoryStore();
      const at = () => new Cache(store, () => t);
      const isDepartement = (u: string) => new URL(u).hostname === "www.departement974.fr";
      // At 04:00 UTC, out of its hour: with no copy yet, its first reading is not held back.
      expect((await refreshPlanned(at(), NOW)).lus).toContain("departement");
      const read = urls.filter(isDepartement).length;
      expect(read).toBeGreaterThan(1);
      // At 17:00 UTC its copy is 13 hours old, past its twelve: out of its hour, not read again.
      t = NOW.getTime() + 13 * 3600_000;
      expect((await refreshPlanned(at(), new Date(t))).lus).not.toContain("departement");
      expect(urls.filter(isDepartement)).toHaveLength(read);
      // At 18:05 UTC, read again; at 18:40, within the same hour, not twice.
      t = NOW.getTime() + 14 * 3600_000 + 5 * 60_000;
      expect((await refreshPlanned(at(), new Date(t))).lus).toContain("departement");
      t += 35 * 60_000;
      expect((await refreshPlanned(at(), new Date(t))).lus).not.toContain("departement");
      expect(urls.filter(isDepartement)).toHaveLength(2 * read);
      // Its hours, whatever the day: a copy 30 hours old is not read at 07:00 nor at 05:59, a copy an hour old is at 06:30.
      const day = Date.parse("2026-11-03T00:00:00Z");
      expect(plannedDue(DEPARTEMENT_AGENDA, 30 * 3600_000, new Date(day + 7 * 3600_000))).toBe(false);
      expect(plannedDue(DEPARTEMENT_AGENDA, 30 * 3600_000, new Date(day + 6 * 3600_000 - 60_000))).toBe(false);
      expect(plannedDue(DEPARTEMENT_AGENDA, 3600_000, new Date(day + 6.5 * 3600_000))).toBe(true);
      expect(plannedDue(DEPARTEMENT_AGENDA, 3600_000, new Date(day + 18.5 * 3600_000))).toBe(true);
      // The others still once their copy is as old as their reading.
      expect(plannedDue(LIGUE_VOLLEY, 3600_000, new Date(day + 7 * 3600_000))).toBe(true);
      expect(plannedDue(LIGUE_VOLLEY, 3599_000, new Date(day + 7 * 3600_000))).toBe(false);
    });
  });

  describe("the clubs' calendar (Sportsregions), read by the scheduled event", () => {
    // Salazie's agenda and the mairies' news, read by the scheduled event before it.
    const MAIRIES = ["saint_philippe", "cilaos", "saint_joseph", "saint_denis", "saint_pierre", "saint_louis_actus", "saint_leu", "plaine_des_palmistes_agenda", "plaine_des_palmistes_actus", "sainte_marie_actus", "salazie_actus"];
    const pages = [1, 2, 3, 4].map((n) => fixture(`sportsregions_${n}.html`));
    let urls: string[];
    beforeEach(() => {
      urls = [];
      vi.stubGlobal("fetch", async (url: string) => {
        urls.push(url);
        const f = file(url);
        return f ? new Response(bytes(f)) : new Response("", { status: 503 });
      });
    });

    it("reads the clubs' events, the members' sessions marked, the club's address never as the event's place", () => {
      const { evenements, adherents, ailleurs } = parseSportsregions(pages);
      // 109 on the four pages: 61 sessions for the members (« Jeu libre », « Entraînement », the weekly dive outings).
      expect([evenements.length, adherents, ailleurs]).toEqual([109, 61, 0]);
      const members = evenements.filter((e) => e.reserve_adherents);
      expect(members.every((e) => /jeu libre|entra[iî]nement|^plong[ée]e$/i.test(e.titre))).toBe(true);
      expect(evenements.filter((e) => !e.reserve_adherents).some((e) => /jeu libre|entra[iî]nement|^plong[ée]e$/i.test(e.titre))).toBe(false);
      expect(members.find((e) => e.titre.startsWith("Jeu libre"))!.organisateur).toEqual({ nom: "Badminton Club de Saint-Pierre", commune: "Saint-Pierre", sport: "Badminton", site: "https://www.bcspi.re" });
      // The commune of its title only; the club's in what it says of who organises it.
      expect(evenements.find((e) => e.titre === "Journée 1 interclubs - Saint-Paul")).toEqual({
        id: "sportsregions:https://bcsa.sportsregions.fr/evenements/2026/10/25/journee-1-interclubs-saint-paul-2558506",
        titre: "Journée 1 interclubs - Saint-Paul",
        seances: [{ debut: "2026-10-25T08:00" }],
        commune: "Saint-Paul",
        categories: ["Sport", "Badminton"],
        description: "Organisé par Badminton Club Saint-André (BCSA) (Saint-André)",
        lien: "https://bcsa.sportsregions.fr/evenements/2026/10/25/journee-1-interclubs-saint-paul-2558506",
        publie_par: "Badminton Club Saint-André (BCSA)",
        organisateur: { nom: "Badminton Club Saint-André (BCSA)", commune: "Saint-André", sport: "Badminton", site: "https://bcsa.sportsregions.fr" },
      });
      // Midnight: whole days. The golf league's address is at Le Tampon, its Grand Prix at the Golf de Bourbon.
      const gp = evenements.find((e) => e.titre === "GRAND PRIX LRGR DE BOURBON")!;
      expect([gp.seances, gp.commune]).toEqual([[{ debut: "2026-10-31", fin: "2026-11-01" }], undefined]);
      expect(evenements.find((e) => e.titre === "Compétition au Port (18m)")!.commune).toBe("Le Port");
      expect(evenements.find((e) => e.titre === "FITA Salle St André (25m-18m)")!.commune).toBe("Saint-André");
      // The event's own place, when the club gave one (« Localisation »): its commune too, the club's then unknown.
      expect(evenements.find((e) => e.titre === "Week-end PREPA 0-3000")).toMatchObject({
        lieu: "Gîte Bec a li, 4 chemin des Framboises",
        commune: "Cilaos",
        description: "Organisé par Leu Triathlon",
        organisateur: { nom: "Leu Triathlon", sport: "Triathlon", site: "https://leu-triathlon.sportsregions.fr" },
      });
      expect(evenements.find((e) => e.titre === "Week-end PREPA 0-3000")!.organisateur).not.toHaveProperty("commune");
      expect(evenements.filter((e) => e.lieu).map((e) => [e.lieu, e.commune])).toEqual([
        ["Gîte Bec a li, 4 chemin des Framboises", "Cilaos"],
        ["Parc du colosse", "Saint-André"],
        ["Stade Sarda Garriga", "Saint-André"],
        ["Parc du Colosse", "Saint-André"],
      ]);
      // Else the club's address is never said as the event's place.
      expect(evenements.filter((e) => e.lieu === undefined)).toHaveLength(105);
    });

    it("leaves out the clubs of elsewhere, and marks a title of the same club three times or more", () => {
      const twice = [ld("Tournoi de Noël", "2026-12-19T08:00:00Z", "BC Sud"), ld("Tournoi de Noël", "2026-12-20T08:00:00Z", "BC Sud")];
      const thrice = ["2026-11-03", "2026-11-10", "2026-11-17"].map((d) => ld("Sortie du mardi", `${d}T06:00:00Z`, "BC Sud"));
      const { evenements, adherents, ailleurs } = parseSportsregions([[...twice, ...thrice, ld("Open de Djibouti", "2026-11-14T08:00:00Z", "Club de Djibouti", "77000"), ld("Séance découverte", "2026-11-07T09:00:00Z", "BC Sud")].join("\n")]);
      expect(evenements.map((e) => [e.titre, e.seances[0].debut, !!e.reserve_adherents])).toEqual([
        ["Tournoi de Noël", "2026-12-19T08:00", false], ["Tournoi de Noël", "2026-12-20T08:00", false],
        ["Sortie du mardi", "2026-11-03T06:00", true], ["Sortie du mardi", "2026-11-10T06:00", true], ["Sortie du mardi", "2026-11-17T06:00", true],
        ["Séance découverte", "2026-11-07T09:00", true],
      ]);
      expect([adherents, ailleurs]).toEqual([4, 1]);
      // The same event on two pages is one.
      expect(parseSportsregions([twice[0], twice[0]]).evenements).toHaveLength(1);
      // A place named otherwise than the club: the event's, its name kept.
      const salle = ld("Tournoi d'automne", "2026-11-21T08:00:00Z", "BC Sud").replace('"name":"BC Sud","address":{"@type":"PostalAddress",', '"name":"Gymnase Paul-Julius-Bénard","address":{"@type":"PostalAddress","streetAddress":"rue Hubert Delisle",');
      expect(parseSportsregions([salle]).evenements[0]).toMatchObject({ lieu: "Gymnase Paul-Julius-Bénard, rue Hubert Delisle", commune: "Saint-Pierre", description: "Organisé par BC Sud" });
      // A block that is not an event, or not JSON, is passed over.
      expect(parseSportsregions(['<script type="application/ld+json">{ "@type": "BreadcrumbList" }</script><script type="application/ld+json">{ oops</script>']).evenements).toEqual([]);
    });

    it("reads its pages one after the other up to the last one linked, five at most, and says what it left out", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      // Spied before the first read: a calendar read whole says nothing to watch.
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { value } = await SPORTSREGIONS.load(cache(), NOW);
      expect(urls).toEqual([PORTAIL, `${PORTAIL}?page=2`, `${PORTAIL}?page=3`, `${PORTAIL}?page=4`]);
      expect(value).toHaveLength(109);
      expect(log).toHaveBeenCalledWith("agenda sportsregions : 4 pages sur 4 liées, 109 événements dont 61 réservés aux adhérents, 0 hors de La Réunion");
      expect(warn).not.toHaveBeenCalled();
      urls = [];
      vi.stubGlobal("fetch", async (url: string) => (urls.push(url), new Response(`${pages[0]}<a href="/reunion/calendrier-clubs-sportifs-en-reunion?page=9">9</a>`)));
      await SPORTSREGIONS.load(cache(), NOW);
      expect(urls).toHaveLength(SPORTSREGIONS.requetes!);
      // Stopped at five: said, with the last page linked, for an alert on the logs.
      expect(log).toHaveBeenLastCalledWith(expect.stringMatching(/^agenda sportsregions : 5 pages sur 9 liées, /));
      expect(warn).toHaveBeenCalledWith("agenda sportsregions : arrêt à 5 pages (SR_PAGES), le calendrier en lie 9 : ses derniers événements ne sont pas lus");
      warn.mockRestore();
      log.mockRestore();
    });

    it("is read every six hours, served to the questions as an agenda of the whole island", async () => {
      const titles = (b: { evenements?: { titre: string }[] }) => (b.evenements ?? []).map((e) => e.titre);
      vi.spyOn(console, "log").mockImplementation(() => {});
      let t = NOW.getTime();
      const store = new MemoryStore();
      const at = () => new Cache(store, () => t);
      expect((await refreshPlanned(at(), NOW)).lus).toContain("sportsregions");
      const read = () => urls.filter((u) => u.includes("sportsregions")).length;
      expect(read()).toBe(4);
      t += 5 * 3600_000;
      expect((await refreshPlanned(at(), new Date(t))).lus).not.toContain("sportsregions");
      expect(read()).toBe(4);
      t += 3600_000;
      expect((await refreshPlanned(at(), new Date(t))).lus).toContain("sportsregions");
      expect(read()).toBe(8);
      const b = body(await agenda(at(), undefined, "à venir", "Grand Prix", new Date(t)));
      expect(b.evenements.find((e: { titre: string }) => e.titre === "Grand prix LRGR de bourbon")).toMatchObject({ description: "Organisé par Ligue Régionale de Golf de La Réunion (Le Tampon)", publie_par: "Ligue Régionale de Golf de La Réunion" });
      // Not in a commune by the club's address.
      expect(titles(body(await agenda(at(), "Le Tampon", "à venir", "Grand Prix", new Date(t))))).not.toContain("Grand prix LRGR de bourbon");
      // The members' sessions: not told by default; to a member, said reserved, with the club's site.
      const libre = (b: { evenements?: { titre: string }[] }) => (b.evenements ?? []).filter((e) => e.titre.startsWith("Jeu libre"));
      expect(libre(body(await agenda(at(), undefined, "à venir", "Jeu libre", new Date(t))))).toEqual([]);
      expect(libre(body(await agenda(at(), undefined, "à venir", undefined, new Date(t), 200)))).toEqual([]);
      const member = libre(body(await agenda(at(), undefined, "à venir", "Jeu libre", new Date(t), undefined, true)));
      expect(member.length).toBeGreaterThan(0);
      expect(member[0]).toMatchObject({ acces: "réservé aux adhérents de Badminton Club de Saint-Pierre", site_du_club: "https://www.bcspi.re", publie_par: "Badminton Club de Saint-Pierre" });
      // An event open to all says nothing of it.
      const gp = body(await agenda(at(), undefined, "à venir", "Grand Prix", new Date(t), undefined, true)).evenements.find((e: { titre: string }) => e.titre === "Grand prix LRGR de bourbon");
      expect([gp.acces, gp.site_du_club]).toEqual([undefined, undefined]);
      vi.mocked(console.log).mockRestore();
    });

    it("fits with the volley league in what the scheduled event has left, or waits for a later one", async () => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      // As KV in the Worker: each read and write of the bundle is a subrequest.
      class Kv extends MemoryStore {
        async get(key: string) {
          count(1);
          return super.get(key);
        }
        async put(key: string, e: CacheEntry) {
          count(1);
          return super.put(key, e);
        }
      }
      // 40 left: the bundle's read, Sainte-Marie's, Salazie's, Saint-Louis's and Le Séchoir's agendas, L'Étang-Salé's list
      // and three of its events' pages, the CIREST's articles and its events', the TCO's agenda, the Département's list and its three events' pages, Azenda's
      // feed, the league's page, the mairies' eleven readings, the four pages, the Théâtre Luc Donat's agenda and season, the write,
      // and KEEP_LEFT (4) still left.
      const run = (n: number) => counted(PAGE_BUDGET, async () => {
        count(left() - n);
        const out = await refreshPlanned(new Cache(new Kv(), () => NOW.getTime()), NOW);
        return { out, left: left() };
      });
      const both = await run(40);
      expect(both.value.out).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "etang_sale", "cirest", "cirest_evenements", "tco", "departement", "azenda", "lrvb", ...MAIRIES, "sportsregions", "luc_donat"], gardes: [], reportes: [], trop_vieilles: [] });
      expect(both.value.left).toBe(4);
      // One fewer: the Théâtre Luc Donat, the last, at a later run (its copy served meanwhile).
      expect((await run(39)).value.out).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "etang_sale", "cirest", "cirest_evenements", "tco", "departement", "azenda", "lrvb", ...MAIRIES, "sportsregions"], gardes: [], reportes: ["luc_donat"], trop_vieilles: [] });
      // Two fewer: the clubs' calendar at a later run, the theatre's two readings still paid for after it.
      urls = [];
      expect((await run(38)).value.out).toEqual({ lus: ["sainte_marie", "salazie", "saint_louis", "sechoir", "etang_sale", "cirest", "cirest_evenements", "tco", "departement", "azenda", "lrvb", ...MAIRIES, "luc_donat"], gardes: [], reportes: ["sportsregions"], trop_vieilles: [] });
      expect(urls.filter((u) => u.includes("sportsregions"))).toEqual([]);
      vi.mocked(console.log).mockRestore();
    });
  });

  describe("a mairie's news (Saint-Philippe, Cilaos, Saint-Joseph)", () => {
    const seen = (list: { titre: string; seances: unknown[] }[]) => list.map((e) => [e.titre, e.seances]);

    it("keeps only the articles that give an event's day, today or later, and no service notice", () => {
      expect(seen(parseWpNews(JSON.parse(fixture("actus_saint-philippe.json")), "Mairie de Saint-Philippe", "Saint-Philippe", NOW))).toEqual([
        ["« Union » : repas de partage et séance poétique le 25 octobre", [{ debut: "2026-10-25" }]],
        ["Dépistage respiratoire gratuit à Saint-Philippe le 18 novembre", [{ debut: "2026-11-18" }]],
      ]);
      // Not « Distribution de compost à Cilaos : suspension temporaire le 27 octobre 2026 », a day and a service; nor
      // the Café des Aidants of the 22nd, past.
      const cilaos = parseWpNews(JSON.parse(fixture("actus_cilaos.json")), "Ville de Cilaos", "Cilaos", NOW);
      expect(seen(cilaos)).toEqual([["Journée de prévention de l’AVC à Cilaos le 28 octobre 2026", [{ debut: "2026-10-28" }]]]);
      expect(cilaos[0]).toMatchObject({ commune: "Cilaos", publie_par: "Ville de Cilaos", lien: expect.stringContaining("ville-cilaos.fr") });
      expect(parseWpNews([{ date: "2026-10-23T10:00:00", link: "https://ville-cilaos.fr/conseil", title: { rendered: "Séance du conseil municipal le 28 octobre 2026" } }], "Ville de Cilaos", "Cilaos", NOW)).toEqual([]);
      // Cilaos's news read on 22/12/2026: its Christmas illuminations, on until the 31st, are an outing as its market is;
      // not its council's meeting nor the road works, past or a service.
      const noel = parseWpNews(JSON.parse(fixture("actus_cilaos-2212.json")), "Ville de Cilaos", "Cilaos", new Date("2026-12-22T12:00:00+04:00"));
      expect(seen(noel)).toEqual([
        ["Marché de Noël à Cilaos du 22 au 24 décembre 2026", [{ debut: "2026-12-22", fin: "2026-12-24" }]],
        ["Illuminations de Noël à Cilaos du 21 au 31 décembre 2026", [{ debut: "2026-12-21", fin: "2026-12-31" }]],
      ]);
      // The day in the first sentence (« Du 7 au 11 novembre 2026, … »); not the hours of the swimming pools, nor the
      // holidays' stays, which give no day.
      expect(seen(parseSpipNews(fixture("rss_saint-joseph.xml"), "Ville de Saint-Joseph", "Saint-Joseph", NOW))).toEqual([
        ["Safran en fête 2026 : cinq jours de festivités à la Plaine des Grègues", [{ debut: "2026-11-07", fin: "2026-11-11" }]],
        ["La Caravane Santé fait étape à Saint-Joseph le 24 octobre 2026", [{ debut: "2026-10-24T09:00", fin: "2026-10-24T15:00" }]],
      ]);
      // Saint-Denis's « À la une » (SPIP), read on 20/11/2026: its two events of October, with their days, seen on
      // 01/10; none left on 20/11, both past.
      const denis = fixture("rss_saint-denis.xml");
      const octobre = parseSpipNews(denis, "Ville de Saint-Denis", "Saint-Denis", new Date("2026-10-01T00:00:00Z"));
      expect(octobre.map((e) => [e.titre.slice(0, 26), e.seances])).toEqual([
        ["SOMÈN KRÉOL 2026 : LA CULT", [{ debut: "2026-10-07", fin: "2026-10-31" }]],
        ["Fête de l'Unité Dionysienn", [{ debut: "2026-10-03" }]],
      ]);
      expect(octobre.every((e) => e.commune === "Saint-Denis" && e.publie_par === "Ville de Saint-Denis" && e.lien.startsWith("https://www.saintdenis.re/"))).toBe(true);
      expect(parseSpipNews(denis, "Ville de Saint-Denis", "Saint-Denis", new Date("2026-11-20T00:00:00Z"))).toEqual([]);
      // Saint-Louis's news (Joomla, a feed of the same shape), on 25/10/2026: calls for traders and applicants only
      // (« Forum des associations 2026 : appel aux professionnels de la restauration rapide », its day the forum's),
      // never an event's announcement to the public.
      expect(parseSpipNews(fixture("rss_saint-louis-actus.xml"), "Ville de Saint-Louis", "Saint-Louis", NOW)).toEqual([]);
      expect(["Toussaint : appel à candidatures pour la vente de fleurs le 31 octobre", "Kermesse du 10 octobre : appel aux forains", "Brocante du 8 novembre : avis de publicité"].filter(annonceEvenement)).toEqual([]);
      expect(annonceEvenement("Fête de la musique le 21 juin : concerts au parc")).toBe(true);
      // Saint-Leu's « Actualité »: the one event with its days in its title; not the Grand Raid's reception, whose day
      // is only in the article.
      expect(seen(parseWpNews(JSON.parse(fixture("actus_saint-leu.json")), "Ville de Saint-Leu", "Saint-Leu", NOW))).toEqual([
        ["La Fête des Artichauts et du Terroir revient au Plate du 23 au 25 octobre 2026", [{ debut: "2026-10-23", fin: "2026-10-25" }]],
      ]);
      // La Plaine-des-Palmistes's agenda and news, on 25/10/2026: nothing with its day in its title.
      expect(parseWpNews(JSON.parse(fixture("agenda_plaine-des-palmistes.json")), "Ville de La Plaine-des-Palmistes", "La Plaine-des-Palmistes", NOW)).toEqual([]);
      expect(parseWpNews(JSON.parse(fixture("actus_plaine-des-palmistes.json")), "Ville de La Plaine-des-Palmistes", "La Plaine-des-Palmistes", NOW)).toEqual([]);
    });

    it("finds the day in a post's whole text when its excerpt is cut before it (Saint-André, 21/11/2026)", () => {
      const item = (description: string, content: string) => `<rss><channel><item><title>Noël au Colosse</title><link>https://www.saint-andre.re/noel-au-colosse/</link><pubDate>Thu, 29 Oct 2026 09:16:37 +0000</pubDate><description><![CDATA[${description}]]></description><content:encoded><![CDATA[${content}]]></content:encoded></item></channel></rss>`;
      const cut = "Un marché de Noël qui se tiendra au Parc du Colosse […]";
      const [e] = parseRss(item(cut, "<p>Un marché de Noël qui se tiendra au Parc du Colosse à Saint-André ! Les 4, 5 et 6 décembre 2026 De 15 h à 22 h</p><p>Date limite de dépôt des candidatures : 15 novembre 2026.</p>"), "Ville de Saint-André", "Saint-André", true);
      expect(e.seances).toEqual([4, 5, 6].map((d) => ({ debut: `2026-12-0${d}T15:00`, fin: `2026-12-0${d}T22:00` })));
      // What is shown stays the excerpt; the whole text gives the day only.
      expect(e.description).toBe("Un marché de Noël qui se tiendra au Parc du Colosse [...]");
      // An excerpt that gives its day keeps it: the whole text is not read.
      expect(parseRss(item("Le 12 décembre 2026, un concert.", "<p>Le 13 décembre 2026, un concert.</p>"), "Ville de Saint-André", "Saint-André", true)[0].seances).toEqual([{ debut: "2026-12-12" }]);
      // No day anywhere: no event.
      expect(parseRss(item(cut, "<p>Un marché de Noël.</p>"), "Ville de Saint-André", "Saint-André", true)).toEqual([]);
    });

    it("takes the hour from a post's whole text when its excerpt gives the day only (Le Tampon, 24/11/2026)", () => {
      // letampon.fr/agenda/feed/ on 24/11/2026: the excerpt cut before the hours, which the whole text gives.
      const item = `<rss><channel><item><title>Journée de l’environnement 2026</title><link>https://letampon.fr/agenda/journee-de-lenvironnement-2026/</link><pubDate>Tue, 10 Nov 2026 04:00:00 +0000</pubDate><description><![CDATA[Samedi 28 novembre 2026 Journée de l’environnement – Distribution gratuite de plantes 2026 La Ville du Tampon organise sa traditionnelle distribution gratuite de plantes le [&#8230;] L’article Journée de l’environnement 2026 est apparu en premier sur Le Tampon.]]></description><content:encoded><![CDATA[<p>Samedi 28 novembre 2026</p><p>La Ville du Tampon organise sa traditionnelle distribution gratuite de plantes le <strong>samedi 28 novembre 2026</strong>, sur deux sites de la commune. Au total, 20 000 plantes seront distribuées gratuitement.</p><h3>Deux sites de distribution</h3><ul><li><strong>SIDR des 400</strong> : à partir de 8h, sous le chapiteau situé à proximité du marché forain – 15 000 plantes.</li><li><strong>Site de Miel Vert</strong> : à partir de 9h – 5 000 plantes.</li></ul>]]></content:encoded></item></channel></rss>`;
      const [e] = parseRss(item, "Ville du Tampon", "Le Tampon");
      expect(e.seances).toEqual([{ debut: "2026-11-28T08:00" }]);
      // The whole text gives the hour of the excerpt's day only: another day there is not taken.
      const autre = item.replace("<strong>samedi 28 novembre 2026</strong>", "<strong>dimanche 29 novembre 2026</strong>").replace("<p>Samedi 28 novembre 2026</p>", "");
      expect(parseRss(autre, "Ville du Tampon", "Le Tampon")[0].seances).toEqual([{ debut: "2026-11-28" }]);
    });

    it("reads Saint-Louis's whole agenda, whose events keep their title as the commune writes it", () => {
      expect(parseRss(fixture("rss_saint-louis-agenda.xml"), "Ville de Saint-Louis", "Saint-Louis", true).map((e) => [e.titre, e.seances, e.lien])).toEqual([
        ["Mois des séniors : Saint-Louis y mèt ses gramounes en lèr", [{ debut: "2026-10-02", fin: "2026-10-28" }], "https://saintlouis.re/agenda-menu/3107-mois-des-seniors-saint-louis-y-met-ses-gramounes-en-ler"],
      ]);
      const saintLouis = AGENDAS.filter((a) => a.commune === "Saint-Louis");
      expect(saintLouis.map((a) => a.id)).toEqual(["saint_louis", "saint_louis_actus"]);
      expect(saintLouis.every((a) => a.source.licence === "Reprise autorisée à des fins d'information, sans usage commercial (mentions légales du site)" && a.site_commune === "site de la commune de Saint-Louis")).toBe(true);
    });

    it("reads Le Tampon's start time after the day said again lower in its text (its feed, 25/11/2026)", () => {
      // « Samedi 28 novembre 2026 » at the head; « le samedi 28 novembre 2026, sur deux sites » lower; « à partir de 8h »
      // 575 characters after the first: the earliest of the two sites' hours.
      const [e] = parseRss(fixture("rss_le-tampon-environnement.xml"), "Ville du Tampon", "Le Tampon", true);
      expect(e.titre).toBe("Journée de l’environnement 2026");
      expect(e.seances).toEqual([{ debut: "2026-11-28T08:00" }]);
    });

    it("says what else is read in Saint-Leu, its news being no full agenda: Le Séchoir's programme", async () => {
      const b = body(await agenda(cache(), "Saint-Leu", undefined, undefined, NOW));
      expect(b.resume).toContain("Saint-Leu : seuls les événements annoncés dans les actualités de la Ville de Saint-Leu sont lus, ce n'est pas un agenda complet\u00a0; s'y ajoutent le programme du Séchoir");
      // reunion.fr no longer read: nothing said of it in a commune's summary.
      const philippe = body(await agenda(cache(), "Saint-Philippe", undefined, undefined, NOW)).resume;
      expect(philippe).toContain("ce n'est pas un agenda complet");
      expect(philippe).not.toContain("reunion.fr");
    });

    it("credits Saint-Leu and La Plaine-des-Palmistes as their terms ask, « © https://www.ville-plainedespalmistes.fr » included", () => {
      const of = (c: string) => AGENDAS.filter((a) => a.commune === c && a.site_commune);
      expect(of("Saint-Leu").map((a) => [a.id, a.site_commune])).toEqual([["saint_leu", "site de la commune de Saint-Leu"]]);
      expect(of("La Plaine-des-Palmistes").map((a) => [a.id, a.site_commune])).toEqual([
        ["plaine_des_palmistes_agenda", "site de la commune de La Plaine-des-Palmistes (©\u00a0https://www.ville-plainedespalmistes.fr)"],
        ["plaine_des_palmistes_actus", "site de la commune de La Plaine-des-Palmistes (©\u00a0https://www.ville-plainedespalmistes.fr)"],
      ]);
      expect([...of("Saint-Leu"), ...of("La Plaine-des-Palmistes")].every((a) => a.planifie && /^Reprise autorisée à des fins d'information/.test(a.source.licence))).toBe(true);
      // Saint-Leu's terms keep its texts: its events without their sentence. La Plaine-des-Palmistes's allow them.
      expect([...of("Saint-Leu"), ...of("La Plaine-des-Palmistes")].map((a) => !!a.faits)).toEqual([true, false, false]);
      expect(of("La Plaine-des-Palmistes").map((a) => a.source.nom)).toEqual(["Agenda de la Ville de La Plaine-des-Palmistes (événements annoncés avec leur date)", "Actualités de la Ville de La Plaine-des-Palmistes (événements annoncés)"]);
    });

    it("reads Sainte-Marie's news and Salazie's pages, which had nothing to come on 25/10/2026", () => {
      // Not the two calls for applications for the stalls of the brocante de Beauséjour (« … jusqu'au 26 octobre 8h00 »):
      // their day is a deadline.
      expect(parseWpNews(JSON.parse(fixture("actus_sainte-marie.json")), "Ville de Sainte-Marie", "Sainte-Marie", NOW)).toEqual([]);
      // No feed and no API on Salazie's site: its posts as its category pages list them, each linked by its id.
      const items = salazieItems(fixture("salazie_agenda.html"));
      expect(items).toHaveLength(6);
      expect(items.find((i) => i.titre === "Rando tec tec carte de la réunion")).toEqual({ id: "1023", titre: "Rando tec tec carte de la réunion", texte: "Date de l’événement: 14/11/22", lien: "https://ville-salazie.fr/?p=1023" });
      expect(parseSalazie(fixture("salazie_agenda.html"), NOW)).toEqual([]);
      // Its day as the page writes it, an event while it is to come: on 01/11/2022, the four of them still to come.
      const before = parseSalazie(fixture("salazie_agenda.html"), new Date("2022-11-01T04:00:00Z"));
      expect(before.map((e) => e.seances[0].debut)).toEqual(["2022-11-14", "2024-02-26", "2024-06-18", "2025-02-21"]);
      expect([before[0].titre, before[0].lien, before[0].commune, before[0].publie_par]).toEqual(["Rando tec tec carte de la réunion", "https://ville-salazie.fr/?p=1023", "Salazie", "Ville de Salazie"]);
      expect(parseSalazieNews(fixture("salazie_actus.html"), NOW)).toEqual([]);
      // A news item is an event when its title gives its day with the year: the page dates no post, so a day without
      // its year is never placed in one.
      const post = (titre: string) => `<div class="elementor e-loop-item post-9"><h1 class="elementor-heading-title">${titre}</h1><div class="elementor-widget" data-widget_type="theme-post-excerpt.default"><p>Ouvert à tous.</p></div></div>`;
      expect(parseSalazieNews(post("Concert de la Fête du chouchou le 14 novembre 2026"), NOW).map((e) => [e.titre, e.seances, e.lien])).toEqual([["Concert de la Fête du chouchou le 14 novembre 2026", [{ debut: "2026-11-14" }], "https://ville-salazie.fr/?p=9"]]);
      expect(parseSalazieNews(post("Concert de la Fête du chouchou le 14 novembre"), NOW)).toEqual([]);
    });

    it("credits Sainte-Marie's and Salazie's sites without saying they allow it, and keeps their facts only", () => {
      for (const id of ["sainte_marie", "salazie", "sainte_marie_actus", "salazie_actus"]) {
        const a = AGENDAS.find((x) => x.id === id)!;
        expect(a.source.licence).toMatch(/^Information publique \((?:agenda|actualités) municipa(?:l|les)\)\u00a0; aucune condition de reprise écrite sur le site$/);
        expect(a).toMatchObject({ faits: true, site_commune: expect.stringMatching(/^site de la commune de (?:Sainte-Marie|Salazie)$/) });
      }
      // Both read by the scheduled event, Sainte-Marie's agenda since 07/11/2026.
      expect(AGENDAS.filter((x) => ["sainte_marie", "salazie"].includes(x.id)).map((x) => [x.id, !!x.planifie])).toEqual([["sainte_marie", true], ["salazie", true]]);
    });

    it("says it is no full agenda, in the answer for the commune and in the coverage", async () => {
      const c = cache();
      await refreshPlanned(c, NOW);
      const b = body(await agenda(c, "Saint-Philippe", undefined, undefined, NOW));
      expect(b.resume).toContain("Saint-Philippe : seuls les événements annoncés dans les actualités de la Mairie de Saint-Philippe sont lus, ce n'est pas un agenda complet");
      expect(b.evenements.map((e: { titre: string }) => e.titre)).toContain("« Union » : repas de partage et séance poétique le 25 octobre");
      // Its site's terms ask for an authorisation: the facts, without the sentence of the article, and where they come from.
      const union = b.evenements.find((e: { titre: string }) => e.titre.startsWith("« Union »"));
      expect(parseWpNews(JSON.parse(fixture("actus_saint-philippe.json")), "Mairie de Saint-Philippe", "Saint-Philippe", NOW).find((e) => e.titre.startsWith("« Union »"))?.description).toBeTruthy();
      expect(union.description).toBeUndefined();
      // The tool says it by publie_par and lu_le; the pages, in a line (« site de la commune de … »).
      expect([union.source, union.publie_par, union.lu_le]).toEqual([undefined, "Mairie de Saint-Philippe", "samedi 24/10 à 08:00"]);
      const surPage = body(await agenda(c, "Saint-Philippe", undefined, undefined, NOW, undefined, false, true)).evenements.find((e: { titre: string }) => e.titre.startsWith("« Union »"));
      expect(surPage.source).toBe("site de la commune de Saint-Philippe, lu le samedi 24/10 à 08:00");
      expect(union.lien).toContain("saintphilippe.re/");
      expect(COUVERTURE).toContain("Actualités des mairies, pour les seuls événements qu'elles annoncent avec leur date (pas un agenda complet) : Saint-Philippe, Cilaos, Saint-Joseph, Saint-Denis, Saint-Pierre, Saint-Louis, Saint-Leu, La Plaine-des-Palmistes, Sainte-Marie, Salazie.");
      expect(MAIRIES_LUES).not.toContain("Saint-Philippe");
      expect(ACTUS_MAIRIES.every((a) => a.planifie && AGENDAS.includes(a))).toBe(true);
    });
  });

  it("reads La Possession's agenda, each date as data", () => {
    const list = parseIntraMuros(fixture("rss_la-possession.xml"), "Ville de La Possession", "La Possession");
    expect(list).toHaveLength(16);
    // Some days of a span, with their hours.
    expect(list.find((e) => e.titre === "Parentali'thé - Les ateliers du samedi")!.seances.slice(0, 2)).toEqual([
      { debut: "2026-08-29T09:30", fin: "2026-08-29T11:00" }, { debut: "2026-09-12T09:30", fin: "2026-09-12T11:00" },
    ]);
    expect(list.find((e) => e.titre === "Journée d'Accès au droit")).toMatchObject({ seances: [{ debut: "2026-10-24T08:30", fin: "2026-10-24T12:30" }], lieu: undefined, commune: "La Possession" });
    // Midnight to 23:59:59: days without hours.
    expect(list.find((e) => e.titre === "Les Folies culturelles du mois d'octobre")).toMatchObject({ seances: [{ debut: "2026-10-07", fin: "2026-10-28" }], lieu: "Médiathèque Héva", categories: ["Animation"], lien: "https://www.lapossession.re/agenda/890434" });
    expect(list.find((e) => e.titre === "Agenda sportif du 22 au 24 octobre")!.lieu).toBeUndefined();
    // The facts only: the feed's text is the dates again.
    expect(list.every((e) => !e.description && e.publie_par === "Ville de La Possession")).toBe(true);
  });

  it("reads Petite-Île's agenda page, its hours put back from UTC", () => {
    const list = parsePetiteIle(fixture("petite-ile.html"), NOW);
    expect(list.find((e) => e.titre === "Semaine créole")).toMatchObject({ seances: [{ debut: "2026-10-28", fin: "2026-10-31" }], lieu: undefined, commune: "Petite-Île", description: "SEMAINE CRÉOLE À PETITE-ÎLE : ANOU TRANSMÈT NOUT LANG !", lien: "https://www.petite-ile.re/actualites/agenda/semaine-creole" });
    // « de 05h00 à 08h00 » on the list, « De 9h à 12h » on the event's page.
    expect(list.find((e) => e.titre.startsWith("OCTOBRE ROSE"))!.seances).toEqual([{ debut: "2026-10-03T09:00", fin: "2026-10-03T12:00" }]);
    expect(list.find((e) => e.titre === "Spectacle - La vie d’Oursin")).toMatchObject({ seances: [{ debut: "2026-10-14T14:00", fin: "2026-10-14T15:00" }], lieu: "Bibliothèque du Centre-Ville" });
    expect(list.find((e) => e.titre.startsWith("Bibliobus"))!.lieu).toBeUndefined();
    expect(list.every((e) => !e.description || e.description.length <= 200)).toBe(true);
  });

  it("gives a Petite-Île event the same page whether its site writes its links with « /index.php/ » or not (16/12/2026)", () => {
    const sans = fixture("petite-ile.html");
    const avec = sans.replaceAll('href="/actualites/agenda/', 'href="/index.php/actualites/agenda/');
    const a = parsePetiteIle(sans, NOW), b = parsePetiteIle(avec, NOW);
    expect(a.length).toBeGreaterThan(3);
    expect(b.map(ficheDe)).toEqual(a.map(ficheDe));
    expect(new Set(a.map(ficheDe)).size).toBe(new Set(a.map((e) => e.lien)).size);
    // The link shown stays the one the site gave.
    expect(a.every((e) => e.lien.startsWith("https://www.petite-ile.re/actualites/agenda/"))).toBe(true);
    expect(b.every((e) => e.lien.startsWith("https://www.petite-ile.re/index.php/actualites/agenda/"))).toBe(true);
  });

  it("never takes the start of a Petite-Île event's text for its place when the place block is empty", () => {
    // As its page gave it on 20/11/2026 (the theme's debug comments left out).
    const teaser = (slug: string, titre: string, lieu: string) => `<div class="views-row"><a href="/actualites/agenda/${slug}"><article><div class="col-xs-8 col-md-7"><div>
      <a href="/actualites/agenda/${slug}"><h2 class="node__title event--teaser--node__title"><span class="field field--name-title">${titre}</span></h2></a></div>
      <div class="event--teaser--date"><i class="material-icons">access_time</i>              Du 01 décembre  au 17 décembre
      </div>
      <div class="event--teaser--lieu"><i class="material-icons align-middle">location_on</i>${lieu}
      </div>
      <div class="event--teaser--introduction">
        &amp;nbsp;DON DE SANG - OFFREZ LE PLUS BEAU DES CADEAUX !Les fêtes approchent… et si vous faisiez un geste qui sauve des vies ?
      </div></div></article></a></div>`;
    const html = `${teaser("collecte-de-sang-le-mardi-1er-et-jeudi-17-decembre", "Collecte de sang le mardi 1er et jeudi 17 décembre", "")}${teaser("collecte-de-sang-le-1er-et-17-decembre-2026", "Collecte de sang le 1er et 17 décembre 2026", "Salle des Mariages")}<footer></footer>`;
    const list = parsePetiteIle(html, new Date("2026-11-20T01:00:00Z"));
    expect(list.map((e) => [e.titre, e.lieu])).toEqual([
      ["Collecte de sang le mardi 1er et jeudi 17 décembre", undefined],
      ["Collecte de sang le 1er et 17 décembre 2026", "Salle des Mariages"],
    ]);
  });

  it("reads the feed of L'Étang-Salé, the first sentence of its text only", () => {
    const etang = parseRss(fixture("rss_etang-sale.xml"), "Ville de L'Étang-Salé", "L'Étang-Salé", true);
    expect(etang.map((e) => [e.titre, e.seances, e.description])).toEqual([
      ["Planning des compétitions sportives du 23 au 25 octobre 2026", [{ debut: "2026-10-23", fin: "2026-10-25" }], undefined],
      // Without the hour of its posting (« 24 Octobre 2026 09:20 ») nor its label (« EVENEMENT »).
      ["Marche Solidaire contre la polio", [{ debut: "2026-10-24" }], "Rendez-vous demain, samedi 24 octobre pour la marche solidaire contre la polio !"],
    ]);
    expect(lead("Du 23 au 25 octobre l’ail est en fête au Domaine du Relais !Ouverture de la fête foraine dès le vendredi.")).toBe("Du 23 au 25 octobre l’ail est en fête au Domaine du Relais !");
  });

  it("keeps only the first sentence of every agenda's text, whole, or nothing when it is too long: never a piece of it", () => {
    expect(lead("Concert gratuit de l'école de musique, ouvert à tous. Buvette sur place. Venez nombreux !")).toBe("Concert gratuit de l'école de musique, ouvert à tous.");
    const s150 = `Grand bal la kour ${"avec les groupes ".repeat(8)}du quartier.`.slice(0, 149) + ".";
    expect(s150).toHaveLength(150);
    expect(lead(s150)).toBe(s150);
    // 250 characters and no full stop: nothing, never a cut sentence with a « … » of ours.
    const endless = `Grand bal la kour ${"avec les groupes du quartier ".repeat(12)}`.slice(0, 250);
    expect(lead(endless)).toBe("");
    // A long first sentence, then a short one: nothing, not the second.
    expect(lead(`${endless}. Entrée libre.`)).toBe("");
    // The genres and the age still come from the whole text, for the search; the date from the whole first sentence.
    expect(extrait(`${endless} et un concert pour les enfants dès 6 ans.`)).toEqual({ themes: expect.arrayContaining(["concert", "enfants"]), age: expect.any(String) });
    expect(premiere(`${endless} le samedi 7 novembre 2026. Entrée libre.`)).toMatch(/le samedi 7 novembre 2026\.$/);
    const read = [
      parseTribe(JSON.parse(fixture("tribe_le-port.json")), "Ville du Port", "Le Port"),
      parseTribe(JSON.parse(fixture("sechoir.json")), "Le Séchoir", "Saint-Leu"),
      parseOpenAgenda(JSON.parse(fixture("openagenda_cinor.json")), "CINOR"),
      parseRss(fixture("rss_le-tampon.xml"), "Ville du Tampon", "Le Tampon"),
      parseBisik(fixture("bisik.html")),
    ];
    for (const events of read) {
      const texts = events.map((e) => e.description).filter((d): d is string => !!d);
      expect(texts.length).toBeGreaterThan(0);
      for (const d of texts) {
        expect(d.length).toBeLessThanOrEqual(200);
        expect(lead(d)).toBe(d);
      }
    }
    // The DKLO's programme at Tan Rouge, many shows long: its first sentence.
    const dklo = read[1].find((e) => /TAN ROUGE/.test(e.titre))!;
    expect(dklo.description).toBe("14h30 & 17h Les contes Calumet – Contes 2×30 min Les Contes Calumet, spectacle ZINZIN de Jean Bernard Ifanohiza.");
    // Of the rest of its programme, only the genres it names.
    expect(dklo.themes).toEqual(expect.arrayContaining(["concert"]));
    expect(extrait("Atelier ouvert à tous. Puis concert de maloya.")).toEqual({ description: "Atelier ouvert à tous.", themes: ["concert"] });
    expect(extrait("Concert de maloya. Avec un autre concert.")).toEqual({ description: "Concert de maloya." });
  });

  it("reads Bras-Panon's agenda, a page a month, with the hours: only what its agreement of 28/10 covers", () => {
    const oct = parseBrasPanon(fixture("bras-panon_2026-10.html"), NOW);
    expect(oct).toHaveLength(10);
    expect(oct[0]).toEqual({ id: "https://www.braspanon.re/fr/ev/2512733/1991459/atelier-pop-up-safari/2026/10/24", titre: "Atelier Pop Up Safari", seances: [{ debut: "2026-10-24T09:00", fin: "2026-10-24T10:00" }], lieu: undefined, commune: "Bras-Panon", categories: [], lien: "https://www.braspanon.re/fr/ev/2512733/1991459/atelier-pop-up-safari/2026/10/24", publie_par: "Ville de Bras-Panon" });
    // Title, days, hours, place and link: neither the price nor a sentence of its text.
    expect(oct.every((e) => e.prix === undefined && e.description === undefined && e.themes === undefined && e.age === undefined)).toBe(true);
    // Over two days: the days, without the hour of the first.
    expect(oct.find((e) => e.titre === "1er Rally National Grand Est")!.seances).toEqual([{ debut: "2026-10-24", fin: "2026-10-25" }]);
    expect(parseBrasPanon(fixture("bras-panon_2026-11.html"), NOW).find((e) => e.titre === "Nout' Marché de Nuit à Bras-Panon")!.seances).toEqual([{ debut: "2026-11-10T17:00", fin: "2026-11-10T22:30" }]);
  });

  it("reads the CIREST's programmes of Bras-Panon's and La Plaine-des-Palmistes's médiathèques, and no other", () => {
    // Articles made up in the shapes the CIREST writes them: a line per workshop, its day and hours first, or prose.
    const post = (id: number, titre: string, content: string, date = "2026-10-20T09:00:00") => ({ id, date, link: `https://www.cirest.fr/article-${id}/`, title: { rendered: titre }, content: { rendered: content } });
    const posts = [
      post(1, "Médiathèque de Bras-Panon : planning de novembre 2026", [
        "<p>En novembre, la médiathèque propose des ateliers gratuits.</p>",
        "<p>🎨 <strong>Mercredi 4 novembre, de 14h à 16h</strong>Collage de feuilles – dès 5 ans</p>",
        "<p>📚 <strong>Samedi 14 novembre, de 9h30 à 11h</strong></p><p>Heure du conte – de 3 à 6 ans</p>",
        "<p>✍️ <strong>Mercredi 21 octobre, de 14h à 15h</strong>Atelier passé – dès 8 ans</p>",
        "<p>Le vendredi 20 novembre, de 18h à 19h30, la médiathèque accueille une lecture à voix haute. Le marché de Noël se tient du 12 au 13 décembre sur la place.</p>",
      ].join("")),
      post(2, "Médiathèques de Saint-Benoît : planning de novembre 2026", "<p>🎨 <strong>Mercredi 4 novembre, de 14h à 16h</strong>Peinture – dès 6 ans</p>"),
      post(3, "Les médiathèques de l’Est invitent les familles", "<p>Le samedi 7 novembre, de 10h à 12h, jeux à Bras-Panon et à La Plaine-des-Palmistes.</p>"),
      post(4, "Médiathèque de la Plaine des Palmistes : fermeture le 11 novembre 2026", "<p>La médiathèque sera fermée le mercredi 11 novembre.</p>"),
      post(5, "Programme de novembre 2026 de la Médiathèque Paulette Pégou", "<p>👉 Mardi 10 novembre<br>Une lecture contée pour les tout-petits et leurs parents.</p>"),
      post(6, "Grande collecte de jouets", "<p>Le samedi 7 novembre, à la médiathèque de Bras-Panon.</p>"),
    ];
    const read = parseCirest(posts, NOW);
    expect(read.map((e) => e.titre)).toEqual(["Collage de feuilles – dès 5 ans", "Heure du conte – de 3 à 6 ans", "Au programme de la médiathèque de Bras-Panon", "Au programme de la médiathèque de Bras-Panon", "Une lecture contée pour les tout-petits et leurs parents"]);
    // A line: its day and hours, what follows them as its title, the age it gives (a child's outing); the article's link.
    expect(read[0]).toEqual({ id: "cirest:1:0", titre: "Collage de feuilles – dès 5 ans", seances: [{ debut: "2026-11-04T14:00", fin: "2026-11-04T16:00" }], lieu: "Médiathèque de Bras-Panon", commune: "Bras-Panon", categories: [], themes: ["enfants"], age: "dès 5 ans", lien: "https://www.cirest.fr/article-1/", publie_par: "CIREST" });
    // Nothing after the day and hours: the next line is the title.
    expect(read[1]).toMatchObject({ seances: [{ debut: "2026-11-14T09:30", fin: "2026-11-14T11:00" }], age: "de 3 à 6 ans" });
    // A sentence of the prose, under the médiathèque's programme: at the médiathèque only when it says so.
    expect(read[2]).toMatchObject({ seances: [{ debut: "2026-11-20T18:00", fin: "2026-11-20T19:30" }], lieu: "Médiathèque de Bras-Panon", description: "Le vendredi 20 novembre, de 18h à 19h30, la médiathèque accueille une lecture à voix haute." });
    expect(read[3]).toMatchObject({ seances: [{ debut: "2026-12-12", fin: "2026-12-13" }], commune: "Bras-Panon" });
    expect(read[3].lieu).toBeUndefined();
    expect(read[4]).toMatchObject({ seances: [{ debut: "2026-11-10" }], lieu: "Médiathèque Paulette Pégou", commune: "La Plaine-des-Palmistes" });
    // Saint-Benoît's, the East's, a closure, an article that is not a médiathèque's programme, a past day: nothing.
    expect(read.some((e) => /cirest\.fr\/article-[2346]\//.test(e.lien) || e.seances.some((x) => x.debut < "2026-10-24"))).toBe(false);
    expect(CIREST).toMatchObject({ planifie: true, relecture: 6 * 3600, couvre: ["Bras-Panon", "La Plaine-des-Palmistes"], credit: "CIREST, www.cirest.fr" });
    expect(AGENDAS).toContain(CIREST);
  });

  it("reads the Département's agenda: its list, then each event's page for its days, place, hours and price, never its text", () => {
    // Its site as it came back from its maintenance (01/12/2026): the list says when each card was published, not the days.
    const liste = departementListe(fixture("departement_agenda.html"));
    expect(liste).toEqual([
      { lien: "https://www.departement974.fr/agenda/exposition-hugues-savalli-2026", titre: "Exposition Hugues Savalli - 2026" },
      { lien: "https://www.departement974.fr/agenda/exposition-quest-ce-que-lart-contemporain", titre: "Exposition : « Qu’est-ce que l’art contemporain ? »" },
      { lien: "https://www.departement974.fr/agenda/salon-des-createurs", titre: "LE SALON DES CRÉATEURS" },
    ]);
    const salon = departementFiche(fixture("departement_salon-des-createurs.html"));
    expect(salon).toEqual({ quand: "4 décembre 2026 - 5 décembre 2026", lieu: "ARTOTHEQUE DE SAINT-PIERRE", heures: "00:00 - 23:59", prix: "ENTREE LIBRE" });
    const fiches = new Map([
      [liste[0].lien, fixture("departement_exposition-hugues-savalli-2026.html")],
      [liste[2].lien, fixture("departement_salon-des-createurs.html")],
      // A one-day event, in the same boxes: its hours on its day.
      ["https://www.departement974.fr/agenda/conference", `<section class="event-info"><div class="event-info__item"><div><span class="event-info__label">Dates</span><div>12 novembre 2026</div></div></div><div class="event-info__item"><div><span class="event-info__label">Lieu</span> <div class="field field--name-field-lieu">Médiathèque de Saint-Pierre</div> </div></div><div class="event-info__item"><div><span class="event-info__label">Horaires</span><div>18:00 - 19:30</div></div></div><div class="event-info__item"><div><span class="event-info__label">E-mail</span> <div class="field">quelquun@example.org</div></div></div></section>`],
      ["https://www.departement974.fr/agenda/passee", `<span class="event-info__label">Dates</span><div>3 octobre 2026</div>`],
    ]);
    const read = parseDepartement([...liste, { lien: "https://www.departement974.fr/agenda/conference", titre: "Conférence du jeudi" }, { lien: "https://www.departement974.fr/agenda/passee", titre: "Journée passée" }], fiches, NOW);
    // Days of a span without the hours of each; the commune from the place (the museum is in Saint-Denis).
    expect(read[0]).toEqual({ id: liste[0].lien, titre: "Exposition Hugues Savalli - 2026", seances: [{ debut: "2026-02-28", fin: "2026-12-13" }], lieu: "Musée Léon Dierx", commune: "Saint-Denis", categories: [], lien: liste[0].lien, publie_par: "Département de La Réunion" });
    expect(read[1]).toMatchObject({ titre: "LE SALON DES CRÉATEURS", seances: [{ debut: "2026-12-04", fin: "2026-12-05" }], lieu: "ARTOTHEQUE DE SAINT-PIERRE", commune: "Saint-Pierre", prix: "ENTREE LIBRE" });
    expect(read[2]).toMatchObject({ seances: [{ debut: "2026-11-12T18:00", fin: "2026-11-12T19:30" }], lieu: "Médiathèque de Saint-Pierre", commune: "Saint-Pierre" });
    // An event whose page was not read (its days unknown), a past day: nothing.
    expect(read).toHaveLength(3);
    // Its text, its e-mail and its telephone are never taken.
    expect(read.every((e) => e.description === undefined && !JSON.stringify(e).includes("@"))).toBe(true);
    // « 00:00 - 23:59 » is no hour: a one-day event with it keeps its day alone.
    const journee = `<span class="event-info__label">Dates</span><div>12 novembre 2026</div><span class="event-info__label">Horaires</span><div>00:00 - 23:59</div>`;
    expect(parseDepartement([{ lien: "x", titre: "Journée" }], new Map([["x", journee]]), NOW)[0].seances).toEqual([{ debut: "2026-11-12" }]);
    // Its mention, compulsory, with each event, which links to its own page; its text never shown.
    expect(DEPARTEMENT_AGENDA).toMatchObject({ planifie: true, faits: true, credit: "©\u00a0www.departement974.fr - Département de La Réunion", requetes: 1 + DEPARTEMENT_PAGES });
    expect(AGENDAS).toContain(DEPARTEMENT_AGENDA);
  });

  it("reads Saint-Benoît's events, the days without their year, and leaves out those without a date", () => {
    const list = parseSaintBenoit(fixture("saint-benoit.html"), NOW);
    expect(list.some((e) => e.titre === "Soirée Karaoké")).toBe(false); // « Tous les premiers jeudis du mois »
    expect(list.find((e) => e.titre === "Agenda sportif")).toMatchObject({ seances: [{ debut: "2026-10-23", fin: "2026-10-25" }], categories: ["Tout public"], commune: "Saint-Benoît", lien: "https://www.saint-benoit.re/evenements/articles/9592-agenda-sportif" });
    expect(list.find((e) => e.titre === "Atelier “Kaniki”")!.seances).toEqual([{ debut: "2026-10-28T09:30", fin: "2026-10-28T10:30" }]);
    expect(list.find((e) => e.titre.startsWith("Urban Konection"))!.seances).toEqual([{ debut: "2026-11-28" }]);
  });

  it("reads nothing of the tourist office of the East, suspended, and serves none of its events from an older copy", () => {
    expect(AGENDAS.some((x) => x.id === "oti_est")).toBe(false);
    expect(repris({ publie_par: OTI_EST, source: "Agenda de l'Office de tourisme intercommunal de l'Est (Côté Est Réunion)", lien: "https://www.reunionest.fr/agenda/x" })).toBe(false);
    expect(repris({ publie_par: "CINOR", source: "CINOR", lien: undefined })).toBe(true);
  });

  it("reads the tourist office of the East, its titles as written and its terms on each event", () => {
    const list = parseOtiEst(fixture("oti-est.html"), NOW);
    expect(list).toHaveLength(10);
    expect(list.every((e) => e.publie_par === OTI_EST && !e.description)).toBe(true);
    expect(list[1]).toMatchObject({ titre: "🎀 Grande Marche Rose : rendez-vous le 24 octobre ! 🎀", seances: [{ debut: "2026-10-24" }], commune: "Saint-Benoît" });
    expect(list.find((e) => e.titre.startsWith("FOLIES FLORALES"))).toMatchObject({ seances: [{ debut: "2026-10-30", fin: "2026-11-01" }], commune: "La Plaine-des-Palmistes" });
    // The markets, without a date, are not events.
    expect(list.some((e) => /^Marché forain/.test(e.titre))).toBe(false);
  });

  it("takes each source from one line of the agendas: its reading, its credit and its coverage", () => {
    const possession = AGENDAS.find((a) => a.id === "la_possession")!;
    expect(COVERED).toContain("La Possession");
    expect(SOURCES_LUES).toContain(possession.source);
    expect(COVERED).not.toContain("Entre-Deux");
    expect(COVERED.every((c) => AGENDAS.some((a) => a.commune === c || a.couvre?.includes(c)))).toBe(true);
    expect(new Set(AGENDAS.map((a) => a.id)).size).toBe(AGENDAS.length);
  });

  it("understands when", () => {
    expect(periode("ce_week_end", NOW)).toMatchObject({ du: "2026-10-24", au: "2026-10-25", nom: "ce week-end" });
    expect(periode("ce week-end", new Date("2026-10-21T04:00:00Z"))).toMatchObject({ du: "2026-10-23", au: "2026-10-25" });
    expect(periode("ce soir", NOW)).toMatchObject({ du: "2026-10-24", au: "2026-10-24", soir: true });
    expect(periode("demain", NOW)).toMatchObject({ du: "2026-10-25", au: "2026-10-25" });
    expect(periode("samedi", NOW)).toMatchObject({ du: "2026-10-24", au: "2026-10-24" });
    expect(periode("mardi", NOW)).toMatchObject({ du: "2026-10-27", au: "2026-10-27" });
    expect(periode("31/10", NOW)).toMatchObject({ du: "2026-10-31", au: "2026-10-31" });
    expect(periode("n'importe quand", NOW)).toMatchObject({ du: "2026-10-24", au: "2026-11-07", incompris: true });
  });

  it("counts this weekend as the page /evenements/ce-week-end does: Friday from 17:00, a holiday Monday with it", () => {
    // Tuesday 03/11/2026, Friday 06/11/2026, and Thursday 25/03/2027 before Easter Monday 29/03/2027.
    expect(periode("ce_week_end", new Date("2026-11-03T06:00:00Z"))).toMatchObject({ du: "2026-11-06", au: "2026-11-08", vendredi: "17:00" });
    expect(periode("ce_week_end", new Date("2026-11-06T06:00:00Z"))).toMatchObject({ du: "2026-11-06", vendredi: "17:00" });
    expect(periode("ce_week_end", new Date("2026-11-07T06:00:00Z"))).toMatchObject({ du: "2026-11-07", au: "2026-11-08", vendredi: undefined });
    expect(periode("ce_week_end", new Date("2027-03-25T06:00:00Z"))).toMatchObject({ du: "2027-03-26", au: "2027-03-29" });
    expect(periode("ce_week_end", new Date("2027-03-29T06:00:00Z"))).toMatchObject({ du: "2027-03-29", au: "2027-03-29" });
    expect(periode("le week-end prochain", new Date("2026-11-07T06:00:00Z"))).toMatchObject({ du: "2026-11-13", au: "2026-11-15", vendredi: "17:00" });
    const tuesday = new Date("2026-11-03T06:00:00Z");
    const p = periode("ce_week_end", tuesday);
    const at = (debut: string, fin?: string) => inPeriod({ titre: "x", seances: [{ debut, fin }] } as never, p, tuesday).length;
    // Friday daytime is not the weekend yet; its evening, a Friday without hours and a fête into Saturday are.
    expect([at("2026-11-06T08:00"), at("2026-11-06T09:00", "2026-11-06T16:00")]).toEqual([0, 0]);
    expect([at("2026-11-06T18:00"), at("2026-11-06T14:00", "2026-11-06T22:00"), at("2026-11-06"), at("2026-11-06T10:00", "2026-11-07T18:00")]).toEqual([1, 1, 1, 1]);
  });

  it("puts first what begins this weekend, before a match running since Wednesday, and the seasons last", () => {
    const tuesday = new Date("2026-11-03T06:00:00Z");
    const row = (titre: string, debut: string, fin?: string) => ({ e: { titre }, seances: [{ debut, fin }] });
    const rows = [
      row("Volley depuis mercredi", "2026-11-04T09:00", "2026-11-07T18:00"),
      row("Exposition", "2026-10-01", "2026-12-31"),
      row("Concert du samedi", "2026-11-07T20:00"),
      row("Marché du vendredi soir", "2026-11-06T17:00", "2026-11-06T22:00"),
    ];
    expect([...rows].sort(order(periode("ce_week_end", tuesday))).map((r) => r.e.titre))
      .toEqual(["Marché du vendredi soir", "Concert du samedi", "Volley depuis mercredi", "Exposition"]);
    // Over the two weeks, by their first day as before.
    expect([...rows].sort(order(periode(undefined, tuesday))).map((r) => r.e.titre))
      .toEqual(["Volley depuis mercredi", "Marché du vendredi soir", "Concert du samedi", "Exposition"]);
  });

  it("tells each date of the Théâtre Luc Donat as its agreement asks: its facts, its genre, its link, « Source : » and the hour read", async () => {
    const b = body(await agenda(await plannedCache(), "Le Tampon", undefined, undefined, NOW, 300));
    const donat = b.evenements.filter((e: EventRow) => e.publie_par === "Théâtre Luc Donat");
    expect(donat.length).toBeGreaterThan(0);
    for (const e of donat) {
      expect(e.source).toMatch(/^Théâtre Luc Donat \(site lu le \p{L}+ \d\d\/\d\d à \d\d:\d\d\)$/u);
      expect(e.lien).toMatch(/^https:\/\/www\.theatrelucdonat\.re\/prog\//);
      expect([e.description, e.billetterie, e.image]).toEqual([undefined, undefined, undefined]);
    }
    expect(donat.find((e: EventRow) => e.titre === "Le journal des voleurs")).toMatchObject({ categories: ["Danse"], genres: ["danse"], lieu: "Théâtre Luc Donat" });
  });

  it("tells each date of the Kabardock as its agreement of 06/11 asks: title, day, hall, genre, its link, « Source : » and the hour read", async () => {
    const b = body(await agenda(cache(), "Le Port", undefined, undefined, NOW, 300));
    const kab = b.evenements.filter((e: EventRow) => e.publie_par === "Kabardock");
    expect(kab.length).toBeGreaterThan(0);
    for (const e of kab) {
      expect(e.source).toMatch(/^Kabardock \(site lu le \p{L}+ \d\d\/\d\d à \d\d:\d\d\)$/u);
      expect(e.lien).toMatch(/^https:\/\/kabardock\.com\/spectacle\//);
      // Its agreement covers neither text nor picture nor price, « Gratuit » included.
      expect([e.description, e.billetterie, e.image, e.prix]).toEqual([undefined, undefined, undefined, undefined]);
    }
    expect(kab.find((e: EventRow) => e.titre === "Dock Session")).toMatchObject({ categories: ["Scène découverte"], lieu: "Kabardock", commune: "Le Port" });
    expect(JSON.stringify(b.non_repris ?? "")).not.toContain("Kabardock");
  });

  it("serves an agenda whose agreement leaves out the price without it, « Gratuit » included; the others keep theirs", () => {
    const kab = AGENDAS.find((a) => a.id === "kabardock")!;
    const row = { id: "x", titre: "Dock Session", seances: [{ debut: "2026-11-06" }], lieu: "Kabardock", commune: "Le Port", prix: "Gratuit", lien: "https://kabardock.com/spectacle/dock-session-5/" } as Parameters<typeof servis>[1][number];
    expect(kab.sans_prix).toBe(true);
    expect(servis(kab, [row])[0].prix).toBeUndefined();
    expect(row.prix).toBe("Gratuit");
    expect(servis({ ...kab, sans_prix: undefined }, [row])[0].prix).toBe("Gratuit");
  });

  it("reads L'Étang-Salé's list as its agreement of 06/11 asks: title, day, hour, place when given, link; no category nor text", () => {
    const list = parseEtangSale(fixture("etang-sale.html"), NOW);
    expect(list).toHaveLength(11);
    expect(list.map((e) => [e.titre, e.seances[0].debut, e.lieu])).toContainEqual(["Loto Quine Les Petits Flamboyants", "2026-11-13T18:00", "Blue Bayou"]);
    expect(list.filter((e) => e.lieu).map((e) => e.lieu)).toEqual(["Blue Bayou", "Complexe sportif du Centenaire", "Blue Bayou", "Blue Bayou"]);
    // Several days: said by its title.
    expect(list[0]).toMatchObject({ titre: "Compétitions sportives : 06 - 08 novembre", seances: [{ debut: "2026-11-06", fin: "2026-11-08" }] });
    expect(list.find((e) => e.titre === "CONCERT AURUS & MONIQUE B THOMAS")).toEqual({
      id: "https://www.letangsale.fr/mes-acces-rapides/telechargements/l-agenda-des-manifestations/762-aurus-monique-b-thomas/2026-11-10-20-00",
      titre: "CONCERT AURUS & MONIQUE B THOMAS",
      seances: [{ debut: "2026-11-10T20:00" }],
      lieu: undefined,
      commune: "L'Étang-Salé",
      categories: [],
      lien: "https://www.letangsale.fr/mes-acces-rapides/telechargements/l-agenda-des-manifestations/762-aurus-monique-b-thomas/2026-11-10-20-00",
      publie_par: "Ville de L'Étang-Salé",
    });
    expect(list.every((e) => !e.description && !e.prix && !e.image && !e.categories.length)).toBe(true);
    // A page without its list: nothing, never guessed.
    expect(parseEtangSale("<html><body>Maintenance</body></html>", NOW)).toEqual([]);
  });

  it("reads on L'Étang-Salé's event pages the last day of the three soonest over a period, each page kept a week", async () => {
    // « Début : 7 Novembre 2026 », « Fin : 8 Novembre 2026 »; an event of a day says « Date : ».
    expect(finEtangSale(fixture("etang-sale_758.html"))).toBe("2026-11-08");
    expect(finEtangSale(fixture("etang-sale_769.html"))).toBeUndefined();
    expect(finEtangSale(fixture("etang-sale_773.html"))).toBeUndefined();
    expect(finEtangSale("<html><body>Maintenance</body></html>")).toBeUndefined();
    const etang = AGENDAS.find((a) => a.id === "etang_sale")!;
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    const page = (n: number) => read.filter((u) => new RegExp(`/${n}-`).test(u)).length;
    const got = (await etang.load(c, NOW)).value;
    // Odyssea's hour as the town hall publishes it, and its last day from its page; the loto of a day unchanged.
    expect(got.find((e) => e.titre === "Odyssea Réunion 2026")!.seances).toEqual([{ debut: "2026-11-07T09:18", fin: "2026-11-08" }]);
    expect(got.find((e) => e.titre === "Loto Quine Les Petits Flamboyants")!.seances).toEqual([{ debut: "2026-11-13T18:00" }]);
    expect(got.find((e) => e.titre === "Compétitions sportives : 06 - 08 novembre")!.seances).toEqual([{ debut: "2026-11-06", fin: "2026-11-08" }]);
    // The list, then three pages: the soonest over a period (a link without a day) whose title gives none. Neither those
    // on given days (« …/762-aurus-monique-b-thomas/2026-11-10-20-00 ») nor the competitions, nor the later lotos.
    expect(read.filter((u) => u.includes("letangsale"))).toHaveLength(4);
    expect([758, 769, 773, 772, 768, 770, 762].map(page)).toEqual([1, 1, 1, 0, 0, 0, 0]);
    // The list read again two hours later: the pages kept, not read again; a week later, read again.
    t += 2 * 3600_000;
    read.length = 0;
    expect((await etang.load(c, new Date(t))).value.find((e) => e.titre === "Odyssea Réunion 2026")!.seances[0].fin).toBe("2026-11-08");
    expect(read.filter((u) => u.includes("letangsale"))).toEqual(["https://www.letangsale.fr/mes-acces-rapides/telechargements/l-agenda-des-manifestations?limit=50"]);
    t += 7 * 86400_000;
    read.length = 0;
    await etang.load(c, new Date(t));
    expect(page(758)).toBe(1);
    // A page that does not answer: the event keeps its first day, the list is served.
    down = /\/758-/;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const sans = (await etang.load(new Cache(new MemoryStore(), () => NOW.getTime()), NOW)).value;
    expect(sans.find((e) => e.titre === "Odyssea Réunion 2026")!.seances).toEqual([{ debut: "2026-11-07T09:18" }]);
    expect(sans).toHaveLength(11);
    // Said in the logs, with the source and the reason, never the page's address.
    const said = err.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("fiche non lue"));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^source agenda_etang_sale : fiche non lue, l'événement garde son premier jour \(agenda_etang_sale: .+\)$/);
    expect(said[0]).not.toContain("letangsale");
    err.mockRestore();
    // Through the tool: said with both days, from the scheduled event's copy, a view reading nothing of the site. The
    // scheduled event reads it again every 3 hours, the list and its three pages (its `requetes`, BUDGET.md).
    down = undefined;
    let u = NOW.getTime();
    const tc = new Cache(new MemoryStore(), () => u);
    const odyssea = async () => body(await agenda(tc, "L'Étang-Salé", "a_venir", undefined, new Date(u), 300)).evenements?.find((e: EventRow) => e.titre === "Odyssea Réunion 2026");
    read.length = 0;
    expect((await odyssea())).toBeUndefined();
    expect(read.some((x) => x.includes("letangsale"))).toBe(false);
    await refreshPlanned(tc, new Date(u));
    expect(read.filter((x) => x.includes("letangsale"))).toHaveLength(1 + ETANG_SALE_PAGES);
    expect((await odyssea()).quand).toBe("du samedi 07/11 à 09:18 au dimanche 08/11");
    u += 2 * 3600_000;
    read.length = 0;
    await refreshPlanned(tc, new Date(u));
    expect((await odyssea()).quand).toBe("du samedi 07/11 à 09:18 au dimanche 08/11");
    expect(read.some((x) => x.includes("letangsale"))).toBe(false);
    // Three hours after: the list read again, its three pages kept in the scheduled event's bundle, not read again
    // (they were at each reading of the list until 04/12/2026); a week after, read again.
    u += 3600_000;
    await refreshPlanned(tc, new Date(u));
    expect(read.filter((x) => x.includes("letangsale"))).toEqual(["https://www.letangsale.fr/mes-acces-rapides/telechargements/l-agenda-des-manifestations?limit=50"]);
    expect((await odyssea()).quand).toBe("du samedi 07/11 à 09:18 au dimanche 08/11");
    u += 7 * 86400_000;
    read.length = 0;
    await refreshPlanned(tc, new Date(u));
    expect(read.filter((x) => x.includes("letangsale"))).toHaveLength(1 + ETANG_SALE_PAGES);
  });

  it("tells each date of L'Étang-Salé with « site de la commune de L'Étang-Salé » and the hour read, its sports programme left to the sport tool", async () => {
    const b = body(await agenda(await plannedCache(), "L'Étang-Salé", "a_venir", undefined, NOW, 300));
    const etang = b.evenements.filter((e: EventRow) => e.publie_par === "Ville de L'Étang-Salé");
    // Its sports programme is the sport tool's; the titles in capitals said as every agenda's (tools/casse.ts).
    expect(etang.map((e: EventRow) => e.titre)).toEqual(["Odyssea Réunion 2026", "Concert aurus & monique b thomas", "Loto Quine Les Petits Flamboyants", "Jazzrenyon live 2026", "Open 2K", "Ligue d'improvisation reunionnaise"]);
    for (const e of etang) {
      expect(e.source).toMatch(/^site de la commune de L'Étang-Salé, lu le \p{L}+ \d\d\/\d\d à\s\d\d:\d\d$/u);
      expect(e.lien).toMatch(/^https:\/\/www\.letangsale\.fr\/mes-acces-rapides\/telechargements\/l-agenda-des-manifestations\//);
      expect([e.description, e.billetterie, e.image, e.prix]).toEqual([undefined, undefined, undefined, undefined]);
    }
    expect(JSON.stringify(b.non_repris ?? "")).not.toContain("Étang-Salé");
  });

  it("tells each date of Bras-Panon with « site de la commune de Bras-Panon » in the tool too, as its agreement of 28/10 asks", async () => {
    const b = body(await agenda(cache(), "Bras-Panon", "a_venir", undefined, NOW, 300));
    const bp = b.evenements.filter((e: EventRow) => e.publie_par === "Ville de Bras-Panon");
    expect(bp.length).toBeGreaterThan(0);
    for (const e of bp) expect(e.source).toMatch(/^site de la commune de Bras-Panon, lu le \p{L}+ \d\d\/\d\d à\s\d\d:\d\d$/u);
    // A commune without such an agreement: said by publie_par and lu_le only.
    const tool = body(await agenda(cache(), undefined, undefined, undefined, NOW, 300));
    expect(tool.evenements.filter((e: EventRow) => e.publie_par === "Ville du Tampon").every((e: EventRow) => e.source === undefined)).toBe(true);
  });

  it("reads quoi « Kabardock » as the hall's name, not as a kabar: only its dates, plays included; « kabar » still asks concerts and fêtes", async () => {
    expect(matcher("Kabardock")?.nom).toBe("« Kabardock »");
    for (const q of ["kabar", "kabars", "un kabar ce soir"]) expect(matcher(q)?.nom).toBe("concerts et musique, fêtes et festivals");
    const b = body(await agenda(cache(), undefined, "a_venir", "Kabardock", NOW, 300));
    expect(b.evenements.length).toBeGreaterThan(1);
    for (const e of b.evenements) expect(e.lieu).toBe("Kabardock");
    expect(b.evenements.map((e: EventRow) => e.titre)).toContain("Dock Session");
    expect(b.resume).not.toMatch(/concerts et musique/);
  });

  it("gives the island's next two weeks, the same event once, from every agenda", async () => {
    const c = await plannedCache();
    const b = body(await agenda(c, undefined, undefined, undefined, NOW));
    expect(b.resume).toBe(`40 événements à La Réunion dans les deux semaines qui viennent (du samedi 24/10 au samedi 07/11)\u00a0; ${RESUME_REUNION_FR}.`.replace("40", String(b.nombre)));
    // Without the sports programmes of La Possession, L'Étang-Salé and Saint-Benoît: the sport tool's.
    // Saint-Benoît's 8 in since 20/11/2026: its site, read as the commune's public information, is linked (src/liens.ts).
    // Not the OTI Est's 8, suspended (its robots.txt closes it to the AI crawlers).
    expect(b.nombre).toBe(93);
    expect(b.evenements).toHaveLength(40);
    // The tool asks for 25 (LISTED_OUTIL, server.ts), the pages keep 40: the first 25 of the same list, the count whole.
    expect(LISTED_OUTIL).toBe(25);
    const short = body(await agenda(c, undefined, undefined, undefined, NOW, LISTED_OUTIL));
    expect(short.nombre).toBe(93);
    expect(short.evenements).toEqual(b.evenements.slice(0, 25));
    // Through the MCP endpoint, at the same hour.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const rpc = new Request("https://rundata.re/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "evenements", arguments: {} } }) });
      const tool = JSON.parse((await (await handle(rpc, c)).json()).result.content[0].text);
      expect(tool.nombre).toBe(93);
      // The endpoint puts no-break spaces before « : ; ? ! » (insecables): compared without them.
      const titles = (l: EventRow[]) => l.map((e) => e.titre.replace(/[\u00a0\u202f]/g, " "));
      expect(titles(tool.evenements)).toEqual(titles(b.evenements.slice(0, 25)));
    } finally {
      vi.useRealTimers();
    }
    expect(b.evenements.filter((e: { titre: string }) => e.titre === "Visite guidée de la Maison Carrère")).toHaveLength(1);
    // Petite-Île's, which gives the place.
    expect(b.evenements.find((e: { titre: string }) => /^Fête de l'ail/.test(e.titre))).toMatchObject({ titre: "Fête de l'ail 2026", quand: "du vendredi 23/10 au dimanche 25/10", lieu: "Domaine du Relais", commune: "Petite-Île", publie_par: "Ville de Petite-Île", lu_le: "samedi 24/10 à 08:00" });
    expect(b.evenements.filter((e: { titre: string }) => /^Fête de l'ail/.test(e.titre))).toHaveLength(1);
    const all = body(await agenda(c, undefined, undefined, undefined, NOW, 300));
    expect(new Set(all.evenements.map((e: { publie_par: string }) => e.publie_par))).toEqual(new Set(["Ville du Tampon", "Ville du Port", "Commune de Trois-Bassins", "CINOR", "Mairie de Saint-Paul", "Ville de Saint-André",
      "Le Séchoir", "TÉAT La Réunion", "Cité des Arts", "Kabardock", "Bisik", "Théâtre Luc Donat", "CDNOI", "Léspas", "Ville de La Possession", "Ville de L'Étang-Salé",
      "Ville de Petite-Île", "Ville de Bras-Panon", "Ville de Saint-Benoît"]));
    // Last year's posts of Saint-Louis are past; nothing of theirs.
    expect(b.evenements.some((e: { publie_par: string }) => e.publie_par === "Ville de Saint-Louis")).toBe(false);
    expect(asked.every((ua) => ua === "rundata.re (+https://rundata.re/a-propos#lecteur; contact@rundata.re)")).toBe(true);
    // Twenty-six agendas (two pages for Bras-Panon and for the Théâtre Luc Donat; Saint-Louis's is read by the scheduled
    // event; the Ville de Saint-Denis's OpenAgenda since 01/12/2026), the pages of the four shows on both TÉAT stages,
    // and those of three events of L'Étang-Salé over a period.
    expect(asked).toHaveLength(33);
    expect(read.some((u) => u.includes("reunionest.fr"))).toBe(false);
  });

  it("gives the tool a short coverage, its numbers counted from the list the page /evenements gives whole, and the sources of the events it shows", async () => {
    // From the list of agendas: the agendas and halls read, the communes read through their mairie's news.
    const read = AGENDAS.filter((a) => !a.partiel && a.id !== PROPOSITIONS_ID && a.id !== CONNECTEURS_ID);
    expect(AGENDAS_LUS).toBe(read.length);
    expect(read.filter((a) => a.source === SALLES_SOURCE).length).toBeGreaterThan(0);
    const news = new Set(AGENDAS.filter((a) => a.partiel).map((a) => a.commune));
    expect(MAIRIES_ACTUALITES).toBe(news.size);
    // The same communes as the page's coverage names.
    expect(/Actualités des mairies, pour les seuls événements qu'elles annoncent avec leur date \(pas un agenda complet\) : ([^.]+)\./.exec(COUVERTURE)![1].split(", ").length).toBe(MAIRIES_ACTUALITES);
    expect(COUVERTURE_OUTIL).toBe(
      `${AGENDAS_LUS} agendas et programmes de salles lus, et les actualités de ${MAIRIES_ACTUALITES} mairies : la liste, les communes sans agenda lu et les sites non repris sur https://rundata.re/evenements#h-couv. ` +
        "Pas encore lus : les bars et les clubs, les billetteries privées. Un événement absent ici peut quand même avoir lieu (voir le site ou la page Facebook de la salle ou de la mairie). Chaque événement dit qui le publie, renvoie à sa page et dit quand rundata.re l'a lu.",
    );
    // The page the link names, and its anchor, with the whole coverage.
    const c = cache();
    await refreshPlanned(c, NOW);
    const html = await (await handle(new Request("https://rundata.re/evenements"), c)).text();
    expect(html).toContain('<h2 id="h-couv">');
    const tool = body(await agenda(c, "Saint-Philippe", undefined, undefined, NOW));
    const page = body(await agenda(c, "Saint-Philippe", undefined, undefined, NOW, undefined, false, true));
    // The page's, its whole list, then the mairies read that announce nothing to come, if any (mairiesMuettes).
    expect(tool.couverture).toBe(COUVERTURE_OUTIL);
    expect(page.couverture.startsWith(COUVERTURE)).toBe(true);
    // The sites not taken stay in non_repris, the same in both.
    expect(tool.non_repris).toBe(page.non_repris);
    // The sources: those of the events shown, licence and attribution with them; the page keeps every agenda read.
    const names = (b: { sources: { source: string }[] }) => b.sources.map((x) => x.source);
    expect(tool.evenements.length).toBeGreaterThan(0);
    expect(names(tool).length).toBeLessThan(names(page).length);
    expect(names(page)).toEqual(expect.arrayContaining(names(tool)));
    expect(tool.sources.every((x: { licence?: string; attribution?: string }) => x.licence && x.attribution)).toBe(true);
    expect(new Set(tool.evenements.map((e: { publie_par: string }) => e.publie_par))).toEqual(new Set(["Mairie de Saint-Philippe"]));
    expect(names(tool)).toHaveLength(1);
  });

  it("says which commune's site each event of a mairie comes from and when it was read, keeping what each site's terms allow", async () => {
    // The pages: every event's line. The tool's answer below.
    const all = body(await agenda(await plannedCache(), undefined, undefined, undefined, NOW, 300, false, true));
    type Row = { publie_par: string; source?: string; description?: string; lien?: string };
    const by = (p: string): Row[] => all.evenements.filter((e: Row) => e.publie_par === p);
    const tampon = by("Ville du Tampon");
    expect(tampon.length).toBeGreaterThan(0);
    // Read as the commune's public information since 20/11/2026: its facts, without its text, each linking to its own page.
    expect(tampon.every((e) => e.source === "site de la commune du Tampon, lu le samedi 24/10 à 08:00" && !e.description && e.lien?.startsWith("https://letampon.fr/agenda/"))).toBe(true);
    // Le Port's allow reproducing them, with « www.ville-port.re », never cut from its « © ».
    expect(by("Ville du Port").every((e) => e.source === "site de la commune du Port (©\u00a0www.ville-port.re), lu le samedi 24/10 à 08:00")).toBe(true);
    expect(by("Ville du Port").some((e) => e.description)).toBe(true);
    // Les Trois-Bassins's legal notice asks for « Commune de Trois-Bassins – trois-bassins.re » as the source.
    expect(by("Commune de Trois-Bassins").length).toBeGreaterThan(0);
    expect(by("Commune de Trois-Bassins").every((e) => e.source === "site de la commune de Trois-Bassins (Commune de Trois-Bassins \u2013 trois-bassins.re), lu le samedi 24/10 à 08:00")).toBe(true);
    // The rows of the pages say them with the hour the terms ask; the others' hour once per source under the list (web/agenda.ts luesNote).
    const due = (p: string) => by(p).map((e) => (e as Row & { source_due?: string }).source_due);
    expect(due("Ville du Port").every((x) => x === "site de la commune du Port (©\u00a0www.ville-port.re), lu le samedi 24/10 à 08:00")).toBe(true);
    expect(due("Commune de Trois-Bassins").every((x) => x === "site de la commune de Trois-Bassins (Commune de Trois-Bassins \u2013 trois-bassins.re), lu le samedi 24/10 à 08:00")).toBe(true);
    expect(due("Ville de Saint-André").every((x) => x === "site de la commune de Saint-André, lu le samedi 24/10 à 08:00")).toBe(true);
    expect(due("Ville du Tampon").every((x) => x === undefined)).toBe(true);
    expect(by("Mairie de Saint-Paul")[0].source).toBe("site de la commune de Saint-Paul, lu le samedi 24/10 à 08:00");
    for (const [p, commune] of [["Ville de Saint-André", "de Saint-André"], ["Ville de L'Étang-Salé", "de L'Étang-Salé"], ["Ville de La Possession", "de La Possession"], ["Ville de Petite-Île", "de Petite-Île"], ["Ville de Bras-Panon", "de Bras-Panon"]]) {
      expect(by(p).length, p).toBeGreaterThan(0);
      expect(by(p).every((e) => !e.description && e.source === `site de la commune ${commune}, lu le samedi 24/10 à 08:00`), p).toBe(true);
    }
    // Petite-Île and Saint-Benoît, read as the communes' public information since 20/11/2026: each event its own page
    // (Petite-Île's home page and nothing of Saint-Benoît's before 20/11/2026).
    expect(by("Ville de Petite-Île").every((e) => e.lien?.startsWith("https://www.petite-ile.re/actualites/agenda/"))).toBe(true);
    expect(by("Ville de Saint-Benoît").length).toBeGreaterThan(0);
    expect(by("Ville de Saint-Benoît").every((e) => !e.description && e.source === "site de la commune de Saint-Benoît, lu le samedi 24/10 à 08:00" && e.lien?.startsWith("https://www.saint-benoit.re/evenements/articles/"))).toBe(true);
    // Bras-Panon's terms say nothing of links: each its own page.
    expect(by("Ville de Bras-Panon").every((e) => e.lien?.startsWith("https://www.braspanon.re/fr/ev/"))).toBe(true);
    // Not a commune's site: no such line.
    expect(all.evenements.filter((e: Row) => ["CINOR", "TÉAT La Réunion", "OTI EST REUNION — Droits réservés"].includes(e.publie_par)).every((e: Row) => e.source === undefined)).toBe(true);
    // The tool: a line only where a site's terms or agreement ask a mention with each event (Le Port's « © »), the others
    // said by publie_par and lu_le; no picture.
    const tool = body(await agenda(await plannedCache(), undefined, undefined, undefined, NOW, 300));
    const inTool = (p: string): (Row & { lu_le?: string; image?: string })[] => tool.evenements.filter((e: Row) => e.publie_par === p);
    expect(inTool("Ville du Port").every((e) => e.source === "site de la commune du Port (©\u00a0www.ville-port.re), lu le samedi 24/10 à 08:00")).toBe(true);
    expect(inTool("Commune de Trois-Bassins").length).toBeGreaterThan(0);
    expect(inTool("Commune de Trois-Bassins").every((e) => e.source === "site de la commune de Trois-Bassins (Commune de Trois-Bassins \u2013 trois-bassins.re), lu le samedi 24/10 à 08:00")).toBe(true);
    expect(tool.sources.some((s: { attribution: string }) => s.attribution === "Commune de Trois-Bassins \u2013 trois-bassins.re")).toBe(true);
    expect(inTool("Ville du Tampon").every((e) => e.source === undefined && e.lu_le === "samedi 24/10 à 08:00")).toBe(true);
    expect(inTool("Mairie de Saint-Paul").every((e) => e.source === undefined)).toBe(true);
    // The tool keeps its fields: no line for the pages.
    expect(tool.evenements.some((e: { source_due?: string }) => "source_due" in e && e.source_due !== undefined)).toBe(false);
    expect(tool.evenements.some((e: { image?: string }) => e.image)).toBe(false);
  });

  it("leaves the communes' sports programmes to the sport tool, not the sports events", async () => {
    for (const t of ["Agenda sportif", "Agenda sportif du 22 au 24 octobre", "Planning des compétitions sportives du 23 au 25 octobre 2026", "Programme sportif du week-end", "Le calendrier sportif de novembre", "Planning des rencontres sportives", "Compétitions sportives : 06 - 08 novembre", "Compétitions sportives du 13 au 15 novembre"]) {
      expect(programmeSportif({ titre: t }), t).toBe(true);
    }
    for (const t of ["1er Rally National Grand Est", "Grand Raid 2026", "Match de gala : Saint-Pierre – Le Tampon", "Agenda culturel", "Sportifs à l'honneur", "Planning des vacances", "Programme sport-santé", "Compétitions sportives handisport"]) {
      expect(programmeSportif({ titre: t }), t).toBe(false);
    }
    const c = await plannedCache();
    const all = body(await agenda(c, undefined, undefined, undefined, NOW, 300));
    const titles = all.evenements.map((e: { titre: string }) => e.titre);
    expect(titles.filter((t: string) => programmeSportif({ titre: t }))).toEqual([]);
    expect(titles).toContain("1er Rally National Grand Est");
    // Read with their agendas, kept in their copy for the sport tool.
    expect((await programmesSportifs(c)).map(({ e, agenda }) => [agenda.id, e.titre, e.seances])).toEqual([
      ["etang_sale", "Compétitions sportives : 06 - 08 novembre", [{ debut: "2026-11-06", fin: "2026-11-08" }]],
      ["la_possession", "Agenda sportif du 22 au 24 octobre", [{ debut: "2026-10-22", fin: "2026-10-24" }]],
      // Saint-Benoît's too since 20/11/2026, its site read as the commune's public information and linked.
      ["saint_benoit", "Agenda sportif", [{ debut: "2026-10-23", fin: "2026-10-25" }]],
    ]);
    // By the same rules as the agenda tool: no sentence of the text.
    const programmes = await programmesSportifs(c);
    expect(programmes.every(({ e }) => !e.description)).toBe(true);
  });

  it("answers tonight, with the hours", async () => {
    const b = body(await agenda(await plannedCache(), undefined, "ce_soir", "concert", NOW));
    expect(b.resume).toBe(`4 événements (concerts et musique) à La Réunion ce soir\u00a0; ${RESUME_REUNION_FR}.`);
    // The DKLO at Tan Rouge says « Cirque et musique » only after its first sentence: that text is not kept, the genre
    // it names is (`themes`), so the search still finds it.
    expect(b.evenements.map((e: { titre: string }) => e.titre)).toEqual(["Calogero", "Olivier Ker Ourio", "DKLO Tan Rouge", "Somèn kréol – Plato Zartis"]);
    expect(b.evenements[0]).toMatchObject({ lieu: "TÉAT Plein Air", commune: "Saint-Paul", genres: ["concert"], publie_par: "TÉAT La Réunion" });
    expect(b.evenements[3]).toMatchObject({ quand: "samedi 24/10 de 18:00 à 23:00", commune: "Les Trois-Bassins" });
    // The genres are never returned as words of the source: no `themes` in a row.
    expect(b.evenements[2]).not.toHaveProperty("themes");
    expect(b.evenements[2].description).toBe("14h30 & 17h Les contes Calumet – Contes 2×30 min Les Contes Calumet, spectacle ZINZIN de Jean Bernard Ifanohiza.");
  });

  it("answers for a commune, with what its agenda gives", async () => {
    const { value, vide } = await withVide("evenements", () => agenda(cache(), "Saint-Gilles", "a_venir", undefined, NOW));
    const b = body(value);
    expect(vide).toBe(false);
    expect(b.lieu.commune).toBe("Saint-Paul");
    // From Saint-Paul's export, which writes the hyphen where its API wrote a dash.
    expect(b.evenements.map((e: { titre: string }) => e.titre)).toContain("La Koupe Kartié - Saint-Gilles-les-Bains");
    expect(b.evenements.every((e: { commune: string }) => e.commune === "Saint-Paul")).toBe(true);
  });

  it("credits a commune's own agenda read even when it gives nothing, beside the events shown elsewhere (Saint-André, 21/11/2026)", async () => {
    const b = body(await agenda(cache(), "Saint-André", "2026-11-28", undefined, NOW));
    expect(b.nombre).toBe(0);
    expect(b.sources.map((x: { attribution?: string }) => x.attribution)).toContain("Ville de Saint-André");
  });

  // 30/11/2026: saintdenis.re refuses our reads; the Ville's own agenda on OpenAgenda, official and public, is read
  // instead, empty that day. Its silence is the agenda's, never said to be the Ville's.
  it("reads the Ville de Saint-Denis's own OpenAgenda, credits it even empty, and never says the Ville announces nothing", async () => {
    expect(AGENDAS).toContain(SAINT_DENIS_OPENAGENDA);
    expect(COVERED).toContain("Saint-Denis");
    expect((await SAINT_DENIS_OPENAGENDA.load(cache(), NOW)).value).toEqual([]);
    const b = body(await agenda(cache(), "Saint-Denis", "a_venir", undefined, NOW));
    expect(b.sources.map((x: { attribution?: string }) => x.attribution)).toContain("Ville de Saint-Denis, via OpenAgenda");
    expect(JSON.stringify(b)).not.toMatch(/mairie de Saint-Denis n.annonce/);
    // Its events, once published, go out under its name, with their link to openagenda.com.
    const [e] = parseOpenAgenda(JSON.parse(fixture("openagenda_cinor.json")), SAINT_DENIS_OPENAGENDA.nom);
    expect(e.publie_par).toBe("Ville de Saint-Denis, via OpenAgenda");
  });

  it("says a mairie whose sites were all read and announce nothing to come, dated, on the tool and /evenements alike (24/11/2026)", async () => {
    // Sainte-Marie's two sites, both read by the scheduled event: its agenda (Tribe) answers with no event, and its news
    // with no post. Both read: the sentence, with the oldest of the two reads.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (/ville-saintemarie\.re\/wp-json\/wp\/v2\/posts/.test(String(url)) ? Promise.resolve(new Response("[]"))
      : /ville-saintemarie\.re\/wp-json\/tribe/.test(String(url)) ? real(url, init) : Promise.resolve(new Response("", { status: 503 }))));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = cache();
    await refreshPlanned(c, NOW);
    err.mockRestore();
    vi.stubGlobal("fetch", real);
    const phrase = "la mairie de Sainte-Marie n'annonce aucun événement en ce moment (dernière lecture le 24/10 à 08:00)";
    const b = body(await agenda(c, "Sainte-Marie", "2026-11-28", undefined, NOW));
    expect(b.resume).toBe(`Aucun événement trouvé à Sainte-Marie samedi 28/11\u00a0; ${phrase}\u00a0; 9 ailleurs sur l'île.`);
    expect(b.mairies_sans_evenement).toEqual([phrase]);
    // The whole island: the same sentence, apart; and on the page, in what is covered.
    expect(body(await agenda(c, undefined, undefined, undefined, NOW)).mairies_sans_evenement).toEqual([phrase]);
    expect(body(await agenda(c, undefined, undefined, undefined, NOW, 1000, false, true)).couverture).toContain(` La mairie de Sainte-Marie n'annonce aucun événement en ce moment (dernière lecture le 24/10 à 08:00).`);
  });

  it("never says a mairie announces nothing when one of its sites failed, nor where events are to come (24/11/2026)", async () => {
    // Sainte-Marie's news not read (503): its message of failure stays, no sentence.
    const c = await plannedCache();
    const b = body(await agenda(c, "Sainte-Marie", "2026-11-28", undefined, NOW));
    expect(JSON.stringify(b)).not.toContain("n'annonce aucun événement en ce moment");
    expect(b.mairies_sans_evenement).toBeUndefined();
    // Saint-André's feed has events to come, though none on that day: the sentence of the day, never « en ce moment ».
    const s = body(await agenda(c, "Saint-André", "2026-11-28", undefined, NOW));
    expect(s.resume).toContain("n'en annonce aucun");
    expect(s.resume).not.toContain("en ce moment");
    // A commune no site of which is read keeps its sentence (Les Avirons).
    expect(body(await agenda(c, "Les Avirons", undefined, undefined, NOW)).resume).toContain("ni la mairie des Avirons ni une salle de la commune ne publient d'agenda lisible");
  });

  it("says a commune's own site read with nothing announced, with the hour of its read, on the tool and its tile (23/11/2026)", async () => {
    const b = body(await agenda(cache(), "Saint-André", "2026-11-28", undefined, NOW));
    expect(b.nombre).toBe(0);
    expect(b.resume).toMatch(/^Aucun événement trouvé à Saint-André [^;]+ ; le site de la commune de Saint-André, lu le 24\/10 à 08:00, n'en annonce aucun ; \d+ ailleurs sur l'île/);
    // A genre asked: the site may announce another kind, nothing said of it.
    expect(body(await agenda(cache(), "Saint-André", "2026-11-28", "concert", NOW)).resume).not.toContain("n'en annonce aucun");
    // A commune not read says nothing of a site.
    expect(body(await agenda(cache(), "Entre-Deux", "2026-11-28", undefined, NOW)).resume).not.toContain("n'en annonce aucun");
    // Two sites read, the oldest first, each with its hour.
    expect(rienAnnonce([{ site: "site de la commune de Cilaos", lu_le: "2026-10-23T22:00:00Z" }, { site: "agenda de l'office", lu_le: "2026-10-24T04:00:00Z" }]))
      .toBe("le site de la commune de Cilaos, lu le 24/10 à 02:00, et le agenda de l'office, lu le 24/10 à 08:00, n'en annoncent aucun");
    // The pages' copy: the commune's tile says the site read, in the validated words.
    const page = await buildAgenda(cache(), NOW);
    expect(page.sites_lus?.["Saint-André"]).toEqual([{ site: "site de la commune de Saint-André", lu_le: NOW.toISOString() }]);
    const empty = { value: { ...page, evenements: [] }, fetchedAt: NOW, stale: false };
    expect(communeEvents(pageOf("saint-andre")!, empty, NOW)).toEqual({ valeur: "Rien d'annoncé", detail: "d'ici quinze jours, d'après le site de la commune lu le 24/10 à 08:00" });
    expect(communeEvents(pageOf("entre-deux")!, empty, NOW)).toEqual({ valeur: "Rien d'annoncé", detail: "d'ici quinze jours dans les agendas lus" });
  });

  it("dates its answer by the oldest agenda served, read by the scheduled event, as /evenements says it (23/11/2026)", async () => {
    const store = new MemoryStore();
    const before = new Date(NOW.getTime() - 6 * 3600_000);
    await plannedCache(new Cache(store, () => before.getTime()), before);
    const { value, lectures } = await withLectures(() => agenda(new Cache(store, () => NOW.getTime()), undefined, undefined, undefined, NOW));
    const f = fraicheur(body(value), lectures, NOW, { lentes: true });
    const page = await buildAgenda(new Cache(store, () => NOW.getTime()), NOW);
    expect(f.lue_a).toBe(localTime(before));
    expect(f.lue_a).toBe(localTime(new Date(page.lus_le!)));
    expect(f.lectures?.plus_ancienne).toBe(localTime(before));
  });

  it("says when a commune publishes no agenda, and what there is elsewhere", async () => {
    const { value, vide } = await withVide("evenements", () => agenda(cache(), "Entre-Deux", "ce_week_end", undefined, NOW));
    const b = body(value);
    // Nothing found where asked, whatever there is elsewhere: a question left without an answer (vide.ts).
    expect(vide).toBe(true);
    expect(b.resume).toMatch(/^Aucun événement trouvé à l'Entre-Deux ce week-end .*ni la mairie de l'Entre-Deux ni une salle de la commune ne publient d'agenda lisible\u00a0;.* ailleurs sur l'île\.$/);
    expect(b.ailleurs_sur_l_ile.length).toBeGreaterThan(0);
  });

  // 01/12/2026: an agenda whose site answers but whose read fails (a 404, a page of another shape) was said « sans
  // réponse », as one that does not answer.
  it("says apart the agendas whose site answers but whose read fails, in the tool and on /evenements", async () => {
    refused = /openagenda/;
    const b = body(await agenda(cache(), undefined, "ce_week_end", undefined, NOW));
    const three = ["CINOR", "Office de tourisme du Nord", "Ville de Saint-Denis, via OpenAgenda"];
    expect([b.indisponible, b.illisibles]).toEqual([three, three]);
    const html = agendaPage("https://rundata.re", { value: await buildAgenda(cache(), NOW), fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain(`<li>Ces sites répondent, mais rundata.re n&#39;a pas pu les lire à la dernière lecture (le 24/10 à 08:00)\u00a0: ${three.join(", ")}. Leurs événements peuvent manquer ici.</li>`);
    expect(html).not.toContain("Sans réponse à la dernière lecture");
  });

  it("sends a market asked to the directory, which has the markets held each week", async () => {
    const b = body(await agenda(cache(), "Saint-Paul", "aujourd_hui", "marché", NOW));
    expect(b.marches_reguliers).toBe(MARCHES_REGULIERS);
    const sentence = MARCHES_REGULIERS.slice(0, -1);
    if (!b.nombre) expect(b.resume).toContain(sentence);
    const none = body(await agenda(cache(), "Saint-Paul", "aujourd_hui", "zzz marché zzz", NOW));
    expect(none.nombre).toBe(0);
    expect(none.resume).toContain(sentence);
    // Its own point is not doubled by the summary's: « (quoi = « marché »). », never « »).. ».
    expect(none.resume).not.toMatch(/\.\.|\.\u00a0;/);
    expect(none.resume.endsWith(".")).toBe(true);
    expect(body(await agenda(cache(), "Saint-Paul", "aujourd_hui", "concert", NOW)).marches_reguliers).toBeUndefined();
  });

  it("answers without the agendas that fail, and names them", async () => {
    down = /openagenda/;
    const b = body(await agenda(cache(), undefined, "ce_week_end", undefined, NOW));
    expect(b.indisponible).toEqual(["CINOR", "Office de tourisme du Nord", "Ville de Saint-Denis, via OpenAgenda"]);
    expect(b.remises).toBeUndefined();
    expect(b.resume).toContain("3 agendas non lus cette fois : CINOR, Office de tourisme du Nord, Ville de Saint-Denis, via OpenAgenda (liste peut-être incomplète, à redemander dans une minute).");
    expect(b.illisibles).toBeUndefined();
    expect(b.evenements.length).toBeGreaterThan(0);
    down = /./;
    expect((await agenda(cache(), undefined, undefined, undefined, NOW)).isError).toBe(true);
  });

  it("no longer reads reunion.fr, its terms forbid it: said for the whole island and the big fêtes, in the validated words", async () => {
    const hosts: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      hosts.push(new URL(url).hostname);
      const f = file(url, typeof init?.body === "string" ? init.body : undefined);
      return f ? new Response(bytes(f)) : new Response("", { status: 503 });
    });
    const island = body(await agenda(cache(), undefined, undefined, undefined, NOW));
    expect(hosts.length).toBeGreaterThan(20);
    expect(hosts.filter((h) => h === "www.reunion.fr" || h === "reunion.fr")).toEqual([]);
    expect(island.non_repris).toBe(mentionReunionFr());
    expect(island.resume).toContain(`\u00a0; ${RESUME_REUNION_FR}`);
    expect(island.couverture).not.toContain("reunion.fr");
    // Not in every answer on a commune; in one on the big fêtes and festivals.
    const paul = body(await agenda(cache(), "Saint-Paul", undefined, undefined, NOW));
    expect(paul.non_repris).toBeUndefined();
    expect(paul.resume).not.toContain("reunion.fr");
    expect(body(await agenda(cache(), "Petite-Île", undefined, "fête", NOW)).non_repris).toBe(mentionReunionFr());

    expect(mentionReunionFr()).toBe("Les mentions légales de reunion.fr, le site d'Île de La Réunion Tourisme, lues le 26/10, interdisent d'en reprendre le contenu sans l'accord écrit du Comité Réunionnais du Tourisme : rundata.re n'affiche donc pas l'agenda touristique du site. rundata.re lui a demandé cet accord le 26/10 et attend sa réponse. Son adresse : https://www.reunion.fr/organisez/actualites-de-l-ile/agenda/.");
    expect(noteReunionFr()).toBe("Les mentions légales de reunion.fr, le site d'Île de La Réunion Tourisme, lues le 26/10, interdisent d'en reprendre le contenu sans l'accord écrit du Comité Réunionnais du Tourisme\u00a0: rundata.re n'affiche donc pas l'agenda touristique du site. rundata.re lui a demandé cet accord le 26/10 et attend sa réponse. <a href=\"https://www.reunion.fr/organisez/actualites-de-l-ile/agenda/\" rel=\"noopener\">Son agenda sur reunion.fr ↗</a>");
    expect(RESUME_REUNION_FR).toBe("agenda touristique de reunion.fr non repris, ses mentions légales l'interdisent sans accord écrit (voir non_repris)");
    expect(FICHE_REUNION_FR).toEqual({
      nom: "Agenda de reunion.fr (Île de La Réunion Tourisme)",
      statut: "non repris",
      texte: "Non repris depuis le 26/10 : les mentions légales de reunion.fr, lues le 26/10, interdisent toute reprise du site ou de ses éléments sans l'autorisation écrite et préalable du Comité Réunionnais du Tourisme.",
      conditions: "https://www.reunion.fr/mentions-legales/",
    });

    // The page: a note under its sources, its description left without it.
    const copy = await buildAgenda(cache(), NOW);
    expect(copy.resume).not.toContain("reunion.fr");
    expect(copy.non_repris).toBeUndefined();
    const html = agendaPage("https://rundata.re", { value: copy, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain(`<p class="note np">${noteReunionFr()}\u00a0·\u00a0<a href="/ouvrir-ses-donnees#licence">Comment permettre la reprise</a></p>`);
    // An answer that gives the address in its text: the note breaks it, never widening its section at 390 px.
    const said = agendaPage("https://rundata.re", { value: { ...copy, non_repris: mentionReunionFr() }, fetchedAt: NOW, stale: false }, NOW);
    expect(said).toMatch(/<p class="np">Les mentions légales de reunion\.fr[^<]*https:\/\/www\.reunion\.fr\/organisez\/actualites-de-l-ile\/agenda\//);
    expect(CSS).toContain(".np{overflow-wrap:anywhere}");
    expect(html.match(/<meta name="description" content="([^"]*)">/)![1]).not.toContain("reunion.fr");
    // The time the agendas were read, not the copy's: read at 08:00, the copy built again at 08:50 says 08:00.
    let t = NOW.getTime();
    const clocked = new Cache(new MemoryStore(), () => t);
    await buildAgenda(clocked, NOW);
    t += 50 * 60_000;
    const again = await buildAgenda(clocked, new Date(t));
    expect(again.lus_le).toBe(NOW.toISOString());
    const shown = agendaPage("https://rundata.re", { value: again, fetchedAt: new Date(t), stale: false }, new Date(t));
    expect(shown).toContain("d&#39;après les agendas lus le 24/10 à 08:00.");
    expect(shown).not.toContain("agendas lus le 24/10 à 08:50");
    // Not in the tool's answer.
    expect(body(await agenda(cache(), undefined, undefined, undefined, NOW)).lus_le).toBeUndefined();
    // A copy built before: its events and its credit left out.
    expect(repris({ publie_par: "reunion.fr" })).toBe(false);
    expect(sourcesServies([{ source: "Agenda de reunion.fr, site officiel du tourisme de La Réunion" }])).toEqual([]);
  });

  it("does not wait for a slow agenda: its last copy, or nothing", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    await gather(c, NOW);
    // Seven hours later every copy is old; the Kabardock answers late, the Bisik not at all and had no copy kept.
    t += 7 * 3600_000;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("kabardock") || url.includes("bisik")) await new Promise((r) => setTimeout(r, 300));
      const f = file(url, typeof init?.body === "string" ? init.body : undefined);
      return f ? new Response(bytes(f)) : new Response("", { status: 503 });
    });
    const fresh = new Cache(new MemoryStore(), () => t);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const [kept, none] = await Promise.all([gather(c, new Date(t), 100), gather(fresh, new Date(t), 100)]);
    expect(kept.find((g) => g.agenda.id === "kabardock")?.value?.stale).toBe(true);
    expect(none.find((g) => g.agenda.id === "bisik")?.value).toBeUndefined();
    expect(none.find((g) => g.agenda.id === "cinor")?.value?.value.length).toBeGreaterThan(0);
    // Its last copy served as planned: a line of the log; nothing to serve (in the empty store): an error.
    const said = (spy: typeof log, id: string) => spy.mock.calls.map((c) => String(c[0])).filter((l) => l.includes(`(${id}) trop lente`));
    expect(said(log, "kabardock")).toEqual(["source salles_spectacle (kabardock) trop lente : dernière copie"]);
    expect(said(error, "kabardock")).toEqual(["source salles_spectacle (kabardock) trop lente"]);
    expect(said(error, "bisik")).toEqual(["source salles_spectacle (bisik) trop lente"]);
    expect(error.mock.calls.some((c) => String(c[0]).includes("dernière copie"))).toBe(false);
    log.mockRestore();
    error.mockRestore();
  });

  it("serves an agenda's last copy after a short wait, and waits longer only for one without a copy", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    await gather(c, NOW);
    t += 7 * 3600_000;
    // The Kabardock answers, but slowly: past the short wait, within the long one. It answers once the agenda with a copy
    // has been served: with a fixed 300 ms, a loaded machine reached the short wait's end after the answer (24/11/2026,
    // two cores kept busy beside the suite), and the copy was the new one.
    let served!: () => void;
    const keptServed = new Promise<void>((ok) => (served = ok));
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("kabardock")) await keptServed;
      const f = file(url, typeof init?.body === "string" ? init.body : undefined);
      return f ? new Response(bytes(f)) : new Response("", { status: 503 });
    });
    const fresh = new Cache(new MemoryStore(), () => t);
    const started = Date.now();
    // A long wait of 10 s, so that a loaded machine never reaches it by its own slowness.
    const [kept, none] = await Promise.all([gather(c, new Date(t), 10_000, 50).finally(served), gather(fresh, new Date(t), 10_000, 50)]);
    const k = kept.find((g) => g.agenda.id === "kabardock")?.value;
    expect(k?.stale).toBe(true);
    expect(k?.fetchedAt.getTime()).toBe(NOW.getTime());
    // Without a copy, it is waited for, and read.
    const n = none.find((g) => g.agenda.id === "kabardock")?.value;
    expect(n?.stale).toBe(false);
    expect(n?.value.length).toBeGreaterThan(0);
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 30_000);

  describe("within a Worker invocation's subrequests", () => {
    // Every fetch and every read or write of the data center's cache counts; past 50 the invocation fails.
    class EdgeLike extends MemoryStore {
      async get(key: string) {
        count();
        if (left() < 0) throw new Error("Too many subrequests by single Worker invocation");
        return super.get(key);
      }
      async put(key: string, entry: CacheEntry) {
        count();
        if (left() < 0) throw new Error("Too many subrequests by single Worker invocation");
        return super.put(key, entry);
      }
    }
    const isolate = (edge = new EdgeLike()) => new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false);

    it("reads every agenda on a cold call, well under the limit, then nearly nothing", async () => {
      const c = isolate();
      const cold = await counted(PAGE_BUDGET, () => agenda(c, undefined, undefined, undefined, NOW));
      expect(body(cold.value).indisponible).toBeUndefined();
      expect(cold.used).toBeLessThanOrEqual(40);
      const warm = await counted(PAGE_BUDGET, () => agenda(c, undefined, undefined, undefined, NOW));
      expect(body(warm.value).nombre).toBe(body(cold.value).nombre);
      expect(warm.used).toBeLessThanOrEqual(2);
    });

    it("reads the scheduled event's copies from KV once, cold, within the budget", async () => {
      const kv = new EdgeLike(); // each read or write of KV counts too
      await refreshPlanned(new Cache(new MemoryStore(), () => NOW.getTime(), false, kv), NOW);
      const reads = vi.spyOn(kv, "get");
      const c = new Cache(new TieredStore(new MemoryStore(), new EdgeLike()), () => NOW.getTime(), false, kv);
      const cold = await counted(PAGE_BUDGET, () => agenda(c, undefined, undefined, undefined, NOW));
      expect(body(cold.value).indisponible).toBeUndefined();
      expect(cold.used).toBeLessThanOrEqual(40);
      expect(reads).toHaveBeenCalledTimes(1);
      const king = await counted(PAGE_BUDGET, () => agenda(c, undefined, undefined, "King", NOW));
      expect(body(king.value).evenements.map((e: { titre: string }) => e.titre)).toContain("King Saison 6 Solo étape 2");
      expect(king.used).toBeLessThanOrEqual(2);
      expect(reads).toHaveBeenCalledTimes(1);
    });

    it("leaves for later the agendas it has no subrequests for, names them, and the next calls read them", async () => {
      const c = isolate();
      const first = await counted(PAGE_BUDGET, async () => {
        count(PAGE_BUDGET - PAGE_BUDGET / 10 - 16); // what the invocation did before: 16 left for the agendas
        return agenda(c, undefined, undefined, undefined, NOW);
      });
      expect(first.used).toBeLessThanOrEqual(PAGE_BUDGET);
      expect((await first.settled()).refused).toBe(0);
      const named = body(first.value).indisponible as string[];
      expect(named.length).toBeGreaterThan(0);
      expect(body(first.value).resume).toContain(`non lu${named.length > 1 ? "s" : ""} cette fois : ${named.join(", ")}`);
      expect(body(first.value).nombre).toBeGreaterThan(0);
      // Left to the next question, not silent: said apart (the pages' « Lecture remise à la suivante »).
      expect(body(first.value).remises).toEqual(named);
      let rest = named;
      for (let i = 0; i < 5 && rest?.length; i++) {
        const next = await counted(PAGE_BUDGET, async () => {
          count(20);
          return agenda(c, undefined, undefined, undefined, NOW);
        });
        expect(next.used).toBeLessThanOrEqual(PAGE_BUDGET);
        expect((await next.settled()).refused).toBe(0);
        rest = body(next.value).indisponible;
      }
      expect(rest).toBeUndefined();
      expect(body((await counted(PAGE_BUDGET, () => agenda(c, undefined, undefined, undefined, NOW))).value).resume).not.toContain("non lu");
    });

    it("keeps reading a slow agenda after the response, and stores it for the next question", async () => {
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        if (url.includes("kabardock")) await new Promise((r) => setTimeout(r, 300));
        const f = file(url, typeof init?.body === "string" ? init.body : undefined);
        return f ? new Response(bytes(f)) : new Response("", { status: 503 });
      });
      const edge = new EdgeLike();
      const kept: Promise<unknown>[] = [];
      const { value, settled } = await counted(PAGE_BUDGET, () => gather(isolate(edge), NOW, 100), (p) => kept.push(p));
      expect(value.find((g) => g.agenda.id === "kabardock")?.value).toBeUndefined();
      expect(kept).toHaveLength(1);
      await settled();
      // Another isolate of the data center, the Kabardock now down: its copy is there, fresh.
      vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
      const other = await counted(PAGE_BUDGET, () => gather(isolate(edge), NOW, 100));
      const kabardock = other.value.find((g) => g.agenda.id === "kabardock")?.value;
      expect(kabardock?.stale).toBe(false);
      expect(kabardock?.value.length).toBeGreaterThan(0);
    });

    it("waits only the short time for an agenda without a copy whose last reading failed, writes that once, and drops it once a reading lands", async () => {
      const edge = new EdgeLike();
      const marked = async () => (await isolate(edge).bundle("agendas", 0)).has("echec:kabardock");
      const writes = vi.spyOn(edge, "put");
      const bundleWrites = () => writes.mock.calls.filter(([k]) => k.includes("agendas")).length;
      const slow = (ms: number, down: boolean) => vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        if (url.includes("kabardock")) {
          await new Promise((r) => setTimeout(r, ms));
          if (down) return new Response("", { status: 503 });
        }
        const f = file(url, typeof init?.body === "string" ? init.body : undefined);
        return f ? new Response(bytes(f)) : new Response("", { status: 503 });
      });
      const view = async () => {
        const run = await counted(PAGE_BUDGET, () => gather(isolate(edge), NOW, 2_000, 50));
        await run.settled();
        return run.value.find((g) => g.agenda.id === "kabardock");
      };
      // The Kabardock fails: no copy, the mark written with the others' copies.
      slow(0, true);
      expect((await view())?.value).toBeUndefined();
      expect(await marked()).toBe(true);
      // It fails again, slowly: waited for only the short time, and nothing written, the mark being there.
      slow(300, true);
      const before = bundleWrites();
      let started = Date.now();
      const again = await counted(PAGE_BUDGET, () => gather(isolate(edge), NOW, 2_000, 50));
      expect(Date.now() - started).toBeLessThan(300);
      expect(again.value.find((g) => g.agenda.id === "kabardock")?.value).toBeUndefined();
      await again.settled();
      expect(bundleWrites()).toBe(before);
      // Back, slowly: given up on after the short time, then stored after the response, the mark dropped.
      slow(300, false);
      started = Date.now();
      const run = await counted(PAGE_BUDGET, () => gather(isolate(edge), NOW, 2_000, 50));
      expect(Date.now() - started).toBeLessThan(300);
      expect(run.value.find((g) => g.agenda.id === "kabardock")?.value).toBeUndefined();
      await run.settled();
      expect(await marked()).toBe(false);
      expect((await view())?.value?.value.length).toBeGreaterThan(0);
    });

    it("in the scheduled event, counts an agenda's delay from its place, so that none is cut while it waits for its turn", async () => {
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        await new Promise((r) => setTimeout(r, 40));
        const f = file(url, typeof init?.body === "string" ? init.body : undefined);
        return f ? new Response(bytes(f)) : new Response("", { status: 503 });
      });
      const cut = async (planned: boolean) => {
        const run = await counted(SCHEDULED_BUDGET, async () => {
          if (planned) scheduled();
          return gather(isolate(), NOW, 120, 120);
        });
        await run.settled();
        return run.value.filter((g) => !g.agenda.planifie && !g.value && !g.remise).map((g) => g.agenda.id);
      };
      // A view gives up on those still queued behind five others at 120 ms; the scheduled event on none of those that answer.
      const view = await cut(false);
      const planned = await cut(true);
      expect(view.length).toBeGreaterThan(planned.length);
      expect(view).toEqual(expect.arrayContaining(planned));
    });

    it("in the scheduled event, waits for an agenda without a copy that answers in 8 s, where a view gives up at 5 s", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
          if (url.includes("trois-bassins")) await new Promise((r) => setTimeout(r, 8_000));
          const f = file(url, typeof init?.body === "string" ? init.body : undefined);
          return f ? new Response(bytes(f)) : new Response("", { status: 503 });
        });
        const troisBassins = async (planned: boolean) => {
          const run = counted(SCHEDULED_BUDGET, async () => {
            if (planned) scheduled();
            return gather(isolate(), NOW);
          });
          await vi.advanceTimersByTimeAsync(8_000);
          const { value, settled } = await run;
          await settled();
          return value.find((g) => g.agenda.id === "trois_bassins")?.value;
        };
        expect(await troisBassins(false)).toBeUndefined();
        expect((await troisBassins(true))?.value.length).toBeGreaterThan(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("in the scheduled event, tries a reading cut by its delay or a server's error once more, and says so", async () => {
      const calls: Record<string, number> = {};
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const site = url.includes("trois-bassins") ? "trois_bassins" : url.includes("kabardock") ? "kabardock" : url.includes("bisik") ? "bisik" : undefined;
        if (site) calls[site] = (calls[site] ?? 0) + 1;
        // Les Trois-Bassins cut by its delay, the Kabardock in a server's error, then both back; Bisik refuses (404), not tried again.
        if (site === "trois_bassins" && calls.trois_bassins === 1) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        if (site === "kabardock" && calls.kabardock === 1) return new Response("", { status: 503 });
        if (site === "bisik") return new Response("", { status: 404 });
        const f = file(url, typeof init?.body === "string" ? init.body : undefined);
        return f ? new Response(bytes(f)) : new Response("", { status: 503 });
      });
      const logs = vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
      const read = async (planned: boolean) => {
        for (const k of Object.keys(calls)) delete calls[k];
        const run = await counted(SCHEDULED_BUDGET, async () => {
          if (planned) scheduled();
          return gather(isolate(), NOW);
        });
        await run.settled();
        const has = (id: string) => (run.value.find((g) => g.agenda.id === id)?.value?.value.length ?? 0) > 0;
        return { trois_bassins: has("trois_bassins"), kabardock: has("kabardock"), bisik: has("bisik"), calls: { ...calls } };
      };
      // A view does not try again.
      expect(await read(false)).toEqual({ trois_bassins: false, kabardock: false, bisik: false, calls: { trois_bassins: 1, kabardock: 1, bisik: 1 } });
      expect(await read(true)).toEqual({ trois_bassins: true, kabardock: true, bisik: false, calls: { trois_bassins: 2, kabardock: 2, bisik: 1 } });
      const lines = logs.mock.calls.map(([l]) => String(l)).filter((l) => l.includes("nouvelle tentative"));
      expect(lines).toEqual(expect.arrayContaining([expect.stringMatching(/\(trois_bassins\) : nouvelle tentative après échec \(.*timeout\), lue/), expect.stringMatching(/\(kabardock\) : nouvelle tentative après échec \(.*HTTP 503\), lue/)]));
      vi.restoreAllMocks();
    });

    it("tries no reading again past two minutes after the agendas began", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
      try {
        let calls = 0;
        vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
          if (url.includes("trois-bassins")) {
            calls++;
            vi.setSystemTime(Date.now() + 121_000);
            throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
          }
          const f = file(url, typeof init?.body === "string" ? init.body : undefined);
          return f ? new Response(bytes(f)) : new Response("", { status: 503 });
        });
        vi.spyOn(console, "error").mockImplementation(() => {});
        const run = await counted(SCHEDULED_BUDGET, async () => {
          scheduled();
          return gather(isolate(), NOW);
        });
        await run.settled();
        expect(run.value.find((g) => g.agenda.id === "trois_bassins")?.value).toBeUndefined();
        expect(calls).toBe(1);
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });

    it("reads Le Séchoir in the scheduled event only, given 8 s there, a view reading nothing of its site", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const asked: string[] = [];
        vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
          asked.push(url);
          if (url.includes("lesechoir")) await new Promise((r) => setTimeout(r, 8_000));
          const f = file(url, typeof init?.body === "string" ? init.body : undefined);
          return f ? new Response(bytes(f)) : new Response("", { status: 503 });
        });
        const c = isolate();
        const view = counted(PAGE_BUDGET, () => gather(c, NOW));
        await vi.advanceTimersByTimeAsync(8_000);
        await (await view).settled();
        expect(asked.some((u) => u.includes("lesechoir"))).toBe(false);
        const run = counted(SCHEDULED_BUDGET, async () => {
          scheduled();
          return refreshPlanned(c, NOW);
        });
        await vi.advanceTimersByTimeAsync(8_000);
        expect((await run).value.lus).toContain("sechoir");
        const served = (await counted(PAGE_BUDGET, () => gather(c, NOW))).value.find((g) => g.agenda.id === "sechoir");
        expect(served?.value?.value.length).toBeGreaterThan(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("begins no reading of its own agendas past two minutes after the first, the others said « reporté » for the next event", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
      try {
        vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
          // Sainte-Marie's agenda, the first, takes 121 s.
          if (url.includes("ville-saintemarie.re/wp-json/tribe")) vi.setSystemTime(Date.now() + 121_000);
          const f = file(url, typeof init?.body === "string" ? init.body : undefined);
          return f ? new Response(bytes(f)) : new Response("", { status: 503 });
        });
        const logs = vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        const run = await counted(SCHEDULED_BUDGET, async () => {
          scheduled();
          return refreshPlanned(isolate(), NOW);
        });
        const planned = AGENDAS.filter((a) => a.planifie).map((a) => a.id);
        expect(run.value).toEqual({ lus: ["sainte_marie"], gardes: [], reportes: planned.slice(1), trop_vieilles: [] });
        const said = logs.mock.calls.map(([l]) => String(l)).filter((l) => l.includes("reporté"));
        expect(said).toHaveLength(planned.length - 1);
        expect(said).toContain("source salles_spectacle (sechoir) reporté : lectures planifiées commencées il y a plus de 120 s");
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });

    it("measures how long the agendas took, and what is still in flight when they are given up on", async () => {
      vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        if (url.includes("kabardock")) await new Promise((r) => setTimeout(r, 300));
        const f = file(url, typeof init?.body === "string" ? init.body : undefined);
        return f ? new Response(bytes(f)) : new Response("", { status: 503 });
      });
      const { value: m, settled } = await counted(PAGE_BUDGET, async () => {
        await gather(isolate(new EdgeLike()), NOW, 100);
        return mesure();
      });
      expect(m.agendas).toBeGreaterThanOrEqual(90);
      expect(m.agendas).toBeLessThan(300);
      expect(m.avant).toBeGreaterThanOrEqual(0);
      // The Kabardock, still loading, holds its place.
      expect(m.enCours).toBe(1);
      expect(m.places).toEqual({ taken: 1, waiting: 0 });
      await settled();
    });
  });

  it("shows the hours of a row within its day", () => {
    // the brand kit: « 18 h–23 h », both with their minutes when one has some, « 20 h » on the hour.
    expect(agendaHours("samedi 24/10 de 18:00 à 23:00")).toBe("18\u00a0h–23\u00a0h");
    expect(agendaHours("samedi 24/10 de 18:30 à 23:00")).toBe("18:30–23:00");
    expect(agendaHours("samedi 24/10 à 20:00")).toBe("20\u00a0h");
    expect(agendaHours("samedi 24/10 à 19:30")).toBe("19:30");
    expect(agendaHours("du dimanche 25/10 à 08:30 au lundi 26/10 à 16:00")).toBe("jusqu'au lundi 26/10");
    expect(agendaHours("mercredi 28/10")).toBe("");
  });
});

describe("Saint-Pierre's news (Drupal, parseDrupalNews)", () => {
  const xml = readFileSync(new URL("./fixtures/agenda/rss_saint-pierre.xml", import.meta.url), "utf8");
  const read = (body: string, now: string) => parseDrupalNews(body, "Mairie de Saint-Pierre", "Saint-Pierre", new Date(now));

  it("takes an event's start and end from its fields, the news by their announcement, and leaves the rest", () => {
    // Saturday 24/10/2026 at 04:00 in La Réunion: the feed read on 20/11, ten items.
    const list = read(xml, "2026-10-25T00:00:00Z");
    expect(list.map((e) => [e.titre, e.seances])).toEqual([
      // Its day in its « Informations pratiques », lower in its text (« Date : Samedi 21 novembre 2026 Horaires : De
      // 9h30 à 15h30 »), its event in its title (« une journée »).
      ["Village santé jeunesse 2026 : une journée dédiée à la santé pour tous et aux droits des enfants !", [{ debut: "2026-11-21T09:30", fin: "2026-11-21T15:30" }]],
      // « Le samedi 14 novembre, le village indien ouvrira ses portes dès 10 h aux Jardins de la plage. », its sixth sentence.
      ["Dipavali 2026", [{ debut: "2026-11-14T10:00" }]],
      // A news item: its day in its title (newsEvent, as the other mairies' news), its hour in its text (« Le mercredi
      // 11 novembre à 11h »).
      ["Commémoration du 11 novembre 1918", [{ debut: "2026-11-11T11:00" }]],
      // An event's node: its start, local, and its end, in UTC in its <time> (16:00Z is 20:00 in La Réunion).
      ["Le street art et son impact dans la cité une conférence de Cyrille Gouyette au Kerveguen", [{ debut: "2026-11-06T18:00", fin: "2026-11-06T20:00" }]],
      // Its end at midnight, as the site writes « dim 15/11/2026 - 00:00 » for an end without an hour: that day.
      ["Souffle o.I. #7 : Saint-Pierre entre dans la danse", [{ debut: "2026-10-27T10:00", fin: "2026-11-15" }]],
    ]);
    // Without an event's word (« Un week-end d'activités… », its « Grand Prix de pétanque »), a deadline (« Date limite
    // de participation : 12 novembre 2026. », a questionnaire's), a day before the article (« Ce mercredi 28 octobre, a
    // eu lieu l'inauguration… »): left out.
    expect(list.some((e) => /^Un week-end d'activités|^Le futur marché forain|^20 ans d’engagement/.test(e.titre))).toBe(false);
    for (const e of list) expect(e).toMatchObject({ commune: "Saint-Pierre", publie_par: "Mairie de Saint-Pierre", id: e.lien, lien: expect.stringMatching(/^https:\/\/www\.saintpierre\.re\//) });
    // The node's title, author and creation stamp are not its text, nor its dates said as data.
    const street = list[3] as { description?: string };
    expect(street.description).toMatch(/^Le street art, un autre regard sur la ville/);
    expect(JSON.stringify(list)).not.toMatch(/2026-11-06T18:00:00 |redaction|ven 06\/11\/2026 - 20:00/);
  });

  it("keeps an event without an end, and leaves an event past", () => {
    // The street art conference without its end field: its start alone.
    const sansFin = xml.replace(/&lt;div class="field field--name-field-end-date[\s\S]*?&lt;\/div&gt;/, "");
    expect(sansFin).not.toBe(xml);
    expect(read(sansFin, "2026-10-25T00:00:00Z").find((e) => e.titre.startsWith("Le street art"))?.seances).toEqual([{ debut: "2026-11-06T18:00" }]);
    // On 20/11/2026, all but the Village santé (21/11) are over.
    expect(read(xml, "2026-11-20T00:00:00Z").map((e) => e.titre)).toEqual([expect.stringMatching(/^Village santé/)]);
    // The day after the conference, Souffle o.I. still on (until 15/11), the conference gone.
    expect(read(xml, "2026-11-07T00:00:00Z").map((e) => e.titre)).toEqual([expect.stringMatching(/^Village santé/), "Dipavali 2026", "Commémoration du 11 novembre 1918", "Souffle o.I. #7 : Saint-Pierre entre dans la danse"]);
  });

  // The feed read on 20/12/2026, ten items, authors' logins and e-mails replaced.
  const decembre = readFileSync(new URL("./fixtures/agenda/rss_saint-pierre-2012.xml", import.meta.url), "utf8");

  it("takes an announcement whose day or event is said in its text, with its place", () => {
    // Sunday 20/12/2026 at 09:30 in La Réunion.
    const list = read(decembre, "2026-12-20T05:30:00Z");
    expect(list.map((e) => [e.titre, e.seances, e.lieu])).toEqual([
      // Its day in its text, among the programme (« Du 18 au 23 décembre 2026 »), its event there too (« Spectacles »,
      // « animations »): its title alone names none.
      ["Noël en GRAND à Saint-Pierre", [{ debut: "2026-12-18", fin: "2026-12-23" }], undefined],
      // Its day in its title, in Creole (« 20 DÉSANM 2026 »), its event in its text (« commémorera »), with its place.
      ["20 DÉSANM 2026 : Nout liberté, nout léritaz", [{ debut: "2026-12-20" }], "Site de Salahin, Ravine Blanche"],
    ]);
    for (const e of list) expect(e).toMatchObject({ commune: "Saint-Pierre", publie_par: "Mairie de Saint-Pierre", lien: expect.stringMatching(/^https:\/\/www\.saintpierre\.re\//) });
    // A call for projects with its closing day, a council, a rat control campaign: never an event.
    expect(list.some((e) => /Appel à projets|Conseil Municipal|DÉRATISATION/i.test(e.titre))).toBe(false);
  });

  it("takes the day said lower in the text, and leaves an end before its start", () => {
    // Friday 18/12/2026 at 09:30 in La Réunion.
    const list = read(decembre, "2026-12-18T05:30:00Z");
    expect(list.map((e) => [e.titre, e.seances, e.lieu])).toEqual([
      // Its node ends « lun 19/01/2026 », before its start: the site's slip, its start alone.
      ["KABAR FIRMIN VIRY", [{ debut: "2026-12-19T15:00" }], undefined],
      ["Noël en GRAND à Saint-Pierre", [{ debut: "2026-12-18", fin: "2026-12-23" }], undefined],
      // Its day in its third sentence (« Rendez-vous ce samedi 19 décembre au stade de football de Ligne Paradis. »).
      ["GRAN KABAR DE FIRMIN VIRY", [{ debut: "2026-12-19" }], "Stade de football de Ligne Paradis"],
      ["20 DÉSANM 2026 : Nout liberté, nout léritaz", [{ debut: "2026-12-20" }], "Site de Salahin, Ravine Blanche"],
    ]);
  });
});
