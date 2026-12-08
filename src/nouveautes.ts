/**
 * What the server can do, and what changed lately, said in the answers themselves. A client may keep its list of
 * tools and the server's instructions for hours (Claude.ai kept one two hours old, across conversations), while
 * every answer is fresh: each one carries a short `serveur` block with the newest tools (server.ts), and
 * sources_donnees the whole list and the latest changes. The model can then see that its list is old, and say so.
 *
 * Kept by hand: one line per tool, with the day it went online; one line per change people can notice, written by its
 * pull request in nouveautes-a-venir/ and put here at the merge (scripts/ranger-nouveautes.ts). The changes
 * are also the site's page /nouveautes and the repository's CHANGELOG.md (`npm run changelog` writes it; a test
 * checks it is up to date), so they are said once, here.
 */
import { localTime } from "./geo.js";

export interface Outil {
  nom: string;
  /** What it answers, in a few words. */
  ligne: string;
  /** When it went online (heure de La Réunion). */
  depuis: string;
}

// Newest first: the index of the instructions reads them in this order. Except donner_avis, right after the newest tool, to
// stay within the instructions' first 700 characters (test/serveur.test.ts); the `serveur` block sorts them by date.
export const OUTILS: Outil[] = [
  { nom: "elections", ligne: "résultats par commune", depuis: "2026-11-24T08:00:00+04:00" },
  { nom: "peche_loisir", ligne: "pêche\u00a0: bichiques, langouste", depuis: "2026-10-31T21:40:00+04:00" },
  { nom: "donner_avis", ligne: "donnée manquante ou fausse, souhait", depuis: "2026-10-24T14:15:00+04:00" },
  { nom: "emploi", ligne: "emploi public", depuis: "2026-10-29T13:05:00+04:00" },
  { nom: "sites_sans_reponse", ligne: "sites publics sans réponse", depuis: "2026-10-25T22:47:00+04:00" },
  { nom: "annuaire_services_publics", ligne: "mairies, santé, écoles, marchés, carburants, déchets, enfants", depuis: "2026-10-25T14:00:00+04:00" },
  { nom: "resume_du_jour", ligne: "la journée d'une commune en un appel", depuis: "2026-10-24T15:45:00+04:00" },
  { nom: "actualites", ligne: "blocages, routes, faits divers", depuis: "2026-10-24T12:32:00+04:00" },
  { nom: "evenements", ligne: "concerts, spectacles, fêtes, marchés", depuis: "2026-10-24T11:13:00+04:00" },
  { nom: "historique_meteo", ligne: "météo mesurée passée, records", depuis: "2026-10-24T10:58:00+04:00" },
  { nom: "cyclones", ligne: "cyclones actifs, stade du CMRS", depuis: "2026-10-24T10:45:00+04:00" },
  { nom: "sport", ligne: "matchs, résultats, agendas, Grand Raid", depuis: "2026-10-24T10:43:00+04:00" },
  { nom: "defibrillateurs", ligne: "le plus proche", depuis: "2026-10-24T10:22:00+04:00" },
  { nom: "coupures_eau", ligne: "coupures d'eau, eau non potable", depuis: "2026-10-24T10:20:00+04:00" },
  { nom: "restrictions_eau", ligne: "sécheresse, arrosage, piscine", depuis: "2026-10-24T10:17:00+04:00" },
  { nom: "sentiers_randonnee", ligne: "ouverts ou fermés, GPX", depuis: "2026-10-24T10:00:00+04:00" },
  { nom: "qualite_eau", ligne: "eau du robinet, baignade", depuis: "2026-10-24T09:24:00+04:00" },
  { nom: "bornes_recharge", ligne: "libres en direct", depuis: "2026-10-24T06:53:00+04:00" },
  { nom: "crues_rivieres", ligne: "crues, niveaux", depuis: "2026-10-24T04:32:00+04:00" },
  { nom: "maree", ligne: "marée mesurée et calculée", depuis: "2026-10-24T04:27:00+04:00" },
  { nom: "velos_libre_service", ligne: "vélos Altervélo (Sud)", depuis: "2026-10-24T00:49:00+04:00" },
  { nom: "transports", ligne: "prochains bus, retards", depuis: "2026-10-23T18:13:00+04:00" },
  { nom: "meteo_actuelle", ligne: "météo MESURÉE maintenant", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "prevision_meteo", ligne: "PRÉVISION, 7 jours, indice UV", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "temperature_mer", ligne: "mesurée, houle prévue", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "vigilance_meteo", ligne: "vigilance, alerte cyclonique", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "volcan_seismes", ligne: "Piton de la Fournaise, séismes", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "electricite", ligne: "renouvelable, coupures de courant", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "calendrier", ligne: "vacances, jours fériés, soleil", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "qualite_air", ligne: "qualité de l'air", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "fiche_terrain", ligne: "cadastre, PLU, prix, loyers, fibre, risques", depuis: "2026-10-23T16:09:00+04:00" },
  { nom: "sources_donnees", ligne: "sources, licences, outils, nouveautés", depuis: "2026-10-23T16:09:00+04:00" },
];

// Newest first; the latest few go out in sources_donnees. Plain words, for residents (worded for the site): what
// someone can now ask or find, true outside the page too.
export const NOUVEAUTES: { date: string; texte: string }[] = [
  { date: "2026-12-08T13:02:00+04:00", texte: "Cyclones\u00a0: quand GDACS est en retard, le stade et l'heure viennent du dernier bulletin du CMRS, et un nouveau système suivi s'affiche." },
  { date: "2026-12-08T09:02:00+04:00", texte: "Lien vers la carte officielle des sentiers de l'ONF, là où /sentiers et les pages de chaque sentier la citent." },
  { date: "2026-12-08T07:42:00+04:00", texte: "Page trafic\u00a0: une annonce de la Région qui dit l'accident terminé ferme l'annonce de cet accident et s'affiche «\u00a0terminé\u00a0», le jour même." },
  { date: "2026-12-07T16:12:00+04:00", texte: "Liste des bornes de recharge à jour (base nationale du 07/12)\u00a0: 17 points de charge que leur opérateur ne déclare plus en sont retirés." },
  { date: "2026-12-07T15:37:00+04:00", texte: "Rafale la plus forte de la veille, valeur du jour de Météo-France, dans le chiffre «\u00a0Hier\u00a0» des pages météo des lieux." },
  { date: "2026-12-07T10:02:00+04:00", texte: "Indice UV des jours passés dans l'outil IA d'historique météo\u00a0: le plus haut de chaque jour, estimé par Copernicus CAMS, pas mesuré." },
  { date: "2026-12-07T04:47:00+04:00", texte: "Indice UV prévu par créneau de 3\u00a0h, sur les pages météo des lieux et dans l'outil IA de prévision\u00a0; la météo mesurée y renvoie." },
  { date: "2026-12-07T04:30:00+04:00", texte: "Page trafic\u00a0: les annonces de la Région qui finissent le plus tôt passent avant les chantiers longs, et la fin d'un accident en dernier." },
  { date: "2026-12-06T18:42:00+04:00", texte: "Mer\u00a0: un lien vers d'autres webcams de l'île, sur le site de La Réunion 974 en images." },
  { date: "2026-12-05T18:32:00+04:00", texte: "La page /cyclones s'ouvre sans attendre GDACS, et dit quand l'avis du CMRS affiché n'est pas encore le dernier publié." },
  { date: "2026-12-05T17:07:00+04:00", texte: "Freedom\u00a0: l'accueil, Aujourd'hui et Actualités disent que le lien de ses articles mène à son accueil, comme le prévoient ses conditions." },
  { date: "2026-12-04T18:17:00+04:00", texte: "Circulation\u00a0: le bulletin Inforoute de la Région s'ajoute à ses communiqués, avec chantiers, travaux à venir, restrictions et événements." },
  { date: "2026-12-04T12:07:00+04:00", texte: "Circulation\u00a0: les routes fermées et les travaux annoncés par la Région s'affichent sur la page Circulation, tels qu'elle les écrit." },
  { date: "2026-12-03T11:47:00+04:00", texte: "Sorties\u00a0: les concerts et soirées d'Azenda.re, avec le jour, l'heure, la salle et le lien vers chaque annonce." },
  { date: "2026-12-03T09:22:00+04:00", texte: "En thème clair, l'étiquette «\u00a0Prévision\u00a0» passe en bleu\u00a0: le rouge reste aux alertes." },
  { date: "2026-12-03T08:57:00+04:00", texte: "Thème clair ou sombre au choix, en tête du menu, gardé d'une visite à l'autre\u00a0; le thème clair a de nouvelles couleurs, plus nettes." },
  { date: "2026-12-03T08:47:00+04:00", texte: "Météo\u00a0: la pluie sur 7 jours va jusqu'à la dernière mesure, comme celle des 24\u00a0h, et le bouton 24\u00a0h compte bien 24 heures." },
  { date: "2026-12-01T10:47:00+04:00", texte: "Les événements du Département de La Réunion sont de nouveau dans l'agenda, lus sur son site refait." },
  { date: "2026-12-01T07:22:00+04:00", texte: "Événements\u00a0: l'agenda officiel de la Ville de Saint-Denis sur OpenAgenda est lu\u00a0; ses événements s'afficheront dès qu'elle en publiera." },
  { date: "2026-11-29T04:47:00+04:00", texte: "Collecte des déchets\u00a0: le jour de passage rue par rue à Saint-Pierre, Saint-Louis, Petite-Île, L'Étang-Salé, Les Avirons et Cilaos." },
  { date: "2026-11-28T12:56:00+04:00", texte: "Mer\u00a0: la dernière mesure des deux bouées, Sainte-Marie et Saint-Pierre, en haut de la page, avec son heure." },
  { date: "2026-11-28T12:11:00+04:00", texte: "Alertes sur le téléphone\u00a0: vigilance orange ou rouge, alerte cyclonique et volcan, sans compte, sur la page /alertes" },
  { date: "2026-11-28T12:07:00+04:00", texte: "Mer\u00a0: en courbes, la houle et la température de la mer aux deux bouées, Sainte-Marie et Saint-Pierre, chacune avec sa prévision." },
  { date: "2026-11-27T18:57:00+04:00", texte: "Aujourd'hui, au Tampon et à Saint-Joseph\u00a0: l'état des bennes est attribué aux agents de la CASUD, et non plus au TCO." },
  { date: "2026-11-27T18:42:00+04:00", texte: "Déchèteries\u00a0: la tuile nomme celle qui n'est pas à jour." },
  { date: "2026-11-27T11:22:00+04:00", texte: "Coupures d'eau\u00a0: quand le site de Saint-Joseph ne répond pas, la fiche dit aussi où Sudéau publie ses avis." },
  { date: "2026-11-27T11:01:00+04:00", texte: "Antennes\u00a0: sur la carte, les zones sans couverture déclarée sont hachurées, bien visibles sur la photo, même sur un téléphone." },
  { date: "2026-11-27T07:50:00+04:00", texte: "Terrain\u00a0: la fiche d'une adresse détaille les antennes proches (bandes, dates, azimuts) et la couverture mobile déclarée par opérateur." },
  { date: "2026-11-27T07:47:00+04:00", texte: "Baignade\u00a0: jours et heures d'ouverture de la piscine du Baril, à Saint-Philippe, d'après la commune, sur /mer, /baignade et les réponses." },
  { date: "2026-11-26T15:32:00+04:00", texte: "Mer\u00a0: un lien vers les webcams des plages en direct, sur le site de l'IRT." },
  { date: "2026-11-26T10:07:00+04:00", texte: "Ouest\u00a0: les tournées reportées et les déchèteries fermées annoncées par le TCO, sur /collecte, /decheteries et dans les réponses." },
  { date: "2026-11-26T09:47:00+04:00", texte: "Déchèteries\u00a0: les bennes pleines en direct aussi au Tampon et à Saint-Joseph, avec les horaires, d'après les agents de la CASUD." },
  { date: "2026-11-26T09:37:00+04:00", texte: "Collecte\u00a0: noms de rue écrits en entier au Nord et dans le Sud («\u00a0Chemin\u00a0» et non «\u00a0Ch\u00a0»), précisions de tronçon après une virgule." },
  { date: "2026-11-26T09:02:00+04:00", texte: "Collecte des déchets\u00a0: le jour de passage rue par rue aussi dans le Sud, au Tampon, à Saint-Joseph, Saint-Philippe et L'Entre-Deux (CASUD)." },
  { date: "2026-11-26T06:50:00+04:00", texte: "Collecte des déchets\u00a0: le jour de passage rue par rue aussi dans le Nord, à Saint-Denis, Sainte-Marie et Sainte-Suzanne (CINOR)." },
  { date: "2026-11-26T06:37:00+04:00", texte: "Antennes\u00a0: la carte des zones sans couverture mobile déclarée, par opérateur, en 4G et pour les appels (cartes de l'Arcep)." },
  { date: "2026-11-26T05:55:00+04:00", texte: "Baignade\u00a0: le bassin de Manapany est indiqué non surveillé, d'après la commune de Saint-Joseph, avec le lien vers sa page." },
  { date: "2026-11-26T05:37:00+04:00", texte: "Avec les enfants à Saint-Denis\u00a0: les 83 crèches de la liste du CCAS (juillet 2023), avec leurs places, aussi pour les assistants IA." },
  { date: "2026-11-26T05:32:00+04:00", texte: "Antennes\u00a0: comptez les antennes autour de vous, d'un point de la carte ou d'une antenne, à\u00a0500\u00a0m, 1\u00a0km et 2\u00a0km (ANFR)." },
  { date: "2026-11-26T05:22:00+04:00", texte: "Avec les enfants\u00a0: chaque lieu est placé dans sa commune d'après le contour officiel, comme l'aire de jeux de Domenjod." },
  { date: "2026-11-25T18:12:00+04:00", texte: "Antennes\u00a0: touchez une antenne de la carte pour voir sa fiche ANFR (opérateurs, bandes, mise en service, hauteur, azimuts)." },
  { date: "2026-11-25T17:17:00+04:00", texte: "Menu\u00a0: «\u00a0Donner un avis\u00a0» en tête, sur toutes les pages, mène directement au formulaire d'avis en bas de page." },
  { date: "2026-11-25T15:29:00+04:00", texte: "Électricité\u00a0: le lien vers la page d'EDF des coupures prévues pour travaux, sur /electricite et dans les réponses." },
  { date: "2026-11-25T11:07:00+04:00", texte: "Associations\u00a0: les associations déclarées à La Réunion (RNA), à chercher par commune et par mot, avec leur objet et leur année de création." },
  { date: "2026-11-25T11:07:00+04:00", texte: "Élections\u00a0: les bureaux de vote de chaque commune, par lieu avec leur adresse, d'après l'Insee, et le lien officiel pour connaître le sien." },
  { date: "2026-11-25T11:07:00+04:00", texte: "Communes\u00a0: le maire et les adjoints de chaque commune, d'après le Répertoire national des élus." },
  { date: "2026-11-25T11:07:00+04:00", texte: "Carte\u00a0: les vues en cartes au-dessus de la grande carte, chacune avec sa petite carte de l'île et une ligne en direct." },
  { date: "2026-11-25T11:07:00+04:00", texte: "Événements\u00a0: une heure de début seule («\u00a0à partir de 8h\u00a0», «\u00a0dès 19h30\u00a0») est lue, aussi dans le texte complet de l'annonce." },
  { date: "2026-11-25T00:06:00+04:00", texte: "Agenda\u00a0: les manifestations que le TCO annonce dans l'Ouest, placées dans leur commune quand l'annonce en nomme une seule." },
  { date: "2026-11-24T23:09:00+04:00", texte: "Calendrier de collecte des déchets rue par rue aussi dans l'Est\u00a0: Saint-André, Bras-Panon, Saint-Benoît, Salazie et La Plaine-des-Palmistes." },
  { date: "2026-11-24T20:37:00+04:00", texte: "Carte de la qualité de l'eau des plages\u00a0: moins de traits passent sous le rond d'une autre plage." },
  { date: "2026-11-24T16:08:00+04:00", texte: "Coupures d'eau\u00a0: les avis publiés par la ville de Saint-Joseph et par la commune des Avirons sont lus, avec le lien de chaque avis." },
  { date: "2026-11-24T16:05:00+04:00", texte: "Journée d'une commune\u00a0: la température de la mer mesurée à la bouée de Saint-Pierre, avec son heure, avant celle du satellite." },
  { date: "2026-11-24T15:40:00+04:00", texte: "Mer\u00a0: son histoire jour par jour, la houle des bouées depuis 1996 et la température depuis 2003, avec records et même jour chaque année." },
  { date: "2026-11-24T15:07:00+04:00", texte: "Agenda\u00a0: les fêtes de l'Est que la CIREST annonce (Dipavali, Détakali, Jours de Feu), y compris à Sainte-Rose et à Salazie." },
  { date: "2026-11-24T15:01:00+04:00", texte: "Événements\u00a0: les contes, la magie et les marionnettes ont chacun leur genre, sur la page et dans l'outil IA, au lieu d'être dits «\u00a0cirque\u00a0»." },
  { date: "2026-11-24T14:55:00+04:00", texte: "Coupures d'eau\u00a0: les avis de Sudéau publiés par la ville du Tampon sont lus, avec le lien de chaque avis." },
  { date: "2026-11-24T14:23:00+04:00", texte: "Mer\u00a0: en courbes, la houle mesurée sur 7 jours à la bouée de Saint-Pierre puis prévue sur 4 jours, et la température de la mer sur 30 jours." },
  { date: "2026-11-24T14:03:00+04:00", texte: "Carte\u00a0: les pistes et bandes cyclables cartographiées dans OpenStreetMap, d'après Geovelo, dans une couche à part." },
  { date: "2026-11-24T13:55:00+04:00", texte: "Outils IA, fiche terrain\u00a0: une source lente n'est plus attendue au-delà de 8 s, la partie manquante est nommée, l'adresse non lue le dit" },
  { date: "2026-11-24T13:48:00+04:00", texte: "L'indice UV mesuré au Moufia (Saint-Denis), sur la page météo et pour les assistants IA, d'après ENERGY-Lab, erreur possible jusqu'à\u00a015\u00a0%." },
  { date: "2026-11-24T13:18:00+04:00", texte: "transports\u00a0: un trajet d'un lieu à un autre («\u00a0Trou d'Eau vers Saint-Pierre\u00a0») donne ses bus du jour, directs ou avec une correspondance" },
  { date: "2026-11-24T13:06:00+04:00", texte: "Bus\u00a0: une page par ligne Car Jaune, Alternéo et Estival, avec les départs du jour et ses arrêts dans l'ordre, depuis /bus." },
  { date: "2026-11-24T13:06:00+04:00", texte: "Assistants IA\u00a0: une route demandée (RN2, route des Tamarins, route de Cilaos…) donne les nouvelles des médias qui la nomment." },
  { date: "2026-11-24T12:50:06+04:00", texte: "Accueil\u00a0: le texte posé sur la photo du bandeau se lit bien à toute heure, à l'aube, le jour et le soir, sur téléphone comme sur ordinateur." },
  { date: "2026-11-24T12:32:00+04:00", texte: "Outils IA, qualité de l'eau\u00a0: une source lente n'est plus attendue au-delà de 8 s, la dernière lecture datée ou la partie manquante dite" },
  { date: "2026-11-24T11:43:00+04:00", texte: "Météo\u00a0: en accéléré, le rejeu de la pluie sur 7 jours passe désormais heure par heure sur les téléphones récents." },
  { date: "2026-11-24T11:39:00+04:00", texte: "Avec les enfants\u00a0: la liste des lieux mise à jour, avec de nouvelles aires de jeux au Tampon, à Saint-André et à Sainte-Marie." },
  { date: "2026-11-24T10:42:00+04:00", texte: "Électricité\u00a0: les centrales inscrites deux fois au registre d'EDF ne comptent plus qu'une fois (La Possession, Sainte-Rose)." },
  { date: "2026-11-24T09:58:00+04:00", texte: "Outils IA\u00a0: un sentier demandé avec son cirque ou sa commune («\u00a0sentier des Porteurs, Cilaos\u00a0») donne bien l'état de ce sentier" },
  { date: "2026-11-24T09:53:00+04:00", texte: "Assistants IA\u00a0: le nombre de places en crèche de chaque commune, d'après la CAF." },
  { date: "2026-11-24T09:36:00+04:00", texte: "Eau de baignade\u00a0: /eau dit d'abord que l'ARS n'a publié aucun prélèvement de la saison, avec ses dates, sans rien conclure sur l'eau" },
  { date: "2026-11-24T07:33:00+04:00", texte: "Randonnée\u00a0: un sentier que l'ONF a retiré de sa carte n'est plus dit ouvert\u00a0; sa page renvoie à la carte officielle" },
  { date: "2026-11-24T07:16:00+04:00", texte: "Volcan\u00a0: un lien vers les caméras de l'OVPF. Défibrillateurs\u00a0: où se former aux premiers secours (PSC1)." },
  { date: "2026-11-24T07:06:00+04:00", texte: "Outils IA\u00a0: la liste des sources compte les producteurs par famille de licence, comme la page des chiffres" },
  { date: "2026-11-24T06:52:00+04:00", texte: "Outils IA\u00a0: dans une grande commune, les lieux pour enfants donnent les 15 plus proches, avec leur distance et le lien vers sa page." },
  { date: "2026-11-24T04:57:00+04:00", texte: "Coupures d'eau\u00a0: chaque avis dit le lieu qu'il nomme, et un site muet laisse lire ce que disait sa dernière lecture" },
  { date: "2026-11-24T04:48:00+04:00", texte: "Eau de baignade\u00a0: chaque plage dit son classement par l'ARS, et Saint-Gilles-les-Bains donne ses propres plages" },
  { date: "2026-11-24T04:43:00+04:00", texte: "Assistants IA\u00a0: les résultats des élections de chaque commune depuis 1999, tels que le ministère de l'Intérieur les publie." },
  { date: "2026-11-24T04:39:00+04:00", texte: "Météo d'un lieu\u00a0: les sources sont dites une seule fois, en fin de page, regroupées par licence." },
  { date: "2026-11-24T04:23:00+04:00", texte: "Coupures d'eau aux Avirons, au Tampon, à Saint-Joseph et à l'Entre-Deux\u00a0: le titre dit où sont publiés les avis du distributeur." },
  { date: "2026-11-24T04:02:00+04:00", texte: "Coupures d'eau\u00a0: sur la page d'une commune, les avis en cours passent en premier, avant la qualité de l'eau du robinet." },
  { date: "2026-11-24T04:02:00+04:00", texte: "Mer\u00a0: la règle de baignade dite en haut de la page et dans la réponse de l'outil temperature_mer." },
  { date: "2026-11-23T16:03:00+04:00", texte: "Feux vus par satellite\u00a0: la page et les outils IA disent «\u00a0point chaud\u00a0», pas forcément un feu, avec la confiance et le lien vers la carte." },
  { date: "2026-11-23T14:22:00+04:00", texte: "Mer\u00a0: la houle mesurée par la bouée du Cerema au large de Saint-Pierre, sur /mer et dans temperature_mer, à côté de la houle prévue." },
  { date: "2026-11-23T14:16:00+04:00", texte: "Lieux\u00a0: «\u00a0le Sud\u00a0», «\u00a0l'Ouest\u00a0» ou «\u00a0le Nord\u00a0» répondent pour la ville principale de la zone de Météo-France, et Takamaka est trouvé." },
  { date: "2026-11-23T14:12:00+04:00", texte: "Qualité de l'eau\u00a0: un avis “ne pas boire” en cours s'affiche à la ligne de sa commune, avec son distributeur et ses secteurs." },
  { date: "2026-11-23T12:53:00+04:00", texte: "Qualité de l'eau\u00a0: quand le site de l'ARS ou Hub'Eau ne répond pas, la page garde les derniers résultats lus et dit leur heure." },
  { date: "2026-11-23T12:17:00+04:00", texte: "Marchés publics\u00a0: l'outil IA donne les avis ouverts d'une commune, comme sa page, avec le lien vers leur liste." },
  { date: "2026-11-23T11:12:00+04:00", texte: "Marchés publics\u00a0: un lien ouvre la liste sur une seule commune, et la page d'une commune dit combien d'avis y sont ouverts, s'il y en a." },
  { date: "2026-11-23T09:52:00+04:00", texte: "Nouvelle page en anglais, /en\u00a0: ce que montre le site, les pages utiles aux visiteurs, et comment interroger votre assistant IA en anglais." },
  { date: "2026-11-23T08:08:00+04:00", texte: "Événements\u00a0: quand le site d'une commune n'annonce rien, sa page et l'outil IA le disent, avec l'heure de la lecture." },
  { date: "2026-11-23T06:42:00+04:00", texte: "Connecteur\u00a0: la journée d'une commune dit d'abord l'eau à ne pas boire et la vigilance, et nomme la météo du lieu demandé (Maïdo…)." },
  { date: "2026-11-23T05:31:00+04:00", texte: "Coupures d'eau et de courant\u00a0: un avertissement s'affiche quand les avis n'ont pas pu être relus depuis plus de 2\u00a0h (eau) ou 6\u00a0h (courant)." },
  { date: "2026-11-23T05:27:00+04:00", texte: "Journée d'une commune\u00a0: quand le distributeur d'eau publie ses avis sur son propre site, la carte le nomme et donne le lien de ce site." },
  { date: "2026-11-23T03:02:00+04:00", texte: "Pages et assistants IA\u00a0: rundata.re parle de lui par son nom, plus en «\u00a0nous\u00a0» (sites sans réponse, données anciennes, associations, clubs)." },
  { date: "2026-11-23T02:53:00+04:00", texte: "Eau, crues, marée et sentiers\u00a0: les pages et les outils IA disent “rundata.re” là où ils disaient “nous”." },
  { date: "2026-11-23T01:16:00+04:00", texte: "Sentiers\u00a0: l'outil IA donne un sentier coupé en tronçons comme sa page, d'un seul tenant, avec sa longueur entière et la part fermée." },
  { date: "2026-11-23T01:12:00+04:00", texte: "Coupures d'eau\u00a0: une coupure annoncée sans heure de début dit «\u00a0jusqu'au …\u00a0» au lieu d'une heure vide." },
  { date: "2026-11-23T00:28:00+04:00", texte: "Baignade\u00a0: quand le site de l'ARS ne répond pas, l'outil IA donne la dernière lecture de rundata.re, avec son jour et son heure." },
  { date: "2026-11-23T00:23:00+04:00", texte: "Assistants IA\u00a0: la sécheresse ne cite plus deux fois la préfecture parmi les sources." },
  { date: "2026-11-22T10:29:00+04:00", texte: "Bus\u00a0: chaque page d'arrêt dit ses lignes, leurs terminus et les arrêts les plus proches, et les pages des communes renvoient aux arrêts." },
  { date: "2026-11-22T10:12:00+04:00", texte: "Coupures d'eau\u00a0: sans avis, la page et l'outil disent «\u00a0pas d'avis\u00a0» avec l'heure de lecture, et qu'une coupure peut être annoncée ailleurs." },
  { date: "2026-11-22T09:41:00+04:00", texte: "Assistants IA\u00a0: les coupures d'eau d'une commune, chaque avis avec son jour, ses heures et les rues qu'il nomme." },
  { date: "2026-11-22T05:51:00+04:00", texte: "Fiche d'une adresse\u00a0: quand le Cerema ne répond pas, les prix de vente viennent des fichiers DVF d'Etalab, mêmes données de la DGFiP." },
  { date: "2026-11-21T15:05:00+04:00", texte: "Pages des communes\u00a0: une coupure d'électricité relayée par la mairie s'affiche dans la tuile Électricité, avec ses heures et l'avis." },
  { date: "2026-11-21T13:31:00+04:00", texte: "Événements\u00a0: une sortie annoncée par un appel à exposants est donnée sous son nom, avec ses heures pour le public et le lien du billet." },
  { date: "2026-11-21T13:06:00+04:00", texte: "Coupures d'électricité\u00a0: chaque plage horaire du jour et les rues des avis en texte des mairies, même en gras, avec un renvoi à l'avis." },
  { date: "2026-11-21T12:56:00+04:00", texte: "Événements\u00a0: une sortie de l'agenda de la Ville de Saint-André est donnée même quand sa date n'est que dans le texte entier du billet." },
  { date: "2026-11-21T10:17:00+04:00", texte: "Qualité de l'air\u00a0: l'indice prévu demain dans chaque commune, quand Atmo Réunion l'a diffusé, sur la page et dans les outils IA." },
  { date: "2026-11-21T08:41:00+04:00", texte: "Assistants IA\u00a0: la pluie mesurée vient du pluviomètre le plus proche du lieu, nommé avec sa distance." },
  { date: "2026-11-20T16:42:00+04:00", texte: "Eau à ne pas boire\u00a0: les secteurs nommés dans les avis de la CIREST, voies adjacentes comprises, avec le lien de chaque avis." },
  { date: "2026-11-20T14:27:00+04:00", texte: "Défibrillateurs et bornes de recharge\u00a0: la distance à vol d'oiseau, et le temps à pied seulement à moins de 1\u00a0km." },
  { date: "2026-11-20T14:27:00+04:00", texte: "Mer\u00a0: la carte dit l'heure du passage du satellite qui a mesuré l'eau, et l'heure d'une marée faible est dite plus incertaine." },
  { date: "2026-11-20T14:11:00+04:00", texte: "Météo passée\u00a0: pour un record du mois, les outils IA donnent aussi les repères de la page du lieu, avec leur station." },
  { date: "2026-11-20T14:06:00+04:00", texte: "Événements\u00a0: une sortie reportée dit son nouveau jour et le média qui l'annonce\u00a0; un marché fini n'est plus donné pour aujourd'hui." },
  { date: "2026-11-20T13:53:00+04:00", texte: "Cyclones\u00a0: avant l'alerte orange, les outils IA rappellent le kit d'urgence du plan ORSEC (piles pour la radio…), avec son lien." },
  { date: "2026-11-20T13:40:00+04:00", texte: "Assistants IA\u00a0: l'eau du robinet avec la conclusion de l'ARS, la consigne après un cyclone, et toutes les plages contrôlées d'une commune." },
  { date: "2026-11-20T13:36:00+04:00", texte: "Assistants IA\u00a0: pour Mafate, Cilaos et Salazie, les mêmes sentiers, longueurs et randonnées que leur page." },
  { date: "2026-11-20T13:13:00+04:00", texte: "Vigilance\u00a0: une position GPS donne la zone de sa commune, et un lieu non reconnu la vigilance de toute l'île, en le disant." },
  { date: "2026-11-20T13:05:00+04:00", texte: "Assistants IA\u00a0: la vigilance de Météo-France avec la marée, les crues, l'air, la météo passée et le volcan\u00a0; les radiers avec les crues." },
  { date: "2026-11-20T13:00:00+04:00", texte: "Météo\u00a0: chaque mesure dit si elle vient d'une station officielle de Météo-France, d'un aéroport, d'une balise ou d'une station amateur." },
  { date: "2026-11-20T12:48:00+04:00", texte: "Lieux\u00a0: un nom porté dans plusieurs communes (Bellevue, Bras Canot…) est signalé par les outils IA, avec les autres communes." },
  { date: "2026-11-20T12:24:00+04:00", texte: "Événements\u00a0: sur la page d'une sortie, une annonce sans heure ou sans adresse le dit, avec le lien de sa source." },
  { date: "2026-11-20T12:20:00+04:00", texte: "Communes\u00a0: les 24 pages de commune s'ouvrent désormais sur quelques lignes qui présentent la commune, de Saint-Joseph à Cilaos." },
  { date: "2026-11-20T11:57:00+04:00", texte: "Coupures d'eau à Sainte-Suzanne\u00a0: les chantiers de runéo autorisés par la ville, avec leur lieu, leurs dates et le lien de chaque arrêté." },
  { date: "2026-11-20T11:34:00+04:00", texte: "Communes\u00a0: Saint-André, Saint-Louis, Sainte-Marie, La Possession, Saint-Leu et l'Entre-Deux présentent aussi la commune en quelques lignes." },
  { date: "2026-11-20T11:31:00+04:00", texte: "Événements\u00a0: chaque sortie de l'agenda a sa page, avec la météo prévue ce jour-là et les autres sorties de la commune." },
  { date: "2026-11-20T11:08:00+04:00", texte: "Élections\u00a0: chaque commune a sa page, participation et résultats de chaque scrutin depuis 1999, d'après le ministère de l'Intérieur." },
  { date: "2026-11-20T10:53:00+04:00", texte: "Communes\u00a0: les pages de Saint-Denis, Saint-Paul, Saint-Pierre, du Tampon et des Avirons présentent la commune en quelques lignes." },
  { date: "2026-11-20T10:30:00+04:00", texte: "Terrain\u00a0: tapez une adresse et voyez la parcelle, la zone du PLU, les risques et les prix des ventes voisines, avec leurs sources." },
  { date: "2026-11-20T10:27:00+04:00", texte: "Coupures d'eau\u00a0: sur la page de chaque commune, ce que dit l'ARS de l'eau qui revient au robinet après une coupure." },
  { date: "2026-11-20T10:27:00+04:00", texte: "Météo d'un lieu de bord de mer\u00a0: la règle de baignade de l'arrêté préfectoral, et un lien vers les zones surveillées." },
  { date: "2026-11-20T08:46:00+04:00", texte: "Que faire ce week-end\u00a0: les marchés forains de chaque jour, avec leurs heures et leur source, et un lien vers le sport." },
  { date: "2026-11-20T08:23:00+04:00", texte: "Actualités\u00a0: ce que publient Cilaos, Saint-Joseph et Saint-Philippe sur leurs sites\u00a0; coupures de courant\u00a0: avis de trois mairies de plus." },
  { date: "2026-11-20T06:38:00+04:00", texte: "Coupures d'eau\u00a0: les avis publiés par Saint-Philippe (Sudéau), Cilaos, Petite-Île et Trois-Bassins sont lus, avec le lien de chaque avis." },
  { date: "2026-11-20T06:19:00+04:00", texte: "La journée d'une commune\u00a0: quand le site de la mairie ne répond pas, la page le dit, avec l'heure de notre dernière lecture." },
  { date: "2026-11-20T05:50:00+04:00", texte: "Événements\u00a0: ceux qu'annoncent les mairies de La Possession, de Petite-Île et de Saint-Benoît sur leurs sites, avec le lien de chacun." },
  { date: "2026-11-20T05:19:00+04:00", texte: "Marchés forains\u00a0: jours et heures de six mairies de plus (Saint-Denis, Saint-Pierre, Le Tampon, Le Port…), avec la date de leur page." },
  { date: "2026-11-20T05:01:00+04:00", texte: "Valeurs\u00a0: comment rundata.re lit les sites publics, et comment demander qu'on retire ce qu'il en montre." },
  { date: "2026-11-20T04:06:00+04:00", texte: "Pages des communes\u00a0: la tuile Randonnée dit combien de sentiers de la commune sont ouverts ou fermés, d'après l'ONF." },
  { date: "2026-11-20T03:42:00+04:00", texte: "Événements\u00a0: ceux qu'annoncent les mairies du Tampon, de Saint-Denis et de Saint-Pierre sur leurs sites, avec le lien de chacun." },
  { date: "2026-11-20T03:14:00+04:00", texte: "Agenda\u00a0: un événement de plusieurs jours apparaît chaque jour où il a lieu, et les expositions de plusieurs semaines sont regroupées à part." },
  { date: "2026-11-20T02:59:00+04:00", texte: "Fiche terrain\u00a0: «\u00a0mairie de Saint-Leu\u00a0» situe la mairie elle-même, et un point incertain est dit en premier." },
  { date: "2026-11-20T02:58:00+04:00", texte: "Bornes de recharge\u00a0: le nombre de points libres porte l'heure de l'état donné par les opérateurs, et non plus celle de notre lecture." },
  { date: "2026-11-20T02:50:00+04:00", texte: "La journée d'une commune\u00a0: la question à poser à son IA s'écrit maintenant «\u00a0zordi\u00a0», comme sur /trafic." },
  { date: "2026-11-19T12:25:00+04:00", texte: "Coupures d'eau\u00a0: en tête de chaque commune, le portrait de son eau (réseaux, dernières analyses sanitaires, niveau de sécheresse)." },
  { date: "2026-11-19T11:55:00+04:00", texte: "Sécheresse\u00a0: ce qui est interdit, en un tableau par usage et par niveau, avec les mots de l'arrêté." },
  { date: "2026-11-19T11:55:00+04:00", texte: "Météo d'une commune ou d'un lieu\u00a0: les normales et les records du mois, à la station la plus pertinente." },
  { date: "2026-11-19T11:03:00+04:00", texte: "Bornes de recharge\u00a0: un lien vers RechargePei, une appli utile pour trouver une borne à La Réunion." },
  { date: "2026-11-19T05:01:00+04:00", texte: "Météo\u00a0: les records des stations de référence en cartes, un chiffre par case (chaud, frais, pluie, rafale)." },
  { date: "2026-11-18T11:16:00+04:00", texte: "Saint-André\u00a0: son agenda et ses avis de coupure d'électricité reviennent, avec son accord écrit." },
  { date: "2026-11-16T14:56:00+04:00", texte: "Prévisions dans votre IA\u00a0: plus d'avertissement «\u00a0copie de secours\u00a0» à tort quand la prévision est à jour, ni de fausse heure de calcul." },
  { date: "2026-11-16T06:10:00+04:00", texte: "Météo\u00a0: en rose, la pluie mesurée autour des pluviomètres, que le radar ne voit pas\u00a0; cases Radar, Pluviomètres et Stations amateur." },
  { date: "2026-11-16T03:30:00+04:00", texte: "Connecteur\u00a0: la pluie d'hier dans une commune, heure par heure, à chacun de ses pluviomètres, avec l'écart entre eux." },
  { date: "2026-11-16T03:05:00+04:00", texte: "Connecteur\u00a0: l'historique météo donne aussi les journées des stations amateur de MétéoR-OI, après celles de Météo-France." },
  { date: "2026-11-14T11:35:00+04:00", texte: "Coupures d'eau\u00a0: la page de chaque commune nomme son distributeur et ses réseaux, d'après l'ARS, avec le lien vers ses avis." },
  { date: "2026-11-14T04:41:00+04:00", texte: "Météo\u00a0: un bloc Records, les records des six stations de référence, lus dans l'archive et datés." },
  { date: "2026-11-14T04:11:00+04:00", texte: "Grandes pages du site\u00a0: «\u00a0Comment lire cette page\u00a0» et des questions fréquentes, en bas de page." },
  { date: "2026-11-14T01:55:00+04:00", texte: "Sécheresse\u00a0: les niveaux de l'arrêté préfectoral n°2026-2094 du 12/11, sur la page et dans le connecteur." },
  { date: "2026-11-14T01:28:00+04:00", texte: "Accueil\u00a0: la carte gagne l'électricité d'EDF, et la bulle Mer dit l'état des coraux, d'après la NOAA." },
  { date: "2026-11-13T14:21:00+04:00", texte: "Sources\u00a0: une page liste les jeux de transport.data.gouv.fr que le site utilise." },
  { date: "2026-11-12T12:16:00+04:00", texte: "En chiffres\u00a0: la courbe se lit au toucher, avec des graduations rondes et les unités nommées." },
  { date: "2026-11-12T10:37:00+04:00", texte: "Accueil\u00a0: une nouvelle carte de l'île, chaque sujet relié à son lieu, avec une bulle au survol ou au toucher." },
  { date: "2026-11-10T12:00:00+04:00", texte: "Météo\u00a0: une case Valeurs sur la carte des stations\u00a0; décochée, des points de couleur, des flèches pour le vent, la valeur au toucher." },
  { date: "2026-11-08T04:06:00+04:00", texte: "Mer\u00a0: la température au dernier passage de NOAA-20, avec son heure et la distance du point de mesure\u00a0; à défaut, la moyenne de la veille." },
  { date: "2026-11-07T18:30:00+04:00", texte: "Bus\u00a0: un trajet d'un lieu à un autre demandé au connecteur renvoie à la page Trajet en bus, qui le cherche sur tous les réseaux de l'île." },
  { date: "2026-11-07T18:29:00+04:00", texte: "Connecteur\u00a0: un collège ou un lycée par son nom, son indice de position sociale, ses résultats au brevet ou au bac et le taux attendu." },
  { date: "2026-11-06T18:23:00+04:00", texte: "Cyclones\u00a0: la carte de prévision de trajectoire de Météo-France, telle que publiée, dès qu'un système est suivi, même une zone perturbée." },
  { date: "2026-11-04T15:12:00+04:00", texte: "Lieux des Hauts\u00a0: le ciel prévu pour la nuit, la phase de la Lune et les heures de nuit noire, calculées, sur la page du lieu." },
  { date: "2026-11-04T13:44:00+04:00", texte: "Mer\u00a0: les règles d'approche des baleines et des dauphins, résumées d'après les arrêtés du préfet de La Réunion." },
  { date: "2026-11-03T20:58:00+04:00", texte: "Communes\u00a0: les résultats de chaque élection depuis 1999 et la participation, commune par commune, d'après le ministère de l'Intérieur." },
  { date: "2026-11-03T17:53:00+04:00", texte: "Écoles\u00a0: l'indice de position sociale des collèges et des lycées, et leurs résultats au brevet et au bac 2025 avec le taux attendu." },
  { date: "2026-11-03T17:33:00+04:00", texte: "Emploi\u00a0: les formations éligibles au CPF à La Réunion, par thème sur la page Emploi, et dans le connecteur avec leurs frais et leur durée." },
  { date: "2026-11-03T12:47:00+04:00", texte: "Connecteur\u00a0: les points-justice, tribunaux et lieux d'aide aux victimes les plus proches, avec leur téléphone, d'après service-public.fr." },
  { date: "2026-11-03T02:09:00+04:00", texte: "Claude\u00a0: rundata.re est disponible dans l'annuaire des connecteurs de Claude\u00a0; on le branche depuis sa fiche, sans adresse." },
  { date: "2026-11-01T23:35:00+04:00", texte: "Connecteur\u00a0: le collège public de secteur d'une adresse, d'après la carte scolaire des collèges, avec le lien vers la page des écoles." },
  { date: "2026-11-01T23:20:00+04:00", texte: "Écoles\u00a0: les écoles, collèges et lycées sur une carte, avec cantine, internat et ULIS, et le collège de secteur d'une adresse." },
  { date: "2026-11-01T22:45:00+04:00", texte: "Médecin de garde\u00a0: les horaires de la garde, le territoire de chaque commune et l'hôpital vers lequel le 15 oriente la nuit, d'après l'ARS." },
  { date: "2026-11-01T22:35:00+04:00", texte: "Médecin de garde\u00a0: le connecteur dit d'appeler le 15 d'abord, et où trouver la pharmacie de garde ou un médecin sans rendez-vous en journée." },
  { date: "2026-11-01T22:26:00+04:00", texte: "Médecins\u00a0: combien de généralistes et de spécialistes dans chaque commune, par secteur, et le lien vers l'annuaire Ameli." },
  { date: "2026-11-01T22:19:00+04:00", texte: "Carte\u00a0: revoir la pluie au radar et les stations des 6 ou 24\u00a0dernières heures, sur la même carte que les autres couches." },
  { date: "2026-11-01T21:57:00+04:00", texte: "Météo\u00a0: la carte des stations en plein écran. Sur téléphone, le plein écran des cartes est plus grand et rien ne cache l'île." },
  { date: "2026-11-01T21:31:00+04:00", texte: "Carte\u00a0: la carte d'un bord à l'autre de l'écran, un bandeau «\u00a0En direct\u00a0» et un cercle bleu autour des stations sous la pluie." },
  { date: "2026-11-01T16:30:00+04:00", texte: "Carte\u00a0: pluie, rivières, séismes, sentiers fermés, défibrillateurs… sur une seule carte, avec des vues toutes prêtes à croiser." },
  { date: "2026-11-01T16:17:00+04:00", texte: "Météo\u00a0: sur la carte Pluie, le rejeu fait glisser la pluie d'une image radar à la suivante, au lieu d'un fondu." },
  { date: "2026-11-01T14:07:00+04:00", texte: "Météo et électricité\u00a0: les rejeux ont un bouton de vitesse, de ×0,5 à ×4, gardé d'une page à l'autre." },
  { date: "2026-11-01T13:55:00+04:00", texte: "Écoles, collèges et lycées\u00a0: sur la page de chaque commune et dans l'annuaire, avec cantine, internat et ULIS quand ils sont déclarés." },
  { date: "2026-11-01T07:30:00+04:00", texte: "Météo\u00a0: sur la carte Pluie, «\u00a0Plus d'images\u00a0» rejoue le radar toutes les 5\u00a0minutes sur 24\u00a0heures, ou un jour au choix." },
  { date: "2026-11-01T06:28:00+04:00", texte: "Électricité\u00a0: chaque filière expliquée, avec sa puissance installée, ses plus grandes installations et sa part dans la production." },
  { date: "2026-11-01T06:11:00+04:00", texte: "Météo\u00a0: la carte Pluie rejoue aussi 24\u00a0heures, heure par heure, et 7\u00a0jours d'après les pluviomètres\u00a0; les gouttes vont dans le sens du vent." },
  { date: "2026-11-01T04:35:00+04:00", texte: "Électricité\u00a0: le graphique montre aussi chaque filière, aux couleurs de la carte, sur 24\u00a0h, 7 ou 30\u00a0jours." },
  { date: "2026-10-31T23:48:00+04:00", texte: "Électricité\u00a0: la carte rejoue les 24\u00a0dernières heures, le graphique va jusqu'à\u00a030\u00a0jours, et le bilan de 2024 se lit filière par filière." },
  { date: "2026-10-31T23:38:00+04:00", texte: "Mer\u00a0: le risque de blanchissement des coraux selon NOAA, d'après la chaleur de la mer mesurée par satellite, en trois points de l'île." },
  { date: "2026-10-31T22:48:00+04:00", texte: "Carte\u00a0: pluie au radar, stations météo, rivières, séismes, sentiers fermés… des couches à croiser, chacune avec sa source et son heure." },
  { date: "2026-10-31T21:40:00+04:00", texte: "Pêche de loisir\u00a0: langouste, bichiques… ce qui est fermé aujourd'hui, les tailles et les quantités, d'après les arrêtés du préfet." },
  { date: "2026-10-31T21:24:00+04:00", texte: "Météo\u00a0: la page d'un lieu donne aussi le maximum et le minimum de température depuis minuit, avec leur heure, à une station Météo-France." },
  { date: "2026-10-31T21:04:00+04:00", texte: "Météo\u00a0: votre IA donne le maximum et le minimum de température depuis minuit, avec leur heure, à une station Météo-France proche du lieu." },
  { date: "2026-10-31T16:48:00+04:00", texte: "Cartes\u00a0: en zoomant, le relief devient quatre fois plus détaillé, d'après l'IGN (altitudes RGE ALTI, photos BD ORTHO)." },
  { date: "2026-10-31T15:39:00+04:00", texte: "Météo\u00a0: sur la carte Pluie, le rejeu passe d'une image radar à l'autre en fondu, et les gouttes ne repartent plus de zéro à chaque image." },
  { date: "2026-10-31T15:35:00+04:00", texte: "Bus\u00a0: préparez un trajet d'un arrêt, d'une commune ou d'un lieu à un autre, direct ou avec une correspondance." },
  { date: "2026-10-31T12:59:00+04:00", texte: "Cartes\u00a0: le relief de l'île prend les couleurs du sol, d'après la photo aérienne de l'IGN, à l'accueil et sur les cartes en relief." },
  { date: "2026-10-31T11:02:00+04:00", texte: "Antennes\u00a0: la carte se zoome, sur le relief, le Plan IGN ou la photo aérienne." },
  { date: "2026-10-31T09:45:00+04:00", texte: "Calendrier\u00a0: une carte Lune, avec la phase, le lever et le coucher à Saint-Denis et les prochaines phases." },
  { date: "2026-10-31T07:46:00+04:00", texte: "Antennes\u00a0: plusieurs opérateurs et plusieurs types à la fois sur la carte, avec le nombre de supports affichés." },
  { date: "2026-10-31T06:34:00+04:00", texte: "Électricité\u00a0: la production des dernières 24\u00a0h en graphique, et la carte de ce qui peut produire, commune par commune." },
  { date: "2026-10-31T05:50:00+04:00", texte: "Cyclones\u00a0: les traces des cyclones passés viennent de l'historique de Météo-France (CMRS de La Réunion), en licence ouverte." },
  { date: "2026-10-31T05:04:00+04:00", texte: "Historique météo\u00a0: la pluie, les températures et le soleil des 30 derniers jours en graphiques, et chaque année depuis 1953 à Gillot." },
  { date: "2026-10-31T04:53:00+04:00", texte: "Événements\u00a0: une carte de ce soir, de demain ou du week-end, commune par commune, avec un filtre par genre." },
  { date: "2026-10-31T04:26:00+04:00", texte: "Cyclones\u00a0: une carte du bassin, avec la zone que suit le CMRS de La Réunion et la trace des cyclones passés." },
  { date: "2026-10-31T04:17:00+04:00", texte: "Randonnée\u00a0: chaque trace se zoome, de près sur la photo aérienne, et la carte des randonnées propose aussi le plan IGN et la photo." },
  { date: "2026-10-31T04:02:00+04:00", texte: "Enfants\u00a0: sur la carte d'une commune, la bulle d'un lieu mène à sa fiche, à «\u00a0Y aller\u00a0» et au site du lieu." },
  { date: "2026-10-31T02:55:00+04:00", texte: "Cartes\u00a0: sous chaque carte de points, la légende dessine chaque marque et dit la source et l'heure de ce qu'elle montre." },
  { date: "2026-10-31T02:39:00+04:00", texte: "Sport\u00a0: le beach-volley a sa rubrique, avec les épreuves sur sable de la Ligue réunionnaise de volley-ball et leurs annulations." },
  { date: "2026-10-31T02:27:00+04:00", texte: "Marchés\u00a0: le marché forain du jour en premier, les marchés ouverts toute la semaine à part, et le lien de la mairie si les jours manquent." },
  { date: "2026-10-31T02:12:00+04:00", texte: "Communes\u00a0: la carte de la page des communes nomme les 24\u00a0communes, et chaque nom mène à la page de sa commune." },
  { date: "2026-10-31T01:38:00+04:00", texte: "Cartes des randonnées et des enfants\u00a0: la molette zoome vers la souris, sans Ctrl, et le double-clic rapproche d'un cran." },
  { date: "2026-10-31T01:02:00+04:00", texte: "Randonnée\u00a0: la carte se zoome, avec deux doigts, la molette ou les boutons +\u00a0et\u00a0−, pour voir de près les sentiers ouverts et fermés." },
  { date: "2026-10-30T03:58:00+04:00", texte: "Le bouton «\u00a0Y aller\u00a0» mène au départ des randonnées, sauf si un tronçon ou une route forestière proche du départ est fermé." },
  { date: "2026-10-30T03:45:00+04:00", texte: "Le bouton «\u00a0Y aller\u00a0» arrive sur les événements dont l'agenda donne la position du lieu." },
  { date: "2026-10-30T02:48:00+04:00", texte: "Le bouton «\u00a0Y aller\u00a0» arrive sur les défibrillateurs, les stations de vélos et le marché du jour." },
  { date: "2026-10-29T23:10:00+04:00", texte: "Le bouton «\u00a0Y aller\u00a0» arrive sur les plages, les sites de baignade, les bornes de recharge, les déchèteries, la mairie et les arrêts de bus." },
  { date: "2026-10-29T22:29:00+04:00", texte: "Emploi\u00a0: un même poste publié sous plusieurs références n'apparaît plus qu'une fois, avec un lien vers chaque offre." },
  { date: "2026-10-29T22:12:00+04:00", texte: "Enfants\u00a0: un bouton «\u00a0Y aller\u00a0» ouvre chaque lieu dans votre appli de navigation (Plans, Google Maps, Waze…)." },
  { date: "2026-10-29T16:48:00+04:00", texte: "Météo\u00a0: sur la carte, la température, la pluie et le vent mesurés aux stations\u00a0; entre elles, des couleurs et un mouvement estimés." },
  { date: "2026-10-29T15:41:00+04:00", texte: "Antennes\u00a0: les sites mobiles de Free hors service à La Réunion (panne ou maintenance), d'après le fichier quotidien de l'Arcep." },
  { date: "2026-10-29T15:25:00+04:00", texte: "Antennes\u00a0: la carte des antennes mobiles (Orange, SFR Réunion, Free, Zeop, 2G à\u00a05G) et des émetteurs radio et TV de l'île, d'après l'ANFR." },
  { date: "2026-10-29T15:11:00+04:00", texte: "Marchés publics\u00a0: les avis de marché ouverts à La Réunion, lus chaque heure au BOAMP, avec la date limite et le lien vers l'avis." },
  { date: "2026-10-29T13:05:00+04:00", texte: "Emploi public\u00a0: les offres de l'État, des collectivités et des hôpitaux à La Réunion, publiées sur Choisir le service public." },
  { date: "2026-10-28T16:20:00+04:00", texte: "Actualités\u00a0: quand le site de la préfecture ne répond pas, ses derniers communiqués lus restent affichés, avec l'heure de leur lecture." },
  { date: "2026-10-28T14:53:00+04:00", texte: "Actualités\u00a0: Cambaie (Saint-Paul) reconnu comme lieu\u00a0; un lieu absent de notre répertoire donne les articles qui le nomment." },
  { date: "2026-10-28T10:01:00+04:00", texte: "Événements\u00a0: l'agenda de Bras-Panon de retour, avec l'accord écrit de la mairie." },
  { date: "2026-10-28T05:30:00+04:00", texte: "Pages Météo, Randonnée, Circulation, Événements et Mer\u00a0: une illustration du lieu, générée par IA, en fond derrière le titre." },
  { date: "2026-10-28T01:39:00+04:00", texte: "Page /application\u00a0: les étapes pour mettre rundata.re sur l'écran d'accueil avec Safari, Chrome, Firefox, Edge ou Samsung Internet." },
  { date: "2026-10-28T01:31:00+04:00", texte: "Vigilance\u00a0: la carte officielle de Météo-France, sans retouche, avec l'accord écrit de Météo-France La Réunion." },
  { date: "2026-10-28T01:20:00+04:00", texte: "Baignade\u00a0: les zones du GIP Centre Sécurité Requin, avec son accord et ses corrections, dont les ZONEX de Boucan-Canot à L'Étang-Salé." },
  { date: "2026-10-28T01:12:00+04:00", texte: "Routes forestières\u00a0: leur état de circulation selon l'ONF, pour toute l'île ou une route («\u00a0RF20\u00a0»), dans les réponses des IA." },
  { date: "2026-10-27T10:23:00+04:00", texte: "Sorties\u00a0: le programme du Théâtre Luc Donat, au Tampon, est de retour, avec l'accord écrit du théâtre et un lien vers chaque date." },
  { date: "2026-10-27T00:02:00+04:00", texte: "Bouton «\u00a0Cette page vous a aidé\u00a0?\u00a0» en bas des pages, pour nous dire en un clic si une page a servi. Sans compte ni cookie." },
  { date: "2026-10-26T23:57:00+04:00", texte: "Nouvelle page Nos valeurs\u00a0: un site sans compte, un code ouvert, des données sourcées, et ce que coûte une information enfermée." },
  { date: "2026-10-26T18:44:00+04:00", texte: "Loyers d'annonce (ANIL) et part des logements éligibles à la fibre (Arcep), sur chaque page commune et dans les réponses des IA." },
  { date: "2026-10-26T18:40:00+04:00", texte: "Prévision météo\u00a0: le ciel de la nuit, de 18\u00a0h à 6\u00a0h, dégagé ou couvert, et, dans les Hauts, au-dessus des nuages ou dedans." },
  { date: "2026-10-26T18:37:00+04:00", texte: "La Lune dans le calendrier, calculée au lieu demandé\u00a0: phase, part éclairée, lever, coucher et prochaines phases." },
  { date: "2026-10-26T18:29:00+04:00", texte: "Randonnée\u00a0: les aires d'accueil de l'ONF autour d'un lieu ou le long d'un sentier, dans les réponses des IA." },
  { date: "2026-10-26T18:27:00+04:00", texte: "Radars fixes\u00a0: les 24 de la liste du ministère de l'Intérieur, avec leur vitesse, sur /trafic et dans les réponses des IA." },
  { date: "2026-10-26T15:54:00+04:00", texte: "Avec les enfants\u00a0: une carte par commune, avec les aires de jeux, parcs, piscines et médiathèques, et l'agenda de leurs activités." },
  { date: "2026-10-26T03:52:00+04:00", texte: "Bus\u00a0: chaque départ s'ouvre sur tous ses arrêts, avec l'heure de passage à chacun, et chaque arrêt a sa page, à chercher sur rundata.re/bus." },
  { date: "2026-10-26T02:17:00+04:00", texte: "rundata.re en chiffres\u00a0: une page compte les sources publiques lues, leurs producteurs, leurs licences, et ce qui manque encore." },
  { date: "2026-10-25T23:19:00+04:00", texte: "Quand le site d'une source ne répond pas, la page le dit, avec l'heure de la dernière lecture, au lieu de rien." },
  { date: "2026-10-25T22:47:00+04:00", texte: "Sites sans réponse\u00a0: une page liste les sites publics de l'île qui ne répondent pas, depuis quand, et ce qui manque donc ici." },
  { date: "2026-10-25T22:29:00+04:00", texte: "Coupures d'électricité\u00a0: avis de Cilaos, Saint-André, Saint-Philippe et Sainte-Suzanne retirés, leurs mentions légales l'interdisent." },
  { date: "2026-10-25T22:17:00+04:00", texte: "Événements\u00a0: nous lisons tout l'agenda de Saint-Louis, et les événements que Saint-Leu et La Plaine-des-Palmistes annoncent avec leur date." },
  { date: "2026-10-25T22:09:00+04:00", texte: "Événements\u00a0: même règle pour 3 communes de plus, Saint-Denis, Saint-Pierre et Sainte-Rose, dont les mentions légales interdisent la reprise." },
  { date: "2026-10-25T21:43:00+04:00", texte: "Événements\u00a0: ceux que publient 10 communes dont les mentions légales interdisent la reprise ne sont plus repris\u00a0; la page dit lesquelles." },
  { date: "2026-10-25T20:05:00+04:00", texte: "Marée\u00a0: à Saint-Leu, Saint-Pierre, dans le Sud et l'Est, le lien vers les horaires officiels du SHOM remplace nos heures calculées." },
  { date: "2026-10-25T16:25:00+04:00", texte: "Nouvel espace clubs et associations\u00a0: proposez vos événements en 2 minutes, gratuitement et sans compte, sur rundata.re/associations." },
  { date: "2026-10-25T16:13:00+04:00", texte: "Volcan\u00a0: le niveau d'alerte et l'accès à l'Enclos sont tirés des textes de la préfecture et de l'OVPF, cités avec leur date." },
  { date: "2026-10-25T16:11:00+04:00", texte: "Actualités\u00a0: les titres du Quotidien de La Réunion s'ajoutent aux autres médias de l'île, sur rundata.re/actualites et dans votre IA." },
  { date: "2026-10-25T16:02:00+04:00", texte: "Clubs de sport\u00a0: les rendez-vous publiés sur Sportsregions (tir à l'arc, triathlon, golf, badminton…), avec le club et le lien." },
  { date: "2026-10-25T15:46:00+04:00", texte: "Suivez rundata.re sur sa chaîne WhatsApp\u00a0: les sorties du week-end, chaque vendredi matin. Le lien est dans le menu et en bas des pages." },
  { date: "2026-10-25T15:35:00+04:00", texte: "Bus\u00a0: votre IA dit où est le Car Jaune ou le bus CarSud en ce moment, près de quel arrêt, avec l'heure de sa position." },
  { date: "2026-10-25T15:27:00+04:00", texte: "Saint-Philippe, Cilaos, Saint-Joseph\u00a0: les événements annoncés dans les actualités de la mairie s'affichent, avec le lien de l'article." },
  { date: "2026-10-25T15:15:00+04:00", texte: "Nouvelle page Enfants : aires de jeux, parcs, piscines, médiathèques et activités du week-end, de 0 à 17 ans, commune par commune." },
  { date: "2026-10-25T14:50:00+04:00", texte: "ChatGPT\u00a0: des outils de rundata.re manquent\u00a0? Le tutoriel dit comment actualiser la liste dans les paramètres." },
  { date: "2026-10-25T14:45:00+04:00", texte: "Bus\u00a0: votre IA donne les arrêts d'une ligne commune par commune, ses premiers et derniers départs, et si elle s'arrête près de chez vous." },
  { date: "2026-10-25T14:20:00+04:00", texte: "Volley-ball\u00a0: les tournois en plein air de la Ligue réunionnaise, avec leur date et le lien de la Ligue." },
  { date: "2026-10-25T13:12:00+04:00", texte: "Il a plu quand à Saint-Joseph\u00a0? Dans votre IA, la pluie heure par heure et depuis minuit au pluviomètre Météo-France le plus proche." },
  { date: "2026-10-25T03:00:00+04:00", texte: "Marée : les pleines et basses mers calculées pour les deux prochains jours, avec le lien du SHOM au-delà." },
  { date: "2026-10-25T02:40:00+04:00", texte: "Mairies, associations, organisateurs\u00a0: un guide gratuit pour publier votre agenda en flux ouvert, 8 tutos, du plus simple au plus avancé." },
  { date: "2026-10-25T02:08:00+04:00", texte: "Cyclones passés : Gamède (2007), Colina (1993) et Clotilda (1987), dont les records mondiaux de pluie de Gamède cités par Météo-France." },
  { date: "2026-10-25T01:34:00+04:00", texte: "Sport : les programmes sportifs publiés par les communes s'affichent, avec leur lien, et ne figurent plus dans les événements." },
  { date: "2026-10-25T00:00:00+04:00", texte: "Coupures d'eau : la liste des rues s'affiche quand l'avis la donne en entier, avec l'heure de remise en eau quand il l'annonce." },
  { date: "2026-10-24T23:30:00+04:00", texte: "Coupures d'eau à Saint-Leu : les avis publiés par la commune s'affichent. Petite-Île, Cilaos, L'Étang-Salé : un lien vers la mairie." },
  { date: "2026-10-24T22:56:00+04:00", texte: "Questions en créole pour votre IA, plus proches de la façon dont on parle ici : « Volkan la pété\u00a0? », « Kwélafé La Rényon astèr\u00a0? »…" },
  { date: "2026-10-24T22:24:00+04:00", texte: "Coupures d'eau : les avis de La Créole à Saint-Paul et aux Trois-Bassins, et de CISE Réunion à Sainte-Marie." },
  { date: "2026-10-24T22:17:00+04:00", texte: "Volcan : les alertes précédentes remontent à 2016, avec 12 épisodes de plus cités dans les communiqués de la préfecture." },
  { date: "2026-10-24T22:08:00+04:00", texte: "Cyclones passés : Belal (2024), Firinga (1989) et Hyacinthe (1980), la pluie mesurée station par station, avec les récits de Météo-France." },
  { date: "2026-10-24T22:03:00+04:00", texte: "Coupures d'eau : la consigne du plan cyclone sur l'eau du robinet, et pour chaque commune, si nous lisons les avis de son distributeur." },
  { date: "2026-10-24T21:58:00+04:00", texte: "Volcan : les alertes précédentes depuis novembre 2021, début et fin cités dans les communiqués de la préfecture (liste partielle)." },
  { date: "2026-10-24T21:47:00+04:00", texte: "Cyclones passés : la pluie et les rafales mesurées station par station pendant Garance, Batsirai et Dina." },
  { date: "2026-10-24T21:31:00+04:00", texte: "Kit cyclone : ce que le plan de la préfecture demande de préparer avant la saison, page par page." },
  { date: "2026-10-24T21:30:00+04:00", texte: "Volcan : les séismes localisés par l'OVPF sous le Piton de la Fournaise, jour par jour sur 30 jours." },
  { date: "2026-10-24T21:10:00+04:00", texte: "Écoles et alerte cyclonique : chaque phrase cite le plan cyclone de la préfecture, avec sa page." },
  { date: "2026-10-24T20:51:00+04:00", texte: "Puis-je monter au volcan ? Enclos, RN 2, route du volcan, sentiers : ce que disent les textes officiels, lieu par lieu." },
  { date: "2026-10-24T20:45:00+04:00", texte: "Alerte orange, rouge, violette : ce qui ferme et ce qui continue à chaque niveau, d'après le plan cyclone de la préfecture." },
  { date: "2026-10-24T20:36:00+04:00", texte: "Cyclone : les communiqués de la préfecture s'ajoutent au bulletin de Météo-France, avec la levée de l'alerte et la réouverture des écoles." },
  { date: "2026-10-24T20:22:00+04:00", texte: "Où se baigner ? La règle requin des 300 m et les zones permises (lagons, bassins, filets, ZONEX), sur rundata.re/baignade et dans votre IA." },
  { date: "2026-10-24T20:16:00+04:00", texte: "Quel jour passent les poubelles ? Le jour de collecte de votre rue à Saint-Paul, La Possession, Saint-Leu, Le Port et Trois-Bassins." },
  { date: "2026-10-24T19:43:00+04:00", texte: "Cyclone : les écoles sont-elles fermées ? La règle de la préfecture et l'alerte en cours, sur le site et dans votre IA." },
  { date: "2026-10-24T19:35:00+04:00", texte: "rundata.re s'installe sur votre téléphone : une icône, et les pages déjà ouvertes restent lisibles sans réseau." },
  { date: "2026-10-24T19:30:00+04:00", texte: "Au-dessus ou dans les nuages ? La mer de nuages prévue demain matin au Maïdo, au Piton des Neiges, au volcan et dans les Hauts." },
  { date: "2026-10-24T19:26:00+04:00", texte: "Route du Littoral basculée ou fermée ? Ce qu'annoncent les médias, avec l'heure de l'article, sur /trafic et dans votre IA." },
  { date: "2026-10-24T19:23:00+04:00", texte: "Coupures d'électricité : les avis d'EDF publiés par la mairie de Saint-André s'ajoutent à ceux de Sainte-Marie, Saint-Philippe et Cilaos." },
  { date: "2026-10-24T19:05:00+04:00", texte: "Prévision météo : chaque jour dit sa confiance (forte, moyenne ou faible), selon l'accord des 51 scénarios du Centre européen." },
  { date: "2026-10-24T19:00:00+04:00", texte: "Coupures d'électricité annoncées par les mairies de Sainte-Marie, Saint-Philippe et Cilaos, sur le site et dans votre IA." },
  { date: "2026-10-24T18:11:00+04:00", texte: "En cas d'alerte au Piton de la Fournaise, un bandeau sur tout le site et les annonces officielles en direct." },
  { date: "2026-10-24T18:10:00+04:00", texte: "Le résumé du jour ajoute le marché, l'essence, la pharmacie de garde et, dans l'Ouest, la déchèterie." },
  { date: "2026-10-24T17:48:00+04:00", texte: "Déchèteries de l'Ouest (TCO) : quelles bennes acceptent encore encombrants, déchets verts ou gravats, en direct." },
  { date: "2026-10-24T17:16:00+04:00", texte: "Votre IA connaît une partie des marchés de l'île (OpenStreetMap, liste incomplète). Il manque le vôtre ? Dites-le-nous." },
  { date: "2026-10-24T17:12:00+04:00", texte: "Pharmacies et urgences de chaque commune ; pour la pharmacie de garde, le site 3237.fr ou le 32 37." },
  { date: "2026-10-24T16:50:00+04:00", texte: "Les alertes de votre commune en flux RSS : vigilance, coupures d'eau, sentiers fermés, volcan. Sans compte." },
  { date: "2026-10-24T16:35:00+04:00", texte: "Prochaines marées au Port et à Sainte-Marie : un calcul à 20 min près environ, pas la prévision officielle du SHOM." },
  { date: "2026-10-24T16:22:00+04:00", texte: "Prix maximum des carburants et de la bouteille de gaz, fixés chaque mois par le préfet, avec l'écart au mois dernier." },
  { date: "2026-10-24T16:00:30+04:00", texte: "Houle prévue près de chaque plage : hauteur, période et direction des vagues sur 4 jours, sur le site et dans votre IA." },
  { date: "2026-10-24T16:00:00+04:00", texte: "Indice UV prévu jour par jour, dans la prévision météo du site et de votre IA." },
  { date: "2026-10-24T15:55:00+04:00", texte: "Une page « Aujourd'hui » par commune : la météo, les routes, l'actu, les coupures et les sorties du jour." },
  { date: "2026-10-24T15:45:00+04:00", texte: "Votre IA résume la journée de votre commune : météo, routes, actu, coupures, sorties, mairie ouverte ou non." },
  { date: "2026-10-24T15:12:00+04:00", texte: "L'accueil affiche l'heure de chaque mesure." },
  { date: "2026-10-24T15:03:00+04:00", texte: "Depuis la météo d'un lieu, les randonnées et la commune du coin sont à un clic." },
  { date: "2026-10-24T14:58:30+04:00", texte: "Un bouton pour partager une page sur WhatsApp." },
  { date: "2026-10-24T14:58:00+04:00", texte: "rundata.re s'ajoute à l'écran d'accueil du téléphone, comme une application." },
  { date: "2026-10-24T14:55:00+04:00", texte: "Vacances scolaires 2026-2027 de l'académie de La Réunion et jours fériés, sur une seule page." },
  { date: "2026-10-24T14:51:00+04:00", texte: "Une page coupures d'eau par commune, et un bloc « Eau » sur chaque page commune." },
  { date: "2026-10-24T14:44:00+04:00", texte: "Randonnée par secteur : Mafate, Cilaos, Salazie et les autres, avec l'état ONF de chaque sentier." },
  { date: "2026-10-24T14:30:00+04:00", texte: "Votre IA dit maintenant de quand date chaque donnée qu'elle vous donne, et ce qui est nouveau sur rundata.re." },
  { date: "2026-10-24T14:15:00+04:00", texte: "Un avis, une donnée qui manque ? Formulaire en bas de chaque page, ou dites-le directement à votre IA." },
  { date: "2026-10-24T14:06:00+04:00", texte: "Deux nouvelles pages : que faire ce week-end, et les concerts à venir dans toute l'île." },
  { date: "2026-10-24T13:06:00+04:00", texte: "Circulation : les barrages signalés. Événements : les annulations et reports annoncés par les médias." },
  { date: "2026-10-24T12:32:00+04:00", texte: "Actualités en direct par commune : manifestations, blocages, routes, faits divers, communiqués de la préfecture." },
  { date: "2026-10-24T12:20:00+04:00", texte: "Événements : les programmes des salles de spectacle et de concert de l'île." },
  { date: "2026-10-24T12:13:00+04:00", texte: "Nouvelle page circulation : carte Waze en direct, état des routes, info trafic des bus, routes forestières fermées." },
  { date: "2026-10-24T11:34:00+04:00", texte: "Historique météo heure par heure depuis 2000 : à quelle heure a-t-il plu chez vous hier soir ?" },
  { date: "2026-10-24T11:30:00+04:00", texte: "Traces GPS (GPX) à télécharger pour les sentiers et les randonnées, avec distance et dénivelé." },
  { date: "2026-10-24T11:13:00+04:00", texte: "Événements : fêtes, concerts, marchés et festivals de toute l'île, au même endroit." },
  { date: "2026-10-24T10:58:00+04:00", texte: "Historique météo : les mesures jour par jour depuis 1900, comparées à la normale et aux records." },
  { date: "2026-10-24T10:45:00+04:00", texte: "Cyclones : les systèmes actifs dans l'océan Indien et la prévision du CMRS de La Réunion." },
  { date: "2026-10-24T10:43:00+04:00", texte: "Sport : matchs, résultats, classements, Grand Raid." },
  { date: "2026-10-24T10:22:00+04:00", texte: "Défibrillateurs : plus de 1 200 appareils, et ceux accessibles à toute heure près de chez vous." },
  { date: "2026-10-24T10:20:00+04:00", texte: "Coupures d'eau : les avis en cours des distributeurs, commune par commune." },
  { date: "2026-10-24T10:17:00+04:00", texte: "Sécheresse : les restrictions d'eau en vigueur dans votre commune." },
  { date: "2026-10-24T10:00:00+04:00", texte: "Sentiers : ouverts ou fermés aujourd'hui, d'après l'ONF." },
  { date: "2026-10-24T09:24:00+04:00", texte: "Qualité de l'eau du robinet dans votre commune, d'après les derniers contrôles sanitaires." },
  { date: "2026-10-24T06:53:00+04:00", texte: "Bornes de recharge : les points libres en direct, et où recharger rapidement." },
  { date: "2026-10-24T04:30:00+04:00", texte: "Marée mesurée au Port et à Sainte-Marie ; hauteur des rivières et vigilance crues." },
  { date: "2026-10-24T00:49:00+04:00", texte: "Vélos en libre-service : vélos et places libres, station par station, en direct." },
  { date: "2026-10-23T18:13:00+04:00", texte: "Bus : les prochains départs, d'après les horaires de Car Jaune et des réseaux de chaque territoire." },
  { date: "2026-10-23T16:09:00+04:00", texte: "Lancement de rundata.re : les données publiques de La Réunion en direct, sur une page et dans votre IA." },
];

const DAY = 24 * 3600_000;
// The `serveur` block keeps under 600 characters: at most this many tools, each of the last 7 days.
const RECENT_MAX = 6;
const RECENT_DAYS = 7;

/** « - actualites : manifestations… », one line per tool, newest first: the top of the instructions. */
export const INDEX = OUTILS.map((o) => `- ${o.nom} : ${o.ligne}`).join("\n");

/** The few tools online for less than a week, newest first. */
export function outilsRecents(now: Date): Record<string, string> | undefined {
  const age = (o: Outil) => now.getTime() - new Date(o.depuis).getTime();
  // By date: the index puts donner_avis early (above), the newest still come first here.
  const recent = OUTILS.filter((o) => age(o) >= 0 && age(o) < RECENT_DAYS * DAY).sort((a, b) => age(a) - age(b)).slice(0, RECENT_MAX);
  return recent.length ? Object.fromEntries(recent.map((o) => [o.nom, o.ligne])) : undefined;
}

/** What every answer says of the server: enough for a model to see that its list of tools is old. */
/**
 * The day of the list of tools, as a client keeps it: said at the end of sources_donnees' description and in every
 * answer's `serveur`. An assistant whose list says another day, or none, knows it is old (ChatGPT relists the tools
 * about once in five conversations). Kept by hand, here only: put up when a change of a description changes which tool
 * an assistant picks (05/11/2026: « hier » sent to historique_meteo, #754), not for a rewording; a test checks it is
 * not in the future and that both places say it.
 */
export const LISTE_DU = "2026-11-24";

/** LISTE_DU as it is said: « 05/11 ». */
export const listeDu = () => `${LISTE_DU.slice(8, 10)}/${LISTE_DU.slice(5, 7)}`;

export function serveur(version: string, count: number, now: Date) {
  return {
    version,
    nombre_outils: count,
    outils_recents: outilsRecents(now),
    si_outil_absent: `Liste d'outils du ${listeDu()} : si la vôtre porte une autre date ou qu'un de ces outils y manque, elle est ancienne, le dire à l'utilisateur.`,
  };
}

export const NOUVEAUTES_PAGE = "https://rundata.re/nouveautes";

/** For sources_donnees: every tool, and the latest changes, dated. */
export function catalogue(count = 10) {
  return {
    outils: Object.fromEntries(OUTILS.map((o) => [o.nom, o.ligne])),
    nouveautes: NOUVEAUTES.slice(0, count).map((n) => ({ date: localTime(new Date(n.date)), texte: n.texte })),
    toutes_les_nouveautes: NOUVEAUTES_PAGE,
  };
}

const DAY_FR = new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Reunion", weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** The changes by day (heure de La Réunion), newest first: « Samedi 24 octobre 2026 » and its sentences. */
export function parJour(list = NOUVEAUTES): { jour: string; titre: string; textes: string[] }[] {
  const days = new Map<string, { jour: string; titre: string; textes: string[] }>();
  for (const n of list) {
    const d = new Date(n.date);
    const jour = new Date(d.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
    const titre = DAY_FR.format(d).replace(/^\p{L}/u, (c) => c.toUpperCase());
    (days.get(jour) ?? days.set(jour, { jour, titre, textes: [] }).get(jour)!).textes.push(n.texte);
  }
  return [...days.values()];
}

/** CHANGELOG.md, from the same list. */
export function changelog(): string {
  return `# Nouveautés\n\nCe que rundata.re sait faire de plus, jour après jour, sur le site (${NOUVEAUTES_PAGE.replace("/nouveautes", "")}) et dans le connecteur pour votre assistant IA. Aussi sur ${NOUVEAUTES_PAGE}.\n\n` +
    `<!-- Généré à partir de src/nouveautes.ts par \`npm run changelog\` : modifier la liste là-bas. -->\n\n` +
    parJour().map((d) => `## ${d.titre}\n\n${d.textes.map((t) => `- ${t}`).join("\n")}\n`).join("\n");
}
