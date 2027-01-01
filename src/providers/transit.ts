/**
 * Bus timetables of La Réunion: the GTFS files of the seven networks (transport.data.gouv.fr, Licence Ouverte),
 * prepared by scripts/build-transit.py. Stops, lines and service calendars are bundled (src/transit/network.json);
 * which patterns pass at a stop and their trips live in the D1 database. There, each network's rows have ids local to
 * the network and are filed under its feed, a fingerprint of their content, so a network that did not change keeps
 * its rows from one build to the next.
 */
import { count } from "../budget.js";
import { contexte, type Lecture } from "../contexte.js";
import { distanceKm } from "../geo.js";
import { normalize } from "../places/resolve.js";
import { casseArret } from "../tools/casse.js";
import network from "../transit/network.json" with { type: "json" };
/** The build of the bundled stops and timetables (scripts/build-transit.py): changes with them. */
export const BUILD: string = (network as { build: string }).build;
import type { SourceInfo } from "../types.js";

export const SOURCE: SourceInfo = {
  id: "gtfs_reunion",
  nom: "Horaires théoriques des réseaux de bus de La Réunion (GTFS)",
  organisme: "Région Réunion (Car Jaune), CINOR (Citalis), TCO (Kar'Ouest), CIVIS (Alternéo), CASUD (CarSud), CIREST (Estival)",
  licence: "Licence Ouverte Etalab 2.0",
  attribution: "Réseaux de transport de La Réunion, via transport.data.gouv.fr",
  url: "https://transport.data.gouv.fr",
};

/** The part of a D1 database used here. */
export type TransitDb = Lecture;

/** The timetables need the D1 database (contexte.ts `bases`), so they exist in the Worker only, or on Node when given one. */
const base = () => contexte().bases?.transit;
export const enabled = () => base() !== undefined;

export interface Network {
  nom: string;
  exploitant: string;
  donnees: string;
  valide_jusqu_au: string | null;
  /** Its rows in the database. */
  feed: string;
  /** Its patterns' stops in the database (pattern_stops), under a fingerprint of their own; absent from an older build. */
  stops_feed?: string;
  /** Where its stops, lines and patterns start in the island-wide numbering. */
  first_stop: number;
  first_route: number;
  first_pattern: number;
  /** Its real-time feed (GTFS-RT), and the GTFS ids of its stops and lines in their order here, which the feed uses. */
  temps_reel?: { flux: string; arrets: string[]; lignes: string[] };
}
export const NETWORKS: Record<string, Network> = network.networks;
/** Networks in their numbering order. */
const ORDER = Object.values(NETWORKS).sort((a, b) => a.first_stop - b.first_stop);
/** The network that a stop (or a pattern) of the island-wide numbering belongs to. */
const owner = (id: number, first: (n: Network) => number) => ORDER.reduce((found, n) => (first(n) <= id ? n : found), ORDER[0]);
const byFeed = new Map(ORDER.map((n) => [n.feed, n]));
/** A name as people read it: some feeds put two spaces between words (« Pointe  Tremblet »). */
const tidy = (name: string) => name.replace(/\s{2,}/g, " ");
/** [network, short name, long name] by route index. */
export const ROUTES = (network.routes as unknown as [string, string, string][]).map(([net, short, long]) => [net, tidy(short), tidy(long)] as [string, string, string]);
/** [network, name, lat, lon, commune] by stop index. */
const STOPS = (network.stops as unknown as [string, string, number, number, string][]).map(([net, name, ...rest]) => [net, tidy(name), ...rest] as [string, string, number, number, string]);
/** The networks with a stop in a commune (Car Jaune, Kar'Ouest…), in their numbering order. */
export function reseauxDe(commune: string): Network[] {
  const keys = new Set(STOPS.filter((s) => s[4] === commune).map((s) => s[0]));
  return ORDER.filter((n) => [...keys].some((k) => NETWORKS[k] === n));
}
const shown = new Map<string, string>();
/**
 * A stop's name as people read it, the ones its network writes in capitals too (casseArret(): « GARE SAINT ANDRE »,
 * « Gare Saint-André »); when it is read, once per name, rather than for the 9 952 stops when the module loads.
 */
export function stopName(name: string): string {
  let v = shown.get(name);
  if (v === undefined) shown.set(name, (v = casseArret(name)));
  return v;
}
/** [days Monday first as 7 bits, first day, last day, added days, removed days], days as YYYYMMDD. */
const SERVICES = network.services as unknown as Record<string, [number, number, number, number[], number[]][]>;
/**
 * The last day of a network's published timetables, YYYYMMDD: the end its GTFS gives (feed_info.txt), else the last day
 * of its calendars. Most networks give no end (Kar'Ouest's calendars stopped on 31/12/2026, then on 15/02/2027): without it, the
 * days after read as days without a bus at the stop, a holiday as the reason for it.
 */
export const publishedUntil = (net: string): string | undefined =>
  NETWORKS[net]?.valide_jusqu_au ?? (SERVICES[net]?.length ? String(Math.max(...SERVICES[net].map(([, , last, added]) => Math.max(last, ...added)))) : undefined);
/** [first start, last start, services…] of each pattern's trips, by pattern index: what it runs, without reading it. */
const SPANS: number[][] = network.patterns;
/** [route, first stop, last stop] of each pattern, by pattern index. */
export const ENDS = network.ends as unknown as [number, number, number][];
/** The patterns of each route. */
const ROUTE_PATTERNS = new Map<number, number[]>();
ENDS.forEach(([route], i) => ROUTE_PATTERNS.set(route, [...(ROUTE_PATTERNS.get(route) ?? []), i]));
export const patternsOf = (route: number) => ROUTE_PATTERNS.get(route) ?? [];
/** The services a pattern's trips run on, from the bundle. */
export const servicesOf = (pattern: number) => (SPANS[pattern] ?? []).slice(2);

export interface Stop {
  id: number;
  reseau: string;
  nom: string;
  commune: string;
  lat: number;
  lon: number;
}
/** A stop of the island-wide numbering, a bus station's bay named as the station. */
export function stop(id: number): Stop {
  const [reseau, name, lat, lon, commune] = STOPS[id];
  return { id, reseau, nom: stopName(name.replace(/\s+quai\s+\S+$/i, "")), commune, lat, lon };
}

/** The stops of a network that share a name in one commune: both sides of the road, usually. */
export interface StopGroup {
  reseau: string;
  nom: string;
  commune: string;
  ids: number[];
  lat: number;
  lon: number;
  /** The words of its name, normalized. */
  words: Set<string>;
}

/** Normalized, with « St » and « Ste » written out, as stop names use both. */
export const expand = (s: string) => normalize(s).replace(/\bst\b/g, "saint").replace(/\bste\b/g, "sainte");

/**
 * A group's name as its network writes it, normalized (expand()), as read once when the groups are made: its page's
 * address is made from it (slugOf()), the same as from the name people read, since expand() folds the case and the
 * accents. Writing the 5 229 names as people read them (stopName()) and normalizing them again cost some 200 ms of CPU
 * at the first trip's or stop's page of each new isolate (measured on 10/11/2026), when the robots that read the trips
 * from addresses all over the world met a new isolate nearly each time.
 */
const EXPANDED = new WeakMap<StopGroup, string>();
export const GROUPS: StopGroup[] = (() => {
  const by = new Map<string, StopGroup>();
  STOPS.forEach(([net, name, lat, lon, commune], id) => {
    // A bus station's bays (« Gare Routière Du Tampon Quai A » to « Quai Q ») are one stop for a traveller.
    const nom = name.replace(/\s+quai\s+\S+$/i, "");
    const expanded = expand(nom);
    const key = `${net}|${expanded}|${commune}`;
    const g = by.get(key);
    if (g) {
      g.ids.push(id);
      g.lat += (lat - g.lat) / g.ids.length;
      g.lon += (lon - g.lon) / g.ids.length;
    } else {
      // Its name in capitals as people read it when it is read (stopName()); its words are the same in any case.
      const group: StopGroup = { reseau: net, get nom() { return stopName(nom); }, commune, ids: [id], lat, lon, words: new Set(expanded.split(" ")) };
      by.set(key, group);
      EXPANDED.set(group, expanded);
    }
  });
  return [...by.values()];
})();

/** A group's name, normalized: to compare with a question's (expand()) without writing it as people read it. */
export const expandedName = (g: StopGroup) => EXPANDED.get(g) ?? expand(g.nom);

/** A name in an address: « Gare de St-Pierre » → « gare-de-saint-pierre ». */
const slugOf = (expanded: string) => expanded.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const slug = (s: string) => slugOf(expand(s));
const communes = new Map<string, string>();
/** A commune's part of an address, once for each of the 24. */
const slugCommune = (c: string) => {
  let v = communes.get(c);
  if (v === undefined) communes.set(c, (v = slug(c)));
  return v;
};

/** The stops of a page /bus/arret/<commune>/<name>: those of every network with that name in that commune. */
export interface StopPage {
  /** « saint-pierre/gare-de-saint-pierre ». */
  slug: string;
  nom: string;
  commune: string;
  groups: StopGroup[];
  /** Busy enough for search engines (scripts/build-transit.py): at least 2 lines and 60 buses on a Tuesday. */
  indexe: boolean;
}

/** The stops of the indexed pages, from the build; none in an older bundle. */
const INDEXED = new Set<number>((network as { indexes?: number[] }).indexes ?? []);

/**
 * The stop pages of a commune by their slug, built at the first need of one of them: a page's slug starts with its
 * commune's, so a page holds groups of one commune only. A stop's page (pageOfStop) no longer builds the 4 900 of the
 * island: 24 to 31 ms of CPU in a new isolate (Node, 23/12/2026), spent at each address of an old trip (/bus/trajet/…,
 * a 404 that offers the page of the stop it names), which robots ask from all over the world, a new isolate nearly
 * each time.
 */
const byCommune = new Map<string, Map<string, StopPage>>();
let groupsOf: Map<string, StopGroup[]> | undefined;
function communePages(commune: string): Map<string, StopPage> {
  let m = byCommune.get(commune);
  if (m) return m;
  if (!groupsOf) {
    groupsOf = new Map();
    for (const g of GROUPS) {
      const list = groupsOf.get(g.commune);
      if (list) list.push(g);
      else groupsOf.set(g.commune, [g]);
    }
  }
  m = new Map();
  for (const g of groupsOf.get(commune) ?? []) {
    const key = `${slugCommune(g.commune)}/${slugOf(EXPANDED.get(g)!)}`;
    const p = m.get(key);
    if (p) p.groups.push(g);
    // Its name as people read it when it is read, as its first group's.
    else m.set(key, { slug: key, get nom() { return g.nom; }, commune: g.commune, groups: [g], indexe: false });
  }
  for (const p of m.values()) p.indexe = p.groups.some((g) => g.ids.some((id) => INDEXED.has(id)));
  byCommune.set(commune, m);
  return m;
}

let pages: Map<string, StopPage> | undefined;
/** The stop pages by their slug, built at their first use: some 4 900 of them, in the order of their first group. */
export function stopPages(): Map<string, StopPage> {
  if (pages) return pages;
  pages = new Map();
  for (const g of GROUPS) {
    const key = `${slugCommune(g.commune)}/${slugOf(EXPANDED.get(g)!)}`;
    if (!pages.has(key)) pages.set(key, communePages(g.commune).get(key)!);
  }
  return pages;
}
/** pagesNear's answers, by page and count: a few kB for the few hundred pages an isolate shows. */
const NEAR = new Map<string, { page: StopPage; m: number }[]>();
/**
 * The stop pages nearest a page, as the crow flies, of any network, never the page itself: from where its first group
 * stands to where each other page's does (a stop's sides of the road stand together in one group). Some 4 900 distances
 * and their sort, the first cost of a stop's page in the Worker (23/12/2026): worked out once per page and isolate, as
 * the stops are bundled and only change with a new deployment, so a new isolate.
 */
export function pagesNear(p: StopPage, n = 5): { page: StopPage; m: number }[] {
  const key = `${p.slug}|${n}`;
  let found = NEAR.get(key);
  if (!found) {
    const [at] = p.groups;
    found = at
      ? [...stopPages().values()]
          .filter((q) => q.slug !== p.slug)
          .map((q) => ({ page: q, m: distanceKm(at.lon, at.lat, q.groups[0].lon, q.groups[0].lat) * 1000 }))
          .sort((x, y) => x.m - y.m)
          .slice(0, n)
      : [];
    NEAR.set(key, found);
  }
  // A copy of the list: a caller may change its own.
  return found.map((x) => ({ ...x }));
}

/** The page of a stop (island-wide index); none for a number no stop has (an old link's). */
export function pageOfStop(id: number): StopPage | undefined {
  if (!Number.isInteger(id) || id < 0 || id >= STOPS.length) return undefined;
  const s = stop(id);
  return communePages(s.commune).get(`${slugCommune(s.commune)}/${slug(s.nom)}`);
}

/** A network closed for some days its timetables still give departures on, as it announces it on its site. */
export interface Fermeture {
  /** First and last day closed, YYYYMMDD. */
  du: number;
  au: number;
  /** The announcement. */
  lien: string;
}
/**
 * The cable car closed for its yearly maintenance (citalis.re, 27/12/2026, read on 01/01/2027), while its GTFS runs every
 * day to 2028. It opens again on 30/01 from 06:00 if the works end in time.
 */
export const FERMETURES: Readonly<Record<string, Fermeture>> = {
  papang: { du: 20270111, au: 20270129, lien: "https://www.citalis.re/fr/actualites/3/fermeture-papang-du-11-au-29-janvier-2027-inclus/100/158" },
};
/** Whether a network is closed that day, YYYYMMDD. */
export const closedOn = (net: string, day: number): boolean => {
  const f = FERMETURES[net];
  return f !== undefined && day >= f.du && day <= f.au;
};

export function serviceRuns(net: string, service: number, day: number, weekday: number): boolean {
  if (closedOn(net, day)) return false;
  const s = SERVICES[net]?.[service];
  if (!s) return false;
  const [days, first, last, added, removed] = s;
  if (removed.includes(day)) return false;
  if (added.includes(day)) return true;
  // weekday: 0 for Monday; Monday is the highest of the 7 bits.
  return day >= first && day <= last && ((days >> (6 - weekday)) & 1) === 1;
}

/**
 * Whether a pattern may stop, `offset` seconds after its start, between `from` and `to` (seconds after the local midnight
 * of `day`) on a trip of a service running that day; told from its first and last start, before its trips are read.
 */
export function mayRun(pattern: number, offset: number, net: string, day: number, weekday: number, from: number, to: number): boolean {
  const span = SPANS[pattern];
  if (!span) return true;
  const [first, last, ...services] = span;
  return first + offset <= to && last + offset >= from && services.some((s) => serviceRuns(net, s, day, weekday));
}

export interface Pattern {
  id: number;
  route: number;
  headsign: string;
  /** [service, start in seconds after the service day's midnight (may pass 24 h), GTFS trip id]. */
  trips: [number, number, string][];
}

/** [feed, local id] pairs, as the database knows them, for a query. */
const keys = (ids: number[], first: (n: Network) => number, feed = (n: Network) => n.feed) =>
  JSON.stringify(ids.map((id) => { const n = owner(id, first); return [feed(n), id - first(n)]; }));

const JOIN = "JOIN json_each(?) k ON t.feed = json_extract(k.value, '$[0]') AND t.id = json_extract(k.value, '$[1]')";

/** For each stop, the patterns passing there with their time offset from the trip's start. */
export async function passes(ids: number[]): Promise<{ stop: number; pattern: number; offset: number }[]> {
  const db = base();
  if (!db) throw new Error("horaires indisponibles ici");
  count();
  const rows = await db.all<{ feed: string; id: number; passes: string }>(
    `SELECT t.feed, t.id, t.passes FROM passes t ${JOIN}`,
    keys(ids, (n) => n.first_stop),
  );
  return rows.flatMap((r) => {
    const n = byFeed.get(r.feed)!;
    return (JSON.parse(r.passes) as [number, number][]).map(([pattern, offset]) => ({ stop: n.first_stop + r.id, pattern: n.first_pattern + pattern, offset }));
  });
}

export async function patterns(ids: number[]): Promise<Map<number, Pattern>> {
  const db = base();
  if (!db) throw new Error("horaires indisponibles ici");
  count();
  const rows = await db.all<{ feed: string; id: number; route: number; headsign: string; trips: string }>(
    `SELECT t.feed, t.id, t.route, t.headsign, t.trips FROM patterns t ${JOIN}`,
    keys(ids, (n) => n.first_pattern),
  );
  return new Map(
    rows.map((r) => {
      const n = byFeed.get(r.feed)!;
      const id = n.first_pattern + r.id;
      // Its headsign as people read it, like the stops' names (stopName()): « Gare Saint-André », not « GARE SAINT ANDRE ».
      return [id, { id, route: n.first_route + r.route, headsign: stopName(tidy(r.headsign)), trips: JSON.parse(r.trips) }];
    }),
  );
}

export interface PatternStops {
  /** GTFS direction_id, when the network gives it. */
  sens: number | null;
  /** [stop (island-wide index), seconds after the trip's start], terminus included. */
  stops: [number, number][];
}

/**
 * The stops of these patterns in their order, or undefined when the database does not have them (a build older than
 * the table, a network whose rows are not written): the caller then says it has no list, and does not fail.
 */
export async function patternStops(ids: number[]): Promise<Map<number, PatternStops> | undefined> {
  const db = base();
  if (!db) throw new Error("horaires indisponibles ici");
  const wanted = ids.filter((id) => owner(id, (n) => n.first_pattern).stops_feed);
  if (!wanted.length) return undefined;
  count();
  let rows: { feed: string; id: number; sens: number | null; stops: string }[];
  try {
    rows = await db.all(`SELECT t.feed, t.id, t.sens, t.stops FROM pattern_stops t ${JOIN}`, keys(wanted, (n) => n.first_pattern, (n) => n.stops_feed!));
  } catch (err) {
    // No such table: the database was not given it yet, or the deployment went back to an older one.
    console.error("arrêts des parcours indisponibles :", err instanceof Error ? err.message : err);
    return undefined;
  }
  if (!rows.length) return undefined;
  const byStopsFeed = new Map(ORDER.filter((n) => n.stops_feed).map((n) => [n.stops_feed!, n]));
  return new Map(
    rows.flatMap((r) => {
      const n = byStopsFeed.get(r.feed);
      if (!n) return [];
      const stops = (JSON.parse(r.stops) as [number, number][]).map(([st, o]) => [n.first_stop + st, o] as [number, number]);
      return [[n.first_pattern + r.id, { sens: r.sens, stops }] as const];
    }),
  );
}
