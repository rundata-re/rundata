/**
 * The page copies that the tool resume_du_jour and the commune pages share, kept warm for every data center. The
 * copies live in the data center's cache, per version: after a deploy, or at a quiet hour, the tool found most of them
 * missing until someone opened those pages. The scheduled event, after the AROME prefetch, refreshes the ones due in
 * KV, which every data center reads; it is the only writer. A page or the tool reads KV only when its data center's
 * cache has no copy, and copies what it read there.
 */
import { costOf, count, later, left, measured, reserve, spent, unmeasured } from "../budget.js";
import { type Cache, CACHE_FORMAT, type CacheEntry, type CacheStore, outdated, stampOf, viewOf, viewSource } from "../cache.js";
import * as actu from "../providers/actualites.js";
import * as ensemble from "../providers/ensemble.js";
import * as ovpfPdf from "../providers/ovpf-pdf.js";
import * as metar from "../providers/metar.js";
import * as seismes from "../providers/seismes.js";
import * as onf from "../providers/sentiers.js";
import * as mf from "../providers/vigilance.js";
import { why } from "../types.js";
import { buildActualites, buildAgenda, buildAir, buildEnfants, buildBus, buildCalendrier, buildCoupures, buildCourant, buildCrues, buildElectricite, buildSea, buildSport, buildTrafic, buildVolcan, type CruesAnswer, FRESH_SECONDS, type VolcanAnswer } from "./data.js";
import { airEvery } from "../tools/air.js";
import { floodRaised } from "./crues.js";
import { alerteVolcan } from "./volcan-alerte.js";
import { type CourantAnswer, followed } from "../tools/courant.js";
import { buildSatellites, SATELLITES, satellitesEvery } from "../tools/mer.js";
import * as viirs from "../providers/viirs.js";
import * as tcoCommuniques from "../providers/tco-communiques.js";
import { buildChiffres, buildEvenements, EVENEMENTS_KEY, evenementsEvery, KEY as CHIFFRES } from "../chiffres.js";

/** The part of a KV namespace binding used here. */
export interface Kv {
  get(key: string, type: "json"): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number; metadata?: unknown }): Promise<void>;
  list(options: { prefix: string; cursor?: string }): Promise<{ keys: { name: string; metadata?: unknown }[]; list_complete: boolean; cursor?: string }>;
}

export interface Shared {
  key: string;
  build: (cache: Cache, now: Date) => Promise<unknown>;
  /**
   * How often its copy in KV is refreshed, in minutes: each refresh is one KV write. Given the last copy, if it depends on
   * it, and the event's time, never the clock's (the air's rate changes from 10 h to 14 h: a test running at those hours
   * saw it every 15 minutes in a day simulated at night).
   */
  every: number | ((last: unknown, now: Date) => number);
  /** The subrequests its build takes from a cold cache, as measured: what an isolate that has not built it yet expects. */
  cold?: number;
  /** Its build's CPU time, ms, as measured: required by the budget's registry (src/registre.ts). */
  cpu?: number;
  /** When `every` depends on the last copy: its usual value and its shortest, in minutes (src/registre.ts). */
  range?: { usual: number; shortest: number };
  /**
   * Where its refreshes fall, in minutes after midnight UTC, modulo `every` (0 if not said): at the events where the
   * minutes since midnight UTC, less this, are a multiple of `every`. The copies of one rate go in different events.
   */
  offset?: number;
  /**
   * Copies whose build embeds this one: when both are due in the same event, this one is built first, else they would
   * carry its previous copy until their next build.
   */
  before?: string[];
  /**
   * Built beside the copies after it rather than before them: a build that waits minutes on a slow site, which the others
   * would otherwise wait for (warmShared's `hold`).
   */
  alongside?: boolean;
  /**
   * Its source asked at every turn, even when a read of it failed a moment ago, the last turn's or a view's: a failure
   * would otherwise also cost the turn after it (cache.ts `breakerMs`).
   */
  insist?: boolean;
}

// About 1 670 KV writes a day in all: 48 for /sport, every 30 minutes, 288 for the vigilance, 288 for the news and 288 for /bus, every 5 minutes, 144 for the earthquakes, every 10 minutes, 96 for the rivers, every 15 minutes (288 while a river is in yellow flood vigilance or above), 24 for the ONF's map, 96 for the water cuts, every 15 minutes, 48 a day for each of the four every 30 minutes, 24 for the air (36 at most, while Atmo's forecast of the day is late) and 24 for the counts
// of /chiffres (4 more for their events, 24 while an agenda does not answer), 12 for the power
// cuts the mairies relay (48 while the site of one of them does not answer), 8 for the sea, 8 for the satellites' grids (48 while ACSPO lacks a day it should have), 4 for the calendar; the volcano's, every 5 minutes during an alert, adds up to 240 more while it lasts (the banner
// of every page reads it), and 48 each for /evenements and /enfants, every 30 minutes.
// The cold costs: each build measured alone with `wrangler dev` from an empty cache, plus one; since 05/11/2026, checked
// against each build alone from an empty cache, its sources given their fixtures, then none (test/couts-froid.test.ts),
// and raised to the cost the Worker writes with the copy in KV when that is higher. The traffic's: about 28
// in the event's logs at 21:20, 25 October 2026, its 8 bus stations' timetables read together (2 reads of D1 instead
// of 16 to 32: 31 at 4 o'clock before), plus one, rounded up; the tests counted 19, their cache counting none of the
// reads of the buses' feeds in real time. The volcano's: its sources, the earthquakes, the ONF's map and the
// prefecture's list with their copies, built alone (25 in the test, 18 in an event that has built the earthquakes and
// the map before), and the list of the silent sites (sans-reponse.ts: 2 of D1, which Node does not see): 27. The power
// cuts': one fetch per mairie and one for Saint-André's PDF letters, plus one.
// The sea's: 18 when it read the satellites, less the 5 they took (13 against 8 in the same test, 25 October 2026): the
// grids are their own copy. The grids': ACSPO's four files, a read and a write, MODIS's three more where ACSPO sees
// nothing near a beach, plus one.
// Their offsets (minutes after midnight UTC) spread them over the events: the four every 30 minutes one in each event
// of the half hour but the first, which the hourly agendas and the AROME grids take (BUDGET.md, the busiest event);
// the electricity's power cuts with the electricity, which embeds them.
export const SHARED: Shared[] = [
  // Météo-France's vigilance, every 5 minutes, in every event: the banner and the vigilance tile of every page read it,
  // and a data center's own copy, kept while Météo-France was late, could be hours old where no one had asked
  // (26 October 2026). Its cold cost: the token and the zip, plus one. Its CPU: unzipping and parsing La Réunion's two
  // files, 63 ms the first time in Node and 6 ms after, rounded up. The official map's turn (providers/vigilance-carte.ts)
  // is outside its cost, declared apart (src/registre.ts). One request more since 16/12/2026, its second try after an
  // HTTP 5xx (providers/vigilance.ts). Asked at every turn (`insist`): of the 287 events of the day before, 43 left this
  // copy as it was, 13 of them without asking Météo-France, for a read that had failed in the five minutes before.
  { key: mf.KEY, build: () => mf.read(), every: 5, cold: 4, cpu: 70, offset: 0, insist: true },
  // The rivers, every 15 minutes, every 5 while a river is in yellow flood vigilance or above: the home page's tile
  // read a data center's own copy, which no view had brought up to date for two hours while Vigicrues Réunion answered
  // (26 October 2026). Its cold cost: Vigicrues' vigilance, and its heights and flows in 4 batches each, 9 reads, with their copies: 24 in KV on 05/11/2026 (21 in the test), 10 declared before. Its CPU: parsing them, 43 ms
  // the first time in Node and 4 ms after, rounded up. At minutes 10, 25, 40 and 55, with the news, the water cuts, the
  // air and the satellites' grids: the lightest of the three series of events a rate of 15 minutes can take.
  // The news of the media and the prefecture, every 5 minutes, in every event: the tool actualites and /actualites read
  // a data center's own copy, read at a question only, which was an hour and a half old where no one had asked since
  // (28 October 2026, the fire at Cambaie). Its cold cost: the six media, the prefecture and Imaz Press's two live
  // pages, as the event's logs count them (medias_locaux 9), and the copy before it (the prefecture's list is read one
  // event in three, providers/actualites.ts, and kept from that copy in between), plus one. Its CPU: parsing them, 132
  // ms the first time in Node and 25 to 37 ms after, rounded up. Before /actualites's copy, which embeds it.
  { key: actu.KEY, build: async (cache, now) => actu.lire(now, (await cache.peek<actu.Fil>(actu.KEY).catch(() => undefined))?.value), every: 5, cold: 11, cpu: 140, offset: 0, before: ["web:actualites"] },
  // /bus, every 5 minutes, in every event: its view rebuilt it whenever its data center had no copy of the last 5 minutes,
  // the real-time feeds and the stations' timetables read before the answer. From 21 to 22/11/2026, 46 of its 52 views
  // did, 1.7 s in the middle and 3.3 s at the 90th percentile (Loki, « réponse : »). Read here, every data center serves
  // the copy of KV; a view rebuilds it only past BUS_MAX_AGE_MS (web/site.ts), or past what it knows of a station.
  // Before /trafic's copy, which embeds it. 288 KV writes a day. Its cold cost: the three networks' feeds in real time
  // with their copies, 11 in the test (test/couts-froid.test.ts), and the two reads of the timetables in D1, which Node
  // does not see; 19 at most before the answer in the views' logs, the banner's reads included: 20. Its CPU, measured in
  // Node on 23/12/2026 with the timetables of a build and three real-time feeds of Car Jaune: 110 to 150 ms for the first
  // copy of an isolate, then about 10 ms (25 before the stations and their timetables were kept from one copy to the
  // next, tools/transports.ts `stationDepartures`, web/data.ts `garesTrouvees`). Declared at its worst, the first: 150.
  // It was the view's before, 190.
  { key: "web:bus", build: (cache, now) => buildBus(now, cache), every: 5, cold: 20, cpu: 150, offset: 0, before: ["web:trafic"] },
  { key: "web:crues", build: buildCrues, every: (last) => (floodRaised(last as CruesAnswer | undefined).length ? 5 : 15), cold: 24, cpu: 50, range: { usual: 15, shortest: 5 }, offset: 10, alongside: true },
  { key: "web:actualites", build: buildActualites, every: 30, cold: 10, cpu: 190, offset: 10 },
  { key: "web:trafic", build: buildTrafic, every: 30, cold: 30, cpu: 160, offset: 5 },
  // The archive of EDF's production (providers/edf.ts `archiver`: a read of KV and, once an hour, a write) outside its
  // cost, with what is left, as the OVPF's PDF.
  // Its cold cost: 9 in KV on 05/11/2026, 7 in the test.
  { key: "web:electricite", build: buildElectricite, every: 30, cold: 9, cpu: 80, offset: 20 },
  // Its cold cost: the 7 suppliers' and mairies' notices, with their copies: 13 in KV on 05/11/2026, 12 in the test.
  // 18 since 20/11/2026, measured from a cold cache with every source's fixture (test/couts-froid.test.ts), 13 before:
  // the sites of Saint-Philippe, Cilaos, Les Trois-Bassins and Petite-Île, one request each (providers/avis-eau.ts),
  // and one read more of the data center's cache. 21 with the page of Sainte-Suzanne's orders allowing runéo's works
  // (providers/arretes-travaux.ts: the data center's cache read, the page, the cache written). 23 since 21/11/2026:
  // those orders are an island copy, read and written in KV too (`islandRead`). 24 since 24/11/2026: Le Tampon's site, one
  // request more; 26 since the same day: Saint-Joseph's and Les Avirons's sites. 27 since 27/11/2026, cold only: Saint-Joseph's
  // notices are first looked for in the agendas' bundle (one read of KV, providers/avis-eau.ts `saintJoseph`), then its
  // site read once while the hourly read of its news has kept none; warm, that read of KV replaces the site's.
  // Every 15 minutes since 21/11/2026, at minutes 10, 25, 40 and 55, the rivers' (30 before): the notices are read by
  // this copy's build only (providers/avis-eau.ts `lecture`), once their copy is 15 minutes old, and the pages serve it.
  // Beside the copies after it (`alongside`): a commune's site read by another copy of the event a minute before is
  // read after its turn (http.ts `sharedSite`), and the others need not wait for it.
  { key: "web:coupures", build: buildCoupures, every: 15, cold: 27, cpu: 60, offset: 10, alongside: true },
  // The index (3), the copy of the measures at the stations (3: the data center's cache, KV, written back), the copy
  // of the sensors (1: KV, kept in memory).
  // Every quarter of an hour from 10 h to 14 h while the day's forecast is not out (tools/air.ts `airEvery`): 3 KV writes
  // an hour more until it is, 12 a day at most.
  { key: "web:air", build: buildAir, every: (last, now) => airEvery(last, now), cold: 8, cpu: 40, range: { usual: 60, shortest: 15 }, offset: 40 },
  // Built only here: the copy of /mer, the pages and temperature_mer read it, never the satellites. Every 10 minutes
  // while ACSPO's day is read, a range each time (providers/acspo.ts), at minutes ending in 5: never in the events of
  // the passes', at minutes ending in 0, so that CoastWatch is asked once in an event at most. Its cold cost: ACSPO's
  // reading kept in KV, read and written, and its range (3, 6 when it read four days by /thredds/), and MODIS (3).
  { key: SATELLITES, build: buildSatellites, every: (last, now) => satellitesEvery(last, now), cold: 7, cpu: 400, range: { usual: 3 * 60, shortest: 10 }, offset: 55 },
  // The satellite's passes over the island (providers/viirs.ts): every 10 minutes while a granule is to be asked, a
  // granule each time, else every hour. Its cold cost: its last copy, from the data center's cache then KV
  // (SharedFallback), and a granule. Its CPU: unpacking the granule's three chunks of the island, 58 to 116 ms in
  // workerd (wrangler dev) on two granules of 6 and 7 November 2026, 215 to 330 in Node.
  { key: viirs.KEY, build: viirs.build, every: (last, now) => viirs.passagesEvery(last, now), cold: 3, cpu: 400, range: { usual: 60, shortest: 10 }, offset: 0 },
  // Its cold cost: 13, and 2 for the corals' grid a view of /mer kept (web/data.ts `corauxGardes`: the data center's
  // cache, then KV); and 2 for « En courbes », the buoys' series and the satellite's 30 days a view kept (web/data.ts
  // `serieLue`, `serieMerGardee`), never asked of NOAA here: 17 in the test.
  // At 20:10 UTC and every 3 hours after: 00:10 in La Réunion, so that a view after midnight finds the day's copy rather
  // than wait for its build (web/data.ts snapshot), 1.1 to 2.6 s from 00:24 to 01:59 from 05 to 12/12/2026, its slot then
  // at 02:15 there.
  { key: "web:mer", build: buildSea, every: 3 * 60, cold: 17, cpu: 110, offset: 130 },
  // /sport, every 30 minutes: its view rebuilt it from some 40 sources (the leagues' sites, the Grand Raid, the live
  // scores) whenever its copy was older than FRESH_SECONDS in that data center, and a robot waited for it, 2.7 s in the
  // middle over 7 days and up to 12 s (Loki, 20/11/2026); kept here, a reader gets it at once (web/site.ts `readerOf`).
  // The fixtures and standings change by the hour. Its cold cost: 30 in the test with every source answering (26 with
  // none), 42 at most in the Worker's logs, which see the agendas' copies and the FFCK's state in KV. Its CPU: the
  // tool's, measured (src/registre.ts). Beside the others (`alongside`): the FFHB's pages are slow some days. At minutes
  // 5 and 35, where the busiest event at the usual rates stays lowest (118 subrequests, BUDGET.md).
  { key: "web:sport", build: buildSport, every: 30, cold: 42, cpu: 160, offset: 5, alongside: true },
  { key: "web:calendrier", build: buildCalendrier, every: 6 * 60, cold: 8, cpu: 40, offset: 130 },
  // The earthquakes and the ONF's map, which /volcan's copy embeds: built in the data center of the event, it read that
  // data center's own copies, which no view had brought up to date (26 October 2026: 8 earthquakes in 7 days and the
  // map of 07:35 on the page at 19:21, 10 and the map of 19:25 in volcan_seismes at 19:26). The earthquakes every 10
  // minutes, their freshness, in the volcano's events; the map every hour, its freshness, before the volcano's and
  // /chiffres's. Their cold costs: the catalogue, plus one; the map's two layers and its date, plus one. Their CPU:
  // parsing them, estimated from /sentiers's.
  // The airports' METAR (providers/metar.ts), which the visits read with 15 s and gave up on at 15 s 6 to 14 times a day
  // (06/11 to 13/11/2026): read here with the event's patience (25 s), beside the others rather than before them, every
  // 10 minutes; one request, its copy the one the visits and questions read (same key), its CPU the parse of two stations' few lines (estimated).
  { key: metar.KEY, build: () => metar.lire(), every: metar.SHARED_EVERY, cold: 1, cpu: 5, offset: 5, alongside: true },
  { key: seismes.KEY, build: (_cache, now) => seismes.read(now), every: 10, cold: 2, cpu: 10, offset: 5, before: ["web:volcan"] },
  // The TCO's notices (/collecte, /decheteries, the tools): its site takes seconds to send its feed, which a view no
  // longer waits for. Alongside the others, for the same reason.
  { key: tcoCommuniques.KEY, build: () => tcoCommuniques.lire(), every: tcoCommuniques.SHARED_EVERY, cold: 1, cpu: 15, offset: 25, alongside: true },
  { key: onf.KEY, build: () => onf.lire(), every: 60, cold: 4, cpu: 40, offset: 45, before: ["web:volcan", CHIFFRES] },
  // The PDF of the OVPF's newest release, read here only (providers/ovpf-pdf.ts), once the copy is built and outside its
  // cost: three more, with what is left, when there is a new one or a failed one to ask again.
  // The OVPF's preliminary bulletin (an island copy) and its camera's time (the data center's): 5 more, 32 (09/12/2026).
  // Its camera's last picture kept in KV (providers/ovpf-bulletin.ts CAMERA_KV), written without being read: 1 more, 33 (20/12/2026).
  { key: "web:volcan", build: async (cache, now) => {
    const v = await buildVolcan(cache, now);
    await unmeasured(() => ovpfPdf.readNewest(cache, now.getTime()));
    return v;
  }, every: (last) => (alerteVolcan(last as VolcanAnswer | undefined) ? 5 : 30), cold: 33, cpu: 110, range: { usual: 30, shortest: 5 }, offset: 15 },
  // Every 2 hours; every 30 minutes while a mairie followed did not answer, so that its notices come back soon after
  // its site does. The page of electricity carries this copy (web/data.ts): built after it.
  { key: "web:courant", build: buildCourant, every: (last) => ((last as CourantAnswer | undefined)?.indisponibles?.some(followed) ? 30 : 2 * 60), cold: 7, cpu: 30, range: { usual: 2 * 60, shortest: 30 }, offset: 20, before: ["web:electricite"] },
  // The counts of /chiffres and sources_donnees (chiffres.ts), beside the electricity's copy, of 7: the events of the
  // half hour's first minute are their events'. Its cold cost: its copy before, the weather sources' last observations
  // (Météo-France's packets, the airports'), the bikes' stations, the ONF's map (3), the copies of the
  // water and power cuts and of the events, the silent sites (a read, 2 of D1), the clubs' calendar: 45 in KV on 05/11/2026, 26 in
  // the test, which sees neither D1 nor the copies read from KV (25 declared before, counted from the code). Since the
  // stations' copy (providers/meteofrance.ts `refreshShared`), Météo-France's packets are no longer read here: 13 fewer
  // (its 11 slots, the data center's bundle read and written), counted in test/meteofrance-kv.test.ts. Since the
  // Pioupiou beacon is no longer read (09/11/2026), its list and its reading are not either: 6 fewer, 26 in the test
  // before, 20 after (test/couts-froid.test.ts).
  { key: CHIFFRES, build: buildChiffres, every: 60, cold: 45 - 13 - 6, cpu: 60, offset: 50 },
  // Its events, the whole agenda as /evenements reads it (55 measured there): every 6 hours, in the half hour's first
  // event, which no copy every 30 minutes takes; every hour while an agenda did not answer (chiffres.ts). Less Le
  // Séchoir's site (1), L'Étang-Salé's (its list and three pages, 4), Sainte-Marie's (1) and the Théâtre Luc Donat's (its
  // agenda and its season, 2), which the agendas' own reading in the scheduled event reads (`planifie`, tools/agenda.ts
  // `refreshPlanned`), counted there: 56 before, 48, measured in test/chiffres.test.ts.
  // /evenements and its parts, the events' own pages and the agendas' tiles, every 30 minutes: their views built it from
  // the agendas whenever their data center's copy was older than FRESH_SECONDS, and a reader waited for the slowest
  // agenda. From 01/12 14:12 to 02/12/2026 14:12, ChatGPT-User waited 4.4 s at the 90th percentile on /evenements/*
  // (16 views, 11 of them waiting for this copy, itself waiting for Le Tampon's agenda, 4.4 s, and the Kabardock's,
  // 4.0 s), OAI-SearchBot as long on /evenements (Worker's logs). Kept here, a reader gets it at once (web/site.ts
  // `readerOf`), as /sport's. Its cold cost: 20 in the test with every agenda answering, 32 with none (their retries),
  // 36 at most in the views' logs over 7 days, which see the agendas' bundle and the news's copy in KV: 40. Its CPU: the
  // page's build, estimated from /chiffres's events, which read the same agendas. At minutes 15 and 45, the busiest
  // event at the usual rates at 160 subrequests (151 before; 153 at 0, which the hourly agendas take, 165 to 192
  // elsewhere). Beside the others (`alongside`): an agenda's site can be slow.
  { key: "web:agenda", build: buildAgenda, every: 30, cold: 40, cpu: 200, offset: 15, alongside: true },
  // /enfants and its communes' pages, every 30 minutes: their views built it from the agendas whenever their data center
  // had no copy, and a person waited for it up to the 4 s a view waits (web/data.ts WAIT_MS), then got the page without
  // its events. From 01 to 04/12/2026, people waited 4.05 s at the 90th percentile on /enfants/* (58 views, 7 past 3 s,
  // Worker's logs, « réponse : »). Kept here, every data center reads it from KV when it has none. Its cold cost: the
  // same agendas as /evenements's, 33 at most in the views' logs over 7 days: 40, as /evenements's. Its CPU: as
  // /evenements's. At minutes 0 and 30, after the hourly agendas, where the busiest event at the usual rates stays at
  // 160 (182 to 201 at 5, 10, 15 and 25, 165 at 20); 222 at the shortest rates (214 before). Beside the others.
  { key: "web:enfants", build: buildEnfants, every: 30, cold: 40, cpu: 200, offset: 0, alongside: true },
  { key: EVENEMENTS_KEY, build: buildEvenements, every: evenementsEvery, cold: 48, cpu: 200, range: { usual: 6 * 60, shortest: 60 }, offset: 30, before: [CHIFFRES] },
];
/**
 * Warmed after SHARED, with what it left, so that they never go short for these: the confidence of the forecast
 * days (prevision_meteo, weather pages), read by questions and never fetched by them. Eight more writes a day.
 */
export const SHARED_AFTER: Shared[] = [
  // Its run time and the ensemble, plus one; 4 when Open-Meteo does not answer, each read tried again once.
  { key: ensemble.KEY, build: () => ensemble.build(), every: 3 * 60, cold: 4, cpu: 40, offset: 100 },
];
const KEYS = new Set([...SHARED, ...SHARED_AFTER].map((s) => s.key));

/**
 * How often the scheduled event refreshes the copy of `key`, in minutes, given that copy; undefined for a copy it does
 * not keep (a page's own, built by its views).
 */
export function scheduledEvery(key: string, value: unknown, now = new Date()): number | undefined {
  const s = [...SHARED, ...SHARED_AFTER].find((x) => x.key === key);
  return s && everyOf(s, value, now);
}
// The calendar's copy, the least often refreshed, outlives its next refresh by far.
const KV_TTL_SECONDS = 24 * 3600;
// A build whose cost is known nowhere is taken to cost this much (web/site.ts does the same).
const COST_UNKNOWN = 25;
// Besides the build: the data center's cache, then KV, asked for the copy before it is built (SharedFallback).
const LOOKUP = 2;
// Left to the agendas read after the copies (worker.ts) by a copy due only because another revision built it: on a day
// of deploys a few minutes apart, every event would otherwise spend its whole budget on them.
export const AFTER_DEPLOY_RESERVE = 12;
// The scheduled event's period (wrangler.jsonc, every 5 minutes): the first event of a slot is the one this soon after it.
const EVENT_MS = 5 * 60_000;
// Past its time by this much, a copy is tried at its cold cost, and said to be late when it is left again.
const LATE_MINUTES = 60;
// A copy left late is said when it is first left, then once an hour, as a source that does not answer (cache.ts).
const LATE_SAID_MS = 3600_000;

/**
 * How much older than its rate a copy may get, in ms: a sixth of the rate (30 min for 3 hours). One written off its
 * slots (after a deploy, or left for the budget) this close before its next slot waits for the slot after, rather than
 * being built twice in a row; one written earlier is built again at its next slot.
 */
export const margin = (every: number) => every * 10_000;

/** A copy in KV, with what its build took (`cost`), for the isolates that have not built it yet. */
type KvEntry = CacheEntry & { cost?: number };

/**
 * What the scheduled event needs of a copy, written as the KV key's metadata: when it was built, what its build took,
 * how often it is refreshed given its value (`Shared.every`), and by which version of the code. One listing of the keys
 * gives it for every copy.
 */
interface KvMeta {
  fetchedAt: number;
  cost?: number;
  every?: number;
  version?: string;
}

/**
 * What a build is expected to take: the most of what it took in this isolate, what it took when its KV copy was
 * written, and its cold cost. After a deploy, every isolate is new and KV has no copy of the version: the cold cost.
 */
function expected(s: Shared, kept?: number): number {
  const known = [costOf(s.key), kept, s.cold].filter((n): n is number => n != null);
  return known.length ? Math.max(...known) : COST_UNKNOWN;
}

/** Per shape of the entries, as the data center's cache (cache.ts): a deploy that keeps it keeps the copies. */
const KV_PREFIX = `copie:format-${CACHE_FORMAT}:`;
export const kvKey = (key: string) => `${KV_PREFIX}${key}`;

/**
 * When the lateness of the copy `key` was last said, kept in KV beside the copies: the next events run in other isolates,
 * and the event's one listing reads it with them. Never a copy's key: no shared copy's key begins with « retard: ».
 */
const lateKey = (key: string) => kvKey(`retard:${key}`);

/**
 * The metadata of every shared copy in KV, by KV key, in one subrequest (a page of a listing holds 1 000 keys); a key
 * written before the metadata has none. Undefined when KV does not answer: the copies are then read one by one.
 */
async function kvList(kv: Kv): Promise<Map<string, KvMeta | undefined> | undefined> {
  try {
    const found = new Map<string, KvMeta | undefined>();
    let cursor: string | undefined;
    do {
      count();
      const page = await kv.list({ prefix: KV_PREFIX, cursor });
      for (const k of page.keys) found.set(k.name, typeof (k.metadata as KvMeta)?.fetchedAt === "number" ? (k.metadata as KvMeta) : undefined);
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return found;
  } catch {
    return undefined;
  }
}

async function kvGet(kv: Kv, key: string): Promise<KvEntry | undefined> {
  try {
    count(1, "read");
    return ((await kv.get(kvKey(key), "json")) ?? undefined) as KvEntry | undefined;
  } catch {
    return undefined; // a store problem must never cost an answer
  }
}

// A shared copy's last failed refresh, apart from the copies (not listed with them): no use past the longest breaker.
const failureKey = (key: string) => `copie-echec:${key}`;
const FAILURE_TTL_SECONDS = 3600;

async function kvFailure(kv: Kv, key: string): Promise<CacheEntry["echec"]> {
  try {
    count(1, "read");
    const f = (await kv.get(failureKey(key), "json")) as CacheEntry["echec"] | null;
    return typeof f?.at === "number" ? f : undefined;
  } catch {
    return undefined;
  }
}

async function kvPutFailure(kv: Kv, key: string, echec: NonNullable<CacheEntry["echec"]>): Promise<void> {
  try {
    count(1, true);
    await kv.put(failureKey(key), JSON.stringify(echec), { expirationTtl: FAILURE_TTL_SECONDS });
  } catch (err) {
    console.error("KV : échec de la copie partagée non écrit", why(err));
  }
}

/**
 * The data center's cache, and KV behind it for the shared copies only: asked when the cache has none, only one older
 * than FRESH_SECONDS (a data center that served the page once, then slept), or one of another revision (`outdated`,
 * cache.ts), at the cost of one read instead of a build. The newer of the two is served, one of this revision before one
 * of another, and KV's is put in the cache, so that the data center's next isolates find it there. KV's copy is written
 * by the scheduled event only; here, only a failed refresh (`echec`), so that a source that does not answer is left
 * alone by every data center until its breaker closes, the scheduled event too (26/10/2026: the IPGP's catalogue silent
 * from 18:56, asked by every event and by each data center's readers, 15 times in 50 minutes, each waiting 8 seconds).
 */
export class SharedFallback implements CacheStore {
  constructor(private edge: CacheStore, private kv: Kv, private now: () => number = Date.now, private version?: string) {}
  async get(key: string, freshAfter?: number) {
    const from = viewSource(key);
    if (from && KEYS.has(from)) return this.view(key, from, freshAfter);
    const e = await this.edge.get(key, freshAfter);
    const old = (x: CacheEntry) => outdated(key, x, this.version);
    if (!KEYS.has(key) || (e && this.now() - e.fetchedAt <= FRESH_SECONDS * 1000 && !old(e))) return e;
    const shared = await kvGet(this.kv, key);
    const got = !shared || (e && (old(e) === old(shared) ? shared.fetchedAt <= e.fetchedAt : old(shared))) ? e : shared;
    if (shared && got === shared) await this.edge.put(key, shared);
    // A copy late for its refresh, and too old for the caller: its source may have been found silent elsewhere. Read
    // only then, one read more.
    if (!got || freshAfter == null || got.fetchedAt >= freshAfter || !this.late(key, got)) return got;
    const failed = await kvFailure(this.kv, key);
    return failed && failed.at > got.fetchedAt && failed.at > (got.echec?.at ?? 0) ? { ...got, echec: failed } : got;
  }
  async put(key: string, entry: CacheEntry) {
    await this.edge.put(key, entry);
    if (KEYS.has(key) && entry.echec && entry.echec.at > entry.fetchedAt) await kvPutFailure(this.kv, key, entry.echec);
  }
  /**
   * The view of a shared copy (cache.ts `keepView`): made from KV's copy where the data center's is no newer, as the copy
   * itself would be, at the cost of the same one read. The scheduled event writes the view only where it runs: the other
   * data centers take the copy from KV here, never through the cache's write, so their view would stay as it was.
   */
  private async view(key: string, from: string, freshAfter?: number) {
    const e = await this.edge.get(key, freshAfter);
    if (e && this.now() - e.fetchedAt <= FRESH_SECONDS * 1000 && !outdated(key, e, this.version)) return e;
    const shared = await kvGet(this.kv, from);
    const newer = shared && (!e || (outdated(key, e, this.version) === outdated(from, shared, this.version) ? shared.fetchedAt > e.fetchedAt : outdated(key, e, this.version)));
    const v = newer ? viewOf(from, shared) : undefined;
    if (v) await this.edge.put(key, v.entry);
    const got = v?.entry ?? e;
    // As the copy's (`get`): a view late for its copy's refresh, and too old for the caller, says the copy's failed
    // refresh noted in KV, so that no page there sets out to build the copy while its source is silent.
    if (!got || freshAfter == null || got.fetchedAt >= freshAfter || !this.late(from, got)) return got;
    const failed = await kvFailure(this.kv, from);
    return failed && failed.at > got.fetchedAt && failed.at > (got.echec?.at ?? 0) ? { ...got, echec: failed } : got;
  }
  /** Past its rate, its margin and one event: the scheduled event did not refresh it. */
  private late(key: string, e: CacheEntry): boolean {
    const every = scheduledEvery(key, e.value, new Date(this.now()));
    return every != null && this.now() - e.fetchedAt > every * 60_000 + margin(every) + EVENT_MS;
  }
}

/** What a scheduled event did with the shared copies: those written to KV, and those due but left, with why. */
export interface Warmed {
  written: string[];
  left: { key: string; why: string }[];
}

/**
 * The scheduled event's part: each shared copy whose KV copy is due, the most overdue first, built (or taken from
 * the data center's cache when fresh there) and written to KV, while the whole invocation stays within its budget; a
 * build that would not fit, after a full AROME prefetch, waits for a later event. The event runs under the same
 * budget as a page (worker.ts), so a build that costs more than it was thought to is cut there, not past it.
 */
// What this isolate last wrote to KV, per key: a listing may not show a write of the last minute yet (KV is
// eventually consistent), and this isolate knows its own.
const wrote = new Map<string, KvMeta>();
/**
 * For the tests only: this memory as a new isolate has it, empty. Their files share their modules (vitest.config.ts):
 * each file that refreshes the shared copies starts from it, as it would in an isolate of its own.
 */
export const oublierEcritures = () => wrote.clear();

/** « 75 min », « 16 h ». */
const ago = (ms: number) => (ms < 2 * 3600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3600_000)} h`);

/** When the slot `now` falls in began (ms): a copy's refreshes fall at its offset plus multiples of its rate. */
export function slotStart(now: number, every: number, offset = 0): number {
  const period = every * 60_000;
  return now - ((((now - offset * 60_000) % period) + period) % period);
}

/** How often `s` is refreshed, given its copy's value. */
const everyOf = (s: Shared, value: unknown, now: Date) => (typeof s.every === "number" ? s.every : s.every(value, now));

/** One listing of the copies in KV, for the event's two calls of warmShared (worker.ts): one subrequest, not two. */
export const listShared = (kv: Kv) => kvList(kv);

/**
 * Builds the copies of `list` that are due and writes them to KV. A copy built `alongside` is not waited for: its build is
 * handed to `hold` (the scheduled event's, which waits for it after its other reads), or, without one, waited for at
 * the end.
 */
export async function warmShared(cache: Cache, kv: Kv, now = new Date(), list = SHARED, listing = listShared(kv), hold?: (work: Promise<void>) => void): Promise<Warmed> {
  // The ages and costs of all the copies from one listing; a copy read whole only when the listing has no metadata for
  // it (written before it was kept there), or when KV did not list. The event's second call shares the first's: what
  // this isolate wrote since, `wrote` knows.
  const listed = await listing;
  const ages = await Promise.all(list.map(async (s): Promise<{ s: Shared; at?: number; kept?: number; every: number; old: boolean }> => {
    const k = kvKey(s.key);
    const meta = wrote.get(k) ?? listed?.get(k);
    if (meta) return { s, at: meta.fetchedAt, kept: meta.cost, every: meta.every ?? everyOf(s, undefined, now), old: outdated(s.key, meta, cache.version) };
    if (listed && !listed.has(k)) return { s, every: everyOf(s, undefined, now), old: false };
    const e = await kvGet(kv, s.key);
    return { s, at: e?.fetchedAt, kept: e?.cost, every: everyOf(s, e?.value, now), old: outdated(s.key, e, cache.version) };
  }));
  // A copy of another revision (cache.ts, `outdated`) is due at once, by its age: after a deploy they are all due, and
  // go the oldest first, over as many events as their builds take within the budget, less what the agendas keep.
  const due = ages
    .map(({ s, at, kept, every, old }) => {
      const age = at == null ? Infinity : now.getTime() - at;
      // Due at its slot, not by its age: written a few seconds into the event of its last slot, a copy is a few seconds
      // short of its rate at the next one, and went an event late each time (the volcano's, every 5 minutes in an
      // alert, went every 10). Due there once written more than its margin before the slot, in the slot's first event or
      // its margin, whichever is longer (an event left for the budget is tried again in the next). A copy written off its
      // slots (after a deploy, or left for the budget) is thus back on them at its next slot, or at the one after when
      // written within its margin before it. Half its rate, before, kept one written past the half of its slot off them
      // for days: going by its rate, a few minutes later at each refresh (web:mer, 3 hours, built 16 times out of its
      // slots from 26 to 28 October 2026).
      const slot = slotStart(now.getTime(), every, s.offset);
      const onSlot = at != null && at < slot - margin(every) && now.getTime() - slot < Math.max(EVENT_MS, margin(every));
      // Off its slots, due by its age only past its rate and margin, should a slot have gone by without it. A copy of
      // another revision is due anyway, for its version, with the agendas' reserve.
      const byRate = onSlot && !old ? Math.max(0, age - every * 60_000) : age - every * 60_000 - (old ? 0 : margin(every));
      return { s, at, kept, old, over: old && byRate < 0 ? age : byRate, version: old && byRate < 0 };
    })
    .filter((x) => x.over >= 0)
    // Not by subtraction: the copies never written are all overdue by Infinity, and Infinity - Infinity is NaN.
    .sort((a, b) => (a.over === b.over ? 0 : a.over < b.over ? 1 : -1));
  // A copy that others embed goes before them, whatever their delays.
  for (const x of [...due]) {
    const [i, first] = [due.indexOf(x), due.findIndex((y) => x.s.before?.includes(y.s.key))];
    if (first >= 0 && first < i) due.splice(first, 0, ...due.splice(i, 1));
  }
  const out: Warmed = { written: [], left: [] };
  const held: Promise<void>[] = [];
  const told: Promise<void>[] = [];
  // The copies of another revision left for the budget in this event: a copy that embeds one of them and is of another
  // revision too waits for it, rather than being built from its old copy and kept, now of this version, until its next
  // build (21/11/2026: /electricite said Saint-André's notice of 04/09 for half an hour after the deploy, built from
  // web:courant's copy of before, while the tool electricite already said the one of 19/11).
  const putOff = new Set<string>();
  for (const { s, at, kept, old, over, version } of due) {
    // An hour past its time, a copy is expected at its cold cost: what it took at a dearer hour, kept with its last
    // copy, must not hold it back until that copy expires (web:trafic, 31 at 04:00, never under 33 since).
    // Its build stays within the budget all the same. Past its time by its rate only: a copy due for its version
    // is overdue by its age, and keeps what it is expected to take and the agendas' reserve.
    const late = !version && over >= LATE_MINUTES * 60_000;
    const leave = (why: string) => {
      out.left.push({ key: s.key, why });
      if (!late) return;
      // One line to search for in the Worker's logs: a copy left an hour past its time, said when it is first left so,
      // then once an hour while it stays late, not at each event (twelve lines an hour before).
      const k = lateKey(s.key);
      const said = wrote.get(k)?.fetchedAt ?? listed?.get(k)?.fetchedAt;
      if (said != null && now.getTime() - said < LATE_SAID_MS) return;
      console.error(`copie partagée en retard : ${s.key}, ${at == null ? "jamais écrite" : `écrite il y a ${ago(now.getTime() - at)}`}, reportée (${why})`);
      const meta: KvMeta = { fetchedAt: now.getTime() };
      wrote.set(k, meta);
      // Kept two hours, past which a copy still late is said again anyway. Not written, it is said at the next event.
      // Waited for before the return, or, said from a build alongside after it, within the event (`later`).
      const keep = async () => {
        count(1, true);
        await kv.put(k, "", { expirationTtl: 2 * 3600, metadata: meta });
      };
      const work = keep().catch(() => void wrote.delete(k));
      later(work);
      told.push(work);
    };
    // The copy looked up, then built, within what is left besides the writes; the writes (the data center's cache,
    // KV) go in the part kept for them.
    const waits = old ? due.find((x) => putOff.has(x.s.key) && x.s.before?.includes(s.key)) : undefined;
    if (waits) {
      putOff.add(s.key);
      leave(`autre version, attend ${waits.s.key}`);
      continue;
    }
    const cost = LOOKUP + (late && s.cold != null ? s.cold : expected(s, kept));
    if (cost > left() - (version ? AFTER_DEPLOY_RESERVE : 0)) {
      if (old) putOff.add(s.key);
      leave(`${version ? "autre version, " : ""}budget : ${spent()} faites, ${cost} prévues`);
      continue;
    }
    if (!s.alongside) {
      await warmOne(cache, kv, now, s, at, kept, out, leave);
      continue;
    }
    // What it is expected to take, set aside while it runs: the copies after it, and the agendas, size themselves on the rest.
    const release = reserve(cost);
    held.push(warmOne(cache, kv, now, s, at, kept, out, leave).finally(release));
  }
  if (hold) held.forEach(hold);
  else await Promise.all(held);
  await Promise.all(told);
  return out;
}

/** One copy built and written to KV, or said left in `out`. */
async function warmOne(cache: Cache, kv: Kv, now: Date, s: Shared, at: number | undefined, kept: number | undefined, out: Warmed, leave: (why: string) => void): Promise<void> {
  try {
    // Never the data center's copy that KV already has: at 5 minutes, the one of the last event would still be fresh.
    const fresh = at == null ? FRESH_SECONDS : Math.min(FRESH_SECONDS, Math.floor((now.getTime() - at) / 1000) - 1);
    const got = await cache.get(s.key, fresh, () => measured(s.key, () => s.build(cache, now)), undefined, false, undefined, s.insist);
    // The source failed and the cache served its last copy: spread all the same when KV has none as new, so that
    // every data center serves the same last copy (26/10/2026: the IPGP's catalogue silent, /volcan said the copy of
    // 17:59 kept where the event falls, volcan_seismes the one of the day before, kept where the assistant asked).
    if (got.stale && at != null && got.fetchedAt.getTime() <= at) {
      leave("copie de secours");
      return;
    }
    if (at != null && got.fetchedAt.getTime() <= at) {
      leave("pas plus récente que celle de KV");
      return;
    }
    count(1, true);
    const version = stampOf(s.key, cache.version);
    // With the source it was read from: its last copy, served in another data center, says whose it is (fraicheur.ts).
    const entry: KvEntry = { value: got.value, fetchedAt: got.fetchedAt.getTime(), cost: costOf(s.key) ?? kept, ...(version && { version }), ...(got.from && { from: got.from }) };
    const meta: KvMeta = { fetchedAt: entry.fetchedAt, cost: entry.cost, every: everyOf(s, got.value, now), ...(version && { version }) };
    await kv.put(kvKey(s.key), JSON.stringify(entry), { expirationTtl: KV_TTL_SECONDS, metadata: meta });
    wrote.set(kvKey(s.key), meta);
    out.written.push(s.key);
  } catch (err) {
    leave(`erreur : ${why(err).slice(0, 80)}`);
  }
}
