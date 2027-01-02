/**
 * The revision of what each family of pages' copies holds (#272): the copy of `web:<family>` or
 * `web:<family>:<slug>` kept across a deploy only while its family's number stays the same (cache.ts, `outdated`).
 *
 * Raise a family's number in the PR that changes what its build puts in the copy: a field added, removed or computed
 * otherwise, a wording, a link or a source taken from the copy, a provider or tool its build calls that now answers
 * otherwise (a change of `src/tools/meteo.ts` can reach `lieu`, `commune` and `meteo`). Do not raise it for a change of
 * the page around the copy (web/pages.ts and the like, rendered at each view) nor for a change that leaves the copy the
 * same: the data centers then keep their copies across the deploy, instead of building them all again at once, which
 * the first views and the scheduled event pay for. A number forgotten shows the old copy until its next build, at its
 * usual rate (at most six hours, for the calendar).
 *
 * A family not listed here is built again after every deploy, as before this table: list a new family once its copy
 * is settled. A change that makes the new code unable to read an old copy raises `CACHE_FORMAT` instead (cache.ts).
 */
export const RENDU_REVISION: Readonly<Record<string, number>> = {
  // Témoignages read again, with its newsroom's written agreement of 06/11/2026: named in the sources and the coverage.
  // A rubric in capitals at the head of a first sentence left out (« LIBRE EXPRESSION Sous le bruit… »).
  // The prefecture's RAA list moved (« …/Recueil-des-actes-administratifs », without « -RAA ») on 14/11/2026: its links.
  // « Mobilisation » for a strike or a blockade only, not money or firms set to work (« mobilisation financière »).
  // « Route » not for « un accident vasculaire » nor a day « sans accident »; « grévistes » a mobilisation.
  // The other subjects narrowed: « vigilance » with its colour, not « une pluie de médailles », « une éruption de joie »,
  // fireworks, flights, « conseil » alone, nor « annulé » or « reporté » alone for culture; « AVC » is health.
  // « Enquête publique » and « tribunal administratif » no crimes.
  // A headline « Saint-Denis : … » goes to the communes it names; « Bois de Nèfles » to the commune the text names.
  // « Mobilisation » no party, no football play-offs, and in the headline only unless the lead says a strike (22/11/2026).
  // A medium not read said « rundata.re ne sait pas ce qu'ils annoncent », never « nous » (23/11/2026).
  // Freedom's link at its own address, https://freedom.fr/, with the feed's revision 11 (24/11/2026).
  // An article that opens on a quote told local from the sentence after it (chapeau, 25/11/2026).
  // « Mobilisation » no cause people rally to, unless a protest's cause, a date or a word of the streets (26/11/2026).
  // « Rassemblement » no gathering of all ages, party or game: the subjects kept in the copy changed (26/11/2026).
  // A medium whose site answers but whose read failed said apart from one that does not answer (`illisibles`, 01/12/2026).
  // No floor: an older copy without it reads as before, « n'a pas répondu ».
  // Its subjects narrowed: what a court judged and who is at work (« 80 pompiers mobilisés ») no « mobilisation » (17/12/2026).
  // Its subjects narrowed: « panneaux » no power cut, « les fêtes » of the year no culture, « Météo de l'électricité » no weather (23/12/2026).
  // Its subjects narrowed: « la mobilisation des sapeurs-pompiers » at work no « mobilisation » (27/12/2026).
  // Its subjects narrowed: « mobilisation face à » a trouble (cyberattacks, an epidemic) no « mobilisation » (31/12/2026).
  // Its subjects widened: « mobilisation contre » the lack of teachers, water cuts, a quarry (31/12/2026). The news of the
  // last reading kept, with its time, when no medium answers (`medias_lus`).
  // Its subjects narrowed: a riot only named (« garantie émeute »), a gathering « bet on », no « mobilisation » (31/12/2026).
  // Its subjects narrowed: people stuck in a lift or a ravine no « mobilisation », a lift « en panne » no water nor power (02/01/2027).
  actualites: 37,
  // La veille demandée aux agendas WordPress : un spectacle de ce soir revient (#795).
  // L'agenda de L'Étang-Salé repris avec l'accord écrit de la mairie du 06/11/2026.
  // Le week-end du connecteur compté comme sa page (vendredi dès 17:00, lundi férié), ce qui y commence d'abord.
  // Les événements de Saint-Paul lus dans son export iCal tant que l'API de son site répond 404 (depuis le 06/11/2026).
  // L'agenda de Saint-André repris avec l'accord écrit de la commune du 16/11/2026.
  // Le Tampon, Saint-Denis et Saint-Pierre lus comme information publique de la commune (20/11/2026) : leurs événements,
  // leur couverture, et plus de mention « non repris » pour elles.
  // La Possession, Petite-Île, Saint-Benoît et Sainte-Rose lues comme information publique de la commune (20/11/2026) :
  // leurs événements, leur couverture, et plus de mention « non repris » pour elles.
  // Cilaos, Saint-Joseph and Saint-Philippe read as the commune's public information (20/11/2026): their events, the
  // coverage, and nothing said instead of a commune any more.
  // Chaque événement porte la clé de sa page (/evenements/<titre>-<clé>), et le titre des listes y mène.
  // Un billet de mairie dont l'extrait est coupé avant sa date : la date lue dans son texte entier (Saint-André, 21/11/2026).
  // Un appel à exposants donné par le nom de sa sortie, « annoncé par … dans un appel à exposants » (21/11/2026).
  // Ce nom avec ses majuscules quand le titre est tout en capitales (« Marché de Noël au Colosse », 21/11/2026).
  // The agendas not read « sans réponse à la dernière lecture de rundata.re »; the linked associations' licence names rundata.re (23/11/2026).
  // Each commune's own sites read, at their oldest read, for its tile when they announce nothing (23/11/2026).
  // A copy older than its keeping, with a read that failed after it, said « dernière lecture sans succès » at that try,
  // so that the commune's site is said without answer on its day and its tile (24/11/2026).
  // Its coverage says the mairies whose sites were all read and announce nothing to come, dated (24/11/2026).
  // Tales, magic and puppets each their own genre, no longer « cirque » (« Contes avec Aïdée », 24/11/2026).
  // An event's start time alone (« à partir de 8h »), the whole text's hour for a cut excerpt, OpenAgenda's links in /fr/ (25/11/2026).
  // A feed's hour said after a later mention of its day (Le Tampon's « Journée de l'environnement », 25/11/2026).
  // An agenda of the scheduled event still served but whose readings fail since, in non_lus (« lue le …, sans succès depuis », 28/11/2026).
  // An agenda whose site answers but whose read failed said apart from one that does not answer (`illisibles`, 01/12/2026).
  // No floor: an older copy without it reads as before, « sans réponse ».
  // Azenda.re's outings, with its written agreement of 03/12/2026: « Source : Azenda.re » and the link to each announcement.
  // Azenda.re said « Source : Azenda.re » once, not « Source : Source : Azenda.re » (03/12/2026).
  // The events of Petite-Île under one address each, whichever way its site writes its links (16/12/2026).
  // A council's meeting without the genres its agenda's text names (« marché », « sport »; 17/12/2026).
  // A registration at school no longer among the children's outings (17/12/2026).
  // Saint-Pierre's announcements whose day or event is said lower in their text, with their place (20/12/2026).
  // The mairies' news: their illuminations announced with their days, an outing as a market is (Cilaos, 22/12/2026).
  // Its markets on a public holiday said neither held nor cancelled, and a change of day a town hall announced (23/12/2026).
  // Saint-Paul's and Le Port's Friday markets moved to Thursdays 24/12 and 31/12, as their town halls announced (23/12/2026).
  // An event given more than five times on each of its days, with all its dates (toutes_dates), not on the first five only (23/12/2026).
  // The rows name their source without the hour of the read, said once per source under the list (`source_due`, 23/12/2026).
  // Azenda.re's read with its day when its copy is not of the day, « lu le 02/12 à 10:19 » (luAzenda, 24/12/2026).
  // Azenda.re's read with its day always, « lu le 31/12 à 10:19 », its day left out at the view on that day (luDuJour, 25/12/2026).
  // Trois-Bassins named as its legal notice asks, « Commune de Trois-Bassins – trois-bassins.re » (26/12/2026).
  // « site de la commune de Trois-Bassins », as the commune writes its name (26/12/2026).
  // An agenda read at the question still served but whose readings fail since, in non_lus, its time left out of « agendas lus le » (26/12/2026).
  // Built again with the scheduled event's agendas, which a copy built beside another one could miss on a fresh isolate (03/12/2026).
  agenda: 71,
  // The sensors of sensors.social besides Sensor.Community's: each value with its network, and its credit (09/11/2026).
  // Tomorrow's index by commune, when Atmo Réunion diffused it, under the day's (21/11/2026).
  // The communes at the worst « pour Le Port et Saint-Pierre », counted beyond 3; tomorrow « Pas une mesure : … » (21/11/2026).
  // Atmo Réunion's site without « www. », which answers by a redirection (24/11/2026).
  // A sensor's commune, from its outline, no longer the nearest place's (24/11/2026).
  // The sensors' unit and sensors.social's credit said once, no longer at each value (23/12/2026).
  // « la veille » only for a diffusion of the day before the forecast's day (02/01/2027).
  air: 19,
  // The list of 07/12/2026: the stations' roaming ids renumbered by their operator, which the map joins on (07/12/2026).
  // The list of 21/12/2026: stations no longer published removed, an operator's head office address and its
  // garbled tariffs left out, a station published twice kept once (21/12/2026).
  // A point's state of 31/12 read just after midnight keeps its time, « 31/12 23:40 », not « 31/12/2026 » (28/12/2026).
  bornes: 8,
  // Stop names, directions and lines' long names written all in capitals, or with a capital on every word, by their
  // network, as people read them (« Gare Saint-André », « Rue des Amphiboles »); an article between two hyphens stays
  // small (« St Gilles-les-Hauts »), and starts a part of the name after « - » or « <> » (« Les Jacarandas - La Plaine »).
  // Two quoted stop names of a network alert joined by a bare comma spaced (« "Bourg du 23ème", "Gare…" »).
  // A departure of today's service links its trip without « ?jour= » (robots.txt forbids the trips: one address a trip).
  // Every departure links its trip without « ?jour= », tomorrow's and yesterday's after midnight too (19/11/2026).
  // Each network with its information line and site, as its own site gives them (15/12/2026).
  // Citalis's departures of a public holiday: those of its Sundays alone, no longer the week's besides (01/01/2027).
  // The networks at a station whose published timetables have ended, said beside the others' departures (01/01/2027).
  // Kar'Ouest's departures again, by its timetables to 15/02/2027 (01/01/2027).
  // Two alerts of one title and different texts (two closures of a stop) both given (02/01/2027).
  bus: 21,
  // The Moon between its main phases said once in the summary: « Lune décroissante », not « Lune : Lune décroissante ».
  // Every public holiday named as people say it (« Jour de l'an », « Armistice de 1918 »), the 20 December « Fête de
  // l'abolition de l'esclavage » (24/11/2026).
  // Today's holiday no longer given as the next one (« dans 0 jour »), and « dans 1 jour » (28/12/2026).
  // Nor first in the tool's list of the holidays to come, « dans_jours: 0 » (30/12/2026).
  calendrier: 8,
  // sensors.social among the air's sources, under ODbL (09/11/2026).
  // MétéoR Océan Indien among the weather's sources, under CC BY-NC (09/11/2026).
  // The news of Saint-Denis and Saint-Pierre, and Le Tampon's agenda, among the sources counted (20/11/2026).
  // The agendas of La Possession, Petite-Île and Saint-Benoît among the sources counted (20/11/2026).
  // The news of Cilaos, Saint-Joseph and Saint-Philippe among the sources counted (20/11/2026).
  // The linked associations' licence names rundata.re, never « nos données ouvertes » (23/11/2026).
  // Atmo Réunion's site without « www. », which answers by a redirection (24/11/2026).
  // The UV index measured at Moufia among the weather's sources: SolarDB and NASA's ozone (24/11/2026).
  // CAMS's UV source named « Indice UV du modèle… », never « prévu », right for the days gone too (07/12/2026).
  chiffres: 32,
  // The commune's stops, named as on /bus (« Gare Saint-André », « St Gilles-les-Hauts », « Lastic-La Mare »).
  // Its bus alerts with two quoted stop names joined by a bare comma spaced, as on /bus.
  // The stations of MétéoR Océan Indien besides the others, each with its credit (09/11/2026).
  // The amateur stations (MétéoR-OI) apart: never the station named first, marked in the answer (10/11/2026).
  // Its bus departures of today's service link their trip without « ?jour= », as on /bus.
  // All its bus departures link their trip without « ?jour= », as on /bus (19/11/2026).
  // Each station's kind in words, official or amateur, in the answer (`nature`) and its summary (20/11/2026).
  // Its bus stops with their page (/bus/arret/…), which the Bus block links (22/11/2026).
  // A mairie's site not read said « rundata.re ne sait pas ce qu'il annonce », never « nous » (23/11/2026).
  // Its water card says where a distributor not read publishes its notices, never « not read » (23/11/2026).
  // The commune of a station, a sensor or a trail given by a point, from its outline (24/11/2026).
  // Its mairie and justice at the point of OpenStreetMap or the Base adresse nationale when the annuaire's is far from
  // the address, with « Position d'après … » (position_annuaire, 24/11/2026); the journée of the commune reads this copy.
  // The fibre's share at the end of September 2026 (Arcep) and the places for the children under 3 of the Cnaf's latest release (14/12/2026).
  // Trois-Bassins named as its legal notice asks, « Commune de Trois-Bassins – trois-bassins.re » (26/12/2026).
  // « site de la commune de Trois-Bassins », as the commune writes its name (26/12/2026).
  // A notice relayed by a commune said « X, sur le site de la ville de Y », « par » once after « publié le … par » (26/12/2026).
  // Citalis's departures of a public holiday: those of its Sundays alone, as on /bus (01/01/2027).
  // The networks at its stops whose published timetables have ended, as on /bus (01/01/2027).
  // Kar'Ouest's departures again, by its timetables to 15/02/2027 (01/01/2027).
  // Two bus alerts of one title and different texts both given, as on /bus (02/01/2027).
  commune: 42,
  // A La Créole notice with the hours and the streets it writes (« de 8h à 15h », « secteur suivant : »).
  // A commune whose water the ARS shares between distributors read when one of them is (L'Étang-Salé, runéo's notices).
  // What to know after a cut in the words of the ARS La Réunion's leaflet, with its link (14/11/2026).
  // Sudéau's site linked on the pages of the communes whose water it distributes (14/11/2026).
  // Each commune's latest notices, past ones too, for its page (`derniers_avis`, 14/11/2026).
  // The notices of Saint-Philippe, Cilaos, Petite-Île and Les Trois-Bassins, read on the communes' sites (20/11/2026).
  // Sainte-Suzanne's orders allowing runéo's works, a block of their own (`arretes_sainte_suzanne`, 20/11/2026).
  // The sectors of the CIREST's notices on the quality of the water, « et les voies adjacentes » kept, said in
  // `secteurs_dits` (20/11/2026).
  // « Pas d'avis de coupure récent ou à venir sur les sites lus », never « aucun avis », in the summary (22/11/2026).
  // A feed not read said « rundata.re ne sait pas ce qu'il annonce », never « nous » (23/11/2026).
  // A notice's place on its card (`lieu`); a silent feed said with what its last read held for the commune (24/11/2026).
  // With the hour the notices were read (avis_lus_le), said by the commune's page instead of the copy's (24/11/2026).
  // Le Tampon's notices, Sudéau's read on the town's site (24/11/2026).
  // The ville du Tampon and Sudéau by it in the sources' terms and credit (24/11/2026).
  // Les Avirons and Saint-Joseph read on their mairies' sites, the CISE named after « Pas d'avis » at Les Avirons (24/11/2026).
  // Saint-Joseph's feed read once an hour with its news, said at the hour of that read (`avis_lus_le_par_site`), and
  // Sudéau's communiqués named after « Pas d'avis » there (GUIDES_AVIS, 27/11/2026).
  // A distributor's site that answered and could not be read said apart (`injoignable[].illisible`, 01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  // The day of a CISE Réunion cut read in its start sentence, not the notice's own date above it (22/12/2026).
  // Trois-Bassins named as its legal notice asks, « Commune de Trois-Bassins – trois-bassins.re » (26/12/2026).
  // A notice relayed by a commune said « X, sur le site de la ville de Y », « par » once after « publié le … par » (26/12/2026).
  // A day written without its year (« samedi 2 janvier ») read in the year nearest the notice, not its own date (28/12/2026).
  // CISE Réunion's advice for the return of the water told from « ne pas boire » now, a night's hours « de 21h à 6h » and the
  // list after « de la manière suivante : » read (02/01/2027).
  // A cut's notice kept past its planned end with its advice for the return of the water (`consigne`, 02/01/2027).
  // « Ne pas boire » judged without the sentences about the return of the water only, in every feed (02/01/2027).
  // Built again with Saint-Joseph's water notices from its feed, kept with the scheduled event's agendas, which a copy built beside another one could miss on a fresh isolate (03/12/2026).
  coupures: 37,
  // Saint-André's notices read again, with its written agreement of 16/11/2026.
  // The notices of Cilaos, Saint-Philippe and Sainte-Suzanne read as the communes' public information (20/11/2026).
  // A notice written in the bold letters of Unicode read (Saint-André's of 19/11/2026, typographie.ts `unstyled`).
  // Each range of hours of a day its own cut, the streets after a house number read (« 650 chemin Balance », 21/11/2026).
  // A place a house number starts read, « Ch. » a street, the others said in the notice (`autres_lieux`, 21/11/2026).
  // A mairie not read said « rundata.re ne sait pas ce qu'il annonce », never « nous » (23/11/2026).
  // A cut with one hour written said « à partir de 09:00 » or « jusqu'à 15:00 », no longer silent.
  // `illisibles`: the mairies whose site answered and could not be read, said apart (01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  courant: 16,
  crues: 3,
  // An alert whose every period is over said lifted, never « prévue »; an alert not read said so (ALERTE_NON_LUE).
  // The RSMC's map refused (HTTP 4xx) said « n'a pas pu être lue », no longer « Météo-France n'a pas répondu » (01/12/2026).
  // The advisory read by the scheduled event, never by the view: an older one of the same system, or none, said (AVIS_ANCIEN, AVIS_NON_LU, 05/12/2026).
  // The RSMC's bulletin newer than GDACS's advisory: its stage and time, said as the bulletin's (d_apres); a system the RSMC follows shown beside those GDACS lists (08/12/2026).
  // A system the RSMC follows said at its advisory's time, no longer its bulletin's issue (08/12/2026).
  // An alert read from the vigilance's last copy said with the time of that read (lecture_alerte, 16/12/2026).
  // The past season from the seasons' copy in the durable store too, never said empty without it; an empty one over said without « pour le moment » (22/12/2026).
  // The prefecture silent with no decision kept said in the copy (`injoignable`, prefectureMuette, 23/12/2026).
  // The day and hour of the attempt in the sentence of the prefecture silent, as the cyclone's section says them (23/12/2026).
  cyclones: 20,
  // A device's name written all in capitals in the base, as people read it (« FEAR - Saint-Paul »), an article starting a
  // part of it after « - » (« Station Service - Les Sables »), each part in capitals of a name with lowercase letters
  // (« Lycée Polyvalent Paul Moreau - Loge »). Its floor as people read it, without « étage » before a text that says it
  // (« 1er étage », « rez-de-chaussée - Bât B »).
  // Its places' names as French writes them (noms.ts): « Collège des 2 Canons », « Église de La Ravine Sèche ».
  // Raised with each weekly Géo'DAE list (scripts/build-dae.py, its PR opened by the Monday timer).
  dae: 17,
  // With the CASUD's sites and states, and the intercommunalities that did not answer (`absents`, 26/11/2026). No floor: a
  // copy without them is read (`absents?.`), its CASUD sites then said « à vérifier » until it is built again.
  // The TCO's notices that close a déchèterie (`avis`, `avis_non_lus`, 26/11/2026). No floor: a copy without them says none.
  dechets: 4,
  // The communes whose notices are read, in the tap water's note, with those shared between distributors (L'Étang-Salé).
  // The distributors' « ne pas boire » notices in force, on their commune's line (`ne_pas_boire`, 23/11/2026).
  // Each bathing site's classification by the ARS, read in its own tag (« Excellent »), none when empty (24/11/2026).
  // Rebuilt from each site's entry read again (SOURCE_REVISION.baignade): the copy of 1.0.825 had no classification.
  // A half of the island's copy kept because its source answered and could not be read said apart (`baignades_illisible`, `communes_illisible`, 01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  // The water notices' cut days read again (CISE Réunion, the day of the start sentence, 22/12/2026).
  // A notice relayed by a commune said « X, sur le site de la ville de Y », « par » once after « publié le … par » (26/12/2026).
  // The water notices' cut days without a year read again (28/12/2026).
  // A network's last sample off the limits with what is above them (`hors_limites`), and the ARS's conclusion only as
  // published (02/01/2027). No floor: an older copy without it says the missing conclusion alone.
  // CISE Réunion's advice for the return of the water told from « ne pas boire » now, a night's hours « de 21h à 6h » and the
  // list after « de la manière suivante : » read (02/01/2027).
  // « Ne pas boire » judged without the sentences about the return of the water only, in every feed (02/01/2027).
  eau: 14,
  // EDF's line older than an hour said first (perimee, avertissement), its day when not today's, never « en ce moment ».
  // Saint-André's notices read again, with its written agreement of 16/11/2026 (`coupures_annoncees`, from web:courant).
  // A past notice in `coupures_annoncees`: its sentence, its commune and its link only (19/11/2026).
  // `coupures_annoncees` with the notices of Cilaos, Saint-Philippe and Sainte-Suzanne, nothing said instead (20/11/2026).
  // The same strained hours day after day said once in `periodes_de_tension` (« du samedi 21/11 au jeudi 26/11, chaque
  // jour de 18 h à 22 h », 21/11/2026).
  // `coupures_annoncees` with a notice written in the bold letters of Unicode (21/11/2026).
  // `coupures_annoncees` with each range of hours of a day (21/11/2026).
  // `coupures_annoncees` with « et d'autres lieux nommés dans l'avis » (21/11/2026).
  // `coupures_annoncees.lu_le`, the hour of the notices' read, for the page's warning when it is old (23/11/2026).
  // `journee.archive_depuis`, the archive's first hour, written by the server under the chart (25/11/2026).
  // `coupures_annoncees.a_savoir` with the link to EDF's page of cuts for works (25/11/2026).
  // The notices' block from web:courant, with a mairie that answered and could not be read said apart (01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  electricite: 31,
  // A title written all in capitals in the case of a sentence, its employer named (« Commune du Tampon »).
  // `injoignable` of the offers and the CPF's catalogue: a site that answered and could not be read said apart (01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  emploi: 10,
  // Azenda.re said « Source : Azenda.re » once, not « Source : Source : Azenda.re » (03/12/2026).
  // The children's trails (sentiers marmailles) by the commune of their outline (24/11/2026).
  // The places for the children under 3 of the Cnaf's latest release (14/12/2026).
  // The children's trails with the ONF trails they follow of today: the boucle de Dioré along the ONF's own (14/12/2026).
  // The events of Petite-Île under one address each (16/12/2026).
  // A council's meeting without the genres its agenda's text names (« marché », « sport »; 17/12/2026).
  // A registration at school no longer among the children's outings (17/12/2026).
  // Saint-Pierre's announcements whose day or event is said lower in their text (20/12/2026).
  // Built again from OpenStreetMap and Data ES of 22/12/2026: two playgrounds mapped on 08/12, a pool listed twice gone; a
  // pool's hours by month, not read, leave it its sentence « non publiés ».
  // The mairies' news: their illuminations announced with their days (22/12/2026).
  // Azenda.re's read with its day always in the rows' `source_due`, as /evenements (25/12/2026).
  // Trois-Bassins named as its legal notice asks, « Commune de Trois-Bassins – trois-bassins.re » (26/12/2026).
  // « site de la commune de Trois-Bassins », as the commune writes its name (26/12/2026).
  // An agenda read at the question still served but whose readings fail since, in non_lus, its time left out of « agendas lus le » (26/12/2026).
  // Built again with the scheduled event's agendas, which a copy built beside another one could miss on a fresh isolate (03/12/2026).
  enfants: 30,
  // Un jour incomplet dit jusqu'à quelle heure, jamais présenté entier (10/11/2026).
  // Les records des six stations de référence rangés dans la copie (`records_reference`), pour le bloc Records de /meteo.
  // Hier heure par heure aux pluviomètres d'une commune, gardé à 00:20, tant que l'archive horaire ne l'a pas (avis n° 22).
  // The hours of the daily load said « vers midi … ou dans l'après-midi quand Météo-France publie plus tard » in `a_savoir` (01/12/2026).
  // Saint-Denis's hours carry CAMS's estimated UV of the days gone, its source named « Indice UV du modèle… » (07/12/2026).
  // Notre copie de l'archive horaire ou des records qui ne se relit pas à la construction : dit sur /historique et /meteo, jamais tu (23/12/2026).
  // Le bulletin climatique mensuel de Météo-France (PDF) lié, le même dans historique_meteo et sur /historique (25/12/2026).
  // Chaque normale porte sur les jours mesurés, et les jours manquants sont dits (01/01/2027).
  historique: 13,
  // A place said with its article (« Mesures les plus proches du Maïdo », « PRÉVISION … pour le Piton de la Fournaise »).
  // Its sea answer reads the waves of the west and the south from MFWAM, with the main swell (tools/mer.ts).
  // Its sea sentence: the satellite's pass first (« passage de cette nuit à 01:39 »), else « moyenne d'hier, 06/11 ».
  // The stations of MétéoR Océan Indien besides the others, each with its credit (09/11/2026).
  // The amateur stations (MétéoR-OI) apart: never the station named first, marked in the answer (10/11/2026).
  // A day without its hours of 10 h to 14 h has no UV index, never « UV 0 » (10/11/2026).
  // « <Lieu> en chiffres »: the figures of the nearest stations, their hours and their last 30 days (web/en-chiffres.ts).
  // The prefecture's RAA list moved (« …/Recueil-des-actes-administratifs », without « -RAA ») on 14/11/2026: its links.
  // « Repères du mois »: the month's normals and records at the station that speaks best for the place (19/11/2026).
  // Each station's kind in words, official or amateur, in the answer (`nature`) and its summary (20/11/2026).
  // « Pas d'avis de coupure récent ou à venir de …, lu à … » in the summary, never « pas de coupure annoncée » (22/11/2026).
  // Its measured rain: an hour not read says « la lecture de rundata.re n'a pas abouti », not « nous » (23/11/2026).
  // Its `couverture` the networks only, the detail left to sources_donnees; the rain's `convention` shorter (23/11/2026).
  // The nearest Candhis buoy that measured, in the sea's answer (houle_mesuree, 23/11/2026).
  // The UV index measured at Moufia in the forecast's answer (prevision_meteo, `indice_uv_mesure`, 24/11/2026).
  // The commune of a station or a place given by a point, from its outline, no longer the nearest place's (24/11/2026).
  // The buoy off Sainte-Marie in the sea's answer, its coverage and its figures near it (28/11/2026).
  // The sea's 30 days by satellite alone linked to their own block of /mer (#h-satellite-courbes, 28/11/2026).
  // The buoys' figures up to their last measurement, and their highest since their first when they measure for less than 7 days (28/11/2026).
  // Each station of the weather's answer without the time zone (said once) and without an empty list of warnings (30/11/2026).
  // The forecast's warnings: AROME or the forecast service answering and not read said apart (01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  // CAMS's UV source in the forecast's credits named « Indice UV du modèle… », never « prévu » (07/12/2026).
  // « Hier » with the day's strongest gust from Météo-France's archive, the value historique_meteo gives (07/12/2026).
  // A station's height gap with its thousands, « 1 270 m plus bas » (10/12/2026): only the summits are 1 000 m from their station.
  // The UV index measured at Moufia with its scope and CAMS's forecast for the place beside it (`portee`, `prevision_lieu`, 20/12/2026).
  // The airports' present weather with its intensity agreed, « averses faibles », « pluie forte » (presentWeather, 23/12/2026).
  // Mixed precipitations in words, « pluie et bruine faibles », no longer the raw code « RADZ faible » (presentWeather, 23/12/2026).
  // The airport's present weather and sky (METAR) beside the Météo-France station at the same spot (`aeroport`, 23/12/2026).
  // The day's highest UV index from Météo-France (PHEALTH) for today and tomorrow when its copy has them, CAMS's otherwise, each said with its source (25/12/2026).
  // The forecast's UV warning names the days Météo-France's index is for, and says when tomorrow's comes (26/12/2026).
  // The sea: the nearest buoy that measured the water first, the satellite after (`eau_mesuree_bouee`, 26/12/2026).
  // The buoy's water temperature always to the tenth, « 29,0 °C » beside the satellite's « 28,3 °C » (26/12/2026).
  // Météo-France's UV for the next day said « vers 13\u00a0h », its real arrival, no longer « vers 12 h 30 » (prevision_meteo, 27/12/2026).
  // Tomorrow's UV index to come until Météo-France's is read, no longer CAMS's; CAMS's said near the clear sky (27/12/2026).
  // The max and min since midnight of less than an hour of measures said as such (temperature-du-jour.ts, 29/12/2026).
  lieu: 55,
  // `injoignable` of the BOAMP: answered and could not be read, said apart (01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  "marches-publics": 7,
  // The waves of the west and the south from Météo-France's MFWAM, with the main swell; WAM north and east.
  // The satellite's last pass first, its time and distance (« passage de cette nuit à 01:39 »), else « moyenne du 06/11 ».
  // Each beach with the satellite's pass time, and the corals' grid a view of /mer kept (the home page's sea bubble).
  // The prefecture's RAA list moved (« …/Recueil-des-actes-administratifs », without « -RAA ») on 14/11/2026: its links.
  // The Candhis buoys' last measurements, Météo-France's off Saint-Pierre since November 2026 (23/11/2026).
  // « En courbes »: the buoys' 30 days, the forecast at the buoy and the satellite's 30 days off four beaches, with their figures (24/11/2026).
  // « En courbes »: every buoy that measured, each with the forecast at its own place (28/11/2026).
  // Each beach's forecast with its wave model's name (28/11/2026).
  // « En courbes »: a buoy's temperature from its first day, its figures up to the last measurement said at the top (28/11/2026).
  // NOAA's grid kept because its server answered and could not be read said apart (01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  // The buoy's water temperature always to the tenth, « 29,0 °C » (26/12/2026).
  mer: 16,
  // The sea's history: the summary of the archive in D1 (tools/mer-historique.ts), first listed 24/11/2026.
  "mer-historique": 1,
  // The stations of MétéoR Océan Indien besides the others, each with its credit (09/11/2026).
  // The amateur stations (MétéoR-OI) apart: never the station named first, marked in the answer (10/11/2026).
  // The home page's sea (SeaNow) with each beach's pass time and the nearest corals' level.
  // Each station's kind in words, official or amateur, in the answer (`nature`) and its summary (20/11/2026).
  // The commune of a station off Météo-France, from its outline, no longer the nearest place's (24/11/2026).
  // Each station of the island's tour without the time zone (said once) and without an empty list of warnings (30/11/2026).
  // The airports' present weather with its intensity agreed, « averses faibles », « pluie forte » (presentWeather, 23/12/2026).
  // Mixed precipitations in words, « pluie et bruine faibles », no longer the raw code « RADZ faible » (presentWeather, 23/12/2026).
  // /meteo's map of the stations drawn once, at the copy's build (`carte`, buildMeteo), no longer at each view (23/12/2026).
  // A station whose name says its altitude, « Bois-de-Nèfles (350 m) », no longer has it said again on the map (`carte`, 25/12/2026).
  // The rain's tab and the radar always on the map; a gauge without its full hour said over its 6 minutes, drawn apart (`carte`, 25/12/2026).
  // The radar's rain in colours, from blue for light rain to red for the heaviest (`carte`, 26/12/2026).
  // The radar's rain over the sea around the island too, the map's frame widened to it (`carte`, 26/12/2026).
  meteo: 22,
  // The communes of the hikes' trails, from their outlines (24/11/2026).
  // « Le parcours en détail »: the places, communes, trails and reception areas along a trace (`parcours`, 08/12/2026).
  // A hike's figures from its profile's series, none when its pieces are broken (`profil_casse`); places within 300 m and
  // 150 m of its altitude (09/12/2026).
  // A notice of the ONF's map quoted between « … », never “…” (09/12/2026).
  // Its profile, figures and start from its pieces end to end, without a duplicate or a variant; `profil_partiel` (09/12/2026).
  // Its length, and each hike card's figures, from that main trace too (tools/parcours.ts kmRandonnee, 09/12/2026).
  // Its reception areas once each by name, with the tool's words on their codes under them (09/12/2026).
  // Each ONF trail's climb from the bundle computed as its page does, none when its trace is broken (13/12/2026).
  // The ONF's trails of 14/12/2026: the Boucle de Dioré added, the Trou de Fer's deviation by the RF Fleurs Jaunes gone.
  // The ONF's trails of 21/12/2026: the Grand Sable's Fleurs Jaunes trail to the Plaine des Merles and the Plaine des Merles' own added, the one to the Col de Fourche gone, the Bélier - Col de Fourche drawn the other way.
  // A reopening the ONF announces for a year gone said as the ONF's, with its map's day (providers/sentiers.ts dite, 30/12/2026).
  // Each ONF trail said a loop from its whole trace (traces/bouts.ts enBoucle), no longer from two points 150 m apart (01/01/2027).
  // Each ONF trail's length and climb from one walk, or none without one (tools/marche.ts, 01/01/2027).
  // A trail the ONF draws less than 50 m of: without a length or a climb (providers/traces.ts « bout », 01/01/2027).
  // A hike's page keeps the part of its length closed (web/data.ts `part_fermee`), for the button of one's position (02/01/2027).
  randonnees: 30,
  // The levels of the order n°2026-2094 of 12/11/2026 while VigiEau serves the one it replaced, VigiEau's said beside.
  // A newer drought order out in the prefecture's recueil, not taken into account yet, said first (arrete_plus_recent).
  // VigiEau answering and not read said apart (`vigieau`, 01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  // VigiEau's empty list read as no restriction, unless the order written by hand still holds by its own dates (22/12/2026).
  secheresse: 5,
  // Its copy keeps the fires' lines of sentiers_randonnee (tools/feux.ts `when`), now with their day.
  // Its copy keeps the trail pages' previews, which drop a weekend notice past its last day (web/domains.ts stateHead).
  // Its copies keep the notices' words (providers/sentiers.ts nuance): past its last day, a weekend notice is quoted, without « ouvert ».
  // Its copies keep a closed trail's state (web/data.ts closedState): « En partie fermé : … » first, « Fermé » said once.
  // Its copy keeps the middle of each forest road closed to traffic (web/data.ts routes_points), for the home page's map.
  // A trail's copy says when the ONF's map of the day no longer lists it (hors_carte), never « ouvert » (24/11/2026).
  // The communes of the trails and the forest roads, from their outlines (24/11/2026).
  // « Le parcours en détail » of each trail's page (`parcours`, 08/12/2026).
  // Its sections in the order one walks them, its figures from its profile's series, none when its trace is broken
  // (`profil_casse`); places within 300 m and 150 m of its altitude (09/12/2026).
  // A notice of the ONF's map quoted between « … », never “…” (09/12/2026).
  // Its list of hikes with their length and climb from their main trace (tools/parcours.ts kmRandonnee, 09/12/2026).
  // Its reception areas once each by name, with the tool's words on their codes under them (09/12/2026).
  // The figures of a trail whose altitudes were not read: the bundle's, computed as its page does (13/12/2026).
  // The ONF's trails of 14/12/2026: the Boucle de Dioré added, the Trou de Fer's deviation by the RF Fleurs Jaunes gone.
  // The ONF's trails of 21/12/2026: the Grand Sable's Fleurs Jaunes trail to the Plaine des Merles and the Plaine des Merles' own added, the one to the Col de Fourche gone, the Bélier - Col de Fourche drawn the other way.
  // A weekend notice whose last day is written in words ends then; the map's day in La Réunion in the tool's answer (28/12/2026).
  // A reopening the ONF announces for a year gone said as the ONF's, with its map's day (providers/sentiers.ts dite, 30/12/2026).
  // The two ends of each ONF trail, what touches them, whether it comes back (`bouts`), and no start said (tools/bouts.ts, 01/01/2027).
  // Their figures and profile from one walk, or none without one, and what they count (tools/marche.ts, 01/01/2027).
  // Each closed trail's row said closed in part when it is, its own length, and the hikes it really cuts (01/01/2027).
  // A trail the ONF draws less than 50 m of: no length, climb or profile, and why (providers/traces.ts « bout », 01/01/2027).
  // A trail's copy keeps the part of its length closed (web/data.ts `part_fermee`), for the button of one's position (02/01/2027).
  sentiers: 40,
  // Its copy dates the volley league's tournaments by the days of their title, else « (dates données par la Ligue) ».
  // A volley match's sets written as its score, « 26-28 ».
  // The ffgolf's written refusal of 09/11/2026: its own line, dated, in the golf's mention.
  // No sentence for the communes' sports programmes not read any more (20/11/2026).
  // The link to Réunion La 1ère's sport news at its new address (« /sport?r=reunion »; the old one answers 404).
  // A Grand Raid course's climb with its thousands separator, « 10\u202f200\u00a0m D+ ».
  // A championship's page not read said « rundata.re ne sait pas ce qu'il annonce », never « nous » (23/11/2026).
  // The volley league or Sportsregions failing after an old copy said « dernière lecture sans succès » (24/11/2026).
  // A championship's page that answered and could not be read said apart (`injoignable`, 01/12/2026). No floor: an older copy without it reads as before, « n'a pas répondu ».
  // The volley results of the week from the league's articles (lrvb.re), its week or its day, with its article (23/12/2026).
  // The volley league's articles among its sources only with one of their results shown (24/12/2026).
  // The volley championships said unavailable when the FFVB's pages are not read, why and the last read (26/12/2026).
  // The LSAR's calendar of the year, else the year before's said so, and the volley's last read across the 1st of January (28/12/2026).
  // Built again with the leagues' programmes among the scheduled event's agendas, which a copy built beside another one could miss on a fresh isolate (03/12/2026).
  sport: 40,
  // A station's commune, from its outline, no longer the nearest place's (24/11/2026).
  // Each normal over the days measured, the missing ones said (01/01/2027).
  station: 4,
  // Its copy keeps the bus feeds' times (`temps_reel`, data.ts `feedTimes`), now with their day.
  // Its bus alerts with two quoted stop names joined by a bare comma spaced, as on /bus.
  // Its news of the roads: « mobilisation » for a strike or a blockade only (« mobilisation financière » left out).
  // Its news of the roads: not « un accident vasculaire » nor a day « sans accident »; « grévistes » a mobilisation.
  // Its news of the roads: not « le trafic de drogue », nor the dam of Takamaka.
  // Its news of the roads by commune: a headline « Saint-Denis : … » to the communes it names (communesEnTete).
  // The Région's daily bulletin beside its communiqués, grouped and folded (inforoute.ts ordre).
  // Its first group: the last 24 hours' communiqués, then what ends first, a « Fin accident » last (07/12/2026).
  // Its news of the roads: what a court judged and who is at work (« 80 pompiers mobilisés ») no « mobilisation » (17/12/2026).
  // A forest road's reopening of a year gone said as the ONF's, with its map's day (providers/sentiers.ts dite, 30/12/2026).
  // Two bus alerts of one title and different texts both given, as on /bus (02/01/2027).
  trafic: 16,
  // A station's commune, from its outline, no longer the nearest place's (24/11/2026).
  // A station's last report with its day, « 31/12 23:55 », not « 23:55 » (28/12/2026).
  velos: 9,
  // « Puis-je monter au volcan ? »: the Enclos' closed trails too, each with the ONF's reason (20/11/2026).
  // Its past alerts: the release of 13/02/2026 linked on the prefecture's site, without another assistant's tag.
  // The earthquakes' copy said « la dernière lecture de rundata.re », never « notre lecture » (23/11/2026).
  // Its texts name rundata.re instead of « nous » (« lus par rundata.re », « jusqu'à la lecture du … », the Enclos'
  // access, the past alerts' heads), and a no-break space before « : » (23/11/2026).
  // Each line of « Puis-je monter au volcan ? » with a link names its source: the prefecture's release, the ONF's map (24/11/2026).
  // The OVPF's daily preliminary bulletin and its camera's last picture, with its agreement (09/12/2026).
  // Each earthquake with its magnitude's type, the catalogue's (`type_magnitude`), and the strongest with its own (17/12/2026).
  // No strongest magnitude after a count of 0, of the bulletin or of the catalogue (17/12/2026).
  // The IPGP's site no longer said silent once its bulletin or its camera is read there again (18/12/2026).
  // The camera's picture announced only while one is read or kept in KV, the route serving it (20/12/2026).
  // The prefecture's release dated with its year, « communiqué du 26/10/2026 » (28/12/2026).
  // The ONF's map read another day said with its day, « carte lue le 30/12 à 14:45 » (30/12/2026).
  volcan: 26,
};

/**
 * The oldest revision of a family whose copy its code can still read (cache.ts, `unreadable`). A copy of another
 * revision is served until its build is done (`outdated`), and while that build fails or is too slow for the view: the
 * code that reads it must then accept the shape an older build gave it. A copy stamped below its family's floor has a
 * shape the code no longer reads: it is never served, and the page is built as if it had none. Set the floor in the PR
 * that makes the code unable to read the copies of before, rather than CACHE_FORMAT, which builds every family again.
 */
export const RENDU_LISIBLE: Readonly<Record<string, number>> = {
  // Each trail with all its communes (`communes`, #786): read by the communes' tiles and feeds, whose copies of
  // revision 14 broke five commune pages and feeds after that deploy (05/11/2026).
  randonnees: 15,
};

/** `web:lieu:le-port` → `lieu`. */
export const familyOf = (key: string) => key.slice("web:".length).split(":")[0];

/**
 * The revision of what a source's entry holds, as RENDU_REVISION for the pages' copies: an entry of `key` kept
 * across a deploy only while its number stays the same (cache.ts, `outdated`), so that a page built again after the
 * deploy is not built from what the old code read. Listed by key (`actualites:fil`) or by the first part of the keys
 * (`agenda` for every `agenda:<id>`).
 *
 * Raise a source's number, or list it at 1, in the PR that changes what its read keeps: a field, a link, a medium, a
 * filter. Raise the families of pages built from it too (RENDU_REVISION). A source not listed keeps its entry across
 * every deploy, as before this table. An entry out of date is still served when the source does not answer: the old
 * copy, dated, is worth more than nothing.
 */
export const SOURCE_REVISION: Readonly<Record<string, number>> = {
  // With the time the prefecture's list was last asked (prefectureLue), which it is every 15 minutes only.
  // With the time the prefecture's list shown was read (prefectureReussie), kept while its site does not answer.
  // The island's news only: France's and the world's left out (`local`).
  // Témoignages read again, with its newsroom's written agreement of 06/11/2026.
  // A rubric in capitals at the head of a first sentence left out (sansRubrique).
  // Its subjects narrowed (sujetsOf): « vigilance » with its colour, « annulé » or « reporté » alone no culture, « AVC » health.
  // « Enquête publique » and « tribunal administratif » no crimes (sujetsOf).
  // « Mobilisation » no « Rassemblement national », no football's « barrages », and alone in the headline only (sujetsOf).
  // Freedom's home page at its own address, https://freedom.fr/ (accueils-medias.ts), no longer through a redirection.
  // An article that opens on a quote told local from the sentence after it (chapeau, 25/11/2026).
  // « Rassemblement » no gathering of all ages, party or game (« intergénérationnel », « festif », « sportif »), 26/11/2026.
  // What a court judged and who is at work (« 80 pompiers mobilisés ») no « mobilisation » (sujetsOf, 17/12/2026).
  // Subjects by whole words: « panneaux » no power cut, « les fêtes » of the year no culture, EDF's « Météo de l'électricité » no weather (23/12/2026).
  // « La mobilisation des sapeurs-pompiers » at work no « mobilisation » (sujetsOf, 27/12/2026).
  // « Mobilisation face à » a trouble (cyberattacks, an epidemic) no « mobilisation » (sujetsOf, 31/12/2026).
  // « Mobilisation contre », « pour » or « face à » the lack of teachers, water cuts, a quarry kept (sujetsOf, 31/12/2026).
  // « Garantie émeute », « mise sur le rassemblement » no « mobilisation » (sujetsOf, 31/12/2026).
  // People stuck in a lift or a ravine no « mobilisation », a lift « en panne » no water nor power (sujetsOf, 02/01/2027).
  "actualites:fil": 20,
  // Every agenda's first sentence whole or none, never cut with « … » (lead()): the agendas without a key of their own
  // (CIREST, the halls' agenda:<hall> included), and the seven below raised with it.
  // An event's start time alone (« à partir de 8h », datesIn), the whole text's hour for a cut excerpt (parseRss) and
  // OpenAgenda's links in /fr/ (oaLien): every agenda, the keys below raised with it (25/11/2026).
  // A feed's hour said after a later mention of its day (parseRss, Le Tampon's « Journée de l'environnement »,
  // 25/11/2026): every agenda read from a feed, the keys below raised with it.
  agenda: 3,
  // Read again with its written agreement of 28/10/2026, without the price and the sentence an older entry kept.
  "agenda:bras_panon": 4,
  // Read again with its written agreement of 06/11/2026, from its list: an older entry, read from its feed, is not served.
  "agenda:etang_sale": 4,
  // Read again with its written agreement of 16/11/2026, as its own source: an older entry was read as the mairies'.
  // The day of a post whose excerpt is cut before it, read in its whole text (content:encoded, 21/11/2026).
  "agenda:saint_andre": 5,
  // The WordPress agendas, with their venue's position when the site gives one (« Y aller » of /evenements).
  // The volley league's weekend with its matches (`matchs`), for the sport tool to say another date.
  // The events not yet over (tribeUrl, `ends_after`): one begun before today kept, as the league's weekend of 04-07/11.
  // `ends_after` the day before (the API ignores the time): one ending later today kept too.
  "agenda:lrvb": 7,
  "agenda:saint_paul": 6,
  "agenda:le_port": 6,
  // Trois-Bassins named as its legal notice asks, « Commune de Trois-Bassins – trois-bassins.re » (26/12/2026).
  "agenda:trois_bassins": 7,
  "agenda:sainte_marie": 6,
  // A show without a venue in its field placed where its text says (lieuDit, « Bouches Cousues »); the events not yet
  // over, as the WordPress agendas above, a show of tonight included (« Bouches Cousues » of 05/11 20:00).
  "agenda:sechoir": 7,
  // Two sessions of a show at two venues kept as two events (KiLLT).
  "agenda:luc_donat": 4,
  // Read again as the commune's public information (20/11/2026), each event with its own page's link: an older entry
  // linked its home page.
  "agenda:le_tampon": 3,
  // An event without a place no longer takes the start of its text for one (20/11/2026).
  // Its events' ids without the « /index.php » their links have on some readings only (16/12/2026).
  "agenda:petite_ile": 4,
  // Saint-Pierre's news: an announcement whose day is said lower in its text, a commemoration said by its verb, the
  // place its sentence gives, an end before its start left (20/12/2026).
  // Illuminations announced with their days, an event as below (22/12/2026).
  "agenda:saint_pierre": 5,
  // The mairies' news: illuminations announced with their days are an event (« Illuminations de Noël à Cilaos du 21 au
  // 31 décembre 2026 », 22/12/2026), above « agenda »'s 3.
  "agenda:saint_philippe": 4,
  "agenda:cilaos": 4,
  "agenda:saint_joseph": 4,
  "agenda:saint_denis": 4,
  "agenda:saint_louis_actus": 4,
  "agenda:saint_leu": 4,
  "agenda:plaine_des_palmistes_agenda": 4,
  "agenda:plaine_des_palmistes_actus": 4,
  "agenda:sainte_marie_actus": 4,
  "agenda:salazie_actus": 4,
  // Without the « 0.00 » the OVPF's bulletin writes as the strongest of a count of 0 (17/12/2026).
  "volcan:ovpf:bulletin": 1,
  // With the time Atmo Réunion diffused the index (date_dif, `diffuse_le`), which an older entry lacks.
  atmo: 1,
  // A notice that awaits the return to normal keeps « ne pas boire » (#723), and a sector followed by the advice without
  // a blank line is kept (« TRAITEMENT ST FRANCOIS »). A commune written without its article (« commune de
  // Trois-Bassins »), and a list of streets ended by « Communiqué … » or by « Des perturbations » run on its last line.
  // A La Créole notice with its day and two hours, and its list of streets ended by « La régie La Créole remercie… ».
  // Four feeds more, the communes' sites (Saint-Philippe, Cilaos, Les Trois-Bassins, Petite-Île; 20/11/2026).
  // A list of streets ended by « Et (toutes) les voies adjacentes », kept last, or by « Il est recommandé… » (CIREST,
  // 20/11/2026).
  // La Créole's titles in the case of a sentence, and the place a notice names in its sentence (`lieu`, 24/11/2026).
  // Sudéau's notices posted by the town of Le Tampon, one feed more (24/11/2026).
  // Saint-Joseph's feed and Les Avirons's sitemap, two sites more (24/11/2026).
  // Saint-Joseph's notices from the hourly read of its news, with the hour of that read (`lu_le`, 27/11/2026).
  // The day of a CISE Réunion cut read in its start sentence, not the notice's own date above it (22/12/2026).
  // Trois-Bassins named as its legal notice asks, « Commune de Trois-Bassins – trois-bassins.re » (26/12/2026).
  // A notice relayed by a commune said « X, sur le site de la ville de Y », « par » once after « publié le … par » (26/12/2026).
  // A day written without its year (« samedi 2 janvier ») read in the year nearest the notice, not its own date (28/12/2026).
  // CISE Réunion's advice for the return of the water told from « ne pas boire » now, a night's hours « de 21h à 6h » and the
  // list after « de la manière suivante : » read (02/01/2027).
  // The notice's advice for the return of the water kept apart (`precaution`, 02/01/2027).
  // « Ne pas boire » judged without the sentences about the return of the water only, in every feed (02/01/2027).
  "avis-eau:flux": 16,
  // The date and the cause of a notice parted by « · » (avis(), Sentier Bayonne).
  // The length of each section in metres (`longueur_m`), which tells the sections apart (01/01/2027).
  "onf:sentiers": 2,
  // The index of that map for the trails' pages (tools/sentiers.ts `repere`): it keeps `horsCarte`'s sentence, so a
  // change of that sentence raises it.
  // The trails closed and those without a state (`fermes`, `sans_etat`), for the trails around a trail's page.
  // The forest roads closed to traffic (`routes_fermees`), for the ends of a trail (01/01/2027).
  // The closed sections of other trails drawn on each (`recouverts`), and what has no state of a trail open elsewhere (`restes`, 01/01/2027).
  "onf:sentiers:repere": 4,
  // The trace of one trail (onf:trace:<slug>), its notice parted by « · » too (parseTrace, Sentier Bayonne).
  onf: 1,
  // CAMS's UV index: a day without its hours of 10 h to 14 h kept without an index, never « UV 0 » (10/11/2026).
  "uv:ile": 1,
  // The UV index measured at Moufia, with its ozone (providers/uv-mesure.ts, 24/11/2026).
  "uv-mesure": 1,
  // Each bathing site's results with its classification read in its own tag (« Excellent »): the entries read before,
  // with an empty one, read again (24/11/2026).
  baignade: 1,
  // The tap water's analyses of a commune (Hub'Eau) and the island's water restrictions (VigiEau): declared so that a
  // change of how they are read reads them again at the deploy (test/eau-revisions.test.ts).
  // The ARS's conclusion asked with the results off the limits, none written in its place (02/01/2027).
  eau: 2,
  vigieau: 1,
  // The annuaire's offices (annuaire:<insee>:<search>, annuaire:justice) at the point of OpenStreetMap or the Base adresse
  // nationale when the annuaire's is far from the address, with `position_annuaire` (24/11/2026).
  annuaire: 1,
};

/** The revision of the source whose entry is kept under `key`: its own, else its first part's; for a bundle's entry, its entry's. */
export const sourceRevision = (key: string): number | undefined => {
  // An entry of a bundle (cache.ts `bundle`) is kept under « bundle|entry »: the entry's own key says its revision
  // (« agendas|agenda:trois_bassins » is agenda:trois_bassins'), which « agendas|agenda » never matched (05/11/2026).
  const own = key.slice(key.lastIndexOf("|") + 1);
  return SOURCE_REVISION[own] ?? SOURCE_REVISION[own.split(":")[0]];
};
