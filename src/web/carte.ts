/**
 * /carte: the island's layers on one map, to see them together and what crosses (the user, 31/10/2026: curiosity and the
 * crossing of data, not speed; the sections' own pages stay the way to find a defibrillator fast). The island's map
 * that zooms (carte-zoom.ts), with the IGN's backgrounds; under it, the common legend, a line per layer ticked, and the
 * list of layers by theme; then « Couches affichées », a block per layer ticked: what it shows, its nature and time, its
 * precision, its source and licence, its count, a source's silence, its page and its file. Each layer's file
 * (couches.ts) is asked only when its box is ticked, then drawn by the page's script in its own group, in a fixed order
 * of drawing: the rain under the land's lines, the closed trails, then the points, the stations' figures on top. Every
 * point has the bubble of every map (carte-points.ts), its link the layer's page. Above the map, the views (VUES): each
 * ticks its layers, frames the map and picks its background at once, and has its own address (`/carte#volcan`); a box
 * ticked by hand leaves the view, and the boxes ticked go in the address (`#c=pluie,rivieres`), so that what is shown
 * can be shared. Without a script, the map alone, and the pages.
 *
 * The map is edge to edge, on the sea's colour, its buttons over the sea: above and under it on a phone, at its sides on
 * a wide screen, never over the island. Over it, the views as cards (the user's choice of 24/11/2026, « Passer à C »):
 * each with a small map of the island, the place it frames drawn on it, its name, and a line of what it shows now, the
 * figure of a live layer from its copy (couches.ts, resume), or what a fixed list holds; a layer without a fresh copy
 * leaves its line empty. On a phone the cards slide sideways, one seen and the next one showing; on a wide screen the
 * six hold on a line. The small maps draw the map's own outline (`#isl`), nothing more to load. On the map, a blue ring around each station that measured rain in its last hour, which pulses unless the
 * phone asks for less motion: the rings are a layer of their own over the map, only its opacity moving, which the
 * browser does without drawing the map again.
 *
 * The words are the ones validated of 31/10/2026: the page's title, description, heading and lead, the layers' themes in the menu,
 * « en direct » allowed where a layer is measured live, never « en temps réel ».
 */
import island from "../places/island.json" with { type: "json" };
import { MAX_ZOOM } from "./carte-zoom.js";
import { COUCHE_PATH, COUCHES, type Couche, type Nature, type Precision, RESUME_PATH, type Theme } from "./couches.js";
import type { Alerte } from "./data.js";
import { ACCES, crumbBar, crumbs, webPage } from "./domains.js";
import { brut, html, type Html } from "./html.js";
import { FOND_ZOOM, H, islandMap, project, W, zoomIsland } from "./map.js";
import { VENT_DE, ventDe } from "./meteo-carte.js";
import { RAIN_SCALE } from "./pluie-couleurs.js";
import { anchorId, layout } from "./pages.js";
import { CLASSES, ILE_H, ILE_W, MARGE } from "./pluie-radar.js";
import { VITESSES } from "./carte-style.js";
import { COMMUNES } from "./commune.js";
import { communePath as enfantsPath } from "./enfants.js";
import { CURSEUR_PAGE, curseurBar, curseurConf } from "./carte-curseur.js";
import { pleinEcran } from "./plein-ecran.js";
import { trous } from "./carte-anneaux.js";
import * as velo from "../vie/velo.js";
import * as geovelo from "../vie/velo-geovelo.js";
import * as vitesses from "../vie/vitesses.js";
import { script } from "./scripts-declares.js";

export const PATH = "/carte";

/** The page's words, the validated ones. */
export const MOTS = {
  title: "Carte de La Réunion (974) : croisez les données publiques",
  description: "La Réunion en direct sur une même carte : pluie au radar, stations météo, rivières, séismes, sentiers fermés, défibrillateurs… Source et heure de chaque couche.",
  h1: "La Réunion, couche par couche",
  accroche:
    "Cochez des couches pour les voir ensemble sur la même carte, et repérer ce qui se croise : la pluie au radar et la hauteur des rivières, les séismes et les sentiers fermés… Chacune dit ce qu'elle montre, d'où elle vient et de quelle heure date sa donnée.",
  vite: "Pour trouver vite un défibrillateur ou une borne libre, chaque couche a sa page : le lien est dans son panneau et dans chaque bulle.",
  couches: "Couches",
  vues: "Vues",
  affichees: "Couches affichées",
  aucune: "Cochez une couche pour la voir sur la carte.",
  sansScript: "Les couches s'affichent avec JavaScript. Chacune a aussi sa page :",
  themes: { meteo: "Météo", nature: "Nature", secours: "Secours", deplacements: "Se déplacer", sortir: "Sortir" } satisfies Record<Theme, string>,
  enfants: "Avec les enfants",
  natures: { mesure: "Mesure", prevision: "Prévision", estimation: "Estimation", fixe: "Fixe", annonce: "Annonce" } satisfies Record<Nature, string>,
  precisions: {
    adresse: "Position : l'objet lui-même, à quelques mètres près.",
    lieu: "Position : un lieu proche, à quelques centaines de mètres près.",
    commune: "Position : la commune seulement, pas l'adresse.",
  } satisfies Record<Precision, string>,
  telecharger: (licence: string) => `Télécharger cette couche (JSON, ${licence})`,
  voir: (rubrique: string) => `Voir la page ${rubrique}\u00a0→`,
  // The script's words: {o} the source's organisation, {h} a time.
  ancienne: "Dernière lecture de {o} : {h}. La carte montre celle-là.",
  echec: "La lecture de {o} a échoué : la couche n'est pas affichée.",
  bornesSansEtat: "L'état des bornes n'a pas pu être lu : la carte montre la liste des bornes, sans dire lesquelles sont libres.",
  chargement: "Chargement…",
  fixe: "Liste fixe, lue dans la source le {d}.",
  mesure: "Mesure de {m}, lue à {h}.",
  lu: "Lue à {h}.",
  annonce: "Annonce de {o}, lue à {h}.",
  surLaCarte: "{n} sur la carte.",
  maj: ", données mises à jour le {d} à {h}, sans modification",
  radarMalVu: "zones que le radar voit mal",
  // The views' cards: the live line of four (none, one, many; {n} the figure, in bold), the time of their copy over the
  // cards, and the line of the two fixed lists.
  direct: "En direct",
  enDirect: {
    stations: ["aucune station sous la pluie", "{n} station sous la pluie", "{n} stations sous la pluie"],
    rivieres: ["aucune rivière en hausse", "{n} rivière en hausse", "{n} rivières en hausse"],
    sentiers: ["aucun sentier fermé", "{n} sentier fermé", "{n} sentiers fermés"],
    seismes: ["aucun séisme en 7\u00a0jours", "{n} séisme en 7\u00a0jours", "{n} séismes en 7\u00a0jours"],
  },
  // The bike lanes' and the speeds' last words in the legend and the list.
  sansEtat: "sans l'état du jour",
  vitessesDu: "mise à jour d'août 2024",
  // A fixed list's chip: the date of its data when its producer gives one, else the day rundata.re read it (« liste du
  // 03/11 » was taken for the data's date: Vitesses are of August 2024).
  datesDonnees: { vitesses: "mise à jour d'août 2024", canyons: "inventaire sans date", marmailles: "tracés sans date" } as Record<string, string>,
  // The stations' line of the legend, when rings show where it rained.
  cercles: "cercle bleu\u00a0: pluie mesurée dans l'heure",
};

/** The line of each view's card: a live figure (MOTS.enDirect), or the words of a fixed list. */
export const LIGNE_VUE: Record<string, { direct: keyof typeof MOTS.enDirect } | { fixe: string }> = {
  meteo: { direct: "stations" },
  "pluie-rivieres": { direct: "rivieres" },
  volcan: { direct: "seismes" },
  rando: { direct: "sentiers" },
  enfants: { fixe: "aires de jeux, parcs, musées, piscines" },
  defibrillateurs: { fixe: "déclarés dans Géo'DAE" },
};

/** What each layer shows (panel, line 2), its page's name in the site's menu, and its words in the bubble and legend. */
interface Dit {
  montre: string;
  /** Without its copy (the charging stations' state). */
  montreSans?: string;
  rubrique: string;
  /** The source, short, in the bubble's third line. */
  court: string;
  /** Its objects counted: one, many. */
  unite: [string, string];
  /** The organisation named when the source is silent. */
  organisme: string;
  /** Pages to read before going, linked in the panel after its page's. */
  liens?: [string, string][];
}

const DIT: Record<string, Dit> = {
  stations: {
    montre: "La dernière mesure de chaque station de Météo-France : la température, le vent, et la pluie tombée en une heure. Chaque station a son heure : une station en retard est grisée.",
    rubrique: "Météo", court: "Météo-France", unite: ["station", "stations"], organisme: "Météo-France",
  },
  pluie: {
    montre: "La pluie estimée par le radar de Météo-France, sur une grille d'environ 550 m, une nouvelle image toutes les 5 minutes. Hachures : zones que le radar voit mal, où la pluie peut être manquée.",
    rubrique: "Météo", court: "Radar de Météo-France", unite: ["image", "images"], organisme: "Météo-France",
  },
  rivieres: {
    montre: "La hauteur d'eau à chaque station de mesure des rivières, et si elle monte, baisse ou reste stable, à l'heure de sa dernière mesure.",
    rubrique: "Crues", court: "© VIGICRUES", unite: ["station", "stations"], organisme: "Vigicrues",
  },
  seismes: {
    montre: "Les séismes localisés par l'Observatoire volcanologique du Piton de la Fournaise (OVPF-IPGP) depuis 7 jours. Plus le rond est grand, plus la magnitude est forte.",
    rubrique: "Volcan", court: "OVPF-IPGP", unite: ["séisme", "séismes"], organisme: "l'OVPF-IPGP",
  },
  sentiers: {
    montre: "Les sentiers que l'Office national des forêts annonce fermés, avec la cause qu'il donne, tracés d'après sa carte. Sur place, l'arrêté et le panneau font foi.",
    rubrique: "Sentiers fermés", court: "ONF", unite: ["sentier fermé", "sentiers fermés"], organisme: "l'ONF",
  },
  defibrillateurs: {
    montre: "Les défibrillateurs déclarés dans Géo'DAE. La liste est déclarée par les exploitants : un appareil peut avoir été déplacé. En cas d'arrêt cardiaque, appelez le 15 ou le 112.",
    rubrique: "Défibrillateurs", court: "Géo'DAE", unite: ["défibrillateur", "défibrillateurs"], organisme: "Géo'DAE",
  },
  bornes: {
    montre: "Les bornes de recharge de la base nationale, avec le nombre de points libres à l'heure de la dernière lecture de leur état.",
    montreSans: "L'état des bornes n'a pas pu être lu : la carte montre la liste des bornes, sans dire lesquelles sont libres.",
    rubrique: "Bornes de recharge", court: "Base nationale des IRVE", unite: ["borne", "bornes"], organisme: "la base nationale des IRVE",
  },
  "enfants-osm": {
    montre: "Les aires de jeux, parcs, musées, médiathèques et quelques zoos et parcs de loisirs cartographiés par les contributeurs d'OpenStreetMap. Les horaires viennent d'OpenStreetMap : vérifiez auprès du lieu avant de vous déplacer.",
    rubrique: "Enfants", court: "OpenStreetMap", unite: ["lieu", "lieux"], organisme: "OpenStreetMap",
  },
  "enfants-data-es": {
    montre: "Les piscines, skateparks, city-stades et sites d'escalade recensés par le ministère des Sports (Data ES).",
    rubrique: "Enfants", court: "Data ES", unite: ["lieu", "lieux"], organisme: "Data ES",
  },
  "enfants-basilic": {
    montre: "Les médiathèques et bibliothèques recensées par le ministère de la Culture (Basilic). Une même médiathèque peut aussi figurer dans « Jeux, parcs et musées » : les deux sources restent séparées.",
    rubrique: "Enfants", court: "Basilic", unite: ["lieu", "lieux"], organisme: "Basilic",
  },
  marmailles: {
    montre: "Les sentiers marmailles, balades pour toute la famille recensées par le Conseil Général et l'AGORAH, avec leur longueur et leur durée. Tracés sans date : un chemin a pu changer depuis. Leur état n'est pas ici : cochez aussi « Sentiers fermés » avant de partir.",
    rubrique: "Enfants", court: "Conseil Général / AGORAH", unite: ["sentier", "sentiers"], organisme: "le Conseil Général et l'AGORAH",
  },
  velo: {
    montre: `Les aménagements pour le vélo de la Voie vélo régionale (pistes, bandes, voies vertes, accotements…), nommés comme dans sa liste, et les accroches vélo de la CIVIS. ${velo.RECENSE}`,
    rubrique: "Vélos", court: "Région Réunion, CIVIS", unite: ["aménagement", "aménagements"], organisme: "la Région et la CIVIS",
  },
  "velo-osm": {
    montre: geovelo.RECENSE,
    rubrique: "Vélos", court: "OpenStreetMap, Geovelo", unite: ["aménagement", "aménagements"], organisme: "Geovelo, d'après les contributeurs d'OpenStreetMap",
  },
  vitesses: {
    montre: `La vitesse maximale autorisée sur chaque tronçon des routes nationales, d'après le Système d'information routier de la Région Réunion : plus le trait est foncé, plus elle est haute. ${vitesses.RELEVE}`,
    rubrique: "Circulation", court: "Région Réunion, mise à jour d'août 2024", unite: ["tronçon", "tronçons"], organisme: "la Région",
  },
  canyons: {
    montre: "Les canyons recensés par le Parc national, d'après son inventaire sans date, avec leur longueur. En rouge : signalé interdit dans l'inventaire. L'inventaire ne dit pas si un canyon est autorisé : une interdiction a pu être levée, ou décidée depuis. Jamais de canyon par temps de pluie ou de vigilance : l'eau monte vite. Cochez aussi « Sentiers fermés » avant de partir.",
    rubrique: "Sentiers fermés", court: "Parc national", unite: ["canyon", "canyons"], organisme: "le Parc national",
    liens: [["/vigilance", "La vigilance"], ["/crues", "Les rivières"]],
  },
  monuments: {
    montre: "Les immeubles protégés au titre des monuments historiques, classés ou inscrits, d'après la base Mérimée du ministère de la Culture. Beaucoup sont des propriétés privées : être protégé ne veut pas dire se visiter.",
    rubrique: "Communes", court: "Base Mérimée", unite: ["monument", "monuments"], organisme: "la base Mérimée",
  },
};

/** Where each source of the children's places is said, under its name in the list. */
const SOUS: Record<string, string> = { "enfants-osm": "OpenStreetMap", "enfants-data-es": "ministère des Sports", "enfants-basilic": "ministère de la Culture" };

/**
 * The order of drawing, from the bottom: the trails' lines, then the points from the most to the fewest, the rarest
 * and the stations' figures on top, so that a crowded layer never hides another. The rain is under the land's lines.
 */
export const ORDRE = ["vitesses", "velo", "velo-osm", "marmailles", "canyons", "sentiers", "rivieres", "enfants-basilic", "enfants-data-es", "enfants-osm", "defibrillateurs", "bornes", "monuments", "seismes", "stations"];

/**
 * A view: its name on its button and in its address, what it shows (the validated words), its layers, its frame (west,
 * south, east, north; the whole island without) and its background.
 */
export interface Vue {
  id: string;
  nom: string;
  dit: string;
  couches: string[];
  cadre?: [number, number, number, number];
  fond: "relief" | "plan" | "photo";
}

/** The views, the validated words; at least two cross two layers (the user, 31/10: curiosity, what lies over what). */
export const VUES: Vue[] = [
  { id: "meteo", nom: "Météo maintenant", dit: "La pluie estimée par le radar de Météo-France et la dernière mesure de chaque station.", couches: ["pluie", "stations"], fond: "relief" },
  {
    id: "pluie-rivieres", nom: "Pluie et rivières", dit: "Là où il pleut, les rivières montent-elles\u00a0? La pluie estimée par le radar et la hauteur mesurée aux stations des rivières.",
    couches: ["pluie", "rivieres"], fond: "relief",
  },
  {
    id: "volcan", nom: "Volcan et sentiers", dit: "Les séismes localisés par l'OVPF-IPGP depuis 7\u00a0jours, et les sentiers que l'ONF annonce fermés.",
    couches: ["seismes", "sentiers"], cadre: [55.55, -21.41, 55.86, -21.13], fond: "relief",
  },
  {
    id: "rando", nom: "Rando", dit: "Les sentiers fermés, la pluie au radar et la météo mesurée autour des cirques.",
    couches: ["sentiers", "pluie", "stations"], cadre: [55.33, -21.22, 55.62, -20.98], fond: "relief",
  },
  {
    id: "enfants", nom: "Avec les enfants", dit: "Aires de jeux, parcs, musées, piscines, médiathèques… d'après trois sources, chacune à cocher.",
    couches: ["enfants-osm", "enfants-data-es", "enfants-basilic"], fond: "plan",
  },
  { id: "defibrillateurs", nom: "Défibrillateurs", dit: "Les défibrillateurs déclarés dans Géo'DAE. En cas d'arrêt cardiaque, appelez le 15 ou le 112.", couches: ["defibrillateurs"], fond: "plan" },
];

/** The layers ticked when the page's address names none: the first view's, the weather now. */
export const PAR_DEFAUT = VUES[0].couches;

/** A layer's file, where the page asks it. */
export const fichierOf = (c: Couche) => c.fichier ?? `${COUCHE_PATH}${c.id}.json`;

/** A value written as a JavaScript literal or JSON inside an inline <script>. */
const UNSAFE: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "&": "\\u0026", "\u2028": "\\u2028", "\u2029": "\\u2029" };
const inScript = (v: unknown) => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => UNSAFE[c]);

/** The script's settings: each layer as the page needs it, the communes' anchors, the words. */
function conf() {
  return {
    bbox: island.bbox,
    w: W,
    h: H,
    couches: COUCHES.map((c) => ({ id: c.id, nom: c.nom, nature: c.nature, forme: c.forme, fichier: fichierOf(c), page: c.page, ...DIT[c.id], source: { attribution: c.source.attribution } })),
    // A defibrillator leads to its commune on /defibrillateurs, a child's place to its commune's page.
    dae: Object.fromEntries(COMMUNES.map((p) => [p.nom, anchorId("c", p.nom)])),
    enfants: Object.fromEntries(COMMUNES.map((p) => [p.nom, enfantsPath(p)])),
    acces: ACCES,
    vent: VENT_DE,
    // The radar's scale, the same as /meteo's (pluie-couleurs.ts), opaque.
    pluie: { classes: CLASSES, couleurs: RAIN_SCALE },
    // The speeds there are, from the slowest: the legend's scale (carte-style.ts, VITESSES).
    vitesses: VITESSES,
    curseur: curseurConf(),
    mots: MOTS,
    vues: VUES.map((v) => ({ id: v.id, dit: v.dit, couches: v.couches, cadre: v.cadre, fond: v.fond })),
    resume: RESUME_PATH,
  };
}

/** « 24/10 », a fixed list's day. */
const jm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** A box of the list: the layer's short name, its nature and its time (the script's, once read). */
// MOTS.natures, MOTS.themes and MOTS.datesDonnees: the site's words, written as they always were.
function caseOf(c: Couche): Html {
  const sous = SOUS[c.id] ? html` · ${SOUS[c.id]}` : "";
  const quand = c.donnees ? brut(` · ${MOTS.datesDonnees[c.id] ?? `lue le ${jm(c.donnees().heure)}`}`) : "";
  return html`${[
    html`<li><label class="kc-${c.id}"><input type="checkbox" name="c" value="${c.id}"><i class="km" aria-hidden="true"></i>`,
    html`<span><b>${c.nom}</b> <small><span class="nat n-${c.nature}">${brut(MOTS.natures[c.nature])}</span>${sous}<span class="kh" data-c="${c.id}">${quand}</span></small></span></label></li>`,
  ]}`;
}

/** The list of layers, by theme; the children's three under « Avec les enfants ». */
function choix(): Html {
  const themes = Object.keys(MOTS.themes) as Theme[];
  return html`${themes.map((t) => {
    const list = COUCHES.filter((c) => c.theme === t);
    const enfants = list.filter((c) => c.id.startsWith("enfants-"));
    const rest = list.filter((c) => !c.id.startsWith("enfants-"));
    return html`<fieldset><legend>${brut(MOTS.themes[t])}</legend><ul>${rest.map(caseOf)}</ul>${
      enfants.length ? html`<p class="ksg">${MOTS.enfants}</p><ul>${enfants.map(caseOf)}</ul>` : ""}</fieldset>`;
  })}`;
}

/** A layer's block of « Couches affichées », shown once ticked: its lines in the validated order, the script's left empty. */
function bloc(c: Couche): Html {
  const d = DIT[c.id];
  const src = html`Source : ${c.source.attribution}, ${c.source.licence}${c.id === "rivieres" ? html`<span class="kmaj"></span>` : ""}.`;
  // The layers' pages, links and files are the site's own addresses.
  return html`${[
    html`<article class="kp" data-c="${c.id}" hidden><h3><i class="km kc-${c.id}" aria-hidden="true"></i>${c.nom} <span class="nat n-${c.nature}">${brut(MOTS.natures[c.nature])}</span></h3>`,
    html`<p class="kmo">${d.montre}</p><p class="kt"></p><p>${MOTS.precisions[c.precision]}</p><p>${src}</p><p class="kn"></p><p class="ks" role="status"></p>`,
    html`<p class="kl2"><a href="${c.page}">${MOTS.voir(d.rubrique)}</a>${(d.liens ?? []).map(([href, t]) => html`<a href="${href}">${t}</a>`)}<a href="${fichierOf(c)}" download>${MOTS.telecharger(c.source.licence)}</a></p></article>`,
  ]}`;
}

/**
 * A view's card: the small map of the island (the map's own outline, `#isl`, defined once in the page) with the place
 * it frames, its name, and its line, a fixed list's words or, for a live figure, left empty for the script.
 */
export function carteVue(v: Vue): string {
  let cadre: Html | "" = "";
  if (v.cadre) {
    const [x0, y0] = project(v.cadre[0], v.cadre[3]), [x1, y1] = project(v.cadre[2], v.cadre[1]);
    cadre = html`<rect x="${Math.round(x0)}" y="${Math.round(y0)}" width="${Math.round(x1 - x0)}" height="${Math.round(y1 - y0)}" rx="14"/>`;
  }
  const l = LIGNE_VUE[v.id];
  const ligne = "fixe" in l ? html`<small>${l.fixe}</small>` : html`<small data-k="${l.direct}"></small>`;
  return html`<li><a href="#${v.id}" data-v="${v.id}"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false"><use href="#isl"/>${cadre}</svg><span><strong>${v.nom}</strong>${ligne}</span></a></li>`.texte;
}

/** The page: built once per isolate, its layers' data asked by the script. */
let built: string | undefined;

function corps(): string {
  // The rain's canvas under the roads, a group per layer in ORDRE's order over the communes' names: a measure is read
  // before a name of the background, which no longer covers a station's figure.
  // The radar's grid holds the sea around the island (pluie-radar.ts, MARGE): its canvas over it, the map's frame unchanged.
  const [mx, my] = [(MARGE * W) / ILE_W, (MARGE * H) / ILE_H];
  const under = html`<foreignObject class="kpluie" x="${-mx}" y="${-my}" width="${W + 2 * mx}" height="${H + 2 * my}"><div xmlns="http://www.w3.org/1999/xhtml" class="kpw"><canvas width="1" height="1"></canvas></div></foreignObject>`.texte;
  // Over the layers, the names that found no place free of their points, drawn again there (NOMS_SCRIPT, map.ts).
  const overlay = html`<g class="kcs">${ORDRE.map((id) => html`<g class="kl kc-${id}" data-c="${id}"></g>`)}</g><g class="nm nmo" aria-hidden="true"></g>`.texte;
  const svg = islandMap({ under, above: overlay, peaks: true, fond: "k", label: "Carte de La Réunion (974) : les couches cochées dans la liste sous la carte" });
  // A group, not an image: the script draws its points as links (an image may hold none).
  const map = zoomIsland(svg, "k", { id: "kmap", mostFd: (MAX_ZOOM * FOND_ZOOM) / 2 }).replace('<svg id="kmap" class="map terrain', '<svg id="kmap" data-kc="" class="map terrain').replace('role="img"', 'role="group"');
  const pages = [...new Map(COUCHES.map((c) => [c.page, DIT[c.id].rubrique])).entries()].map(([p, r], i) => html`${i ? ", " : ""}<a href="${p}">${r}</a>`);
  const vues = VUES.map((v) => html`<li><a href="#${v.id}" data-v="${v.id}">${v.nom}</a></li>`);
  // carteVue, the map, the cursor, the settings (inScript), the script and the full screen are written by the site.
  return html`<section aria-labelledby="h-carte" class="kcarte"><h2 id="h-carte" class="sr">${MOTS.h1}</h2>
  <p class="kdir" hidden><span class="kdl"><i aria-hidden="true"></i>${MOTS.direct} · <time></time></span></p>
  <ul class="kac" aria-label="${MOTS.vues}">${VUES.map((v) => brut(carteVue(v)))}</ul><noscript><style>.kac{display:none}</style></noscript>
  <figure class="card mapcard kmapc"><nav class="kvues" aria-labelledby="h-vues" hidden><h3 id="h-vues">${MOTS.vues}</h3><ul>${vues}</ul><p class="kvd" aria-live="polite"></p></nav>${brut(map)}${brut(curseurBar())}<figcaption class="note"><ul class="klg" aria-live="polite"></ul><p class="kcr"></p></figcaption></figure>
  <noscript><p class="note">${MOTS.sansScript} ${pages}.</p></noscript>
  <details class="kch" open hidden><summary>${MOTS.couches} (<span class="kcn">0</span>)</summary><div class="kths">${choix()}</div></details>
</section>
<section aria-labelledby="h-aff" class="kaff" hidden><h2 id="h-aff">${MOTS.affichees}</h2><p class="note kvide">${MOTS.aucune}</p>${COUCHES.map(bloc)}</section>
<script type="application/json" id="k-conf">${brut(inScript(conf()))}</script>${brut(script(CARTE_SCRIPT))}
${brut(pleinEcran({ boite: ".kcarte", carte: ".kmapc", barre: '.kzoom[data-fd="k"]', panneau: [".kcur", ".kvues", '.fonds[data-fd="k"]', ".kch"], legende: ".kmapc>figcaption" }))}`.texte;
}

export function cartePage(origin: string, alerte?: Alerte): string {
  built ??= corps();
  // crumbBar writes the site's navigation.
  const band = html`${brut(crumbBar("Carte"))}
<div class="wrap intro"><div class="pitch">
  <h1>${MOTS.h1}</h1>
  <p class="lead">${MOTS.accroche}</p>
  <p class="note">${MOTS.vite}</p>
</div></div>`;
  const sources = html`${[...new Map(COUCHES.map((c) => [c.source.attribution, c.source.licence])).entries()].map(([a, l], i) => html`${i ? " ; " : ""}${a} (${l})`)}`;
  return layout(origin, { title: MOTS.title, description: MOTS.description, path: PATH, jsonld: [crumbs(origin, "Carte", PATH), webPage(origin, PATH, MOTS.title, MOTS.description, null)], alerte }, band.texte,
    html`${brut(built)}\n<p class="sources">Sources : ${sources}.</p>`.texte);
}

/**
 * Which station figures to hide at this zoom: each box (left, top, right, bottom, on screen; `null` for a figure not
 * drawn) that crosses one already kept, or whose ink (`ink[i]`, the box of its digits without the empty room of the
 * line above and below them; its box if unknown) touches the point of another place (`ds`, each point drawn as its
 * centre and outer radius, white ring included; `own[i]`, the index there of figure i's own point, -1 if none), is
 * hidden, the others kept, in the order given (the order of the map's layers, then of the file). Its point stays, and its figure comes back when a zoom pulls them apart. Pure, for the
 * page's script.
 */
export const recouvertes = (bs: (number[] | null)[], ds: number[][] = [], own: number[] = [], ink: (number[] | null)[] = bs): boolean[] => {
  const kept: number[][] = [];
  return bs.map((b, i) => {
    if (!b) return false;
    const k = ink[i] || b;
    // inline, not a named helper: the function is copied into the page as its text
    if (kept.some((o) => o[0] < b[2] && b[0] < o[2] && o[1] < b[3] && b[1] < o[3]) || ds.some((d, j) => j !== own[i] && Math.hypot(Math.max(k[0] - d[0], 0, d[0] - k[2]), Math.max(k[1] - d[1], 0, d[1] - k[3])) < d[2])) return true;
    kept.push(b);
    return false;
  });
};

/**
 * The page's script. A box ticked asks for its layer's file once, draws it in its group and shows its line of the
 * legend and its block; unticked, it hides them (the file kept). Each point is a link (`a.sp`) with the bubble's lines
 * (carte-points.ts: `data-pn`, `data-p2`, `data-p3`, its link's words in `data-pt`), out of the keyboard's way: the
 * panel and the pages are the text of the map. The points keep their size on screen at any zoom (strokes that do not
 * scale); the stations' figures take theirs from `--u`, the map's units per pixel, set again at each zoom. A view, picked
 * or named by the address, ticks its boxes, then picks its background and asks the zoom for its frame (`zbox`); named by
 * no address, the first view's boxes are ticked, the map left whole. The rings follow the map: its viewBox, its size, their
 * radius set again in the map's units at each zoom. The band's figures are asked once, after the views are wired. The time
 * cursor (carte-curseur.ts) is shown while the rain or the stations are ticked; its script, asked on a first touch,
 * draws through the hooks of `svg.kc`, and the legend says the time it shows.
 */
const CARTE_SCRIPT = `(()=>{const cf=document.getElementById("k-conf"),svg=document.getElementById("kmap");if(!cf||!svg)return;
const KC={};svg.kc=KC;const K=JSON.parse(cf.textContent),M=K.mots,L=new Map(K.couches.map((c)=>[c.id,c])),NS="http://www.w3.org/2000/svg",[A,B,C,D]=K.bbox,W=K.w,H=K.h;
const X=(o)=>Math.round((o-A)/(C-A)*W*10)/10,Y=(a)=>Math.round((D-a)/(D-B)*H*10)/10,el=(n,a)=>{const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);return e};
const TZ={timeZone:"Indian/Reunion"},hm=(t)=>new Date(t).toLocaleTimeString("fr-FR",{...TZ,hour:"2-digit",minute:"2-digit"}),jm=(t)=>new Date(t).toLocaleDateString("fr-FR",{...TZ,day:"2-digit",month:"2-digit"}),
an=(t)=>new Date(t).toLocaleDateString("fr-FR",{...TZ,day:"2-digit",month:"2-digit",year:"numeric"}),jr=(t)=>new Date(t).toLocaleDateString("fr-CA",TZ),
quand=(t)=>jr(t)===jr(Date.now())?hm(t):"le "+jm(t)+" à "+hm(t),nb=(n)=>n.toLocaleString("fr-FR"),dec=(v)=>v.toLocaleString("fr-FR",{maximumFractionDigits:1}),
un=(n,u)=>nb(n)+"\\u00a0"+(n>1?u[1]:u[0]),put=(s,o)=>s.replace(/\\{(\\w)\\}/g,(_,k)=>o[k]),ventd=${ventDe};
const list=document.querySelector(".kch"),aff=document.querySelector(".kaff"),boxes=[...list.querySelectorAll("input[name=c]")],lg=document.querySelector(".klg"),cr=document.querySelector(".kcr");
list.hidden=false;aff.hidden=false;
const got=new Map(),asked=new Map();let wired=false;
const u=()=>{const v=svg.viewBox.baseVal;if(v&&svg.clientWidth)svg.style.setProperty("--u",v.width/svg.clientWidth)};u();
new MutationObserver(u).observe(svg,{attributes:true,attributeFilter:["viewBox"]});addEventListener("resize",u);
const lines=(c,o,j)=>{const i=o.infos||{},src=(h)=>c.court+", "+h;let p2="",p3="";
if(c.id==="stations"){p2=[i.temperature!=null&&dec(i.temperature)+"\\u00a0°C",i.vent!=null&&"vent "+ventd(i.direction,i.vent,K.vent)+Math.round(i.vent)+"\\u00a0km/h"+(i.rafales!=null?", rafales "+Math.round(i.rafales)+"\\u00a0km/h":""),i.pluie_1h!=null&&dec(i.pluie_1h)+"\\u00a0mm en 1\\u00a0h"].filter(Boolean).join(" · ");p3=src("mesure de "+hm(o.heure))}
else if(c.id==="rivieres"){p2=i.hauteur_m!=null?dec(i.hauteur_m)+"\\u00a0m"+(i.tendance?", "+i.tendance:""):"";p3=src("mesure de "+(i.heure_mesure||hm(o.heure)))}
else if(c.id==="seismes"){p2="Magnitude "+dec(i.magnitude)+" · "+quand(o.heure)+(i.profondeur_km!=null?" · profondeur "+dec(i.profondeur_km)+"\\u00a0km":"");p3=c.court}
else if(c.id==="sentiers"){const k=/éruption/i.test(i.cause||"")?"instable après l'éruption récente, selon l'ONF":i.cause;p2=k?"Fermé\u00a0: "+k:"Fermé";p3=src("carte du "+jm(j.heure))}
else if(c.id==="defibrillateurs"){const t=i.horaires==="24 h/24, 7 j/7";p2=K.acces[i.exterieur&&t?0:t?1:i.acces_libre||i.exterieur?2:3]+(i.etage?" · "+i.etage:"");p3=src("lue le "+jm(j.heure))}
else if(c.id==="bornes"){const kw=" · jusqu'à "+dec(i.kw_max)+"\\u00a0kW"+(i.gratuit?" · gratuit":"")+(i.acces_reserve?" · accès réservé":"");
if(i.libres!=null){const pts=nb(i.total)+(i.total>1?" points":" point"),parts=[i.occupes&&nb(i.occupes)+" occupé"+(i.occupes>1?"s":""),i.hors_service&&nb(i.hors_service)+" hors service",i.inconnus&&nb(i.inconnus)+" sans information"].filter(Boolean).join(", ");
p2=(i.libres||i.occupes==null?(i.libres?nb(i.libres)+" libre"+(i.libres>1?"s":""):"aucun libre")+" sur "+nb(i.total):i.hors_service===i.total?"hors service ("+pts+")":i.inconnus===i.total?"état inconnu ("+pts+")":"aucun libre sur "+nb(i.total)+(i.hors_service||i.inconnus?" ("+parts+")":""))+kw;p3=src("état de "+hm(j.heure))}else{p2=un(i.points,["point de charge","points de charge"])+kw.replace(" · jusqu'à",", jusqu'à");p3=src("état non lu")}}
else if(c.id==="velo"){p2=[i.type,i.annee&&"mise en service en "+i.annee,i.etat,i.accroches&&un(i.accroches,["accroche vélo","accroches vélo"])].filter(Boolean).join(" · ");p3=i.source+", "+i.liste}
else if(c.id==="velo-osm"){p2="";p3=i.source+", "+i.liste+", ODbL"}
else if(c.id==="vitesses"){p2=i.annee?"tronçon mis à jour en "+i.annee:"";p3=c.court}
else if(c.id==="canyons"){p2=[i.type,i.signalement].filter(Boolean).join(" · ");p3=src("inventaire sans date")}
else{p2=[i.type,i.adresse].filter(Boolean).join(" · ");p3=src("lue le "+jm(j.heure))}
return[o.nom+(o.commune?" · "+o.commune:""),p2,p3]};
const lien=(c,o)=>c.id==="defibrillateurs"?"/defibrillateurs#"+(K.dae[o.commune]||""):c.id.startsWith("enfants-")?(K.enfants[o.commune]||c.page):o.lien||c.page;
const point=(c,o,j)=>{const x=X(o.lon),y=Y(o.lat),l=lines(c,o,j),kt=c.id==="stations"&&(o.infos||{}).temperature!=null?Math.round(o.infos.temperature)+"°":"",a=el("a",{class:"sp",href:lien(c,o),tabindex:"-1","aria-label":[kt,...l].filter(Boolean).join(", "),"data-pt":"Voir la page "+c.rubrique+"\u00a0→"});["pn","p2","p3"].forEach((k,n)=>{if(l[n])a.setAttribute("data-"+k,l[n])});
const d="M"+x+" "+y+"h0",i=o.infos||{};a.append(el("circle",{class:"hit",cx:x,cy:y,r:"3"}),el("path",{class:"kr",d}),el("path",{class:"kd",d}));
if(c.id==="seismes"){const w=Math.max(7,Math.min(40,8+7*i.magnitude));a.style.setProperty("--w",w+"px")}
if(c.id==="bornes"&&i.libres===0)a.classList.add("k0");if(i.alerte)a.classList.add("kti");if(c.id==="vitesses")a.classList.add("v"+i.vitesse_kmh);if(c.id==="velo"&&!o.trace)a.classList.add("ka");if(i.ancienne)a.classList.add("kv");
if(kt){const t=el("text",{x,y,dy:"-.75em",class:"kt"});t.textContent=kt;a.append(t)}return a};
const rain=(j)=>{const cv=svg.querySelector(".kpluie canvas");if(!cv)return;cv.width=j.w;cv.height=j.h;const g=cv.getContext("2d"),im=g.createImageData(j.w,j.h),P=K.pluie.couleurs.map((s)=>[1,3,5].map((i)=>parseInt(s.slice(i,i+2),16)).concat(1));
for(let k=0;k<j.w*j.h;k++){const v=j.pluie.charCodeAt(k)-48,mal=j.mal_vu&&j.mal_vu[k]==="1",q=k*4;if(v>=1&&v<=8){const p=P[v-1];im.data[q]=p[0];im.data[q+1]=p[1];im.data[q+2]=p[2];im.data[q+3]=Math.round(p[3]*255)}
else if(mal&&((k%j.w)+Math.floor(k/j.w))%3===0){im.data[q]=70;im.data[q+1]=80;im.data[q+2]=95;im.data[q+3]=90}}g.putImageData(im,0,0)};
const fig=svg.closest("figure"),pv=el("svg",{class:"kpv","aria-hidden":"true",focusable:"false"}),cut=${trous};svg.after(pv);
const place=()=>{const a=svg.getBoundingClientRect(),b=fig.getBoundingClientRect(),v=svg.viewBox.baseVal;if(!a.width||!v)return;pv.setAttribute("viewBox",svg.getAttribute("viewBox"));
Object.assign(pv.style,{left:a.left-b.left-fig.clientLeft+"px",top:a.top-b.top-fig.clientTop+"px",width:a.width+"px",height:a.height+"px"});pv.querySelectorAll(".kpr circle").forEach((r)=>r.setAttribute("r",12*v.width/a.width));soon()};
// The rings pass under the stations' figures, the places' names and the points: their layer is masked where each is drawn (carte-anneaux.ts),
// the mask made again once what moved them has stopped (a zoom, a layer, a figure hidden by tidy): its cuts are in the
// map's units, so they follow a zoom as it goes, only their margins of a few pixels catching up after.
let hq=0;const soon=()=>{clearTimeout(hq);hq=setTimeout(holes,150)};
const holes=()=>{const a=svg.getBoundingClientRect(),v=svg.viewBox.baseVal,g=pv.querySelector(".kpr"),rs=g?g.querySelectorAll("circle"):[];let m=pv.querySelector("mask");if(!rs.length||!a.width||!v){if(m)m.remove();return}
if(!m){m=el("mask",{id:"kpm",maskUnits:"userSpaceOnUse"});pv.prepend(m)}const k=v.width/a.width,on=(e)=>e.getBoundingClientRect().width>0;
// Only what lies near a ring is measured: its place from its attributes first, its box and style only then.
const cs=[...rs].filter((r,i)=>i%2).map((r)=>[+r.getAttribute("cx"),+r.getAttribute("cy")]),R=16*k,near=(x,y,w,h)=>cs.some(([cx,cy])=>Math.abs(x-cx)<R+w&&Math.abs(y-cy)<R+h);
const figs=[...svg.querySelectorAll("text.kt,.nm text")].filter((t)=>{const fs=+t.getAttribute("font-size")||16*k;if(!near(+t.getAttribute("x"),+t.getAttribute("y"),t.textContent.length*0.7*fs,1.2*fs)||!on(t))return false;const s=getComputedStyle(t);return s.visibility!=="hidden"&&s.display!=="none"&&+s.opacity>0}).map((t)=>{const b=t.getBBox();return[b.x,b.y,b.width,b.height]}),
dots=[...svg.querySelectorAll("a.sp")].map((p)=>[p,p.querySelector(".hit")]).filter(([p,h])=>near(+h.getAttribute("cx"),+h.getAttribute("cy"),24*k,24*k)&&on(p)).map(([p,h])=>[+h.getAttribute("cx"),+h.getAttribute("cy"),(parseFloat(getComputedStyle(p).getPropertyValue("--w"))||9)+4]);
["x","y","width","height"].forEach((n)=>m.setAttribute(n,v[n]));m.replaceChildren(el("rect",{x:v.x,y:v.y,width:v.width,height:v.height,fill:"#fff"}),...cut(figs,dots,k).map((t)=>el(t[0],{...t[1],fill:"#000"})));g.setAttribute("mask","url(#kpm)")};
if(window.ResizeObserver){const ro=new ResizeObserver(place);ro.observe(svg);ro.observe(fig)}new MutationObserver(place).observe(svg,{attributes:true,attributeFilter:["viewBox"]});
for(const g of svg.querySelectorAll(".kcs,.nm"))new MutationObserver(soon).observe(g,{childList:true,subtree:true,attributes:true,attributeFilter:["class","style"]});
const wet=(o)=>{const i=o.infos||{};return!i.ancienne&&i.pluie_1h>0};
const rings=(j)=>{const g=el("g",{class:"kpr"});g.append(...j.objets.filter(wet).flatMap((o)=>[el("circle",{class:"kpb",cx:X(o.lon),cy:Y(o.lat),r:"12"}),el("circle",{cx:X(o.lon),cy:Y(o.lat),r:"12"})]));pv.replaceChildren(g);place()};
const hide=${recouvertes},ink=document.createElement("canvas").getContext("2d"),mt=new Map();let mf="";const tidy=()=>{tq=0;let fo="";const ts=[...svg.querySelectorAll("text.kt")],ps=[...svg.querySelectorAll(".kl a.sp")].filter((a)=>a.parentNode.style.display!=="none"),ds=ps.map((a)=>{const r=a.querySelector(".hit").getBoundingClientRect(),d=((parseFloat(getComputedStyle(a).getPropertyValue("--w"))||9)+4)/2,x=r.left+r.width/2,y=r.top+r.height/2;return r.width?[x,y,d]:[0,0,0]}),rs=ts.map((t)=>t.getBoundingClientRect()),h=hide(rs.map((r)=>r.width?[r.left,r.top,r.right,r.bottom]:null),ds,ts.map((t)=>ps.indexOf(t.parentNode)),ts.map((t,i)=>{const r=rs[i];if(!r.width||!ink)return null;const f=fo||(fo=getComputedStyle(t).font);if(f!==mf){mf=f;ink.font=f;mt.clear()}let m=mt.get(t.textContent);if(!m){m=ink.measureText(t.textContent);mt.set(t.textContent,m)}const s=r.width/m.width,y=r.top+m.fontBoundingBoxAscent*s;return m.actualBoundingBoxAscent===undefined||m.fontBoundingBoxAscent===undefined||!s?null:[r.left-m.actualBoundingBoxLeft*s,y-m.actualBoundingBoxAscent*s,r.left+m.actualBoundingBoxRight*s,y+m.actualBoundingBoxDescent*s]}));ts.forEach((t,i)=>t.classList.toggle("kx",h[i]));document.dispatchEvent(new Event("change"))};let tq=0;const later=()=>{if(!tq)tq=requestAnimationFrame(tidy)};new MutationObserver(later).observe(svg,{attributes:true,attributeFilter:["viewBox"]});addEventListener("resize",later);
const draw=(c,j)=>{draw0(c,j);if(KC.on&&KC.frame&&(c.id==="pluie"||c.id==="stations"))KC.frame(true);later()};
const draw0=(c,j)=>{if(c.id==="pluie"){rain(j);return}if(c.id==="stations")rings(j);const g=svg.querySelector('.kl[data-c="'+c.id+'"]');g.replaceChildren();
if(c.forme==="traces")j.objets.forEach((o)=>{if(!o.trace||o.trace.length<2)return;const d="M"+o.trace.map((p)=>X(p[0])+" "+Y(p[1])).join("L");g.append(el("path",{class:"kth",d}),el("path",{class:"ktl"+((o.infos||{}).alerte?" kti":"")+(c.id==="vitesses"?" v"+o.infos.vitesse_kmh:""),d}))});
j.objets.forEach((o)=>g.append(point(c,o,j)));
if(!wired&&j.objets.length){wired=true;svg.dispatchEvent(new Event("carte",{bubbles:true}))}};
const said=(c,j)=>{const r=KC.said&&KC.said(c);if(r)return r;const o=j?j.objets||[]:[],hs=o.map((x)=>Date.parse(x.heure)).filter((t)=>t>0);
if(c.id==="stations"){const a=Math.min(...hs),b=Math.max(...hs);return[un(o.length,c.unite),"mesures de "+(hm(a)===hm(b)?hm(b):hm(a)+" à "+hm(b))]}
if(c.id==="pluie")return["image de "+hm(j.fin)];
if(c.id==="rivieres")return[un(o.length,c.unite),hm(j.heure)];
if(c.id==="seismes")return o.length?[nb(o.length)+" en 7\\u00a0jours","dernier "+quand(o[0].heure)]:["aucun localisé par l'OVPF-IPGP en 7\\u00a0jours"];
if(c.id==="sentiers")return[nb(o.length),"carte de l'ONF du "+jm(j.heure)];
if(c.id==="canyons"){const n=o.filter((x)=>(x.infos||{}).alerte).length;return[nb(o.length),"dont "+nb(n)+" en rouge","inventaire sans date"]}
if(c.id==="bornes"){if(j.copie==="absente")return[nb(o.length),"état non lu"];const f=o.reduce((n,x)=>n+(x.infos.libres||0),0),t=o.reduce((n,x)=>n+(x.infos.total||0),0);return[nb(f)+" libre"+(f>1?"s":"")+" sur "+nb(t),"état de "+hm(j.heure)]}
if(c.id.startsWith("enfants-"))return[un(o.length,c.unite),"lue le "+jm(j.heure)];
if(c.id==="velo"){const v=o.filter((x)=>x.trace).length,n=o.reduce((k,x)=>k+(x.infos.accroches||0),0);return[un(v,c.unite),un(n,["accroche vélo","accroches vélo"]),M.sansEtat]}
if(c.id==="vitesses")return[un(o.length,c.unite),M.vitessesDu];return[nb(o.length),M.datesDonnees[c.id]||"lue le "+jm(j.heure)]};
const etat=(c,j)=>!j||j==="err"||j.erreur||j.copie==="absente"&&c.id!=="bornes"?"echec":j.copie==="ancienne"?"vieux":"ok";
const show=(c)=>{const on=boxes.find((b)=>b.value===c.id).checked,j=got.get(c.id),p=aff.querySelector('.kp[data-c="'+c.id+'"]'),g=c.id==="pluie"?svg.querySelector(".kpluie"):svg.querySelector('.kl[data-c="'+c.id+'"]');
p.hidden=!on;if(c.id==="stations"||c.id==="pluie")later();if(c.id==="stations")pv.style.display=on&&etat(c,j)==="ok"&&pv.childElementCount?"":"none";if(g){g.style.display=on?"":"none";g.classList.toggle("vieux",etat(c,j)==="vieux")}let li=lg.querySelector('[data-c="'+c.id+'"]');
if(!on){if(li)li.remove();return}if(!li){li=document.createElement("li");li.dataset.c=c.id;li.className="kc-"+c.id;lg.append(li);[...lg.children].sort((a,b)=>K.couches.findIndex((x)=>x.id===a.dataset.c)-K.couches.findIndex((x)=>x.id===b.dataset.c)).forEach((x)=>lg.append(x))}
const s=etat(c,j),q=(k)=>p.querySelector(k),h=aff.querySelector('.kh[data-c="'+c.id+'"]');
const tx=document.createElement("span");if(j===undefined){tx.textContent=c.nom+" · "+M.chargement;li.replaceChildren(el2("i","km"),tx);return}
const msg=s==="echec"?put(M.echec,{o:c.organisme}):s==="vieux"?put(M.ancienne,{o:c.organisme,h:quand(j.heure)}):c.id==="bornes"&&j.copie==="absente"?M.bornesSansEtat:"";
q(".ks").textContent=msg;li.classList.toggle("vieux",s!=="ok");
if(s==="echec"){tx.textContent=c.nom+" · "+put(M.echec,{o:c.organisme});li.replaceChildren(el2("i","km"),tx);q(".kt").textContent="";q(".kn").textContent="";return}
const bits=said(c,j);tx.append(c.nom);if(c.id==="pluie"){const sp=document.createElement("span");sp.className="kgr";sp.append(K.pluie.classes[0].toLocaleString("fr-FR")+"\\u202fmm/h",el2("i","kgrad"),"plus de "+K.pluie.classes[K.pluie.classes.length-1]+"\\u202fmm/h");tx.append(" ",sp)}
if(c.id==="vitesses"){const sp=document.createElement("span"),v=K.vitesses;sp.className="kgr";sp.append(v[0]+"\\u00a0km/h",el2("i","kgrad kgv"),v[v.length-1]+"\\u00a0km/h");tx.append(" ",sp)}
tx.append(" · "+bits.join(" · "));if(c.id==="stations"&&pv.childElementCount)tx.append(" · "+M.cercles);li.replaceChildren(el2("i","km"),tx);
const t=c.nature==="fixe"?put(M.fixe,{d:an(j.heure)}):c.nature==="annonce"?put(M.annonce,{o:c.organisme,h:quand(j.heure)}):c.id==="seismes"||c.id==="bornes"?put(M.lu,{h:quand(j.heure)}):
put(M.mesure,{m:hm(c.id==="pluie"?j.fin:Math.max(...(j.objets||[]).map((x)=>Date.parse(x.heure)))),h:quand(c.id==="pluie"?j.fin:j.heure)});q(".kt").textContent=t;
if(c.id==="rivieres"){const m=q(".kmaj");if(m)m.textContent=put(M.maj,{d:jm(j.heure),h:hm(j.heure)})}
if(c.id==="bornes")q(".kmo").textContent=j.copie==="absente"?c.montreSans:c.montre;
q(".kn").textContent=c.id==="pluie"?"":put(M.surLaCarte,{n:c.id==="velo"?bits[0]+" et "+bits[1]:un((j.objets||[]).length,c.unite)});if(h)h.textContent=" · "+bits[bits.length-1]};
const el2=(n,k)=>{const e=document.createElement(n);e.className=k;return e};
const credit=()=>{const on=boxes.filter((b)=>b.checked).map((b)=>L.get(b.value).source.attribution);cr.textContent=[...new Set(on)].join(" · ");
document.querySelector(".kcn").textContent=boxes.filter((b)=>b.checked).length;aff.querySelector(".kvide").hidden=boxes.some((b)=>b.checked)};
const ask=(c)=>{if(asked.has(c.id))return;asked.set(c.id,1);fetch(c.fichier).then((r)=>r.ok?r.json():"err").catch(()=>"err").then((j)=>{got.set(c.id,j);if(etat(c,j)!=="echec")draw(c,j);show(c)})};
const hash=()=>{const on=boxes.filter((b)=>b.checked).map((b)=>b.value);history.replaceState(null,"",on.length?"#c="+on.join(","):location.pathname+location.search)};
const tick=(b)=>{const c=L.get(b.value);if(b.checked)ask(c);show(c);credit();anim()};
// The time cursor's hooks (carte-curseur.ts): what it draws with, and the map back to now.
Object.assign(KC,{K,el,rain,pv,place,hm,jm,boxes,show:(id)=>show(L.get(id)),live:()=>["pluie","stations"].forEach((id)=>{const c=L.get(id),j=got.get(id);if(j&&etat(c,j)!=="echec")draw(c,j);show(c)})});
${CURSEUR_PAGE}
const nav=document.querySelector(".kvues"),vd=nav.querySelector(".kvd");nav.hidden=false;
const kac=document.querySelector(".kac");
const mark=(v)=>{document.querySelectorAll(".kcarte a[data-v]").forEach((a)=>{if(v&&a.dataset.v===v.id)a.setAttribute("aria-current","true");else a.removeAttribute("aria-current")});vd.textContent=v?v.dit:""};
const fond=(f)=>{const i=document.querySelector('.fonds[data-fd="k"] input[value="'+f+'"]');if(i&&!i.checked){i.checked=true;i.dispatchEvent(new Event("change",{bubbles:true}))}};
const cadre=(b)=>{let d=null;if(b){const x0=X(b[0]),x1=X(b[2]),y0=Y(b[3]),y1=Y(b[1]),w=Math.max(x1-x0,(y1-y0)*W/H);d={x:(x0+x1-w)/2,y:(y0+y1-w*H/W)/2,w}}svg.dispatchEvent(new CustomEvent("zbox",{detail:d}))};
const vue=(v,f)=>{boxes.forEach((b)=>{b.checked=v.couches.includes(b.value);tick(b)});if(f){fond(v.fond);cadre(v.cadre)}mark(v)};
const lire=()=>{const h=location.hash.slice(1),v=K.vues.find((x)=>x.id===h);if(v){vue(v,1);return}const m=/(?:^|&)c=([a-z0-9,-]*)/.exec(h);
if(!m){vue(K.vues[0],0);return}mark(null);const want=m[1].split(",");boxes.forEach((b)=>{b.checked=want.includes(b.value);tick(b)})};
list.addEventListener("change",(e)=>{const b=e.target;if(b.name!=="c")return;tick(b);mark(null);hash()});
[nav,kac].forEach((x)=>x&&x.addEventListener("click",(e)=>{const a=e.target.closest("a[data-v]");if(!a)return;e.preventDefault();history.replaceState(null,"","#"+a.dataset.v);lire()}));
addEventListener("hashchange",lire);lire();
const dir=document.querySelector(".kdir");if(dir&&kac)fetch(K.resume).then((r)=>r.ok?r.json():null).catch(()=>null).then((r)=>{if(!r)return;
const n={stations:r.stations&&r.stations.pluie,rivieres:r.rivieres&&r.rivieres.hausse,sentiers:r.sentiers&&r.sentiers.fermes,seismes:r.seismes&&r.seismes.n};let vu=0;
kac.querySelectorAll("small[data-k]").forEach((s)=>{const k=s.dataset.k;if(typeof n[k]!=="number")return;vu++;const w=M.enDirect[k][Math.min(n[k],2)].split("{n}");
if(w.length>1){const b=document.createElement("b");b.textContent=nb(n[k]);s.replaceChildren(w[0],b,w[1])}else s.replaceChildren(w[0])});if(!vu)return;
const t=dir.querySelector("time");t.dateTime=r.heure;t.textContent=hm(r.heure);dir.hidden=false})})();`;
