/**
 * The budget's registry: every read rundata.re makes, what starts it, how often, at which minute, and what one run
 * takes (subrequests, KV and D1 operations, CPU), with the totals against the limits of src/budget.ts. BUDGET.md is
 * written from it by `npx tsx scripts/build-budget.ts`; test/registre.test.ts fails when BUDGET.md no longer matches,
 * when a file that fetches (through src/http.ts) is reached by no entry, when a shared copy, a page or a tool has no
 * entry, or when a total passes its limit. Change the entry, or the declaration it is derived from, in the PR that
 * changes what a read takes.
 *
 * Derived from what the code declares already: the shared copies (web/partagees.ts: cadence, cold cost, CPU), the
 * agendas read by the scheduled event (providers/agenda.ts), the AROME grids (providers/arome.ts). Declared here: the
 * pages and the tools, as measured over MEASURED (the most subrequests of a view or a call, the refused ones included;
 * its CPU, rounded up), and the GitHub workflows that write to KV or D1.
 *
 * For Node only (it reads the sources to follow their imports): the Worker never imports it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { BUILD_BUDGET, PAGE_BUDGET, SCHEDULED_BUDGET, SERVICE_OPS_LIMIT, SUBREQUEST_LIMIT } from "./budget.js";
import { MINUIT_BUDGET, MINUIT_PAR_PASSAGE } from "./web/minuit.js";
import { PAR_PASSAGE as DATES_PAR_PASSAGE, RELEVE_BUDGET, RELEVE_EVERY, RELEVE_OFFSET } from "./web/dates-releve.js";
import { ENVOI_BUDGET, ENVOI_MAX } from "./push/envoi.js";
import { DETAILS_MAX as CONNECTEUR_DETAILS, PAGES_MAX as CONNECTEUR_PAGES } from "./connecteurs/helloasso.js";
import { IN_FLIGHT } from "./http.js";
import { AGENDAS } from "./providers/agenda.js";
import { LISTED_AFTER_MIN, MAX_NEW_GRIDS } from "./providers/arome.js";
import { REFRESH_EVERY as UV_MESURE_EVERY, REFRESH_OFFSET as UV_MESURE_OFFSET } from "./providers/uv-mesure.js";
import { KINDS as CANDHIS_KINDS, REFRESH_EVERY as CANDHIS_EVERY, REFRESH_OFFSET as CANDHIS_OFFSET, SERIE_OFFSET as CANDHIS_SERIE_OFFSET } from "./providers/candhis.js";
import { IMAGE_OFFSET as CMRS_IMAGE_OFFSET, LISTE_OFFSET as CMRS_LISTE_OFFSET, REFRESH_EVERY as CMRS_EVERY } from "./providers/cmrs-carte.js";
import { FROM_MINUTE as TRACE_FROM, QUIET_MINUTES as TRACE_EVERY } from "./providers/cmrs-trace.js";
import { REFRESH_EVERY as AIR_EVERY, REFRESH_OFFSET as AIR_OFFSET } from "./providers/air-mesures.js";
import { FIRST_HOUR as HS_FIRST, REFRESH_OFFSET as HS_OFFSET } from "./providers/sites-hs.js";
import { FIRST_HOUR as CPF_FIRST, REFRESH_OFFSET as CPF_OFFSET } from "./providers/cpf.js";
import { FIRST_HOUR as UV_MF_FIRST, REFRESH_OFFSET as UV_MF_OFFSET } from "./providers/uv-mf.js";
import { REFRESH_EVERY as CAPTEURS_EVERY, REFRESH_OFFSET as CAPTEURS_OFFSET, SOCIAL_MAX } from "./providers/capteurs.js";
import { REFRESH_EVERY as MARCHES_EVERY, REFRESH_OFFSET as MARCHES_OFFSET, TEXTES_OFFSET as MARCHES_TEXTES_OFFSET } from "./providers/marches-publics.js";
import { EVENEMENT_MINUTES as EMPLOI_FICHE_EVERY, REFRESH_EVERY as EMPLOI_EVERY, REFRESH_OFFSET as EMPLOI_OFFSET } from "./providers/emploi.js";
import { REFRESH_EVERY as IRVE_EVERY, REFRESH_OFFSET as IRVE_OFFSET } from "./providers/irve.js";
import { REFRESH_EVERY as FFCK_EVERY, REFRESH_OFFSET as FFCK_OFFSET } from "./providers/ffck.js";
import { JOUR_HEURE_UTC, JOUR_MINUTE_UTC, REFRESH_EVERY as METEOR_EVERY, REFRESH_OFFSET as METEOR_OFFSET, STATIONS as METEOR_STATIONS } from "./providers/meteor-oi.js";
import { FRESH_SECONDS as PAGE_FRESH_SECONDS, ISLAND_PAGES } from "./web/data.js";
import { SHARED, SHARED_AFTER, type Shared } from "./web/partagees.js";
import { COMMUNE_TILES, DOMAINS, HOME_TILES } from "./web/site.js";

/** Where the measured figures come from. */
export const MEASURED = "du 23/10/2026 23:07 au 25/10/2026 23:07, heure de La Réunion, dans les journaux du Worker";
/**
 * The CPU of the scheduled events as the Worker's logs measure it over a day (cpu_ms of each invocation), against the
 * totals above, which add up each entry's worst run, cold: they bound it from above.
 */
export const CRONS_MESURES = { quand: "du 22/12/2026 07:55 au 23/12/2026 07:55, heure de La Réunion", ms: 154_678, invocations: 432, p95: 892 };

/** The scheduled event's cadence (wrangler.jsonc, `*\/5 * * * *`), in minutes. */
export const EVENT_MINUTES = 5;
/** The CPU a scheduled event may take, ms: fixed for a cron that runs more often than hourly. */
export const SCHEDULED_CPU_MS = 30_000;
/** The memory of an isolate, Mo: every invocation it serves at once shares it. */
export const ISOLATE_MEMORY_MB = 128;

/**
 * `planifiée à part`: a scheduled event of its own cron (wrangler.jsonc), in its own invocation, with its own budget
 * (BUILD_BUDGET): never in the 5 minutes' event nor its worst pass.
 */
export type Trigger = "planifiée" | "planifiée à part" | "visite" | "question" | "actions";
/** `mesuré`: over MEASURED; `code`: read in the code (a bound, a count); `estimé`: from a neighbour's measure. */
export type Basis = "mesuré" | "code" | "estimé";

/** What one run takes, from a cold cache. */
export interface Run {
  /** The invocation's subrequests: fetches, the data center's cache, KV and D1 together. */
  subrequests: number;
  kvReads?: number;
  kvWrites?: number;
  /** KV listings: counted with the writes. */
  kvLists?: number;
  d1Calls?: number;
  d1RowsRead?: number;
  d1RowsWritten?: number;
  /** ms; for a workflow, nothing (it runs on GitHub, not in the Worker). */
  cpuMs: number;
  /** Mo held at once at its peak, declared by the reads of a file of several Mo; left out by the others. */
  memoryMb?: number;
}

export interface Entry {
  id: string;
  trigger: Trigger;
  what: string;
  /** Minutes between two runs; undefined for a visit or a question (once per view) and a workflow run on each merge. */
  every?: number;
  /** The shortest `every`, when it depends on what is read (the volcano in alert). */
  shortest?: number;
  /** The minute of the day (UTC) of its first run, modulo `every`. */
  offset?: number;
  /**
   * A scheduled entry run after the event's reads in its own `counted(BUILD_BUDGET, …)` (worker.ts `scheduled`), in the
   * same invocation: the name its log line starts with (« capteurs amateurs : … »). Its subrequests never draw on
   * SCHEDULED_BUDGET; each queue is held to BUILD_BUDGET, and the invocation's total, queues and all, to the platform's.
   */
  queue?: string;
  /** A queue's own budget when it is not BUILD_BUDGET (`counted(MINUIT_BUDGET, …)`, web/minuit.ts). */
  queueBudget?: number;
  run: Run;
  /** Where its reads start: files whose imports reach every source it reads. Never a file that reaches them all. */
  from: string[];
  basis: Basis;
}

// --- The scheduled event -------------------------------------------------------------------------------------------

// The public sites that do not answer (sans-reponse.ts): 5 when the table was made (scripts/sans-reponse.sql), 20
// counted to leave room. The page and the tool read the rows and the last recheck, at most every 15 minutes.
const SANS_REPONSE_HOSTS = 20;
const SANS_REPONSE_D1 = { d1Calls: 2, d1RowsRead: SANS_REPONSE_HOSTS + 1 };

// What a shared copy's refresh takes besides its build: its write to KV.
const COPY_WRITE = 1;
// Where each shared copy's build reads from (web/data.ts builds them from these tools and sources).
const SHARED_FROM: Record<string, string[]> = {
  metar: ["src/providers/metar.ts"],
  vigilance: ["src/providers/vigilance.ts"],
  "web:crues": ["src/tools/crues.ts"],
  "web:actualites": ["src/tools/actualites.ts"],
  "web:bus": ["src/tools/transports.ts", "src/providers/transit.ts", "src/providers/gtfsrt.ts"],
  "web:trafic": ["src/tools/transports.ts", "src/tools/littoral.ts", "src/providers/transit.ts"],
  "web:electricite": ["src/tools/electricite.ts"],
  "web:coupures": ["src/tools/coupures.ts"],
  "web:air": ["src/tools/air.ts"],
  "mer:satellites": ["src/providers/acspo.ts", "src/providers/modis.ts"],
  "mer:passages": ["src/providers/viirs.ts"],
  "web:mer": ["src/tools/mer.ts"],
  "web:calendrier": ["src/tools/calendrier.ts"],
  "web:sport": ["src/tools/sport.ts", "src/providers/sport.ts"],
  seismes: ["src/providers/seismes.ts"],
  "tco:communiques": ["src/providers/tco-communiques.ts"],
  "onf:sentiers": ["src/providers/sentiers.ts"],
  "web:volcan": ["src/tools/volcan.ts", "src/providers/ovpf-pdf.ts", "src/providers/ovpf-bulletin.ts"],
  "web:courant": ["src/tools/courant.ts"],
  "ens:ile": ["src/providers/ensemble.ts"],
  "web:chiffres": ["src/tools/meteo.ts", "src/providers/velos.ts", "src/providers/sentiers.ts", "src/sans-reponse.ts"],
  "web:chiffres:evenements": ["src/tools/agenda.ts"],
};
// The traffic's copy reads the 8 bus stations' timetables in 2 D1 calls (the patterns, about 811 rows, and the passes,
// about 23), as the D1 analytics count them.
// /bus's copy reads the same, every 5 minutes since 22/11/2026; the traffic's keeps them, for a /bus copy it finds old.
// Since 23/12/2026, once for each isolate (tools/transports.ts `stationDepartures`): declared as the first copy's reads.
const SHARED_D1: Record<string, Pick<Run, "d1Calls" | "d1RowsRead">> = {
  "web:bus": { d1Calls: 2, d1RowsRead: 840 },
  "web:trafic": { d1Calls: 2, d1RowsRead: 840 },
  // The state of the OVPF-IPGP's site (tools/volcan.ts), in the copy of /sites-sans-reponse.
  "web:volcan": SANS_REPONSE_D1,
  // The silent sites, counted.
  "web:chiffres": SANS_REPONSE_D1,
};

// Copies the scheduled event collects and a build reads from KV (src/worker.ts `configure`): the measures at Atmo
// Réunion's stations and the sensors of private people.
// And the FFCK's calendar, which the scheduled event keeps (providers/ffck.ts), in /sport's copy.
const SHARED_KV: Record<string, number> = { "web:air": 2, "web:electricite": 1, "web:sport": 1 };
// Writes of KV besides the copy's own: rundata.re's archive of EDF's production (providers/edf.ts `archiver`), once
// an hour, by the build that has the day's copy, with what the pass has left (its subrequests outside the cold cost).
// And the camera's last picture, kept in KV by each build of /volcan's copy (providers/ovpf-bulletin.ts CAMERA_KV).
const SHARED_KV_WRITES: Record<string, number> = { "web:electricite": 1, "web:volcan": 1 };

// Never built alone over MEASURED: their CPU is that of the page that shows them; the vigilance's and the rivers', measured in Node; the earthquakes' and the ONF's map's, estimated from /volcan's and /sentiers's.
const SHARED_ESTIMATED = new Set(["web:coupures", "metar", "vigilance", "seismes", "onf:sentiers", "web:crues", "mer:satellites", "web:calendrier", "web:chiffres", "web:chiffres:evenements", "tco:communiques"]);

const sharedEntry = (s: Shared, after: boolean): Entry => ({
  id: s.key,
  trigger: "planifiée",
  what: after ? "copie partagée, avec ce que les autres ont laissé" : "copie partagée (KV)",
  every: typeof s.every === "number" ? s.every : s.range?.usual,
  ...(typeof s.every !== "number" && s.range && { shortest: s.range.shortest }),
  offset: s.offset ?? 0,
  run: { subrequests: (s.cold ?? 0) + COPY_WRITE, ...(SHARED_KV[s.key] && { kvReads: SHARED_KV[s.key] }), kvWrites: COPY_WRITE + (SHARED_KV_WRITES[s.key] ?? 0), ...SHARED_D1[s.key], cpuMs: s.cpu ?? 0 },
  from: SHARED_FROM[s.key] ?? [],
  basis: SHARED_ESTIMATED.has(s.key) ? "estimé" : "mesuré",
});

// About 30 ms each, the 4 read at 22:35:43 on 25 October 2026 having taken 121 ms with the event's own 13.
const PLANNED_AGENDA_CPU_MS = 30;
const PLANNED_EVERY_SECONDS = 3600; // tools/agenda.ts, PLANNED_FRESH_SECONDS

const SCHEDULED: Entry[] = [
  {
    id: "arome:veille",
    trigger: "planifiée",
    what: "AROME : le dernier run publié, et les grilles qu'il reste à lire",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 3, kvReads: 1, cpuMs: 15 },
    from: ["src/providers/arome.ts"],
    basis: "mesuré",
  },
  {
    id: "arome:grilles",
    trigger: "planifiée",
    what: `AROME : les grilles d'un nouveau run, ${MAX_NEW_GRIDS} au plus par passage, 3 de relief`,
    // About 90 grids a run, one run every 6 hours: counted as two passes at the cap a run, for the day's total. The first ones come
    // out LISTED_AFTER_MIN after the run's start, never at 00:00 UTC.
    every: 3 * 60,
    offset: LISTED_AFTER_MIN % (3 * 60),
    run: { subrequests: MAX_NEW_GRIDS + 3, kvWrites: 2, cpuMs: 60 },
    from: ["src/providers/arome.ts"],
    basis: "code",
  },
  {
    id: "partagees:liste",
    trigger: "planifiée",
    what: "copies partagées : la liste des clés KV, une pour les copies et celles d'après",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 1, kvLists: 1, cpuMs: 0 },
    from: [],
    basis: "code",
  },
  ...SHARED.map((s) => sharedEntry(s, false)),
  ...SHARED_AFTER.map((s) => sharedEntry(s, true)),
  // Météo-France's official map (providers/vigilance-carte.ts), in the vigilance's copy, outside its cost: its state read
  // at each of its builds; a new bulletin kept (its time of issue read in the PDF, 40 ms in Node, the PDF and the state
  // written); a picture by Cloudflare's browser (the call, the picture and the state written), 24 a day at most.
  // The alerts a push follows (alertes-etat.ts): their state read at each event, from the copies just kept (no source
  // read, the copies in memory), and written when it changes. It keeps the last bulletin and /volcan copy taken, so it
  // is written at each new one: at most once an event, counted so (the usual, /volcan every 30 minutes and a few
  // bulletins a day, is about 60 a day).
  {
    id: "alertes:etat",
    trigger: "planifiée",
    what: "alertes à suivre (vigilance orange ou rouge, alerte cyclonique, niveau du volcan) : leur état (KV), une ligne de journal à chaque changement, envoyée par l'entrée suivante une fois les alertes ouvertes",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 2, kvReads: 1, kvWrites: 1, cpuMs: 1 },
    from: ["src/alertes-etat.ts"],
    basis: "code",
  },  // The alerts sent to the phones once open (push/envoi.ts, web/alertes-drapeau.ts; nothing while closed, production
  // until the flag), in a budget of their own after the event's reads. Each event: the pause's KV read and the message
  // going out read in D1. A batch: ENVOI_MAX pushes (2.5 ms of CPU each, measured in Node with WebCrypto), the gone
  // subscriptions deleted a hundred at a time, the changes' keys and the cursor written. Declared at a busy season's
  // pace: 10 messages a month to 10 000 subscriptions (ABONNES_MAX), 5 batches each, so one batch every 864 minutes.
  {
    id: "alertes:envoi",
    queue: "envoi des alertes",
    queueBudget: ENVOI_BUDGET,
    trigger: "planifiée",
    what: "alertes sur le téléphone, une fois ouvertes : la pause (KV) et le message en cours (D1) lus à chaque passage",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 2, kvReads: 1, d1Calls: 1, d1RowsRead: 1, cpuMs: 1 },
    from: ["src/push/envoi.ts"],
    basis: "code",
  },
  {
    id: "alertes:envoi:lot",
    queue: "envoi des alertes",
    queueBudget: ENVOI_BUDGET,
    trigger: "planifiée",
    what: `alertes sur le téléphone, une fois ouvertes : un lot de ${ENVOI_MAX} abonnements (D1), un envoi chacun, les abonnements disparus effacés`,
    every: 864,
    offset: 0,
    run: { subrequests: ENVOI_MAX + ENVOI_MAX / 100 + 10, d1Calls: ENVOI_MAX / 100 + 10, d1RowsRead: ENVOI_MAX + 1, d1RowsWritten: ENVOI_MAX + 10, cpuMs: 2.5 * ENVOI_MAX },
    from: ["src/push/envoi.ts"],
    basis: "code",
  },

  {
    id: "vigilance:carte",
    trigger: "planifiée",
    what: "carte officielle de la vigilance : son état (KV), lu à chaque copie de la vigilance",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 1, kvReads: 1, cpuMs: 0 },
    from: ["src/providers/vigilance-carte.ts"],
    basis: "code",
  },
  {
    id: "vigilance:carte:bulletin",
    trigger: "planifiée",
    what: "carte officielle de la vigilance : un nouveau bulletin gardé (le PDF et l'état, KV), puis son image par le navigateur de Cloudflare (l'image et l'état), 24 images par jour au plus",
    every: 60,
    offset: 0,
    run: { subrequests: 5, kvWrites: 4, cpuMs: 40 },
    from: ["src/providers/vigilance-carte.ts"],
    basis: "code",
  },
  // The RSMC's forecast track map, while GDACS has an active system or the RSMC follows one: GDACS's list, a copy of the
  // island (cold: the copy looked for in the data center and in KV, 2 pages, the copy written in both, 7), the RSMC's bulletins kept (KV, when GDACS has none),
  // the state (KV), one request to Météo-France, and the state written; for the image, the image written too (KV).
  // Outside a system, the list of GDACS and the bulletins kept alone. GDACS's list itself is read again every
  // LIST_FRESH_SECONDS (30 min) by whichever turn comes first, these or the bulletin's; while a system of its copy is
  // active or the RSMC follows one, every 10 minutes, by the list's own turn outside the bulletin's minutes
  // (cmrs:gdacs, providers/cyclones.ts): counted cold in every run of each.
  {
    id: "cmrs:liste",
    queue: "carte du CMRS",
    trigger: "planifiée",
    what: "carte de prévision de trajectoire du CMRS : la liste de ses bulletins (Météo-France), pendant un système actif ou suivi par le CMRS\u00a0; la liste de GDACS relue au passage quand sa copie a plus de 30 min, plus de 8 min tant qu'un système est actif ou suivi",
    every: CMRS_EVERY,
    offset: CMRS_LISTE_OFFSET,
    run: { subrequests: 11, kvReads: 4, kvWrites: 3, cpuMs: 10 },
    from: ["src/providers/cmrs-carte.ts"],
    basis: "code",
  },
  {
    id: "cmrs:image",
    queue: "carte du CMRS",
    trigger: "planifiée",
    what: "carte de prévision de trajectoire du CMRS : l'image (Météo-France), gardée dans KV sous son empreinte, pendant un système actif ou suivi par le CMRS",
    every: CMRS_EVERY,
    offset: CMRS_IMAGE_OFFSET,
    run: { subrequests: 12, kvReads: 4, kvWrites: 4, cpuMs: 10 },
    from: ["src/providers/cmrs-carte.ts"],
    basis: "code",
  },
  // The RSMC's last bulletin (WTIO31), from 25 minutes to 2 h 30 after each synoptic hour: GDACS's list, a copy of the
  // island (cold, 7), the state (KV), one request to the NOAA's copy, and the state written. While GDACS has no system,
  // every QUIET_MINUTES; the state written then on a new position, or for the time of the read while a system is
  // followed, at most once every QUIET_MINUTES (4 an hour). While GDACS has one active or the RSMC follows one, every 5
  // minutes, written on a new position.
  // Counted all day, as if every hour were in those minutes, and each read written.
  {
    id: "cmrs:trace",
    queue: "trace du CMRS",
    trigger: "planifiée",
    what: "bulletin du CMRS (WTIO31, copie de la NOAA) : position et stade gardés dans KV, et l'heure de la lecture tant qu'un système est suivi, toutes les 5 min tant qu'un système est actif ou suivi\u00a0; la liste de GDACS relue au passage quand sa copie a plus de 30 min, plus de 8 min tant qu'un système est actif ou suivi",
    every: TRACE_EVERY,
    shortest: 5,
    offset: TRACE_FROM,
    run: { subrequests: 10, kvReads: 2, kvWrites: 2, cpuMs: 10 },
    from: ["src/providers/cmrs-trace.ts"],
    basis: "code",
  },
  // GDACS's list on its own, every 5 minutes outside the bulletin's minutes and the map's turns: the copy (data center,
  // then KV), the RSMC's state (KV) when the copy has no active system; then, while a system is active or followed and the
  // copy is past LIST_FRESH_ACTIVE_SECONDS (every second run), GDACS's list (cold, 7) and the copy written. Counted as if
  // every run read it, all day.
  {
    id: "cmrs:gdacs",
    queue: "liste de GDACS",
    trigger: "planifiée",
    what: "liste des systèmes tropicaux de GDACS, hors des minutes du bulletin du CMRS : relue toutes les 10 min tant qu'un système est actif dans sa copie ou suivi par le CMRS\u00a0; sinon la copie seule, sans requête à GDACS",
    every: 5,
    offset: 0,
    run: { subrequests: 9, kvReads: 2, kvWrites: 1, cpuMs: 10 },
    from: ["src/providers/cmrs-trace.ts"],
    basis: "code",
  },
  {
    id: "agendas:planifies",
    trigger: "planifiée",
    what: "agendas lus par la tâche planifiée : leur copie commune (KV), lue à chaque passage, écrite après une lecture",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 1, kvReads: 1, cpuMs: 0 },
    from: [],
    basis: "code",
  },
  {
    id: "agendas:planifies:ecriture",
    trigger: "planifiée",
    what: "agendas lus par la tâche planifiée : l'écriture de leur copie commune",
    every: PLANNED_EVERY_SECONDS / 60,
    offset: 0,
    run: { subrequests: 1, kvWrites: 1, cpuMs: 0 },
    from: [],
    basis: "code",
  },
  ...AGENDAS.filter((a) => a.planifie).map((a): Entry => ({
    id: `agenda:${a.id}`,
    trigger: "planifiée",
    what: `agenda lu par la tâche planifiée : ${a.nom}`,
    every: (a.relecture ?? PLANNED_EVERY_SECONDS) / 60,
    offset: (a.decalage ?? 0) / 60,
    run: { subrequests: a.requetes ?? 1, cpuMs: PLANNED_AGENDA_CPU_MS },
    from: ["src/providers/agenda.ts"],
    basis: "mesuré",
  })),
  // A failed read (http.ts) is written down after the response, wherever it happens (sans-reponse.ts): the hosts' states
  // read again at most every 10 minutes by an isolate, then a write only for a host that enters the list.
  {
    id: "sans-reponse:echecs",
    trigger: "planifiée",
    what: "sites sans réponse : l'état des sites relu quand une lecture échoue (D1), au plus toutes les 10 minutes par isolat, après la réponse aussi pour une vue ou une question\u00a0; une écriture de plus pour un site qui entre dans la liste",
    every: 10,
    offset: 0,
    run: { subrequests: 1, d1Calls: 1, d1RowsRead: SANS_REPONSE_HOSTS, cpuMs: 2 },
    from: ["src/sans-reponse.ts"],
    basis: "estimé",
  },
  // A shared copy late for its refresh (web/partagees.ts SharedFallback): its last failure read with it, and written
  // after a failed try, at most once per breaker for all the data centers; only while its source does not answer.
  {
    id: "copies:echecs",
    trigger: "planifiée",
    what: "copies partagées : l'échec d'une copie en retard, lu avec elle et écrit après un essai manqué (KV), au plus une fois toutes les 5 minutes par copie pour tous les centres de données, seulement quand sa source ne répond pas",
    every: 5,
    offset: 0,
    run: { subrequests: 2, kvReads: 1, kvWrites: 1, cpuMs: 0 },
    // KV only: its file's imports reach every source.
    from: [],
    basis: "code",
  },
  // Its own budget (BUILD_BUDGET), after the event's reads: one GET per site not come back, the writes in one batch.
  {
    id: "sans-reponse:reverification",
    queue: "sites sans réponse",
    trigger: "planifiée",
    what: "sites sans réponse : la revérification quotidienne, une lecture par site (D1 et sites), à 06:00 heure de La Réunion",
    every: 24 * 60,
    offset: 2 * 60,
    run: { subrequests: SANS_REPONSE_HOSTS + 2, d1Calls: 2, d1RowsRead: SANS_REPONSE_HOSTS, d1RowsWritten: SANS_REPONSE_HOSTS + 1, cpuMs: 30 },
    from: ["src/sans-reponse.ts"],
    basis: "estimé",
  },
  // The communes' page copies built again after midnight in La Réunion (web/minuit.ts), from 00:00 to 00:40, at most
  // MINUIT_PAR_PASSAGE communes an event in its own budget (MINUIT_BUDGET): 24 communes in six events, declared here as
  // one event every 4 hours so that the day's total is the night's. From cold, a commune's two copies took 87
  // subrequests in the middle, 117 at most, and 300 ms of CPU (first views after midnight, 21 to 24/11/2026, Worker
  // logs); its event gives up past its budget, the next goes on. KV: the copy read (peek) and read again before its
  // write (islandPut), then written, for each of the two.
  {
    id: "minuit:communes",
    queue: "copies de minuit",
    queueBudget: MINUIT_BUDGET,
    trigger: "planifiée",
    what: `copies de minuit : web:lieu et web:commune de ${MINUIT_PAR_PASSAGE} communes par passage, de 00:00 à 00:40 heure de La Réunion, celles d'avant minuit seulement`,
    every: 4 * 60,
    offset: 0,
    run: { subrequests: MINUIT_BUDGET, kvReads: 4 * MINUIT_PAR_PASSAGE, kvWrites: 2 * MINUIT_PAR_PASSAGE, cpuMs: 300 * MINUIT_PAR_PASSAGE },
    from: ["src/web/minuit.ts"],
    basis: "mesuré",
  },
  // The pages of the sitemap looked at for the day they last changed (web/dates-releve.ts), DATES_PAR_PASSAGE an event
  // in its own budget (RELEVE_BUDGET), each once a day: some 205 pages, so 52 of the day's 96 events, the others one
  // read of KV. Declared at every event, its ceiling. A page's CPU as a view of its kind, some 100 ms.
  {
    id: "pages:dates",
    queue: "dates des pages",
    queueBudget: RELEVE_BUDGET,
    trigger: "planifiée",
    what: `dates des pages : ${DATES_PAR_PASSAGE} pages du sitemap relues par passage, chacune une fois par jour, pour la date de leur dernier changement`,
    every: RELEVE_EVERY,
    offset: RELEVE_OFFSET,
    run: { subrequests: RELEVE_BUDGET, kvReads: 1 + 4 * DATES_PAR_PASSAGE, kvWrites: 1, cpuMs: 100 * DATES_PAR_PASSAGE },
    from: ["src/web/dates-releve.ts"],
    basis: "estimé",
  },
  // The national file (about 9 Mo, 125 000 lines), read after the event's other reads. In the Worker's logs (26/10, its
  // first four runs against the sixteen runs of the same minutes before): about 160 ms of CPU more on average, 260 at
  // most, rounded up here; 9 to 17 Mo held besides its 9 Mo of text (measured in Node on the real file).
  {
    id: "irve:etat",
    queue: "bornes de recharge",
    trigger: "planifiée",
    what: "bornes de recharge : la part de La Réunion du fichier national (environ 9 Mo), écrite dans KV après les autres lectures",
    every: IRVE_EVERY,
    offset: IRVE_OFFSET,
    run: { subrequests: 2, kvWrites: 1, cpuMs: 300, memoryMb: 30 },
    from: ["src/providers/irve.ts"],
    basis: "estimé",
  },
  // The copy read from KV, the file of the day (its address, then its storage: 2 subrequests), and the day before's too
  // in the first hours of the day (2 more), the copy written when the latest hour changed: 4, 6 at most. Read line by
  // line, never whole: no memory declared. CPU measured in a Worker on 29/10/2026: 50 ms for the file of the morning,
  // 193 to 254 ms for a whole day's.
  {
    id: "air:mesures",
    queue: "mesures de l'air",
    trigger: "planifiée",
    what: "qualité de l'air : les mesures horaires des stations d'Atmo Réunion, leurs lignes du fichier national du LCSQA (jusqu'à 12,5 Mo, lu ligne à ligne), écrites dans KV quand la dernière heure change",
    every: AIR_EVERY,
    offset: AIR_OFFSET,
    run: { subrequests: 6, kvReads: 1, kvWrites: 1, cpuMs: 260 },
    from: ["src/providers/air-mesures.ts"],
    basis: "mesuré",
  },
  // The copy read from KV, the Arcep's file of the day (0.5 to 2.2 Mo, read whole and parsed), the copy written: 3.
  // Once a day: from 10:30 UTC, every hour at half past until 19:30 while the file is not out (a 404: 1 subrequest and the
  // copy's read each time), then the copy's read only. CPU measured in Node, parse and filter: 21.5 ms at most on the
  // file of 22/10/2026 (2.17 Mo), 6.3 on that of 29/10 (0.87 Mo); rounded up for a Worker. Memory estimated.
  {
    id: "antennes:hors-service",
    queue: "sites mobiles hors service",
    trigger: "planifiée",
    what: "sites mobiles hors service : les lignes de La Réunion du fichier quotidien de l'Arcep (0,5 à 2,2 Mo), écrites dans KV une fois par jour",
    every: 24 * 60,
    offset: HS_FIRST * 60 + HS_OFFSET,
    run: { subrequests: 3, kvReads: 1, kvWrites: 1, cpuMs: 40, memoryMb: 15 },
    from: ["src/providers/sites-hs.ts"],
    basis: "estimé",
  },
  // The copy read from KV, the count of La Réunion's lines in the Caisse des Dépôts' catalogue, those lines (about
  // 780 Ko of JSON, the chosen fields only), the copy written (about 430 Ko): 4. Once a day: from 12:15 UTC, every hour
  // at 15 past until 18:15 while the catalogue does not answer (the copy's read and the failed request each time), then
  // the copy's read only. CPU measured in Node on the export of 03/11/2026, parse, keep and sort: 12 ms (median of 30),
  // 46 the first time; rounded up for a Worker. Memory: 6 Mo of heap more in Node at its peak, the export's text (0.8 Mo)
  // and the copy held besides; rounded up.
  {
    id: "cpf:formations",
    queue: "formations CPF",
    trigger: "planifiée",
    what: "formations CPF : les lignes de La Réunion du catalogue de Mon Compte Formation (Caisse des Dépôts, environ 780 Ko), écrites dans KV une fois par jour",
    every: 24 * 60,
    offset: CPF_FIRST * 60 + CPF_OFFSET,
    run: { subrequests: 4, kvReads: 1, kvWrites: 1, cpuMs: 60, memoryMb: 10 },
    from: ["src/providers/cpf.ts"],
    basis: "estimé",
  },
  // The copy read from KV, Météo-France's GRIB2 file of the run of 0 h UTC (3.2 Mo), the copy written (about 6 Ko): 3.
  // Once a day: from 08:20 UTC, every 30 minutes while the file is not out (a 404: 1 subrequest and the copy's read each
  // time), then the copy's read at most, none once the isolate knows the run is read. CPU measured in Node, cold, a pass
  // that unpacks tomorrow's field (the usual one):
  // 80 to 106 ms, of which about 45 to unpack, on a loaded machine (25/12/2026); twice the unpacking once, the first
  // run read. Memory: the file and a buffer of 3 Mo for the samples.
  {
    id: "uv:meteofrance",
    queue: "indice UV de Météo-France",
    trigger: "planifiée",
    what: "indice UV de Météo-France : le fichier GRIB2 du calcul de 0 h UTC (3,2 Mo), l'indice de demain sur l'île écrit dans KV une fois par jour",
    every: 24 * 60,
    offset: UV_MF_FIRST * 60 + UV_MF_OFFSET,
    run: { subrequests: 3, kvReads: 1, kvWrites: 1, cpuMs: 120, memoryMb: 12 },
    from: ["src/providers/uv-mf.ts"],
    basis: "mesuré",
  },
  // The copy read from KV, one request to Sensor.Community for the whole island, the copy written when its sensors
  // changed or an hour after: 3. Its answer is a list of a few sensors at most (none on 29/10/2026).
  {
    id: "capteurs:air",
    queue: "capteurs amateurs",
    trigger: "planifiée",
    what: "capteurs amateurs de particules (Sensor.Community) : les 5 dernières minutes sur l'île, une requête, gardées 2 heures dans KV",
    every: CAPTEURS_EVERY,
    offset: CAPTEURS_OFFSET,
    run: { subrequests: 3, kvReads: 1, kvWrites: 1, cpuMs: 10 },
    from: ["src/providers/capteurs.ts"],
    basis: "code",
  },
  // In the pass at 10 past the hour besides (capteurs:air): sensors.social's list of the last hour, then one request per
  // sensor of the island, SOCIAL_MAX at most (10), the ones that sent last (1 sensor on 09/11/2026: 2 requests). Same copy,
  // same write.
  {
    id: "capteurs:social",
    queue: "capteurs amateurs",
    trigger: "planifiée",
    what: `capteurs amateurs de particules (sensors.social) : la dernière heure sur l'île, sa liste puis une requête par capteur de l'île (les ${SOCIAL_MAX} qui ont émis en dernier au plus), dans la copie de capteurs:air`,
    every: 60,
    offset: CAPTEURS_OFFSET,
    run: { subrequests: 1 + SOCIAL_MAX, cpuMs: 10 },
    from: ["src/providers/capteurs.ts"],
    basis: "code",
  },
  // MétéoR-OI's stations (providers/meteor-oi.ts), in an event of their own cron (wrangler.jsonc): the copy read from KV,
  // one file per station (each read every REFRESH_EVERY minutes, never more than once in 5 as the association asked),
  // the copy written. CPU: about 0.2 ms to read a file of 8 Ko, rounded up for all of them.
  {
    id: "meteor:stations",
    trigger: "planifiée à part",
    what: `stations de MétéoR-OI : la copie lue, le fichier de chacune des ${METEOR_STATIONS.length} stations du portail de l'association, la copie écrite`,
    every: METEOR_EVERY,
    offset: METEOR_OFFSET,
    run: { subrequests: METEOR_STATIONS.length + 2, kvReads: 1, kvWrites: 1, cpuMs: 20 },
    from: ["src/providers/meteor-oi.ts"],
    basis: "code",
  },
  // In the same event, the first pass after each round hour: the stations' hours read from KV, that hour's rain added
  // from the files just read, written back (meteor-oi.ts, heures). That pass costs 2 subrequests more than the others.
  {
    id: "meteor:heures",
    trigger: "planifiée à part",
    what: "stations de MétéoR-OI, la première passe après chaque heure ronde : les heures gardées lues, la pluie de l'heure ajoutée d'après les fichiers déjà lus, les heures écrites",
    every: 60,
    offset: METEOR_OFFSET,
    run: { subrequests: 2, kvReads: 1, kvWrites: 1, cpuMs: 2 },
    from: ["src/providers/meteor-oi.ts"],
    basis: "code",
  },
  // Each MétéoR-OI station's day (providers/meteor-oi.ts JOURS_KEY), for historique_meteo: at the pass of 23:53 in La
  // Réunion only, in the same invocation as meteor:stations and its budget, from the files that pass reads anyway. The
  // days kept read from KV and written again: a read and a write once a day (test/meteor-oi.test.ts holds the two
  // within BUILD_BUDGET together).
  {
    id: "meteor:jours",
    trigger: "planifiée à part",
    what: "jours des stations de MétéoR-OI : la pluie depuis minuit et les températures extrêmes du jour de chaque station, prises dans les fichiers lus à 23:53 heure de La Réunion, ajoutées aux jours gardés (KV, 400 jours) pour historique_meteo",
    every: 24 * 60,
    offset: JOUR_HEURE_UTC * 60 + JOUR_MINUTE_UTC,
    run: { subrequests: 2, kvReads: 1, kvWrites: 1, cpuMs: 5 },
    from: ["src/providers/meteor-oi.ts"],
    basis: "code",
  },
  // The radar's last 6 hours (web/pluie-retro.ts), at every run: the history read from KV, the latest image, the
  // history written when the image is new or a gap grows: 2 or 3 subrequests (counted in test/pluie-retro.test.ts,
  // without KV's token); about once a quarter of an hour, the 24 hours read and written besides (2 more); 7 at most,
  // when Météo-France refuses the token (401) and the image is asked again with KV's token, then with a new one. The
  // token itself, read from KV or taken anew, is in meteofrance:jeton below. CPU measured in Node on the real image of
  // 22/10/2026 (HDF5, grid, history): 106 ms at the first run, 32 ms after; rounded up for a Worker. The 3 hours
  // weighed 9 to 51 Ko, the 6 hours twice that. Without the image due (an error, a copy kept, an image late: 10 runs
  // of 461 in 38 hours from 29/10/2026 18:00), up to two more reads of the radar a minute apart, one subrequest and
  // about 32 ms each: 9 and 200 ms at most. Since 01/11/2026 each image of 5 minutes keeps its lame d'eau in mm besides
  // (web/pluie-radar.ts, `mmChar`), with no read or write more: +48 % on the images of the rainy 31/10/2026, so 7 Mo.
  // Measured again in Node on 23/12/2026: the HDF5 image 30 ms, the grid 8 ms, the 6 hours read, lengthened and written
  // 0.3 ms dry (38 Ko) to 15 ms with rain over the whole island at every image (3.4 Mo), the 24 hours 0.3 to 3.4 ms: about
  // 40 ms a run, 55 in heavy rain. At most, two more reads of the radar (2 × 38 ms) besides: 120 ms, no longer 200.
  {
    id: "radar:6h",
    queue: "historique radar",
    trigger: "planifiée",
    what: "pluie radar des 6 dernières heures pour le rejeu de /meteo : la dernière image de Météo-France ajoutée dans KV quand elle est nouvelle, ou un trou daté, et chaque quart d'heure une image gardée 24 heures",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 9, kvReads: 2, kvWrites: 2, cpuMs: 120, memoryMb: 7 },
    from: ["src/web/pluie-retro.ts"],
    basis: "estimé",
  },
  // The radar's week (web/radar-semaine.ts), in the radar's run above once an hour: a read and a write of the week, and
  // of the day it ends in, two days when its hours run over midnight. Outside the run's cost (`unmeasured`), with what
  // it has left, as rundata.re's archive of EDF's production: no subrequest counted in the pass, its calls to KV here.
  // CPU: the strongest rain of an hour's 12 images and about 2 Mo of JSON read and written at the most (a rainy week).
  {
    id: "radar:7j",
    queue: "historique radar",
    trigger: "planifiée",
    what: "semaine du radar pour le rejeu 7 jours de /meteo : chaque heure finie ajoutée par le passage du radar, la pluie la plus forte de l'heure, et chaque image de 5 min dans la clé de son jour",
    every: 60,
    offset: 5,
    run: { subrequests: 0, kvReads: 3, kvWrites: 3, cpuMs: 40, memoryMb: 10 },
    from: ["src/web/radar-semaine.ts"],
    basis: "estimé",
  },
  // The Météo-France token shared by every isolate (providers/mf-auth.ts), for the scheduled event, the visits and the
  // questions alike. Read from KV by an isolate at its first need, once it expires and after a 401: at most once per
  // invocation that reads Météo-France, 1 126 from 29/10/2026 18:00 to 30/10 18:00 in the Worker's logs (803 visits or
  // questions, 323 runs of the scheduled event), counted here as one a minute; far fewer in fact, since an isolate
  // keeps it in memory. Written with each new token: one an hour when the isolates share it (it is renewed 5 minutes
  // before its hour is out), counted here as two, for two isolates renewing it at the same time.
  {
    id: "meteofrance:jeton",
    trigger: "planifiée",
    what: "jeton Météo-France commun à tous les isolats : lu dans KV au premier besoin d'un isolat, à son échéance, après un refus (401) ou par le passage planifié quand son isolat n'en tient pas un bon pour 15 minutes de plus, au plus une fois par invocation",
    every: 1,
    offset: 0,
    run: { subrequests: 1, kvReads: 1, cpuMs: 0 },
    from: ["src/providers/mf-auth.ts"],
    basis: "estimé",
  },
  {
    id: "meteofrance:jeton:nouveau",
    trigger: "planifiée",
    what: "jeton Météo-France commun à tous les isolats : un nouveau jeton demandé au portail et écrit dans KV par le passage planifié, 15 minutes avant l'échéance du précédent, soit environ toutes les 40 minutes",
    every: 40,
    offset: 0,
    run: { subrequests: 2, kvWrites: 1, cpuMs: 0 },
    from: ["src/providers/mf-auth.ts"],
    basis: "estimé",
  },
  // The copy read from KV, one offer's page (about 217 Ko, searched for its labels by position, never built), the copy
  // written when it changed: never two pages at once on the site. CPU and memory estimated from the page's size, to be
  // measured in a Worker.
  {
    id: "emploi:offres",
    queue: "offres d'emploi",
    trigger: "planifiée",
    what: "emploi public : la page d'une offre de Choisir le service public à chaque événement, la plus récente pas encore lue, sinon chaque offre ouverte à son tour, écrites dans KV quand elles changent",
    every: EMPLOI_FICHE_EVERY,
    offset: 0,
    run: { subrequests: 3, kvReads: 1, kvWrites: 1, cpuMs: 15, memoryMb: 5 },
    from: ["src/providers/emploi.ts"],
    basis: "estimé",
  },
  // In the same event as the page above, at 25 past: the feed, one request.
  {
    id: "emploi:flux",
    queue: "offres d'emploi",
    trigger: "planifiée",
    what: "emploi public : le flux des 20 dernières offres de Choisir le service public pour La Réunion",
    every: EMPLOI_EVERY,
    offset: EMPLOI_OFFSET,
    run: { subrequests: 1, cpuMs: 5 },
    from: ["src/providers/emploi.ts"],
    basis: "estimé",
  },
  // In the same event, at 25 past, in place of the offer's page above (no request more): the site's search read as it
  // comes until its count, at 95 % of its 4,5 Mo, then cancelled, nothing of it kept (getMatch, http.ts). Measured in
  // Node on the page of 05/11/2026, 30 runs in pieces of 16 Ko: 10 ms (median), 20 ms at most.
  {
    id: "emploi:total",
    queue: "offres d'emploi",
    trigger: "planifiée",
    what: "emploi public : le compte de la recherche de Choisir le service public pour La Réunion, lu en flux à la place de la page d'offre du même événement",
    every: EMPLOI_EVERY,
    offset: EMPLOI_OFFSET,
    run: { subrequests: 0, cpuMs: 20 },
    from: ["src/providers/emploi.ts"],
    basis: "mesuré",
  },
  // The copy read from KV, the list of the open notices (one request, about 80 Ko), the copy written when it changed.
  {
    id: "marches-publics:liste",
    queue: "marchés publics",
    trigger: "planifiée",
    what: "marchés publics : la liste des avis de marché ouverts publiés au BOAMP pour La Réunion, écrite dans KV quand elle change",
    every: MARCHES_EVERY,
    offset: MARCHES_OFFSET,
    run: { subrequests: 3, kvReads: 1, kvWrites: 1, cpuMs: 10 },
    from: ["src/providers/marches-publics.ts"],
    basis: "estimé",
  },
  // Five minutes later, only with new notices: the copy read from KV, their full texts (one request, 35 Ko each, 0 to 2
  // most hours; 3,8 Mo for the 124 of 29/10/2026 at the first read), the copy written. CPU measured in Node on
  // 29/10/2026: 3 ms a notice (234 to 438 ms for 100), so 550 ms at the first read, a few ms an hour after.
  {
    id: "marches-publics:textes",
    queue: "marchés publics",
    trigger: "planifiée",
    what: "marchés publics : le texte des nouveaux avis, pour savoir s'ils sont de l'île et leur commune, écrit dans KV",
    every: MARCHES_EVERY,
    offset: MARCHES_TEXTES_OFFSET,
    run: { subrequests: 3, kvReads: 1, kvWrites: 1, cpuMs: 550, memoryMb: 25 },
    from: ["src/providers/marches-publics.ts"],
    basis: "estimé",
  },
  // Only with the Cerema's key. The state read from KV, one getCampListeTR request per type of active buoy (at most
  // the three types; one when the island's buoys are all of one type), the state written. Once a day, and the first
  // time, the list of the active buoys besides: one request per type, three more subrequests in that run.
  {
    id: "candhis:etat",
    queue: "bouées Candhis",
    trigger: "planifiée",
    what: "bouées Candhis du Cerema : la dernière mesure de chaque bouée de La Réunion, une requête par type de bouée, gardée dans KV",
    every: CANDHIS_EVERY,
    offset: CANDHIS_OFFSET,
    // At most: the cache, KV, a list per type once a day, getCampInfos the day a buoy with no place starts, a measurement per type.
    run: { subrequests: 3 + Object.keys(CANDHIS_KINDS).length, kvReads: 1, kvWrites: 1, cpuMs: 10 },
    from: ["src/providers/candhis.ts"],
    basis: "code",
  },
  // Only with the Cerema's key. The series of 30 days read from KV, the state read from KV for its last measurements,
  // the series written; getCampTR for a buoy whose series is empty or has a hole, at most once a buoy a day (one buoy
  // measures since November 2026): one subrequest more in that run.
  {
    id: "candhis:serie",
    queue: "série Candhis",
    trigger: "planifiée",
    what: "bouées Candhis du Cerema : la série de 30 jours de chaque bouée, pour les courbes de /mer, la dernière mesure ajoutée, getCampTR pour combler un trou une fois par jour au plus, gardée dans KV",
    every: CANDHIS_EVERY,
    offset: CANDHIS_SERIE_OFFSET,
    run: { subrequests: 3, kvReads: 2, kvWrites: 1, cpuMs: 10 },
    from: ["src/providers/candhis.ts"],
    basis: "code",
  },
  // Only with SolarDB's token, and while the sun is up at Moufia (about 13 h a day in December, 11 h in June; counted all
  // day): the state read from KV, a login and one read of the last 20 minutes of SolarDB, OMI's ozone (the last 4 kB of
  // its file) once a day, counted in every run, and the state written: 3 requests, 2 KV calls.
  {
    id: "uv-mesure:etat",
    queue: "indice UV mesuré",
    trigger: "planifiée",
    what: "indice UV mesuré au Moufia : la tension du radiomètre d'ENERGY-Lab (SolarDB), avec l'ozone de la NASA une fois par jour, gardé dans KV",
    every: UV_MESURE_EVERY,
    offset: UV_MESURE_OFFSET,
    run: { subrequests: 5, kvReads: 1, kvWrites: 1, cpuMs: 5 },
    from: ["src/providers/uv-mesure.ts"],
    basis: "code",
  },
  // The FFCK's calendar: the state read from KV, one page of app.ffck.org at most (a season's list once a day, else the
  // page of an event of the island not read yet), the state written when a page was read. CPU measured in Node on the
  // list of 05/11/2026 (651 events, 284 Ko): 12 ms to read it, and 262 ms in a new process to sort its places, all of it
  // the gazetteer's index built at the first place resolved (places/resolve.ts), once per isolate and shared with the
  // agendas; 7 ms after (median of 30). An event's page, under 1 ms. Counted with the index, rounded up.
  {
    id: "ffck:etat",
    queue: "calendrier FFCK",
    trigger: "planifiée",
    what: "canoë-kayak et va'a : le calendrier de la FFCK, une page au plus par passage (la liste d'une saison une fois par jour, sinon la fiche d'une épreuve de l'île), gardé dans KV",
    every: FFCK_EVERY,
    offset: FFCK_OFFSET,
    run: { subrequests: 3, kvReads: 1, kvWrites: 1, cpuMs: 300 },
    from: ["src/providers/ffck.ts"],
    basis: "code",
  },
  // One association's platform per run, the one read the longest ago (each every 6 hours while there are fewer than
  // 72): the token (1), its list of events (up to CONNECTEUR_PAGES pages) and the details of the new or changed ones (up
  // to CONNECTEUR_DETAILS). Usually 2 or 3 subrequests: the details are read again only when the platform says the event
  // changed. D1, connecteurs/lecture.ts: the link due and its mark (2 calls, even when none is due), the turned secret, its
  // events kept, those gone deleted, those changed written in one statement, the reading's result: 7 calls; a first
  // reading writes all its events (up to CONNECTEUR_PAGES pages of 50).
  {
    id: "connecteurs:lecture",
    queue: "connecteurs",
    trigger: "planifiée",
    what: "plateformes des associations (HelloAsso) : les événements publics d'une association reliée, relus toutes les 6 h, une association par passage",
    every: EVENT_MINUTES,
    run: { subrequests: 1 + CONNECTEUR_PAGES + CONNECTEUR_DETAILS + 7, d1Calls: 7, d1RowsRead: 2 + CONNECTEUR_PAGES * 50, d1RowsWritten: 3 + CONNECTEUR_PAGES * 50, cpuMs: 20 },
    from: ["src/connecteurs/helloasso.ts", "src/connecteurs/lecture.ts"],
    basis: "estimé",
  },
  // The day before at each Météo-France station (providers/meteofrance.ts keepVeille), at 00:20 in La Réunion and again
  // at 00:35 only when its last hour was not out yet: the hourly package of the step below (meteofrance:stations),
  // taken from the isolate's memory, never read here. At 00:35, the day kept read first (KV): a read and a write.
  {
    id: "meteofrance:veille",
    queue: "veille",
    trigger: "planifiée",
    what: "météo de la veille\u00a0: la pluie et les températures de 0\u00a0h à 24\u00a0h de chaque station Météo-France, prises dans le paquet horaire de la copie des stations, écrites dans KV à 00:20 heure de La Réunion, refaites à 00:35 si la dernière heure manquait",
    every: 24 * 60,
    offset: 20 * 60 + 20,
    run: { subrequests: 2, kvReads: 1, kvWrites: 1, cpuMs: 40 },
    from: ["src/providers/meteofrance.ts"],
    basis: "code",
  },
  // The Météo-France stations' copy in KV (providers/meteofrance.ts refreshShared), at each event: the copy read (KV),
  // the 11 slots of 6 minutes and the hourly package (about 900 kB) that are due as a question would judge them, the
  // copy written when one was read. It never takes a token: without one held, it reads nothing (the token's reads are
  // meteofrance:jeton's). Counted in test/meteofrance-kv.test.ts. The event's readers of the stations (/chiffres, the
  // day before) take the copy from the isolate's memory: without the step, their one read of KV is this one. After a
  // 401, the slots asked again with the next token, as every read of Météo-France in the event: not counted. CPU
  // estimated as the day before's package, which it now parses, and the slots: to be measured in a Worker.
  {
    id: "meteofrance:stations",
    trigger: "planifiée",
    what: "stations Météo-France\u00a0: les 11 derniers paquets de 6 minutes et le paquet horaire du 974, lus quand ils sont dus et gardés dans KV pour les questions et les vues, écrits à chaque passage où l'un a été lu",
    every: EVENT_MINUTES,
    offset: 0,
    run: { subrequests: 14, kvReads: 1, kvWrites: 1, cpuMs: 60 },
    from: ["src/providers/meteofrance.ts"],
    basis: "code",
  },
  {
    id: "propositions:purge",
    trigger: "planifiée",
    what: "propositions des clubs : la purge quotidienne (D1), à 04:00 heure de La Réunion",
    every: 24 * 60,
    offset: 0,
    run: { subrequests: 1, d1Calls: 1, d1RowsWritten: 10, cpuMs: 5 },
    from: [],
    basis: "estimé",
  },
  // The clubs' own space (clubs/espace.ts): the daily run asks D1 when MonClub's map was read last, and reads it again
  // when that is 6 and a half days old, so once a week: the home page (about 2.2 Mo, the map an escaped GeoJSON in it),
  // its 37 clubs of the island written in one statement, those gone marked in another.
  {
    id: "clubs:annuaire",
    queue: "espace club",
    trigger: "planifiée",
    what: "espace club : les clubs de handball de l'île, relus une fois par semaine sur la carte de MonClub (environ 2,2 Mo), à 04:00 heure de La Réunion",
    every: 7 * 24 * 60,
    offset: 0,
    run: { subrequests: 4, d1Calls: 3, d1RowsRead: 40, d1RowsWritten: 40, cpuMs: 60, memoryMb: 10 },
    from: ["src/clubs/monclub.ts"],
    basis: "code",
  },
  {
    id: "clubs:purge",
    trigger: "planifiée",
    what: "espace club : la purge quotidienne (D1), à 04:00 heure de La Réunion",
    every: 24 * 60,
    offset: 0,
    run: { subrequests: 3, d1Calls: 3, d1RowsWritten: 5, cpuMs: 2 },
    from: [],
    basis: "estimé",
  },
  {
    id: "connecteurs:purge",
    trigger: "planifiée",
    what: "plateformes des associations : la purge quotidienne (D1, ses quatre instructions en un seul appel), à 04:00 heure de La Réunion",
    every: 24 * 60,
    offset: 0,
    run: { subrequests: 1, d1Calls: 1, d1RowsWritten: 5, cpuMs: 2 },
    from: [],
    basis: "estimé",
  },
];

// --- The GitHub workflows that write to KV or D1 (.github/workflows) -----------------------------------------------

const ACTIONS: Entry[] = [
  { id: "actions:eau", trigger: "actions", what: "eau de l'île : la copie des avis (KV)", every: 6 * 60, offset: 17, run: { subrequests: 0, kvWrites: 1, cpuMs: 0 }, from: [], basis: "code" },
  { id: "actions:carburants", trigger: "actions", what: "carburants : les prix (KV), 4 fois par jour en fin de mois", every: 24 * 60, shortest: 6 * 60, offset: 3 * 60 + 41, run: { subrequests: 0, kvWrites: 1, cpuMs: 0 }, from: [], basis: "code" },
  // About 28 700 rows written on 24 October 2026, per the D1 analytics.
  { id: "actions:climat", trigger: "actions", what: "climat : les mesures de l'année en cours (D1, deux bases), une seconde fois à 09:45 UTC si besoin", every: 24 * 60, shortest: 12 * 60, offset: 7 * 60 + 45, run: { subrequests: 0, d1Calls: 2, d1RowsWritten: 28_700, cpuMs: 0 }, from: [], basis: "mesuré" },
  { id: "actions:deploiement", trigger: "actions", what: "déploiement : les bases D1 vérifiées avant la mise en ligne, à chaque fusion", run: { subrequests: 0, d1Calls: 3, d1RowsRead: 360, cpuMs: 0 }, from: [], basis: "mesuré" },
];

// --- The visits ----------------------------------------------------------------------------------------------------

/** A page (or a family of pages) as measured: the most subrequests of a view, its CPU, where its reads start. */
interface Page {
  subrequests: number;
  cpuMs: number;
  from: string[];
  what?: string;
  d1?: Pick<Run, "d1Calls" | "d1RowsRead" | "d1RowsWritten">;
  kvWrites?: number;
  /** "mesuré" unless said: a page too new to have been measured is counted from its code. */
  basis?: Basis;
}
const BUS_D1 = { d1Calls: 2, d1RowsRead: 840 };
const METEO = ["src/tools/meteo.ts", "src/tools/prevision.ts", "src/tools/vigilance.ts"];

/** Every page of DOMAINS (web/site.ts), by its path. */
const DOMAIN_PAGES: Record<string, Page> = {
  // Measured 41, and 2 from the code for the FFVL's beacons (providers/ffvl.ts: their file and its redirect).
  "/meteo": { subrequests: 43, cpuMs: 80, from: METEO },
  // Measured 39, before it read the list of the silent sites (a read of the data center's cache, 2 of D1, a write); 6
  // more for the pages of two releases whose list does not name the volcano (providers/volcan.ts, `doubtful`): each a
  // read of KV, the page and a write of KV, once a week.
  "/volcan": { subrequests: 49, cpuMs: 60, from: ["src/tools/volcan.ts"], d1: SANS_REPONSE_D1 },
  "/air": { subrequests: 14, cpuMs: 40, from: ["src/tools/air.ts"] },
  "/electricite": { subrequests: 17, cpuMs: 30, from: ["src/tools/electricite.ts"] },
  "/calendrier": { subrequests: 18, cpuMs: 40, from: ["src/tools/calendrier.ts"] },
  "/bus": { subrequests: 45, cpuMs: 190, from: ["src/tools/transports.ts"], d1: BUS_D1 },
  "/trafic": { subrequests: 51, cpuMs: 270, from: ["src/tools/transports.ts", "src/tools/littoral.ts"], d1: BUS_D1 },
  "/velos": { subrequests: 14, cpuMs: 50, from: ["src/tools/velos.ts"] },
  "/bornes": { subrequests: 12, cpuMs: 40, from: ["src/tools/bornes.ts"] },
  "/eau": { subrequests: 11, cpuMs: 30, from: ["src/tools/eau.ts"] },
  "/randonnees": { subrequests: 22, cpuMs: 210, from: ["src/tools/sentiers.ts"] },
  "/sentiers": { subrequests: 19, cpuMs: 60, from: ["src/tools/sentiers.ts"] },
  "/secheresse": { subrequests: 12, cpuMs: 70, from: ["src/tools/secheresse.ts"] },
  "/coupures-eau": { subrequests: 28, cpuMs: 100, from: ["src/tools/coupures.ts"], basis: "estimé" },
  // « Autour de moi » loads its list on the click: a file of public/, served by Cloudflare before the Worker runs.
  "/defibrillateurs": { subrequests: 6, cpuMs: 40, from: ["src/tools/dae.ts"], what: "la page /defibrillateurs\u00a0; « Autour de moi » charge au clic la liste compacte (public/dae/), servie par Cloudflare avant le Worker : 0 Worker, 0 KV, 0 D1" },
  // 42, and 1 for the volley league's articles of results (23/12/2026).
  "/sport": { subrequests: 43, cpuMs: 120, from: ["src/tools/sport.ts"] },
  // One more from 26/11/2026: the CASUD's page (providers/casud.ts), read at most twice an hour, its 1 MB parsed in 1 ms.
  "/decheteries": { subrequests: 13, cpuMs: 30, from: ["src/tools/decheteries.ts"] },
  // Measured 27 out of an active system; 1 more while one is active: the RSMC's map's state (KV).
  "/cyclones": { subrequests: 28, cpuMs: 50, from: ["src/tools/cyclones.ts"] },
  // The tool without a place (the vigilance, the levels and the flows of every gauge, three posts), and the news read
  // again after the response when it is old, as on /trafic, for the headlines on the fords.
  "/crues": { subrequests: 30, cpuMs: 120, from: ["src/tools/crues.ts", "src/tools/actualites.ts"], basis: "estimé" },
  // 15 measured, and before noon the day before kept by the scheduled event, read with the hours of Saint-Denis (KV).
  "/historique": { subrequests: 16, cpuMs: 70, from: ["src/tools/historique.ts"], basis: "estimé" },
  // The sea's history: built from the summary of the archive, kept 6 hours in the data center (tools/mer-historique.ts);
  // to make it, two reads of D1, its points and every year (some 190 rows, about 1 MB of JSON in all), parsed and summed up.
  "/mer/historique": { subrequests: 4, cpuMs: 150, from: ["src/web/mer-historique.ts", "src/tools/mer-historique.ts", "src/providers/mer-historique.ts"], d1: { d1Calls: 2, d1RowsRead: 200 }, basis: "estimé" },
  "/evenements": { subrequests: 54, cpuMs: 200, from: ["src/tools/agenda.ts"] },
  "/evenements/ce-week-end": { subrequests: 36, cpuMs: 230, from: ["src/tools/agenda.ts"], what: "comme /evenements, une partie de sa copie" },
  "/evenements/concerts": { subrequests: 36, cpuMs: 230, from: ["src/tools/agenda.ts"], what: "comme /evenements, une partie de sa copie" },
  "/actualites": { subrequests: 20, cpuMs: 160, from: ["src/tools/actualites.ts"] },
  "/enfants": { subrequests: 37, cpuMs: 350, from: ["src/tools/agenda.ts"] },
  // The page's copy, the store's copy of the offers (KV, written each hour by the scheduled event), the store's copy of
  // the formations eligible to the CPF (KV, written once a day, about 430 Ko: 1 ms to parse in Node) and the header's
  // reads, as /eau: no read of the site on a view.
  "/emploi": { subrequests: 12, cpuMs: 90, from: ["src/tools/emploi.ts"], basis: "code" },
  // The page's copy, the store's copy of the notices (KV, written each hour by the scheduled event) and the header's
  // reads, as /emploi: no read of the BOAMP on a view. The TCO's calls besides (providers/tco-appels.ts, six hours'
  // copy): KV read twice and written, the portal read, its second name when the first fails: five more.
  "/marches-publics": { subrequests: 16, cpuMs: 60, from: ["src/providers/marches-publics.ts", "src/providers/tco-appels.ts"], basis: "code" },
};

/** The other pages that read sources. */
const OTHER_PAGES: Record<string, Page> = {
  // 75 measured, and one more read for the tile of the rivers (/crues).
  // Measured 76, and 2 from the code for the FFVL's beacons (providers/ffvl.ts: their file and its redirect); 2 more
  // for the tiles of the public jobs and markets, their page's copy read from the data center's cache (06/11/2026); 2
  // more for the quiet tiles grouped in one copy, read, and written after the answer when it was not there (19/12/2026).
  "/": { subrequests: 82, cpuMs: 110, from: METEO, what: "accueil : sa météo, ses tuiles, et la plus vieille refaite après la réponse", d1: BUS_D1 },
  // Measured 78, and 2 from the code for the FFVL's beacons (providers/ffvl.ts: their file and its redirect).
  // « <Lieu> en chiffres » (web/en-chiffres.ts) adds 3 to the copy of the place when it is rebuilt: the day before (KV), the
  // stations of the archive (KV, kept 6 h) and their last 30 days (D1, one query, about 5 stations × 30 days) (10/11/2026).
  "/communes/*": { subrequests: 84, cpuMs: 160, from: [...METEO, "src/tools/mer.ts"], what: "page d'une commune : sa météo, ses tuiles, et la plus vieille refaite après la réponse", d1: { d1Calls: 1, d1RowsRead: 150 } },
  // Measured 62, and 2 from the code for the FFVL's beacons (providers/ffvl.ts: their file and its redirect).
  // « <Lieu> en chiffres » (web/en-chiffres.ts) adds 3 to the copy of the place when it is rebuilt: the day before (KV), the
  // stations of the archive (KV, kept 6 h) and their last 30 days (D1, one query, about 5 stations × 30 days) (10/11/2026).
  "/aujourdhui/*": { subrequests: 67, cpuMs: 130, from: ["src/tools/resume.ts"], what: "la journée d'une commune (resume_du_jour)", d1: { d1Calls: 1, d1RowsRead: 150 } },
  // Measured 50, and 2 from the code for the FFVL's beacons (providers/ffvl.ts: their file and its redirect).
  // « <Lieu> en chiffres » (web/en-chiffres.ts) adds 3 to the copy of the place when it is rebuilt: the day before (KV), the
  // stations of the archive (KV, kept 6 h) and their last 30 days (D1, one query, about 5 stations × 30 days) (10/11/2026).
  "/meteo/*": { subrequests: 55, cpuMs: 135, from: [...METEO, "src/tools/mer.ts"], what: "la météo d'un lieu", d1: { d1Calls: 1, d1RowsRead: 150 } },
  // The rain layer of /meteo's map (web/pluie-radar.ts), asked when the layer is first shown, kept 5 min by the browser:
  // the radar's latest image (1, when this data center's copy is over 4 minutes old), Météo-France's token (1 read of
  // KV, 2 more for a new one: providers/mf-auth.ts), and the history's latest image (KV, 1) only when the copy is one
  // kept because Météo-France did not answer, or there is none. CPU as the radar's run at its first (HDF5 and grid).
  "/meteo/pluie-radar.json": { subrequests: 5, cpuMs: 110, from: ["src/web/pluie-radar.ts", "src/providers/radar.ts"], what: "la couche pluie de la carte de /meteo : la dernière image du radar, ou celle de son historique (KV) quand le centre de données n'a qu'une copie gardée plus vieille", basis: "code" },
  // The replay bar's files (web/rejeu.ts), asked when the visitor plays, kept by the data center 5 min, 15 min and up
  // to the next hour: the radar's history (KV; for the week, its hours: radar-semaine.ts), the stations' week (KV,
  // written back when newer), the hourly package from the cache (its token and the package when it has none), the
  // archive in D1 for the hours the week lacks, at most once in 6 hours (about 140 rows); for 6 and 24 hours and a
  // recent day, the amateur stations' hours besides (KV, providers/meteor-oi.ts), while the association's agreement is given.
  "/meteo/rejeu-6h.json": { subrequests: 7, cpuMs: 20, from: ["src/web/rejeu.ts", "src/providers/meteofrance.ts", "src/providers/meteor-oi.ts"], what: "la barre de lecture de /meteo sur 6 heures : le radar toutes les 5 min (KV) et les heures rondes des stations", basis: "code", d1: { d1Calls: 1, d1RowsRead: 140 } },
  "/meteo/rejeu-24h.json": { subrequests: 7, cpuMs: 20, from: ["src/web/rejeu.ts", "src/providers/meteofrance.ts", "src/providers/meteor-oi.ts"], what: "la barre de lecture de /meteo sur 24 heures : le radar au quart d'heure (KV) et les heures rondes des stations", basis: "code", d1: { d1Calls: 1, d1RowsRead: 140 } },
  // The finer files read the radar's days (KV) in place of its 6 hours, 24 hours or week: 2 days and the 6 hours over 24
  // hours, 8 days over 7, the day asked; about 3, 9 and 1,2 Mo of JSON at the most to read (radar-semaine.ts).
  "/meteo/rejeu-24h-5min.json": { subrequests: 9, cpuMs: 40, from: ["src/web/rejeu.ts", "src/web/radar-semaine.ts", "src/providers/meteofrance.ts", "src/providers/meteor-oi.ts"], what: "la barre de lecture de /meteo sur 24 heures, plus d'images : le radar toutes les 5 min (KV, ses jours et ses 6 heures) et les heures rondes des stations", basis: "code", d1: { d1Calls: 1, d1RowsRead: 140 } },
  "/meteo/rejeu-7j-15min.json": { subrequests: 13, cpuMs: 120, from: ["src/web/rejeu.ts", "src/web/radar-semaine.ts", "src/providers/meteofrance.ts"], what: "la barre de lecture de /meteo sur 7 jours, plus d'images : le radar au quart d'heure une fois la semaine pleine (KV, ses jours) et les heures rondes des stations", basis: "code", d1: { d1Calls: 1, d1RowsRead: 140 } },
  "/meteo/rejeu-jour-*.json": { subrequests: 7, cpuMs: 30, from: ["src/web/rejeu.ts", "src/web/radar-semaine.ts", "src/providers/meteofrance.ts", "src/providers/meteor-oi.ts"], what: "la barre de lecture de /meteo sur un jour choisi : le radar toutes les 5 min de ce jour (KV) et les heures rondes des stations", basis: "code", d1: { d1Calls: 1, d1RowsRead: 140 } },
  "/meteo/rejeu-7j.json": { subrequests: 6, cpuMs: 40, from: ["src/web/rejeu.ts", "src/web/radar-semaine.ts", "src/providers/meteofrance.ts"], what: "la barre de lecture de /meteo sur 7 jours : les heures rondes des stations (KV), et la semaine du radar une fois pleine (KV)", basis: "code", d1: { d1Calls: 1, d1RowsRead: 140 } },
  // /electricite's durations and years (web/electricite-historique.ts), asked when its chart nears the screen: the
  // archive (the data center's cache, KV, written back to the cache: 3), EDF's years at most once a day (the data
  // center's cache, KV, EDF, written back to both: 5).
  "/electricite/historique.json": { subrequests: 8, cpuMs: 20, kvWrites: 1, from: ["src/web/electricite-historique.ts", "src/providers/edf.ts"], what: "le graphique de /electricite sur 7 et 30 jours (archive de rundata.re, KV) et le bilan annuel d'EDF", basis: "code" },
  // A layer of /carte (web/couches.ts), asked when its box is ticked: a fixed layer is the list bundled with the
  // server, its file built once per isolate. Nothing read: no subrequest, no KV, no D1, not even the header's.
  // A fixed layer reads nothing; a live one, its page's last copy (cache.peek): the data center's cache, then KV, and
  // the copy put back in the data center's cache when KV had it; nothing when the isolate's memory has one of the last
  // 5 minutes. Never a build, never a source.
  "/carte/couche/*.json": { subrequests: 3, cpuMs: 10, from: [], what: "le fichier d'une couche de /carte, demandé quand on la coche : pour une couche fixe, la liste du paquet ; pour une couche en direct, la dernière copie de sa page", basis: "code" },
  // The figures of /carte's « En direct » band (web/couches.ts, resume): the last copies of four live layers, each read
  // as a layer's file reads it (3 at most each). Never a build, never a source.
  "/carte/resume.json": { subrequests: 12, cpuMs: 20, from: [], what: "les chiffres du bandeau « En direct » de /carte : la dernière copie des stations, des rivières, des sentiers et des séismes", basis: "code" },
  // The header's reads as any page; the map and the list built once per isolate, the layers asked by the page's script.
  // The schools bundled; the collège of an address found in the browser, in the commune's file of public/carte-scolaire/
  // (served by Cloudflare before the Worker): the address never reaches it.
  "/ecoles": { subrequests: 7, cpuMs: 60, from: [], what: "la page des écoles : la carte et la liste (dans le paquet), avec la vigilance et la version de l'en-tête ; le collège de secteur cherché dans le navigateur, dans le fichier de la commune (public/carte-scolaire/), servi par Cloudflare avant le Worker : 0 Worker, 0 KV, 0 D1", basis: "code" },
  "/carte": { subrequests: 7, cpuMs: 40, from: [], what: "la carte des couches : la page seule, avec la vigilance et la version de l'en-tête", basis: "code" },
  // 23, and 5 from the code for the corals' grid (providers/coraux.ts), once a day when no data center has it: the
  // data center's cache and KV read, NOAA's grid, both written. And for « En courbes »: the buoys' series read from KV,
  // and the satellite's 30 days off four beaches (providers/crw-serie.ts) once a day, four requests, the cache read and
  // write, and its copy peeked by the build: 8 more.
  "/mer": { subrequests: 36, cpuMs: 140, from: ["src/tools/mer.ts", "src/tools/maree.ts", "src/providers/coraux.ts", "src/providers/crw-serie.ts"] },
  "/randonnees/*": { subrequests: 23, cpuMs: 130, from: ["src/tools/sentiers.ts"], what: "une randonnée et sa trace" },
  "/sentiers/*": { subrequests: 16, cpuMs: 30, from: ["src/tools/sentiers.ts"], what: "un sentier et sa trace" },
  // Its pattern and its stops (2 reads of D1), the network's real-time feed while the bus is on the road, the header's
  // vigilance and version. Measured 4 under wrangler dev without the sources (26/10): 2 of D1, 2 of the header.
  // Its passes, the patterns of the next hours (one read more when they are few), the real-time feeds of its networks,
  // the header's vigilance and version. Measured 10 under wrangler dev on Saint-Pierre's bus station (26/10), without
  // the header's sources. The search (/bus/arret?q=) reads the bundled stops only: as "*".
  "/bus/arret/*": { subrequests: 16, cpuMs: 60, from: ["src/tools/transports.ts"], d1: { d1Calls: 3, d1RowsRead: 150 }, what: "la page d'un arrêt de bus : ses prochains départs", basis: "code" },
  "/bus/trajet/*": { subrequests: 11, cpuMs: 30, from: ["src/tools/transports.ts"], d1: { d1Calls: 2, d1RowsRead: 6 }, what: "le trajet d'un bus, arrêt par arrêt", basis: "code" },
  "/coupures-eau/*": { subrequests: 35, cpuMs: 70, from: ["src/tools/coupures.ts"], what: "les coupures d'une commune", basis: "estimé" },
  // The copy of /enfants, its agenda kept to the commune: the same reads as /enfants when it builds it.
  "/enfants/*": { subrequests: 37, cpuMs: 350, from: ["src/tools/agenda.ts"], what: "les lieux pour les enfants d'une commune, sur sa carte", basis: "code" },
  // FIRMS: the days each satellite has data for, then one list per satellite (providers/feux.ts COST).
  "/feux": { subrequests: 21, cpuMs: 90, from: ["src/tools/feux.ts"] },
  "/ecoles-cyclone": { subrequests: 12, cpuMs: 50, from: ["src/tools/ecoles.ts"] },
  "/carburants": { subrequests: 13, cpuMs: 30, from: ["src/tools/carburants.ts"] },
  "/associations": { subrequests: 10, cpuMs: 40, from: ["src/web/propositions.ts"], what: "l'espace des associations et leurs propositions (D1)" },
  // The header's reads as /associations, then Turnstile, HelloAsso's token and the association its keys administer
  // (connecteurs/helloasso.ts), and whether it is linked already (D1). « C'est bien nous » writes the row and sends the
  // e-mail instead of asking HelloAsso.
  "/associations/relier": { subrequests: 14, cpuMs: 40, from: ["src/web/connecteurs.ts"], d1: { d1Calls: 2, d1RowsRead: 2 }, what: "relier sa plateforme : les clés vérifiées par HelloAsso, puis la connexion écrite (D1) et l'e-mail", basis: "code" },
  // The link found by its hash, then confirmed or withdrawn: a replaced or withdrawn link takes its events with it.
  "/associations/connexion/*": { subrequests: 14, cpuMs: 30, from: ["src/web/connecteurs.ts"], d1: { d1Calls: 4, d1RowsRead: 4 }, what: "le lien reçu par e-mail : confirmer ou retirer la connexion (D1), et l'e-mail qui le dit", basis: "code" },
  // The open feeds: the data center's copy (Cache API), else the published proposals and the events of the linked
  // associations that chose the open data (D1, one row each, the second read only once the connectors are on) and the
  // copy written, kept 5 minutes; no header, no source.
  "/associations/evenements.*": { subrequests: 4, cpuMs: 20, from: ["src/web/flux-associations.ts"], d1: { d1Calls: 2, d1RowsRead: 200 }, what: "les flux ouverts des événements proposés et de ceux des associations reliées qui l'ont choisi (JSON, ICS) : la copie du centre de données, sinon D1, 5 minutes", basis: "estimé" },
  // The clubs' own space (web/club.ts), before its flag: the header's reads as any page, and the clubs proposed (D1).
  "/associations/club": { subrequests: 8, cpuMs: 30, from: [], d1: { d1Calls: 1, d1RowsRead: 40 }, what: "espace club, écran 1 : les clubs dont une source publique donne l'adresse officielle (D1)", basis: "code" },
  // The club (D1) and its address read on its MonClub page, only its mask kept 10 minutes (the data center's cache);
  // to send, Turnstile, the caps counted and the trace written, the address read again, the link written, the e-mail.
  "/associations/club/demande": { subrequests: 15, cpuMs: 40, from: ["src/web/club.ts"], d1: { d1Calls: 3, d1RowsRead: 4, d1RowsWritten: 4 }, what: "espace club, écran 2 : l'adresse officielle lue sur la fiche MonClub du club et masquée, le masque gardé 10 minutes dans le cache ; à l'envoi, les plafonds comptés (D1), l'adresse relue, puis le lien envoyé par e-mail", basis: "code" },
  // The e-mailed link found by its hash; its button uses it, draws the personal link and dates the verification.
  "/associations/club/acces/*": { subrequests: 13, cpuMs: 20, from: [], d1: { d1Calls: 6, d1RowsRead: 2, d1RowsWritten: 4 }, what: "espace club, écran 3 : le lien reçu par e-mail, et « Ouvrir mon espace » (D1)", basis: "code" },
  // The personal link found by its hash, its use dated once a day.
  "/associations/club/*": { subrequests: 10, cpuMs: 20, from: [], d1: { d1Calls: 3, d1RowsRead: 1, d1RowsWritten: 2 }, what: "espace club, « Mon agenda » derrière le lien personnel (D1)", basis: "code" },
  "/sites-sans-reponse": { subrequests: 9, cpuMs: 40, from: ["src/sans-reponse.ts"], d1: SANS_REPONSE_D1, what: "les sites publics sans réponse (D1), avec la vigilance et la version de l'en-tête", basis: "code" },
  // The header's reads as any page, and the copy of the mobile sites out of service (KV, behind the data center's cache);
  // the map and the table bundled, built at the isolate's first view.
  "/antennes": { subrequests: 8, cpuMs: 80, from: ["src/providers/sites-hs.ts"], what: "la page des antennes : la carte et le tableau (dans le paquet), et la copie des sites mobiles hors service", basis: "code" },
  // The copy of its counts (the data center's cache, else KV): never a source.
  "/chiffres": { subrequests: 9, cpuMs: 40, from: [], what: "rundata.re en chiffres : la copie de ses comptes, avec la vigilance et la version de l'en-tête", basis: "code" },
  // The private page of an internal trial, behind its secret link (web/uv-moufia.ts): its file read from KV (about
  // 570 Ko), nothing else, no header. Its render measured 57 to 64 ms under tsx with the file of 09/11/2026.
  "/essais/uv-moufia/*": { subrequests: 1, cpuMs: 100, from: ["src/web/uv-moufia.ts"], what: "essai interne, page privée derrière son lien secret : son fichier lu dans KV", basis: "estimé" },
  // The alerts on the phone (web/alertes.ts), on the trial Worker only until their flag: no header, no copy. A
  // subscription counts the rows, then writes its own (2 D1 calls); its removal deletes it (1). The team's test send:
  // the subscriptions read (1 call), then one push a subscription (the team's phones, 10 counted), and a row deleted for
  // each one gone. CPU: 2.5 ms a push in Node (encryption and JWT), measured again on the trial Worker.
  "/alertes/abonnement": { subrequests: 0, cpuMs: 5, from: [], d1: { d1Calls: 2, d1RowsRead: 1, d1RowsWritten: 1 }, what: "alertes sur le téléphone : un abonnement gardé ou effacé (D1), sur le Worker d'essai tant que le drapeau est fermé", basis: "code" },
  "/alertes/essai": { subrequests: 10, cpuMs: 30, from: ["src/push/abonnements.ts"], d1: { d1Calls: 11, d1RowsRead: 10, d1RowsWritten: 10 }, what: "alertes sur le téléphone : le message d'essai de l'équipe, un envoi par abonnement (10 comptés), sur le Worker d'essai", basis: "estimé" },
  "*": { subrequests: 7, cpuMs: 70, from: [], what: "toute autre adresse : la vigilance et la version, lues pour l'en-tête" },
};

const pageEntry = (path: string, p: Page, kvReads: number): Entry => ({
  id: path,
  trigger: "visite",
  what: p.what ?? `la page ${path}`,
  run: { subrequests: p.subrequests, ...(kvReads && { kvReads }), ...(p.kvWrites && { kvWrites: p.kvWrites }), ...p.d1, cpuMs: p.cpuMs },
  from: p.from,
  basis: p.basis ?? "mesuré",
});

// A page reads a shared copy from KV when its data center's cache has none: at most once per shared copy it shows.
const SHARED_KEYS = new Set([...SHARED, ...SHARED_AFTER].map((s) => s.key));
const sharedIn = (keys: string[]) => new Set(keys.filter((k) => SHARED_KEYS.has(k))).size;
// The commune pages and /antennes: the copy of the mobile sites out of service besides.
const KV_READS: Record<string, number> = { "/chiffres": 1, "/antennes": 1, "/essais/uv-moufia/*": 1, "/carte/couche/*.json": 1, "/carte/resume.json": 4, "/meteo/pluie-radar.json": 2, "/meteo/rejeu-6h.json": 3, "/meteo/rejeu-24h.json": 3, "/meteo/rejeu-7j.json": 2, "/meteo/rejeu-24h-5min.json": 5, "/meteo/rejeu-7j-15min.json": 9, "/meteo/rejeu-jour-*.json": 3, "/electricite/historique.json": 2, "/": sharedIn(HOME_TILES), "/communes/*": sharedIn(COMMUNE_TILES) + 1, "/aujourdhui/*": sharedIn([...COMMUNE_TILES, ...HOME_TILES]) };

const VISITS: Entry[] = [
  ...Object.entries(OTHER_PAGES).map(([path, p]) => pageEntry(path, p, KV_READS[path] ?? 0)),
  ...Object.entries(DOMAIN_PAGES).map(([path, p]) => pageEntry(path, p, SHARED_KEYS.has(DOMAINS[path]?.key) ? 1 : 0)),
];

// --- The questions -------------------------------------------------------------------------------------------------

/** Every tool (server.ts), as measured: the most subrequests of a call, its CPU, its file. */
const TOOLS: Record<string, { subrequests: number; cpuMs: number; what?: string; file?: string; kvReads?: number; d1?: Pick<Run, "d1Calls" | "d1RowsRead" | "d1RowsWritten">; basis?: Basis; from?: string[] }> = {
  // Measured 59 when it only read the weather's copy; since it builds it as /aujourdhui/* does (tools/resume.ts), that
  // page's: measured 62, and 2 from the code for the FFVL's beacons (providers/ffvl.ts: their file and its redirect).
  // « <Lieu> en chiffres » (web/en-chiffres.ts) adds 3 to the copy of the place when it is rebuilt: the day before (KV), the
  // stations of the archive (KV, kept 6 h) and their last 30 days (D1, one query, about 5 stations × 30 days) (10/11/2026).
  resume_du_jour: { subrequests: 67, cpuMs: 130, file: "resume", basis: "estimé", d1: { d1Calls: 1, d1RowsRead: 150 } },
  // Measured 36, and 2 from the code for the FFVL's beacons (providers/ffvl.ts: their file and its redirect), and 1 for
  // the UV index forecast of the hour under way (providers/uv.ts, one read for the island; 07/12/2026); and 1 for the UV
  // index measured at Moufia, read from KV near Saint-Denis (providers/uv-mesure.ts `pres`, 20/12/2026).
  meteo_actuelle: { subrequests: 40, cpuMs: 120, file: "meteo" },
  evenements: { subrequests: 33, cpuMs: 190, file: "agenda" },
  // Measured 33, and 1 for the volley league's articles of results (providers/sport.ts `resultatsLigue`, 23/12/2026).
  sport: { subrequests: 34, cpuMs: 160, file: "sport" },
  // Measured 26, before it read the list of the silent sites, as /volcan; 6 more for two releases' pages, as /volcan.
  volcan_seismes: { subrequests: 36, cpuMs: 90, file: "volcan", d1: SANS_REPONSE_D1 },
  // 24 measured, and the street's sales from the code: for a street not copied yet, one file a year of DVF géolocalisées
  // (6, each redirected once to its storage) and about 10 ms to read them; copied 7 days. For a street the address base
  // names on its own, 2 more to the address base: another street of that name in the commune, a street of the code
  // found; and about 20 ms more to find its name in the files (Saint-Paul's 5 years, the first run of a process); each
  // copied 7 days.
  fiche_terrain: { subrequests: 38, cpuMs: 100, file: "terrain", basis: "estimé" },
  // Its forecast of a cell kept in KV until the model's next run (providers/openmeteo.ts): KV reads and writes in
  // ISLAND_READS, one write per cell asked and per run, so 4 a day per cell at most. And 1 for Météo-France's UV index,
  // its copy read from KV (providers/uv-mf.ts, 25/12/2026).
  prevision_meteo: { subrequests: 21, cpuMs: 100, file: "prevision", what: "l'outil prevision_meteo\u00a0: la prévision de chaque maille d'Open-Meteo gardée dans KV jusqu'au calcul suivant du modèle (toutes les 6 h), une écriture par maille demandée et par calcul, 4 par jour et par maille au plus" },
  qualite_eau: { subrequests: 15, cpuMs: 90, file: "eau" },
  // 14, and 5 from the code for the corals' grid, as /mer; 7 for the figures of 30 days: the buoys' series from KV, and
  // the satellite's 30 days off four beaches once a day (four requests, the cache read and write).
  // 26, and with `historique` or `date` the sea's history: its summary (two reads of D1 when not kept, as
  // /mer/historique) and that day in every year (one read, every row of the archive scanned, its one day taken out).
  temperature_mer: { subrequests: 29, cpuMs: 60, file: "mer", d1: { d1Calls: 3, d1RowsRead: 400 }, basis: "code" },
  // A trip asked (« A vers B »): its journeys, as /bus/itineraire, three reads of the database and five when the next three
  // hours have none, at most ROWS_MAX (tools/itineraire.ts) rows, then, when none is found, the departures at its start.
  transports: { subrequests: 13, cpuMs: 80, file: "transports", d1: { d1Calls: 7, d1RowsRead: 2840 }, basis: "code" },
  // Measured 13; 1 more while a system is active, as /cyclones.
  cyclones: { subrequests: 14, cpuMs: 70, file: "cyclones" },
  actualites: { subrequests: 10, cpuMs: 180, file: "actualites" },
  // 10 measured, and before noon the day before kept by the scheduled event (one read of KV); with a place and a
  // period since MétéoR-OI's first day kept, its days (one read of KV more, providers/meteor-oi.ts JOURS_KEY). With a
  // place and days of the last month, CAMS's estimated UV index of those days (providers/uv.ts islandPast, kept six
  // hours): the copy read, the API, the copy written, 3 more. Near Saint-Denis, the UV index measured at Moufia of those
  // days, read from KV (providers/uv-mesure.ts `passePres`, 20/12/2026): 1 more.
  // Its statistics (tools/historique-stats.ts): at most 2 D1 calls, the stations and one field of each station's years.
  // The dearest, the whole island's rain: 8 660 rows read as D1 counts them and 290 ms of CPU, measured in workerd on
  // 02/01/2027 over the whole archive; the answer over the island is kept until the next load of the archive, in
  // the data center's cache alone (Cache API, 7 days at most, 1 to 11 KB each): its key holds the thresholds asked, and
  // no KV write is made. A station's: some 400 rows, not kept.
  // By the hour (tools/historique-heures.ts): one station only, 315 rows and 1 MB at most, read one after the other until
  // one is measured long enough: 1 read for most communes, 2 at worst, 5 at the limit, and the stations once. The whole
  // island would be 20 440 rows and 33 to 47 MB in memory, measured in workerd the same day: refused, in words.
  historique_meteo: { subrequests: 16, cpuMs: 300, file: "historique", d1: { d1Calls: 6, d1RowsRead: 8_950 }, basis: "estimé" },
  sentiers_randonnee: { subrequests: 10, cpuMs: 60, file: "sentiers" },
  vigilance_meteo: { subrequests: 10, cpuMs: 50, file: "vigilance" },
  // The notices' reads, cold: 5 more since 20/11/2026, one per commune site (providers/avis-eau.ts) and one read of the
  // data center's cache (web/partagees.ts web:coupures), over the measure. Three more for Sainte-Suzanne, the town's
  // orders allowing runéo's works (providers/arretes-travaux.ts, 20/11/2026: the cache read, the page, the cache written).
  coupures_eau: { subrequests: 17, cpuMs: 110, file: "coupures", basis: "estimé" },
  electricite: { subrequests: 9, cpuMs: 60, file: "electricite" },
  crues_rivieres: { subrequests: 9, cpuMs: 30, file: "crues" },
  calendrier: { subrequests: 7, cpuMs: 70, file: "calendrier" },
  velos_libre_service: { subrequests: 6, cpuMs: 30, file: "velos" },
  maree: { subrequests: 6, cpuMs: 130, file: "maree" },
  // The collège of an address: its commune's file read from the static assets (env.ASSETS), counted as 1 (wrangler dev).
  // The public procurement (tools/marches-publics.ts): the notices' copy read from KV, and the TCO's calls
  // (providers/tco-appels.ts, six hours' copy): KV read twice and written, the portal, its second name when the first
  // fails, so 8 at most.
  annuaire_services_publics: { subrequests: 8, cpuMs: 20, file: "annuaire", basis: "code" },
  restrictions_eau: { subrequests: 3, cpuMs: 60, file: "secheresse" },
  bornes_recharge: { subrequests: 3, cpuMs: 50, file: "bornes" },
  // The index (3), the copy of the measures at the stations (3), the copy of the sensors (1), test/capteurs.test.ts.
  qualite_air: { subrequests: 7, cpuMs: 50, file: "air", kvReads: 2 },
  // The copy of the offers, written each hour by the scheduled event (KV): no read of the site. With words, the copy of
  // the formations eligible to the CPF besides (KV, written once a day): 1 ms to parse, 14 ms to normalize its 1 176
  // formations once per copy in the isolate, in Node (03/11/2026).
  emploi: { subrequests: 4, cpuMs: 60, file: "emploi", kvReads: 2, basis: "code" },
  defibrillateurs: { subrequests: 0, cpuMs: 70, file: "dae" },
  // The decrees' rules in the code and the sun's hours computed: nothing read.
  peche_loisir: { subrequests: 0, cpuMs: 10, file: "peche", basis: "code" },
  // The ministry's results bundled with the Worker (vie/elections.json): nothing read.
  elections: { subrequests: 0, cpuMs: 10, file: "elections", basis: "code" },
  donner_avis: { subrequests: 1, cpuMs: 60, d1: { d1Calls: 1, d1RowsRead: 5, d1RowsWritten: 3 } },
  // The copy of /chiffres for its block `chiffres` (the data center's cache, else KV).
  sources_donnees: { subrequests: 2, cpuMs: 40, basis: "code" },
  // Its file imports the page's address, whose imports reach every source: its reads start at the rows'.
  sites_sans_reponse: { subrequests: 2, cpuMs: 30, from: ["src/sans-reponse.ts"], d1: SANS_REPONSE_D1, basis: "code" },
};

const QUESTIONS: Entry[] = Object.entries(TOOLS).map(([tool, t]) => ({
  id: tool,
  trigger: "question",
  what: t.what ?? `l'outil ${tool}`,
  run: { subrequests: t.subrequests, ...(t.kvReads && { kvReads: t.kvReads }), ...t.d1, cpuMs: t.cpuMs },
  from: t.from ?? (t.file ? [`src/tools/${t.file}.ts`] : []),
  basis: t.basis ?? "mesuré",
}));

const ENTRIES: Entry[] = [...SCHEDULED, ...ACTIONS, ...VISITS, ...QUESTIONS];
export const TOOL_NAMES = Object.keys(TOOLS);
export const PAGE_PATHS = { domains: Object.keys(DOMAIN_PAGES), others: Object.keys(OTHER_PAGES) };

// --- The sources each entry reaches --------------------------------------------------------------------------------

const SRC = new URL("./", import.meta.url);
const read = (file: string) => readFileSync(new URL(file.replace(/^src\//, ""), SRC), "utf8");
/** Every source file, as `src/…`. */
export const SOURCE_FILES = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts")).map((f) => `src/${f}`).sort();
const join = (dir: string, rel: string) => {
  const parts = dir.split("/");
  for (const p of rel.split("/")) {
    if (p === "..") parts.pop();
    else if (p !== ".") parts.push(p);
  }
  return parts.join("/");
};
// A type-only import runs nothing: left out, else a file importing a hub's types would reach every source.
const TYPE_ONLY = /^\s*(?:import|export)\s+type\b[^;]*;/gm;
const imports = new Map(SOURCE_FILES.map((f) => {
  const dir = f.slice(0, f.lastIndexOf("/"));
  const deps = [...read(f).replace(TYPE_ONLY, "").matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)\.js["']/g)].map((m) => join(dir, m[1]) + ".ts");
  return [f, deps.filter((d) => SOURCE_FILES.includes(d))];
}));
// What http.ts exports that reads a site; the rest (httpUrl, USER_AGENT, whenFailed, IN_FLIGHT…) reads nothing.
const HTTP_READS = /import\s*\{[^}]*\b(?:getJson|getText|getBytes|getLines|postForm|postBytes|postJson)\b[^}]*\}\s*from\s*["'](?:\.{1,2}\/)+http\.js["']/;
/** The files that fetch: those that import a read of src/http.ts (src/providers/mf-auth.ts too, which fetches its token itself). */
export const FETCHING = SOURCE_FILES.filter((f) => f !== "src/http.ts" && f !== "src/registre.ts" && (HTTP_READS.test(read(f)) || /\bawait fetch\(/.test(read(f))) && !f.startsWith("src/web/pwa"));
/** Files that reach nearly every source: an entry starting there would hide what it reads. */
export const HUBS = ["src/web/data.ts", "src/web/site.ts", "src/worker.ts", "src/server.ts", "src/app.ts"];

/** The fetching files `from` reaches through its imports. */
export function reached(from: string[]): string[] {
  const seen = new Set(from);
  const todo = [...from];
  while (todo.length) for (const d of imports.get(todo.pop()!) ?? []) if (!seen.has(d)) (seen.add(d), todo.push(d));
  return FETCHING.filter((f) => seen.has(f));
}

/**
 * The sources read for the whole island (cache.ts `island`: NASA FIRMS's fires and the days it has data for, CAMS's UV, Open-Meteo's forecast of a place's cell, the OVPF's posts, Piton
 * Live, GDACS's list of cyclones (since 01/12/2026), the water notices, the prefecture's list, Vigicrues Réunion's vigilance, heights and flows, a trail's altitudes from the IGN) that each entry reads, from the imports of its files (not their
 * helpers'). From cold, each is asked of KV as well and written there, beyond what the entry measured: a read and a
 * write more, two subrequests. The copy of the weather of / and /meteo (web/data.ts ISLAND_PAGES) is one of them.
 */
export const ISLAND_READS: Record<string, number> = {
  "web:volcan": 3, "/volcan": 3, volcan_seismes: 3,
  resume_du_jour: 5, "/aujourdhui/*": 5,
  "/": 5, "/communes/*": 4, "/meteo": 4, "/meteo/*": 4,
  cyclones: 3, "/cyclones": 3, "/ecoles-cyclone": 2,
  "/feux": 2, sentiers_randonnee: 2, "/sentiers": 2, "/sentiers/*": 3, "/randonnees": 2, "/randonnees/*": 2, vigilance_meteo: 2,
  // The UV index (CAMS's, and Météo-France's copy, providers/uv-mf.ts), and Open-Meteo's forecast of each place's cell
  // (providers/openmeteo.ts): six for the tour of the island.
  prevision_meteo: 8,
  // The UV index forecast of the hour under way (providers/uv.ts).
  meteo_actuelle: 1,
  "web:crues": 3, crues_rivieres: 3, "/crues": 3,
  "web:coupures": 1, coupures_eau: 1, "/coupures-eau": 1, "/coupures-eau/*": 1, qualite_eau: 1, "/eau": 1,
};
/**
 * The communes' page copies kept for the island (web/data.ts ISLAND_PAGES, since 20/11/2026: web:commune:<commune>,
 * web:lieu:<commune>) that each entry reads, besides ISLAND_READS: asked of KV when its data center's copy is past
 * FRESH_SECONDS, KV read again before its write (`Cache.getFrom`), and written: two reads and a write, three subrequests.
 * /meteo/* reads web:lieu of a place (a commune or, since 22/11/2026, one of the 6 others); /aujourdhui/* and
 * resume_du_jour, of a commune.
 */
export const ISLAND_PAGE_COPIES: Record<string, number> = { "/communes/*": 2, "/meteo/*": 1, "/aujourdhui/*": 1, resume_du_jour: 1 };
const withIsland = (e: Entry): Entry => {
  const n = ISLAND_READS[e.id] ?? 0;
  const m = ISLAND_PAGE_COPIES[e.id] ?? 0;
  return n || m ? { ...e, run: { ...e.run, subrequests: e.run.subrequests + 2 * n + 3 * m, kvReads: (e.run.kvReads ?? 0) + n + 2 * m, kvWrites: (e.run.kvWrites ?? 0) + n + m } } : e;
};
/**
 * The views and questions that read the Météo-France stations (providers/meteofrance.ts `observations`, `recentRain`):
 * when their data center's slots or hourly package are too old, KV's copy (meteofrance:stations) is read once, at most
 * once a minute in an isolate, before the slots too old there as well are read as before. A read of KV more, at worst.
 */
export const STATIONS_READS = new Set([
  "/", "/communes/*", "/aujourdhui/*", "/meteo", "/meteo/*", "resume_du_jour", "meteo_actuelle",
  "/meteo/rejeu-6h.json", "/meteo/rejeu-24h.json", "/meteo/rejeu-24h-5min.json", "/meteo/rejeu-7j-15min.json", "/meteo/rejeu-jour-*.json", "/meteo/rejeu-7j.json",
]);
const withStations = (e: Entry): Entry =>
  STATIONS_READS.has(e.id) ? { ...e, run: { ...e.run, subrequests: e.run.subrequests + 1, kvReads: (e.run.kvReads ?? 0) + 1 } } : e;
/**
 * The views, questions and copies that read every weather source (tools/meteo.ts `providers`), MétéoR-OI's stations
 * among them (providers/meteor-oi.ts `observations`): its copy in KV read once, at most once in 5 minutes in an isolate.
 * Not /chiffres's copy, which counts the stations without MétéoR-OI's (chiffres.ts NON_COMPTEES): never in the scheduled
 * event of every 5 minutes.
 */
export const METEOR_READS = new Set(["/", "/communes/*", "/aujourdhui/*", "/meteo", "/meteo/*", "resume_du_jour", "meteo_actuelle"]);
const withMeteor = (e: Entry): Entry =>
  METEOR_READS.has(e.id) ? { ...e, run: { ...e.run, subrequests: e.run.subrequests + 1, kvReads: (e.run.kvReads ?? 0) + 1 } } : e;
export const REGISTRY: Entry[] = ENTRIES.map(withIsland).map(withStations).map(withMeteor);

// --- The totals ----------------------------------------------------------------------------------------------------

/** KV and D1 calls together: what the platform's SERVICE_OPS_LIMIT counts. */
export const serviceOps = (r: Run) => (r.kvReads ?? 0) + (r.kvWrites ?? 0) + (r.kvLists ?? 0) + (r.d1Calls ?? 0);

const sum = (runs: Run[]): Run => runs.reduce<Run>((a, r) => ({
  subrequests: a.subrequests + r.subrequests,
  kvReads: (a.kvReads ?? 0) + (r.kvReads ?? 0),
  kvWrites: (a.kvWrites ?? 0) + (r.kvWrites ?? 0),
  kvLists: (a.kvLists ?? 0) + (r.kvLists ?? 0),
  d1Calls: (a.d1Calls ?? 0) + (r.d1Calls ?? 0),
  d1RowsRead: (a.d1RowsRead ?? 0) + (r.d1RowsRead ?? 0),
  d1RowsWritten: (a.d1RowsWritten ?? 0) + (r.d1RowsWritten ?? 0),
  cpuMs: a.cpuMs + r.cpuMs,
  memoryMb: (a.memoryMb ?? 0) + (r.memoryMb ?? 0),
}), { subrequests: 0, cpuMs: 0 });

const scheduled = (entries = REGISTRY) => entries.filter((e) => e.trigger === "planifiée");
/** The scheduled events of their own cron, each in its own invocation. */
const apart = (entries = REGISTRY) => entries.filter((e) => e.trigger === "planifiée à part");

/** Every scheduled entry at once, from cold: after a deploy, every copy due in the same event. The whole invocation. */
export const worstEvent = (entries = REGISTRY) => sum(scheduled(entries).map((e) => e.run));
/** The scheduled entries that draw on SCHEDULED_BUDGET: all but the queues run after the reads (`queue`). */
const main = (entries = REGISTRY) => scheduled(entries).filter((e) => !e.queue);
/** The same, without the queues: what SCHEDULED_BUDGET holds (worker.ts, `counted(SCHEDULED_BUDGET, …)`). */
export const worstMain = (entries = REGISTRY) => sum(main(entries).map((e) => e.run));
/** Each queue and what its entries take at once, from cold: held to its budget, BUILD_BUDGET unless it says another. */
export const queues = (entries = REGISTRY) =>
  [...new Set(scheduled(entries).flatMap((e) => (e.queue ? [e.queue] : [])))].map((q) => {
    const of = scheduled(entries).filter((e) => e.queue === q);
    return { queue: q, run: sum(of.map((e) => e.run)), budget: Math.max(...of.map((e) => e.queueBudget ?? BUILD_BUDGET)) };
  });
/** The share of the platform's subrequests per invocation the whole scheduled invocation may take: 15 % kept. */
export const PLATFORM_SHARE = 0.85;

/** Whether `e` runs in the event at minute `t` of the day (UTC); `shortest`: at its shortest cadence. */
const runsAt = (e: Entry, t: number, shortest = false) => {
  const every = (shortest && e.shortest) || e.every;
  return every != null && (every <= EVENT_MINUTES || (((t - (e.offset ?? 0)) % every) + every) % every < EVENT_MINUTES);
};

/** The busiest event of a day by the offsets, its minute (UTC) and what runs in it. */
export function busiestEvent(entries = REGISTRY, shortest = false): { minute: number; ids: string[]; run: Run } {
  let best = { minute: 0, ids: [] as string[], run: sum([]) };
  for (let t = 0; t < 24 * 60; t += EVENT_MINUTES) {
    const at = main(entries).filter((e) => runsAt(e, t, shortest));
    const run = sum(at.map((e) => e.run));
    if (run.subrequests > best.run.subrequests) best = { minute: t, ids: at.map((e) => e.id), run };
  }
  return best;
}

/** A day of the scheduled event and the workflows: each entry times the runs of a day. */
export function perDay(trigger: "planifiée" | "planifiée à part" | "actions", entries = REGISTRY, shortest = false): Run {
  return sum(entries.filter((e) => e.trigger === trigger && e.every != null).map((e) => {
    const n = (24 * 60) / ((shortest && e.shortest) || e.every!);
    const r = e.run;
    return { subrequests: r.subrequests * n, kvReads: (r.kvReads ?? 0) * n, kvWrites: (r.kvWrites ?? 0) * n, kvLists: (r.kvLists ?? 0) * n, d1Calls: (r.d1Calls ?? 0) * n, d1RowsRead: (r.d1RowsRead ?? 0) * n, d1RowsWritten: (r.d1RowsWritten ?? 0) * n, cpuMs: r.cpuMs * n };
  }));
}

/** The dearest view or call, against PAGE_BUDGET. */
export const dearest = (trigger: "visite" | "question", entries = REGISTRY) =>
  entries.filter((e) => e.trigger === trigger).reduce((a, e) => (e.run.subrequests > a.run.subrequests ? e : a));

/** The dearest build of a shared copy, against BUILD_BUDGET. */
export const dearestBuild = () => [...SHARED, ...SHARED_AFTER].reduce((a, s) => ((s.cold ?? 0) > (a.cold ?? 0) ? s : a));

export const LIMITS = { SUBREQUEST_LIMIT, SERVICE_OPS_LIMIT, SCHEDULED_BUDGET, PAGE_BUDGET, BUILD_BUDGET, IN_FLIGHT, SCHEDULED_CPU_MS, ISOLATE_MEMORY_MB };

/** Each total against its limit: what the test checks and BUDGET.md shows. */
export function checks(entries = REGISTRY): { what: string; value: number; limit: number }[] {
  const worst = worstEvent(entries);
  const busy = busiestEvent(entries, true);
  return [
    { what: "pire passage planifié, sous-requêtes", value: worstMain(entries).subrequests, limit: SCHEDULED_BUDGET },
    { what: "pire passage planifié, queues comprises, sous-requêtes (limite de la plateforme moins 15 %)", value: worst.subrequests, limit: Math.floor(PLATFORM_SHARE * SUBREQUEST_LIMIT) },
    ...queues(entries).map((q) => ({ what: `queue « ${q.queue} », sous-requêtes`, value: q.run.subrequests, limit: q.budget })),
    { what: "pire passage planifié, appels KV et D1", value: serviceOps(worst), limit: SERVICE_OPS_LIMIT },
    { what: "pire passage planifié, CPU (ms)", value: worst.cpuMs, limit: SCHEDULED_CPU_MS },
    { what: "pire passage planifié, mémoire déclarée (Mo)", value: worst.memoryMb ?? 0, limit: ISOLATE_MEMORY_MB },
    { what: "passage le plus chargé (cadences les plus courtes), sous-requêtes", value: busy.run.subrequests, limit: SCHEDULED_BUDGET },
    { what: "vue la plus chère, sous-requêtes", value: dearest("visite", entries).run.subrequests, limit: PAGE_BUDGET },
    { what: "question la plus chère, sous-requêtes", value: dearest("question", entries).run.subrequests, limit: PAGE_BUDGET },
    { what: "construction de copie la plus chère, sous-requêtes", value: dearestBuild().cold ?? 0, limit: BUILD_BUDGET },
    ...apart(entries).map((e) => ({ what: `tâche planifiée à part ${e.id}, sous-requêtes`, value: e.run.subrequests, limit: BUILD_BUDGET })),
  ];
}

// --- BUDGET.md -----------------------------------------------------------------------------------------------------

const n = (x: number | undefined) => (x ? Math.round(x).toLocaleString("fr-FR").replace(/ /g, " ") : "");
const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const cadence = (e: Entry) => (e.every == null ? (e.trigger === "actions" ? "à chaque fusion" : "à chaque vue") : `${e.every} min${e.shortest ? ` (${e.shortest} au plus court)` : ""}`);
const row = (e: Entry) => `| ${e.id} | ${e.what}${e.queue ? ` (queue « ${e.queue} »)` : ""} | ${cadence(e)} | ${e.every != null ? hhmm(e.offset ?? 0) : ""} | ${n(e.run.subrequests) || "0"} | ${n(e.run.kvReads)} | ${n((e.run.kvWrites ?? 0) + (e.run.kvLists ?? 0))} | ${n(e.run.d1Calls)} | ${n(e.run.d1RowsRead)} | ${n(e.run.d1RowsWritten)} | ${n(e.run.cpuMs)} | ${e.basis} |`;
const HEAD = "| entrée | ce que c'est | cadence | décalage (UTC) | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) | d'où |\n|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|";
const totalRow = (what: string, r: Run, k = 1) => `| ${what} | ${n(r.subrequests * k) || "0"} | ${n((r.kvReads ?? 0) * k)} | ${n(((r.kvWrites ?? 0) + (r.kvLists ?? 0)) * k)} | ${n((r.d1Calls ?? 0) * k)} | ${n((r.d1RowsRead ?? 0) * k)} | ${n((r.d1RowsWritten ?? 0) * k)} | ${n(r.cpuMs * k)} |`;
const TOTAL_HEAD = "| | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) |\n|---|---:|---:|---:|---:|---:|---:|---:|";

/** French spacing: a no-break space before « : ; ? ! » and inside the guillemets. */
const typeset = (md: string) => md.replace(/ ([:;?!])/g, "\u00a0$1").replace(/« /g, "«\u00a0").replace(/ »/g, "\u00a0»");

/** The KV writes included each month in the Workers plan (Cloudflare, Workers Paid). */
export const KV_WRITES_INCLUDED = 1_000_000;
/** At most one write per page copy of the island every FRESH_SECONDS, whatever the traffic (web/data.ts ISLAND_PAGES). */
export const islandPagesMonth = () => ISLAND_PAGES.size * (86_400 / PAGE_FRESH_SECONDS) * 30;
/**
 * The month's KV writes kept under this, at worst, by test/meteo-ile.test.ts: a fifth of those included left for what
 * no declaration counts (a deploy's writes, a source read again by hand). A copy added to ISLAND_PAGES (a place added
 * to web/places.ts) or a task that writes more is counted against it.
 */
export const KV_WRITES_CEILING = 800_000;
const taskWrites = (day: Run, own: Run, actions: Run) =>
  ((day.kvWrites ?? 0) + (day.kvLists ?? 0) + (own.kvWrites ?? 0) + (own.kvLists ?? 0) + (actions.kvWrites ?? 0) + (actions.kvLists ?? 0)) * 30;
/** The month's KV writes at worst: the scheduled tasks', and the island's page copies'. */
export const kvWritesWorst = (entries = REGISTRY) =>
  taskWrites(perDay("planifiée", entries), perDay("planifiée à part", entries), perDay("actions", entries)) + islandPagesMonth();
/** The month's KV writes: the scheduled tasks', and the island's page copies' at worst, against those included. */
export function kvWritesMonth(day: Run, own: Run, actions: Run): string {
  const tasks = taskWrites(day, own, actions);
  const island = islandPagesMonth();
  return `Écritures KV par mois (30 jours) : ${n(tasks)} pour les tâches ci-dessus, et ${n(island)} au plus pour les copies de pages de l'île (web/data.ts ISLAND_PAGES : ${ISLAND_PAGES.size} clés, une écriture par clé toutes les ${PAGE_FRESH_SECONDS / 60} minutes au plus, quel que soit le trafic). Soit ${n(tasks + island)} au pire, face aux ${n(KV_WRITES_INCLUDED)} incluses par mois. Les visites qui écrivent une copie d'une source de l'île (ISLAND_READS) s'y ajoutent selon le trafic.\n\n`;
}

export function budget(entries = REGISTRY): string {
  const by = (t: Trigger) => entries.filter((e) => e.trigger === t).map(row).join("\n");
  const worst = worstEvent(entries);
  const usual = busiestEvent(entries);
  const short = busiestEvent(entries, true);
  // The same without the shared copies' offsets: all in the event of 00:00 UTC, as before they had any.
  const together = busiestEvent(entries.map((e) => (SHARED_KEYS.has(e.id) ? { ...e, offset: 0 } : e)), true);
  const day = perDay("planifiée", entries);
  const dayShort = perDay("planifiée", entries, true);
  const actions = perDay("actions", entries);
  const own = perDay("planifiée à part", entries);
  const view = dearest("visite", entries);
  const ask = dearest("question", entries);
  const build = dearestBuild();
  return typeset(`# Budget\n\n` +
    `Ce que coûte chaque lecture de rundata.re : ce qui la lance, sa cadence et son décalage, ce que prend une exécution à froid, et les totaux face aux limites de la plateforme et du code (src/budget.ts).\n\n` +
    `<!-- Généré à partir de src/registre.ts par \`npx tsx scripts/build-budget.ts\` : modifier les déclarations là-bas. -->\n\n` +
    `Les chiffres « mesuré » sont le plus haut relevé ${MEASURED} : sous-requêtes d'une vue ou d'un appel, refusées comprises, et CPU arrondi au-dessus. « code » : lu dans le code (une borne, un compte). « estimé » : d'après la mesure d'une lecture voisine. Une écriture KV compte aussi les listes de clés.\n\n` +
    `## Limites\n\n` +
    `- ${n(SUBREQUEST_LIMIT)} sous-requêtes par invocation, et ${n(SERVICE_OPS_LIMIT)} appels à KV, D1 et aux autres services liés, ensemble.\n` +
    `- ${IN_FLIGHT} lectures en vol à la fois par invocation (src/http.ts), sur les 6 connexions que la plateforme ouvre ensemble.\n` +
    `- Tâche planifiée : toutes les ${EVENT_MINUTES} minutes, ${n(SCHEDULED_BUDGET)} sous-requêtes, ${n(SCHEDULED_CPU_MS)} ms de CPU. Cette limite est la nôtre, bien sous celle de la plateforme : 550 depuis le 05/11/2026, 600 depuis le 20/11/2026, quand la copie de /sport est devenue partagée (42 à froid), 620 depuis le 22/11/2026, avec celle de /bus (20 à froid), 680 depuis le 03/12/2026, avec celle de /evenements (40 à froid), 720 depuis le 04/12/2026, avec celle de /enfants (40 à froid). Sans cela, après toutes les copies refaites à froid, il ne restait que 78 sous-requêtes aux agendas planifiés après /sport, 90 après /bus, 59 après /evenements, 70 après /enfants, pour plus de 100 gardées par le test (test/partagees.test.ts).\n` +
    `- Mémoire : ${n(ISOLATE_MEMORY_MB)} Mo par isolat, pour toutes les invocations qu'il sert ensemble.\n` +
    `- Une visite ou une question : ${n(PAGE_BUDGET)} sous-requêtes. Une construction de copie : ${n(BUILD_BUDGET)}.\n\n` +
    `## Totaux\n\n` +
    `| contrôle | valeur | limite |\n|---|---:|---:|\n` +
    checks(entries).map((c) => `| ${c.what} | ${n(c.value)} | ${n(c.limit)} |`).join("\n") + `\n\n` +
    `- Pire passage planifié : toutes les entrées planifiées dues ensemble, à froid (après un déploiement), sauf les queues, contre ${n(SCHEDULED_BUDGET)}.\n` +
    `- Queues : ${queues(entries).length} lectures lancées après celles de la tâche, chacune dans son propre budget, de ${n(BUILD_BUDGET)} sous-requêtes sauf mention dans le tableau ci-dessus (src/worker.ts), dans la même invocation. Elles ne prennent rien aux ${n(SCHEDULED_BUDGET)}. Le pire passage, queues comprises (${n(worst.subrequests)}), reste sous la limite de la plateforme, ${n(SUBREQUEST_LIMIT)} sous-requêtes par invocation, moins 15 % de marge ; les appels KV et D1, le CPU et la mémoire se comptent aussi queues comprises.\n` +
    // Past 85 % of its limit, the margin left is said, with the rule that keeps it (decided on 31/10/2026).
    (worstMain(entries).subrequests > 0.85 * SCHEDULED_BUDGET
      ? `- Marge : le pire passage planifié est à ${n(worstMain(entries).subrequests)} sous-requêtes sur ${n(SCHEDULED_BUDGET)}. Une PR qui ajoute des sous-requêtes à la tâche planifiée en retire ou en étale d'abord autant (une cadence plus longue, un autre décalage), pour qu'il ne monte plus. Sous les ${n(SERVICE_OPS_LIMIT)} appels à KV, D1 et aux services liés que la plateforme permet par invocation, il en reste au moins ${n(SERVICE_OPS_LIMIT - worst.subrequests)}, chaque sous-requête comptée comme un appel. Hors déploiement, le passage le plus chargé est à ${n(short.run.subrequests)} (cadences les plus courtes).\n`
      : "") +
    `- Mémoire : déclarée par les lectures d'un fichier de plusieurs Mo (${scheduled(entries).filter((e) => e.run.memoryMb).map((e) => `${e.id}, ${n(e.run.memoryMb)} Mo au pic`).join(", ")}), face aux ${n(ISOLATE_MEMORY_MB)} Mo d'un isolat\u00a0; les autres ne la déclarent pas.\n` +
    `- Passage le plus chargé selon les décalages, cadences habituelles : ${hhmm(usual.minute)} UTC, ${n(usual.run.subrequests)} sous-requêtes (${usual.ids.join(", ")}).\n` +
    `- Le même, cadences les plus courtes (volcan en alerte, satellites en retard, carburants en fin de mois) : ${hhmm(short.minute)} UTC, ${n(short.run.subrequests)} sous-requêtes (${short.ids.join(", ")}).\n` +
    `- Sans les décalages des copies partagées (toutes dues à 00:00 UTC), cadences les plus courtes : ${n(together.run.subrequests)} sous-requêtes à ${hhmm(together.minute)} UTC.\n` +
    `- Vue la plus chère : ${view.id}, ${n(view.run.subrequests)}. Question la plus chère : ${ask.id}, ${n(ask.run.subrequests)}. Construction la plus chère : ${build.key}, ${n(build.cold)}.\n\n` +
    TOTAL_HEAD + "\n" +
    totalRow("pire passage planifié", worst) + "\n" +
    totalRow("tâche planifiée, par jour", day) + "\n" +
    totalRow("tâche planifiée, par jour, cadences les plus courtes", dayShort) + "\n" +
    totalRow("tâche planifiée, par mois (30 jours)", day, 30) + "\n" +
    totalRow("tâches planifiées à part, par jour", own) + "\n" +
    totalRow("tâches planifiées à part, par mois (30 jours)", own, 30) + "\n" +
    totalRow("tâches GitHub, par jour", actions) + "\n" +
    totalRow("tâches GitHub, par mois (30 jours)", actions, 30) + "\n\n" +
    `Les visites et les questions sont comptées par vue : leur total dépend du trafic.\n\n` +
    `CPU mesuré dans les journaux du Worker ${CRONS_MESURES.quand} : ${n(CRONS_MESURES.ms)} ms pour les tâches planifiées (${n(CRONS_MESURES.invocations)} invocations, ${n(CRONS_MESURES.p95)} ms au 95e centile pour celle des 5 minutes). Les totaux par jour ci-dessus additionnent le pire passage de chaque entrée, à froid : ils majorent cette mesure.\n\n` +
    kvWritesMonth(day, own, actions) +
    `## Tâche planifiée\n\n${HEAD}\n${by("planifiée")}\n\n` +
    `## Tâches planifiées à part\n\nChacune a sa propre minuterie (wrangler.jsonc), dans sa propre invocation, avec le budget d'une construction de copie (${n(BUILD_BUDGET)} sous-requêtes)\u00a0: elle ne compte ni dans la tâche planifiée des 5 minutes ni dans son pire passage.\n\n${HEAD}\n${by("planifiée à part")}\n\n` +
    `## Tâches GitHub\n\n${HEAD}\n${by("actions")}\n\n` +
    `## Visites\n\n${HEAD}\n${by("visite")}\n\n` +
    `## Questions\n\n${HEAD}\n${by("question")}\n\n` +
    `## Sources lues\n\nLes fichiers qui lisent un site (par src/http.ts), atteints par les imports de chaque entrée.\n\n| entrée | sources |\n|---|---|\n` +
    entries.filter((e) => e.from.length).map((e) => `| ${e.id} | ${reached(e.from).map((f) => f.replace(/^src\//, "").replace(/\.ts$/, "")).join(", ")} |`).join("\n") + "\n");
}
