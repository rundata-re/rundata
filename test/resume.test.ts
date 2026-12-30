import { readFileSync } from "node:fs";
import { coastwatch } from "./sst.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { costOf, count, counted, measured, oublierCouts, PAGE_BUDGET } from "../src/budget.js";
import { Cache, type CacheEntry, MemoryStore, stampOf, TieredStore } from "../src/cache.js";
import { withLectures } from "../src/lectures.js";
import { fraicheur } from "../src/tools/fraicheur.js";
import { AFTER_ANSWER_CAP, apresAlertes, COURT, court, METEO_NOM, partiesLaissees, PREVISION_NOM, fromStations, readCopies, refresh, resume, RESUME_BUILD_WAIT_MS, RESUME_REFRESH_WAIT_MS, resumeDuJour, STATIONS_KEY, UPDATING, VOLCANO_COMMUNES } from "../src/tools/resume.js";
import { HOME_READER_WAIT_MS, LIVE_READER_WAIT_MS } from "../src/web/site.js";
import * as volcanSrc from "../src/providers/volcan.js";
import * as seismes from "../src/providers/seismes.js";
import { citation, cite, lien } from "../src/tools/citer.js";
import { credits } from "../src/tools/format.js";
import { UpstreamError } from "../src/types.js";
import { AGENDAS } from "../src/providers/agenda.js";
import * as meteofrance from "../src/providers/meteofrance.js";
import * as metar from "../src/providers/metar.js";
import * as ffvl from "../src/providers/ffvl.js";
import * as radar from "../src/providers/radar.js";
import * as atmo from "../src/providers/atmo.js";
import * as airMesures from "../src/providers/air-mesures.js";
import * as capteurs from "../src/providers/capteurs.js";
import * as houle from "../src/providers/houle.js";
import * as maregraphes from "../src/providers/maregraphes.js";
import * as actuSource from "../src/providers/actualites.js";
import * as annuaire from "../src/providers/annuaire.js";
import * as carburants from "../src/providers/carburants.js";
import * as edf from "../src/providers/edf.js";
import * as rt from "../src/providers/gtfsrt.js";
import * as transit from "../src/providers/transit.js";
import { PRODUCTS as SEA_PRODUCTS } from "../src/tools/mer.js";
import { buildAir, buildPlace } from "../src/web/data.js";
import * as candhis from "../src/providers/candhis.js";
import { pageOf } from "../src/web/places.js";
import { aujourdhuiPage } from "../src/web/aujourdhui.js";
import { meteoFrance } from "./contexte.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
// Saturday 24 October 2026, 14:00 at La Réunion.
const NOW = new Date("2026-10-24T10:00:00Z");
const SAINT_PAUL = pageOf("saint-paul")!;
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
const copy = <T>(value: T, min = 2) => ({ value, fetchedAt: ago(min), stale: false });
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

const info = (titre: string, communes: string[], sujets: string[], min = 30) => ({
  quand: "14:00", publie: ago(min).toISOString(), media: "Imaz Press", titre, communes, sujets, lien: `https://example.org/${encodeURIComponent(titre)}`,
});
const event = (titre: string, commune: string, date: string, quand: string) => ({ titre, commune, date, quand, lieu: "Kabardock", lien: "https://example.org/e" });
const SOURCE = (source: string) => [{ source, licence: "Licence Ouverte 2.0", attribution: source }];

/** The copies of the pages, as the site keeps them. */
const COPIES = {
  meteo: copy({
    meteo: { resume: "", sources: SOURCE("Météo-France"), stations: [
      { station: "Le Port", source: "meteofrance", altitude_m: 9, heure_mesure: "24/10 13:54", age_min: 6, distance_km: 6.1, pertinence: "faible", mesures: { temperature: "29,0 °C" }, avertissements: [] },
      { station: "Saint-Paul", source: "meteofrance", altitude_m: 30, heure_mesure: "24/10 13:54", age_min: 6, distance_km: 1.2, mesures: { temperature: "27,4 °C", pluie_1h: "0 mm" }, avertissements: [] },
    ] },
    prevision: { resume: "", sources: SOURCE("Open-Meteo"), jours: [{ jour: "Samedi 24/10", ciel_en_journee: "ensoleillé", temperature_min: "21 °C", temperature_max: "29 °C" }, { jour: "Dimanche 25/10" }] },
  }),
  mer: copy({ plages: [{ nom: "Boucan Canot", commune: "Saint-Paul", lon: 55.2, lat: -21.0, valeur: 24.6, jour: "2026-10-23" }, { nom: "Hermitage", commune: "Saint-Paul", lon: 55.2, lat: -21.1, valeur: 25.4, jour: "2026-10-23" }, { nom: "Grande Anse", commune: "Petite-Île", lon: 55.5, lat: -21.4, valeur: 23, jour: "2026-10-23" }], sources: SOURCE("NOAA") }),
  air: copy({ resume: "", nature: "", avertissements: [], sources: SOURCE("Atmo Réunion"), communes: [{ commune: "Saint-Paul", niveau: 2, qualite: "moyen", polluants: ["PM10"] }] }),
  electricite: copy({ resume: "", avertissements: [], sources: SOURCE("EDF"), production: { heure_mesure: "13:50", total_mw: 420, parts: [], renouvelable_pct: 38, statut: "" } }),
  actualites: copy({
    infos: [
      info("Barrage filtrant au rond-point de Savanna", ["Saint-Paul"], ["route", "mobilisation"]),
      info("Le marché forain déplacé", ["Saint-Paul"], ["vie locale"], 90),
      info("Hier soir à Saint-Paul", ["Saint-Paul"], ["faits divers"], 20 * 60),
      info("Route du Littoral basculée", ["La Possession"], ["route"]),
    ],
    en_direct: [], prefecture: [], chaud: true, indisponible: [], couverture: "", a_savoir: "", sources: SOURCE("Médias"),
  }),
  trafic: copy({
    bus: null, routes_forestieres: null, medias: [{ titre: "Bouchons sur la route des Tamarins", lien: "https://example.org/t", source: "Clicanoo" }], sources: SOURCE("Région"),
    carburants: { depuis: "2026-10-01", titre: "", lien: "https://example.org/prix", lu: "", produits: [{ produit: "Supercarburant", unite: "litre", prix_eur: 2, precedent_eur: 1.83 }, { produit: "Gazole", unite: "litre", prix_eur: 1.8, precedent_eur: 1.8 }] },
  }),
  dechets: copy({
    sources: SOURCE("TCO"),
    etats: [
      // Filled in at 13:00, and at 06:30: more than 6 h ago, not the state now.
      { lien: "https://www.tco.re/annuaire-tco/centre-de-proprete-de-plateau-caillou", maj: "2026-10-24T13:00:00+04:00", accepte: { dechets_verts: true, encombrants: false } },
      { lien: "https://www.tco.re/annuaire-tco/centre-de-proprete-du-guillaume-a-saint-paul", maj: "2026-10-24T11:00:00+04:00", accepte: { dechets_verts: false, encombrants: true } },
      { lien: "https://www.tco.re/annuaire-tco/centre-de-proprete-de-letang-saint-paul", maj: "2026-10-24T06:30:00+04:00", accepte: { dechets_verts: true } },
    ],
  }),
  coupures: copy({ resume: "", avis: [{ titre: "Coupure rue de la Gare", communes: ["Saint-Paul"], distributeur: "runéo", lien: "https://example.org/c", secteurs: ["Centre-ville"] }, { titre: "Coupure à Saint-Denis", communes: ["Saint-Denis"], distributeur: "Dionéo", lien: "https://example.org/d" }], couverture: "", a_savoir: "", sources: SOURCE("runéo"), communes_suivies: [] }),
  agenda: copy({
    resume: "", nombre: 3, couverture: "", a_savoir: "", sources: SOURCE("Agendas"), ce_week_end: [],
    evenements: [
      event("Concert au Kabardock", "Saint-Paul", "2026-10-24T20:00", "samedi 24/10 à 20:00"),
      event("Festival sur trois jours", "Saint-Paul", "2026-10-23T18:00", "du vendredi 23/10 à 18:00 au dimanche 25/10"),
      event("Marché de nuit", "Saint-Paul", "2026-10-30T18:00", "vendredi 30/10 à 18:00"),
      event("Fête au Tampon", "Le Tampon", "2026-10-24T10:00", "samedi 24/10 à 10:00"),
    ],
  }),
  commune: copy({
    sources: SOURCE("Annuaire de l'administration"),
    mairie: { nom: "Mairie de Saint-Paul", insee: "97415", adresse: "1 place du Général de Gaulle", lon: null, lat: null, fiche: "", telephone: "0262 45 90 00", horaires: [{ de: "lundi", a: "vendredi", plages: [["07h30", "12h00"], ["13h00", "16h00"]] }] },
    bus: { gare: true, arrets: [], departs: [], alertes: [{ reseau: "Kar'Ouest", titre: "Ligne 1 déviée" }] },
  }),
  calendrier: copy({ resume: "", sources: SOURCE("Éducation nationale"), jours_feries: { aujourd_hui: null, prochains: [], note: "" }, vacances_scolaires: { en_cours: { nom: "Vacances de la Toussaint", debut: "", reprise_des_cours: "" }, a_venir: [], note: "" } }),
} as const;

describe("the summary of a day", () => {
  it("says the commune's day from the copies, and nothing of the other communes", () => {
    const r = resume(SAINT_PAUL, COPIES as never, NOW);
    expect(r.commune).toBe("Saint-Paul");
    // The station that stands for the place, not the far one; the forecast said to be one.
    expect(r.meteo?.mesure?.station).toBe("Saint-Paul");
    expect(r.meteo?.prevision?.avertissement).toMatch(/PRÉVISION/);
    expect(r.meteo?.prevision?.demain).toBeUndefined();
    expect(r.mer).toMatchObject({ temperature_eau: "25 °C", au_large_de: ["Boucan Canot", "Hermitage"] });
    expect(r.air).toMatchObject({ indice_atmo: 2, qualite: "moyen" });
    expect(r.electricite).toMatchObject({ renouvelable_pct: 38 });
    // The roads: never a measure of the traffic jams; the news of the commune's roads, the island's apart.
    expect(r.circulation.mesure_des_bouchons).toMatch(/ne mesure pas les bouchons/);
    // The Région's official map first; Waze only on /trafic, beside its own map.
    expect(r.circulation.carte_officielle).toBe("https://www.infotrafic.re/");
    expect(JSON.stringify(r)).not.toMatch(/waze/i);
    expect(r.circulation.infos_routes!.map((i) => i.titre)).toEqual(["Barrage filtrant au rond-point de Savanna"]);
    expect(r.circulation.routes_ile![0].titre).toBe("Bouchons sur la route des Tamarins");
    // The other news of the commune, of the last hours only.
    expect(r.actualites!.map((i) => i.titre)).toEqual(["Le marché forain déplacé"]);
    expect(r.coupures_eau!.avis.map((n) => n.titre)).toEqual(["Coupure rue de la Gare"]);
    // Today's events of the commune, those over several days included.
    expect(r.evenements_du_jour!.liste.map((e) => e.titre)).toEqual(["Concert au Kabardock", "Festival sur trois jours"]);
    // An event from a commune's site says so, in the tool and on the page.
    const ev = COPIES.agenda.value.evenements;
    const fromSite = resume(SAINT_PAUL, { ...COPIES, agenda: { ...COPIES.agenda, value: { ...COPIES.agenda.value, evenements: [{ ...ev[0], source: "site de la commune de Saint-Paul, lu le samedi 24/10 à 08:00" }, ...ev.slice(1)] } } } as never, NOW);
    expect(fromSite.evenements_du_jour!.liste[0].source).toBe("site de la commune de Saint-Paul, lu le samedi 24/10 à 08:00");
    expect(fromSite.evenements_du_jour!.liste[1].source).toBeUndefined();
    expect(aujourdhuiPage("https://rundata.re", SAINT_PAUL, fromSite, null)).toContain("Source\u00a0: site de la commune de Saint-Paul, lu le samedi 24/10 à 08:00");
    // Saturday: the town hall is closed all day; the buses' notices of the commune.
    expect(r.mairie).toMatchObject({ ouverte: false, horaires_aujourd_hui: "fermée aujourd'hui", telephone: "0262 45 90 00" });
    expect(r.circulation.bus).toEqual([{ reseau: "Kar'Ouest", titre: "Ligne 1 déviée" }]);
    expect(r.calendrier).toEqual({ jour_ferie: undefined, vacances_scolaires: "Vacances de la Toussaint" });
    expect(r.soleil.lever).toMatch(/^0[5-6]:\d\d$/);
    expect(r.resume).toMatch(/^Saint-Paul, samedi 24 octobre\u00a0; 27,4 °C mesurés à 13:54 \(station Saint-Paul\)\u00a0; prévision du jour 21 °C à 29 °C, ensoleillé\u00a0;/);
    expect(r.resume).toContain("2 événements aujourd'hui");
    // Saturday: the forain of Saint-Paul, its hours from the town hall's page, which prevail over OpenStreetMap's; the
    // duty pharmacy never guessed.
    expect(r.marches_du_jour!.liste).toEqual([expect.objectContaining({ nom: "Marché forain de Saint-Paul", horaires_aujourd_hui: "de 7\u00a0h à 12\u00a0h", lien: "https://www.mairie-saintpaul.re/marches-forains/", source: "Ville de Saint-Paul : « Les marchés forains »" })]);
    expect(r.resume).toContain("marché aujourd'hui : Marché forain de Saint-Paul de 7\u00a0h à 12\u00a0h");
    expect(r.resume).toMatch(/pharmacie de garde : 3237\.fr\.$/);
    expect(r.pharmacie_de_garde).toMatchObject({ site: "https://www.3237.fr/", a_savoir: expect.stringMatching(/ne sait pas quelle pharmacie est de garde/) });
    // The skips: only the sites filled in less than 6 h ago say what they take.
    const sites = Object.fromEntries(r.decheteries!.sites.map((x) => [x.nom, x]));
    expect(sites["Déchèterie de Plateau Caillou"]).toMatchObject({ mis_a_jour: "24/10 13:00", etat: "à jour", accepte: ["déchets verts"], benne_pleine: ["encombrants"] });
    expect(sites["Déchèterie de l'Étang"]).toEqual({ nom: "Déchèterie de l'Étang", etat: "dernière mise à jour à 24/10 06:30, à vérifier sur place" });
    expect(sites["Déchèterie de Carrosse-Roquefeuil"].etat).toBe("pas de mise à jour");
    expect(r.decheteries!.page).toBe("https://rundata.re/decheteries#saint-paul");
    expect(r.resume).toContain("déchets verts acceptés dans 1 déchèterie sur 2");
    // The month's maximum prices, the same everywhere.
    expect(r.resume).toContain("carburants (prix maximum) : sans plomb 2,00 €/L, gazole 1,80 €/L\u00a0;");
    expect(r.carburants).toMatchObject({ depuis: "2026-10-01", prix_maximum: "sans plomb 2,00 €/L, gazole 1,80 €/L", prix_maximums: ["sans plomb 2,00 €/litre (+0,17 €)", "gazole 1,80 €/litre (stable)"] });
    // Each source once; the tap water is not a day's news (qualite_eau).
    expect(new Set(r.sources.map((s) => s.source)).size).toBe(r.sources.length);
    expect(JSON.stringify(r)).not.toMatch(/conforme/);
  });

  it("answers short by default (Claude's directory): without each skip's list, each fuel's price nor the sources' attributions, the rest the same", () => {
    const r = resume(SAINT_PAUL, COPIES as never, NOW);
    const c = court(r);
    expect(c.detail).toBe(COURT);
    expect(c.decheteries!.sites.map((x) => x.nom)).toEqual(r.decheteries!.sites.map((x) => x.nom));
    expect(c.decheteries!.sites.some((x) => "accepte" in x)).toBe(false);
    expect(c.decheteries!.sites.find((x) => x.nom === "Déchèterie de Plateau Caillou")).toMatchObject({ etat: "à jour", benne_pleine: ["encombrants"] });
    expect(c.decheteries!.page).toBe(r.decheteries!.page);
    expect(c.carburants).toEqual({ prix_maximum: r.carburants!.prix_maximum, depuis: r.carburants!.depuis, a_savoir: r.carburants!.a_savoir, lien: r.carburants!.lien });
    // Each source once, by its name and licence, what the rule « Citer » needs.
    expect(c.sources).toEqual(r.sources.map((x) => ({ source: x.source, licence: x.licence })));
    expect(c.sources.length).toBeGreaterThan(5);
    // The deputies counted, not listed.
    expect(c.elus).toEqual(r.elus && { maire: r.elus.maire, donnees_du: r.elus.donnees_du, adjoints_au_maire: r.elus.adjoints.length });
    const { decheteries: _d, carburants: _c, detail: _x, sources: _s, elus: _e, ...rest } = c;
    const { decheteries: _rd, carburants: _rc, sources: _rs, elus: _re, ...all } = r;
    expect(rest).toEqual(all);
  });

  it("credits the agendas only when it says an event", () => {
    const named = (r: ReturnType<typeof resume>) => r.sources.map((x) => x.source);
    expect(named(resume(SAINT_PAUL, COPIES as never, NOW))).toContain("Agendas");
    const none = { ...COPIES, agenda: { ...COPIES.agenda, value: { ...COPIES.agenda.value, evenements: [COPIES.agenda.value.evenements[3]] } } };
    const r = resume(SAINT_PAUL, none as never, NOW);
    expect(r.evenements_du_jour!.liste).toEqual([]);
    expect(named(r)).not.toContain("Agendas");
  });

  it("credits only the sources of what it shows: the station's network and the agendas of its events (rule 3)", () => {
    const named = (r: { sources: { source: string }[] }) => r.sources.map((x) => x.source);
    const port = AGENDAS.find((a) => a.id === "le_port")!;
    const paul = AGENDAS.find((a) => a.id === "saint_paul")!;
    const meteo = { ...COPIES.meteo.value, meteo: { ...COPIES.meteo.value.meteo, sources: credits([meteofrance.SOURCE, metar.SOURCE, ffvl.SOURCE, radar.SOURCE]) } };
    const agenda = { ...COPIES.agenda.value, sources: credits([paul.source, port.source]), evenements: COPIES.agenda.value.evenements.map((e) => ({ ...e, publie_par: paul.nom })) };
    const copies = { ...COPIES, meteo: copy(meteo), agenda: copy(agenda) };
    const r = resume(SAINT_PAUL, copies as never, NOW);
    expect(r.meteo!.mesure!.station).toBe("Saint-Paul");
    expect(named(r)).toContain(meteofrance.SOURCE.nom);
    for (const s of [metar.SOURCE, ffvl.SOURCE, radar.SOURCE, port.source]) expect(named(r)).not.toContain(s.nom);
    // The forecast shown keeps its own; the agenda of the events listed, as /evenements names it.
    expect(named(r)).toContain("Open-Meteo");
    expect(named(r)).toContain(paul.source.nom);
    // The same rule in the short answer, and `citer` names the producer of the measure first.
    expect(named(court(r))).toEqual(named(r));
    expect(citation(court(r))).toMatch(/^rundata\.re, d'après Météo-France/);
    // An event whose agenda is not told (proposed, read on a platform): the whole list, never fewer sources than it holds.
    const other = { ...agenda, evenements: [{ ...agenda.evenements[0], publie_par: "Association des amis" }, ...agenda.evenements.slice(1)] };
    expect(named(resume(SAINT_PAUL, { ...copies, agenda: copy(other) } as never, NOW))).toContain(port.source.nom);
    // A measure whose network is not told (an id no network has): every network kept, never a measure credited to no one.
    const stations = meteo.meteo.stations.map((x) => ({ ...x, source: "inconnu" }));
    const unknown = resume(SAINT_PAUL, { ...copies, meteo: copy({ ...meteo, meteo: { ...meteo.meteo, stations } }) } as never, NOW);
    expect(unknown.meteo!.mesure).toBeTruthy();
    for (const s of [meteofrance.SOURCE, metar.SOURCE, ffvl.SOURCE, radar.SOURCE]) expect(named(unknown)).toContain(s.nom);
  });

  it("credits for the air the commune's index only, for the sea the satellites only (rule 3)", () => {
    const named = (r: { sources: { source: string }[] }) => r.sources.map((x) => x.source);
    const sat = SEA_PRODUCTS[0].source;
    const air = copy({ ...COPIES.air.value, sources: credits([atmo.SOURCE, airMesures.SOURCE, capteurs.SOURCE]) });
    const mer = copy({ ...COPIES.mer.value, sources: credits([sat, houle.SOURCE, maregraphes.SOURCE]) });
    const copies = { ...COPIES, air, mer };
    const r = resume(SAINT_PAUL, copies as never, NOW);
    expect(r.air?.indice_atmo).toBe(2);
    expect(r.mer?.temperature_eau).toBe("25 °C");
    expect(named(r)).toContain(atmo.SOURCE.nom);
    expect(named(r)).toContain(sat.nom);
    for (const s of [airMesures.SOURCE, capteurs.SOURCE, houle.SOURCE, maregraphes.SOURCE]) expect(named(r)).not.toContain(s.nom);
    expect(named(court(r))).toEqual(named(r));
    // No index for the commune in the copy: no air said, none credited.
    const noIndex = copy({ ...air.value, communes: [] });
    const r2 = resume(SAINT_PAUL, { ...copies, air: noIndex } as never, NOW);
    expect(r2.air).toBeUndefined();
    expect(named(r2)).not.toContain(atmo.SOURCE.nom);
    // A list that names neither the index nor a satellite: kept whole, never a value credited to no one.
    const odd = resume(SAINT_PAUL, { ...copies, air: copy({ ...air.value, sources: credits([airMesures.SOURCE]) }), mer: copy({ ...mer.value, sources: credits([houle.SOURCE]) }) } as never, NOW);
    expect(named(odd)).toContain(airMesures.SOURCE.nom);
    expect(named(odd)).toContain(houle.SOURCE.nom);
    // The sea from the weather page's reading, without the sea's page: that copy's satellite, not its waves.
    const place = { ...COPIES.meteo.value, mer: { resume: "", sources: credits([sat, houle.SOURCE]), mesure: { temperature_eau: "24,7 °C", jour_mesure: "2026-10-23", distance_km: 3 } } };
    const r3 = resume(SAINT_PAUL, { ...copies, meteo: copy(place), mer: undefined } as never, NOW);
    expect(r3.mer?.temperature_eau).toBe("24,7 °C");
    expect(named(r3)).toContain(sat.nom);
    expect(named(r3)).not.toContain(houle.SOURCE.nom);
  });

  it("gives the sea measured at the buoy first, then the satellite, when a buoy within 25 km measured in the last 6 h", () => {
    const named = (r: { sources: { source: string }[] }) => r.sources.map((x) => x.source);
    const sat = SEA_PRODUCTS[0].source;
    const PIERRE = pageOf("saint-pierre")!;
    const plage = { nom: "Terre-Sainte", commune: "Saint-Pierre", lon: 55.48, lat: -21.34, valeur: 25.2, jour: "2026-10-23" };
    const bouee = (heures: number) => ({
      t: NOW.getTime() - heures * 3_600_000, nature: "mesure", bouee: "Saint-Pierre (large)", reseau: "Candhis (Cerema)", mesuree_a: "24/10 13:30", temperature_eau: "25,8 °C", hauteur_significative: "1,2 m",
    });
    const mer = (h: number) => copy({ plages: [...COPIES.mer.value.plages, plage], bouees: [bouee(h)], sources: credits([sat, candhis.SOURCE]) });
    const r = resume(PIERRE, { ...COPIES, mer: mer(1) } as never, NOW);
    expect(r.mer).toMatchObject({ temperature_eau: "25,8 °C", bouee: "Saint-Pierre (large)", reseau: "Candhis (Cerema)", mesuree_a: "24/10 13:30", satellite: { temperature_eau: "25 °C", mesure: "satellite" } });
    expect(r.mer?.mesure).toMatch(/^bouée Saint-Pierre \(large\) du Cerema, à \d+ km, à 13:30$/);
    expect(named(r)).toEqual(expect.arrayContaining([candhis.SOURCE.nom, sat.nom]));
    // A buoy reading past 6 h, or a commune past 25 km: the satellite alone, as before, and no Candhis credited.
    const old = resume(PIERRE, { ...COPIES, mer: mer(7) } as never, NOW);
    expect(old.mer).toMatchObject({ temperature_eau: "25 °C", mesure: "satellite" });
    expect(named(old)).not.toContain(candhis.SOURCE.nom);
    const loin = resume(SAINT_PAUL, { ...COPIES, mer: mer(1) } as never, NOW);
    expect(loin.mer).toMatchObject({ temperature_eau: "25 °C", au_large_de: ["Boucan Canot", "Hermitage"] });
    expect(loin.mer).not.toHaveProperty("bouee");
  });

  it("credits no source of a part it leaves empty: no news, no bus alert, no other commune's power cut, no calendar (rule 3)", () => {
    const named = (r: { sources: { source: string }[] }) => r.sources.map((x) => x.source);
    // 06/11/2026, Saint-Paul: 3,9 Ko of sources, a third of them for parts the answer did not hold.
    const copies = {
      ...COPIES,
      electricite: copy({ ...COPIES.electricite.value, sources: [...credits([edf.SOURCE]), ...SOURCE("Mairie de Sainte-Marie")] }),
      actualites: copy({ ...COPIES.actualites.value, infos: [COPIES.actualites.value.infos[3]], sources: credits([actuSource.SOURCES.medias, actuSource.SOURCES.prefecture]) }),
      trafic: copy({ ...COPIES.trafic.value, medias: [], sources: [...SOURCE("Bus"), ...SOURCE("ONF"), ...credits([carburants.SOURCE])] }),
      commune: copy({ ...COPIES.commune.value, bus: { ...COPIES.commune.value.bus, alertes: [] }, sources: credits([annuaire.SOURCE, transit.SOURCE, rt.SOURCE]) }),
      calendrier: copy({ ...COPIES.calendrier.value, vacances_scolaires: { ...COPIES.calendrier.value.vacances_scolaires, en_cours: null } }),
    };
    const r = resume(SAINT_PAUL, copies as never, NOW);
    expect(r.actualites).toEqual([]);
    expect(r.circulation.infos_routes).toEqual([]);
    expect(r.circulation.bus).toBeUndefined();
    expect(r.calendrier).toBeUndefined();
    for (const s of [actuSource.SOURCES.medias.nom, actuSource.SOURCES.prefecture.nom, "Mairie de Sainte-Marie", "Bus", "ONF", transit.SOURCE.nom, rt.SOURCE.nom, "Éducation nationale"]) expect(named(r)).not.toContain(s);
    // What it holds keeps its own: the production, the fuel prices, the mairie.
    for (const s of [edf.SOURCE.nom, carburants.SOURCE.nom, annuaire.SOURCE.nom]) expect(named(r)).toContain(s);
    expect(named(court(r))).toEqual(named(r));
    // A bus alert, a road news and a holiday said: their sources come back.
    const full = resume(SAINT_PAUL, { ...copies, commune: copy({ ...copies.commune.value, bus: COPIES.commune.value.bus }), trafic: copy({ ...copies.trafic.value, medias: COPIES.trafic.value.medias }), calendrier: COPIES.calendrier } as never, NOW);
    for (const s of [transit.SOURCE.nom, rt.SOURCE.nom, actuSource.SOURCES.medias.nom, "Éducation nationale"]) expect(named(full)).toContain(s);
    expect(named(full)).not.toContain(actuSource.SOURCES.prefecture.nom);
  });

  it("leaves out what it has no copy of, and says so", () => {
    const r = resume(SAINT_PAUL, { meteo: COPIES.meteo } as never, NOW, [{ partie: "coupures d'eau", raison: "pas de copie récente", outil: "coupures_eau", page: "https://rundata.re/coupures-eau/saint-paul" }]);
    expect(r.coupures_eau).toBeUndefined();
    expect(r.evenements_du_jour).toBeUndefined();
    expect(r.circulation.mesure_des_bouchons).toBeTruthy();
    expect(r.non_inclus).toEqual([{ partie: "coupures d'eau", raison: "pas de copie récente", outil: "coupures_eau", page: "https://rundata.re/coupures-eau/saint-paul" }]);
    // The sea from the weather page's own reading, when the sea's page has no copy: then it is not said missing.
    const withSea = { meteo: copy({ ...COPIES.meteo.value, mer: { resume: "", sources: [], mesure: { temperature_eau: "24,7 °C", jour_mesure: "2026-10-23", distance_km: 3 } } }) };
    const r2 = resume(SAINT_PAUL, withSea as never, NOW, [{ partie: "température de la mer", raison: "pas de copie récente", outil: "temperature_mer", page: "https://rundata.re/mer" }]);
    expect(r2.mer?.temperature_eau).toBe("24,7 °C");
    expect(r2.non_inclus).toBeUndefined();
  });

  it("says neither last month's fuel prices, nor a market on its day off, nor skips outside the TCO", () => {
    const old = copy({ ...COPIES.trafic.value, carburants: { ...COPIES.trafic.value.carburants, depuis: "2026-09-01" } });
    const sunday = new Date("2026-10-25T04:00:00Z");
    const r = resume(SAINT_PAUL, { trafic: old, dechets: COPIES.dechets } as never, sunday);
    expect(r.carburants).toBeUndefined();
    // Sunday: not the forain of Saint-Paul, held on Friday and Saturday; the Mail de Rodrigues, held on Sunday.
    expect(r.marches_du_jour!.liste.map((m) => m.nom)).toEqual(["Marché du Mail de Rodrigues"]);
    // A day later, every site's state is of another day.
    expect(r.decheteries!.sites.every((x) => x.accepte === undefined && x.benne_pleine === undefined)).toBe(true);
    expect(r.resume).not.toMatch(/déchets verts acceptés/);
    // Saint-Pierre: the CIVIS publishes no state (the CASUD's Le Tampon does, since 26/11/2026).
    expect(resume(pageOf("saint-pierre")!, COPIES as never, NOW).decheteries).toBeUndefined();
  });

  it("in the evening, gives tomorrow's forecast too", () => {
    const r = resume(SAINT_PAUL, { meteo: COPIES.meteo } as never, new Date("2026-10-24T14:30:00Z"));
    expect(r.meteo?.prevision?.demain?.jour).toBe("Dimanche 25/10");
  });
});

/** The data center's cache: each read or write is a subrequest. */
class EdgeLike extends MemoryStore {
  async get(key: string) {
    count();
    return super.get(key);
  }
  async put(key: string, entry: CacheEntry) {
    count();
    return super.put(key, entry);
  }
}

const KEYS: Record<string, string> = {
  meteo: "web:lieu:saint-paul", commune: "web:commune:saint-paul", air: "web:air", mer: "web:mer", electricite: "web:electricite", actualites: "web:actualites",
  trafic: "web:trafic", coupures: "web:coupures", agenda: "web:agenda", calendrier: "web:calendrier", dechets: "web:dechets",
};

/** An edge holding the copies, `old` of them read hours ago, `missing` never built. */
async function edgeWith(old: string[] = [], missing: string[] = []) {
  const edge = new EdgeLike();
  for (const [part, c] of Object.entries(COPIES)) {
    if (missing.includes(part)) continue;
    await edge.put(KEYS[part], { value: c.value, fetchedAt: (old.includes(part) ? ago(5 * 60) : c.fetchedAt).getTime() });
  }
  return edge;
}
const isolate = (edge: EdgeLike) => new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false, new MemoryStore());

beforeEach(() => {
  meteoFrance({ applicationId: "test" });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/token")) return Response.json({ access_token: "t", expires_in: 3600 });
    if (u.includes("DPPaquetObs")) return new Response(fixture("meteofrance_6min.csv"));
    if (u.includes("DPVigilance")) return new Response(fixture("vigilance_om.zip"));
    if (u.includes("aviationweather")) return new Response(fixture("metar.json"));
    const pub = coastwatch(u, init);
    if (pub) return pub;
    if (u.includes("erdMH1sstd1day")) return new Response(fixture("modis.csv"));
    if (u.includes("open-meteo.com/data")) return new Response(fixture("openmeteo_meta.json"));
    if (u.includes("open-meteo")) return new Response(fixture("openmeteo_cilaos.json"));
    if (u.includes("GetCapabilities")) return new Response("<x></x>");
    return new Response("", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  meteoFrance({});
});

describe("reading the copies", () => {
  it("keeps the recent ones, names the others with the tool to call, and reads nothing else", async () => {
    const { value } = await counted(PAGE_BUDGET, () => readCopies(isolate(new EdgeLike()), SAINT_PAUL, SAINT_PAUL, NOW));
    // Nothing at all: every part named, nothing refreshed without a way to finish after the answer.
    expect(value.leftOut.map((x) => x.outil)).toEqual(expect.arrayContaining(["meteo_actuelle et prevision_meteo", "coupures_eau", "evenements", "actualites"]));
    expect(value.refreshed).toEqual([]);

    const { value: v2 } = await counted(PAGE_BUDGET, async () => readCopies(isolate(await edgeWith(["coupures"])), SAINT_PAUL, SAINT_PAUL, NOW));
    expect(v2.copies.coupures).toBeUndefined();
    expect(v2.copies.agenda).toBeTruthy();
    expect(v2.leftOut.find((x) => x.outil === "coupures_eau")).toEqual({ partie: "coupures d'eau", raison: "copie de 24/10 09:00, trop ancienne", outil: "coupures_eau", page: "https://rundata.re/coupures-eau/saint-paul" });
  });

  it("keeps the agenda's copy of the day before for today's events, under its 24 hours, and refreshes it after the answer", async () => {
    // 24/11/2026 at 03:32, a quiet data center: its copy of the agenda was of 15:19 the day before, and the day's events
    // were left out (« trop ancienne ») though the copy lists two weeks. Here: read at 15:19 the day before, 22 h 41 ago.
    const edge = await edgeWith();
    await edge.put("web:agenda", { value: COPIES.agenda.value, fetchedAt: Date.parse("2026-10-23T11:19:00Z") });
    const late: Promise<unknown>[] = [];
    const { value } = await counted(PAGE_BUDGET, () => readCopies(isolate(edge), SAINT_PAUL, SAINT_PAUL, NOW, (p) => void late.push(p)));
    expect(value.copies.agenda?.fetchedAt).toEqual(new Date("2026-10-23T11:19:00Z"));
    expect(value.leftOut.map((x) => x.outil)).not.toContain("evenements");
    expect(value.refreshed).toContain("web:agenda");
    // Past its 24 hours: left out, as before.
    await edge.put("web:agenda", { value: COPIES.agenda.value, fetchedAt: Date.parse("2026-10-23T09:59:00Z") });
    const { value: old } = await counted(PAGE_BUDGET, () => readCopies(isolate(edge), SAINT_PAUL, SAINT_PAUL, NOW));
    expect(old.leftOut.find((x) => x.outil === "evenements")).toMatchObject({ raison: "copie de 23/10 13:59, trop ancienne" });
  });

  it("brings the oldest missing copy up to date after the answer, only within the invocation's subrequests", async () => {
    // What each build takes, learnt as the site would (budget.ts keeps the most of it per isolate).
    await counted(PAGE_BUDGET, () => measured(KEYS.meteo, () => buildPlace(isolate(new EdgeLike()), SAINT_PAUL, NOW)));
    await counted(PAGE_BUDGET, () => measured(KEYS.air, () => buildAir(isolate(new EdgeLike()), NOW)).catch(() => undefined));
    const once = async (missing: string, budget = PAGE_BUDGET) => {
      const pending: Promise<unknown>[] = [];
      const edge = await edgeWith([], [missing]);
      const run = await counted(budget, async () => {
        const r = await readCopies(isolate(edge), SAINT_PAUL, SAINT_PAUL, NOW, (p) => pending.push(p));
        await Promise.all(pending);
        return r;
      });
      return { refreshed: run.value.refreshed, ...(await run.settled()) };
    };
    const air = await once("air");
    expect(air.refreshed).toEqual([KEYS.air]);
    expect(air.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(air.refused).toBe(0);
    // The dearest, the weather page's, fits too.
    const meteo = await once("meteo");
    expect(meteo.refreshed).toEqual([KEYS.meteo]);
    expect(meteo.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect(meteo.refused).toBe(0);
    // An invocation with less left: too costly to fit, left to the commune page, which brings it up to date on its own.
    const short = await once("meteo", 40);
    expect(short.refreshed).toEqual([]);
    expect(short.used).toBeLessThanOrEqual(40);
  });

  it("leaves out a recent copy built before its family's revision was raised, and brings it up to date first", async () => {
    await counted(PAGE_BUDGET, () => measured(KEYS.air, () => buildAir(isolate(new EdgeLike()), NOW)).catch(() => undefined));
    const edge = new EdgeLike();
    for (const [part, c] of Object.entries(COPIES)) {
      await edge.put(KEYS[part], { value: c.value, fetchedAt: c.fetchedAt.getTime(), version: part === "air" ? "rendu-0" : stampOf(KEYS[part], "2.0.0") });
    }
    const cache = new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false, new MemoryStore(), "2.0.0");
    const pending: Promise<unknown>[] = [];
    const run = await counted(PAGE_BUDGET, async () => {
      const r = await readCopies(cache, SAINT_PAUL, SAINT_PAUL, NOW, (p) => pending.push(p));
      await Promise.all(pending);
      return r;
    });
    expect(run.value.copies.air).toBeUndefined();
    expect(run.value.leftOut.find((x) => x.partie === "qualité de l'air")).toMatchObject({ raison: UPDATING, outil: "qualite_air" });
    expect(run.value.copies.coupures).toBeTruthy();
    expect(run.value.refreshed).toContain(KEYS.air);
  });

  it("after a deploy that raised several revisions, brings all their copies up to date at once, as far as the subrequests go", async () => {
    // The copies of the electricity and of the events built by the code before; what their builds took, with them.
    const view = async (costs: Record<string, number>, budget = PAGE_BUDGET) => {
      const edge = new EdgeLike();
      for (const [part, c] of Object.entries(COPIES)) {
        const cost = costs[part];
        await edge.put(KEYS[part], { value: c.value, fetchedAt: c.fetchedAt.getTime(), version: cost ? "rendu-0" : stampOf(KEYS[part], "2.0.0"), ...(cost ? { cost } : {}) });
      }
      const cache = new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false, new MemoryStore(), "2.0.0");
      const pending: Promise<unknown>[] = [];
      const run = await counted(budget, async () => {
        const r = await readCopies(cache, SAINT_PAUL, SAINT_PAUL, NOW, (p) => pending.push(p));
        await Promise.all(pending);
        return r;
      });
      return run.value.refreshed;
    };
    // Before any build of theirs in this isolate, what their copies say they took is what counts. The second past
    // what is left once the first is counted: it waits for the next view, which has room for it.
    const first = await view({ electricite: 60, agenda: 120 });
    expect(first).toContain(KEYS.electricite);
    expect(first).not.toContain(KEYS.agenda);
    expect(await view({ agenda: 120 })).toContain(KEYS.agenda);
    // Both within what is left (what their builds took here, since): in the same view, not one at this view and the
    // other at the next.
    const both = await view({ electricite: 30, agenda: 30 });
    expect(both).toContain(KEYS.electricite);
    expect(both).toContain(KEYS.agenda);
  });

  it("never shows an event of an agenda no longer read from a copy built before, and says the events are updating", async () => {
    // Saint-Benoît: an event of the Office de tourisme de l'Est, whose agenda is suspended (providers/agenda.ts, SUSPENDUS).
    const BENOIT = pageOf("saint-benoit")!;
    const unread = { ...event("Fête des goyaviers", "Saint-Benoît", "2026-10-24T10:00", "samedi 24/10 à 10:00"), lien: "https://www.reunionest.fr/fete-des-goyaviers", publie_par: "Office de tourisme de l'Est" };
    const agenda = { ...COPIES.agenda.value, evenements: [unread] };
    const summary = async (version: string) => {
      const edge = new EdgeLike();
      await edge.put(KEYS.agenda, { value: agenda, fetchedAt: ago(2).getTime(), version });
      const cache = new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false, new MemoryStore(), "2.0.0");
      const { copies, leftOut } = await counted(PAGE_BUDGET, () => readCopies(cache, BENOIT, BENOIT, NOW)).then((r) => r.value);
      return resume(BENOIT, copies, NOW, leftOut);
    };
    // Of this revision, the copy is served, but not the event of a site no longer read (tools/agenda.ts, repris).
    const current = await summary(stampOf(KEYS.agenda, "2.0.0")!);
    expect(current.evenements_du_jour).toBeDefined();
    expect(JSON.stringify(current)).not.toContain("Fête des goyaviers");
    expect(current.non_inclus ?? []).not.toContainEqual(expect.objectContaining({ partie: "événements du jour" }));
    const r = await summary("rendu-0");
    expect(JSON.stringify(r)).not.toContain("Fête des goyaviers");
    expect(JSON.stringify(r)).not.toContain("reunionest.fr/fete");
    expect(r.non_inclus).toContainEqual(expect.objectContaining({ partie: "événements du jour", raison: UPDATING, outil: "evenements" }));
    const page = aujourdhuiPage("https://rundata.re", BENOIT, r, null);
    expect(page).toContain("Se met à jour : rechargez la page dans quelques minutes.");
    expect(page).not.toContain("Fête des goyaviers");
  });

  it("answers through the tool within the budget, naming the commune of the place asked", async () => {
    const pending: Promise<unknown>[] = [];
    const run = await counted(PAGE_BUDGET, async () => {
      const r = await resumeDuJour(isolate(await edgeWith()), "Boucan Canot", NOW, (p) => pending.push(p));
      await Promise.all(pending);
      return r;
    });
    const r = body(run.value);
    expect(r.lieu.commune).toBe("Saint-Paul");
    expect(r.commune).toBe("Saint-Paul");
    expect(r.coupures_eau.avis).toHaveLength(1);
    // A beach without a weather page of its own: its own weather, as meteo_actuelle and prevision_meteo give it.
    expect(r.meteo).toMatchObject({ lieu: "Boucan-Canot", mesure: { station: "Pointe des Trois-Bassins" } });
    expect(r.meteo.avertissement).toBeUndefined();
    expect(r.resume).toMatch(/^Saint-Paul, samedi 24 octobre\u00a0; météo de Boucan-Canot\u00a0; 26,9 °C mesurés le 22\/10 à 09:18 \(station Pointe des Trois-Bassins\)/);
    expect((await run.settled()).used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect((await run.settled()).refused).toBe(0);
  });

  it("gives the UV index measured at Moufia from the place's copy, with its scope, for the day the copy was built", async () => {
    const edge = await edgeWith();
    const uv = { nature: "mesure", station: "Moufia (Saint-Denis)", resume: "Indice UV MESURÉ au Moufia (Saint-Denis), à 2 km : 1 (faible) à 13:50.", portee: "Mesure en un seul point" };
    const v = COPIES.meteo.value as { prevision?: object };
    await edge.put("web:lieu:maido", { value: { ...v, prevision: { ...v.prevision, indice_uv_mesure: uv } }, fetchedAt: ago(2).getTime() });
    const r = body(await resumeDuJour(isolate(edge), "Maïdo", NOW, () => {}));
    expect(r.meteo.indice_uv_mesure).toEqual(uv);
  });

  it("names the place measured when it has a weather page of its own: the Maïdo's weather, never Saint-Paul's", async () => {
    const edge = await edgeWith();
    await edge.put("web:lieu:maido", { value: COPIES.meteo.value, fetchedAt: ago(2).getTime() });
    const pending: Promise<unknown>[] = [];
    const r = body(await resumeDuJour(isolate(edge), "Maïdo", NOW, (p) => pending.push(p)));
    await Promise.allSettled(pending);
    expect(r.commune).toBe("Saint-Paul");
    expect(r.meteo.lieu).toBe("Maïdo");
    expect(r.resume).toMatch(/^Saint-Paul, samedi 24 octobre\u00a0; météo du Maïdo\u00a0;/);
    // Cited by « La journée d'une commune », its commune's, which shows what the answer says (23/11/2026), never the
    // commune's page.
    expect(r.page).toBe("https://rundata.re/aujourdhui/saint-paul");
    expect(lien("resume_du_jour", r)).toBe("https://rundata.re/aujourdhui/saint-paul?ref=mcp");
    const cited = body(cite("resume_du_jour", { content: [{ type: "text", text: JSON.stringify(r) }] }, { now: NOW, donnee: false }) as never);
    expect(cited.lien).toBe("https://rundata.re/aujourdhui/saint-paul?ref=mcp");
    expect(JSON.stringify(cited)).not.toContain("/communes/saint-paul");
  });

  describe("the weather of a place without a page of its own", () => {
    const ask = async (lieu: string, edge: EdgeLike, budget = PAGE_BUDGET) => {
      const pending: Promise<unknown>[] = [];
      const run = await counted(budget, async () => {
        const r = await resumeDuJour(isolate(edge), lieu, NOW, (p) => pending.push(p));
        await Promise.allSettled(pending);
        return r;
      });
      const total = await run.settled();
      return { r: body(run.value), used: total.used, refused: total.refused };
    };
    // Saint-Joseph's page as the site keeps it: its centre's weather, on the coast (the copies' figures).
    const withCentre = async () => {
      const edge = await edgeWith();
      await edge.put("web:lieu:saint-joseph", { value: COPIES.meteo.value, fetchedAt: ago(2).getTime() });
      return edge;
    };

    it("gives a lieu-dit of the Hauts its own station and forecast, not the coast's (Grand Coude, 06/11/2026)", async () => {
      // Live: « météo du centre de Saint-Joseph, à 9,3 km de Grand Coude ; 24,9 °C » where Grand-Coude read 16,4 °C.
      const edge = await withCentre();
      const { r, used, refused } = await ask("Grand Coude", edge);
      expect(r.meteo).toMatchObject({ lieu: "Grand Coude", mesure: { station: "Grand-Coude", altitude_m: 1085, distance_km: 0.8 } });
      expect(r.meteo.avertissement).toBeUndefined();
      // The forecast at the place (the fixtures' model), not the centre's copy (21 to 29 °C).
      expect(r.meteo.prevision.aujourd_hui).toMatchObject({ periode: "de 14\u00a0h à minuit", temperature_min: "12,7 °C", temperature_max: "20,7 °C" });
      expect(r.resume).toMatch(/^Saint-Joseph, samedi 24 octobre\u00a0; météo de Grand Coude\u00a0; 21,7 °C mesurés le 22\/10 à 09:18 \(station Grand-Coude\)\u00a0; prévision de 14\u00a0h à minuit\u00a0: 12,7 °C à 20,7 °C/);
      expect(r.resume).not.toMatch(/centre/);
      expect(used).toBeLessThanOrEqual(PAGE_BUDGET);
      expect(refused).toBe(0);
      // Kept under its own key: the next answer reads it, the centre's copy left as it is.
      expect(await edge.get("web:lieu:grand-coude-saint-joseph")).toBeTruthy();
    });

    it("gives the forecast of the commune's centre, said so, when the place's could not be computed", async () => {
      // So few subrequests left that the place's forecast is not computed (web/data.ts, FORECAST_MIN_LEFT).
      let fallback: { r: ReturnType<typeof body>; used: number } | undefined;
      for (let budget = 20; budget <= PAGE_BUDGET && !fallback; budget += 2) {
        const got = await ask("Grand Coude", await withCentre(), budget);
        if (got.r.meteo?.mesure?.station === "Grand-Coude" && got.r.meteo.avertissement) fallback = got;
      }
      expect(fallback).toBeDefined();
      const { r } = fallback!;
      expect(r.meteo.avertissement).toBe("Prévision du centre de Saint-Joseph, à 9,3\u00a0km de Grand Coude\u00a0: celle de Grand Coude n'a pas pu être calculée cette fois. La mesure est celle de la station la plus proche de Grand Coude.");
      // The connector's texts are not typoPage()'s: the no-break space before « : » is the text's own.
      expect(r.meteo.avertissement).toContain("Grand Coude\u00a0: ");
      expect(r.meteo.avertissement).not.toMatch(/ :/);
      expect(r.meteo.prevision.aujourd_hui).toMatchObject({ temperature_min: "21 °C", temperature_max: "29 °C" });
      expect(r.resume).toMatch(/\(station Grand-Coude\)\u00a0; prévision du centre de Saint-Joseph du jour\u00a0: 21 °C à 29 °C/);
    });

    it("leaves a commune and a place with its own page as they were", async () => {
      // A commune: its page's weather, nothing said of a place, no copy of another place built.
      const edge = await edgeWith();
      const { r } = await ask("Saint-Paul", edge);
      expect(r.meteo).not.toHaveProperty("lieu");
      expect(r.resume).toMatch(/^Saint-Paul, samedi 24 octobre\u00a0; 27,4 °C mesurés à 13:54 \(station Saint-Paul\)/);
      // The beach of L'Hermitage: its page sends to Saint-Gilles-les-Bains' (places.ts `PRINCIPAL`), whose weather and name
      // are given, never the centre's, never the address sent elsewhere.
      const plage = (await ask("plage de l'Ermitage", await edgeWith())).r;
      expect(plage.meteo).toMatchObject({ lieu: "Saint-Gilles-les-Bains", mesure: { station: "Pointe des Trois-Bassins" } });
      expect(plage.meteo).not.toHaveProperty("avertissement");
      // The note on the homonyms after the commune and the day, never before them (20/11/2026).
      expect(plage.resume).toMatch(/^Saint-Paul, samedi 24 octobre\. Plusieurs lieux s'appellent .* Météo de Saint-Gilles-les-Bains\u00a0; 26,9 °C/);
      expect(JSON.stringify(plage)).not.toContain("/meteo/l-hermitage");
    });
  });

  it("sets the note on the place asked after the day and the water not to drink, never before an alert", () => {
    expect(apresAlertes("Salazie, vendredi 20 novembre\u00a0; 1 avis d'eau à ne pas boire\u00a0; météo de Hell-Bourg.", "Note.", true))
      .toBe("Salazie, vendredi 20 novembre\u00a0; 1 avis d'eau à ne pas boire. Note. Météo de Hell-Bourg.");
    expect(apresAlertes("Salazie, vendredi 20 novembre\u00a0; météo de Hell-Bourg.", "Note.", false)).toBe("Salazie, vendredi 20 novembre. Note. Météo de Hell-Bourg.");
    expect(apresAlertes("Salazie, vendredi 20 novembre.", "Note.", false)).toBe("Salazie, vendredi 20 novembre. Note.");
  });

  it("says a place off the island is not in La Réunion, and first what a word taken for part of a name was taken for", async () => {
    const maurice = await resumeDuJour(isolate(await edgeWith()), "Maurice", NOW, () => undefined);
    expect(maurice.isError).toBe(true);
    expect(body(maurice).erreur).toBe("«\u00a0Maurice\u00a0» n'est pas à La Réunion\u00a0: ces données ne couvrent que La Réunion.");
    const pending: Promise<unknown>[] = [];
    const r = body(await resumeDuJour(isolate(await edgeWith()), "France", NOW, (p) => pending.push(p)));
    await Promise.all(pending);
    expect(r.resume).toMatch(/^Saint-Paul, samedi 24 octobre\. «\u00a0France\u00a0» compris comme Petite France \(localite, Saint-Paul\), dont le nom ne correspond qu'en partie\u00a0: le dire à l'utilisateur\. Météo de Petite France\u00a0; /);
    expect(r.commune).toBe("Saint-Paul");
  });

  it("brings a copy kept but older than FRESH_SECONDS up to date after the answer, as the tiles", async () => {
    // 31/10/2026: the electricity of 05:45 still in the summary at 06:12, its page at 06:05.
    const edge = await edgeWith();
    await edge.put(KEYS.electricite, { value: COPIES.electricite.value, fetchedAt: ago(27).getTime() });
    const pending: Promise<unknown>[] = [];
    const run = await counted(PAGE_BUDGET, async () => {
      const r = await readCopies(isolate(edge), SAINT_PAUL, SAINT_PAUL, NOW, (p) => pending.push(p));
      await Promise.allSettled(pending);
      return r;
    });
    // Served as kept, its time said, and brought up to date for the next answer.
    expect(run.value.copies.electricite).toBeTruthy();
    expect(run.value.refreshed).toEqual([KEYS.electricite]);
    expect((await run.settled()).used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect((await run.settled()).refused).toBe(0);
  });

  it("says it read its data when its newest part was read: the weather read again, not the calendar's copy", async () => {
    // 31/10/2026, Bras-Panon: « lue à 06:25, il y a 45 min » over a weather measured at 07:00, read again for the call.
    const edge = await edgeWith();
    await edge.put(KEYS.meteo, { value: COPIES.meteo.value, fetchedAt: ago(25).getTime() });
    await edge.put(KEYS.calendrier, { value: COPIES.calendrier.value, fetchedAt: ago(45).getTime() });
    const { lectures } = await withLectures(() => resumeDuJour(isolate(edge), "Saint-Paul", NOW, () => undefined));
    const f = fraicheur({}, lectures, NOW, { donnee: false });
    expect(f.lue_a).toBe("24/10 14:00");
    expect(f.age).toBe("à l'instant");
  });

  it("refuses a copy of the weather made before midnight at once, its refresh left to go on after the answer", async () => {
    // 16/11/2026 05:17, Saint-Louis: resume_du_jour waited 4 s for the refresh of a copy made the day before at 13:19,
    // 958 min old, which usable() then left out of the summary all the same; the call took 4,207 ms.
    const edge = await edgeWith();
    await edge.put(KEYS.meteo, { value: COPIES.meteo.value, fetchedAt: ago(958).getTime() });
    // The stations slow: the refresh does not finish while the call could wait for it.
    const served = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      String(url).includes("DPPaquetObs") ? new Promise<Response>((ok) => setTimeout(() => ok(served(url, init)), 8000)) : served(url, init));
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const pending: Promise<unknown>[] = [];
    const t = Date.now();
    const r = body(await resumeDuJour(isolate(edge), "Saint-Paul", NOW, (p) => pending.push(p)));
    const took = Date.now() - t;
    expect(took).toBeLessThan(1000);
    expect(r.meteo).toBeUndefined();
    expect(r.non_inclus.find((x: { outil: string }) => x.outil === "meteo_actuelle et prevision_meteo")).toBeDefined();
    expect(logs.mock.calls.flat().join("\n")).toContain("copie refusée pour son âge : web:lieu:saint-paul, âge 958 min, d'avant minuit");
    expect(pending.length).toBeGreaterThan(0);
    logs.mockRestore();
  });

  it("waits for the island's copy when its data center's weather is too old for the summary, rather than leave it out", async () => {
    // 21/11/2026 19:35, Saint-Pierre: the data center's web:lieu 5 h old, KV waited 300 ms, the weather left out
    // (« copie de 21/11 14:40, trop ancienne »); the same call a minute later had it.
    const edge = await edgeWith();
    await edge.put(KEYS.meteo, { value: COPIES.meteo.value, fetchedAt: ago(5 * 60).getTime() });
    /** KV, slower than ISLAND_PEEK_MS. */
    class SlowKv extends MemoryStore {
      async get(key: string, freshAfter?: number) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        return super.get(key, freshAfter);
      }
    }
    const kv = new SlowKv();
    await kv.put(`lecture:${KEYS.meteo}`, { value: COPIES.meteo.value, fetchedAt: ago(4).getTime() });
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = body(await resumeDuJour(new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false, kv), "Saint-Paul", NOW, () => undefined));
    expect(r.meteo?.mesure?.station).toBe("Saint-Paul");
    expect(r.non_inclus?.find((x: { outil: string }) => x.outil === "meteo_actuelle et prevision_meteo")).toBeUndefined();
    expect(logs.mock.calls.flat().join("\n")).toContain("copie de l'île lue en");
    // The island's copy waited within the call's own wait without a copy (ISLAND_ALONE_MS, bounded by RESUME_BUILD_WAIT_MS).
    expect(logs.mock.calls.flat().join("\n")).toContain(`servie, copie du centre de données trop vieille, attente ${RESUME_BUILD_WAIT_MS} ms`);
    logs.mockRestore();
  });

  /** The copy of the island's stations (/meteo), `min` old: Saint-Paul's station and Le Port's, measured 6 min before. */
  const islandStations = (min: number) => ({
    value: {
      stations: [],
      toutes: [
        { nom: "Le Port", id: "97407520", source: "meteofrance", lon: 55.29, lat: -20.94, altitude_m: 9, time: ago(6).toISOString(), stale: false, temperature: 29 },
        { nom: "Saint-Paul", id: "97415590", source: "meteofrance", lon: SAINT_PAUL.place.lon, lat: SAINT_PAUL.place.lat, altitude_m: 30, time: ago(6).toISOString(), stale: false, temperature: 27.4, humidite: 70, vent: 12, direction: 250, pluie_1h: 0 },
        { nom: "Station de quartier", source: "meteor-oi", lon: SAINT_PAUL.place.lon, lat: SAINT_PAUL.place.lat, altitude_m: 30, time: ago(3).toISOString(), stale: false, temperature: 31, amateur: true },
      ],
      mer: [],
      sources: SOURCE("Météo-France"),
      indisponibles: [],
    },
    fetchedAt: ago(min).getTime(),
  });

  /** The weather's copy of Saint-Paul from before midnight, its refresh slow: the weather left out without another copy. */
  const oldWeather = async (stationsMin?: number) => {
    const edge = await edgeWith();
    await edge.put(KEYS.meteo, { value: COPIES.meteo.value, fetchedAt: ago(958).getTime() });
    if (stationsMin != null) await edge.put(STATIONS_KEY, islandStations(stationsMin));
    const served = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      asked.push(String(url));
      return String(url).includes("DPPaquetObs") ? new Promise<Response>((ok) => setTimeout(() => ok(served(url, init)), 8000)) : served(url, init);
    });
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = body(await resumeDuJour(isolate(edge), "Saint-Paul", NOW, () => undefined));
    logs.mockRestore();
    return { r, asked };
  };

  it("gives the weather measured from the island's stations when the commune's copy is too old, only the forecast left out", async () => {
    // 24/11/2026 12:50, Saint-Philippe: « copie de 24/11 11:20, trop ancienne » in non_inclus, while meteo_actuelle gave
    // Le Baril measured at 12:42 at the same minute.
    const { r, asked } = await oldWeather(3);
    // The station meteo_actuelle would name first, with its time, never the amateur one nearer.
    expect(r.meteo.mesure).toMatchObject({ station: "Saint-Paul", heure_mesure: "24/10 13:54", mesures: { temperature: "27,4 °C", humidite: "70 %", vent_moyen: "12 km/h", pluie_1h: "0 mm en 1 h" } });
    expect(r.meteo.prevision).toBeUndefined();
    expect(r.resume).toContain("27,4 °C mesurés à 13:54 (station Saint-Paul");
    expect(r.non_inclus.find((x: { partie: string }) => x.partie === METEO_NOM)).toBeUndefined();
    expect(r.non_inclus.find((x: { partie: string }) => x.partie === PREVISION_NOM)).toMatchObject({ raison: "pas de copie récente", outil: "prevision_meteo", page: "https://rundata.re/meteo/saint-paul" });
    // Its network credited; no source read for it: the measure is there with every request refused.
    expect(r.sources.map((x: { source: string }) => x.source)).toContain("Météo-France");
    expect(asked.length).toBeGreaterThan(0);
    const edge = new EdgeLike();
    await edge.put(STATIONS_KEY, islandStations(3));
    vi.stubGlobal("fetch", () => Promise.reject(new Error("aucune requête attendue")));
    const own = await fromStations(isolate(edge), SAINT_PAUL.place, NOW);
    expect(own?.value.meteo?.stations[0]).toMatchObject({ station: "Saint-Paul", pertinence: "bonne", heure_mesure: "24/10 13:54" });
    expect(own?.value.meteo?.stations.some((x) => x.amateur || x.source === "meteor-oi")).toBe(false);
    expect(partiesLaissees({ content: [{ type: "text", text: JSON.stringify(r) }] })).toContain(PREVISION_NOM);
  });

  it("leaves the weather out when the island's stations are too old as well", async () => {
    for (const r of [(await oldWeather(45)).r, (await oldWeather()).r]) {
      expect(r.meteo).toBeUndefined();
      expect(r.non_inclus.find((x: { partie: string }) => x.partie === METEO_NOM)).toMatchObject({ outil: "meteo_actuelle et prevision_meteo" });
      expect(r.non_inclus.find((x: { partie: string }) => x.partie === PREVISION_NOM)).toBeUndefined();
      expect(partiesLaissees({ content: [{ type: "text", text: JSON.stringify(r) }] })).toContain(METEO_NOM);
    }
    expect(partiesLaissees({ content: [{ type: "text", text: "{}" }] })).toBeUndefined();
  });

  it("gives the weather as its page has it, waiting a moment for a copy older than FRESH_SECONDS", async () => {
    // 31/10/2026, Le Tampon: the tool said 21,1 °C measured at 05:48, the page 19,9 °C at 06:06, at the same minute.
    const answer = async (min: number) => {
      const edge = await edgeWith();
      await edge.put(KEYS.meteo, { value: COPIES.meteo.value, fetchedAt: ago(min).getTime() });
      const pending: Promise<unknown>[] = [];
      const run = await counted(PAGE_BUDGET, async () => {
        const r = await resumeDuJour(isolate(edge), "Saint-Paul", NOW, (p) => pending.push(p));
        await Promise.allSettled(pending);
        return r;
      });
      expect((await run.settled()).used).toBeLessThanOrEqual(PAGE_BUDGET);
      expect((await run.settled()).refused).toBe(0);
      return body(run.value).meteo.mesure.heure_mesure;
    };
    // Within FRESH_SECONDS, the copy as it is; 25 min old, the stations read again (their file in the fixtures).
    expect(await answer(2)).toBe("24/10 13:54");
    expect(await answer(25)).toBe("22/10 09:18");
  });

  describe("waits for slow stations no longer than /aujourdhui waits for an assistant", () => {
    // From 17 to 24/11/2026, the calls that built six copies or more answered in 4.2 s in the middle: the stations
    // waited WAIT_MS (4 s) for every weather copy more than FRESH_SECONDS old.
    const slowStations = () => {
      const served = globalThis.fetch;
      vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
        String(url).includes("DPPaquetObs") ? new Promise<Response>((ok) => setTimeout(() => ok(served(url, init)), 8000)) : served(url, init));
    };
    const timed = async (edge: EdgeLike) => {
      const pending: Promise<unknown>[] = [];
      const t = Date.now();
      const r = body(await resumeDuJour(isolate(edge), "Saint-Paul", NOW, (p) => pending.push(p)));
      return { r, took: Date.now() - t, pending };
    };

    it("gives a copy 25 minutes old as it is, its measure dated, past RESUME_REFRESH_WAIT_MS, its refresh behind", async () => {
      const edge = await edgeWith();
      await edge.put(KEYS.meteo, { value: COPIES.meteo.value, fetchedAt: ago(25).getTime() });
      slowStations();
      const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const { r, took, pending } = await timed(edge);
      expect(took).toBeGreaterThanOrEqual(RESUME_REFRESH_WAIT_MS - 50);
      expect(took).toBeLessThan(RESUME_REFRESH_WAIT_MS + 700);
      expect(r.meteo.mesure.heure_mesure).toBe("24/10 13:54");
      expect(logs.mock.calls.flat().join("\n")).toContain("copie servie au lecteur pendant son rafraîchissement : web:lieu:saint-paul, âge 25 min");
      expect(pending.length).toBeGreaterThan(0);
      logs.mockRestore();
    });

    it("leaves the weather out past RESUME_BUILD_WAIT_MS when there is no copy, said with its tool, its build behind", async () => {
      const edge = await edgeWith([], ["meteo"]);
      slowStations();
      const { r, took, pending } = await timed(edge);
      expect(took).toBeGreaterThanOrEqual(RESUME_BUILD_WAIT_MS - 50);
      expect(took).toBeLessThan(RESUME_BUILD_WAIT_MS + 700);
      expect(r.meteo).toBeUndefined();
      expect(r.non_inclus.find((x: { outil: string }) => x.outil === "meteo_actuelle et prevision_meteo")).toBeDefined();
      expect(pending.length).toBeGreaterThan(0);
    });

    it("are the waits of /aujourdhui for an assistant that answers someone now", () => {
      expect(RESUME_REFRESH_WAIT_MS).toBe(HOME_READER_WAIT_MS);
      expect(RESUME_BUILD_WAIT_MS).toBe(LIVE_READER_WAIT_MS);
    });
  });

  it("starts after one view's answer no more builds than AFTER_ANSWER_CAP lets, and the next views take the others", async () => {
    // The home page after the deploys of 06/11/2026: five tiles of another revision, each with what its page's build
    // took at most over three days (Loki), kept with its copy.
    const COSTS: Record<string, number> = { "web:sport": 40, "web:agenda": 32, "web:cyclones": 21, "web:bus": 20, "web:velos": 13 };
    const due = new Set(Object.keys(COSTS));
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    const view = async () => {
      const pending: Promise<unknown>[] = [];
      const stale = [...due].map((key) => ({ key, age: Infinity, outdated: true, cost: COSTS[key], build: async () => (due.delete(key), {}) }));
      const started = refresh(cache, stale, (p) => pending.push(p), 25);
      await Promise.all(pending);
      return started;
    };
    const views = [await view(), await view(), await view()];
    expect(views).toEqual([["web:sport", "web:bus"], ["web:agenda", "web:cyclones"], ["web:velos"]]);
    expect(due.size).toBe(0);
    for (const v of views) expect(v.reduce((n, k) => n + COSTS[k], 0)).toBeLessThanOrEqual(AFTER_ANSWER_CAP);
    // A build dearer than the cap still goes, first and alone: none waits for ever.
    const dear = { key: "web:trafic", age: Infinity, outdated: true, cost: 75, build: async () => ({}) };
    expect(refresh(cache, [dear, { ...dear, key: "web:volcan", cost: 5 }], () => {}, 25)).toEqual(["web:trafic"]);
    // What this isolate measured (here, nothing) does not hide what the build took where its copy was built. Nothing:
    // what another file's pages took here forgotten first.
    oublierCouts();
    await counted(PAGE_BUDGET, () => measured("web:trafic", async () => ({})));
    expect(costOf("web:trafic")).toBe(0);
    expect(refresh(cache, [{ ...dear, cost: 50 }, { ...dear, key: "web:volcan", cost: 11 }], () => {}, 25)).toEqual(["web:trafic"]);
  });

  it("starts its builds once the view's response is given, never before", async () => {
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    const asked = vi.spyOn(cache, "get");
    let built = 0;
    const stale = [{ key: "web:sport", age: Infinity, outdated: true, cost: 10, build: async () => (built++, {}) }];
    const pending: Promise<unknown>[] = [];
    const { value, settled } = await counted(PAGE_BUDGET, async () => {
      const started = refresh(cache, stale, (p) => pending.push(p), 25);
      await new Promise((r) => setTimeout(r, 20));
      return started;
    }, undefined, true);
    // Planned, but nothing of its copy read nor built before the answer.
    expect(value).toEqual(["web:sport"]);
    expect(asked).not.toHaveBeenCalled();
    expect(built).toBe(0);
    await settled();
    await Promise.all(pending);
    expect(asked).toHaveBeenCalledWith("web:sport", expect.any(Number), expect.any(Function));
    expect(built).toBe(1);
  });

  it("leaves out a build that just failed, uncounted, and tries those of another revision the longest ago first", async () => {
    // The sport's build fails at 12:00 (its source silent): the breaker writes it with its copy, peek says when.
    let clock = NOW.getTime();
    const cache = new Cache(new MemoryStore(), () => clock);
    await cache.get("web:sport", 300, async () => ({}));
    clock += 400_000;
    await cache.get("web:sport", 300, async () => { throw new UpstreamError("ffhb", "HTTP 503"); });
    const peeked = await cache.peek("web:sport");
    expect(peeked?.failedAt).toBe(clock);
    const builtAt = NOW.getTime() - 3600_000;
    const sport = { key: "web:sport", age: Infinity, outdated: true, cost: 40, builtAt, failedAt: peeked!.failedAt, build: async () => ({}) };
    const agenda = { key: "web:agenda", age: Infinity, outdated: true, cost: 32, builtAt, build: async () => ({}) };
    // A minute after: the cache would serve the sport's copy without building it, so the events go, alone in the cap.
    expect(refresh(cache, [sport, agenda], () => {}, 25, clock + 60_000)).toEqual(["web:agenda"]);
    // The breaker closed: the events, tried an hour before the sport, go first, and the sport waits within the cap.
    expect(refresh(cache, [sport, agenda], () => {}, 25, clock + 400_000)).toEqual(["web:agenda"]);
    // The sport tried the longest ago: its turn.
    expect(refresh(cache, [{ ...sport, failedAt: builtAt - 60_000 }, agenda], () => {}, 25, clock + 400_000)).toEqual(["web:sport"]);
  });

  it("says when the place is not found", async () => {
    const r = await resumeDuJour(new Cache(), "Xyzzyville du Nord", NOW);
    expect(body(r).erreur).toMatch(/introuvable/);
  });
});

describe("the vigilance of the day, in words people read", () => {
  const issued = (zones: Record<string, Record<number, { couleur: number; debut: string }[]>>) => copy({ emise: "2026-10-24T06:00:00Z", zones, suivi: [] });
  const at = (couleur: number) => [{ couleur, debut: "2026-10-24T00:00:00Z" }];
  const said = (slug: string, zones: Parameters<typeof issued>[0]) => resume(pageOf(slug)!, { vigilance: issued(zones) } as never, NOW);

  it("says the vigilance, its colour for the zone of Météo-France, and the commune only as in that zone", () => {
    expect(said("saint-paul", { "VIGI974-15": { 12: at(1), 1: at(1) } }).vigilance?.maintenant).toBe("Vigilance météo : pas de vigilance pour l'Ouest (Météo-France), la zone de Saint-Paul.");
    expect(said("cilaos", { "VIGI974-14": { 12: at(1), 1: at(1) } }).vigilance?.maintenant).toBe("Vigilance météo : pas de vigilance pour le Sud (Météo-France), la zone de Cilaos.");
    const r = said("saint-benoit", { "VIGI974-12": { 12: at(2), 1: at(1) } });
    expect(r.vigilance?.maintenant).toBe("Vigilance météo : jaune fortes pluies / orages pour l'Est (Météo-France), la zone de Saint-Benoît.");
    expect(r.vigilance?.au_dessus_du_vert).toBe(true);
    // The lead of the page and of resume_du_jour takes the same words.
    expect(r.resume).toContain("Vigilance météo : jaune fortes pluies / orages pour l'Est (Météo-France), la zone de Saint-Benoît ;");
  });

  it("says nothing issued in the same words, never a green Météo-France did not issue", () => {
    const r = said("saint-joseph", {});
    expect(r.vigilance?.maintenant).toBe("Vigilance météo : pas de vigilance émise pour le Sud-Est (Météo-France), la zone de Saint-Joseph.");
    expect(r.vigilance?.au_dessus_du_vert).toBe(false);
  });

  it("puts the vigilance above green, the cyclone alert and the closed schools in the avertissement, first and in /aujourdhui's order", () => {
    // The vigilance above green alone.
    const rain = said("saint-benoit", { "VIGI974-12": { 12: at(2), 1: at(1) } });
    expect(Object.keys(rain)[0]).toBe("avertissement");
    expect(rain.avertissement).toBe("Vigilance météo : jaune fortes pluies / orages pour l'Est (Météo-France), la zone de Saint-Benoît.");
    // The cyclone alert with a green vigilance: the alert and the schools it closes, never the green.
    const orange = said("saint-benoit", { VIGI974: { 10: at(3) }, "VIGI974-12": { 12: at(1) } });
    expect(Object.keys(orange)[0]).toBe("avertissement");
    expect(orange.avertissement).toBe("ALERTE CYCLONIQUE orange, « je me prépare » : danger dans les 24 heures. Crèches, écoles, collèges et lycées fermés (alerte orange cyclonique), selon le dispositif ORSEC Cyclones (arrêté 2026-182).");
    // All three: the vigilance, then the alert, then the schools.
    const red = said("saint-benoit", { VIGI974: { 10: at(4) }, "VIGI974-12": { 12: at(3) } });
    expect(red.avertissement).toBe(
      "Vigilance météo : orange fortes pluies / orages pour l'Est (Météo-France), la zone de Saint-Benoît. ALERTE CYCLONIQUE rouge, « je me confine » : danger imminent. Crèches, écoles, collèges et lycées fermés (alerte rouge cyclonique), selon le dispositif ORSEC Cyclones (arrêté 2026-182).",
    );
    // Green everywhere, no cyclone alert: no avertissement.
    expect(said("saint-benoit", { VIGI974: { 10: at(1) }, "VIGI974-12": { 12: at(1) } }).avertissement).toBeUndefined();
  });

  it("says the cyclone alert in the summary without its full stop before the « ; » (23/11/2026)", () => {
    const r = said("saint-benoit", { VIGI974: { 10: at(4) }, "VIGI974-12": { 12: at(3) } });
    expect(r.resume).toContain("la zone de Saint-Benoît, ALERTE CYCLONIQUE rouge, « je me confine » : danger imminent ; Crèches, écoles");
    expect(r.resume).not.toMatch(/\.\s*;/);
    // The field itself keeps its sentence, full stop included.
    expect(r.vigilance?.alerte_cyclonique).toBe("ALERTE CYCLONIQUE rouge, « je me confine » : danger imminent.");
  });
});

describe("the summary's calendar", () => {
  it("says tomorrow's holiday on its eve, and nothing rather than an empty block", () => {
    // Saturday 31/10/2026: no holiday today, All Saints' Day tomorrow, no school holidays.
    const cal = (prochains: { date: string; nom: string; dans_jours: number }[]) =>
      copy({ resume: "", sources: SOURCE("Éducation nationale"), jours_feries: { aujourd_hui: null, prochains, note: "" }, vacances_scolaires: { en_cours: null, a_venir: [], note: "" } });
    const eve = resume(SAINT_PAUL, { ...COPIES, calendrier: cal([{ date: "dimanche 1er novembre 2026", nom: "Toussaint", dans_jours: 1 }, { date: "mercredi 11 novembre 2026", nom: "Armistice 1918", dans_jours: 11 }]) } as never, NOW);
    expect(eve.calendrier).toEqual({ jour_ferie_demain: "Toussaint" });
    const plain = resume(SAINT_PAUL, { ...COPIES, calendrier: cal([{ date: "mercredi 11 novembre 2026", nom: "Armistice 1918", dans_jours: 11 }]) } as never, NOW);
    expect(plain.calendrier).toBeUndefined();
    expect(resume(SAINT_PAUL, COPIES as never, NOW).calendrier).toEqual({ vacances_scolaires: "Vacances de la Toussaint" });
  });
});

describe("the summary after the audit of 04/11/2026", () => {
  const SAINTE_ROSE = pageOf("sainte-rose")!;
  // Wednesday 11/11/2026, 10:00 at La Réunion: a holiday, a weekday the town hall's hours say it is open.
  const ARMISTICE = new Date("2026-11-11T06:00:00Z");
  const holiday = (aujourd_hui: string | null) =>
    ({ value: { ...COPIES.calendrier.value, jours_feries: { aujourd_hui, prochains: [], note: "" } }, fetchedAt: new Date(ARMISTICE.getTime() - 60_000), stale: false });

  it("never says the town hall open on a holiday, and says its hours ignore holidays", () => {
    const r = resume(SAINT_PAUL, { ...COPIES, calendrier: holiday("Armistice 1918") } as never, ARMISTICE);
    expect(r.mairie).toMatchObject({ ouverte: null, jour_ferie: "Aujourd'hui est férié (Armistice 1918) : la mairie est sans doute fermée, à vérifier auprès d'elle.", telephone: "0262 45 90 00" });
    expect(r.mairie!.horaires_aujourd_hui).toBeUndefined();
    expect(r.mairie!.avertissement).toMatch(/jours fériés et fermetures exceptionnelles non pris en compte/);
    expect(aujourdhuiPage("https://rundata.re", SAINT_PAUL, r, null)).toContain("Mairie : <b>sans doute fermée, jour férié</b>");
    // The same Wednesday without a holiday: open by its hours, the warning still said.
    const plain = resume(SAINT_PAUL, { ...COPIES, calendrier: holiday(null) } as never, ARMISTICE);
    expect(plain.mairie).toMatchObject({ ouverte: true, jour_ferie: undefined });
    expect(plain.mairie!.avertissement).toMatch(/jours fériés/);
  });

  it("computes the holiday when the calendar's copy of today lost its holidays", () => {
    const sansFeries = { value: { ...COPIES.calendrier.value, jours_feries: undefined }, fetchedAt: new Date(ARMISTICE.getTime() - 60_000), stale: false };
    const r = resume(SAINT_PAUL, { ...COPIES, calendrier: sansFeries } as never, ARMISTICE);
    expect(r.mairie).toMatchObject({ ouverte: null, jour_ferie: "Aujourd'hui est férié (11 novembre) : la mairie est sans doute fermée, à vérifier auprès d'elle." });
  });

  it("gives a beach the weather of the commune's centre said as such, with how far it is", () => {
    const r = resume(SAINT_PAUL, COPIES as never, NOW, [], { nom: "Boucan Canot", lon: 55.2265, lat: -21.0289 });
    expect(r.meteo).toMatchObject({ lieu: "centre de Saint-Paul" });
    expect(r.meteo!.avertissement).toMatch(/^Météo du centre de Saint-Paul, à \d+(,\d)? km de Boucan Canot : la station, sa distance et la prévision sont celles du centre\. Pour Boucan Canot même : meteo_actuelle et prevision_meteo\.$/);
    expect(r.resume).toMatch(/^Saint-Paul, samedi 24 octobre ; météo du centre de Saint-Paul, à \d+(,\d)? km de Boucan Canot ; 27,4 °C mesurés/);
    // The commune itself, or a place a few hundred metres from its centre: nothing to say.
    const centre = resume(SAINT_PAUL, COPIES as never, NOW, [], { nom: "Mairie", lon: SAINT_PAUL.place.lon + 0.001, lat: SAINT_PAUL.place.lat });
    expect(centre.meteo).not.toHaveProperty("avertissement");
    expect(resume(SAINT_PAUL, COPIES as never, NOW).resume).not.toMatch(/météo du centre/);
  });

  it("says a beach with its article when its weather is the centre's", () => {
    // The gazetteer's beach: « la plage de l'Ermitage-les-Bains », never « de Plage de l'Ermitage-les-Bains ».
    const plage = { nom: "Plage de l'Ermitage-les-Bains", lon: 55.22651, lat: -21.07427 };
    const r = resume(SAINT_PAUL, COPIES as never, NOW, [], plage);
    expect(r.meteo!.avertissement).toMatch(/^Météo du centre de Saint-Paul, à \d+(,\d)?\u00a0km de la plage de l'Ermitage-les-Bains : la station, sa distance et la prévision sont celles du centre\. Pour la plage de l'Ermitage-les-Bains même : meteo_actuelle et prevision_meteo\.$/);
    expect(r.resume).toMatch(/^Saint-Paul, samedi 24 octobre\u00a0; météo du centre de Saint-Paul, à \d+(,\d)?\u00a0km de la plage de l'Ermitage-les-Bains\u00a0; /);
    // Its own measure under the centre's forecast.
    const mesure = resume(SAINT_PAUL, COPIES as never, NOW, [], plage, "mesure");
    expect(mesure.meteo!.avertissement).toMatch(/^Prévision du centre de Saint-Paul, à \d+(,\d)?\u00a0km de la plage de l'Ermitage-les-Bains\u00a0: celle de la plage de l'Ermitage-les-Bains n'a pas pu être calculée cette fois\. La mesure est celle de la station la plus proche de la plage de l'Ermitage-les-Bains\.$/);
    for (const t of [r.resume, r.meteo!.avertissement, mesure.resume, mesure.meteo!.avertissement]) expect(t).not.toMatch(/(?:de|à|pour) Plage/i);
  });

  it("says no event found is from incomplete agendas, for every commune", () => {
    const none = { ...COPIES, agenda: copy({ ...COPIES.agenda.value, evenements: [] }) };
    const sp = resume(SAINT_PAUL, none as never, NOW);
    expect(sp.resume).not.toMatch(/0 événement/);
    expect(sp.evenements_du_jour!.aucun).toBe("Aucun événement trouvé aujourd'hui dans les agendas que lit rundata.re : ils sont incomplets, ce n'est pas la preuve qu'il ne se passe rien.");
    // Saint-Joseph, its news read as the commune's public information since 20/11/2026: as any other commune.
    const joseph = pageOf("saint-joseph")!;
    const r = resume(joseph, none as never, NOW);
    expect(r.resume).toContain("aucun événement trouvé aujourd'hui dans les agendas lus (incomplets)\u00a0;");
    expect(r.evenements_du_jour).not.toHaveProperty("non_repris");
    expect(resume(SAINT_PAUL, COPIES as never, NOW).evenements_du_jour!.aucun).toBeUndefined();
  });

  it("says the air index is Atmo Réunion's forecast, of which day, diffused when", () => {
    const air = copy({ ...COPIES.air.value, diffusion: "Prévision diffusée par Atmo Réunion la veille, le 23/10 à 11:44." });
    const r = resume(SAINT_PAUL, { ...COPIES, air } as never, NOW);
    expect(r.air).toEqual({ nature: "PRÉVISION du jour, calculée par Atmo Réunion : pas une mesure.", jour: "24/10", diffusion: "Prévision diffusée par Atmo Réunion la veille, le 23/10 à 11:44.", indice_atmo: 2, qualite: "moyen", polluants: ["PM10"] });
  });

  const volcan = (etat: object) => copy({ resume: "", etat, avertissements: [], sources: credits([volcanSrc.PREFECTURE, volcanSrc.OVPF, seismes.SOURCE, volcanSrc.PITONLIVE]) });
  const release = { niveau: "Vigilance", titre: "Piton de la Fournaise : passage en vigilance", lien: "https://www.reunion.gouv.fr/vigilance", jour: "2026-10-26" };

  it("says the volcano's ORSEC level in the communes of the volcano, from the official texts only", () => {
    const quiet = volcan({ eruption_en_cours: false, niveau_orsec: "Vigilance", communique_prefecture: release });
    const r = resume(SAINTE_ROSE, { volcan: quiet } as never, NOW);
    expect(r.resume).toContain("volcan : niveau Vigilance du plan ORSEC (préfecture) ;");
    expect(r.volcan).toEqual({ niveau_orsec: "Vigilance", niveau_d_apres: "préfecture de La Réunion", alerte: false, communique_prefecture: { titre: release.titre, lien: release.lien, jour: "2026-10-26" }, page: "https://rundata.re/volcan" });
    const named = r.sources.map((s) => s.source);
    expect(named).toEqual(expect.arrayContaining([volcanSrc.PREFECTURE.nom, volcanSrc.OVPF.nom]));
    expect(named).not.toContain(seismes.SOURCE.nom);
    expect(named).not.toContain(volcanSrc.PITONLIVE.nom);
    // Far from the volcano, nothing of it, even with the copy.
    const sp = resume(SAINT_PAUL, { volcan: quiet } as never, NOW);
    expect(sp.volcan).toBeUndefined();
    expect(sp.resume).not.toMatch(/volcan/);
  });

  it("says an eruption under way first, with who says it", () => {
    const fire = volcan({ eruption_en_cours: true, niveau_orsec: "Alerte 2-1", eruption_ovpf: { en_cours: true, date: "24/10 08:00 heure de La Réunion", lien: "https://bsky.app/x" }, communique_prefecture: { ...release, niveau: "Alerte 2-1" } });
    const r = resume(SAINTE_ROSE, { volcan: fire } as never, NOW);
    expect(r.resume).toContain("volcan : éruption en cours (OVPF), niveau Alerte 2-1 du plan ORSEC (préfecture) ;");
    expect(r.volcan).toMatchObject({ alerte: true, eruption_en_cours: "oui, d'après l'OVPF", ovpf: { date: "24/10 08:00 heure de La Réunion", lien: "https://bsky.app/x" } });
    // A level the prefecture's page did not give: said to be checked, never guessed.
    const unknown = resume(SAINTE_ROSE, { volcan: volcan({ eruption_en_cours: false, niveau_orsec: "à vérifier sur reunion.gouv.fr", niveau_inconnu: true }) } as never, NOW);
    expect(unknown.resume).toContain("volcan : niveau du plan ORSEC à vérifier sur reunion.gouv.fr ;");
    expect(unknown.volcan!.niveau_d_apres).toBeUndefined();
  });

  it("never brings the power cuts' copy up to date from a page: the scheduled event does; builds it only where there is none", async () => {
    // Cilaos's summary, every part but its power cuts held already: what is refreshed is the power cuts' copy or nothing.
    const CILAOS = pageOf("cilaos")!;
    const others = ["meteo", "commune", "air", "mer", "electricite", "actualites", "trafic", "coupures", "agenda", "calendrier", "dechets", "volcan"];
    const held = Object.fromEntries(others.map((k) => [k, null]));
    const view = async (entry?: CacheEntry) => {
      const edge = new EdgeLike();
      if (entry) await edge.put("web:courant", entry);
      const cache = new Cache(new TieredStore(new MemoryStore(), edge), () => NOW.getTime(), false, new MemoryStore(), "2.0.0");
      const pending: Promise<unknown>[] = [];
      const run = await counted(PAGE_BUDGET, async () => {
        const r = await readCopies(cache, CILAOS, CILAOS, NOW, (p) => pending.push(p), Promise.resolve(null), held);
        await Promise.allSettled(pending);
        return r;
      });
      return run.value.refreshed;
    };
    const courant = (min: number, version = stampOf("web:courant", "2.0.0")): CacheEntry => ({ value: { coupures: [], injoignables: [] }, fetchedAt: ago(min).getTime(), version });
    // An old copy, kept (5 hours) or too old to say (7 hours): nothing starts.
    expect(await view(courant(5 * 60))).not.toContain("web:courant");
    expect(await view(courant(7 * 60))).not.toContain("web:courant");
    // A copy built by another revision: nothing starts either.
    expect(await view(courant(10, "rendu-0"))).not.toContain("web:courant");
    // No copy at all: it is built.
    expect(await view()).toEqual(["web:courant"]);
  });

  it("reads the volcano's copy for the communes of the volcano only, and names it when it has none", async () => {
    expect(VOLCANO_COMMUNES).toEqual(["Sainte-Rose", "Saint-Philippe", "Le Tampon", "Saint-Joseph"]);
    const edge = new EdgeLike();
    await edge.put("web:volcan", { value: volcan({ eruption_en_cours: false, niveau_orsec: "Vigilance" }).value, fetchedAt: ago(10).getTime() });
    const rose = await readCopies(isolate(edge), SAINTE_ROSE, SAINTE_ROSE, NOW);
    expect(rose.copies.volcan).toBeTruthy();
    const paul = await readCopies(isolate(edge), SAINT_PAUL, SAINT_PAUL, NOW);
    expect(paul.copies.volcan).toBeUndefined();
    expect(paul.leftOut.map((x) => x.outil)).not.toContain("volcan_seismes");
    const none = await readCopies(isolate(new EdgeLike()), SAINTE_ROSE, SAINTE_ROSE, NOW);
    expect(none.leftOut).toContainEqual({ partie: "volcan", raison: "pas de copie récente", outil: "volcan_seismes", page: "https://rundata.re/volcan" });
  });
});

// 11/11/2026, the Armistice: the check of the sources read Saint-Paul's summary at 11.8 KB, past its 10.5 KB
// (src/bin/check-sources.ts), on a day of events; on 12/11 at 07:50, without any event, it was 9,015 bytes.
describe("the summary of a holiday full of events", () => {
  const CHECK_MAX = 10_500;
  const WITHOUT_EVENTS_LIVE = 9_015;
  // Ten events of the day at Saint-Paul, ~250 bytes each as on the site (« La Koupe Kartié », 246 bytes on 12/11).
  const ten = Array.from({ length: 10 }, (_, i) => ({
    titre: `Commémoration et après-midi festif au front de mer, quartier n°${i + 1}`,
    commune: "Saint-Paul",
    date: "2026-10-24T08:00",
    quand: "samedi 24/10 de 08:00 à 17:00",
    lieu: "Front de mer de Saint-Paul",
    prix: "gratuit",
    lien: `https://www.mairie-saintpaul.re/agenda/commemoration-apres-midi-festif-quartier-${i + 1}`,
  }));
  const holiday = { ...COPIES.calendrier.value, jours_feries: { aujourd_hui: "Armistice", prochains: [], note: "" } };
  async function answer(evenements: unknown[], calendrier: unknown) {
    const edge = await edgeWith(["agenda", "calendrier"]);
    await edge.put(KEYS.agenda, { value: { ...COPIES.agenda.value, evenements }, fetchedAt: ago(2).getTime() });
    await edge.put(KEYS.calendrier, { value: calendrier, fetchedAt: ago(2).getTime() });
    const r = await resumeDuJour(isolate(edge), "Saint-Paul", NOW, () => undefined);
    return { text: r.content[0].text, body: body(r) };
  }

  it("shows 5 events, the others counted and left to evenements, its sources those of the events shown", async () => {
    const { body: b } = await answer(ten, holiday);
    const ev = b.evenements_du_jour;
    expect(ev.liste).toHaveLength(5);
    expect(ev.liste.map((e: { titre: string }) => e.titre)).toEqual(ten.slice(0, 5).map((e) => e.titre));
    expect(ev).toMatchObject({ autres: 5, outil: "evenements", page: "https://rundata.re/evenements" });
    expect(b.mairie.jour_ferie).toBe("Aujourd'hui est férié (Armistice) : la mairie est sans doute fermée, à vérifier auprès d'elle.");
    expect(b.calendrier).toBeDefined();
    // Five or fewer: nothing to send elsewhere.
    const few = (await answer(ten.slice(0, 5), holiday)).body.evenements_du_jour;
    expect(few.liste).toHaveLength(5);
    expect(few).not.toHaveProperty("autres");
    expect(few).not.toHaveProperty("outil");
    // Credited: the agendas of the five shown, not those of the others (rule 3).
    const paul = AGENDAS.find((x) => x.id === "saint_paul")!;
    const port = AGENDAS.find((x) => x.id === "le_port")!;
    const evenements = ten.map((e, i) => ({ ...e, publie_par: (i < 5 ? paul : port).nom }));
    const agenda = copy({ ...COPIES.agenda.value, sources: credits([paul.source, port.source]), evenements });
    const named = resume(SAINT_PAUL, { ...COPIES, agenda } as never, NOW).sources.map((x) => x.source);
    expect(named).toContain(paul.source.nom);
    expect(named).not.toContain(port.source.nom);
  });

  it("shows an event cancelled or postponed among the 5, whatever its place in the agenda, and credits its agenda", async () => {
    const paul = AGENDAS.find((x) => x.id === "saint_paul")!;
    const port = AGENDAS.find((x) => x.id === "le_port")!;
    // The 8th cancelled, from another agenda than the first seven.
    const evenements = ten.map((e, i) => ({ ...e, publie_par: (i === 7 ? port : paul).nom, ...(i === 7 ? { statut: "ANNULÉ" } : {}) }));
    const agenda = copy({ ...COPIES.agenda.value, sources: credits([paul.source, port.source]), evenements });
    const r = resume(SAINT_PAUL, { ...COPIES, agenda } as never, NOW);
    const liste = r.evenements_du_jour!.liste;
    expect(liste).toHaveLength(5);
    expect(liste[0]).toMatchObject({ titre: ten[7].titre, statut: "ANNULÉ" });
    // The others in the agenda's order.
    expect(liste.slice(1).map((e) => e.titre)).toEqual(ten.slice(0, 4).map((e) => e.titre));
    expect(r.evenements_du_jour!.autres).toBe(5);
    expect(r.sources.map((x) => x.source)).toEqual(expect.arrayContaining([paul.source.nom, port.source.nom]));
  });

  it("stays under the check's size: the holiday and its events add less than the margin of a day without any", async () => {
    const bytes = (s: string) => new TextEncoder().encode(s).length;
    const plain = bytes((await answer([], COPIES.calendrier.value)).text);
    const full = bytes((await answer(ten, holiday)).text);
    // The margin of 12/11's answer, measured on the site.
    expect(full - plain).toBeLessThan(CHECK_MAX - WITHOUT_EVENTS_LIVE);
    expect(full).toBeLessThan(CHECK_MAX);
  });
});

describe("a medium linked to its home page (Freedom, as its terms ask)", () => {
  const HOME = "https://freedom.fr/";
  const NOTE = "Ce lien mène à l'accueil de Freedom, comme le prévoient ses conditions de reprise ; l'article y est sous ce titre";
  const copies = () => {
    const actualites = COPIES.actualites.value;
    const freedom = (i: (typeof actualites.infos)[number]) => ({ ...i, media: "Freedom", lien: HOME });
    // The commune's road news and its other news, each from Freedom; the market stays Imaz Press's.
    const infos = [freedom(actualites.infos[0]), actualites.infos[1], freedom({ ...actualites.infos[1], titre: "La médiathèque fête ses dix ans" })];
    return { ...COPIES, actualites: copy({ ...actualites, infos }) };
  };

  it("says beside each such link in resume_du_jour, in the actualites tool's words, and nothing beside the others", () => {
    const r = resume(SAINT_PAUL, copies() as never, NOW);
    expect(r.circulation.infos_routes!.map((i) => [i.media, i.lien_accueil])).toEqual([["Freedom", NOTE]]);
    expect(r.actualites!.map((i) => [i.titre, i.lien_accueil])).toEqual([["Le marché forain déplacé", undefined], ["La médiathèque fête ses dix ans", NOTE]]);
  });

  it("says it on /aujourdhui too, beside the link only", () => {
    const html = aujourdhuiPage("https://rundata.re", SAINT_PAUL, resume(SAINT_PAUL, copies() as never, NOW), null);
    const note = NOTE.replaceAll("'", "&#39;");
    const rows = html.split("<li>").filter((x) => x.includes(`href="${HOME}"`)).map((x) => x.slice(0, x.indexOf("</li>")));
    expect(rows.length).toBe(2);
    expect(rows.every((x) => x.includes(` · Freedom · ${note}</span>`))).toBe(true);
    const market = html.split("<li>").find((x) => x.includes("Le marché forain déplacé"))!;
    expect(market).not.toContain("accueil de Freedom");
  });
});

describe("the measure in the summary", () => {
  it("gives its day when it was taken another day, before midnight or by a station silent since", () => {
    // 13:54 on Saturday 24/10, read at 00:05 on Sunday 25/10 in La Réunion.
    const r = resume(SAINT_PAUL, COPIES as never, new Date("2026-10-24T20:05:00Z"));
    expect(r.resume).toContain("27,4 °C mesurés le 24/10 à 13:54 (station Saint-Paul)");
    expect(resume(SAINT_PAUL, COPIES as never, NOW).resume).toContain("27,4 °C mesurés à 13:54 (station Saint-Paul)");
  });
});
