/**
 * The days the bins are collected street by street, in the Territoire de l'Ouest (src/vie/collecte.json, built by
 * scripts/build-collecte.py from the TCO's open data), in the East (src/vie/collecte-cirest.json, built by
 * scripts/build-collecte-cirest.py from the CIREST's site, read like a commune's: one request a minute, its source said)
 * in the North (src/vie/collecte-cinor.json, scripts/build-collecte-cinor.py, the CINOR's site read the same way) and in the
 * CASUD's four communes of the South (src/vie/collecte-casud.json, scripts/build-collecte-casud.py, the same way) and in the
 * CIVIS's six of the South-West (src/vie/collecte-civis.json, scripts/build-collecte-civis.py, the same way). Each street has a calendar; each calendar the days of each
 * collection. The rhythm said is read from the coming days themselves, so a holiday or a day made up for it, as the
 * calendar gives them, comes before the rule: nothing is assumed that the calendar does not show.
 *
 * One file per intercommunality and per year (vie/collecte-jeux.ts). Each one's calendars are those of the year of the
 * day at La Réunion: up to the 31st of December the year's own, from the 1st of January the next year's once
 * published, else « pas encore trouvés ». Each intercommunality on its own: one may be on its new year while the
 * others are still waiting. Day numbers count from the 1st of January of the first year held (BASE).
 */
import { normalize } from "../places/resolve.js";
import type { SourceInfo } from "../types.js";
import { type CalendarFile, type EpciId, JEUX } from "./collecte-jeux.js";

const DAY_MS = 86400_000;

export const SOURCE: SourceInfo = {
  id: "tco_collecte",
  nom: "Calendriers de collecte des déchets du Territoire de l'Ouest",
  organisme: "Territoire de l'Ouest (TCO)",
  licence: "Licence Ouverte Etalab",
  attribution: "Territoire de l'Ouest (TCO)",
  url: "https://data.tco.re/explore/assets/calendriers-de-collectes-du-territoire-de-louest-gru/",
};

/** The CIREST's calendars: its page « Collecte des déchets », a zone for each street and a PDF for each zone. */
export const SOURCE_CIREST: SourceInfo = {
  id: "cirest_collecte",
  nom: "Calendriers de collecte des déchets de la CIREST",
  organisme: "CIREST (Communauté intercommunale Réunion Est)",
  licence: "Information publique de l'intercommunalité, reprise avec sa source et son lien",
  attribution: "CIREST",
  url: "https://www.cirest.fr/collecte-des-dechets/",
};

/** The CINOR's page of calendars (moved there in December 2026, the old address answering 404). */
export const CINOR_PAGE = "https://www.cinor.re/telechargez-votre-calendrier-de-collecte-de-dechets/";
/** The CINOR's calendars: its page « Calendrier de collecte », a zone for each street and a PDF for each zone. */
export const SOURCE_CINOR: SourceInfo = {
  id: "cinor_collecte",
  nom: "Calendriers de collecte des déchets de la CINOR",
  organisme: "CINOR (Communauté intercommunale du Nord de La Réunion)",
  licence: "Information publique de l'intercommunalité, reprise avec sa source et son lien",
  attribution: "CINOR",
  url: CINOR_PAGE,
};

/** The CASUD's calendars: its search « Calendrier de collectes », a sector for each street and a PDF for each sector. */
export const SOURCE_CASUD: SourceInfo = {
  id: "casud_collecte",
  nom: "Calendriers de collecte des déchets de la CASUD",
  organisme: "CASUD (Communauté d'agglomération du Sud)",
  licence: "Information publique de l'intercommunalité, reprise avec sa source et son lien",
  attribution: "CASUD",
  url: "https://www.casud.re/au-quotidien/preserver-lenvironnement/collecte-et-traitement-des-dechets",
};

/** The CIVIS's calendars: its site « Calendrier de collecte », a calendar for each street (or range of numbers) and a PDF for each calendar. */
export const SOURCE_CIVIS: SourceInfo = {
  id: "civis_collecte",
  nom: "Calendriers de collecte des déchets de la CIVIS",
  organisme: "CIVIS (Communauté intercommunale des villes solidaires)",
  licence: "Information publique de l'intercommunalité, reprise avec sa source et son lien",
  attribution: "CIVIS",
  url: "https://calendrier.collecte.civis.re/",
};

/** Who collects, as the sentences say it (« du TCO », « de la CIREST »), with where to ask. */
export interface Epci {
  id: EpciId;
  /** « le TCO », « la CIREST ». */
  nom: string;
  /** « du TCO », « de la CIREST ». */
  du: string;
  contact: string;
  source: SourceInfo;
}
export const TCO: Epci = { id: "tco", nom: "le TCO", du: "du TCO", contact: "https://www.tco.re/contact", source: SOURCE };
export const CIREST: Epci = { id: "cirest", nom: "la CIREST", du: "de la CIREST", contact: "https://www.cirest.fr/collecte-des-dechets/", source: SOURCE_CIREST };
export const CINOR: Epci = { id: "cinor", nom: "la CINOR", du: "de la CINOR", contact: CINOR_PAGE, source: SOURCE_CINOR };
export const CASUD: Epci = { id: "casud", nom: "la CASUD", du: "de la CASUD", contact: SOURCE_CASUD.url, source: SOURCE_CASUD };
export const CIVIS: Epci = { id: "civis", nom: "la CIVIS", du: "de la CIVIS", contact: SOURCE_CIVIS.url, source: SOURCE_CIVIS };
export const EPCIS = [TCO, CIREST, CINOR, CASUD, CIVIS];
/** All five, as the sentences of the whole island say them (/collecte, a street asked without its commune). */
export const TOUS: Pick<Epci, "du"> = { du: "du TCO, de la CIREST, de la CINOR, de la CASUD et de la CIVIS" };
/** Who collects in a commune whose calendars are read, else all five. */
export const epciDe = (commune?: string): Pick<Epci, "du"> => epciIn(commune) ?? TOUS;
/** Who collects in a commune whose calendars are read. */
export const epciIn = (commune?: string): Epci | undefined => {
  const s = commune ? STREETS.find((x) => x.commune === commune) : undefined;
  return s ? epciOf(s) : undefined;
};
/** Several of the five, as the sentences say them: « du TCO, de la CIREST et de la CIVIS ». */
export const duOf = (es: Pick<Epci, "du">[]): Pick<Epci, "du"> => ({ du: list(es.map((e) => e.du)) });

export type Kind = "OM" | "BIO" | "CS" | "DV" | "EN";
interface Calendar extends CalendarFile {
  epci: Epci["id"];
  /** The year of its days. */
  annee: number;
}

const BASE = Math.min(...JEUX.map((j) => j.annee));
/** The day number of the day before the 1st of January of `year`: 0 for BASE. */
const before = (year: number) => Math.round((Date.UTC(year, 0, 1) - Date.UTC(BASE, 0, 1)) / DAY_MS);
const KIND_KEYS = ["OM", "BIO", "CS", "DV", "EN", "F"] as const;

export interface Street {
  nom: string;
  commune: string;
  /** Its calendar in CALENDARS; -1 for a street the TCO lists without one (code « NC »). */
  calendrier: number;
  epci: Epci["id"];
  /** The year of the calendars it is listed in. */
  annee: number;
}

/**
 * A calendar's PDF, or undefined when its file points to the intercommunality's page instead: 28/12/2026, the CIREST
 * took down the 2026 PDFs of Saint-André and Salazie when it put their 2027 ones elsewhere.
 */
export const pdfOf = (c: Calendar): string | undefined => (/\.pdf$/i.test(c.pdf) ? c.pdf : undefined);

// Every year's calendars and streets, a later year's days moved once here to count from BASE.
export const CALENDARS: Calendar[] = [];
export const STREETS: Street[] = [];
for (const j of JEUX) {
  const shift = before(j.annee);
  const first = CALENDARS.length;
  for (const c of j.calendriers) {
    const moved: Calendar = { ...c, epci: j.epci, annee: j.annee };
    if (shift) for (const k of KIND_KEYS) if (c[k]) moved[k] = c[k]!.map((n) => n + shift);
    CALENDARS.push(moved);
  }
  for (const [nom, commune, k] of j.voies) STREETS.push({ nom, commune, calendrier: k < 0 ? -1 : k + first, epci: j.epci, annee: j.annee });
}
const OF_YEAR = new Map<number, Street[]>();
for (const s of STREETS) {
  const of = OF_YEAR.get(s.annee);
  if (of) of.push(s);
  else OF_YEAR.set(s.annee, [s]);
}
// The year of each commune's calendars: an intercommunality may publish its next year commune by commune (the CIREST,
// 28/12/2026: Saint-André and Salazie first).
const HELD_IN = new Set(JEUX.flatMap((j) => j.voies.map(([, c]) => `${j.epci} ${j.annee} ${c}`)));
const COMMUNES_OF = new Map<EpciId, string[]>();
for (const s of STREETS) {
  const of = COMMUNES_OF.get(s.epci) ?? [];
  if (!of.includes(s.commune)) COMMUNES_OF.set(s.epci, [...of, s.commune]);
}
// Named in alphabetical order (« pour Bras-Panon, La Plaine-des-Palmistes et Saint-Benoît »).
for (const of of COMMUNES_OF.values()) of.sort((x, y) => x.localeCompare(y, "fr"));

/** The year of a day number. */
export const yearOf = (today: number) => dateOf(today).getUTCFullYear();
/** `e`'s communes (or `commune` alone) whose calendars of `year` are not held. */
export const pendingIn = (e: Pick<Epci, "id">, year: number, commune?: string) =>
  (commune ? [commune] : (COMMUNES_OF.get(e.id) ?? [])).filter((c) => !HELD_IN.has(`${e.id} ${year} ${c}`));
/** Whether `e`'s calendars of `year` (of the day by default) are held: for all its communes, or for `commune`. */
export const published = (e: Pick<Epci, "id">, today: number, year = yearOf(today), commune?: string) => pendingIn(e, year, commune).length === 0;
/** Whether some of `e`'s calendars of `year` are held (for `commune`, its own). */
export const someIn = (e: Pick<Epci, "id">, year: number, commune?: string) => pendingIn(e, year, commune).length < (commune ? 1 : (COMMUNES_OF.get(e.id) ?? []).length);
/**
 * The communes to name in « pas encore trouvé les calendriers … pour … »: those still waiting when `e` published `year` for some of its
 * communes only, none (the whole intercommunality) when it published none.
 */
export const pourDe = (e: Pick<Epci, "id">, year: number, commune?: string): string[] | undefined => (someIn(e, year) ? pendingIn(e, year, commune) : undefined);
/** The streets of the calendars of the day's year: those of the intercommunalities whose calendars of that year are out. */
export const streetsOf = (today: number): Street[] => OF_YEAR.get(yearOf(today)) ?? [];
/** The year of the calendars said for `e` (titles, sources), of `commune` if given: the day's year once out, else its last one before. */
export function yearShown(e: Pick<Epci, "id">, today: number, commune?: string): number {
  const y = yearOf(today);
  const years = JEUX.filter((j) => j.epci === e.id && (!commune || j.voies.some(([, c]) => c === commune))).map((j) => j.annee);
  return Math.max(...years.filter((x) => x <= y), Math.min(...years));
}
/** The day `e`'s calendars of `year` were put online or read, YYYY-MM-DD. */
export const readOn = (e: Pick<Epci, "id">, year: number) => JEUX.find((j) => j.epci === e.id && j.annee === year)?.mis_a_jour ?? "";
const latest = (id: EpciId) => readOn({ id }, Math.max(...JEUX.filter((j) => j.epci === id).map((j) => j.annee)));
export const UPDATED = latest("tco");
/** The day the CIREST's latest calendars were read. */
export const UPDATED_CIREST = latest("cirest");
/** The day the CINOR's latest calendars were read. */
export const UPDATED_CINOR = latest("cinor");
/** The day the CASUD's latest calendars were read. */
export const UPDATED_CASUD = latest("casud");
/** The day the CIVIS's latest calendars were read. */
export const UPDATED_CIVIS = latest("civis");
export const epciOf = (x: { epci: Epci["id"] }) => ({ tco: TCO, cirest: CIREST, cinor: CINOR, casud: CASUD, civis: CIVIS })[x.epci];
export const COMMUNES = ["Saint-Paul", "La Possession", "Saint-Leu", "Le Port", "Les Trois-Bassins", "Saint-André", "Bras-Panon", "Saint-Benoît", "Salazie", "La Plaine-des-Palmistes", "Saint-Denis", "Sainte-Marie", "Sainte-Suzanne", "Le Tampon", "Saint-Joseph", "Saint-Philippe", "Entre-Deux", "Saint-Pierre", "Saint-Louis", "Petite-Île", "L'Étang-Salé", "Les Avirons", "Cilaos"].filter((c) => STREETS.some((s) => s.commune === c));
/** « saint-paul », « trois-bassins »: the page of a commune. */
export const communeSlug = (c: string) => normalize(c.replace(/^Les /, "")).replace(/ /g, "-");

/**
 * The other communes, by the intercommunality that collects their waste (geo.api.gouv.fr, EPCI of each commune, read on
 * 04/11/2026), with its home page (200 that day, no deep link). Since the CIVIS (29/11/2026), only Sainte-Rose: its
 * calendars, of the CIREST, are not on its site (24/11/2026: its streets known to the form, given no zone).
 */
export const AILLEURS: { nom: string; site: string; communes: string[] }[] = [
  { nom: "la CIREST", site: "https://www.cirest.fr/collecte-des-dechets/", communes: ["Sainte-Rose"] },
];
// The validated words (04/11/2026), for a commune outside the TCO: never a street to spell again.
export const ailleurs = (commune: string, epci: { nom: string }) =>
  commune === "Sainte-Rose"
    ? `Sainte-Rose : le calendrier de collecte de ses rues n'est pas publié en ligne. rundata.re reprend ceux des autres communes de l'Est, ceux du TCO, ceux de la CINOR, ceux de la CASUD et ceux de la CIVIS. Voir le site de la CIREST.`
    : `${commune} : la collecte des déchets y est assurée par ${epci.nom}, dont les calendriers ne sont pas repris ici. rundata.re reprend ceux du TCO (Le Port, La Possession, Saint-Paul, Trois-Bassins, Saint-Leu), de la CIREST (Saint-André, Bras-Panon, Saint-Benoît, Salazie, La Plaine-des-Palmistes), de la CINOR (Saint-Denis, Sainte-Marie, Sainte-Suzanne), de la CASUD (Le Tampon, Saint-Joseph, Saint-Philippe, L'Entre-Deux) et de la CIVIS (Saint-Pierre, Saint-Louis, Petite-Île, L'Étang-Salé, Les Avirons, Cilaos). Voir le site de ${epci.nom}.`;

// The validated words, said by the tool and the pages.
export const NOT_FOUND = "Rue non trouvée dans les calendriers du TCO, de la CIREST, de la CINOR, de la CASUD et de la CIVIS. Vérifiez l'orthographe, ou essayez le nom du quartier.";
// A street the TCO lists without a calendar: nothing is inferred, its contact page is the link of the arrow.
export const noCalendar = (year: number) => `les calendriers ${year} du TCO ne donnent pas de jour de collecte pour cette voie, et rundata.re ne sait pas si elle est collectée au porte-à-porte. Renseignez-vous auprès du TCO →`;
// The same above the list of such streets on a page.
export const noCalendarList = (year: number) => `Les calendriers ${year} du TCO ne donnent pas de jour de collecte pour ces voies, et rundata.re ne sait pas si elles sont collectées au porte-à-porte. Renseignez-vous auprès du TCO →`;
export const TCO_CONTACT = "https://www.tco.re/contact";
/** A year whose calendars are not out: nothing of the year before is applied to it. */
/** « pour Bras-Panon et La\u00a0Plaine-des-Palmistes »: each commune's name kept on one line (« La » alone at a line's end on a phone). */
const pourList = (pour?: string[]) => (pour?.length ? ` pour ${list(pour.map((c) => c.replace(/ /g, "\u00a0")))}` : "");
/**
 * The intercommunalities seen to have published a year whose calendars are still being read, one page a minute (the
 * CINOR's and the CIVIS's 2027, seen on their sites on 02/01/2027): « pas encore trouvés » would be false. It holds only
 * while nothing of that year is held (enLecture): the sentence goes by itself once the calendars are in JEUX.
 */
const PARUS: Partial<Record<EpciId, number>> = { cinor: 2027, civis: 2027 };
/** Whether `e` published `year` and rundata.re is still reading it. */
export const enLecture = (e: Pick<Epci, "du"> & Partial<Epci>, year: number): boolean => !!e.id && PARUS[e.id] === year && !someIn({ id: e.id }, year);
/** The last words of enLectureDit(), a link to the intercommunality's page on rundata.re's pages: it is named, « son site » could be read as rundata.re's. */
export const siteDe = (e: Pick<Epci, "du">) => `le site ${e.du}`;
const enLectureDit = (nom: string, du: string, year: number) => `${nom[0].toUpperCase()}${nom.slice(1)} a publié ses calendriers ${year}. rundata.re les lit en ce moment\u00a0; en attendant, ils sont sur ${siteDe({ du })}.`;
// « n'a pas encore trouvé », never « pas encore publiés »: rundata.re says what it holds, not what the intercommunality did.
export const notYet = (e: Pick<Epci, "du"> & Partial<Epci>, today: number, pour?: string[]) => (e.nom && enLecture(e, yearOf(today))) ? enLectureDit(e.nom, e.du, yearOf(today)) : `rundata.re n'a pas encore trouvé les calendriers ${yearOf(today)} ${e.du}${pourList(pour)} : il ne peut pas encore donner les jours de collecte.`;
/**
 * Near the year's end, above the days still given: they hold until the 31st of December. notYet() there read as if no
 * day were given, above the days (24/11/2026). The validated words, whole in the tool's answer too.
 */
export const untilYearEnd = (e: Pick<Epci, "du">, today: number, pour?: string[]) => `Jours de collecte valables jusqu'au 31 décembre ${yearOf(today)} : rundata.re n'a pas encore trouvé les calendriers ${yearOf(today) + 1} ${e.du}${pourList(pour)}.`;
/** No day left in the year and the next year's calendars not out: untilYearEnd() without the days it holds for. */
export const nextNotYet = (e: Pick<Epci, "du">, year: number, pour?: string[]) => `rundata.re n'a pas encore trouvé les calendriers ${year} ${e.du}${pourList(pour)}.`;
/**
 * notYet() or untilYearEnd() of several: those that published nothing of `year` in one sentence, each one that published
 * some of its communes in its own, naming those still waiting (`commune` alone on its page). With notYet(), each one
 * being read says so first, in its own sentence.
 */
export function waiting(es: Epci[], today: number, year: number, say: typeof notYet, commune?: string): string[] {
  const lus = say === notYet ? es.filter((e) => enLecture(e, year)) : [];
  const whole = es.filter((e) => !lus.includes(e) && !pourDe(e, year, commune));
  return [...lus.map((e) => say(e, today)), ...(whole.length ? [say(duOf(whole), today)] : []), ...es.filter((e) => pourDe(e, year, commune)).map((e) => say(e, today, pourDe(e, year, commune)))];
}
/** Whether the coming eight weeks, read for the rhythm, reach past the day's year. */
export const nearYearEnd = (today: number) => today + 56 > before(yearOf(today) + 1);
const jj = (d: string) => d.split("-").reverse().join("/");
/** The first words of honesty(), the same every day. */
export const TOUTES = "Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne.";
const BY: Record<EpciId, string> = { tco: "le TCO (data.tco.re)", cirest: "la CIREST (cirest.fr)", cinor: "la CINOR (cinor.re)", casud: "la CASUD (casud.re)", civis: "la CIVIS (civis.re)" };
/** The year of each one's calendars said once when all five say the same, else after each. */
export const honesty = (today: number) => {
  const years = EPCIS.map((e) => yearShown(e, today));
  // A year out for some communes only (the CIREST's 2027 for Saint-André and Salazie): those named, the others said elsewhere.
  const some = EPCIS.map((e, i) => (published(e, today, years[i]) ? undefined : (COMMUNES_OF.get(e.id) ?? []).filter((c) => !pendingIn(e, years[i], c).length)));
  const same = years.every((y) => y === years[0]) && some.every((x) => !x);
  const parts = EPCIS.map((e, i) => `${BY[e.id]}${same ? "" : ` pour ${years[i]}${some[i] ? ` (${list(some[i])})` : ""}`}, ${e.id === "tco" ? "mis à jour" : "lus"} le ${jj(readOn(e, years[i]))}`);
  return `${TOUTES} Calendriers ${same ? `${years[0]} ` : ""}publiés par ${parts.slice(0, -1).join(", par ")}, et par ${parts[parts.length - 1]}. En cas d'alerte cyclonique, la collecte peut être suspendue : suivez les annonces du TCO, de la CIREST, de la CINOR, de la CASUD et de la CIVIS.`;
};

// In the validated order.
const KINDS: [Kind, string][] = [["OM", "ordures ménagères"], ["BIO", "biodéchets (bac marron)"], ["CS", "tri"], ["DV", "déchets verts"], ["EN", "encombrants"]];
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const NTH = ["1er", "2e", "3e", "4e", "5e"];

/** Day numbers from BASE, 1 for its 1 January (a year's file counts from its own, moved once above). */
function dateOf(n: number) {
  return new Date(Date.UTC(BASE, 0, n));
}
const dayOf = (d: Date) => Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(BASE, 0, 1)) / DAY_MS) + 1;
/** Today at La Réunion, as a day number from BASE. */
export const todayOf = (now: Date) => dayOf(new Date(now.getTime() + 4 * 3600_000));
const wd = (n: number) => dateOf(n).getUTCDay();
/** « 4/11 ». */
const dm = (n: number) => `${dateOf(n).getUTCDate()}/${dateOf(n).getUTCMonth() + 1}`;
/** « jeudi 12/11 ». */
const dayFr = (n: number) => `${WEEKDAYS[wd(n)]} ${dm(n)}`;
export const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}` : xs[0] ?? "");

/** The weekdays a collection keeps week after week in the coming eight weeks (a holiday's shift aside). */
function weekly(days: number[], today: number): number[] | undefined {
  const soon = days.filter((n) => n >= today && n < today + 56);
  if (soon.length < 7) return undefined;
  const weeks = (w: number) => new Set(soon.filter((n) => wd(n) === w).map((n) => Math.floor((n - today) / 7))).size;
  const kept = [0, 1, 2, 3, 4, 5, 6].filter((w) => weeks(w) >= 6);
  return kept.length && soon.length <= kept.length * 8 + 1 ? kept.sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)) : undefined;
}

/**
 * The weekday a collection keeps every other week in the coming eight weeks: the days 12 to 16 apart, all but one on
 * that weekday (a holiday moves one by a day or two).
 */
function fortnightly(days: number[], today: number): number | undefined {
  const soon = days.filter((n) => n >= today && n < today + 56);
  if (soon.length < 3 || !soon.slice(1).every((n, i) => Math.abs(n - soon[i] - 14) <= 2)) return undefined;
  const w = wd(soon.find((n, i) => wd(n) === wd(soon[(i + 1) % soon.length])) ?? soon[0]);
  return soon.filter((n) => wd(n) !== w).length <= 1 ? w : undefined;
}

/**
 * What a collection's coming days say: its rhythm when it keeps one, else its next days. Undefined without any.
 * `feries`, the calendar's holidays: a next day off the rhythm's weekday with no holiday in its week (one moves the days
 * after it) is not moved by one, but the last of another rhythm, said apart (« le mardi 24/11, puis le lundi, une
 * semaine sur deux »).
 */
export function rhythm(days: number[] | undefined, today: number, feries?: number[]): string | undefined {
  const next = (days ?? []).filter((n) => n >= today);
  if (!next.length) return undefined;
  const w = weekly(next, today);
  if (w) return list(w.map((x) => `le ${WEEKDAYS[x]}`));
  // Every other week, the same weekday: said with the next one, for the week it falls in.
  const f = fortnightly(next, today);
  const first = next[0] === today ? "aujourd'hui" : undefined;
  if (f !== undefined && feries && wd(next[0]) !== f && !first && !feries.some((h) => h >= next[0] - 6 && h <= next[0] + 2)) {
    return `le ${dayFr(next[0])}, puis le ${WEEKDAYS[f]}, une semaine sur deux`;
  }
  if (f !== undefined) return `le ${WEEKDAYS[f]}, une semaine sur deux (prochain : ${first ?? (wd(next[0]) === f ? dm(next[0]) : dayFr(next[0]))})`;
  // The same weekday of the month, four months on.
  const months = next.filter((n) => n < today + 122);
  const nth = (n: number) => Math.floor((dateOf(n).getUTCDate() - 1) / 7);
  if (months.length >= 3 && months.every((n) => wd(n) === wd(months[0]) && nth(n) === nth(months[0])) && new Set(months.map((n) => dateOf(n).getUTCMonth())).size === months.length) {
    return `le ${NTH[nth(months[0])]} ${WEEKDAYS[wd(months[0])]} du mois (prochain : ${first ?? dm(months[0])})`;
  }
  const shown = next.slice(0, 3);
  // « les lundis 7/12, 21/12 », but « le lundi 7/12 » for one day.
  return shown.length > 1 && shown.every((n) => wd(n) === wd(shown[0]))
    ? `les ${WEEKDAYS[wd(shown[0])]}s ${shown.map(dm).join(", ")}${next.length > 3 ? "…" : ""}`
    : `${list(shown.map((n) => `le ${dayFr(n)}`))}${next.length > 3 ? "…" : ""}`;
}

/**
 * « ordures ménagères le lundi et le jeudi ; tri le mercredi, une semaine sur deux (prochain : 4/11) ; … ». Out of the
 * calendar's year, undefined: nothing of a year is said of another (notYet()).
 */
export function rhythmOf(c: Calendar, today: number): string | undefined {
  if (yearOf(today) !== c.annee) return undefined;
  return rhythmParts(c, today).map((p) => p.texte).join("\u00a0; ");
}

/** Each collection's part of rhythmOf, in the validated order: « tri le lundi, une semaine sur deux (prochain : 16/11) ». */
export function rhythmParts(c: Calendar, today: number): { kind: Kind; texte: string }[] {
  return KINDS.flatMap(([k, name]) => {
    const r = rhythm(c[k], today, c.F ?? []);
    return r ? [{ kind: k, texte: `${name} ${r}` }] : [];
  });
}

const ahead = (days: number[] | undefined, today: number) => (days ?? []).filter((n) => n >= today);

/** Whether two calendars collect on the same days from today to the end of their year, every collection and holiday alike. */
export function sameDays(a: Calendar, b: Calendar, today: number): boolean {
  return ([...KINDS.map(([k]) => k), "F"] as const).every((k) => ahead(a[k], today).join() === ahead(b[k], today).join());
}

/**
 * The first collection from today where a calendar's days part from another's, said with its own day of it: for
 * calendars that their rhythms say alike, but that part later in the year (« déchets verts le jeudi 14/1 »). Undefined
 * when it has no day of that collection left, or when only holidays part them.
 */
export function firstApart(c: Calendar, others: Calendar[], today: number): string | undefined {
  let first: { day: number; kind: Kind; name: string } | undefined;
  for (const [k, name] of KINDS) {
    const mine = new Set(ahead(c[k], today));
    for (const o of others) {
      const theirs = new Set(ahead(o[k], today));
      const apart = [...mine].filter((n) => !theirs.has(n)).concat([...theirs].filter((n) => !mine.has(n)));
      const day = Math.min(...apart);
      if (apart.length && (!first || day < first.day)) first = { day, kind: k, name };
    }
  }
  if (!first) return undefined;
  const { day, kind, name } = first;
  const own = ahead(c[kind], day)[0];
  return own === undefined ? undefined : `${name} le ${dayFr(own)}`;
}

/**
 * The holidays of the next two weeks that fall on a usual day of collection, and the day the calendar makes it up
 * when it does (a day of the same collection within the week, outside its usual weekdays).
 */
export function holidays(c: Calendar, today: number): { jour: number; reportee?: number }[] {
  return (c.F ?? [])
    .filter((h) => h >= today && h < today + 14)
    .flatMap((h) => {
      let hit = false;
      let made: number | undefined;
      for (const [k] of KINDS) {
        const days = c[k] ?? [];
        if (days.includes(h)) continue;
        // Its usual weekdays around the holiday: every week, or every other week when the holiday falls in its week.
        const w = weekly(days, h - 28);
        const f = w ? undefined : fortnightly(days, h - 28);
        const usual = w ?? (f !== undefined && (days.includes(h - 14) || days.includes(h + 14)) ? [f] : []);
        if (!usual.includes(wd(h))) continue;
        hit = true;
        made ??= days.find((n) => n > h && n <= h + 6 && !usual.includes(wd(n)));
      }
      return hit ? [{ jour: h, reportee: made }] : [];
    });
}

/** The validated holiday sentence, or its fallback when the calendar shows no day made up. */
export function holidayLine(x: { jour: number; reportee?: number }, e: Epci = TCO): string {
  return x.reportee
    ? `Jour férié le ${dm(x.jour)} : collecte reportée au ${dayFr(x.reportee)}, selon le calendrier ${e.du}.`
    : `Jour férié : vérifiez le calendrier ${e.du} (PDF) →`;
}

/** A rhythm as a sentence's end: its full stop, none after one cut short by « … » (« …. » before). */
export const stop = (r: string) => (r.endsWith("…") ? r : `${r}.`);

/** « Rue Labourdonnais, Saint-Paul : ordures ménagères le lundi et le jeudi ; … ». */
export function streetLine(s: Street, today: number): string {
  const cal = CALENDARS[s.calendrier];
  const head = `${streetName(s)}, ${s.commune} : `;
  const e = epciOf(s);
  // A street of another year's calendars: nothing of them.
  if (s.annee !== yearOf(today)) return notYet(e, today, pourDe(e, yearOf(today), s.commune));
  if (!cal) return head + noCalendar(s.annee);
  const r = rhythmOf(cal, today);
  if (r === undefined) return notYet(e, today);
  const next = published(e, today, s.annee + 1, s.commune);
  const pour = pourDe(e, s.annee + 1, s.commune);
  // No day left in its year (29-31/12 for some): said, with when the next year's days come, never « : . ». Not « Jours
  // 2027 à partir du 1er janvier »: the 1st is a holiday, and it read as the collection starting again that day.
  if (!r) return `${head}plus de collecte d'ici le 31 décembre ${s.annee}. ${next ? `rundata.re donnera les jours ${s.annee + 1} à partir du 1er janvier.` : nextNotYet(e, s.annee + 1, pour)}`;
  return `${head}${stop(r)}${nearYearEnd(today) && !next ? ` ${untilYearEnd(e, today, pour)}` : ""}`;
}

/**
 * Its name as said. The bracket at the end of a TCO or CIREST name says the commune, the district or the stretch
 * (« (Trois Bassins) », « (de la Rn3 au Rond-Point) »): left out. Those of the CINOR and the CASUD are a part of the
 * name (« Chemin Safer (Grand Coude) », « Impasse Morel (Jean) »): their builders have already put a stretch after
 * « , » (27/11/2026).
 */
export const streetName = (s: Street) => {
  const nom = s.epci === "cinor" || s.epci === "casud" ? tidy(s.nom) : s.nom;
  return !balanced(nom) ? nom.replace(/\s*\(.*$/, "") : s.epci === "tco" || s.epci === "cirest" || badBracket(nom) ? nom.replace(/\s*\([^)]*\)$/, "") : nom;
};

// The kinds of way a name starts with, and the road numbers: written twice by mistake (« Chemin Chemin Guevara »,
// « N2002 N2002 »), where « Rue Ylang Ylang », « Allée Monsieur Lou Lou » are names.
const TWICE = /^(Allée|Avenue|Boulevard|Chemin|Impasse|Lotissement|Résidence|Route|Rue|Ruelle|[A-Z]{1,2}\d+)\s+\1\b/;
// The short forms and acronyms the CINOR writes, each one seen in its lists, written out (27/11/2026).
const WRITTEN: [RegExp, string][] = [
  [/\bShlmr\b/g, "SHLMR"], [/\bSidr\b/g, "SIDR"], [/\bSodiac\b/g, "SODIAC"], [/\bZac\b/g, "ZAC"], [/\(Z\.a\.\)/g, "(ZA)"],
  [/^Lot\.? /, "Lotissement "], [/\bLot\.? (?=\p{Lu})/gu, "lotissement "], [/\bImm /g, "immeuble "], [/\bch\.commins\b/g, "chemin Commins"],
  [/\(Rle /g, "(ruelle "], [/\(R (?=\p{Lu})/gu, "(rue "], [/\(Bande de Roulement /g, "(bande de roulement "],
];
/**
 * A name of the CINOR or the CASUD as it should read: a word written twice, the short forms and acronyms, a space
 * before « , » or between two numbers (« 25b , », « n° 2 -2b »), the number of an impasse put after its name
 * (« Impasse (1) des Pruniers » → « Impasse des Pruniers (1) »), a bracket left open inside another closed
 * (« (avenue Mahatma Gandhi (Marine) » → « (avenue Mahatma Gandhi, Marine) »).
 */
export function tidy(nom: string): string {
  let n = nom.replace(TWICE, "$1");
  for (const [re, w] of WRITTEN) n = n.replace(re, w);
  n = n.replace(/\s+,/g, ",").replace(/(\d\w*) -(?=\d)/g, "$1-");
  n = n.replace(/^(\p{L}+) \((\d+)\) (.+)$/u, "$1 $3 ($2)");
  if (!balanced(n)) n = n.replace(/\(([^()]*) \(([^()]*)\)$/, "($1, $2)");
  return n;
}

const balanced = (nom: string) => (nom.match(/\(/g) ?? []).length === (nom.match(/\)/g) ?? []).length;

// French words start with a vowel, one consonant or one of these pairs; « Rle », « Shlmr » are short forms.
const ONSETS = new Set(["bl", "br", "ch", "cl", "cr", "dr", "fl", "fr", "gl", "gn", "gr", "ph", "pl", "pr", "ps", "sc", "sp", "st", "th", "tr", "vr"]);
const VOWEL = /[aeiouyàâäéèêëîïôöùûü]/i;
/**
 * A bracket at the end of a name the CINOR wrote short or broken (« (P.cailloux) », « (Z.a.) », « (Shlmr) »,
 * « (Rle Turpin) », « N2002 N2002 (avenue Mahatma Gandhi (Marine) »): left out until those names are written again,
 * where « (Grand Coude) », « (secteur B) » stay (27/11/2026).
 */
export function badBracket(nom: string): boolean {
  const m = nom.match(/\(([^()]*)\)$/);
  if (!m) return false;
  if (!balanced(nom)) return true;
  if (m[1].includes(".")) return true;
  // An acronym (« SHLMR », written out by tidy) is not a short form.
  return m[1].split(/[\s'-]+/).some((w) => /^\p{L}{2,}$/u.test(w) && !/^\p{Lu}+$/u.test(w) && (!VOWEL.test(w) || (!VOWEL.test(w[0]) && !VOWEL.test(w[1]) && !ONSETS.has(w.slice(0, 2).toLowerCase()))));
}

// « r. » for « rue », and the other short forms people type.
const SHORT: [RegExp, string][] = [[/\br\b\.?/g, "rue"], [/\bch\b\.?/g, "chemin"], [/\bav\b\.?/g, "avenue"], [/\bbd\b\.?/g, "boulevard"], [/\bimp\b\.?/g, "impasse"], [/\bst\b/g, "saint"], [/\bste\b/g, "sainte"]];
// « œ » as typed on a phone, « oe » (« Chemin Œillets », « Allée Sœurs »): NFD keeps the ligature whole.
const key = (s: string) => SHORT.reduce((t, [re, w]) => t.replace(re, w), normalize(s.replace(/\([^)]*\)/g, " ").replace(/œ/gi, "oe")));

const holds = (k: string, words: string[]) => words.every((w) => k.split(" ").includes(w) || (w.length > 3 && k.includes(w)));

/**
 * The streets whose name holds every word asked, in a commune when one is given: the exact name first, then the
 * streets whose own name (before « , ») holds them. « Rue Hubert Delisle » before « Rue Jules Bertaut, de la rue des
 * Flamboyants à la rue Hubert Delisle », a stretch the CASUD names by the streets at its ends.
 */
export function findStreets(asked: string, commune?: string, today?: number): Street[] {
  const q = key(asked);
  if (q.length < 3) return [];
  const words = q.split(" ").filter(Boolean);
  // With a day, the streets of its year's calendars only; without, every year's (the commune of a street).
  const all = today === undefined ? STREETS : streetsOf(today);
  const pool = commune ? all.filter((s) => s.commune === commune) : all;
  // A name's bracket of the CINOR or the CASUD is a part of it (streetName): its words found too (« Chemin Safer Grand
  // Coude »); the TCO's and the CIREST's still set aside.
  // Found by its name as said (tidy) and as the CINOR wrote it (« Lot Duparc »).
  const said = (s: Street) => (s.epci === "tco" || s.epci === "cirest" ? s.nom : tidy(s.nom).replace(/[()]/g, " "));
  const raw = (s: Street) => (s.epci === "tco" || s.epci === "cirest" ? s.nom : s.nom.replace(/[()]/g, " "));
  const head = (s: Street) => key(said(s).split(", ")[0]);
  const rank = (s: Street) => (key(said(s)) === q || key(raw(s)) === q ? 2 : holds(head(s), words) ? 1 : 0);
  return pool.filter((s) => holds(key(said(s)), words) || holds(key(raw(s)), words)).sort((x, y) => rank(y) - rank(x) || x.nom.length - y.nom.length);
}
