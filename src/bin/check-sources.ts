/**
 * The daily check of the sources, through rundata.re itself (scripts/check-sources.ts, run by
 * .github/workflows/sources.yml): a few tools called on /mcp and a few pages, each failing when what it shows is
 * older than its source should allow, serves a source's last copy past its threshold, gives the volcano's ORSEC level
 * as unknown, or when an answer has grown past its size.
 * Nothing here asks a source directly: what is checked is what a visitor gets.
 */
import { decodeText, textOf } from "../providers/avis-eau.js";
import { SOURCE as RADAR } from "../providers/radar.js";

/** Who the check is, for the Worker: served like a crawler that waits for the data, and not counted in the usage. */
export const AGENT = "rundata-check/1 (+github actions)";

const HOUR = 3600_000;
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** The local (UTC+4) parts of `now`. */
const local = (now: Date) => {
  const d = new Date(now.getTime() + 4 * HOUR);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

/**
 * A time as the answers write it, in Réunion time unless it says otherwise: « 24/10 15:25 heure de La Réunion »,
 * « 24/10 20:36 », « 23/10/2026 à 21:49 », « 2026-10-22 » (that day at 0 h), or ISO with its zone. Without a year,
 * the one that does not put it more than a day ahead of `now`.
 */
export function parseTime(s: unknown, now: Date): Date | undefined {
  if (typeof s !== "string") return undefined;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? undefined : new Date(t);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(Date.parse(`${s}T00:00:00+04:00`));
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?:\s+(?:à\s+)?(\d{1,2})[:h](\d{2}))?/.exec(s.trim());
  if (!m) return undefined;
  const at = (y: number) => new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 0), Number(m[5] ?? 0)) - 4 * HOUR);
  if (m[3]) return at(Number(m[3]));
  const y = local(now).year;
  return at(y).getTime() > now.getTime() + 24 * HOUR ? at(y - 1) : at(y);
}

const ageHours = (t: Date, now: Date) => (now.getTime() - t.getTime()) / HOUR;
const hours = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${String(Math.round(h * 10) / 10).replace(".", ",")} h`);

type Payload = Record<string, any>;

/** One problem with what was read: what, and why. */
export interface Probleme {
  point: string;
  motif: string;
  /** An answer past its size: the bytes of each of its top-level fields, the largest first (never their content). */
  blocs?: [string, number][];
  /** A warning, said in the job's summary, that does not fail the check (an answer past its size within its margin). */
  avertissement?: true;
}

/** The bytes of each top-level field of an answer, as JSON, the largest first: what made it grow, without its content. */
export const sizesOf = (p: Payload): [string, number][] =>
  Object.entries(p)
    .map(([k, v]): [string, number] => [k, new TextEncoder().encode(JSON.stringify(v) ?? "").length])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

/** A dated field no older than `max` hours: the problem if it is missing, unreadable or too old. */
function fresh(point: string, what: string, value: unknown, max: number, now: Date): Probleme[] {
  const t = parseTime(value, now);
  if (!t) return [{ point, motif: `${what} absente ou illisible` }];
  const age = ageHours(t, now);
  return age > max ? [{ point, motif: `${what} d'il y a ${hours(age)} (seuil ${hours(max)})` }] : [];
}


export interface ToolCheck {
  /** The point's name in the summary. */
  point: string;
  tool: string;
  args: Record<string, string>;
  /** The problems of the answer, beyond the ones every answer is checked for. */
  check: (p: Payload, now: Date) => Probleme[];
}

/** The newest of the dated fields `key` in a list (stations, tide gauges). */
const newest = (list: unknown, key: string, now: Date) =>
  (Array.isArray(list) ? list : [])
    .map((x) => parseTime(x?.[key], now))
    .filter((t): t is Date => !!t)
    .sort((a, b) => b.getTime() - a.getTime())[0]
    ?.toISOString();

const none = () => [];

export const TOOLS: ToolCheck[] = [
  {
    point: "volcan_seismes",
    tool: "volcan_seismes",
    args: {},
    check: (p, now) => {
      const point = "volcan_seismes";
      const e = p.etat ?? {};
      const niveau = typeof e.niveau_orsec === "string" ? e.niveau_orsec : "";
      const out: Probleme[] = [];
      if (!niveau || /vérifier|non lu/i.test(niveau)) out.push({ point, motif: `niveau ORSEC inconnu (« ${niveau || "absent"} »)` });
      else if (!/^vigilance/i.test(niveau) && !e.communique_prefecture) out.push({ point, motif: `niveau ${niveau} sans communiqué de la préfecture lu` });
      // The OVPF said the eruption stopped (`eruption_ovpf`), the level still an alert 2 until the next release.
      if (/alerte 2/i.test(niveau) && !e.eruption_en_cours && e.eruption_ovpf?.en_cours !== false) out.push({ point, motif: "Alerte 2 sans éruption en cours dans l'état lu" });
      // The last eruption's dates are kept by hand (volcan-historique.ts): a newer end posted by the OVPF is to date there.
      if (e.derniere_eruption_a_dater) out.push({ point, motif: `l'OVPF a annoncé la fin d'une éruption le ${e.derniere_eruption_a_dater.date} (${e.derniere_eruption_a_dater.lien}) : dater la dernière éruption dans volcan-historique.ts` });
      // The OVPF's newest post is an image nobody reads: after a day, someone must look at it.
      const first = Array.isArray(p.publications_ovpf) ? p.publications_ovpf[0] : undefined;
      const at = parseTime(first?.date, now);
      if (e.image_ovpf_plus_recente && at && ageHours(at, now) > 24) {
        out.push({ point, motif: `la publication la plus récente de l'OVPF est une image non lue depuis ${hours(ageHours(at, now))}` });
      }
      return out;
    },
  },
  { point: "vigilance_meteo", tool: "vigilance_meteo", args: {}, check: (p, now) => fresh("vigilance_meteo", "bulletin", p.emise, 18, now) },
  {
    point: "meteo_actuelle (Saint-Denis)",
    tool: "meteo_actuelle",
    args: { lieu: "Saint-Denis" },
    check: (p, now) => fresh("meteo_actuelle (Saint-Denis)", "mesure", newest(p.stations, "heure_mesure", now), 3, now),
  },
  {
    point: "prevision_meteo (Saint-Denis)",
    tool: "prevision_meteo",
    args: { lieu: "Saint-Denis" },
    check: (p, now) => fresh("prevision_meteo (Saint-Denis)", "run du modèle", p.modele?.run_du_modele, 24, now),
  },
  {
    point: "temperature_mer (Saint-Gilles)",
    tool: "temperature_mer",
    args: { lieu: "Saint-Gilles" },
    check: (p, now) => fresh("temperature_mer (Saint-Gilles)", "lecture", p.fraicheur?.lue_a, 48, now),
  },
  { point: "cyclones", tool: "cyclones", args: {}, check: none },
  {
    point: "qualite_air",
    tool: "qualite_air",
    args: {},
    check: (p, now) => [
      ...fresh("qualite_air", "lecture", p.fraicheur?.lue_a, 26, now),
      ...(/aujourd'hui/.test(String(p.resume ?? "")) ? [] : [{ point: "qualite_air", motif: "pas d'indice du jour" }]),
    ],
  },
  { point: "electricite", tool: "electricite", args: {}, check: (p, now) => fresh("electricite", "production", p.production?.heure_mesure, 3, now) },
  {
    point: "crues_rivieres",
    tool: "crues_rivieres",
    args: {},
    check: (p, now) => fresh("crues_rivieres", "mesure", newest(p.stations, "heure_mesure", now), 3, now),
  },
  {
    point: "maree (Saint-Pierre)",
    tool: "maree",
    args: { lieu: "Saint-Pierre" },
    check: (p, now) => fresh("maree (Saint-Pierre)", "mesure", newest(p.maregraphes, "heure_mesure", now), 3, now),
  },
  {
    point: "transports (gare de Saint-Denis)",
    tool: "transports",
    args: { arret: "Gare routière, Saint-Denis" },
    check: (p, now) => {
      // « … en temps réel par le réseau (flux de 07:02) … »: the feed's time, the day of the check.
      const flux = /flux de (\d{1,2}:\d{2})/.exec(String(p.horaires ?? ""))?.[1];
      if (!flux) return [{ point: "transports (gare de Saint-Denis)", motif: "pas de temps réel dans les départs" }];
      const l = local(now);
      return fresh("transports (gare de Saint-Denis)", "flux temps réel", `${l.day}/${l.month}/${l.year} ${flux}`, 0.5, now);
    },
  },
  { point: "actualites (routes)", tool: "actualites", args: { sujet: "routes" }, check: (p, now) => fresh("actualites (routes)", "lecture", p.fraicheur?.lue_a, 2, now) },
  {
    point: "carburants",
    tool: "annuaire_services_publics",
    args: { quoi: "carburants" },
    check: (p, now) => {
      // The order comes out by the last day of the month; from the 3rd, the month's must be read (scripts/carburants.ts).
      const l = local(now);
      if (l.day < 3) return [];
      const month = `${MONTHS[l.month - 1]} ${l.year}`;
      return String(p.en_vigueur_depuis ?? "").endsWith(month) ? [] : [{ point: "carburants", motif: `prix en vigueur depuis « ${p.en_vigueur_depuis ?? "?"} », pas ${month}` }];
    },
  },
  { point: "coupures_eau", tool: "coupures_eau", args: {}, check: none },
  // The heaviest answers, checked for their size only (and the copies every answer is checked for).
  { point: "sources_donnees", tool: "sources_donnees", args: {}, check: none },
  { point: "sentiers_randonnee (Mafate)", tool: "sentiers_randonnee", args: { lieu: "Mafate" }, check: none },
  { point: "sport", tool: "sport", args: {}, check: none },
  { point: "evenements", tool: "evenements", args: {}, check: none },
  { point: "resume_du_jour (Saint-Paul)", tool: "resume_du_jour", args: { lieu: "Saint-Paul" }, check: none },
  // The answers of 13 to 33 KB read on 23/11/2026, with no cap, each with the place that made it the biggest.
  { point: "resume_du_jour (Saint-Denis)", tool: "resume_du_jour", args: { lieu: "Saint-Denis" }, check: none },
  { point: "annuaire_services_publics (enfants, Saint-Denis)", tool: "annuaire_services_publics", args: { quoi: "enfants", lieu: "Saint-Denis" }, check: none },
  { point: "qualite_eau (Saint-Paul)", tool: "qualite_eau", args: { lieu: "Saint-Paul" }, check: none },
  { point: "sentiers_randonnee (île)", tool: "sentiers_randonnee", args: {}, check: none },
];

/**
 * How big each answer may grow, in bytes of its text: the whole answer enters the model's context. Set on the sizes
 * read on rundata.re on 5/11/2026 (1.0.242 to 1.0.248, the check's own arguments) plus a tenth, rounded up to 500;
 * lowered each time an answer is made lighter, so that it cannot grow back unseen. None for the vigilance and the
 * cyclones: their length follows the alert in force, and a long answer during a cyclone is what it must be.
 */
export const MAX_BYTES: Record<string, number> = {
  // 11,1 Ko on 18/12/2026 without what the OVPF's silence added: its bulletin and its camera since 9/12, the type of each
  // magnitude since 17/12 (9 644 on 5/11). Its silence's own sentence in `resume` (about 260 bytes) is still counted.
  volcan_seismes: 12_200,
  // 6 658 on 10/11/2026: +1 055 for the stations of MétéoR Océan Indien (a station with its credit, the source, its
  // words in `couverture`); the size of the day plus a tenth, rounded up to 500.
  // 7 676 on 16/11/2026 with the rain at each gauge of the commune (1.0.586); 7 206 once each gauge's rain is said
  // without repeating the period, the gauges with the same rain named together, and the gap said once.
  // 7 8xx on 20 and 21/11/2026; 7 249 on 23/11 at 08:14, about 6 715 once a place's `couverture` says the networks only
  // (713 bytes down to 239) and the rain's `convention` is shorter (153 to 93): the cap kept, now with room again.
  // 7 575 on 30/11/2026 at 14:40, about 7 330 once each station no longer repeats the time zone nor says an empty list
  // of warnings; its rain follows the day's (SUIT_LES_DONNEES).
  "meteo_actuelle (Saint-Denis)": 7_500, // 5 822
  // 13,7 Ko on 24/11/2026 at 17:32 with the UV index measured at Moufia (1.0.913: its block 918 bytes, its source, its
  // sentence in `resume`, and a 535-byte copy of its error and citation in `avertissements`, now gone): about 13,2 Ko at
  // that hour, 12,4 Ko at 22:00 (the day's parts and the night sky follow the hour). That plus about a twentieth.
  // 14 347 on 23/12/2026 at 07:42 with the yellow vigilance in two zones (240 bytes) and the measured UV block whole
  // (1 480); 13 637 once the tool's block no longer repeats `resume`, CAMS's forecast and ENERGY-Lab's citation
  // (previsionMeteoOutil): that plus about a twentieth, rounded up to 500.
  "prevision_meteo (Saint-Denis)": 14_500, // 11 410
  // 14 827, then 10 671 with the whales' rules on /mer only. 12 3xx on 24/11/2026 at 17:32 with the last 30 days
  // (sur_30_jours, 821, the cap not raised with it); about 12 050 once its nature and NOAA's reference are said in
  // fewer words (REFERENCE_OUTIL): the size of the day plus a tenth, rounded up to 500.
  "temperature_mer (Saint-Gilles)": 13_500,
  // 8 688 on 10/11/2026: +509 for sensors.social (its network, its source, its credit), +404 for Atmo unreachable (the
  // warning and the last copy, which go when it answers again); 8 284 without the Atmo part, plus a tenth, rounded up
  // to 500.
  qualite_air: 9_500, // 7 589
  electricite: 5_500, // 4 933
  // 12 5xx on 30/11/2026 at 07:15 (the stations 7 878 bytes, the vigilance 1 732, its 23 rivers all green),
  // about 11 500 once the rivers green at both bulletins are named in one list (705 bytes): the cap kept.
  crues_rivieres: 12_000,
  "maree (Saint-Pierre)": 3_000, // 2 579
  // 7 231 on 14/11/2026 at 07:59, 7 016 once info_trafic no longer repeats the titles the summary says: 12 departures at
  // the morning peak, 10 with their bus's live position and where it is, and 3 notices of Car Jaune (stops not served
  // for Dipavali and other events, 627 bytes with their full text and dates); 6 374 without them. The size of the day
  // plus a tenth, rounded up to 500.
  "transports (gare de Saint-Denis)": 8_000, // 7 016
  "actualites (routes)": 10_500, // 9 373
  carburants: 3_000, // 2 558
  coupures_eau: 12_500, // 11 007
  // 27 508 on 5/11/2026, 20 007 on 24/11/2026, 6 550 of it the licences as each source writes them (36 rows, one more
  // with each new wording); about 14 000 once they are counted by family, as /chiffres does. Held offline by
  // serveur.test.ts, 2 000 under this cap: room for new tools and sources, a sign to shorten before the check fails.
  sources_donnees: 16_000,
  "sentiers_randonnee (Mafate)": 12_500, // 11 305
  sport: 19_000, // 22 151, then 16 984 with the 15 most recent results only (1.0.258)
  evenements: 25_500, // 22 750
  // 8 454 on 5/11 at 05:xx. Its size follows the parts whose copy is recent: on 6/11, 7 919 at 07:48 without the
  // weather, the events and the skips (copies too old), 10 776 at 07:50 with all, about 9 500 with the sources of the
  // parts shown only (rule 3).
  "resume_du_jour (Saint-Paul)": 10_500,
  // 12 868 on 23/11/2026 at 13:00, its `sources` 3 225: the island's capital has the most news, events and notices.
  "resume_du_jour (Saint-Denis)": 14_000,
  // 32 832 on 23/11/2026 with its 118 places in full; the 15 nearest since, the others on the commune's page.
  "annuaire_services_publics (enfants, Saint-Denis)": 10_000,
  // 19 413 on 23/11/2026, with tap water, its nine beaches and the shark rule; about 16 000 once the parts' sentences
  // are said once (the answer's resume) and the samples' gap once for the nine.
  "qualite_eau (Saint-Paul)": 17_500,
  // 24 593 on 23/11/2026: the island's closed trails, as many as the ONF's orders of the day.
  "sentiers_randonnee (île)": 27_000,
};

/**
 * The answers whose size follows the day's data (the notices, the departures, the events, the results): a cap set at
 * the size of a calm day plus a tenth does not hold on a busy one, and was raised by hand 4 times in 18 days. Past its
 * cap, such an answer is a warning with the bytes of each part; past the cap plus a half (`MARGE_DONNEES`), the check
 * fails. The size an answer must keep is held offline, on fixed data, by its own tests (coupures.test.ts and others).
 */
export const SUIT_LES_DONNEES = new Set([
  "coupures_eau",
  "transports (gare de Saint-Denis)",
  "evenements",
  "actualites (routes)",
  "resume_du_jour (Saint-Paul)",
  "sport",
  "resume_du_jour (Saint-Denis)",
  "qualite_eau (Saint-Paul)",
  "sentiers_randonnee (île)",
  // 8,2 Ko on 30/11/2026 at 07:15 after a night of rain: the rain hour by hour at the nearest gauge (pluie_recente,
  // 1 034) and each gauge of the commune in the summary follow the rain that fell.
  "meteo_actuelle (Saint-Denis)",
  // 3 011 on 01/12/2026 at 07:48 for a cap of 3 000: the weather vigilance said first (yellow heavy rain in four zones,
  // 318 bytes with its official link) on an answer of about 2 690 without it. The vigilance follows the day's weather.
  "maree (Saint-Pierre)",
]);
export const MARGE_DONNEES = 1.5;

/** For each answer past its size, the table of its fields' bytes, for the job's summary; "" without one. */
export const sizesSummary = (problems: Probleme[]) =>
  problems
    .filter((p) => p.blocs?.length)
    .map((p) => `\n### ${p.point} : taille de chaque bloc\n\n| Bloc | Octets |\n|---|---|\n${p.blocs!.map(([k, n]) => `| ${k} | ${n.toLocaleString("fr-FR")} |`).join("\n")}\n`)
    .join("");

/** The answers past their size within their margin, for the job's summary, each with its parts' bytes; "" without one. */
export const taillesSummary = (avertissements: Probleme[]) =>
  avertissements.length
    ? `\n### Tailles qui suivent les données du jour : ${avertissements.length} avertissement(s), sans échec\n\n| Point | Motif |\n|---|---|\n${avertissements
        .map((p) => `| ${p.point} | ${p.motif.replace(/\|/g, "/")} |`)
        .join("\n")}\n${sizesSummary(avertissements)}`
    : "";

const ko = (bytes: number) => `${(bytes / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })}\u00a0Ko`;

/**
 * How long a last copy may be served before the check fails, in hours: a source that misses one read is not a
 * problem, one that stays silent is. The measurement is stale sooner; the agenda changes by the day.
 */
export const SECOURS_MAX_HOURS: Record<string, number> = { "meteo_actuelle (Saint-Denis)": 3, evenements: 24 };
const SECOURS_DEFAULT_HOURS = 6;

/**
 * The sources whose last copy is not judged here: the radar's is kept by each data center only (providers/radar.ts,
 * not in KV), and the check runs from GitHub's, where hardly anyone reads it. On 6/11/2026, Météo-France answering
 * HTTP 500 at 08:13 and 08:14, the data center of La Réunion served its copy of 08:02, GitHub's one of 5/11 11:25.
 * The radar is checked instead by its history in KV (RADAR_HISTORY), the same in every data center.
 */
const NOT_JUDGED = new Set([RADAR.nom]);

/** The copies older than the point's threshold, each with its source; a copy whose read time cannot be read is one. */
function oldCopies(point: string, copies: { source?: string; lue_le?: unknown }[], now: Date): Probleme[] {
  const max = SECOURS_MAX_HOURS[point] ?? SECOURS_DEFAULT_HOURS;
  return copies.filter((copy) => !copy.source || !NOT_JUDGED.has(copy.source)).flatMap((copy) => {
    const of = copy.source ? `de « ${copy.source} »` : "d'une partie de la réponse";
    const t = parseTime(copy.lue_le, now);
    if (!t) return [{ point, motif: `copie de secours ${of} : date de lecture absente ou illisible` }];
    const age = ageHours(t, now);
    return age > max ? [{ point, motif: `copie de secours ${of}, lue le ${String(copy.lue_le)}, il y a ${hours(age)} (seuil ${hours(max)})` }] : [];
  });
}

/**
 * An answer without what it says only while a source is silent: its last copies and their warning (fraicheur), the sites
 * that did not answer (injoignable), and the days a catalogue could not read (`non_lu`, `lus_jusqu_au`). They stay in
 * the answer, which must say them; its size is held without them. A part's own `copie` is the sentence of its last copy
 * (seismes, qualite_eau), never the archived link of a release (volcan_seismes with detail). On 18/12/2026, the OVPF's three sources silent all
 * night, volcan_seismes weighed 12,9 Ko, 1,3 Ko of them for that.
 */
const PANNE = new Set(["injoignable", "lus_jusqu_au"]);

export function horsPanne(p: Payload): Payload {
  const sans = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.filter((x) => !(x && typeof x === "object" && (x as Payload).non_lu === true)).map(sans)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).filter(([k, x]) => !PANNE.has(k) && !(k === "copie" && typeof x === "string" && !x.startsWith("http"))).map(([k, x]) => [k, sans(x)]))
        : v;
  const out = sans(p) as Payload;
  if (out.fraicheur && typeof out.fraicheur === "object") {
    const { copies_de_secours: _c, avertissement: _a, ...reste } = out.fraicheur;
    out.fraicheur = reste;
  }
  return out;
}

/** What every answer is checked for: an error, a last copy served past its threshold, its size without the silence's words. */
export function checkAnswer(c: ToolCheck, result: { isError?: boolean; content?: { type: string; text?: string }[] } | undefined, now: Date): Probleme[] {
  const text = result?.content?.[0]?.text ?? "";
  if (!result || result.isError) return [{ point: c.point, motif: `erreur de l'outil : ${text.slice(0, 160) || "réponse vide"}` }];
  let p: Payload;
  try {
    p = JSON.parse(text);
  } catch {
    return [{ point: c.point, motif: "réponse illisible" }];
  }
  const out: Probleme[] = [];
  const copies: { source?: string; lue_le?: unknown }[] = p.fraicheur?.copies_de_secours ?? [];
  if (copies.length) out.push(...oldCopies(c.point, copies, now));
  else if (p.fraicheur?.avertissement) out.push({ point: c.point, motif: String(p.fraicheur.avertissement) });
  const sans = horsPanne(p);
  const bytes = new TextEncoder().encode(JSON.stringify(sans)).length;
  const max = MAX_BYTES[c.point];
  // 11/11/2026: resume_du_jour at 11.8 KB, and nothing left to say which part had grown; its sizes are now said.
  if (max != null && bytes > max) {
    const marge = SUIT_LES_DONNEES.has(c.point) ? Math.round(max * MARGE_DONNEES) : max;
    if (bytes > marge) out.push({ point: c.point, motif: `réponse de ${ko(bytes)}, au-delà de ${ko(marge)}`, blocs: sizesOf(sans) });
    else out.push({ point: c.point, motif: `réponse de ${ko(bytes)}, au-delà de ${ko(max)} (taille qui suit les données du jour, échec au-delà de ${ko(marge)})`, blocs: sizesOf(sans), avertissement: true });
  }
  return [...out, ...c.check(p, now)];
}

export interface PageCheck {
  path: string;
  /** How old the page's data may be (its JSON-LD dateModified), in hours. */
  max?: number;
  /** A JSON file, not a page: only its status and its own check. */
  json?: boolean;
  check?: (html: string, now: Date) => Probleme[];
}

/**
 * The radar's 6 hours, written in KV by the scheduled event every 5 minutes (web/pluie-retro.ts), read by /meteo's
 * replay: its newest image no older than 3 hours, as the measurement of meteo_actuelle. A gap is an image the event
 * could not read; only images count.
 */
export const RADAR_HISTORY = "/meteo/rejeu-6h.json";
const RADAR_MAX_HOURS = 3;

function radarHistory(body: string, now: Date): Probleme[] {
  const point = RADAR_HISTORY;
  let entrees: unknown;
  try {
    entrees = JSON.parse(body)?.radar?.entrees;
  } catch {
    return [{ point, motif: "réponse illisible" }];
  }
  const images = (Array.isArray(entrees) ? entrees : []).filter((e) => e && !e.trou);
  if (!images.length) return [{ point, motif: "aucune image radar dans les 6 dernières heures" }];
  return fresh(point, "dernière image radar", images[images.length - 1].fin, RADAR_MAX_HOURS, now);
}

export const PAGES: PageCheck[] = [
  { path: "/" },
  {
    path: "/volcan",
    max: 2,
    check: (html) => (/à vérifier sur/.test(html) ? [{ point: "/volcan", motif: "niveau ou accès à l'Enclos « à vérifier »" }] : []),
  },
  { path: "/vigilance", max: 2 },
  { path: "/meteo/saint-denis", max: 2 },
  { path: "/mer", max: 6 },
  {
    path: "/carburants",
    check: (html, now) => {
      const l = local(now);
      if (l.day < 3) return [];
      const month = `${MONTHS[l.month - 1]} ${l.year}`;
      return html.includes(`<h1>Prix des carburants à La Réunion, ${month}</h1>`) ? [] : [{ point: "/carburants", motif: `le titre ne dit pas ${month}` }];
    },
  },
  { path: "/trafic", max: 2 },
  { path: "/cyclones" },
  { path: RADAR_HISTORY, json: true, check: radarHistory },
];

// What a page says of a source that did not answer (web/pages.ts, web/domains.ts).
const DOWN = /ne répond(?:ent)? pas|Momentanément indisponible|indisponible pour le moment|Copie de secours/i;

/** A page: served with its live block, saying no source is down, its data fresh enough. */
export function checkPage(c: PageCheck, status: number, cacheControl: string, html: string, now: Date): Probleme[] {
  const point = c.path;
  if (status !== 200) return [{ point, motif: `HTTP ${status}` }];
  if (c.json) return c.check?.(html, now) ?? [];
  // A page without its live block is never kept (web/site.ts): « no-store ».
  if (/no-store/.test(cacheControl)) return [{ point, motif: "servie sans son bloc en direct" }];
  const out: Probleme[] = [];
  // The page's text, its tags dropped character by character (avis-eau.ts): a pattern over HTML misses some tags.
  const down = DOWN.exec(decodeText(textOf(html)));
  if (down) out.push({ point, motif: `dit « ${down[0]} »` });
  if (c.max) out.push(...fresh(point, "donnée", /"dateModified":"([^"]+)"/.exec(html)?.[1], c.max, now));
  return [...out, ...(c.check?.(html, now) ?? [])];
}

/**
 * A breakdown of a source, upstream of rundata.re, already known and said on the site (scripts/pannes-amont.json): a
 * problem it covers is a warning, written in the job's summary, and does not fail the check. Each entry is dated and
 * lasts 7 days at most (`depuis` to `jusqu_au`, days of La Réunion): past it, the problem fails again until the entry
 * is reviewed. A breakdown longer than that keeps its real first day in `depuis`, said in the warning, and counts its
 * 7 days from `revue_le`, the day it was last checked to be still upstream (ipgp.fr silent from 18/12/2026: the check
 * red every morning for it alone). Any other problem still fails the check: the failure stays the alert.
 */
export interface PanneConnue {
  point: string;
  /** The start of the problem's motif it covers, « production d'il y a » for « production d'il y a 62,1 h (seuil 3 h) ». */
  motif: string;
  /** The breakdown's first day. */
  depuis: string;
  /** The day it was last checked to be still upstream, when after `depuis`: its 7 days count from it. */
  revue_le?: string;
  jusqu_au: string;
  pourquoi: string;
}

export const PANNE_MAX_JOURS = 7;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const reunionDay = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Reunion" }).format(now);
const daysBetween = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (24 * HOUR);

/** What is wrong with an entry of the list itself; undefined when it can be used. */
function entreeFausse(e: PanneConnue): string | undefined {
  if (!e.point || !e.motif || !e.pourquoi) return "point, motif ou pourquoi manquant";
  const days = [e.depuis, e.jusqu_au, ...(e.revue_le === undefined ? [] : [e.revue_le])];
  if (days.some((d) => typeof d !== "string" || !DAY.test(d) || Number.isNaN(Date.parse(d)))) return "dates illisibles (AAAA-MM-JJ)";
  if (e.revue_le !== undefined && e.revue_le < e.depuis) return "revue_le avant depuis";
  const span = daysBetween(e.revue_le ?? e.depuis, e.jusqu_au);
  if (span < 0) return e.revue_le === undefined ? "jusqu_au avant depuis" : "jusqu_au avant revue_le";
  if (span > PANNE_MAX_JOURS) return `plus de ${PANNE_MAX_JOURS} jours (${span})`;
  return undefined;
}

/**
 * The problems split: those a known breakdown in force covers (warnings), and those that fail the check, among them a
 * problem whose entry has expired, said so, and each entry of the list that cannot be used.
 */
export function trierPannes(problems: Probleme[], pannes: PanneConnue[], now: Date): { connus: { probleme: Probleme; panne: PanneConnue }[]; echecs: Probleme[] } {
  const today = reunionDay(now);
  const usable = pannes.filter((e) => !entreeFausse(e));
  const echecs: Probleme[] = pannes.flatMap((e) => {
    const why = entreeFausse(e);
    return why ? [{ point: "pannes amont connues", motif: `entrée « ${e.point ?? "?"} » : ${why}` }] : [];
  });
  const connus: { probleme: Probleme; panne: PanneConnue }[] = [];
  for (const p of problems) {
    const covering = usable.filter((e) => e.point === p.point && p.motif.startsWith(e.motif));
    const inForce = covering.find((e) => e.depuis <= today && today <= e.jusqu_au);
    if (inForce) connus.push({ probleme: p, panne: inForce });
    else {
      const expired = covering.filter((e) => e.jusqu_au < today).sort((a, b) => b.jusqu_au.localeCompare(a.jusqu_au))[0];
      echecs.push(expired ? { ...p, motif: `${p.motif}\u00a0; panne amont connue jusqu'au ${expired.jusqu_au} seulement : à revoir` } : p);
    }
  }
  return { connus, echecs };
}

/** The known breakdowns met, for the job's summary; "" without one. */
export const pannesSummary = (connus: { probleme: Probleme; panne: PanneConnue }[]) =>
  connus.length
    ? `\n### Pannes amont connues : ${connus.length} avertissement(s), sans échec\n\n| Point | Motif | Depuis | Jusqu'au | Pourquoi |\n|---|---|---|---|---|\n${connus
        .map(({ probleme: p, panne: e }) => `| ${p.point} | ${p.motif.replace(/\|/g, "/")} | ${e.depuis} | ${e.jusqu_au}${e.revue_le ? ` (revue le ${e.revue_le})` : ""} | ${e.pourquoi.replace(/\|/g, "/")} |`)
        .join("\n")}\n`
    : "";
