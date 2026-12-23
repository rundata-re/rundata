/**
 * The déchèteries (/decheteries): for each one of the TCO and of the CASUD, the skips that still take waste and those
 * that are full, as the staff last said, a block per commune with its anchor. Cut from the copy web:dechets, read
 * against the time: an update of more than 6 hours is said to be checked on the spot. Then the other communes' sites,
 * from the ADEME's directory, with the site of their intercommunalité for their hours.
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

// The texts of the page, worded for the site.
export const TITLE = "Déchèteries : adresses, bennes en direct (TCO, CASUD) · 974";
const H1 = "Les déchèteries de l'île, et les bennes en direct dans l'Ouest, au Tampon et à Saint-Joseph";
const LEAD = "Pour chaque déchèterie du TCO et de la CASUD, les bennes qui acceptent encore vos déchets et celles qui sont pleines, d'après les agents sur place (toutes les 2 heures environ au TCO, le matin à la CASUD). Celles du TCO sont ouvertes 7 jours sur 7, celles de la CASUD du lundi au samedi.";
const UNREAD = "État des bennes non disponible pour le moment.";
const CHECK = "Mise à jour il y a plus de 6 h : à vérifier sur place.";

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
  return html`<div class="card">${brut(icon("pin"))}<h3><a href="${lienSur(s.lien)}" rel="noopener">${s.nom}</a></h3>${s.adresse ? html`<p>${s.adresse}</p>` : ""}${hours}${go ? html`<p>${brut(go)}</p>` : ""}${state}</div>`;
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
  return html`<div class="card">${brut(icon("pin"))}<h3>${s.nom}</h3>${s.adresse ? html`<p>${s.adresse}</p>` : ""}${go ? html`<p>${brut(go)}</p>` : ""}<p class="note">${brut(hours.charAt(0).toUpperCase() + hours.slice(1))}.</p></div>`;
}

/**
 * A commune's sites, folded under its name, its number of sites and, in the West, its full skips: the 43 cards made
 * 20 000 px on a phone. The full skips counted from what the cards say (a site updated recently enough), and said only
 * when there is one: no « aucune » deduced. A link to the commune opens it (UNFOLD_SCRIPT), a search in the page too.
 */
function communeBlock(c: string, cards: Html[], pleines = 0): Html {
  const count = `${cards.length}\u00a0déchèterie${cards.length > 1 ? "s" : ""}`;
  const full = pleines ? ` · ${pleines}\u00a0benne${pleines > 1 ? "s" : ""} pleine${pleines > 1 ? "s" : ""}` : "";
  return html`<section id="${anchorOf(c)}" aria-labelledby="h-${anchorOf(c)}">
  <details class="pli"><summary><h2 id="h-${anchorOf(c)}">${c} <small>· ${count}${full}</small></h2></summary>
  <div class="two">${cards}</div></details>
</section>`;
}

/**
 * The TCO's points of voluntary drop-off (/decheteries#bornes), a block per commune folded under its name and its number
 * of points, then a list per district: street, number of bins and the TCO's landmark in its own words (often in capitals,
 * quoted, never rewritten). Which waste each bin takes is not published: said once, the tool's very sentence.
 */
function bornesSection(): Html {
  const blocks = bornes.COMMUNES.map((c) => {
    const here = bornes.POINTS.filter((p) => p.commune === c);
    const districts = [...new Set(here.map((p) => p.quartier ?? ""))];
    const lists = districts.map((q) => {
      const ici = here.filter((p) => (p.quartier ?? "") === q);
      const items = ici.map((p) =>
        html`<li>${p.rue ?? "Sans nom de rue"} · ${p.bornes}\u00a0borne${p.bornes > 1 ? "s" : ""}${p.repere ? html`<span class="note">repère du TCO\u00a0: «\u00a0${p.repere}\u00a0»</span>` : ""}</li>`);
      // Each district folded too: Saint-Paul open made 21 700 px on a phone.
      return html`<details class="sous-pli"><summary><h3>${q || "Quartier non précisé"}</h3> <small>· ${ici.length}\u00a0point${ici.length > 1 ? "s" : ""}</small></summary><ul>${items}</ul></details>`;
    });
    const count = `${here.length}\u00a0point${here.length > 1 ? "s" : ""} d'apport`;
    return html`<section id="bornes-${anchorOf(c)}" aria-labelledby="h-bornes-${anchorOf(c)}">
  <details class="pli"><summary><h2 id="h-bornes-${anchorOf(c)}">${c} <small>· ${count}</small></h2></summary>
  ${lists}</details>
</section>`;
  }).map((b, i) => html`${i ? "\n" : ""}${b}`);
  return html`<section id="bornes" aria-labelledby="h-bornes">
  <div class="sec-h"><h2 id="h-bornes">Bornes d'apport volontaire dans l'Ouest</h2></div>
  <p class="note">${`${bornes.POINTS.length} points d'apport, ${bornes.FROM_TCO}. ${bornes.KIND_UNKNOWN}`}</p>
</section>
<div class="plis">
${blocks}
</div>`;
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
  <p class="lead">${LEAD}</p>
  ${closures(data, now)}
  ${fige ? html`<p class="note">${fige}</p>` : ""}
  ${data ? "" : brut(loading("L'état des bennes"))}
</div></div>`.texte;
  const blocks = dech.LIVE_COMMUNES.map((c) => {
    const here = sites.filter((s) => s.commune === c);
    const unread = (s: dech.SiteNow) => !!data?.value.absents?.includes(s.par);
    return communeBlock(c, here.map((s) => siteCard(s, g, unread(s))), data ? here.reduce((n, s) => n + (s.a_jour ? s.refuse.length : 0), 0) : 0);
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
${elsewhere}
${BORNES ??= bornesSection()}
${others}
${brut(connectorCta("annuaire_services_publics", "les déchèteries"))}${brut(g.feuille)}`.texte;
  return layout(origin, { title: TITLE, description, path, jsonld: [crumbs(origin, "Déchèteries", path), webPage(origin, path, TITLE, description, data)], alerte }, band, g.ligne + body);
}
