/**
 * Buses in real time: the GTFS-RT feeds that some networks publish (Car Jaune, Alternéo, CarSud; transport.data.gouv.fr,
 * Licence Ouverte), read at most once a minute. For each trip on the road, a feed gives the time it is now expected at
 * each of its next stops, or that it skips a stop, or that the trip is cancelled; where the bus is, when it sends its
 * position (Car Jaune, CarSud); and the traffic alerts. Only those
 * fields are decoded, by hand: protocol buffers are simple enough for that, and a library would weigh more than this
 * file. Ids are the networks' own GTFS ids, matched with the timetables through src/transit/network.json.
 */
import { isScheduled } from "../budget.js";
import type { Cache, Cached } from "../cache.js";
import { getBytes, patiently } from "../http.js";
import type { SourceInfo } from "../types.js";
import { NETWORKS } from "./transit.js";

export const SOURCE: SourceInfo = {
  id: "gtfs_rt_reunion",
  nom: "Bus en direct de La Réunion (GTFS-RT)",
  organisme: "Région Réunion (Car Jaune), CIVIS (Alternéo), CASUD (CarSud)",
  licence: "Licence Ouverte Etalab 2.0",
  attribution: "Réseaux de transport de La Réunion, via transport.data.gouv.fr",
  url: "https://transport.data.gouv.fr",
};

export const FRESH_SECONDS = 60;
// A feed older than this is a feed that stopped: the timetables alone are given.
export const MAX_AGE_SECONDS = 15 * 60;
export const SKIPPED = -1;

/**
 * What makes two alerts the same, which are then given once: their title and their text, both. The title alone merged
 * two closures of one stop on different days (« Arrêt "Barachois" non desservi »), and the second was never said.
 */
export const alertKey = (titre: string, texte?: string): string => `${titre}\n${texte ?? ""}`;

export interface Alert {
  titre: string;
  texte?: string;
  /** GTFS route ids and stop ids it is about. */
  lignes: string[];
  arrets: string[];
  /** When it applies, in seconds since 1970; none: until further notice. */
  periodes: [number | null, number | null][];
}

export interface Vehicle {
  trip: string;
  /** Its GTFS route id, when the feed gives it. */
  route?: string;
  lat: number;
  lon: number;
  /** When the position was taken, in seconds since 1970: the feed's time when it gives none. */
  at: number;
  /** The stop (GTFS id) it is at or going to, and which: 0 arriving, 1 at the stop, 2 on its way (the default). */
  stop?: string;
  status?: number;
}

export interface Realtime {
  /** When the feed was produced, in seconds since 1970. */
  at: number;
  /** By trip id, the time each next stop (GTFS stop id) is expected at, in seconds since 1970; SKIPPED if it is not served. */
  trips: Record<string, Record<string, number>>;
  cancelled: string[];
  /** The buses that send their position. Absent from a feed read before they were decoded. */
  vehicles?: Vehicle[];
  alerts: Alert[];
}

/**
 * A protocol buffer message read field by field. A cursor rather than callbacks: a feed has thousands of fields, and
 * a function created for each would cost more than the reading itself.
 */
class Reader {
  /** The last field read: its number, its value (varint, or a 32-bit float) or the bounds of its bytes (length-delimited). */
  field = 0;
  value = 0;
  from = 0;
  to = 0;
  private i: number;

  constructor(
    private b: Uint8Array,
    start = 0,
    private end = b.length,
  ) {
    this.i = start;
  }

  /** The bytes of the last field, as a reader. */
  sub(): Reader {
    return new Reader(this.b, this.from, this.to);
  }

  /** Ids are short and ASCII: building the string directly is many times faster than a TextDecoder. */
  str(): string {
    let s = "";
    for (let k = this.from; k < this.to; k++) {
      if (this.b[k] >= 0x80) return utf8.decode(this.b.subarray(this.from, this.to));
      s += String.fromCharCode(this.b[k]);
    }
    return s;
  }

  text(): string {
    return utf8.decode(this.b.subarray(this.from, this.to));
  }

  private varint(): number {
    // Numbers, not bit operations: timestamps need more than 32 bits.
    let r = 0;
    let m = 1;
    let c: number;
    do {
      c = this.b[this.i++];
      r += (c & 0x7f) * m;
      m *= 128;
    } while (c >= 0x80 && this.i < this.end);
    return r;
  }

  /** Moves to the next field; false at the end of the message. */
  next(): boolean {
    for (;;) {
      if (this.i >= this.end) return false;
      const key = this.varint();
      this.field = Math.floor(key / 8);
      const type = key % 8;
      if (type === 0) {
        this.value = this.varint();
        this.from = this.to = 0;
        return true;
      }
      if (type === 2) {
        const n = this.varint();
        this.from = this.i;
        this.to = this.i += n;
        return true;
      }
      if (type === 5) {
        for (let k = 0; k < 4; k++) FLOAT.setUint8(k, this.b[this.i++]);
        this.value = FLOAT.getFloat32(0, true);
        this.from = this.to = 0;
        return true;
      }
      if (type === 1) this.i += 8;
      else throw new Error(`GTFS-RT : type de champ ${type} inconnu`);
    }
  }
}

const utf8 = new TextDecoder();
/** The 4 bytes of a float field (a position), read little-endian as the format has them. */
const FLOAT = new DataView(new ArrayBuffer(4));

/** The first translation of a TranslatedString (translation 1, its text 1). */
function translated(r: Reader): string {
  while (r.next()) {
    if (r.field !== 1) continue;
    const t = r.sub();
    while (t.next()) if (t.field === 1) return t.text().trim();
  }
  return "";
}

export function decode(b: Uint8Array): Realtime {
  const out: Realtime = { at: 0, trips: {}, cancelled: [], alerts: [] };
  const r = new Reader(b);
  while (r.next()) {
    if (r.field === 1) {
      const h = r.sub();
      while (h.next()) if (h.field === 3) out.at = h.value;
    } else if (r.field === 2) {
      const e = r.sub();
      while (e.next()) {
        if (e.field === 3) tripUpdate(e.sub(), out);
        else if (e.field === 4) vehicle(e.sub(), out);
        else if (e.field === 5) out.alerts.push(alert(e.sub()));
      }
    }
  }
  return out;
}

// TripUpdate: trip (1), stop_time_update (2). TripDescriptor: trip_id (1), schedule_relationship (4, 3 = CANCELED).
// StopTimeUpdate: arrival (2) and departure (3) with their time (2), stop_id (4), schedule_relationship (5, 1 = SKIPPED).
function tripUpdate(r: Reader, out: Realtime) {
  let id = "";
  let cancelled = false;
  let stops: Record<string, number> | undefined;
  while (r.next()) {
    if (r.field === 1) {
      const t = r.sub();
      while (t.next()) {
        if (t.field === 1 && t.to) id = t.str();
        else if (t.field === 4 && t.value === 3) cancelled = true;
      }
    } else if (r.field === 2) {
      const u = r.sub();
      let stop = "";
      let arrival = 0;
      let departure = 0;
      let skipped = false;
      while (u.next()) {
        if (u.field === 4 && u.to) stop = u.str();
        else if (u.field === 5 && u.value === 1) skipped = true;
        else if ((u.field === 2 || u.field === 3) && u.to) {
          const ev = u.sub();
          while (ev.next()) {
            if (ev.field === 2) {
              if (u.field === 2) arrival = ev.value;
              else departure = ev.value;
            }
          }
        }
      }
      if (stop) (stops ??= {})[stop] = skipped ? SKIPPED : departure || arrival;
    }
  }
  if (!id) return;
  if (cancelled) out.cancelled.push(id);
  else if (stops) out.trips[id] = stops;
}

// VehiclePosition: trip (1: trip_id 1, route_id 5), position (2: latitude 1, longitude 2), current_status (4),
// timestamp (5), stop_id (7). Not the vehicle (8): its plate is nobody's business. A position off the island is dropped.
function vehicle(r: Reader, out: Realtime) {
  let trip = "";
  let route: string | undefined;
  let lat = 0;
  let lon = 0;
  let at = 0;
  let stop: string | undefined;
  let status: number | undefined;
  while (r.next()) {
    if (r.field === 1 && r.to) {
      const t = r.sub();
      while (t.next()) {
        if (t.field === 1 && t.to) trip = t.str();
        else if (t.field === 5 && t.to) route = t.str();
      }
    } else if (r.field === 2 && r.to) {
      const p = r.sub();
      while (p.next()) {
        if (p.field === 1) lat = p.value;
        else if (p.field === 2) lon = p.value;
      }
    } else if (r.field === 4) status = r.value;
    else if (r.field === 5) at = r.value;
    else if (r.field === 7 && r.to) stop = r.str();
  }
  if (!trip || Math.abs(lat + 21.1) > 0.5 || Math.abs(lon - 55.5) > 0.5) return;
  (out.vehicles ??= []).push({ trip, ...(route ? { route } : {}), lat, lon, at: at || out.at, ...(stop ? { stop } : {}), ...(status !== undefined ? { status } : {}) });
}

/** An alert's words with a space after the bare comma that joins two quoted names (Car Jaune writes « Arrêts
 *  "Bourg du 23ème","Gare de la Plaine des Cafres" non desservi »), so the names wrap apart on a narrow screen.
 *  Only that exact form: nothing else of the network's words changes. */
const spaced = (s: string) => s.replaceAll('","', '", "');

// Alert: active_period (1: start 1, end 2), informed_entity (5: route_id 2, stop_id 5), header_text (10),
// description_text (11).
function alert(r: Reader): Alert {
  const a: Alert = { titre: "", lignes: [], arrets: [], periodes: [] };
  while (r.next()) {
    if (r.field === 1) {
      const p: [number | null, number | null] = [null, null];
      const t = r.sub();
      while (t.next()) {
        if (t.field === 1) p[0] = t.value;
        else if (t.field === 2) p[1] = t.value;
      }
      a.periodes.push(p);
    } else if (r.field === 5) {
      const e = r.sub();
      while (e.next()) {
        if (e.field === 2 && e.to) a.lignes.push(e.str());
        else if (e.field === 5 && e.to) a.arrets.push(e.str());
      }
    } else if (r.field === 10) a.titre = spaced(translated(r.sub()));
    else if (r.field === 11) a.texte = spaced(translated(r.sub())) || undefined;
  }
  return a;
}

/** Whether an alert applies at `now` (seconds since 1970). */
export const active = (a: Alert, now: number) => !a.periodes.length || a.periodes.some(([s, e]) => (s ?? 0) <= now && now < (e ?? Infinity));

/** The networks with a real-time feed. */
export const withRealtime = () => Object.keys(NETWORKS).filter((n) => NETWORKS[n].temps_reel);

/**
 * How long a page waits for a network's feed, and how long a feed found silent is left alone. The feeds of Car Jaune and
 * Car Sud fall silent for hours some days: with 8 s and the cache's minute of breaker, a page of a stop or of a trip of
 * the South waited for them up to 8 s about once a minute, 8.5 to 9.5 s in the middle over 7 days for the robots that read
 * these pages one after the other (Loki, 20/11/2026, « source gtfs_rt_reunion sans réponse : rt:carsud »). A feed is a
 * small file that answers within a second when it works; once silent, it is asked again every 5 minutes, its last
 * copy served in between (or, older than MAX_AGE_SECONDS, the page says the feed is silent). Every 5 minutes, that next
 * try goes on after the answer, the page served the last copy with its time: past 15 minutes of silence, a robot still
 * waited for it on a stop's page, 1.2 to 2.1 s at the stations of Saint-Benoît and Saint-Louis (Loki, 20/11/2026,
 * Car Jaune silent since 11:39 and Car Sud since 12:22).
 */
export const RT_TIMEOUT_MS = 4000;
export const RT_BACKOFF_SECONDS = 5 * 60;

/**
 * The scheduled event's patience with a feed, which nobody waits for (the copy of /bus, web/partagees.ts). On the
 * mornings of 28 and 29/12/2026, from 06:50 to 07:50 in La Réunion, the feeds of Car Jaune and Car Sud passed the 4 s of
 * a view for 25 to 35 minutes, each try of the event cut (the Worker's logs, « The operation was aborted due to timeout »), while a
 * read from La Réunion at 09:03 took 1.3 s (Car Jaune, 155 kB) and 1.9 s (Car Sud, 34 kB). Here the event waits as
 * long as most sources get, and says how long a feed took when it went past the 4 s of a view (« lu en N ms »): a slow
 * feed is then read, a silent one still cut. A visit or a question keeps RT_TIMEOUT_MS.
 */
export const RT_PATIENCE_MS = 15_000;

/** One read of a feed: patiently in the scheduled event, its time said when a view would have given up on it. */
async function read(net: string, url: string): Promise<Realtime> {
  if (!isScheduled()) return decode(new Uint8Array(await getBytes(SOURCE.id, url, RT_TIMEOUT_MS)));
  const t0 = Date.now();
  const bytes = await patiently(RT_PATIENCE_MS, () => getBytes(SOURCE.id, url, RT_TIMEOUT_MS));
  const ms = Date.now() - t0;
  if (ms > RT_TIMEOUT_MS) console.log(`flux ${SOURCE.id} rt:${net} lu en ${ms} ms, au-delà des ${RT_TIMEOUT_MS} ms d'une visite`);
  return decode(new Uint8Array(bytes));
}

/** The last feed of a network, at most a minute old; undefined for a network without one. */
export async function realtime(cache: Cache, net: string): Promise<Cached<Realtime> | undefined> {
  const url = NETWORKS[net]?.temps_reel?.flux;
  if (!url) return undefined;
  return cache.get(`rt:${net}`, FRESH_SECONDS, () => read(net, url), RT_BACKOFF_SECONDS, true);
}

/**
 * The last feed of a network for a robot (a search engine, an assistant): the copy already read here while the feed is
 * less than MAX_AGE_SECONDS old by its own time, read again after the answer (`behind`) when it is past its minute. A
 * stop's page waited for that read at each view a minute after the last: from 13 to 20/11/2026, the robots waited
 * 0.65 s for /bus/arret/<arrêt> in the middle, 2.8 s at the 90th percentile and up to 8.7 s (Analytics Engine), the
 * slow ones reading gtfs_rt_reunion before the answer (Loki). The page says the feed's time. Without such a copy (none
 * in this data center, or one past MAX_AGE_SECONDS), the feed is not waited for either: it is read after the answer, and
 * the page gives the published timetables, said as such (« théoriques »), until the next view. Read during the view as
 * for a person until 22/11/2026, it held OAI-SearchBot 1.8 s in the middle on a stop's page when the feed answered
 * (2.7 s at the 90th percentile, 103 views over 48 h), and 3.3 to 4.5 s when Car Jaune or Car Sud fell silent at that
 * read, the first to find it so waiting RT_TIMEOUT_MS (Loki, 21-22/11/2026, « sans réponse » without « après la
 * réponse »). Never more subrequests: the same read, moved after the answer.
 */
export async function realtimeKept(cache: Cache, net: string, now: Date, behind: (work: Promise<unknown>) => void): Promise<Cached<Realtime> | undefined> {
  const seen = await cache.peek<Realtime>(`rt:${net}`).catch(() => undefined);
  const recent = !!seen?.value && now.getTime() / 1000 - seen.value.at < MAX_AGE_SECONDS;
  if (!recent || now.getTime() - seen!.fetchedAt.getTime() > FRESH_SECONDS * 1000) behind(realtime(cache, net).catch(() => undefined));
  return recent ? seen : undefined;
}
