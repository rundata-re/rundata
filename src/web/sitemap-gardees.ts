/**
 * The pages the search engines may index: the only list. A page of it is in the sitemap; any other is served with
 * « noindex, follow » (web/pages.ts `layout`), still online, linked and known to the tools. A new page is therefore out
 * until it has a line here. A young site with many pages of one model is judged as a whole, and a page only left out of
 * the sitemap stays in the engines' eyes.
 *
 * In it: the home page and the head pages, the 24 communes, a commune's water cuts where its distributor's notices are
 * read (a fixed state: never in one day and out the next with the cuts), and the trails, hikes, weather, waste collection
 * and children's pages people look for, with every page clicked in the results of Google (28 days) or Bing.
 * Out: the bus stops, a commune's elections and day, the events' pages, the past cyclones, the weather stations, and the
 * other trails, hikes and places. test/sitemap-liste.test.ts counts them.
 *
 * Listed here but out of the sitemap, and in noindex by their own page, while they are not open: /feux without its key,
 * /entreprises while it is not announced, /alertes before the alerts.
 */

/** The home page and the head pages. */
const TETE = [
  "/", "/a-propos", "/actualites", "/air", "/alerte-cyclone", "/alertes", "/antennes", "/application", "/associations",
  "/baignade", "/bornes", "/bus", "/calendrier", "/carburants", "/carte", "/chiffres", "/collecte", "/communes",
  "/conditions", "/confidentialite", "/coupures-eau", "/crues", "/cyclones", "/decheteries", "/defibrillateurs",
  "/eau", "/ecoles", "/ecoles-cyclone", "/electricite", "/emploi", "/en", "/enfants", "/entreprises", "/evenements", "/evenements/ce-week-end", "/evenements/concerts", "/feux",
  "/historique", "/kit-cyclone", "/marches-publics", "/mcp", "/mer", "/meteo", "/nouveautes", "/ouvrir-ses-donnees", "/peche",
  "/presse", "/publier", "/randonnees", "/secheresse", "/sentiers", "/sites-sans-reponse", "/sport", "/terrain",
  "/trafic", "/valeurs", "/velos", "/vigilance", "/volcan",
];

/** The 24 communes. */
const COMMUNES = [
  "bras-panon", "cilaos", "entre-deux", "l-etang-sale", "la-plaine-des-palmistes", "la-possession", "le-port",
  "le-tampon", "les-avirons", "les-trois-bassins", "petite-ile", "saint-andre", "saint-benoit", "saint-denis",
  "saint-joseph", "saint-leu", "saint-louis", "saint-paul", "saint-philippe", "saint-pierre", "sainte-marie",
  "sainte-rose", "sainte-suzanne", "salazie",
].map((x) => `/communes/${x}`);

/** A commune's water cuts, where its distributor's notices are read (web/coupures.ts avisLus, checked by the test). */
const COUPURES_EAU = [
  "bras-panon", "cilaos", "l-etang-sale", "la-plaine-des-palmistes", "la-possession", "le-port", "le-tampon", "les-avirons",
  "les-trois-bassins", "petite-ile", "saint-andre", "saint-benoit", "saint-denis", "saint-joseph", "saint-leu",
  "saint-louis", "saint-paul", "saint-philippe", "saint-pierre", "sainte-marie", "sainte-rose", "sainte-suzanne", "salazie",
].map((x) => `/coupures-eau/${x}`);

/** The waste collection of a commune: the TCO's five, the CIREST's five with calendars since 24/11/2026, the CINOR's three, the CASUD's four, the CIVIS's six. */
const COLLECTE = [
  "avirons", "bras-panon", "cilaos", "entre-deux", "l-etang-sale", "la-plaine-des-palmistes", "la-possession",
  "le-port", "le-tampon", "petite-ile", "saint-andre", "saint-benoit", "saint-denis", "saint-joseph", "saint-leu",
  "saint-louis", "saint-paul", "saint-philippe", "saint-pierre", "sainte-marie", "sainte-suzanne", "salazie",
  "trois-bassins",
].map((x) => `/collecte/${x}`);

/** The children's places of a commune. */
const ENFANTS = [
  "saint-andre", "saint-joseph", "saint-leu",
].map((x) => `/enfants/${x}`);

/** The weather of a place. */
const METEO = [
  "l-etang-sale", "la-possession", "maido", "piton-de-la-fournaise", "saint-benoit", "saint-gilles-les-bains",
  "saint-paul",
].map((x) => `/meteo/${x}`);

/** The hikes and their sectors. */
const RANDONNEES = [
  "boucle-de-la-pointe-des-cascades", "boucle-moulin-kader", "chemin-cremont", "gr-r2", "la-boucle-des-trous-blancs",
  "mafate", "pr25", "promenade-des-pitons", "salazie", "sentier-augustave", "sentier-bayonne",
  "sentier-botanique-de-la-providence", "sentier-botanique-de-mare-longue-petite-boucle", "sentier-cascade-blanche",
  "sentier-de-l-ecole-normale", "sentier-de-la-grande-jument", "sentier-du-cratere-dolomieu", "sentier-du-zebre",
  "sentier-jacky-inard",
].map((x) => `/randonnees/${x}`);

/** The ONF's trails. */
const SENTIERS = [
  "cayenne-roche-ancree", "chemin-de-la-riviere-des-remparts", "chemin-de-pecheur-du-grand-cap", "chemin-des-anglais",
  "chemins-des-casiers", "cilaos-bras-sec-par-bras-de-benjoin", "contre-allee-littorale",
  "parking-textor-piton-de-l-eau", "piste-de-l-opar", "piste-dfci-du-bioparc", "piste-du-chemin-du-rail",
  "route-forestiere-de-la-scierie-rf58", "route-forestiere-de-la-source-rf30",
  "route-forestiere-du-chalet-des-patres-rf49", "route-forestiere-du-puits-arabe-rf34", "sentier-berenice",
  "sentier-botanique-de-la-petite-plaine", "sentier-botanique-de-roche-merveilleuse", "sentier-col-de-bellevue",
  "sentier-d-ilet-alcipe-par-bois-de-sans-soucis", "sentier-d-interpretation-de-la-pointe-de-la-table",
  "sentier-d-interpretation-des-fougeres", "sentier-de-bras-plat-ancien-gr-r2",
  "sentier-de-decouverte-du-milieu-naturel-de-bellecombe", "sentier-de-diore", "sentier-de-duvernay",
  "sentier-de-l-eden-liberia", "sentier-de-la-bretagne", "sentier-de-la-cage-aux-lions",
  "sentier-de-la-onzieme-ligne", "sentier-de-montplaisir", "sentier-de-roche-verre-bouteille", "sentier-des-branles",
  "sentier-des-ouvriers", "sentier-des-ravenales", "sentier-des-trois-sources", "sentier-du-contrefort-de-la-scierie",
  "sentier-du-gite-de-bellecombe", "sentier-du-grand-bord", "sentier-du-pare-feu-1970",
  "sentier-du-petit-bras-bemale-bassin-la-noix", "sentier-francoise-francia", "sentier-jacky-inard",
  "sentier-littoral-de-saint-philippe", "sentier-mere-canal", "sentier-mollaret",
  "sentier-pedestre-de-la-coulee-verte", "sentier-piton-fougeres", "sentier-quai-de-sardines-sentier-des-pecheurs",
  "tour-du-rond",
].map((x) => `/sentiers/${x}`);

const GARDEES = new Set([...TETE, ...COMMUNES, ...COUPURES_EAU, ...COLLECTE, ...ENFANTS, ...METEO, ...RANDONNEES, ...SENTIERS]);

/** How many pages the list holds. */
export const NOMBRE = GARDEES.size;

/** Whether a page of the site is one of the list: in the sitemap and indexable, the others in noindex (pages.ts `layout`). */
export const gardee = (path: string) => GARDEES.has(path);
