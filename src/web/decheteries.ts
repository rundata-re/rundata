/**
 * The déchèteries (/decheteries): for each one of the TCO and of the CASUD, the skips that still take waste and those
 * that are full, as the staff last said, a block per commune with its anchor. Cut from the copy web:dechets, read
 * against the time: an update of more than 6 hours is said to be checked on the spot. Then the other communes' sites,
 * from the ADEME's directory, with the site of their intercommunalité for their hours. One title per commune; the TCO's
 * points of voluntary drop-off folded in their commune's block, asked when opened (pointsFile, POINTS_SCRIPT).
 */
import { porte, type Porte } from "./aller.js";
import type { Cached } from "../cache.js";
import { slugify } from "./places.js";
import * as bornes from "../vie/bornes-tco.js";
import * as dech from "../vie/decheteries.js";
import * as tcoCommuniques from "../providers/tco-communiques.js";
import { DECHETERIE_UNREAD } from "../tools/decheteries.js";
import type { Alerte, DechetsAnswer } from "./data.js";
import { connectorCta, crumbBar, crumbs, loading, sourcesNote, webPage } from "./domains.js";
import { brut, href as lienSur, html, type Html } from "./html.js";
import { DESCRIPTION_MAX, icon, layout, leJour } from "./pages.js";
import { hash } from "./pwa.js";
import { script } from "./scripts-declares.js";

// The texts of the page, worded for the site.
export const TITLE = "Déchèteries : adresses, bennes en direct (TCO, CASUD) · 974";
// A short title (it made 5 lines on a phone), its detail said in the sentence under it.
const H1 = "Les déchèteries de l'île";
const SOUS_TITRE = "Les bennes en direct dans l'Ouest, au Tampon et à Saint-Joseph.";
const LEAD = "Pour chaque déchèterie du TCO et de la CASUD, les bennes qui acceptent encore vos déchets et celles qui sont pleines, d'après les agents sur place (toutes les 2 heures environ au TCO, le matin à la CASUD). Celles du TCO sont ouvertes 7 jours sur 7, celles de la CASUD du lundi au samedi.";
const UNREAD = "État des bennes non disponible pour le moment.";
const CHECK = "Mise à jour il y a plus de 6 h : à vérifier sur place.";
const CHARGE = "Chargement de la liste…";
const ECHEC = "La liste n'a pas pu être chargée\u00a0: réessayez.";

export const anchorOf = (commune: string) => slugify(commune);

/** « Déchèteries de La Réunion (974) à 17:00 : … », the time of the West's latest update while it is recent. */
export function descriptionOf(sites: dech.SiteNow[]): string {
  // The newest update by its time, said with its day (« le 05/11 à 05:07 »).
  const fresh = sites.filter((s) => s.a_jour && s.mis_a_jour).map((s) => s.mis_a_jour!).sort((x, y) => (x.split(" ")[1] ?? "").localeCompare(y.split(" ")[1] ?? ""));
  const at = fresh.length ? ` ${leJour(fresh[fresh.length - 1])}` : "";
  // With the time, in fewer words (wording validated on 24/11/2026): the whole sentence and the time made 162 signs, never shown.
  const full = `Déchèteries de La Réunion (974)${at} : où déposer déchets verts, encombrants, gravats ; bennes pleines en direct (TCO, CASUD).`;
  const short = "Déchèteries de La Réunion (974) : où déposer déchets verts, encombrants, gravats, dans toute l'île ; bennes pleines en direct (TCO, CASUD).";
  return at && full.length <= DESCRIPTION_MAX ? full : short;
}

function siteCard(s: dech.SiteNow, g: Porte, unread = false): Html {
  const state = unread
    ? html`<p class="note">${UNREAD}</p>`
    : s.a_jour
    ? html`<p class="note">Mis à jour ${leJour(s.mis_a_jour!)} par les agents.</p>${
      s.refuse.length ? html`<p><b>Benne pleine :</b> ${s.refuse.join(", ")}.</p>` : html`<p><b>Toutes les bennes acceptent.</b></p>`}${
      s.accepte.length ? html`<p><b>Accepté :</b> ${s.accepte.join(", ")}.</p>` : ""}`
    : html`<p class="note">${CHECK}${s.mis_a_jour ? html` Dernière mise à jour : ${s.mis_a_jour}.` : ""}</p>`;
  const go = g.aller({ nom: s.nom, lat: s.lat, lon: s.lon, adresse: s.adresse ? `${s.adresse}, ${s.commune}` : undefined, ou: s.commune });
  const hours = s.horaires ? html`<p>Horaires\u00a0: ${s.horaires}.</p>` : "";
  // icon(), go (the « Y aller » button): HTML the site writes itself.
  return html`<div class="card">${brut(icon("pin"))}<p class="dech-nom"><a href="${lienSur(s.lien)}" rel="noopener">${s.nom}</a></p>${s.adresse ? html`<p>${s.adresse}</p>` : ""}${hours}${go ? html`<p>${brut(go)}</p>` : ""}${state}</div>`;
}

/** The TCO's notices that close a déchèterie, running now, with their communes; their feed not read, said. */
function closures(data: Cached<DechetsAnswer> | null, now: Date): Html | Html[] {
  if (data?.value.avis_non_lus) return html`<p class="note">${DECHETERIE_UNREAD}</p>`;
  return tcoCommuniques.running(data?.value.avis ?? [], now, "decheterie").map((c) =>
    html`<p class="card" role="note">${tcoCommuniques.line(c)} (${c.communes.join(", ")}). <a href="${lienSur(c.lien)}" rel="noopener">Lire le communiqué</a></p>`);
}

function elsewhereCard(s: dech.Elsewhere, g: Porte): Html {
  const go = g.aller({ nom: s.nom, lat: s.lat, lon: s.lon, adresse: s.adresse ? `${s.adresse}, ${s.commune}` : undefined, ou: s.commune });
  // The link put in by a function: a « $ » in the name or the address is never read as a pattern.
  const hours = dech.hoursOf(s).replace(s.epci.nom, () => html`<a href="${lienSur(s.epci.site)}" rel="noopener">${s.epci.nom}</a>`.texte);
  // icon(), go, hours: HTML the site writes itself, from the ADEME's directory bundled with the site, as on main.
  return html`<div class="card">${brut(icon("pin"))}<p class="dech-nom">${s.nom}</p>${s.adresse ? html`<p>${s.adresse}</p>` : ""}${go ? html`<p>${brut(go)}</p>` : ""}<p class="note">${brut(hours.charAt(0).toUpperCase() + hours.slice(1))}.</p></div>`;
}

/**
 * A commune's sites, folded under its name, its number of sites and, in the West, its full skips: the 43 cards made
 * 20 000 px on a phone. The full skips counted from what the cards say (a site updated recently enough), and said only
 * when there is one: no « aucune » deduced. A link to the commune opens it (UNFOLD_SCRIPT), a search in the page too.
 */
function communeBlock(c: string, cards: Html[], pleines = 0, points: Html | "" = ""): Html {
  const count = `${cards.length}\u00a0déchèterie${cards.length > 1 ? "s" : ""}`;
  const full = pleines ? ` · ${pleines}\u00a0benne${pleines > 1 ? "s" : ""} pleine${pleines > 1 ? "s" : ""}` : "";
  return html`<section id="${anchorOf(c)}" aria-labelledby="h-${anchorOf(c)}">
  <details class="pli"><summary><h2 id="h-${anchorOf(c)}">${c} <small>· ${count}${full}</small></h2></summary>
  <div class="two">${cards}</div>${points}</details>
</section>`;
}

const pluriel = (n: number, mot: string) => `${n}\u00a0${mot}${n > 1 ? "s" : ""}`;

/** A district of the TCO's points, as its fold says it: name, number of points, one line per point. */
export type Quartier = { q: string; n: string; l: { t: string; r?: string }[] };

/**
 * The TCO's points of voluntary drop-off of a commune, a list per district: street, number of bins and the TCO's
 * landmark in its own words (often in capitals, quoted, never rewritten). The words written here, the page's script
 * only puts them as text.
 */
export function pointsOf(c: string): Quartier[] {
  const here = bornes.POINTS.filter((p) => p.commune === c);
  return [...new Set(here.map((p) => p.quartier ?? ""))].map((q) => {
    const ici = here.filter((p) => (p.quartier ?? "") === q);
    return {
      q: q || "Quartier non précisé",
      n: `· ${pluriel(ici.length, "point")}`,
      l: ici.map((p) => ({ t: `${p.rue ?? "Sans nom de rue"} · ${pluriel(p.bornes, "borne")}`, ...(p.repere ? { r: `repère du TCO\u00a0: «\u00a0${p.repere}\u00a0»` } : {}) })),
    };
  });
}

// The points, a file per commune asked when its fold opens: in the page, they made most of its weight.
let fichiers: Map<string, string> | undefined;
const fichiersPoints = () => (fichiers ??= new Map(bornes.COMMUNES.map((c) => [anchorOf(c), JSON.stringify(pointsOf(c))])));
let version: string | undefined;
const versionPoints = () => (version ??= String(hash([...fichiersPoints().values()].join("\n"))));
export const POINTS_FILE = /^\/decheteries\/points-([a-z0-9-]+)-(\w+)\.json$/;
/** A commune's points, at an address that changes with them (immutable for a year). */
export const pointsPath = (c: string) => `/decheteries/points-${anchorOf(c)}-${versionPoints()}.json`;

export function pointsFile(p: string): Response | null {
  const m = POINTS_FILE.exec(p);
  const corps = m && fichiersPoints().get(m[1]);
  if (!m || !corps) return null;
  return new Response(corps, {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": m[2] === versionPoints() ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" },
  });
}

/** A West commune's points, folded inside its block, under the commune's one title; asked when opened (POINTS_SCRIPT). */
function pointsFold(c: string): Html | "" {
  const n = bornes.POINTS.filter((p) => p.commune === c).length;
  if (!n) return "";
  return html`<section id="bornes-${anchorOf(c)}" class="pts-c"><details class="sous-pli" data-points="${pointsPath(c)}"><summary><b>Bornes d'apport volontaire</b> <small>· ${pluriel(n, "point")} d'apport</small></summary><div class="pts"><p class="note">${CHARGE}</p></div></details></section>`;
}

/**
 * The fold of a commune's points, opened: its file asked once (again after a failure), its districts written as text,
 * each folded (Saint-Paul open made 21 700 px on a phone). A link to #bornes-<commune> opens it and its commune.
 */
export const POINTS_SCRIPT = `(()=>{const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x)e.textContent=x;return e};
const load=(d)=>{if(d.dataset.pris)return;d.dataset.pris="1";const box=d.querySelector(".pts");fetch(d.dataset.points).then((r)=>{if(!r.ok)throw 0;return r.json()}).then((l)=>{box.replaceChildren(...l.map((q)=>{const s=el("details","sous-pli"),m=el("summary"),u=el("ul");m.append(el("b","",q.q)," ",el("small","",q.n));for(const p of q.l){const li=el("li","",p.t);if(p.r)li.append(el("span","note",p.r));u.append(li)}s.append(m,u);return s}))}).catch(()=>{delete d.dataset.pris;box.replaceChildren(el("p","note",${JSON.stringify(ECHEC)}))})};
document.querySelectorAll("details[data-points]").forEach((d)=>{d.addEventListener("toggle",()=>{if(d.open)load(d)});if(d.open)load(d)});
const go=()=>{const t=location.hash&&document.getElementById(location.hash.slice(1));const d=t&&t.querySelector(":scope>details[data-points]");if(!d)return;d.open=true;const o=d.parentElement.closest("details");if(o)o.open=true};go();addEventListener("hashchange",go)})();`;

/** The index of the TCO's points (/decheteries#bornes): what they are, and a link to each commune's. */
function bornesSection(): Html {
  const liens = bornes.COMMUNES.map((c) => html`<li><a href="#bornes-${anchorOf(c)}">${c}</a> · ${pluriel(bornes.POINTS.filter((p) => p.commune === c).length, "point")} d'apport</li>`);
  return html`<section id="bornes" aria-labelledby="h-bornes">
  <div class="sec-h"><h2 id="h-bornes">Bornes d'apport volontaire dans l'Ouest</h2></div>
  <p class="note">${`${bornes.POINTS.length} points d'apport, ${bornes.FROM_TCO}. ${bornes.KIND_UNKNOWN}`}</p>
  <ul>${liens}</ul>
</section>`;
}

// Built once: the bundled points do not change between visits.
let BORNES: Html | undefined;

export function decheteriesPage(origin: string, data: Cached<DechetsAnswer> | null, now = new Date(), alerte?: Alerte): string {
  const g = porte(alerte);
  const path = "/decheteries";
  const sites = dech.sitesNow(data?.value.etats, now);
  const description = descriptionOf(data ? sites : []);
  // All the TCO's updates too old: said once, above its sites (the tool says the same).
  const fige = data && !data.value.absents?.includes("tco") ? dech.tcoFige(data.value.etats, now) : undefined;
  // crumbBar(), loading(), sourcesNote(), connectorCta() and the « Y aller » sheet: HTML the site writes itself.
  const band = html`${brut(crumbBar("Déchèteries"))}
<div class="wrap intro"><div class="pitch">
  <p class="pill">${data && sites.some((s) => s.a_jour) ? html`<span class="dot"></span>` : ""}État des bennes · déchèteries du TCO et de la CASUD</p>
  <h1>${H1}</h1>
  <p class="lead">${SOUS_TITRE} ${LEAD}</p>
  ${closures(data, now)}
  ${fige ? html`<p class="note">${fige}</p>` : ""}
  ${data ? "" : brut(loading("L'état des bennes"))}
</div></div>`.texte;
  const blocks = dech.LIVE_COMMUNES.map((c) => {
    const here = sites.filter((s) => s.commune === c);
    const unread = (s: dech.SiteNow) => !!data?.value.absents?.includes(s.par);
    return communeBlock(c, here.map((s) => siteCard(s, g, unread(s))), data ? here.reduce((n, s) => n + (s.a_jour ? s.refuse.length : 0), 0) : 0, pointsFold(c));
  }).map((b, i) => html`${i ? "\n" : ""}${b}`);
  const elsewhere = html`<section aria-labelledby="h-ailleurs">
  <div class="sec-h"><h2 id="h-ailleurs">Les autres communes</h2></div>
  <p class="note">${`Déchèteries ${dech.FROM_ADEME}. Seuls le TCO et la CASUD publient l'état des bennes en direct.`}</p>
</section>
<div class="plis">
${dech.ELSEWHERE_COMMUNES.map((c, i) => html`${i ? "\n" : ""}${communeBlock(c, dech.ELSEWHERE.filter((s) => s.commune === c).map((s) => elsewhereCard(s, g)))}`)}
</div>`;
  const others = html`<section><p><a href="/collecte">Les jours de collecte de votre rue →</a></p>
  ${data ? brut(sourcesNote(data.value.sources, data)) : ""}</section>`;
  const body = html`<div class="plis">
${blocks}
</div>
${BORNES ??= bornesSection()}
${elsewhere}
${others}
${brut(connectorCta("annuaire_services_publics", "les déchèteries"))}${brut(g.feuille)}${brut(script(POINTS_SCRIPT))}`.texte;
  return layout(origin, { title: TITLE, description, path, jsonld: [crumbs(origin, "Déchèteries", path), webPage(origin, path, TITLE, description, data)], alerte }, band, g.ligne + body);
}
