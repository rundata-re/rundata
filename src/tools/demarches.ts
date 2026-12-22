/**
 * Where to apply for a passport, an identity card or a carte grise, answered by annuaire_services_publics: no list of
 * the town halls that take passport and identity card requests is open for La Réunion, so the answer says the steps and
 * links to the State's own search (ANTS), and, when a place is given, the town hall of its commune from the annuaire
 * with its address and phone, never said to take these requests. The carte grise is not asked at a town hall: the
 * ways service-public.gouv.fr gives. The links are the ones service-public.gouv.fr gives on its pages (read 22/12/2026).
 */
import * as annuaire from "../providers/annuaire.js";
import { INSEE } from "../places/insee.js";
import { resolvePlace } from "../places/resolve.js";
import type { Cache } from "../cache.js";
import { why } from "../types.js";
import { credits, notFound, text } from "./format.js";

/** A passport, an identity card or a carte grise asked (see estDemarche for the other « passeports »). */
const DEMARCHE = /passeports?\b|cartes? (?:nationales? )?d'identit[ée]|\bcni\b|cartes? grises?|certificats? d'immatriculation/i;
const CARTE_GRISE = /cartes? grises?|certificats? d'immatriculation/i;
const PASSEPORT = /passeports?\b/i;
const IDENTITE = /cartes? (?:nationales? )?d'identit[ée]|\bcni\b/i;
/**
 * The « passeports » that are not the travel document: the Passeport Mobilité (studies, training), the passeports
 * vacances, culture, loisirs, sport or jeunes, and any « passeport » followed by a capital (a scheme's name).
 */
const AUTRE_PASSEPORT = /passeports?\s+(?:pour\s+la\s+)?(?:mobilit[ée]|vacances|culture|loisirs|sports?|jeunes)(?!\p{L})/giu;
const PASSEPORT_NOMME = /[Pp]asseports?\s+([A-ZÀ-ÖØ-Þ][^\s,;:?!]*(?:\s+[^\s,;:?!]+){0,3})/g;
/** A capital after « passeport » names a scheme, unless the words that follow are a place (« passeport Saint-Paul »). */
const lieuApres = (mots: string) => {
  const m = mots.split(/\s+/);
  for (let n = m.length; n > 0; n--) if (resolvePlace(m.slice(0, n).join(" "))) return true;
  return false;
};
const sansAutrePasseport = (quoi: string) =>
  quoi.replace(AUTRE_PASSEPORT, " ").replace(PASSEPORT_NOMME, (tout: string, mots: string) => (lieuApres(mots) ? tout : " "));

/** Whether the question asks for a passport, an identity card or a carte grise. */
export const estDemarche = (quoi: string) => DEMARCHE.test(sansAutrePasseport(quoi));

/** The ANTS's search of the town halls for a passport or an identity card, as the pages F14929 and F1341 of service-public.gouv.fr write it. */
export const RENDEZ_VOUS = "https://passeport.ants.gouv.fr/services/geolocaliser-une-mairie-habilitee";
/** The pages of service-public.gouv.fr: the passport, the identity card, the carte grise of a used vehicle. */
export const FICHE_PASSEPORT = "https://www.service-public.gouv.fr/particuliers/vosdroits/F14929";
export const FICHE_IDENTITE = "https://www.service-public.gouv.fr/particuliers/vosdroits/F1341";
export const FICHE_CARTE_GRISE = "https://www.service-public.gouv.fr/particuliers/vosdroits/F1050";
/** The pre-application online, as service-public.gouv.fr links it. */
export const PRE_DEMANDE_PASSEPORT = "https://www.service-public.gouv.fr/particuliers/vosdroits/R42946";
export const PRE_DEMANDE_IDENTITE = "https://www.service-public.gouv.fr/particuliers/vosdroits/R45668";
/** The carte grise, each address as service-public.gouv.fr writes it on its page: the request online at the ANTS, its app, the professionals it lists. */
export const DEMANDE_EN_LIGNE = "https://www.service-public.gouv.fr/particuliers/vosdroits/R48603";
export const SIMPLIMMAT = "https://ants.gouv.fr/nos-missions/les-solutions-numeriques/simplimmat";
export const PROFESSIONNELS = "https://immatriculation.ants.gouv.fr/services-et-formulaires/geolocaliser-des-professionnels-habilites-a-limmatriculation";

export const APPELER = "Appelez-la pour savoir si elle prend ces demandes, sinon une autre mairie de l'île.";
const PAS_DE_LISTE = "Aucune liste ouverte ne dit quelles mairies de La Réunion prennent ces demandes : le moteur de recherche de l'ANTS donne les mairies et leurs rendez-vous.";

function carteGrise() {
  return text({
    resume:
      "La carte grise (certificat d'immatriculation) ne se demande pas en mairie. D'après service-public.gouv.fr, trois façons : sur le site de l'ANTS, " +
      "avec l'application Simplimmat.gouv (pour certains véhicules immatriculés au format AA-123-AA), ou chez un professionnel de l'automobile habilité.",
    liens: {
      demande_en_ligne_ants: DEMANDE_EN_LIGNE,
      simplimmat: SIMPLIMMAT,
      professionnels_habilites: PROFESSIONNELS,
      fiche_service_public: FICHE_CARTE_GRISE,
    },
  });
}

/** The town hall of the commune, from the annuaire: the « Mairie » itself before an annex or a mairie déléguée. */
async function mairieDe(cache: Cache, code: string): Promise<annuaire.Office | undefined> {
  const list = (await annuaire.search(cache, "mairie", code)).value.filter((o) => o.insee === code && /^mairie\b/i.test(o.nom));
  return list.find((o) => !/annexe|d[ée]l[ée]gu[ée]e/i.test(o.nom)) ?? list[0];
}

const ARTICLE = {
  passeport: "Un passeport",
  "carte d'identité": "Une carte d'identité",
  "passeport ou carte d'identité": "Un passeport ou une carte d'identité",
} as const;

export async function demarchesAnswer(cache: Cache, quoi: string, lieu: string | undefined) {
  const q = sansAutrePasseport(quoi);
  if (CARTE_GRISE.test(q) && !PASSEPORT.test(q) && !IDENTITE.test(q)) return carteGrise();
  const titre: keyof typeof ARTICLE = PASSEPORT.test(q) && !IDENTITE.test(q) ? "passeport" : IDENTITE.test(q) && !PASSEPORT.test(q) ? "carte d'identité" : "passeport ou carte d'identité";
  const res = lieu?.trim() ? resolvePlace(lieu) : null;
  if (lieu?.trim() && !res) return notFound(lieu);
  const code = res ? INSEE[res.lieu.commune] : undefined;
  let mairie: annuaire.Office | undefined;
  let indisponible = false;
  if (code) {
    try {
      mairie = await mairieDe(cache, code);
    } catch (err) {
      console.error(`source ${annuaire.SOURCE.id} indisponible:`, why(err));
      indisponible = true;
    }
  }
  return text({
    resume:
      `${ARTICLE[titre]} se demande dans une mairie qui prend ces demandes, pas forcément celle de sa commune, sur rendez-vous : ` +
      "faire d'abord la pré-demande en ligne, puis prendre rendez-vous par le moteur de recherche de l'ANTS." +
      (mairie ? ` La mairie de ${res!.lieu.commune} : ${mairie.adresse}${mairie.telephone ? `, tél. ${mairie.telephone}` : ""}. ${APPELER}` : ""),
    mairie: mairie
      ? { nom: mairie.nom, adresse: mairie.adresse, telephone: mairie.telephone, fiche: mairie.fiche || undefined, note: APPELER }
      : undefined,
    erreur: indisponible ? "L'annuaire de l'administration ne répond pas pour le moment : la mairie de la commune n'est pas donnée." : undefined,
    avertissements: [PAS_DE_LISTE],
    liens: {
      rendez_vous_ants: RENDEZ_VOUS,
      ...(titre !== "carte d'identité" ? { pre_demande_passeport: PRE_DEMANDE_PASSEPORT, fiche_passeport: FICHE_PASSEPORT } : {}),
      ...(titre !== "passeport" ? { pre_demande_carte_identite: PRE_DEMANDE_IDENTITE, fiche_carte_identite: FICHE_IDENTITE } : {}),
    },
    sources: mairie ? credits([annuaire.SOURCE]) : undefined,
  });
}
