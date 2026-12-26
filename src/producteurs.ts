/**
 * Who produces each source and under which licence, as /chiffres and sources_donnees count them: the definitions are
 * the validated ones (25 October 2026).
 *
 * - A producer is the body that measures, decides or writes the information, not one that passes it on: Open-Meteo,
 *   NOAA relaying Météo-France, GDACS, Hub'Eau, transport.data.gouv.fr and the Géoportail de l'urbanisme do not count,
 *   the body behind them does. Each body named counts, under one canonical name: a mairie read by its agenda, its news
 *   and its water notices is one commune.
 * - A collective (communes, salles, media, water distributors, charge point operators) counts each body the code reads,
 *   from the lists it keeps (providers/agenda.ts, irve/stations.json); never 1 for the collective. The clubs on
 *   Sportsregions are read from the last copy of their calendar: counted live (chiffres.ts), not here.
 * - A licence is one of eight families; the first five are open. In doubt, a source is not said open.
 *
 * Every source of toutesLesSources (server.ts) has its entry here (test/producteurs.test.ts), its producers given or
 * taken from the agendas that read it.
 */
import { de } from "./articles.js";
import { normalize } from "./places/resolve.js";
import { LUS } from "./providers/actualites.js";
import { AGENDAS, type Agenda } from "./providers/agenda.js";
import { STATIONS as BORNES } from "./providers/irve.js";
import type { SourceInfo } from "./types.js";

export type Famille = "licence_ouverte" | "odbl" | "dbcl" | "cc_by" | "domaine_public" | "licence_attribution" | "cc_by_nc" | "information_publique";

/** The families as the page writes them; the open ones make « licence ouverte ». */
export const FAMILLES: Record<Famille, { nom: string; ouverte: boolean }> = {
  licence_ouverte: { nom: "Licence Ouverte", ouverte: true },
  odbl: { nom: "ODbL", ouverte: true },
  dbcl: { nom: "DbCL", ouverte: true },
  cc_by: { nom: "CC BY", ouverte: true },
  domaine_public: { nom: "domaine public", ouverte: true },
  // A producer's own licence that lets its data be reused with its attribution, under its conditions: not one of the
  // open licences.
  licence_attribution: { nom: "licence propre, réutilisation avec attribution", ouverte: false },
  // Non-commercial use only: not open (MétéoR-OI, rundata.re being non-commercial).
  cc_by_nc: { nom: "CC BY-NC", ouverte: false },
  information_publique: { nom: "information publique", ouverte: false },
};

/** A source's entry: its family, and its producers, or `agendas` when they are those of the agendas that read it. */
export interface Fiche {
  famille: Famille;
  producteurs?: string[];
  agendas?: true;
  /** Not counted: what rundata.re is sent, not what it reads (the clubs' proposals). */
  horsCompte?: true;
}

/** « Commune de Saint-Leu », « Commune du Port », « Commune des Trois-Bassins ». */
export function commune(nom: string): string {
  return `Commune ${de(nom)}`;
}

/** The charge point operators, each once whatever its spelling (« EZDrive », « Ezdrive »), as the file first writes it. */
function operateurs(): string[] {
  const seen = new Map<string, string>();
  for (const s of BORNES) if (s.reseau.trim() && !seen.has(normalize(s.reseau))) seen.set(normalize(s.reseau), s.reseau.trim());
  return [...seen.values()];
}

const MF = "Météo-France";
const ECMWF = "ECMWF";
const SANTE = "Ministère chargé de la santé";
const ARS = "Agence régionale de santé La Réunion";
const PREFECTURE = "Préfecture de La Réunion";
const MTE = "Ministère de la Transition écologique";
const OSM = "contributeurs d'OpenStreetMap";

export const FICHES: Record<string, Fiche> = {
  // Weather, sea, volcano.
  metar: { famille: "domaine_public", producteurs: [MF] },
  meteofrance: { famille: "licence_ouverte", producteurs: [MF] },
  mf_vigilance: { famille: "licence_ouverte", producteurs: [MF] },
  mf_radar: { famille: "licence_ouverte", producteurs: [MF] },
  mf_climatologie: { famille: "licence_ouverte", producteurs: [MF] },
  mf_climatologie_horaire: { famille: "licence_ouverte", producteurs: [MF] },
  arome: { famille: "licence_ouverte", producteurs: [MF] },
  gdacs_cyclones: { famille: "information_publique", producteurs: [MF] },
  // Under Météo-France's written agreement of 02/11/2026, not an open licence: in doubt, not said open.
  meteofrance_cmrs_wtio31: { famille: "information_publique", producteurs: [MF] },
  region_inforoute: { famille: "information_publique", producteurs: ["Région Réunion"] },
  meteor_oi: { famille: "cc_by_nc", producteurs: ["MétéoR Océan Indien"] },
  ffvl: { famille: "licence_ouverte", producteurs: ["Fédération française de vol libre"] },
  openmeteo: { famille: "cc_by", producteurs: [ECMWF] },
  openmeteo_ens: { famille: "cc_by", producteurs: [ECMWF] },
  openmeteo_houle: { famille: "cc_by", producteurs: [ECMWF] },
  openmeteo_houle_mf: { famille: "cc_by", producteurs: [MF] },
  cams_uv: { famille: "cc_by", producteurs: [ECMWF] },
  meteofrance_uv: { famille: "licence_ouverte", producteurs: [MF] },
  // Under ENERGY-Lab's written agreement of 23/11/2026, CC BY 4.0.
  solardb_uv: { famille: "cc_by", producteurs: ["ENERGY-Lab (Université de La Réunion)"] },
  nasa_omi_ozone: { famille: "domaine_public", producteurs: ["NASA"] },
  acspo: { famille: "domaine_public", producteurs: ["NOAA"] },
  viirs: { famille: "domaine_public", producteurs: ["NOAA"] },
  noaa_crw_dhw_5km: { famille: "domaine_public", producteurs: ["NOAA"] },
  // The sea's history (/mer/historique): the same NOAA product read day by day since 2003, and the Candhis buoys' archive.
  noaa_crw_coraltemp_archive: { famille: "domaine_public", producteurs: ["NOAA"] },
  candhis_archive: { famille: "licence_ouverte", producteurs: ["Cerema"] },
  modis: { famille: "domaine_public", producteurs: ["NASA"] },
  nasa_firms: { famille: "domaine_public", producteurs: ["NASA"] },
  refmar: { famille: "licence_ouverte", producteurs: ["SHOM"] },
  vigicrues: { famille: "licence_ouverte", producteurs: ["DEAL Réunion"] },
  ipgp_ovpf_seismes: { famille: "cc_by", producteurs: ["OVPF-IPGP"] },
  // Taken up with the OVPF-IPGP's written agreement of 09/12/2026, its mention given (providers/ovpf-bulletin.ts).
  ovpf_bulletin_quotidien: { famille: "licence_attribution", producteurs: ["OVPF-IPGP"] },
  ovpf_cameras: { famille: "licence_attribution", producteurs: ["OVPF-IPGP"] },
  ovpf_bluesky: { famille: "information_publique", producteurs: ["OVPF-IPGP"] },
  pitonlive: { famille: "information_publique", producteurs: ["pitonlive.com"] },
  // Air, power, water, health.
  atmo_indice: { famille: "odbl", producteurs: ["Atmo Réunion"] },
  lcsqa_mesures: { famille: "licence_ouverte", producteurs: ["Atmo Réunion"] },
  sensor_community: { famille: "dbcl", producteurs: ["Sensor.Community"] },
  sensors_social: { famille: "odbl", producteurs: ["sensors.social"] },
  edf_sei_reunion: { famille: "licence_ouverte", producteurs: ["EDF"] },
  // The mairies relay EDF's notices: EDF only (they count by their agendas and news).
  mairies_edf: { famille: "information_publique", producteurs: ["EDF"] },
  eau_potable: { famille: "licence_ouverte", producteurs: [ARS] },
  eaux_baignade: { famille: "information_publique", producteurs: [ARS, SANTE] },
  vigieau: { famille: "licence_ouverte", producteurs: [MTE, PREFECTURE] },
  // providers/avis-eau.ts: Dionéo, runéo, Eaux de La Possession, La Créole, the CIREST, Sainte-Marie and Saint-Leu.
  avis_eau: { famille: "information_publique", producteurs: ["Dionéo", "runéo", "Eaux de La Possession", "La Créole", "CIREST", commune("Sainte-Marie"), commune("Saint-Leu")] },
  // providers/arretes-travaux.ts: the town of Sainte-Suzanne's orders allowing runéo's works (20/11/2026).
  arretes_sainte_suzanne: { famille: "information_publique", producteurs: [commune("Sainte-Suzanne")] },
  risque_requin: { famille: "information_publique", producteurs: [PREFECTURE, "GIP Centre Sécurité Requin"] },
  geodae: { famille: "licence_ouverte", producteurs: [SANTE] },
  finess: { famille: "licence_ouverte", producteurs: [SANTE] },
  // Santé.fr is the ministry's public service.
  sante_fr_urgences: { famille: "information_publique", producteurs: [SANTE] },
  ars_garde: { famille: "information_publique", producteurs: [ARS] },
  ars_pdsa: { famille: "information_publique", producteurs: [ARS] },
  // Places, land, public services.
  annuaire_administration: { famille: "licence_ouverte", producteurs: ["DILA"] },
  ban_geocodage: { famille: "licence_ouverte", producteurs: ["IGN", "Etalab"] },
  cadastre_apicarto: { famille: "licence_ouverte", producteurs: ["DGFiP", "IGN"] },
  // The Géoportail de l'urbanisme passes the communes' plans on: which communes, the code does not know.
  gpu_zone_urba: { famille: "licence_ouverte", producteurs: [] },
  // The DEAL's risk plans, passed on by the same Géoportail.
  gpu_ppr: { famille: "licence_ouverte", producteurs: ["DEAL Réunion"] },
  ign_altimetrie: { famille: "licence_ouverte", producteurs: ["IGN"] },
  ign_bdtopo: { famille: "licence_ouverte", producteurs: ["IGN"] },
  ign_photos_aeriennes: { famille: "licence_ouverte", producteurs: ["IGN"] },
  georisques: { famille: "licence_ouverte", producteurs: [MTE, "BRGM"] },
  dvf_cerema: { famille: "licence_ouverte", producteurs: ["DGFiP", "Cerema"] },
  // The same sales, by street: the DGFiP's, placed on the map by Etalab.
  dvf_etalab: { famille: "licence_ouverte", producteurs: ["DGFiP", "Etalab"] },
  // The ANIL's estimates, from the ads of SeLoger and leboncoin, which write ads, not the rents.
  anil_loyers: { famille: "licence_ouverte", producteurs: ["ANIL"] },
  annuaire_education: { famille: "licence_ouverte", producteurs: ["Ministère de l'Éducation nationale"] },
  rna: { famille: "licence_ouverte", producteurs: ["Ministère de l'Intérieur"] },
  carte_scolaire_colleges: { famille: "licence_ouverte", producteurs: ["Ministère de l'Éducation nationale"] },
  esr_parcoursup: { famille: "licence_ouverte", producteurs: ["Ministère de l'Enseignement supérieur"] },
  depp_ips: { famille: "licence_ouverte", producteurs: ["Ministère de l'Éducation nationale"] },
  depp_valeur_ajoutee: { famille: "licence_ouverte", producteurs: ["Ministère de l'Éducation nationale"] },
  annuaire_sante_ameli: { famille: "licence_ouverte", producteurs: ["Caisse nationale de l'Assurance Maladie"] },
  // The ministry's results, aggregated by data.gouv.fr (Etalab).
  elections_agregees: { famille: "licence_ouverte", producteurs: ["Ministère de l'Intérieur", "Etalab"] },
  insee_bureaux_vote: { famille: "licence_ouverte", producteurs: ["Insee"] },
  repertoire_national_elus: { famille: "licence_ouverte", producteurs: ["Ministère de l'Intérieur"] },
  // The operators declare, the Arcep counts the premises and publishes.
  arcep_connexion: { famille: "licence_ouverte", producteurs: ["Arcep"] },
  // The operators declare their antennas, the ANFR publishes them.
  anfr_observatoire_mobile: { famille: "licence_ouverte", producteurs: ["ANFR"] },
  anfr_installations_5w: { famille: "licence_ouverte", producteurs: ["ANFR"] },
  arcep_sites_indisponibles: { famille: "licence_ouverte", producteurs: ["Arcep"] },
  prefecture_carburants: { famille: "licence_ouverte", producteurs: [PREFECTURE] },
  dgccrf_controle_technique: { famille: "licence_ouverte", producteurs: ["DGCCRF"] },
  radars_fixes: { famille: "licence_ouverte", producteurs: ["Ministère de l'Intérieur"] },
  onisr_accidents: { famille: "licence_ouverte", producteurs: ["Ministère de l'Intérieur"] },
  tco_decheteries: { famille: "licence_ouverte", producteurs: ["TCO"] },
  tco_bornes: { famille: "licence_ouverte", producteurs: ["TCO"] },
  tco_appels: { famille: "licence_ouverte", producteurs: ["TCO"] },
  casud_decheteries: { famille: "information_publique", producteurs: ["CASUD"] },
  tco_communiques: { famille: "information_publique", producteurs: ["TCO"] },
  ademe_decheteries: { famille: "licence_ouverte", producteurs: ["ADEME"] },
  tco_collecte: { famille: "licence_ouverte", producteurs: ["TCO"] },
  cirest_collecte: { famille: "information_publique", producteurs: ["CIREST"] },
  cinor_collecte: { famille: "information_publique", producteurs: ["CINOR"] },
  casud_collecte: { famille: "information_publique", producteurs: ["CASUD"] },
  civis_collecte: { famille: "information_publique", producteurs: ["CIVIS"] },
  osm_enfants: { famille: "odbl", producteurs: [OSM] },
  onisep_ideo: { famille: "odbl", producteurs: ["ONISEP"] },
  osm_marches: { famille: "odbl", producteurs: [OSM] },
  // The markets of the town halls, from their own pages (vie/marches-mairies.json).
  marches_saint_paul: { famille: "information_publique", producteurs: [commune("Saint-Paul")] },
  marches_saint_leu: { famille: "information_publique", producteurs: [commune("Saint-Leu")] },
  marches_sainte_marie: { famille: "information_publique", producteurs: [commune("Sainte-Marie")] },
  marches_saint_louis_2020: { famille: "information_publique", producteurs: [commune("Saint-Louis")] },
  marches_saint_louis_2021: { famille: "information_publique", producteurs: [commune("Saint-Louis")] },
  marches_saint_joseph: { famille: "information_publique", producteurs: [commune("Saint-Joseph")] },
  marches_le_port: { famille: "information_publique", producteurs: [commune("Le Port")] },
  marches_saint_denis: { famille: "information_publique", producteurs: [commune("Saint-Denis")] },
  marches_saint_pierre_forain: { famille: "information_publique", producteurs: [commune("Saint-Pierre")] },
  marches_saint_pierre_fleurs: { famille: "information_publique", producteurs: [commune("Saint-Pierre")] },
  marches_le_tampon: { famille: "information_publique", producteurs: [commune("Le Tampon")] },
  marches_saint_benoit: { famille: "information_publique", producteurs: [commune("Saint-Benoît")] },
  saint_denis_mairies_annexes: { famille: "licence_ouverte", producteurs: [commune("Saint-Denis")] },
  data_es: { famille: "licence_ouverte", producteurs: ["Ministère des Sports"] },
  basilic: { famille: "licence_ouverte", producteurs: ["Ministère de la Culture"] },
  merimee_monuments: { famille: "licence_ouverte", producteurs: ["Ministère de la Culture"] },
  sit_lieux_remarquables: { famille: "licence_ouverte", producteurs: ["Système d'information touristique de La Réunion"] },
  region_sentiers_marmailles: { famille: "licence_ouverte", producteurs: ["Conseil Général de La Réunion", "AGORAH"] },
  parc_national_canyons: { famille: "licence_ouverte", producteurs: ["Parc national de La Réunion"] },
  caf_accueil_jeune_enfant: { famille: "licence_ouverte", producteurs: ["Caisse nationale des Allocations familiales"] },
  ccas_saint_denis_eaje: { famille: "licence_ouverte", producteurs: ["Centre communal d'action sociale (CCAS) de Saint-Denis"] },
  // The layers « Vélo » and « Vitesses sur les routes nationales » of /carte.
  region_voie_velo: { famille: "licence_ouverte", producteurs: ["Région Réunion"] },
  geovelo_amenagements_cyclables: { famille: "odbl", producteurs: ["Geovelo", OSM] },
  civis_accroches_velo: { famille: "licence_ouverte", producteurs: ["CIVIS"] },
  region_vitesses_rn: { famille: "licence_ouverte", producteurs: ["Région Réunion"] },
  // Calendar, transport, trails.
  education_calendrier: { famille: "licence_ouverte", producteurs: ["Ministère de l'Éducation nationale"] },
  jours_feries: { famille: "licence_ouverte", producteurs: ["Etalab"] },
  // Each organising authority of the networks.
  gtfs_reunion: { famille: "licence_ouverte", producteurs: ["Région Réunion", "CINOR", "TCO", "CIVIS", "CASUD", "CIREST"] },
  gtfs_rt_reunion: { famille: "licence_ouverte", producteurs: ["Région Réunion", "CIVIS", "CASUD"] },
  // The CIVIS decides, Ecovélo runs it.
  altervelo: { famille: "licence_ouverte", producteurs: ["CIVIS"] },
  // The offers' employers are many and change every day: the site's publisher is named.
  csp_offres: { famille: "licence_ouverte", producteurs: ["DGAFP"] },
  cdc_moncompteformation: { famille: "licence_ouverte", producteurs: ["Caisse des Dépôts", "DGEFP"] },
  // The prefect signs both decrees; the DMSOI consolidates the first, the DEAL publishes the second.
  dmsoi_peche_loisir: { famille: "licence_ouverte", producteurs: ["DMSOI"] },
  deal_bichiques: { famille: "licence_ouverte", producteurs: ["DEAL Réunion"] },
  dmsoi_cetaces: { famille: "licence_ouverte", producteurs: ["DMSOI"] },
  boamp_api: { famille: "licence_ouverte", producteurs: ["DILA"] },
  // The operators of La Réunion's stations, from the copy of the national base bundled with the site (irve/stations.json).
  irve: { famille: "licence_ouverte", producteurs: operateurs() },
  onf_sentiers: { famille: "information_publique", producteurs: ["ONF"] },
  onf_aires_accueil: { famille: "information_publique", producteurs: ["ONF"] },
  osm_randonnees: { famille: "odbl", producteurs: [OSM] },
  // Sport.
  livetrail: { famille: "information_publique", producteurs: ["Association Grand Raid", "Livetrail"] },
  ffhb: { famille: "information_publique", producteurs: ["Fédération française de handball"] },
  ffvb: { famille: "information_publique", producteurs: ["Fédération française de volley"] },
  ffvoile: { famille: "information_publique", producteurs: ["Fédération française de voile"] },
  ffgolf: { famille: "information_publique", producteurs: ["Fédération française de golf"] },
  ffck: { famille: "information_publique", producteurs: ["Fédération française de canoë kayak et sports de pagaie"] },
  lrvb: { famille: "information_publique", producteurs: ["Ligue réunionnaise de volley-ball"] },
  lrvb_tournois: { famille: "information_publique", producteurs: ["Ligue réunionnaise de volley-ball"] },
  lrvb_resultats: { famille: "information_publique", producteurs: ["Ligue réunionnaise de volley-ball"] },
  lsar: { famille: "information_publique", producteurs: ["Ligue du sport automobile de La Réunion"] },
  // A platform: the clubs it names, from its last copy, counted live.
  sportsregions: { famille: "information_publique", producteurs: [] },
  // News and events.
  medias_locaux: { famille: "information_publique", producteurs: LUS.map((m) => m.producteur) },
  prefecture_communiques: { famille: "licence_ouverte", producteurs: [PREFECTURE] },
  prefecture_raa: { famille: "licence_ouverte", producteurs: [PREFECTURE] },
  openagenda: { famille: "licence_ouverte", producteurs: ["CINOR", "Office de tourisme intercommunal du Nord"] },
  agenda_saint_denis_openagenda: { famille: "licence_ouverte", producteurs: [commune("Saint-Denis")] },
  // Its texts reusable « pour tout usage » with the source: no licence named, not said open.
  agenda_cirest: { famille: "information_publique", producteurs: ["CIREST"] },
  agenda_cirest_evenements: { famille: "information_publique", producteurs: ["CIREST"] },
  agenda_tco: { famille: "information_publique", producteurs: ["Territoire de l'Ouest (TCO)"] },
  agenda_departement: { famille: "information_publique", producteurs: ["Département de La Réunion"] },
  // Taken with its written agreement of 03/12/2026, as the halls are (agenda-azenda.ts).
  agenda_azenda: { famille: "information_publique", producteurs: ["Azenda.re"] },
  agenda_mairies: { famille: "information_publique", agendas: true },
  agenda_le_port: { famille: "information_publique", agendas: true },
  agenda_trois_bassins: { famille: "information_publique", agendas: true },
  agenda_sainte_marie: { famille: "information_publique", agendas: true },
  agenda_salazie: { famille: "information_publique", agendas: true },
  agenda_saint_louis: { famille: "information_publique", agendas: true },
  // Read with its written agreement of 28/10/2026 (providers/autorisations.ts).
  agenda_bras_panon: { famille: "information_publique", agendas: true },
  // Read with its written agreement of 06/11/2026 (providers/autorisations.ts).
  agenda_etang_sale: { famille: "information_publique", agendas: true },
  // Read with its written agreement of 16/11/2026 (providers/autorisations.ts).
  agenda_saint_andre: { famille: "information_publique", agendas: true },
  // Read as the commune's public information since 20/11/2026 (providers/autorisations.ts).
  agenda_la_possession: { famille: "information_publique", agendas: true },
  agenda_petite_ile: { famille: "information_publique", agendas: true },
  agenda_saint_benoit: { famille: "information_publique", agendas: true },
  actus_saint_louis_actus: { famille: "information_publique", agendas: true },
  actus_saint_leu: { famille: "information_publique", agendas: true },
  actus_plaine_des_palmistes_agenda: { famille: "information_publique", agendas: true },
  actus_plaine_des_palmistes_actus: { famille: "information_publique", agendas: true },
  actus_sainte_marie_actus: { famille: "information_publique", agendas: true },
  actus_salazie_actus: { famille: "information_publique", agendas: true },
  // Read as the commune's public information since 20/11/2026 (providers/autorisations.ts).
  actus_saint_denis: { famille: "information_publique", agendas: true },
  actus_saint_pierre: { famille: "information_publique", agendas: true },
  // Read as the commune's public information since 20/11/2026 (providers/autorisations.ts).
  actus_cilaos: { famille: "information_publique", agendas: true },
  actus_saint_joseph: { famille: "information_publique", agendas: true },
  actus_saint_philippe: { famille: "information_publique", agendas: true },
  salles_spectacle: { famille: "information_publique", agendas: true },
  propositions_associations: { famille: "licence_ouverte", horsCompte: true },
  // The associations' own events, read with their consent on the platform they linked: not counted, as the proposals.
  helloasso_associations: { famille: "information_publique", horsCompte: true },
};

/** A body an agenda is read from: its commune for a mairie's, else its own name (a salle). */
const producteurDe = (a: Agenda) => (a.site_commune && a.commune ? commune(a.commune) : a.nom);

/** The producers of a source. */
export function producteursDe(s: SourceInfo, agendas: Agenda[] = AGENDAS): string[] {
  const f = FICHES[s.id];
  if (!f || f.horsCompte) return [];
  return f.agendas ? [...new Set(agendas.filter((a) => a.source.id === s.id).map(producteurDe))] : (f.producteurs ?? []);
}

/** A source counted (it has its entry, and rundata.re reads it): the list sources_donnees gives is these alone. */
export const comptee = (s: SourceInfo) => !!FICHES[s.id] && !FICHES[s.id].horsCompte;

/** What the code alone counts of the sources: how many, by how many producers, under which licences. */
export function compte(sources: SourceInfo[], agendas: Agenda[] = AGENDAS) {
  const lues = sources.filter(comptee);
  const licences = {} as Record<Famille, number>;
  for (const s of lues) licences[FICHES[s.id].famille] = (licences[FICHES[s.id].famille] ?? 0) + 1;
  return {
    sources: lues.length,
    producteurs: [...new Set(lues.flatMap((s) => producteursDe(s, agendas)))].sort((a, b) => a.localeCompare(b, "fr")),
    licences,
    ouvertes: lues.filter((s) => FAMILLES[FICHES[s.id].famille].ouverte).length,
  };
}
