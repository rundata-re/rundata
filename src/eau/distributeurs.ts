/**
 * Who distributes the water of each commune (src/eau/distributeurs.json, scripts/build-distributeurs.py: the ARS's
 * sanitary control), and where its notices of cuts are read (src/providers/avis-eau.ts).
 */
import { a } from "../articles.js";
import data from "./distributeurs.json" with { type: "json" };

export interface Distributeur {
  /** As people know it: « runéo », « La Créole ». */
  nom: string;
  /** Its site, when its notices are read here. */
  site?: string;
  /** Whether its notices of cuts for this commune are read (its feed, or the CIREST's for the east). */
  avis: boolean;
  /** Who publishes the notices read, when not the distributor: « la CIREST », « la ville de Sainte-Marie ». */
  par?: string;
  /** The commune's water shared between several distributors (partage): this one is the one whose notices are read. */
  partage?: Partage;
  /** Said by a notice, not by the ARS's samples: a change of distributor announced, in force since its day (RELEVES). */
  annonce?: { par: string; depuis: string; lien: string };
}

/** A commune whose samples name more than one distributor: each with its networks, as the ARS gives them; none chosen. */
export interface Partage {
  /** The commune's networks in the samples, each counted once. */
  reseaux: number;
  /** Each distributor, most networks first: its networks, and its feed when its notices are read. */
  par: { nom: string; reseaux: string[]; site?: string }[];
}

// The ARS's names, as people write them.
const NAMES: Record<string, string> = {
  "CISE REUNION": "CISE Réunion", RUNEO: "runéo", SUDEAU: "Sudéau", "STÉ PUBLIQUE LOCALE SOURCES ET EAUX": "SPL Sources et Eaux",
  O2LEST: "O2LEST", "EAUX DE LA POSSESSION": "Eaux de La Possession", DIONEO: "Dionéo", "DERICHEBOURG AQUA OI": "Derichebourg Aqua OI",
  "LA CREOLE": "La Créole", RECIL: "RECIL", "MAIRIE DE L'ÉTANG-SALÉ": "la mairie de L'Étang-Salé",
};
// The distributors with a feed of notices, read for every commune they serve.
const FEEDS: Record<string, string> = {
  DIONEO: "https://dioneo.re/", RUNEO: "https://www.runeo.re/", "EAUX DE LA POSSESSION": "https://www.eauxdelapossession.re/", "LA CREOLE": "https://lacreole.re/flash-infos",
};
// The CIREST publishes the notices of its six communes, whoever distributes their water.
export const CIREST = { communes: ["Bras-Panon", "Saint-André", "La Plaine-des-Palmistes", "Saint-Benoît", "Sainte-Rose", "Salazie"], site: "https://www.cirest.fr/categorie/communique/communique-eau/" };
// A mairie that posts its distributor's notices, read for that commune only (src/providers/avis-eau.ts).
export const MAIRIE_SAINTE_MARIE = "https://www.ville-saintemarie.re/?s=CISE";
export const MAIRIE_SAINT_LEU = "https://www.saintleu.re/?s=eau";
// Since 20/11/2026 (rule 3 bis, a commune's public information): Saint-Philippe for Sudéau, Petite-Île for the SPL Sources
// et Eaux, Cilaos for RECIL; their own distributors publish no notice that can be read (sourceo.re's pages empty, no
// site found for RECIL, Sudéau's « L'eau dans ma commune » behind a form).
const MAIRIES: Record<string, { par: string; site: string }> = {
  "Sainte-Marie": { par: "la ville de Sainte-Marie", site: MAIRIE_SAINTE_MARIE },
  "Saint-Leu": { par: "la commune de Saint-Leu", site: MAIRIE_SAINT_LEU },
  "Saint-Philippe": { par: "la commune de Saint-Philippe", site: "https://saintphilippe.re/?s=eau" },
  "Petite-Île": { par: "la ville de Petite-Île", site: "https://www.petite-ile.re/taxonomy/term/301" },
  Cilaos: { par: "la ville de Cilaos", site: "https://ville-cilaos.fr/?s=eau" },
  // Since 24/11/2026: Le Tampon posts Sudéau's notices among its news (« Communiqué : SUDÉAU – … »).
  "Le Tampon": { par: "la ville du Tampon", site: "https://letampon.fr/?s=sud%C3%A9au&post_type=actualites" },
  // Since 24/11/2026: Saint-Joseph posts Sudéau's notices among its news, seldom; Les Avirons relayed the CISE's until
  // 18/11/2024, and its sitemap is read for the day it posts one again.
  "Saint-Joseph": { par: "la ville de Saint-Joseph", site: "https://saintjoseph.re/" },
  "Les Avirons": { par: "la commune des Avirons", site: "https://www.mairie-avirons.fr/" },
};
/** A commune whose mairie also posts the notices of a distributor read elsewhere: Les Trois-Bassins, La Créole's. */
export const MAIRIES_AUSSI: Readonly<Record<string, { par: string; site: string }>> = {
  "Les Trois-Bassins": { par: "la commune de Trois-Bassins", site: "https://trois-bassins.re/" },
};
/**
 * A mairie whose notices are not read, only linked to: where to look, for the commune's page. Nothing is taken from them.
 * Petite-Île and Cilaos were here until 20/11/2026: their notices are read since (MAIRIES, rule 3 bis).
 * - L'Étang-Salé (letangsale.fr): no notice of cuts found on its site, whose legal notice excludes use « d'information »;
 *   the ARS names two distributors there, runéo for most of its networks and the mairie for one (partage).
 */
export const LIENS: Record<string, { par: string; site: string; libelle: string }> = {
  "L'Étang-Salé": { par: "la mairie de L'Étang-Salé", site: "https://www.letangsale.fr/", libelle: "Le site de la mairie de L'Étang-Salé" },
};
/**
 * A distributor's own site, linked only, by the name the page says: its notices are not read here. Both are edited by
 * Saur, whose « L'eau dans ma commune » gives each commune's water quality and works after a form, with no address per
 * commune, so their home pages; their legal notices and terms forbid copying the sites' contents, say nothing of links,
 * and their robots.txt allow the home page.
 * - CISE Réunion (read on 05/11/2026).
 * - Sudéau (read on 14/11/2026: www.sudeau.re, its « mentions légales » and « conditions générales d'utilisation »).
 * Not linked (14/11/2026): the SPL Sources et Eaux (sourceo.re), whose pages « Communiqués » and « Travaux en cours et
 * incidents » are empty, so no page of notices to link; RECIL, no site of its own found. Their notices are read on the
 * sites of Petite-Île and Cilaos since 20/11/2026 (MAIRIES).
 */
/**
 * A commune whose notices are not read, with a text of its own on where they are published: the official
 * source's home page linked only, never a page of its site, with the page's lead and its distributor's card.
 * - Les Avirons: CISE Réunion, edited by Saur, whose terms allow a link to the home page only (art. 8) and forbid
 *   copying without its written agreement (art. 5); the mairie stopped relaying its notices on 18/11/2024. Its site is
 *   read since 24/11/2026 (MAIRIES): its bandeau follows « Pas d'avis », its site in the tool's answer.
 * - Saint-Joseph (27/11/2026): Sudéau, edited by Saur too (read on 14/11/2026, same terms: its home page linked only),
 *   whose notices the mairie relays seldom (none since 16/07/2020); the CASUD's page « L'eau potable » sends to Sudéau's
 *   communiqués. Its site is not read: nothing is said of it beyond that (no rubric, no path).
 *   Its mairie's site read (MAIRIES), as at Les Avirons: its bandeau follows « Pas d'avis ».
 */
/** `ou`: where on the distributor's site, after « sur son site, » in the tool's answer. */
export const GUIDES_AVIS: Readonly<Record<string, { ou: string; bandeau: string; distributeur: string; texte: string }>> = {
  "Les Avirons": {
    ou: "rubrique «\u00a0L'eau dans ma commune\u00a0»",
    bandeau: `Les avis de coupure des Avirons sont publiés par CISE Réunion sur <a href="https://www.cise-reunion.re/" rel="noopener">son site</a>, rubrique «\u00a0L'eau dans ma commune\u00a0». La mairie peut aussi vous renseigner.`,
    distributeur: `Ses avis de coupure sont publiés sur <a href="https://www.cise-reunion.re/" rel="noopener">son site</a>, rubrique «\u00a0L'eau dans ma commune\u00a0».`,
    texte: `Les avis de coupure et de travaux des Avirons sont publiés par CISE Réunion, le distributeur, sur son site\u00a0: <a href="https://www.cise-reunion.re/" rel="noopener">cise-reunion.re</a>, rubrique «\u00a0L'eau dans ma commune\u00a0», puis Les Avirons (97425). Chaque avis y donne les secteurs, les horaires et la consigne pour l'eau à la reprise. rundata.re ne les reprend pas encore. La <a href="https://www.mairie-avirons.fr/" rel="noopener">mairie des Avirons</a> peut aussi vous renseigner.`,
  },
  "Saint-Joseph": {
    // Only what is known: the CASUD's page « L'eau potable » sends to Sudéau's communiqués; its site is not read.
    ou: "dans ses communiqués",
    bandeau: `Les avis de coupure de Saint-Joseph sont publiés par Sudéau sur <a href="https://www.sudeau.re/" rel="noopener">son site</a>, dans ses communiqués. La mairie peut aussi vous renseigner.`,
    distributeur: `Ses avis de coupure sont publiés sur <a href="https://www.sudeau.re/" rel="noopener">son site</a>, dans ses communiqués.`,
    texte: `Les avis de coupure et de travaux de Saint-Joseph sont publiés par Sudéau, le distributeur, dans les communiqués de son site\u00a0: <a href="https://www.sudeau.re/" rel="noopener">sudeau.re</a>. La <a href="https://saintjoseph.re/" rel="noopener">mairie de Saint-Joseph</a> peut aussi vous renseigner.`,
  },
};

export const SITES_DISTRIBUTEURS: Readonly<Record<string, string>> = { "CISE Réunion": "https://www.cise-reunion.re/", "Sudéau": "https://www.sudeau.re/" };

/**
 * A commune whose distributor changes on a known day, announced by the outgoing one before the ARS's samples name the
 * new one: from that day (midnight in La Réunion), the new distributor, credited to that notice, never to the ARS.
 * - Bras-Panon: O2LEST after runéo on 01/01/2027 (runéo's flash info of 18/12/2026); its notices stay read through
 *   the CIREST, as at the other communes of the east O2LEST serves, and its site is not linked.
 */
export const RELEVES: Readonly<Record<string, { ars: string; depuis: string; dit: string; par: string; lien: string }>> = {
  "Bras-Panon": {
    ars: "O2LEST",
    depuis: "2026-12-31T20:00:00Z",
    dit: "1er janvier 2027",
    par: "runéo",
    lien: "https://www.runeo.re/flash-info/information-abonnes-bras-panon-changement-de-delegataire-au-1er-janvier-2027",
  },
};

/** Who says who distributes: « l'ARS », or the notice of a change (RELEVES). */
export const selon = (d: Distributeur) => d.annonce?.par ?? "l'ARS";
/** Since when, for a change announced: « depuis le 1er janvier 2027 », after the verb; nothing for the ARS's. */
export const depuis = (d: Distributeur) => (d.annonce ? ` depuis le ${d.annonce.depuis}` : "");

export const BUILT = data.construit;
export const SOURCE = data.source;

/**
 * A distributor named in a sentence of a page: RECIL, as the ARS names it, without a spelled-out form anywhere, says what
 * it is instead (wording validated on 04/11/2026).
 */
export const nomDit = (d: Distributeur) => (d.nom === "RECIL" ? "RECIL, le distributeur d'eau de Cilaos (d'après l'ARS)," : d.nom);

// The words of the ARS's networks' names written short or without accents (« RESEAU SCES NOUVELLES LES HAUTS »).
const MOTS: Record<string, string> = { SCES: "Sources", ETANG: "Étang", SALE: "Salé" };
/** A network as people read it: « RESEAU SCES NOUVELLES LES HAUTS » → « Sources Nouvelles les Hauts ». */
export const reseauNom = (ars: string) =>
  ars.replace(/^RESEAU /, "").split(" ").map((w, i) =>
    MOTS[w] ?? (i && /^(LES|LA|LE|DE|DU|DES|ET)$/.test(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(" ");

/** The distributors the ARS names for a commune whose samples name more than one, each with its networks: none is chosen. */
export function partage(commune: string): Partage | undefined {
  const p = (data.plusieurs as Record<string, { reseaux: number; par: Record<string, string[]> }>)[commune];
  if (!p) return undefined;
  const par = Object.entries(p.par)
    .map(([raw, reseaux]) => ({ nom: NAMES[raw] ?? raw, reseaux: reseaux.map(reseauNom), ...(FEEDS[raw] ? { site: FEEDS[raw] } : {}) }))
    .sort((x, y) => y.reseaux.length - x.reseaux.length || x.nom.localeCompare(y.nom, "fr"));
  return { reseaux: p.reseaux, par };
}

/**
 * Who distributes the water of a shared commune, in a sentence, from the ARS's samples: « D'après l'ARS, runéo distribue
 * l'eau de 7 réseaux sur 8 à L'Étang-Salé, et la mairie celle du réseau Sources Nouvelles Les Hauts. »
 */
export function phrasePartage(commune: string, p: Partage): string {
  const of = (rs: string[]) =>
    rs.length === p.reseaux ? "de tous ses réseaux" : rs.length === 1 ? `du réseau ${rs[0]}` : rs.length === 2 ? `des réseaux ${rs[0]} et ${rs[1]}` : `de ${rs.length} réseaux sur ${p.reseaux}`;
  // The commune is said once: its mairie is « la mairie ».
  const said = (nom: string) => (nom.startsWith("la mairie de ") ? "la mairie" : nom);
  const [first, ...rest] = p.par;
  return `D'après l'ARS, ${said(first.nom)} distribue l'eau ${of(first.reseaux)} ${a(commune)}` +
    rest.map((d, i) => `${i === rest.length - 1 ? ", et" : ","} ${said(d.nom)} celle ${of(d.reseaux)}`).join("") + ".";
}

/**
 * A shared commune, said apart from the name of the distributor read: who distributes which networks (phrasePartage),
 * whose notices are read, and the mairie's site when one of them is not (LIENS). What coupures_eau and the commune's day
 * say (« Aucune coupure annoncée par D'après l'ARS… » on /aujourdhui/l-etang-sale, 21/11/2026).
 */
export function partageLu(commune: string, d: Distributeur & { partage: Partage }): { texte: string; mairie?: { libelle: string; lien: string } } {
  const lien = d.partage.par.some((x) => !x.site) ? LIENS[commune] : undefined;
  return {
    texte: `${phrasePartage(commune, d.partage)} Seuls les avis de ${d.par ?? d.nom} sont lus.`,
    ...(lien ? { mairie: { libelle: lien.libelle, lien: lien.site } } : {}),
  };
}

export function distributeur(commune: string, now: Date = new Date()): Distributeur | undefined {
  const releve = RELEVES[commune];
  const change = releve && now.getTime() >= Date.parse(releve.depuis) ? releve : undefined;
  const d = distributeurArs(commune, change?.ars);
  return d && change ? { ...d, annonce: { par: change.par, depuis: change.dit, lien: change.lien } } : d;
}

function distributeurArs(commune: string, nouveau?: string): Distributeur | undefined {
  const raw = nouveau ?? (data.communes as Record<string, string | null>)[commune];
  if (!raw) {
    // Shared: the one whose notices are read, the CIREST's communes all read; none read, none named.
    const p = partage(commune);
    const fed = p?.par.find((d) => d.site);
    if (p && CIREST.communes.includes(commune)) return { nom: (fed ?? p.par[0]).nom, site: fed?.site ?? CIREST.site, avis: true, ...(fed ? {} : { par: "la CIREST" }), partage: p };
    return p && fed ? { nom: fed.nom, site: fed.site, avis: true, partage: p } : undefined;
  }
  const feed = FEEDS[raw];
  const east = CIREST.communes.includes(commune);
  const mairie = MAIRIES[commune];
  if (!feed && !east && mairie) return { nom: NAMES[raw] ?? raw, site: mairie.site, avis: true, par: mairie.par };
  return { nom: NAMES[raw] ?? raw, site: feed ?? (east ? CIREST.site : undefined), avis: !!feed || east, ...(east && !feed ? { par: "la CIREST" } : {}) };
}

/** The communes whose notices of cuts are read, in alphabetical order: what « avis lus » says on every page. */
export function lues(now: Date = new Date()): string[] {
  return Object.keys(data.communes).filter((c) => distributeur(c, now)?.avis).sort((x, y) => x.localeCompare(y, "fr"));
}
