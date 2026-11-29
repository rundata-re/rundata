import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { RANDONNEES, SENTIERS } from "../src/providers/traces.js";
import type { AgendaAnswer } from "../src/web/data.js";
import { busPage, coupuresPage, daePage, tracePage } from "../src/web/domains.js";
import { sportPage } from "../src/web/sport.js";
import { calendrierPage } from "../src/web/calendrier.js";
import { traficPage } from "../src/web/trafic.js";
import { cyclonesPage } from "../src/web/cyclones.js";
import { historiquePage } from "../src/web/historique.js";
import { agendaEvents, eventSummary, agendaPage } from "../src/web/agenda.js";
import { agendaEnd, dernierJour } from "../src/web/fiches.js";
import { feuxPage } from "../src/web/feux.js";
import { homePage } from "../src/web/home.js";
import og from "../src/web/og.json" with { type: "json" };
import rubriques from "../src/web/og-rubriques.json" with { type: "json" };
import { layout } from "../src/web/pages.js";
import { placePage } from "../src/web/lieu-page.js";
import { meteoPage } from "../src/web/meteo-page.js";
import { passePage } from "../src/web/cyclones-passes.js";
import { PASSES } from "../src/historique/cyclones-passes.js";
import { pageOf, PAGES } from "../src/web/places.js";
import { site } from "../src/web/site.js";
import { BUILT as DAE_BUILT } from "../src/providers/dae.js";

const NOW = new Date("2026-10-24T04:00:00Z");
const O = "https://rundata.re";
const get = async (path: string) => (await site(new Request(`${O}${path}`), new Cache(new MemoryStore(), () => NOW.getTime()), () => {}, NOW))!.text();
const title = (html: string) => html.match(/<title>(.*?)<\/title>/)![1].replace(/&#39;/g, "'");
type Row = AgendaAnswer["ce_week_end"][number];
const row = (r: Partial<Row>): Row => ({ titre: "Concert", quand: "samedi 24/10 à 19:30", date: "2026-10-24T19:30", genres: ["concert"], lien: "https://example.re/concert", publie_par: "Mairie", ...r }) as Row;

describe("search engines", () => {
  it("skip the copies made for the assistants, which still read them", async () => {
    const robots = await get("/robots.txt");
    const groups = robots.split("\n\n");
    // Nor the searches for a stop: a page per query typed, each stop has its own.
    // Nor a trip: an address per stop and per day, not indexed.
    expect(groups[0]).toBe("User-agent: Googlebot\nUser-agent: GoogleOther\nUser-agent: Bingbot\nDisallow: /*?maj=\nDisallow: /bus/arret?q=\nDisallow: /bus/trajet/\nDisallow: /vigilance/bulletin-rendu\nDisallow: /essais/uv-moufia/\nAllow: /");
    expect(groups[1]).toBe("User-agent: *\nDisallow: /bus/arret?q=\nDisallow: /bus/trajet/\nDisallow: /vigilance/bulletin-rendu\nDisallow: /essais/uv-moufia/\nAllow: /");
    expect(robots).toContain(`Sitemap: ${O}/sitemap.xml`);
  });

  it("follow a stop's page, and not the trips it links", async () => {
    const robots = await get("/robots.txt");
    // A rule's path matches from the start of the address, `*` matching anything (RFC 9309).
    const rules = (group: string) => group.split("\n").filter((l) => l.startsWith("Disallow: ")).map((l) => new RegExp(`^${l.slice(10).replace(/[\\^$.|?+()[\]{}]/g, "\\$&").replace(/\*/g, ".*")}`));
    const blocked = (group: string, path: string) => rules(group).some((r) => r.test(path));
    for (const group of robots.split("\n\n").slice(0, 2)) {
      expect(blocked(group, "/bus/arret/gare-routiere-de-saint-denis")).toBe(false);
      expect(blocked(group, "/bus/arret")).toBe(false);
      expect(blocked(group, "/bus/trajet/carjaune/767/5-33685532?jour=20261026&arret=12")).toBe(true);
      expect(blocked(group, "/bus/arret?q=gare")).toBe(true);
      // The page Cloudflare's browser draws Météo-France's bulletin on (web/vigilance-carte.ts), not /vigilance.
      expect(blocked(group, "/vigilance/bulletin-rendu?j=0123")).toBe(true);
      expect(blocked(group, "/vigilance")).toBe(false);
    }
  });

  it("find no ?maj= address in the pages: the time is added on the click, to a link they do not follow", () => {
    for (const html of [homePage(O, null, NOW), meteoPage(O, null, NOW), placePage(O, pageOf("cilaos")!, null, NOW), agendaPage(O, null, NOW)]) {
      expect(html).not.toContain("maj%3D");
      expect(html).not.toMatch(/\?maj=\d/);
      const links = html.match(/<a href="https:\/\/(chatgpt\.com\/\?|claude\.ai\/new\?)[^>]*>/g)!;
      expect(links.length).toBeGreaterThanOrEqual(4);
      // ChatGPT's also copy the question on a phone (chatgpt-copie.test.ts).
      for (const a of links) expect(a).toMatch(/ rel="nofollow noopener" data-maj="https:\/\/rundata\.re\/[^"]*"( data-copie="" data-ok="[^"]*" data-non="[^"]*")?>$/);
    }
    expect(placePage(O, pageOf("cilaos")!, null, NOW)).toContain(`data-maj="${O}/meteo/cilaos"`);
  });

  it("date a page of the sitemap only with the day its content really changed", async () => {
    const map = await get("/sitemap.xml");
    // A live page changes all day, a trail when the ONF changes its state: no day would be exact.
    expect(map).toContain(`<loc>${O}/evenements</loc><changefreq>hourly</changefreq>`);
    expect(map).toContain(`<loc>${O}/meteo/maido</loc><changefreq>hourly</changefreq>`);
    expect(map).toContain(`<loc>${O}/randonnees/${RANDONNEES[0].slug}</loc><changefreq>daily</changefreq>`);
    expect(map).toContain(`<loc>${O}/conditions</loc><changefreq>monthly</changefreq>`);
    // A list bundled with the server: the day it was rebuilt; the latest change for /nouveautes.
    expect(map).toContain(`<loc>${O}/defibrillateurs</loc><lastmod>${DAE_BUILT}</lastmod><changefreq>monthly</changefreq>`);
    expect(map).toMatch(new RegExp(`<loc>${O}/nouveautes</loc><lastmod>\\d{4}-\\d\\d-\\d\\d</lastmod>`));
    expect(map.match(/<lastmod>/g)).toHaveLength(2);
  });

  it("see the query first in titles that fit in 60 characters", () => {
    expect(title(agendaPage(O, null, NOW))).toBe("Que faire à La Réunion (974) ? Concerts, fêtes, sorties");
    expect(title(busPage(O, null, NOW))).toBe("Horaires bus, prochains départs en gare · La Réunion (974)");
    expect(title(daePage(O, null, NOW))).toBe("Défibrillateurs : où trouver un DAE · La Réunion (974)");
    expect(title(traficPage(O, null, NOW))).toBe("Circulation, trafic : routes, bus, médias · La Réunion (974)");
    expect(title(placePage(O, pageOf("cilaos")!, null, NOW))).toBe("Météo Cilaos en direct et prévisions · La Réunion (974)");
    // « La Réunion (974) » with « trace GPX » when it fits, then without; the sector gives way before them; the short
    // « · 974 » for a long name.
    expect(title(tracePage(O, "randonnee", "sentier-du-piton-des-neiges", "Sentier du Piton des Neiges", null, NOW))).toBe("Sentier du Piton des Neiges (Cilaos) · La Réunion (974)");
    expect(title(tracePage(O, "randonnee", "pr25", "PR25", null, NOW))).toBe("PR25 (Mafate) : trace GPX · La Réunion (974)");
    expect(title(tracePage(O, "sentier", "sentier-de-la-cage-aux-lions", "Sentier de la Cage aux Lions", null, NOW))).toBe("Sentier de la Cage aux Lions : trace GPX · La Réunion (974)");
    expect(title(tracePage(O, "sentier", "x", "Sentier panoramique de Bois Rouge (ancien sentier Bassin Bleu)", null, NOW))).toBe("Sentier panoramique de Bois Rouge (ancien sentier Bassin Bleu) · 974");
    // Every trail and hike: within 60 characters, or a name too long by itself and only « · 974 » after it.
    for (const [kind, list] of [["sentier", Object.entries(SENTIERS).map(([nom, x]) => ({ slug: x.slug, nom }))], ["randonnee", RANDONNEES]] as const) {
      for (const { slug, nom } of list) {
        // One pass over the escaped title, so that no « & » it gives back is read again as the start of an entity.
        const raw = tracePage(O, kind, slug, nom, null, NOW).match(/<title>(.*?)<\/title>/)![1];
        const t = raw.replace(/&(amp|quot|#39);/g, (_, e: string) => (e === "amp" ? "&" : e === "quot" ? '"' : "'"));
        expect(t.length <= 60 || t === `${nom} · 974`, t).toBe(true);
        expect(t).not.toContain("état ONF");
      }
    }
    // The school year: from July, the one that starts in August.
    expect(title(calendrierPage(O, null, new Date("2027-03-01T04:00:00Z")))).toContain("2026-2027");
    expect(title(calendrierPage(O, null, new Date("2027-07-10T04:00:00Z")))).toContain("2027-2028");
    for (const html of [meteoPage(O, null, NOW), busPage(O, null, NOW), coupuresPage(O, null, NOW), daePage(O, null, NOW), historiquePage(O, null, NOW),
      ...PAGES.map((p) => placePage(O, p, null, NOW))]) {
      expect(title(html).length, title(html)).toBeLessThanOrEqual(60);
      expect(title(html)).toContain("La Réunion (974)");
    }
  });
});

describe("events as schema.org Events", () => {
  it("give the date with Réunion's offset, the place, the commune and the status", () => {
    const [concert, ail, off, moved] = agendaEvents([
      row({ titre: "Olivier Ker Ourio", quand: "samedi 24/10 de 19:30 à 22:00", lieu: "Cité des Arts, Fanal", commune: "Saint-Denis" }),
      row({ titre: "Fête de l'ail", quand: "du vendredi 23/10 au dimanche 25/10", date: "2026-10-23", commune: "Petite-Île" }),
      row({ titre: "Kabar", commune: "Saint-Paul", statut: "ANNULÉ" }),
      row({ titre: "Bal", commune: "Le Port", statut: "REPORTÉ" }),
    ]) as any[];
    expect(concert).toEqual({
      "@type": "Event",
      name: "Olivier Ker Ourio",
      startDate: "2026-10-24T19:30:00+04:00",
      endDate: "2026-10-24T22:00:00+04:00",
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: { "@type": "Place", name: "Cité des Arts, Fanal", address: { "@type": "PostalAddress", addressLocality: "Saint-Denis", addressRegion: "La Réunion", addressCountry: "RE" } },
      url: "https://example.re/concert",
      // No summary from the source: what and where.
      description: "Concert à Saint-Denis, Cité des Arts, Fanal.",
    });
    expect(ail).toMatchObject({ startDate: "2026-10-23", endDate: "2026-10-25", location: { name: "Petite-Île" } });
    expect(off.eventStatus).toBe("https://schema.org/EventCancelled");
    expect(moved.eventStatus).toBe("https://schema.org/EventPostponed");
    // The source's summary when it gives one, cut at a word; the genre when it does not.
    expect(eventSummary(row({ commune: "Saint-Paul", genres: ["concert"], lieu: "Kabardock" }))).toBe("Concert à Saint-Paul, Kabardock.");
    const long = eventSummary(row({ commune: "Saint-Paul", description: `Un concert   de maloya ${"très ".repeat(80)}long.` }));
    expect(long.startsWith("Un concert de maloya très")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(301);
    expect(long.endsWith("très…")).toBe(true);
    // Across the new year; and no end before the start.
    expect(agendaEvents([row({ quand: "du jeudi 31/12 au vendredi 01/01", date: "2026-12-31", commune: "Saint-Paul" })])[0]).toMatchObject({ endDate: "2027-01-01" });
  });

  it("reads the end of a season that runs into the next year, its year written, as its last day", () => {
    // The Nocturnes of the Saint-Paul seafront pool, 29/11/2026: « Début : 1 décembre @ 18h30, Fin : 6 avril 2027 @ 21h00 ».
    const saison = row({ quand: "du mardi 01/12/2026 à 18:30 au mardi 06/04/2027 à 21:00", date: "2026-12-01T18:30", commune: "Saint-Paul" });
    expect(agendaEnd(saison)).toBe("2027-04-06T21:00");
    expect(agendaEvents([saison])[0]).toMatchObject({ startDate: "2026-12-01T18:30:00+04:00", endDate: "2027-04-06T21:00:00+04:00" });
    // Its page stays one of an event to come until that day (the register's `fin`), not over after its first evening.
    expect(dernierJour(saison)).toBe("2027-04-06");
    // Without hours, and a period over two years from the year before (when() writes both years).
    expect(agendaEnd(row({ quand: "du samedi 23/05/2026 au samedi 22/05/2027", date: "2026-05-23" }))).toBe("2027-05-22");
  });

  it("name the organizer only when the event comes from the venue's own programme, never the town hall relaying it", () => {
    const [hall, mairie] = agendaEvents([
      row({ commune: "Saint-Leu", lieu: "Le Séchoir", publie_par: "Le Séchoir" }),
      row({ commune: "Saint-Leu", lieu: "Le Séchoir", publie_par: "Agenda de la mairie de Saint-Leu" }),
    ]) as any[];
    // With its site, the home of the event's page in its programme.
    expect(hall.organizer).toEqual({ "@type": "Organization", name: "Le Séchoir", url: "https://example.re/" });
    expect(mairie).not.toHaveProperty("organizer");
    // No picture of rundata.re's own in place of the event's.
    expect(hall).not.toHaveProperty("image");
  });

  it("give the price, OpenAgenda's picture and the organisers as their source gives them, nothing guessed", () => {
    const [paid, pictured, named, many, bare] = agendaEvents([
      row({ commune: "Saint-Leu", prix: "10€ à 14€", lien: "https://www.lesechoir.com/evenement/x/" }),
      row({ commune: "Saint-Denis", publie_par: "Office de tourisme du Nord", image: { url: "https://img.openagenda.com/main/abc.base.image.jpg", auteur: "OTI NORD" } }),
      row({ commune: "Saint-Paul", publie_par: "Mairie de Saint-Paul", organise_par: ["Association Lèv la tèt"] }),
      row({ commune: "Saint-Leu", publie_par: "Le Séchoir", organise_par: ["Le Séchoir", "Cie Bivouac"] }),
      row({ commune: "Saint-Paul", publie_par: "Mairie de Saint-Paul" }),
    ]) as any[];
    // A range: from the lowest to the highest, with the event's page.
    expect(paid.offers).toEqual({ "@type": "AggregateOffer", lowPrice: 10, highPrice: 14, priceCurrency: "EUR", url: "https://www.lesechoir.com/evenement/x/" });
    expect(pictured.image).toEqual({
      "@type": "ImageObject",
      url: "https://img.openagenda.com/main/abc.base.image.jpg",
      author: { "@type": "Organization", name: "OTI NORD" },
      creator: { "@type": "Organization", name: "OTI NORD" },
      creditText: "OTI NORD",
      license: "https://www.data.gouv.fr/pages/legal/licences/etalab-2-0",
    });
    // The organiser the site names, even on a town hall's agenda; never the town hall in its place.
    expect(named.organizer).toEqual({ "@type": "Organization", name: "Association Lèv la tèt" });
    expect(many.organizer).toEqual([{ "@type": "Organization", name: "Le Séchoir" }, { "@type": "Organization", name: "Cie Bivouac" }]);
    for (const k of ["organizer", "offers", "image", "performer", "endDate"]) expect(bare, k).not.toHaveProperty(k);
    // A condition of entry is not a price: no Offer. One amount, or « gratuit », is one, with its currency; several, none.
    const offers = (prix: string) => (agendaEvents([row({ commune: "Saint-Denis", prix })])[0] as any).offers;
    expect(offers("Sur inscription")).toBeUndefined();
    expect(offers("Gratuit")).toMatchObject({ "@type": "Offer", price: 0, priceCurrency: "EUR" });
    expect(offers("12,50 €")).toMatchObject({ "@type": "Offer", price: 12.5, priceCurrency: "EUR" });
    expect(offers("Gratuit")).not.toHaveProperty("description");
    expect(offers("Tarif plein : 5€ | Tarif réduit : 3€")).toMatchObject({ "@type": "AggregateOffer", lowPrice: 3, highPrice: 5, priceCurrency: "EUR" });
    // As the agendas write them (OpenAgenda, 20/11/2026): free entry, one amount in a sentence.
    expect(offers("Accès libre")).toMatchObject({ "@type": "Offer", price: 0 });
    expect(offers("Tarif plein : 6€")).toMatchObject({ "@type": "Offer", price: 6, priceCurrency: "EUR" });
    expect(offers("Sur réservation (via lien), 20 euros (règlement sur place en CB ou espèces uniquement)")).toMatchObject({ "@type": "Offer", price: 20 });
    expect(offers("Sur réservation")).toBeUndefined();
    const free = agendaEvents([row({ commune: "Saint-Denis", prix: "Entrée libre" })])[0] as any;
    expect(free.isAccessibleForFree).toBe(true);
    expect((agendaEvents([row({ commune: "Saint-Denis", prix: "12 €" })])[0] as any).isAccessibleForFree).toBeUndefined();
    // The ticket office's link when the source gives one, and « complet » sold out.
    const sold = agendaEvents([row({ commune: "Le Port", prix: "15 €", statut: "complet", billetterie: "https://www.monticket.re/x?ref=rundata" })])[0] as any;
    expect(sold.offers).toEqual({ "@type": "Offer", price: 15, priceCurrency: "EUR", url: "https://www.monticket.re/x?ref=rundata", availability: "https://schema.org/SoldOut" });
    // A hall's event whose page is the ticket office's: its name, no site taken from the ticket office.
    expect((agendaEvents([row({ commune: "Saint-Leu", publie_par: "Le Séchoir", lien: "https://www.monticket.re/y" })])[0] as any).organizer).toEqual({ "@type": "Organization", name: "Le Séchoir" });
    // A day without an hour ends that day; an hour without its end, no end.
    expect(agendaEvents([row({ commune: "Saint-Paul", quand: "samedi 24/10", date: "2026-10-24" })])[0]).toMatchObject({ startDate: "2026-10-24", endDate: "2026-10-24" });
    expect(agendaEvents([row({ commune: "Saint-Paul", quand: "samedi 24/10 à 20:00", date: "2026-10-24T20:00" })])[0]).not.toHaveProperty("endDate");
  });

  it("give each of an event's dates, one Event a date, a run of several days as one", () => {
    const [ven, sam, juil] = agendaEvents([row({
      commune: "Saint-Paul", titre: "Kabar", date: "2026-10-23T19:30", quand: "vendredi 23/10 de 19:30 à 22:00",
      autres_dates: ["samedi 24/10 à 20:00", "du samedi 31/10 au dimanche 01/11", "et 2 autres"],
    })]) as any[];
    expect([ven.startDate, ven.endDate]).toEqual(["2026-10-23T19:30:00+04:00", "2026-10-23T22:00:00+04:00"]);
    expect(sam.startDate).toBe("2026-10-24T20:00:00+04:00");
    expect(sam).not.toHaveProperty("endDate");
    expect([juil.startDate, juil.endDate]).toEqual(["2026-10-31", "2026-11-01"]);
    expect(new Set([ven, sam, juil].map((e) => e.name))).toEqual(new Set(["Kabar"]));
    // « et 2 autres » is not a date: three Events, not five.
    expect(agendaEvents([row({ commune: "Saint-Paul", date: "2026-10-23", quand: "vendredi 23/10", autres_dates: ["samedi 24/10", "et 2 autres"] })])).toHaveLength(2);
    // Over the new year: the next year.
    expect((agendaEvents([row({ commune: "Saint-Paul", date: "2026-12-31", quand: "jeudi 31/12", autres_dates: ["samedi 02/01"] })])[1] as any).startDate).toBe("2027-01-02");
  });

  it("leave out an event without a commune or a date, and are on the page", () => {
    expect(agendaEvents([row({}), row({ commune: "Saint-Paul", date: "bientôt" })])).toEqual([]);
    const d = { resume: "", nombre: 1, evenements: [row({ commune: "Saint-Paul" })], couverture: "", a_savoir: "", sources: [], ce_week_end: [] } as AgendaAnswer;
    const html = agendaPage(O, { value: d, fetchedAt: NOW } as any, NOW);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]);
    expect(ld.map((x: { "@type"?: string }) => x["@type"])).toEqual(["BreadcrumbList", "WebPage", undefined]);
    expect(ld[2]).toMatchObject({ "@context": "https://schema.org", "@graph": [{ "@type": "Event", name: "Concert" }] });
    expect(agendaPage(O, null, NOW)).not.toContain("@graph");
  });
});

describe("link previews", () => {
  it("show each section's own picture, served from public/og/", () => {
    const img = (html: string) => html.match(/<meta property="og:image" content="([^"]+)">/)![1];
    const hikes = img(tracePage(O, "randonnee", "x", "Sentier", null, NOW));
    expect(hikes).toMatch(/^https:\/\/rundata\.re\/og\/randonnee\.[0-9a-f]{10}\.png$/);
    expect(existsSync(new URL(`../public${new URL(hikes).pathname}`, import.meta.url))).toBe(true);
    expect(img(placePage(O, pageOf("cilaos")!, null, NOW))).toMatch(/\/og\/meteo\./);
    expect(img(agendaPage(O, null, NOW))).toMatch(/\/og\/evenements\./);
    expect(img(daePage(O, null, NOW))).toMatch(/\/og\/defibrillateurs\./);
    expect(img(calendrierPage(O, null, NOW))).toMatch(/\/og\/calendrier\./);
    expect(img(cyclonesPage(O, null, NOW))).toMatch(/\/og\/cyclones\./);
    expect(img(sportPage(O, null, NOW))).toMatch(/\/og\/sport\./);
    // The island alone, no fire on it: Facebook and WhatsApp keep the picture for days, fire or not.
    expect(img(feuxPage(O, { fires: null }, NOW))).toMatch(/\/og\/feux\./);
    expect(img(homePage(O, null, NOW))).toMatch(/\/og\.png\?v=/);
    expect(agendaPage(O, null, NOW)).toMatch(/<meta name="twitter:image" content="https:\/\/rundata\.re\/og\/evenements\.[0-9a-f]{10}\.png">/);
  });

  it("show the nearest section's picture on the pages outside one, and the history's on a past cyclone", () => {
    const img = (html: string) => html.match(/<meta property="og:image" content="https:\/\/rundata\.re([^"]+)">/)![1];
    const at = (path: string) => img(layout(O, { title: "t", description: "d", path, jsonld: [] }, "", ""));
    for (const p of ["/alerte-cyclone", "/ecoles-cyclone", "/kit-cyclone"]) expect(at(p), p).toMatch(/^\/og\/cyclones\.[0-9a-f]{10}\.png$/);
    for (const p of ["/baignade", "/peche"]) expect(at(p), p).toMatch(/^\/og\/mer\./);
    expect(at("/aujourdhui/saint-paul")).toMatch(/^\/og\/communes\./);
    // The island's day, and a page of no section, keep the site's.
    expect(at("/aujourdhui")).toMatch(/^\/og\.png\?v=/);
    expect(at("/a-propos")).toMatch(/^\/og\.png\?v=/);
    // A page of a section keeps its own, and the alt follows the picture.
    expect(at("/cyclones")).toMatch(/^\/og\/cyclones\./);
    // The air's and the bikes' their own; the energy's stays on the charging points and the electricity.
    expect(at("/air")).toMatch(/^\/og\/air\.[0-9a-f]{10}\.png$/);
    expect(at("/velos")).toMatch(/^\/og\/velos\.[0-9a-f]{10}\.png$/);
    for (const p of ["/bornes", "/electricite"]) expect(at(p), p).toMatch(/^\/og\/energie\.[0-9a-f]{10}\.png$/);
    const past = passePage(O, PASSES[0]);
    expect(img(past)).toMatch(/^\/og\/historique\.[0-9a-f]{10}\.png$/);
    expect(past).toContain(`<meta property="og:image:alt" content="${rubriques.find((r) => r.png.startsWith("/og/historique."))!.alt.replace(/'/g, "&#39;")}">`);
  });

  it("have every picture they name in public/og/, /enfants's ready for its page", () => {
    for (const r of rubriques) expect(existsSync(new URL(`../public${r.png}`, import.meta.url)), r.png).toBe(true);
    expect(rubriques.find((r) => r.pages.includes("/enfants"))).toMatchObject({ png: expect.stringMatching(/^\/og\/enfants\.[0-9a-f]{10}\.png$/), alt: expect.stringContaining("Enfants 974") });
  });

  it("are the IGN's contour lines, 1200×630 and under 300 KB, credited in their text, /vigilance's its own", () => {
    for (const png of ["/og.png", ...rubriques.map((r) => r.png)]) {
      const data = readFileSync(new URL(`../public${png}`, import.meta.url));
      expect([data.readUInt32BE(16), data.readUInt32BE(20)], png).toEqual([1200, 630]);
      expect(data.length, png).toBeLessThan(300 * 1024);
    }
    for (const alt of [og.alt, ...rubriques.map((r) => r.alt)]) expect(alt).toMatch(/^Symbole rundata\.re et courbes de niveau (de l'île|du Piton de la Fournaise) \(altitudes IGN RGE ALTI\)\u00a0: /);
    const meta = (path: string) => layout(O, { title: "t", description: "d", path, jsonld: [] }, "", "");
    const vigilance = rubriques.find((r) => r.pages.includes("/vigilance"))!;
    expect(meta("/vigilance")).toContain(`<meta property="og:image" content="https://rundata.re${vigilance.png}">`);
    // Météo-France's sentence, on the picture and in its text.
    expect(vigilance.alt).toContain("Consulter le site officiel de Météo-France\u00a0: vigilance.meteofrance.fr");
    expect(rubriques.find((r) => r.pages.includes("/cyclones"))!.alt).toContain("Consulter le site officiel de Météo-France\u00a0: meteofrance.re/fr/cyclone");
    expect(meta("/a-propos")).toContain(`<meta property="og:image:alt" content="${og.alt.replaceAll("'", "&#39;")}">`);
  });

  it("have a 4:5 picture for the posts on Instagram, beside each, that no page links", () => {
    // The home page's, from its share picture.
    for (const r of [...rubriques, { png: "/og/accueil.png", png_4x5: og.png_4x5 }]) {
      const key = r.png.slice("/og/".length).split(".")[0];
      expect(r.png_4x5).toMatch(new RegExp(`^/og/${key}-4x5\\.[0-9a-f]{10}\\.png$`));
      // Width and height, in the PNG's header.
      const png = readFileSync(new URL(`../public${r.png_4x5}`, import.meta.url));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], r.png_4x5).toEqual([1080, 1350]);
      expect(png.length, r.png_4x5).toBeLessThan(320 * 1024);
    }
    for (const html of [agendaPage(O, null, NOW), cyclonesPage(O, null, NOW), daePage(O, null, NOW), homePage(O, null, NOW)]) expect(html).not.toContain("-4x5");
  });
});

describe("headings", () => {
  it("keep the Mesure and Prévision badges out of the place pages' H2", () => {
    const html = placePage(O, pageOf("cilaos")!, null, NOW);
    for (const h2 of html.match(/<h2[^>]*>.*?<\/h2>/g)!) expect(h2).not.toContain("badge");
    expect(html).toContain('<div class="hb"><h2 id="h-now">Dernière mesure près de Cilaos</h2><span class="badge m">Mesure</span></div>');
  });
});
