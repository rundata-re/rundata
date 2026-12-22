/** The words of the agendas, shared by the town halls' feeds and the halls' programmes. */

export const MONTHS: [RegExp, number][] = [
  [/^janv(?:ier)?$|^janvie$/, 1], [/^f[eé]v(?:rier)?$|^fevrie$/, 2], [/^mars$/, 3], [/^avr(?:il)?$/, 4], [/^mai$|^m[eé]$/, 5],
  [/^juin$|^zuin$/, 6], [/^juil(?:let)?$|^zuiy[eé]$/, 7], [/^ao[uû]t$|^out$/, 8], [/^sept(?:embre)?$|^sektanm$|^septanm$/, 9],
  [/^oct(?:obre)?$|^oktob$/, 10], [/^nov(?:embre)?$|^novanm$/, 11], [/^d[eé]c(?:embre)?$|^d[eé]sanm$/, 12],
];
/** The month a word names, French or Creole: « oct », « novembre », « désanm ». */
export const monthOf = (w: string) => MONTHS.find(([re]) => re.test(w))?.[1];

/**
 * What `quoi` can ask, and the words of an event that answer it; the same themes are the genres a row is labelled with.
 * Accents matter on the event side: « marche » is a walk. « Spectacles » takes in théâtre, danse, humour, cirque, contes, magie and marionnettes.
 */
// A word starts where letters do (« conte » is not in « post_content »); `END` closes those whose longer forms mean
// something else (« pièce », « contemporain »).
export const W = (alts: string) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alts})`, "iu");
const END = "(?![\\p{L}])";

/** `sauf`: words that say the event is not of the theme, though its words are there. */
export const THEMES: { nom: string; genre: string; demande: RegExp; texte: RegExp; sauf?: RegExp }[] = [
  { nom: "concerts et musique", genre: "concert", demande: /concert|musique|music|maloya|sega|seggae|kabars?\b|jazz|rock|metal|reggae|rap|hip hop|electro|classique|recital|chanson|zouk/, texte: W(`concerts?${END}|musique|musical|maloya|s[ée]ga${END}|seggae|kabar|jazz|rock${END}|m[ée]tal${END}|reggae|dancehall|dub${END}|rap${END}|hip.hop|[ée]lectro|blues|soul${END}|funk|zouk|chansons?${END}|r[ée]cital|piano|orchestre|symphon|chant(?:eur|euse|s)?${END}|chorale|bal${END}|live${END}|plato zartis|sono mondiale`) },
  { nom: "théâtre", genre: "théâtre", demande: /theatre|piece|comedie|spectacle/, texte: W(`th[ée][âa]tre|com[ée]die|lecture${END}`) },
  { nom: "danse", genre: "danse", demande: /danse|ballet|choregraph|battle|spectacle/, texte: W(`danses?${END}|ballet|chor[ée]graph|battle`) },
  { nom: "humour", genre: "humour", demande: /humour|humoriste|stand ?up|comedy|one man|one woman|rire|spectacle/, texte: W(`humour|humoriste|stand.?up|comedy|one.(?:wo)?man|seul.en.sc[èe]ne`) },
  // Four genres, not one: a tale told at a library is not a circus show (« Contes avec Aïdée », catégorie « conte », said
  // « cirque », 24/11/2026). « spectacle » asks every one of them.
  { nom: "cirque", genre: "cirque", demande: /cirque|circassien|clown|spectacle/, texte: W(`cirque|circassien|clowns?${END}|clowneries?${END}`) },
  { nom: "contes", genre: "conte", demande: /\bcontes?\b|conteu(?:r|se)|spectacle/, texte: W(`contes?${END}|conteu(?:r|se)s?${END}`) },
  { nom: "magie", genre: "magie", demande: /magie|magicien|spectacle/, texte: W(`magie|magicien`) },
  { nom: "marionnettes", genre: "marionnettes", demande: /marionnette|spectacle/, texte: W(`marionnettes?${END}`) },
  { nom: "soirées et clubbing", genre: "soirée", demande: /soiree|club|clubbing|\bdj\b|danser|boite|nightlife|fete ce soir/, texte: W(`clubbing|dj${END}|dj.set|club${END}|kizomba|salsa|bachata|sbk${END}|soir[ée]e (?:dansante|zouk|salsa|kizomba|clubbing|[ée]lectro|dj|sbk|ann[ée]es)|nuit du (?:zouk|s[ée]ga|maloya)|bal poussi[èe]re`) },
  { nom: "marchés", genre: "marché", demande: /marche|forain|brocante|vide grenier|braderie|foire|producteur/, texte: W(`march[ée]s? (?:de nuit|forain|artisanal|paysan|nocturne|cr[ée]ole|de no[ëe]l)|marchés?${END}|forains?${END}|brocante|vide.grenier|braderie|foire${END}|producteurs`) },
  { nom: "fêtes et festivals", genre: "festival", demande: /fete|fet\b|festival|kermesse|carnaval|feu d artifice|kabars?\b|dipavali|divali/, texte: W(`f[êe]tes?${END}|f[èe]t${END}|festival|kermesse|carnaval|feu d.artifice|som[èe]n${END}|semaine cr[ée]ole|zourn[ée]|kabar|temps fort|d[iî]p[aâ]vali|divali`) },
  { nom: "cinéma", genre: "cinéma", demande: /cinema|film|projection|cine\b|documentaire/, texte: W(`cin[ée]ma|projections?${END}|films?${END}|documentaire|court.m[ée]trage`) },
  { nom: "sport", genre: "sport", demande: /sport|course|trail|randonnee|tournoi|match|velo|dragon|rallye/, texte: W(`sports?${END}|sporti(?:f|ve)|courses?${END}|trail${END}|randonn[ée]e|tournoi|match${END}|v[ée]lo|koupe|dragon boat|nage${END}|natation|surf${END}|rallye`) },
  // « Famille » alone also names what is for parents (« village famille et jeunesse », a talk on parenting): only « en
  // famille » and « familial » say the children are welcome. An age given for them says it too (extrait()).
  { nom: "pour les enfants", genre: "enfants", demande: /enfant|marmaille|famille|kids|jeune public|ado/, texte: W(`enfants?${END}|marmailles?${END}|en famille|familia(?:l|le|ux)${END}|jeune public|escape game|ludique|jeux${END}|frissons|kids${END}`), sauf: W(`parentalit[ée]|pour les parents|collecte de jouets|dons? de jouets|sans enfants?${END}`) },
  { nom: "expositions et visites", genre: "exposition", demande: /expo|musee|patrimoine|visite|galerie/, texte: W(`expo|mus[ée]e|patrimoine|visites?${END}|galerie`) },
  { nom: "ateliers et rencontres", genre: "atelier", demande: /atelier|conference|forum|salon|formation|permanence|rencontre|reunion publique|concertation/, texte: W(`ateliers?${END}|conf[ée]rences?${END}|forum${END}|salon${END}|formation|permanences?${END}|rencontres?${END}|congr[èe]s|r[ée]unions? publiques?|concertation|enqu[êe]te publique|consultation|stage${END}|webinaire|s[ée]minaire`) },
];
/** Whether a text names a theme. */
export const names = (t: (typeof THEMES)[number], text: string) => t.texte.test(text) && !t.sauf?.test(text);
/** The genres a text names. */
export const themesIn = (text: string) => THEMES.filter((t) => names(t, text)).map((t) => t.genre);

const N = String.raw`(\d{1,2})`;
const UNIT = String.raw`(mois|ans?)`;
const AGES: RegExp[] = [
  // « de 6 mois à 6 ans », « à partir de 6 mois à 6 ans », « de 3 à 12 ans », « 3-12 ans », « pour les 6–10 ans »
  new RegExp(String.raw`(?:(?:à partir de|dès|de)\s+)?${N}\s*${UNIT}?\s*(?:à|au|-|–|—)\s*${N}\s*ans(?![\p{L}])`, "iu"),
  // « dès 10 ans », « à partir de 3 ans », « dès l'âge de 8 ans » (not « plus de 10 ans » of a festival's history)
  new RegExp(String.raw`(?:à partir de|dès(?: l['’]âge de)?)\s*${N}\s*${UNIT}(?![\p{L}])`, "iu"),
  // « jusqu'à 12 ans »
  new RegExp(String.raw`jusqu['’]à\s*${N}\s*${UNIT}(?![\p{L}])`, "iu"),
  // « 8 ans et plus »
  new RegExp(String.raw`${N}\s*${UNIT}\s*et\s*plus(?![\p{L}])`, "iu"),
];

/** The ages a child's age said in words stands for, in years: « 6 mois à 6 ans » → 0.5 to 6; « dès 10 ans » → from 10. */
export function ageRange(said: string): { min?: number; max?: number } | undefined {
  const years = (n: string, unit?: string) => (unit && /^mois/i.test(unit) ? Number(n) / 12 : Number(n));
  let m = AGES[0].exec(said);
  if (m) {
    const [min, max] = [years(m[1], m[2]), Number(m[3])];
    return min < max && max <= 18 ? { min, max } : undefined;
  }
  if ((m = AGES[1].exec(said)) || (m = AGES[3].exec(said))) {
    const min = years(m[1], m[2]);
    return min < 18 ? { min } : undefined;
  }
  if ((m = AGES[2].exec(said))) {
    const max = years(m[1], m[2]);
    return max <= 18 ? { max } : undefined;
  }
  return undefined;
}

// What a price says of an age is not who the event is for: « gratuit jusqu'à 12 ans », « tarif réduit 3-12 ans ».
const PRICE = /gratuit|tarif|réduit|€|prix|offert|entrée/i;

/**
 * The children's ages an event's text gives, in its own words (« À partir de 6 mois à 6 ans », « dès 10 ans »), or
 * undefined: never guessed. An adult's age (« dès 18 ans ») is not one, nor an age a price is given for.
 */
export function ageIn(text: string): string | undefined {
  for (const re of AGES) {
    const m = re.exec(text);
    if (m && ageRange(m[0]) && !PRICE.test(text.slice(Math.max(0, m.index - 30), m.index))) return m[0].trim();
  }
  return undefined;
}

/**
 * A mairie's news (Saint-Philippe, Cilaos, Saint-Joseph): what makes an article the announcement of an event, besides
 * the genres above (« Journée de prévention de l'AVC », « repas de partage », « Dépistage respiratoire gratuit »), and
 * what makes it a service notice, never an event even with a day and such a word (« Distribution de compost :
 * suspension temporaire le 27 octobre », « Horaires d'ouverture des équipements nautiques », « permanence des impôts »,
 * « Séance du conseil municipal »: a council's meeting is no outing).
 * A commemoration is said as the word or the verb (« la Ville commémorera le 178ᵉ anniversaire », Saint-Pierre, 20/12/2026).
 * Illuminations are an outing too (« Illuminations de Noël à Cilaos du 21 au 31 décembre 2026 », 22/12/2026).
 */
const EVENT = W(`journ[ée]es?${END}|repas${END}|s[ée]ances?${END}|d[ée]pistage|caravane|caf[ée] des|c[ée]r[ée]monie|inauguration|spectacles?${END}|animations?${END}|festivit[ée]s|comm[ée]mor(?:ation|e|era|ons)|d[ée]fil[ée]${END}|tournoi|illuminations?${END}`);
const SERVICE = W(`suspension|suspendu|fermetures?${END}|ferm[ée]e?s?${END}|travaux|coupures?${END}|perturbations?|restrictions?|recrute|recrutement|horaires?${END}|permanences?${END}|communiqu[ée]|d[ée]ratisation|circulation|stationnement|interruption|r[ée]glementation|conseil (?:municipal|communautaire)|appels? (?:à|aux)${END}|avis de publicit[ée]`);
/**
 * An article of a mairie's news that announces an event: an event's word, and no service notice. A call (« appel à
 * candidatures », « appel aux forains », « … : appel aux professionnels de la restauration rapide ») names its event
 * and calls traders or applicants, not the public: never the event's announcement, even with the event's day.
 */
export const annonceEvenement = (text: string) => !SERVICE.test(text) && nommeEvenement(text);
/** Whether a text names an event, an event's word or a genre, whatever service it also names. */
export const nommeEvenement = (text: string) => EVENT.test(text) || themesIn(text).length > 0;
/** A service's notice (« fermeture le 9 mai », « horaires »): never an event, whatever else it says. */
export const avisDeService = (text: string) => SERVICE.test(text);

/** At most this of a reused agenda's text: a first sentence longer than this is not given. */
export const LEAD_MAX = 200;
/** The first sentence of a text, whole, however long: what an event is dated or titled by, never shown as it is. */
export const premiere = (s: string): string => (/^.+?[.!?…](?=\s|$|\p{Lu})/u.exec(s)?.[0] ?? s).trim();
/**
 * The first sentence of a text, whole, or nothing when longer than LEAD_MAX: all a reused agenda gives of it besides
 * the facts (« Concert gratuit de l'école de musique, ouvert à tous. »). Never a piece of it, nor a « … » of ours:
 * several agendas ask that their texts not be changed, and a sentence cut reads as one changed.
 */
export function lead(s: string): string {
  const first = premiere(s);
  return first.length > LEAD_MAX ? "" : first;
}

/**
 * What is kept of an event's text: its first sentence (lead), and the genres the rest of it names, never its words.
 * The search still finds a « concert » said in the third sentence of a programme (« Cirque et musique »), or in a
 * first sentence too long to be given.
 */
export function extrait(text: string): { description?: string; themes?: string[]; age?: string } {
  if (!text.trim()) return {};
  const description = lead(text) || undefined;
  const age = ageIn(text);
  const shown = new Set(themesIn(description ?? ""));
  const themes = [...new Set([...themesIn(text), ...(age ? ["enfants"] : [])])].filter((g) => !shown.has(g));
  return { ...(description ? { description } : {}), ...(themes.length ? { themes } : {}), ...(age ? { age } : {}) };
}

export type Statut = "annulé" | "reporté" | "complet";

/**
 * What a title says (« ANNULÉ – Fête du quartier », « [COMPLET] »), or a description that says so in so many words
 * (« est annulé », « reporté au 5 décembre »); a description that merely mentions a past postponement is not enough.
 */
// Accented words end where letters do: \b would not see the end of « annulé ».
const word = (w: string) => `(?<![\\p{L}])(?:${w})(?![\\p{L}])`;
const CANCELLED_TITLE = new RegExp(word("annul[ée]e?s?|cancel(?:l?ed)?"), "iu");
const CANCELLED_TEXT = new RegExp(`(?:est|sont|a été|ont été)\\s+annul[ée]`, "iu");
// Written in capitals in a text, it is the news itself.
const CANCELLED_CAPS = new RegExp(word("ANNUL[ÉE]E?S?"), "u");
const POSTPONED_TITLE = new RegExp(word("report[ée]e?s?"), "iu");
const POSTPONED_TEXT = new RegExp(`(?:est|sont|a été|ont été)\\s+report[ée]|${word("report[ée]e?s?")}\\s+(?:au|à)\\s+(?:une\\s+date|\\d|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)`, "iu");
const POSTPONED_CAPS = new RegExp(word("REPORT[ÉE]E?S?"), "u");
const FULL_TITLE = new RegExp(word("complet|sold.?out"), "iu");

export function statusOf(titre: string, description = ""): Statut | undefined {
  if (CANCELLED_TITLE.test(titre) || CANCELLED_TEXT.test(description) || CANCELLED_CAPS.test(description)) return "annulé";
  if (POSTPONED_TITLE.test(titre) || POSTPONED_TEXT.test(description) || POSTPONED_CAPS.test(description)) return "reporté";
  if (FULL_TITLE.test(titre)) return "complet";
  return undefined;
}
