/**
 * The markets of the agenda's days and the sport of the weekend, on /evenements and /evenements/ce-week-end: the
 * markets come from vie/marches.ts (OpenStreetMap and the town halls' pages), not from the agendas, and are not
 * counted among the events; the matches are on /sport, linked to, not copied. Nothing is fetched: no subrequest.
 */
import { marchesDuJour } from "../vie/marches.js";
import { brut, href, html } from "./html.js";


/** The words under the markets' title: where their days come from, and what can still cancel them. */
export const MARCHES_NOTE = "Les marchés forains reviennent chaque semaine. Leur jour et leurs heures sont ceux que donne leur source, avec la date où elle a été lue : un jour férié, la météo ou la mairie peuvent les changer. Ils ne sont pas comptés parmi les événements.";

/**
 * The section of the markets held on `days` (« 2026-11-21 »), a card a day; nothing when none is held on any of them.
 * `heading`: a day's title, as HTML (« Samedi <span class="jm">21 novembre</span> », as the events' days); `id`: its
 * title's id, for the link from the weekend's summary.
 */
export function marchesSection(days: string[], heading: (day: string) => string, id = "h-marches"): string {
  const held = days.map((day) => ({ day, ms: marchesDuJour(day) })).filter((x) => x.ms.length);
  if (!held.length) return "";
  // `heading` gives HTML the site writes itself.
  const cards = held.map(({ day, ms }) =>
    html`<li class="card"><h3>${brut(heading(day))} ${tenus(ms) ? html`<span class="note">${tenus(ms)} marché${tenus(ms) > 1 ? "s" : ""}</span>` : ""}</h3><ul class="rows eau">${ms.map((m) =>
      html`<li><span><a href="${href(m.lien)}" rel="noopener">${m.nom}</a> <small>${[m.commune, m.adresse, `d'après ${m.d_apres}`].filter(Boolean).join(" · ")}</small></span> <span class="q-none">${m.horaires}</span></li>`)}</ul></li>`);
  // Folded: the markets come back each week, the events are what the page is for. A link to #h-marches (the weekend's
  // summary gives one) opens it (UNFOLD_SCRIPT, in every page).
  const n = held.reduce((k, { ms }) => k + tenus(ms), 0);
  return html`<section aria-labelledby="${id}">
  <details class="pli"><summary><h2 id="${id}">Marchés forains <small>· ${n}\u00a0marché${n > 1 ? "s" : ""} sur ${held.length}\u00a0jour${held.length > 1 ? "s" : ""}</small></h2></summary>
  <div class="sec-h"><p>${MARCHES_NOTE}</p></div>
  <ul class="zones">${cards}</ul>
  </details>
</section>`.texte;
}

/** How many of a day's markets are held: not one its town hall moved to another day (`pas_tenu`). */
const tenus = (ms: { pas_tenu?: true }[]) => ms.filter((m) => !m.pas_tenu).length;

/** How many markets are held on `days`, for the weekend's summary. */
export const marchesCount = (days: string[]) => days.reduce((n, day) => n + tenus(marchesDuJour(day)), 0);

/** The weekend's sport: a link to /sport, where the clubs' matches and the communes' sports programmes are. */
export const SPORT_LIEN = `<p class="card">Sport ce week-end : les matchs des clubs et leurs résultats sont sur <a href="/sport">la page Sport →</a></p>`;
