/**
 * One page per commune, every category at once: its weather, the vigilance of its zone, its air, its sea, its next
 * buses, whether its town hall is open, its sunrise and sunset; then what holds for the whole island. The weather is
 * the copy of /meteo/<commune>, the town hall and the buses the commune's own copy, the rest the last copy of each
 * category page (web/site.ts), so a page costs a few reads.
 */
import { TEXTES } from "./communes-textes.js";
import { notePosition, porte, type Porte, SHEET as ALLER } from "./aller.js";
import { LIENS_SORTIR } from "./categories.js";
import type { Cached } from "../cache.js";
import { ageMinutes, localTime } from "../geo.js";
import { normalize } from "../places/resolve.js";
import * as cal from "../providers/calendrier.js";
import { ferieDuJour } from "../feries.js";
import * as mf from "../providers/vigilance.js";
import * as sante from "../sante/etablissements.js";
import * as ecoles from "../vie/ecoles.js";
import * as medecins from "../vie/medecins.js";
import * as bureauxVote from "../vie/bureaux-vote.js";
import * as elections from "../vie/elections.js";
import * as accidents from "../routes/accidents.js";
import * as creches from "../vie/creches.js";
import { epciDit, offreDite, SEUIL } from "../tools/creches.js";
import { boueeEau } from "../tools/mer.js";
import * as parcoursup from "../vie/parcoursup.js";
import * as decouvrir from "../vie/decouvrir.js";
import * as monuments from "../vie/monuments.js";
import * as enfants from "../vie/enfants.js";
import * as collecte from "../vie/collecte.js";
import * as dech from "../vie/decheteries.js";
import * as antennes from "../vie/antennes.js";
import * as internet from "../vie/internet.js";
import * as loyers from "../vie/loyers.js";
import * as elus from "../vie/elus.js";
import * as annexesSd from "../vie/mairies-annexes.js";
import { anchorOf } from "./decheteries.js";
import { hoursOn, openNow } from "../tools/annuaire.js";
import { a, ailleurs, communeDite, de, ecartsCourts, enGrand, fourchette, fr, nombre } from "../tools/format.js";
import { tidesNear } from "../tools/maree.js";
import { coastText, cyclone, cycloneLevel, cycloneOn, feminine, NONE_ISSUED, zoneLevels, zoneShort } from "../tools/vigilance.js";
import type { AgendaAnswer, AirAnswer, Alerte, CalendrierAnswer, CommuneData, DechetsAnswer, CoupuresAnswer, EauAnswer, ElectriciteAnswer, PlaceData, RandonneesAnswer, SeaData, SecheresseAnswer, VolcanAnswer } from "./data.js";
import { credit, joursDuJour } from "./data.js";
import { aCommune, deCommune, LINK } from "./aujourdhui.js";
import { waterLive } from "./coupures.js";
import { communeEvents, communeHikes } from "./liens.js";
import { alertList, bikeStock, busOutran, departureLi, STOP_PATH, electriciteCommune, HORAIRES_EN_ATTENTE, lienNom, listClock, stillToCome } from "./domains.js";
import { volcanLive } from "./volcan.js";
import { aq } from "./air.js";
import { calendrierCourt } from "./calendrier.js";
import { communePath as enfantsPath, enfantsLive } from "./enfants.js";
import { fenetre, islandMap, laterMap } from "./map.js";
import { brut, echappe, href as lienSur, html, type Html } from "./html.js";
import { communeNames, SURVOL_SCRIPT } from "./carte-communes.js";
import { ask, connector, credits, cycloneVg, dayMonth, deg, lesJours, empty, hm, icon, ISLAND, layout, type Live, lue, metres, nomDitAltitude, entreParentheses, officielLive, readAt, seaName, SITE, thin, vg, leJour, jourDit } from "./pages.js";
import { coastal, PAGES, type PlacePage } from "./places.js";
import { LINE as BAIGNADE_LINE } from "./baignade.js";
import { RSS_HINT, rssLink, rssPath, rssTitle } from "./rss.js";
import { INSEE } from "../places/insee.js";
import { ligneTuile } from "./antennes.js";
import { PATH as ECOLES, schoolLi } from "./ecoles-annuaire.js";
import * as sitesHs from "../providers/sites-hs.js";
import { type MarchesAnswer, ouvertsA, PATH as MARCHES } from "./marches-publics.js";
import { enTete } from "../tools/representativeness.js";
import { OLD_MINUTES } from "../tools/meteo.js";
import { casse } from "../tools/casse.js";
import { COMMUNE_LIRE, communeFaq } from "./commune-texte.js";
import { faqPage, texteStable } from "./texte-stable.js";
import { script } from "./scripts-declares.js";

/** What a commune's page is made of, each part null or missing when there is no copy yet. */
export interface CommuneLive {
  place: Cached<PlaceData> | null;
  commune?: Cached<CommuneData> | null;
  vigilance?: Cached<mf.Vigilance> | null;
  air?: Cached<AirAnswer> | null;
  mer?: Cached<SeaData> | null;
  volcan?: Cached<VolcanAnswer> | null;
  electricite?: Cached<ElectriciteAnswer> | null;
  calendrier?: Cached<CalendrierAnswer> | null;
  coupures?: Cached<CoupuresAnswer> | null;
  secheresse?: Cached<SecheresseAnswer> | null;
  eau?: Cached<EauAnswer> | null;
  randonnees?: Cached<RandonneesAnswer> | null;
  agenda?: Cached<AgendaAnswer> | null;
  /** The West's communes only (the TCO publishes its déchèteries). */
  dechets?: Cached<DechetsAnswer> | null;
  /** The mobile sites out of service, the Arcep's file of the day (providers/sites-hs.ts). */
  hs?: Cached<sitesHs.Copie> | null;
  /** The island's open procurement notices, the copy of /marches-publics (web/marches-publics.ts). */
  marches?: Cached<MarchesAnswer> | null;
}

export const COMMUNES = PAGES.filter((p) => p.commune);

const hub = (p: PlacePage) => `/communes/${p.slug}`;

interface Tile {
  icon: string;
  nom: string;
  /** The category page, or none (the town hall, the land). */
  href?: string;
  /** Words after the link's name for screen readers only (« à Saint-Paul »), when the link leads to the island's page. */
  sr?: string;
  live?: Live;
  /** HTML after the figure: a list of departures. */
  more?: string;
  question?: string;
  foot?: string;
  wide?: boolean;
  /** A tile with a list (the buses, the bikes): a whole row of the grid, its rows side by side where there is room. */
  full?: boolean;
}

/** The columns of the grid of tiles: 2 on a phone, 3 from 46rem, 4 from 66rem (style.ts `.tiles`). */
export const COLUMNS = [2, 3, 4] as const;

/**
 * Each tile's span at each of COLUMNS, the grid packed densely (`.tiles.fit`, `grid-auto-flow: dense`): a tile with a
 * list takes a whole row, a wide one two columns, the others one, each in the first place it fits. A gap that no later
 * tile fills is given to the tile on its left in its row: the grid has no hole, and no tile beside a list stretched to
 * its height with nothing in it.
 */
export function spans(tiles: Pick<Tile, "wide" | "full">[]): number[][] {
  const out = tiles.map(() => [] as number[]);
  for (const c of COLUMNS) {
    const span = tiles.map((t) => (t.full ? c : t.wide ? 2 : 1));
    const rows: (number | undefined)[][] = [];
    span.forEach((s, i) => {
      for (let r = 0; ; r++) {
        const row = (rows[r] ??= Array<number | undefined>(c).fill(undefined));
        const at = row.findIndex((_, x) => x + s <= c && row.slice(x, x + s).every((v) => v === undefined));
        if (at >= 0) {
          row.fill(i, at, at + s);
          break;
        }
      }
    });
    for (const row of rows)
      for (let x = 1; x < c; x++)
        if (row[x] === undefined && row[x - 1] !== undefined) {
          span[row[x - 1]!]++;
          row[x] = row[x - 1];
        }
    span.forEach((s, i) => out[i].push(s));
  }
  return out;
}

/** The tile's spans at each width (`spans`), those of more than one column only. */
const spanStyle = (s: number[]) => {
  const v = s.map((n, k) => (n > 1 ? `--s${COLUMNS[k]}:${n}` : "")).filter(Boolean);
  return v.length ? ` style="${v.join(";")}"` : "";
};

function tile(t: Tile, span: number[] = []): string {
  const head = t.href ? html`<h3><a href="${t.href}">${t.nom}${t.sr ? html`<span class="sr"> ${t.sr}</span>` : ""}</a></h3>` : html`<h3>${t.nom}</h3>`;
  const body = t.live?.vide
    ? html`<p class="td all">${brut(t.live.detail)}</p>`
    : t.live
    ? html`<p class="tv">${brut(enGrand(t.live.valeur))}</p>${t.live.tete ? html`<p class="td all tete">${brut(t.live.tete)}</p>` : ""}${t.live.tete && !t.live.detail ? "" : html`<p class="td${t.live.entier ? " all" : ""}"${t.live.title ? html` title="${t.live.title}"` : ""}>${brut(t.live.detail)}</p>`}`
    : t.question
      ? html`<p class="tq">« ${t.question} »</p>`
      // No copy at all: the read is under way (a copy with nothing to show says so, `vide`).
      : html`<p class="td all">Se met à jour : rechargez la page dans quelques secondes.</p>`;
  // A foot that is only the tile's own link again (« Les voir → », « Chercher ma rue → »): still there for a finger and the
  // mouse, out of the Tab order and unsaid, since the title's link leads there already (one stop a tile, not two).
  const same = t.href && t.foot?.match(/^<a href="([^"]+)">[^<]*<\/a>$/)?.[1] === t.href;
  const foot = same ? t.foot!.replace(/^<a /, '<a tabindex="-1" aria-hidden="true" ') : (t.foot ?? (t.href ? `<span class="go" aria-hidden="true">Voir →</span>` : ""));
  return html`<li class="tile${t.wide ? " wide" : ""}"${brut(spanStyle(span))}>${brut(icon(t.icon))}${head}${body}${brut(t.more ?? "")}${foot ? html`<p class="tf"><span></span>${brut(foot)}</p>` : ""}</li>`.texte;
}

function weather(p: PlacePage, data: Cached<PlaceData> | null, now: Date): Live | undefined {
  if (!data) return undefined;
  const s = enTete(data.value.meteo?.stations);
  if (!s) return empty(`Aucune température près ${de(p.nom)} dans la lecture ${readAt(data.fetchedAt, now).de}.`);
  // In the evening, tomorrow's forecast rather than what is left of today; from today's, whenever the copy was made.
  const evening = new Date(now.getTime() + 4 * 3600_000).getUTCHours() >= 17;
  const jours = joursDuJour(data!.value.prevision?.jours, data.fetchedAt, now);
  const f = (evening && jours[1]) || jours[0];
  return {
    valeur: echappe(thin(s.mesures.temperature!)),
    // What makes it speak less well for the commune, as the tools say it in full: « 249 m plus haut », « autre versant\u00a0: est ».
    detail: html`station ${s.station}${communeDite(s, p.nom) ? html` ${a(communeDite(s, p.nom)!)}` : ""}${entreParentheses(communeDite(s, p.nom) || s.station, [...(nomDitAltitude(s.station) ? [] : [metres(s.altitude_m)]), ...(s.distance_km != null ? [`à ${fr(s.distance_km)} km`] : []), ...ecartsCourts(s)])}, mesuré ${leJour(s.heure_mesure)}${
      f?.temperature_min && f.temperature_max ? html` · prévision ${f.jour.toLowerCase()}${f.periode ? html` ${f.periode}` : ""} : ${thin(fourchette(f.temperature_min, f.temperature_max))}` : ""}`.texte,
  };
}

/** Past it, a search engine cuts the title: the shorter form, for La Plaine-des-Palmistes. */
const TITLE_MAX = 60;

function vigilance(p: PlacePage, data: Cached<mf.Vigilance> | null | undefined, now: Date): Live | undefined {
  const v = data?.value;
  if (!v) return undefined;
  const cyc = v.zones[mf.ISLAND]?.[mf.CYCLONE] ?? [];
  if (cycloneOn(cyc, now)) {
    const c = Math.max(2, cycloneLevel(cyc, now));
    return officielLive(lue({ valeur: html`<span class="vg ${cycloneVg(c)}">Cyclone : ${mf.cycloneName(c)}</span>`.texte, detail: echappe(cyclone(v, now)) }, data!, now), mf.OFFICIEL_CYCLONE);
  }
  // The zone of Météo-France, as its own, the commune only said to be in it: never a colour given to a commune.
  const zone = mf.ZONE_OF_COMMUNE[p.nom];
  const name = zoneShort(zone);
  const { above, issued } = zoneLevels(v, zone, now);
  const colour = (c: number) => vg(c, feminine(mf.colour(c)));
  const said = above.length ? above.map((x, i) => html`${i ? ", " : ""}${brut(colour(x.couleur))} ${x.phenomene.toLowerCase()}`) : issued ? brut(vg(1, "pas de vigilance")) : NONE_ISSUED;
  const coast = coastal(p) ? coastText(v) : undefined;
  return officielLive(lue({
    // The zone named, under the tile's title « Vigilance », never said twice (UX review of 04/11/2026, 06/11):
    // « Zone Ouest : pas de vigilance » / « Saint-Paul est dans cette zone de Météo-France ». A green zone is said « pas de
    // vigilance », as on /vigilance and in the tool; « vigilance verte » only for the island's level (23/12/2026).
    valeur: html`Zone ${name} : ${said}`.texte,
    detail: html`${`${p.nom} est dans cette zone de Météo-France`}${coast ? html` · ${coast}` : ""}`.texte,
  }, data!, now), mf.OFFICIEL_VIGILANCE);
}

/** The time of a measure, « 06/11 14:18 » (`heure_mesure`, no year), as a date: the year of `now`, or the one before at New Year. */
export function measuredAt(dayTime: string, now: Date): Date | undefined {
  const m = /^(\d\d)\/(\d\d) (\d\d):(\d\d)$/.exec(dayTime);
  if (!m) return undefined;
  const y = new Date(now.getTime() + 4 * 3600_000).getUTCFullYear();
  const at = (year: number) => new Date(Date.UTC(year, +m[2] - 1, +m[1], +m[3] - 4, +m[4]));
  return at(y).getTime() > now.getTime() + 86_400_000 ? at(y - 1) : at(y);
}
/** The day the commune's air index is forecast for, « 06/11 »: the index's own (`echeance`), else the day of its reading. */
const airDay = (data: Cached<AirAnswer>) => (data.value.echeance ? dayMonth(data.value.echeance) : localTime(data.fetchedAt).split(" ")[0]);

const airOf = (p: PlacePage, data: Cached<AirAnswer> | null | undefined) => data?.value.communes?.find((x) => normalize(x.commune) === normalize(p.nom));

function air(p: PlacePage, data: Cached<AirAnswer> | null | undefined, now: Date): Live | undefined {
  if (!data) return undefined;
  const c = airOf(p, data);
  if (!c) return empty(`${p.nom} n'est pas dans l'indice ATMO lu ${readAt(data.fetchedAt, now).a}.`);
  // Always its day, never « aujourd'hui »: a copy of the page read the next day says which day it was for.
  return { valeur: aq(c.niveau), detail: html`indice ATMO prévu pour le ${airDay(data)}${c.polluants.length ? html` (${c.polluants.join(", ")})` : ""}, d'Atmo Réunion`.texte };
}

function sea(p: PlacePage, mer: Cached<SeaData> | null | undefined, place: Cached<PlaceData> | null, now: Date): Live | undefined {
  const mine = mer?.value.plages.filter((b) => b.commune === p.nom) ?? [];
  // The next tide, computed at the view (no request): a computation of rundata, never the SHOM's prediction.
  const t = tidesNear(p.place.lon, p.place.lat, now, mer?.value.maree ?? [], mer?.fetchedAt)?.next.liste[0];
  const tide = t ? html` · ${t.type} ${t.heure} (marée calculée, pas le SHOM)` : "";
  const beaches = mine.filter((b) => b.valeur != null);
  // The waves are a forecast: said after the measurement, and called so.
  const waves = mine.map((b) => b.houle?.hauteur_m).filter((h): h is number => h != null);
  const placeWaves = place?.value.mer?.etat_de_la_mer?.maintenant.hauteur;
  const swell = waves.length ? `${fr(Math.max(...waves))} m` : placeWaves;
  const prevue = swell ? html` · houle prévue\u00a0: ${thin(swell)}` : "";
  // The buoy first when one measured the water near the commune, as temperature_mer and resume_du_jour say it; the satellite after.
  const eau = boueeEau(mer?.value.bouees ?? [], p.place, now);
  const lo = Math.round(Math.min(...beaches.map((b) => b.valeur!)));
  const hi = Math.round(Math.max(...beaches.map((b) => b.valeur!)));
  // Beside the buoy, the satellite is said to the tenth like it, or a satellite rounded up would read warmer than a buoy that measured more.
  const lo1 = Math.round(Math.min(...beaches.map((b) => b.valeur!)) * 10) / 10;
  const hi1 = Math.round(Math.max(...beaches.map((b) => b.valeur!)) * 10) / 10;
  const sat = beaches.length ? (lo1 === hi1 ? thin(deg(lo1)) : `${fr(lo1)} à ${thin(deg(hi1))}`) : place?.value.mer?.mesure && thin(place.value.mer.mesure.temperature_eau);
  if (eau) {
    return {
      valeur: echappe(thin(eau.b.temperature_eau!)),
      // The buoy and the satellite above the cut of three lines (320 px with the text at 200 %), the forecast waves and the tide after.
      tete: html`bouée ${eau.b.bouee}, à ${eau.b.mesuree_a.split(" ").pop()}${sat ? html` · satellite\u00a0: ${sat}` : ""}`.texte,
      detail: html`${prevue}${tide}`.texte.replace(/^ · /, ""),
    };
  }
  if (beaches.length) {
    return {
      valeur: lo === hi ? thin(deg(lo)) : `${lo} à ${thin(deg(hi))}`,
      detail: html`au large ${beaches.length > 1 ? "des plages" : "de la plage"} ${beaches.map((b) => seaName(b.nom)).join(", ")}, par satellite ${lesJours(beaches.map((b) => b.jour!))}${prevue}${tide}`.texte,
    };
  }
  const m = place?.value.mer?.mesure;
  if (m) return { valeur: echappe(thin(m.temperature_eau)), detail: html`au large, par satellite le ${dayMonth(m.jour_mesure)}${prevue}${tide}`.texte };
  if (swell) return { valeur: echappe(thin(swell)), detail: html`houle prévue au large (prévision d'un modèle, pas une mesure)${tide}`.texte };
  const read = mer ?? place;
  return read ? empty(`Pas de mesure satellite au large ${de(p.nom)} dans la lecture ${readAt(read.fetchedAt, now).de}.`) : undefined;
}

/** The departures still to come: the copy is up to a few minutes old, its waits are counted again from now. */
function buses(p: PlacePage, data: Cached<CommuneData> | null | undefined, now: Date): { live?: Live; more?: string } {
  if (!data) return {};
  const b = data.value.bus;
  // Its departures not read (the source failed, or no stop was found): never « pas de départ », which would be wrong.
  if (!b) return { live: empty(`Horaires des bus absents de la lecture ${readAt(data.fetchedAt, now).de}.`) };
  const left = stillToCome(b.departs, data.fetchedAt, now).slice(0, 4);
  // The stop named links its page (wording validated on 22/11/2026), same words; a copy made before the pages were kept has none.
  const page = (b.gare ? b.arrets.find((s) => s.page) : b.arrets[0])?.page;
  const link = (words: Html) => (page ? html`<a href="${STOP_PATH}/${page}">${words}</a>` : words);
  const where = b.gare ? html`à ${link(html`la gare ${de(p.nom)}`)}` : html`près du centre, arrêt ${link(html`${b.arrets[0].nom}`)}`;
  // A copy past what it knows: not « pas de départ », its refresh is on its way (web/data.ts `snapshot`).
  if (!left.length && busOutran(b, now.getTime() - data.fetchedAt.getTime())) return { live: { valeur: "", detail: HORAIRES_EN_ATTENTE, vide: true } };
  // The networks whose published timetables have ended, as on /bus: without it, no departure reads as no bus.
  const fin = b.fin ? html`<p class="note">${b.fin}</p>` : "";
  if (!left.length) return { live: { valeur: "Pas de départ", detail: html`${where} dans les prochaines heures, d'après les horaires publiés`.texte }, ...(fin ? { more: fin.texte } : {}) };
  const first = left.find(({ x }) => !x.temps_reel) ?? left[0];
  return {
    live: { valeur: echappe(first.heure), detail: html`prochain départ ${where} : ligne ${first.x.ligne} vers ${casse(first.x.direction)} (${first.x.reseau})`.texte },
    // The hour, never « dans 1 min », which a copy of the page would keep; /bus and the stops count the wait.
    more: html`<ul class="rows departs cols">${left.map(({ x, heure }) => brut(departureLi(x, heure.startsWith("demain") ? listClock(heure) : `à ${listClock(heure)}`, listClock(heure))))}</ul>${fin}${
      b.alertes?.length ? html`<div class="note">Info trafic : ${brut(alertList(b.alertes))}</div>` : ""}`.texte,
  };
}

/**
 * Past this, the bikes counted in the commune's copy are not said as those of the moment. The copy is built again only
 * when the page is viewed: the first view after a quiet night finds the evening's, and the next one, seconds later, the
 * new copy (web/data.ts `snapshot`).
 */
export const BIKES_STALE_MS = 30 * 60_000;
/** The stations listed in the tile, those with bikes first; the others on /velos. */
const BIKES_SHOWN = 4;

/** « à 15:35 » the same day, « hier à 15:35 » the day before, « le 29/10 à 15:35 » before. */
const readOn = (at: Date, now: Date) => readAt(at, now).a;

/** A station on one line: its name and its bikes, « Y aller » beside them when its copy kept its position. */
function bikeLine(s: NonNullable<CommuneData["velos"]>[number], g: Porte): Html {
  const go = g.aller({ nom: s.nom, lat: s.lat ?? NaN, lon: s.lon ?? NaN });
  return html`<li><span>${s.nom} <small>${brut(bikeStock(s))}</small></span>${go ? html` <span class="ya">${brut(go)}</span>` : ""}</li>`;
}

/** The commune's Altervélo stations: how many bikes in all, and those with the most; only their number once the count is old. */
function bikes(data: Cached<CommuneData> | null | undefined, g: Porte, now: Date): { live?: Live; more?: string } | undefined {
  const list = data?.value.velos;
  if (!list?.length) return undefined;
  const stations = `${list.length} station${list.length > 1 ? "s" : ""}`;
  const at = readOn(data!.fetchedAt, now);
  if (now.getTime() - data!.fetchedAt.getTime() > BIKES_STALE_MS)
    // The instruction first, and never cut: a description may be, not what to do (wording validated on 31/10).
    return { live: { valeur: stations, detail: `Rechargez la page dans quelques secondes\u00a0: vélos libres comptés ${at}.`, entier: true } };
  const total = list.filter((s) => !s.etat || s.etat === "dépôt impossible en ce moment").reduce((n, s) => n + s.velos_electriques + (s.trottinettes ?? 0), 0);
  return {
    live: { valeur: `${total} vélo${total > 1 ? "s" : ""}`, detail: `électriques en libre-service dans ${stations} Altervélo, relevé ${at}` },
    more: html`<ul class="rows velos cols">${list.slice(0, BIKES_SHOWN).map((s) => bikeLine(s, g))}</ul>`.texte,
  };
}

/** Outside the TCO, the commune's sites from the ADEME's directory, their hours on their intercommunalité's site. */
function elsewhereLive(p: PlacePage): Live {
  const here = dech.ELSEWHERE.filter((s) => s.commune === p.nom);
  return { valeur: `${here.length} déchèterie${here.length > 1 ? "s" : ""}`, detail: dech.hoursOf(here[0]) };
}

/** The commune's déchèteries: how many take the green waste and the bulky items now, else that they are to be checked. */
function wasteLive(p: PlacePage, data: Cached<DechetsAnswer> | null | undefined, now: Date): Live | undefined {
  if (!data) return undefined;
  const here = dech.sitesNow(data.value.etats, now).filter((s) => s.commune === p.nom);
  const fresh = here.filter((s) => s.a_jour);
  const taking = (kind: string) => fresh.filter((s) => s.accepte.includes(kind)).length;
  // Its intercommunality not answering is not an old update (/decheteries says the same).
  const unknown = here.every((s) => dech.unread(s, data.value.absents));
  return {
    valeur: `${here.length} déchèterie${here.length > 1 ? "s" : ""}`,
    detail: fresh.length
      ? `d'après les agents : déchets verts acceptés dans ${taking("déchets verts")} sur ${fresh.length}, encombrants dans ${taking("encombrants")} sur ${fresh.length}${((h) => (h ? ` ; ${h}` : ""))(dech.horsCompte(here))}`
      : unknown ? "état des bennes non disponible pour le moment" : "état des bennes à vérifier sur place",
  };
}

/** The commune's pharmacies, from FINESS; the duty one only from 3237.fr or the 32 37. */
function pharmacies(p: PlacePage): Live {
  const n = sante.inCommune(p.nom, ["pharmacie"]).length;
  return {
    valeur: n ? `${n} pharmacie${n > 1 ? "s" : ""}` : "Pas de pharmacie",
    detail: `${n ? "dans la commune" : "recensée dans la commune"} ; de garde la nuit, le dimanche et les jours fériés : 3237.fr ou le 32 37 (payant)`,
  };
}

/** How many of the commune's remarkable places are named, with their text, before the others fold. */
export const DECOUVRIR_SHOWN = 4;

function lieuLi(l: decouvrir.Lieu): Html {
  const texte = decouvrir.resume(l.texte);
  return html`<li><span><b>${l.nom}</b>${l.monument ? " · monument historique" : ""}${texte ? html`<small>${texte}</small>` : ""}</span></li>`;
}

/**
 * The commune's remarkable places, from the SIT's list (vie/decouvrir.ts): how many of each category, then the first
 * ones with the first sentence of their text, the others folded. A list of the week, said so, never « en direct »; its
 * hours may be old, so the page gives none and says to ask the place.
 */
function discover(p: PlacePage): { live: Live; more: string } | undefined {
  const list = decouvrir.ofCommune(p.nom);
  if (!list.length) return undefined;
  const [shown, rest] = [list.slice(0, DECOUVRIR_SHOWN), list.slice(DECOUVRIR_SHOWN)];
  return {
    live: { valeur: `${list.length} lieu${list.length > 1 ? "x" : ""}`, detail: echappe(decouvrir.counts(list).map(([c, n]) => `${n} ${c.toLowerCase()}`).join(" · ")) },
    more: html`<ul class="rows lieux cols">${shown.map(lieuLi)}</ul>${
      rest.length ? html`<details class="plus"><summary>${rest.length === 1 ? "Un autre lieu" : `Les ${rest.length} autres lieux`}</summary><ul class="rows lieux cols">${rest.map(lieuLi)}</ul></details>` : ""}${
      html`<p class="note">Liste du SIT de La Réunion, mise à jour chaque semaine (version du ${dayMonth(decouvrir.LISTE_DU)}). Horaires et visites\u00a0: à demander au lieu.</p>`}`.texte,
  };
}

/**
 * The commune's historic monuments (vie/monuments.ts), bundled, folded whole like the schools: each name leads to its
 * notice on POP, the ministry's platform; Saint-Denis has more than 60. #patrimoine opens it (pages.ts), from the day's
 * page and the map's layer. A commune with none: nothing (moved from the day's page, review of the pages of 23/12/2026).
 */
function heritage(p: PlacePage): Html | "" {
  const list = monuments.ofCommune(p.nom);
  if (!list.length) return "";
  const item = (m: monuments.Monument) => {
    // A monument on two communes says the other one.
    const aussi = monuments.autres(m, p.nom);
    const note = [monuments.protege(m), m.adresse, aussi.length ? `aussi ${aussi.map(aCommune).join(", ")}` : ""].filter(Boolean).join(" · ");
    return html`<li><a href="${lienSur(monuments.notice(m))}" rel="noopener"${brut(fenetre(monuments.notice(m)))}>${m.nom}</a> <span class="note">${note}</span></li>`;
  };
  return html`<section id="patrimoine" aria-labelledby="h-patrimoine"><details class="card plus cplie"><summary><h2 id="h-patrimoine">Monuments historiques <span class="nw">${aCommune(p.nom)}</span>\u00a0<span class="note">·\u00a0${list.length}</span></h2></summary>
  <p>${list.length > 1 ? `${list.length} monuments classés ou inscrits` : "Un monument classé ou inscrit"}, d'après la base Mérimée du ministère de la Culture, liste du ${monuments.FICHIER_DU.split("-").reverse().join("/")}\u00a0: chaque nom mène à sa notice.</p>
  <ul class="plain">${list.map(item)}</ul>
  <p class="sources">Source\u00a0: ${brut(credits([credit(monuments.SOURCE)]))}.</p>
</details></section>
`;
}

/** The places to go with children (vie/enfants.ts): how many, and of which kinds. */
function children(p: PlacePage): Live | undefined {
  const list = enfants.inCommune(p.nom);
  return list.length ? enfantsLive(list) : undefined;
}

/**
 * The commune's schools, collèges and lycées (vie/ecoles.ts), a folded card by kind: the directory's services, never
 * which one an address depends on (the mairie and the Département decide it, said under the cards).
 */
function schools(p: PlacePage): Html | "" {
  const list = ecoles.inCommune(p.nom);
  if (!list.length) return "";
  const cards = ecoles.KINDS.map((k) => {
    const of = list.filter((e) => e.type === k.type);
    return of.length ? html`<li class="card" data-k><details><summary><h3>${k.court[0].toUpperCase() + k.court.slice(1)} <span class="note">${of.length}</span></h3></summary><ul class="rows eau">${of.map((e) => brut(schoolLi(e)))}</ul></details></li>` : "";
  });
  // Folded whole (review of the pages of 23/12/2026: half the page's words), its title the summary; #ecoles opens it (pages.ts).
  return html`<section id="ecoles" aria-labelledby="h-ecoles"><details class="card plus cplie"><summary><h2 id="h-ecoles">Écoles, collèges et lycées <span class="nw">${aCommune(p.nom)}</span>\u00a0<span class="note">·\u00a0${list.length}</span></h2></summary>
  <p>${`${ecoles.KINDS.map((k) => [k.type, list.filter((e) => e.type === k.type).length] as const).filter(([, n]) => n).map(([t, n]) => ecoles.counted(t, n)).join(", ")}, publics et privés, avec la cantine, l'internat ou l'ULIS quand l'établissement les déclare.`}</p>
  <ul class="zones top">${cards}</ul>
  <p class="note">${`Le secteur d'une adresse est fixé par la mairie pour l'école et par le Département pour le collège\u00a0: l'établissement le plus proche n'est pas forcément celui du secteur. Annuaire de l'Éducation nationale, lu le ${dayMonth(ecoles.BUILT)}.`}</p>
  <p><a href="${ECOLES}#college">Le collège de secteur de votre adresse, et les écoles de toute l'île →</a></p>
  <p class="sources">Source\u00a0: ${brut(credits([credit(ecoles.SOURCE)]))}.</p>
</details></section>
`;
}

/** « 2 en secteur 1 », « tous en secteur 1 », « aucun en secteur 1 »: under a speciality, its count beside it. */
function sector1({ total, secteur_1 }: medecins.Specialite): string {
  return secteur_1 === total ? (total > 1 ? "tous en secteur 1" : "en secteur 1") : secteur_1 ? `${secteur_1} en secteur 1` : "aucun en secteur 1";
}

/**
 * The commune's doctors in private practice (vie/medecins.ts), counted only: the general practitioners by sector, the
 * specialists by speciality. Never a name nor an address (the user's decision of 01/11/2026): those are on the Assurance
 * Maladie's directory, linked here, its general practitioners by postcode.
 */
function doctors(p: PlacePage): Html | "" {
  const c = medecins.ofCommune(p.nom);
  if (!c) return "";
  const g = c.generalistes;
  const specialities = Object.entries(c.specialistes)
    .map(([s, k]) => [medecins.plural(s), k] as const)
    .sort(([x], [y]) => x.localeCompare(y, "fr"));
  const others = specialities.reduce((n, [, k]) => n + k.total, 0);
  const n = (k: number, one: string, many = `${one}s`) => `${k}\u00a0${k > 1 ? many : one}`;
  // Sectors 1 and 2 and the OPTAM always, even at 0; the rare others when there are some.
  const bySector = [
    ["en secteur 1", g.secteur_1, true],
    ["en secteur 2", g.secteur_2, true],
    ["en dépassement permanent", g.depassement_permanent, false],
    ["non conventionnés", g.non_conventionnes, false],
    ["adhérents à l'OPTAM", g.optam, true],
  ] as const;
  const gpCard = g.total
    ? html`<li class="card" data-k><h3>Généralistes <span class="note">${g.total}</span></h3><ul class="rows eau">${bySector.filter(([, k, always]) => k || always).map(([what, k]) => html`<li><span>${what[0].toUpperCase() + what.slice(1)}</span> <span>${k}</span></li>`)}</ul></li>`
    : "";
  const specCard = others
    ? html`<li class="card" data-k><details><summary><h3>Spécialistes <span class="note">${others}</span></h3></summary><ul class="rows eau">${specialities.map(([s, k]) => html`<li><span>${s} <small>${sector1(k)}</small></span> <span>${k.total}</span></li>`)}</ul></details></li>`
    : "";
  const lead = [g.total && n(g.total, "généraliste"), others && n(others, "spécialiste")].filter(Boolean).join(" et ");
  return html`<section id="medecins" aria-labelledby="h-medecins">
  <div class="sec-h"><h2 id="h-medecins">Médecins ${aCommune(p.nom)}</h2>
  <p>${`Les médecins libéraux\u00a0: ${lead}, d'après l'annuaire santé de l'Assurance Maladie.`} Leurs noms, adresses et horaires sont sur <a href="${medecins.AMELI}" rel="noopener">l'annuaire santé Ameli</a>${g.total && c.codes_postaux.length ? html`\u00a0; les généralistes du ${c.codes_postaux.map((cp, i) => html`${i ? ", " : ""}<a href="${medecins.ameliGps(cp)}" rel="noopener">${cp}</a>`)}` : ""}.</p></div>
  <ul class="zones top">${gpCard}${specCard}</ul>
  <p class="note">${`${medecins.SECTORS} Un médecin qui a plusieurs cabinets dans la commune compte une fois\u00a0; Ameli montre chaque cabinet. L'annuaire ne dit pas si un médecin prend de nouveaux patients\u00a0: le demander au cabinet. Annuaire santé de l'Assurance Maladie, fichier du ${dayMonth(medecins.COMPTES.mis_a_jour)}.`}</p>
  <p class="sources">Source\u00a0: ${brut(credits([credit(medecins.SOURCE)]))}.</p>
</section>
`;
}

const TOURS = elections.TOURS;

/** A block's figures, in the ministry's words and order; the abstention also as a share of the inscrits. */
function figures(b: elections.Bloc): Html {
  const nuls = b.blancs === null ? `blancs et nuls\u00a0: ${nombre(b.nuls)}` : `blancs\u00a0: ${nombre(b.blancs)} · nuls\u00a0: ${nombre(b.nuls)}`;
  return html`<p class="note">${`Inscrits\u00a0: ${nombre(b.inscrits)} · votants\u00a0: ${nombre(b.votants)} · abstentions\u00a0: ${nombre(b.abstentions)}, soit ${elections.pourcent(b.abstentions, b.inscrits)} des inscrits · ${nuls} · exprimés\u00a0: ${nombre(b.exprimes)}`}</p>`;
}

/**
 * A block's ballot lines in the order of their panels, each with its voix and its share of the exprimés: no mark on any.
 * Four short columns, to fit a phone without scrolling; no panel column where the file has none.
 */
function ballot(b: elections.Bloc, type: elections.Type, nom: string): Html {
  const panneaux = b.lignes.some((l) => l.panneau !== null);
  const rows = b.lignes.map((l) => html`<tr>${panneaux ? html`<td>${String(l.panneau)}</td>` : ""}<td>${l.nom ?? `Liste conduite par ${l.tete}`}${l.nom && l.tete ? html`<small>${`Tête de liste\u00a0: ${l.tete}`}</small>` : ""}</td><td>${nombre(l.voix)}</td><td>${elections.pourcent(l.voix, b.exprimes)}</td></tr>`);
  return html`<div class="table-wrap"><table class="drought histo votes"><caption class="sr">${nom}</caption><thead><tr>${panneaux ? html`<th scope="col">N°</th>` : ""}<th scope="col">${elections.TYPES[type].ligne}</th><th scope="col">Voix</th><th scope="col">%</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** One scrutin, folded: round by round, each block's figures and ballot, a heading for each block of a split commune. */
function scrutin(s: elections.Scrutin): Html {
  const rounds = s.tours.map((blocs, t) => blocs.length
    ? html`<div class="kind">${s.tours.length > 1 ? html`<h5>${TOURS[t]}</h5>` : ""}${blocs.map((b, i) => html`${blocs.length > 1 ? html`<h6>${elections.partie(s.type, b, i, blocs.length)}</h6>` : ""}${figures(b)}${ballot(b, s.type, [s.nom, s.tours.length > 1 ? TOURS[t] : "", blocs.length > 1 ? elections.partie(s.type, b, i, blocs.length) : ""].filter(Boolean).join(", "))}`)}</div>`
    : "");
  return html`<details><summary><h4>${s.nom}</h4></summary>${rounds}</details>`;
}

/** The path of the commune's elections page. */
export const electionsPath = (p: PlacePage) => elections.chemin(p.slug);

/**
 * The commune's elections (vie/elections.ts), on their own page (/communes/<commune>/elections, words for the site,
 * 20/11/2026): a card a type, a folded block a scrutin, newest first, round by round, then its participation since the
 * file's first year. The ministry's figures and its order of the panels, whatever the result: no political nuance, no
 * colour, no bar, nothing in bold, no « élu » nor « en tête », no link to a candidate.
 */
function votes(p: PlacePage): Html | "" {
  const types = elections.parType(p.nom);
  if (!types.length) return "";
  // The cantonales' note in one sentence; in full on /a-propos#cantonales, the same for every commune.
  const cards = types.map(({ type, scrutins }) => html`<li class="card" data-k><h3>${elections.TYPES[type].nom}</h3>${scrutins.map(scrutin)}${type === "cant"
    ? html`<p class="note">${elections.CANTONALES} <a href="/a-propos#cantonales">${"Pourquoi elles ne se comparent pas aux départementales →"}</a></p>`
    : ""}</li>`);
  const series = elections.participation(p.nom);
  const serie = series.length
    ? html`<li class="card" data-k><h3>Participation</h3><details><summary><h4>${`Au 1er tour, depuis ${elections.DEBUT}`}</h4></summary><div class="table-wrap"><table class="drought votes"><caption class="sr">Participation</caption><thead><tr><th scope="col">Scrutin</th><th scope="col">Inscrits</th><th scope="col">Votants</th><th scope="col">%</th></tr></thead><tbody>${
      series.flatMap((x) => x.tours.map((t) => html`<tr><td>${`${x.nom} ${t.annee}`}</td><td>${nombre(t.inscrits)}</td><td>${nombre(t.votants)}</td><td>${elections.pourcent(t.votants, t.inscrits)}</td></tr>`))
    }</tbody></table></div><p class="note">${`La participation ${aCommune(p.nom)} au 1er tour de chaque scrutin depuis ${elections.DEBUT}, sauf les cantonales, où seule une partie des cantons votait\u00a0: les votants et leur % des inscrits. Les bureaux de vote changent de périmètre d'une élection à l'autre\u00a0: la série est donnée pour la commune entière.`}</p></details></li>`
    : "";
  const all = types.flatMap((x) => x.scrutins);
  return html`<section id="elections" aria-label="${`Les scrutins ${aCommune(p.nom)}`}">
  <ul class="zones top">${cards}${serie}</ul>
  <p class="note">${[elections.ORDRE, ...elections.notes(all)].join(" ")}</p>
  <p class="sources">Source\u00a0: ${brut(credits([{ ...credit(elections.SOURCE), source: elections.SOURCE.attribution }]))}, jeu mis à jour le ${elections.MIS_A_JOUR.split("-").reverse().join("/")}.</p>
</section>
`;
}

/**
 * On the commune's page, its own summary (wording validated on 20/11/2026): the participation in the 1st round of its latest
 * scrutin, against the island's, no candidate named; then the link to its elections page.
 */
function votesSummary(p: PlacePage): Html | "" {
  const d = elections.derniere(p.nom);
  if (!d) return "";
  return html`<section id="elections" aria-labelledby="h-elections">
  <div class="sec-h"><p class="eyebrow">Ministère de l'Intérieur</p><h2 id="h-elections">Élections ${aCommune(p.nom)}</h2></div>
  <p>${`${d.nom}, 1er tour\u00a0: ${elections.pourcent(d.votants, d.inscrits)} des inscrits ont voté ${aCommune(p.nom)}, ${elections.pourcent(d.ile.votants, d.ile.inscrits)} dans toute l'île.`}</p>
  <p><a href="${electionsPath(p)}">${`Les élections ${aCommune(p.nom)} depuis ${elections.debut(p.nom)}\u00a0: participation et résultats →`}</a></p>
  <p class="sources">Source\u00a0: ${brut(credits([{ ...credit(elections.SOURCE), source: elections.SOURCE.attribution }]))}, jeu mis à jour le ${elections.MIS_A_JOUR.split("-").reverse().join("/")}.</p>
</section>
`;
}

/** /communes/<commune>/elections: every scrutin of the commune in the file. Static: the file changes with a build. */
/**
 * The commune's polling stations, folded, under its results: the Insee's places, their address and their bureaux'
 * numbers, the date of the list, and where an elector learns their own bureau (never said here: vie/bureaux-vote.ts).
 */
function pollingStations(p: PlacePage): Html | "" {
  const lieux = bureauxVote.lieuxDe(p.nom);
  if (!lieux.length) return "";
  const li = (l: bureauxVote.Lieu) => html`<li><span>${l.lieu ? html`<b>${l.lieu}</b> · ` : ""}${bureauxVote.numeros(l.bureaux)} <small>${l.adresse}</small></span></li>`;
  return html`<section id="bureaux" aria-labelledby="h-bureaux">
  <div class="sec-h"><p class="eyebrow">Insee</p><h2 id="h-bureaux">${`Bureaux de vote ${aCommune(p.nom)}`}</h2></div>
  <details class="plus"><summary>${`${bureauxVote.nombreDe(lieux)} bureaux de vote dans ${lieux.length} lieux`}</summary><ul class="rows lieux cols">${lieux.map(li)}</ul></details>
  <p class="note">${bureauxVote.A_SAVOIR}</p>
  <p>${bureauxVote.SON_BUREAU} ${brut(lienNom(bureauxVote.ISE, "Interroger sa situation électorale", ' rel="noopener"'))}</p>
  <p class="sources">Source\u00a0: ${brut(credits([{ ...credit(bureauxVote.SOURCE), source: bureauxVote.SOURCE.attribution }]))}.</p>
</section>
`;
}

export function electionsPage(origin: string, p: PlacePage, alerte?: Alerte): string | undefined {
  const results = votes(p);
  if (!results) return undefined;
  const body = html`${results}${pollingStations(p)}`.texte;
  const depuis = elections.debut(p.nom);
  const ou = aCommune(p.nom);
  const path = electionsPath(p);
  // The suffix of the other pages (« · La Réunion (974) »), within the TITLE_MAX a search engine shows: « depuis 1999 » left
  // out where it does not fit (La Plaine-des-Palmistes). « Résultats et participation » are in the description.
  const title = [`Élections ${ou} depuis ${depuis} · La Réunion (974)`, `Élections ${ou} · La Réunion (974)`].find((t) => t.length <= TITLE_MAX) ?? `Élections ${ou} · 974`;
  const description = `Chaque scrutin ${ou} depuis ${depuis}, tel que le ministère de l'Intérieur le publie\u00a0: inscrits, votants, blancs et nuls, résultats.`;
  const jsonld = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [[SITE, "/"], ["Communes", "/communes"], [p.nom, hub(p)], ["Élections", path]]
        .map(([name, u], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${origin}${u}` })),
    },
    { "@context": "https://schema.org", "@type": "WebPage", name: title, description, inLanguage: "fr-FR", url: `${origin}${path}`, dateModified: elections.MIS_A_JOUR },
  ];
  const band = html`<div class="wrap"><nav class="crumbs" aria-label="Fil d'Ariane"><ol><li><a href="/">${SITE}</a></li><li><a href="/communes">Communes</a></li><li><a href="${hub(p)}">${p.nom}</a></li><li aria-current="page">Élections</li></ol></nav></div>
<div class="wrap intro">
  <div class="pitch">
    <p class="pill">Ministère de l'Intérieur</p>
    <h1>${`Élections ${ou}`}</h1>
    <p class="lead">${`Chaque scrutin ${ou}, tel que le ministère de l'Intérieur le publie\u00a0: inscrits, votants, blancs, nuls, exprimés, puis les voix de chaque candidat ou liste. Le jeu de données commence en ${elections.DEBUT}\u00a0: les scrutins plus anciens ne sont pas repris.`}</p>
  </div>
</div>`;
  return layout(origin, { title, description, path, jsonld, alerte }, band.texte, body);
}

/** The rents asked in the ads (vie/loyers.ts): a reference flat's per m², and a house's; one vintage a year. */
function rents(p: PlacePage): Live | undefined {
  const c = loyers.ofCommune(p.nom);
  const f = c?.appartement;
  if (!f) return undefined;
  // The validated words (26/10), the ANIL's mention word for word.
  return {
    valeur: echappe(loyers.m2(f.loyer_m2)),
    detail: html`appartement type de ${loyers.SURFACE.appartement}\u00a0m², non meublé, charges comprises, d'après les annonces du 3e trimestre ${loyers.MILLESIME}${
      c.maison ? html` · maison type ${loyers.m2(c.maison.loyer_m2)}` : ""} · ${loyers.SOURCE.attribution}${
      f.zone ? html` · estimé avec des communes voisines, faute d'annonces assez nombreuses` : ""}${loyers.fragile(f) ? html` · à prendre avec prudence, selon l'ANIL` : ""}`.texte,
    // Never cut to three lines: the ANIL's mention must be read wherever a rent is.
    entier: true,
  };
}

/**
 * The places for the children under 3 (vie/creches.ts): the commune's own figure from the CAF; below 10 000
 * inhabitants it has none, and its intercommunalité's is said as such, never as the commune's.
 */
function nursery(p: PlacePage): Live | undefined {
  const c = creches.ofCommune(p.nom);
  if (c) return { valeur: `${creches.taux(c.creche)} places`, detail: offreDite(c), entier: true };
  const e = creches.epciOf(p.nom);
  if (!e) return undefined;
  return { valeur: "Pas de chiffre pour la commune", detail: `${SEUIL} · pour ${epciDit(e)}`, entier: true };
}

/**
 * The formations after the bac in the commune, in Parcoursup (vie/parcoursup.ts): counts only, the list is on /ecoles.
 * Never a taux d'accès here: one formation's does not say anything of another's.
 */
function afterBac(p: PlacePage): Live | undefined {
  const c = parcoursup.ofCommune(p.nom);
  if (!c) return undefined;
  const s = (n: number) => (n > 1 ? "s" : "");
  if (!c.formations) return { valeur: `Aucune formation Parcoursup dans la commune en ${parcoursup.SESSION}`, detail: "d'après Parcoursup", entier: true };
  return {
    valeur: `${nombre(c.formations)} formation${s(c.formations)}`,
    detail: `dans Parcoursup · ${nombre(c.places)} place${s(c.places)} en ${parcoursup.SESSION}, dans ${nombre(c.etablissements)} établissement${s(c.etablissements)}`,
    entier: true,
  };
}

/**
 * The year's road accidents with casualties in the commune (routes/accidents.ts): the national file's counts, plainly,
 * never a rank nor a rate per inhabitant.
 */
function roadAccidents(p: PlacePage): Live | undefined {
  const b = accidents.ofCommune(p.nom);
  if (!b) return undefined;
  return {
    valeur: `${nombre(b.accidents)} accident${b.accidents > 1 ? "s" : ""} corporel${b.accidents > 1 ? "s" : ""}`,
    detail: `${accidents.bilan(b)} · d'après le fichier national des accidents (ONISR)`,
    entier: true,
  };
}

/** How the premises can be connected (vie/internet.ts): the fibre's share; one release a quarter, never live. */
function connexion(p: PlacePage): Live | undefined {
  const c = internet.ofCommune(p.nom);
  if (!c) return undefined;
  const next = internet.TECHNOS.filter((t) => t !== "fibre" && c[t]).sort((x, y) => c[y]! - c[x]!)[0];
  // The validated words (26/10): « éligible » with « ce qui ne veut pas dire raccordés », never « fibré » nor « couvert ».
  return {
    valeur: echappe(internet.pct(internet.part(c, "fibre"))),
    detail: html`des logements et locaux professionnels sont éligibles à la fibre au ${internet.dateLongue()}, ce qui ne veut pas dire raccordés${
      next === "4g_fixe" ? html` · 4G fixe au mieux pour ${internet.pct(internet.part(c, next))}` : ""} · Arcep, Ma connexion internet`.texte,
    // Never cut to three lines: « ce qui ne veut pas dire raccordés » must be read.
    entier: true,
  };
}

/**
 * The commune's antenna supports (vie/antennes.ts): by operator, with the 5G techniquement opérationnelle, and the radio
 * and TV ones; then, only when the Arcep's file of the day has some there, its mobile sites out of service.
 */
function antennas(p: PlacePage, hs?: Cached<sitesHs.Copie> | null): Live | undefined {
  const { supports, emetteurs } = antennes.ofCommune(p.nom);
  if (!supports.length) return undefined;
  // The ANFR never writes « en service » for the 5G: its most advanced state there is « techniquement opérationnel ».
  const g5 = supports.filter((s) => antennes.generations(s, "operationnel").has("5")).length;
  const ops = antennes.OPERATEURS.map((o) => [o, supports.filter((s) => s.ops[o]).length] as const).filter(([, n]) => n);
  // The validated words (29/10): the ANFR's « supports », declared, never « couverture ».
  return {
    valeur: `${nombre(supports.length)}`,
    // One support may carry several operators: « Orange sur 2 », never a sum.
    detail: html`supports d'antennes mobiles dans la commune, déclarés à l'ANFR au ${internet.dateLongue(antennes.MOBILE_DU)}, ${g5 ? `dont ${nombre(g5)} avec la 5G techniquement opérationnelle` : "aucun avec la 5G techniquement opérationnelle"} · ${
      ops.map(([o, n]) => `${o} sur ${nombre(n)}`).join(", ")}${
      emetteurs.length ? html` · ${nombre(emetteurs.length)} ${emetteurs.length > 1 ? "supports" : "support"} d'émetteurs de radio ou de télévision de plus de 5\u00a0W (FM, TNT, DAB+)` : ""} · ANFR${
      horsService(hs, p) ? html` · ${horsService(hs, p)!}` : ""}`.texte,
    entier: true,
  };
}

/** The commune's mobile sites out of service, by its INSEE code. */
const horsService = (hs: Cached<sitesHs.Copie> | null | undefined, p: PlacePage) => ligneTuile(hs ?? null, INSEE[p.nom]);

/**
 * The collection card's words: the calendar of the day's year once read for the commune, else that it is not found yet
 * (on 01/01/2027 the card said « d'après le calendrier 2026 » above no day of 2026).
 */
export function collecteDit(commune: string, now: Date): string {
  const e = collecte.epciIn(commune)!;
  const today = collecte.todayOf(now);
  const y = collecte.yearOf(today);
  return collecte.someIn(e, y, commune)
    ? `ordures ménagères, tri et déchets verts, d'après le calendrier ${y} ${e.du}`
    : collecte.enLecture(e, y)
      ? `ordures ménagères, tri et déchets verts : ${e.nom} a publié son calendrier ${y}, rundata.re le lit en ce moment`
      : `ordures ménagères, tri et déchets verts : rundata.re n'a pas encore trouvé le calendrier ${y} ${e.du}`;
}

/**
 * The town hall now. On a holiday, from the calendar's copy of today or computed without it, said probably closed: its
 * published hours are a week's (11/11/2026 would have shown it open).
 */
function townHall(data: Cached<CommuneData> | null | undefined, now: Date, calendrier?: Cached<CalendrierAnswer> | null): (Live & { etat?: string }) | undefined {
  const o = data?.value.mairie;
  if (!o) return undefined;
  const day = (d: Date) => new Date(d.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  const ferie = ferieDuJour(day(now), calendrier && day(calendrier.fetchedAt) === day(now) ? calendrier.value : undefined);
  if (ferie) return { valeur: "Sans doute fermée", etat: "sans doute fermée", detail: html`jour férié (${ferie}) · ${o.adresse}${o.telephone ? html` · ${o.telephone}` : ""}`.texte };
  const open = openNow(o, now);
  const today = hoursOn(o, now);
  // Its state with the hour it was worked out, and the day of its hours: a copy never says « ouverte » of another time.
  return {
    valeur: open === null ? "Horaires absents de l'annuaire" : `${open ? "Ouverte" : "Fermée"} à ${hm(now)}`,
    ...(open !== null && { etat: open ? "ouverte" : "fermée" }),
    detail: html`${open === null ? "" : today ? html`${jourDit(now)}, ${today} · ` : `fermée le ${jourDit(now)} · `}${o.adresse}${o.telephone ? html` · ${o.telephone}` : ""}`.texte,
  };
}

/**
 * The mayor, then the deputy mayors folded, under the town hall: the RNE's, their name and their office only, with the
 * day of the ministry's file (vie/elus.ts).
 */
function elusHtml(p: PlacePage): Html | "" {
  const e = elus.elusDe(p.nom);
  if (!e) return "";
  const li = (a: elus.Adjoint) => html`<li><span>${`${elus.fonctionDe(a)} : ${elus.nomDe(a)}`}</span></li>`;
  return html`<p>${`Maire : ${elus.nomDe(e.maire)}`}</p>${
    e.adjoints.length ? html`<details class="plus"><summary>Adjoints au maire <span class="note">${e.adjoints.length}</span></summary><ul class="rows">${e.adjoints.map(li)}</ul></details>` : ""}${
    html`<p class="note">${`${elus.SOURCE.attribution}, ${elus.DONNEES_DU}`}</p>`}`;
}

/** Saint-Denis's mairies annexes and centres municipaux, folded under its town hall: the Ville's list, without hours. */
function annexes(p: PlacePage): Html | "" {
  if (p.nom !== annexesSd.COMMUNE) return "";
  // « 97400 Saint-Denis » kept on one line.
  const where = (s: string) => brut(echappe(s).replace(/974\d\d .+$/, (t) => `<span class="nw">${t}</span>`));
  const li = (l: annexesSd.Lieu) => html`<li><span><b>${l.nom}</b> · ${l.nature.toLowerCase()} <small>${where(l.adresse)}</small></span></li>`;
  return html`<details class="plus"><summary>${annexesSd.TITRE} <span class="note">${annexesSd.LIEUX.length}</span></summary>${
    html`<ul class="rows lieux cols">${annexesSd.LIEUX.map(li)}</ul><p class="note">${annexesSd.LISTE}</p></details>`}`;
}

/**
 * The commune's point-justice, or the nearest one with how far: free advice on the law. Most publish no hours in the
 * annuaire, hence the phone, as the tool says (tools/justice.ts), on a line of its own with how far: the detail is cut
 * at three lines.
 */
function justice(data: Cached<CommuneData> | null | undefined, g: Porte, now: Date): { live?: Live; more?: string } | undefined {
  const j = data?.value.justice;
  if (!j) return undefined;
  const o = j.lieu;
  const open = openNow(o, now);
  const today = hoursOn(o, now);
  const n = j.dans_la_commune;
  const where = n > 1 ? "le plus proche du centre\u00a0: " : n ? "" : "le plus proche\u00a0: ";
  const hours = open === null ? "horaires non publiés" : today ? `${open ? "ouvert" : "fermé"} à ${hm(now)} · ${jourDit(now)}, ${today}` : `fermé le ${jourDit(now)}`;
  const tel = o.telephone ? html` · tél. <a href="tel:${o.telephone.replace(/\s/g, "")}">${o.telephone.replace(/ /g, "\u00a0")}</a>` : "";
  const go = g.aller({ nom: o.nom, lat: o.lat ?? NaN, lon: o.lon ?? NaN, adresse: o.adresse });
  return {
    live: { valeur: n ? `${n} dans la commune` : "Aucun dans la commune", detail: echappe(`${where}${o.nom}, ${o.adresse}`) },
    more: html`<p class="note">${`${j.km != null ? `à ${j.km} km à vol d'oiseau · ` : ""}${hours}`}${tel}</p>${go ? html`<p class="ya">${brut(go)}${brut(notePosition(o))}</p>` : ""}`.texte,
  };
}

function sunTimes(p: PlacePage, calendrier: Cached<CalendrierAnswer> | null | undefined, now: Date): Live {
  const day = new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  const s = cal.sun(day, p.place.lon, p.place.lat, cal.horizonDe(p.place));
  const t = (d: Date) => localTime(d).split(" ")[1];
  // The hours are the big figure: the detail is the island's calendar, short enough for three lines at 390 px, and the
  // sun's day only when there is no calendar to say. Whole (`entier`): at 320 px the same line takes four, and three cut
  // it (« …reprise le 1er février · Jour … », 30/12/2026).
  const c = calendrierCourt(calendrier ?? null, now);
  return { valeur: `${t(s.lever)}–${t(s.coucher)}`, detail: c ?? `lever et coucher du soleil le ${jourDit(now)}`, entier: true };
}

/** The commune's own text, when it has one (communes-textes.ts): two paragraphs, fixed, the lead of the band. */
/**
 * The commune's own text, after « en ce moment » (review of the pages of 23/12/2026: the first screen was an encyclopedia's): what
 * the commune is, then what the page gathers, folded.
 */
const texteDe = (p: PlacePage) => {
  const t = TEXTES[p.slug];
  return t ? html`<section class="en-bref" aria-labelledby="h-commune">
  <div class="sec-h"><h2 id="h-commune">${p.nom} en bref</h2></div>
  <p class="lead">${t[0]}</p>
  <details class="plus"><summary>Ce que rassemble cette page</summary><p class="lead">${t[1]}</p></details>
</section>
`.texte : "";
};

/**
 * The commune's open procurement notices, from the copy of /marches-publics, with the link that opens that page on the
 * commune (wording validated on 22/11/2026): « 4 avis ouverts aux réponses à Saint-Paul, d'après le BOAMP lu à 14:05 ». Without a
 * notice of the commune, or without a list read, no tile.
 */
function marchesTile(p: PlacePage, c: Cached<MarchesAnswer> | null | undefined, now: Date): { href: string; live: Live } | undefined {
  const d = c?.value;
  if (!c || !d || d.prochaine) return undefined;
  const n = ouvertsA(d.avis, p.slug);
  if (!n) return undefined;
  return {
    href: `${MARCHES}?commune=${p.slug}`,
    live: { valeur: `${n}\u00a0avis`, detail: html`${n > 1 ? "ouverts" : "ouvert"} aux réponses ${aCommune(p.nom)}, d'après le BOAMP lu ${readAt(d.lu ? new Date(d.lu) : c.fetchedAt, now).a}`.texte },
  };
}

export function communePage(origin: string, p: PlacePage, l: CommuneLive, now = new Date(), alerte?: Alerte): string {
  const g = porte(alerte);
  const place = p.place;
  const url = `${origin}${hub(p)}`;
  const w = weather(p, l.place, now);
  const bus = buses(p, l.commune, now);
  const velos = bikes(l.commune, g, now);
  const mairie = townHall(l.commune, now, l.calendrier);
  const fiche = l.commune?.value.mairie?.fiche;
  // « Y aller » under the town hall's address, where the directory gives its position.
  const o = l.commune?.value.mairie;
  const toHall = o && mairie ? g.aller({ nom: o.nom, lat: o.lat ?? NaN, lon: o.lon ?? NaN, adresse: o.adresse }, "mairie") : "";
  const quartiers = annexes(p);
  const elu = elusHtml(p);
  const hikes = communeHikes(p, l.randonnees, now);
  const droit = justice(l.commune, g, now);
  const lieux = discover(p);
  const fichePj = l.commune?.value.justice?.lieu.fiche;
  const marches = marchesTile(p, l.marches, now);

  const tiles: Tile[] = [
    { icon: "thermo", nom: "Météo", href: `/meteo/${p.slug}`, sr: aCommune(p.nom), live: w },
    { icon: "alert", nom: "Vigilance", href: "/vigilance", live: vigilance(p, l.vigilance, now) },
    // The measure, the vigilance and the water first, as on /aujourdhui (review of the pages of 23/12/2026: « l'essentiel d'abord »).
    { icon: "drop", nom: "Eau", href: `/coupures-eau/${p.slug}`, live: waterLive(p, { coupures: l.coupures ?? null, secheresse: l.secheresse, eau: l.eau }, now) },
    { icon: "air", nom: "Air", href: "/air", live: air(p, l.air, now) },
    ...(coastal(p) ? [{ icon: "wave", nom: "Mer", href: "/mer", live: sea(p, l.mer, l.place, now) }] : []),
    { icon: "bus", nom: "Bus", href: "/bus", ...bus, full: !!bus.more },
    ...(velos ? [{ icon: "bike", nom: "Vélos", href: "/velos", ...velos, full: !!velos.more }] : []),
    {
      icon: "building",
      nom: "Mairie",
      live: mairie,
      ...(toHall || quartiers || elu ? { more: html`${toHall ? html`<p class="ya">${brut(toHall)}${brut(notePosition(o!))}</p>` : ""}${elu}${quartiers}`.texte } : {}),
      ...(quartiers ? { full: true } : {}),
      question: `La mairie ${de(p.nom)} est ouverte ?`,
      foot: fiche ? `${lienNom(fiche, "Fiche service-public.fr", ' rel="noopener"')}` : `<a href="/mcp">Demandez à votre IA →</a>`,
    },
    ...(marches ? [{ icon: "building", nom: "Marchés publics", href: marches.href, sr: aCommune(p.nom), live: marches.live, foot: `<a href="${marches.href}">Les voir →</a>` }] : []),
    // The commune's waste collection, street by street, where an intercommunality's calendars are read (TCO, CIREST, CINOR, CASUD, CIVIS) (vie/collecte.ts): before the
    // recycling centres, as it serves every week (wording validated on 24/11/2026). The page was two clicks away, by /collecte.
    ...(collecte.COMMUNES.includes(p.nom)
      ? [{
        icon: "calendar", nom: "Collecte des déchets", href: `/collecte/${collecte.communeSlug(p.nom)}`, sr: aCommune(p.nom),
        // Its detail whole (entier): cut after three lines on a phone, it lost the calendar's year and whose it is.
        live: { valeur: "Jour par rue", detail: echappe(collecteDit(p.nom, now)), entier: true },
        foot: `<a href="/collecte/${collecte.communeSlug(p.nom)}">Chercher ma rue →</a>`,
      }]
      : []),
    ...(dech.LIVE_COMMUNES.includes(p.nom) ? [{ icon: "pin", nom: "Déchèteries", href: `/decheteries#${anchorOf(p.nom)}`, sr: aCommune(p.nom), live: wasteLive(p, l.dechets, now) }] : []),
    ...(dech.ELSEWHERE_COMMUNES.includes(p.nom) ? [{ icon: "pin", nom: "Déchèteries", href: `/decheteries#${anchorOf(p.nom)}`, sr: aCommune(p.nom), live: elsewhereLive(p) }] : []),
    { icon: "heart", nom: "Pharmacies", live: pharmacies(p), foot: `${lienNom(sante.GARDE.site, "Pharmacie de garde : 3237.fr", ' rel="noopener"')}` },
    ...(droit
      ? [{
        icon: "scale",
        nom: "Point-justice",
        ...droit,
        ...(fichePj ? { foot: `${lienNom(fichePj, "Fiche service-public.fr", ' rel="noopener"')}` } : {}),
      }]
      : []),
    ...(hikes ? [{ icon: "mountain", nom: hikes.nom, href: hikes.href, live: hikes.live, foot: hikes.foot, more: hikes.more, full: !!hikes.more }] : []),
    { icon: "music", nom: "Sorties", href: "/evenements", live: communeEvents(p, l.agenda, now), foot: LIENS_SORTIR },
    ...(children(p) ? [{ icon: "kids", nom: "Enfants", href: enfantsPath(p), live: children(p) }] : []),
    ...(lieux ? [{ icon: "landmark", nom: "À découvrir", ...lieux, full: true }] : []),
    { icon: "calendar", nom: "Soleil et calendrier", href: "/calendrier", live: sunTimes(p, l.calendrier, now) },
    // The fiche of an address of the commune (web/terrain.ts), the commune prefilled, besides the assistant (wording validated on 20/11).
    { icon: "map", nom: "Terrain et risques", question: `Mon adresse ${a(p.nom)} est-elle en zone inondable ?`, foot: `<a href="/terrain?commune=${p.slug}">La fiche d'une adresse →</a> · <a href="/mcp">Demandez à votre IA →</a>`, wide: true },
  ];
  // Figures of a year or a quarter, out of the grid that says « en ce moment » (wording validated on 26/10).
  const habiter: Tile[] = [
    ...(rents(p) ? [{ icon: "key", nom: "Loyers d'annonce", live: rents(p), foot: `<a href="${loyers.SOURCE.url}" rel="noopener">La carte des loyers de l'ANIL</a>` }] : []),
    ...(connexion(p) ? [{ icon: "wifi", nom: "Fibre", live: connexion(p), foot: `<a href="https://maconnexioninternet.arcep.fr/" rel="noopener">Votre adresse sur Ma connexion internet</a>` }] : []),
    ...(antennas(p) ? [{ icon: "antenna", nom: "Antennes", href: "/antennes", live: antennas(p, l.hs), foot: `<a href="/mcp">Votre adresse : demandez à votre IA →</a>` }] : []),
    ...(nursery(p) ? [{ icon: "kids", nom: "Crèches", href: p.nom === "Saint-Denis" ? "/enfants/saint-denis#creches" : "/enfants#creches", live: nursery(p), foot: `${lienNom("https://monenfant.fr", "Trouver une crèche\u00a0: monenfant.fr", ' rel="noopener"')}` }] : []),
    ...(afterBac(p) ? [{ icon: "book", nom: "Après le bac", href: `${ECOLES}#apres-bac`, live: afterBac(p) }] : []),
    ...(roadAccidents(p) ? [{ icon: "car", nom: "Accidents de la route", href: "/trafic#accidents", live: roadAccidents(p) }] : []),
  ];
  const island: Tile[] = [
    { icon: "volcano", nom: "Volcan", href: "/volcan", live: volcanLive(l.volcan ?? null, now) },
    { icon: "bolt", nom: "Électricité", href: "/electricite", ...electriciteCommune(l.electricite ?? null, p.nom, now) },
  ];

  const grid = spans(tiles);

  const s = enTete(l.place?.value.meteo?.stations);
  // The measure older than OLD_MINUTES at this view (a copy of the day given to a search engine's fetcher as it is,
  // web/site.ts `communeWaits`; a source that does not answer): the same note as a place's page (web/lieu-page.ts).
  const mesureA = s && l.place ? new Date(l.place.fetchedAt.getTime() - s.age_min * 60_000) : undefined;
  const perimee = s && mesureA && ageMinutes(mesureA, now) > OLD_MINUTES
    ? html`<p class="note">${`Dernière mesure lue à la station ${s.station} : ${leJour(s.heure_mesure)}. Ce n'est pas le temps qu'il fait maintenant.`}</p>`
    : "";
  const headline = s
    ? html`${perimee}<div class="now"><span class="big">${brut(enGrand(echappe(thin(s.mesures.temperature!))))}</span>${
      html`<p>mesurés <b>${leJour(s.heure_mesure)}</b> par la station <b>${s.station}</b>${ailleurs(s, p.nom)}${ecartsCourts(s).map((x) => `, ${x}`)}${mairie ? html`. Mairie <b>${brut(mairie.valeur.toLowerCase())}</b>` : ""}${bus.live && !bus.live.vide && bus.live.valeur !== "Pas de départ" ? html`, prochain bus à <b>${brut(bus.live.valeur)}</b>` : ""}.</p></div>`}`
    : "";

  // Each of the commune's two pages says its role (UX review of 04/11/2026, words validated on 06/11): this
  // one the lasting record, /aujourdhui/<commune> the day.
  const title = [`${p.nom}, La Réunion (974) : mairie, écoles, élections`, `${p.nom}, La Réunion (974) : mairie, écoles`]
    .find((x) => x.length <= TITLE_MAX) ?? `${p.nom} 974 : mairie, écoles`;
  const description = `${p.nom} (La Réunion, 974) : la mairie et ses horaires, les écoles, les médecins, les élections, le logement ; météo, air et bus en direct.`;

  const jsonld = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE, item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: "Communes", item: `${origin}/communes` },
        { "@type": "ListItem", position: 3, name: p.nom, item: `${origin}${hub(p)}` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: title,
      description,
      inLanguage: "fr-FR",
      url: `${origin}${hub(p)}`,
      ...(l.place ? { dateModified: l.place.fetchedAt.toISOString() } : {}),
      about: {
        "@type": "City",
        name: `${p.nom} (La Réunion, 974)`,
        geo: { "@type": "GeoCoordinates", latitude: place.lat, longitude: place.lon },
        containedInPlace: ISLAND,
      },
    },
  ];

  // The island situating the commune: hidden on a phone (nophone), where building it still cost 400 ms before the page was
  // read, so put in only when it nears the screen (laterMap()), its room kept until then (`.sit`). Hidden, it never comes.
  const band = html`<div class="wrap"><nav class="crumbs" aria-label="Fil d'Ariane"><ol><li><a href="/">${SITE}</a></li><li><a href="/communes">Communes</a></li><li aria-current="page">${p.nom}</li></ol></nav></div>
<div class="wrap intro">
  <div class="pitch">
    <p class="pill">Fiche de la commune</p>
    <h1>${p.nom}\u00a0: la fiche de la commune</h1>
    ${headline}
    <p class="hero-cta"><a class="btn glass" href="/aujourdhui/${p.slug}">${LINK(p)}</a></p>
    ${brut(ask(`Kosa i spas ${p.nom} astèr ? Gèt si ${url} é di amwin.`,
      `Que se passe-t-il en ce moment ${a(p.nom)} ? Lis ${url} et résume-moi la météo, la vigilance, l'air, les prochains bus et si la mairie est ouverte, avec l'heure des données.`))}
  </div>
  <figure class="card mapcard nophone"><div class="sit">${brut(laterMap(islandMap({ highlight: p.nom, label: `Carte de La Réunion (974) situant ${p.nom}` })))}</div></figure>
</div>`;

  // Every tile's producers, as their licences ask: a page with its own sources has none in its footer (layout).
  const sources = [
    ...(l.commune?.value.sources ?? []),
    ...(l.place?.value.meteo?.sources ?? []),
    ...(l.vigilance ? [credit(mf.SOURCE)] : []),
    ...(l.air?.value.sources ?? []),
    ...(coastal(p) ? [...(l.mer?.value.sources ?? []), ...(l.place?.value.mer?.sources ?? [])] : []),
    ...(l.coupures?.value.sources ?? []),
    ...(l.secheresse?.value.sources ?? []),
    ...(l.eau?.value.sources ?? []),
    ...(hikes?.live ? (l.randonnees?.value.sources ?? []) : []),
    ...(children(p) ? enfants.sourcesOf(enfants.inCommune(p.nom)).map(credit) : []),
    ...(lieux ? [credit(decouvrir.SOURCE)] : []),
    ...(elu ? [credit(elus.SOURCE)] : []),
    ...(quartiers ? [credit(annexesSd.SOURCE)] : []),
    ...(rents(p) ? [credit(loyers.SOURCE)] : []),
    ...(nursery(p) ? [credit(creches.SOURCE)] : []),
    ...(afterBac(p) ? [credit(parcoursup.SOURCE)] : []),
    ...(roadAccidents(p) ? [credit(accidents.SOURCE)] : []),
    ...(connexion(p) ? [credit(internet.SOURCE)] : []),
    ...(antennas(p) ? [antennes.SOURCE_MOBILE, ...(antennes.ofCommune(p.nom).emetteurs.length ? [antennes.SOURCE_RADIO] : []), ...(horsService(l.hs, p) ? [sitesHs.SOURCE] : [])].map(credit) : []),
    ...(l.volcan?.value.sources ?? []),
    ...(l.electricite?.value.sources ?? []),
  ];
  const faq = communeFaq(p.nom, p.slug, l.commune?.value.bus?.desservis, now);
  const body = html`<section id="en-ce-moment" aria-labelledby="h-now">
  <div class="sec-h"><p class="eyebrow">En direct</p><h2 id="h-now">${p.nom} en ce moment</h2>
</div>
  <ul class="tiles fit" aria-label="Catégories">${tiles.map((t, i) => brut(tile(t, grid[i])))}</ul>
  ${sources.length ? html`<p class="note">Bus : horaires théoriques publiés par les réseaux, sans les retards. Mairie : horaires publiés sur service-public.fr, sans les fermetures exceptionnelles.</p><p class="sources">Sources : ${brut(credits(sources))}.</p>` : ""}
  ${coastal(p) ? html`<p class="or">${brut(BAIGNADE_LINE)}</p>` : ""}
</section>
${brut(texteDe(p))}${habiter.length ? html`<section aria-labelledby="h-habiter">
  <div class="sec-h"><h2 id="h-habiter">Habiter ${aCommune(p.nom)}</h2>
  <p>Des chiffres publiés une fois par an, par trimestre, par mois ou par semaine, chacun avec sa date.</p></div>
  <ul class="tiles" aria-label="Habiter ${aCommune(p.nom)}">${habiter.map((t) => brut(tile(t)))}</ul>
</section>
` : ""}${schools(p)}${doctors(p)}${votesSummary(p)}${heritage(p)}${brut(texteStable(COMMUNE_LIRE, faq))}
<section aria-labelledby="h-ile">
  <h2 id="h-ile">Et pour toute l'île</h2>
  <ul class="tiles" aria-label="Toute l'île">${island.map((t) => brut(tile(t)))}</ul>
</section>
<section class="card cta" aria-labelledby="h-ia">
  <h2 id="h-ia">Votre IA, branchée sur ${p.nom}</h2>
  <p>Branchez le connecteur une fois sur ChatGPT, Claude ou Le Chat : à chaque « le prochain bus ${de(p.nom)} ? » ou « il pleut ${a(p.nom)} ? », il ira chercher lui-même la donnée, avec son heure et sa source. Gratuit, sans compte. <a href="/mcp#h-brancher">Comment le brancher</a>.</p>
  ${brut(connector(origin, "mcp-url"))}
</section>
<section aria-labelledby="h-autres">
  <h2 id="h-autres">Les autres communes</h2>
  <ul class="chips">${COMMUNES.filter((x) => x.slug !== p.slug).map((x) => html`<li><a href="${hub(x)}">${x.nom}</a></li>`)}</ul>
</section>`;
  const rss = { href: rssPath(p), title: rssTitle(p), link: rssLink(p), hint: RSS_HINT };
  return layout(origin, { title, description, path: hub(p), jsonld: faq.length ? [...jsonld, faqPage(faq)] : jsonld, alerte, rss, iaAside: true, hook: `La fiche ${deCommune(p.nom)} : la mairie, les écoles, les médecins, les élections, le logement, et les données du moment.` }, band.texte, g.ligne + (body.texte.includes('class="aller"') ? body.texte + ALLER : body.texte));
}

/** The 24 communes, by vigilance zone: the island's own way of splitting itself (Nord, Est, Sud, Ouest). */
export function communesPage(origin: string, alerte?: Alerte): string {
  const zones = ["VIGI974-11", "VIGI974-12", "VIGI974-13", "VIGI974-14", "VIGI974-15"];
  const title = "Les 24 communes de La Réunion (974) en direct";
  const description = "Les 24 communes de La Réunion (974) en direct : météo, vigilance, air, mer, prochains bus, mairie ouverte ou non, soleil.";
  const jsonld = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE, item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: "Communes", item: `${origin}/communes` },
      ],
    },
    { "@context": "https://schema.org", "@type": "WebPage", name: title, description, inLanguage: "fr-FR", url: `${origin}/communes`, about: ISLAND },
  ];
  const band = html`<div class="wrap"><nav class="crumbs" aria-label="Fil d'Ariane"><ol><li><a href="/">${SITE}</a></li><li aria-current="page">Communes</li></ol></nav></div>
<div class="wrap intro">
  <div class="pitch">
    <h1>Les 24 communes de La Réunion</h1>
    <p class="lead">Une page par commune, avec tout ce qui la concerne en ce moment : la météo de sa station, la vigilance de sa zone, la qualité de son air, la mer sur la côte, les prochains bus, sa mairie ouverte ou non, le lever et le coucher du soleil.</p>
  </div>
  <figure class="card mapcard noms">${brut(islandMap({ links: Object.fromEntries(COMMUNES.map((c) => [c.nom, { href: hub(c) }])), names: communeNames((nom) => hub(COMMUNES.find((c) => c.nom === nom)!), true), label: "Carte des 24 communes de La Réunion (974)" }))}
  <figcaption class="note" style="color:var(--on-night-muted)">Choisissez une commune pour ouvrir sa page.</figcaption></figure>${brut(script(SURVOL_SCRIPT))}
</div>`;
  const body = html`<section aria-labelledby="h-communes"><h2 id="h-communes">Choisissez votre commune</h2>
  <ul class="zones">${zones.map((z) => {
    const [name] = mf.ZONES[z].split(" :");
    const list = COMMUNES.filter((c) => mf.ZONE_OF_COMMUNE[c.nom] === z);
    return html`<li class="card"><h3>${name}</h3><ul class="chips">${list.map((c) => html`<li><a href="${hub(c)}">${c.nom}</a></li>`)}</ul></li>`;
  })}</ul>
  <p class="note">Regroupées par zone de vigilance de Météo-France. Pour un lieu précis (un cirque, une plage, le volcan), la météo a aussi <a href="/meteo#communes">sa page par lieu</a>.</p>
</section>`;
  return layout(origin, { title, description, path: "/communes", jsonld, alerte }, band.texte, body.texte);
}
