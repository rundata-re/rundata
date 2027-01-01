import type { Cache } from "../cache.js";
import { contexte } from "../contexte.js";
import { distanceKm, localTime } from "../geo.js";
import { INSEE } from "../places/insee.js";
import { normalize, placesNear, resolvePlace } from "../places/resolve.js";
import * as actuSource from "../providers/actualites.js";
type Fil = actuSource.Fil;
import { holidays } from "../providers/calendrier.js";
import * as rt from "../providers/gtfsrt.js";
import * as transit from "../providers/transit.js";
import { why } from "../types.js";
import { quand } from "./actualites.js";
import { SITE_URL } from "./citer.js";
import { LINE_PATH, lineOfRoutes } from "../web/ligne.js";
import { asksCrossing, T as FERRY } from "./ferries.js";
import { a as aLieu, credits, de as deLieu, delai, fr, heure, text } from "./format.js";
import { rienTrouve } from "../vide.js";
import { answer as tripSearch, ITINERAIRE_PATH, journeyRow, missingTrips, noneSaid, said as endSaid } from "./itineraire.js";

// Words of a question that say nothing about which stop: « prochain bus à l'arrêt X pour Y ». « Routière » too:
// each network names the same bus station « Gare de St-Pierre », « Gare De Saint Pierre » or « Gare Routière… ».
const FILLER = new Set(
  "arret arrets bus car cars de du des la le les l d a au aux en et prochain prochains prochaine horaire horaires pour vers direction ligne station quand passe y routiere".split(" "),
);

const NETWORK_WORDS: [RegExp, string][] = [
  [/ car jaunes? /, "carjaune"],
  [/ citalis /, "citalis"],
  [/ kar ?ouest /, "karouest"],
  [/ alterneo /, "alterneo"],
  [/ car ?sud /, "carsud"],
  [/ estival /, "estival"],
  [/ (papang|telepherique) /, "papang"],
];
// Longest first, so that « Saint-Pierre » is not taken for « Pierrefonds » and « Sainte-Marie » not for « Saint… ».
const COMMUNES = Object.keys(INSEE).map((c) => ({ c, n: transit.expand(c) })).sort((a, b) => b.n.length - a.n.length);

/** The network a question names, and the question without its words, each time they come: « téléphérique Papang » says one network twice. */
function networkSaid(asked: string): { reseau?: string; reste: string } {
  let reste = ` ${transit.expand(asked)} `;
  let reseau: string | undefined;
  for (const [re, id] of NETWORK_WORDS) for (; re.test(reste); reste = reste.replace(re, " ")) reseau = id;
  return { reseau, reste };
}

/** What a question says: a network, a commune, and the words left for the stop's name. */
export function parseQuery(asked: string): { reseau?: string; commune?: string; words: string[] } {
  const { reseau, reste } = networkSaid(asked);
  let q = reste;
  const c = COMMUNES.find(({ n }) => q.includes(` ${n} `));
  if (c) q = q.replace(` ${c.n} `, " ");
  return { reseau, commune: c?.c, words: q.split(" ").filter((w) => w && !FILLER.has(w)) };
}

/** What a question may say before a stop's name: « prochain bus à l'arrêt Station Chaudron ». */
const BEFORE_NAME = /^(?:(?:prochaine?s?|horaires?|bus|cars?|arrets?|a|au|aux|de|du|des|d|l|la|le|les) )+/;

/**
 * The stops whose whole name a question gives, of any network or of the one it names: as it is asked, else without the
 * commune said after it (« Station Chaudron, Saint-Denis »), which is then theirs, else without the question's own words
 * before it. They come before the stops that only share words with it: « Station » says nothing about which stop by
 * itself (FILLER), and « Chaudron » and « Stade du Chaudron » answered for « Station Chaudron ». A commune alone is the
 * commune, not the stop of its name.
 */
function namedStops(asked: string): Set<transit.StopGroup> {
  const { reseau, reste } = networkSaid(asked);
  const whole = reste.replace(/ +/g, " ").trim();
  const bare = whole.replace(BEFORE_NAME, "");
  if (!whole || COMMUNES.some(({ n }) => n === whole || n.replace(BEFORE_NAME, "") === bare)) return new Set();
  const town = COMMUNES.find(({ n }) => whole.endsWith(` ${n}`));
  const forms: { nom: string; commune?: string }[] = [{ nom: whole }];
  if (town) forms.push({ nom: whole.slice(0, -town.n.length).trim().replace(/ (?:a|de)$/, ""), commune: town.c });
  for (const f of [...forms]) forms.push({ ...f, nom: f.nom.replace(BEFORE_NAME, "") });
  for (const { nom, commune } of forms) {
    const found = transit.GROUPS.filter((g) => transit.expandedName(g) === nom && (!reseau || g.reseau === reseau) && (!commune || g.commune === commune));
    if (found.length) return new Set(found);
  }
  return new Set();
}

/** All the stops of a small network a question names alone, or with the commune they are all in: « le téléphérique Papang, Saint-Denis ». */
function smallNetwork({ reseau, commune, words }: ReturnType<typeof parseQuery>): transit.StopGroup[] {
  if (!reseau || words.length) return [];
  const all = transit.GROUPS.filter((g) => g.reseau === reseau);
  return all.length <= 6 && all.every((g) => !commune || g.commune === commune) ? all : [];
}

/** Beyond this distance from the place a question names whole, a stop matching some of its words only is not that place's. */
const FAR_FROM_PLACE_KM = 2;

const matches = (g: transit.StopGroup, w: string) => g.words.has(w) || (w.length >= 4 && [...g.words].some((x) => x.startsWith(w)));

/**
 * The stops a question is about. Its words are matched against stop names (a word of 4 letters or more also
 * matches the start of a word), within the network and the commune it names; at least half must match. A stop whose
 * whole name it gives comes first (`namedStops`). The best
 * stop comes with the other networks' stops of the same name a few steps away. A question naming no stop (« car
 * jaune à Saint-Leu », « plage de Boucan ») gets the stops nearest the place. So does one whose stop matches some of
 * its words only and lies far from the place it names whole: « plage de Boucan » is not the stop « Plage » of
 * Saint-Pierre, 30 km away. Such a stop, kept for want of a place, comes with the words its name lacks (`manque`).
 */
export function findStops(asked: string): { groups: transit.StopGroup[]; near: { g: transit.StopGroup; m: number }[]; manque?: string[]; autres?: transit.StopGroup[] } {
  const { reseau, commune, words } = parseQuery(asked);
  const named = namedStops(asked);
  const pool = transit.GROUPS.filter((g) => (!reseau || g.reseau === reseau) && (!commune || g.commune === commune));
  // A name that holds a commune's, of a stop in another: « Chemin Saint-Paul », at Saint-Leu. No word is left to look for.
  if (named.size && !pool.some((g) => named.has(g) && words.some((w) => matches(g, w)))) {
    const [first, ...rest] = named;
    const close = rest.filter((g) => distanceKm(first.lon, first.lat, g.lon, g.lat) < 0.4).slice(0, 3);
    const autres = rest.filter((g) => !close.includes(g)).slice(0, 5);
    return { groups: [first, ...close], near: [], ...(autres.length ? { autres } : {}) };
  }
  if (words.length) {
    // Words of the name left unmatched, not counting its commune (« Gare de St-Pierre » at Saint-Pierre).
    const extra = (g: transit.StopGroup) => {
      const town = new Set(transit.expand(g.commune).split(" "));
      return [...g.words].filter((x) => !FILLER.has(x) && !town.has(x) && !words.some((w) => x === w || (w.length >= 4 && x.startsWith(w)))).length;
    };
    const scored = pool
      .map((g) => ({ g, n: words.filter((w) => matches(g, w)).length }))
      .filter((s) => s.n >= Math.max(1, Math.ceil(words.length / 2)))
      .map((s) => ({ ...s, extra: extra(s.g) }));
    if (scored.length) {
      const best = Math.max(...scored.map((s) => s.n));
      // Among equals, the stop of the very name asked first, whatever its network: « Pôle d'Echanges » is Kar'Ouest's,
      // whose page the tool then gives, not Car Jaune's « Pôle d'Échanges Le Port » (live check of 24/11/2026).
      const exact = (g: transit.StopGroup) => (named.has(g) ? 0 : 1);
      const top = scored.filter((s) => s.n === best).sort((a, b) => exact(a.g) - exact(b.g) || a.extra - b.extra);
      const first = top[0].g;
      const groups = top.filter((s) => distanceKm(first.lon, first.lat, s.g.lon, s.g.lat) < 0.4).slice(0, 4).map((s) => s.g);
      // The other stops of that name, farther than the first's few: named, not left unsaid (« La Montagne » gave Montagne
      // 16ème alone, with Montagne 17ème and others there too: audit of the AI tools, 20/11/2026).
      const autres = top.filter((x) => !groups.includes(x.g)).slice(0, 5).map((x) => x.g);
      if (best === words.length) return { groups, near: [], ...(autres.length ? { autres } : {}) };
      const place = resolvePlace(asked);
      const at = place?.correspondance === "exacte" ? place.lieu : undefined;
      // At the place named (« plage de Boucan Canot », the stop Boucan Canot): that place's stop.
      if (at && distanceKm(first.lon, first.lat, at.lon, at.lat) <= FAR_FROM_PLACE_KM) return { groups, near: [] };
      const near = at ? nearStops(at.lon, at.lat, reseau) : [];
      if (near.length) return { groups: near.map((x) => x.g), near };
      // A word of a place the stop stands in is no word it lacks: « Trou d'Eau, La Saline » is the stop Trou d'eau, at
      // La Saline les Bains, which its name does not say.
      const around = new Set(placesNear(first.lon, first.lat, FAR_FROM_PLACE_KM).flatMap((p) => transit.expand(p.nom).split(" ")));
      const manque = words.filter((w) => !matches(first, w) && !around.has(w));
      return manque.length ? { groups, near: [], manque } : { groups, near: [] };
    }
  }
  const small = smallNetwork({ reseau, commune, words });
  if (small.length) return { groups: small, near: [] };
  const place = resolvePlace(asked) ?? (commune ? resolvePlace(commune) : null);
  if (!place) return { groups: [], near: [] };
  const near = nearStops(place.lieu.lon, place.lieu.lat, reseau);
  return { groups: near.map((x) => x.g), near };
}

/** The stop groups nearest a place: within 600 m, else the 3 nearest within 2 km. */
export function nearStops(lon: number, lat: number, reseau?: string): { g: transit.StopGroup; m: number }[] {
  const all = transit.GROUPS.filter((g) => !reseau || g.reseau === reseau)
    .map((g) => ({ g, m: distanceKm(lon, lat, g.lon, g.lat) * 1000 }))
    .filter((x) => x.m <= 2000)
    .sort((a, b) => a.m - b.m);
  const close = all.filter((x) => x.m <= 600);
  return (close.length ? close : all).slice(0, 3);
}

export const clock = (s: number) => heure(Math.floor((((s % 86400) + 86400) % 86400) / 60));
/**
 * « 07:05 », or « demain 05:51 » for a departure after midnight: a time of a list of departures, with its minutes even
 * on the hour (« demain 05:00 » beside « demain 05:15 »), as on the stop's page (web/domains.ts listClock()).
 */
const hm = (s: number) => {
  const m = Math.floor((((s % 86400) + 86400) % 86400) / 60);
  return `${s >= 86400 ? "demain " : ""}${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
/** « à 07:05 », « à 06:00 » beside « à 05:30 » (the kit: in a list, every time with its minutes), « demain à 05:51 ». */
const atTime = (s: number) => `${s >= 86400 ? "demain " : ""}à ${hm(s % 86400)}`;
const minutes = (d: Departure) => Math.max(0, Math.round(expected(d) / 60));
/** « dans 4 min », « dans 1 h 19 », « dans 11 h 15 » (format.ts `delai`). */
const wait = delai;

/** Local day as YYYYMMDD and Monday-first weekday, `back` days before `now`. */
function day(now: Date, back = 0) {
  const d = new Date(now.getTime() + 4 * 3600_000 - back * 86_400_000);
  return { ymd: Number(d.toISOString().slice(0, 10).replace(/-/g, "")), weekday: (d.getUTCDay() + 6) % 7 };
}

export interface Departure {
  /** Seconds from now, as scheduled. */
  in: number;
  /** Seconds after today's local midnight, as scheduled. */
  at: number;
  route: number;
  headsign: string;
  reseau: string;
  arret: string;
  /** The GTFS trip and the stop (island-wide index), which the real-time feed knows them by. */
  trip: string;
  stop: number;
  /** Its pattern (island-wide index): where the trip comes from and goes. */
  pattern: number;
  /** This stop is the first of its trip: its bus waits there, and does not leave early. */
  premier?: boolean;
  /** The day of its service (YYYYMMDD): yesterday's for a bus after midnight. */
  jour?: number;
  /** From the real-time feed: seconds late (early when negative) at this stop, or that the bus will not stop. */
  retard?: number;
  supprime?: boolean;
  /** The feed's time for it was doubtful (`credible`), and is left out: its timetable is shown, without its bus. */
  douteux?: boolean;
  /** Where its bus is, when it sends its position. */
  bus?: BusPosition;
}

/** Seconds from now until the bus is expected: the real-time feed's time when there is one. */
const expected = (d: Departure) => d.in + (d.retard ?? 0);
/**
 * The time the feed announces, seconds after midnight. Within a minute of the timetable, the timetable's: the feed
 * counts seconds (13:53:47 for 13:54:19), and cut to the minute a bus 13 s early was said a minute early (audit of
 * 04/11/2026). Times are cut to the minute, never rounded up: a bus is never said later than it may come.
 */
const announced = (d: Departure) => (Math.abs(d.retard ?? 0) < 60 ? d.at : d.at + d.retard!);
/** The delay in whole minutes, as the difference of the two times shown (« 21:05 », « 21:07 »): never at odds with them. */
const delayMinutes = (d: Departure) => Math.floor(announced(d) / 60) - Math.floor(d.at / 60);

type Moment = { secs: number; days: readonly (readonly [{ ymd: number; weekday: number }, number])[] };
type Pass = { stop: number; pattern: number; offset: number };

/** Seconds since local midnight, and yesterday's, today's and tomorrow's services with their shift. */
function moment(now: Date): Moment {
  const local = new Date(now.getTime() + 4 * 3600_000);
  const secs = local.getUTCHours() * 3600 + local.getUTCMinutes() * 60 + local.getUTCSeconds();
  return { secs, days: [[day(now), 0], [day(now, 1), 86400], [day(now, -1), -86400]] };
}

const byStop = (groups: transit.StopGroup[]) => new Map(groups.flatMap((g) => g.ids.map((id) => [id, g] as const)));

/**
 * How far back a departure is looked for: a minute, or for a network with a real-time feed as long as a delay is
 * believed (`credible`). A bus 22 minutes late was left out before the feed was read, and the next one, 38 minutes
 * later, given instead (Alternéo LI2 at the Gare de Saint-Pierre, audit of 04/11/2026). `applyRealtime` keeps only
 * the buses still to come.
 */
const lookBack = (net: string) => (transit.NETWORKS[net]?.temps_reel ? LATE_MAX : 60);

/** Only the patterns that may stop here in these hours are read: a bus station has hundreds, a few run now. */
const passing = (pass: Pass[], stopGroup: Map<number, transit.StopGroup>, horizon: number, { secs, days }: Moment) =>
  pass.filter((p) => {
    const g = stopGroup.get(p.stop);
    return g !== undefined && days.some(([d, shift]) => transit.mayRun(p.pattern, p.offset, g.reseau, d.ymd, d.weekday, secs - lookBack(g.reseau) + shift, secs + horizon + shift));
  });

/** Within this time, the same trip at two of the stops asked is one departure. */
const SAME_TRIP_S = 15 * 60;

function listed(pass: Pass[], pats: Map<number, transit.Pattern>, stopGroup: Map<number, transit.StopGroup>, horizon: number, { secs, days }: Moment): Departure[] {
  const out: Departure[] = [];
  for (const p of pass) {
    const pat = pats.get(p.pattern);
    const g = stopGroup.get(p.stop);
    if (!pat || !g) continue;
    for (const [service, start, trip] of pat.trips) {
      const t = start + p.offset;
      for (const [d, shift] of days) {
        const dt = t - shift - secs;
        if (dt >= -lookBack(g.reseau) && dt <= horizon && transit.serviceRuns(g.reseau, service, d.ymd, d.weekday)) {
          // A terminus named after its bay: « Gare Routière Du Tampon Quai Q » is the bus station.
          out.push({ in: dt, at: t - shift, route: pat.route, headsign: pat.headsign.replace(/\s+quai\s+\S+$/i, ""), reseau: g.reseau, arret: g.nom, trip, stop: p.stop, pattern: p.pattern, jour: d.ymd, ...(transit.ENDS[p.pattern]?.[1] === p.stop ? { premier: true } : {}) });
        }
      }
    }
  }
  return onceEach(out);
}

/** Both poles of a stop, or two copies of a trip, give the same departure once; and one trip at two of the stops asked. */
export function onceEach(out: Departure[]): Departure[] {
  // Both poles of a stop, or two copies of a trip, give the same departure once.
  const seen = new Set<string>();
  const trips = new Map<string, number>();
  return [...out]
    .sort((a, b) => a.in - b.in)
    .filter((d) => {
      const k = `${d.route}|${d.headsign}|${d.at}`;
      if (seen.has(k)) return false;
      seen.add(k);
      // One trip at two stops of the place (Cilaos Ville, then Alsace Corré 40 m on: one bus 60 said twice, audit of the
      // AI tools, 20/11/2026): once, at the first. Twice an hour apart, a loop coming back, it stays twice.
      const at = trips.get(`${d.reseau}|${d.trip}|${d.jour}`);
      if (at !== undefined && Math.abs(d.at - at) <= SAME_TRIP_S) return false;
      trips.set(`${d.reseau}|${d.trip}|${d.jour}`, d.at);
      return true;
    });
}

/** Departures from these stops in the next `horizon` seconds, by yesterday's (after midnight), today's and tomorrow's services. */
/** The stops of these groups, as the passes are read for them. */
export const stopIds = (groups: transit.StopGroup[]) => [...byStop(groups).keys()];

export async function departures(groups: transit.StopGroup[], now: Date, horizon = 3 * 3600, read?: Pass[]): Promise<Departure[]> {
  const stopGroup = byStop(groups);
  const c = moment(now);
  const pass = passing(read ?? (await transit.passes([...stopGroup.keys()])), stopGroup, horizon, c);
  const pats = pass.length ? await transit.patterns([...new Set(pass.map((p) => p.pattern))]) : new Map<number, transit.Pattern>();
  return listed(pass, pats, stopGroup, horizon, c);
}

/**
 * The passes (by their stops, joined) and the patterns stationDepartures has read, for each database: one in the Worker's
 * isolate, which keeps the same from one request to the next (worker.ts), another in each test.
 */
const KEPT = new WeakMap<transit.TransitDb, { passes: Map<string, Pass[]>; patterns: Map<number, transit.Pattern> }>();

/**
 * At each of these stations, its departures in the next 3 hours, or in the next 20 when there are fewer than 3 (at
 * night), as `departures` gives them, read for all the stations at once: one read of the passes, one of the
 * patterns, and one more for the stations that look further. The bus stations of /bus and /trafic: 2 or 3
 * subrequests instead of 2 or 4 each. With each list, how far it looked (`horizon`, seconds).
 *
 * What it reads is kept for the isolate's database (`KEPT`): the passes and the patterns of the same stations do not
 * change before the next build of the timetables, which comes with a new deployment, so a new isolate. The copy of /bus,
 * made every 5 minutes, then reads them once, and only works out the departures of the moment.
 */
export async function stationDepartures(stations: transit.StopGroup[][], now: Date): Promise<{ departs: Departure[]; horizon: number }[]> {
  const c = moment(now);
  const stops = stations.map(byStop);
  const ids = [...new Set(stops.flatMap((m) => [...m.keys()]))];
  const db = contexte().bases?.transit;
  let kept = db && KEPT.get(db);
  if (db && !kept) KEPT.set(db, (kept = { passes: new Map(), patterns: new Map() }));
  const key = ids.join(",");
  const all = kept?.passes.get(key) ?? (await transit.passes(ids));
  kept?.passes.set(key, all);
  const pats = kept?.patterns ?? new Map<number, transit.Pattern>();
  const read = async (pass: Pass[]) => {
    const ids = [...new Set(pass.map((p) => p.pattern))].filter((id) => !pats.has(id));
    if (ids.length) for (const [id, pat] of await transit.patterns(ids)) pats.set(id, pat);
  };
  const near = stops.map((m) => passing(all, m, 3 * 3600, c));
  await read(near.flat());
  const lists = stops.map((m, i) => ({ departs: listed(near[i], pats, m, 3 * 3600, c), horizon: 3 * 3600 }));
  const far = new Map(lists.flatMap((l, i) => (l.departs.length < 3 ? [[i, passing(all, stops[i], 20 * 3600, c)] as const] : [])));
  await read([...far.values()].flat());
  for (const [i, pass] of far) lists[i] = { departs: listed(pass, pats, stops[i], 20 * 3600, c), horizon: 20 * 3600 };
  return lists;
}

/**
 * The real-time feeds of these networks that are recent and say something; a feed that fails, stopped or is empty is left
 * out. `behind`, for a robot: the feed already read, its refresh after the answer (gtfsrt.ts `realtimeKept`).
 */
export async function realtimeFeeds(nets: string[], cache: Cache, now: Date, behind?: (work: Promise<unknown>) => void): Promise<Map<string, rt.Realtime>> {
  const out = new Map<string, rt.Realtime>();
  await Promise.all(
    [...new Set(nets)].filter((n) => transit.NETWORKS[n]?.temps_reel).map(async (n) => {
      try {
        const c = behind ? await rt.realtimeKept(cache, n, now, behind) : await rt.realtime(cache, n);
        const f = c?.value;
        if (f && now.getTime() / 1000 - f.at < rt.MAX_AGE_SECONDS && (f.cancelled.length || f.alerts.length || f.vehicles?.length || Object.keys(f.trips).length)) out.set(n, f);
      } catch (err) {
        console.error(`source ${rt.SOURCE.id} (${n}) indisponible:`, why(err));
      }
    }),
  );
  return out;
}

/** The GTFS id of a stop or a line of a network with a real-time feed. */
const gtfsStop = (n: transit.Network, stop: number) => n.temps_reel!.arrets[stop - n.first_stop];
const gtfsRoute = (n: transit.Network, route: number) => n.temps_reel!.lignes[route - n.first_route];

/**
 * How far from its timetable a time of the feed is believed. A run half an hour early is not that run: the network has
 * given a second bus, close behind the first, the trip of the next run (Car Jaune, on 26/10/2026: the S3 of 11:32 at
 * Saint-Pierre announced at 10:37, its bus a few stops behind the one of 10:32). A false large delay makes one miss a
 * bus that comes on time, the worst for the rider: beyond 30 minutes late, it is believed only while a bus sends its
 * position under that trip, and never beyond an hour.
 */
const EARLY_MAX = 30 * 60;
const LATE_UNSEEN_MAX = 30 * 60;
const LATE_MAX = 60 * 60;
/** Whether a delay of the feed (seconds, early when negative) is believed, its trip's bus seen sending its position or not. */
const credible = (late: number, seen: boolean) => late >= -EARLY_MAX && late <= (seen ? LATE_MAX : LATE_UNSEEN_MAX);
/** The trips of a feed whose bus sends its position, at most 10 minutes old. */
const seenTrips = (f: rt.Realtime, t0: number) => new Set((f.vehicles ?? []).filter((v) => t0 - v.at <= POSITION_MAX_AGE).map((v) => v.trip));

/**
 * Still to come: by the feed's time when it gives one, else by the timetable, a minute's grace either way. A departure
 * looked for further back (`lookBack`) stays only when its bus is announced late enough to be still to come.
 */
const toCome = (d: Departure) => (d.retard !== undefined ? expected(d) : d.in) >= -60;

/** The departures with what the real-time feeds say about them, in the order the buses are now expected. */
export function applyRealtime(list: Departure[], feeds: Map<string, rt.Realtime>, now: Date): Departure[] {
  if (!feeds.size) return list.filter(toCome);
  const t0 = now.getTime() / 1000;
  const cancelled = new Map([...feeds].map(([n, f]) => [n, new Set(f.cancelled)]));
  const seen = new Map([...feeds].map(([n, f]) => [n, seenTrips(f, t0)]));
  return list
    .map((d) => {
      const f = feeds.get(d.reseau);
      if (!f) return d;
      if (cancelled.get(d.reseau)!.has(d.trip)) return { ...d, supprime: true };
      const v = f.trips[d.trip]?.[gtfsStop(transit.NETWORKS[d.reseau], d.stop)];
      if (v === undefined) return d;
      if (v === rt.SKIPPED) return { ...d, supprime: true };
      const late = v - (t0 + d.in);
      // At the first stop of its trip, the feed gives the waiting bus the time it is read at: a bus does not leave its
      // terminus early, and its next stop is announced on time (Alternéo, Gare du Tampon, audit of 04/11/2026: « 16 min
      // d'avance »). Its timetable is shown, its bus kept.
      if (!credible(late, seen.get(d.reseau)!.has(d.trip))) return { ...d, douteux: true };
      return d.premier && late < 0 ? d : { ...d, retard: Math.round(late) };
    })
    .filter(toCome)
    .sort((a, b) => expected(a) - expected(b));
}

/** Beyond this age, a bus's position is not given: it says where the bus was, not where it is. */
export const POSITION_MAX_AGE = 10 * 60;
/** Within this distance of a stop, a bus that names none is said to be near it. */
const NEAR_STOP_M = 500;

export interface BusPosition {
  /** « à l'arrêt Mairie (Le Tampon) », « arrive à … », « en route vers … », « près de … »; none far from any stop. */
  ou?: string;
  /** Always given: a position is only true at its time. */
  heure_de_la_position: string;
  lat: number;
  lon: number;
}

/** A network's stops by their GTFS id, which the feed's positions name them by; built once per network. */
const stopIndexes = new Map<string, Map<string, number>>();
function stopIndex(net: string, id: string): number | undefined {
  let m = stopIndexes.get(net);
  if (!m) {
    const n = transit.NETWORKS[net];
    m = new Map(n.temps_reel!.arrets.map((x, i) => [x, n.first_stop + i]));
    stopIndexes.set(net, m);
  }
  return m.get(id);
}

/** Where a bus is, in words: its stop and what it does there, else its network's stop nearest it. */
function whereIs(net: string, v: rt.Vehicle): string | undefined {
  const id = v.stop !== undefined ? stopIndex(net, v.stop) : undefined;
  if (id !== undefined) {
    const s = transit.stop(id);
    const at = `${s.nom} (${s.commune})`;
    return v.status === 1 ? `à l'arrêt ${at}` : v.status === 0 ? `arrive ${aLieu(at)}` : `en route vers ${at}`;
  }
  const near = nearStops(v.lon, v.lat, net)[0];
  return near && near.m <= NEAR_STOP_M ? `près ${deLieu(near.g.nom)} (${near.g.commune})` : undefined;
}

/** A bus's position as the tool gives it, with its time; undefined when it is more than 10 minutes old. */
function position(net: string, v: rt.Vehicle, now: Date): BusPosition | undefined {
  if (now.getTime() / 1000 - v.at > POSITION_MAX_AGE) return undefined;
  const ou = whereIs(net, v);
  return { ...(ou ? { ou } : {}), heure_de_la_position: clock(v.at + 4 * 3600), lat: Math.round(v.lat * 1e4) / 1e4, lon: Math.round(v.lon * 1e4) / 1e4 };
}

/** The departures whose bus sends its position, with it: the bus is on its way to the stop, or at it. */
export function withPositions(list: Departure[], feeds: Map<string, rt.Realtime>, now: Date): Departure[] {
  const byTrip = new Map([...feeds].flatMap(([net, f]) => (f.vehicles ?? []).map((v) => [`${net}|${v.trip}`, v] as const)));
  if (!byTrip.size) return list;
  return list.map((d) => {
    // The bus of a doubtful departure is another run's.
    const v = d.supprime || d.douteux ? undefined : byTrip.get(`${d.reseau}|${d.trip}`);
    const bus = v && position(d.reseau, v, now);
    return bus ? { ...d, bus } : d;
  });
}

/** The traffic alerts in force about these stops or the lines of these departures. */
export function alertsFor(groups: transit.StopGroup[], list: Departure[], feeds: Map<string, rt.Realtime>, now: Date, read: Pass[] = []) {
  const out: { reseau: string; lignes?: string[]; titre: string; detail?: string }[] = [];
  // The lines that stop there at any hour, from the passes already read: an alert names all of them that it is about,
  // not only those of the departures given (O2 at Barachois, 22/11/2026, missing from the commune's tile).
  const routes = [...new Set(read.map((p) => transit.ENDS[p.pattern]?.[0]).filter((r): r is number => r !== undefined))];
  for (const [net, f] of feeds) {
    const n = transit.NETWORKS[net];
    const stops = new Set(groups.filter((g) => g.reseau === net).flatMap((g) => g.ids.map((id) => gtfsStop(n, id))));
    // The lines of these departures and of the passes, by their GTFS id, with the name people know them by.
    const lines = new Map([...list.map((d) => d.route), ...routes].filter((r) => transit.ROUTES[r][0] === net).map((r) => [gtfsRoute(n, r), lineName(r).ligne]));
    for (const a of f.alerts) {
      if (!rt.active(a, now.getTime() / 1000) || out.some((x) => rt.alertKey(x.titre, x.detail) === rt.alertKey(a.titre, a.texte))) continue;
      const named = [...new Set(a.lignes.filter((x) => lines.has(x)).map((x) => lines.get(x)!))];
      if (named.length || a.arrets.some((x) => stops.has(x))) out.push({ reseau: n.nom, ...(named.length ? { lignes: named } : {}), titre: a.titre, detail: a.texte });
    }
  }
  return out;
}

/** How far back the media's headlines about the buses are given, and how many. */
const NEWS_HOURS = 12;
const NEWS_MAX = 3;
/** A headline about the buses of a commune, without naming the network (« des jets de projectiles sur les bus »). */
const BUS_WORDS = /\b(bus|autobus|navettes?|lignes?|reseaux? de transport|transports? en commun)\b/;

/**
 * The media's headlines of the last hours about these networks and lines, or about the buses of these communes, as
 * actualites read them (its copy only: nothing is read for it). A network without a feed says nothing of a run it
 * stops: on 04/11/2026 at 13:24, Freedom announced the last two runs of Estival's line 43 suspended at Saint-André,
 * which transports gave from the timetable (audit of 04/11/2026). A headline that names a line names one of these.
 */
export function busNews(fil: Fil | undefined, nets: string[], lines: string[], communes: string[], now: Date) {
  if (!fil) return [];
  const after = new Date(now.getTime() - NEWS_HOURS * 3600_000).toISOString();
  const names = [...new Set(nets)].map((n) => new RegExp(`\\b${normalize(transit.NETWORKS[n]?.nom ?? n).split(" ").join("\\s?")}\\b`));
  const wanted = new Set(lines.map((l) => normalize(l)));
  return fil.infos
    .filter((i) => i.publie >= after)
    .filter((i) => {
      const t = normalize(`${i.titre} ${i.resume ?? ""}`);
      const named = [...t.matchAll(/\blignes? ([a-z0-9]+)/g)].map((m) => m[1]);
      if (named.length && !named.some((l) => wanted.has(l))) return false;
      return names.some((re) => re.test(t)) || (i.communes.some((c) => communes.includes(c)) && BUS_WORDS.test(normalize(i.titre)));
    })
    .slice(0, NEWS_MAX)
    .map((i) => ({ titre: i.titre, media: i.media, heure: quand(i, now), lien: i.lien }));
}

/** « Dans les médias : « … » (Freedom, aujourd'hui à 13:24). », after the departures. */
const newsText = (news: ReturnType<typeof busNews>) =>
  news.length ? ` Dans les médias${NBSP}: ${news.map((x) => `«${NBSP}${x.titre}${NBSP}» (${x.media}, ${x.heure})`).join("\u00a0; ")}.` : "";

/** The news copy, when there is a cache: one read, never the media. */
async function newsCopy(cache?: Cache): Promise<Fil | undefined> {
  try {
    return cache ? (await cache.peek<Fil>(actuSource.KEY))?.value : undefined;
  } catch {
    // No headline is not a reason to fail the departures.
    return undefined;
  }
}

/** Up to `max` departures, no more than 3 per line and direction, so that every line shows. */
export function spread(list: Departure[], max = 12): Departure[] {
  const seen = new Map<string, number>();
  return list.filter((d) => {
    const k = `${d.route}|${d.headsign}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return n <= 3;
  }).slice(0, max);
}

/**
 * Minutes from now until which `kept` (from `spread`) holds every departure of `all`, a list `horizon` seconds long: the
 * horizon, or the first departure left out. A page past it no longer knows what leaves next (web/domains.ts `busOutran`).
 */
export const completeMinutes = (all: Departure[], kept: Departure[], horizon: number) =>
  Math.floor(Math.min(horizon, ...all.filter((d) => !kept.includes(d)).map((d) => d.in)) / 60);

export const lineName = (r: number) => {
  const [net, short, long] = transit.ROUTES[r];
  // Its long name as people read it, like its stops' (« Cambourg - Gare Saint-Benoît »); the short one as the network writes it.
  return { ligne: short || long, nom_ligne: short && long ? transit.stopName(long) : undefined, reseau: transit.NETWORKS[net]?.nom ?? net };
};

export interface DepartureRow {
  heure: string;
  dans_min: number;
  ligne: string;
  nom_ligne?: string;
  reseau: string;
  direction: string;
  arret: string;
  heure_annoncee?: string;
  retard_min?: number;
  temps_reel?: string;
}

/** A departure as the tool and the pages give it: the time of the timetable, and the one announced in real time. */
export const departureRow = (d: Departure): DepartureRow => ({
  heure: hm(d.at),
  dans_min: minutes(d),
  ...lineName(d.route),
  direction: d.headsign,
  arret: d.arret,
  ...(d.supprime ? { temps_reel: "ne passe pas à cet arrêt" } : d.retard !== undefined ? { heure_annoncee: hm(announced(d)), retard_min: delayMinutes(d) } : {}),
});

export const TRIP_PATH = "/bus/trajet";
/**
 * The page of a departure's trip (web/trajet.ts): its pattern and its stop numbered within its network, and the day of
 * its service with `withDay`. A departure listed by a page, within the 20 hours to come, goes without its day: the trip's
 * page then reads yesterday's run while it is still on the road, today's, or the next one (tripRun), which is the one
 * listed, no bus of the island running 4 hours. Its address then stays the same from one day to the next. A dated
 * address for each day, which robots.txt forbids, made thousands of them that Google found every week (2 318 « Bloquée
 * par robots.txt » in the Search Console on 19/11/2026): the day stays only in a journey searched for another day than
 * today (tools/itineraire.ts), whose trip the page could not find without it. A dated address still opens its day.
 */
export function tripPath(d: Departure, withDay = true): string | undefined {
  const n = transit.NETWORKS[d.reseau];
  if (!n || d.jour === undefined) return undefined;
  const stop = d.stop - n.first_stop;
  return `${TRIP_PATH}/${d.reseau}/${d.pattern - n.first_pattern}/${encodeURIComponent(d.trip)}?${withDay ? `jour=${d.jour}&` : ""}arret=${stop}#arret-${stop}`;
}

/** A departure as the pages keep it: the tool's row, and the page of its trip, without its day (tripPath). */
export type PageRow = DepartureRow & { trajet?: string };
// `now` is kept for the callers: the row no longer depends on the day it is made.
export const pageRow = (_now?: Date) => (d: Departure): PageRow => {
  const trajet = tripPath(d, false);
  return { ...departureRow(d), ...(trajet ? { trajet } : {}) };
};

/** « à l'heure », « 5 min de retard », « 2 min d'avance ». */
// the validated words, the participle agreeing with the noun before it.
const delayText = (m: number) => (m === 0 ? "à l'heure, annoncé en direct" : m > 0 ? `retard de ${fr(m)} min annoncé en direct` : `avance de ${fr(-m)} min annoncée en direct`);

/** The departure as the tool gives it, with where its trip comes from and goes, and where its bus is. */
const toolRow = (d: Departure) => ({ ...departureRow(d), ...endsOf(d), ...(d.bus ? { position_du_bus: d.bus } : {}) });

/** Where a departure's trip comes from and goes: the first and last stops of its pattern. */
function endsOf(d: Departure): { origine: string; terminus: string } | undefined {
  const e = transit.ENDS[d.pattern];
  return e ? { origine: transit.stop(e[1]).nom, terminus: transit.stop(e[2]).nom } : undefined;
}

const said = (d: Departure) =>
  `${lineName(d.route).ligne} vers ${d.headsign} ` +
  (d.supprime
    ? `${atTime(d.at)} : ne passe pas à cet arrêt (annoncé en direct par le réseau)`
    : d.retard !== undefined
      ? `${atTime(announced(d))} (${wait(minutes(d))}, ${delayText(delayMinutes(d))})`
      : `${atTime(d.at)} (${wait(minutes(d))})`) +
  (d.bus?.ou ? `, position du bus à ${d.bus.heure_de_la_position} : ${d.bus.ou}` : "");

const STOP_HELP = "Donner le nom de l'arrêt et sa commune (« Gare routière, Saint-Pierre », « Mairie, Le Tampon »), ou un lieu proche.";

/** The departures at these stops, of these lines only when given, with the real-time feeds: what a stop's answer shows. */
async function stopDepartures(groups: transit.StopGroup[], now: Date, cache: Cache | undefined, keep?: (d: Departure) => boolean) {
  // The passes read once: for the departures, near and far, and for the lines the alerts name, as the stop's page does.
  const read = await transit.passes(stopIds(groups));
  let list = await departures(groups, now, 3 * 3600, read);
  if (keep) list = list.filter(keep);
  if (list.length < 3) {
    list = await departures(groups, now, 20 * 3600, read);
    if (keep) list = list.filter(keep);
  }
  const feeds = cache ? await realtimeFeeds(groups.map((g) => g.reseau), cache, now) : new Map<string, rt.Realtime>();
  list = applyRealtime(list, feeds, now);
  const shown = withPositions(spread(list), feeds, now);
  return { shown, feeds, read, alertes: alertsFor(groups, shown, feeds, now, read), live: [...new Set(shown.filter((d) => d.retard !== undefined || d.supprime || d.bus).map((d) => transit.NETWORKS[d.reseau].nom))] };
}

const timetables = (live: string[], feeds: Map<string, rt.Realtime>) => {
  const at = [...feeds.values()].reduce((m, f) => Math.max(m, f.at), 0);
  return live.length
    ? `${live.join(", ")} : heures annoncées en direct par le réseau (flux de ${localTime(new Date(at * 1000)).split(" ")[1]}) quand le bus y figure\u00a0; sinon horaires théoriques, sans les retards ni les déviations`
    : "théoriques, publiés par chaque réseau : retards, suppressions et déviations ne sont pas pris en compte";
};

/** Where to ask a network (a school bus, a lost item, a fare): its information line and its site, as its own site gives them. */
export interface ContactReseau {
  /** The line's name on the site (« Allo Carsud », « Service clients »), when it has one. */
  service?: string;
  telephone?: string;
  site: string;
  /** No number on its site: its contact form and its sales points. */
  formulaire?: string;
  points_info?: string;
  /** The page of the network's site that gives them. */
  source: string;
}
/** The day they were read on each network's site. */
export const CONTACTS_RELEVES_LE = "15/12/2026";
/** By network (src/transit/network.json): read on each network's own site, the page in `source`. */
export const CONTACTS: Record<string, ContactReseau> = {
  carjaune: { site: "https://www.carjaune.re", formulaire: "https://www.carjaune.re/fr/demandes-et-reclamations/14/Contact", points_info: "https://www.carjaune.re/fr/nos-points-infovente/177", source: "https://www.carjaune.re/fr/contactez-nous/8" },
  citalis: { telephone: "0800 655 655", site: "https://www.citalis.re", source: "https://www.citalis.re/" },
  papang: { telephone: "0800 655 655", site: "https://www.citalis.re", source: "https://www.citalis.re/" },
  karouest: { telephone: "0800 605 605", site: "https://www.karouest.re", source: "https://www.karouest.re/" },
  alterneo: { telephone: "0810 34 33 42", site: "https://www.alterneo.re", source: "https://www.alterneo.re/fr/contactez-nous/14/Contact" },
  carsud: { service: "Allo Carsud", telephone: "02 62 22 11 00", site: "https://www.carsud.re", source: "https://www.carsud.re/fr/contactez-nous/14/Contact" },
  estival: { service: "Service clients", telephone: "0692 911 974", site: "https://www.estival.re", source: "https://www.estival.re/" },
};
/** « carsud.re »: a site as people say it. */
export const siteDit = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
/** A network's contact, as the tool gives it. */
const informations = (net: string) => {
  const c = CONTACTS[net];
  if (!c) return undefined;
  return {
    ...(c.telephone ? { telephone: c.service ? `${c.service} : ${c.telephone}` : c.telephone } : { telephone: "aucun numéro sur le site du réseau : formulaire en ligne et points Info/Vente" }),
    site: c.site,
    ...(c.formulaire ? { formulaire: c.formulaire } : {}),
    ...(c.points_info ? { points_info: c.points_info } : {}),
    source: `${c.source}, relevé le ${CONTACTS_RELEVES_LE}`,
  };
};

const networksOf = (nets: string[]) =>
  [...new Set(nets)].map((n) => ({ nom: transit.NETWORKS[n].nom, exploitant: transit.NETWORKS[n].exploitant, horaires_valables_jusqu_au: transit.publishedUntil(n), informations: informations(n) }));

/**
 * Where a family asks for school transport: each intercommunality runs its own, with its own registration and its own
 * number, which is not always its bus network's.
 */
export interface GuichetScolaire {
  nom: string;
  communes: string[];
  telephone: string;
  /** What to press once the line answers. */
  touche?: string;
  /** Its registration, or the page that leads to it. */
  page: string;
  /** The page that gives the number. */
  source: string;
}
/** The day they were read. */
export const SCOLAIRE_RELEVE_LE = "16/12/2026";
/** North, West, South, East: read on the intercommunality's own site, its registration's or its network's. */
export const SCOLAIRE: GuichetScolaire[] = [
  { nom: "CINOR", communes: ["Saint-Denis", "Sainte-Marie", "Sainte-Suzanne"], telephone: "02 62 92 49 35", page: "https://cinor.montransportscolaire.net/transcol/web/", source: "https://cinor.montransportscolaire.net/transcol/web/contact" },
  { nom: "Territoire de l'Ouest (TCO)", communes: ["La Possession", "Le Port", "Saint-Paul", "Les Trois-Bassins", "Saint-Leu"], telephone: "0800 605 605", touche: "puis touche 2", page: "https://www.karouest.re/fr/inscription-aux-transports-scolaires-20262027/1011", source: "https://www.karouest.re/fr/inscription-aux-transports-scolaires-20262027/1011/le-n-vert-votre-meilleur-allie-pour-finaliser-lins/20178" },
  { nom: "CIVIS", communes: ["Les Avirons", "L'Étang-Salé", "Saint-Louis", "Cilaos", "Saint-Pierre", "Petite-Île"], telephone: "0810 34 33 42", page: "https://www.alterneo.re/fr/transports-scolaires/36", source: "https://www.alterneo.re/fr/transports-scolaires/36" },
  { nom: "CASUD", communes: ["Le Tampon", "Entre-Deux", "Saint-Joseph", "Saint-Philippe"], telephone: "0800 000 253", page: "https://www.casud.re/au-quotidien/se-deplacer/le-transport-scolaire", source: "https://casud.montransportscolaire.net/transcol/web/contact" },
  { nom: "CIREST", communes: ["Saint-André", "Salazie", "Bras-Panon", "Saint-Benoît", "La Plaine-des-Palmistes", "Sainte-Rose"], telephone: "0263 150 150", page: "https://cirest.montransportscolaire.net/transcol/web/", source: "https://cirest.montransportscolaire.net/transcol/web/contact" },
];
/** Said on /bus and by the tool. */
export const SCOLAIRE_DIT = "Chaque intercommunalité organise le transport scolaire de ses communes, avec ses propres inscriptions\u00a0: pour un circuit, un horaire ou une carte, c'est elle qu'il faut contacter.";
const scolaireRow = (g: GuichetScolaire) => ({
  intercommunalite: g.nom,
  communes: g.communes.join(", "),
  telephone: g.touche ? `${g.telephone}, ${g.touche}` : g.telephone,
  inscription: g.page,
  source: `${g.source}, relevé le ${SCOLAIRE_RELEVE_LE}`,
});

// « transport scolaire », « cars scolaires à Saint-Leu »: never a stop's name (« Groupe scolaire… »).
const SCOLAIRE_ASKED = /\b(?:transports?|bus|cars?|ramassages?) scolaires?\b/i;
/** The desks of school transport, when they are what is asked: the one of the commune named, else the five. */
function scolaireAnswer(q: string) {
  if (!SCOLAIRE_ASKED.test(q)) return undefined;
  const rest = q.replace(SCOLAIRE_ASKED, " ").replace(/^[\s,:]*(?:(?:à|a|au|aux|de|du|des|pour)\s+)?/i, "").trim();
  const commune = rest ? resolvePlace(rest)?.lieu.commune : undefined;
  const one = commune ? SCOLAIRE.find((g) => g.communes.includes(commune)) : undefined;
  const rows = (one ? [one] : SCOLAIRE).map(scolaireRow);
  return text({
    resume: one ? `Transport scolaire, ${commune} : ${one.nom}, ${rows[0].telephone}. Inscription : ${one.page}` : SCOLAIRE_DIT,
    a_savoir: one ? SCOLAIRE_DIT : undefined,
    transport_scolaire: rows,
    // `page`, which the answer's `lien` cites (citer.ts): a `lien` written here would be a second key of that name.
    page: `${SITE_URL}/bus#h-scolaire`,
  });
}

/** The words between a trip's start and its end (« Trou d'Eau vers Saint-Pierre »), the apostrophe written either way. */
const TRIP_WORDS = new Set(["vers", "jusqu'à", "jusqu'au", "jusqu'a", "→", "->"]);

/** « de Saint-Denis à l'aéroport »: a trip only when both ends are found, « à » also says a stop's commune. */
const LOOSE_WORDS = new Set(["à", "a", "au", "aux"]);

/**
 * A trip asked in place of a stop: its start and its end, searched as the page /bus/itineraire does
 * (tools/itineraire.ts). « de A à B » is `loose`: « à » also says a stop's commune (« de l'arrêt Mairie à Saint-Pierre »),
 * so it is a trip only when both its ends are found.
 */
export function tripAsked(asked: string): { de: string; a: string; loose?: true } | undefined {
  const words = asked.replaceAll("\u2019", "'").trim().split(/\s+/);
  let i = words.findIndex((w, k) => k > 0 && k < words.length - 1 && TRIP_WORDS.has(w.toLowerCase()));
  const from = /^(de|depuis)$/i.test(words[0]);
  // « au » and « aux » keep their article in the end: « au Tampon » is « Le Tampon ».
  const loose = i < 0 && from ? words.findIndex((w, k) => k > 1 && k < words.length - 1 && LOOSE_WORDS.has(w.toLowerCase())) : -1;
  if (i < 0) i = loose;
  if (i < 0) return undefined;
  const start = from && i > 1 ? 1 : 0;
  // The commas around a part (« Trou d'Eau, La Saline, vers… »), without a regular expression.
  const tidy = (x: string[]) => {
    let t = x.join(" ");
    while (t.startsWith(",")) t = t.slice(1).trimStart();
    while (t.endsWith(",")) t = t.slice(0, -1).trimEnd();
    return t;
  };
  const de = tidy(words.slice(start, i));
  const article = { au: "Le ", aux: "Les " }[words[i].toLowerCase()] ?? "";
  const a = tidy(words.slice(i + 1));
  return de && a ? { de, a: article + a, ...(loose >= 0 ? { loose: true as const } : {}) } : undefined;
}

const tripPage = ({ de, a }: { de: string; a: string }) => `${SITE_URL}${ITINERAIRE_PATH}?de=${encodeURIComponent(de)}&a=${encodeURIComponent(a)}`;

/**
 * A trip asked: the journeys of today from now, direct or with one change, from the timetables of every network (three
 * reads of the database, five when the next three hours have none), or, when an end is not found or the search is too
 * wide, or none is found, why, to say first before the departures at its start.
 */
async function tripAnswer(trip: { de: string; a: string }, now: Date): Promise<{ answer: ReturnType<typeof text> } | { why: string; missing?: true }> {
  const r = await tripSearch({ de: trip.de, a: trip.a, jour: "", heure: "", arrivee: false }, now);
  const page = tripPage(trip);
  const link = `La page Trajet en bus de rundata.re cherche un trajet sur les horaires de tous les réseaux de l'île${NBSP}: ${page}. Donner ce lien à l'utilisateur.`;
  const missing = [!r.de ? `Départ non trouvé${NBSP}: «${NBSP}${trip.de}${NBSP}».` : "", !r.a ? `Arrivée non trouvée${NBSP}: «${NBSP}${trip.a}${NBSP}».` : ""].filter(Boolean);
  if (missing.length) return { why: `${missing.join(" ")} ${link}`, missing: true };
  if (r.indisponible || !r.search) return { why: `Les horaires ne répondent pas pour chercher le trajet. ${link}` };
  if (r.search.trop_large) return { why: `Trop d'arrêts et de lignes au départ ou à l'arrivée pour chercher le trajet${NBSP}: préciser l'arrêt ou le quartier. ${link}` };
  const head = `Trajets en bus ${endSaid(r.de!, false)} ${endSaid(r.a!, true)}, ${r.quand}`;
  // None direct or with one change: maybe with two, which the search does not look for; the departures at the start then.
  if (!r.search.trajets.length) return { why: `${head}. ${[noneSaid(r), ...(r.fermetures ?? []).map((f) => f.phrase), link].join(" ")}` };
  const trajets = r.search.trajets.map(journeyRow);
  const resume = `${head}, d'après les horaires prévus par les réseaux${NBSP}: ${trajets.length} trouvé${trajets.length > 1 ? "s" : ""}, le premier part à ${trajets[0].depart} et arrive à ${trajets[0].arrivee}.`;
  return {
    answer: text({
      ...(r.fin || r.fermetures ? { avertissement: [...(r.fin ? [missingTrips(r.fin)] : []), ...(r.fermetures ?? []).map((f) => f.phrase)].join(" ") } : {}),
      resume,
      trajets,
      page,
      ...([r.de!, r.a!].some((e) => e.sorte === "commune") ? { note: "Une commune donnée seule vaut ses principaux arrêts : préciser l'arrêt pour un quartier." } : {}),
      horaires: timetables([], new Map()),
      sources: credits([transit.SOURCE]),
    }),
  };
}

export async function transports(asked: string | undefined, ligne: string | undefined, now = new Date(), cache?: Cache) {
  const q = asked?.trim() ?? "";
  // A boat to Mauritius has no timetable to look for: the answer is that there is none.
  if (asksCrossing(q)) return text({ resume: FERRY.outil });
  // School transport: who runs it, and the number to call.
  const scolaire = scolaireAnswer(q);
  if (scolaire) return scolaire;
  if (!transit.enabled()) {
    return { ...text({ erreur: "Les horaires de bus ne sont disponibles que sur le serveur en ligne (https://rundata.re/mcp)." }), isError: true };
  }
  // Nothing asked (22/11/2026, an index of tools trying each one): what to give, and where the networks are, not an error.
  if (!q && !ligne?.trim()) {
    return text({ resume: `Donner un arrêt, un lieu ou une ligne pour ses prochains départs. Les réseaux de l'île et les départs des gares routières\u00a0: ${SITE_URL}/bus.`, conseil: STOP_HELP, reseaux: networksOf(Object.keys(transit.NETWORKS)), transport_scolaire: SCOLAIRE.map(scolaireRow) });
  }
  try {
    if (ligne?.trim()) {
      const answer = await lineAnswer(ligne.trim(), q, now, cache);
      if (answer) return answer;
      if (!q) {
        rienTrouve("transports");
        return text({ resume: `Aucune ligne « ${ligne} » dans les horaires publiés des réseaux de La Réunion.`, conseil: "Donner le nom de la ligne comme le réseau l'écrit (« S1 », « O1X », « 2 ») et son réseau (« Car Jaune »).", sources: credits([transit.SOURCE]) });
      }
    }
    // A trip: its journeys; else the departures at its start, after why and the page that searches it.
    const trip = tripAsked(q);
    if (trip) {
      const found = await tripAnswer(trip, now);
      if ("answer" in found) return found.answer;
      // « de A à B » with an end not found: a stop and its commune, as before.
      if (!(trip.loose && found.missing)) return await stopAnswer(trip.de, ligne?.trim() || undefined, now, cache, findStops(trip.de), undefined, found.why);
    }
    return await stopAnswer(q, ligne?.trim() || undefined, now, cache);
  } catch (err) {
    console.error(`source ${transit.SOURCE.id} indisponible:`, why(err));
    return { ...text({ erreur: "Les horaires de bus ne répondent pas pour le moment.", conseil: "Réessayer dans un instant." }), isError: true };
  }
}

/** Within this distance of a stop no bus serves, the stops that are served are given instead. */
const SERVED_NEAR_M = 600;

/**
 * The stops served nearest these ones, up to 3 within 600 m: a stop of the network's list that no trip of its
 * timetables stops at (Alternéo's « Mairie de Saint Pierre », audit of 04/11/2026: « Lourdes » at 99 m and « Mail » at
 * 189 m are served). One read of the passes of the 6 nearest.
 */
async function servedNear(dead: transit.StopGroup[]): Promise<{ g: transit.StopGroup; m: number }[]> {
  const [lon, lat] = [dead[0].lon, dead[0].lat];
  const close = transit.GROUPS.filter((g) => !dead.includes(g))
    .map((g) => ({ g, m: distanceKm(lon, lat, g.lon, g.lat) * 1000 }))
    .filter((x) => x.m <= SERVED_NEAR_M)
    .sort((a, b) => a.m - b.m)
    .slice(0, 6);
  if (!close.length) return [];
  const served = new Set((await transit.passes(close.flatMap((x) => x.g.ids))).map((p) => p.stop));
  return close.filter((x) => x.g.ids.some((id) => served.has(id))).slice(0, 3);
}

/** Said first: a stop found on some words only may be in another commune than the one meant. */
const missingWords = (asked: string, where: string, manque: string[]) =>
  `Aucun arrêt n'a tous les mots de «${NBSP}${asked}${NBSP}»${NBSP}: ${where}, sans «${NBSP}${manque.join(" ")}${NBSP}». Le dire à l'utilisateur, et vérifier la commune.`;

const stopWhere = (g: transit.StopGroup) => `${g.nom} (${g.commune}, ${transit.NETWORKS[g.reseau]?.nom ?? g.reseau})`;

/** The next departures at the stops a question names, or near the place it names. */
async function stopAnswer(asked: string, ligne: string | undefined, now: Date, cache?: Cache, found = findStops(asked), mort?: transit.StopGroup[], trajet?: string) {
  const { groups, near, manque, autres } = found;
  const first = trajet ? { trajet_en_bus: trajet } : {};
  if (!groups.length) {
    rienTrouve("transports");
    return text({ ...first, resume: `Aucun arrêt de bus trouvé pour « ${asked} ».`, conseil: STOP_HELP, sources: credits([transit.SOURCE]) });
  }
  const { shown, feeds, alertes, live, read: passes } = await stopDepartures(groups, now, cache);
  // No departure at all: a stop no trip of the timetables stops at is said so, and the served stops nearest it given.
  const read = !shown.length ? passes : undefined;
  if (read && !read.length && !mort) {
    const alt = await servedNear(groups);
    if (alt.length) return stopAnswer(asked, ligne, now, cache, { groups: alt.map((x) => x.g), near: alt, manque }, groups, trajet);
    return text({
      ...first,
      ...(manque?.length ? { avertissement: missingWords(asked, groups.map(stopWhere).join(", "), manque) } : {}),
      resume: `${groups.length > 1 ? "Les arrêts" : "L'arrêt"} ${groups.map(stopWhere).join(", ")} n'${groups.length > 1 ? "ont" : "a"} aucun passage dans les horaires publiés, et aucun arrêt desservi n'est à moins de ${SERVED_NEAR_M} m.`,
      conseil: STOP_HELP,
      sources: credits([transit.SOURCE]),
    });
  }
  // A stop named has its page: `page`, which `lien` and the résumé's source cite, is the one that gathers the departures
  // given when the stops found share it, else the first stop's, each stop then with its own. A place, or the stops served
  // nearest a stop with no bus, keep /bus.
  const pages = !near.length && !mort ? groups.map((g) => transit.pageOfStop(g.ids[0])) : [];
  const shared = pages[0] && pages.every((q) => q?.slug === pages[0]!.slug);
  const urlOf = (q: transit.StopPage) => `${SITE_URL}/bus/arret/${q.slug}`;
  const stops = groups.map((g, i) => ({
    nom: g.nom,
    commune: g.commune,
    reseau: transit.NETWORKS[g.reseau]?.nom ?? g.reseau,
    distance_m: near.find((x) => x.g === g) ? Math.round(near.find((x) => x.g === g)!.m / 10) * 10 : undefined,
    ...(!shared && pages[i] ? { lien: `${urlOf(pages[i]!)}?ref=mcp` } : {}),
  }));
  const where = stops.map((s) => `${s.nom} (${s.commune}, ${s.reseau})`).join(", ");
  const page = transit.pageOfStop(groups[0].ids[0]);
  const proches = page ? transit.pagesNear(page).map(({ page: q, m }) => ({ nom: q.nom, commune: q.commune, distance_m: Math.round(m / 10) * 10 })) : [];
  // Nothing left today: whether anything of the stop runs today at all, which reads its passes again.
  const off = shown.every((d) => d.at >= 86400) ? await quiet(groups, where, feeds, now, cache, read) : undefined;
  const told = new Set(off?.alertes?.map((a) => rt.alertKey(a.titre, a.detail)));
  const others = alertes.filter((a) => !told.has(rt.alertKey(a.titre, a.detail)));
  // After the stop's opening, which says where and by what, the departures alone.
  const next = shown.length
    ? (off ? `Prochains départs${NBSP}: ` : `Prochains départs ${aLieu(where)}, d'après ${live.length ? "les annonces en direct des réseaux et " : ""}les horaires publiés${NBSP}: `) + shown.slice(0, 5).map(said).join("\u00a0; ") + "." +
      (others.length ? ` Info trafic : ${[...new Set(others.map((a) => `${a.lignes ? `ligne ${a.lignes.join(", ")}, ` : ""}${alertWords(a)}`))].join("\u00a0; ")}.` : "")
    : off ? "" : `Aucun départ prévu dans les prochaines heures ${aLieu(where)}, d'après les horaires publiés.`;
  const dead = mort
    ? `${mort.length > 1 ? "Les arrêts" : "L'arrêt"} ${mort.map(stopWhere).join(", ")} n'${mort.length > 1 ? "ont" : "a"} aucun passage dans les horaires publiés${NBSP}: voici les arrêts desservis les plus proches, ${near.map((x) => `${x.g.nom} à ${Math.round(x.m / 10) * 10}${NBSP}m`).join(", ")}.`
    : undefined;
  const news = busNews(await newsCopy(cache), groups.map((g) => g.reseau), [...new Set(shown.map((d) => lineName(d.route).ligne))], groups.map((g) => g.commune), now);
  const fermetures = closures(groups.map((g) => g.reseau), now);
  // Beside the other networks' departures; a stop with none left to give has just said it (quiet()).
  const fin = off?.fin ? undefined : endedHere(groups, now);
  const resume = [dead, off?.text, ...fermetures.map((f) => f.phrase), next, fin].filter(Boolean).join(" ") + newsText(news);
  const used = live.length > 0 || alertes.length > 0 || !!off?.alertes;
  return text({
    ...first,
    // Said first: a stop found on some words only may be in another commune than the one meant.
    ...(manque?.length ? { avertissement: missingWords(asked, mort ? mort.map(stopWhere).join(", ") : where, manque) } : {}),
    resume,
    ...(pages[0] ? { page: urlOf(pages[0]) } : {}),
    arrets: stops,
    // A stop named: the stops nearest it, as its page links them (web/arret.ts), never itself.
    ...(!near.length && !mort && proches.length ? { arrets_proches: proches } : {}),
    ...(near.length && !mort
      ? { note: `Arrêts les plus proches de « ${asked} » : préciser le nom de l'arrêt pour un résultat exact.` }
      : autres?.length
        ? { note: `D'autres arrêts répondent à «${NBSP}${asked}${NBSP}»${NBSP}: ${autres.map((g) => `${g.nom} (${g.commune})`).join(", ")}. Préciser le nom de l'arrêt pour leurs départs.` }
        : {}),
    ...(ligne ? { ligne_introuvable: `Aucune ligne « ${ligne} » dans les horaires publiés : tous les départs sont donnés.` } : {}),
    departs: shown.map(toolRow),
    ...(fermetures.length ? { fermetures: fermetures.map((f) => f.lien) } : {}),
    ...(alertes.length || off?.alertes ? { info_trafic: untold([...(off?.alertes ?? []), ...others], resume) } : {}),
    ...(news.length ? { dans_les_medias: news } : {}),
    horaires: timetables(live, feeds),
    reseaux: networksOf(groups.map((g) => g.reseau)),
    sources: credits([transit.SOURCE, ...(used ? [rt.SOURCE] : []), ...(news.length ? [actuSource.SOURCES.medias] : [])]),
  });
}

const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
type Day = ReturnType<typeof day>;
/** « dimanche 25 octobre », « dimanche 1er novembre ». */
export const dayName = (d: Day) => `${WEEKDAYS[d.weekday]} ${d.ymd % 100 === 1 ? "1er" : d.ymd % 100} ${MONTHS[(Math.floor(d.ymd / 100) % 100) - 1]}`;
const iso = (d: Day) => `${Math.floor(d.ymd / 10000)}-${String(Math.floor(d.ymd / 100) % 100).padStart(2, "0")}-${String(d.ymd % 100).padStart(2, "0")}`;

const netOf = (pattern: number) => transit.ROUTES[transit.ENDS[pattern][0]][0];
/**
 * For a day after the end of the published timetables of every network of these patterns (transit.publishedUntil(): the
 * end their GTFS gives, else the last date of their calendars): the sentence that says so, since the bundle then has no
 * departure to give. Estival published its 2026 timetables only on 27/01/2026; until the next ones, never a departure
 * guessed from the year before.
 */
export function timetablesEnded(patterns: number[], d: Day): string | undefined {
  const nets = [...new Set(patterns.map(netOf))];
  const said = nets.every((n) => endedBefore(n, d.ymd)) ? endedSaid(nets) : undefined;
  return said && `${said}${NBSP}: aucun départ n'est donné au-delà`;
}

/** The last day of a network's published timetables when it is before this day, YYYYMMDD. */
function endedBefore(net: string, ymd: number): number | undefined {
  const end = Number(transit.publishedUntil(net)) || 0;
  return end && end < ymd ? end : undefined;
}

/**
 * Of these networks, those whose published timetables end before the day, in the words of timetablesEnded(): a trip
 * searched that day (tools/itineraire.ts) has none of their buses, while the other networks' are still there. A network
 * whose calendars only leave that day out (CarSud on the 1st of January) is not one of them.
 */
export const networksEnded = (nets: string[], ymd: number): string | undefined => endedSaid(nets.filter((n) => endedBefore(n, ymd)));

/** The stops within this many metres of each other are one place: one « Y aller » (web/arret.ts), one stop several networks share. */
export const SAME_STOP_M = 50;

/**
 * How far a stop of a network past its timetables is still said beside another's departures (endedHere()): wider than
 * one place, as the station of Saint-Benoît has Car Jaune's and Estival's stops 70 m apart, that of Saint-Paul Car
 * Jaune's and Kar'Ouest's 81 m. At 100 m, five more pages than at SAME_STOP_M say it; the next stops are at 134 m and
 * 145 m (counted on 01/01/2027). Under the 111 m of placesOf()'s comparison by latitude.
 */
export const ENDED_NEAR_M = 100;

/** Where each network's stops are, kept: /bus looks beside each of its stations. Compared by latitude first (0.001° is 111 m). */
const places = new Map<string, [number, number][]>();
function placesOf(net: string): [number, number][] {
  let v = places.get(net);
  if (!v) places.set(net, (v = transit.GROUPS.filter((g) => g.reseau === net).map((g) => [g.lon, g.lat])));
  return v;
}

/**
 * At these stops, the networks whose published timetables have ended, as a sentence of its own: another network's
 * departures, given alone, would read as all there is (the station of Saint-André on 01/01/2027: Car Jaune's, and
 * nothing of Estival's). A network counts when one of its stops is there or near it (ENDED_NEAR_M).
 */
export function endedHere(groups: transit.StopGroup[], now: Date): string | undefined {
  const { ymd } = day(now);
  const ended = Object.keys(transit.NETWORKS).filter((n) => endedBefore(n, ymd));
  if (!ended.length) return undefined;
  const beside = (n: string) => placesOf(n).some(([lon, lat]) => groups.some((g) => Math.abs(g.lat - lat) < 0.001 && distanceKm(g.lon, g.lat, lon, lat) * 1000 <= ENDED_NEAR_M));
  const said = endedSaid(ended.filter((n) => groups.some((g) => g.reseau === n) || beside(n)));
  return said && `${said[0].toUpperCase()}${said.slice(1)}.`;
}

/** The sentence, each network with its own last day. */
function endedSaid(nets: string[]): string | undefined {
  if (!nets.length) return undefined;
  const byEnd = new Map<number, string[]>();
  for (const n of nets) {
    const end = Number(transit.publishedUntil(n));
    byEnd.set(end, [...(byEnd.get(end) ?? []), transit.NETWORKS[n].nom]);
  }
  const said = [...byEnd].sort(([a], [b]) => a - b).map(([last, names], i) => {
    const y = Math.floor(last / 10000), m = Math.floor(last / 100) % 100, j = last % 100;
    const end: Day = { ymd: last, weekday: (new Date(Date.UTC(y, m - 1, j)).getUTCDay() + 6) % 7 };
    const of = names.map((n) => (/^[AEIOUÉ]/i.test(n) ? `d'${n}` : `de ${n}`)).join(", ").replace(/, ([^,]+)$/, " et $1");
    return `${i ? `ceux ${of}` : `les horaires publiés ${of} s'arrêtent`} au ${dayName(end)} ${y}`;
  });
  return `${said.join(", ")}, et rundata.re n'a pas encore trouvé ceux d'après`;
}

/**
 * The closures announced by these networks (transit.FERMETURES), from their announcement to their last day, in words:
 * before, a traveller plans; during, the timetables' departures are not given. The shuttles are not in the timetables.
 */
export function closures(nets: string[], now: Date): { phrase: string; lien: string; commencee: boolean }[] {
  const today = day(now).ymd;
  return [...new Set(nets)].flatMap((net) => {
    const f = transit.FERMETURES[net];
    if (!f || f.au < today) return [];
    const on = (ymd: number) => dayName({ ymd, weekday: weekdayOf(ymd) });
    const soon = today < f.du;
    return [{
      phrase: `Le téléphérique Papang ${soon ? "sera" : "est"} fermé du ${on(f.du).replace(/ \S+$/, "")} au ${on(f.au)} ${Math.floor(f.au / 10000)} inclus, pour sa maintenance. Des navettes de bus Citalis ${soon ? "desserviront" : "desservent"} ses cinq stations. Reprise prévue le ${on(addDays(f.au, 1))} à partir de 06:00, sous réserve de la fin des travaux.`,
      lien: f.lien,
      commencee: !soon,
    }];
  });
}

/** Whether a trip of this pattern runs on that day, by the services in the bundle. */
const runsOn = (pattern: number, d: Day) => transit.servicesOf(pattern).some((sv) => transit.serviceRuns(netOf(pattern), sv, d.ymd, d.weekday));

/** A holiday named by its date only (« 11 novembre ») would say the date twice. */
const DATE_ONLY = /^\d{1,2}(?:er)? \p{L}+$/u;
const NBSP = "\u00a0";

/**
 * What the timetables say beside a day with no departure, never as its cause: a public holiday (the State's calendar),
 * with its name unless it is only a date; a weekday they run on no week of the published timetables; else nothing. A day
 * past the end of the published timetables says that first.
 */
async function offDay(patterns: number[], d: Day, cache?: Cache): Promise<{ ferme: true } | { fin: string } | { ferie: string } | { weekday: true } | undefined> {
  // Closed by the network's own announcement (closures()), which its timetables do not know.
  if (patterns.length && patterns.every((p) => transit.closedOn(netOf(p), d.ymd))) return { ferme: true };
  // Past the published timetables, before a holiday: the 1st of January is both, and the end is why.
  const fin = timetablesEnded(patterns, d);
  if (fin) return { fin };
  if (cache) {
    try {
      const name = (await holidays(cache, Math.floor(d.ymd / 10000))).value[iso(d)];
      if (name) return { ferie: DATE_ONLY.test(name) ? "jour férié" : `jour férié (${name})` };
    } catch (err) {
      console.error("jours fériés indisponibles :", why(err));
    }
  }
  // The same weekday on the other weeks, a year on each side: the services' own dates bound the published timetables.
  const others = Array.from({ length: 104 }, (_, i) => ({ ymd: addDays(d.ymd, 7 * (i < 52 ? i - 52 : i - 51)), weekday: d.weekday }));
  return others.some((w) => patterns.some((p) => runsOn(p, w))) ? undefined : { weekday: true };
}

/** A date or a time in a network's words: « 11 janvier », « 15/11/2026 », « 14h00 », « 1er », « lundi ». */
const WHEN = /\b\d{1,2}(?:er)?\s+(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)|\b\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?\b|\b\d{1,2}\s?(?:h|:)\s?(?:\d{2})?\b|\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?\b/i;

/**
 * An alert as a sentence cites it, in its network's words, without the last full stop: its title, and its full text when
 * it says when (« le lundi 11 janvier 2027 de 11h00 à 12h00 »), which the title leaves out: « Arrêt "St-Gilles les
 * Bains" non desservi » alone, ten days before, read as a stop closed now (01/01/2027). The text alone when it says the
 * title again. No date is worked out here: what the network does not say is not said.
 */
export function alertWords(a: { titre: string; detail?: string }): string {
  const bare = (s: string) => s.trim().replace(/\.$/, "");
  const [titre, detail] = [bare(a.titre), bare(a.detail ?? "")];
  if (!detail || !WHEN.test(detail)) return titre;
  const has = new Set(normalize(detail).split(" "));
  return normalize(titre).split(" ").every((w) => has.has(w)) ? detail : `${titre}${NBSP}: ${detail}`;
}

/** The live alerts in force about these lines, by network, the network's words quoted: « Info trafic de Car Jaune (flux de 07:29) : « … ». ». */
function linesAlerts(routes: number[], feeds: Map<string, rt.Realtime>, now: Date, words = alertWords) {
  const alertes: { reseau: string; lignes: string[]; titre: string; detail?: string }[] = [];
  const said: string[] = [];
  for (const [net, f] of feeds) {
    const n = transit.NETWORKS[net];
    const mine = routes.filter((r) => transit.ROUTES[r][0] === net);
    const names = new Map(mine.map((r) => [gtfsRoute(n, r), lineName(r).ligne]));
    const found = f.alerts.filter((a) => rt.active(a, now.getTime() / 1000) && a.lignes.some((x) => names.has(x)))
      .filter((a, i, all) => all.findIndex((b) => rt.alertKey(b.titre, b.texte) === rt.alertKey(a.titre, a.texte)) === i);
    if (!found.length) continue;
    for (const a of found) alertes.push({ reseau: n.nom, lignes: [...new Set(a.lignes.filter((x) => names.has(x)).map((x) => names.get(x)!))], titre: a.titre, ...(a.texte ? { detail: a.texte } : {}) });
    said.push(`Info trafic de ${n.nom} (flux de ${localTime(new Date(f.at * 1000)).split(" ")[1]})${NBSP}: ${[...new Set(found.map((a) => `«${NBSP}${words({ titre: a.titre, detail: a.texte })}${NBSP}»`))].join(`${NBSP}; `)}.`);
  }
  return { alertes, text: said.join(" ") };
}

/**
 * The opening of a line's answer on a day it does not run: the fact, then what the timetables say beside it, else, for a
 * date its network's calendar leaves out, the network's live alert about the line when its feed has one.
 */
async function notToday(line: string, net: string, routes: number[], patterns: number[], d: Day, now: Date, cache?: Cache) {
  const head = `Ligne ${line}${NBSP}: aucun départ aujourd'hui, ${dayName(d)}`;
  const off = await offDay(patterns, d, cache);
  // closures() says why, after it.
  if (off && "ferme" in off) return { text: `${head}.` };
  if (off && "fin" in off) return { text: `${head}${NBSP}: ${off.fin}.` };
  if (off && "ferie" in off) return { text: `${head}, ${off.ferie}, d'après les horaires publiés.` };
  const weekday = WEEKDAYS[d.weekday];
  if (off) return { text: `${head}. D'après les horaires publiés, elle ne circule pas le ${weekday}.` };
  const feeds = cache && transit.NETWORKS[net].temps_reel ? await realtimeFeeds([net], cache, now) : new Map<string, rt.Realtime>();
  const { alertes, text: told } = linesAlerts(routes, feeds, now);
  return {
    text: `${head}, d'après les horaires publiés, alors qu'elle circule le ${weekday} les autres semaines. ${told || `Les horaires ne disent pas pourquoi${NBSP}: voir l'info trafic du réseau.`}`,
    ...(alertes.length ? { alertes } : {}),
  };
}

/** YYYYMMDD plus `n` days. */
function addDays(ymd: number, n: number): number {
  const t = Date.UTC(Math.floor(ymd / 10000), (Math.floor(ymd / 100) % 100) - 1, ymd % 100) + n * 86_400_000;
  return Number(new Date(t).toISOString().slice(0, 10).replace(/-/g, ""));
}

/**
 * For a stop with nothing of it running today: the fact, then what the timetables say beside it for all its lines, else
 * the live alerts about them. Undefined when some of it runs today.
 */
async function quiet(groups: transit.StopGroup[], where: string | undefined, feeds: Map<string, rt.Realtime>, now: Date, cache?: Cache, read?: Pass[]): Promise<{ text: string; fin?: true; alertes?: ReturnType<typeof linesAlerts>["alertes"] } | undefined> {
  const ids = groups.flatMap((g) => g.ids);
  const pats = [...new Set((read ?? (await transit.passes(ids))).map((p) => p.pattern))];
  const today = day(now);
  if (!pats.length || pats.some((p) => runsOn(p, today))) return undefined;
  // A stop's page names the stop in its title: its sentence starts with the fact.
  const head = where ? `Arrêt${groups.length > 1 ? "s" : ""} ${where}${NBSP}: aucun départ aujourd'hui, ${dayName(today)}` : `Aucun départ aujourd'hui, ${dayName(today)}`;
  const off = await offDay(pats, today, cache);
  if (off && "ferme" in off) return { text: `${head}.` };
  if (off && "fin" in off) return { text: `${head}${NBSP}: ${off.fin}.`, fin: true };
  if (off && "ferie" in off) return { text: `${head}, ${off.ferie}, d'après les horaires publiés.` };
  if (off) return { text: `${head}. D'après les horaires publiés, aucune des lignes qui le desservent ne circule le ${WEEKDAYS[today.weekday]}.` };
  // A stop's page lists the alerts whole under that sentence (web/domains.ts `alertList`): their titles there.
  const { alertes, text: told } = linesAlerts([...new Set(pats.map((p) => transit.ENDS[p][0]))], feeds, now, where ? alertWords : ({ titre }) => alertWords({ titre }));
  return { text: `${head}, d'après les horaires publiés.${told ? ` ${told}` : ""}`, ...(alertes.length ? { alertes } : {}) };
}

const TRANCHES: [number, number, string][] = [
  [0, 9 * 3600, "avant 9 h"],
  [9 * 3600, 12 * 3600, "9 h à 12 h"],
  [12 * 3600, 16 * 3600, "12 h à 16 h"],
  [16 * 3600, 19 * 3600, "16 h à 19 h"],
  [19 * 3600, 48 * 3600, "après 19 h"],
];

/** « Environ toutes les N min »: to the nearest 5 minutes, and to the minute under 5: the cable car's one a minute is not one every 5. */
export function everyMin(first: number, last: number, departures: number): number {
  const gap = (last - first) / (departures - 1);
  return gap < 4.5 * 60 ? Math.max(1, Math.round(gap / 60)) : Math.max(5, Math.round(gap / 300) * 5);
}

/** A day's departures in a few figures: how many, the first, the last, and by part of the day how often. */
function daySummary(starts: number[]) {
  const t = [...new Set(starts)].sort((a, b) => a - b);
  if (!t.length) return { nombre: 0 };
  return {
    nombre: t.length,
    premier: clock(t[0]),
    dernier: clock(t[t.length - 1]),
    par_tranche: TRANCHES.flatMap(([from, to, tranche]) => {
      const x = t.filter((s) => s >= from && s < to);
      if (!x.length) return [];
      // How often, from three departures on: between two, the gap says nothing of a rhythm.
      const every = x.length > 2 ? everyMin(x[0], x[x.length - 1], x.length) : undefined;
      return [{ tranche, departs: x.length, ...(every ? { environ_toutes_les_min: every } : {}) }];
    }),
  };
}

/** The hour a question asks about (« après 17 h », « vers 7h30 »), in seconds after midnight. */
function hourAsked(asked: string): number | undefined {
  const m = /(?:^|\D)([01]?\d|2[0-3]) ?h ?([0-5]\d)?(?!\d)/i.exec(asked);
  return m ? Number(m[1]) * 3600 + Number(m[2] ?? 0) * 60 : undefined;
}

/** The network a question or a line's name names (« S1 car jaune »). */
function networkIn(s: string): string | undefined {
  const q = ` ${transit.expand(s)} `;
  return NETWORK_WORDS.find(([re]) => re.test(q))?.[1];
}

/**
 * The lines `ligne` names (« S1 », « ligne O1X », « S1 Car Jaune »), within `reseau` when given. A network of one line
 * named alone is that line: « Papang », « le téléphérique », whose line its network calls « PAP1 ».
 */
export function linesNamed(ligne: string, reseau?: string): number[] {
  const { reseau: dit, reste } = networkSaid(ligne);
  const l = reste.replace(/^\s*ligne\s+/, "").trim();
  if (dit && l.split(" ").every((w) => !w || FILLER.has(w))) {
    const its = transit.ROUTES.flatMap(([net], i) => (net === dit ? [i] : []));
    if (its.length === 1) return its;
  }
  if (!l) return [];
  const all = transit.ROUTES.map((r, i) => [r, i] as const).filter(([[net]]) => !reseau || net === reseau);
  const exact = all.filter(([[, short]]) => transit.expand(short) === l);
  return (exact.length ? exact : all.filter(([[, , long]]) => l.length >= 4 && transit.expand(long).includes(l))).map(([, i]) => i);
}

/** Up to how many of a line's patterns have their stops read: one per first stop, last stop and headsign, the busiest. */
const STOPS_READ = 12;
/** Within this distance, a stop of the line serves the place asked about. */
const SERVES_M = 600;

/**
 * A line: its stops in order, direction by direction; its departures of the day, summed up; at a place asked about,
 * whether it stops there, else its nearest stop, and the next departures there. Undefined when no line has that name.
 */
/**
 * A line's day, as the tool and its page (web/ligne.ts) tell it: the day shown, today or else the next one the line runs
 * in the two weeks to come (`ahead` days on, 14 when none), and each of its directions (at most four) with its stops in
 * order and the starts of its trips that day. `hour`: the departures after it, one by one, in each direction.
 */
export async function lineDay(routes: number[], now: Date, hour?: number) {
  const net = transit.ROUTES[routes[0]][0];
  const pats = routes.flatMap(transit.patternsOf);
  // The day shown: today, else the next day the line runs.
  const today = day(now);
  let ahead = 0;
  let d = today;
  while (ahead < 14 && !pats.some((p) => runsOn(p, d))) d = { ymd: addDays(today.ymd, ++ahead), weekday: (today.weekday + ahead) % 7 };
  // None in two weeks: past the published timetables, `fin` says so.
  if (ahead === 14) return { net, pats, today, d, ahead, fin: timetablesEnded(pats, today) };
  const running = pats.filter((p) => runsOn(p, d));
  const rows = await transit.patterns(running);
  const tripsOn = (p: number) => (rows.get(p)?.trips ?? []).filter(([sv]) => transit.serviceRuns(net, sv, d.ymd, d.weekday));
  // One pattern per first stop, last stop and headsign, the one with the most trips that day: its stops stand for the others'.
  const combo = (p: number) => `${transit.ENDS[p][1]}|${transit.ENDS[p][2]}|${rows.get(p)?.headsign ?? ""}`;
  const best = new Map<string, number>();
  for (const p of running) {
    const b = best.get(combo(p));
    if (b === undefined || tripsOn(p).length > tripsOn(b).length) best.set(combo(p), p);
  }
  const reps = [...best.values()].sort((a, b) => tripsOn(b).length - tripsOn(a).length).slice(0, STOPS_READ);
  const stopsOf = await transit.patternStops(reps);
  // Directions: the network's when it gives them, else one per terminus.
  const dir = (p: number) => {
    const sens = stopsOf?.get(p)?.sens;
    return sens != null ? `s${sens}` : transit.stop(transit.ENDS[p][2]).nom;
  };
  const repOf = new Map([...best].map(([k, p]) => [k, p]));
  const dirs = [...new Set(reps.map(dir))];
  const sens = dirs.slice(0, 4).map((key) => {
    const mine = reps.filter((p) => dir(p) === key);
    const main = [...mine].sort((a, b) => (stopsOf?.get(b)?.stops.length ?? 0) - (stopsOf?.get(a)?.stops.length ?? 0) || tripsOn(b).length - tripsOn(a).length)[0];
    const members = running.filter((p) => { const r = repOf.get(combo(p)); return r !== undefined && dir(r) === key; });
    const starts = members.flatMap((p) => tripsOn(p).map(([, start]) => start));
    const ends = (p: number) => `${transit.stop(transit.ENDS[p][1]).nom} → ${transit.stop(transit.ENDS[p][2]).nom}`;
    const variants = mine.filter((p) => ends(p) !== ends(main)).map((p) => `${ends(p)} (${tripsOn(p).length} départ${tripsOn(p).length > 1 ? "s" : ""})`);
    const list = stopsOf?.get(main)?.stops.map(([id]) => transit.stop(id));
    return {
      main,
      list,
      starts,
      names: list?.map((x) => x.nom),
      out: {
        direction: ends(main),
        ...(list ? { nombre_arrets: list.length, arrets: byCommune(list) } : {}),
        ...(variants.length ? { autres_parcours: variants } : {}),
        departs_du_jour: daySummary(starts),
        ...(hour !== undefined ? { departs_apres_l_heure_demandee: [...new Set(starts)].sort((a, b) => a - b).filter((t) => t >= hour).slice(0, 8).map(clock) } : {}),
      } as Record<string, unknown>,
    };
  });
  // The way back by the same stops is said, not listed again.
  if (sens.length === 2 && sens[0].names && sens[1].names && reversed(sens[0].names, sens[1].names)) {
    sens[1].out.arrets = "les mêmes arrêts, dans l'ordre inverse";
  }
  return { net, pats, today, d, ahead, running, rows, stopsOf, sens };
}

async function lineAnswer(ligne: string, asked: string, now: Date, cache?: Cache) {
  let routes = linesNamed(ligne, networkIn(`${asked} ${ligne}`));
  let nets = [...new Set(routes.map((r) => transit.ROUTES[r][0]))];
  if (nets.length > 1 && asked) {
    // Several networks have a line of that name: the one with a stop at the place asked about.
    const there = findStops(asked).groups.map((g) => g.reseau).find((n) => nets.includes(n));
    if (there) routes = routes.filter((r) => transit.ROUTES[r][0] === there);
    nets = [...new Set(routes.map((r) => transit.ROUTES[r][0]))];
  }
  if (!routes.length) return undefined;
  if (nets.length > 1) {
    return text({
      resume: `Plusieurs réseaux ont une ligne « ${ligne} » : ${routes.map((r) => `${lineName(r).ligne}${lineName(r).nom_ligne ? ` (${lineName(r).nom_ligne})` : ""}, ${lineName(r).reseau}`).join("\u00a0; ")}.`,
      conseil: `Préciser le réseau (« ${ligne} Car Jaune ») ou un arrêt de la ligne.`,
      sources: credits([transit.SOURCE]),
    });
  }
  const net = nets[0];
  const name = lineName(routes[0]);
  const said_line = `${name.ligne}${name.nom_ligne ? ` (${name.nom_ligne})` : ""}, ${name.reseau}`;
  // Its page, for the lines that have one (web/ligne.ts).
  const page = lineOfRoutes(routes);
  const hour = hourAsked(asked);
  const day_ = await lineDay(routes, now, hour);
  const { pats, today, d, ahead } = day_;
  const fermetures = closures([net], now);
  const closed = fermetures.map((f) => ` ${f.phrase}`).join("");
  const annonces = fermetures.length ? { fermetures: fermetures.map((f) => f.lien) } : {};
  if (!day_.sens) {
    const fin = "fin" in day_ ? day_.fin : undefined;
    return text({ resume: fin ? `Ligne ${said_line}${NBSP}: ${fin}.` : `La ligne ${said_line} n'a aucun départ dans les deux semaines qui viennent${closed ? `.${closed}` : ", d'après les horaires publiés."}`, ...annonces, reseaux: networksOf([net]), sources: credits([transit.SOURCE]) });
  }
  // Past the two weeks without a departure, the line's day is all there.
  const { running, rows, stopsOf, sens } = day_ as Required<typeof day_>;
  const off = ahead ? await notToday(`${name.ligne} (${[name.nom_ligne, name.reseau].filter(Boolean).join(", ")})`, net, routes, pats, today, now, cache) : undefined;
  let resume = off
    ? `${off.text}${closed} Prochaine journée de service, ${dayName(d)}\u00a0: `
    : `Ligne ${said_line}, d'après les horaires publiés : `;
  resume += sens.map(({ out }) => {
    const s = out.departs_du_jour as ReturnType<typeof daySummary>;
    const range = s.nombre ? `${off ? "" : ","} de ${s.premier} à ${s.dernier}` : "";
    return `${out.direction}${out.nombre_arrets ? `, ${out.nombre_arrets} arrêts` : ""}, ${s.nombre} départ${s.nombre > 1 ? "s" : ""}${off ? "" : " aujourd'hui"}${range}`;
  }).join("\u00a0; ") + "." + (off ? "" : closed);
  if (!stopsOf) resume += " La liste de ses arrêts n'est pas disponible pour le moment.";

  // Its buses on the road now, when the network's feed gives their positions: by their trip, which says the direction,
  // else by their line. A network that sends none says nothing.
  let buses: (BusPosition & { vers?: string })[] | undefined;
  if (!ahead && cache && transit.NETWORKS[net].temps_reel) {
    const f = (await realtimeFeeds([net], cache, now)).get(net);
    if (f?.vehicles?.length) {
      const patternOf = new Map(running.flatMap((p) => (rows.get(p)?.trips ?? []).map(([, , trip]) => [trip, p] as const)));
      const ids = new Set(routes.map((r) => gtfsRoute(transit.NETWORKS[net], r)));
      buses = f.vehicles
        .filter((v) => patternOf.has(v.trip) || (v.route !== undefined && ids.has(v.route)))
        .flatMap((v) => {
          const pos = position(net, v, now);
          const p = patternOf.get(v.trip);
          return pos ? [{ ...(p !== undefined ? { vers: transit.stop(transit.ENDS[p][2]).nom } : {}), ...pos }] : [];
        })
        .sort((a, b) => (a.vers ?? "").localeCompare(b.vers ?? "", "fr"))
        .slice(0, 20);
      resume += buses.length
        ? ` En ce moment, ${buses.length} bus de la ligne ${buses.length > 1 ? "donnent leur" : "donne sa"} position : ` +
          buses.slice(0, 4).map((b) => `${b.vers ? `vers ${b.vers}, ` : ""}${b.ou ?? "loin de tout arrêt"} à ${b.heure_de_la_position}`).join("\u00a0; ") + "."
        : " Aucun bus de la ligne ne donne sa position en ce moment, ce qui ne veut pas dire qu'aucun ne circule.";
    }
  }

  // A place asked about: the line's stop there, else its nearest one, and the next departures there.
  let place: Record<string, unknown> | undefined;
  let shownAt: Awaited<ReturnType<typeof stopDepartures>> | undefined;
  // The place, without the hour asked about (« Manapany après 17 h »).
  const where = asked.replace(/(?:après|apres|avant|vers|à partir de|a partir de|dès|des)?\s*(?:^|\b)([01]?\d|2[0-3]) ?h ?([0-5]\d)?(?!\d)/gi, " ").trim();
  if (where && !ahead) {
    const lineStops = stopsOf ? [...new Set([...stopsOf.values()].flatMap((x) => x.stops.map(([id]) => id)))] : [];
    const found = findStops(where);
    let groups: transit.StopGroup[] = [];
    if (lineStops.length) {
      // A name two places share: the one the line stops at, « Bancoul » of the cable car, 600 m from the buses' « Bancoul ».
      const named = [...found.groups, ...namedStops(where)].find((g) => g.ids.some((id) => lineStops.includes(id)));
      const at = named ?? found.groups[0] ?? (() => { const r = resolvePlace(where); return r ? { lon: r.lieu.lon, lat: r.lieu.lat } : undefined; })();
      if (at) {
        const nearest = lineStops.map((id) => ({ s: transit.stop(id), m: named?.ids.includes(id) ? 0 : distanceKm(at.lon, at.lat, transit.stop(id).lon, transit.stop(id).lat) * 1000 })).sort((a, b) => a.m - b.m)[0];
        const serves = nearest.m <= SERVES_M;
        const g = transit.GROUPS.find((x) => x.ids.includes(nearest.s.id));
        if (g) groups = [g];
        const dist = nearest.m < 1000 ? `${Math.round(nearest.m / 10) * 10} m` : `${fr(Math.round(nearest.m / 100) / 10)} km`;
        place = { arret: nearest.s.nom, commune: nearest.s.commune, dessert_le_lieu_demande: serves, ...(nearest.m ? { distance_du_lieu_demande: dist } : {}) };
        resume += serves
          ? ` Elle s'arrête ${aLieu(nearest.s.nom)} (${nearest.s.commune})${nearest.m ? `, à ${dist} de « ${where} »` : ""}.`
          : ` Elle ne passe pas à « ${where} » : son arrêt le plus proche est ${nearest.s.nom} (${nearest.s.commune}), à ${dist}.`;
      }
    } else {
      groups = found.groups.filter((g) => g.reseau === net);
    }
    if (groups.length) {
      shownAt = await stopDepartures(groups, now, cache, (x) => routes.includes(x.route));
      if (shownAt.shown.length) resume += ` Prochains départs ${aLieu(groups[0].nom)}${NBSP}: ${shownAt.shown.slice(0, 4).map(said).join("\u00a0; ")}.`;
    }
  }
  const used = !!buses?.length || !!off?.alertes || (!!shownAt && (shownAt.live.length > 0 || shownAt.alertes.length > 0));
  const news = busNews(await newsCopy(cache), [net], [name.ligne], place ? [String(place.commune)] : [], now);
  resume += newsText(news);
  return text({
    resume,
    ligne: name,
    ...(page ? { page: `${SITE_URL}${LINE_PATH}/${page.slug}` } : {}),
    ...annonces,
    jour: dayName(d),
    sens: sens.map((x) => x.out),
    ...(buses?.length ? { bus_en_circulation: buses } : {}),
    ...(stopsOf ? {} : { note: "Liste des arrêts indisponible pour le moment : seuls les terminus et les horaires sont donnés." }),
    ...(place ? { arret: place } : {}),
    ...(shownAt?.shown.length ? { departs: shownAt.shown.map(toolRow) } : {}),
    ...(shownAt?.alertes.length ? { info_trafic: untold(shownAt.alertes, resume) } : off?.alertes ? { info_trafic: untold(off.alertes, resume) } : {}),
    ...(news.length ? { dans_les_medias: news } : {}),
    ...(hour === undefined ? { detail: "Les heures de départ une par une : redemander avec l'heure voulue (« après 17 h »)." } : {}),
    horaires: shownAt ? timetables(shownAt.live, shownAt.feeds) : timetables([], new Map()),
    reseaux: networksOf([net]),
    sources: credits([transit.SOURCE, ...(used ? [rt.SOURCE] : []), ...(news.length ? [actuSource.SOURCES.medias] : [])]),
  });
}

/**
 * The alerts for `info_trafic`, without the title of those the summary already says: their network's full text stays,
 * with its dates (« le 15/11/2026 de 14h00 à 19h00 »). The title alone is kept where it is all there is.
 */
export const untold = <A extends { titre: string; detail?: string }>(alertes: A[], resume: string) =>
  alertes.map((a) => (a.detail && resume.includes(alertWords(a)) ? (({ titre: _, ...rest }) => rest)(a) : a));

/** A line's stops by commune, in their order: « Saint-Joseph : Église Vincendo, Gare de St-Joseph ». */
function byCommune(list: transit.Stop[]): string[] {
  const out: { commune: string; noms: string[] }[] = [];
  for (const x of list) {
    const last = out[out.length - 1];
    if (last?.commune === x.commune) {
      if (last.noms[last.noms.length - 1] !== x.nom) last.noms.push(x.nom);
    } else out.push({ commune: x.commune, noms: [x.nom] });
  }
  return out.map((c) => `${c.commune} : ${c.noms.join(", ")}`);
}

/** Whether a direction's stops are the other's backwards, nine in ten at least. */
function reversed(a: string[], b: string[]): boolean {
  if (Math.abs(a.length - b.length) > Math.max(1, a.length / 10)) return false;
  const back = new Set(b);
  return a.filter((x) => back.has(x)).length >= 0.9 * a.length && a[0] === b[b.length - 1] && a[a.length - 1] === b[0];
}

export interface TripStop {
  id: number;
  nom: string;
  commune: string;
  /** As scheduled, in ms since 1970. */
  at: number;
  /** As the real-time feed expects it, in ms since 1970. */
  annonce?: number;
  /** The real-time feed says the bus will not stop there. */
  saute?: boolean;
}

export interface TripRun {
  reseau: string;
  ligne: string;
  nom_ligne?: string;
  nom_reseau: string;
  /** Its first stop, and the way it shows (its headsign). */
  origine: string;
  direction: string;
  /** The day of its service (YYYYMMDD). */
  jour: number;
  /** Its stops in order; undefined when the database does not have them (`transit.patternStops`). */
  arrets?: TripStop[];
  /** First and last time of the trip, in ms since 1970, as scheduled: what the page says without its stops. */
  depart: number;
  arrivee?: number;
  /**
   * Where its network has a real-time feed: whether the feed speaks of this run (only while it is on the road), or
   * speaks of it with only times too far from its timetable to be believed (`credible`), and the feed's time.
   */
  direct?: { etat: "suivi" | "absent" | "ecarte"; flux: number } | { etat: "muet" };
  /** The real-time feed says the trip will not run. */
  supprime?: boolean;
}

/** Local midnight of a day YYYYMMDD, in ms since 1970. */
const midnight = (ymd: number) => Date.UTC(Math.floor(ymd / 10000), (Math.floor(ymd / 100) % 100) - 1, ymd % 100) - 4 * 3600_000;
const weekdayOf = (ymd: number) => (new Date(midnight(ymd) + 4 * 3600_000).getUTCDay() + 6) % 7;
/** Within this much of its times, a trip is the one the real-time feed speaks of. */
const LIVE_AROUND_MS = 3600_000;

/**
 * A trip of a pattern (numbered within its network) on the day of its service, else its run still to come: yesterday's
 * while it is on the road after midnight, today's, or the next day it runs within two weeks. Its stops with their times,
 * and what the real-time feed says of it while it is on the road. Undefined when the network, the pattern or the trip is
 * not in the timetables, or the trip does not run that day: a link from before they were published again. Without the
 * day, `stop` (island-wide index), the stop clicked on: the run taken is the one that has not passed it yet, else
 * yesterday's or today's still on the road beyond it, else the next one within two weeks, else today's already over;
 * never a page « not in the timetables » for a trip that runs today (12/12/2026).
 */
export async function tripRun(net: string, local: number, trip: string, jour: number | undefined, now: Date, cache?: Cache, stop?: number): Promise<TripRun | undefined> {
  const n = transit.NETWORKS[net];
  if (!n || !Number.isInteger(local) || local < 0) return undefined;
  const pattern = n.first_pattern + local;
  const ends = transit.ENDS[pattern];
  if (!ends || transit.ROUTES[ends[0]][0] !== net) return undefined;
  const [pats, stopsOf] = await Promise.all([transit.patterns([pattern]), transit.patternStops([pattern])]);
  const pat = pats.get(pattern);
  const found = pat?.trips.find(([, , id]) => id === trip);
  if (!pat || !found) return undefined;
  const [service, start] = found;
  const stops = stopsOf?.get(pattern)?.stops;
  const last = stops?.length ? stops[stops.length - 1][1] : 0;
  const runs = (ymd: number) => transit.serviceRuns(net, service, ymd, weekdayOf(ymd));
  let ymd = jour;
  if (ymd === undefined) {
    // Yesterday's run still on the road, today's, or the next one: still before the stop clicked on, if the trip stops
    // there (its last pass, on a loop), else before its end.
    const passes = stop === undefined ? [] : (stops ?? []).filter(([id]) => id === stop).map(([, offset]) => offset);
    const until = passes.length ? Math.max(...passes) : last;
    const before = (d: number, offset: number) => midnight(d) + (start + offset) * 1000 >= now.getTime() - 60_000;
    const [yesterday, today] = [day(now, 1).ymd, day(now).ymd];
    const near = [yesterday, today].filter((d) => runs(d));
    // Then a run of yesterday or today beyond the stop but still on the road: the departure was listed a moment ago,
    // late or not, and no page lists the next day's run of a trip while it still rolls (20 hours ahead, no bus running 4).
    ymd = near.find((d) => before(d, until)) ?? (until < last ? near.find((d) => before(d, last)) : undefined);
    for (let back = -1; back >= -14 && ymd === undefined; back--) {
      const d = day(now, back).ymd;
      if (runs(d)) ymd = d;
    }
    // Last, today's run already over, rather than a page saying it is not in the timetables: it runs today.
    if (ymd === undefined && near.includes(today)) ymd = today;
    if (ymd === undefined) return undefined;
  } else if (!runs(ymd)) return undefined;
  const base = midnight(ymd) + start * 1000;
  const arrets = stops?.map(([id, offset]) => {
    const s = transit.stop(id);
    return { id, nom: s.nom, commune: s.commune, at: base + offset * 1000 } as TripStop;
  });
  const line = lineName(ends[0]);
  const out: TripRun = {
    reseau: net,
    ligne: line.ligne,
    ...(line.nom_ligne ? { nom_ligne: line.nom_ligne } : {}),
    nom_reseau: line.reseau,
    origine: transit.stop(ends[1]).nom,
    direction: pat.headsign.replace(/\s+quai\s+\S+$/i, ""),
    jour: ymd,
    ...(arrets ? { arrets } : {}),
    depart: base,
    ...(stops?.length ? { arrivee: base + last * 1000 } : {}),
  };
  // The feed speaks of a trip id's run on the road now, not of its runs of other days: read for any run of a network
  // that has one, so that the page says the bus is not in it, but its times applied only around this run's.
  const t = now.getTime();
  const onRoad = t >= base - LIVE_AROUND_MS && t <= base + last * 1000 + LIVE_AROUND_MS;
  if (cache && n.temps_reel) {
    let f: rt.Realtime | undefined;
    try {
      f = (await rt.realtime(cache, net))?.value;
    } catch (err) {
      console.error(`source ${rt.SOURCE.id} (${net}) indisponible:`, why(err));
    }
    // A feed too old says nothing of now: as one that does not answer.
    if (!f || t / 1000 - f.at >= rt.MAX_AGE_SECONDS) out.direct = { etat: "muet" };
    else if (!onRoad) out.direct = { etat: "absent", flux: f.at };
    else {
      const told = f.trips[trip];
      out.supprime = f.cancelled.includes(trip) || undefined;
      let doubtful = false;
      if (told && arrets) {
        const seen = seenTrips(f, t / 1000).has(trip);
        for (const a of arrets) {
          const v = told[gtfsStop(n, a.id)];
          if (v === rt.SKIPPED) a.saute = true;
          else if (v !== undefined && credible(v - a.at / 1000, seen)) a.annonce = v * 1000;
          else if (v !== undefined) doubtful = true;
        }
      }
      // All its times left out: the page says the timetable alone, not « Annoncé » over no time.
      const none = doubtful && !out.supprime && !arrets!.some((a) => a.annonce !== undefined || a.saute);
      out.direct = { etat: none ? "ecarte" : told || out.supprime ? "suivi" : "absent", flux: f.at };
      if (!out.supprime) delete out.supprime;
    }
  }
  return out;
}

/**
 * A stop's page (web/arret.ts): its next departures, of all its networks, with the real-time feeds; the day's sentence
 * when nothing of it runs today; the lines that stop there. One read of its passes serves the three, one or two of the
 * patterns: what the tool reads for a stop.
 */
/** `behind`: for a robot, the feeds already read, refreshed after the answer (`realtimeFeeds`). */
/** A commune's stops ranked once a day in an isolate: the day's departures change little over a day (`busiest`). */
const BUSIEST = new Map<string, Promise<{ nom: string; page: string; lignes: number; departs: number }[]>>();

/**
 * The stops of a commune most served (wording validated on 22/11/2026): by their number of lines, then by their departures of the
 * day, all networks of a page together. Among its indexed pages when it has at least `n` of them (the busy ones: the
 * build keeps those with 2 lines and 60 buses on a Tuesday), else among all. Two reads of the database, the passes of
 * those stops and the trips of their patterns (some hundred rows for Saint-Denis), once a day per isolate and commune.
 */
export function busiestStops(commune: string, now: Date, n = 5) {
  const today = day(now);
  const key = `${commune}|${today.ymd}|${n}`;
  let got = BUSIEST.get(key);
  if (!got) {
    // Yesterday's rankings go: 24 communes a day.
    if (BUSIEST.size > 100) BUSIEST.clear();
    got = (async () => {
      const pages = [...transit.stopPages().values()].filter((p) => p.commune === commune);
      const indexed = pages.filter((p) => p.indexe);
      const pool = indexed.length >= n ? indexed : pages;
      const pageOf = new Map(pool.flatMap((p) => p.groups.flatMap((g) => g.ids.map((id) => [id, p] as const))));
      const all = await transit.passes([...pageOf.keys()]);
      const pats = await transit.patterns([...new Set(all.map((x) => x.pattern))]);
      const tally = new Map<transit.StopPage, { lignes: Set<number>; departs: number }>();
      for (const x of all) {
        const p = pageOf.get(x.stop)!;
        const e = transit.ENDS[x.pattern];
        const t = tally.get(p) ?? { lignes: new Set<number>(), departs: 0 };
        tally.set(p, t);
        if (e) t.lignes.add(e[0]);
        // A bus at its terminus leaves from nowhere: only the passes it goes on from.
        if (e && e[2] !== x.stop) t.departs += (pats.get(x.pattern)?.trips ?? []).filter(([sv]) => transit.serviceRuns(netOf(x.pattern), sv, today.ymd, today.weekday)).length;
      }
      return [...tally].map(([p, t]) => ({ nom: p.nom, page: p.slug, lignes: t.lignes.size, departs: t.departs }))
        .sort((a, b) => b.lignes - a.lignes || b.departs - a.departs || a.nom.localeCompare(b.nom, "fr"))
        .slice(0, n);
    })();
    // A failed read is not kept: the next copy reads again.
    got.catch(() => BUSIEST.delete(key));
    BUSIEST.set(key, got);
  }
  return got;
}

/**
 * The lines that stop at a page's stops, each once, with the terminus of each of its patterns passing there, in the
 * order of the timetables (« O2 vers Gare de St-Pierre et Gare de St-Denis »), whatever the day: what the stop's page
 * says of it durably (wording validated on 22/11/2026). A pattern ending at the stop itself goes nowhere from there: its terminus
 * is left out.
 * Read from the passes the page already reads, with no other request.
 */
export function desserte(groups: transit.StopGroup[], all: { stop: number; pattern: number }[]): { ligne: string; reseau: string; terminus: string[] }[] {
  const own = new Set(groups.flatMap((g) => g.ids));
  const by = new Map<number, Set<string>>();
  for (const p of [...all].sort((x, y) => x.pattern - y.pattern)) {
    const e = transit.ENDS[p.pattern];
    if (!e) continue;
    const ends = by.get(e[0]) ?? new Set<string>();
    by.set(e[0], ends);
    if (!own.has(e[2])) ends.add(transit.stop(e[2]).nom);
  }
  // A line named once by its network, however many routes the feed gives it.
  const lines = new Map<string, { ligne: string; reseau: string; terminus: string[] }>();
  for (const [r, ends] of by) {
    const { ligne, reseau } = lineName(r);
    const l = lines.get(`${reseau}|${ligne}`) ?? { ligne, reseau, terminus: [] };
    lines.set(`${reseau}|${ligne}`, l);
    for (const t of ends) if (!l.terminus.includes(t)) l.terminus.push(t);
  }
  // By network, in the page's order (the Car Jaune first at a stop it shares), then by name; a line kept with no
  // terminus when every pattern of it ends here (a cable car's station).
  const nets = groups.map((g) => transit.NETWORKS[g.reseau]?.nom ?? g.reseau);
  return [...lines.values()].sort((a, b) => nets.indexOf(a.reseau) - nets.indexOf(b.reseau) || a.ligne.localeCompare(b.ligne, "fr", { numeric: true }));
}

export async function stopPageDepartures(groups: transit.StopGroup[], now: Date, cache?: Cache, behind?: (work: Promise<unknown>) => void) {
  const c = moment(now);
  const m = byStop(groups);
  const all = await transit.passes([...m.keys()]);
  const pats = new Map<number, transit.Pattern>();
  const read = async (pass: Pass[]) => {
    const ids = [...new Set(pass.map((p) => p.pattern))].filter((id) => !pats.has(id));
    if (ids.length) for (const [id, pat] of await transit.patterns(ids)) pats.set(id, pat);
  };
  let pass = passing(all, m, 3 * 3600, c);
  await read(pass);
  let list = listed(pass, pats, m, 3 * 3600, c);
  if (list.length < 3) {
    pass = passing(all, m, 20 * 3600, c);
    await read(pass);
    list = listed(pass, pats, m, 20 * 3600, c);
  }
  const feeds = cache ? await realtimeFeeds(groups.map((g) => g.reseau), cache, now, behind) : new Map<string, rt.Realtime>();
  const shown = spread(applyRealtime(list, feeds, now));
  const off = shown.every((d) => d.at >= 86400) ? await quiet(groups, undefined, feeds, now, cache, all) : undefined;
  // The lines that stop there (not their terminus), whatever the day: they change seldom, the times every minute.
  const lines = [...new Set(all.map((p) => transit.ENDS[p.pattern]?.[0]).filter((r): r is number => r !== undefined))].map((r) => lineName(r).ligne);
  const live = [...new Set(shown.filter((d) => d.retard !== undefined || d.supprime).map((d) => d.reseau))];
  const at = [...feeds].filter(([n]) => live.includes(n)).reduce((t, [, f]) => Math.max(t, f.at), 0);
  const alertes = [...(off?.alertes ?? []), ...alertsFor(groups, shown, feeds, now, all)].filter((a, i, l) => l.findIndex((b) => rt.alertKey(b.titre, b.detail) === rt.alertKey(a.titre, a.detail)) === i);
  return {
    desserte: desserte(groups, all),
    departs: shown.map(pageRow(now)),
    ...(off ? { aucun: off.text } : {}),
    /** The networks there whose timetables have ended, unless `aucun` says it. */
    fin: off?.fin ? undefined : endedHere(groups, now),
    alertes,
    fermetures: closures(groups.map((g) => g.reseau), now),
    lignes: [...new Set(lines)].sort((a, b) => a.localeCompare(b, "fr", { numeric: true })),
    /** The networks whose departures shown come from their feed, and the feed's time (seconds since 1970). */
    direct: live.map((n) => transit.NETWORKS[n].nom),
    flux: at || undefined,
    // The live feed is cited for its times and for its alerts alone, as the tool cites it.
    sources: [transit.SOURCE, ...(live.length || alertes.length ? [rt.SOURCE] : [])],
  };
}

/**
 * The stop pages a search names (/bus/arret?q=), the best first: the stops of that very name, then the words of a stop's name, as the tool matches them
 * (`findStops`), within the network and the commune it names; a small network's, when it names it alone; never the stops near a place.
 */
export function searchStops(asked: string): transit.StopPage[] {
  const { reseau, commune, words } = parseQuery(asked);
  const named = new Set([...namedStops(asked), ...smallNetwork({ reseau, commune, words })]);
  if (!words.length && !named.size) return [];
  const pool = transit.GROUPS.filter((g) => (!reseau || g.reseau === reseau) && (!commune || g.commune === commune));
  const scored = pool.map((g) => ({ g, n: words.filter((w) => matches(g, w)).length })).filter((x) => x.n >= Math.max(1, Math.ceil(words.length / 2)));
  const best = Math.max(...scored.map((x) => x.n));
  const byName = (a: transit.StopGroup, b: transit.StopGroup) => a.words.size - b.words.size || a.commune.localeCompare(b.commune, "fr");
  const out = new Map<string, transit.StopPage>();
  // The stops of the very name asked, then those that share its words.
  for (const g of [...[...named].sort(byName), ...scored.filter((x) => x.n === best).map((x) => x.g).sort(byName)]) {
    const p = transit.pageOfStop(g.ids[0]);
    if (p && !out.has(p.slug)) out.set(p.slug, p);
  }
  return [...out.values()];
}
