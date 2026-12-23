/**
 * The tropical systems of the south-west Indian Ocean, from GDACS (Global Disaster Alert and Coordination System, the
 * European Commission and the United Nations), which republishes every 6 hours the advisories of the RSMC of
 * La Réunion (Météo-France), the centre in charge of the basin.
 *
 * - The event list gives every system with its dates and its last position (used only to keep the basin's); 100
 *   events a page, newest first, all basins together: a second page reaches back to the previous season.
 * - The timeline of an episode (one per advisory) gives each advisory's stage, in the RSMC's words; its address is in
 *   the episode's details. Only the systems still active are read that far, for the stage of their last advisory.
 *
 * Only the names, the dates and the stages are kept: no track, no position, no wind and no forecast of ours. The
 * official ones are on Météo-France's site (providers/vigilance.ts, OFFICIEL_CYCLONE). GDACS's winds are 1-minute
 * means, not the RSMC's figures.
 */
import { isScheduled, scheduled } from "../budget.js";
import { breakerMs, type Cache, type Cached } from "../cache.js";
import { getJson, httpUrl } from "../http.js";
import { why, type SourceInfo } from "../types.js";

export const SOURCE: SourceInfo = {
  id: "gdacs_cyclones",
  nom: "Systèmes tropicaux du sud-ouest de l'océan Indien : noms, dates et stades du CMRS de La Réunion (via GDACS)",
  organisme: "CMRS de La Réunion (Météo-France), republié par GDACS (Commission européenne, Nations unies)",
  licence: "Contenu de l'Union européenne sous licence CC BY 4.0 (avis de droit d'auteur de la Commission européenne, auquel renvoie GDACS)\u00a0; Météo-France La Réunion : cartes de prévision de trajectoire du CMRS affichées telles quelles, avec son accord écrit du 27/10/2026",
  attribution: "Global Disaster Alert and Coordination System, GDACS\u00a0; CMRS de La Réunion (Météo-France)",
  url: "https://www.gdacs.org/Alerts/default.aspx",
};

const API = "https://www.gdacs.org/gdacsapi/api";
export const LIST_FRESH_SECONDS = 30 * 60;
/**
 * While a system of the copy is active or the RSMC follows one, the scheduled event reads the list again every 10 minutes,
 * and after a read past its time asks again as soon (the cache's breaker follows the freshness): with 30 min, one read cut
 * at 22:22 on 09/12/2026 left the copy of 21:50 served until the next try at 22:42, cut too, Bertrand an intense tropical
 * cyclone. 8 min, not 10: the turns come every 5 minutes and a copy is dated from the end of its read (up to
 * LIST_TIMEOUT_MS), so a copy of 10 min is never taken for fresh at the second turn after it. A question still takes the
 * copy as fresh for LIST_FRESH_SECONDS.
 */
export const LIST_FRESH_ACTIVE_SECONDS = 8 * 60;
/**
 * The scheduled event can wait: GDACS's API answered in 26 to 28 s on 04/12/2026. A question reads it only without any
 * copy, and does not wait that long.
 */
export const LIST_TIMEOUT_MS = 45_000;
/**
 * After a failed read of the recent list, the scheduled event asks GDACS again at its next turn, not after the cache's
 * breaker (up to 15 min): its API answered HTTP 400 when its own database connections were all in use (« max pool
 * size was reached »), and again within minutes, while the list stayed at its old copy for 20 min and more (18 and
 * 19/12/2026). 4 min: the turns come every 5 minutes and a failure is dated from the end of its read, up to
 * LIST_TIMEOUT_MS after the turn began.
 */
export const LIST_RETRY_SECONDS = 4 * 60;
export const LIST_TIMEOUT_QUESTION_MS = 20_000;
// An episode's timeline never changes once published; a new advisory is a new episode.
const TIMELINE_FRESH_SECONDS = 24 * 3600;
/** A system whose last advisory is older than this is over (one advisory every 6 hours while active). */
export const ACTIVE_HOURS = 18;
const MAX_DETAILED = 4;

/** The basin of the RSMC of La Réunion: equator to 40° S (a little further for the systems that leave it), African coast to 90° E. */
export function inBasin(lon: number, lat: number): boolean {
  return lon >= 25 && lon <= 90 && lat <= 0 && lat >= -50;
}

/** The stages of the RSMC, weakest first, with their names in Météo-France's bulletins. */
export const STAGES: Record<string, string> = {
  "Tropical Disturbance": "perturbation tropicale",
  Disturbance: "perturbation tropicale",
  Low: "zone perturbée",
  "Tropical Depression": "dépression tropicale",
  "Subtropical Depression": "dépression subtropicale",
  "Moderate Tropical Storm": "tempête tropicale modérée",
  "Severe Tropical Storm": "forte tempête tropicale",
  "Tropical Cyclone": "cyclone tropical",
  "Intense Tropical Cyclone": "cyclone tropical intense",
  "Very Intense Tropical Cyclone": "cyclone tropical très intense",
  "Post-tropical Depression": "dépression post-tropicale",
  "Extratropical System": "système extratropical",
  "Extratropical Depression": "dépression extratropicale",
  "Remnant Low": "dépression résiduelle",
  "Filling Up": "dépression en comblement",
  Dissipating: "en dissipation",
};

export function stage(english: string): string {
  return STAGES[english.trim()] ?? english.trim();
}

/** « FYTIA-26 » → « Fytia » ; an unnamed one, « 12-20252026-26 » → « système n° 12 (non baptisé) ». */
export function systemName(eventname: string): string {
  const unnamed = /^(\d+)-\d{8}-\d+$/.exec(eventname);
  if (unnamed) return `système n° ${Number(unnamed[1])} (non baptisé)`;
  const n = eventname.replace(/-\d+$/, "");
  return n.charAt(0) + n.slice(1).toLowerCase();
}

export interface Systeme {
  id: number;
  episode: number;
  nom: string;
  /** ISO, UTC. */
  debut: string;
  /** The last advisory, ISO, UTC. */
  fin: string;
  /** Last known position, only to keep the basin's systems: never shown. */
  lon: number;
  lat: number;
  /** Who issued the advisories: RSMC (La Réunion) or JTWC (for a system come from another basin). */
  centre: string;
  alerte_gdacs: string;
  rapport: string;
}

interface RawEvent {
  geometry: { type: string; coordinates: number[] };
  properties: {
    eventid: number;
    episodeid: number;
    eventname: string;
    fromdate: string;
    todate: string;
    alertlevel: string;
    source: string;
    url?: { report?: string };
  };
}

const utc = (s: string) => (s.endsWith("Z") ? s : `${s}Z`);

export function parseList(raw: { features?: RawEvent[] }): Systeme[] {
  return (raw.features ?? [])
    .filter((f) => f.geometry?.type === "Point" && inBasin(f.geometry.coordinates[0], f.geometry.coordinates[1]))
    .map((f) => {
      const p = f.properties;
      return {
        id: p.eventid,
        episode: p.episodeid,
        nom: systemName(p.eventname),
        debut: new Date(utc(p.fromdate)).toISOString(),
        fin: new Date(utc(p.todate)).toISOString(),
        lon: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
        centre: p.source === "RSMC" ? "CMRS de La Réunion" : p.source === "JTWC" ? "JTWC (centre américain, système venu d'un autre bassin)" : p.source,
        alerte_gdacs: p.alertlevel,
        rapport: httpUrl(p.url?.report) ?? `https://www.gdacs.org/report.aspx?eventid=${p.eventid}&episodeid=${p.episodeid}&eventtype=TC`,
      };
    });
}

/** One advisory of a system: its time and its stage, in the RSMC's words. */
export interface Avis {
  /** ISO, UTC. */
  heure: string;
  stade: string;
}

interface RawItem {
  actual: string;
  advisory_datetime?: string;
  storm_status?: string[] | string;
}

const MONTHS: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };

/** « 03 Feb 2026 06:00 » (UTC) → ISO. */
export function advisoryTime(s: string): string | undefined {
  const m = /^(\d\d) (\w{3}) (\d{4}) (\d\d:\d\d)$/.exec(s.trim());
  return m && MONTHS[m[2]] ? `${m[3]}-${MONTHS[m[2]]}-${m[1]}T${m[4]}:00.000Z` : undefined;
}

/** The last advisory issued (not a forecast), with its stage; undefined when the timeline has none. */
export function parseTimeline(raw: { channel?: { item?: RawItem[] } }): Avis | undefined {
  let last: Avis | undefined;
  for (const it of raw.channel?.item ?? []) {
    const heure = it.advisory_datetime ? advisoryTime(it.advisory_datetime) : undefined;
    const status = Array.isArray(it.storm_status) ? it.storm_status[0] : it.storm_status;
    if (it.actual !== "True" || !heure || !status?.trim()) continue;
    if (!last || heure > last.heure) last = { heure, stade: stage(status) };
  }
  return last;
}

/** July to June: the 2026-2027 season starts on 1 July 2026. */
export function seasonOf(d: Date): { nom: string; debut: string } {
  const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return { nom: `${y}-${y + 1}`, debut: `${y}-07-01T00:00:00.000Z` };
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * How far back the frequent read goes (`systemes`): the systems active now and those over lately, one page of a few
 * kilobytes. The whole two seasons (two pages, 240 KB) took more than the 45 s given on 08/12/2026, one read in three or
 * so from the Worker, while the same request answered in 3 s elsewhere and the last 15 days in 1 s.
 */
export const RECENT_DAYS = 15;
/** The two seasons' list, for their tables only: a system over does not change, read again every 6 hours. */
export const SEASON_FRESH_SECONDS = 6 * 3600;

async function lireListe(since: string, now: Date, pages: boolean): Promise<Systeme[]> {
  const timeout = isScheduled() ? LIST_TIMEOUT_MS : LIST_TIMEOUT_QUESTION_MS;
  const url = (page: number) =>
    `${API}/events/geteventlist/SEARCH?eventlist=TC&alertlevel=Green;Orange;Red&fromDate=${since.slice(0, 10)}&toDate=${day(now)}${page > 1 ? `&pagenumber=${page}` : ""}`;
  const debut = Date.now();
  const first = await getJson<{ features?: RawEvent[] }>(SOURCE.id, url(1), timeout);
  // Its time against the delay given (LIST_TIMEOUT_MS), from the Worker: only the cut reads were in its logs (09/12/2026).
  console.log(`source ${SOURCE.id} : liste depuis le ${since.slice(0, 10)} lue en ${((Date.now() - debut) / 1000).toFixed(1)} s`);
  let all = first.features ?? [];
  const oldest = all.reduce((m, f) => (f.properties.fromdate < m ? f.properties.fromdate : m), "9999");
  // A full page that does not reach back to the previous season: the rest is on the next one.
  if (pages && all.length >= 100 && utc(oldest) > since) {
    const second = await getJson<{ features?: RawEvent[] }>(SOURCE.id, url(2), timeout).catch(() => ({ features: [] }));
    all = [...all, ...(second.features ?? [])];
  }
  const seen = new Set<number>();
  return parseList({ features: all }).filter((s) => !seen.has(s.id) && seen.add(s.id));
}

/** The recent list's systems over the season's: each system once, its newest episode, newest advisory first. */
export function fusionne(recents: Systeme[], saison: Systeme[]): Systeme[] {
  const par = new Map<number, Systeme>();
  for (const s of [...saison, ...recents]) {
    const avant = par.get(s.id);
    if (!avant || s.episode >= avant.episode) par.set(s.id, s);
  }
  return [...par.values()].sort((a, b) => b.fin.localeCompare(a.fin));
}

/** How long the seasons' read is left alone after a failure without a copy: as the cache's breaker does with one (`breakerMs`). */
export const SEASON_RETRY_SECONDS = breakerMs(SEASON_FRESH_SECONDS) / 1000;
const SEASON_FAILED = "cyclones:saison:echec";

/**
 * How long a question waits for the seasons' copy in the durable store (the Worker's KV) when its data center has none
 * read within SEASON_FRESH_SECONDS: with one, however old, SEASON_WAIT_MS; without any, SEASON_ALONE_MS. The scheduled
 * event writes that copy in its own data center and in KV (`islandRead`); a question read only its data center's, and
 * every other one said the past season empty (2025-2026 on /cyclones, 22/12/2026, while GDACS lists 12 systems).
 */
export const SEASON_WAIT_MS = 300;
export const SEASON_ALONE_MS = 1500;

/** The seasons' copy for a question: its data center's, else the durable store's, however old; undefined with none. */
function saisonsCopie(cache: Cache, now: Date): Promise<Cached<Systeme[]> | undefined> {
  return cache.peek<Systeme[]>("cyclones:saison", now.getTime() - SEASON_FRESH_SECONDS * 1000, SEASON_WAIT_MS, SEASON_ALONE_MS).catch(() => undefined);
}

/**
 * The seasons, for the scheduled event. With a copy, a failure is written in it and the cache's breaker holds for every
 * invocation; without one, only the isolate remembered it, and each scheduled event 5 minutes later waited GDACS's whole
 * delay again (45 s, 13:16 then 13:21 on 08/12/2026). The failure is then kept in the durable store, and the seasons
 * are not asked again for as long as that breaker.
 */
async function saisons(cache: Cache, since: string, now: Date): Promise<Cached<Systeme[]> | undefined> {
  const copie = await cache.peek<Systeme[]>("cyclones:saison").catch(() => undefined);
  const echec = copie ? undefined : await cache.kept<string>(SEASON_FAILED).catch(() => undefined);
  if (echec && now.getTime() - echec.fetchedAt.getTime() < SEASON_RETRY_SECONDS * 1000) return undefined;
  return cache.islandRead("cyclones:saison", SEASON_FRESH_SECONDS, () => lireListe(since, now, true)).catch(async (err) => {
    console.error(`source ${SOURCE.id} : saisons non lues`, why(err));
    await cache.keep(SEASON_FAILED, now.toISOString()).catch(() => undefined);
    return undefined;
  });
}

/**
 * Every system of the basin since the start of the previous season, newest first. Copies of the island read by the
 * scheduled event only (cache.ts `islandRead`; providers/cmrs-trace.ts, its list's turn too, and cmrs-carte.ts), never
 * while someone waits unless there is no copy of the recent one (the seasons', never): the last RECENT_DAYS every LIST_FRESH_SECONDS (`cyclones:liste`,
 * the copy the answers' freshness and the team's alert follow), the two seasons every SEASON_FRESH_SECONDS
 * (`cyclones:saison`); a season not read leaves the recent list alone. GDACS's API took 9 to 30 s and more on 01, 03
 * and 04/12/2026, more than 45 s on 08/12. In its data center's cache alone (until 01/12/2026), 202 of the tool's 236
 * calls from 25/11 to 01/12 read GDACS again, 2.8 s in the middle.
 */
export async function systemes(cache: Cache, now = new Date(), suivi = false): Promise<Cached<Systeme[]> & { saisons: boolean }> {
  const since = `${Number(seasonOf(now).debut.slice(0, 4)) - 1}-07-01T00:00:00.000Z`;
  const recent = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString();
  // `suivi`: the RSMC follows a system (cmrs-trace.ts `suivis`). GDACS's copy may no longer say it active: its last
  // advisory of Bertrand was more than ACTIVE_HOURS old on 10/12/2026 at 04:45 while the RSMC still issued bulletins.
  const fresh = suivi || (isScheduled() && (await copieActive(cache, now))) ? LIST_FRESH_ACTIVE_SECONDS : LIST_FRESH_SECONDS;
  const [recents, saison] = await Promise.all([
    cache.islandRead("cyclones:liste", fresh, () => lireListe(recent, now, false), LIST_RETRY_SECONDS),
    // A question never reads the seasons: their copy, however old, or none.
    isScheduled() ? saisons(cache, since, now) : saisonsCopie(cache, now),
  ]);
  // `saisons`: whether the two seasons are known, beyond the last RECENT_DAYS; without them, a past season is never said empty.
  return { ...recents, value: fusionne(recents.value, saison?.value ?? []), saisons: !!saison };
}

/**
 * The list for the scheduled event's turns (cmrs-carte.ts, cmrs-trace.ts), each run by worker.ts in an invocation of its
 * own (`counted`), which does not carry the mark of the scheduled event: marked here, else `islandRead` takes it for a
 * question and serves the copy, however old, without reading GDACS (1.0.1147 to 1.0.1149, 04/12/2026: the list of 08:37
 * served six hours, a cyclone active). A log line each turn: the list read, kept, or not read and how old its copy is.
 */
export async function systemesDeLaTache(cache: Cache, now: Date, qui: string, suivi = false): Promise<Systeme[]> {
  scheduled();
  const l = await systemes(cache, now, suivi);
  // Read during this turn, the copy may be dated a little after `now`: « relue », never « il y a -1 min ».
  const min = Math.max(0, Math.round((now.getTime() - l.fetchedAt.getTime()) / 60_000));
  if (l.stale || min * 60 > LIST_FRESH_SECONDS) console.error(`${qui} : liste de GDACS non relue, copie d'il y a ${min} min`);
  else console.log(`${qui} : liste de GDACS ${min === 0 ? "relue" : `gardée (lue il y a ${min} min)`}, ${l.value.length} systèmes`);
  await preparerAvis(cache, l.value, now, qui);
  return l.value;
}

/** Whether the recent list's copy has an active system: read from the copy alone, never from GDACS. */
export async function copieActive(cache: Cache, now: Date): Promise<boolean> {
  const avant = await cache.peek<Systeme[]>("cyclones:liste").catch(() => undefined);
  return !!avant?.value.some((s) => isActive(s, now));
}

export function isActive(s: Systeme, now: Date): boolean {
  return now.getTime() - new Date(s.fin).getTime() < ACTIVE_HOURS * 3600_000 && s.debut <= now.toISOString();
}

/** A system's last advisory, with its stage. */
export async function dernierAvis(cache: Cache, s: Systeme): Promise<Cached<Avis | undefined>> {
  return cache.get(`cyclones:avis:${s.id}:${s.episode}`, TIMELINE_FRESH_SECONDS, async () => {
    const ep = await getJson<{ properties?: { impacts?: { resource?: { timeline?: string } }[] } }>(
      SOURCE.id,
      `${API}/events/getepisodedata?eventtype=TC&eventid=${s.id}&episodeid=${s.episode}`,
      20_000,
    );
    const timeline = ep.properties?.impacts?.find((i) => i.resource?.timeline)?.resource?.timeline;
    if (!timeline?.startsWith(`${API}/export/gettimeline`)) throw new Error(`gdacs : pas d'avis pour ${s.nom}`);
    return parseTimeline(await getJson(SOURCE.id, timeline, 20_000));
  });
}

/**
 * The last advisory read of a system, whatever its episode, in the durable store (the Worker's KV), under GDACS's
 * eventid: a view is never served another system's. Written by the scheduled event only, once per new episode.
 */
const AVIS_GARDE = (id: number) => `cyclones:avis-garde:${id}`;
interface AvisGarde {
  id: number;
  episode: number;
  avis?: Avis;
}

/**
 * For the scheduled event (`systemesDeLaTache`): the last advisory of each active system read and kept, when its
 * episode is new. A view used to read it (two requests, 20 s each at most): the first one after each new advisory
 * waited up to 20 s (04-05/12/2026, 13 views of /cyclones from 1.2 to 20 s).
 */
export async function preparerAvis(cache: Cache, list: Systeme[], now: Date, qui: string): Promise<void> {
  for (const s of list.filter((x) => isActive(x, now)).slice(0, MAX_DETAILED)) {
    try {
      const garde = (await cache.kept<AvisGarde>(AVIS_GARDE(s.id)))?.value;
      if (garde?.id === s.id && garde.episode === s.episode && garde.avis) continue;
      const avis = (await dernierAvis(cache, s)).value;
      await cache.keep(AVIS_GARDE(s.id), { id: s.id, episode: s.episode, avis } satisfies AvisGarde);
      console.log(`${qui} : avis ${s.episode} de ${s.nom} lu${avis ? ` (${avis.stade})` : ", sans stade"}`);
    } catch (err) {
      console.error(`${qui} : avis ${s.episode} de ${s.nom} indisponible`, why(err));
    }
  }
}

/** An active system with the advisory a view can give without reading GDACS. */
export interface Actif {
  systeme: Systeme;
  avis?: Avis;
  /** The advisory served is an earlier episode's of the same system: a newer one is published, not read yet. */
  ancien?: true;
}

/**
 * The active systems (at most a few) with their last advisory read: this episode's, else the previous one of the same
 * system with its own time (`ancien`), else none, said so. Never read while someone waits (`preparerAvis`); only the
 * scheduled event reads an advisory missing here.
 */
export async function actifs(cache: Cache, list: Systeme[], now: Date): Promise<Actif[]> {
  const active = list.filter((s) => isActive(s, now)).slice(0, MAX_DETAILED);
  return Promise.all(active.map(async (systeme): Promise<Actif> => {
    try {
      if (isScheduled()) return { systeme, avis: (await dernierAvis(cache, systeme)).value };
      const ici = await cache.peek<Avis | undefined>(`cyclones:avis:${systeme.id}:${systeme.episode}`);
      if (ici?.value) return { systeme, avis: ici.value };
      const garde = (await cache.kept<AvisGarde>(AVIS_GARDE(systeme.id)))?.value;
      if (garde?.id === systeme.id && garde.avis) return { systeme, avis: garde.avis, ...(garde.episode < systeme.episode && { ancien: true as const }) };
      return { systeme };
    } catch (err) {
      console.error(`source ${SOURCE.id} : dernier avis de ${systeme.nom} indisponible:`, why(err));
      return { systeme };
    }
  }));
}
