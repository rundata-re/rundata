/**
 * What is happening on the island now, from its newsrooms: the headlines of the local media, the live blogs they run
 * on a day of mobilisation, a cyclone or an eruption, and the press releases of the prefecture. Headlines, the first
 * sentence and the link only, as a news aggregator does: the articles stay on the media's sites. The communes and places
 * an item names are those of its headline and its first sentence, the only text kept (the user's choice of 26/10/2026).
 * - Clicanoo (Le Journal de l'île), Freedom, Parallèle Sud: their RSS; Freedom's terms allow a link to its home page
 *   only, so its items link there (src/providers/accueils-medias.ts);
 * - Imaz Press and Témoignages: their Google News sitemap (Imaz Press keeps its RSS from robots); Imaz Press's live
 *   blogs (« l'actu en continu »), read from the article page, each entry with its time;
 * - Le Quotidien de La Réunion: its home page (no feed, and a sitemap without titles), the time to the minute only when
 *   it says « il y a N minutes »;
 * - the prefecture: the list of its press releases.
 * Linfo.re and Zinfos974 refuse automated readers: they are not read. Réunion La 1ère neither: France Télévisions'
 * terms forbid reading its sites by a program, its titles included (src/providers/autorisations.ts, MEDIAS).
 * The island's news only: France's and the world's, which some of these media carry too, are left out (`local`).
 * Everything is read in one go every few minutes and kept as one entry, so a question costs at most a dozen requests.
 */
import { type Cache, type Cached, illisible } from "../cache.js";
import { de } from "../articles.js";
import { getText, httpUrl, UA_RUNDATA } from "../http.js";
import gazetteer from "../places/gazetteer.js";
import { normalize } from "../places/resolve.js";
import { type SourceInfo, UpstreamError, why } from "../types.js";
import { ACCUEIL, ACCUEILS } from "./accueils-medias.js";
import { strip } from "./avis-eau.js";
import * as copie from "./prefecture-copie.js";
import { outOfBudget, unlessSpent } from "../budget.js";

/**
 * The media, by the name their items carry (`media`), their name in the credits and as a producer. One in SUSPENDUS is
 * neither read nor named as read, until it agrees in writing: taking it out of the set reads it again.
 */
export const MEDIAS = [
  { media: "Clicanoo", credit: "Clicanoo (Le Journal de l'île)", producteur: "Clicanoo" },
  { media: "Le Quotidien", credit: "Le Quotidien de La Réunion", producteur: "Le Quotidien de La Réunion" },
  { media: "Imaz Press", credit: "Imaz Press Réunion", producteur: "Imaz Press Réunion" },
  { media: "Freedom", credit: "Freedom", producteur: "Freedom" },
  { media: "Parallèle Sud", credit: "Parallèle Sud", producteur: "Parallèle Sud" },
  { media: "Témoignages", credit: "Témoignages", producteur: "Témoignages" },
] as const;

/**
 * Not read until they agree in writing. None now. Témoignages was not read from 02/11/2026: its robots.txt closes its
 * site to ClaudeBot (since 01/10/2026), its headlines end in the answers of AI assistants, and its legal notice asks
 * its prior agreement to reproduce its content. Read again with the written agreement of its newsroom of 06/11/2026:
 * its headlines with their time and a link to the article, on the site and in the connector's answers.
 */
export const SUSPENDUS: ReadonlySet<string> = new Set<string>();

/** The media read, in the list's order. */
export const LUS = MEDIAS.filter((m) => !SUSPENDUS.has(m.media));

export const SOURCES = {
  medias: {
    id: "medias_locaux",
    nom: `Titres des médias de La Réunion : ${LUS.map((m) => m.media).join(", ")}`,
    organisme: "Rédactions de La Réunion",
    licence: "Titres, première phrase quand le média la donne, et lien seulement\u00a0; les articles sont sur le site de chaque média",
    attribution: LUS.map((m) => m.credit).join(", "),
    url: "https://www.clicanoo.re/",
  },
  prefecture: {
    id: "prefecture_communiques",
    nom: "Communiqués de presse de la préfecture de La Réunion",
    organisme: "Préfecture de La Réunion",
    licence: "Licence Ouverte Etalab 2.0",
    attribution: "Préfecture de La Réunion",
    url: "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse",
  },
} satisfies Record<string, SourceInfo>;

const HEADERS = { "User-Agent": UA_RUNDATA };
export const FRESH_SECONDS = 5 * 60;
/** What is kept: the last three days. */
const KEEP_HOURS = 72;
const SUMMARY_MAX = 220;
/** What is read of a text, for its subjects and whether it is the island's: never kept past its first sentence. */
const BODY_MAX = 700;
/** Live blogs looked for among the newest articles of a medium that runs them. */
const LIVE_PAGES = 2;
const LIVE_HOURS = 18;

export interface Info {
  titre: string;
  /** The first sentence of the article, or of the live entry. */
  resume?: string;
  media: string;
  lien: string;
  /** ISO, UTC. */
  publie: string;
  /** False when the source gives the day only (the prefecture). */
  heure: boolean;
  /** An entry of a live blog. */
  direct?: boolean;
  communes: string[];
  /** The places named, besides the communes: « La Plaine des Cafres », « Trois Mares ». */
  lieux: string[];
  sujets: string[];
  /** The same story told by other media. */
  aussi?: { media: string; lien: string }[];
}

export interface Fil {
  infos: Info[];
  prefecture: Info[];
  /** The media that did not answer. */
  indisponible: string[];
  /**
   * Those of `indisponible` whose site answered but whose read failed (cache.ts `illisible`: a page of an unexpected
   * shape, an HTTP 4xx): said apart, never as a site that does not answer (01/12/2026). Absent from a copy of before.
   */
  illisibles?: string[];
  /** When the prefecture's list was last asked (ISO, UTC), answered or not: it is asked every 15 minutes only. */
  prefectureLue?: string;
  /**
   * When the list in `prefecture` was read (ISO, UTC). Older than `prefectureLue` when the site did not answer since:
   * the list is then the one read at that time, kept `PREFECTURE_KEPT_MS` at most.
   */
  prefectureReussie?: string;
  /**
   * When `infos` were read (ISO, UTC), set only while no medium answers since: they are then those of that reading, kept
   * rather than an empty list, each until it is KEEP_HOURS old.
   */
  mediasLus?: string;
}

// ---------------------------------------------------------------- text

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** Entities, twice over: Imaz Press encodes its titles twice (« &amp;eacute; »). */
function unescape(s: string): string {
  const once = (t: string) => t.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(n) && n !== 60 && n !== 62 ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? NAMED[e] ?? m;
  });
  return once(once(s));
}
// The named entities of French text, which the XML layer leaves for the HTML one.
const NAMED: Record<string, string> = {
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", auml: "ä", ccedil: "ç", icirc: "î", iuml: "ï",
  ocirc: "ô", ouml: "ö", ugrave: "ù", ucirc: "û", uuml: "ü", oelig: "œ", aelig: "æ", Eacute: "É", Egrave: "È", Ecirc: "Ê",
  Agrave: "À", Acirc: "Â", Ccedil: "Ç", Icirc: "Î", Ocirc: "Ô", Ucirc: "Û", OElig: "Œ", rsquo: "’", lsquo: "‘", ldquo: "“",
  rdquo: "”", laquo: "«", raquo: "»", hellip: "…", ndash: "–", mdash: "—", deg: "°", euro: "€", times: "×", bull: "•", middot: "·",
};

const cdata = (s: string) => s.replace(/^\s*<!\[CDATA\[/, "").replace(/\]\]>\s*$/, "");
/** Plain text, one line. */
export const plain = (s: string) => strip(unescape(cdata(s))).replace(/\s+/g, " ").trim();
const tag = (block: string, t: string) => new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`).exec(block)?.[1] ?? "";

/** The first sentence, cut at a word when long. */
export function firstSentence(text: string): string | undefined {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return undefined;
  const m = /^(.{40,}?[.!?…])(?:\s|$)/u.exec(t);
  const s = m ? m[1] : t;
  return s.length > SUMMARY_MAX ? `${s.slice(0, SUMMARY_MAX - 1).replace(/\s+\S*$/, "")}…` : s;
}

/**
 * The quote that opens a text and the first sentence after it: what tells where the news is (`local`), when the text opens on someone's
 * words (Clicanoo, 23/11/2026: « Il faut faire de la pédagogie sur ce dossier. » before « …le vice-président du
 * Département délégué à l'eau… », the island's news left out). What is shown stays the first sentence.
 */
export function chapeau(text: string): string | undefined {
  const t = text.replace(/\s+/g, " ").trim();
  const q = /^[«“"][^»”"]{1,300}[»”"]\s*/u.exec(t);
  if (!q || t.length <= q[0].length) return firstSentence(t);
  // The quote too: one that says the island (« La Réunion mérite mieux ») still tells it.
  return `${q[0].trim()} ${firstSentence(t.slice(q[0].length)) ?? ""}`.trim();
}

/**
 * A text without the section a medium puts before it in capitals (06/11/2026: « LIBRE EXPRESSION Sous le bruit… »,
 * « KWAFÉ ZORDI Alors que… »): a run of words in capitals followed by a word that starts a sentence. Only when the run
 * holds 8 capitals or more, so that acronyms that start the text stay (« EDF Réunion annonce… », « CGTR FO Les… »).
 */
export function sansRubrique(text: string): string {
  const m = /^((?:[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'’-]+\s+)+)(?=[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ])/u.exec(text);
  return m && m[1].replace(/[^A-ZÀ-ÖØ-Þ]/gu, "").length >= 8 ? text.slice(m[1].length) : text;
}

// ---------------------------------------------------------------- places and subjects

interface Name {
  words: string[];
  /** The words that must be capitalised in the text (proper nouns), so that « la source » is not La Source. */
  caps: boolean[];
  nom: string;
  communes: string[];
  commune: boolean;
  /** The word before it must be this (« Le Port », « La Rivière »). */
  before?: RegExp;
  /** The word after it must not be this (« Saint-Pierre-et-Miquelon », « La Rivière des Galets »). */
  notAfter?: RegExp;
}

// Names the news uses that the gazetteer has otherwise or not at all.
const ALIASES: { nom: string; commune: string; before?: RegExp; notAfter?: RegExp }[] = [
  { nom: "Saint-Gilles", commune: "Saint-Paul" },
  { nom: "Hermitage", commune: "Saint-Paul" },
  { nom: "Gillot", commune: "Sainte-Marie" },
  { nom: "Rivière Saint-Louis", commune: "Saint-Louis" },
  { nom: "La Rivière", commune: "Saint-Louis", before: /^la$/i, notAfter: /^(?:des|du|de|d|saint)$/i },
];

// Places of the gazetteer whose name is also a common word or a name found elsewhere.
const VAGUE = new Set([
  "abondance", "bagatelle", "bellevue", "bloc", "bretagne", "cafes", "canots", "cape", "carosse", "chapelle", "confiance", "convenance",
  "corniche", "cratere", "croisee", "croix", "decouverte", "delices", "eperon", "foret", "glaciere", "guillaume", "hangar", "jacques",
  "jardins", "lambert", "liberte", "marine", "mare", "mimosas", "monaco", "montagne", "nouvelle", "orangers", "orchidees", "partage",
  "patelin", "pause", "plaine", "plateforme", "portail", "prima", "providence", "quais", "quatorzieme", "refuge", "rennaissance",
  "reserve", "ressource", "riviere", "savanna", "serre", "source", "stella", "tapage", "trinite", "verger", "bel air", "centre ville",
  "mon repos", "petit paris", "village", "quartier", "ravine",
]);
const SMALL = new Set(["de", "des", "du", "d", "la", "le", "les", "l", "et", "a", "aux", "en", "sur", "sous"]);
const deaccent = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
const wordsOf = (s: string) => deaccent(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

let INDEX: Map<string, Name[]> | undefined;
function index(): Map<string, Name[]> {
  if (INDEX) return INDEX;
  const by = new Map<string, Name>();
  for (const p of gazetteer.places as { nom: string; type: string; commune: string }[]) {
    if (!["commune", "quartier", "localite", "lieu_dit", "plage", "port"].includes(p.type)) continue;
    add(p.nom, p.commune, p.type === "commune");
  }
  for (const a of ALIASES) add(a.nom, a.commune, false, a);
  function add(nom: string, commune: string, isCommune: boolean, extra: { before?: RegExp; notAfter?: RegExp } = {}) {
    let words = wordsOf(nom);
    // Without the article, and without « Cité » (« Cité Canabady » is Canabady in the news).
    while (words.length > 1 && /^(le|la|les|l|cite)$/i.test(words[0])) words = words.slice(1);
    const key = words.join(" ").toLowerCase();
    if (!key || (!isCommune && !extra.before && (VAGUE.has(key) || (words.length === 1 && key.length < 6)))) return;
    const old = by.get(key);
    if (old) {
      if (!old.communes.includes(commune)) old.communes.push(commune);
      old.commune ||= isCommune;
      return;
    }
    by.set(key, {
      words: words.map((w) => w.toLowerCase()),
      caps: words.map((w) => !SMALL.has(w.toLowerCase())),
      nom,
      communes: [commune],
      commune: isCommune,
      before: key === "port" ? /^(?:le|au|du)$/i : extra.before,
      notAfter: key === "saint pierre" ? /^et$/i : extra.notAfter,
    });
  }
  INDEX = new Map();
  for (const n of by.values()) {
    const list = INDEX.get(n.words[0]) ?? [];
    list.push(n);
    INDEX.set(n.words[0], list);
  }
  return INDEX;
}

const isCap = (w: string) => /^\p{Lu}/u.test(w);

/** The names a text gives of the island's places, each with its commune(s). */
function hits(text: string): Map<string, { communes: string[]; commune: boolean }> {
  const words = wordsOf(text.replace(/\bSte?\b\.?(?=[\s-]\p{Lu})/gu, (m) => (m.startsWith("Ste") ? "Sainte" : "Saint")));
  const lower = words.map((w) => w.toLowerCase());
  const out = new Map<string, { communes: string[]; commune: boolean }>();
  const idx = index();
  for (let i = 0; i < words.length; i++) {
    const cands = idx.get(lower[i]);
    if (!cands) continue;
    for (const n of cands) {
      if (i + n.words.length > words.length) continue;
      let ok = true;
      for (let k = 0; k < n.words.length && ok; k++) {
        const w = words[i + k];
        ok = lower[i + k] === n.words[k] && (!n.caps[k] || isCap(w));
      }
      if (ok && n.before && !(i > 0 && n.before.test(words[i - 1]))) ok = false;
      if (ok && n.notAfter && i + n.words.length < words.length && n.notAfter.test(words[i + n.words.length])) ok = false;
      if (!ok) continue;
      out.set(n.nom, { communes: n.communes, commune: n.commune });
    }
  }
  return out;
}

/**
 * The communes a headline opens on, before its colon (« Saint-Denis : », « Saint-Pierre / Le Tampon : », « Saint-Gilles : »
 * for Saint-Paul), when what comes before it is only names of the island's places; else undefined.
 */
export function communesEnTete(titre: string): string[] | undefined {
  const m = /^([^:]{2,60}?)[\s\u00a0]*:\s/u.exec(titre);
  if (!m) return undefined;
  const found = hits(m[1]);
  if (!found.size) return undefined;
  const bare = (t: string) => ` ${normalize(t).replace(/\b(?:le|la|les|l)\b/g, " ").replace(/\s+/g, " ").trim()} `;
  let rest = bare(m[1].replace(/\bSte?\b\.?(?=[\s-]\p{Lu})/gu, (x) => (x.startsWith("Ste") ? "Sainte" : "Saint")));
  for (const nom of found.keys()) rest = rest.split(bare(nom)).join(" ");
  return /^(?:[\s/&,-]|\bet\b)*$/.test(rest) ? places(found).communes : undefined;
}

/** The communes and places a text names, by their gazetteer names (« St-Pierre » too); a commune is named for its places. */
export function placesIn(text: string): { communes: string[]; lieux: string[] } {
  return places(hits(text));
}

/**
 * The communes and places of the names found. A name of several communes (« Bois de Nèfles », at Saint-Paul and at
 * Saint-Denis) goes to those of them the text names, when it names one: « rue Bois-de-Nèfles » at Saint-Denis is not
 * Saint-Paul (21/11/2026). `only`: the communes kept, the others' places left out too.
 */
function places(found: ReturnType<typeof hits>, only?: Set<string>): { communes: string[]; lieux: string[] } {
  const communes = new Set<string>();
  const lieux = new Set<string>();
  const self = (nom: string, h: { communes: string[] }) => h.communes.filter((c) => normalize(c) === normalize(nom));
  const said = new Set([...found].flatMap(([nom, h]) => (h.commune ? self(nom, h) : [])));
  for (const [nom, h] of found) {
    let cs = h.commune && self(nom, h).length ? self(nom, h) : h.communes;
    if (cs.length > 1 && cs.some((c) => said.has(c))) cs = cs.filter((c) => said.has(c));
    if (only) cs = cs.filter((c) => only.has(c));
    if (!cs.length) continue;
    for (const c of cs) communes.add(c);
    if (!h.commune) lieux.add(nom);
  }
  // « Saint-Gilles-les-Bains » says « Saint-Gilles » once.
  const named = [...lieux];
  return { communes: [...communes], lieux: named.filter((l) => !named.some((o) => o !== l && normalize(o).startsWith(normalize(l)))) };
}

// The weather's own words; « vigilance » apart, as the volcano has its phase of vigilance too (ORSEC Volcan).
// Not EDF's « Météo de l'électricité », the state of its network (Freedom, 23/12/2026).
const WEATHER = String.raw`meteo\w*(?! de l electricite\b)|pluies?(?! de (?:medailles?|buts|critiques|records|cadeaux)\b)|orages?|cyclon\w*|tempete|depression tropicale|houle|vents? forts?|inondation\w*|crues?`;
const WEATHER_WORD = new RegExp(`\\b(?:${WEATHER})\\b`);

// « Mobilisation » in the sense of a strike or a blockade, not money, firms or means set to work: « une mobilisation
// financière remarquable » (a town's renovation), « les PSAD mobilisent les entreprises », « Saint-André mobilise 84%
// des financements » (20/11/2026). A word of these within the two words after it, or a figure right after it, leaves it
// out; « la mobilisation du 24 octobre » keeps it, its figure coming a word later. Real ones seldom say who marches
// (« Mobilisation du 24 octobre : ce qui est prévu »), so the word is not asked to come with a union or a strike.
// Nor a cause people rally to: « Monique Orphé salue la mobilisation contre les violences intrafamiliales » (Freedom,
// 26/11/2026), « une mobilisation pour la recherche ». « Contre », « pour », « en faveur de » or « autour de » leave it
// out unless a protest's own cause follows (« contre la vie chère », « pour les salaires ») or a date (« pour le 5
// décembre »); a word of the streets in the lead (MOBILISES) still says it whatever the cause.
// Nor who it gathers: « une importante mobilisation réunissant parents et enseignants » (a college's lead, seen in the
// tool on 26/11/2026) is people rallying to a cause; « réunissant », « rassemblant » or « regroupant » leave it out unless
// a protest's cause or a figure follows within six words (« réunissant 3 000 personnes », « … contre la réforme »).
const LUTTES = String.raw`vie chere|salaires?|retraites?|reformes?|prix|carburants?|licenciements?|fermetures?|lois?|projets? de loi|octroi de mer|pouvoir d achat`;
const LUTTE = String.raw`${LUTTES}|\d`;
// Nor a budget's cause named before it, anywhere: « Budget 2027 : une première victoire pour les Missions Locales de La
// Réunion, mais « la mobilisation continue » » (Freedom, 03/12/2026, the State's budget), unless a protest's cause follows
// (« Budget 2027 : mobilisation contre la réforme des retraites ») or a word of the streets says it (MOBILISES).
const ARGENT = String.raw`budget\w*|loi de finances|financ\w*|subventions?|dotations?|fonds`;
const CAUSE = String.raw`(?= (?:\w+ ){0,2}?(?:contre|pour|en faveur d\w*|autour d\w*) (?:(?:la|le|les|l|des|du|de) )?(?:${LUTTE})\b)`;
// « Mobilisé » and « se mobiliser » say a protest for a group of the streets right before the word (« Les agriculteurs
// mobilisés », « les agents de la mairie se mobilisent »), before a protest's own cause (« Le CHU mobilisé face aux
// suppressions de postes »; « Vie chère : … se mobilisent ») or before a place (« mobilisés devant la préfecture »). Anyone else is at work: « La Civis
// mobilisée face aux défis de l'habitat » (Imaz Press, 17/12/2026), « les acteurs mobilisés face aux enjeux de 2027 » (the
// prefecture, the same day), « 80 pompiers mobilisés ». The police called out for a night is unrest (« 400 policiers et
// gendarmes mobilisés la nuit dernière », 24/10/2026). The noun says it but of those at work (« mobilisation des services
// de l'État », « la mobilisation des sapeurs-pompiers » the SDIS thanks for Christmas, Freedom, 27/12/2026), unless a
// protest's cause follows (« mobilisation des sapeurs-pompiers contre la réforme des retraites ») or, for the
// firefighters, a day (« Mobilisation des pompiers lundi »).
const SOCIAL = String.raw`${LUTTES}|suppressions? (?:de |d )?(?:postes?|emplois?)|plans? (?:social|sociaux)|effectifs?`;
// The cause right after « face à », « contre » or « pour », its article and one word of more or less between them (« face à la
// baisse des prix », « contre la menace de fermetures »), never read further on in the headline: « Mobilisation face au
// cyclone : fermetures d'écoles », « face à la dengue : manque de moyens dénoncé ».
const ARTICLE = String.raw`(?:(?:la|le|les|l|des|du|de|une?|ce|cette|ces|leurs?) )?(?:(?:nouvelles?|nouveaux?|prochaines?|futures?|futurs?) )?`;
const NOMME = String.raw`${ARTICLE}(?:(?:hausses?|baisses?|augmentations?|flambee|gel|recul|risques?|menaces?|vagues?|annonces?|manque|penurie) (?:de la |de l |des |du |de |d ))?`;
// A day of a cyclone, of heavy rain or of an epidemic, named anywhere in the text: who rallies then repairs or helps.
const CRISE = String.raw`cyclon\w*|tempetes?|depression tropicale|(?:fortes|grosses) pluies|pluies (?:diluviennes|torrentielles)|intemperies|inondations?|epidemi\w*|dengue|chikungunya|covid\w*|grippe|leptospirose`;
const HORS_CRISE = String.raw`(?<!\b(?:${CRISE})\b.*)(?!.*\b(?:${CRISE})\b)`;
// Who runs the water and the power, as the site names them (eau/distributeurs.ts).
const EXPLOITANTS = String.raw`runeo|cise|sudeau|veolia|saur|edf`;
// What a protest is also about, after the noun only (« mobilisation contre le manque d'enseignants », « face aux coupures
// d'eau »): « les équipes mobilisées face aux coupures d'eau » are at work. Never an illness, an attack, a cyclone, a
// shark nor a cause of charity (« contre la précarité », « face au manque de sang »). `COLERES` after « pour » too;
// `REFUS` what people stand against, « pour » being the wish for it (« pour le projet de route », « pour la fusion des clubs »).
const COLERES = String.raw`(?:(?:manque|penurie) (?:de |d )(?:moyens|enseignants?|professeurs?|profs?|aesh|personnels?|soignants?|infirmier\w*|medecins?|agents?|postes?|effectifs?|places?|bus|logements?)|conditions de travail)\b${HORS_CRISE}`;
const REFUS = String.raw`(?:coupures? d eau\b(?<!^(?:${EXPLOITANTS})\b.*)|(?:concurrence|projets? (?:de |d )(?:la |l |une? )?(?:carriere|incinerat\w*|decharge|usine|centrale|centre d enfouissement|construction|lotissement|route|antennes?|eoliennes?|fusion|privatisation)|privatisations?|fusion|expulsions?|demolitions?|austerite|coupes budgetaires|tarifs?|taxes?|impots?|loyers?|tereos|gouvernement)\b)${HORS_CRISE}`;
const GROUPE = String.raw`(?:(?:agriculteurs?|eleveurs?|planteurs?|rhumiers?|pecheurs?|transporteurs?|routiers?|taxis?|chauffeurs?|ambulanciers?|dockers?|eboueurs?|postiers?|salarie\w*|employe\w*|ouvrier\w*|personnels?|soignant\w*|infirmier\w*|medecins?|enseignant\w*|professeurs?|profs?|aesh|etudiant\w*|lyceen\w*|eleves?|parents?|retraites|avocat\w*|commercants?|artisans?|forains?|intermittents?|syndicats?|syndicalistes?|collectifs?|militant\w*|opposant\w*|habitants?|riverains?|usagers?)|(?<!\d )agents?(?! de l etat\b))(?: (?:de|du|des|d)(?: \w+){1,6}?)?(?: (?:reunionnais\w*|routiers|hospitaliers|municipaux|territoriaux|independants|en colere))?`;
const ETAT_VERBE = String.raw`(?: (?:est|sont|reste|restent|se|s est|se sont|toujours|encore|deja|fortement))*`;
const POUR_QUOI = String.raw`(?:(?: \w+){0,2}? (?:contre|pour|en faveur d\w*|autour d\w*) (?:(?:la|le|les|l|des|du|de) )?(?:${SOCIAL})| face (?:a|aux?) ${NOMME}(?:${SOCIAL})| devant)\b`;
const MOBILISE = String.raw`mobilis(?!ations?\b)\w*(?:(?<=\b${GROUPE}${ETAT_VERBE} mobilis\w*)|(?=${POUR_QUOI})|(?<=\b(?:vie chere|pouvoir d achat|salaires?|retraites?|licenciements?|suppressions? (?:de |d )?(?:postes?|emplois?))\b.* mobilis\w*)|(?<=\b(?:policiers?|gendarmes?)${ETAT_VERBE} mobilis\w*)(?= (?:\w+ ){0,2}?nuit\b))`;
const AU_TRAVAIL = String.raw`(?:services|acteurs|partenaires|forces|secours|equipes|moyens|benevoles|civis|cinor|tco|casud|cirest|territoire de l ouest|intercommunalites?|collectivites?|region|departement|conseil (?:regional|departemental|municipal|communautaire)|mairies?|villes?|communes?|municipalites?|prefecture|sous prefecture|etat|rectorat|academie|ars|agence regionale de sante|chu|sdis|caf|${EXPLOITANTS}|croix rouge|protection civile|(?:sapeurs )?pompiers(?! (?:\w+ ){0,2}?(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b))`;
// Nor a trouble it faces: « l'OCOI appelle à une mobilisation face à la recrudescence des cyberattaques » (Freedom,
// 31/12/2026), « des médecins face à la dengue », whoever faces it, as after « contre » and « pour ». A protest's cause
// (« face à la baisse des prix »), an authority or a place to stand before (« face à la préfecture ») keeps it.
const EN_FACE = String.raw`(?:sous )?prefectures?|mairies?|hotel de ville|conseil|region|departement|rectorat|academie|tribunal|cour d appel|palais|assemblee|gouvernement|etat(?! d)|ministeres?|ministres?|prefet|president|maires?|direction|patronat|siege|locaux|depot|usine|commissariat|gendarmerie|chambre d agriculture`;
const MOBILISATION_NOM = String.raw`mobilisations?\b(?! (?:(?:generale|exceptionnelle|totale|forte|importante) )?(?:de la|de l|des|du|de|d) ${AU_TRAVAIL}\b(?! (?:\w+ ){0,4}?(?:${SOCIAL})\b${HORS_CRISE}))(?! (?:\w+ ){0,6}?face (?:a|aux?) (?!(?:(?:la|le|les|l) )?(?:${EN_FACE})\b|${NOMME}(?:(?:${SOCIAL})\b|${COLERES}|${REFUS})))`;
const MOBILISATION = String.raw`(?:${MOBILISE}|${MOBILISATION_NOM})(?:(?<!\b(?:${ARGENT})\b.*\bmobilis\w*)|${CAUSE})(?! (?:\w+ ){0,2}?(?:financ\w*|entreprises?|moyens|fonds|credits?|euros?|millions?|milliards?|ressources|budget\w*)\b)(?! \d)(?! (?:\w+ ){0,2}?contre (?!${NOMME}(?:(?:${LUTTE}|${SOCIAL})\b|${COLERES}|${REFUS})))(?! (?:\w+ ){0,2}?(?:pour|en faveur d\w*|autour d\w*) (?!${NOMME}(?:(?:${LUTTE}|${SOCIAL})\b|${COLERES})))(?! (?:reunissant|rassemblant|regroupant)\b(?! (?:\w+ ){0,6}?(?:${LUTTE})\b))`;

// An accident of the road, not « un accident vasculaire cérébral » nor a day « sans accident » at work (Freedom, 29/10/2026:
// two articles on health and safety at work under « routes et circulation »). On normalised text.
export const ACCIDENT = String.raw`(?<!sans )accidents?(?! (?:vasculaires?|cardiaques?|domestiques?|du travail|de travail|de parcours)\b)`;
/** Traffic on the roads, not of drugs or weapons (« le trafic de drogue démantelé »). On normalised text. */
export const TRAFIC = String.raw`trafic(?! (?:de |d )?(?:drogues?|stupefiants?|cocaine|cannabis|zamal|armes?|influence|migrants?|especes)\b)`;

// A road's barrage, not a dam's nor football's play-offs (« cinq clubs menacés par les barrages, le maintien se joue ce
// dimanche », Le Quotidien, 21/11/2026, under « manifestations et blocages »). On normalised text.
const BARRAGE = String.raw`(?<!(?:menace\w* par les|menaces? de|matchs? de|match d|places? de|tour de|finale de|qualifi\w* pour les|disputer les|jouer les|en) )barrages?(?! (?:de takamaka|hydro\w*|d irrigation|d accession|de (?:montee|maintien|relegation|promotion)|aller|retour)\b)`;
// A gathering, not a party: « le Rassemblement national », « le Rassemblement réunionnais » (Clicanoo, 22/11/2026).
// Nor a gathering of all ages, a party or a game: « un rassemblement intergénérationnel organisé dans le quartier du
// Chaudron » (Freedom, 26/11/2026, a day against violence in families, under « manifestations et blocages »).
// Nor gatherings named as a kind, « de » with no article before them: « des missions de secours lors de rassemblements »
// (Freedom, 06/12/2026, the civil protection's volunteers), « un espace de rassemblement », « un point de rassemblement ».
// One that happens has its article or its number: « un rassemblement devant la préfecture », « de nouveaux
// rassemblements », « plusieurs rassemblements prévus ».
// Nor the wish to bring people together: « Emmanuel Ranganayaguy mise sur le rassemblement » (Le Quotidien, 29/12/2026),
// « sous le signe du rassemblement »; a day or a place after it makes it one that happens.
const FIGURE = String.raw`(?:mis(?:e|es|ent|er|ait|ant|ons)|pari(?:e|es|ent|er|ait|ant)) sur (?:le|un)|(?:cartes?|signe|esprit|message) du`;
const RENDEZ_VOUS = String.raw`devant|prevue?s?|demain|ce soir|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|du \d+`;
const RASSEMBLEMENT = String.raw`(?<!\bd(?:e)? )(?:(?<!\b(?:${FIGURE}) )|(?=rassemblement (?:\w+ ){0,3}?(?:${RENDEZ_VOUS})\b))rassemblement\w*(?! (?:national|reunionnais|pour la republique|intergeneration\w*|festi\w*|familia\w*|convivia\w*|sporti\w*|culturel\w*)\b)`;
// A riot only named, not one that happens: « une nouvelle garantie émeute obligatoire dans les contrats d'assurance » (Imaz
// Press, 30/12/2026), « loi anti-émeutes », « 35 ans après les émeutes », « les émeutes de 1991 ». These words only: in
// doubt a riot is told (« Émeutes à Saint-Louis : les commerçants veulent être indemnisés »), as with a word of the hour.
const EMEUTE_NOMMEE = /\b(?:(?:garanties?|assurances?|risques?)(?: anti| contre les)?|loi(?: \w+)? (?:anti|contre les|sur les)|ans apres(?: les| l)?) emeutes?\b/g;
const EMEUTE_DATEE = /\bemeutes? (?:du \w+ )?(?:de|en) (?:(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre) )?((?:19|20)\d\d)\b/g;
const HEURE = /\b(?:nuit|hier|matin|soir|aujourd hui|a nouveau|en cours|embras\w*|eclat\w*)\b/;
/** A normalised text without the riots it only names. The year is read at each call: a Worker has no clock when it loads. */
function sansEmeuteNommee(t: string): string {
  if (!t.includes("emeute") || HEURE.test(t)) return t;
  const annee = new Date().getUTCFullYear();
  return t.replace(EMEUTE_NOMMEE, ",").replace(EMEUTE_DATEE, (m, a) => (Number(a) < annee ? "," : m));
}
// People stuck somewhere are no blockade: « plusieurs personnes, dont un enfant de 4 ans, bloquées plus de 30 minutes dans
// un ascenseur » (Freedom, 01/01/2027), walkers on a path or in a ravine, a family the water surrounds. Said of a lift or
// a cabin, or of persons (never drivers, held up by a barrage too) in a closed or wild place, with no word of a road or
// an access between them and no one named as blocking them (« par des agriculteurs »). In doubt « bloqué » stays a blockade.
const VOIE = String.raw`routes?|rn|rue|rues|boulevards?|avenues?|chemins?|voies?|ronds? points?|carrefours?|ponts?|radiers?|echangeurs?|acces|circulation|trafic|axes?|entrees?|ports?|depots?|sites?|usines?|barrages?|automobilistes|conducteurs|usagers|transporteurs|camions?|tracteurs?`;
const MOTS = (n: number) => String.raw`(?: (?!(?:${VOIE}|par)\b)\w+){0,${n}}?`;
const CABINE = String.raw`(?:ascenseurs?(?! social)|monte charges?|telepheriques?|telecabines?|cabines?|nacelles?)`;
const PERSONNES = String.raw`(?:personnes?|enfants?|bebes?|fillettes?|garcons?|ados?|adolescente?s?|jeunes?|hommes?|femmes?|familles?|couples?|touristes?|vacanciers?|visiteurs?|habitants?|occupants?|passager\w*|randonneu\w*|promeneu\w*|marcheu\w*|traileu\w*|grimpeu\w*|\w+genaires?|trentenaires?)`;
const LIEU_CLOS = String.raw`(?:(?:dans|sur) (?:une?|la|le|l|les|des|leurs?|sa|son) (?:voitures?|vehicules?|habitacle|sentiers?|grottes?|falaises?|remparts?|paroi|arbres?|toits?|canyon|(?:ravine|riviere)(?! (?:des?|du|d|a|st|saint|sainte|blanche|creuse)\b))|dans une (?:ravine|riviere)|en (?:pleine )?(?:falaise|montagne|ravine|mer))\b(?!(?: \w+){0,6}? (?:${VOIE})\b)`;
const EAUX = String.raw`par (?:(?:la|les|l|une) )?(?:montee des eaux|crue|eaux|inondations?)\b`;
// Who or what may follow « par »: the rescue and the weather, never who blocks.
const SANS_AUTEUR = String.raw`(?!${MOTS(6)} par (?!(?:(?:la|le|les|l|des|un|une|du|leurs?) )?(?:pompiers|sapeurs|secours|sauveteurs|secouristes|gendarmes?|policiers|pghm|helicoptere|technicien|panne|coupure|montee|crue|eaux|pluies?|inondations?|nuit|brouillard)\b))`;
const COINCES = new RegExp(String.raw`\b(?:(?<=\b${CABINE}${MOTS(8)} ${PERSONNES}${MOTS(5)} |\bascenseurs?${MOTS(3)} )bloquee?s?\b${SANS_AUTEUR}|bloquee?s?\b(?=${MOTS(7)} (?:dans|en) (?:(?:une?|la|le|l|les|des|cet|cette) )?${CABINE}\b)${SANS_AUTEUR}|(?<=\b${PERSONNES}${MOTS(8)} )bloquee?s?\b(?:(?=${MOTS(6)} ${LIEU_CLOS})${SANS_AUTEUR}|(?= ${EAUX})))`, "g");
// The rest of the article on them (« les occupants sont restés bloqués une heure »): not a road's nor a driver's.
const ENCORE_COINCES = new RegExp(String.raw`(?<!\b(?:${VOIE})\b(?: \w+){0,6} )\bbloquee?s?\b(?!${MOTS(4)} (?:${VOIE})\b)${SANS_AUTEUR}`, "g");
/** A text's sentences, normalised, without the « bloqué » said of people stuck in it. */
function sansCoinces(textes: string[]): string[] {
  if (!textes.some((t) => t.includes("bloque"))) return textes;
  const sans = textes.map((t) => t.replace(COINCES, ","));
  return sans.some((t, i) => t !== textes[i]) ? sans.map((t) => t.replace(ENCORE_COINCES, ",")) : textes;
}

// The words that say people in the streets or roads blocked wherever they are in the lead; « mobilisation » alone says
// it in the headline only: « Cette mobilisation s'inscrivait dans le cadre du 37e anniversaire de la Convention
// internationale des droits de l'enfant » (Freedom, 22/11/2026, 700 children at a day on their rights in Bras-Panon).
// « Manifestation » the noun is also a day put on (« une manifestation organisée par la direction du Pôle santé publique de
// la municipalité », Freedom, 29/11/2026) and a hall's name (« la Halle des manifestations du Port »): the noun says it
// in the headline only, as « mobilisation »; its marchers (« manifestants ») and « manifester » wherever they are.
const MANIFESTATION = String.raw`(?<!halle des )manifestations?`;
const MOBILISES = String.raw`${BARRAGE}|blocages?|bloqu\w*|(?<!halle des )manifest(?!(?:ations?|ante?)\b)\w*|gilets? jaunes?|${RASSEMBLEMENT}|greve\w*|grevistes?|cortege|violences urbaines|couvre feu|emeute\w*|affrontement\w*`;
const MOBILISES_RE = new RegExp(String.raw`\b(?:${MOBILISES})\b`);
// One marcher in a lead is a person (« une vidéo montrant l'interpellation d'une manifestante », Parallèle Sud,
// 15/12/2026): the singular says it in the headline only.
const MOBILISATION_RE = new RegExp(String.raw`\b(?:${MANIFESTATION}|manifestante?|${MOBILISATION})\b`);

// What a court judged is over: « la manifestante interpellée écope de 10 mois d'emprisonnement » (Imaz Press, 17/12/2026,
// « mobilisation en cours » above it). In a headline it makes the whole article a trial's, in a sentence of the lead that
// sentence: only what goes on in the streets says it then (EN_COURS). On the text as written, in lower case: « condamné »
// is a court's, « le préfet condamne les blocages » is not, and « jugé dangereux » is an opinion.
const JUSTICE = new RegExp(String.raw`(?<![\p{L}])(?:écop(?:e|ent|é|ée|és|ées|er|era)|condamnée?s?|relaxée?s?|relaxe|acquitt\p{L}*|jugée?s?(?=\s*(?:$|[.,:;!?»]|(?:pour|en|au|à|ce|cet|cette|après|devant|hier|aujourd['’]hui|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|coupables?)(?![\p{L}])))|(?:avec|de) sursis|sursis probatoire|(?:mois|ans?) (?:de prison|ferme|d['’]emprisonnement)|prison ferme|peines? de prison|échapp\p{L}* à la prison|comparutions?|compara(?:î|i)(?:t|tra|tront|ssent)|procès)(?![\p{L}])`, "u");
const EN_COURS = new RegExp(String.raw`\b(?:${RASSEMBLEMENT}|greve\w*|manifeste(?:nt|r|ront|ra)?|bloquent|bloquera\w*|(?:est|sont|reste|restent|toujours|encore|routes?|rue|acces|circulation) bloque\w*|(?:${BARRAGE}|blocages?|manifestations?|mobilisations?)(?: \w+){0,2}? (?:en cours|maintenue?s?|toujours|filtrants?|se poursui\w*|continu\w*|prevue?s?|devant)|mobilis\w* devant)\b`);
const phrases = (s: string) => s.split(/(?<=[.!?…])\s+/);
/** Whether a headline and its lead say people in the streets or roads blocked, now or that day: a headline alone, else a sentence of the lead. */
function dansLaRue(text: string, titre = text): boolean {
  if (JUSTICE.test(titre.toLowerCase())) return EN_COURS.test(normalize(text));
  const suite = phrases(text.startsWith(titre) ? text.slice(titre.length) : text);
  const [t, ...reste] = sansCoinces([titre, ...suite].map((p) => sansEmeuteNommee(normalize(p))));
  if (MOBILISES_RE.test(t) || MOBILISATION_RE.test(t)) return true;
  return reste.some((p, i) => (JUSTICE.test(suite[i].toLowerCase()) ? EN_COURS : MOBILISES_RE).test(p));
}

/** The subjects, for the questions people ask on a day like this. */
export const SUJETS: { id: string; nom: string; re: RegExp }[] = [
  { id: "mobilisation", nom: "manifestations et blocages", re: new RegExp(String.raw`\b(?:${MOBILISES}|${MANIFESTATION}|manifestante?|${MOBILISATION})\b`) },
  { id: "route", nom: "routes et circulation", re: new RegExp(String.raw`\b(?:routes?|circulation|${TRAFIC}|bouchons?|embouteillage\w*|${ACCIDENT}|rn ?\d+|quatre voies|littoral|basculement|radiers?|deviation|chaussee|inforoutes?)\b`) },
  // « Vigilance » with its colour or a word of the weather only: « le CROS prône la vigilance » is no weather (24/10/2026).
  { id: "meteo", nom: "météo et cyclones", re: new RegExp(`\\b(?:${WEATHER}|vigilance (?:jaune|orange|rouge|violette|meteo\\w*|cyclon\\w*|fortes?)|alerte cyclonique)\\b`) },
  { id: "volcan", nom: "volcan et séismes", re: /\b(?:volcan\w*|eruption\w*(?! (?:de joie|cutanee)\b)|fournaise|dolomieu|seisme\w*|sismi\w*|enclos)\b/ },
  // Not a lift nor a vehicle « en panne » (Freedom, 01/01/2027).
  { id: "eau", nom: "eau et électricité", re: /\b(?:eau potable|coupures?(?! de presse\b)|robinet|citernes?|secheresse|ne buvez pas|ne pas boire|edf|electricite|delestage\w*|(?<!\b(?:ascenseurs?|voitures?|vehicules?|camions?|bus)(?: (?:est|sont|tombee?s?|restent|restee?s?|toujours)){0,3} en )pannes?(?! (?:d |de l |des )ascenseurs?\b))\b/ },
  // Not « une enquête publique » nor « le tribunal administratif », procedures of a project, not crimes (19/11/2026).
  { id: "securite", nom: "faits divers et sécurité", re: /\b(?:incendi\w*|feux(?! d artifices?\b)|police\w*|gendarm\w*|interpell\w*|tribunal(?! administratif)|proces|agression\w*|vols?(?! (?:vers|pour|directs?|reguliers?|d air)\b)|meurtre\w*|enquete(?! publique)|secours|pompiers|braconnage)\b/ },
  { id: "sante", nom: "santé", re: /\b(?:sante|chu|hopita\w*|ars|epidemie|dengue|chikungunya|leptospirose|vaccin\w*|cancer|avc)\b/ },
  { id: "politique", nom: "politique et collectivités", re: /\b(?:prefet\w*|prefecture|maires?|municipal\w*|elus?|region|departement\w*|gouvernement|ministre\w*|deputes?|senat\w*|conseil (?:municipal|departemental|regional|d etat|constitutionnel|communautaire|des ministres|general)|conseillers? (?:municipa\w*|departementa\w*|regiona\w*))\b/ },
  // Its own words only: « annulé » or « reporté » alone say nothing of culture (an election cancelled, matches put off,
  // 24/10/2026), and « fête » the noun, not « … fête sa victoire ». Not « les fêtes de fin d'année » either, a time of
  // the year: services closed, buses, prudence on the roads « pendant les fêtes » (23/12/2026).
  { id: "culture", nom: "sorties et culture", re: /\b(?:concerts?|festival\w*|spectacles?|exposition\w*|(?:la|une) fete|fetes? (?:foraines?|(?:de|du|des)(?! (?:fin d(?:e l)? annees?|noel|nouvel an|(?:la )?saint sylvestre)\b)))\b/ },
  { id: "sport", nom: "sport", re: /\b(?:sport\w*|match\w*|football|handball|volley|basket|rugby|surf|trail|grand raid|championn\w*|competition\w*)\b/ },
];

/**
 * The subjects of a headline and its lead (`text`); `titre`, the headline alone, when known: « mobilisation » said there
 * only.
 */
export function sujetsOf(text: string, titre?: string): string[] {
  const t = normalize(text);
  // A headline that opens on a place off the island (« Mayotte : les policiers réunionnais appelés en renfort
  // confrontés à des violences », its lead « barrages enflammés », Freedom, 29/11/2026) is local news, but its barrages
  // are not the island's: no « mobilisation », which the home's tile says « en cours ». Not a quote at its head
  // (« « Il faut que Macron parte » : retour sur la mobilisation du 24 octobre à Saint-Denis »), nor a headline that
  // names a place of the island too.
  const tete = titre && /^([^:«"“]{2,40}?)\s*:/.exec(titre)?.[1];
  const ailleurs = !!tete && ELSEWHERE.test(normalize(tete)) && !HERE.test(tete) && hits(titre!).size === 0;
  const ids = SUJETS.filter((s) => (s.id === "mobilisation" ? !ailleurs && dansLaRue(text, titre) : s.re.test(t))).map((s) => s.id);
  // « Retour en phase de vigilance » of the volcano: not the weather, unless a word of the weather says it too.
  return ids.includes("volcan") && ids.includes("meteo") && !WEATHER_WORD.test(t) ? ids.filter((id) => id !== "meteo") : ids;
}

// ---------------------------------------------------------------- the island's news only

// A word alone, by Unicode letters: \b is ASCII only, and « péï » ends with a letter it does not know.
const word = (re: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])`, "u");
/** Words that say La Réunion, whatever else the text speaks of. « Réunion » with its capital: « la réunion » is a meeting. */
const HERE = word(String.raw`R[ée]union|[Rr][ée]unionnai(?:s|se|ses)|974|[Pp][ée][iï]|[Kk]r[ée]y?[oò]l\w*|[Cc]r[ée]ole\w*`);
/** Words that say La Réunion in the island's media unless the headline speaks of France or the world. */
const HERE_WEAK = word(String.raw`Territoire de l['’]Ouest|TCO|CINOR|CIVIS|CIREST|CASUD|CCIR|CHOR|Cise|Département|Région|[Pp]réfet\w*|[Pp]réfecture|[Rr]ectorat|[Oo]utre-?mer|[Uu]ltramarin\w*|[Oo]céan [Ii]ndien|l['’][îi]le(?![- ](?:de[- ]France|Maurice|s[œo]e?ur))`);
/** A headline of France's or the world's news (on normalised text). */
const ELSEWHERE = new RegExp(`\\b(?:${[
  "senat\\w*", "assemblee nationale", "gouvernement", "elysee", "matignon", "macron", "premier ministre", "conseil constitutionnel", "presidentielle",
  "france(?! travail)", "francais\\w*", "(?:en|dans l) hexagone", "metropole", "(?<!route |parc )nationa\\w*", "paris", "europe\\w*", "monde", "mondia\\w*", "international\\w*", "onu", "oms", "omm", "otan",
  "israel\\w*", "palestin\\w*", "gaza", "liban", "iran", "ukrain\\w*", "russie", "etats unis", "americain\\w*", "chine", "japon", "inde", "bresil\\w*", "argentine",
  "espagne", "italie", "allemagne", "royaume uni", "angleterre", "belgique", "suisse", "andorre", "turquie", "syrie", "jordanie", "egypte", "algerie", "maroc",
  "tunisie", "senegal", "afrique", "madagascar", "ile maurice", "mauricien\\w*", "mayotte", "comores", "seychelles", "sri lanka", "singapour", "australie", "canada", "mexique",
].join("|")})\\b`);

const here = (text: string) => HERE.test(text) || hits(text).size > 0;
/** « Région : … », « Département : … »: how Imaz Press heads the news of the island's councils. */
const COUNCIL = word(String.raw`(?:Région|Département|Territoire de l['’]Ouest|Cinor|CINOR|Civis|CIVIS|Cirest|CIREST|Casud|CASUD)\s*:`);

/**
 * News of La Réunion only (the user, 29/10/2026: « on se concentre sur ce qui est local seulement, pas les actus France
 * ou monde »); in doubt, left out. A headline that names the island or one of its places is local. One of France's or
 * the world's news (« après son adoption au Sénat… arrive à l'Assemblée nationale ») is not, even when its first
 * sentence names a place of the island in passing (a press conference « tenue à Saint-Benoit »): only a first sentence
 * that says La Réunion itself (« La Réunionnaise Alice Lemoigne… ») keeps it. Any other: local when the medium files it
 * under a local section (`rubrique`), when its headline or first sentence says so, or when its text (`corps`) names a
 * place of the island; a text that only says « La Réunion » further on is France's news that concerns it too (the
 * presidents of the universities, among them La Réunion's).
 */
export function local(titre: string, chapeau = "", rubrique = false, corps = ""): boolean {
  if (here(titre) || COUNCIL.test(titre.slice(0, 40))) return true;
  if (ELSEWHERE.test(normalize(titre))) return HERE.test(chapeau);
  return rubrique || HERE_WEAK.test(titre) || here(chapeau) || HERE_WEAK.test(chapeau) || hits(corps).size > 0;
}

/** A section of a medium's feed that is the island's (Freedom's « Collectivités », « Le Tampon », Parallèle Sud's « Communiqué Région Réunion »). */
const rubriqueLocale = (c: string) => /^(?:Collectivités|Communiqué)\b/u.test(c) || here(c) || HERE_WEAK.test(c);

/** How much of an item's text is read for its subjects, beside its headline. */
const SUJETS_MAX = 300;
/** `text` cut to `max` characters at most, at the last space before: never in the middle of a word. */
export const aUnMot = (text: string, max: number) => {
  if (text.length <= max) return text;
  const fin = text.lastIndexOf(" ", max);
  return fin > 0 ? text.slice(0, fin) : "";
};

/**
 * An item; `body` is the text the source gives with it, read for its subjects, of which only the first sentence is
 * kept. Its communes and places are those of its headline and that sentence: what is shown of it says why it is listed.
 */
const PREFECTURE = "Préfecture de La Réunion";

function info(media: string, titre: string, raw: string, publie: Date, whole = "", opts: { heure?: boolean; direct?: boolean } = {}): Info | null {
  // An item is its link: one that is not an http(s) address is not kept.
  const lien = httpUrl(raw);
  if (!titre || !lien || Number.isNaN(publie.getTime())) return null;
  const body = whole.length > BODY_MAX ? whole.slice(0, whole.lastIndexOf(" ", BODY_MAX)) : whole;
  const resume = firstSentence(sansRubrique(body.trim()));
  const found = hits(`${titre} ${resume ?? ""}`);
  // A headline that opens on its commune (« Saint-Denis : … », as Freedom, Imaz Press, Clicanoo and Le Quotidien write
  // them) goes to the communes its headline names, never to one its first sentence names in passing (21/11/2026).
  const lead = communesEnTete(titre);
  return {
    titre,
    resume: resume !== titre ? resume : undefined,
    media,
    lien: ACCUEIL[media] ?? lien,
    publie: publie.toISOString(),
    heure: opts.heure ?? true,
    direct: opts.direct || undefined,
    ...places(found, lead && new Set(places(hits(titre)).communes)),
    // The subject is in the headline and the lead, cut at a word: « cette manifestati » (Freedom, 01/12/2026, a fair « qui
    // réunira 19 exposants ») read as « manifest… », the marchers' word, and the home's tile said « mobilisation en cours ».
    sujets: sujetsOf(`${titre} ${aUnMot(body, SUJETS_MAX)}`, titre),
  };
}

// ---------------------------------------------------------------- feeds

/** The newest entries of a feed, which lists them newest first: the older ones are past what is kept, and cost time. */
const ITEMS_MAX = 35;
function newest(xml: string, t: string, n = ITEMS_MAX): string {
  let at = 0;
  for (let k = 0; k < n; k++) {
    const e = xml.indexOf(`</${t}>`, at);
    if (e < 0) return xml;
    at = e + t.length + 3;
  }
  return xml.slice(0, at);
}

/**
 * An RSS feed: the title, the link, the date and the first sentence of the description; the island's news only
 * (`local`, its categories telling a local section, or `rubriques` those of a medium whose sections are all the
 * island's but some). `skip`: categories left out (a radio's games).
 */
export function parseRss(xml: string, media: string, skip?: RegExp, rubriques?: RegExp): Info[] {
  return [...newest(xml, "item").matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    // The full text some feeds carry is not needed, and is the bulk of the feed.
    const head = it.replace(/<content:encoded>[\s\S]*?<\/content:encoded>/, "");
    const categories = [...head.matchAll(/<category>([\s\S]*?)<\/category>/g)].map(([, c]) => plain(c));
    if (skip && categories.some((c) => skip.test(c))) return null;
    const titre = plain(tag(head, "title"));
    const body = plain(tag(head, "description").slice(0, BODY_MAX + 400));
    if (!local(titre, chapeau(body), categories.some((c) => rubriqueLocale(c) || !!rubriques?.test(c)), body.slice(0, BODY_MAX))) return null;
    return info(media, titre, plain(tag(head, "link")), new Date(plain(tag(head, "pubDate"))), body);
  }).filter((x): x is Info => x !== null);
}

/**
 * A Google News sitemap: titles and dates, no text. `skip` leaves out sections (Imaz Press's France-monde); the others
 * are the island's, but for a headline of France's or the world's news (`local`).
 */
export function parseNewsSitemap(xml: string, media: string, skip?: RegExp): Info[] {
  return [...newest(xml, "url", 2 * ITEMS_MAX).matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, u]) => {
    const lien = plain(tag(u, "loc"));
    const titre = plain(tag(u, "news:title"));
    if (skip?.test(lien) || !local(titre, "", true)) return null;
    return info(media, titre, lien, new Date(plain(tag(u, "news:publication_date"))));
  }).filter((x): x is Info => x !== null);
}

/** Le Quotidien's sections that are not the island's news: the agency's France and world, the readers' letters, the opinions. */
const QUOTIDIEN_SKIP = /^(?:national-et-international|courrier-des-lecteurs|libres-opinions|opinions|programmes)$/;
const AGO = /flaticon-history"><\/i>\s*il y a (\d+) (minute|heure|jour)s?\b/;

/**
 * Le Quotidien de La Réunion's home page: it has no feed (its RSS answers 410) and the sitemap of the month gives
 * neither titles nor hours, a day late. The title of each article, its day (in its address), and the time when the page
 * gives it to the minute (« il y a 41 minutes »); « il y a 4 heures » orders it but is no hour to show.
 */
export function parseQuotidien(html: string, now: Date, origin = "https://www.lequotidien.re"): Info[] {
  const by = new Map<string, { titre: string; day: string; ago?: [number, string] }>();
  for (const m of html.matchAll(/<a href="(\/article\/([a-z0-9-]+)\/(\d{4})\/(\d\d)\/(\d\d)\/[^"]+)"([^>]*)>([\s\S]*?)<\/a>/g)) {
    const [whole, path, section, y, mo, d, attrs, text] = m;
    if (QUOTIDIEN_SKIP.test(section)) continue;
    const a = by.get(path) ?? by.set(path, { titre: "", day: `${y}-${mo}-${d}` }).get(path)!;
    const t = plain(/title="([^"]*)"/.exec(attrs)?.[1] ?? "").replace(/^(?:Lien vers l.article|Article)\s*:\s*/, "") || plain(text);
    // A title the page cuts (« Grand Raid : «Judicaël peut faire enc... ») only when it gives no other.
    if (t && (!a.titre || (a.titre.endsWith("...") && !t.endsWith("...")))) a.titre = t;
    // The time under the title, before the next article.
    const after = html.slice(m.index! + whole.length, m.index! + whole.length + 800);
    const next = after.indexOf('href="/article/');
    const ago = AGO.exec(next < 0 ? after : after.slice(0, next));
    if (ago && !a.ago) a.ago = [+ago[1], ago[2]];
  }
  return [...by].map(([path, a]) => {
    const titre = a.titre.replace(/\.\.\.$/, "…");
    // Its sections are the island's but the agency's: a headline of France's or the world's news is left out still.
    if (!local(titre, "", true)) return null;
    // The day at noon, La Réunion's time, not after now, when the page gives no time that day.
    const noon = new Date(Math.min(Date.parse(`${a.day}T12:00:00+04:00`), now.getTime()));
    if (!a.ago || a.ago[1] === "jour") return info("Le Quotidien", titre, origin + path, noon, undefined, { heure: false });
    const at = new Date(now.getTime() - a.ago[0] * (a.ago[1] === "minute" ? 60_000 : 3600_000));
    // A time of another day than the address's: the page counts from an update; the day is the address's.
    if (new Date(at.getTime() + 4 * 3600_000).toISOString().slice(0, 10) !== a.day) return info("Le Quotidien", titre, origin + path, noon, undefined, { heure: false });
    return info("Le Quotidien", titre, origin + path, at, undefined, { heure: a.ago[1] === "minute" });
  }).filter((x): x is Info => x !== null);
}

/** The prefecture's press releases: a title and the day. */
export function parsePrefecture(html: string, origin = "https://www.reunion.gouv.fr"): Info[] {
  return [...html.matchAll(/<a class="fr-card__link" href="([^"]+)">([\s\S]*?)<\/a>[\s\S]*?Publié le (\d\d)\/(\d\d)\/(\d{4})/g)].map(([, href, t, d, m, y]) =>
    // The day at noon, La Réunion's time: the hour is not given.
    info(PREFECTURE, plain(t), httpUrl(href, origin) ?? "", new Date(`${y}-${m}-${d}T12:00:00+04:00`), undefined, { heure: false }),
  ).filter((x): x is Info => x !== null);
}

/** The offset from UTC of a time zone at an instant, in minutes. */
function offsetMinutes(zone: string, at: Date): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(at).map((p) => [p.type, p.value]));
  return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000;
}

/**
 * The entries of an Imaz Press live blog (« Easy Liveblogs »): a time, a title, a text. The times are those of Paris,
 * where the site's server is set (an entry stamped 09:33 tells what happens at 11 h in La Réunion): each one is the
 * latest such time not after `now`.
 */
export function parseImazLive(html: string, lien: string, now: Date): Info[] {
  const at = html.indexOf('class="elb-liveblog-list"');
  if (at < 0) return [];
  const offset = offsetMinutes("Europe/Paris", now);
  const paris = new Date(now.getTime() + offset * 60_000);
  return [...html.slice(at).matchAll(/<li class="elb-liveblog-post">([\s\S]*?)<\/li>/g)].map(([, post]) => {
    const hm = /<time>(\d\d):(\d\d)<\/time>/.exec(post);
    if (!hm) return null;
    let t = Date.UTC(paris.getUTCFullYear(), paris.getUTCMonth(), paris.getUTCDate(), +hm[1], +hm[2]) - offset * 60_000;
    if (t > now.getTime() + 5 * 60_000) t -= 86_400_000;
    const titre = plain(tag(post, "h2"));
    const text = plain(post.replace(/<p class="elb-liveblog-post-time">[\s\S]*?<\/p>/, "").replace(/<h2[\s\S]*?<\/h2>/, ""));
    return info("Imaz Press", titre || firstSentence(text) || "", lien, new Date(t), titre ? text : "", { direct: true });
  }).filter((x): x is Info => x !== null && !/^bonjour/i.test(x.titre));
}

// ---------------------------------------------------------------- the same story twice

/** ISO times compare as strings; localeCompare would cost far more. */
const byTime = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const STOP = new Set(["les", "des", "une", "pour", "dans", "avec", "sur", "par", "aux", "qui", "que", "est", "son", "ses", "ce", "cette", "reunion", "plus", "apres", "ont", "pas"]);
const keyWords = (t: string) => new Set(normalize(t).split(" ").filter((w) => w.length > 2 && !STOP.has(w)));

/** One story told by several media is told once, by whoever told it first, with the others in `aussi`. */
export function merge(list: Info[]): Info[] {
  const out: { i: Info; w: Set<string>; t: number }[] = [];
  // Which stories kept so far use a word: a story is compared only with those that share words with it.
  const byWord = new Map<string, number[]>();
  for (const i of [...list].sort((a, b) => byTime(a.publie, b.publie))) {
    const w = keyWords(i.titre);
    const t = Date.parse(i.publie);
    let same: (typeof out)[number] | undefined;
    if (!i.direct) {
      const common = new Map<number, number>();
      for (const x of w) for (const k of byWord.get(x) ?? []) common.set(k, (common.get(k) ?? 0) + 1);
      for (const [k, n] of common) {
        const o = out[k];
        if (n >= 3 && n / Math.min(w.size, o.w.size) >= 0.6 && o.i.media !== i.media && Math.abs(o.t - t) <= 24 * 3600_000) {
          same = o;
          break;
        }
      }
    }
    if (same) {
      (same.i.aussi ??= []).push({ media: i.media, lien: i.lien });
      for (const c of i.communes) if (!same.i.communes.includes(c)) same.i.communes.push(c);
      for (const s of i.sujets) if (!same.i.sujets.includes(s)) same.i.sujets.push(s);
      same.i.resume ??= i.resume;
      continue;
    }
    out.push({ i: { ...i }, w, t });
    if (!i.direct) for (const x of w) (byWord.get(x) ?? byWord.set(x, []).get(x)!).push(out.length - 1);
  }
  return out.map((o) => o.i).sort((a, b) => byTime(b.publie, a.publie));
}

// ---------------------------------------------------------------- reading it all

interface Feed {
  media: string;
  url: string;
  parse: (body: string, now: Date) => Info[];
}

const FEEDS: Feed[] = [
  { media: "Clicanoo", url: "https://www.clicanoo.re/rss", parse: (b) => parseRss(b, "Clicanoo") },
  { media: "Imaz Press", url: "https://imazpress.com/sitemap-news.xml", parse: (b) => parseNewsSitemap(b, "Imaz Press", /\/france-monde\//) },
  { media: "Freedom", url: "https://freedom.fr/feed/", parse: (b) => parseRss(b, "Freedom", /jeux|podcast|actus radio/i) },
  // Its sections are the island's, but its readers' columns (« Kozé libre »), on France and the world as well.
  { media: "Parallèle Sud", url: "https://parallelesud.com/feed/", parse: (b) => parseRss(b, "Parallèle Sud", undefined, /^(?!Kozé libre)/) },
  // Its world news, and the day's paper in PDF, which is no article.
  { media: "Témoignages", url: "https://www.temoignages.re/spip.php?page=sitemap-news-fr.xml", parse: (b) => parseNewsSitemap(b, "Témoignages", /\/(?:international|journal-temoignages-en-pdf)\//) },
  { media: "Le Quotidien", url: "https://www.lequotidien.re/", parse: (b, now) => parseQuotidien(b, now) },
];

/**
 * Each medium's site, as the list of the sites that do not answer names it (sans-reponse.ts): its short name, the one
 * people know (« Clicanoo »), its headlines in the news as what is missing (words for the site, 21/11/2026), and the
 * address read, where the morning's recheck asks it.
 */
export const HOTES_MEDIAS = Object.fromEntries(FEEDS.map((f) => {
  const m = MEDIAS.find((x) => x.media === f.media)!;
  return [new URL(f.url).hostname.replace(/^www\./, ""), { nom: m.media, manque: `Les titres ${de(m.media)} dans les actualités`, url: f.url }];
}));

/** Imaz Press articles that may be live blogs: the newest of its editors' selection, or with a live word in the title. */
export function liveCandidates(items: Info[], now: Date): string[] {
  const since = new Date(now.getTime() - LIVE_HOURS * 3600_000).toISOString();
  return items
    .filter((i) => i.media === "Imaz Press" && i.publie >= since && (/\/selection-de-la-redaction\//.test(i.lien) || /en direct|en continu|\blive\b/i.test(i.titre)))
    .sort((a, b) => byTime(b.publie, a.publie))
    .slice(0, LIVE_PAGES)
    .map((i) => i.lien);
}

/** Two copies of the same article from one medium: the one with a summary. A link to a home page is shared by all of its medium's items: told apart by their title. */
function oncePerLink(list: Info[]): Info[] {
  const by = new Map<string, Info>();
  for (const i of list) {
    const k = i.direct ? `${i.lien}#${i.publie}` : ACCUEILS.has(i.lien) ? `${i.lien}#${i.titre}` : i.lien;
    const old = by.get(k);
    if (!old || (!old.resume && i.resume)) by.set(k, old && !i.resume ? { ...i, resume: old.resume } : i);
  }
  return [...by.values()];
}

/**
 * Shared through KV (web/partagees.ts), read by the scheduled event every 5 minutes: read at a question only, a data
 * center's own copy was an hour and a half old where no one had asked since (28/10/2026 at 14:45, the fire at
 * Cambaie, the copy of 13:15 served while the event had read the media at 14:41 in another data center).
 */
export const KEY = "actualites:fil";

export async function fil(cache: Cache, now = new Date()): Promise<Cached<Fil>> {
  const have = await cache.peek<Fil>(KEY).catch(() => undefined);
  return cache.getFrom(KEY, have, FRESH_SECONDS, () => lire(now, have));
}

/**
 * The prefecture's site bans bursts, and refuses at times readers it does not know (28/10/2026): its list is asked one
 * event in three, every 15 minutes, its copy in `avant` kept as it is in between. Half an event short of it, so that
 * an event a few seconds earlier than the one 15 minutes before is not put off to the next.
 */
export const PREFECTURE_EVERY_MS = 15 * 60_000;
const PREFECTURE_DUE_MS = PREFECTURE_EVERY_MS - 150_000;
/**
 * A site that does not answer is neither gone nor empty: the last list read is kept, with its time, while the
 * prefecture's site does not answer (28/10/2026: HTTP 520 to our reads for hours), for two days at most.
 */
export const PREFECTURE_KEPT_MS = 48 * 3600_000;

/**
 * When the list of the prefecture shown was read, when the site did not answer since (`prefectureReussie`); else
 * undefined. The copy of the collector (prefecture-copie.ts) is up to one of its runs old when it is read: older than
 * `SILENT_MS` only, it was not renewed.
 */
export function prefectureNonRelue(f: Fil): string | undefined {
  if (!f.prefecture.length || !f.prefectureReussie || !f.prefectureLue) return undefined;
  const late = Date.parse(f.prefectureLue) - Date.parse(f.prefectureReussie);
  return late > (copie.configured() ? copie.SILENT_MS : 0) ? f.prefectureReussie : undefined;
}

/** The prefecture's list and when it was read: the collector's copy in the Worker, the site elsewhere. */
async function prefectureList(read: (url: string) => Promise<string>, now: Date): Promise<{ liste: Info[]; lu: string } | undefined> {
  try {
    if (copie.configured()) {
      const c = await copie.copie();
      if (!c?.liste.length) throw new UpstreamError(SOURCES.prefecture.id, "copie des communiqués absente du stockage");
      return { liste: c.liste, lu: c.lu_le };
    }
    const list = parsePrefecture(await read(SOURCES.prefecture.url));
    // A page without its list (an error page served as 200) is not an empty list.
    if (!list.length) throw new UpstreamError(SOURCES.prefecture.id, "liste des communiqués vide");
    return { liste: list, lu: now.toISOString() };
  } catch (err) {
    console.error("source prefecture_communiques indisponible:", err);
    return undefined;
  }
}

/** Every medium read now, and the prefecture when its list is due (`remplacee`: the copy this one replaces, with its time). */
export async function lire(now = new Date(), remplacee?: Pick<Cached<Fil>, "value" | "fetchedAt">): Promise<Fil> {
  const avant = remplacee?.value;
  const read = (url: string) => getText(SOURCES.medias.id, url, 12_000, HEADERS);
  const feedsRead = FEEDS.filter((f) => !SUSPENDUS.has(f.media));
  const lue = avant?.prefectureLue ? Date.parse(avant.prefectureLue) : NaN;
  const kept = avant && now.getTime() - lue < PREFECTURE_DUE_MS ? avant : undefined;
  const [feeds, got] = await Promise.all([
    Promise.allSettled(feedsRead.map(async (f) => f.parse(await read(f.url), now))).then(unlessSpent),
    kept ? undefined : prefectureList(read, now),
  ]);
  // The list read now, or the collector's copy; else the last one read, said with its time, two days at most. A copy
  // from before `prefectureReussie` was asked for the last time when the prefecture was not said to be silent.
  const before = avant?.prefectureReussie ?? (avant && !avant.indisponible.includes("Préfecture") ? avant.prefectureLue : undefined);
  const fresh = got && (!before || got.lu >= before) ? got : undefined;
  const at = fresh?.lu ?? before;
  const reussie = at && now.getTime() - Date.parse(at) < PREFECTURE_KEPT_MS ? at : undefined;
  const pref = !reussie ? null : fresh ? fresh.liste : avant!.prefecture;
  // One line per medium not read, at each reading (every 5 minutes): its refusals can be counted in the logs. A read
  // refused for the budget is not the medium's; a live blog that fails is one article, not the medium.
  feeds.forEach((r, k) => {
    if (r.status === "rejected" && !outOfBudget(r.reason)) console.error(`source medias_locaux ${feedsRead[k].media} indisponible:`, why(r.reason));
  });
  const items = feeds.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const lives = unlessSpent(await Promise.allSettled(liveCandidates(items, now).map(async (u) => parseImazLive(await read(u), u, now))));
  const all = [...items, ...lives.flatMap((r) => (r.status === "fulfilled" ? r.value : []))];
  const down = [...new Set(feedsRead.filter((_, k) => feeds[k].status === "rejected").map((f) => f.media))];
  if (!all.length && !pref && feeds.every((r) => r.status === "rejected")) throw new Error("aucun média ne répond");
  const since = new Date(now.getTime() - KEEP_HOURS * 3600_000).toISOString();
  // No medium read at all (their sites, or our way out to them): the news of the last reading, said with its time, never
  // an empty list. One medium silent among others leaves its place, as said in `indisponible`.
  const gardees = !all.length && feeds.every((r) => r.status === "rejected") ? (avant?.infos ?? []).filter((i) => i.publie >= since) : [];
  const mediasLus = gardees.length ? avant?.mediasLus ?? remplacee?.fetchedAt.toISOString() : undefined;
  const indisponible = [...down, ...(pref ? [] : ["Préfecture"])].filter((m) => !all.some((i) => i.media === m));
  // A medium whose every feed that failed answered, and was not read (the prefecture's list is not said so: in the
  // Worker it is the collector's copy, whose absence is our machine's).
  const unread = (m: string) => feeds.every((r, k) => feedsRead[k].media !== m || r.status === "fulfilled" || (illisible(r.reason) && !outOfBudget(r.reason)));
  const illisibles = indisponible.filter((m) => down.includes(m) && unread(m));
  return {
    infos: gardees.length ? gardees : merge(oncePerLink(all).filter((i) => i.publie >= since && i.publie <= new Date(now.getTime() + 10 * 60_000).toISOString())),
    prefecture: (pref ?? []).slice(0, 6),
    indisponible,
    ...(illisibles.length ? { illisibles } : {}),
    prefectureLue: kept?.prefectureLue ?? now.toISOString(),
    prefectureReussie: reussie,
    ...(mediasLus && { mediasLus }),
  };
}
