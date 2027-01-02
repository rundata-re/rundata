# Budget

Ce que coûte chaque lecture de rundata.re : ce qui la lance, sa cadence et son décalage, ce que prend une exécution à froid, et les totaux face aux limites de la plateforme et du code (src/budget.ts).

<!-- Généré à partir de src/registre.ts par `npx tsx scripts/build-budget.ts` : modifier les déclarations là-bas. -->

Les chiffres « mesuré » sont le plus haut relevé du 23/10/2026 23:07 au 25/10/2026 23:07, heure de La Réunion, dans les journaux du Worker : sous-requêtes d'une vue ou d'un appel, refusées comprises, et CPU arrondi au-dessus. « code » : lu dans le code (une borne, un compte). « estimé » : d'après la mesure d'une lecture voisine. Une écriture KV compte aussi les listes de clés.

## Limites

- 10 000 sous-requêtes par invocation, et 1 000 appels à KV, D1 et aux autres services liés, ensemble.
- 5 lectures en vol à la fois par invocation (src/http.ts), sur les 6 connexions que la plateforme ouvre ensemble.
- Tâche planifiée : toutes les 5 minutes, 720 sous-requêtes, 30 000 ms de CPU. Cette limite est la nôtre, bien sous celle de la plateforme : 550 depuis le 05/11/2026, 600 depuis le 20/11/2026, quand la copie de /sport est devenue partagée (42 à froid), 620 depuis le 22/11/2026, avec celle de /bus (20 à froid), 680 depuis le 03/12/2026, avec celle de /evenements (40 à froid), 720 depuis le 04/12/2026, avec celle de /enfants (40 à froid). Sans cela, après toutes les copies refaites à froid, il ne restait que 78 sous-requêtes aux agendas planifiés après /sport, 90 après /bus, 59 après /evenements, 70 après /enfants, pour plus de 100 gardées par le test (test/partagees.test.ts).
- Mémoire : 128 Mo par isolat, pour toutes les invocations qu'il sert ensemble.
- Une visite ou une question : 200 sous-requêtes. Une construction de copie : 100.

## Totaux

| contrôle | valeur | limite |
|---|---:|---:|
| pire passage planifié, sous-requêtes | 580 | 720 |
| pire passage planifié, queues comprises, sous-requêtes (limite de la plateforme moins 15 %) | 3 572 | 8 500 |
| queue « envoi des alertes », sous-requêtes | 2 032 | 2 300 |
| queue « carte du CMRS », sous-requêtes | 23 | 100 |
| queue « trace du CMRS », sous-requêtes | 10 | 100 |
| queue « liste de GDACS », sous-requêtes | 9 | 100 |
| queue « sites sans réponse », sous-requêtes | 22 | 100 |
| queue « copies de minuit », sous-requêtes | 400 | 400 |
| queue « dates des pages », sous-requêtes | 400 | 400 |
| queue « bornes de recharge », sous-requêtes | 2 | 100 |
| queue « mesures de l'air », sous-requêtes | 6 | 100 |
| queue « sites mobiles hors service », sous-requêtes | 3 | 100 |
| queue « formations CPF », sous-requêtes | 4 | 100 |
| queue « indice UV de Météo-France », sous-requêtes | 3 | 100 |
| queue « capteurs amateurs », sous-requêtes | 14 | 100 |
| queue « historique radar », sous-requêtes | 9 | 100 |
| queue « offres d'emploi », sous-requêtes | 4 | 100 |
| queue « marchés publics », sous-requêtes | 6 | 100 |
| queue « bouées Candhis », sous-requêtes | 6 | 100 |
| queue « série Candhis », sous-requêtes | 3 | 100 |
| queue « indice UV mesuré », sous-requêtes | 5 | 100 |
| queue « calendrier FFCK », sous-requêtes | 3 | 100 |
| queue « connecteurs », sous-requêtes | 22 | 100 |
| queue « veille », sous-requêtes | 2 | 100 |
| queue « espace club », sous-requêtes | 4 | 100 |
| pire passage planifié, appels KV et D1 | 224 | 1 000 |
| pire passage planifié, CPU (ms) | 12 513 | 30 000 |
| pire passage planifié, mémoire déclarée (Mo) | 124 | 128 |
| passage le plus chargé (cadences les plus courtes), sous-requêtes | 229 | 720 |
| vue la plus chère, sous-requêtes | 100 | 200 |
| question la plus chère, sous-requêtes | 82 | 200 |
| construction de copie la plus chère, sous-requêtes | 48 | 100 |
| tâche planifiée à part meteor:stations, sous-requêtes | 40 | 100 |
| tâche planifiée à part meteor:heures, sous-requêtes | 2 | 100 |
| tâche planifiée à part meteor:jours, sous-requêtes | 2 | 100 |

- Pire passage planifié : toutes les entrées planifiées dues ensemble, à froid (après un déploiement), sauf les queues, contre 720.
- Queues : 23 lectures lancées après celles de la tâche, chacune dans son propre budget, de 100 sous-requêtes sauf mention dans le tableau ci-dessus (src/worker.ts), dans la même invocation. Elles ne prennent rien aux 720. Le pire passage, queues comprises (3 572), reste sous la limite de la plateforme, 10 000 sous-requêtes par invocation, moins 15 % de marge ; les appels KV et D1, le CPU et la mémoire se comptent aussi queues comprises.
- Mémoire : déclarée par les lectures d'un fichier de plusieurs Mo (irve:etat, 30 Mo au pic, antennes:hors-service, 15 Mo au pic, cpf:formations, 10 Mo au pic, uv:meteofrance, 12 Mo au pic, radar:6h, 7 Mo au pic, radar:7j, 10 Mo au pic, emploi:offres, 5 Mo au pic, marches-publics:textes, 25 Mo au pic, clubs:annuaire, 10 Mo au pic), face aux 128 Mo d'un isolat ; les autres ne la déclarent pas.
- Passage le plus chargé selon les décalages, cadences habituelles : 02:10 UTC, 163 sous-requêtes (arome:veille, partagees:liste, vigilance, actualites:fil, web:bus, web:crues, web:actualites, web:coupures, web:mer, web:calendrier, alertes:etat, vigilance:carte, agendas:planifies, sans-reponse:echecs, copies:echecs, meteofrance:jeton, meteofrance:stations).
- Le même, cadences les plus courtes (volcan en alerte, satellites en retard, carburants en fin de mois) : 00:30 UTC, 229 sous-requêtes (arome:veille, partagees:liste, vigilance, actualites:fil, web:bus, web:crues, mer:passages, web:volcan, web:enfants, web:chiffres:evenements, alertes:etat, vigilance:carte, agendas:planifies, sans-reponse:echecs, copies:echecs, meteofrance:jeton, meteofrance:stations).
- Sans les décalages des copies partagées (toutes dues à 00:00 UTC), cadences les plus courtes : 532 sous-requêtes à 06:00 UTC.
- Vue la plus chère : /communes/*, 100. Question la plus chère : resume_du_jour, 82. Construction la plus chère : web:chiffres:evenements, 48.

| | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|
| pire passage planifié | 3 572 | 83 | 84 | 57 | 4 006 | 2 294 | 12 513 |
| tâche planifiée, par jour | 100 809 | 8 452 | 6 244 | 3 321 | 348 457 | 61 861 | 396 765 |
| tâche planifiée, par jour, cadences les plus courtes | 121 765 | 10 276 | 8 980 | 3 801 | 353 497 | 61 861 | 545 045 |
| tâche planifiée, par mois (30 jours) | 3 024 267 | 253 560 | 187 320 | 99 643 | 10 453 701 | 1 855 821 | 11 902 947 |
| tâches planifiées à part, par jour | 5 810 | 169 | 169 |  |  |  | 2 933 |
| tâches planifiées à part, par mois (30 jours) | 174 300 | 5 070 | 5 070 |  |  |  | 87 990 |
| tâches GitHub, par jour | 0 |  | 5 | 2 |  | 28 700 |  |
| tâches GitHub, par mois (30 jours) | 0 |  | 150 | 60 |  | 861 000 |  |

Les visites et les questions sont comptées par vue : leur total dépend du trafic.

CPU mesuré dans les journaux du Worker du 22/12/2026 07:55 au 23/12/2026 07:55, heure de La Réunion : 154 678 ms pour les tâches planifiées (432 invocations, 892 ms au 95e centile pour celle des 5 minutes). Les totaux par jour ci-dessus additionnent le pire passage de chaque entrée, à froid : ils majorent cette mesure.

Écritures KV par mois (30 jours) : 192 540 pour les tâches ci-dessus, et 475 200 au plus pour les copies de pages de l'île (web/data.ts ISLAND_PAGES : 55 clés, une écriture par clé toutes les 5 minutes au plus, quel que soit le trafic). Soit 667 740 au pire, face aux 1 000 000 incluses par mois. Les visites qui écrivent une copie d'une source de l'île (ISLAND_READS) s'y ajoutent selon le trafic.

## Tâche planifiée

| entrée | ce que c'est | cadence | décalage (UTC) | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) | d'où |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| arome:veille | AROME : le dernier run publié, et les grilles qu'il reste à lire | 5 min | 00:00 | 3 | 1 |  |  |  |  | 15 | mesuré |
| arome:grilles | AROME : les grilles d'un nouveau run, 40 au plus par passage, 3 de relief | 180 min | 00:20 | 43 |  | 2 |  |  |  | 60 | code |
| partagees:liste | copies partagées : la liste des clés KV, une pour les copies et celles d'après | 5 min | 00:00 | 1 |  | 1 |  |  |  |  | code |
| vigilance | copie partagée (KV) | 5 min | 00:00 | 5 |  | 1 |  |  |  | 70 | estimé |
| actualites:fil | copie partagée (KV) | 5 min | 00:00 | 12 |  | 1 |  |  |  | 140 | mesuré |
| web:bus | copie partagée (KV) | 5 min | 00:00 | 21 |  | 1 | 2 | 840 |  | 150 | mesuré |
| web:crues | copie partagée (KV) | 15 min (5 au plus court) | 00:10 | 31 | 3 | 4 |  |  |  | 50 | estimé |
| web:actualites | copie partagée (KV) | 30 min | 00:10 | 11 |  | 1 |  |  |  | 190 | mesuré |
| web:trafic | copie partagée (KV) | 30 min | 00:05 | 31 |  | 1 | 2 | 840 |  | 160 | mesuré |
| web:electricite | copie partagée (KV) | 30 min | 00:20 | 10 | 1 | 2 |  |  |  | 80 | mesuré |
| web:coupures | copie partagée (KV) | 15 min | 00:10 | 30 | 1 | 2 |  |  |  | 60 | estimé |
| web:air | copie partagée (KV) | 60 min (15 au plus court) | 00:40 | 9 | 2 | 1 |  |  |  | 40 | mesuré |
| mer:satellites | copie partagée (KV) | 180 min (10 au plus court) | 00:55 | 8 |  | 1 |  |  |  | 400 | estimé |
| mer:passages | copie partagée (KV) | 60 min (10 au plus court) | 00:00 | 4 |  | 1 |  |  |  | 400 | mesuré |
| web:mer | copie partagée (KV) | 180 min | 02:10 | 18 |  | 1 |  |  |  | 110 | mesuré |
| web:sport | copie partagée (KV) | 30 min | 00:05 | 43 | 1 | 1 |  |  |  | 160 | mesuré |
| web:calendrier | copie partagée (KV) | 360 min | 02:10 | 9 |  | 1 |  |  |  | 40 | estimé |
| metar | copie partagée (KV) | 10 min | 00:05 | 2 |  | 1 |  |  |  | 5 | estimé |
| seismes | copie partagée (KV) | 10 min | 00:05 | 3 |  | 1 |  |  |  | 10 | estimé |
| tco:communiques | copie partagée (KV) | 60 min | 00:25 | 2 |  | 1 |  |  |  | 15 | estimé |
| onf:sentiers | copie partagée (KV) | 60 min | 00:45 | 5 |  | 1 |  |  |  | 40 | estimé |
| web:volcan | copie partagée (KV) | 30 min (5 au plus court) | 00:15 | 40 | 3 | 5 | 2 | 21 |  | 110 | mesuré |
| web:courant | copie partagée (KV) | 120 min (30 au plus court) | 00:20 | 8 |  | 1 |  |  |  | 30 | mesuré |
| web:chiffres | copie partagée (KV) | 60 min | 00:50 | 27 |  | 1 | 2 | 21 |  | 60 | estimé |
| web:agenda | copie partagée (KV) | 30 min | 00:15 | 41 |  | 1 |  |  |  | 200 | mesuré |
| web:enfants | copie partagée (KV) | 30 min | 00:00 | 41 |  | 1 |  |  |  | 200 | mesuré |
| web:chiffres:evenements | copie partagée (KV) | 360 min (60 au plus court) | 00:30 | 49 |  | 1 |  |  |  | 200 | estimé |
| ens:ile | copie partagée, avec ce que les autres ont laissé | 180 min | 01:40 | 5 |  | 1 |  |  |  | 40 | mesuré |
| alertes:etat | alertes à suivre (vigilance orange ou rouge, alerte cyclonique, niveau du volcan) : leur état (KV), une ligne de journal à chaque changement, envoyée par l'entrée suivante une fois les alertes ouvertes | 5 min | 00:00 | 2 | 1 | 1 |  |  |  | 1 | code |
| alertes:envoi | alertes sur le téléphone, une fois ouvertes : la pause (KV) et le message en cours (D1) lus à chaque passage (queue « envoi des alertes ») | 5 min | 00:00 | 2 | 1 |  | 1 | 1 |  | 1 | code |
| alertes:envoi:lot | alertes sur le téléphone, une fois ouvertes : un lot de 2000 abonnements (D1), un envoi chacun, les abonnements disparus effacés (queue « envoi des alertes ») | 864 min | 00:00 | 2 030 |  |  | 30 | 2 001 | 2 010 | 5 000 | code |
| vigilance:carte | carte officielle de la vigilance : son état (KV), lu à chaque copie de la vigilance | 5 min | 00:00 | 1 | 1 |  |  |  |  |  | code |
| vigilance:carte:bulletin | carte officielle de la vigilance : un nouveau bulletin gardé (le PDF et l'état, KV), puis son image par le navigateur de Cloudflare (l'image et l'état), 24 images par jour au plus | 60 min | 00:00 | 5 |  | 4 |  |  |  | 40 | code |
| cmrs:liste | carte de prévision de trajectoire du CMRS : la liste de ses bulletins (Météo-France), pendant un système actif ou suivi par le CMRS ; la liste de GDACS relue au passage quand sa copie a plus de 30 min, plus de 8 min tant qu'un système est actif ou suivi (queue « carte du CMRS ») | 30 min | 00:15 | 11 | 4 | 3 |  |  |  | 10 | code |
| cmrs:image | carte de prévision de trajectoire du CMRS : l'image (Météo-France), gardée dans KV sous son empreinte, pendant un système actif ou suivi par le CMRS (queue « carte du CMRS ») | 30 min | 00:20 | 12 | 4 | 4 |  |  |  | 10 | code |
| cmrs:trace | bulletin du CMRS (WTIO31, copie de la NOAA) : position et stade gardés dans KV, et l'heure de la lecture tant qu'un système est suivi, toutes les 5 min tant qu'un système est actif ou suivi ; la liste de GDACS relue au passage quand sa copie a plus de 30 min, plus de 8 min tant qu'un système est actif ou suivi (queue « trace du CMRS ») | 15 min (5 au plus court) | 00:25 | 10 | 2 | 2 |  |  |  | 10 | code |
| cmrs:gdacs | liste des systèmes tropicaux de GDACS, hors des minutes du bulletin du CMRS : relue toutes les 10 min tant qu'un système est actif dans sa copie ou suivi par le CMRS ; sinon la copie seule, sans requête à GDACS (queue « liste de GDACS ») | 5 min | 00:00 | 9 | 2 | 1 |  |  |  | 10 | code |
| agendas:planifies | agendas lus par la tâche planifiée : leur copie commune (KV), lue à chaque passage, écrite après une lecture | 5 min | 00:00 | 1 | 1 |  |  |  |  |  | code |
| agendas:planifies:ecriture | agendas lus par la tâche planifiée : l'écriture de leur copie commune | 60 min | 00:00 | 1 |  | 1 |  |  |  |  | code |
| agenda:sainte_marie | agenda lu par la tâche planifiée : Ville de Sainte-Marie | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:salazie | agenda lu par la tâche planifiée : Ville de Salazie | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:saint_louis | agenda lu par la tâche planifiée : Ville de Saint-Louis | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:sechoir | agenda lu par la tâche planifiée : Le Séchoir | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:etang_sale | agenda lu par la tâche planifiée : Ville de L'Étang-Salé | 180 min | 00:00 | 4 |  |  |  |  |  | 30 | mesuré |
| agenda:cirest | agenda lu par la tâche planifiée : Médiathèques de Bras-Panon et de La Plaine-des-Palmistes | 360 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:cirest_evenements | agenda lu par la tâche planifiée : Événements à venir de l'Est (CIREST) | 360 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:tco | agenda lu par la tâche planifiée : Agenda des manifestations de l'Ouest (TCO) | 360 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:departement | agenda lu par la tâche planifiée : Département de La Réunion | 720 min | 06:00 | 7 |  |  |  |  |  | 30 | mesuré |
| agenda:azenda | agenda lu par la tâche planifiée : Azenda.re | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:lrvb | agenda lu par la tâche planifiée : Ligue réunionnaise de volley-ball | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:saint_philippe | agenda lu par la tâche planifiée : Mairie de Saint-Philippe | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:cilaos | agenda lu par la tâche planifiée : Ville de Cilaos | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:saint_joseph | agenda lu par la tâche planifiée : Ville de Saint-Joseph | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:saint_denis | agenda lu par la tâche planifiée : Ville de Saint-Denis | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:saint_pierre | agenda lu par la tâche planifiée : Mairie de Saint-Pierre | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:saint_louis_actus | agenda lu par la tâche planifiée : Ville de Saint-Louis | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:saint_leu | agenda lu par la tâche planifiée : Ville de Saint-Leu | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:plaine_des_palmistes_agenda | agenda lu par la tâche planifiée : Ville de La Plaine-des-Palmistes | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:plaine_des_palmistes_actus | agenda lu par la tâche planifiée : Ville de La Plaine-des-Palmistes | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:sainte_marie_actus | agenda lu par la tâche planifiée : Ville de Sainte-Marie | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:salazie_actus | agenda lu par la tâche planifiée : Ville de Salazie | 60 min | 00:00 | 1 |  |  |  |  |  | 30 | mesuré |
| agenda:luc_donat | agenda lu par la tâche planifiée : Théâtre Luc Donat | 60 min | 00:00 | 2 |  |  |  |  |  | 30 | mesuré |
| sans-reponse:echecs | sites sans réponse : l'état des sites relu quand une lecture échoue (D1), au plus toutes les 10 minutes par isolat, après la réponse aussi pour une vue ou une question ; une écriture de plus pour un site qui entre dans la liste | 10 min | 00:00 | 1 |  |  | 1 | 20 |  | 2 | estimé |
| copies:echecs | copies partagées : l'échec d'une copie en retard, lu avec elle et écrit après un essai manqué (KV), au plus une fois toutes les 5 minutes par copie pour tous les centres de données, seulement quand sa source ne répond pas | 5 min | 00:00 | 2 | 1 | 1 |  |  |  |  | code |
| sans-reponse:reverification | sites sans réponse : la revérification quotidienne, une lecture par site (D1 et sites), à 06:00 heure de La Réunion (queue « sites sans réponse ») | 1440 min | 02:00 | 22 |  |  | 2 | 20 | 21 | 30 | estimé |
| minuit:communes | copies de minuit : web:lieu et web:commune de 4 communes par passage, de 00:00 à 00:40 heure de La Réunion, celles d'avant minuit seulement (queue « copies de minuit ») | 240 min | 00:00 | 400 | 16 | 8 |  |  |  | 1 200 | mesuré |
| pages:dates | dates des pages : 4 pages du sitemap relues par passage, chacune une fois par jour, pour la date de leur dernier changement (queue « dates des pages ») | 15 min | 00:10 | 400 | 17 | 1 |  |  |  | 400 | estimé |
| irve:etat | bornes de recharge : la part de La Réunion du fichier national (environ 9 Mo), écrite dans KV après les autres lectures (queue « bornes de recharge ») | 15 min | 00:05 | 2 |  | 1 |  |  |  | 300 | estimé |
| air:mesures | qualité de l'air : les mesures horaires des stations d'Atmo Réunion, leurs lignes du fichier national du LCSQA (jusqu'à 12,5 Mo, lu ligne à ligne), écrites dans KV quand la dernière heure change (queue « mesures de l'air ») | 60 min | 00:45 | 6 | 1 | 1 |  |  |  | 260 | mesuré |
| antennes:hors-service | sites mobiles hors service : les lignes de La Réunion du fichier quotidien de l'Arcep (0,5 à 2,2 Mo), écrites dans KV une fois par jour (queue « sites mobiles hors service ») | 1440 min | 10:30 | 3 | 1 | 1 |  |  |  | 40 | estimé |
| cpf:formations | formations CPF : les lignes de La Réunion du catalogue de Mon Compte Formation (Caisse des Dépôts, environ 780 Ko), écrites dans KV une fois par jour (queue « formations CPF ») | 1440 min | 12:15 | 4 | 1 | 1 |  |  |  | 60 | estimé |
| uv:meteofrance | indice UV de Météo-France : le fichier GRIB2 du calcul de 0 h UTC (3,2 Mo), l'indice de demain sur l'île écrit dans KV une fois par jour (queue « indice UV de Météo-France ») | 1440 min | 08:20 | 3 | 1 | 1 |  |  |  | 120 | mesuré |
| capteurs:air | capteurs amateurs de particules (Sensor.Community) : les 5 dernières minutes sur l'île, une requête, gardées 2 heures dans KV (queue « capteurs amateurs ») | 15 min | 00:10 | 3 | 1 | 1 |  |  |  | 10 | code |
| capteurs:social | capteurs amateurs de particules (sensors.social) : la dernière heure sur l'île, sa liste puis une requête par capteur de l'île (les 10 qui ont émis en dernier au plus), dans la copie de capteurs:air (queue « capteurs amateurs ») | 60 min | 00:10 | 11 |  |  |  |  |  | 10 | code |
| radar:6h | pluie radar des 6 dernières heures pour le rejeu de /meteo : la dernière image de Météo-France ajoutée dans KV quand elle est nouvelle, ou un trou daté, et chaque quart d'heure une image gardée 24 heures (queue « historique radar ») | 5 min | 00:00 | 9 | 2 | 2 |  |  |  | 120 | estimé |
| radar:7j | semaine du radar pour le rejeu 7 jours de /meteo : chaque heure finie ajoutée par le passage du radar, la pluie la plus forte de l'heure, et chaque image de 5 min dans la clé de son jour (queue « historique radar ») | 60 min | 00:05 | 0 | 3 | 3 |  |  |  | 40 | estimé |
| meteofrance:jeton | jeton Météo-France commun à tous les isolats : lu dans KV au premier besoin d'un isolat, à son échéance, après un refus (401) ou par le passage planifié quand son isolat n'en tient pas un bon pour 15 minutes de plus, au plus une fois par invocation | 1 min | 00:00 | 1 | 1 |  |  |  |  |  | estimé |
| meteofrance:jeton:nouveau | jeton Météo-France commun à tous les isolats : un nouveau jeton demandé au portail et écrit dans KV par le passage planifié, 15 minutes avant l'échéance du précédent, soit environ toutes les 40 minutes | 40 min | 00:00 | 2 |  | 1 |  |  |  |  | estimé |
| emploi:offres | emploi public : la page d'une offre de Choisir le service public à chaque événement, la plus récente pas encore lue, sinon chaque offre ouverte à son tour, écrites dans KV quand elles changent (queue « offres d'emploi ») | 5 min | 00:00 | 3 | 1 | 1 |  |  |  | 15 | estimé |
| emploi:flux | emploi public : le flux des 20 dernières offres de Choisir le service public pour La Réunion (queue « offres d'emploi ») | 60 min | 00:25 | 1 |  |  |  |  |  | 5 | estimé |
| emploi:total | emploi public : le compte de la recherche de Choisir le service public pour La Réunion, lu en flux à la place de la page d'offre du même événement (queue « offres d'emploi ») | 60 min | 00:25 | 0 |  |  |  |  |  | 20 | mesuré |
| marches-publics:liste | marchés publics : la liste des avis de marché ouverts publiés au BOAMP pour La Réunion, écrite dans KV quand elle change (queue « marchés publics ») | 60 min | 00:35 | 3 | 1 | 1 |  |  |  | 10 | estimé |
| marches-publics:textes | marchés publics : le texte des nouveaux avis, pour savoir s'ils sont de l'île et leur commune, écrit dans KV (queue « marchés publics ») | 60 min | 00:40 | 3 | 1 | 1 |  |  |  | 550 | estimé |
| candhis:etat | bouées Candhis du Cerema : la dernière mesure de chaque bouée de La Réunion, une requête par type de bouée, gardée dans KV (queue « bouées Candhis ») | 30 min | 00:10 | 6 | 1 | 1 |  |  |  | 10 | code |
| candhis:serie | bouées Candhis du Cerema : la série de 30 jours de chaque bouée, pour les courbes de /mer, la dernière mesure ajoutée, getCampTR pour combler un trou une fois par jour au plus, gardée dans KV (queue « série Candhis ») | 30 min | 00:15 | 3 | 2 | 1 |  |  |  | 10 | code |
| uv-mesure:etat | indice UV mesuré au Moufia : la tension du radiomètre d'ENERGY-Lab (SolarDB), avec l'ozone de la NASA une fois par jour, gardé dans KV (queue « indice UV mesuré ») | 10 min | 00:02 | 5 | 1 | 1 |  |  |  | 5 | code |
| ffck:etat | canoë-kayak et va'a : le calendrier de la FFCK, une page au plus par passage (la liste d'une saison une fois par jour, sinon la fiche d'une épreuve de l'île), gardé dans KV (queue « calendrier FFCK ») | 30 min | 00:25 | 3 | 1 | 1 |  |  |  | 300 | code |
| connecteurs:lecture | plateformes des associations (HelloAsso) : les événements publics d'une association reliée, relus toutes les 6 h, une association par passage (queue « connecteurs ») | 5 min | 00:00 | 22 |  |  | 7 | 202 | 203 | 20 | estimé |
| meteofrance:veille | météo de la veille : la pluie et les températures de 0 h à 24 h de chaque station Météo-France, prises dans le paquet horaire de la copie des stations, écrites dans KV à 00:20 heure de La Réunion, refaites à 00:35 si la dernière heure manquait (queue « veille ») | 1440 min | 20:20 | 2 | 1 | 1 |  |  |  | 40 | code |
| meteofrance:stations | stations Météo-France : les 11 derniers paquets de 6 minutes et le paquet horaire du 974, lus quand ils sont dus et gardés dans KV pour les questions et les vues, écrits à chaque passage où l'un a été lu | 5 min | 00:00 | 14 | 1 | 1 |  |  |  | 60 | code |
| propositions:purge | propositions des clubs : la purge quotidienne (D1), à 04:00 heure de La Réunion | 1440 min | 00:00 | 1 |  |  | 1 |  | 10 | 5 | estimé |
| clubs:annuaire | espace club : les clubs de handball de l'île, relus une fois par semaine sur la carte de MonClub (environ 2,2 Mo), à 04:00 heure de La Réunion (queue « espace club ») | 10080 min | 00:00 | 4 |  |  | 3 | 40 | 40 | 60 | code |
| clubs:purge | espace club : la purge quotidienne (D1), à 04:00 heure de La Réunion | 1440 min | 00:00 | 3 |  |  | 3 |  | 5 | 2 | estimé |
| connecteurs:purge | plateformes des associations : la purge quotidienne (D1, ses quatre instructions en un seul appel), à 04:00 heure de La Réunion | 1440 min | 00:00 | 1 |  |  | 1 |  | 5 | 2 | estimé |

## Tâches planifiées à part

Chacune a sa propre minuterie (wrangler.jsonc), dans sa propre invocation, avec le budget d'une construction de copie (100 sous-requêtes) : elle ne compte ni dans la tâche planifiée des 5 minutes ni dans son pire passage.

| entrée | ce que c'est | cadence | décalage (UTC) | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) | d'où |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| meteor:stations | stations de MétéoR-OI : la copie lue, le fichier de chacune des 38 stations du portail de l'association, la copie écrite | 10 min | 00:03 | 40 | 1 | 1 |  |  |  | 20 | code |
| meteor:heures | stations de MétéoR-OI, la première passe après chaque heure ronde : les heures gardées lues, la pluie de l'heure ajoutée d'après les fichiers déjà lus, les heures écrites | 60 min | 00:03 | 2 | 1 | 1 |  |  |  | 2 | code |
| meteor:jours | jours des stations de MétéoR-OI : la pluie depuis minuit et les températures extrêmes du jour de chaque station, prises dans les fichiers lus à 23:53 heure de La Réunion, ajoutées aux jours gardés (KV, 400 jours) pour historique_meteo | 1440 min | 19:53 | 2 | 1 | 1 |  |  |  | 5 | code |

## Tâches GitHub

| entrée | ce que c'est | cadence | décalage (UTC) | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) | d'où |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| actions:eau | eau de l'île : la copie des avis (KV) | 360 min | 00:17 | 0 |  | 1 |  |  |  |  | code |
| actions:carburants | carburants : les prix (KV), 4 fois par jour en fin de mois | 1440 min (360 au plus court) | 03:41 | 0 |  | 1 |  |  |  |  | code |
| actions:climat | climat : les mesures de l'année en cours (D1, deux bases), une seconde fois à 09:45 UTC si besoin | 1440 min (720 au plus court) | 07:45 | 0 |  |  | 2 |  | 28 700 |  | mesuré |
| actions:deploiement | déploiement : les bases D1 vérifiées avant la mise en ligne, à chaque fusion | à chaque fusion |  | 0 |  |  | 3 | 360 |  |  | mesuré |

## Visites

| entrée | ce que c'est | cadence | décalage (UTC) | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) | d'où |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| / | accueil : sa météo, ses tuiles, et la plus vieille refaite après la réponse | à chaque vue |  | 94 | 18 | 5 | 2 | 840 |  | 110 | mesuré |
| /communes/* | page d'une commune : sa météo, ses tuiles, et la plus vieille refaite après la réponse | à chaque vue |  | 100 | 18 | 6 | 1 | 150 |  | 160 | mesuré |
| /aujourdhui/* | la journée d'une commune (resume_du_jour) | à chaque vue |  | 82 | 21 | 6 | 1 | 150 |  | 130 | mesuré |
| /meteo/* | la météo d'un lieu | à chaque vue |  | 68 | 8 | 5 | 1 | 150 |  | 135 | mesuré |
| /meteo/pluie-radar.json | la couche pluie de la carte de /meteo : la dernière image du radar, ou celle de son historique (KV) quand le centre de données n'a qu'une copie gardée plus vieille | à chaque vue |  | 5 | 2 |  |  |  |  | 110 | code |
| /meteo/rejeu-6h.json | la barre de lecture de /meteo sur 6 heures : le radar toutes les 5 min (KV) et les heures rondes des stations | à chaque vue |  | 8 | 4 |  | 1 | 140 |  | 20 | code |
| /meteo/rejeu-24h.json | la barre de lecture de /meteo sur 24 heures : le radar au quart d'heure (KV) et les heures rondes des stations | à chaque vue |  | 8 | 4 |  | 1 | 140 |  | 20 | code |
| /meteo/rejeu-24h-5min.json | la barre de lecture de /meteo sur 24 heures, plus d'images : le radar toutes les 5 min (KV, ses jours et ses 6 heures) et les heures rondes des stations | à chaque vue |  | 10 | 6 |  | 1 | 140 |  | 40 | code |
| /meteo/rejeu-7j-15min.json | la barre de lecture de /meteo sur 7 jours, plus d'images : le radar au quart d'heure une fois la semaine pleine (KV, ses jours) et les heures rondes des stations | à chaque vue |  | 14 | 10 |  | 1 | 140 |  | 120 | code |
| /meteo/rejeu-jour-*.json | la barre de lecture de /meteo sur un jour choisi : le radar toutes les 5 min de ce jour (KV) et les heures rondes des stations | à chaque vue |  | 8 | 4 |  | 1 | 140 |  | 30 | code |
| /meteo/rejeu-7j.json | la barre de lecture de /meteo sur 7 jours : les heures rondes des stations (KV), et la semaine du radar une fois pleine (KV) | à chaque vue |  | 7 | 3 |  | 1 | 140 |  | 40 | code |
| /electricite/historique.json | le graphique de /electricite sur 7 et 30 jours (archive de rundata.re, KV) et le bilan annuel d'EDF | à chaque vue |  | 8 | 2 | 1 |  |  |  | 20 | code |
| /carte/couche/*.json | le fichier d'une couche de /carte, demandé quand on la coche : pour une couche fixe, la liste du paquet ; pour une couche en direct, la dernière copie de sa page | à chaque vue |  | 3 | 1 |  |  |  |  | 10 | code |
| /carte/resume.json | les chiffres du bandeau « En direct » de /carte : la dernière copie des stations, des rivières, des sentiers et des séismes | à chaque vue |  | 12 | 4 |  |  |  |  | 20 | code |
| /ecoles | la page des écoles : la carte et la liste (dans le paquet), avec la vigilance et la version de l'en-tête ; le collège de secteur cherché dans le navigateur, dans le fichier de la commune (public/carte-scolaire/), servi par Cloudflare avant le Worker : 0 Worker, 0 KV, 0 D1 | à chaque vue |  | 7 |  |  |  |  |  | 60 | code |
| /carte | la carte des couches : la page seule, avec la vigilance et la version de l'en-tête | à chaque vue |  | 7 |  |  |  |  |  | 40 | code |
| /mer | la page /mer | à chaque vue |  | 36 |  |  |  |  |  | 140 | mesuré |
| /randonnees/* | une randonnée et sa trace | à chaque vue |  | 27 | 2 | 2 |  |  |  | 130 | mesuré |
| /sentiers/* | un sentier et sa trace | à chaque vue |  | 22 | 3 | 3 |  |  |  | 30 | mesuré |
| /bus/arret/* | la page d'un arrêt de bus : ses prochains départs | à chaque vue |  | 16 |  |  | 3 | 150 |  | 60 | code |
| /bus/trajet/* | le trajet d'un bus, arrêt par arrêt | à chaque vue |  | 11 |  |  | 2 | 6 |  | 30 | code |
| /coupures-eau/* | les coupures d'une commune | à chaque vue |  | 37 | 1 | 1 |  |  |  | 70 | estimé |
| /enfants/* | les lieux pour les enfants d'une commune, sur sa carte | à chaque vue |  | 37 |  |  |  |  |  | 350 | code |
| /feux | la page /feux | à chaque vue |  | 25 | 2 | 2 |  |  |  | 90 | mesuré |
| /ecoles-cyclone | la page /ecoles-cyclone | à chaque vue |  | 16 | 2 | 2 |  |  |  | 50 | mesuré |
| /carburants | la page /carburants | à chaque vue |  | 13 |  |  |  |  |  | 30 | mesuré |
| /associations | l'espace des associations et leurs propositions (D1) | à chaque vue |  | 10 |  |  |  |  |  | 40 | mesuré |
| /associations/relier | relier sa plateforme : les clés vérifiées par HelloAsso, puis la connexion écrite (D1) et l'e-mail | à chaque vue |  | 14 |  |  | 2 | 2 |  | 40 | code |
| /associations/connexion/* | le lien reçu par e-mail : confirmer ou retirer la connexion (D1), et l'e-mail qui le dit | à chaque vue |  | 14 |  |  | 4 | 4 |  | 30 | code |
| /associations/evenements.* | les flux ouverts des événements proposés et de ceux des associations reliées qui l'ont choisi (JSON, ICS) : la copie du centre de données, sinon D1, 5 minutes | à chaque vue |  | 4 |  |  | 2 | 200 |  | 20 | estimé |
| /associations/club | espace club, écran 1 : les clubs dont une source publique donne l'adresse officielle (D1) | à chaque vue |  | 8 |  |  | 1 | 40 |  | 30 | code |
| /associations/club/demande | espace club, écran 2 : l'adresse officielle lue sur la fiche MonClub du club et masquée, le masque gardé 10 minutes dans le cache ; à l'envoi, les plafonds comptés (D1), l'adresse relue, puis le lien envoyé par e-mail | à chaque vue |  | 15 |  |  | 3 | 4 | 4 | 40 | code |
| /associations/club/acces/* | espace club, écran 3 : le lien reçu par e-mail, et « Ouvrir mon espace » (D1) | à chaque vue |  | 13 |  |  | 6 | 2 | 4 | 20 | code |
| /associations/club/* | espace club, « Mon agenda » derrière le lien personnel (D1) | à chaque vue |  | 10 |  |  | 3 | 1 | 2 | 20 | code |
| /sites-sans-reponse | les sites publics sans réponse (D1), avec la vigilance et la version de l'en-tête | à chaque vue |  | 9 |  |  | 2 | 21 |  | 40 | code |
| /antennes | la page des antennes : la carte et le tableau (dans le paquet), et la copie des sites mobiles hors service | à chaque vue |  | 8 | 1 |  |  |  |  | 80 | code |
| /chiffres | rundata.re en chiffres : la copie de ses comptes, avec la vigilance et la version de l'en-tête | à chaque vue |  | 9 | 1 |  |  |  |  | 40 | code |
| /essais/uv-moufia/* | essai interne, page privée derrière son lien secret : son fichier lu dans KV | à chaque vue |  | 1 | 1 |  |  |  |  | 100 | estimé |
| /alertes/abonnement | alertes sur le téléphone : un abonnement gardé ou effacé (D1), sur le Worker d'essai tant que le drapeau est fermé | à chaque vue |  | 0 |  |  | 2 | 1 | 1 | 5 | code |
| /alertes/essai | alertes sur le téléphone : le message d'essai de l'équipe, un envoi par abonnement (10 comptés), sur le Worker d'essai | à chaque vue |  | 10 |  |  | 11 | 10 | 10 | 30 | estimé |
| * | toute autre adresse : la vigilance et la version, lues pour l'en-tête | à chaque vue |  | 7 |  |  |  |  |  | 70 | mesuré |
| /meteo | la page /meteo | à chaque vue |  | 53 | 6 | 4 |  |  |  | 80 | mesuré |
| /volcan | la page /volcan | à chaque vue |  | 55 | 4 | 3 | 2 | 21 |  | 60 | mesuré |
| /air | la page /air | à chaque vue |  | 14 | 1 |  |  |  |  | 40 | mesuré |
| /electricite | la page /electricite | à chaque vue |  | 17 | 1 |  |  |  |  | 30 | mesuré |
| /calendrier | la page /calendrier | à chaque vue |  | 18 | 1 |  |  |  |  | 40 | mesuré |
| /bus | la page /bus | à chaque vue |  | 45 | 1 |  | 2 | 840 |  | 190 | mesuré |
| /trafic | la page /trafic | à chaque vue |  | 51 | 1 |  | 2 | 840 |  | 270 | mesuré |
| /velos | la page /velos | à chaque vue |  | 14 |  |  |  |  |  | 50 | mesuré |
| /bornes | la page /bornes | à chaque vue |  | 12 |  |  |  |  |  | 40 | mesuré |
| /eau | la page /eau | à chaque vue |  | 13 | 1 | 1 |  |  |  | 30 | mesuré |
| /randonnees | la page /randonnees | à chaque vue |  | 26 | 2 | 2 |  |  |  | 210 | mesuré |
| /sentiers | la page /sentiers | à chaque vue |  | 23 | 2 | 2 |  |  |  | 60 | mesuré |
| /secheresse | la page /secheresse | à chaque vue |  | 12 |  |  |  |  |  | 70 | mesuré |
| /coupures-eau | la page /coupures-eau | à chaque vue |  | 30 | 2 | 1 |  |  |  | 100 | estimé |
| /defibrillateurs | la page /defibrillateurs ; « Autour de moi » charge au clic la liste compacte (public/dae/), servie par Cloudflare avant le Worker : 0 Worker, 0 KV, 0 D1 | à chaque vue |  | 6 |  |  |  |  |  | 40 | mesuré |
| /sport | la page /sport | à chaque vue |  | 43 | 1 |  |  |  |  | 120 | mesuré |
| /decheteries | la page /decheteries | à chaque vue |  | 13 |  |  |  |  |  | 30 | mesuré |
| /cyclones | la page /cyclones | à chaque vue |  | 34 | 3 | 3 |  |  |  | 50 | mesuré |
| /crues | la page /crues | à chaque vue |  | 36 | 4 | 3 |  |  |  | 120 | estimé |
| /historique | la page /historique | à chaque vue |  | 16 |  |  |  |  |  | 70 | estimé |
| /mer/historique | la page /mer/historique | à chaque vue |  | 4 |  |  | 2 | 200 |  | 150 | estimé |
| /evenements | la page /evenements | à chaque vue |  | 54 | 1 |  |  |  |  | 200 | mesuré |
| /evenements/ce-week-end | comme /evenements, une partie de sa copie | à chaque vue |  | 36 | 1 |  |  |  |  | 230 | mesuré |
| /evenements/concerts | comme /evenements, une partie de sa copie | à chaque vue |  | 36 | 1 |  |  |  |  | 230 | mesuré |
| /actualites | la page /actualites | à chaque vue |  | 20 | 1 |  |  |  |  | 160 | mesuré |
| /enfants | la page /enfants | à chaque vue |  | 37 | 1 |  |  |  |  | 350 | mesuré |
| /emploi | la page /emploi | à chaque vue |  | 12 |  |  |  |  |  | 90 | code |
| /marches-publics | la page /marches-publics | à chaque vue |  | 16 |  |  |  |  |  | 60 | code |

## Questions

| entrée | ce que c'est | cadence | décalage (UTC) | sous-requêtes | lectures KV | écritures KV | appels D1 | lignes D1 lues | lignes D1 écrites | CPU (ms) | d'où |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| resume_du_jour | l'outil resume_du_jour | à chaque vue |  | 82 | 9 | 6 | 1 | 150 |  | 130 | estimé |
| meteo_actuelle | l'outil meteo_actuelle | à chaque vue |  | 44 | 3 | 1 |  |  |  | 120 | mesuré |
| evenements | l'outil evenements | à chaque vue |  | 33 |  |  |  |  |  | 190 | mesuré |
| sport | l'outil sport | à chaque vue |  | 34 |  |  |  |  |  | 160 | mesuré |
| volcan_seismes | l'outil volcan_seismes | à chaque vue |  | 42 | 3 | 3 | 2 | 21 |  | 90 | mesuré |
| fiche_terrain | l'outil fiche_terrain | à chaque vue |  | 38 |  |  |  |  |  | 100 | estimé |
| prevision_meteo | l'outil prevision_meteo : la prévision de chaque maille d'Open-Meteo gardée dans KV jusqu'au calcul suivant du modèle (toutes les 6 h), une écriture par maille demandée et par calcul, 4 par jour et par maille au plus | à chaque vue |  | 37 | 8 | 8 |  |  |  | 100 | mesuré |
| qualite_eau | l'outil qualite_eau | à chaque vue |  | 17 | 1 | 1 |  |  |  | 90 | mesuré |
| temperature_mer | l'outil temperature_mer | à chaque vue |  | 29 |  |  | 3 | 400 |  | 60 | code |
| transports | l'outil transports | à chaque vue |  | 13 |  |  | 7 | 2 840 |  | 80 | code |
| cyclones | l'outil cyclones | à chaque vue |  | 20 | 3 | 3 |  |  |  | 70 | mesuré |
| actualites | l'outil actualites | à chaque vue |  | 10 |  |  |  |  |  | 180 | mesuré |
| historique_meteo | l'outil historique_meteo | à chaque vue |  | 16 |  |  | 3 | 8 950 |  | 300 | estimé |
| sentiers_randonnee | l'outil sentiers_randonnee | à chaque vue |  | 14 | 2 | 2 |  |  |  | 60 | mesuré |
| vigilance_meteo | l'outil vigilance_meteo | à chaque vue |  | 14 | 2 | 2 |  |  |  | 50 | mesuré |
| coupures_eau | l'outil coupures_eau | à chaque vue |  | 19 | 1 | 1 |  |  |  | 110 | estimé |
| electricite | l'outil electricite | à chaque vue |  | 9 |  |  |  |  |  | 60 | mesuré |
| crues_rivieres | l'outil crues_rivieres | à chaque vue |  | 15 | 3 | 3 |  |  |  | 30 | mesuré |
| calendrier | l'outil calendrier | à chaque vue |  | 7 |  |  |  |  |  | 70 | mesuré |
| velos_libre_service | l'outil velos_libre_service | à chaque vue |  | 6 |  |  |  |  |  | 30 | mesuré |
| maree | l'outil maree | à chaque vue |  | 6 |  |  |  |  |  | 130 | mesuré |
| annuaire_services_publics | l'outil annuaire_services_publics | à chaque vue |  | 8 |  |  |  |  |  | 20 | code |
| restrictions_eau | l'outil restrictions_eau | à chaque vue |  | 3 |  |  |  |  |  | 60 | mesuré |
| bornes_recharge | l'outil bornes_recharge | à chaque vue |  | 3 |  |  |  |  |  | 50 | mesuré |
| qualite_air | l'outil qualite_air | à chaque vue |  | 7 | 2 |  |  |  |  | 50 | mesuré |
| emploi | l'outil emploi | à chaque vue |  | 4 | 2 |  |  |  |  | 60 | code |
| defibrillateurs | l'outil defibrillateurs | à chaque vue |  | 0 |  |  |  |  |  | 70 | mesuré |
| peche_loisir | l'outil peche_loisir | à chaque vue |  | 0 |  |  |  |  |  | 10 | code |
| elections | l'outil elections | à chaque vue |  | 0 |  |  |  |  |  | 10 | code |
| donner_avis | l'outil donner_avis | à chaque vue |  | 1 |  |  | 1 | 5 | 3 | 60 | mesuré |
| sources_donnees | l'outil sources_donnees | à chaque vue |  | 2 |  |  |  |  |  | 40 | code |
| sites_sans_reponse | l'outil sites_sans_reponse | à chaque vue |  | 2 |  |  | 2 | 21 |  | 30 | code |

## Sources lues

Les fichiers qui lisent un site (par src/http.ts), atteints par les imports de chaque entrée.

| entrée | sources |
|---|---|
| arome:veille | providers/arome, providers/mf-auth |
| arome:grilles | providers/arome, providers/mf-auth |
| vigilance | providers/mf-auth, providers/vigilance |
| web:bus | providers/actualites, providers/avis-eau, providers/calendrier, providers/gtfsrt |
| web:crues | providers/vigicrues |
| web:actualites | providers/actualites, providers/avis-eau |
| web:trafic | providers/actualites, providers/avis-eau, providers/calendrier, providers/gtfsrt |
| web:electricite | providers/avis-eau, providers/coupures-courant, providers/edf |
| web:coupures | providers/arretes-travaux, providers/avis-eau, providers/eaupotable |
| web:air | providers/air-mesures, providers/atmo, providers/capteurs |
| mer:satellites | providers/acspo, providers/modis |
| mer:passages | providers/viirs |
| web:mer | providers/acspo, providers/arome, providers/calendrier, providers/candhis, providers/coraux, providers/crw-serie, providers/ensemble, providers/houle, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/uv-mesure, providers/uv-mf, providers/uv, providers/viirs |
| web:sport | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| web:calendrier | providers/calendrier |
| metar | providers/metar |
| seismes | providers/seismes |
| tco:communiques | providers/actualites, providers/avis-eau, providers/tco-communiques |
| onf:sentiers | providers/sentiers |
| web:volcan | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ovpf-bulletin, providers/ovpf-pdf, providers/prefecture, providers/salles, providers/seismes, providers/sentiers, providers/sport, providers/traces, providers/volcan |
| web:courant | providers/avis-eau, providers/coupures-courant |
| web:chiffres | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffvl, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar, providers/salles, providers/sentiers, providers/sport, providers/uv-mesure, providers/uv, providers/velos |
| web:chiffres:evenements | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| ens:ile | providers/ensemble |
| alertes:etat | providers/feux, providers/mf-auth, providers/vigilance |
| alertes:envoi | push/abonnements |
| alertes:envoi:lot | push/abonnements |
| vigilance:carte |  |
| vigilance:carte:bulletin |  |
| cmrs:liste | providers/cmrs-carte, providers/cmrs-trace, providers/cyclones |
| cmrs:image | providers/cmrs-carte, providers/cmrs-trace, providers/cyclones |
| cmrs:trace | providers/cmrs-trace, providers/cyclones |
| cmrs:gdacs | providers/cmrs-trace, providers/cyclones |
| agenda:sainte_marie | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:salazie | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:saint_louis | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:sechoir | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:etang_sale | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:cirest | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:cirest_evenements | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:tco | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:departement | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:azenda | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:lrvb | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:saint_philippe | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:cilaos | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:saint_joseph | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:saint_denis | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:saint_pierre | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:saint_louis_actus | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:saint_leu | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:plaine_des_palmistes_agenda | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:plaine_des_palmistes_actus | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:sainte_marie_actus | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:salazie_actus | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| agenda:luc_donat | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| sans-reponse:echecs | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| sans-reponse:reverification | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| minuit:communes | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan |
| pages:dates | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan |
| irve:etat | providers/irve |
| air:mesures | providers/air-mesures |
| antennes:hors-service | providers/sites-hs |
| cpf:formations | providers/cpf |
| uv:meteofrance | providers/uv-mf |
| capteurs:air | providers/capteurs |
| capteurs:social | providers/capteurs |
| meteor:stations | providers/meteor-oi |
| meteor:heures | providers/meteor-oi |
| meteor:jours | providers/meteor-oi |
| radar:6h | providers/mf-auth, providers/radar |
| radar:7j | providers/mf-auth, providers/radar |
| meteofrance:jeton | providers/mf-auth |
| meteofrance:jeton:nouveau | providers/mf-auth |
| emploi:offres | providers/emploi |
| emploi:flux | providers/emploi |
| emploi:total | providers/emploi |
| marches-publics:liste | providers/marches-publics |
| marches-publics:textes | providers/marches-publics |
| candhis:etat | providers/candhis |
| candhis:serie | providers/candhis |
| uv-mesure:etat | providers/uv-mesure |
| ffck:etat | providers/avis-eau, providers/ffck |
| connecteurs:lecture | connecteurs/helloasso |
| meteofrance:veille | providers/meteofrance, providers/mf-auth |
| meteofrance:stations | providers/meteofrance, providers/mf-auth |
| clubs:annuaire | clubs/monclub |
| / | providers/arome, providers/calendrier, providers/ensemble, providers/feux, providers/ffvl, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/openmeteo, providers/radar, providers/uv-mesure, providers/uv-mf, providers/uv, providers/vigilance |
| /communes/* | providers/acspo, providers/arome, providers/calendrier, providers/candhis, providers/coraux, providers/crw-serie, providers/ensemble, providers/feux, providers/ffvl, providers/houle, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/radar, providers/uv-mesure, providers/uv-mf, providers/uv, providers/vigilance, providers/viirs |
| /aujourdhui/* | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan |
| /meteo/* | providers/acspo, providers/arome, providers/calendrier, providers/candhis, providers/coraux, providers/crw-serie, providers/ensemble, providers/feux, providers/ffvl, providers/houle, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/radar, providers/uv-mesure, providers/uv-mf, providers/uv, providers/vigilance, providers/viirs |
| /meteo/pluie-radar.json | providers/mf-auth, providers/radar |
| /meteo/rejeu-6h.json | providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar |
| /meteo/rejeu-24h.json | providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar |
| /meteo/rejeu-24h-5min.json | providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar |
| /meteo/rejeu-7j-15min.json | providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar |
| /meteo/rejeu-jour-*.json | providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar |
| /meteo/rejeu-7j.json | providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar |
| /electricite/historique.json | providers/avis-eau, providers/coupures-courant, providers/edf |
| /mer | providers/acspo, providers/arome, providers/calendrier, providers/candhis, providers/coraux, providers/crw-serie, providers/ensemble, providers/houle, providers/maregraphes, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/uv-mesure, providers/uv-mf, providers/uv, providers/viirs |
| /randonnees/* | providers/feux, providers/sentiers, providers/traces |
| /sentiers/* | providers/feux, providers/sentiers, providers/traces |
| /bus/arret/* | providers/actualites, providers/avis-eau, providers/calendrier, providers/gtfsrt |
| /bus/trajet/* | providers/actualites, providers/avis-eau, providers/calendrier, providers/gtfsrt |
| /coupures-eau/* | providers/arretes-travaux, providers/avis-eau, providers/eaupotable |
| /enfants/* | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| /feux | providers/feux |
| /ecoles-cyclone | providers/feux, providers/mf-auth, providers/vigilance |
| /carburants | providers/carburants |
| /associations | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan, web/propositions |
| /associations/relier | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan, web/propositions |
| /associations/connexion/* | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan, web/propositions |
| /associations/evenements.* | connecteurs/helloasso, providers/avis-eau |
| /associations/club/demande | clubs/monclub, connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan, web/propositions |
| /sites-sans-reponse | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
| /antennes | providers/sites-hs |
| /essais/uv-moufia/* |  |
| /alertes/essai | push/abonnements |
| /meteo | providers/arome, providers/calendrier, providers/ensemble, providers/feux, providers/ffvl, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/openmeteo, providers/radar, providers/uv-mesure, providers/uv-mf, providers/uv, providers/vigilance |
| /volcan | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ovpf-bulletin, providers/prefecture, providers/salles, providers/seismes, providers/sentiers, providers/sport, providers/traces, providers/volcan |
| /air | providers/air-mesures, providers/atmo, providers/capteurs |
| /electricite | providers/avis-eau, providers/coupures-courant, providers/edf |
| /calendrier | providers/calendrier |
| /bus | providers/actualites, providers/avis-eau, providers/calendrier, providers/gtfsrt |
| /trafic | providers/actualites, providers/avis-eau, providers/calendrier, providers/gtfsrt |
| /velos | providers/velos |
| /bornes | providers/irve |
| /eau | providers/arretes-travaux, providers/avis-eau, providers/baignades, providers/eaupotable |
| /randonnees | providers/feux, providers/sentiers, providers/traces |
| /sentiers | providers/feux, providers/sentiers, providers/traces |
| /secheresse | providers/vigieau |
| /coupures-eau | providers/arretes-travaux, providers/avis-eau, providers/eaupotable |
| /defibrillateurs |  |
| /sport | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| /decheteries | providers/actualites, providers/avis-eau, providers/casud, providers/tco-communiques, providers/tco |
| /cyclones | providers/actualites, providers/avis-eau, providers/cmrs-carte, providers/cmrs-trace, providers/cyclones, providers/feux, providers/mf-auth, providers/prefecture, providers/vigilance |
| /crues | providers/actualites, providers/avis-eau, providers/vigicrues |
| /historique | providers/meteor-oi, providers/uv-mesure, providers/uv |
| /mer/historique | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan |
| /evenements | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| /evenements/ce-week-end | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| /evenements/concerts | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| /actualites | providers/actualites, providers/avis-eau |
| /enfants | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| /emploi | providers/cpf, providers/emploi |
| /marches-publics | providers/avis-eau, providers/marches-publics, providers/tco |
| resume_du_jour | connecteurs/helloasso, providers/acspo, providers/actualites, providers/agenda-azenda, providers/agenda, providers/air-mesures, providers/annuaire, providers/arome, providers/arretes-travaux, providers/atmo, providers/avis-eau, providers/baignades, providers/calendrier, providers/candhis, providers/capteurs, providers/carburants, providers/casud, providers/cmrs-carte, providers/cmrs-trace, providers/coraux, providers/coupures-courant, providers/cpf, providers/crw-serie, providers/cyclones, providers/eaupotable, providers/edf, providers/emploi, providers/ensemble, providers/feux, providers/ffck, providers/ffvl, providers/gtfsrt, providers/houle, providers/irve, providers/marches-publics, providers/maregraphes, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/ovpf-bulletin, providers/prefecture, providers/radar, providers/salles, providers/seismes, providers/sentiers, providers/sites-hs, providers/sport-avis, providers/sport, providers/tco-communiques, providers/tco, providers/terrain, providers/traces, providers/uv-mesure, providers/uv-mf, providers/uv, providers/velos, providers/vigicrues, providers/vigieau, providers/vigilance, providers/viirs, providers/volcan |
| meteo_actuelle | providers/ffvl, providers/metar, providers/meteofrance, providers/meteor-oi, providers/mf-auth, providers/radar, providers/uv-mesure, providers/uv |
| evenements | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| sport | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ffck, providers/salles, providers/sport-avis, providers/sport |
| volcan_seismes | connecteurs/helloasso, providers/actualites, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/ovpf-bulletin, providers/prefecture, providers/salles, providers/seismes, providers/sentiers, providers/sport, providers/traces, providers/volcan |
| fiche_terrain | providers/annuaire, providers/terrain |
| prevision_meteo | providers/arome, providers/calendrier, providers/ensemble, providers/mf-auth, providers/openmeteo, providers/uv-mesure, providers/uv-mf, providers/uv |
| qualite_eau | providers/arretes-travaux, providers/avis-eau, providers/baignades, providers/eaupotable |
| temperature_mer | providers/acspo, providers/arome, providers/calendrier, providers/candhis, providers/coraux, providers/crw-serie, providers/ensemble, providers/houle, providers/meteor-oi, providers/mf-auth, providers/modis, providers/openmeteo, providers/uv-mesure, providers/uv-mf, providers/uv, providers/viirs |
| transports | providers/actualites, providers/avis-eau, providers/calendrier, providers/gtfsrt |
| cyclones | providers/actualites, providers/avis-eau, providers/cmrs-carte, providers/cmrs-trace, providers/cyclones, providers/feux, providers/mf-auth, providers/prefecture, providers/vigilance |
| actualites | providers/actualites, providers/avis-eau |
| historique_meteo | providers/meteor-oi, providers/uv-mesure, providers/uv |
| sentiers_randonnee | providers/feux, providers/sentiers, providers/traces |
| vigilance_meteo | providers/feux, providers/mf-auth, providers/vigilance |
| coupures_eau | providers/arretes-travaux, providers/avis-eau, providers/eaupotable |
| electricite | providers/avis-eau, providers/coupures-courant, providers/edf |
| crues_rivieres | providers/vigicrues |
| calendrier | providers/calendrier |
| velos_libre_service | providers/velos |
| maree | providers/arome, providers/calendrier, providers/ensemble, providers/maregraphes, providers/mf-auth, providers/openmeteo, providers/uv-mesure, providers/uv-mf, providers/uv |
| annuaire_services_publics | providers/actualites, providers/annuaire, providers/avis-eau, providers/carburants, providers/casud, providers/marches-publics, providers/tco-communiques, providers/tco, providers/terrain |
| restrictions_eau | providers/vigieau |
| bornes_recharge | providers/irve |
| qualite_air | providers/air-mesures, providers/atmo, providers/capteurs |
| emploi | providers/cpf, providers/emploi |
| defibrillateurs |  |
| peche_loisir | providers/calendrier |
| elections |  |
| sites_sans_reponse | connecteurs/helloasso, providers/agenda-azenda, providers/agenda, providers/avis-eau, providers/salles, providers/sport |
