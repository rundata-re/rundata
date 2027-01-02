/**
 * The notices of the water distributors: cuts for works, tank cleaning, breakdowns, and « ne pas boire l'eau » when the
 * water is no longer safe. Not in the sanitary control data (src/providers/eaupotable.ts), which comes months later.
 *
 * - Dionéo (Saint-Denis), runéo (the south and west) and Eaux de La Possession share a platform with an RSS feed of
 *   « flash infos », each notice in the same words: the commune, the hours of the cut, the streets.
 * - The CIREST publishes the notices of the six communes of the east as WordPress posts, one category per commune. Each
 *   notice is put under the distributor it names (« CISE Réunion informe… », « runéo informe… »), else under the CIREST
 *   alone: the ARS names O2LEST for four of these communes, runéo and CISE Réunion for the others
 *   (src/eau/distributeurs.json), while their notices are signed CISE Réunion, so none is deduced.
 * - La Créole (Saint-Paul, Les Trois-Bassins) shows its notices on one HTML page, dated to the day, with no feed.
 * - The mairie of Sainte-Marie posts CISE Réunion's notices among its news: in text, or as an image or a PDF, of which
 *   only the link is kept.
 * - The commune of Saint-Leu posts Derichebourg Aqua OI's notices among its news: a short extract is kept, with the
 *   facts (hours, streets) and the link; a post that is only an image gives its link.
 * - Since 20/11/2026 (rule 3 bis, a commune's public information): Saint-Philippe (Sudéau's notices), Cilaos (its water,
 *   RECIL's or the CIVIS's), Les Trois-Bassins (La Créole's) and Petite-Île (the SPL Sources et Eaux's), each on the
 *   commune's own site, under UA_RUNDATA.
 * Other distributors (CISE in Les Avirons, the mairie of L'Étang-Salé) are not read here: some get a link only
 * (src/eau/distributeurs.ts).
 */
import { type Cache, type Cached, illisible } from "../cache.js";
import { getJson, getText, httpUrl, sharedSite, UA_RUNDATA } from "../http.js";
import { INSEE } from "../places/insee.js";
import { normalize, resolvePlace } from "../places/resolve.js";
import { localTime } from "../geo.js";
import { type SourceInfo, UpstreamError, why } from "../types.js";
import { AVIS_SAINT_JOSEPH, planifiees } from "./agendas-planifies.js";
import { outOfBudget, unlessSpent } from "../budget.js";
import { unstyled } from "../typographie.js";
import { casse } from "../tools/casse.js";

export const SOURCE: SourceInfo = {
  id: "avis_eau",
  // Each distributor and commune is named in its terms (licence) and its credit (attribution): not a third time here.
  nom: "Avis des distributeurs d'eau et des communes : coupures, travaux, eau non potable",
  organisme: "Distributeurs d'eau et intercommunalités de La Réunion",
  // Each one's terms, re-read on 26/10/2026. Dionéo, runéo and Eaux de La Possession forbid any reproduction not
  // expressly allowed: kept while they answer the request for their agreement (the user's choice of 26/10).
  licence:
    "Dionéo, runéo, Eaux de La Possession\u00a0: en attente d'accord. " +
    "CIREST\u00a0: réutilisation libre en citant la source. Commune de Saint-Leu\u00a0: à fin d'information. La Créole, ville de Sainte-Marie\u00a0: aucune condition écrite. " +
    "Saint-Philippe, Le Tampon, Saint-Joseph, Les Avirons, Petite-Île, Cilaos, Trois-Bassins\u00a0: information publique des communes, reprise avec sa source et son lien",
  attribution: "Dionéo, runéo, Eaux de La Possession, La Créole, CIREST, ville de Sainte-Marie / CISE Réunion, commune de Saint-Leu / Derichebourg Aqua OI, commune de Saint-Philippe / Sudéau, ville du Tampon / Sudéau, ville de Saint-Joseph / Sudéau, commune des Avirons / CISE Réunion, ville de Petite-Île / SPL Sources et Eaux, ville de Cilaos, Commune de Trois-Bassins \u2013 trois-bassins.re / La Créole",
  url: "https://www.cirest.fr/categorie/communique/communique-eau/",
};

const FEEDS = [
  { nom: "Dionéo", url: "https://dioneo.re/rss/flash-infos", communes: ["Saint-Denis"] },
  { nom: "runéo", url: "https://www.runeo.re/rss/flash-infos", communes: [] as string[] },
  { nom: "Eaux de La Possession", url: "https://www.eauxdelapossession.re/rss/flash-infos", communes: ["La Possession"] },
];
const CIREST = "https://www.cirest.fr/wp-json/wp/v2/posts?categories=42,43,44,45,46,47&per_page=20&_fields=date,title,link,categories,content";
const CIREST_COMMUNES: Record<number, string> = {
  42: "Bras-Panon", 43: "Saint-André", 44: "La Plaine-des-Palmistes", 45: "Saint-Benoît", 46: "Sainte-Rose", 47: "Salazie",
};
export const CREOLE = { url: "https://lacreole.re/flash-infos", communes: ["Saint-Paul", "Les Trois-Bassins"] };
const SAINTE_MARIE = "https://www.ville-saintemarie.re/wp-json/wp/v2/posts?search=CISE&per_page=20&_fields=date,title,link,content";
// The commune's legal notice (saintleu.re/mentions-legales) allows reuse « à des fins d'information, non commerciales »:
// rundata.re is free, informative, without advertising, so a short extract is quoted with its source and link. To be
// reviewed if the site changes in nature.
const SAINT_LEU = "https://www.saintleu.re/wp-json/wp/v2/posts?search=eau&per_page=20&_fields=date,title,link,content";
const EXTRACT_MAX = 250;
const FRESH_SECONDS = 15 * 60;
const TEXT_MAX = 320;

export interface Avis {
  distributeur: string;
  titre: string;
  communes: string[];
  /** ISO, when the notice was published. */
  publie: string;
  /** The source gives the day only (La Créole): `publie` is its midnight, and no time is told. */
  jour?: boolean;
  /** Said with the notice when its commune is not certain: « Commune non précisée par La Créole … ». */
  precision?: string;
  /** A notice posted as an image or a PDF, or whose own page is not read yet (« page »): only its link is given. */
  forme?: "image" | "PDF" | "page";
  /** The text is cut short (`cut`, or Saint-Leu's `extract`): what follows, the streets often, is only in the notice. */
  extrait_coupe?: boolean;
  /** Local times « 2026-10-26T21:00 », when the notice gives them. */
  debut?: string;
  fin?: string;
  /** The streets of the notice, only when its list was read whole (`sectorList`), else empty. */
  secteurs: string[];
  /** Whether `secteurs` is the notice's whole list; false also when no list was found. */
  secteurs_complets: boolean;
  /**
   * The one place a notice without a list names in its sentence (« sur la rue des Salins », « sur le secteur de
   * Bernica »): said beside its title, never as a whole list (La Créole, 25/11/2026: two notices with the same title).
   */
  lieu?: string;
  /** The water should not be drunk (« ne pas boire », « eau embouteillée ou bouillie »). */
  ne_pas_boire: boolean;
  /** The notice's own advice for the hours after the water comes back, word for word (`sansPrecaution`). */
  precaution?: string;
  texte: string;
  /** Absent when the feed gives no http(s) link. */
  lien?: string;
}

// The letters of French by their names too: Les Avirons's site writes « T&eacute;velave » (24/11/2026).
const LETTRES: Record<string, string> = Object.fromEntries(
  ["àagrave", "âacirc", "çccedil", "éeacute", "èegrave", "êecirc", "ëeuml", "îicirc", "ïiuml", "ôocirc", "ùugrave", "ûucirc", "üuuml"]
    .flatMap(([c, ...n]) => [[n.join(""), c], [n.join("").replace(/^./, (x) => x.toUpperCase()), c.toUpperCase()]]),
);
const ENTITIES: Record<string, string> = { amp: "&", quot: '"', "#039": "'", "#39": "'", nbsp: " ", lt: "<", gt: ">", rsquo: "’", lsquo: "‘", hellip: "…", ndash: "–", mdash: "—", laquo: "«", raquo: "»", oelig: "œ", OElig: "Œ", ...LETTRES };
const entity = (keep: Record<string, string>) => (s: string) =>
  s.replace(/&(#?\w+);/g, (m, e: string) => keep[e] ?? (/^#\d+$/.test(e) && e !== "#60" && e !== "#62" ? String.fromCodePoint(Number(e.slice(1))) : m));
/** The XML layer of a feed: its HTML comes out with its tags. */
const decode = entity(ENTITIES);
/** Once the tags are out: the entities of the text, but never a « < » or « > » that would make a tag again. */
const { lt: _lt, gt: _gt, ...TEXT_ENTITIES } = ENTITIES;
export const decodeText = entity(TEXT_ENTITIES);

/** The text of some HTML, the tags dropped character by character (a pattern would leave « <scr<script>ipt> » halves). */
export function textOf(html: string): string {
  let out = "";
  let tag: string | undefined;
  for (const ch of html) {
    if (ch === "<") tag = "";
    else if (ch === ">" && tag !== undefined) {
      if (/^\/?(br|p|div|li)\b/i.test(tag)) out += "\n";
      tag = undefined;
    } else if (tag !== undefined) tag += ch;
    else if (ch !== ">") out += ch;
  }
  return out;
}

// Without the tags, nor the emoji the posts start their lines with (« ⚠️ CONSIGNES »), which most fonts lack; the bold
// letters of Unicode as plain ones (typographie.ts `unstyled`).
export const strip = (html: string) => unstyled(decodeText(textOf(decode(html)))).replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u25AA\u25AB]\s?/gu, "");

const NAMES = Object.keys(INSEE).sort((a, b) => b.length - a.length);
/**
 * A commune's name as a text writes it: whole, or without its article when what is left is two words or more (« la
 * commune de Trois-Bassins », La Créole, 04/11/2026); never « Port », « Possession » nor « Tampon » alone, which are
 * words of their own (« bassin tampon »).
 */
const FORMS = NAMES.map((n) => {
  const whole = normalize(n);
  const bare = whole.replace(/^(?:les|le|la|l) /, "");
  return { n, forms: bare !== whole && bare.includes(" ") ? [whole, bare] : [whole] };
});
/** The communes a text names: « SAINT DENIS », « La Plaine-des-Palmistes », « commune de Trois-Bassins ». */
export function communesIn(text: string): string[] {
  const t = ` ${normalize(text)} `;
  return FORMS.filter(({ forms }) => forms.some((f) => t.includes(` ${f} `))).map(({ n }) => n);
}

const local = (d: string, hm: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}T${hm}`;
const DRINK = /ne pas boire|ne pas consommer l.eau|impropre (?:à|a) la consommation|eau embouteill|bouillie|faire bouillir|restrictions? d.usage/i;
/**
 * The notice that lifts a « ne pas boire » (« les résultats sont conformes », « de nouveau potable »), not the one that
 * awaits it: « jusqu'à l'annonce d'un retour à la normale » (Dionéo and runéo, 03 and 04/11/2026), « jusqu'à nouvelle
 * information de retour à la conformité » (CISE Réunion), « le retour à la normale est prévu en fin de journée », nor « ne pas
 * consommer l'eau avant le retour à la normale », « avant que l'eau soit de nouveau potable ».
 */
export const BACK = /(?<!(?:annonce|attente|information|confirmation) d(?:['’]un|u|e) |jusqu['’](?:au|à un|a un) |(?:avant|attendant|d['’]ici) (?:le |un |tout )?)retour (?:à|a) la (?:normale|conformit)(?!\p{L}* (?:est |sera )?(?:prévu|attendu|annoncé))|lev[ée]e de la restriction|(?<!(?:avant|tant|jusqu['’]à ce) qu[^.]{0,60})(?:de nouveau (?:potable|garantie|consommable)|à nouveau (?:potable|consommable))|(?:sont|est) conformes?\b|redevenue? potable/iu;
/**
 * A notice that lifts the advice for some sectors and keeps it for others: « retour à la normale … sur le secteur alimenté
 * par le forage Bras Piton. Pour les secteurs de premier village et deuxième village, les restrictions d’usage sont
 * maintenues » (CISE Réunion, La Plaine-des-Palmistes, 03/11/2026). It still says not to drink, where it keeps it.
 */
const KEPT = /(?:restrictions? d.usage|consignes?|dispositions?|recommandations?) (?:sanitaires? )?(?:sont |restent )?(?:maintenues?|toujours en vigueur)/i;
/** Whether a notice lifts the advice not to drink: it says the water is back, and keeps the advice nowhere. */
export const lifts = (texte: string) => BACK.test(texte) && !KEPT.test(texte);

/**
 * The advice CISE Réunion adds to a notice of a cut, for the hours after the water comes back: « Les abonnés constatant la
 * reprise de la distribution doivent prendre la précaution de ne pas boire l’eau du réseau. … Pour la consommation …, il
 * est conseillé d’utiliser de l’eau embouteillée. A défaut, faire bouillir l’eau du robinet … ». Saint-André, 02/01/2027: a
 * cut of the coming night was said as water not to drink at once. Only these sentences, in their own words: any other one
 * that says not to drink still counts (« La dégradation de la qualité de l’eau sur ce secteur perdure, il est recommandé
 * … d’utiliser de l’eau embouteillée », Saint-Benoît, 09/12/2026).
 */
const PRECAUTION = /Les abonnés constatant la reprise de la distribution doivent [^.]*\./i;
const PRECAUTION_SUITE = /^\s*(?:(?:Cette eau|L.eau) peut toutefois être utilisée [^.]*\([^)]*\)\.|Pour la consommation \([^)]*\), il est conseillé d.utiliser de l.eau embouteillée\.|[AÀ] défaut, faire bouillir l.eau du robinet [^.]*\.)/i;
/** A notice's text on one line, without that advice; and its first sentence, as written. */
export function sansPrecaution(texte: string): { texte: string; precaution?: string } {
  const m = PRECAUTION.exec(texte);
  if (!m) return { texte };
  let rest = texte.slice(m.index + m[0].length);
  for (let s = PRECAUTION_SUITE.exec(rest); s; s = PRECAUTION_SUITE.exec(rest)) rest = rest.slice(s[0].length);
  return { texte: `${texte.slice(0, m.index)}${rest}`, precaution: m[0] };
}

/**
 * The whole sentences by which the notices really read give their advice for the return of the water, each with the ones
 * that go on with it: CISE Réunion (Sainte-Marie, 29/07/2026;
 * Saint-André, 02/01/2027), runéo and Eaux de La Possession (16/12 and 27/10/2026), the
 * SPL Sources et Eaux (Petite-Île, 14/11/2026), La Créole (23/10/2026). Whole, from the first word to the full stop: a
 * sentence with one word more (« …, y compris après la remise en eau ») or of any other turn (« Suite à la remise en
 * service, l'eau est impropre… ») is not one of them, and keeps its « ne pas boire ». Advice too many is better than
 * advice missing: a new wording is added here only once read in a notice.
 */
const CONSEILS_REPRISE: { debut: RegExp; suite: RegExp[] }[] = [
  {
    debut: /^(?:Recommandations concernant la qualité de l.eau à la reprise de la distribution )?Les abonnés constatant la reprise de la distribution doivent prendre la précaution de ne pas boire l.eau du réseau\.$/i,
    suite: [
      /^Pour la consommation \(boisson, préparation des repas\), il est conseillé d.utiliser de l.eau embouteillée\.$/i,
      /^[AÀ] défaut, faire bouillir l.eau du robinet et la maintenir à ébullition au moins 3 minutes\.$/i,
    ],
  },
  {
    debut: /^Lorsque l.eau revient au robinet après (?:une coupure|un incident), elle peut être impropre à la consommation durant quelques heures\.$/i,
    suite: [/^Il est nécessaire, durant cette période, de ne pas utiliser l.eau pour la boisson ou la préparation des aliments\s?; (?:et de )?privilégier les usages non alimentaires \([^).]*(?:\.\.\.)?\)\.$/i],
  },
  {
    debut: /^Il est recommandé de ne pas consommer l.eau du réseau immédiatement après le rétablissement de la distribution\.$/i,
    suite: [
      /^Pour la consommation \(boisson, préparation des aliments, brossage des dents\), privilégiez l.eau en bouteille\.$/i,
      /^[AÀ] défaut, faites bouillir l.eau du robinet pendant au moins 3 minutes avant toute consommation\.$/i,
    ],
  },
  {
    debut: /^Une turbidité temporaire de l.eau pourrait également être observée lors de la remise en eau\.$/i,
    suite: [/^Par précaution, pour les usages alimentaires \(boisson, préparation des repas\), il est recommandé de privilégier l.eau embouteillée ou, à défaut, de faire bouillir l.eau du robinet pendant au moins trois minutes avant consommation\.$/i],
  },
];
/** Between two sentences of that advice, what the water may still serve for: kept, and the advice goes on after it. */
const AUTRES_USAGES = /^(?:Cette eau|L.eau) peut (?:toutefois )?être utilisée pour (?:tous les autres|les) usages sanitaires\b/i;
/** A notice's text without those sentences, its other ones kept: what it says of the water now. */
export function sansReprise(texte: string): string {
  let suite: RegExp[] = [];
  return texte.split(/\n+|(?<=[.!?])\s+/).filter((phrase) => {
    const p = phrase.replace(/\s+/g, " ").trim();
    if (!p || (suite.length && AUTRES_USAGES.test(p))) return true;
    const conseil = CONSEILS_REPRISE.find((c) => c.debut.test(p));
    if (!conseil && suite.some((r) => r.test(p))) return false;
    suite = conseil?.suite ?? [];
    return !conseil;
  }).join("\n");
}

/** One notice of the shared platform's feed, in its usual words. */
export function parseNotice(text: string): Pick<Avis, "debut" | "fin"> {
  // The start is said before the return of the water: « perturbée le 28/10/2026 à partir de 08:00 … La remise en eau est prévue à partir de 20:00 le 28/10/2026 ».
  const head = text.split(/remise en eau/i)[0];
  const start = /(\d\d:\d\d) le (\d\d\/\d\d\/\d{4})/.exec(head) ?? /le (\d\d\/\d\d\/\d{4}) à partir de (\d\d:\d\d)/.exec(head);
  const end = /remise en eau est prévue (?:à partir de |vers )?(\d\d:\d\d) le (\d\d\/\d\d\/\d{4})/.exec(text) ?? /remise en eau est prévue le (\d\d\/\d\d\/\d{4}) (?:à|vers) (\d\d:\d\d)/.exec(text);
  const when = (m: RegExpExecArray | null) => (m ? (m[1].includes(":") ? local(m[2], m[1]) : local(m[1], m[2])) : undefined);
  return { debut: when(start), fin: when(end) };
}

// « de la manière suivante : » (CISE Réunion, Saint-André, 02/01/2027) opens the list only when the same sentence cuts the
// water; a list of hours or days under it is no list of places (`PLACES_ONLY`).
const LIST_START = /(?:secteurs? suivants?|(?:fermer la distribution|interruption|coupure)[^.\n]{0,200}de la (manière) suivante)\s*:[ \t]*\n/i;
const PLACES_ONLY = /\d\s?h(?:\d\d)?\b|\d:\d\d|^(?:du|le|les|de) .*\d|:$/i;
// The lines that close a list of streets: none of them is a street. « Les abonnés doivent prendre la précaution de ne pas
// consommer l'eau du robinet… » follows the list of a notice on the quality of the water (Dionéo and runéo, 03 and 04/11/2026).
// « La régie La Créole remercie ses usagers… » follows La Créole's (04/11/2026). The CIREST's notices on the quality of the
// water end theirs with « Et les voies adjacentes » (Saint-Benoît, 19/11/2026) or go straight on to « Il est recommandé aux
// abonnés des secteurs concernés… » (Sainte-Rose and Salazie, 18 and 20/11/2026).
const CLOSING = /^(?:et (?:toutes )?les (?:voies|rues)|il est (?:recommandé|conseillé|demandé)|la remise en|le rétablissement|des perturbations|CISE|recommandations|les (?:abonnés|clients|usagers) |communiqu[ée] |la régie )/i;
// The same sentences run on after the last street, on its line (« CHEMIN DAMBREVILLE Des perturbations dans… », runéo's
// leaks, 04/11/2026): the street is what comes before.
const RUN_ON = /\s(?:des perturbations|la remise en (?:eau|service)|le rétablissement)\b/i;
const ADJACENT = /^et (?:toutes )?les (?:voies|rues) adjacentes/i;
// Longer, a line is a sentence or a street with its limits (« RD13, Quartier Bras Mouton et rues adjacentes jusque … »).
const STREET_MAX = 60;

/**
 * The streets after « secteurs suivants : », one per line, and whether the list was read whole. Validated wording:
 * whole only when the list ends at a known closing line (« Et toutes les voies adjacentes », « La remise en eau … »,
 * « Il est recommandé … »),
 * or at a blank line in a feed (`blankEnds`; WordPress posts put a blank line between the streets), and no line of it
 * was left out. A list that runs to the end of the text (the source cut short) or to a long line, or that another list
 * follows (« également sur le secteur suivant : »), is not whole: nothing of it is said, the notice is.
 */
export function sectorList(text: string, blankEnds: boolean, max = STREET_MAX): Pick<Avis, "secteurs" | "secteurs_complets"> {
  const m = LIST_START.exec(text);
  if (!m) return { secteurs: [], secteurs_complets: false };
  const none = { secteurs: [], secteurs_complets: false };
  const rest = text.slice(m.index + m[0].length).split("\n");
  const out: string[] = [];
  for (const [i, raw] of rest.entries()) {
    const l = raw.trim().replace(/^[•·–-]\s*/, "");
    const on = RUN_ON.exec(l);
    if (on && on.index > 0) {
      const street = l.slice(0, on.index).trim();
      if (street.length > max) return none;
      out.push(street);
      return !LIST_START.test(rest.slice(i + 1).join("\n")) ? { secteurs: out, secteurs_complets: true } : none;
    }
    if ((!l && blankEnds && out.length) || (l && CLOSING.test(l))) {
      // « Et (toutes) les voies adjacentes » closes the list and is part of it: said last, as written, from a small letter.
      const near = ADJACENT.exec(l)?.[0];
      if (near && out.length) out.push(near.charAt(0).toLowerCase() + near.slice(1));
      return out.length && !LIST_START.test(rest.slice(i).join("\n")) ? { secteurs: out, secteurs_complets: true } : none;
    }
    if (l.length > max || (m[1] && PLACES_ONLY.test(l))) return none;
    // A comma after a street, as in a sentence (« Rue Balafon, », La Créole, 04/11/2026), is not the street's.
    if (l) out.push(l.replace(/\s*[,;]$/, ""));
  }
  return none;
}

/**
 * The list said in a sentence, the same on /coupures-eau, in the feed and in coupures_eau: « Chemin Pinguet et les voies
 * adjacentes », the notice's own closing words joined without a comma (wording validated on 20/11/2026).
 */
export const sectorsSaid = (secteurs: string[]) =>
  secteurs.map((s, i) => (i === 0 ? s : /^et /.test(s) ? ` ${s}` : `, ${s}`)).join("");

// The private character that marks, before the text is put on one line, the colon that opens a list.
const MARK = "\uE000";
// The sentence that says when the water comes back, the first one, beginning a line or after a full stop; the posts
// put non-breaking spaces in it (« La remise en\u00a0service »).
const RETURN = /(?:^|(?<=[.!?:]\s))(?:La\s+remise\s+en\s+(?:eau|service)|Le\s+rétablissement)\b.*?(?:[.!?](?=\s|$)|$)/m;
/** That sentence, whole and word for word, on one line; none when the notice says nothing of it. */
export const returnSentence = (text: string) => RETURN.exec(text)?.[0].replace(/\s+/g, " ").trim();

/**
 * The text said with a notice, cut once, here, so that the page and the tool say the same. Validated wording: it
 * stops right after the colon that opens a list (« pour les secteurs suivants : […] »), never in the middle of the
 * list, else at the end of a word; a cut text ends with « […] ». The colon that opens a list ends its line, and the
 * line is a sentence: not a label such as « Objet : » or « Diffusion : », which would leave nothing of the notice.
 * The sentence of the return of the water is never lost: when the cut leaves it out, it follows the « […] », whole and
 * word for word (« … : […] La remise en service se fera progressivement à partir de 18h00. »).
 */
export function cut(text: string, max = TEXT_MAX): { texte: string; extrait_coupe?: true } {
  const flat = text.replace(/^(.{20,}?:)[ \t]*\n/m, `$1${MARK}\n`).replace(/\s+/g, " ").trim();
  const at = flat.indexOf(MARK);
  const whole = flat.replace(MARK, "");
  let kept: string;
  if (at >= 0 && at < max && flat.slice(at + 1).trim()) kept = flat.slice(0, at);
  else if (whole.length <= max) return { texte: whole };
  else kept = whole.slice(0, max).replace(/\s+\S*$/, "");
  const back = returnSentence(text);
  if (!back || kept.includes(back)) return { texte: `${kept} […]`, extrait_coupe: true };
  // Begun in what is kept: kept up to its end.
  const from = whole.indexOf(back);
  if (from >= 0 && from < kept.length) return { texte: `${whole.slice(0, from + back.length)} […]`, extrait_coupe: true };
  return { texte: `${kept} […] ${back}`, extrait_coupe: true };
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
// A day written without its year (« le samedi 2 janvier », « ce mardi 13 octobre », the CIREST's words) takes the year
// that puts it closest to the notice's publication: published on 30/12/2026, « 2 janvier » is 02/01/2027. Without the
// publication, such a day is not read. Before 28/12/2026 it was not read at all, and the notice's own date written above
// it (« Date : 30/12/2026 ») was taken for the day of the cut: the cut of 02/01 was said over on 30/12.
const DAY = new RegExp(
  `\\b(\\d{1,2})(?:er)? (${MONTHS.join("|")}) (\\d{4})|\\b(\\d\\d)\\/(\\d\\d)\\/(\\d{4})|\\b(\\d{1,2})(?:er)? (${MONTHS.join("|")})\\b(?! \\d)`,
  "i",
);
const HOUR = /\b([01]?\d|2[0-3])(?:h(\d\d)?\b|:(\d\d)\b| heures?\b)/i;
const pad = (n: number | string) => String(n).padStart(2, "0");
/** « jeudi 15 octobre 2026 », « 15/10/2026 » → « 2026-10-15 » ; « 2 janvier » → its year nearest `publie` (ISO), if given. */
function isoDay(m: RegExpExecArray, publie?: string): string | undefined {
  if (m[1]) return `${m[3]}-${pad(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad(m[1])}`;
  if (m[4]) return `${m[6]}-${m[5]}-${m[4]}`;
  const t = publie ? Date.parse(publie) : NaN;
  if (Number.isNaN(t)) return undefined;
  const local = new Date(t + 4 * 3600_000);
  const md = `${pad(MONTHS.indexOf(m[8].toLowerCase()) + 1)}-${pad(m[7])}`;
  const y = local.getUTCFullYear();
  const near = [y - 1, y, y + 1].map((a) => `${a}-${md}`).filter((d) => !Number.isNaN(Date.parse(`${d}T12:00:00Z`)));
  return near.sort((a, b) => Math.abs(Date.parse(`${a}T12:00:00Z`) - t) - Math.abs(Date.parse(`${b}T12:00:00Z`) - t))[0];
}
function dayOf(text: string, publie?: string): string | undefined {
  for (const m of text.matchAll(new RegExp(DAY.source, "gi"))) {
    const d = isoDay(m, publie);
    if (d) return d;
  }
  return undefined;
}
/** The last day written in a text: the one closest to what follows it. */
function lastDayOf(text: string, publie?: string): string | undefined {
  const all = [...text.matchAll(new RegExp(DAY.source, "gi"))].map((m) => isoDay(m, publie)).filter((d): d is string => !!d);
  return all.at(-1);
}
const hourOf = (m: RegExpExecArray) => `${pad(m[1])}:${m[2] ?? m[3] ?? "00"}`;

/**
 * The hours of a CISE Réunion notice, in its own words: the start « le jeudi 15 octobre 2026 à partir de 5h00 », the
 * end in the sentence of the return of the water (`returnSentence`, « … à partir de 18h00 », « 15:30 », « 18 heures »),
 * on its own day or else the day of the cut. Nothing when the notice writes no hour (« en fin d'après-midi »).
 */
export function ciseTimes(text: string, publie?: string): Pick<Avis, "debut" | "fin"> {
  const back = returnSentence(text);
  const flat = text.replace(/\s+/g, " ");
  const head = back ? flat.slice(0, flat.indexOf(back)) : flat;
  const start = /à partir de ([01]?\d|2[0-3])(?:h(\d\d)?\b|:(\d\d)\b| heures?\b)/i.exec(head);
  // The day of the cut is the one written just before its start hour, not the notice's own date written above it
  // (« Date : 21/12/2026 » … « le mardi 29 décembre 2026 à partir de 06h00 », CISE Réunion, Saint-André, 22/12/2026).
  const day = (start && lastDayOf(head.slice(0, start.index), publie)) ?? dayOf(head, publie);
  const end = back ? HOUR.exec(back) : null;
  const endDay = (back && dayOf(back, publie)) ?? day;
  return { debut: day && start ? `${day}T${hourOf(start)}` : undefined, fin: endDay && end ? `${endDay}T${hourOf(end)}` : undefined };
}
/** The shared platform's words first (a runéo notice posted by the CIREST), else CISE Réunion's. */
function times(text: string, publie?: string): Pick<Avis, "debut" | "fin"> {
  const p = parseNotice(text.replace(/\s+/g, " "));
  const c = ciseTimes(text, publie);
  return { debut: p.debut ?? c.debut, fin: p.fin ?? c.fin };
}

/** The day after a day « 2027-01-02 ». */
const dayAfter = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** A span of hours begun on a day: an end at or before the start is the next day's (« de 21h à 6h »). */
const spanOf = (day: string, from: string, to: string): Pick<Avis, "debut" | "fin"> => ({ debut: `${day}T${from}`, fin: `${to > from ? day : dayAfter(day)}T${to}` });
// « ce samedi 02 janvier 2027 de 21h à 6h » (CISE Réunion, Saint-André, 02/01/2027): the hours right after their day. Not
// several days (« du 2 au 4 janvier de 21h à 6h », « les 2 et 3 janvier »): no single start nor end would be true.
const DAY_SPAN = new RegExp(`(?<!\\b(?:au|et|ou)(?: \\p{L}+)? )(?<!\\d)(?:${DAY.source}),? (?:de|entre) ([01]?\\d|2[0-3])\\s?h(\\d\\d)? (?:à|et) ([01]?\\d|2[0-3])\\s?h(\\d\\d)?\\b`, "giu");
/** The CIREST's notices: the distributors' usual words (`times`), else the one day written with its two hours. */
function cirestTimes(text: string, publie: string): Pick<Avis, "debut" | "fin"> {
  const t = times(text, publie);
  if (t.debut || t.fin) return t;
  const spans = [...text.replace(/\s+/g, " ").matchAll(DAY_SPAN)];
  const day = spans.length === 1 ? isoDay(spans[0], publie) : undefined;
  if (!day) return t;
  const [h1, m1, h2, m2] = spans[0].slice(9, 13);
  return spanOf(day, `${pad(h1)}:${m1 ?? "00"}`, `${pad(h2)}:${m2 ?? "00"}`);
}

export function parseRss(xml: string, feed: (typeof FEEDS)[number]): Avis[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const tag = (t: string) => decode(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(item)?.[1] ?? "").trim();
    const texte = strip(tag("description")).replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
    const found = communesIn(texte.split("\n").find((l) => /informe ses clients/i.test(l)) ?? texte);
    const maintenant = sansReprise(texte);
    return {
      distributeur: feed.nom,
      titre: tag("title"),
      communes: found.length ? found : feed.communes,
      publie: new Date(tag("pubDate")).toISOString(),
      ...parseNotice(texte),
      ...sectorList(texte, true),
      ne_pas_boire: DRINK.test(maintenant) && !lifts(maintenant),
      ...cut(texte.replace(/^Communiqué N°[^\n]*\n/, "").replace(/^Diffusion :\n(?:(?:dans la presse|à la radio)[^\n]*\n)*/, "")),
      lien: httpUrl(tag("link")),
    };
  });
}

interface Post { date: string; title: { rendered: string }; link: string; categories: number[]; content: { rendered: string } }

// The distributors a CIREST notice may name, as they write themselves.
const OPERATORS: [RegExp, string][] = [[/CISE\s+R[ée]union/i, "CISE Réunion"], [/\brun[ée]o\b/i, "runéo"], [/\bO2\s?L.?EST\b/i, "O2LEST"]];
const first = (text: string, signed: boolean) =>
  OPERATORS.map(([re, nom]) => ({ nom, at: text.search(signed ? new RegExp(`${re.source}\\s+(?:vous\\s+)?informe`, "i") : re) }))
    .filter((x) => x.at >= 0).sort((x, y) => x.at - y.at)[0]?.nom;
/**
 * The distributor a notice names in its own words, if any: the one that signs it (« CISE Réunion informe… ») in any of
 * `texts`, else the first one it names (« …signalé par CISE Réunion »). « Suite à une casse sur le réseau de runéo,
 * CISE Réunion informe… » is CISE Réunion's.
 */
export function operatorOf(...texts: string[]): string | undefined {
  for (const signed of [true, false]) for (const t of texts) {
    const nom = first(t, signed);
    if (nom) return nom;
  }
  return undefined;
}

export function parseCirest(posts: Post[]): Avis[] {
  return posts.map((p) => {
    const body = lines(p.content.rendered);
    const texte = body.replace(/\s+/g, " ");
    const titre = strip(p.title.rendered).trim();
    const communes = p.categories.map((c) => CIREST_COMMUNES[c]).filter(Boolean);
    const operator = operatorOf(texte, titre);
    const { precaution } = sansPrecaution(texte);
    const maintenant = sansReprise(body);
    // The precaution for the return of the water is never lost: cut out of the excerpt, it follows it, word for word.
    const said = cut(body);
    const excerpt = precaution && !said.texte.includes(precaution) ? { texte: `${said.texte} ${precaution}`, extrait_coupe: true as const } : said;
    return {
      distributeur: operator ? `CIREST / ${operator}` : "CIREST",
      titre,
      communes: communes.length ? communes : communesIn(titre),
      // WordPress gives the local time without its offset.
      publie: new Date(`${p.date}+04:00`).toISOString(),
      ...cirestTimes(body, `${p.date}+04:00`),
      ...sectorList(body, false),
      ne_pas_boire: DRINK.test(maintenant) && !lifts(maintenant),
      ...(precaution && { precaution }),
      ...excerpt,
      lien: httpUrl(p.link),
    };
  });
}

// Only what a notice says in so many words: « faire bouillir », « ne pas boire », not a « restriction d'usage » of drought.
// « Utiliser de l’eau embouteillée pour la boisson » says it too, alone in a notice (Saint-Benoît, 09/12/2026).
const DRINK_WORDS = /ne pas boire|ne pas consommer l.eau|impropre (?:à|a) la consommation|faire bouillir|eau bouillie|utiliser (?:exclusivement )?de l.eau embouteillée/i;
/**
 * Whether a notice says not to drink the water now. The advice given with a cut, for the hours after the water comes back,
 * is left out (`sansReprise`), not the whole notice: one that cuts the water and says it is bad now keeps its advice.
 */
export function drinkSaid(titre: string, texte: string): boolean {
  const maintenant = sansReprise(`${titre}\n${texte}`);
  return DRINK_WORDS.test(maintenant) && !lifts(maintenant);
}
const lines = (html: string) => strip(html).replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const ddmmyyyy = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;

// The place a notice names (« Le secteur de La Plaine – Bois-de-Nèfles, correspondant à … »), as written.
const LIEU = /\bsecteurs? (?:de |du |des |d['’])?([^,:;(\n]+?)(?=\s*(?:,|:|;|\(| correspondant|$))/i;

/** La Créole serves two communes: the one the notice names, else the one its place is in (src/places), else both, saying so. Never another commune, even for a place found elsewhere too (Bois-de-Nèfles is also in Saint-Denis). */
function creoleCommunes(titre: string, texte: string): Pick<Avis, "communes" | "precision"> {
  const named = communesIn(`${titre} ${texte}`).filter((c) => CREOLE.communes.includes(c));
  if (named.length) return { communes: named };
  const lieu = LIEU.exec(texte)?.[1]?.trim();
  const r = lieu ? resolvePlace(lieu) : null;
  const found = r && r.correspondance !== "approchee" ? [...new Set([r.lieu, ...(r.correspondance === "exacte" ? [] : r.autres)].map((p) => p.commune))].filter((c) => CREOLE.communes.includes(c)) : [];
  if (found.length === 1) return { communes: found };
  return { communes: CREOLE.communes, precision: `La Créole ne précise pas la commune${lieu ? ` (lieu écrit dans l'avis : ${lieu})` : ""}.` };
}

// One day, from one hour to another: « le mercredi 4 novembre 2026, de 8h à 15h », « le jeudi 5 novembre 2026 entre 9h et 17h ».
const SPAN = new RegExp(`\\b(\\d{1,2})(?:er)?\\s+(${MONTHS.join("|")})\\s+(\\d{4}),?\\s+(?:de|entre)\\s+([01]?\\d|2[0-3])h(\\d\\d)?\\s+(?:à|et)\\s+([01]?\\d|2[0-3])h(\\d\\d)?\\b`, "gi");
// La Créole writes a street with the part of it concerned on one line (« Chemin Summer n°2 la portion comprise entre
// rue Balafon et rue Cymbale », 04/11/2026), its list ended by « La régie La Créole remercie… ».
const CREOLE_STREET_MAX = 100;

/**
 * La Créole's page: each `<li>` is « 23/10/2026 - category », the title, then the text. The start is read when written
 * with its own date and hour (« 23/10/2026 à partir de 22h00 »); the end when « jusqu'à 6h00 demain », the day after
 * the start (else after the notice's date). Else both from one day written with its two hours (« le mercredi 4 novembre
 * 2026, de 8h à 15h »), only when the notice writes one such day. No other end is guessed (« en fin de matinée »).
 */
/**
 * The place a notice names in its sentence, after « sur » (« sur la rue des Salins. », « sur le secteur de Bernica : »):
 * a street, a road or a sector, up to the end of the sentence or a colon. Nothing when it names none.
 */
export function lieuDit(texte: string): string | undefined {
  const m = /\bsur (?:la |le |l['’])?((?:rue|chemin|route|avenue|allée|impasse|boulevard|ruelle|sentier|secteur|quartier|lotissement)\b[^.:;\n]*)/i.exec(texte);
  const lieu = m?.[1].replace(/\s+/g, " ").trim();
  return lieu && lieu.length <= 80 ? lieu : undefined;
}

export function parseCreole(html: string): Avis[] {
  const box = /<div id="infos-flash">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";
  return [...box.matchAll(/<li>([\s\S]*?)<\/li>/g)].flatMap(([, li]) => {
    const date = /(\d\d\/\d\d\/\d{4})\s*-/.exec(li)?.[1];
    if (!date) return [];
    // Written in capitals (« INTERRUPTION DE LA DISTRIBUTION », 25/11/2026): in the case of a sentence.
    const titre = casse(strip(/<span class="text-uppercase">([\s\S]*?)<\/span>/.exec(li)?.[1] ?? "").trim());
    const body = lines(/<span>\s*([\s\S]*)<\/span>/.exec(li)?.[1] ?? "");
    const texte = body.replace(/\n+/g, " ");
    const start = /(\d\d\/\d\d\/\d{4}) à partir de (\d{1,2})h(\d\d)?/.exec(texte);
    const tomorrow = /jusqu['’]à (\d{1,2})h(\d\d)? demain\b/.exec(texte);
    const next = new Date(Date.parse(`${ddmmyyyy(start?.[1] ?? date)}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const spans = [...texte.matchAll(SPAN)];
    const span = !start && !tomorrow && spans.length === 1 ? spans[0] : undefined;
    const hours = span && spanOf(`${span[3]}-${pad(MONTHS.indexOf(span[2].toLowerCase()) + 1)}-${pad(span[1])}`, `${pad(span[4])}:${span[5] ?? "00"}`, `${pad(span[6])}:${span[7] ?? "00"}`);
    return [{
      distributeur: "La Créole",
      titre,
      ...creoleCommunes(titre, texte),
      publie: new Date(`${ddmmyyyy(date)}T00:00:00+04:00`).toISOString(),
      jour: true,
      debut: start ? `${ddmmyyyy(start[1])}T${start[2].padStart(2, "0")}:${start[3] ?? "00"}` : hours?.debut,
      fin: tomorrow ? `${next}T${tomorrow[1].padStart(2, "0")}:${tomorrow[2] ?? "00"}` : hours?.fin,
      // Its places are most often zones with their limits (« sa limite haute : le chemin de La Giroday … »): a list only
      // after « secteur suivant : », ended by its closing line.
      ...(() => {
        const list = sectorList(body, false, CREOLE_STREET_MAX);
        const lieu = list.secteurs_complets ? undefined : lieuDit(texte);
        return { ...list, ...(lieu ? { lieu } : {}) };
      })(),
      ne_pas_boire: drinkSaid(titre, texte),
      ...cut(body),
      lien: CREOLE.url,
    }];
  });
}

// What a post's title is about, after « Communiqué CISE Réunion » (« - fermeture exceptionnelle »): empty when nothing.
const subject = (titre: string) => titre.replace(/^communiqu[ée] CISE( Réunion)?/i, "").replace(/^[\s\-–:]+/, "").trim();
const WATER = /coupure|interruption|\beau\b|d.eau|distribution|bouillir|potab|travaux|réseau|qualit/i;

/** The mairie of Sainte-Marie's posts « Communiqué CISE Réunion », but not one whose title is about something else than water (the offices closed). */
export function parseSainteMarie(posts: Omit<Post, "categories">[]): Avis[] {
  return posts.flatMap((p): Avis[] => {
    const titre = strip(p.title.rendered).trim();
    if (!/^communiqu[ée] CISE/i.test(titre)) return [];
    const about = subject(titre);
    if (about && !WATER.test(about)) return [];
    const html = p.content.rendered;
    const texte = lines(html);
    const publie = new Date(`${p.date}+04:00`).toISOString();
    const lien = httpUrl(p.link);
    // A post that is a picture or a PDF, with at most its file's name for text.
    if (texte.replace(/\s+/g, " ").length < 120 && /<img|\.pdf/i.test(html)) {
      const forme: Avis["forme"] = /\.pdf/i.test(html) ? "PDF" : "image";
      return [{ distributeur: "CISE Réunion, sur le site de la ville de Sainte-Marie", titre: `Communiqué de la CISE du ${p.date.slice(8, 10)}/${p.date.slice(5, 7)} (${forme})`, communes: ["Sainte-Marie"], publie, forme, secteurs: [], secteurs_complets: false, ne_pas_boire: false, texte: "", lien }];
    }
    return [{
      distributeur: "CISE Réunion, sur le site de la ville de Sainte-Marie",
      titre,
      communes: ["Sainte-Marie"],
      publie,
      ...times(texte, publie),
      ...sectorList(texte, false),
      ne_pas_boire: drinkSaid(titre, texte),
      ...cut(texte),
      lien,
    }];
  });
}

// A Saint-Leu post about the water network, not one that only names water (« Fête des Artichauts … »).
const SAINT_LEU_WATER = /coupure d.eau|distribution d.eau|réseau d.eau|perturbations? d.eau|manques? d.eau|eau potable/i;
const CUT_WORDS = /interruption|coupure|perturbation|manques? d.eau/i;

/**
 * The sentence that says the cut (when, where), quoted, never the whole notice. Validated wording: it stops right
 * after a colon (« sur les secteurs suivants : […] »), never in the middle of a list of streets, else at the end of a
 * word; a cut extract ends with « […] ».
 */
export function extract(texte: string): { texte: string; coupe: boolean } {
  const flat = texte.replace(/\s+/g, " ").trim();
  const sentences = flat.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý])/);
  const one = sentences.find((x) => CUT_WORDS.test(x)) ?? sentences[0] ?? "";
  const colon = one.indexOf(":");
  if (colon >= 0 && colon < one.length - 1 && colon < EXTRACT_MAX) return { texte: `${one.slice(0, colon + 1)} […]`, coupe: true };
  if (one.length <= EXTRACT_MAX) return { texte: one, coupe: false };
  return { texte: `${one.slice(0, EXTRACT_MAX).replace(/\s+\S*$/, "")} […]`, coupe: true };
}

/** The commune of Saint-Leu's posts about the water network: a short extract with its facts, or the link of an image. */
export function parseSaintLeu(posts: Omit<Post, "categories">[]): Avis[] {
  return posts.flatMap((p): Avis[] => {
    const titre = strip(p.title.rendered).replace(/^[^\p{L}\d]+/u, "").trim();
    if (!SAINT_LEU_WATER.test(titre)) return [];
    const html = p.content.rendered;
    const texte = lines(html);
    const base = { distributeur: "Derichebourg Aqua OI, sur le site de la commune de Saint-Leu", titre, communes: ["Saint-Leu"], publie: new Date(`${p.date}+04:00`).toISOString(), lien: httpUrl(p.link) };
    // A post that is a picture: its title and link only.
    if (texte.replace(/\s+/g, " ").length < 120) return [{ ...base, forme: "image", secteurs: [], secteurs_complets: false, ne_pas_boire: false, texte: "" }];
    // No list of streets: the posts mix streets and long lines (« RD13, Quartier Bras Mouton et rues adjacentes jusque … »), and a list cut short would mislead.
    const quoted = extract(texte);
    return [{ ...base, ...parseNotice(texte), secteurs: [], secteurs_complets: false, ne_pas_boire: drinkSaid(titre, texte), texte: quoted.texte, ...(quoted.coupe ? { extrait_coupe: true } : {}) }];
  });
}

// The communes' own sites (rule 3 bis of 20/11/2026: a commune's public information is read, slowly, under an honest
// name, UA_RUNDATA, each notice with its link and hour). Each is read once per FRESH_SECONDS (15 min) for the whole
// island, by the scheduled event (`lecture`), one request per site and per read, a minute at least after another
// source's request to the same site (http.ts `sharedSite`).
const COMMUNE = { "User-Agent": UA_RUNDATA };
// Saint-Philippe posts Sudéau's notices among its news (« Sudéau – interruption de la distribution en eau le 25 novembre
// 2026 », 19/11/2026), today the only public page of Sudéau's notices for the commune: its WordPress posts searched for
// « eau », whose text is whole (its RSS feed has an excerpt only).
const SAINT_PHILIPPE = "https://saintphilippe.re/wp-json/wp/v2/posts?search=eau&per_page=20&_fields=date,title,link,content";
// Cilaos posts the cuts of its water, for RECIL or the CIVIS, among its news: its WordPress posts searched for « eau ».
const CILAOS = "https://ville-cilaos.fr/wp-json/wp/v2/posts?search=eau&per_page=20&_fields=date,title,link,content";
// Les Trois-Bassins posts La Créole's notices for the commune (« Information La créole – Lavage du réservoir Cocâtre »,
// 02/11/2026), not always on La Créole's page: its RSS feed, whose excerpt holds the notice (its /wp-json/ answers 401).
const TROIS_BASSINS = "https://trois-bassins.re/feed/";
// Petite-Île posts the SPL Sources et Eaux's notices under its tag « coupure d'eau » (term 301), about one a month. The
// feed's descriptions are all one old article's (Drupal), and the theme's debug comments come before `<?xml`: only the
// title, the day and the link are kept from it, and each notice's own page is read once (`petiteIle`).
const PETITE_ILE = "https://www.petite-ile.re/taxonomy/term/301/feed";
// Le Tampon posts Sudéau's notices among its news (« Communiqué : SUDÉAU – Travaux de raccordement », about ten in
// 2026, the last on 17/10/2026): its search feed for « sudéau » in the news, whose content holds the whole page around
// the notice (its /wp-json/ has no route for the news). Sudéau's own site is a private delegate's, not read (rule 3 bis).
const LE_TAMPON = "https://letampon.fr/?s=sud%C3%A9au&post_type=actualites&feed=rss2";
// Saint-Joseph posts Sudéau's notices among its news, seldom (« Coupures d'eau - Hauts de l'ouest », « Sudéau :
// Perturbations et coupures d'eau sur certains secteurs », none since 16/07/2020): its SPIP feed of its ten newest
// articles, whose description is the article's first paragraph. It has answered 522 to the Worker since 20/11/2026, not
// to other addresses: the page then says since when (`muet`). Read once an hour, with its news (agenda.ts), since
// 27/11/2026: the notices it held are kept with the agendas read by the scheduled event (`saintJoseph`).
const SAINT_JOSEPH = "https://saintjoseph.re/spip.php?page=backend";
// As long as its news are served (agenda.ts NEWS_GARDE_SECONDS): past it, its reads failed, and it is said silent.
const SAINT_JOSEPH_GARDE_MS = 110 * 60_000;

/**
 * Saint-Joseph's notices, from the hourly read of its feed (providers/agendas-planifies.ts), with the time of that read.
 * None kept yet (just put online): its feed read here once, as before, unless that read is failing already.
 */
export async function saintJoseph(cache: Cache): Promise<{ avis: Avis[]; lu_le: string }> {
  const bundle = await planifiees(cache);
  const kept = bundle.peek(AVIS_SAINT_JOSEPH);
  if (kept && kept.ageMs <= SAINT_JOSEPH_GARDE_MS) return { avis: kept.value as Avis[], lu_le: new Date(kept.fetchedAt).toISOString() };
  if (kept || bundle.peek("echec:saint_joseph")) throw new UpstreamError(SOURCE.id, "le flux de Saint-Joseph n'a pas répondu à ses dernières lectures");
  return { avis: parseSaintJoseph(await getText(SOURCE.id, SAINT_JOSEPH, 12_000, COMMUNE)), lu_le: new Date(cache.time()).toISOString() };
}
// Les Avirons relayed the CISE's notices among its articles (2022-2024, the last on 18/11/2024); its site has no feed: its
// sitemap, which gives each article's address and the day of its last change (`avirons`).
const AVIRONS = "https://www.mairie-avirons.fr/sitemap.xml";

// A notice about the water the taps give, not about the electricity, the roads (the RN5), the irrigation alone, nor a
// post that only names water (a swimming pool, a job).
const TAP_WATER = /\beau\b|d.eau\b/i;
const NOT_TAP = /électri|\bEDF\b|\bRN\s?5\b|circulation|piscine|centre aquatique|recrute|poste\b/i;
const IRRIGATION = /irrigation/i;
const DRINKING = /eau potable|distribution (?:en |d.)eau|coupures? d.eau/i;
/** Whether a commune's post is a notice about its tap water: an irrigation notice only when it also cuts the tap water. */
export function surLEau(titre: string, texte: string): boolean {
  if (NOT_TAP.test(titre)) return false;
  // « Fermeture exceptionnelle du réseau d'irrigation agricole » (Cilaos, 19/10/2026) also cut the tap water at night.
  if (IRRIGATION.test(titre)) return DRINKING.test(texte);
  return TAP_WATER.test(titre);
}

/**
 * The hours of a commune's notice: the distributors' usual words (`times`), else a day and a span « le jeudi 5 novembre
 * 2026 de 9h à 17h » (La Créole at Les Trois-Bassins, 02/11/2026), both on that day, or over a night (`spanOf`).
 */
export function communeTimes(texte: string, publie?: string): Pick<Avis, "debut" | "fin"> {
  const t = times(texte, publie);
  if (t.debut || t.fin) return t;
  const flat = texte.replace(/\s+/g, " ");
  const span = /\bde ([01]?\d|2[0-3])\s?h(\d\d)? à ([01]?\d|2[0-3])\s?h(\d\d)?\b/i.exec(flat);
  // The day written just before the span, not the notice's own date above it (« Communiqué du 30/12/2026 »).
  const day = span && lastDayOf(flat.slice(0, span.index), publie);
  return day && span ? spanOf(day, `${pad(span[1])}:${span[2] ?? "00"}`, `${pad(span[3])}:${span[4] ?? "00"}`) : t;
}

/** A commune's WordPress posts about its tap water, each a notice with its facts, under who publishes it. */
function communePosts(posts: Omit<Post, "categories">[], distributeur: string, commune: string): Avis[] {
  return posts.flatMap((p): Avis[] => {
    const titre = strip(p.title.rendered).replace(/^[^\p{L}\d]+/u, "").trim();
    const html = p.content.rendered;
    const texte = lines(html);
    if (!surLEau(titre, texte)) return [];
    const base = { distributeur, titre, communes: [commune], publie: new Date(`${p.date}+04:00`).toISOString(), lien: httpUrl(p.link) };
    if (texte.replace(/\s+/g, " ").length < 120 && /<img|\.pdf/i.test(html)) {
      const forme: Avis["forme"] = /\.pdf/i.test(html) ? "PDF" : "image";
      return [{ ...base, forme, secteurs: [], secteurs_complets: false, ne_pas_boire: false, texte: "" }];
    }
    return [{ ...base, ...communeTimes(texte, base.publie), ...sectorList(texte, false), ne_pas_boire: drinkSaid(titre, texte), ...cut(texte) }];
  });
}

/** Saint-Philippe's posts about its water: Sudéau's notices. */
export const parseSaintPhilippe = (posts: Omit<Post, "categories">[]) => communePosts(posts, "Sudéau, sur le site de la commune de Saint-Philippe", "Saint-Philippe");
/** Cilaos's posts about its water (RECIL, or the CIVIS when the reservoir of Bras Sec runs low). */
export const parseCilaos = (posts: Omit<Post, "categories">[]) => communePosts(posts, "la ville de Cilaos", "Cilaos");

const item = (xml: string, t: string) => decode(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(xml)?.[1] ?? "").trim();

/** Les Trois-Bassins's feed: its posts about La Créole's water, the excerpt being the notice. */
export function parseTroisBassins(xml: string): Avis[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, it]): Avis[] => {
    const titre = strip(item(it, "title"));
    const texte = lines(item(it, "description").replace(/^<!\[CDATA\[|\]\]>$/g, "")).replace(/\s*\[(?:…|&hellip;|\.\.\.)\]\s*$/, " […]").trim();
    // La Créole's notices name it rather than the water (« Information La créole – Lavage du réservoir Cocâtre »).
    if (!surLEau(titre, texte) && !(/la cr[ée]ole/i.test(titre) && DRINKING.test(texte))) return [];
    return [{
      distributeur: "La Créole, sur le site de la commune de Trois-Bassins",
      titre,
      communes: ["Les Trois-Bassins"],
      publie: new Date(item(it, "pubDate")).toISOString(),
      ...communeTimes(texte, item(it, "pubDate")),
      ...sectorList(texte, false),
      ne_pas_boire: drinkSaid(titre, texte),
      ...cut(texte),
      lien: httpUrl(item(it, "link")),
    }];
  });
}

// A notice of Sudéau about the water itself: its distribution cut or troubled, its quality; not its agencies' hours.
const SUDEAU_WATER = /distribution (?:en |d.)eau|qualit[ée] de l.eau|manques? d.eau|eau embouteill|bouillir|potab/i;

/**
 * Le Tampon's search feed: Sudéau's notices, each its text alone, from « Sudéau vous informe » to the page's « Haut de
 * page », without its lines Réf, Objet, Commune concernée and Date.
 */
export function parseLeTampon(xml: string): Avis[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, it]): Avis[] => {
    const titre = strip(item(it, "title"));
    if (!/sud[ée]au/i.test(titre)) return [];
    const html = /<content:encoded><!\[CDATA\[([\s\S]*?)\]\]><\/content:encoded>/.exec(it)?.[1] ?? "";
    const all = lines(sansBlocs(sansBlocs(html, "<script", "</script>"), "<style", "</style>")).replace(/</g, "");
    const from = all.search(/vous informe/i);
    const to = all.search(/^Haut de page$/m);
    const notice = all.slice(from < 0 ? 0 : all.indexOf("\n", from) + 1, to > from ? to : undefined);
    const texte = notice.replace(/^[\s\S]*?\bDate\s*:\s*\d\d\/\d\d\/\d{4}\s*/, "").replace(/\s*Retrouvez l.ensemble[\s\S]*$/, "").trim();
    if (!SUDEAU_WATER.test(texte)) return [];
    return [{
      distributeur: "Sudéau, sur le site de la ville du Tampon",
      titre,
      communes: ["Le Tampon"],
      publie: new Date(item(it, "pubDate")).toISOString(),
      ...communeTimes(texte, item(it, "pubDate")),
      ...sectorList(texte, false),
      ne_pas_boire: drinkSaid(titre, texte),
      ...cut(texte),
      lien: httpUrl(item(it, "link")),
    }];
  });
}

/** Saint-Joseph's feed: its articles about the tap water, Sudéau's notices, each with its first paragraph. */
export function parseSaintJoseph(xml: string): Avis[] {
  return [...xml.matchAll(/<item[^>]*>([\s\S]*?)<\/item>/g)].flatMap(([, it]): Avis[] => {
    const titre = strip(item(it, "title")).replace(/\s+/g, " ").trim();
    // Its description ends with the link of its section (« - En Bref »), not part of the notice.
    const texte = lines(item(it, "description")).replace(/\n-\n[^\n]*$/, "").replace(/</g, "").trim();
    if (!surLEau(titre, texte)) return [];
    const publie = new Date(item(it, "dc:date"));
    if (Number.isNaN(publie.getTime())) return [];
    return [{
      distributeur: "Sudéau, sur le site de la ville de Saint-Joseph",
      titre,
      communes: ["Saint-Joseph"],
      publie: publie.toISOString(),
      ...communeTimes(texte, publie.toISOString()),
      ...sectorList(texte, false),
      ne_pas_boire: drinkSaid(titre, texte),
      ...cut(texte),
      lien: httpUrl(item(it, "link")),
    }];
  });
}

/** Petite-Île's tag feed: each notice's title, day and link; its broken description left out. */
export function parsePetiteIleFeed(body: string): { titre: string; lien: string; publie: string }[] {
  const xml = body.slice(Math.max(0, body.indexOf("<?xml")));
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, it]) => {
    const lien = httpUrl(item(it, "link"));
    const publie = new Date(item(it, "pubDate"));
    return lien && !Number.isNaN(publie.getTime()) ? [{ titre: strip(item(it, "title")), lien, publie: publie.toISOString() }] : [];
  });
}

/** The text of one of Petite-Île's notices, from its page: its body after the field « Introduction », else the article's. */
export function parsePetiteIlePage(html: string): string {
  const article = /<article\b[\s\S]*?<\/article>/.exec(sansBlocs(html, "<!--", "-->"))?.[0] ?? "";
  // No « < » left in the text: it is shown as text, never as markup.
  const texte = lines(sansBlocs(sansBlocs(article, "<script", "</script>"), "<style", "</style>")).replace(/</g, "");
  const at = texte.search(/^Introduction$/m);
  return (at >= 0 ? texte.slice(at + "Introduction".length) : texte).trim();
}

/**
 * The text without its blocks from `open` to `close` (sought without regard to case): what lies between them is copied,
 * and everything from a block left open is dropped. No regex: a removal never joins two halves into a new block.
 */
export function sansBlocs(text: string, open: string, close: string): string {
  // Lower case char by char, so that an index in it is one in `text` (some letters lengthen in lower case).
  const low = Array.from(text, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("");
  let out = "";
  let at = 0;
  for (;;) {
    const start = low.indexOf(open, at);
    if (start < 0) return out + text.slice(at);
    out += text.slice(at, start);
    const end = low.indexOf(close, start + open.length);
    if (end < 0) return out;
    at = end + close.length;
  }
}

// Its notices read in their own page: the 3 newest of the last 60 days, each once, kept 90 days.
const PETITE_ILE_PAGES = 3;
const PETITE_ILE_DAYS = 60;
const PETITE_ILE_KEEP = 90 * 86_400;

/** A site whose list of notices gives only their title, day and link, each notice's page then read once (`unePage`). */
interface ParPage {
  /** Its name in the logs: « Petite-Île ». */
  nom: string;
  /** The KV key of a notice's page read, before its link. */
  cle: string;
  liste: string;
  parseListe: (body: string, now: Date) => { titre: string; lien: string; publie: string }[];
  parsePage: (html: string) => string;
  /** A notice of the list with the page read (`texte`, never empty), or not yet. */
  avis: (f: { titre: string; lien: string; publie: string }, texte: string | undefined) => Avis;
}

/**
 * The notices of a site read page by page. One request to it per read, never two: when a notice of the list read before
 * has no page read yet, its page is read instead of the list (the list then kept from the read before), else the list.
 */
async function unePage(site: ParPage, cache: Cache, before: Avis[] | undefined, now: Date): Promise<Avis[]> {
  const recent = (a: { publie: string }) => now.getTime() - Date.parse(a.publie) < PETITE_ILE_DAYS * 86_400_000;
  const pageKey = (lien: string) => `${site.cle}${lien}`;
  // One KV read per notice and per read (at most PETITE_ILE_PAGES), the page just read put in it.
  const read = new Map<string, Promise<string | undefined>>();
  const textOf = (lien: string) => {
    if (!read.has(lien)) read.set(lien, cache.kept<string>(pageKey(lien)).then((k) => k?.value, () => undefined));
    return read.get(lien)!;
  };
  const known = (before ?? []).filter(recent).slice(0, PETITE_ILE_PAGES);
  const pending = [];
  for (const a of known) if ((await textOf(a.lien!)) === undefined) pending.push(a);
  // An empty text (a page that did not answer, `getText` below) is not asked again before its day is over.
  let feed: { titre: string; lien: string; publie: string }[];
  if (pending.length) {
    // A page that does not answer is noted empty for a day, so the list is read again meanwhile; the notice is then
    // said without it, and its page asked again the next day.
    const lien = pending[0].lien!;
    const page = await getText(SOURCE.id, lien, 12_000, COMMUNE).then(site.parsePage, (err) => {
      console.error(`source ${SOURCE.id} : page de ${site.nom} non lue (${lien}):`, why(err));
      return "";
    });
    await cache.keep(pageKey(lien), page, page ? PETITE_ILE_KEEP : 86_400);
    read.set(lien, Promise.resolve(page));
    feed = (before ?? []).map((a) => ({ titre: a.titre, lien: a.lien!, publie: a.publie }));
  } else {
    feed = site.parseListe(await getText(SOURCE.id, site.liste, 12_000, COMMUNE), now);
  }
  const out: Avis[] = [];
  for (const [i, f] of feed.entries()) out.push(site.avis(f, (i < PETITE_ILE_PAGES && recent(f) ? await textOf(f.lien) : undefined) || undefined));
  return out;
}

const PETITE_ILE_SITE: ParPage = {
  nom: "Petite-Île",
  cle: "avis-eau:petite-ile:",
  liste: PETITE_ILE,
  parseListe: parsePetiteIleFeed,
  parsePage: parsePetiteIlePage,
  avis: (f, texte) => {
    const base = { distributeur: "SPL Sources et Eaux, sur le site de la ville de Petite-Île", titre: f.titre, communes: ["Petite-Île"], publie: f.publie, lien: f.lien };
    return texte
      ? { ...base, ...communeTimes(texte, base.publie), ...sectorList(texte, false), ne_pas_boire: drinkSaid(f.titre, texte), ...cut(texte) }
      : { ...base, forme: "page", secteurs: [], secteurs_complets: false, ne_pas_boire: false, texte: "" };
  },
};

/**
 * Petite-Île's notices, its tag feed then each notice's page (`unePage`). A notice whose page is not read yet is said by
 * its title and link only (`forme` « page »).
 */
export const petiteIle = (cache: Cache, before: Avis[] | undefined, now = new Date(cache.time())) => unePage(PETITE_ILE_SITE, cache, before, now);

// The days of Les Avirons's sitemap: those of the notices of the last 60 days, the older ones left out (its notices of
// 2022-2024 are many, none since 18/11/2024).
const AVIRONS_DAYS = PETITE_ILE_DAYS;
// A slug about the tap water: « eau » (« d'eau » written « deau » or « d-eau »), the CISE named; never the electricity.
const AVIRONS_EAU = /(?:^|-)[dl]?-?eau(?:-|$)|(?:^|-)cise(?:-|$)/;
const AVIRONS_PAS = /electri|(?:^|-)edf(?:-|$)|piscine|recrut/;

/**
 * Les Avirons's sitemap: its articles (« /accueil/… ») about the water of the last 60 days, each with the day of its
 * last change and a title made of its address until its page is read (`parseAvironsPage`). The site has no feed.
 */
export function parseAvironsSitemap(xml: string, now: Date): { titre: string; lien: string; publie: string }[] {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].flatMap(([, u]) => {
    const lien = httpUrl(item(u, "loc"));
    const slug = /^https:\/\/www\.mairie-avirons\.fr\/accueil\/([a-z0-9-]+)$/.exec(lien ?? "")?.[1];
    const publie = new Date(item(u, "lastmod"));
    if (!lien || !slug || Number.isNaN(publie.getTime()) || !AVIRONS_EAU.test(slug) || AVIRONS_PAS.test(slug)) return [];
    if (now.getTime() - publie.getTime() >= AVIRONS_DAYS * 86_400_000) return [];
    const mots = slug.replace(/-+/g, " ").trim();
    return [{ titre: mots.charAt(0).toUpperCase() + mots.slice(1), lien, publie: publie.toISOString() }];
  }).sort((a, b) => b.publie.localeCompare(a.publie));
}

/** The title of one of Les Avirons's articles, from its page (its text is a Facebook post shown in a frame, not read). */
export function parseAvironsPage(html: string): string {
  return strip(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").replace(/\s+/g, " ").replace(/</g, "").trim();
}

const AVIRONS_SITE: ParPage = {
  nom: "Les Avirons",
  cle: "avis-eau:avirons:",
  liste: AVIRONS,
  parseListe: parseAvironsSitemap,
  parsePage: parseAvironsPage,
  // Its title and link only, the page's own title once read: the notice is in the Facebook post the page shows.
  avis: (f, titre) => ({ distributeur: "CISE Réunion, sur le site de la commune des Avirons", titre: titre ?? f.titre, communes: ["Les Avirons"], publie: f.publie, lien: f.lien, forme: "page", secteurs: [], secteurs_complets: false, ne_pas_boire: false, texte: "" }),
};

/** Les Avirons's notices: its sitemap, then each notice's page once for its title (`unePage`). */
export const avirons = (cache: Cache, before: Avis[] | undefined, now = new Date(cache.time())) => unePage(AVIRONS_SITE, cache, before, now);

/**
 * One feed's read. A feed that did not answer keeps the notices of the read before, with the hour of that read
 * (`lu_a`), and is said silent (`muet`): a failed read is never « no notice » (tools/injoignable.ts).
 */
export interface Flux {
  /** Its name as the pages say it, after « le site »: « de la CIREST », « des Eaux de La Possession ». */
  de: string;
  /** The page its notices are on, for « voir son site ». */
  site: string;
  avis: Avis[];
  muet?: true;
  /**
   * With `muet`: the site answered, and our read of what it publishes failed (cache.ts `illisible`), said apart from a
   * site that does not answer (01/12/2026).
   */
  illisible?: true;
  /** When the notices kept were read (« 24/10 10:00 »), when it is silent. */
  lu_a?: string;
  /** When it was read (ISO), when not with the others: Saint-Joseph's feed, read once an hour with its news. */
  lu_le?: string;
}

const PARTS: { de: string; site: string; load: (cache: Cache, before?: Avis[]) => Promise<Avis[] | { avis: Avis[]; lu_le: string }> }[] = [
  ...FEEDS.map((f) => ({ de: f.nom === "Eaux de La Possession" ? "des Eaux de La Possession" : `de ${f.nom}`, site: new URL(f.url).origin + "/", load: async () => parseRss(await getText(SOURCE.id, f.url, 12_000), f) })),
  { de: "de la CIREST", site: "https://www.cirest.fr/categorie/communique/communique-eau/", load: async () => parseCirest(await getJson<Post[]>(SOURCE.id, CIREST, 12_000)) },
  { de: "de La Créole", site: CREOLE.url, load: async () => parseCreole(await getText(SOURCE.id, CREOLE.url, 12_000)) },
  { de: "de la ville de Sainte-Marie", site: "https://www.ville-saintemarie.re/?s=CISE", load: async () => parseSainteMarie(await getJson<Post[]>(SOURCE.id, SAINTE_MARIE, 12_000)) },
  { de: "de la commune de Saint-Leu", site: "https://www.saintleu.re/?s=eau", load: async () => parseSaintLeu(await getJson<Post[]>(SOURCE.id, SAINT_LEU, 12_000)) },
  { de: "de la commune de Saint-Philippe", site: "https://saintphilippe.re/?s=eau", load: async () => parseSaintPhilippe(await getJson<Post[]>(SOURCE.id, SAINT_PHILIPPE, 12_000, COMMUNE)) },
  { de: "de la ville de Cilaos", site: "https://ville-cilaos.fr/?s=eau", load: async () => parseCilaos(await getJson<Post[]>(SOURCE.id, CILAOS, 12_000, COMMUNE)) },
  { de: "de la commune de Trois-Bassins", site: "https://trois-bassins.re/", load: async () => parseTroisBassins(await getText(SOURCE.id, TROIS_BASSINS, 12_000, COMMUNE)) },
  { de: "de la ville de Petite-Île", site: "https://www.petite-ile.re/taxonomy/term/301", load: (cache, before) => petiteIle(cache, before) },
  { de: "de la ville du Tampon", site: "https://letampon.fr/?s=sud%C3%A9au&post_type=actualites", load: async () => parseLeTampon(await getText(SOURCE.id, LE_TAMPON, 12_000, COMMUNE)) },
  { de: "de la ville de Saint-Joseph", site: "https://saintjoseph.re/", load: (cache) => saintJoseph(cache) },
  { de: "de la commune des Avirons", site: "https://www.mairie-avirons.fr/", load: (cache, before) => avirons(cache, before) },
];

/**
 * Each distributor's site, as the list of the sites that do not answer names it (sans-reponse.ts): its own name and its
 * own notices as what is missing, never the eleven sites' (21/11/2026: four rows with the source's name).
 */
export const HOTES_EAU = Object.fromEntries(PARTS.map((p) => {
  const nom = p.de.replace(/^(?:de la |des |de )/, "").replace(/^(ville|commune) /, (m) => m[0].toUpperCase() + m.slice(1));
  return [new URL(p.site).hostname.replace(/^www\./, ""), { nom, manque: `Avis ${p.de}\u00a0: coupures, travaux, eau non potable`, source: SOURCE.id }];
}));

// The sites these notices are read from, spaced with the other sources that read them (http.ts `sharedSite`).
sharedSite(SOURCE.id, ...FEEDS.map((f) => f.url), CIREST, CREOLE.url, SAINTE_MARIE, SAINT_LEU, SAINT_PHILIPPE, CILAOS, TROIS_BASSINS, PETITE_ILE, LE_TAMPON, SAINT_JOSEPH, AVIRONS);

const FLUX = "avis-eau:flux";

/**
 * Every feed's read, the notices of one that did not answer kept from the read before; throws only when all fail with
 * nothing kept. Read by the scheduled event only, once FRESH_SECONDS old (web/partagees.ts, web:coupures): the pages
 * and the tools serve its copy, however old, with its time, and ask the sites only when there is none (`islandRead`).
 * Read at the questions too before 21/11/2026, a copy older than FRESH_SECONDS was read again by each data center and
 * each isolate that wanted it: five pages read the eleven sites within ten seconds on 20/11/2026.
 */
export async function lecture(cache: Cache): Promise<Cached<Flux[]>> {
  return cache.islandRead<Flux[]>(FLUX, FRESH_SECONDS, async () => {
    const before = await cache.peek<Flux[]>(FLUX).catch(() => undefined);
    const parts = unlessSpent(await Promise.allSettled(PARTS.map((p) => p.load(cache, before?.value.find((f) => f.site === p.site)?.avis))));
    const flux = PARTS.map((p, i): Flux => {
      const r = parts[i];
      if (r.status === "fulfilled") return { de: p.de, site: p.site, ...(Array.isArray(r.value) ? { avis: r.value } : r.value) };
      console.error(`source ${SOURCE.id} indisponible (${p.site}):`, why(r.reason));
      const was = before?.value.find((f) => f.site === p.site);
      const kept = was?.avis.length ? was.avis : [];
      // The hour of the read that gave them: its own when it was not read with the others (`lu_le`).
      const unread = illisible(r.reason) && !outOfBudget(r.reason);
      return { de: p.de, site: p.site, avis: kept, muet: true, ...(unread && { illisible: true as const }), ...(kept.length ? { lu_a: was!.muet ? was!.lu_a : localTime(was!.lu_le ? new Date(was!.lu_le) : before!.fetchedAt) } : {}) };
    });
    if (parts.every((p) => p.status === "rejected") && !flux.some((f) => f.avis.length)) throw (parts[0] as PromiseRejectedResult).reason;
    return flux;
  });
}

/** Every notice of the feeds, those of a feed that did not answer kept from the read before (`lecture`). */
export async function avis(cache: Cache): Promise<Cached<Avis[]>> {
  const c = await lecture(cache);
  return { ...c, value: c.value.flatMap((f) => f.avis).sort((a, b) => b.publie.localeCompare(a.publie)) };
}
