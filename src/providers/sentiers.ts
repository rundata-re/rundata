/**
 * The hiking trails and forest roads of La Réunion managed by the ONF, and whether each is open: the layer behind
 * the ONF's public map of closed trails (onf.fr, « Randonnée à La Réunion : connaître les sentiers fermés »), kept up to
 * date by its agents from the prefect's orders and its own decisions. An ArcGIS feature service, no account: one call
 * for the trails, one for the roads, one for the date of the last edit. The lines come simplified (about 100 m), enough
 * to tell which trails pass near a place.
 *
 * Trails outside the ONF's management (« hors gestion ONF ») are listed with an unknown state: the ONF does not say.
 */
import type { Cache, Cached } from "../cache.js";
import { getJson } from "../http.js";
import type { SourceInfo } from "../types.js";

export const SOURCE: SourceInfo = {
  id: "onf_sentiers",
  nom: "Sentiers et routes forestières ouverts ou fermés (ONF La Réunion)",
  organisme: "Office national des forêts, direction régionale de La Réunion",
  licence: "Information publique (carte des sentiers de l'ONF)",
  attribution: "ONF La Réunion",
  url: "https://www.onf.fr/vivre-la-foret/+/b90::randonnee-la-reunion-connaitre-les-sentiers-fermes.html",
};

const SERVICE = "https://services1.arcgis.com/Y4HgaQpzkE7kenlE/arcgis/rest/services/Sentiers_La_Reunion_public/FeatureServer";
const TRAILS = 5;
const ROADS = 4;
// The ONF edits the map a few times a week; an hour is plenty.
const FRESH_SECONDS = 3600;

export type Statut = "ouvert" | "fermé" | "hors gestion ONF" | "inconnu";
type Point = [number, number];

export interface Sentier {
  nom: string;
  statut: Statut;
  /** Why it is closed: « Sentier dégradé », « Danger éboulement… ». */
  cause?: string;
  /** When it reopens, or the conditions: « Réouverture 2026 », « Fermé jusqu'au 30/10/26 inclus… ». */
  info?: string;
  longueur_km: number;
  /** Simplified line, longitude and latitude. */
  points: Point[];
}

export interface Route {
  nom: string;
  circulation: string;
  cause?: string;
  info?: string;
  vitesse_max?: string;
  reglementation?: string;
  longueur_km: number;
  points: Point[];
}

export interface Carte {
  sentiers: Sentier[];
  routes: Route[];
  /** When the ONF last edited the layer, ISO. */
  mise_a_jour?: string;
}

interface Feature {
  attributes: Record<string, string | number | null>;
  geometry?: { paths?: Point[][] };
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "") || undefined;
/**
 * A notice of the map: the ONF writes the date and the cause in one field, a space between them (« Fermé le 02/06/26
 * Désordres constatés… », Sentier Bayonne on 04/11/2026). A date followed by a capital starts a new part: « · » between.
 */
export const avis = (v: unknown) => clean(v)?.replace(/(\d{1,2}\/\d{1,2}\/\d{2,4}) (?=\p{Lu})/gu, "$1 · ");

export function statut(v: unknown): Statut {
  const s = String(v ?? "").toLowerCase();
  if (s.includes("hors gestion")) return "hors gestion ONF";
  if (s.includes("ferm")) return "fermé";
  if (s.includes("ouvert")) return "ouvert";
  return "inconnu";
}

const line = (f: Feature): Point[] => (f.geometry?.paths ?? []).flat();

// A closed trail's notice that opens it on weekends, in the ONF's words: « Fermé du lundi au vendredi, ouvert le
// week-end », « Sentier ouvert les samedis et dimanches durant cette période ».
const WEEKEND = /ouverte?s? (?:le week-end|les week-ends|les samedis et dimanches|le samedi et le dimanche)/i;

type Avis = { cause?: string; info?: string; precision?: string };

/** The words of a notice that open a closed trail on weekends, when it has them. */
const weekendAvis = (x: Avis) => [x.cause, x.info ?? x.precision].find((v): v is string => !!v && WEEKEND.test(v));

// The last day of a notice, as the ONF writes it: « Fermé jusqu'au 30/10/26 inclus - Sentier ouvert les samedis… ».
const JUSQU = /jusqu['’](?:au|à) (\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/i;
// The same in words, as the ONF writes it too (« Fermé jusqu'au 18 décembre 2026 inclus »): read so that the notice ends
// (28/12/2026: « jusqu'au 3 janvier 2027 » still opened the trail on weekends after it).
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const JUSQU_MOIS = new RegExp(`jusqu['’](?:au|à) (\\d{1,2})(?:er)? (${MOIS.join("|")}) (\\d{4})\\b`, "i");

/**
 * The last day of a weekend notice (nuance()), when it gives one: as written (« 30/10/26 »), as a day (2026-10-30), and
 * whether it has passed in La Réunion. The map keeps such a notice after its last day (Sentier de Montplaisir, map of
 * 27/10/2026, still read on 06/11): past it, the notice opens nothing.
 */
export function finWeekEnd(x: Avis, now = new Date()): { dit: string; jour: string; passe: boolean } | undefined {
  if (!weekendAvis(x)) return undefined;
  const textes = [x.cause, x.info ?? x.precision];
  const mot = textes.map((v) => v?.match(JUSQU_MOIS)).find(Boolean);
  const m = textes.map((v) => v?.match(JUSQU)).find(Boolean) ?? (mot ? [mot[0], mot[1].padStart(2, "0"), String(MOIS.indexOf(mot[2].toLowerCase()) + 1).padStart(2, "0"), mot[3]] : undefined);
  if (!m) return undefined;
  const jour = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const today = new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  return { dit: `${m[1]}/${m[2]}/${m[3]}`, jour, passe: jour < today };
}

/** A weekend notice that still opens the trail on `now`: one without a last day, or whose last day has not passed. */
export const ouvertWeekEnd = (x: Avis, now = new Date()) => !!weekendAvis(x) && !finWeekEnd(x, now)?.passe;

/**
 * A trail closed on the ONF's map whose notice opens it on weekends: the map's state with the notice beside it, the
 * same words every day until the notice's last day. The trail stays as the map classes it (counted, listed, drawn
 * closed): a copy of a page, a GPX kept, an answer read later outlive midnight, and a state of the day would then be
 * wrong. Past its last day (finWeekEnd()), the notice opens nothing: it is quoted as it is, as the trail's motif,
 * without « ouvert », which an assistant would repeat as an open trail on Saturday.
 */
export function nuance(x: Avis, now = new Date()): string | undefined {
  const avis = weekendAvis(x);
  if (!avis) return undefined;
  return ouvertWeekEnd(x, now)
    ? `Fermé sur la carte de l'ONF\u00a0; ouvert le samedi et le dimanche d'après l'avis de l'ONF\u00a0: « ${avis} »`
    : `Fermé sur la carte de l'ONF\u00a0; avis de l'ONF\u00a0: « ${avis} »`;
}

/** Why a trail is closed and until when, as its notice says: nuance() first when there is one, then the rest of the notice. */
export function motifs(x: Avis, now = new Date()): string[] {
  const n = nuance(x, now);
  const rest = [x.cause, x.info ?? x.precision].filter((v): v is string => !!v);
  return n ? [n, ...rest.filter((v) => !WEEKEND.test(v))] : rest;
}

/** Between brackets after a trail name: the cause alone, or the whole notice when it is a weekend one, with its date. */
export const raison = (x: Avis, now = new Date()) => (nuance(x, now) ? motifs(x, now).join(" · ") : x.cause);

export function parseTrails(features: Feature[]): Sentier[] {
  return features
    .filter((f) => clean(f.attributes.WS_NomIti))
    .map((f) => {
      const a = f.attributes;
      return {
        nom: clean(a.WS_NomIti)!.replace(/\s*\(hors gestion ONF\)\s*$/i, ""),
        statut: statut(a.WS_Statut),
        cause: avis(a.WS_InfCaus),
        info: avis(a.WS_InfDate),
        longueur_km: Math.round(Number(a.WS_LongM ?? 0) / 100) / 10,
        points: line(f),
      };
    });
}

export function parseRoads(features: Feature[]): Route[] {
  return features
    .filter((f) => clean(f.attributes.WR_NomRF))
    .map((f) => {
      const a = f.attributes;
      return {
        nom: clean(a.WR_NomRF)!,
        // « Circulation autorisé » on some rows.
        circulation: (clean(a.WR_Circ) ?? "inconnue").replace(/^Circulation autorisé$/, "Circulation autorisée"),
        cause: avis(a.WR_InfCaus),
        info: avis(a.WR_InfDate),
        vitesse_max: clean(a.WR_InfVMax),
        reglementation: clean(a.WR_IntRegl),
        longueur_km: Math.round(Number(a.WR_LongKm ?? 0) * 10) / 10,
        points: line(f),
      };
    });
}

const query = (layer: number, fields: string) =>
  `${SERVICE}/${layer}/query?${new URLSearchParams({
    where: "1=1",
    outFields: fields,
    returnGeometry: "true",
    outSR: "4326",
    maxAllowableOffset: "0.001",
    geometryPrecision: "4",
    f: "json",
  })}`;

/** Shared through KV (web/partagees.ts): /volcan's copy, built by the scheduled event, read a data center's own map. */
export const KEY = "onf:sentiers";

/**
 * The trails the ONF manages, by name: open or closed on its map somewhere. Not those « hors gestion ONF », nor those
 * without a state, which a count of the trails it follows would say open (04/11/2026: 53 and 2 of 351).
 */
export const geres = (sentiers: Sentier[]): Set<string> => new Set(sentiers.filter((s) => s.statut === "ouvert" || s.statut === "fermé").map((s) => s.nom));
/** The trails of its map it does not manage or gives no state for, by name. */
export const sansEtat = (sentiers: Sentier[]): number => {
  const g = geres(sentiers);
  return new Set(sentiers.map((s) => s.nom).filter((n) => !g.has(n))).size;
};

/** The ONF's map, read now. */
export async function lire(): Promise<Carte> {
  const [trails, roads, meta] = await Promise.all([
    getJson<{ features: Feature[] }>(SOURCE.id, query(TRAILS, "WS_NomIti,WS_Statut,WS_InfCaus,WS_InfDate,WS_LongM"), 25_000),
    getJson<{ features: Feature[] }>(SOURCE.id, query(ROADS, "WR_NomRF,WR_Circ,WR_InfCaus,WR_InfDate,WR_InfVMax,WR_IntRegl,WR_LongKm"), 25_000),
    getJson<{ editingInfo?: { dataLastEditDate?: number } }>(SOURCE.id, `${SERVICE}/${TRAILS}?f=json`, 15_000).catch(() => null),
  ]);
  if (!trails.features?.length) throw new Error("carte des sentiers vide");
  const edited = meta?.editingInfo?.dataLastEditDate;
  return {
    sentiers: parseTrails(trails.features),
    routes: parseRoads(roads.features ?? []),
    mise_a_jour: edited ? new Date(edited).toISOString() : undefined,
  };
}

/** The year of a day at La Réunion (UTC+4). */
const yearAt = (t: Date) => new Date(t.getTime() + 4 * 3600_000).getUTCFullYear();
/** « 30/12/2026 »: the day of the map at La Réunion. */
const dayOfMap = (iso: string) => new Date(Date.parse(iso) + 4 * 3600_000).toISOString().slice(0, 10).split("-").reverse().join("/");
/**
 * A reopening the ONF announces for a year gone (« Réouverture 2026 » read on 01/01/2027): its words kept as they are,
 * said as the ONF's with the day of its map, never corrected nor taken for this year's.
 */
export function dite(info: string | undefined, now: Date, miseAJour?: string): string | undefined {
  if (!info || !/r[ée]ouverture/i.test(info)) return info;
  const years = [...info.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  if (!years.length || Math.max(...years) >= yearAt(now)) return info;
  return `${info} (d'après la carte de l'ONF${miseAJour ? ` du ${dayOfMap(miseAJour)}` : ""})`;
}
/** The map with dite() on each notice, for the day `now`. */
export const ditePour = (c: Carte, now: Date): Carte => ({
  ...c,
  sentiers: c.sentiers.map((s) => (dite(s.info, now, c.mise_a_jour) === s.info ? s : { ...s, info: dite(s.info, now, c.mise_a_jour) })),
  routes: c.routes.map((r) => (dite(r.info, now, c.mise_a_jour) === r.info ? r : { ...r, info: dite(r.info, now, c.mise_a_jour) })),
});

/** The ONF's map, its reopenings of a year gone said as its own (dite()) on the day `now`. */
export async function carte(cache: Cache, now = new Date()): Promise<Cached<Carte>> {
  const c = await cache.get(KEY, FRESH_SECONDS, lire);
  return { ...c, value: ditePour(c.value, now) };
}
