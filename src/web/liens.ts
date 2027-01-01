/**
 * The links between the weather, the hikes and the communes (audit §13): the hikes around a place on its weather page,
 * the weather nearest a trail on its page, the weather of the communes where something happens this weekend. Worked out
 * from the bundled traces and places, and from the copies of the pages already there: nothing is fetched.
 */
import type { Cached } from "../cache.js";
import { distanceKm, localTime } from "../geo.js";
import * as traces from "../providers/traces.js";
import * as fire from "../tools/feux.js";
import { chiffresRandonnee, kmRandonnee } from "../tools/parcours.js";
import { repris, luLe, silentOf } from "../tools/agenda.js";
import { secteur } from "../tools/sentiers.js";
import { de, nombre } from "../tools/format.js";
import { secteurNamed } from "../traces/secteurs.js";
import type { AgendaAnswer, RandonneesAnswer, TrailItem } from "./data.js";
import { echappe as esc, href as lienSur, html, type Html } from "./html.js";
import type { Live } from "./pages.js";
import { PAGES, type PlacePage } from "./places.js";
import { gardee } from "./sitemap-gardees.js";

// Hikes farther than this from a place are not « around » it.
const AROUND_KM = 12;
const AROUND_MAX = 5;

let routePoints: { r: traces.Randonnee; points: [number, number][] }[] | undefined;
/** Every hike's points, once per isolate: a few thousand, decoded from the bundle. */
const routes = () => (routePoints ??= traces.RANDONNEES.map((r) => ({ r, points: r.lignes.flatMap((l) => traces.decode(l)) })));

/** The hikes passing nearest a point, the nearest first, within AROUND_KM. */
export function hikesNear(lon: number, lat: number, max = AROUND_MAX): { r: traces.Randonnee; km: number }[] {
  return routes()
    .map(({ r, points }) => ({ r, km: points.reduce((m, [x, y]) => Math.min(m, distanceKm(lon, lat, x, y)), Infinity) }))
    .filter((x) => x.km <= AROUND_KM)
    .sort((x, y) => x.km - y.km)
    .slice(0, max);
}

/** The weather page nearest a point: a commune or one of the places with a page (Maïdo, Piton de la Fournaise…). */
export function weatherNear(lon: number, lat: number): PlacePage {
  return PAGES.reduce((best, p) => (distanceKm(lon, lat, p.place.lon, p.place.lat) < distanceKm(lon, lat, best.place.lon, best.place.lat) ? p : best));
}

const kmFr = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** « Randonner autour de Cilaos » on a place's weather page: its nearest hikes with their state, and its sector. */
export function hikesAround(p: PlacePage, hikes: Cached<RandonneesAnswer> | null | undefined): string {
  const near = hikesNear(p.place.lon, p.place.lat);
  const sector = secteurNamed(secteur(p.place.lon, p.place.lat).secteur);
  if (!near.length && !sector) return "";
  const cards = new Map((hikes?.value.randonnees ?? []).map((h) => [h.slug, h]));
  const state = (slug: string): Html | "" => {
    const h = cards.get(slug);
    if (!h) return "";
    return h.fermes.length ? html`<span class="q-mauvaise">${h.fermes.length} tronçon${h.fermes.length > 1 ? "s" : ""} fermé${h.fermes.length > 1 ? "s" : ""}</span>` : h.onf > h.inconnus.length ? html`<span class="q-bonne">ouvert</span>` : html`<span class="q-none">état non suivi</span>`;
  };
  const list = near.length
    ? html`<ul class="rows eau">${near.map(({ r, km }) => html`<li><span><a href="/randonnees/${r.slug}">${r.nom}</a> <small>${kmFr(kmRandonnee(r))} km · +${nombre(chiffresRandonnee(r).dplus ?? r.dplus)}\u00a0m · passe à ${kmFr(km)} km</small></span>${state(r.slug)}</li>`)}</ul>`
    : "";
  return html`<section aria-labelledby="h-rando">
  <h2 id="h-rando">Randonner autour ${de(p.nom)}</h2>
  ${list ? html`<div class="card">${list}</div>` : ""}
  ${sector ? html`<p class="note"><a href="/randonnees/${sector.slug}">Randonnée ${sector.dans} : tous les sentiers, ceux qui sont fermés, les accès →</a></p>` : ""}
</section>`.texte;
}

/** « Météo Cilaos » on a trail's or a hike's page, from the middle of its line, and the vigilance. */
export function weatherForTrace(points: [number, number][]): string {
  if (!points.length) return "";
  const [lon, lat] = points[Math.floor(points.length / 2)];
  const p = weatherNear(lon, lat);
  return html`<p class="note">Avant de partir : <a href="/meteo/${p.slug}">météo ${p.nom}</a>, mesurée et prévue, et <a href="/vigilance">la vigilance de Météo-France</a>.</p>`.texte;
}

// The summits whose cloud sea of the morning is told (tools/nuages.ts): on a place's page, or on /randonnees for the
// Piton des Neiges, which has none. Most climbs to the Grand Bénare start at the Maïdo: its line is the Maïdo's, with
// the height between the two (2 898 m, the Maïdo's 2 197 m). Worded for the site.
export interface Summit {
  lon: number;
  lat: number;
  lieu: string;
  href: string;
  /** The copy the link leads to, which tells it: a place's page or the hikers' page. */
  copy: string;
  /** The line of /randonnees that tells it, when that is where the link leads. */
  haut?: string;
  apres?: string;
}
const SUMMITS: Summit[] = [
  { lon: 55.38757, lat: -21.06885, lieu: "au Maïdo", href: "/meteo/maido#mer-de-nuages", copy: "web:lieu:maido" },
  {
    lon: 55.42217, lat: -21.11613, lieu: "au Maïdo", href: "/meteo/maido#mer-de-nuages", copy: "web:lieu:maido",
    apres: "Le sommet du Grand Bénare est environ 700\u00a0m plus haut que le Maïdo.",
  },
  { lon: 55.48003, lat: -21.09945, lieu: "au Piton des Neiges", href: "/randonnees#mer-de-nuages", copy: "web:randonnees", haut: "Piton des Neiges" },
  { lon: 55.68916, lat: -21.22227, lieu: "au Pas de Bellecombe", href: "/meteo/piton-de-la-fournaise#mer-de-nuages", copy: "web:lieu:piton-de-la-fournaise" },
];
// A trail within this of a summit reaches it: the summit at one end, or on the way.
const SUMMIT_KM = 0.5;

/** The summit a trail or a hike reaches, if any. */
export function summitOf(points: [number, number][]): Summit | undefined {
  return SUMMITS.find((x) => points.some(([lon, lat]) => distanceKm(lon, lat, x.lon, x.lat) <= SUMMIT_KM));
}

/** Whether the copy of the page the link leads to tells the morning's cloud sea: else the link would lead nowhere. */
export function cloudSeaTold(s: Summit, copy: Cached<{ prevision?: { mer_de_nuages?: unknown }; hauts?: { nom: string }[] }> | null | undefined): boolean {
  const v = copy?.value;
  return s.haut ? !!v?.hauts?.some((h) => h.nom === s.haut) : !!v?.prevision?.mer_de_nuages;
}

/** On a summit's trail's or hike's page, the link to the morning's cloud sea there. */
export function cloudSeaLink(s: Summit | undefined): string {
  return s ? html`<p class="note">Au-dessus ou dans les nuages ? <a href="${lienSur(s.href)}">Mer de nuages ${s.lieu} : la prévision</a> du modèle AROME de Météo-France, pas une mesure.${s.apres ? ` ${s.apres}` : ""}</p>`.texte : "";
}

/** The weather pages of the communes where something happens on a day: « Prévision : Saint-Paul, Le Port ». */
export function forecastLinks(communes: (string | undefined)[]): string {
  const pages = [...new Set(communes.filter((c): c is string => !!c))].map((c) => PAGES.find((p) => p.commune && p.nom === c)).filter((p): p is PlacePage => !!p);
  return pages.length ? html`<p class="note">Prévision météo : ${pages.map((p, i) => html`${i ? ", " : ""}<a href="/meteo/${p.slug}">${p.nom}</a>`)}.</p>`.texte : "";
}

/** How many of the commune's trails its hiking tile names. */
export const SENTIERS_TUILE = 3;

/**
 * The trails the commune's hiking tile names: among those of the commune, those with a state, the ones people look for first
 * (web/sitemap-gardees.ts): the closed first, then in alphabetical order. One of them at least is closed when the commune
 * has a closed trail, which the tile counts above them (« 2 sentiers fermés »). Their state is the copy's,
 * the one of /randonnees and of each trail's page, said with the ONF map's date in the tile; a trail off the map is not
 * in it, and one without a state is never named: never said open.
 */
export function communeTrails(trails: TrailItem[]): TrailItem[] {
  const closedFirst = (x: TrailItem, y: TrailItem) => Number(y.etat === "fermé") - Number(x.etat === "fermé") || x.slug!.localeCompare(y.slug!);
  const listed = (t: TrailItem) => Number(gardee(`/sentiers/${t.slug}`));
  const ranked = trails.filter((t) => t.slug && t.etat !== "inconnu").sort((x, y) => listed(y) - listed(x) || closedFirst(x, y));
  const closed = ranked.find((t) => t.etat === "fermé");
  return [...(closed ? [closed] : []), ...ranked.filter((t) => t !== closed)].slice(0, SENTIERS_TUILE).sort(closedFirst);
}

const trailRow = (t: TrailItem) =>
  html`<li><span><a href="/sentiers/${t.slug!}">${t.nom}</a> ${t.km ? html`<small>${kmFr(t.km)} km${t.dplus != null ? ` · +${nombre(t.dplus)}\u00a0m` : ""}</small>` : ""}</span>${
  t.etat === "fermé" ? html` <span class="q-mauvaise">${t.partiel ? "en\u00a0partie fermé" : "fermé"}</span>` : t.etat === "ouvert" ? html` <span class="q-bonne">ouvert</span>` : ""}</li>`.texte;

/**
 * The commune's page's hiking tile: its ONF trails, those closed, a few of them by name, and its sector's page, which
 * names it (« Randonnée dans le Sud »); first, the fires seen by satellite in the commune, with the emergency numbers
 * (worded for the site).
 */
export function communeHikes(p: PlacePage, hikes: Cached<RandonneesAnswer> | null | undefined, now = new Date()): { nom: string; live?: Live; href: string; foot?: string; more?: string } | undefined {
  const sector = secteurNamed(secteur(p.place.lon, p.place.lat).secteur);
  const href = sector ? `/randonnees/${sector.slug}` : "/randonnees";
  const nom = sector ? `Randonnée ${sector.dans}` : "Randonnée";
  if (!hikes) return { nom, href };
  // Its ONF trails as the tool counts them: every trail that runs through it, without those out of the ONF's hands or
  // without a state, which have no state to give. A copy built before #786 has no `communes`, only its first section's
  // `commune` (revisions.ts RENDU_LISIBLE no longer serves it): read as before, never a throw.
  const trails = hikes.value.secteurs.flatMap((z) => z.sentiers).filter((t) => (t.communes ?? [t.commune]).includes(p.nom) && t.etat !== "inconnu");
  const fires = hikes.value.feux?.detections.filter((d) => d.commune === p.nom) ?? [];
  const burning = fires.length ? `${esc(fire.tileLine(fires, now))} · <b>${esc(fire.URGENCE)}</b>` : "";
  const foot = burning ? `<a href="/feux">Voir la carte des feux →</a>` : undefined;
  if (!trails.length) return burning ? { nom: "Randonnée", href: "/feux", live: { valeur: "Point chaud", detail: burning }, foot } : undefined;
  const shut = trails.filter((t) => t.etat === "fermé").length;
  // All open: their number, never a bare « Sentiers ouverts » above « sur 15 » (« 15 sentiers ouverts », « sur 15 dans la
  // commune »): the detail's « sur N » needs a number before it.
  const open = trails.length;
  const named = communeTrails(trails);
  return {
    nom,
    href,
    foot,
    ...(named.length ? { more: `<ul class="rows eau cols">${named.map(trailRow).join("")}</ul>` } : {}),
    live: {
      valeur: shut ? `${shut} sentier${shut > 1 ? "s" : ""} fermé${shut > 1 ? "s" : ""}` : `${open} sentier${open > 1 ? "s" : ""} ouvert${open > 1 ? "s" : ""}`,
      // The ONF's own date of its map, else when we read it: a copy never says the state of another day.
      detail: `${burning ? `${burning} · ` : ""}sur ${trails.length} dans la commune, d'après la carte de l'ONF${onfWhen(hikes.value)}`,
    },
  };
}

const onfWhen = (v: RandonneesAnswer) => {
  // ISO, or « 27/10/2026 (ONF) » in a copy from the tool.
  const day = (iso?: string) => (!iso ? "" : /^\d\d\/\d\d\//.test(iso) ? iso.slice(0, 5) : Number.isFinite(Date.parse(iso)) ? localTime(new Date(iso)).split(" ")[0] : "");
  return day(v.carte_mise_a_jour) ? ` du ${day(v.carte_mise_a_jour)}` : day(v.carte_lue) ? ` lue le ${day(v.carte_lue)}` : "";
};

/** The commune's page's tile of outings: what its agendas announce in the two weeks. */
export function communeEvents(p: PlacePage, agenda: Cached<AgendaAnswer> | null | undefined, now = new Date()): Live | undefined {
  if (!agenda) return undefined;
  const rows = (agenda.value.evenements ?? []).filter((r) => r.commune === p.nom && repris(r));
  // Its own agendas that did not answer this time: their site, in short, first in the detail, the whole of it in the
  // title; the value follows the other sources, which answered (tools/injoignable.ts).
  const at = localTime(agenda.fetchedAt);
  // Those of the scheduled event too, whose last try failed, at the hour of that try (Saint-Denis, 20/11/2026).
  const silent = silentOf(agenda.value.indisponible, p.nom, at, now, agenda.value.non_lus, agenda.value.illisibles);
  const hour = (t: string) => `le ${t.split(" ")[0]} à ${t.split(" ")[1]}`;
  // A site that answered but could not be read: « lecture échouée », as the tile of the water notices (01/12/2026).
  const unread = silent.filter((x) => x.illisible).length;
  const many = !unread ? " sans réponse" : unread === silent.length ? ", lecture échouée" : " sans réponse ou lecture échouée";
  const said = silent.length > 1 ? `${silent.length} sites${many} (${hour(silent[0].at)})`
    : silent.length ? `${silent[0].site.replace(/^le /, "")}${silent[0].illisible ? "\u00a0: lecture échouée" : " sans réponse"} (${hour(silent[0].at)})` : undefined;
  const whole = silent.length ? silent.map((x) => x.texte).join(" ") : undefined;
  if (!rows.length && said) return { valeur: "Rien d'annoncé", detail: esc(said), title: whole };
  // Its own site read with nothing announced: said with the hour of the read, so that it is not taken for a commune not
  // read (wording validated on 23/11/2026: « d'ici quinze jours, d'après le site de la commune lu le 23/11 à 06:56 »).
  const read = agenda.value.sites_lus?.[p.nom]?.[0];
  if (!rows.length && read) return { valeur: "Rien d'annoncé", detail: `d'ici quinze jours, d'après le site de la commune lu ${luLe(read.lu_le)}` };
  if (!rows.length) return { valeur: "Rien d'annoncé", detail: "d'ici quinze jours dans les agendas lus" };
  const next = `le prochain : ${esc(rows[0].titre)}, ${esc(rows[0].quand)}${rows[0].source ? ` (Source\u00a0: ${esc(rows[0].source)})` : ""}`;
  const head = said ? esc(said) : undefined;
  return { valeur: `${rows.length} événement${rows.length > 1 ? "s" : ""}`, detail: head ? `${head} · ${next}` : `d'ici quinze jours ; ${next}`, title: whole };
}
