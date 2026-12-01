import { describe, expect, it } from "vitest";
import type { AgendaAnswer } from "../src/web/data.js";
import { tracePage } from "../src/web/domains.js";
import { traficPage } from "../src/web/trafic.js";
import { agendaPage } from "../src/web/agenda.js";
import { weekendPage } from "../src/web/evenements.js";
import { cloudSeaTold, communeEvents, forecastLinks, hikesNear, summitOf, weatherNear } from "../src/web/liens.js";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";

const NOW = new Date("2026-10-27T06:00:00Z");
const O = "https://rundata.re";

describe("links between the weather, the hikes and the communes", () => {
  it("find the hikes around a place, and the weather page nearest a trail", () => {
    const cilaos = pageOf("cilaos")!;
    expect(hikesNear(cilaos.place.lon, cilaos.place.lat).map((x) => x.r.slug)).toContain("sentier-du-piton-des-neiges");
    expect(weatherNear(55.708, -21.244).slug).toBe("piton-de-la-fournaise");
  });

  it("put « Randonner autour de » on a place's weather page, with its sector's page", () => {
    const html = placePage(O, pageOf("cilaos")!, null, NOW);
    expect(html).toContain(`<h2 id="h-rando">Randonner autour de Cilaos</h2>`);
    expect(html).toContain(`href="/randonnees/sentier-du-piton-des-neiges"`);
    expect(html).toContain(`<a href="/randonnees/cilaos">Randonnée à Cilaos`);
  });

  it("contract the article before a place's name on its weather page: « au Port », never « à Le Port »", () => {
    const html = placePage(O, pageOf("le-port")!, null, NOW);
    expect(html).toContain(`<h1>Météo au Port <span class="n974">974</span></h1>`);
    expect(html).toContain("Dernière mesure près du Port");
    expect(html).toContain("branchée sur la météo du Port");
    expect(html).toContain("« il pleut au Port ? »");
    expect(html).toContain(`<h2 id="h-rando">Randonner autour du Port</h2>`);
    expect(html).not.toMatch(/(?:à|de) Le Port/);
  });

  it("contract the article before the station's name in the page's description: « mesurés au Port »", () => {
    const station = { station: "Le Port", source: "meteofrance", altitude_m: 9, heure_mesure: "27/10 09:50", age_min: 10, mesures: { temperature: "28,9 °C" }, avertissements: [] };
    const data = { value: { meteo: { resume: "", sources: [], stations: [station] } }, fetchedAt: new Date(NOW.getTime() - 60_000), stale: false };
    const html = placePage(O, pageOf("le-port")!, data as unknown as Parameters<typeof placePage>[2], NOW);
    expect(html).toMatch(/<meta name="description" content="Météo au Port \(La Réunion, 974\) en direct[^"]*mesurés au Port[^"]*09:50\./);
    expect(html).not.toMatch(/(?:à|de) Le Port/);
  });

  it("put the nearest weather on a trail's page", () => {
    const d = { value: { nom: "x", slug: "x", genre: "sentier", km: 1, etat: "Ouvert", ferme: false, troncons: [], lignes: [{ etat: "ouvert", points: [[55.70, -21.24], [55.71, -21.245]] }], profil: [], randonnees: [], fermes: [], inconnus: [], sources: [] }, fetchedAt: NOW } as any;
    expect(tracePage(O, "sentier", "x", "Sentier", d, NOW)).toContain(`<a href="/meteo/piton-de-la-fournaise">météo Piton de la Fournaise</a>`);
  });

  it("link a summit's trail to the cloud sea of the morning there, only while that page tells it", () => {
    const at = (points: [number, number][]) => summitOf(points);
    const page = (points: [number, number][]) => tracePage(O, "sentier", "x", "Sentier", { value: { nom: "x", slug: "x", genre: "sentier", km: 1, etat: "Ouvert", ferme: false, troncons: [], lignes: [{ etat: "ouvert", points }], profil: [], randonnees: [], fermes: [], inconnus: [], sources: [] }, fetchedAt: NOW } as any, NOW, undefined, at(points));
    // Le Bloc → Piton des Neiges: the summit at its end; its morning is told on /randonnees.
    const neiges: [number, number][] = [[55.48328, -21.12347], [55.48, -21.09914]];
    expect(page(neiges)).toContain(`<p class="note">Au-dessus ou dans les nuages ? <a href="/randonnees#mer-de-nuages">Mer de nuages au Piton des Neiges : la prévision</a> du modèle AROME de Météo-France, pas une mesure.</p>`);
    expect(page([[55.38607, -21.07203], [55.38718, -21.06905]])).toContain(`<a href="/meteo/maido#mer-de-nuages">Mer de nuages au Maïdo : la prévision</a> du modèle AROME de Météo-France, pas une mesure.</p>`);
    // The Grand Bénare has no page: the Maïdo's, with the height between them.
    expect(page([[55.39915, -21.16335], [55.42217, -21.11613]])).toContain(`<a href="/meteo/maido#mer-de-nuages">Mer de nuages au Maïdo : la prévision</a> du modèle AROME de Météo-France, pas une mesure. Le sommet du Grand Bénare est environ 700\u00a0m plus haut que le Maïdo.</p>`);
    expect(page([[55.68916, -21.22227], [55.6919, -21.22206]])).toContain(`<a href="/meteo/piton-de-la-fournaise#mer-de-nuages">Mer de nuages au Pas de Bellecombe : la prévision</a>`);
    // Caverne Dufour, 2 km below the Piton des Neiges: not a summit.
    expect(at([[55.5709, -21.16109], [55.49538, -21.11113]])).toBeUndefined();
    // The link only while the page it leads to tells the cloud sea: else it would lead nowhere.
    const copy = (value: object) => ({ value, fetchedAt: NOW }) as any;
    expect(cloudSeaTold(at(neiges)!, copy({ hauts: [{ nom: "Maïdo" }, { nom: "Piton des Neiges" }] }))).toBe(true);
    expect(cloudSeaTold(at(neiges)!, copy({ hauts: [{ nom: "Maïdo" }] }))).toBe(false);
    expect(cloudSeaTold(at(neiges)!, copy({}))).toBe(false);
    expect(cloudSeaTold(at(neiges)!, undefined)).toBe(false);
    const maido = at([[55.38757, -21.06885]])!;
    expect(cloudSeaTold(maido, copy({ prevision: { mer_de_nuages: { titre: "Mer de nuages demain matin" } } }))).toBe(true);
    expect(cloudSeaTold(maido, copy({ prevision: {} }))).toBe(false);
    // The trail to the summit, its page not telling the cloud sea (no summit given): no link. A page without its copy
    // had no link to lose.
    const bare = tracePage(O, "sentier", "x", "Sentier", { value: { nom: "x", slug: "x", genre: "sentier", km: 1, etat: "Ouvert", ferme: false, troncons: [], lignes: [{ etat: "ouvert", points: neiges }], profil: [], randonnees: [], fermes: [], inconnus: [], sources: [] }, fetchedAt: NOW } as any, NOW, undefined, undefined);
    expect(bare).not.toContain("mer-de-nuages");
  });

  it("give a commune's outings and the forecast of the communes of each weekend day", () => {
    const rows = [{ titre: "Kabar", date: "2026-10-31T19:00", quand: "samedi 31/10 à 19:00", genres: ["concert"], commune: "Saint-Paul", lien: "https://example.re" }];
    const agenda = { value: { resume: "", nombre: 1, evenements: rows, couverture: "", a_savoir: "", sources: [], ce_week_end: rows } as unknown as AgendaAnswer, fetchedAt: NOW };
    expect(communeEvents(pageOf("saint-paul")!, agenda)).toMatchObject({ valeur: "1 événement" });
    expect(communeEvents(pageOf("saint-leu")!, agenda)).toMatchObject({ valeur: "Rien d'annoncé" });
    // Cilaos, its news read since 20/11/2026 as the commune's public information: as any other.
    expect(communeEvents(pageOf("cilaos")!, agenda)).toMatchObject({ valeur: "Rien d'annoncé" });
    // Its own agenda did not answer this time: its site named in the detail.
    const silent = { ...agenda, value: { ...agenda.value, evenements: [], indisponible: ["Ville du Port"] } as unknown as AgendaAnswer };
    expect(communeEvents(pageOf("le-port")!, silent, NOW)).toEqual({ valeur: "Rien d'annoncé", detail: "site de la Ville du Port sans réponse (le 27/10 à 10:00)", title: "Le site de la Ville du Port n'a pas répondu à la dernière lecture (le 27/10 à 10:00) : rundata.re ne sait pas ce qu'il annonce en ce moment." });
    const show = { titre: "Concert", quand: "samedi 31/10 à 20:00", commune: "Le Port", lien: "https://example.re" };
    expect(communeEvents(pageOf("le-port")!, { ...silent, value: { ...silent.value, evenements: [show] } } as never, NOW)?.detail).toBe("site de la Ville du Port sans réponse (le 27/10 à 10:00) · le prochain : Concert, samedi 31/10 à 20:00");
    expect(communeEvents(pageOf("saint-leu")!, silent, NOW)).toMatchObject({ valeur: "Rien d'annoncé" });
    // Saint-Denis's own site, read by the scheduled event, refused at its last try and never read well (20/11/2026):
    // said with the hour of that try, not the copy's, beside the events of the other sources (CINOR's).
    const sd = { ...agenda, value: { ...agenda.value, evenements: [], non_lus: ["Ville de Saint-Denis : dernière lecture sans succès (le 27/10 à 09:40)", "Ville du Tampon : première lecture dans quelques minutes"] } as unknown as AgendaAnswer };
    expect(communeEvents(pageOf("saint-denis")!, sd, NOW)).toEqual({ valeur: "Rien d'annoncé", detail: "site de la Ville de Saint-Denis sans réponse (le 27/10 à 09:40)", title: "Le site de la Ville de Saint-Denis n'a pas répondu à la dernière lecture (le 27/10 à 09:40) : rundata.re ne sait pas ce qu'il annonce en ce moment." });
    const cinor = { ...show, commune: "Saint-Denis" };
    expect(communeEvents(pageOf("saint-denis")!, { ...sd, value: { ...sd.value, evenements: [cinor] } } as never, NOW)?.detail).toMatch(/^site de la Ville de Saint-Denis sans réponse \(le 27\/10 à 09:40\) · le prochain : Concert/);
    // Its site answers, but rundata.re does not manage to read it (01/12/2026): never said « sans réponse ».
    const unread = { ...silent, value: { ...silent.value, illisibles: ["Ville du Port"] } as unknown as AgendaAnswer };
    expect(communeEvents(pageOf("le-port")!, unread, NOW)).toEqual({ valeur: "Rien d'annoncé", detail: "site de la Ville du Port\u00a0: lecture échouée (le 27/10 à 10:00)", title: "Le site de la Ville du Port répond, mais rundata.re n'a pas pu lire ce qu'il publie à sa dernière lecture (le 27/10 à 10:00)\u00a0: on ne sait donc pas ici ce qu'il annonce en ce moment." });
    const sdUnread = { ...sd, value: { ...sd.value, illisibles: ["Ville de Saint-Denis"] } as unknown as AgendaAnswer };
    expect(communeEvents(pageOf("saint-denis")!, sdUnread, NOW)?.detail).toBe("site de la Ville de Saint-Denis\u00a0: lecture échouée (le 27/10 à 09:40)");
    expect(agendaPage(O, { ...unread, stale: false } as never, NOW)).toContain("<li>Ce site répond, mais rundata.re n&#39;a pas pu le lire à la dernière lecture (le 27/10 à 10:00)\u00a0: Ville du Port. Ses événements peuvent manquer ici.</li>");
    // A first read still to come is no failure.
    expect(communeEvents(pageOf("le-tampon")!, sd, NOW)).toMatchObject({ valeur: "Rien d'annoncé", detail: "d'ici quinze jours dans les agendas lus" });
    const page = agendaPage(O, { ...silent, stale: false } as never, NOW);
    expect(page).toContain("<li>Sans réponse à la dernière lecture de rundata.re (le 27/10 à 10:00) : Ville du Port. Ses événements peuvent manquer ici.</li>");
    expect(page).not.toContain("en panne");
    // From a commune's site: said with the event.
    const fromSite = { value: { ...agenda.value, evenements: [{ ...rows[0], source: "site de la commune de Saint-Paul, lu le samedi 24/10 à 08:00" }] } as unknown as AgendaAnswer, fetchedAt: NOW };
    expect(communeEvents(pageOf("saint-paul")!, fromSite)?.detail).toBe("d'ici quinze jours ; le prochain : Kabar, samedi 31/10 à 19:00 (Source\u00a0: site de la commune de Saint-Paul, lu le samedi 24/10 à 08:00)");
    expect(forecastLinks(["Saint-Paul", "Saint-Paul", undefined])).toBe(`<p class="note">Prévision météo : <a href="/meteo/saint-paul">Saint-Paul</a>.</p>`);
    expect(weekendPage(O, agenda, NOW)).toContain(`Prévision météo : <a href="/meteo/saint-paul">Saint-Paul</a>`);
  });

  it("say « bouchons » right under the traffic page's title", () => {
    expect(traficPage(O, null, NOW)).toContain(`<h1>Circulation à La Réunion <span class="n974">974</span></h1>\n    <p class="hook">Avant de prendre la route : la carte officielle des bouchons et des travaux, et ce que signalent les médias.</p>`);
  });
});
