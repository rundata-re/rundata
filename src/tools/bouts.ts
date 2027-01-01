/**
 * The two ends of an ONF trail in words, whether it comes back to where one set out, and what touches each end, for its
 * page (web/parcours.ts) and the tool sentiers_randonnee. The ONF draws each section in either direction and names no
 * trailhead: nothing here says where one starts. Geometry from src/traces/bouts.ts, places from the gazetteer, states
 * from the ONF's map of the hour.
 */
import { distanceKm } from "../geo.js";
import { normalize, type Place, placesNear } from "../places/resolve.js";
import * as traces from "../providers/traces.js";
import { boutsSentier, type Forme, type Voie } from "../traces/bouts.js";
import { enumeration, nombre } from "./format.js";
import type { EtatsCarte, Pt } from "./parcours.js";

export type EtatVoie = "ouvert" | "ouvert en partie" | "fermé" | "en partie fermé" | "état non connu" | "circulation interdite";
export interface VoieDite {
  nom: string;
  /** An ONF trail's page; none for a forest road of the ONF's other layer. */
  slug?: string;
  /** None for a forest road without a closure: the ONF's layer speaks of its traffic, not of walking on it. */
  etat?: EtatVoie;
}
export interface BoutDit {
  lon: number;
  lat: number;
  alt?: number;
  touche: VoieDite[];
  /** The nearest named road, when no road of the ONF comes to it. */
  route?: { nom: string; m: number };
  lieu?: { nom: string; m: number };
}
export interface Bouts {
  forme: Forme;
  /** The lower one first when both have an altitude. */
  bouts: BoutDit[];
  /** Between the two ends of a « simple » trail, in metres. */
  ecart_m?: number;
  /** A way back whose every trail is open on the map of the hour. */
  retour?: { km: number; dplus: number; par: VoieDite[] };
  /**
   * No way back offered, and why: none was found; the shortest takes a trail the ONF's map says closed, whole or in part;
   * one whose state for walking is not known (out of the ONF's management, a road closed to traffic); or its climb is
   * not known. Missing when nothing can be told.
   */
  sans_retour?: "aucun" | "ferme" | "partie" | "inconnu" | "montee";
  /** A loop on the way (traces.SentierStats `cas`): not « pas une boucle », and no way back looked for. */
  en_chemin?: true;
}

/** An end of the bundle farther than this from every end of the lines read today: the ONF drew the trail again, its ends are not said. */
const MEME_M = 50;
const LIEU_KM = 0.6;
const LIEU_ALT_M = 100;
/** The longest way round looked for (scripts/build-bouts.py RETOUR_KM). */
export const RETOUR_KM = 15;
// A place said near an end is a hamlet, a summit, a pass…: not a commune, a road nor a building, nor a lodging.
const PAS_LIEU = new Set(["commune", "route", "equipement", "aeroport", "port", "site"]);

const metres = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => distanceKm(a.lon, a.lat, b.lon, b.lat) * 1000;
const rond = (m: number) => Math.round(m / 10) * 10;

function voieDite(v: Voie, index?: EtatsCarte | null): VoieDite | undefined {
  if ("route" in v) return { nom: v.route, ...(index?.routes_fermees?.includes(v.route) ? { etat: "circulation interdite" as const } : {}) };
  const t = traces.sentier(v.slug);
  if (!t) return undefined;
  // An index built before the states were kept in it: no state said, never « ouvert ».
  const etat: EtatVoie | undefined = !index?.fermes || !index.en_partie || !index.sans_etat ? undefined
    : index.hors[t.nom] || index.sans_etat.includes(v.slug) ? "état non connu"
    : index.fermes.includes(v.slug) ? "fermé" : index.en_partie.includes(v.slug) ? "en partie fermé" : index.restes?.[v.slug] ? "ouvert en partie" : "ouvert";
  return { nom: t.nom, slug: v.slug, ...(etat && { etat }) };
}

/** None for a trail the ONF draws a stub of only (« bout »): its ends are the stub's. `lines`: the trail's sections as read today; `pasLieu`: names that are not places one goes by (lodgings, trails). */
export function boutsOf(lines: Pt[][], slug: string, index: EtatsCarte | null | undefined, pasLieu: (p: Place) => boolean): Bouts | undefined {
  const b = boutsSentier(slug);
  if (!b || traces.sentier(slug)?.cas === "bout") return undefined;
  const ends = lines.filter((l) => l.length > 1).flatMap((l) => [l[0], l[l.length - 1]]);
  const bouts: BoutDit[] = [];
  for (const x of b.bouts) {
    const here = ends.map((e) => ({ e, m: metres(x, { lon: e[0], lat: e[1] }) })).sort((p, q) => p.m - q.m)[0];
    if (!here || here.m > MEME_M) return undefined;
    const alt = here.e[2];
    const touche = x.touche.map((v) => voieDite(v, index)).filter((v): v is VoieDite => !!v);
    const lieu = placesNear(x.lon, x.lat, LIEU_KM)
      .filter((p) => !PAS_LIEU.has(p.type) && !pasLieu(p) && (alt == null || (p.altitude_m != null && Math.abs(p.altitude_m - alt) <= LIEU_ALT_M)))
      .map((p) => ({ nom: p.nom, m: rond(metres(x, p)) }))
      .sort((p, q) => p.m - q.m)[0];
    const route = x.route && !touche.some((v) => /^(route|rf|piste)\b/.test(normalize(v.nom))) ? { nom: x.route.nom, m: x.route.m } : undefined;
    bouts.push({ lon: x.lon, lat: x.lat, ...(alt != null && { alt: Math.round(alt) }), touche, ...(route && { route }), ...(lieu && { lieu }) });
  }
  if (bouts.length > 1 && bouts.every((x) => x.alt != null)) bouts.sort((p, q) => p.alt! - q.alt!);
  const out: Bouts = { forme: b.forme, bouts };
  if (b.forme !== "simple" || bouts.length !== 2) return out;
  out.ecart_m = metres(bouts[0], bouts[1]);
  // The way back: never beside a trail closed itself, nor without the states of trails and roads.
  const own = traces.sentier(slug);
  if (own?.cas === "boucle") return { ...out, en_chemin: true };
  if (!index?.fermes || !index.en_partie || !index.sans_etat || !index.routes_fermees) return out;
  if (!own || index.hors[own.nom] || [index.fermes, index.en_partie, index.sans_etat].some((l) => l.includes(slug))) return out;
  const dites = (vs: Voie[]) => vs.map((v) => voieDite(v, index));
  // A part of the trail itself without a state: no way back takes it.
  if (index.restes?.[slug]) return { ...out, sans_retour: b.retours.length ? "inconnu" : "aucun" };
  const libre = (v?: VoieDite) => !!v && (v.slug ? v.etat === "ouvert" : !v.etat);
  const libres = b.retours.filter((r) => [...dites(r.par), ...dites(r.prend)].every(libre));
  // A long way back in the mountains without its climb would mislead: not offered.
  const ok = libres.find((r) => r.dplus != null);
  if (ok) out.retour = { km: ok.km, dplus: ok.dplus!, par: dites(ok.par) as VoieDite[] };
  else if (libres.length) out.sans_retour = "montee";
  else if (!b.retours.length) out.sans_retour = "aucun";
  else {
    // « fermé » only when the ONF says so: of the shortest way back, the one the page speaks of.
    const etats = [...dites(b.retours[0].par), ...dites(b.retours[0].prend)].map((v) => v?.etat);
    out.sans_retour = etats.includes("fermé") ? "ferme" : etats.includes("en partie fermé") ? "partie" : "inconnu";
  }
  return out;
}

const dist = (m: number) => (m < 1000 ? `${nombre(Math.max(10, rond(m)))}\u00a0m` : `${(Math.round(m / 100) / 10).toFixed(1).replace(".", ",").replace(/,0$/, "")}\u00a0km`);
const km1 = (n: number) => `${(Math.round(n * 10) / 10).toFixed(1).replace(".", ",").replace(/,0$/, "")}\u00a0km`;

/**
 * Whether one comes back to where one set out, then, for a trail with two ends, what is known of a way back: one
 * paragraph each on the page. `nommer` writes each trail of the way back (a link on the page).
 */
export function retourPhrases(b: Bouts, nommer: (v: VoieDite) => string = (v) => v.nom): string[] {
  if (b.forme === "boucle") return ["C'est une boucle\u00a0: ses deux bouts se rejoignent."];
  if (b.forme === "raquette") return ["Ce sentier se termine par une boucle\u00a0: on revient par le même bout."];
  if (b.forme === "branches") return [`Ce sentier a plusieurs branches, avec ${b.bouts.length} bouts. Il ne forme pas une seule boucle.`];
  if (b.forme === "autre") return ["L'ONF dessine ce sentier en plusieurs morceaux ou branches\u00a0: rundata.re ne peut pas dire où sont ses bouts, ni s'il forme une boucle."];
  const seul = `Ce sentier n'est pas une boucle\u00a0: ses deux bouts sont à ${dist(b.ecart_m ?? 0)} l'un de l'autre à vol d'oiseau. L'ONF ne dit pas de quel bout partir.`;
  if (b.en_chemin) return [`Ce sentier a une boucle en chemin. Ses deux bouts sont à ${dist(b.ecart_m ?? 0)} l'un de l'autre à vol d'oiseau. L'ONF ne dit pas de quel bout partir.`];
  if (b.retour) {
    const d = b.retour.dplus ? ` et environ ${nombre(b.retour.dplus)}\u00a0m de montée` : ", presque sans montée";
    return [seul, `Un retour à pied relie ses deux bouts sur la carte de l'ONF, par ${enumeration(b.retour.par.map(nommer))}\u00a0: ${km1(b.retour.km)} en tout${d}, sentier compris. rundata.re n'en connaît pas la difficulté.`];
  }
  if (b.sans_retour === "ferme" || b.sans_retour === "partie") return [seul, `Le retour par d'autres sentiers passe par un sentier que l'ONF donne ${b.sans_retour === "partie" ? "en partie fermé" : "fermé"}\u00a0: ne pas le prendre.`];
  if (b.sans_retour === "inconnu") return [seul, `Le retour par d'autres sentiers passe par un sentier ou une route dont rundata.re ne peut pas dire s'il est ouvert à pied\u00a0: il n'est pas proposé ici.`];
  if (b.sans_retour === "montee") return [seul, `Un retour existe sur la carte de l'ONF, mais sa montée n'est pas connue\u00a0: il n'est pas proposé ici.`];
  if (b.sans_retour === "aucun") return [seul, `rundata.re ne trouve pas de boucle de ${RETOUR_KM}\u00a0km ou moins par les autres sentiers et routes de l'ONF.`];
  return [seul];
}
/** The same in one text, for the tool. */
export const retourDit = (b: Bouts): string => retourPhrases(b).join(" ");

/** « Bout du bas », « Bout du haut » when their altitudes tell them apart, else « Un bout », « L'autre bout ». */
export function nomBout(b: Bouts, i: number): string {
  if (b.forme === "boucle") return "Là où la boucle se referme";
  if (b.forme === "raquette") return "Le bout d'où part la boucle";
  if (b.bouts.length !== 2) return `Bout ${i + 1}`;
  const [x, y] = b.bouts;
  if (x.alt != null && y.alt != null && y.alt - x.alt >= 20) return i ? "Bout du haut" : "Bout du bas";
  return i ? "L'autre bout" : "Un bout";
}

/** Where an end is beyond what touches it: « Chemin Mallet à moins de 10 m », « lieu-dit Sans Souci à 400 m ». */
export function reperesBout(x: BoutDit): string[] {
  const a = (m: number) => (m < 10 ? "à moins de 10\u00a0m" : `à ${dist(m)}`);
  return [x.route ? `${x.route.nom} ${a(x.route.m)}` : "", x.lieu ? `${x.lieu.nom} ${a(x.lieu.m)}` : ""].filter(Boolean);
}
export const carteBout = (x: { lat: number; lon: number }) => `https://www.openstreetmap.org/?mlat=${x.lat}&mlon=${x.lon}#map=17/${x.lat}/${x.lon}`;
