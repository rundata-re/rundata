/**
 * The Région Réunion's « COMMUNIQUÉ INFOROUTE »: the road closures and works its traffic centre (CRGT) announces by
 * e-mail, which the Région sends to rundata.re since 02/12/2026 (agreement of the Région given on 01/12/2026, its
 * convention to come). A script of the team reads each one without any AI (the mailbox, read only), takes from its
 * subject the roads and the communes, from its body the day and time it was issued and its text as written, without
 * the mailing's footer nor any of its tracking links, and the last day its text writes (its end), then sends it here
 * by POST /trafic/inforoute with the team's token. Published at once, without moderation: a road closed tonight
 * cannot wait for a reading. An AI reads it again only afterwards, compares it with the e-mail, and warns the team
 * when something differs: it never writes here.
 *
 * Shown on /trafic, by the tool actualites (subject the roads) and in resume_du_jour of each commune it names, until
 * its end: « D'après le communiqué Inforoute de la Région Réunion du 04/12 à 11:15 », with a link to infotrafic.re,
 * never to the mailing.
 *
 * The Région's daily « Bulletin inforoute » too, since 05/12/2026: each of its entries (« RN2 - St Benoît - Travaux
 * d'aménagement urbain ») sent as one, its key « bulletin|<n° of its section>|<its heading> » without the day, so that
 * the next day's bulletin that says it again updates the same row (a later issue replaces an earlier one), and the
 * key tells the credit (« D'après le bulletin Inforoute… ») and its group on /trafic, with no column more. An entry that
 * says what a communiqué in force says ends it (`remplace`, its key): the most recent of the two is shown. So does a
 * communiqué that says one is over (« RD27 Saint Pierre - Fin accident » after « … - Accident », 05/12/2026), also when
 * it was written before without `remplace`: it is sent again with it.
 *
 * Kept in the feedback database (AVIS), table `inforoute` (scripts/inforoute.sql), read at most every
 * FRESH_SECONDS per data center; without the database (Node, the tests), none.
 */
import type { Cache } from "./cache.js";
import { portesAvis } from "./contexte.js";
import { INSEE } from "./places/insee.js";
import { normalize } from "./places/resolve.js";
import type { SourceInfo } from "./types.js";

export const INFOTRAFIC = "https://www.infotrafic.re/";

export const SOURCE = {
  id: "region_inforoute",
  nom: "Communiqués et bulletin Inforoute de la Région Réunion (routes fermées, travaux, déviations)",
  organisme: "Région Réunion, Centre régional de gestion du trafic (CRGT)",
  licence: "Repris avec l'accord de la Région Réunion du 01/12/2026 : le texte de chaque communiqué ou bulletin tel quel, son jour et son heure",
  attribution: "Région Réunion, communiqués et bulletin Inforoute",
  url: INFOTRAFIC,
} satisfies SourceInfo;

/** One communiqué, as written by the route and read back. Times are La Réunion's, « 2026-12-04T11:15 ». */
export interface Communique {
  /** The script's key for it (the day and time it was issued and its subject): sent twice, written once. */
  cle: string;
  /** When the Région issued it, as its first line writes. */
  emis: string;
  /** Its heading, as written (« RN2 Saint André - Travaux »). */
  titre: string;
  /** The roads its subject or heading names (« RN2 », « RD4 », « RN1A »). */
  routes: string[];
  /** The communes it names, as the island's list writes them; none when it names none. */
  communes: string[];
  /** Its text as written, its paragraphs separated by line breaks; never a link (http, https). */
  texte: string;
  /** Shown until then: the end of the last day its text writes, or three days after it was issued. */
  fin: string;
}

const COMMUNES = Object.keys(INSEE);
/** How long the list read from the database is kept per data center: a closure shows within it. */
export const FRESH_SECONDS = 5 * 60;
/** At most this many communiqués written in a day, all together (the Région sends a few a day). */
export const PAR_JOUR = 40;
/** At most this many shown at once: the communiqués and the daily bulletin's entries (18 on 04/12/2026). */
export const MAX = 40;
/** An end further than this after it was issued is refused: the script's dates are wrong, not the Région's. */
const FIN_MAX_JOURS = 120;
const KEY = "inforoute:en-vigueur";
const QUAND = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const ROUTE = /^(?:R[NDF]\d{1,4}[A-Z]?|M\d{1,4})$/;

const local = (now: Date) => new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 16);

/** What the route accepts, or the names of the fields that do not hold. Never a link in a text shown as the Région's. */
export function lire(o: unknown, now = new Date()): { communique: Communique; remplace?: string } | { erreurs: string[] } {
  if (!o || typeof o !== "object" || Array.isArray(o)) return { erreurs: ["corps"] };
  const x = o as Record<string, unknown>;
  const str = (k: string, max: number) => (typeof x[k] === "string" && x[k].trim().length > 0 && x[k].length <= max ? (x[k] as string) : undefined);
  const list = (k: string) => (Array.isArray(x[k]) && x[k].every((s) => typeof s === "string") ? (x[k] as string[]) : undefined);
  const erreurs: string[] = [];
  const cle = str("cle", 160);
  const emis = str("emis", 16);
  const fin = str("fin", 16);
  const titre = str("titre", 200)?.replace(/\s+/g, " ").trim();
  const texte = str("texte", 4000)?.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  const routes = list("routes");
  const communes = list("communes");
  if (!cle) erreurs.push("cle");
  if (!emis || !QUAND.test(emis) || emis > local(now)) erreurs.push("emis");
  if (!fin || !QUAND.test(fin) || (emis && (fin < emis || Date.parse(`${fin}Z`) - Date.parse(`${emis}Z`) > FIN_MAX_JOURS * 86_400_000))) erreurs.push("fin");
  if (!titre) erreurs.push("titre");
  // A site named in words (« sur infotrafic.re ») stays text; a link, which a mailing may make a tracking one, never.
  if (!texte || /https?:\/\//i.test(texte)) erreurs.push("texte");
  if (!routes || routes.length > 12 || !routes.every((r) => ROUTE.test(r))) erreurs.push("routes");
  if (!communes || communes.length > COMMUNES.length || !communes.every((c) => COMMUNES.includes(c))) erreurs.push("communes");
  // The key of a communiqué in force this one says again (an entry of the bulletin, or the reverse): ended once it is written.
  const remplace = x.remplace === undefined ? undefined : str("remplace", 160);
  if (x.remplace !== undefined && (!remplace || remplace === cle)) erreurs.push("remplace");
  if (erreurs.length) return { erreurs };
  return { communique: { cle: cle!, emis: emis!, titre: titre!, routes: [...new Set(routes)], communes: [...new Set(communes)], texte: texte!, fin: fin! }, ...(remplace && { remplace }) };
}

const INSERT = `INSERT INTO inforoute (t, cle, emis, titre, routes, communes, texte, fin)
SELECT ?, ?, ?, ?, ?, ?, ?, ?
WHERE (SELECT COUNT(*) FROM inforoute WHERE t > ?) < ?
ON CONFLICT (cle) DO UPDATE SET t = excluded.t, emis = excluded.emis, titre = excluded.titre, routes = excluded.routes,
  communes = excluded.communes, texte = excluded.texte, fin = excluded.fin
WHERE excluded.emis > inforoute.emis
  OR (excluded.emis = inforoute.emis AND inforoute.fin >= ?
    AND (excluded.fin <> inforoute.fin OR excluded.texte <> inforoute.texte OR excluded.titre <> inforoute.titre
      OR excluded.routes <> inforoute.routes OR excluded.communes <> inforoute.communes))`;

/** Ends the row `cle` at `c`'s issue, when that row was issued before `c` and not ended yet; never an issue as late or later. */
const FERMER = "UPDATE inforoute SET fin = ? WHERE cle = ? AND emis < ? AND fin > ?";

/**
 * Writes it, or updates the row of the same key from an earlier issue; ends the one it `remplace`, at the time `c` was
 * issued, also when `c` itself was already written (sent again with `remplace`). « ok », « deja » when the same key was
 * written from this issue or a later one, « limite », or « indisponible » without the database.
 *
 * « corrige »: the same key and the same issue, sent again with another end or text, while its row is still shown
 * (10/12/2026: « la nuit jeudi 10 décembre » read without its night, the closure gone at midnight instead of 05:00, and
 * only a write by hand in the database to put it right). The team's script sends it again only when asked
 * (`inforoute.py --corriger <uid>`), its end read again from the e-mail, never from the AI that reads it after; a row
 * already over, or ended by another (`remplace`), is never shown again by it.
 */
export async function enregistrer(c: Communique, now = new Date(), remplace?: string): Promise<"ok" | "corrige" | "deja" | "limite" | "indisponible"> {
  const { run, all } = portesAvis();
  if (!run || !all) return "indisponible";
  const t = Math.floor(now.getTime() / 1000);
  try {
    const avant = (await all<{ emis: string }>("SELECT emis FROM inforoute WHERE cle = ?", c.cle))[0];
    const changed = await run(INSERT, t, c.cle, c.emis, c.titre, JSON.stringify(c.routes), JSON.stringify(c.communes), c.texte, c.fin, t - 86400, PAR_JOUR, local(now));
    // Ended at `c`'s issue: no longer in force (`lus`), kept until the table forgets it.
    const fermer = async () => {
      if (remplace) await run(FERMER, c.emis, remplace, c.emis, c.emis);
    };
    if (changed > 0) {
      await fermer();
      return avant?.emis === c.emis ? "corrige" : "ok";
    }
    if (!(await all<{ n: number }>("SELECT COUNT(*) AS n FROM inforoute WHERE cle = ?", c.cle))[0]?.n) return "limite";
    await fermer();
    return "deja";
  } catch (err) {
    console.error("inforoute : écriture impossible", err instanceof Error ? err.message : String(err));
    return "indisponible";
  }
}

interface Ligne { cle: string; emis: string; titre: string; routes: string; communes: string; texte: string; fin: string }

const parse = (s: string): string[] => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Those not ended at `now`, newest first, as the database has them; none without it. */
export async function lus(now: Date): Promise<Communique[]> {
  const { all } = portesAvis();
  if (!all) return [];
  const rows = await all<Ligne>("SELECT cle, emis, titre, routes, communes, texte, fin FROM inforoute WHERE fin >= ? ORDER BY emis DESC, id DESC LIMIT ?", local(now), 2 * MAX);
  // An entry of the bulletin moved to another section (« travaux à venir » to « chantiers en cours ») has a key of its
  // own: the newest only, by its heading.
  const vus = new Set<string>();
  return rows
    .filter((r) => genre(r) === "communique" || (!vus.has(r.titre) && vus.add(r.titre)))
    .slice(0, MAX)
    .map((r) => ({ ...r, routes: parse(r.routes), communes: parse(r.communes) }));
}

/** Those in force at `now`, from the copy of the last FRESH_SECONDS; none when the database does not answer. */
export async function enVigueur(cache: Cache, now = new Date()): Promise<Communique[]> {
  if (!portesAvis().all) return [];
  try {
    const got = await cache.get(KEY, FRESH_SECONDS, () => lus(now));
    return enCours(got.value, now);
  } catch (err) {
    console.error("inforoute : lecture impossible", err instanceof Error ? err.message : String(err));
    return [];
  }
}

/**
 * Not ended at `now`: a copy read minutes ago may hold one that ended since. Nor one a later communiqué says is over
 * (`finiPar`), also when that one was sent without `remplace`, nor one a newer communiqué of the same road and place
 * replaces (`remplacePar`).
 */
export const enCours = (list: Communique[], now: Date) => list.filter((c) => c.fin >= local(now) && !list.some((f) => finiPar(c, f) || remplacePar(c, f)));

/** The Région's abbreviations in a heading, written in full: « Rte de Cilaos » is « Route de Cilaos ». */
const ABREGES: [RegExp, string][] = [[/\brte\b/g, "route"], [/\bst\b/g, "saint"], [/\bste\b/g, "sainte"], [/\bbd\b/g, "boulevard"]];
/**
 * The road and place a communiqué's heading names, before what happened: « rn5 route de cilaos » for « RN5 Route de Cilaos -
 * Réouverture »; none for a heading without one (« RECTIFICATIF ») or that names only roads (« RN5 - Réouverture »), too wide.
 */
const sujet = (titre: string): string | undefined => {
  const parts = titre.split(/\s[-–—]\s/);
  if (parts.length < 2) return undefined;
  const s = ABREGES.reduce((x, [re, mot]) => x.replace(re, mot), normalize(parts.slice(0, -1).join(" ")));
  return s.split(" ").some((w) => !/^(?:r?[ndf]|m)\d+[a-z]?$/.test(w)) ? s : undefined;
};

/**
 * `f` replaces `c`: two communiqués of the same road and place (`sujet`), `f` issued later; whatever each says, the newer is
 * the state of that road. On 27/12/2026, « RN5 Route de Cilaos - Fermeture par mesure de sécurité » (25/12 at 17:35, « jusqu'à
 * nouvel ordre ») came before its « Réouverture » (26/12 at 07:30) on /trafic and in the tools, as it was shown until an earlier day.
 */
export function remplacePar(c: Communique, f: Communique): boolean {
  if (genre(c) !== "communique" || genre(f) !== "communique" || f.emis <= c.emis || !f.routes.some((r) => c.routes.includes(r))) return false;
  const s = sujet(c.titre);
  return s !== undefined && s === sujet(f.titre);
}

/**
 * The places where a closure is that a communiqué names, as the Région writes them: « l’échangeur de Franche Terre »,
 * « le giratoire de la Caserne Lambert », « les échangeurs La Balance … »; normalized, without its article (« balance »). A road, a
 * street or a « secteur » is not one: too wide to say two communiqués speak of the same closure.
 */
const LIEU = /(?<!\p{L})(?:[ÉéEe]changeur|[Gg]iratoire|[Rr]ond-point|[Cc]arrefour|[Pp]ont|[Tt]unnel|[Rr]adier|[Vv]iaduc)s?\s+(?:(?:de la|de l['’]|du|des|de|d['’])\s*)?(\p{Lu}[\p{L}'’-]*(?:\s+(?:(?:de la|de l['’]|du|des|de|d['’]|la|le|les)\s*)?\p{Lu}[\p{L}'’-]*)*)/gu;
export const lieux = (texte: string): string[] => [...new Set([...texte.matchAll(LIEU)].map((m) => normalize(m[1]).replace(/^(?:la|le|les|l) /, "")))];

/** Words of a heading that say the end, not what ended: « Accident terminé », « Fin de travaux », « RECTIFICATIF ». */
const PAS_L_EVENEMENT = new Set(["fin", "de", "des", "du", "d", "l", "la", "le", "les", "termine", "terminee", "termines", "terminees", "rectificatif"]);
/** What a communiqué that says a closure is over says ended, from its heading: « accident », « travaux »; none without it. */
const evenement = (titre: string) => {
  const apres = titre.split(/\s[-–—]\s/).pop() ?? "";
  return normalize(apres).split(" ").find((w) => w && !PAS_L_EVENEMENT.has(w));
};
const heure = (quand: string) => Date.parse(`${quand}Z`);

/**
 * `f` says that the closure `c` announced is over: a communiqué that says the end (`ditLaFin`), issued after `c` and
 * within 24 hours, on one of its roads, at one of the places it names (`lieux`), of what `c` says happened (its
 * heading's « Accident »). On 23/12/2026 « RN2 Sainte Suzanne – Accident terminé » (13:55) did not end « RN2 Sainte
 * Marie – Accident » (12:30) nor its « RECTIFICATIF » (12:35), sent without `remplace` as their headings differ: the
 * slip road of Franche Terre read « fermée » on /trafic and in the tools until 26/12.
 */
export function finiPar(c: Communique, f: Communique): boolean {
  if (genre(c) !== "communique" || genre(f) !== "communique" || f.emis <= c.emis || heure(f.emis) - heure(c.emis) > 24 * 3600_000) return false;
  if (ditLaFin(c) || !ditLaFin(f) || !f.routes.some((r) => c.routes.includes(r))) return false;
  const quoi = evenement(f.titre);
  if (!quoi || !` ${normalize(`${c.titre} ${c.texte}`)} `.includes(` ${quoi} `)) return false;
  const ici = lieux(f.texte);
  return lieux(c.texte).some((l) => ici.includes(l));
}

/** Those that name the commune. */
export const deLaCommune = (list: Communique[], commune: string) => list.filter((c) => c.communes.includes(commune));

/** Those that name the road (« RN2 », « rn 2 », « N2 »), never another of the same first digits (RN2 is not RN21). */
export function deLaRoute(list: Communique[], route: string): Communique[] {
  const m = normalize(route).replace(/\s+/g, "").match(/^(r?[ndf]|m)(\d+[a-z]?)$/);
  if (!m) return [];
  const want = `${m[1].length === 1 && m[1] !== "m" ? `r${m[1]}` : m[1]}${m[2]}`.toUpperCase();
  return list.filter((c) => c.routes.includes(want));
}

/** Its kind, from its key: an entry of the daily bulletin, or a communiqué. */
export const genre = (c: Pick<Communique, "cle">): "bulletin" | "communique" => (c.cle.startsWith("bulletin|") ? "bulletin" : "communique");

/** The bulletin's sections, in its order: an entry's is the number in its key. */
export const SECTIONS = ["Chantiers en cours", "Travaux à venir", "Restrictions permanentes", "Événements hors chantiers"] as const;

/** The group of `ordre` after the bulletin's sections: the communiqués that say a closure is over, last and apart. */
export const TERMINES = SECTIONS.length;

/** An entry's section (0 to 3); undefined for a communiqué, or a key without one. */
export function section(c: Pick<Communique, "cle">): number | undefined {
  const m = /^bulletin\|(\d)\|/.exec(c.cle);
  return m && Number(m[1]) < SECTIONS.length ? Number(m[1]) : undefined;
}

/**
 * A communiqué that says a closure is over: « RD27 Saint Pierre - Fin accident », « … - Fin de travaux », or a title without
 * « Fin » whose text says it (« RD6 Route de Plateau Caillou - Accident » of 08/12/2026 at 07:20: « l'accident … est terminé,
 * la circulation est rétablie »). Never a text in the future (« seront terminés le 10 décembre », « sera rouverte »).
 */
const PLUTOT = "(?:(?:totalement|entierement|completement|desormais|enfin|bien|de nouveau|a nouveau) )?";
/** « est terminé », « la circulation est (totalement) rétablie » (RN6 Boulevard U2, 08/12/2026 at 18:30), « la route est rouverte ». */
const FIN_DANS_LE_TEXTE = new RegExp(
  // « est » required for a road: « fermée de 9 h à 16 h, route rouverte à 16 h » announces the end, it does not say it.
  `\\b(?:est|sont) ${PLUTOT}termine(?:e|s|es)?\\b|\\bcirculation (?:est )?${PLUTOT}retablie\\b` +
    `|\\b(?:routes?|voies?|bretelles?|chaussees?) (?:est|sont) (?:${PLUTOT}(?:rouverte|reouverte)|(?:de nouveau|a nouveau) ouverte)s?\\b`,
);
export const ditLaFin = (c: Pick<Communique, "cle" | "titre" | "texte">) =>
  genre(c) === "communique" && (/\bfin\b/.test(normalize(c.titre)) || FIN_DANS_LE_TEXTE.test(normalize(c.texte)));

/**
 * The order of /trafic and of the tools: first, open, the communiqués, the works in progress and what ends by the
 * day 48 hours from now; then the bulletin's other sections, in its order (works to come, permanent restrictions, events), each
 * newest first; last, the communiqués that say a closure is over (`TERMINES`). `groupe` is that of each: undefined for the
 * first ones. Within the first ones: the communiqués of a closure issued in the last 24 hours, newest first; then the
 * others, the one that ends first first. On 27/12/2026, with four communiqués, two « terminé » read open under « En cours
 * ou dans les 48 heures », which the count beside it did not take. In arrival order, the weekend's events of the bulletin of 04/12/2026 (Marché de nuit, Rallye,
 * Diagonale de Am) were folded under works lasting until 11/12, and a « Fin accident » held an open place three days.
 */
export function ordre(list: Communique[], now: Date): { c: Communique; groupe?: number }[] {
  // The day 48 hours from now, whole: an event on Sunday is first from Friday afternoon on.
  const bientot = local(new Date(now.getTime() + 48 * 3600_000)).slice(0, 10);
  const groupe = (c: Communique) => (ditLaFin(c) ? TERMINES : genre(c) === "communique" || c.fin.slice(0, 10) <= bientot ? undefined : section(c) === 0 ? undefined : (section(c) ?? 3));
  const rang = (g: number | undefined) => (g === undefined ? -1 : g);
  const hier = local(new Date(now.getTime() - 24 * 3600_000));
  const place = (c: Communique) => (genre(c) === "communique" && c.emis >= hier ? 0 : 1);
  const premiers = (a: Communique, b: Communique) => place(a) - place(b) || (place(a) === 1 ? a.fin.localeCompare(b.fin) : 0);
  return list
    .map((c, i) => ({ c, groupe: groupe(c), i }))
    .sort((a, b) => rang(a.groupe) - rang(b.groupe) || (a.groupe === undefined ? premiers(a.c, b.c) : 0) || a.i - b.i)
    .map(({ c, groupe }) => ({ c, ...(groupe !== undefined && { groupe }) }));
}

/**
 * The first ones of `ordre` (in progress or within 48 hours) but those that say a closure is over: the count /trafic
 * gives first, and the tools with it. Never called « routes fermées »: a speed change or works by alternate lanes is one,
 * and a closure the Région ended in another communiqué may still read here until its day, when `finiPar` cannot tell.
 */
export const enCoursOuProches = (list: Communique[], now: Date) =>
  ordre(list, now).filter((x) => x.groupe === undefined && !ditLaFin(x.c)).map((x) => x.c);

/** « 04/12 à 11:15 »: the site's way of writing an hour, not the Région's (« 11h15 »), which stays in its text only. */
export function emisLe(c: Pick<Communique, "emis">): string {
  const [d, t] = c.emis.split("T");
  return `${d.slice(8, 10)}/${d.slice(5, 7)} à ${t}`;
}

/** The credit every reuse carries. */
export const credit = (c: Pick<Communique, "emis" | "cle">) => `D'après le ${genre(c) === "bulletin" ? "bulletin" : "communiqué"} Inforoute de la Région Réunion du ${emisLe(c)}`;

/** « jusqu'au 10/12 », the day it is shown until. */
export const jusquAu = (c: Pick<Communique, "fin">) => `${c.fin.slice(8, 10)}/${c.fin.slice(5, 7)}`;

/** At most this many in a tool's answer, in the page's order (`ordre`): the others on /trafic, said. */
export const OUTIL_MAX = 10;

/** The most recent of a list (`ordre` puts the works in progress before a newer event). */
export const plusRecent = (list: Communique[]) => list.reduce((a, b) => (b.emis > a.emis ? b : a));

/** The tools' share of `list`, as /trafic orders it: the first OUTIL_MAX, and how many more the page shows. */
export function pourOutils(list: Communique[], now: Date): { communiques_region?: ReturnType<typeof pourOutil>[]; communiques_region_en_cours?: number; communiques_region_suite?: string } {
  if (!list.length) return {};
  const ordonnes = ordre(list, now).map((x) => x.c);
  const reste = ordonnes.length - OUTIL_MAX;
  // The count /trafic shows in its band: in progress or within 48 hours, the ended ones apart.
  const enCours = enCoursOuProches(list, now).length;
  return {
    communiques_region: ordonnes.slice(0, OUTIL_MAX).map(pourOutil),
    ...(enCours > 0 && { communiques_region_en_cours: enCours }),
    ...(reste > 0 && { communiques_region_suite: `${reste} autre${reste > 1 ? "s" : ""} sur https://rundata.re/trafic` }),
  };
}

/** As the tools give it. */
export function pourOutil(c: Communique) {
  const s = section(c);
  return {
    titre: c.titre,
    ...(s !== undefined && { section: SECTIONS[s] }),
    routes: c.routes,
    // Every commune: an entry « Toute l'île » or « plusieurs communes », written so by the script for the filter by commune.
    ...(c.communes.length === COMMUNES.length ? { zone: "toute l'île" } : { communes: c.communes.length ? c.communes : undefined }),
    texte: c.texte,
    emis: c.emis,
    // A communiqué that says the closure is over: said, not left to read as a road closed.
    ...(ditLaFin(c) && { termine: true }),
    affiche_jusqu_au: jusquAu(c),
    credit: credit(c),
    lien: INFOTRAFIC,
  };
}
