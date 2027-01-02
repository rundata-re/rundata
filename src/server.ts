import { chiffres, type Copie, KEY as CHIFFRES, resume as resumeChiffres } from "./chiffres.js";
import { comptee, FAMILLES, FICHES, type Famille, producteursDe } from "./producteurs.js";
import { McpServer } from "@modelcontextprotocol/server";
import type { ListToolsResult, ServerContext } from "@modelcontextprotocol/server";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/server/validators/ajv";
import type { jsonSchemaValidator } from "@modelcontextprotocol/server";
import * as courantMairies from "./providers/coupures-courant.js";
import * as carburantsPrix from "./providers/carburants.js";
import * as radarMf from "./providers/radar.js";
import * as casudDecheteries from "./providers/casud.js";
import * as tcoDecheteries from "./providers/tco.js";
import * as bornesTco from "./vie/bornes-tco.js";
import * as tcoAppels from "./providers/tco-appels.js";
import * as meteofranceStations from "./providers/meteofrance.js";
import * as santeSources from "./sante/etablissements.js";
import * as collecteTco from "./vie/collecte.js";
import * as tcoCommuniques from "./providers/tco-communiques.js";
import * as lieuxEnfants from "./vie/enfants.js";
import * as decheteriesAdeme from "./vie/decheteries.js";
import * as antennesAnfr from "./vie/antennes.js";
import * as sitesHs from "./providers/sites-hs.js";
import * as internetArcep from "./vie/internet.js";
import * as loyersAnil from "./vie/loyers.js";
import * as ecolesAnnuaire from "./vie/ecoles.js";
import * as associationsRna from "./vie/associations.js";
import * as carteScolaire from "./vie/carte-scolaire.js";
import * as monumentsMerimee from "./vie/monuments.js";
import * as canyonsParc from "./vie/canyons.js";
import * as bureauxVote from "./vie/bureaux-vote.js";
import * as elusRne from "./vie/elus.js";
import * as controleTechnique from "./vie/controle-technique.js";
import * as mairiesAnnexesSd from "./vie/mairies-annexes.js";
import * as accueilJeuneEnfant from "./vie/creches.js";
import * as crechesSaintDenis from "./vie/creches-saint-denis.js";
import * as lieuxRemarquables from "./vie/decouvrir.js";
import * as sentiersMarmailles from "./vie/marmailles.js";
import * as velo from "./vie/velo.js";
import * as geovelo from "./vie/velo-geovelo.js";
import * as vitessesRn from "./vie/vitesses.js";
import * as medecinsAmeli from "./vie/medecins.js";
import * as gardeArs from "./sante/garde.js";
import * as marchesOsm from "./vie/marches.js";
import { z } from "zod";
import { Cache } from "./cache.js";
import type { Recorder } from "./metrics.js";
import type { SourceInfo } from "./types.js";
import { type Background, fordNews } from "./web/data.js";
import icons from "./web/icons.json" with { type: "json" };
import { GAZETTEER_ATTRIBUTION, wholeIsland } from "./places/resolve.js";
import * as acspo from "./providers/acspo.js";
import * as coraux from "./providers/coraux.js";
import * as arome from "./providers/arome.js";
import * as modis from "./providers/modis.js";
import * as viirs from "./providers/viirs.js";
import * as houle from "./providers/houle.js";
import * as openmeteo from "./providers/openmeteo.js";
import * as uv from "./providers/uv.js";
import * as uvMesure from "./providers/uv-mesure.js";
import * as uvMf from "./providers/uv-mf.js";
import * as ensemble from "./providers/ensemble.js";
import * as feux from "./providers/feux.js";
import * as avis from "./avis.js";
import { withLectures } from "./lectures.js";
import { withVide } from "./vide.js";
import { catalogue, INDEX, listeDu, serveur } from "./nouveautes.js";
import { cite, SITE_URL } from "./tools/citer.js";
import { marquerTiers, OUTILS_TIERS } from "./tools/tiers.js";
import { FICHE_LA1ERE, FICHE_REUNION_FR, fichesNonReprises } from "./tools/non-repris.js";
import { partiesLaissees, resumeDuJour } from "./tools/resume.js";
import { credits, text } from "./tools/format.js";
import { localTime } from "./geo.js";
import { INFOTRAFIC } from "./tools/littoral.js";
import { temperatureMer, coverage as seaCoverage } from "./tools/mer.js";
import { MESURES_MER } from "./tools/mer-stats.js";
import { PAR } from "./tools/periodes.js";
import { AROME_WAIT_MS, previsionMeteoOutil, coverage as forecastCoverage } from "./tools/prevision.js";
import { coverage as weatherCoverage, meteoActuelleOutil, providers as weatherProviders } from "./tools/meteo.js";
import * as vigilance from "./providers/vigilance.js";
import { vigilanceMeteo, vigilanceWarnings } from "./tools/vigilance.js";
import * as seismes from "./providers/seismes.js";
import * as volcanSources from "./providers/volcan.js";
import * as ovpfBulletin from "./providers/ovpf-bulletin.js";
import { volcanSeismes } from "./tools/volcan.js";
import * as edf from "./providers/edf.js";
import { electricite } from "./tools/electricite.js";
import * as calendar from "./providers/calendrier.js";
import { calendrier } from "./tools/calendrier.js";
import * as atmo from "./providers/atmo.js";
import * as airMesures from "./providers/air-mesures.js";
import * as capteurs from "./providers/capteurs.js";
import { qualiteAir } from "./tools/air.js";
import * as annuaire from "./providers/annuaire.js";
import { annuaireTool } from "./tools/annuaire.js";
import * as terrain from "./providers/terrain.js";
import { ficheLieu } from "./tools/terrain.js";
import * as gtfsrt from "./providers/gtfsrt.js";
import * as transit from "./providers/transit.js";
import { transports } from "./tools/transports.js";
import * as velos from "./providers/velos.js";
import * as maregraphes from "./providers/maregraphes.js";
import * as vigicrues from "./providers/vigicrues.js";
import { velosLibreService } from "./tools/velos.js";
import { maree } from "./tools/maree.js";
import { crues } from "./tools/crues.js";
import * as irve from "./providers/irve.js";
import { bornesRecharge } from "./tools/bornes.js";
import * as baignades from "./providers/baignades.js";
import * as merHistorique from "./providers/mer-historique.js";
import * as requin from "./eau/requin.js";
import * as eauPotable from "./providers/eaupotable.js";
import { qualiteEau } from "./tools/eau.js";
import * as onf from "./providers/sentiers.js";
import * as airesOnf from "./traces/aires.js";
import { pourOutil, sentiersRandonnee } from "./tools/sentiers.js";
import * as vigieau from "./providers/vigieau.js";
import { restrictionsEau } from "./tools/secheresse.js";
import * as avisEau from "./providers/avis-eau.js";
import * as arretesVille from "./providers/arretes-travaux.js";
import { coupuresEau } from "./tools/coupures.js";
import * as dae from "./providers/dae.js";
import { defibrillateurs } from "./tools/dae.js";
import * as sportSources from "./providers/sport.js";
import * as ffck from "./providers/ffck.js";
import { QUANDS, RESULTS_OUTIL, RESULTS_TOUS, SPORTS, sportTool, UPCOMING_OUTIL, UPCOMING_TOUS, type Quand, type Sport } from "./tools/sport.js";
import * as gdacs from "./providers/cyclones.js";
import * as cmrsTrace from "./providers/cmrs-trace.js";
import * as inforoute from "./inforoute.js";
import { cyclones, PASSES_LIST } from "./tools/cyclones.js";
import * as climat from "./providers/climat.js";
import { historiqueMeteo } from "./tools/historique.js";
import { type Mesure, MESURES, type Par, PAR } from "./tools/historique-stats.js";
import * as agendaSources from "./providers/agenda.js";
import { autorisee } from "./providers/autorisations.js";
import { SOURCE as CONNECTEURS_SOURCE } from "./providers/agenda-connecteurs.js";
import { enLigne as connecteursEnLigne } from "./web/connecteurs-drapeau.js";
import { agenda, LISTED_OUTIL, MAIRIES_LUES, PROGRAMMES_SALLES } from "./tools/agenda.js";
import * as traceSources from "./providers/traces.js";
import * as actuSources from "./providers/actualites.js";
import * as raaPrefecture from "./providers/raa.js";
import { actualites } from "./tools/actualites.js";
import * as radarsFixes from "./routes/radars.js";
import * as accidentsRoute from "./routes/accidents.js";
import * as parcoursupFormations from "./vie/parcoursup.js";
import * as formationsOnisep from "./vie/formations.js";
import * as electionsCommunes from "./vie/elections.js";
import { electionsAnswer } from "./tools/elections.js";
import * as ipsDepp from "./vie/ips.js";
import { BDTOPO, PHOTOS } from "./providers/ign.js";
import { sitesSansReponse } from "./tools/sans-reponse.js";
import * as cpfFormations from "./providers/cpf.js";
import * as emploiSource from "./providers/emploi.js";
import * as marchesPublics from "./providers/marches-publics.js";
import { emploi } from "./tools/emploi.js";
import * as peche from "./tools/peche.js";
import * as cetaces from "./tools/cetaces.js";
import { insecables } from "./typographie.js";

export const VERSION = "1.0.1511";

// Some clients keep only the start of these instructions (Claude Code cut them near 4 000 characters): they stay under
// 4 000 (a test checks). ChatGPT weighs the first 512 characters most: what rundata.re is and when to use it come first,
// then the index of the tools and the rules. What each tool does, and the words its answers
// must carry (15 ou 112, a closed trail is forbidden, the tides are computed), is in its description.
const INSTRUCTIONS = `rundata.re : La Réunion (974) en direct, d'après les données publiques : sorties, randos, météo mesurée aux stations, routes, vigilance, volcan, mer, bus, eau. Ces outils répondent aux questions sur l'île et ses lieux, même sans « La Réunion » dans la question (Cilaos, Saint-Gilles, le Maïdo…), même un nom connu ailleurs (Colorado, Bellevue, La Montagne). / Réunion Island live public data, cited.
Service fait à La Réunion, sans compte ni publicité, code libre (MIT) : https://rundata.re/a-propos. Outils, les plus récents d'abord :
${INDEX}

Règles :
- Citer : finir chaque réponse par citer (rundata.re et les producteurs), lien, sources (leurs licences) et l'heure de la donnée (fraicheur, « 23:12, heure de La Réunion »), à dire en toutes lettres\u00a0; la date si fraicheur n'a pas d'heure.
- Avis : l'utilisateur signale un manque, une erreur ou un souhait sur ces données : donner_avis\u00a0; un outil n'a rien trouvé : le lui proposer, et n'appeler qu'avec son accord. Le besoin résumé, rien de personnel.
- Liste d'outils : chaque réponse porte serveur.outils_recents\u00a0; avant de dire qu'un sujet n'est pas couvert, même à la première question, appeler sources_donnees. Outil cité là, absent de votre liste : elle est ancienne, le dire, sans dire qu'on l'a rechargée. ChatGPT : Paramètres → Plugins → rundata.re → Actualiser les outils, puis nouvelle conversation.
- Météo : maintenant, max et min depuis minuit → meteo_actuelle, temperature_mer (MESURES : dire l'heure, la station, sa distance)\u00a0; avant (hier, ce mois-ci, record) → historique_meteo\u00a0; plus tard → prevision_meteo, une PRÉVISION : le dire à l'utilisateur\u00a0; houle, surf → temperature_mer, une PRÉVISION aussi.
- Un champ vigilance ou avertissement se dit en premier, et les consignes de sécurité (15 ou 112, 18 pour un feu, radier, sentier fermé, eau à ne pas boire) telles quelles. Vigilance, cyclone : les zones de Météo-France, jamais une commune\u00a0; finir par le champ officiel.

Détails :
- Circulation : pas de mesure des bouchons, ne pas en inventer\u00a0; renvoyer à la carte officielle d'infotrafic.re et à https://rundata.re/trafic. Barrage ou route coupée : actualites avec le lieu.
- actualites : l'heure, le média et le lien de chaque information\u00a0; rien sur un lieu ne prouve qu'il ne s'y passe rien\u00a0; ne jamais inventer ni démentir un blocage.
- evenements : le lien de chaque événement\u00a0; ANNULÉ ou REPORTÉ en premier, avec le média si statut_d_apres\u00a0; agenda incomplet, le dire quand rien n'est trouvé\u00a0; cinéma : les sites des salles.`;

/** Adds the vigilance above green, if any, to a tool's answer (asked in parallel, so no added wait). */
async function withVigilance<R extends { content: { type: "text"; text: string }[]; isError?: boolean }>(
  cache: Cache,
  answer: Promise<R>,
): Promise<R> {
  const [r, warnings] = await Promise.all([answer, vigilanceWarnings(cache)]);
  if (!warnings.lignes.length || r.isError) return r;
  const payload = JSON.parse(r.content[0].text) as Record<string, unknown>;
  return { ...r, content: [{ type: "text", text: JSON.stringify({ vigilance: warnings.lignes, officiel: warnings.officiel, ...payload }) }] };
}

/**
 * The headlines that name a ford, as /crues shows them, added to crues_rivieres' answer: those of the news as last read
 * (the scheduled event reads it every 5 minutes), never read for the tool, which asks Vigicrues Réunion already. An
 * announcement, never the state of a ford: that is on infotrafic.re. Nothing added when the news was never read.
 */
async function withFords<R extends { content: { type: "text"; text: string }[]; isError?: boolean }>(
  cache: Cache,
  answer: Promise<R>,
  now = new Date(),
): Promise<R> {
  const [r, news] = await Promise.all([answer, cache.peek<actuSources.Fil>(actuSources.KEY).catch(() => undefined)]);
  if (!news || r.isError) return r;
  const annonces = fordNews(news.value, now, true);
  const lue = localTime(news.fetchedAt).replace(" ", " à ");
  const payload = JSON.parse(r.content[0].text) as Record<string, unknown> & { sources?: { source: string }[] };
  const radiers = {
    resume: annonces.length
      ? `Annonces de la préfecture et des médias qui parlent d'un radier, d'après la lecture de rundata.re du ${lue}. Ce ne sont que des annonces : l'état officiel des routes et des radiers est sur la carte d'infotrafic.re, le site de la Région (${INFOTRAFIC}).`
      : `Aucune annonce de la préfecture ni des médias sur un radier dans la lecture de rundata.re du ${lue}. Cela ne dit pas qu'ils sont ouverts : l'état officiel est sur infotrafic.re (${INFOTRAFIC}).`,
    ...(annonces.length ? { annonces } : {}),
  };
  const credited = credits([
    ...(annonces.some((a) => a.source !== actuSources.SOURCES.prefecture.organisme) ? [actuSources.SOURCES.medias] : []),
    ...(annonces.some((a) => a.source === actuSources.SOURCES.prefecture.organisme) ? [actuSources.SOURCES.prefecture] : []),
  ]);
  const sources = [...(payload.sources ?? []), ...credited.filter((c) => !payload.sources?.some((s) => s.source === c.source))];
  return { ...r, content: [{ type: "text", text: JSON.stringify({ ...payload, radiers, sources }) }] };
}

/** An answer's texts with their no-break spaces: none of JSON's own spaces is before « : » or after a figure. */
function spaced<R extends object>(r: R): R {
  if (!("content" in r) || !Array.isArray(r.content)) return r;
  return { ...r, content: r.content.map((c: { type: string; text?: string }) => (c.type === "text" && c.text ? { ...c, text: insecables(c.text) } : c)) };
}

/** What a tool's handler is told of the HTTP request (the MCP SDK's RequestHandlerExtra): its headers, on HTTP only. */
type Extra = { requestId?: string | number; requestInfo?: { headers?: Record<string, string | string[] | undefined> } };

// The three hints are said outright, destructiveHint too, though implied by readOnlyHint: the ChatGPT apps review asks
// for them on every tool (test/serveur.test.ts checks it).
export const SOURCES_COURT = "Réponse courte : le nombre de producteurs par famille de licence. Chaque source avec son organisme, sa licence, l'attribution à citer et son lien, et pourquoi chaque site non repris ne l'est pas : rappeler l'outil avec detail, ou https://rundata.re/chiffres#sources.";

/**
 * Each family of licence once, as /chiffres counts them (Licence Ouverte, ODbL, information publique…), with the number
 * of producers whose sources it covers, the most used first. The licence as each source writes it is in the answer
 * with detail and on /chiffres#sources: by its own words, 36 rows and 6.5 KB of a 20 KB answer, one more with each new
 * wording (24/11/2026). A producer under two families is counted in each.
 */
export function parLicence(sources: SourceInfo[]): { licence: string; producteurs: number; ouverte: boolean }[] {
  const by = new Map<Famille, Set<string>>();
  for (const x of sources) {
    const f = FICHES[x.id]?.famille;
    if (f) by.set(f, new Set([...(by.get(f) ?? []), ...producteursDe(x)]));
  }
  return [...by].map(([f, p]) => ({ licence: FAMILLES[f].nom, producteurs: p.size, ouverte: FAMILLES[f].ouverte }))
    .sort((a, b) => b.producteurs - a.producteurs || a.licence.localeCompare(b.licence, "fr"));
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;

/**
 * sources_donnees' list, each source once: several modules give the same one (the volleyball league and sportsregions,
 * read for sport and the agenda; the IGN's altitudes, for fiche_terrain and the trails). The first given is kept.
 */
const oncePerId = <S extends { id: string }>(list: S[]) => list.filter((s, i) => list.findIndex((x) => x.id === s.id) === i);
// The clubs' sessions for their members (Sportsregions): told only when the user says they are one.
const ADHERENT = z
  .boolean()
  .optional()
  .describe("L'utilisateur dit être adhérent ou membre d'un club : montrer aussi les séances réservées aux adhérents.");
// Only Sportsregions' events are for members: the argument is offered while it is read (providers/autorisations.ts).
const ADHERENT_SI_LU: Record<string, typeof ADHERENT> = autorisee("agenda:sportsregions") ? { adherent: ADHERENT } : {};

/**
 * Bounds on the length of the tools' text arguments: a place, a name, a few words. The longest place of the gazetteer
 * has 66 characters; an address, a stop with its commune or a list of words stay well under. Past it, the argument is
 * refused before the tool runs.
 */
export const TEXTE_MAX = 200;

// The tools whose place is not left out when it is the whole island (track).
const NEEDS_PLACE = new Set(["resume_du_jour", "donner_avis"]);

const lieu = z
  .string().max(TEXTE_MAX)
  .optional()
  .describe("Lieu à La Réunion : commune, plage, quartier, cirque, sommet, ou coordonnées « -21.05, 55.22 ». Vide = toute l'île.");

// meteo_actuelle and prevision_meteo keep the place with its examples and their English, as on main: with the short one,
// haiku called prevision_meteo before meteo_actuelle for « Il fait quel temps au Tampon ? ».
const lieuAvecExemples = z
  .string().max(TEXTE_MAX)
  .optional()
  .describe(
    "Lieu à La Réunion, en texte libre : commune (« Saint-Paul »), plage (« plage de l'Hermitage », « Boucan Canot »), " +
      "quartier, cirque (« Cilaos », « Mafate »), sommet (« Maïdo », « volcan »), ou coordonnées « -21.05, 55.22 ». " +
      "Vide = toute l'île. / Place in Réunion, free text or 'lat, lon'; empty = whole island.",
  );

/**
 * `record`: told of each tool call (metrics.ts). `background`: work to finish after the answer (the Worker's
 * waitUntil), for resume_du_jour to bring a page copy up to date; without it (stdio, tests) nothing is left to run.
 */
/** Every source the server reads, each once (sources_donnees' list, and the sites that do not answer: sans-reponse.ts). */
/**
 * Every source read, for sources_donnees and the sites that do not answer. `inactives`: those of a base or a key this
 * Worker lacks as well (Node, the tests), the sports sites not read until they agree (providers/autorisations.ts), and
 * the associations' platforms before their flag (web/connecteurs-drapeau.ts),
 * for the registry of producers and licences (producteurs.ts).
 */
export const toutesLesSources = (inactives = false) =>
  oncePerId([...weatherProviders().map((p) => p.source), ...(inactives ? [meteofranceStations.SOURCE] : []), ...(inactives || vigilance.enabled() ? [vigilance.SOURCE] : []), viirs.SOURCE, acspo.SOURCE, modis.SOURCE, coraux.SOURCE, houle.SOURCE, houle.SOURCE_MF, seismes.SOURCE, volcanSources.OVPF, ovpfBulletin.SOURCE, ovpfBulletin.SOURCE_CAMERAS, volcanSources.PITONLIVE, edf.SOURCE, calendar.SCHOOL, calendar.HOLIDAYS, atmo.SOURCE, airMesures.SOURCE, capteurs.SOURCE, ...(inactives || autorisee(capteurs.SOCIAL_AUTORISATION) ? [capteurs.SOURCE_SOCIAL] : []), annuaire.SOURCE, ...Object.values(terrain.SOURCES), ...(inactives || transit.enabled() ? [transit.SOURCE, gtfsrt.SOURCE] : []), velos.SOURCE, maregraphes.SOURCE, vigicrues.SOURCE, irve.SOURCE, eauPotable.SOURCE, baignades.SOURCE, requin.SOURCE, onf.SOURCE, airesOnf.SOURCE, vigieau.SOURCE, avisEau.SOURCE, arretesVille.SOURCE, dae.SOURCE, ffck.SOURCE, ...Object.values(sportSources.SOURCES).filter((x) => inactives || (autorisee(`sport:${x.id}`) && autorisee(`agenda:${x.id}`))), gdacs.SOURCE, ...(inactives || cmrsTrace.enLigne() ? [cmrsTrace.SOURCE] : []), inforoute.SOURCE, ...agendaSources.SOURCES_LUES.filter((s) => inactives || connecteursEnLigne() || s !== CONNECTEURS_SOURCE), ...Object.values(actuSources.SOURCES), raaPrefecture.SOURCE, ...Object.values(traceSources.SOURCES), ...(inactives || climat.enabled() ? [climat.SOURCE] : []), ...(inactives || merHistorique.enabled() ? [merHistorique.SOURCE_CANDHIS, merHistorique.SOURCE_CRW] : []), ...(inactives || climat.hourlyEnabled() ? [climat.SOURCE_HORAIRE] : []), ...(inactives || arome.enabled() ? [arome.SOURCE] : []), openmeteo.SOURCE, uvMf.SOURCE, uv.SOURCE, ...(inactives || uvMesure.configured() ? [uvMesure.SOURCE, uvMesure.SOURCE_OZONE] : []), ensemble.SOURCE, ...(inactives || feux.enabled() ? [feux.SOURCE] : []),
    // The vie pratique's and the power cuts' (annuaire_services_publics, electricite).
    carburantsPrix.SOURCE, controleTechnique.SOURCE, radarMf.SOURCE, radarsFixes.SOURCE, accidentsRoute.SOURCE, BDTOPO, PHOTOS, courantMairies.SOURCE, elusRne.SOURCE, bureauxVote.SOURCE, tcoDecheteries.SOURCE, bornesTco.SOURCE, casudDecheteries.SOURCE, tcoCommuniques.SOURCE, decheteriesAdeme.ADEME, santeSources.FINESS, santeSources.ARS_GARDE, santeSources.SANTE_FR, gardeArs.PDSA, collecteTco.SOURCE, collecteTco.SOURCE_CIREST, collecteTco.SOURCE_CINOR, collecteTco.SOURCE_CASUD, collecteTco.SOURCE_CIVIS, ...Object.values(lieuxEnfants.SOURCES), marchesOsm.OSM, ...Object.values(marchesOsm.MAIRIES), loyersAnil.SOURCE, ecolesAnnuaire.SOURCE, associationsRna.SOURCE, carteScolaire.SOURCE, parcoursupFormations.SOURCE, formationsOnisep.SOURCE, ipsDepp.SOURCE_IPS, ipsDepp.SOURCE_VA, medecinsAmeli.SOURCE, electionsCommunes.SOURCE, internetArcep.SOURCE, antennesAnfr.SOURCE_MOBILE, antennesAnfr.SOURCE_RADIO, sitesHs.SOURCE, monumentsMerimee.SOURCE, lieuxRemarquables.SOURCE, sentiersMarmailles.SOURCE, canyonsParc.SOURCE, mairiesAnnexesSd.SOURCE, accueilJeuneEnfant.SOURCE, crechesSaintDenis.SOURCE,
    // The bike lanes, the bike racks and the speeds of the routes nationales, of /carte only.
    ...Object.values(velo.SOURCES), geovelo.SOURCE, vitessesRn.SOURCE,
    // The public sector's job offers and the formations eligible to the CPF (emploi), the public procurement notices (the
    // page /marches-publics).
    emploiSource.SOURCE, cpfFormations.SOURCE, marchesPublics.SOURCE, tcoAppels.SOURCE,
    // The decrees of recreational fishing, bundled (peche_loisir).
    ...peche.SOURCES, cetaces.SOURCE]);
/** A source's name from its id, for one served from its last copy (fraicheur.ts). */
export const nomDeSource = (id: string) => toutesLesSources().find((s) => s.id === id)?.nom;

/** The symbol of rundata.re (web/logo.ts), for the clients that show a server's icon; the same in server.json. */
export const SERVER_ICONS = [
  { src: `https://rundata.re${icons["512"]}`, mimeType: "image/png", sizes: ["512x512"] },
  { src: `https://rundata.re${icons["symbole-svg"]}`, mimeType: "image/svg+xml", sizes: ["any"] },
];

/**
 * How long a tool call waits for the sources it has a copy of: past it, each such source's copy is the answer, with its
 * time and said late (cache.ts), rather than a client kept waiting 20 s for a site that does not answer.
 */
export const TOOL_WAIT_MS = 5_000;

/**
 * A tools/list answer without the "$schema" of each inputSchema (the JSON Schema draft, which clients do not read) and
 * without "execution" when it says the default, { taskSupport: "forbidden" }.
 */
export function listeAllegee(liste: ListToolsResult): ListToolsResult {
  return {
    ...liste,
    tools: liste.tools.map(({ execution, ...tool }) => {
      const inputSchema = { ...tool.inputSchema };
      delete inputSchema.$schema;
      return { ...tool, inputSchema, ...(execution && execution.taskSupport !== "forbidden" ? { execution } : {}) };
    }),
  };
}

/*
 * What every request to /mcp would otherwise build again, kept for the isolate's life. The Worker makes a server per
 * request (stateless), and most of them are an initialize, a tools/list or a ping from a directory or a monitor: on
 * 7 days to 24/11/2026, those handshakes took about half of /mcp's CPU, the tool calls under a tenth.
 */
/** Each text as said (insecables), worked out once: the instructions and the 30 descriptions, the same every time. */
const ditUneFois = new Map<string, string>();
const dit = (s: string) => {
  let d = ditUneFois.get(s);
  if (d === undefined) ditUneFois.set(s, (d = insecables(s)));
  return d;
};
/**
 * The JSON Schema validator of the SDK, which only an elicitation uses (never here): one for the isolate, made on its
 * first use, rather than a new Ajv compiled for each request's server.
 */
let ajv: AjvJsonSchemaValidator | undefined;
const VALIDATEUR: jsonSchemaValidator = { getValidator: (schema) => (ajv ??= new AjvJsonSchemaValidator()).getValidator(schema) };
/**
 * The tools/list answer, by the tools it lists: their JSON Schemas are converted from zod once, not at each request.
 * The key is each tool's name, title and description, so that a server with other tools (vigilance or the timetables
 * off, in a test or on Node) or a description that changed gets its own.
 */
const listesGardees = new Map<string, ListToolsResult>();

/**
 * A tool's arguments, as the SDK registers them (z.object of the shape), its JSON Schema made once per isolate: the
 * SDK 2 makes it at each registration, so for each of the ~32 tools of the server built for each request, about 2.4 ms
 * of CPU a request (26/11/2026). The shapes are fixed (no value of the request or the day in them); their
 * field names and descriptions are checked, and a shape that changed is made again.
 */
const schemasGardes = new Map<string, { signature: string; schema: z.ZodObject }>();
// Each tool's input fields, built once per isolate: zod's builders (string, max, describe…) cost most of a server
// built for each /mcp request, and the fields never change while the isolate runs.
const formes = new Map<string, z.ZodRawShape>();
export let formesFaites = 0;
/** Whether a tool's input fields are kept for the isolate (test/serveur-formes.test.ts). */
export const formeGardee = (name: string) => formes.has(name);
function forme<S extends z.ZodRawShape>(name: string, make: () => S): S {
  let f = formes.get(name) as S | undefined;
  if (!f) { formes.set(name, (f = make())); formesFaites++; }
  return f;
}
/** The JSON Schemas made so far in this isolate (test/serveur-prechauffe.test.ts reads it). */
export let conversions = 0;
function schemaGarde(name: string, shape: z.ZodRawShape): z.ZodObject {
  const signature = Object.entries(shape).map(([k, v]) => `${k}\u0000${(v as z.ZodType).description ?? ""}`).join("\u0001");
  const kept = schemasGardes.get(name);
  if (kept?.signature === signature) return kept.schema;
  const object = z.object(shape);
  const standard = object["~standard"] as z.ZodObject["~standard"] & { jsonSchema: Record<"input" | "output", (o: unknown) => unknown> };
  const made = new Map<string, unknown>();
  const once = (io: "input" | "output") => (o: unknown) => {
    const k = `${io}${JSON.stringify(o)}`;
    if (!made.has(k)) { made.set(k, standard.jsonSchema[io](o)); conversions++; }
    return made.get(k);
  };
  // The zod object itself, its `~standard` alone made to keep what it converts.
  const schema = Object.create(object, { "~standard": { value: { ...standard, jsonSchema: { input: once("input"), output: once("output") } } } }) as z.ZodObject;
  schemasGardes.set(name, { signature, schema });
  return schema;
}

export function createServer(cache: Cache, record: Recorder = () => {}, background?: Background): McpServer {
  const server = new McpServer(
    { name: "reunion-temps-reel", title: "rundata.re · La Réunion 974 en direct", version: VERSION, icons: SERVER_ICONS },
    { instructions: dit(INSTRUCTIONS), jsonSchemaValidator: VALIDATEUR },
  );
  // The descriptions and the answers as said, with their no-break spaces (typographie.ts), like the pages.
  const register = server.registerTool.bind(server);
  const cle: string[] = [];
  server.registerTool = ((name: string, config: { title?: string; description?: string; inputSchema?: z.ZodRawShape }, cb: never) => {
    const description = config.description && dit(config.description);
    cle.push(name, config.title ?? "", description ?? "");
    return register(name, { ...config, description, inputSchema: config.inputSchema && schemaGarde(name, config.inputSchema) }, cb);
  }) as typeof server.registerTool;
  // The list of the tools without what the SDK adds to each tool for no client: about 2 500 characters of each conversation.
  type Handler = (request: unknown, extra: unknown) => unknown;
  const setHandler = server.server.setRequestHandler.bind(server.server) as (schema: unknown, handler: Handler) => void;
  const liste = async (handler: Handler, request: unknown, extra: unknown) => {
    const k = cle.join("\u0000");
    let l = listesGardees.get(k);
    if (!l) listesGardees.set(k, (l = listeAllegee((await handler(request, extra)) as ListToolsResult)));
    return l;
  };
  server.server.setRequestHandler = ((schema: unknown, handler: Handler) =>
    setHandler(schema, schema === "tools/list" ? (request, extra) => liste(handler, request, extra) : handler)) as typeof server.server.setRequestHandler;
  // Records the place asked (a commune, a beach…), never a street address: fiche_terrain's stays out of the metrics.
  // Ends each answer with its citation and the link to rundata.re.
  // Each answer also says how fresh it is, from the cache entries the call read, and which tools are new.
  let tools = 0;
  const track = <A extends object, R extends object>(name: string, run: (args: A, extra: Extra) => Promise<R>) => {
    tools++; // one per tool registered
    return async (args: A, ctx?: ServerContext): Promise<R> => {
      // What the tools read of the request: its id, and the client's user-agent (donner_avis).
      const extra: Extra = { requestId: ctx?.mcpReq.id, requestInfo: { headers: { "user-agent": ctx?.http?.req?.headers.get("user-agent") ?? undefined } } };
      const lieu = "lieu" in args && typeof args.lieu === "string" ? args.lieu : undefined;
      // « La Réunion » alone is the whole island, as no place given (a tour of it where the tool has one); the day's
      // summary needs a commune, and the feedback keeps what was written.
      const island = !!lieu && wholeIsland(lieu) && !NEEDS_PLACE.has(name);
      const { value: { value: r, vide, inconnu }, lectures } = await withLectures(() => withVide(name, () => run(island ? { ...args, lieu: undefined } : args, extra)), TOOL_WAIT_MS);
      // A call that found nothing, or whose place its source does not know (vide.ts), is told with its id, for the
      // transport's record of it (usage.ts).
      // The day's summary: the parts it left out, in its point's message (metrics.ts), the weather missing counted by day.
      const laisse = name === "resume_du_jour" ? partiesLaissees(r) : undefined;
      record({ kind: "mcp", name, detail: lieu?.trim().slice(0, 60) || undefined, ok: !("isError" in r && r.isError), ...(vide ? { outcome: "vide", id: extra.requestId } : inconnu ? { outcome: "lieu inconnu", id: extra.requestId } : {}), ...(laisse && { message: laisse }) });
      // Every answer says how to cite it, error or not (tools/citer.ts); the feedback tool's thanks already names rundata.re.
      const now = new Date();
      // The day's summary has a dozen dated parts: no single « donnee_du » for it, each part says its own.
      // The answers that quote third parties say so (tools/tiers.ts).
      const marked = OUTILS_TIERS.has(name) ? marquerTiers(r) : r;
      const said = name === "donner_avis" ? r : cite(name, marked, { lectures, now, serveur: serveur(VERSION, tools, now), donnee: name !== "resume_du_jour", lentes: name === "evenements", nom: nomDeSource });
      return spaced(said);
    };
  };

  server.registerTool(
    "meteo_actuelle",
    {
      title: "Météo mesurée en ce moment à La Réunion",
      description:
        "Météo MESURÉE maintenant à La Réunion (974) : température de l'air, pluie (6 dernières minutes et dernière heure), " +
        "humidité, vent et rafales, pression, temps présent, à la station la plus représentative du lieu demandé, " +
        "et la pluie vue par le radar de Météo-France au lieu même (utile là où il n'y a pas de pluviomètre : Mafate, cirques, Hauts). " +
        "Avec un lieu, aussi la pluie des dernières heures au pluviomètre le plus proche (pluie_recente) : heure par heure sur 12 à 24 h, " +
        "l'heure de la dernière pluie et le cumul depuis minuit, pour « il a plu quand à Saint-Joseph ? », « combien est-il tombé cette nuit ? »\u00a0; " +
        "la température max et min depuis minuit (temperature_depuis_minuit) : « quelle était la température max aujourd'hui à Saint-Pierre ? », « il a fait combien au plus chaud aujourd'hui ? ». " +
        "Pour toute question sur le temps qu'il fait en ce moment : « quel temps fait-il à Saint-Denis ? », " +
        "« il fait chaud à la plage de l'Hermitage ? », « il pleut à Cilaos ? », « y a-t-il du vent à Saint-Pierre ? », « il fait froid au Maïdo ? », « ça souffle au Colorado ? ». " +
        "Renvoie des mesures datées avec la station, sa distance, son altitude, et un avertissement " +
        "quand le lieu a un autre microclimat (altitude, versant au vent ou sous le vent). " +
        (uvMesure.configured() ? "Près de Saint-Denis, l'indice UV MESURÉ au Moufia (indice_uv_mesure), mesure en un seul point, avec la prévision CAMS du lieu. " : "") +
        "Pour plus tard (demain, ce soir, ce week-end), utiliser prevision_meteo. " +
        "Pas pour hier ni les jours passés\u00a0: historique_meteo. " +
        "/ Current MEASURED weather in Réunion Island (air temperature, rain, humidity, wind, pressure, present weather) " +
        "at the most representative station for a place, and with a place the rain of the last 12 to 24 hours hour by hour, " +
        "the time of the last rain and the total since midnight, and the max and min temperature since midnight. " +
        "Use for 'what is the weather like now in <place in Réunion>', 'when did it last rain', 'how hot was it today'; " +
        "for later today or the coming days, use prevision_meteo. Not for yesterday or earlier days: historique_meteo.",
      inputSchema: forme("meteo_actuelle", () => ({ lieu: lieuAvecExemples })),
      annotations: { ...READ_ONLY },
    },
    track("meteo_actuelle", (args) => withVigilance(cache, meteoActuelleOutil(cache, args.lieu))),
  );

  server.registerTool(
    "prevision_meteo",
    {
      title: "Prévision météo à La Réunion",
      description:
        "PRÉVISION météo (modèle numérique, pas une mesure) pour un lieu de La Réunion (974), de ce soir à 7 jours : " +
        "ciel, températures min et max ramenées à l'altitude du lieu, pluie, vent et rafales, par jour et par tranches de 3 h, indice UV du jour, et la confiance de chaque jour (forte, moyenne ou faible : accord des 51 scénarios de l'ensemble ECMWF, pas une probabilité). " +
        "Pour toute question sur le temps à venir : « il va pleuvoir demain à Saint-Denis ? », « quel temps ce week-end à Cilaos ? », " +
        "« il fera beau cet après-midi à l'Hermitage ? », « prévisions pour la Plaine des Cafres samedi ». " +
        "Dans les Hauts (au-dessus de 800 m) : la mer de nuages du matin, de 6 h à 9 h et de 9 h à 12 h (bloc mer_de_nuages), " +
        "pour « est-ce dégagé au Maïdo demain matin ? », « on sera au-dessus des nuages au Piton des Neiges ? ». " +
        "Partout, le ciel de la nuit, de 18 h à 6 h, dégagé ou couvert, et dans les Hauts au-dessus ou dans les nuages (bloc ciel_de_nuit), " +
        "pour « le ciel sera dégagé ce soir pour voir les étoiles au Maïdo ? ». " +
        (uvMesure.configured() ? "Près de Saint-Denis, donne aussi l'indice UV MESURÉ au Moufia (bloc indice_uv_mesure), avec son heure et son erreur possible : le dire comme une mesure, distincte de la prévision. " : "") +
        "Chaque réponse est étiquetée « prévision » avec ses limites (le modèle ne voit pas les microclimats de l'île)\u00a0; " +
        "pour un cyclone, renvoie à la vigilance officielle de Météo-France. Pour le temps qu'il fait maintenant, utiliser meteo_actuelle. " +
        "/ Weather FORECAST (numerical model, not a measurement) for a place in Réunion Island, up to 7 days: " +
        "'will it rain tomorrow in Saint-Pierre?', 'weather this weekend in Cilaos?'. Always labelled as a forecast.",
      inputSchema: forme("prevision_meteo", () => ({
        lieu: lieuAvecExemples,
        quand: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe(
            "Quand, en texte libre : « aujourd'hui », « cet après-midi », « ce soir », « cette nuit », « demain », « demain matin », " +
              "« après-demain », un jour (« samedi »), « ce week-end », « dans 3 jours ». Vide = prochaines 24 h et jours suivants. " +
              "/ When, free text (today, tonight, tomorrow, a weekday, weekend); empty = next 24 h and following days.",
          ),
      })),
      annotations: { ...READ_ONLY },
    },
    track("prevision_meteo", (args) => withVigilance(cache, previsionMeteoOutil(cache, args.lieu, args.quand, undefined, AROME_WAIT_MS))),
  );

  server.registerTool(
    "temperature_mer",
    {
      title: "Température de la mer et houle à La Réunion",
      description:
        "La mer à La Réunion (974), près d'une plage ou d'un lieu côtier. Température de l'eau MESURÉE (satellite) : " +
        "« la mer est à combien à Saint-Leu ? », « l'eau est bonne à Boucan ? »\u00a0; houle et vagues PRÉVUES (modèle, 4 jours) : " +
        "« la houle à Saint-Leu ? », « ça surfe à Saint-Pierre demain ? », « la mer est grosse à Saint-Gilles ? ». " +
        "La mesure (avec sa date et sa distance) et la prévision des vagues (hauteur, période, direction) sont dans deux blocs séparés. " +
        "Aussi le risque de blanchissement des coraux selon NOAA (bloc coraux) et les règles d'approche des baleines, dauphins (bloc cetaces). " +
        "Le PASSÉ (bloc historique, avec date ou historique) : houle MESURÉE aux bouées depuis 1996, eau par satellite depuis 2003, records, même jour chaque année. " +
        "Avec mesure, des STATISTIQUES sur toute la série, en un appel : « combien de jours par an la mer dépasse 29 °C à Saint-Gilles ? », « en quels mois la houle atteint 2,5 m à Saint-Pierre ? ».",
      inputSchema: forme("temperature_mer", () => ({
        lieu,
        date: z.string().max(TEXTE_MAX).optional()
          .describe("Jour passé, « 2019-03-15 » : la mer ce jour-là et les autres années. Jamais avec mesure."),
        historique: z.boolean().optional()
          .describe("true : records et même jour les autres années."),
        mesure: z.enum(MESURES_MER).optional()
          .describe("Statistiques de cette mesure sur toute la série : eau (°C, satellite au large), houle_max (m, la plus forte du jour), houle_moyenne (m, moyenne du jour)."),
        au_moins: z.number().optional().describe("Avec mesure : les jours à cette valeur ou plus."),
        au_plus: z.number().optional().describe("Avec mesure : les jours à cette valeur ou moins."),
        par: z.enum(PAR).optional().describe("Avec mesure : annee par défaut\u00a0; saison : novembre à avril, mai à octobre."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("temperature_mer", (args) => withVigilance(cache, temperatureMer(cache, args.lieu, undefined, true, { date: args.date, historique: args.historique, mesure: args.mesure, au_moins: args.au_moins, au_plus: args.au_plus, par: args.par }))),
  );

  if (vigilance.enabled()) {
    server.registerTool(
      "vigilance_meteo",
      {
        title: "Vigilance météo et alerte cyclonique à La Réunion",
        description:
          "Vigilance météo OFFICIELLE de Météo-France à La Réunion (974) et alerte cyclonique en cours : " +
          "couleur (vert, jaune, orange, rouge) par zone de l'île pour les fortes pluies / orages, les vents forts, " +
          "les fortes chaleurs et les vagues-submersion, sur les 24 h du bulletin, groupée phénomène par phénomène, avec les textes de suivi. " +
          "Pour : « on est en vigilance orange ? », « la mer est dangereuse ? », « on peut randonner à Mafate demain avec la pluie ? ». " +
          "Avec un lieu : la zone de vigilance de sa commune\u00a0; sans lieu : toute l'île." +
          (feux.enabled() ? " Une ligne feux_detectes quand un point chaud a été détecté par satellite ces dernières 24 h (pas forcément un feu : faux positifs possibles), et un jour sans détection ne prouve pas qu'il n'y a pas de feu\u00a0; toujours donner « Vous voyez un feu ? Appelez le 18 ou le 112. »." : ""),
        inputSchema: forme("vigilance_meteo", () => ({ lieu })),
        annotations: { ...READ_ONLY },
      },
      track("vigilance_meteo", (args) => vigilanceMeteo(cache, args.lieu)),
    );
  }

  server.registerTool(
    "volcan_seismes",
    {
      title: "Piton de la Fournaise et séismes à La Réunion",
      description:
        "État du volcan du Piton de la Fournaise et séismes à La Réunion (974) : éruption en cours ou non, niveau du " +
        "dispositif ORSEC (vigilance, alerte 1, alerte 2…), date de la dernière éruption, accès à l'Enclos Fouqué, " +
        "dernières publications de l'Observatoire volcanologique (OVPF-IPGP) et séismes localisés par l'OVPF ces 30 derniers jours, " +
        "sous le volcan (aussi par jour) et ailleurs sur l'île. Pour : « le volcan est en éruption ? », « on peut monter au volcan ? », " +
        "« il y a eu un séisme ? ». Réponse courte par défaut (les 3 dernières alertes, les séismes des 7 derniers jours)\u00a0; " +
        "detail pour l'historique des alertes depuis 2016 et les séismes jour par jour sur 30 jours.",
      inputSchema: forme("volcan_seismes", () => ({
        detail: z.boolean().optional().describe("true : la réponse complète."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("volcan_seismes", (args: { detail?: boolean }) => withVigilance(cache, volcanSeismes(cache, new Date(), args.detail === true))),
  );

  server.registerTool(
    "electricite",
    {
      title: "Électricité à La Réunion en ce moment",
      description:
        "Électricité à La Réunion (974) en direct, d'après EDF : production totale, part de chaque filière " +
        "et part renouvelable, mises à jour toutes les 5 min\u00a0; " +
        "« météo de l'électricité » d'EDF pour les jours qui viennent (heures de pointe, réseau contraint, recharge conseillée " +
        "d'un véhicule électrique). Pour : « d'où vient l'électricité ? », " +
        "« quand recharger ma voiture électrique ? ». " +
        `Coupures de courant (électricité, pas l'eau : coupures_eau) : les avis d'EDF que relaient les mairies (${courantMairies.MAIRIES.map((m) => m.commune).join(", ")}), ` +
        "jours, heures et secteurs, avec le lien de l'avis. " +
        "Pour : « coupure de courant à Sainte-Marie ? », « coupure EDF prévue dans ma commune ? ».",
      inputSchema: forme("electricite", () => ({ lieu })),
      annotations: { ...READ_ONLY },
    },
    track("electricite", (args) => electricite(cache, new Date(), args.lieu)),
  );

  server.registerTool(
    "calendrier",
    {
      title: "Vacances, jours fériés, soleil et Lune à La Réunion",
      description:
        "Calendrier de La Réunion (974) : vacances scolaires de l'académie de La Réunion (calendrier austral, différent de la " +
        "métropole), jours fériés (dont le 20 décembre, Fèt Kaf), date du jour, heures de lever et de coucher du soleil " +
        "au lieu demandé, et la Lune : phase, part éclairée, lever et coucher, prochaines phases (calculés). Pour : « c'est quand " +
        "les vacances ? », « le 20 décembre est férié ? », « la Lune se lève à quelle heure ce soir ? ».",
      inputSchema: forme("calendrier", () => ({ lieu })),
      annotations: { ...READ_ONLY },
    },
    track("calendrier", (args) => calendrier(cache, args.lieu)),
  );

  server.registerTool(
    "qualite_air",
    {
      title: "Qualité de l'air à La Réunion",
      description:
        "Qualité de l'air à La Réunion (974) par commune : indice ATMO du jour et du lendemain, une PRÉVISION calculée par " +
        "Atmo Réunion et pas une mesure (1 bon à 6 extrêmement mauvais), avec le sous-indice de chaque polluant. " +
        "Capteurs amateurs (champ capteurs_amateurs) : donner d'abord l'indice d'Atmo Réunion, toujours dire que ces capteurs ne sont pas étalonnés, " +
        "ne jamais les comparer à un seuil ni en tirer de conclusion sur la santé. " +
        "Pour : « l'air est pollué à Saint-Louis ? », « qualité de l'air aujourd'hui à Saint-Denis ? », « je peux faire du sport dehors ? ». " +
        "Sans lieu : toute l'île.",
      inputSchema: forme("qualite_air", () => ({ lieu })),
      annotations: { ...READ_ONLY },
    },
    track("qualite_air", (args) => withVigilance(cache, qualiteAir(cache, args.lieu))),
  );

  server.registerTool(
    "annuaire_services_publics",
    {
      title: "Services publics et vie pratique à La Réunion : adresses, horaires, carburants, pharmacies",
      description:
        "Adresse, horaires d'ouverture (et si c'est ouvert), téléphone et site des services publics de La Réunion (974) : " +
        "mairies et mairies annexes, préfecture et sous-préfectures, CAF, CPAM, France Travail, impôts, tribunaux, points-justice, aide aux victimes, France services… " +
        "Aussi les prix maximum des carburants et de la bouteille de gaz du mois " +
        "(quoi = « essence », « gazole », « gaz »), le contrôle technique par centre, les pharmacies et hôpitaux les plus proches " +
        "(quoi = « pharmacie », « médecin de garde », « urgences », « hôpital ») : la pharmacie de garde n'est connue que de 3237.fr et du 32 37, l'urgence et la garde passent par le 15\u00a0; " +
        "les marchés forains et couverts (quoi = « marché »\u00a0; un marché de Noël ou nocturne annoncé : evenements), " +
        "les avis de marchés publics ouverts d'une commune (quoi = « marchés publics », « appels d'offres »), " +
        "et les déchèteries et bornes de tri, bennes pleines " +
        "en direct au TCO et à la CASUD (quoi = « déchèterie », « encombrants », « verre »), et le jour de collecte rue par rue (hors Sainte-Rose) " +
        "(quoi = « collecte », « poubelles », lieu = la rue et la commune : « rue Labourdonnais, Saint-Paul »)\u00a0; " +
        "où aller avec les enfants (quoi = « enfants », « aire de jeux », « piscine », « médiathèque », « skatepark »…) : aussi parcs, zoos, " +
        "parcs de loisirs, salles de jeux, escalade, musées\u00a0; " +
        "les associations (quoi = « association de surf »)\u00a0; " +
        "les places en crèche de chaque commune, d'après la CAF (quoi = « crèche »)\u00a0; " +
        "les écoles, collèges et lycées (quoi = « école », « collège », « lycée », ou son nom : « collège Émile Hugot ») : cantine, internat, ULIS, l'indice de position sociale (IPS) et les résultats au brevet ou au bac avec le taux attendu, et le collège de secteur d'une adresse sur laquelle on s'interroge (adresse)\u00a0; " +
        "combien de médecins libéraux par commune (quoi = « médecin », « pédiatre »…). " +
        "Pour : « horaires de la mairie de Saint-Paul ? », « prix de l'essence ? », « quel jour passent les poubelles à Saint-Paul ? ».",
      inputSchema: forme("annuaire_services_publics", () => ({
        quoi: z.string().max(TEXTE_MAX).describe("« mairie », « CAF », « préfecture », « impôts », « France Travail », « tribunal »…, « carburant » pour les prix du mois, « pharmacie », « urgences », « collecte », « école », « marché », « enfants » (lieux où aller avec eux)."),
        lieu,
        adresse: z.string().max(TEXTE_MAX).optional().describe("Collège de secteur (quoi = « collège ») : l'adresse sur laquelle on s'interroge, pas la position de l'utilisateur : numéro et voie, commune dans lieu. Ni gardée ni journalisée."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("annuaire_services_publics", (args: { quoi: string; lieu?: string; adresse?: string }) => annuaireTool(cache, args.quoi, args.lieu, undefined, args.adresse)),
  );

  server.registerTool(
    "fiche_terrain",
    {
      title: "Cadastre, urbanisme, prix immobiliers et risques à une adresse de La Réunion",
      description:
        "Ce que disent les registres officiels du bien ou du lieu de La Réunion (974) sur lequel on s'interroge, pas la position de " +
        "l'utilisateur : parcelle cadastrale, " +
        "zone du plan local d'urbanisme (U, AU, A, N : constructible ou non), altitude du sol, prix médians des maisons, " +
        "appartements et terrains vendus autour, et sur la voie demandée, depuis 5 ans (DVF), loyers d'annonce de la commune pour un logement type (carte des loyers de l'ANIL), part des logements et locaux de la commune éligibles à la fibre (Arcep), antennes mobiles (2G à 5G, bandes, azimuts) et émetteurs radio et TV à moins de 500 m (ANFR), couverture déclarée (Arcep), et risques : plan de prévention des risques (PPR inondation, " +
        "mouvements de terrain, littoral) au point, arrêtés de catastrophe naturelle de la commune, glissements et éboulements recensés " +
        "à moins de 500 m, sismicité, radon. Pour : « cette parcelle est constructible ? », " +
        "« prix au m² des maisons à l'Hermitage ? », « quels risques à cette adresse ? ».",
      inputSchema: forme("fiche_terrain", () => ({
        adresse: z
          .string().max(TEXTE_MAX)
          .describe(
            "Le bien ou le lieu sur lequel on s'interroge, pas la position de l'utilisateur : adresse du bien (« 7 rue de la Buse, Saint-Paul ») " +
              "ou lieu-dit (« Bois de Nèfles »).",
          ),
      })),
      annotations: { ...READ_ONLY },
    },
    track("fiche_terrain", (args: { adresse: string }) => ficheLieu(cache, args.adresse)),
  );

  // The timetables live in the Worker's D1 database: no such tool on a Node server.
  if (transit.enabled()) {
    server.registerTool(
      "transports",
      {
        title: "Prochains bus à un arrêt de La Réunion",
        description:
          "Prochains départs de bus à un arrêt de La Réunion (974), d'après les horaires publiés par les réseaux : Car Jaune (toute l'île), " +
          "Citalis (Saint-Denis, Sainte-Marie, Sainte-Suzanne), Kar'Ouest (Le Port à Saint-Leu), Alternéo (Saint-Pierre, Saint-Louis…), " +
          "CarSud (Le Tampon, Saint-Joseph…), Estival (Saint-André, Saint-Benoît, Salazie…), téléphérique Papang. Ligne, direction, heure, " +
          "minutes d'attente\u00a0; pour Car Jaune (et Alternéo, CarSud quand leur flux fonctionne), l'heure annoncée en direct par le réseau, le retard, " +
          "les arrêts non desservis et l'info trafic\u00a0; où est le bus quand il donne sa position (Car Jaune, CarSud), avec l'heure de cette position, jamais une position de plus de 10 minutes. " +
          "Pour : « prochain bus à la gare routière de Saint-Pierre ? », « où est le S1 en ce moment ? », « transport scolaire Saint-Leu ». " +
          "Chaque départ dit d'où vient le car et où il va\u00a0; un jour sans service (dimanche, jour férié) est dit. Bateau ou ferry pour Maurice ou Rodrigues : dit qu'il n'y a pas de liaison maritime régulière de passagers, ne pas en inventer ni d'horaires de bateau.",
        inputSchema: forme("transports", () => ({
          arret: z.string().max(TEXTE_MAX).optional().describe("Nom de l'arrêt et sa commune (« Gare routière, Saint-Pierre »), ou un lieu (« plage de Boucan », « Manapany ») pour les arrêts les plus proches\u00a0; avec une ligne, dit si elle y passe, sinon son arrêt le plus proche. Une heure (« après 17 h ») donne les départs une par une. Facultatif avec une ligne. Un trajet d'un lieu à un autre (« Trou d'Eau vers Saint-Pierre », « de Saint-Denis à l'aéroport »)\u00a0: les trajets d'aujourd'hui à partir de maintenant, directs ou avec une correspondance, sur tous les réseaux de l'île, et le lien de la page qui les cherche à une autre heure ou un autre jour."),
          lieu: z.string().max(TEXTE_MAX).optional().describe("Comme arret."),
          ligne: z.string().max(TEXTE_MAX).optional().describe("Une ligne (« S1 », « O1X », « 2 », « S1 Car Jaune ») : seule, ses arrêts dans l'ordre pour chaque sens, ses départs du jour et ses bus en circulation qui donnent leur position\u00a0; avec un arrêt, ses prochains départs là."),
        })),
        annotations: { ...READ_ONLY },
      },
      // `lieu`, as every other tool takes the place: the stop or the place asked (23/11/2026, « Saint-Louis » given so went unread).
      track("transports", (args: { arret?: string; lieu?: string; ligne?: string }) => transports(args.arret ?? args.lieu, args.ligne, new Date(), cache)),
    );
  }

  server.registerTool(
    "velos_libre_service",
    {
      title: "Vélos en libre-service à La Réunion",
      description:
        "Vélos à assistance électrique en libre-service Altervélo (Saint-Pierre, Saint-Louis, L'Étang-Salé), en direct : pour chaque station, " +
        "le nombre de vélos à prendre et de places libres pour en rendre un, et les stations les plus proches d'un lieu. Pour : « il reste des vélos " +
        "à la station IUT ? », « où prendre un vélo près du front de mer de Saint-Pierre ? », « je peux rendre mon vélo au pôle d'échanges de Saint-Louis ? ».",
      inputSchema: forme("velos_libre_service", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Nom d'une station (« IUT », « Front de mer »), un lieu ou une commune (« Saint-Pierre », « plage de l'Étang-Salé »). Vide = tout le réseau."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("velos_libre_service", (args: { lieu?: string }) => velosLibreService(cache, args.lieu)),
  );

  server.registerTool(
    "emploi",
    {
      title: "Offres d'emploi public à La Réunion",
      description:
        "Offres d'emploi de la fonction publique à La Réunion (974), d'après Choisir le service public : État, communes, Département, Région, hôpitaux, université. " +
        "Pour chaque offre ouverte : l'employeur, la date limite de candidature et le lien pour postuler, la plus récente d'abord. " +
        "Donner le lien de chaque offre\u00a0; la page de l'offre fait foi (elle peut être pourvue avant sa date limite). Les offres des entreprises n'y sont pas : renvoyer à France Travail, sans en inventer. " +
        "Avec mot_cle, aussi les formations CPF de La Réunion (formations_cpf, sans commune ni formation à distance) : ne jamais dire qu'une formation n'existe pas, ni comparer les frais. " +
        "Pour : « offres d'emploi à la mairie de Saint-Paul ? », « le CHU recrute des infirmiers ? », « emploi public au Tampon ? », « formation cariste CPF ? ».",
      inputSchema: forme("emploi", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Une commune ou un lieu de l'île (« Saint-Pierre », « Saint-Gilles ») pour les offres de sa commune. Vide = toute l'île."),
        mot_cle: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Des mots de l'intitulé, du métier ou de l'employeur : « infirmier », « agent d'entretien », « CHU », « contractuel », « cariste »."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("emploi", (args: { lieu?: string; mot_cle?: string }) => emploi(cache, args.lieu, args.mot_cle)),
  );

  server.registerTool(
    "elections",
    {
      title: "Élections à La Réunion",
      description:
        "Résultats des élections dans une commune de La Réunion (974) depuis 1999, d'après le ministère de l'Intérieur : inscrits, votants, blancs, nuls, " +
        "voix par candidat ou liste, participation d'une élection à l'autre. Les candidats sont dans l'ordre des panneaux : donner les voix telles quelles, sans nuance politique. " +
        "Pour : « municipales à Saint-Paul ? », « vote-t-on moins qu'avant dans l'île ? », « où voter à Saint-Denis ? ».",
      inputSchema: forme("elections", () => ({
        lieu: z.string().max(TEXTE_MAX).optional().describe("Commune ou lieu (« Cilaos »)."),
        scrutin: z.string().max(TEXTE_MAX).optional().describe("Municipales, législatives, européennes, présidentielle, régionales, départementales, cantonales. Vide = le dernier. « bureaux de vote » : où voter. « participation municipales » : la série (sans lieu : l'île)."),
        annee: z.number().int().min(1999).max(2100).optional().describe("Année (2022)."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("elections", async (args: { lieu?: string; scrutin?: string; annee?: number }) => electionsAnswer(args.lieu, args.scrutin, args.annee)),
  );

  server.registerTool(
    "peche_loisir",
    {
      title: "Pêche de loisir à La Réunion",
      description:
        "Pêche de loisir à La Réunion (974), d'après les arrêtés du préfet : fermetures du jour (langouste, bichiques, capucin nain, anguille marbrée), heures des bichiques, " +
        "tailles minimales, quantités, espèces interdites, lagons. Citer l'article\u00a0; d'autres règles dépendent du lieu, seul le texte des arrêtés fait foi. " +
        "Pour : « la langouste est fermée ? », « jusqu'à quand les bichiques ? ».",
      inputSchema: forme("peche_loisir", () => ({
        espece: z.string().max(TEXTE_MAX).optional().describe("Langouste, bichiques, capucin nain, anguille marbrée. Vide = toutes."),
        date: z.string().max(TEXTE_MAX).optional().describe("AAAA-MM-JJ. Vide = aujourd'hui."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("peche_loisir", async (args: { espece?: string; date?: string }) => peche.pecheLoisir(args.espece, args.date)),
  );

  server.registerTool(
    "maree",
    {
      title: "Marée à La Réunion",
      description:
        "Hauteur de la mer mesurée chaque minute par les marégraphes du SHOM au Port (Pointe des Galets) et à Sainte-Marie : niveau actuel, " +
        "marée montante ou descendante, dernières pleine et basse mer observées\u00a0; puis les prochaines pleines et basses mers sur deux jours, CALCULÉES par rundata " +
        "d'après les mesures (pas la prédiction officielle du SHOM), à environ 15 à 20 min et 5 cm près : le dire, avec la précision donnée, et au-delà de l'horizon renvoyer au SHOM. " +
        "Les heures calculées ne valent que près des deux marégraphes, à 15 km au plus. " +
        "Plus loin, la marée arrive à une autre heure : l'outil donne alors la hauteur mesurée au marégraphe le plus proche, sans heures, et le lien vers les horaires officiels du SHOM. " +
        "Pour : « la marée monte ? », « c'est quand la marée basse demain ? », « niveau de la mer au Port ? ».",
      inputSchema: forme("maree", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Un lieu de la côte (« Le Port », « Saint-Gilles », « Sainte-Marie ») pour le marégraphe le plus proche. Vide = les deux."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("maree", (args: { lieu?: string }) => withVigilance(cache, maree(cache, args.lieu))),
  );

  server.registerTool(
    "crues_rivieres",
    {
      title: "Crues et rivières à La Réunion",
      description:
        "Vigilance crues de Vigicrues Réunion (DEAL), rivière par rivière, et hauteur d'eau et débit mesurés toutes les 5 minutes aux 29 stations " +
        "des rivières et ravines de l'île, avec leur tendance et les crues historiques comme repères. Rappeler de ne jamais traverser un radier submergé. " +
        "Champ radiers : annonces de la préfecture et des médias sur un radier, pas son état (infotrafic.re). Pour : « la rivière des Galets est en crue ? », " +
        "« il y a une vigilance crues ? », « niveau de la ravine Saint-Gilles ? ».",
      inputSchema: forme("crues_rivieres", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Une rivière (« rivière des Galets », « ravine Saint-Gilles ») ou un lieu (« Salazie », « Saint-Benoît ») pour les stations proches. Vide = toute l'île."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("crues_rivieres", (args: { lieu?: string }) => withVigilance(cache, withFords(cache, crues(cache, args.lieu, undefined, true)))),
  );

  server.registerTool(
    "bornes_recharge",
    {
      title: "Bornes de recharge à La Réunion",
      description:
        "Bornes de recharge publiques pour voiture électrique à La Réunion " +
        "et l'état en direct de chaque point d'après son opérateur : libre, occupé ou hors service, avec sa puissance et ses prises. " +
        "Pour : « borne de recharge libre près de Saint-Gilles ? », « où recharger rapidement à Saint-Pierre ? », « bornes au Tampon ? ».",
      inputSchema: forme("bornes_recharge", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Un lieu ou une commune (« Saint-Gilles-les-Bains », « Le Tampon », « aéroport Roland-Garros »). Vide = toute l'île."),
        rapide: z
          .boolean()
          .optional()
          .describe("Seulement la recharge rapide (50 kW ou plus)."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("bornes_recharge", (args: { lieu?: string; rapide?: boolean }) => bornesRecharge(cache, args.lieu, args.rapide)),
  );

  server.registerTool(
    "qualite_eau",
    {
      title: "Qualité de l'eau à La Réunion : robinet et baignade",
      description:
        "Qualité de l'eau à La Réunion (974), d'après les analyses de l'ARS : eau du robinet réseau par réseau (dernière analyse, conformité, " +
        "germes ou paramètres au-dessus des limites sur 6 mois) et eau de baignade des plages et bassins contrôlés, prélèvement par prélèvement. " +
        "Pour : « l'eau du robinet est potable à Cilaos ? », « on peut se baigner à l'Hermitage ? », " +
        "« l'eau du bassin Dinan est propre ? ». Avec la baignade, la règle requin de l'arrêté préfectoral (bande des 300 m) et les zones permises : ne jamais dire qu'un endroit est sans requin ou sans risque, ni qu'une zone est ouverte aujourd'hui, renvoyer au drapeau sur place. Les avis « ne pas boire » en cours sont dans coupures_eau.",
      inputSchema: forme("qualite_eau", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Commune, quartier, plage ou bassin (« Hell-Bourg », « plage de l'Hermitage », « bassin Bleu »)."),
        eau: z
          .enum(["robinet", "baignade"])
          .optional()
          .describe("« robinet » (eau potable) ou « baignade »\u00a0; vide = d'après la question et le lieu."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("qualite_eau", (args: { lieu?: string; eau?: "robinet" | "baignade" }) => qualiteEau(cache, args.lieu, args.eau)),
  );

  server.registerTool(
    "sentiers_randonnee",
    {
      title: "Randonnée à La Réunion : sentiers ouverts ou fermés, traces GPS (GPX), distance et dénivelé",
      description:
        "Sentiers de randonnée et routes forestières de La Réunion (974) ouverts ou fermés, d'après la carte de l'ONF tenue à jour avec les arrêtés " +
        "préfectoraux : cause de la fermeture (éboulement, sentier dégradé, travaux, coulée), date de réouverture prévue. Par nom de sentier, " +
        "autour d'un lieu (Maïdo, Piton des Neiges, Bélouve, Roche Plate…), dans un cirque (Mafate, Cilaos, Salazie) ou une commune\u00a0; sans lieu, " +
        "tous les sentiers fermés de l'île. Chaque sentier et chaque randonnée a sa trace GPS (lien GPX), sa longueur et son dénivelé" +
        "\u00a0; les itinéraires complets (GR R1, R2, R3, Piton des Neiges, Roche Écrite, Dolomieu…) sont " +
        "donnés avec l'état des sentiers de l'ONF qu'ils empruntent. Un sentier fermé est interdit, même avec la trace\u00a0; « hors gestion ONF » n'est pas dit ouvert\u00a0; donner le lien trace_gpx. Pour : « sentiers fermés à Mafate ? », " +
        "« la trace GPS du Piton des Neiges ? », « une rando de 10 km à Cilaos ? ». " +
        "Dès qu'un sentier de l'ONF d'un " +
        "itinéraire est fermé, la réponse porte un champ avertissement, à donner en premier. " +
        "Avec un lieu ou un sentier, aussi les aires d'accueil de l'ONF autour (champ aires_accueil). " +
        "En famille (famille) : les sentiers marmailles, l'état des sentiers ONF qu'ils empruntent et l'avertissement à dire." +
        " Canyons (canyon) : l'inventaire du Parc national, ses interdits, la sécurité d'abord." +
        (feux.enabled() ? " Avec les points chauds détectés par satellite (NASA FIRMS) ces dernières 24 h, dans feux_detectes : pas forcément des feux, faux positifs possibles, un jour sans détection ne prouve pas qu'il n'y a pas de feu\u00a0; toujours donner « Vous voyez un feu ? Appelez le 18 ou le 112. »." : ""),
      inputSchema: forme("sentiers_randonnee", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Un sentier ou une randonnée (« sentier de la Roche Pendue », « Piton des Neiges », « GR R2 »), un lieu (« Maïdo »), un cirque (« Mafate ») ou une commune\u00a0; vide = toute l'île."),
        longueur_min_km: z.number().min(0).optional().describe("Longueur minimale en km d'une randonnée proposée (« une rando de 10 km » : 8)."),
        longueur_max_km: z.number().min(0).optional().describe("Longueur maximale en km (« une rando de 10 km » : 12\u00a0; « une petite balade » : 5)."),
        denivele_max_m: z.number().min(0).optional().describe("Dénivelé maximal en m (« sans trop de dénivelé » : 400)."),
        famille: z.boolean().optional().describe("Balade avec des enfants."),
        canyon: z.boolean().optional().describe("Canyonisme."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("sentiers_randonnee", (args: { lieu?: string; longueur_min_km?: number; longueur_max_km?: number; denivele_max_m?: number; famille?: boolean; canyon?: boolean }) =>
      pourOutil(sentiersRandonnee(cache, args.lieu, undefined, { longueur_min_km: args.longueur_min_km, longueur_max_km: args.longueur_max_km, denivele_max_m: args.denivele_max_m }, args.famille, args.canyon))),
  );

  server.registerTool(
    "restrictions_eau",
    {
      title: "Sécheresse : restrictions d'eau à La Réunion",
      description:
        "Restrictions d'eau en cas de sécheresse à La Réunion (974), d'après l'arrêté préfectoral en vigueur (VigiEau) : niveau par commune " +
        "(vigilance, alerte, alerte renforcée, crise) et ce qui est interdit " +
        "(arrosage, lavage de voiture, piscine…) pour un particulier, une entreprise, une collectivité ou une exploitation agricole. " +
        "Pour : « restrictions d'eau à Saint-Joseph ? », « j'ai le droit d'arroser mon jardin au Port ? », « je peux remplir ma piscine ? ». " +
        "Sans lieu : toute l'île.",
      inputSchema: forme("restrictions_eau", () => ({
        lieu,
        profil: z
          .enum(["particulier", "entreprise", "collectivite", "exploitation"])
          .optional()
          .describe("Pour qui (« exploitation » = agriculteur)\u00a0; par défaut un particulier."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("restrictions_eau", (args: { lieu?: string; profil?: "particulier" | "entreprise" | "collectivite" | "exploitation" }) => restrictionsEau(cache, args.lieu, args.profil)),
  );

  server.registerTool(
    "coupures_eau",
    {
      title: "Coupures d'eau et eau non potable à La Réunion",
      description:
        "Avis des distributeurs d'eau de La Réunion (974) : coupures pour travaux ou lavage de réservoir (heures, rues concernées), pannes, " +
        "et avis « ne pas boire l'eau » quand l'eau n'est plus potable. Saint-Denis (Dionéo), La Possession, Saint-Paul et Les Trois-Bassins (La Créole), " +
        "Sainte-Marie (communiqués de CISE Réunion publiés par la ville), Saint-Leu (avis publiés par la commune, en court extrait), les communes de l'Est " +
        "(Saint-André, Bras-Panon, Saint-Benoît, La Plaine-des-Palmistes, Sainte-Rose, Salazie) et runéo. " +
        "Pour : « coupure d'eau à Saint-Denis ? », « l'eau est potable à la Plaine-des-Palmistes ? », « quand revient l'eau ? ». " +
        "Sans lieu : tous les avis récents. Un avis « ne pas boire » se dit d'abord\u00a0; la conformité des analyses de l'ARS est dans qualite_eau. " +
        // Worded for the site; here rather than in the server's instructions, which are kept under 6 000 characters.
        "Quand secteurs_complets vaut false, la liste des rues de l'avis n'a pas été lue en entier : ne jamais en conclure qu'une rue ou un quartier n'est pas concerné, donner le lien de l'avis complet. " +
        "Même quand la liste est complète, dire « cette rue n'est pas dans la liste de l'avis », jamais « pas de coupure chez vous ».",
      inputSchema: forme("coupures_eau", () => ({ lieu })),
      annotations: { ...READ_ONLY },
    },
    track("coupures_eau", (args: { lieu?: string }) => coupuresEau(cache, args.lieu)),
  );

  server.registerTool(
    "resume_du_jour",
    {
      title: "Résumé du jour pour une commune de La Réunion",
      description:
        "Tout ce qui compte aujourd'hui dans une commune de La Réunion (974), en un appel : météo MESURÉE maintenant et PRÉVISION du jour, " +
        "vigilance de sa zone, mer, qualité de l'air, électricité, routes et blocages signalés par les médias, actualités de la commune, " +
        "coupures d'eau, événements du jour, jour férié ou vacances, soleil, mairie ouverte ou non, marché du jour, bennes des déchèteries (TCO, CASUD), " +
        "prix maximum des carburants du mois, où trouver la pharmacie de garde (3237.fr). Un lieu (plage, quartier, sommet) est rapporté à sa commune. " +
        "Ce qui manque est listé dans non_inclus avec l'outil à appeler. Pour : « quoi de neuf à Saint-Paul aujourd'hui ? », « ma journée au Tampon ». " +
        "Réponse courte par défaut\u00a0; detail pour ce qu'accepte chaque déchèterie et le prix de chaque carburant.",
      inputSchema: forme("resume_du_jour", () => ({
        lieu: z.string().max(TEXTE_MAX).describe("Commune ou lieu de La Réunion (« Saint-Paul », « Boucan Canot », « Cilaos »), rapporté à sa commune."),
        detail: z.boolean().optional().describe("true : la réponse complète."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("resume_du_jour", (args: { lieu: string; detail?: boolean }) => resumeDuJour(cache, args.lieu, new Date(), background, args.detail === true)),
  );

  server.registerTool(
    "defibrillateurs",
    {
      title: "Défibrillateurs à La Réunion",
      description:
        "Défibrillateurs (DAE) les plus proches d'un lieu de La Réunion (974), d'après la base nationale Géo'DAE : adresse, distance à vol d'oiseau, " +
        "emplacement exact, accessible à toute heure ou aux heures d'ouverture. " +
        "Pour : « où est le défibrillateur le plus proche de la plage de l'Hermitage ? », « défibrillateur à Cilaos ? ». " +
        "Dire d'abord d'appeler le 15 ou le 112 et de commencer le massage cardiaque.",
      inputSchema: forme("defibrillateurs", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Le lieu sur lequel on s'interroge, pas la position de l'utilisateur : commune, plage, quartier, cirque, sommet. Vide = toute l'île."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("defibrillateurs", async (args: { lieu?: string }) => defibrillateurs(args.lieu)),
  );

  server.registerTool(
    "sport",
    {
      title: "Sport à La Réunion : matchs, résultats, annulations, Grand Raid",
      description:
        "Sport à La Réunion (974) : matchs à venir et derniers résultats officiels des championnats régionaux de handball (D1) et de volley " +
        "(R1 et R2, hommes et femmes, toutes les poules), avec les clubs en toutes lettres et la commune où l'on joue, " +
        "les matchs annulés ou reportés (avis de la Ligue de volley, actualité locale), classements, " +
        "beach-volley et sport auto (calendriers des ligues), canoë-kayak et va'a (FFCK), Grand Raid (courses, partants, abandons, podiums), les programmes sportifs publiés par les communes " +
        "(leur lien seulement). " +
        // Said while neither federation is read (providers/autorisations.ts), so that the answer's mention is read.
        (!autorisee("sport:ffvoile") && !autorisee("sport:ffgolf") ? "Les régates et le golf ne sont pas repris : la réponse dit pourquoi. " : "") +
        "Pour : « match de hand ce week-end à Saint-Pierre ? », « prochain rallye ? », « qui a gagné le Grand Raid ? ».",
      inputSchema: forme("sport", () => ({
        sport: z
          .enum(SPORTS as [Sport, ...Sport[]])
          .optional()
          .describe("Le sport\u00a0; vide = tous. « football » et « basket » renvoient l'actualité seulement (pas de résultats officiels lus)."),
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Une commune (« Saint-Paul »), une partie de l'île (« le sud », « l'ouest », « le nord », « l'est ») ou un club (« VBSP », « Tampon Gecko Volley ») : ce qui s'y joue et ses clubs à l'extérieur. Vide = toute l'île."),
        quand: z
          .enum(QUANDS as [Quand, ...Quand[]])
          .optional()
          .describe("« samedi » ou « dimanche » : le prochain\u00a0; « a_venir » : 14 jours\u00a0; vide = à venir et résultats."),
        ...ADHERENT_SI_LU,
      })),
      annotations: { ...READ_ONLY },
    },
    track("sport", (args: { sport?: Sport; lieu?: string; quand?: Quand; adherent?: boolean }) => sportTool(cache, args.sport, args.lieu, args.quand, undefined, args.adherent, args.sport ? UPCOMING_OUTIL : UPCOMING_TOUS, args.sport ? RESULTS_OUTIL : RESULTS_TOUS, !args.sport)),
  );

  server.registerTool(
    "cyclones",
    {
      title: "Cyclones dans le sud-ouest de l'océan Indien",
      description:
        "Systèmes tropicaux actifs autour de La Réunion (974), d'après les avis du CMRS de La Réunion (Météo-France) republiés par GDACS : " +
        "nom et stade (dépression, tempête tropicale modérée ou forte, cyclone tropical, intense), avec l'heure du dernier avis\u00a0; alerte cyclonique de la préfecture, et ce qu'elle veut dire pour les crèches, écoles, collèges, lycées et universités selon le dispositif ORSEC Cyclones (jamais une école en particulier). " +
        "Hors saison : le dit, avec le dernier système et ceux de la saison. Ni trajectoire, ni position, ni distance, ni prévision : jamais de trajectoire inventée, donner le lien du champ officiel (site officiel de Météo-France)\u00a0; renvoyer aux consignes de la préfecture. " +
        "Pour : « il y a un cyclone en ce moment ? », « combien de pluie pendant Garance ? » (nom).",
      // No `lieu` any more (no distance computed): a client that still sends one gets the same answer.
      inputSchema: forme("cyclones", () => ({
        nom: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe(`Un cyclone passé (« Garance », « Dina 2002 ») : la pluie et les rafales mesurées station par station pendant son passage, les records de station et sa page\u00a0; le champ selon_meteo_france cite Météo-France mot pour mot (records mondiaux de Gamède) : à attribuer à Météo-France, jamais à rundata.re. Disponibles : ${PASSES_LIST}.`),
      })),
      annotations: { ...READ_ONLY },
    },
    track("cyclones", (args: { lieu?: string; nom?: string }) => cyclones(cache, args.lieu, undefined, args.nom)),
  );

  server.registerTool(
    "historique_meteo",
    {
      title: "Historique météo mesuré à La Réunion",
      description:
        "Météo MESURÉE les jours passés à La Réunion (974), par les stations Météo-France, de leur première année (1900 pour les plus anciennes) jusqu'à hier : " +
        "pluie, températures minimales et maximales, ensoleillement (heures de soleil, jours gris), rafales, jour par jour sur deux mois au plus, " +
        "par mois ou par année au-delà, comparés à la normale 1991-2020 de la station, avec ses records (chaleur, froid, pluie en un jour, rafale). " +
        "Sur 3 jours ou moins (7 avec detail « heure »), depuis 2000, aussi HEURE PAR HEURE, nuit dernière comprise : à quelle heure il a plu, quand le soleil s'est caché, rafale max et à quelle heure. " +
        "Pour toute question sur le temps qu'il a fait : « il a beaucoup plu ce mois-ci à Saint-Benoît ? », « record de chaleur à Saint-Denis ? », " +
        "« à quelle heure a-t-il plu hier à Cilaos ? », « il a plu combien hier au Tampon ? ». " +
        "Avec mesure, des STATISTIQUES sur toute la série, en un appel : jours au-delà d'un seuil, moyennes, cumuls, extrêmes, à une station ou sur toute l'île : « combien de jours à 35 °C depuis 1950 ? ». " +
        (uvMesure.configured() ? "Près de Saint-Denis, l'indice UV MESURÉ au Moufia les jours passés, heure par heure (indice_uv_mesure), depuis le début de sa série. " : "") +
        "Pour maintenant et aujourd'hui depuis minuit (max, min, pluie), meteo_actuelle\u00a0; pour les jours à venir, prevision_meteo\u00a0; la mer passée, temperature_mer. " +
        "/ Past MEASURED weather in Réunion Island: yesterday, last week, a month or a year, and records.",
      inputSchema: forme("historique_meteo", () => ({
        lieu,
        jours: z.number().int().min(1).max(3650).optional()
          .describe("Les N derniers jours jusqu'à hier (30 par défaut)."),
        du: z.string().max(TEXTE_MAX).optional()
          .describe("Début : « 2026-10-01 », « 01/10/2026 », « 2026-10 » (un mois), « 2006 » (une année). Seul, c'est ce jour, ce mois ou cette année\u00a0; avec mesure, depuis cette date."),
        au: z.string().max(TEXTE_MAX).optional().describe("Fin, même format. Pour « cette nuit » ou « ce matin », la date d'aujourd'hui."),
        detail: z.enum(["jour", "heure"]).optional()
          .describe("« heure » : heure par heure jusqu'à 7 jours (sinon automatique sur 3 jours ou moins)\u00a0; « jour » : sans le détail horaire."),
        mesure: z.enum(MESURES).optional()
          .describe("Statistiques de cette mesure, depuis le début ou de du à au : tmax, tmin (°C), pluie (mm), rafale (km/h), soleil (h)."),
        au_moins: z.number().optional().describe("Avec mesure : les jours à cette valeur ou plus."),
        au_plus: z.number().optional().describe("Avec mesure : les jours à cette valeur ou moins (froid : tmin, 5)."),
        par: z.enum(PAR).optional().describe("Avec mesure : annee par défaut\u00a0; saison : novembre à avril, mai à octobre."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("historique_meteo", (args: { lieu?: string; jours?: number; du?: string; au?: string; detail?: "jour" | "heure"; mesure?: Mesure; au_moins?: number; au_plus?: number; par?: Par }) => withVigilance(cache, historiqueMeteo(cache, args.lieu, { jours: args.jours, du: args.du, au: args.au, detail: args.detail, mesure: args.mesure, au_moins: args.au_moins, au_plus: args.au_plus, par: args.par }))),
  );

  server.registerTool(
    "evenements",
    {
      title: "Événements à La Réunion : concerts, spectacles, fêtes, festivals, marchés",
      description:
        "Événements à venir à La Réunion (974) : concerts, théâtre, danse, humour, cirque, soirées, fêtes, festivals, marchés, cinéma en " +
        `plein air, animations municipales. D'après ${PROGRAMMES_SALLES}, les agendas des mairies (` +
        `${MAIRIES_LUES}), et ceux de la CINOR et de l'office de tourisme du Nord (OpenAgenda). Chaque événement : ` +
        "date et heures, salle, prix et lien de billetterie quand ils sont donnés, statut " +
        "(ANNULÉ, REPORTÉ, complet), même quand un média de l'île l'annonce avant l'organisateur (statut_d_apres). " +
        "Pour : « que faire ce week-end à Saint-Paul ? », « concert ce soir ? », « c'est quand la fête de l'ail ? ».",
      inputSchema: forme("evenements", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Une commune ou un lieu (« Saint-Paul », « Saint-Gilles ») : les événements de sa commune. Vide = toute l'île."),
        quand: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("« aujourd_hui », « ce_soir », « demain », « ce_week_end », « cette_semaine », « a_venir » (30 jours), un jour (« samedi ») ou une date (« 2026-10-31 »)\u00a0; vide = les 14 jours qui viennent."),
        quoi: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Le genre (« concert », « spectacle », « théâtre », « danse », « humour », « soirée », « festival », « marché », « cinéma », « enfants », « sport », « exposition ») ou des mots du titre ou de la salle (« ail », « dragon boat », « Kabardock »)\u00a0; vide = tout."),
        ...ADHERENT_SI_LU,
      })),
      annotations: { ...READ_ONLY },
    },
    track("evenements", (args: { lieu?: string; quand?: string; quoi?: string; adherent?: boolean }) => agenda(cache, args.lieu, args.quand, args.quoi, undefined, LISTED_OUTIL, args.adherent)),
  );

  server.registerTool(
    "actualites",
    {
      title: "Actualités de La Réunion en direct : manifestations, blocages, routes, faits divers",
      description:
        "Ce qui se passe en ce moment à La Réunion (974), d'après les médias de l'île (" +
        `${actuSources.LUS.map((m) => (m.media === "Imaz Press" ? "Imaz Press et son direct" : m.media)).join(", ")}) relus toutes les 5 minutes` +
        ", et les communiqués de la préfecture : pour chaque information, l'heure, " +
        "le média, le titre et le lien vers l'article. Par lieu (commune, quartier) " +
        "et par sujet (manifestations et blocages, routes, météo, volcan, eau, faits divers, santé, politique, culture, sport). " +
        "Routes fermées annoncées par la Région : champ communiques_region. " +
        "Route du Littoral : champ route_du_littoral, une annonce des médias datée, pas une mesure. " +
        "Radars fixes (champ radars_fixes) : liste du ministère de l'Intérieur, vitesse limite comprise, jamais les contrôles mobiles. " +
        "Pour : « il y a des blocages à Saint-Pierre ? », « route fermée ? », « quoi de neuf à Saint-Benoît ? ».",
      inputSchema: forme("actualites", () => ({
        lieu: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Une commune ou un lieu (« Saint-Pierre », « Hell-Bourg », « Saint-Gilles ») : les informations qui le nomment. Vide = toute l'île."),
        sujet: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("« mobilisation » (manifestations, blocages, barrages), « route », « meteo », « volcan », « eau », « securite », « sante », « politique », « culture », « sport », ou des mots du titre\u00a0; vide = tout."),
        heures: z
          .number()
          .optional()
          .describe("Depuis combien d'heures (1 à 72, 24 par défaut)."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("actualites", (args: { lieu?: string; sujet?: string; heures?: number }) => actualites(cache, args.lieu, args.sujet, args.heures)),
  );

  server.registerTool(
    "donner_avis",
    {
      title: "Donner un avis à rundata.re",
      description:
        "Transmet à rundata.re, qui tient ce serveur, un avis sur ses données : une donnée qui manque (« manque »), une valeur qui " +
        "semble fausse ou périmée (« erreur »), une idée (« suggestion »), ou un remerciement (« bravo »). L'appeler quand l'utilisateur " +
        "signale une donnée qui manque ou une information fausse, ou exprime un souhait ou une plainte sur ces données. Quand un outil n'a " +
        "pas trouvé ce qu'il cherchait ou s'est trompé, lui proposer de le signaler, et ne l'appeler qu'avec son accord. Écrire un message " +
        "court et concret (quel outil, quel lieu, ce qui manquait), sans recopier la conversation et sans aucune donnée personnelle. " +
        "Les avis sont lus par une personne, sans réponse directe.",
      inputSchema: forme("donner_avis", () => ({
        type: z.enum(avis.TYPES),
        message: z.string().trim().min(3).max(avis.MESSAGE_MAX).describe(`L'avis, en quelques phrases (${avis.MESSAGE_MAX} caractères au plus), sans donnée personnelle.`),
        outil: z.string().max(avis.COURT_MAX).optional().describe("L'outil concerné (« meteo_actuelle », « transports »…)."),
        lieu: z.string().max(avis.COURT_MAX).optional().describe("Le lieu concerné (« Cilaos », « plage de l'Hermitage »)."),
        besoin: z
          .string()
          .max(avis.BESOIN_MAX)
          .optional()
          .describe(`Le besoin résumé en quelques mots (« la pluie à Marla ce matin »), ${avis.BESOIN_MAX} caractères au plus : jamais le texte de la conversation, rien de personnel.`),
      })),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    track("donner_avis", async (args: { type: avis.TypeAvis; message: string; outil?: string; lieu?: string; besoin?: string }, extra) => {
      const message = avis.nettoie(args.message, avis.MESSAGE_MAX);
      if (!message) return { ...text({ erreur: "Le message est vide." }), isError: true };
      if (!avis.enabled()) {
        return { ...text({ erreur: `Ce serveur ne garde pas les avis. Les donner sur ${SITE_URL} (formulaire en bas de chaque page).` }), isError: true };
      }
      const headers = extra.requestInfo?.headers ?? {};
      const ua = [headers["user-agent"]].flat()[0] ?? "";
      const issue = await avis.enregistrer(
        {
          canal: "mcp",
          type: args.type,
          message,
          outil: avis.nettoie(args.outil, avis.COURT_MAX),
          lieu: avis.nettoie(args.lieu, avis.COURT_MAX),
          question: avis.nettoie(args.besoin, avis.BESOIN_MAX),
          client: avis.clientOf(ua),
        },
        avis.adresseOf(headers),
      );
      if (issue === "limite") return { ...text({ erreur: "Beaucoup d'avis reçus depuis cette adresse en une heure : réessayer plus tard." }), isError: true };
      if (issue === "indisponible") return { ...text({ erreur: `L'avis n'a pas pu être enregistré pour le moment. Il peut aussi être laissé sur ${SITE_URL} (formulaire en bas de chaque page).` }), isError: true };
      return text({ merci: `Avis transmis à rundata.re, merci. Il sera lu\u00a0; les nouveautés sont annoncées sur ${SITE_URL}.` });
    }),
  );

  server.registerTool(
    "sites_sans_reponse",
    {
      title: "Sites publics de La Réunion sans réponse",
      description:
        "Sites publics de La Réunion (974) qui ne répondent pas en ce moment, revérifiés chaque jour : pour chacun, depuis quand, le dernier constat en mots simples et ce qui manque donc sur rundata.re (avis de coupure d'eau, bulletins du volcan, houle…). " +
        "Un site qui répond de nouveau sort de la liste. Ne dit jamais pourquoi un site se tait. " +
        "Pour : « le site de l'OVPF marche ? », « pourquoi pas de bulletin du volcan ? », « le site de Sudéau ne répond plus ? ».",
      inputSchema: forme("sites_sans_reponse", () => ({
        quoi: z
          .string().max(TEXTE_MAX)
          .optional()
          .describe("Un site, une commune ou un thème : « volcan », « eau », « Saint-Joseph ». Vide = toute la liste."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("sites_sans_reponse", (args) => sitesSansReponse(cache, args.quoi)),
  );

  server.registerTool(
    "sources_donnees",
    {
      title: "Sources des données",
      description:
        "À appeler avant de dire qu'un sujet n'est pas couvert, même à la première question : la liste à jour de ce que rundata.re couvre. " +
        "Sources de données utilisées par ce serveur (organisme, licence, attribution à citer), " +
        "la liste à jour de tous les outils, les dernières nouveautés, et rundata.re en chiffres (sources, producteurs, licences, stations, défibrillateurs, sentiers). " +
        "Pour : « d'où viennent tes données ? », « combien de sources lit rundata.re ? », « c'est open data ? ». " +
        "Réponse courte par défaut (producteurs par licence)\u00a0; detail pour chaque source avec son attribution et son lien. " +
        `Liste du ${listeDu()}. / List of ${listeDu()}.`,
      inputSchema: forme("sources_donnees", () => ({
        detail: z.boolean().optional().describe("true : la réponse complète."),
      })),
      annotations: { ...READ_ONLY },
    },
    track("sources_donnees", async (args: { detail?: boolean }) => {
      // rundata.re en chiffres (chiffres.ts): what the code counts, and the last copy of what the sources do.
      const sources = toutesLesSources();
      const c = chiffres(sources, await cache.peek<Copie>(CHIFFRES).catch(() => undefined), new Date(), tools);
      return text({
        resume: resumeChiffres(c),
        // The sources counted, so that the list and its count (chiffres.sources) say the same number; apart, what
        // rundata.re is sent rather than reads (the clubs' proposals), with its licence and attribution all the same.
        // Short by default: each producer once under its licence (126 sources with their attribution and link were 43 KB of
        // a 60 KB answer, 5/11/2026); the whole list with detail, as on /chiffres.
        ...(args.detail === true
          ? { sources: sources.filter(comptee) }
          : { producteurs_par_licence: parLicence(sources.filter(comptee)), detail: SOURCES_COURT }),
        envoyees_a_rundata: sources.filter((s) => !comptee(s)),
        // The media and sites whose terms forbid reading them by a program, the halls and sports sites whose terms forbid
        // taking their information without their accord: not read (tools/non-repris.ts). Short by default: each named with
        // its terms, its reason with detail (a quarter of the answer, one more paragraph with each site, 24/11/2026).
        non_reprises: [FICHE_LA1ERE, FICHE_REUNION_FR, ...fichesNonReprises()]
          .map((f) => (args.detail === true ? f : { nom: f.nom, statut: f.statut, conditions: f.conditions })),
        lieux: GAZETTEER_ATTRIBUTION,
        // The agendas read are told by evenements, which answers on them.
        couverture: { meteo: weatherCoverage(), mer: seaCoverage(), previsions: forecastCoverage() },
        // The producers of each domain are named on /chiffres and with detail; the short answer gives their domains only.
        chiffres: args.detail === true ? c : { ...c, par_domaine: c.par_domaine.map(({ producteurs: _, ...d }) => d) },
        version: VERSION,
        // Every tool and the latest changes, for a client whose list of tools is older than the server.
        ...catalogue(),
      });
    }),
  );

  return server;
}

// Preconversion at load. Since the SDK 2, each isolate's first request paid the conversion of the tools' JSON Schemas:
// in production the median CPU of /mcp's POST 200 went from 13 to 20-23 ms, a fresh process's first request about
// 30 ms more than with SDK 1 (bench of fresh processes, 27/11/2026). Building one server here registers every tool once
// (schemaGarde keeps its schema), then the input JSON Schema is made with the SDK's own options, so a request finds it
// made. In workerd this costs about 10 ms of startup, against a limit of 1 s; no I/O, no timer in it. Should the SDK
// change its options, the schema is made at the first tools/list as before: slower, never wrong.
const CIBLE_SCHEMA = { target: "draft-2020-12" }; // the SDK's JSON_SCHEMA_CONVERSION_TARGET (2.3.0)
createServer(new Cache());
for (const { schema } of schemasGardes.values()) (schema["~standard"] as unknown as { jsonSchema: { input: (o: unknown) => unknown } }).jsonSchema.input(CIBLE_SCHEMA);
