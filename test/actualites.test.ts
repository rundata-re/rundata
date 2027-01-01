import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { aUnMot, communesEnTete, fil, firstSentence, lire, sansRubrique, local, LUS, merge, prefectureNonRelue, sujetsOf, parseImazLive, parseNewsSitemap, parsePrefecture, parseQuotidien, parseRss, placesIn, SOURCES, SUSPENDUS, type Info } from "../src/providers/actualites.js";
import { actualites, COUVERTURE, infoRow, instant, NOM_SEUL, quand } from "../src/tools/actualites.js";
import { actualitesLive, actualitesPage } from "../src/web/domains.js";
import { SHARED } from "../src/web/partagees.js";
import { buildActualites } from "../src/web/data.js";
import { withVide } from "../src/vide.js";
import { SOURCE_REVISION } from "../src/web/revisions.js";
import * as copie from "../src/providers/prefecture-copie.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

// Saturday 24/10/2026 at 12:05 in La Réunion, the morning of a day of mobilisation (gilets jaunes, « vie chère »): Imaz
// Press runs a live blog, the prefecture has published its report of the night.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/actualites/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-24T08:05:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());

function file(url: string): string | undefined {
  if (new URL(url).hostname === "www.lequotidien.re") return "quotidien.html";
  if (url.includes("clicanoo")) return "clicanoo.xml";
  if (url.includes("imazpress.com/sitemap-news")) return "imaz_news.xml";
  if (url.includes("imazpress.com/selection-de-la-redaction")) return "imaz_live.html";
  if (url.includes("freedom")) return "freedom.xml";
  if (url.includes("parallelesud")) return "parallelesud.xml";
  if (url.includes("temoignages")) return "temoignages.xml";
  if (url.includes("reunion.gouv.fr")) return "prefecture.html";
}

describe("actualités", () => {
  it("puts the volcano's « phase de vigilance » under the volcano, not the weather, unless a word of the weather says it too", () => {
    // Freedom, 26/10 at 16:45, its title and summary.
    expect(sujetsOf("Piton de la Fournaise : réouverture partielle de l’Enclos et retour en phase de vigilance ce lundi Constatant une nette diminution de l’activité sous le massif du Piton de la Fournaise, la préfecture de La Réunion a acté l’assouplissement du dispositif ORSEC Volcan.")).toEqual(["volcan", "politique"]);
    expect(sujetsOf("Cratère Dolomieu : retour en phase de vigilance")).toEqual(["volcan"]);
    expect(sujetsOf("Vigilance orange fortes pluies dans l'Est")).toEqual(["meteo"]);
    expect(sujetsOf("Volcan : vigilance, et fortes pluies attendues sur l'Enclos")).toEqual(["meteo", "volcan"]);
  });

  it("says « mobilisation » for a strike or a blockade, not for a party, football's play-offs nor a day for children (22/11/2026)", () => {
    // The three the home's tile said « mobilisation en cours » above, on 22/11/2026.
    const brasPanon = "Bras-Panon : 700 marmailles réunis pour célébrer les droits de l’enfant";
    const lead = " Près de 700 marmailles ont participé, vendredi 20 novembre, à la Journée des droits de l’enfant organisée à Bras-Panon par la Ligue des droits de l’Homme (LDH) à La Réunion, en partenariat avec plusieurs acteurs associatifs. Cette mobilisation s’inscrivait dans le cadre du 37e anniversaire de la Convention internationale des droits de l’enfant (CIDE).";
    expect(sujetsOf(brasPanon + lead, brasPanon)).not.toContain("mobilisation");
    expect(sujetsOf("Visite de Marine Le Pen : Gaëlle Lebon et le Rassemblement Réunionnais veulent rencontrer la candidate RN À l’occasion de la visite annoncée de Marine Le Pen à La Réunion, Gaëlle Lebon sollicite un entretien avec la dirigeante du Rassemblement national.")).not.toContain("mobilisation");
    expect(sujetsOf("Régional 1 : cinq clubs menacés par les barrages, le maintien se joue ce dimanche")).not.toContain("mobilisation");
    expect(sujetsOf("Football : l'AS Excelsior jouera les barrages d'accession")).not.toContain("mobilisation");
    // Still said: in the headline, or with a word of the streets in the lead.
    for (const [titre, suite] of [
      ["Mobilisation du 24 octobre : ce qui est prévu", " Les syndicats donnent rendez-vous."],
      ["Vie chère : la journée du 24 octobre", " Une mobilisation et des barrages filtrants sont annoncés dès 6 heures."],
      ["Saint-Benoît : un rassemblement devant la mairie", ""],
      ["RN2 : des barrages sur la route à Sainte-Rose", ""],
    ]) expect(sujetsOf(titre + suite, titre), titre).toContain("mobilisation");
  });

  it("says « mobilisation » for the island's streets, not for a headline that opens on a place elsewhere, a hall's name nor a day put on (29/11/2026)", () => {
    // Freedom, 29/11/2026 at 08:39: the home's tile said « mobilisation en cours » above it, the barrages being Mayotte's.
    const mayotte = "Mayotte : les policiers réunionnais appelés en renfort confrontés à des violences";
    expect(sujetsOf(`${mayotte} Jets de pierres, barrages enflammés et interpellations.`, mayotte)).toEqual(["securite"]);
    // A hall's name (Freedom, 28/11/2026): its Christmas market.
    const halle = "Halle des manifestations du Port : le marché de Noël met à l’honneur les savoirs faire, les producteurs péi et les achats responsables ( Photos – Vidéo )";
    expect(sujetsOf(`${halle} À l’approche des fêtes de fin d’année, la Halle des Manifestations du Port accueille un marché de Noël placé sous le signe du savoir-faire réunionnais.`, halle)).not.toContain("mobilisation");
    // « Une manifestation » in the lead alone, a day put on (Freedom, 29/11/2026), as « mobilisation » alone.
    const famn = "Saint-Denis : « Famn Dobout », une journée pour redonner confiance et dignité aux femmes victimes de violences conjugales";
    expect(sujetsOf(`${famn} Ce samedi 28 novembre 2026, le gymnase de Champ-Fleuri, à Saint-Denis, a accueilli une nouvelle édition de « Famn Dobout », une manifestation organisée par la direction du Pôle santé publique de la municipalité…`, famn)).not.toContain("mobilisation");
    // Still said: the island's own, a protest in the headline, its marchers in the lead, a headline naming the island too.
    for (const [titre, suite] of [
      ["Saint-Denis : manifestation devant la préfecture", " Les syndicats appellent à se rassembler."],
      ["Vie chère : la colère monte", " Des centaines de manifestants ont défilé ce matin à Saint-Pierre."],
      ["La Réunion et Mayotte : barrages sur les routes ce lundi", ""],
      // A quote at its head, the island's own place in the headline (test/fixtures/actualites).
      ["« Il faut que Macron parte » : retour sur la mobilisation du 24 octobre à Saint-Denis", ""],
      ["Paris : les Réunionnais manifestent à Saint-Denis aussi", ""],
      ["« La France doit nous entendre » : les syndicats appellent à la grève", ""],
    ]) expect(sujetsOf(titre + suite, titre), titre).toContain("mobilisation");
  });

  it("reads a whole word for the subjects, never one cut in its middle (Freedom, 01/12/2026)", () => {
    // Its feed's text, as on 01/12/2026: the 300 characters read for the subjects ended on « cette manifestati », read as
    // the marchers' « manifest… », and the home's tile said « mobilisation en cours » above a fair.
    const titre = "« La Réunion des solutions péi » : 19 exposants présentent leurs innovations écologiques";
    const texte = "Comment concilier transition écologique et innovation sociale à La Réunion ? L’IAE Réunion accueillera ce mercredi 2 décembre 2026, de 9h à 15h, la première édition de « La Réunion des solutions péi ». Organisée par la CRESS Réunion, l’IAE Réunion et le PUI Valiotech, avec l’ADEME, cette manifestation réunira 19 exposants de l’économie sociale et solidaire (ESS). Les visiteurs...";
    expect(texte.slice(0, 300).endsWith("cette manifestati")).toBe(true);
    const item = `<rss><channel><item><title>${titre}</title><link>https://freedom.fr/a</link><pubDate>Tue, 01 Dec 2026 11:29:00 +0400</pubDate><description><![CDATA[${texte}]]></description></item></channel></rss>`;
    const [salon] = parseRss(item, "Freedom");
    expect(salon.sujets).not.toContain("mobilisation");
    expect(aUnMot(texte, 300).endsWith(" cette")).toBe(true);
    expect([aUnMot("court", 300), aUnMot("motsansespace", 5)]).toEqual(["court", ""]);
    // Its marchers in the same place still say it.
    const [cortege] = parseRss(item.replace("cette manifestation réunira 19 exposants", "des manifestants défileront devant 19 exposants"), "Freedom");
    expect(cortege.sujets).toContain("mobilisation");
  });

  it("says « mobilisation » for a strike or a blockade, not for money or firms set to work", () => {
    // Freedom and Imaz Press, 20/11/2026: tagged « mobilisation », the home's tile said « mobilisation en cours » above them.
    const anru = "Saint-André : « 84% des financements ANRU engagé; Notre commune accélère sa transformation » C’est un communiqué de la ville de Saint-André : « […] Saint-André poursuit sa transformation urbaine avec des réalisations concrètes, une mobilisation financière remarquable et une…";
    const psad = "Décrochage scolaire : la Région Réunion et les PSAD mobilisent les entreprises pour bâtir des passerelles vers l’emploi";
    for (const t of [anru, psad, "Saint-André mobilise 84% des financements de l'Agence nationale pour sa rénovation urbaine"]) expect(sujetsOf(t), t).not.toContain("mobilisation");
    // Parallèle Sud and Imaz Press, October 2026 (test/fixtures/actualites): a figure a word later keeps it.
    for (const t of ["La FSU appelle à une nouvelle journée de mobilisation le 5 novembre", "Mobilisation du 24 octobre : ce qui est prévu"]) expect(sujetsOf(t), t).toContain("mobilisation");
  });

  it("says « mobilisation » for a protest, not for a budget's cause named before it (Freedom, 03/12/2026)", () => {
    // Freedom, 03/12/2026 at 12:54: the home's tile said « mobilisation en cours » above it, the Missions Locales' word on
    // the State's budget. « Budget 2027 » comes before the word, at the head of the headline.
    const titre = "Budget 2027 : une première victoire pour les Missions Locales de La Réunion, mais « la mobilisation continue »";
    const chapeau = " Les quatre Missions Locales de La Réunion saluent une première victoire dans le cadre de l’examen du projet de loi de finances 2027";
    expect(sujetsOf(titre + chapeau, titre)).not.toContain("mobilisation");
    for (const t of ["Loi de finances : forte mobilisation des élus pour les communes", "Financement des associations : la mobilisation continue"])
      expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    // A protest's cause after it, or a word of the streets, keeps it whatever the budget.
    for (const [t, suite] of [
      ["Budget 2027 : mobilisation contre la réforme des retraites", ""],
      ["Budget : mobilisation pour les salaires jeudi", ""],
      ["Budget 2027 : la mobilisation continue", " Les syndicats appellent à la grève ce jeudi."],
    ]) expect(sujetsOf(t + suite, t), t).toContain("mobilisation");
  });

  it("says « mobilisation » for a protest, not for a cause people rally to (26/11/2026)", () => {
    // Freedom, 26/11/2026 at 14:03: the home's tile said « mobilisation en cours » above it.
    const orphe = "Chaudron : Monique Orphé salue la mobilisation contre les violences intrafamiliales";
    expect(sujetsOf(orphe, orphe)).not.toContain("mobilisation");
    // With its real lead, as the feed reads it (headline and lead, sujetsOf): a gathering of all ages is no protest.
    const chapeau = " Monique Orphé a pris part, ce mercredi 25 novembre, à un rassemblement intergénérationnel organisé dans le quartier du Chaudron, à Saint-Denis, à l’occasion d’une journée de sensibilisation et de lutte contre les…";
    expect(sujetsOf(orphe + chapeau, orphe)).not.toContain("mobilisation");
    for (const t of ["Saint-Paul : un rassemblement festif pour Noël sur le front de mer", "Un rassemblement familial et convivial au parc du Colosse"])
      expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    for (const t of ["Une mobilisation pour la recherche contre le cancer à Saint-Pierre", "Octobre rose : forte mobilisation en faveur du dépistage", "Mobilisation autour des personnes âgées isolées"])
      expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    // A protest's cause, a date, or a word of the streets keeps it.
    for (const [titre, suite] of [
      ["Mobilisation contre la vie chère samedi", ""],
      ["Les syndicats appellent à la mobilisation contre la réforme des retraites", ""],
      ["Mobilisation pour les salaires à la Sucrerie de Bois-Rouge", ""],
      ["Mobilisation pour le 5 décembre", ""],
      ["Mobilisation contre les violences faites aux femmes", " Un rassemblement est prévu devant la préfecture à 10 heures."],
    ]) expect(sujetsOf(titre + suite, titre), titre).toContain("mobilisation");
  });

  it("says no « mobilisation » for gatherings named as a kind, « de rassemblement(s) » with no article (06/12/2026)", () => {
    // Freedom, 06/12/2026 at 10:18: the home's tile said « mobilisation en cours » above it, its lead naming the
    // gatherings where the volunteers give first aid.
    const titre = "Saint-Denis : les bénévoles de la sécurité civile à la rencontre du public";
    const chapeau = " Ils interviennent lors des catastrophes naturelles, portent assistance aux victimes d’accidents ou encore assurent des missions de secours lors de rassemblements.";
    expect(sujetsOf(titre + chapeau, titre)).not.toContain("mobilisation");
    for (const t of ["Le sport doit rester un espace de rassemblement et de respect", "Le Barachois, point de rassemblement en cas d'évacuation"])
      expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    // A gathering that happens keeps it, with its article or its number.
    for (const t of ["Un rassemblement devant la préfecture ce samedi", "Plusieurs rassemblements prévus le samedi 17 octobre", "Rassemblements ce 24 octobre contre la vie chère", "Alors que de nouveaux rassemblements sont annoncés"])
      expect(sujetsOf(t, t), t).toContain("mobilisation");
  });

  it("says no « mobilisation » for a riot only named (an insurance, a law, a year past), nor for a gathering bet on (31/12/2026)", () => {
    for (const t of [
      // Imaz Press, 30/12/2026, and Le Quotidien, 29/12/2026: both under « manifestations et blocages ».
      "Une nouvelle garantie émeute obligatoire dans les contrats d'assurance dès le 1er janvier",
      "[INTERVIEW] Fédération tamoule : Emmanuel Ranganayaguy mise sur le rassemblement",
      "Risque émeutes : ce que couvre votre contrat d'assurance",
      "Une proposition de loi contre les émeutes déposée au Sénat",
      "Loi anti-émeutes : ce qui change au 1er janvier",
      "Émeutes de 1991 au Chaudron : les témoins racontent",
      "Les émeutes du Chaudron de février 1991 racontées aux lycéens",
      "Le Chaudron, 35 ans après les émeutes",
      "Bilan des émeutes de 2023 : 730 millions d'euros de dégâts",
      "Vœux : le maire place 2027 sous le signe du rassemblement",
      "Municipales : elle joue la carte du rassemblement",
    ]) expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    // A riot or a gathering that happens keeps it, whoever speaks of insurance or of a law beside it; so does a doubt.
    for (const t of [
      "Émeutes ce matin au Chaudron : les assureurs débordés",
      "Émeutes aujourd'hui à Saint-Denis : que couvre l'assurance ?",
      "Émeutes à Saint-Louis : les commerçants veulent être indemnisés",
      "Émeutes : les pillages continuent, les assureurs appelés à l'aide",
      "Émeutes après le vote du projet de loi vie chère",
      "Émeutes : une surprime pour les commerçants dès janvier",
      "Émeutes au Chaudron : pire qu'en 1991",
      "35 ans après les émeutes, des violences éclatent au Chaudron",
      "Loi anti-émeutes : des émeutes à Saint-Denis après le vote",
      "Risque d'émeutes au Chaudron",
      "Émeutes au Chaudron",
      "Émeutes au Chaudron : douze interpellations",
      "Émeutes au Chaudron : un bilan de huit blessés",
      "Bilan des émeutes de la nuit : huit voitures brûlées",
      "Nuit d'émeutes au Port, les assureurs attendus sur place",
      "Émeutes hier soir à Saint-Denis : les commerçants tournés vers leur assurance",
      "Émeutes contre le projet de loi sur les retraites",
      "Loi sur les retraites : émeutes à Saint-Denis",
      "Réforme de l'assurance chômage : émeutes à Saint-Pierre",
      "Émeutes : le préfet assure que le calme revient",
      "Émeutes : quinze ans après, le Chaudron s'embrase à nouveau",
      "Rassemblement devant la préfecture",
      "Appel au rassemblement samedi",
      "Les syndicats misent sur le rassemblement de samedi",
      "Vie chère : le collectif mise sur le rassemblement devant la préfecture",
    ]) expect(sujetsOf(t, t), t).toContain("mobilisation");
    const titre = "Le Chaudron sous le choc";
    expect(sujetsOf(`${titre} Des émeutes ont éclaté au Chaudron, les assureurs sont inquiets.`, titre)).toContain("mobilisation");
    // The year going on is never past, whenever it is read; the one before is.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (const [lu, annee, garde] of [["2026-12-31T08:00:00Z", 2026, true], ["2026-12-31T21:00:00Z", 2027, true], ["2027-01-01T08:00:00Z", 2027, true], ["2027-06-01T08:00:00Z", 2026, false]] as const) {
        vi.setSystemTime(new Date(lu));
        const t = `Premières émeutes de ${annee} au Chaudron`;
        expect(sujetsOf(t, t).includes("mobilisation"), `${t}, lu le ${lu}`).toBe(garde);
      }
    } finally { vi.useRealTimers(); }
  });

  it("says no « mobilisation » for who rallies to a cause, but for a protest's cause, a figure or a word of the streets (27/11/2026)", () => {
    // A text BUILT for this test, after a college's lead seen in the tool on 26/11/2026 under « manifestations » (« une
    // importante mobilisation réunissant… »), whose headline and media are no longer known: not a real article.
    const construit = "Collège : une importante mobilisation réunissant parents et enseignants pour une cause";
    expect(sujetsOf(construit, construit)).not.toContain("mobilisation");
    for (const t of ["Une mobilisation rassemblant les familles du quartier autour de l'école", "Forte mobilisation regroupant bénévoles et associations pour le Téléthon"])
      expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    for (const [titre, suite] of [
      ["Une mobilisation réunissant 3 000 personnes dans les rues de Saint-Denis", ""],
      ["Mobilisation réunissant les syndicats contre la réforme des retraites", ""],
      ["Une importante mobilisation réunissant parents et enseignants", " Les parents bloquent l'entrée du collège depuis ce matin."],
    ]) expect(sujetsOf(titre + suite, titre), titre).toContain("mobilisation");
  });

  it("says no « mobilisation » for a public body at work « face à » a problem, but for people before one (17/12/2026)", () => {
    // Imaz Press, 17/12/2026 at 10:11, its headline alone (its sitemap gives no lead): the home's tile said
    // « mobilisation en cours » above it.
    const civis = "La Civis mobilisée face aux défis de l'habitat";
    expect(sujetsOf(civis, civis)).not.toContain("mobilisation");
    // Built for this test: the other public bodies, with their town, two together, or with a verb.
    for (const t of [
      "Chikungunya : l'ARS mobilisée face à l'épidémie",
      "La mairie de Saint-Denis mobilisée face aux dépôts sauvages",
      "La commune de L'Étang-Salé se mobilise face à l'érosion",
      "La Région et le Département mobilisés face au décrochage scolaire",
      "Les services de l'État sont mobilisés face à la sécheresse",
    ]) expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    // « Face à » alone leaves nothing out: who is mobilised decides.
    for (const [titre, suite] of [
      ["Les agriculteurs mobilisés face à la préfecture", ""],
      ["Les salariés mobilisés face aux licenciements", ""],
      ["Les agents de la mairie de Saint-Denis mobilisés face à la direction", ""],
      ["Mairie de Saint-Denis : les agents mobilisés face à la direction", ""],
      ["Les employés du Département mobilisés face aux suppressions de postes", ""],
      ["Les syndicats et la mairie mobilisés face à la fermeture de l'usine", ""],
      ["La Civis mobilisée face à la grève des éboueurs", ""],
      // A public body too, before a protest's own cause.
      ["Le CHU mobilisé face aux suppressions de postes", ""],
      ["Le CHU mobilisé face au manque d'effectifs", ""],
      ["La mairie de Saint-Louis mobilisée face à un plan social", ""],
      ["La Région mobilisée face aux licenciements", ""],
      ["La commune de Salazie mobilisée face à la menace de fermeture de l'école", ""],
      [civis, " Des manifestants bloquent l'entrée du siège depuis ce matin."],
    ]) expect(sujetsOf(titre + suite, titre), titre).toContain("mobilisation");
  });

  it("says no « mobilisation » for the prefecture's releases on who is at work, but for a protest (17/12/2026)", () => {
    const sujets = (titre: string) => parsePrefecture(`<a class="fr-card__link" href="/a">${titre}</a><p>Publié le 17/12/2026</p>`)[0].sujets;
    // The prefecture, 17/12/2026, seen in the tool under « manifestations et blocages ».
    const acteurs = "Logement et hébergement : les acteurs mobilisés face aux enjeux de 2027";
    expect(sujets(acteurs)).not.toContain("mobilisation");
    // Built for this test: its other ways to say it, without losing the release's own subject.
    expect(sujets("Épidémie de dengue : mobilisation des services de l'État")).toEqual(["sante"]);
    for (const t of ["Les forces de l'ordre se mobilisent pour la sécurité routière", "Cyclone : 300 agents mobilisés", "Les agents de l'État mobilisés face à la sécheresse"])
      expect(sujets(t), t).not.toContain("mobilisation");
    for (const t of [
      "Violences et dégradations en marge des mobilisations du 17 octobre",
      "Mobilisation du 24 octobre : point de situation",
      "Les forces de l'ordre mobilisées face aux blocages",
      "Grève du 5 novembre : les services de l'État mobilisés",
      "Manifestation du 24 octobre : la préfecture mobilisée",
      // A group of the streets, without a word of the streets.
      "Agriculteurs mobilisés : la circulation perturbée",
      "Les transporteurs se mobilisent : circulation difficile sur la route du Littoral",
      "Les taxis sont mobilisés ce lundi",
      "Pêcheurs de Saint-Gilles mobilisés : accès au port réglementé",
      "Agents mobilisés devant la mairie",
    ]) expect(sujets(t), t).toContain("mobilisation");
    // The media's headlines are read as before.
    expect(sujetsOf("Les agriculteurs mobilisés face à la préfecture", "Les agriculteurs mobilisés face à la préfecture")).toContain("mobilisation");
  });

  it("says no « mobilisation » for the firefighters thanked for their night at work, but for their protest (27/12/2026)", () => {
    // Freedom, 27/12/2026 at 12:14, with the lead the copy keeps: « mobilisation en cours » on the home's tile above it.
    const titre = "Noël : le SDIS 974 salue la mobilisation des sapeurs-pompiers du secteur Nord-Est";
    const chapeau = " À l’occasion du réveillon de Noël, le 24 décembre 2026, une délégation officielle est partie à la rencontre des équipes de secours restées mobilisées pour veiller sur la population réunionnaise.";
    expect(sujetsOf(titre + chapeau, titre)).not.toContain("mobilisation");
    expect(sujetsOf("Cyclone : mobilisation des pompiers dans l'Est", "Cyclone : mobilisation des pompiers dans l'Est")).not.toContain("mobilisation");
    for (const t of ["Mobilisation des sapeurs-pompiers contre la réforme des retraites", "Pompiers : mobilisation pour les effectifs devant le SDIS"])
      expect(sujetsOf(t, t), t).toContain("mobilisation");
  });

  it("says no « mobilisation » facing a trouble, but facing a protest's cause, an authority or a place (31/12/2026)", () => {
    // Freedom, 31/12/2026 at 11:10, with the lead the copy keeps: « mobilisation en cours » on the home's tile above it.
    const titre = "À l’aube de 2027, l’OCOI appelle à une mobilisation face à la recrudescence des cyberattaques dans l’océan Indien";
    const chapeau = " À l’approche de la nouvelle année, la situation cyber appelle à une vigilance accrue dans l’océan Indien.";
    expect(sujetsOf(titre + chapeau, titre)).not.toContain("mobilisation");
    for (const t of [
      "Mobilisation face à la recrudescence des cas de dengue",
      "Mobilisation face aux cyberattaques",
      "Mobilisation face au chikungunya",
      "Mobilisation des médecins face à la dengue",
      "Mobilisation des médecins hospitaliers de l'île face à la dengue",
      "Mobilisation des communes face au chikungunya",
      "Forte mobilisation face à l'état de sécheresse",
    ]) expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    for (const t of [
      "Les syndicats appellent à la mobilisation face à la réforme des retraites",
      "Mobilisation face à la vie chère à Saint-Denis",
      "Mobilisation face aux licenciements",
      "Mobilisation face au plan social",
      "Mobilisation des agriculteurs face à la baisse des prix",
      "Mobilisation face à la préfecture ce mardi",
      "Mobilisation des agriculteurs face à la préfecture",
      "Mobilisation face à la sous-préfecture de Saint-Pierre",
      "Mobilisation face au rectorat",
      "Mobilisation face à l'État",
      "Mobilisation des enseignants face au gouvernement",
      "Les agriculteurs mobilisés face à la crise",
      "Mobilisation face aux cyberattaques : un rassemblement devant la préfecture",
    ]) expect(sujetsOf(t, t), t).toContain("mobilisation");
  });

  it("says « mobilisation » against, for or facing what people protest about, never an illness, an attack, a cyclone nor a shark", () => {
    for (const t of [
      "Mobilisation des parents contre le manque d'enseignants",
      "Mobilisation contre les coupures d'eau à Saint-Paul",
      "Mobilisation des soignants contre le manque de moyens",
      "Mobilisation des taxis contre la concurrence des VTC",
      "Mobilisation des riverains contre le projet de carrière",
      "Mobilisation des riverains contre un projet d'incinérateur",
      "Mobilisation des planteurs contre Tereos",
      "Mobilisation contre la hausse des prix",
      "Mobilisation contre cette réforme",
      "Mobilisation pour les conditions de travail",
      "Mobilisation pour la hausse des salaires",
      "Mobilisation contre la menace de fermetures de classes",
      "Mobilisation face à la nouvelle réforme",
      "Mobilisation d'EDF contre la réforme des retraites",
      "Le CHU mobilisé face aux suppressions de postes",
      "Mobilisation des parents face au manque d'enseignants",
      "Mobilisation face aux coupures d'eau",
      "Mobilisation face au manque de moyens",
      "Mobilisation des taxis face à la concurrence des VTC",
      "Mobilisation des riverains face au projet de carrière",
      "Mobilisation des planteurs face à Tereos",
    ]) expect(sujetsOf(t, t), t).toContain("mobilisation");
    for (const cause of ["la dengue", "le chikungunya", "les cyberattaques", "le cyclone", "le risque requin", "la précarité", "le cancer", "le manque de sang", "les violences faites aux femmes"])
      for (const t of [`Mobilisation contre ${cause}`, `Mobilisation des habitants contre ${cause}`, `Mobilisation face à ${cause}`.replace("à le ", "au ").replace("à les ", "aux ")])
        expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    for (const t of [
      // The cause is the one right after « face à », not a word further on in the headline.
      "Mobilisation générale face au cyclone : coupures d'eau dans l'Est",
      "Mobilisation face au cyclone, coupures d'eau et d'électricité à Saint-Benoît",
      "Mobilisation face à la dengue : manque de moyens dénoncé",
      "Mobilisation face au chikungunya, les tarifs des répulsifs flambent",
      "Mobilisation face au cyclone : fermetures d'écoles et de routes",
      "Mobilisation face à la dengue, des fermetures de classes",
      "Mobilisation face aux cyberattaques : les prix des antivirus",
      "Les équipes mobilisées face au cyclone : fermeture des écoles",
      "La Croix-Rouge mobilisée face au cyclone, prix en hausse",
      // Who repairs and who helps.
      "Mobilisation générale face aux coupures d'eau après le cyclone",
      "Cyclone : mobilisation contre les coupures d'eau",
      "Fortes pluies : mobilisation face aux coupures d'eau à Salazie",
      "Mobilisation de Runéo face aux coupures d'eau",
      "Mobilisation de la Cise face aux coupures d'eau",
      "Mobilisation de Sudéau contre les coupures d'eau",
      "Mobilisation générale d'EDF face aux coupures d'eau",
      "Runéo : mobilisation face aux coupures d'eau",
      "Mobilisation de la Croix-Rouge face aux coupures d'eau",
      "Mobilisation d'EDF après le cyclone",
      "Mobilisation des pompiers face au cyclone : fermetures d'écoles",
      "Mobilisation des secours après le cyclone : fermetures de routes",
      // « Pour » a project or a merger is the wish for it.
      "Mobilisation pour un projet de construction d'école",
      "Mobilisation pour le projet de route des Hauts",
      "Mobilisation pour la fusion des clubs de football",
    ]) expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    // At work, not in the streets.
    for (const t of ["Les équipes mobilisées face aux coupures d'eau", "La Cinor mobilisée face au manque de moyens", "Mobilisation des services de la commune contre les coupures d'eau"])
      expect(sujetsOf(t, t), t).not.toContain("mobilisation");
  });

  it("files a headline under its subjects by whole words, not « panneaux » for a power cut nor « les fêtes » for culture (23/12/2026)", () => {
    // On the site on 23/12/2026 at 15:00, their headline and lead as the feed keeps them.
    const alcool = "De l’alcool à foison sur les affiches publicitaires à l’approche des fêtes : qu’en pensent les réunionnais ?";
    expect(sujetsOf(`${alcool} Alors que les fêtes de fin d’année approchent, les panneaux publicitaires, eux, nous vendent des bons plans alcool.`, alcool)).toEqual([]);
    const edf = "Météo de l’électricité : EDF Réunion annonce un réseau au vert jusqu’à samedi";
    expect(sujetsOf(`${edf} Bonne nouvelle à l’approche des fêtes de Noël.`, edf)).toEqual(["eau"]);
  });

  it("says no « mobilisation » for what a court judged, but for what is happening in the streets (17/12/2026)", () => {
    // Imaz Press, 17/12/2026 at 17:04, its headline alone: the home's tile said « mobilisation en cours » above it.
    const ecope = "Aéroport Roland-Garros : la manifestante interpellée écope de 10 mois d'emprisonnement avec sursis probatoire de deux ans";
    expect(sujetsOf(ecope, ecope)).toEqual(["securite"]);
    // Built for this test, but the last but one: Parallèle Sud, 15/12/2026, its headline and the start of its lead.
    for (const [titre, suite] of [
      ["Barrages de 2024 : trois hommes condamnés à de la prison ferme", ""],
      ["Émeutes du Chaudron : deux ans de prison pour l'incendiaire", " Il avait bloqué la route avec d'autres manifestants."],
      ["Blocage du port : les syndicalistes relaxés", ""],
      ["Manifestation du 24 octobre : le casseur jugé en comparution immédiate", ""],
      ["Saint-Louis : un homme écroué", " Il a été condamné à six mois de prison pour avoir tenu un barrage en octobre."],
      ["L’extrême droite vole et détourne nos images pour diffuser une fake news", " À partir d’une vidéo de Parallèle Sud montrant l’interpellation d’une manifestante à l’aéroport Roland-Garros,"],
      ["Procès des gilets jaunes : le parquet demande des peines de prison", ""],
    ]) expect(sujetsOf(titre + suite, titre), titre).not.toContain("mobilisation");
    for (const [titre, suite] of [
      // Clicanoo, 17/12/2026.
      ["« Nout patrimoine, ce n’est pas la pile plate » : les rhumiers manifestent, le Département défend sa « taxe mandoze »", ""],
      // Built for this test: what goes on, beside a judgment or not.
      ["Des manifestants interpellés, la route reste bloquée", ""],
      ["Une manifestante interpellée à Gillot", ""],
      ["Manifestants condamnés : la route reste bloquée à Saint-Benoît", ""],
      ["Syndicaliste condamné : appel à la grève lundi", ""],
      ["Procès des gilets jaunes : un rassemblement devant le tribunal", ""],
      ["Gilets jaunes condamnés : le barrage est maintenu au Port", ""],
      ["Trois hommes jugés après les émeutes", " Leurs proches manifestent devant le palais de justice."],
      ["Manifestation à Saint-Denis contre la réforme des peines", ""],
      // Who condemns is no court.
      ["Le préfet condamne les blocages", ""],
      ["Projet jugé dangereux : une manifestation samedi", ""],
    ]) expect(sujetsOf(titre + suite, titre), titre).toContain("mobilisation");
  });

  it("says no « mobilisation » for people stuck somewhere, but for a road or an access blocked (02/01/2027)", () => {
    // Freedom, 01/01/2027 at 16:25, its headline and the start of its lead: first answer to « il y a des blocages ? ».
    const ascenseur = "Le Tampon : plusieurs personnes, dont un enfant de 4 ans, bloquées plus de 30 minutes dans un ascenseur ce 1er janvier";
    const suite = " Grosse frayeur cet après-midi à la résidence Quartz, au Tampon. À la suite d’un repas en famille, quatre personnes se sont retrouvées piégées à l’intérieur d’un ascenseur en panne, déclenchant un vif moment d’inquiétude parmi leurs proches.";
    expect(sujetsOf(ascenseur + suite, ascenseur)).toEqual([]);
    // Built for this test.
    for (const [titre, suite] of [
      ["Bloqués dans un ascenseur au Chaudron, ils attendent deux heures", ""],
      ["Ascenseur en panne : cinq personnes bloquées", ""],
      ["Téléphérique Papang : des passagers bloqués vingt minutes dans une cabine", ""],
      ["Saint-Denis : un ascenseur bloqué, une famille secourue par les pompiers", " Les occupants sont restés bloqués une heure."],
      ["Un enfant bloqué dans une voiture en plein soleil", ""],
      ["Cilaos : deux randonneurs bloqués sur un sentier, secourus par hélicoptère", ""],
      ["Une famille bloquée dans une ravine à Saint-Joseph", ""],
      ["Salazie : un homme bloqué en falaise", ""],
      ["Inondations : une famille bloquée par la montée des eaux", ""],
      ["Frayeur au Tampon", " Quatre personnes sont restées bloquées dans un ascenseur."],
    ]) expect(sujetsOf(titre + suite, titre), titre).not.toContain("mobilisation");
    // A road, an access, drivers held up, or who blocks: kept. So is what leaves a doubt.
    for (const [titre, suite] of [
      ["Saint-Denis : le rond-point du Chaudron bloqué", ""],
      ["Saint-Paul : les transporteurs bloquent le rond-point de Savanna", ""],
      ["Route bloquée à Saint-Leu", ""],
      ["Accès bloqué au port", ""],
      ["Des automobilistes bloqués par un barrage", ""],
      ["Des automobilistes bloqués dans leur voiture depuis 5 heures du matin", ""],
      ["Des familles bloquées dans leur voiture sur la route du Littoral", ""],
      ["Des passagers bloqués à l'aéroport", ""],
      ["Des personnes bloquées par des agriculteurs dans une ravine", ""],
      ["Un homme bloqué dans sa voiture par des agriculteurs", ""],
      ["Des habitants bloqués à la Rivière des Galets", ""],
      ["Des habitants bloqués dans la Ravine des Cabris", ""],
      ["Ascenseur social : la route du lycée bloquée", ""],
      ["Téléphérique bloqué à Saint-Denis", ""],
      // An article that says both.
      [ascenseur, " Dans la même commune, la route de la Plaine reste bloquée."],
      [ascenseur, " Les automobilistes sont toujours bloqués à l'entrée de la ville."],
      [ascenseur, " Des manifestants occupent la résidence."],
    ]) expect(sujetsOf(titre + suite, titre), titre + suite).toContain("mobilisation");
  });

  it("files no lift nor vehicle « en panne » under water and power (02/01/2027)", () => {
    for (const t of ["Un ascenseur en panne au Tampon", "Panne d'ascenseur : les locataires excédés", "Une voiture tombée en panne sur la quatre-voies", "L'ascenseur est toujours en panne"]) expect(sujetsOf(t, t), t).not.toContain("eau");
    // A word repeated on purpose takes no longer than another text.
    for (const mot of ["reste", "bloque", "dans", "personne", "ascenseur"]) {
      const t = `${`${mot} `.repeat(60)}en panne`;
      const t0 = performance.now();
      sujetsOf(t, t);
      expect(performance.now() - t0, mot).toBeLessThan(500);
    }
    for (const t of ["Panne d'électricité à Saint-Leu : les ascenseurs à l'arrêt", "Une panne prive 3 000 foyers de courant", "Saint-Louis : station de pompage en panne", "Les Avirons : la panne proviendrait d'un défaut de communication"]) expect(sujetsOf(t, t), t).toContain("eau");
  });

  it("says « mobilisé » of people in a protest only, whoever writes it (17/12/2026)", () => {
    // Built for this test: people and means at work, in a medium's headline.
    for (const t of [
      "Incendie au Maïdo : 80 pompiers mobilisés", "Cyclone : les équipes d'EDF mobilisées toute la nuit", "Les acteurs du logement mobilisés à Saint-Pierre",
      "La Croix-Rouge se mobilise après les inondations", "Marmailles et bénévoles mobilisés sur la plage de l'Hermitage", "Mobilisation des services de l'État après les pluies",
      "Un hélicoptère et deux équipes mobilisés au Piton des Neiges",
    ]) expect(sujetsOf(t, t), t).not.toContain("mobilisation");
    for (const t of [
      "Les enseignants se mobilisent jeudi", "Les parents d'élèves toujours mobilisés à La Possession", "Les soignants du CHU Sud restent mobilisés", "Les agents du Département mobilisés ce lundi",
      "Mobilisés devant la préfecture, les rhumiers demandent des comptes", "Le personnel de la clinique mobilisé contre les licenciements", "Mobilisation des agents du CHU contre les suppressions de postes",
      "Mobilisation du CHU contre les suppressions de postes", "Mobilisation des pompiers lundi", "Les agriculteurs en colère se mobilisent", "Vie chère : les Réunionnais se mobilisent samedi",
    ]) expect(sujetsOf(t, t), t).toContain("mobilisation");
  });

  let down: RegExp | undefined;
  // Hosts that answer 404: a site that answers, our read refused.
  let refused: RegExp | undefined;
  let asked: string[];
  beforeEach(() => {
    down = undefined;
    refused = undefined;
    asked = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      asked.push(`${new Headers(init?.headers).get("User-Agent")} ${url}`);
      if (refused?.test(new URL(url).hostname)) return new Response("", { status: 404 });
      const f = file(url);
      return f && !down?.test(url) ? new Response(fixture(f)) : new Response("", { status: 503 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("finds the communes a text names, by their places too, and not the common words that look like them", () => {
    expect(placesIn("Barrage filtrant au Tampon, au rond-point de Trois-Mares et à la Plaine des Cafres")).toEqual({
      communes: ["Le Tampon"],
      lieux: ["Trois Mares", "La Plaine des Cafres"],
    });
    expect(placesIn("Le Port reste calme ; à Gillot, les vols sont maintenus").communes).toEqual(["Le Port", "Sainte-Marie"]);
    expect(placesIn("Tollé à La Rivière : une micro-crèche incendiée").communes).toEqual(["Saint-Louis"]);
    // Not Le Port, not La Rivière des Galets as La Rivière, not Saint-Pierre-et-Miquelon, not La Source.
    expect(placesIn("le port de commerce, la rivière des Galets en crue, Saint-Pierre-et-Miquelon, à la source").communes).toEqual([]);
    expect(placesIn("SAINT-PAUL : la mairie communique").communes).toEqual(["Saint-Paul"]);
  });

  it("gives an article to the communes its headline opens on, and a place of two communes to the one the text names (21/11/2026)", () => {
    // « Bois de Nèfles » is at Saint-Paul and at Saint-Denis: the commune the text names decides; none named, both.
    expect(placesIn("Le quartier du Vauban, à Saint-Denis, accueille une structure médicale située rue Bois-de-Nèfles.").communes).toEqual(["Saint-Denis"]);
    expect(placesIn("Un homme a été victime d'un malaise à Bois de Nèfles, à Saint-Paul.").communes).toEqual(["Saint-Paul"]);
    expect(placesIn("Accident à Bois de Nèfles").communes).toEqual(expect.arrayContaining(["Saint-Paul", "Saint-Denis"]));
    // The headline's opening, before its colon: names of the island's places only.
    expect(communesEnTete("Saint-Denis : un nouveau centre médical pluridisciplinaire")).toEqual(["Saint-Denis"]);
    expect(communesEnTete("Saint-Pierre / Le Tampon : la route coupée")).toEqual(["Saint-Pierre", "Le Tampon"]);
    expect(communesEnTete("St-Pierre : la foire")).toEqual(["Saint-Pierre"]);
    expect(communesEnTete("L'Étang-Salé : la plage")).toEqual(["L'Étang-Salé"]);
    expect(communesEnTete("Saint-Gilles : la plage")).toEqual(["Saint-Paul"]);
    expect(communesEnTete("Grève à Saint-Paul : les écoles fermées")).toBeUndefined();
    expect(communesEnTete("Football : Saint-Denis gagne")).toBeUndefined();
    // In a feed: the commune of the first sentence alone, the headline opening on another, is not the article's.
    const item = (titre: string, description: string) => `<rss><channel><item><title>${titre}</title><link>https://example.org/a</link><pubDate>Sat, 21 Nov 2026 07:11:43 +0400</pubDate><description>${description}</description></item></channel></rss>`;
    const [vauban] = parseRss(item("Saint-Denis : un nouveau centre médical bientôt installé dans le quartier du Vauban", "Le quartier du Vauban devrait accueillir une offre de soins, comme à Saint-Paul l'an dernier."), "Freedom");
    expect(vauban.communes).toEqual(["Saint-Denis"]);
  });

  it("reads past a quote that opens the text to tell the island's news (Clicanoo, 23/11/2026)", () => {
    const item = (titre: string, description: string) => `<rss><channel><item><title>${titre}</title><link>https://www.clicanoo.re/article/politique/2026/11/23/a</link><pubDate>Mon, 23 Nov 2026 19:11:08 +0400</pubDate><description>${description}</description></item></channel></rss>`;
    // A headline without a place, a first sentence quoting someone: the sentence after it says the island's council.
    const [meren] = parseRss(item("MEREN : un élu répond aux accusations de « vol d'eau » et interpelle sur les réseaux hydrauliques de l'Est",
      "« Il faut faire de la pédagogie sur ce dossier. » Interrogé ce lundi 23 novembre, le vice-président du Département délégué à l'eau entend dissiper les malentendus."), "Clicanoo");
    expect(meren?.titre).toMatch(/^MEREN/);
    // What is shown of it stays its first sentence, the quote.
    expect(meren?.resume).toBe("« Il faut faire de la pédagogie sur ce dossier.");
    // A quote that says the island tells it, whatever follows.
    expect(parseRss(item("Un appel aux élus", "« La Réunion mérite mieux que ces querelles. » Le texte circule depuis samedi."), "Clicanoo")).toHaveLength(1);
    // France's news stays out, whatever follows its quote.
    expect(parseRss(item("Des jeunes dénoncent le « permis de tuer » dans l'hémicycle, à l'invitation d'un député",
      "« Assassinés par la République. » Samedi, six jeunes militants se sont filmés dans l'hémicycle désert de l'Assemblée nationale."), "Clicanoo")).toEqual([]);
  });

  it("reads the feeds: titles, times with their offset, first sentences, and leaves out a radio's games", () => {
    const freedom = parseRss(fixture("freedom.xml"), "Freedom", /jeux|podcast|actus radio/i);
    expect(freedom.some((i) => /Freedo Quotidien/.test(i.titre))).toBe(false);
    const police = freedom.find((i) => i.titre.startsWith("Manifestations à la Réunion : la police nationale"))!;
    expect(police.publie).toBe("2026-10-24T06:24:56.000Z");
    expect(police.sujets).toContain("mobilisation");
    expect(police.resume!.length).toBeLessThanOrEqual(220);

    const imaz = parseNewsSitemap(fixture("imaz_news.xml"), "Imaz Press", /\/france-monde\//);
    // Imaz Press encodes its titles twice; its France-monde section is left out.
    expect(imaz.find((i) => i.lien.endsWith("plaine-des-palmistes-cise-eau-qualite"))!.titre).toBe("Plaine des Palmistes : la Cise alerte sur la qualité de l'eau, plusieurs citernes installées");
    expect(imaz.some((i) => i.lien.includes("/france-monde/"))).toBe(false);

    const pref = parsePrefecture(fixture("prefecture.html"));
    expect(pref[0]).toMatchObject({ titre: "Violences urbaines : bilan de la nuit", heure: false, lien: "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Violences-urbaines-bilan-de-la-nuit" });
    expect(quand(pref[0], NOW)).toBe("aujourd'hui");
    expect(firstSentence("Dès 6 heures, une convergence des mouvements appelle à la mobilisation. Puis la suite.")).toBe("Dès 6 heures, une convergence des mouvements appelle à la mobilisation.");
    // A section in capitals before the text, left out; acronyms that start it kept (06/11/2026).
    expect(sansRubrique("LIBRE EXPRESSION Sous le bruit généré par la crise.")).toBe("Sous le bruit généré par la crise.");
    expect(sansRubrique("KWAFÉ ZORDI Alors que la grève se poursuit.")).toBe("Alors que la grève se poursuit.");
    for (const t of ["EDF Réunion annonce une coupure.", "CGTR FO Les syndicats appellent à la grève.", "CINOR La collecte reprend.", "Le CHU de La Réunion recrute."]) expect(sansRubrique(t)).toBe(t);
  });

  it("keeps the island's news only: not France's or the world's, even when they name a place of the island in passing", async () => {
    // Freedom and Clicanoo on 29/10/2026 at 10:14 in La Réunion: their feeds mix the island's news with France's and the world's.
    const has = (list: Info[], t: string) => list.some((i) => i.titre.startsWith(t));
    const freedom = parseRss(fixture("freedom-2026-10-29.xml"), "Freedom", /jeux|podcast|actus radio/i);
    // Shown on the home page under « Saint-Benoît » for a press conference « tenue à Saint-Benoit » in its first sentence: France's news.
    expect(has(freedom, "Loi « Casseurs-payeurs »")).toBe(false);
    // The races of Auteuil.
    expect(has(freedom, "Quinté+")).toBe(false);
    for (const t of ["Le Tampon : budget", "Sainte-Marie : « Sortez le rose", "AVC à La Réunion", "Église de Champ-Borne", "Blindés Centaure", "Devis, factures"]) expect(has(freedom, t), t).toBe(true);
    // Filed under the CCIR and « Collectivités »: its day of the island's businesses, kept. Saint-Pierre is named only
    // further on than its first sentence, the only text kept: not put under Saint-Pierre.
    expect(freedom.find((i) => i.titre.startsWith("Rentrer du travail"))!.communes).toEqual([]);

    const clicanoo = parseRss(fixture("clicanoo-2026-10-29.xml"), "Clicanoo");
    // The world's, and France's: the presidents of the universities, La Réunion's among them further on.
    for (const t of ["Netanyahou", "Ballon d’or", "Universités en crise"]) expect(has(clicanoo, t), t).toBe(false);
    // A place of the island in the text, words of the island in the headline (« Kréol », « péï »), a place in the headline.
    for (const t of ["Planch'Alizés", "Big Morel", "La victoire de Lula", "Grande Anse"]) expect(has(clicanoo, t), t).toBe(true);

    // Headlines alone (sitemaps, Le Quotidien's home page), the medium's section being the island's.
    expect(local("Loi « casseurs-payeurs » : le Sénat vote la saisie des aides sociales et durcit les sanctions", "", true)).toBe(false);
    expect(local("A Madagascar, un hommage inattendu à Johnny émeut sa fille Laura Smet", "", true)).toBe(false);
    expect(local("Région : la journée international de la langue et de la culture", "", true)).toBe(true);
    expect(local("Deux étudiantes réunionnaises décrochent une bourse nationale", "", true)).toBe(true);
    expect(local("Charte la kominoté biling kréol rényoné-fransé : Le Territoire de l’Ouest devient une collectivit…", "", true)).toBe(true);
    expect(local("Salon de l'emploi et de la formation dès demain : 2 500 opportunités pour passer à l'action", "", true)).toBe(true);
    // France's headline, but the first sentence says La Réunion itself.
    expect(local("Longboard : Alice Lemoigne décroche un troisième titre mondial", "La Réunionnaise Alice Lemoigne a une nouvelle fois fait parler son talent sur la scène internationale.")).toBe(true);
    // « la réunion » is a meeting; with neither a place nor a section, left out.
    expect(local("Une réunion publique sur le budget", "Les habitants sont invités à la réunion de ce soir.")).toBe(false);

    // All the media of 24/10: Témoignages without its world section nor the day's paper in PDF, Clicanoo without Trappes.
    const { infos } = (await fil(cache(), NOW)).value;
    const all = infos.map((i) => i.titre);
    for (const t of ["Témoignages n°", "Trump-Poutine-XI", "L'Assemblée nationale rejette", "Fusillade de Trappes", "Jordanie :"]) expect(all.some((x) => x.startsWith(t)), t).toBe(false);
    for (const m of ["Témoignages", "Clicanoo", "Parallèle Sud", "Le Quotidien"]) expect(infos.some((i) => i.media === m || i.aussi?.some((a) => a.media === m)), m).toBe(true);
    // Témoignages read again with its newsroom's written agreement of 06/11/2026: asked, and named as read.
    expect(SUSPENDUS.size).toBe(0);
    expect(asked.some((a) => a.includes("temoignages"))).toBe(true);
    for (const t of [SOURCES.medias.nom, SOURCES.medias.attribution, COUVERTURE]) expect(t).toMatch(/Témoignages/);
    expect(LUS.map((m) => m.media)).toEqual(["Clicanoo", "Le Quotidien", "Imaz Press", "Freedom", "Parallèle Sud", "Témoignages"]);
  });

  it("reads Le Quotidien's home page: the titles, the day of each, the time only when given to the minute", () => {
    // Its home page on Sunday 25/10/2026 at 15:46 in La Réunion.
    const at = new Date("2026-10-25T11:46:16Z");
    const list = parseQuotidien(fixture("quotidien.html"), at);
    const find = (t: string) => list.find((i) => i.titre.startsWith(t))!;
    // « il y a 41 minutes »: the time.
    expect(find("Saint-André : au Velli, Marie Grondin")).toMatchObject({ media: "Le Quotidien", publie: "2026-10-25T11:05:16.000Z", heure: true, communes: ["Saint-André"] });
    expect(quand(find("Saint-André : au Velli"), at)).toBe("aujourd'hui à 15:05");
    expect(find("Saint-André : au Velli").lien).toBe("https://www.lequotidien.re/article/culture/2026/10/25/saint-andre-au-velli-marie-grondin-fait-vivre-la-cuisine-creole-entre-tradition-et-modernite");
    // « il y a 1 heure », « il y a 22 heures »: the order, the day only.
    expect(find("Facturation électronique à La Réunion")).toMatchObject({ publie: "2026-10-25T10:46:16.000Z", heure: false });
    expect(quand(find("La Rivière des Galets : un enfant de 5 ans"), at)).toBe("hier");
    // No time on the page: the day of its address, at noon.
    expect(find("Braconnage dans la réserve naturelle")).toMatchObject({ publie: "2026-10-23T08:00:00.000Z", heure: false });
    // In the answer, the day alone when the source gives no time, never ours: the time when it gives it.
    expect(infoRow(find("Facturation électronique à La Réunion"), at).publie).toBe("2026-10-25");
    expect(infoRow(find("Braconnage dans la réserve naturelle"), at).publie).toBe("2026-10-23");
    expect(infoRow(find("Saint-André : au Velli"), at).publie).toBe("2026-10-25T11:05:16.000Z");
    // Taken back as its noon for the comparisons, not after now.
    expect(instant("2026-10-23", at)).toBe("2026-10-23T08:00:00.000Z");
    expect(instant("2026-10-25", new Date("2026-10-25T03:00:00Z"))).toBe("2026-10-25T03:00:00.000Z");
    expect(instant("2026-10-25T11:05:16.000Z", at)).toBe("2026-10-25T11:05:16.000Z");
    // The whole title, not the one the page cuts, nor its « Article : » label; no France-monde, no readers' letters.
    expect(find("Grand Raid : «Judicaël").titre).toBe("Grand Raid : «Judicaël peut faire encore mieux!»");
    expect(list.some((i) => /^Article\b|\.\.\.$/.test(i.titre))).toBe(false);
    expect(list.some((i) => /national-et-international|courrier-des-lecteurs/.test(i.lien))).toBe(false);
    expect(new Set(list.map((i) => i.lien)).size).toBe(list.length);
  });

  it("reads a live blog, its Paris times turned into La Réunion's, and the communes its headline and first sentence name", () => {
    const live = parseImazLive(fixture("imaz_live.html"), "https://imazpress.com/live", NOW);
    // Stamped 09:33 in Paris: 11:33 in La Réunion, « À 11 heures, une vingtaine de personnes rassemblées ».
    expect(live[0]).toMatchObject({ publie: "2026-10-24T07:33:00.000Z", direct: true, communes: ["Saint-Denis"] });
    expect(quand(live[0], NOW)).toBe("aujourd'hui à 11:33");
    expect(live.some((i) => /^Bonjour/.test(i.titre))).toBe(false);
    const gathering = live.find((i) => i.titre.startsWith("Plusieurs rassemblements annoncés"))!;
    // Its first sentence names Sainte-Marie; Saint-Pierre, Le Port and Sainte-Suzanne come further on, in text not kept.
    expect(gathering.communes).toEqual(["Sainte-Marie"]);
    expect(gathering).not.toHaveProperty("extraits");
    // After the change of time in Paris (25/10, UTC+1), the same stamp is an hour later in UTC.
    const winter = parseImazLive(fixture("imaz_live.html"), "https://imazpress.com/live", new Date("2026-10-26T09:05:00Z"));
    expect(winter[0].publie).toBe("2026-10-26T08:33:00.000Z");
  });

  it("tells one story once, with the other media that told it", () => {
    const at = (h: number) => new Date(Date.UTC(2026, 9, 24, h)).toISOString();
    const base = { heure: true, communes: [], lieux: [], sujets: [] };
    const list: Info[] = [
      { ...base, titre: "Violences urbaines : 400 policiers et gendarmes mobilisés la nuit dernière", media: "Imaz Press", lien: "a", publie: at(5) },
      { ...base, titre: "Violences urbaines : plus de 400 policiers et gendarmes mobilisés cette nuit", media: "Freedom", lien: "b", publie: at(4) },
      { ...base, titre: "Octobre rose au CHU Nord", media: "Freedom", lien: "c", publie: at(6) },
    ];
    const out = merge(list);
    expect(out.map((i) => i.lien)).toEqual(["c", "b"]);
    expect(out[1].aussi).toEqual([{ media: "Imaz Press", lien: "a" }]);
  });

  it("answers for a commune with what the media say of it in a headline or a first sentence, and the live blog of the island", async () => {
    const c = cache();
    const m = body(await actualites(c, "Sainte-Marie", undefined, undefined, NOW));
    expect(m.resume).toMatch(/^2 informations des dernières 24 h mentionnent Sainte-Marie\./);
    // The headlines only, a capital at the head of the sentence (06/11/2026: 1 344 to 1 381 characters with the first
    // sentences). The first sentence quoted, the only text kept when it names the commune, stays in the fields.
    expect(m.resume).toMatch(/mentionnent Sainte-Marie\. Aujourd'hui \(Le Quotidien\) : « Grand Raid : Sainte-Marie célèbre Judicaël Sautron, quatrième de la Diagonale des Fous »\u00a0; aujourd'hui à 09:35 \(Imaz Press, en direct\) : « Plusieurs rassemblements annoncés sur l'ensemble de l'île ce samedi »\. /);
    expect(m.resume).not.toContain("Dès 6 heures");
    expect(m.en_direct.find((r: { titre: string }) => r.titre.startsWith("Plusieurs rassemblements")).resume).toMatch(/^Dès 6 heures, une convergence des mouvements/);
    expect(m.resume).toMatch(/En direct sur l'île, aujourd'hui à 11:33 \(Imaz Press, en direct\)/);
    const duparc = m.en_direct.find((r: { titre: string }) => r.titre.startsWith("Plusieurs rassemblements annoncés"));
    expect(duparc.mentionne_le_lieu).toBe(true);
    expect(duparc).not.toHaveProperty("ce_qui_est_dit_du_lieu");
    // Saint-Pierre is named past the first sentence only (the festival cancelled, the gathering at Canabady): not found.
    const b = body(await actualites(c, "Saint-Pierre", undefined, undefined, NOW));
    expect(b.resume).toMatch(/^Aucune information des médias lus ne mentionne Saint-Pierre depuis hier à 12:05\./);
    expect(JSON.stringify(b)).not.toMatch(/Canabady|Mizik O Marmay/);
    expect(b.prefecture[0].titre).toBe("Violences urbaines : bilan de la nuit");
    // Every medium is read with the site's name; one request each, and the live blog.
    expect(asked.every((a) => a.startsWith("rundata.re (+https://rundata.re/a-propos#lecteur; contact@rundata.re) "))).toBe(true);
    expect(asked.length).toBeLessThanOrEqual(12);
    // Le Quotidien: its home page, once.
    expect(asked.filter((a) => a.endsWith(" https://www.lequotidien.re/"))).toHaveLength(1);
  });

  it("asks the prefecture's list one event in three, its copy kept as it is in between, a failure too", async () => {
    const prefecture = () => asked.filter((a) => a.includes("reunion.gouv.fr")).length;
    const at = (min: number) => new Date(NOW.getTime() + min * 60_000 + 2_000);
    const first = await lire(at(0));
    expect([prefecture(), first.prefecture[0].titre, first.prefectureLue]).toEqual([1, "Violences urbaines : bilan de la nuit", at(0).toISOString()]);
    // 5 and 10 minutes later: the media again, not the prefecture; its list and the time it was read, kept.
    const five = await lire(at(5), { value: first, fetchedAt: at(0) });
    const ten = await lire(new Date(at(10).getTime() - 3_000), { value: five, fetchedAt: at(5) });
    expect([prefecture(), ten.prefecture, ten.prefectureLue]).toEqual([1, first.prefecture, first.prefectureLue]);
    expect(asked.filter((a) => a.includes("clicanoo"))).toHaveLength(3);
    // 15 minutes later, an event a few seconds earlier than the first's: asked again.
    down = /reunion\.gouv\.fr/;
    const fifteen = await lire(new Date(at(15).getTime() - 3_000), { value: ten, fetchedAt: at(10) });
    // Silent: the list read at the first event kept with its time, not emptied (a silent site is neither gone nor empty).
    expect([prefecture(), fifteen.prefecture, fifteen.indisponible, prefectureNonRelue(fifteen)]).toEqual([2, first.prefecture, [], at(0).toISOString()]);
    // And not asked again before its next turn.
    const twenty = await lire(at(20), { value: fifteen, fetchedAt: at(15) });
    expect([prefecture(), twenty.prefecture, prefectureNonRelue(twenty)]).toEqual([2, first.prefecture, at(0).toISOString()]);
    // A copy that does not say when (written before): asked.
    down = undefined;
    await lire(at(25), { value: { ...twenty, prefectureLue: undefined }, fetchedAt: at(20) });
    expect(prefecture()).toBe(3);
  });

  it("keeps the prefecture's last list two days at most when its site does not answer", async () => {
    const later = (h: number) => new Date(NOW.getTime() + h * 3600_000);
    const first = await lire(NOW);
    down = /reunion\.gouv\.fr/;
    const day = await lire(later(47), { value: first, fetchedAt: NOW });
    expect([day.prefecture, day.indisponible, prefectureNonRelue(day)]).toEqual([first.prefecture, [], NOW.toISOString()]);
    const gone = await lire(later(48), { value: day, fetchedAt: later(47) });
    expect([gone.prefecture, gone.indisponible, gone.prefectureReussie]).toEqual([[], ["Préfecture"], undefined]);
    // A copy written before prefectureReussie: the time it was asked, unless the prefecture was said silent then.
    expect((await lire(later(1), { value: { ...first, prefectureReussie: undefined }, fetchedAt: NOW })).prefectureReussie).toBe(NOW.toISOString());
    expect((await lire(later(1), { value: { ...gone, prefectureLue: NOW.toISOString() }, fetchedAt: NOW })).prefectureReussie).toBeUndefined();
    // A page served as 200 without its list is not an empty list: the last one kept.
    down = undefined;
    vi.stubGlobal("fetch", async (url: string) => new Response(url.includes("reunion.gouv.fr") ? "<html>maintenance</html>" : fixture(file(url) ?? "clicanoo.xml")));
    expect((await lire(later(1), { value: first, fetchedAt: NOW })).prefecture).toEqual(first.prefecture);
  });

  it("reads, in the Worker, the collector's copy of the prefecture's list, never its site", async () => {
    const list = parsePrefecture(fixture("prefecture.html"));
    let stored: copie.Copie | null = { liste: list, lu_le: new Date(NOW.getTime() - 10 * 60_000).toISOString() };
    dansLeWorker({ [copie.KV_KEY]: async () => stored });
    try {
      const first = await lire(NOW);
      expect([first.prefecture, first.prefectureReussie, prefectureNonRelue(first)]).toEqual([list.slice(0, 6), stored.lu_le, undefined]);
      // The collector silent: its copy not renewed, said with its time once it is 40 minutes older than the last ask.
      const later = new Date(NOW.getTime() + 35 * 60_000);
      const late = await lire(later, { value: first, fetchedAt: NOW });
      expect([late.prefecture, prefectureNonRelue(late)]).toEqual([first.prefecture, stored.lu_le]);
      // No copy in the store: the last list kept, as for a silent site.
      const at = stored.lu_le;
      stored = null;
      const none = await lire(new Date(later.getTime() + 15 * 60_000), { value: late, fetchedAt: later });
      expect([none.prefecture, none.indisponible, prefectureNonRelue(none)]).toEqual([first.prefecture, [], at]);
      expect(asked.filter((a) => a.includes("reunion.gouv.fr"))).toEqual([]);
    } finally {
      horsWorker();
    }
  });

  it("says only when the collector's copy was read once it is not renewed, our machine being maybe the one down", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    dansLeWorker({ [copie.KV_KEY]: async () => ({ liste: parsePrefecture(fixture("prefecture.html")), lu_le: new Date(NOW.getTime() - 10 * 60_000).toISOString() }) });
    try {
      await fil(c, NOW);
      t += 50 * 60_000;
      const now = new Date(t);
      const said = "Dernière lecture du site de la préfecture : le 24/10 à 11:55.";
      expect(body(await actualites(c, undefined, undefined, undefined, now)).prefecture_injoignable).toBe(said);
      expect((await buildActualites(c, now)).prefecture_injoignable).toEqual({ texte: said, site: "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse" });
      expect(asked.filter((a) => a.includes("reunion.gouv.fr"))).toEqual([]);
    } finally {
      horsWorker();
    }
  });

  it("says the prefecture's list kept with the time it was read, in the tool and on the page", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    await fil(c, NOW);
    down = /reunion\.gouv\.fr/;
    t += 20 * 60_000;
    const now = new Date(t);
    const b = body(await actualites(c, undefined, undefined, undefined, now));
    const said = "Lu le 24/10 à 12:05 : le site de la préfecture n'a pas répondu depuis. Ce qui suit peut avoir changé : voir son site.";
    expect([b.prefecture_injoignable, b.prefecture.length, b.indisponible]).toEqual([said, 3, undefined]);
    const html = actualitesPage("https://rundata.re", { value: await buildActualites(c, now), fetchedAt: now, stale: false }, now);
    expect(html).toContain('voir <a href="https://www.reunion.gouv.fr/Actualites/Communiques-de-presse" rel="noopener">son site</a>.</p>');
    expect(html).toContain("le site de la préfecture n");
  });

  it("says when nothing names a place, without saying nothing happens there", async () => {
    const { value, vide } = await withVide("actualites", () => actualites(cache(), "Cilaos", undefined, undefined, NOW));
    const b = body(value);
    // Counted as a question left without an answer (vide.ts).
    expect(vide).toBe(true);
    expect(b.resume).toMatch(/^Aucune information des médias lus ne mentionne Cilaos depuis hier à 12:05\./);
    expect(b.infos).toEqual([]);
    expect(b.a_savoir).toMatch(/ne prouve pas qu'il ne s'y passe rien/);
  });

  it("finds a place inside a commune first by its name, and a name the gazetteer lacks in the articles that say it", async () => {
    const item = (titre: string, resume: string, at: string, n: number) =>
      `<item><title>${titre}</title><link>https://freedom.fr/article-${n}/</link><pubDate>${new Date(at).toUTCString()}</pubDate>` +
      `<description><![CDATA[${resume}]]></description></item>`;
    const feed = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Free Dom</title>${[
      item("Saint-Paul : le conseil municipal vote son budget", "Le conseil municipal de Saint-Paul s'est réuni ce samedi matin.", "2026-10-24T07:55:00Z", 1),
      item("Incendie à Cambaie : fumées importantes dans le secteur", "Un incendie s'est déclaré ce samedi matin dans la zone de Cambaie.", "2026-10-24T07:40:00Z", 2),
      item("Circulation ralentie au rond-point de la Jardinerie", "À La Possession, les automobilistes sont invités à éviter le rond-point de la Jardinerie.", "2026-10-24T07:30:00Z", 3),
    ].join("")}</channel></rss>`;
    vi.stubGlobal("fetch", async (url: string) => (url.includes("freedom") ? new Response(feed) : new Response("", { status: 503 })));

    // In the gazetteer (OpenStreetMap's business zone): the commune's news, what names the place itself first.
    const cambaie = body(await actualites(cache(), "Cambaie", undefined, undefined, NOW));
    expect([cambaie.lieu.trouve, cambaie.lieu.commune]).toEqual(["Cambaie", "Saint-Paul"]);
    // The commune's said as such: the place is named only by what names it (Grand Coude, 06/11/2026). Their titles only.
    expect(cambaie.resume).toMatch(/^2 informations des dernières 24 h mentionnent Saint-Paul, la commune de Cambaie, dont 1 qui nomme Cambaie\. Aujourd'hui à 11:40 \(Freedom\) : « Incendie à Cambaie : fumées importantes dans le secteur »\u00a0; aujourd'hui à 11:55/);
    expect(cambaie.infos.map((r: { titre: string }) => r.titre.split(" ")[0])).toEqual(["Incendie", "Saint-Paul"]);
    // None names the place: the commune's only, never the place (Grand Coude, 06/11/2026: articles on Manapany and Vincendo).
    const nefles = body(await actualites(cache(), "Bois de Nèfles", undefined, undefined, NOW));
    expect(nefles.resume).toMatch(/^2 informations des dernières 24 h mentionnent Saint-Paul, la commune de Bois de Nèfles\. Aujourd'hui à 11:55 /);

    // Not in the gazetteer, but in an article: that article, said as found by its name only.
    const rondPoint = body(await actualites(cache(), "la Jardinerie", undefined, undefined, NOW));
    expect(rondPoint.lieu).toEqual({ demande: "la Jardinerie", trouve: null, note: NOM_SEUL });
    expect(rondPoint.resume).toMatch(/^1 information des dernières 24 h mentionne « la Jardinerie »\. Aujourd'hui à 11:30 \(Freedom\) : « Circulation ralentie/);
    expect(rondPoint.infos).toHaveLength(1);

    // Neither: unknown, as before.
    const none = await actualites(cache(), "Zorglubville", undefined, undefined, NOW);
    expect([none.isError, body(none).erreur]).toEqual([true, "Lieu introuvable à La Réunion : « Zorglubville »."]);
  });

  it("gives for a main road asked as a place the news that name the road, never the commune of a point of it", async () => {
    const item = (titre: string, at: string, n: number) =>
      `<item><title>${titre}</title><link>https://freedom.fr/route-${n}/</link><pubDate>${new Date(at).toUTCString()}</pubDate></item>`;
    const feed = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Free Dom</title>${[
      item("Saint-Leu : un mariage au temple du Piton", "2026-10-24T07:58:00Z", 1),
      item("Route des Tamarins : un accident ralentit la circulation vers Saint-Paul", "2026-10-24T07:50:00Z", 2),
      item("Sainte-Rose : la RN2 coupée après un éboulis", "2026-10-24T07:45:00Z", 3),
      item("Saint-Joseph : la RN 2002 refaite à neuf", "2026-10-24T07:44:00Z", 4),
      item("Le Tampon : la route des Plaines fermée cette nuit pour travaux", "2026-10-24T07:40:00Z", 5),
      item("Saint-Paul : travaux sur la route du Maïdo jusqu'à vendredi", "2026-10-24T07:35:00Z", 6),
      item("Cilaos : la RN5 en circulation alternée", "2026-10-24T07:30:00Z", 7),
    ].join("")}</channel></rss>`;
    const ALL = [...feed.matchAll(/<title>([^<]*)<\/title><link>/g)].map((m) => m[1]);
    vi.stubGlobal("fetch", async (url: string) => (url.includes("freedom") ? new Response(feed) : new Response("", { status: 503 })));
    const titles = async (lieu: string) => body(await actualites(cache(), lieu, undefined, undefined, NOW)).infos.map((r: { titre: string }) => ALL.indexOf(r.titre) + 1);

    // The route des Tamarins is in the gazetteer at a point in Saint-Leu: Saint-Leu's wedding is not news of the road.
    const tamarins = body(await actualites(cache(), "route des Tamarins", undefined, undefined, NOW));
    expect(tamarins.lieu.trouve).toBe("Route des Tamarins");
    expect(tamarins.resume).toMatch(/^1 information des dernières 24 h mentionne la route des Tamarins\. /);
    expect(await titles("route des Tamarins")).toEqual([2]);
    // A national road by its number, never another number that starts with it.
    expect(await titles("RN2")).toEqual([3]);
    // By the names the headlines use: the RN3 is the route des Plaines, the RN5 the route de Cilaos.
    expect(await titles("route des Plaines")).toEqual([5]);
    expect(await titles("la RN3")).toEqual([5]);
    expect(await titles("route de Cilaos")).toEqual([7]);
    // A road the gazetteer has only as a forest track: the road the headlines name.
    expect(await titles("route du Maïdo")).toEqual([6]);
  });

  it("gives the fixed speed cameras of the ministry's list with the roads, never the mobile checks", async () => {
    const sp = body(await actualites(cache(), "Saint-Pierre", "route", undefined, NOW));
    expect(sp.radars_fixes.resume).toBe("5 radars fixes à Saint-Pierre dans la liste du ministère de l'Intérieur (fichier du 30/12/2025), limités à 90\u00a0km/h et 110\u00a0km/h.");
    expect(sp.radars_fixes.radars).toHaveLength(5);
    // The type as the dataset's page defines it, word for word; the commune only, never the nearest place of the gazetteer.
    expect(sp.radars_fixes.radars[0]).toEqual({
      numero: expect.stringMatching(/^504\d\d$/),
      type: "ETT : radar vitesse fixe de nouvelle génération, doté de fonctionnalités plus avancées de détection des infractions pour contrôler les excès de vitesse ou franchissement",
      vitesse_max_kmh: 90,
      commune: "Saint-Pierre",
      mis_en_service: expect.stringMatching(/^\d\d\/\d\d\/20\d\d$/),
      carte: expect.stringMatching(/^https:\/\/www\.openstreetmap\.org\/\?mlat=-21\.\d+&mlon=55\.\d+/),
    });
    expect(sp.radars_fixes.a_savoir).toBe("Liste des radars fixes publiée par le ministère de l'Intérieur, fichier du 30/12/2025, mise à jour une fois par an : un radar installé depuis, ou absent du fichier, n'y figure pas. Les contrôles mobiles n'y sont pas.");
    expect(sp.sources.map((x: { source: string }) => x.source).join()).toContain("Radars fixes (ministère de l'Intérieur)");
    // A commune without one, said as the list says it; the island by commune; nothing on a question that is not about the roads.
    const cilaos = body(await actualites(cache(), "Cilaos", "radar", undefined, NOW)).radars_fixes;
    expect([cilaos.resume, "radars" in cilaos]).toEqual(["Aucun radar fixe à Cilaos dans la liste du ministère de l'Intérieur (fichier du 30/12/2025).", false]);
    expect(body(await actualites(cache(), "Saint-Leu", "route", undefined, NOW)).radars_fixes.resume).toBe("2 radars fixes à Saint-Leu dans la liste du ministère de l'Intérieur (fichier du 30/12/2025), limités à 80\u00a0km/h et 110\u00a0km/h.");
    const ile = body(await actualites(cache(), undefined, "circulation", undefined, NOW)).radars_fixes;
    expect([ile.resume, ile.par_commune[0]]).toEqual(["24 radars fixes à La Réunion dans la liste du ministère de l'Intérieur (fichier du 30/12/2025).", { commune: "Saint-Denis", nombre: 6, vitesses_max: ["70\u00a0km/h", "90\u00a0km/h"] }]);
    expect(body(await actualites(cache(), "Saint-Pierre", undefined, undefined, NOW)).radars_fixes).toBeUndefined();
  });

  it("filters by subject, and answers without the media that fail", async () => {
    down = /clicanoo|freedom/;
    const b = body(await actualites(cache(), undefined, "blocages", undefined, NOW));
    expect(b.resume).toMatch(/^\d+ informations \(manifestations et blocages\) des médias de La Réunion depuis 24 h/);
    expect(b.infos.every((r: { sujets?: string[] }) => r.sujets?.includes("mobilisation"))).toBe(true);
    expect(b.indisponible).toEqual(["Clicanoo", "Freedom"]);
    down = /./;
    expect((await actualites(cache(), undefined, undefined, undefined, NOW)).isError).toBe(true);
  });

  it("logs one line per medium that fails, at each reading, with the reason; nothing for the media read (27/11/2026)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      down = /temoignages|freedom/;
      await lire(NOW);
      const media = err.mock.calls.filter((c) => String(c[0]).startsWith("source medias_locaux"));
      expect(media).toEqual([
        ["source medias_locaux Freedom indisponible:", "medias_locaux: HTTP 503"],
        ["source medias_locaux Témoignages indisponible:", "medias_locaux: HTTP 503"],
      ]);
      err.mockClear();
      down = undefined;
      await lire(NOW);
      expect(err.mock.calls.filter((c) => String(c[0]).startsWith("source medias_locaux"))).toEqual([]);
    } finally {
      err.mockRestore();
    }
  });

  it("keeps the news of the last reading, with its time, when no medium answers and the prefecture does", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    const avant = (await fil(c, NOW)).value;
    expect(avant.infos.length).toBeGreaterThan(0);
    expect(avant.mediasLus).toBeUndefined();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // Two readings without them, 6 and 20 minutes later: still those of 12:05, and the prefecture's list read again.
      down = /^(?!.*reunion\.gouv\.fr)/;
      for (const min of [6, 20]) {
        t = NOW.getTime() + min * 60_000;
        const now = new Date(t);
        // Read by the scheduled event as by a question.
        const planifiee = (await SHARED.find((x) => x.key === "actualites:fil")!.build(c, now)) as Awaited<ReturnType<typeof lire>>;
        expect([planifiee.infos, planifiee.mediasLus]).toEqual([avant.infos, NOW.toISOString()]);
        const f = (await fil(c, now)).value;
        expect(f.infos).toEqual(avant.infos);
        expect(f.mediasLus).toBe(NOW.toISOString());
        expect(f.prefecture.length).toBeGreaterThan(0);
        const at = `à la dernière lecture (le 24/10 à 12:${min === 6 ? "11" : "25"})`;
        const lues = "Les titres des médias datent de la dernière lecture réussie, le 24/10 à 12:05.";
        const b = body(await actualites(c, undefined, undefined, undefined, now));
        expect(b.infos.length).toBeGreaterThan(0);
        expect(b.resume).toContain(at);
        expect(b.resume).toContain(lues);
        expect(b.informations_lues).toBe("24/10 12:05");
        const html = actualitesPage("https://rundata.re", { value: await buildActualites(c, now), fetchedAt: now, stale: false }, now);
        expect(html).toContain('id="news"');
        expect(html.replace(/&#39;/g, "'").replace(/\u00a0/g, " ")).toContain(lues);
      }
      // The home's tile says « mobilisation en cours » by the article's own time, not the copy's: over six hours after
      // the newest of them, the kept headlines are counted, none said to be going on.
      const newest = Math.max(...avant.infos.filter((i) => i.sujets.includes("mobilisation")).map((i) => Date.parse(i.publie)));
      for (const [after, said] of [[6 * 3600_000 - 60_000, true], [6 * 3600_000 + 60_000, false]] as const) {
        t = newest + after;
        const d = await buildActualites(c, new Date(t));
        expect(d.medias_lus).toBe(NOW.toISOString());
        expect(d.infos.length).toBeGreaterThan(0);
        expect(!!d.mobilisation).toBe(said);
        expect(actualitesLive({ value: d, fetchedAt: new Date(t), stale: false })!.valeur === "mobilisation en cours").toBe(said);
      }
      // They answer again: read, no time said any more.
      down = undefined;
      t += 6 * 60_000;
      const back = (await fil(c, new Date(t))).value;
      expect(back.infos.length).toBeGreaterThan(0);
      expect([back.mediasLus, back.indisponible]).toEqual([undefined, []]);
      down = /^(?!.*reunion\.gouv\.fr)/;
      // Three days later, none is recent enough: said as media that do not answer, as before.
      t += 73 * 3600_000;
      const late = (await fil(c, new Date(t))).value;
      expect([late.infos, late.mediasLus]).toEqual([[], undefined]);
    } finally {
      err.mockRestore();
    }
  });

  it("says the media that did not answer, and never « aucune information » when none of them answered", async () => {
    down = /^(?!.*reunion\.gouv\.fr)/;
    const b = body(await actualites(cache(), "Saint-Pierre", undefined, undefined, NOW));
    expect(b.resume).not.toMatch(/Aucune information/);
    expect(b.resume).toMatch(/Non lus cette fois : .*Clicanoo.*Freedom.*\. Leurs sites n'ont pas répondu à la dernière lecture \(le 24\/10 à 12:05\) : rundata.re ne sait pas ce qu'ils annoncent en ce moment\./);
    const html = actualitesPage("https://rundata.re", { value: await buildActualites(cache(), NOW), fetchedAt: NOW, stale: false }, NOW);
    expect(html).not.toContain("Aucune information des médias lus");
    expect(html).toMatch(/Non lus cette fois(\u00a0|&nbsp;| ): [^<]*Clicanoo/);
    expect(html).not.toContain("Ne répondent pas en ce moment");
  });

  // 01/12/2026: a medium whose site answers but whose read fails (a 404, a page of another shape) was said « n'a pas
  // répondu », as one that does not answer.
  it("says apart the media whose site answers but whose read fails, in the tool and on /actualites", async () => {
    refused = /clicanoo/;
    down = /freedom/;
    const b = body(await actualites(cache(), undefined, undefined, undefined, NOW));
    expect([b.indisponible, b.illisibles]).toEqual([["Clicanoo", "Freedom"], ["Clicanoo"]]);
    expect(b.resume).toContain("Non lus cette fois\u00a0: Clicanoo, Freedom. À la dernière lecture (le 24/10 à 12:05), sans réponse\u00a0: Freedom\u00a0; répond, mais rundata.re n'a pas pu le lire\u00a0: Clicanoo. rundata.re ne sait pas ce qu'ils annoncent en ce moment.");
    down = undefined;
    refused = /clicanoo|freedom/;
    const both = body(await actualites(cache(), undefined, undefined, undefined, NOW));
    expect(both.illisibles).toEqual(["Clicanoo", "Freedom"]);
    expect(both.resume).toContain("Non lus cette fois\u00a0: Clicanoo, Freedom. Leurs sites répondent, mais rundata.re n'a pas pu les lire à la dernière lecture (le 24/10 à 12:05)\u00a0: rundata.re ne sait pas ce qu'ils annoncent en ce moment.");
    refused = undefined;
    down = /clicanoo/;
    expect(body(await actualites(cache(), undefined, undefined, undefined, NOW)).resume).toContain("Non lus cette fois\u00a0: Clicanoo. Son site n'a pas répondu à la dernière lecture (le 24/10 à 12:05)\u00a0: rundata.re ne sait pas ce qu'il annonce en ce moment.");
    down = undefined;
    refused = /clicanoo|freedom/;
    const data = await buildActualites(cache(), NOW);
    expect(data.illisibles).toEqual(["Clicanoo", "Freedom"]);
    const html = actualitesPage("https://rundata.re", { value: data, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain("Leurs sites répondent, mais rundata.re n&#39;a pas pu les lire à la dernière lecture (le 24/10 à 12:05)");
    expect(html).not.toContain("n&#39;ont pas répondu");
  });

  it("gives on the page the same total as the tool, and says when the list keeps only the newest", async () => {
    const data = await buildActualites(cache(), NOW);
    const told = /^(\d+) informations? des médias de La Réunion depuis 24 h/.exec(body(await actualites(cache(), undefined, undefined, undefined, NOW)).resume);
    expect(told).not.toBeNull();
    expect(data.total).toBe(Number(told![1]));
    const html = actualitesPage("https://rundata.re", { value: data, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain(`<span class="big">${data.total}</span><p>informations des médias de l'île depuis 24 h`);
    // 26/10/2026: 103 in the tool, the page listing its 40 newest.
    const many = actualitesPage("https://rundata.re", { value: { ...data, total: 103 }, fetchedAt: NOW, stale: false }, NOW);
    expect(many).toContain(`<span class="big">103</span><p>informations des médias de l'île depuis 24 h\u00a0; les ${data.infos.length} plus récentes ci-dessous`);
  });

  it("makes a page of it, with the live blog first", async () => {
    const data = await buildActualites(cache(), NOW);
    expect(data.chaud).toBe(true);
    // The news the home's tile says under « mobilisation en cours »: of a mobilisation, the newest of the last six hours.
    expect((data.mobilisation as { sujets?: string[] } | undefined)?.sujets).toContain("mobilisation");
    const html = actualitesPage("https://rundata.re", { value: data, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain("<h1>Les actualités de La Réunion</h1>");
    expect(html).toContain("Le direct d'Imaz Press");
    expect(html).toContain('id="nf"');
    expect(html).toContain("Communiqués de la préfecture");
    // Le Quotidien gives neither a first sentence nor always an hour: the page does not promise them.
    expect(html).toContain("Le titre de chaque article, sa première phrase quand le média la donne, son média, les communes qu'il nomme et son heure (heure de La Réunion), ou son jour seulement quand le média ne donne pas l'heure.");
    expect(html).toContain("Titres des articles, avec leur première phrase quand le média la donne, et leur lien");
  });

  // What the feed keeps from the same pages, at each revision of actualites:fil (web/revisions.ts), the last one now.
  // A change that keeps something else (a link, a field, a medium, a filter) changes it: add its fingerprint here and
  // raise SOURCE_REVISION["actualites:fil"] (and RENDU_REVISION.actualites), so that the entry read by the old code is
  // read again after the deploy. A fixture changed alone: add its fingerprint and raise the number all the same.
  const FIL = ["b7e88ffb49a93884", "44c0eb346a5da96e", "95031bc5918208dd", "d177bf8851fdca3e", "e8416969f0a2d8cc", "3091f8c4c8a956ed", "257b273333650345", "69195050c2791723", "dcf1a479d2810ca3", "a79102468fde6006", "ea2fd4bd49be75b4", "e67521815e8d3c38", "f0c3ca5108027054", "39702ef46071dc7d", "6506703a95d80f3c", "a9e3b953338b7bb8", "0bef043421536b8b", "b214138caa423eb5", "6c7779c340d2cb0c", "773526a46c400a90"];

  it("keeps, from the same pages, what its revision says: one fingerprint per revision of actualites:fil", async () => {
    const { value } = await fil(cache(), NOW);
    // Since revision 14, with the subjects of a headline the pages of October do not have: what a court judged (Imaz Press, 17/12/2026).
    const juge = "Aéroport Roland-Garros : la manifestante interpellée écope de 10 mois d'emprisonnement avec sursis probatoire de deux ans";
    // Since revision 15, with two headlines filed by a part of a word (« panneaux », « les fêtes », 23/12/2026).
    const alcool = "De l’alcool à foison sur les affiches publicitaires à l’approche des fêtes : qu’en pensent les réunionnais ? Alors que les fêtes de fin d’année approchent, les panneaux publicitaires, eux, nous vendent des bons plans alcool.";
    const edf = "Météo de l’électricité : EDF Réunion annonce un réseau au vert jusqu’à samedi Bonne nouvelle à l’approche des fêtes de Noël.";
    // Since revision 16, with firefighters thanked for their night at work (Freedom, 27/12/2026).
    const pompiers = "Noël : le SDIS 974 salue la mobilisation des sapeurs-pompiers du secteur Nord-Est";
    // Since revision 17, with a call to face cyberattacks (Freedom, 31/12/2026).
    const cyber = "À l’aube de 2027, l’OCOI appelle à une mobilisation face à la recrudescence des cyberattaques dans l’océan Indien";
    // Since revision 18, with a protest's cause its lists did not have.
    const enseignants = "Mobilisation des parents contre le manque d'enseignants";
    // Since revision 19, with an insurance against riots (Imaz Press, 30/12/2026).
    const garantie = "Une nouvelle garantie émeute obligatoire dans les contrats d'assurance dès le 1er janvier";
    // Since revision 20, with people stuck in a lift (Freedom, 01/01/2027).
    const coinces = "Le Tampon : plusieurs personnes, dont un enfant de 4 ans, bloquées plus de 30 minutes dans un ascenseur ce 1er janvier";
    const now = createHash("sha256").update(JSON.stringify([value, sujetsOf(juge, juge), sujetsOf(alcool), sujetsOf(edf), sujetsOf(pompiers, pompiers), sujetsOf(cyber, cyber), sujetsOf(enseignants, enseignants), sujetsOf(garantie, garantie), sujetsOf(coinces, coinces)])).digest("hex").slice(0, 16);
    expect(FIL).toHaveLength(SOURCE_REVISION["actualites:fil"]);
    expect(new Set(FIL).size).toBe(FIL.length);
    expect(now, "ce que garde actualites:fil a changé : ajoute son empreinte à FIL et monte SOURCE_REVISION").toBe(FIL.at(-1));
  });

  it("after a deploy that raises its revision, reads the media once, then as usual", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(String(url));
      return new Response(fixture(file(String(url)) ?? "clicanoo.xml"));
    });
    try {
      const store = new MemoryStore();
      const at = (ms: number, version: string) => new Cache(store, () => NOW.getTime() + ms, true, undefined, version);
      const avant = (await fil(at(0, "1.0.0"), NOW)).value;
      const normal = asked.length;
      const { version, ...entry } = (await store.get("actualites:fil"))!;
      expect(version).toBe(`source-${SOURCE_REVISION["actualites:fil"]}`);
      // A minute later, the copy is of the revision before: one reading, no more, then the copy as usual.
      await store.put("actualites:fil", { ...entry, version: "source-0" });
      asked.length = 0;
      const now = new Date(NOW.getTime() + 60_000);
      const next = at(60_000, "2.0.0");
      expect((await fil(next, now)).value.infos.length).toBe(avant.infos.length);
      const once = asked.length;
      expect(once).toBeLessThanOrEqual(normal);
      // The prefecture's list is not due: not asked for the revision's sake.
      expect(asked.filter((u) => u.includes("reunion.gouv.fr"))).toEqual([]);
      await fil(next, now);
      await fil(at(60_000, "2.0.0"), now);
      expect(asked).toHaveLength(once);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
