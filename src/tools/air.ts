import type { Cache } from "../cache.js";
import { distanceKm, localTime } from "../geo.js";
import { normalize, resolvePlace } from "../places/resolve.js";
import * as airMesures from "../providers/air-mesures.js";
import * as atmo from "../providers/atmo.js";
import * as capteurs from "../providers/capteurs.js";
import { why } from "../types.js";
import { a, credits, notFound, paire, placeBlock, text } from "./format.js";

const today = (now: Date) => new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);

/** The pollutants that set the index (the highest sub-indices), in words. */
export function drivers(x: atmo.Index): string[] {
  const top = Math.max(...Object.values(x.sous_indices));
  return Object.entries(x.sous_indices).filter(([, v]) => v === top && v >= 2).map(([k]) => atmo.POLLUTANTS[k]);
}

function sentence(x: atmo.Index, when: string): string {
  const d = drivers(x);
  return `${when} : ${atmo.level(x.niveau)} (${x.niveau}/6)${d.length ? `, surtout ${d.join(" et ")}` : ""}`;
}

/**
 * « Qualité de l'air prévue aujourd'hui à La Réunion : au pire moyen (2/6) dans toutes les communes. », or « …, pour Le
 * Port et Saint-Pierre. », beyond 3 communes « …, dans 13 communes. », their names left to the cards a level each
 * (wording validated on 21/11/2026: never « à Le Port », nor a long list).
 */
function islandSummary(xs: atmo.Index[], when: string): string {
  const worst = Math.max(0, ...xs.map((x) => x.niveau));
  const atWorst = xs.filter((x) => x.niveau === worst).map((x) => x.commune);
  return `Qualité de l'air prévue ${when} à La Réunion : au pire ${atmo.level(worst)} (${worst}/6)` +
    (atWorst.length === xs.length
      ? " dans toutes les communes"
      : atWorst.length > 3 ? `, dans ${atWorst.length} communes` : `, pour ${atWorst.join(", ").replace(/, ([^,]+)$/, " et $1")}`) + ".";
}

/**
 * The island's communes a level each, the worst first: its level, quality and the pollutants that set it, then its
 * communes. Their sub-indices are said for a place only.
 */
function byLevel(list: atmo.Index[]) {
  const out = new Map<string, { niveau: number; qualite: string; polluants: string[]; communes: string[] }>();
  for (const x of list) {
    const polluants = drivers(x);
    const key = `${x.niveau} ${polluants.join(",")}`;
    const at = out.get(key) ?? { niveau: x.niveau, qualite: atmo.level(x.niveau), polluants, communes: [] };
    at.communes.push(x.commune);
    out.set(key, at);
  }
  const levels = [...out.values()].sort((a, b) => b.niveau - a.niveau);
  // The whole island at one level, as the summary says it: « toutes les 24 communes », not their 24 names again
  // (about 430 bytes a day, today's and tomorrow's, 23/12/2026).
  return levels.length === 1 && list.length >= COMMUNES_ILE ? [{ ...levels[0], communes: `toutes les ${list.length} communes` }] : levels;
}
/** La Réunion's communes, each with its index in Atmo France's layer. */
const COMMUNES_ILE = 24;

/** Each pollutant's sub-index, by its name in words. */
export const subIndices = (x: atmo.Index) => Object.fromEntries(Object.entries(x.sous_indices).map(([k, v]) => [atmo.POLLUTANTS[k], v]));

/**
 * When Atmo Réunion diffused the day's forecast: « le 28/10 à 10:45 », said « la veille » only when it was diffused the
 * day before the forecast's own day. An older one, two days ahead (02/01/2027, diffused on 31/12), gives its date alone.
 */
export function diffusion(list: atmo.Index[], day: string): string | undefined {
  const at = list.filter((x) => x.jour === day && x.diffuse_le).map((x) => x.diffuse_le!).sort().pop();
  if (!at) return undefined;
  const [date, time] = localTime(new Date(at)).split(" ");
  const veille = today(new Date(at)) === today(new Date(Date.parse(`${day}T00:00:00+04:00`) - 86_400_000));
  return `Prévision diffusée par Atmo Réunion ${veille ? "la veille, " : ""}le ${date} à ${time}`;
}

/**
 * How often the copy of /air is built, in minutes: every hour, and every quarter of an hour from 10 h to 14 h, La
 * Réunion's time, while it does not have the day's diffusion (« le 05/11 à 11:27 »), diffused by 12 h, 14 h at the
 * latest (04/11/2026: the day's, in the layer by 14:15, shown at 14:41).
 */
export function airEvery(last: unknown, now = new Date()): number {
  const local = new Date(now.getTime() + 4 * 3600_000);
  const h = local.getUTCHours();
  if (h < 10 || h >= 14) return 60;
  const day = `${String(local.getUTCDate()).padStart(2, "0")}/${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
  return ((last as { diffusion?: string } | undefined)?.diffusion ?? "").includes(`le ${day} à`) ? 60 : 15;
}

// A measure is said late once its hour ended this long ago.
const LATE_MS = 3 * 3600_000;

// Minutes since midnight of a local ISO time; an hour ending at midnight ends at 24:00, written « 24\u00a0h » (format.ts).
const minutes = (iso: string, end = false) => {
  const m = Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
  return end && m === 0 ? 24 * 60 : m;
};

/** The hour measured: « de 7 h à 8 h », with its day when it is not today's, « le 28/10, de 23 h à 24 h ». */
export function hourMeasured(m: airMesures.Mesure, now: Date): string {
  const [from, to] = paire(minutes(m.debut), minutes(m.fin, true));
  const hours = `de ${from} à ${to}`;
  // With its day even today: a page or an answer read the next day never gives it for that day's.
  return `le ${m.debut.slice(8, 10)}/${m.debut.slice(5, 7)}, ${hours}`;
}

/**
 * A measure as said, apart from the forecast: its value and unit, the hour measured, its station, the station's type
 * and commune, that it is raw and not validated, and how late it is once its hour ended more than 3 h ago.
 */
export function measured(m: airMesures.Mesure, now: Date) {
  const st = airMesures.STATIONS[m.station];
  const late = now.getTime() - Date.parse(m.fin);
  return {
    polluant: airMesures.POLLUTANTS[m.polluant],
    valeur: m.valeur,
    unite: airMesures.unit(m.unite),
    heure: hourMeasured(m, now),
    station: st?.nom ?? m.nom_fichier,
    type: m.type,
    ...(st && { commune: st.commune }),
    statut: "mesure brute, non validée",
    ...(late > LATE_MS && { retard: `mesurée il y a ${Math.floor(late / 3600_000)} h` }),
  };
}

export type Measured = ReturnType<typeof measured>;

/** The pollutants' short names in the tool's answer, each said in full once in `polluants` (POLLUTANTS). */
const SHORT: Record<string, string> = { O3: "O3", NO2: "NO2", SO2: "SO2", PM10: "PM10", "PM2.5": "PM2,5" };
const SHORT_OF = new Map(Object.entries(airMesures.POLLUTANTS).map(([code, name]) => [name, SHORT[code] ?? code]));

/**
 * The measures of the answer, an hour each: its hour and its lateness said once, then each station of that hour with
 * its type, commune and the value of each pollutant, by its short name; the unit once for the block when every hour has
 * the same, and each short name's pollutant in full once (`polluants`). « mesure brute, non validée » is the block's
 * `nature`. The same values as `measured()`: a station whose pollutants are published at two hours (the particles late,
 * LCSQA) is under each hour, not a row each with every field again (9 373 bytes for 25 rows on 06/11/2026, 7 038 an
 * hour each; the names and units said once since 23/12/2026, about 600 bytes less for the island).
 */
export function byHour(list: Measured[]) {
  const out = new Map<string, { heure: string; retard?: string; unite?: string; stations: { station: string; type: string; commune?: string; valeurs: Record<string, number> }[] }>();
  const polluants: Record<string, string> = {};
  for (const { polluant, valeur, unite, heure, retard, station, type, commune } of list) {
    const key = JSON.stringify([heure, retard, unite]);
    const at = out.get(key) ?? { heure, ...(retard && { retard }), unite, stations: [] };
    out.set(key, at);
    let st = at.stations.find((x) => x.station === station && x.type === type && x.commune === commune);
    if (!st) at.stations.push((st = { station, type, ...(commune && { commune }), valeurs: {} }));
    const short = SHORT_OF.get(polluant) ?? polluant;
    polluants[short] = polluant;
    st.valeurs[short] = valeur;
  }
  const hours = [...out.values()];
  const units = new Set(hours.map((h) => h.unite));
  const unite = units.size === 1 ? hours[0]?.unite : undefined;
  return {
    ...(unite && { unite }),
    polluants,
    valeurs: unite ? hours.map(({ unite: _, ...h }) => h) : hours,
  };
}

/**
 * The measures at the stations: for a place, those of its commune's stations, else of the nearest station with its
 * distance; for the island, all. Undefined where the measures are not stored (a local server, the tests) or not read.
 */
async function stations(cache: Cache, now: Date, place?: { commune: string; lon: number; lat: number }) {
  let copy;
  try {
    copy = await airMesures.mesures(cache);
  } catch (err) {
    console.error(`source ${airMesures.SOURCE.id} indisponible:`, why(err));
    return undefined;
  }
  if (!copy) return undefined;
  let list = copy.value.mesures;
  let distance: number | undefined;
  if (place) {
    const here = list.filter((m) => airMesures.STATIONS[m.station] && normalize(airMesures.STATIONS[m.station].commune) === normalize(place.commune));
    if (here.length) list = here;
    else {
      const near = Object.entries(airMesures.STATIONS)
        .filter(([code]) => list.some((m) => m.station === code))
        .map(([code, s]) => ({ code, km: distanceKm(place.lon, place.lat, s.lon, s.lat) }))
        .sort((a, b) => a.km - b.km)[0];
      if (!near) return undefined;
      list = list.filter((m) => m.station === near.code);
      distance = Math.round(near.km);
    }
  }
  return {
    nature: "MESURES brutes, non validées, aux stations d'Atmo Réunion, publiées par le LCSQA : ce n'est pas l'indice ATMO, qui est une prévision.",
    ...(distance != null && { station_la_plus_proche_km: distance }),
    valeurs: list.map((m) => measured(m, now)),
    lu_par_rundata: localTime(copy.fetchedAt),
    source: airMesures.SOURCE.url,
  };
}

/** The index's source, then those of the measures at the stations and of the sensors, when they are said. */
const sourcesOf = (mesures: unknown, amateur: unknown) =>
  credits([atmo.SOURCE, ...(mesures ? [airMesures.SOURCE] : []), ...(amateur ? [capteurs.SOURCE, capteurs.SOURCE_SOCIAL] : [])]);

// Worded for the site (29/10/2026).
export const CAPTEURS_AVERTISSEMENT = "Capteur amateur, non étalonné : à prendre avec précaution.";
export const CAPTEURS_EXPLICATION =
  "Mesures de capteurs installés par des particuliers et partagés sur Sensor.Community ou sensors.social, ni étalonnés ni contrôlés par Atmo Réunion : " +
  "leur valeur peut s'écarter de la réalité, et leur position est arrondie à la commune. La qualité de l'air officielle est l'indice d'Atmo Réunion, juste au-dessus.";
export const CAPTEURS_AUCUN = "Aucun capteur partagé sur Sensor.Community ou sensors.social n'a émis à La Réunion dans les 2 dernières heures.";
/** For a place: no sensor of its commune measured, those of the rest of the island left to /air (audit of 20/11/2026: Saint-Denis was given Saint-Pierre's alone). */
export const capteursAucunLieu = (commune: string) => `Aucun capteur partagé sur Sensor.Community ou sensors.social n'a émis ${a(commune)} dans les 2 dernières heures. Ceux du reste de l'île sont sur https://rundata.re/air.`;
/** Sensor.Community not read since `since` and nothing read before it: said, never as no sensor. */
export const capteursEchec = (since: string, now: Date) => `Lecture des capteurs amateurs impossible depuis ${measuredAt(since, now).replace(/^à /, "")}.`;
/** One network not read since `since` while the other was: said, never as no sensor on it. */
export const reseauEchec = (reseau: capteurs.Reseau, since: string, now: Date) => `Lecture de ${reseau} impossible depuis ${measuredAt(since, now).replace(/^à /, "")}.`;

/**
 * The two networks, each with its map, its licence and how to add a sensor to it; sensors.social with its credit, as it
 * asked it (09/11/2026), in English as on its map.
 */
export const RESEAUX = [
  { nom: capteurs.SC, carte: capteurs.CARTE, licence: capteurs.SOURCE.licence, lien_licence: capteurs.DBCL, brancher_un_capteur: capteurs.GUIDE },
  {
    nom: capteurs.SS,
    carte: capteurs.SOCIAL_CARTE,
    licence: capteurs.SOURCE_SOCIAL.licence,
    lien_licence: capteurs.ODBL,
    attribution: capteurs.SOCIAL_CREDIT,
    brancher_un_capteur: capteurs.SOCIAL_GUIDE,
  },
];
/** The copy not written lately: when it was, with the values it kept, or that there is no recent reading; never none. */
export const capteursAncienne = (lu: string, now: Date, values: boolean) =>
  values ? `Dernière lecture des capteurs ${measuredAt(lu, now)}.` : `Pas de lecture récente des capteurs (dernière lecture ${measuredAt(lu, now)}).`;

/** When a sensor measured: « à 10:34 », « hier à 23:10 » (its window is 2 hours). */
export function measuredAt(iso: string, now: Date): string {
  const [date, time] = localTime(new Date(iso)).split(" ");
  const day = today(new Date(iso));
  return day === today(now) ? `à ${time}` : day === today(new Date(now.getTime() - 86_400_000)) ? `hier à ${time}` : `le ${date} à ${time}`;
}

/**
 * The sensors of private people (Sensor.Community, sensors.social), apart from the index and under it: by commune, their
 * raw particles, their network and when they measured, never an identifier nor a place; a measure of sensors.social with
 * its credit. Undefined where they are not stored (a local server, the tests) or not read.
 */
/**
 * `commune`: a place's, whose sensors alone are given, or the sentence that says it has none (`capteursAucunLieu`).
 */
async function amateurs(cache: Cache, now: Date, page = false, commune?: string) {
  let copy;
  try {
    copy = await capteurs.capteurs(now);
  } catch (err) {
    console.error(`source ${capteurs.SOURCE.id} indisponible:`, why(err));
    return undefined;
  }
  if (!copy) return undefined;
  const v = copy.value;
  if ("echec" in v) {
    return {
      avertissement: CAPTEURS_AVERTISSEMENT,
      explication: CAPTEURS_EXPLICATION,
      echec: capteursEchec(v.echec, now),
      position: "arrondie à la commune",
      reseaux: RESEAUX,
    };
  }
  const all = v.capteurs;
  const list = commune ? all.filter((c) => normalize(c.commune) === normalize(commune)) : all;
  const echecs = Object.entries(v.echecs ?? {}).map(([r, since]) => reseauEchec(r as capteurs.Reseau, since, now));
  // A network not read is not one without sensors: « none » only when both were read.
  const none = !list.length && !copy.stale && !echecs.length;
  // The same for a commune: « aucun capteur n'a émis » only when both networks were read, and others did.
  const elsewhere = none && !!commune && all.length > 0;
  return {
    // No value, nothing to take with care: the tool leaves the warning out until a sensor measures (wording
    // validated on 30/10/2026). /air keeps it above its block.
    ...((page || !none) && { avertissement: CAPTEURS_AVERTISSEMENT, explication: CAPTEURS_EXPLICATION }),
    ...(copy.stale && { lecture_ancienne: capteursAncienne(v.lu, now, list.length > 0) }),
    ...(echecs.length && { lectures_impossibles: echecs }),
    ...(list.length
      ? {
          valeurs: list.map((c) => ({
            commune: c.commune,
            ...(c.pm2_5 !== undefined && { pm2_5: c.pm2_5 }),
            ...(c.pm10 !== undefined && { pm10: c.pm10 }),
            mesurees: measuredAt(c.mesure_a, now),
            reseau: c.reseau ?? capteurs.SC,
          })),
          // Said once, not at each value: the unit, and sensors.social's attribution, in `reseaux` and `sources` (23/12/2026).
          unite: "µg/m³",
        }
      : elsewhere ? { aucun: capteursAucunLieu(commune!) } : none ? { aucun: CAPTEURS_AUCUN } : {}),
    position: "arrondie à la commune",
    lu_par_rundata: localTime(copy.fetchedAt),
    reseaux: RESEAUX,
  };
}

export type Amateurs = NonNullable<Awaited<ReturnType<typeof amateurs>>>;

/** How the index is made: every step, or for the island's answer only the one of the « air de fond ». */
const methode = (all: boolean) => ({
  etapes: all ? atmo.METHODE : [atmo.FOND],
  d_apres: "Guide de calcul de l'indice ATMO d'Atmo France (version du 14/12/2020)",
  lien: atmo.GUIDE,
});

/**
 * The answer of the tool. `page`: the island's answer as /air reads it (web/data.ts), a commune and a value each;
 * the tool says the measures an hour each (byHour()) and, for the island, the communes a level each, their
 * sub-indices with a place.
 */
export async function qualiteAir(cache: Cache, lieu: string | undefined, now = new Date(), page = false) {
  let list: atmo.Index[];
  let readAt: Date;
  try {
    ({ value: list, fetchedAt: readAt } = await atmo.indices(cache, now));
  } catch (err) {
    console.error(`source ${atmo.SOURCE.id} indisponible:`, why(err));
    return { ...text({ erreur: "L'indice de qualité de l'air ne répond pas pour le moment.", consulter: atmo.SOURCE.url }), isError: true };
  }
  const day = today(now);
  const diffusee = diffusion(list, day);
  const common = {
    nature: "PRÉVISION du jour par commune, calculée par Atmo Réunion : pas une mesure.",
    ...(diffusee && { diffusion: `${diffusee}.` }),
    lu_par_rundata: localTime(readAt),
    echelle: "1 bon, 2 moyen, 3 dégradé, 4 mauvais, 5 très mauvais, 6 extrêmement mauvais\u00a0; pour un sous-indice, 0 indisponible, 7 événement",
    comment_c_est_fait: methode(true),
    provenance: atmo.PROVENANCE,
    avertissements: [
      "Indice calculé à l'échelle de la commune : près d'une route chargée, d'une usine ou d'un feu, l'air peut être plus mauvais.",
      "Pendant une éruption du Piton de la Fournaise, le panache (dioxyde de soufre, « vog ») peut dégrader l'air dans le sud et l'ouest selon le vent.",
    ],
    consulter: atmo.SOURCE.url,
    sources: credits([atmo.SOURCE]),
  };

  if (!lieu?.trim()) {
    const mesures = await stations(cache, now);
    const amateur = await amateurs(cache, now, page);
    const todays = list.filter((x) => x.jour === day);
    // Tomorrow's index, when Atmo Réunion diffused it (with the day's, from about 11 h): said as for a place.
    const next = today(new Date(now.getTime() + 86_400_000));
    const tomorrows = list.filter((x) => x.jour === next);
    const diffuseeDemain = diffusion(list, next);
    const perCommune = (xs: atmo.Index[]) =>
      page
        ? { communes: xs.map((x) => ({ commune: x.commune, niveau: x.niveau, qualite: atmo.level(x.niveau), polluants: drivers(x), sous_indices: subIndices(x) })) }
        : { communes_par_niveau: byLevel(xs) };
    return text({
      resume: todays.length ? islandSummary(todays, "aujourd'hui") : "L'indice du jour n'est pas dans la dernière lecture de la couche d'Atmo France.",
      ...(page && todays.length && { echeance: day }),
      ...perCommune(todays),
      ...(tomorrows.length && {
        demain: {
          resume: islandSummary(tomorrows, "demain"),
          echeance: next,
          nature: "PRÉVISION de demain par commune, calculée par Atmo Réunion : pas une mesure.",
          ...(diffuseeDemain && { diffusion: `${diffuseeDemain}.` }),
          ...perCommune(tomorrows),
        },
      }),
      ...common,
      // A place's answer and /air give every step.
      ...(!page && { comment_c_est_fait: methode(false) }),
      ...(mesures && { mesures_aux_stations: page ? mesures : { ...mesures, ...byHour(mesures.valeurs) } }),
      ...(amateur && { capteurs_amateurs: amateur }),
      sources: sourcesOf(mesures, amateur),
    });
  }

  const res = resolvePlace(lieu);
  if (!res) return notFound(lieu);
  const mine = list.filter((x) => x.jour >= day && normalize(x.commune) === normalize(res.lieu.commune)).sort((a, b) => a.jour.localeCompare(b.jour));
  const now_ = mine.find((x) => x.jour === day);
  const next = mine.find((x) => x.jour > day);
  const mesures = await stations(cache, now, res.lieu);
  const amateur = await amateurs(cache, now, false, res.lieu.commune || undefined);
  const parts = [now_ && sentence(now_, `Qualité de l'air prévue aujourd'hui ${a(res.lieu.commune)}`), next && sentence(next, "demain")].filter(Boolean);
  return text({
    lieu: placeBlock(lieu, res),
    resume: parts.length ? `${parts.join("\u00a0; ")}.` : `Pas d'indice publié pour ${res.lieu.commune} aujourd'hui.`,
    indices: mine.map((x) => ({
      jour: x.jour,
      niveau: x.niveau,
      qualite: atmo.level(x.niveau),
      sous_indices: subIndices(x),
    })),
    ...common,
    ...(mesures && { mesures_aux_stations: { ...mesures, ...byHour(mesures.valeurs) } }),
    ...(amateur && { capteurs_amateurs: amateur }),
    sources: sourcesOf(mesures, amateur),
  });
}
