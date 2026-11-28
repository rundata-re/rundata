/**
 * /ecoles-cyclone: what the cyclone alert in force means for the crèches and the schools, under the rule of the
 * prefecture's plan (tools/ecoles.ts). Online all year, Météo-France's vigilance read as /vigilance reads it.
 */
import type { Cached } from "../cache.js";
import * as mf from "../providers/vigilance.js";
import type { Cyclone } from "../providers/prefecture.js";
import { ecoles, LIMITE, ORSEC, RECTORAT, REGLE, withPrefecture } from "../tools/ecoles.js";
import { type Alerte, vigilanceLue } from "./data.js";
import { connectorCta, crumbBar, crumbs, lienNom, webPage } from "./domains.js";
import { brut, echappe, href, html, type Html } from "./html.js";
import { ask, layout, officielHtml } from "./pages.js";

// The texts of the page, worded for the site.
export const TITLE = "École fermée ? Cyclone et alerte orange · La Réunion (974)";
const H1 = "Cyclone : les écoles sont-elles fermées ?";
const LEAD = "Ce que prévoit le plan ORSEC Cyclones de la préfecture pour les crèches, les écoles, les collèges, les lycées et les universités, et l'alerte en vigueur à La Réunion en ce moment.";
const META = "Alerte orange cyclonique : crèches, écoles, collèges et lycées fermés dans toute l'île, selon le plan ORSEC du préfet. L'alerte en cours à La Réunion (974).";
const metaClosed = (step: string) => `🌀 ${step} à La Réunion (974) : crèches, écoles, collèges et lycées fermés, selon le plan ORSEC Cyclones de la préfecture.`;
const UNREAD = "L'alerte en vigueur n'a pas pu être lue à l'instant : voir la préfecture (reunion.gouv.fr) et Météo-France.";

/** The state's sentence with its link to the plan: « …, selon le <a>dispositif ORSEC Cyclones (arrêté 2026-182)</a>. » */
function stateHtml(texte: string, linked: boolean): Html {
  if (!linked) return html`${texte}`;
  const at = texte.lastIndexOf(ORSEC.nom);
  return html`${texte.slice(0, at)}<a href="${href(ORSEC.lien)}" rel="noopener">${ORSEC.nom}</a>${texte.slice(at + ORSEC.nom.length)}`;
}

/** The date's sentence, what its brackets name linked: « (bulletin de Météo-France) », « (communiqué de la préfecture) ». */
function bulletinHtml(depuis: string, lien: string | undefined): Html {
  const m = /\(([^()]+)\)\.$/.exec(depuis);
  if (!lien || !m) return html`${depuis}`;
  return html`${depuis.slice(0, m.index + 1)}<a href="${href(lien)}" rel="noopener">${m[1]}</a>).`;
}

/** The releases a sentence cites, « « title » → », each linked on its title. */
export function citesHtml(texte: string, cites: { titre: string; lien: string }[] | undefined): string {
  let out = texte;
  for (const c of cites ?? []) {
    const quoted = echappe(`« ${c.titre} » →`);
    out = out.replace(quoted, () => html`<a href="${href(c.lien)}" rel="noopener">${brut(quoted)}</a>`.texte);
  }
  return out;
}

/**
 * When the vigilance was read, once more than 15 min ago: a copy served while Météo-France does not answer says its
 * hour, on the two pages of the alert as on the banner (23/11/2026).
 */
export function copieLueHtml(data: Cached<mf.Vigilance> | null, now: Date): string {
  const when = data && vigilanceLue(data.fetchedAt, now);
  return when ? html`<p class="lead">${`Vigilance de Météo-France ${when}.`}</p>`.texte : "";
}

/** `rubrique`: the cyclone's section of the prefecture not read (providers/prefecture.ts, rubriqueNonLue). */
export function ecolesPage(origin: string, data: Cached<mf.Vigilance> | null, now = new Date(), alerte?: Alerte, decision?: Cyclone | null, rubrique?: string): string {
  const path = "/ecoles-cyclone";
  const e = data ? withPrefecture(ecoles(data.value, now), decision, data.value, now) : undefined;
  const step = e?.fermees ? (e.niveau === 6 ? "Phase de sauvegarde" : `Alerte ${mf.cycloneName(e.niveau)}`) : undefined;
  const description = step ? metaClosed(step) : META;
  const state = e
    ? html`<div class="status"><p class="lead"><b>${brut(citesHtml(stateHtml(e.texte, Boolean(e.selon)).texte, e.cites))}</b></p>${e.reouverture ? html`<p class="lead">${brut(citesHtml(echappe(e.reouverture), e.cites))}</p>` : ""}${e.depuis ? html`<p class="lead">${bulletinHtml(e.depuis, e.lien_depuis)}</p>` : ""}${[e.communique, e.ecart].filter(Boolean).map((x) => html`<p class="lead">${brut(citesHtml(echappe(x!), e.cites))}</p>`)}${rubrique ? html`<p class="lead">${rubrique}</p>` : ""}${brut(copieLueHtml(data, now))}</div>`
    : html`<div class="status"><p class="lead">${UNREAD}</p></div>`;
  const band = html`${brut(crumbBar("Écoles et cyclone"))}
<div class="wrap intro"><div class="pitch">
  <p class="pill"><span class="dot"></span>Alerte cyclonique en direct</p>
  <h1>${H1}</h1>
  <p class="lead">${LEAD}</p>
  ${state}
  <p class="lead">${brut(officielHtml(mf.OFFICIEL_CYCLONE))}</p>
  ${brut(ask(`Na lékol domin ? Gèt si ${origin}${path} é di amwin sak la préfektir i di.`,
    `${H1} Lis ${origin}${path} et dis-moi ce que dit la préfecture.`))}
</div></div>`;
  const body = html`<section aria-labelledby="h-regle">
  <div class="sec-h"><h2 id="h-regle">Ce que prévoit le plan ORSEC Cyclones</h2></div>
  <div class="card"><ul class="plain">${REGLE.map((r) => html`<li>${r}</li>`)}</ul>
  <p class="note">D'après le <a href="${href(ORSEC.lien)}" rel="noopener">dispositif ORSEC Cyclones de la préfecture</a> (arrêté 2026-182, page mise à jour le ${ORSEC.mis_a_jour}). Les annonces du jour viennent de la préfecture et du rectorat (${brut(lienNom(RECTORAT, "ac-reunion.fr", ' rel="noopener"'))}).</p>
  <p class="note">${LIMITE}</p></div>
</section>
<section><p><a href="/alerte-cyclone">Alerte cyclonique : ce qui ferme, ce qui continue →</a> · <a href="/cyclones">Les cyclones du bassin →</a> · <a href="/vigilance">La vigilance zone par zone →</a> · <a href="/crues">Les rivières, station par station →</a></p></section>
${brut(connectorCta("cyclones", "l'alerte cyclonique"))}`;
  return layout(origin, { title: TITLE, description, path, jsonld: [crumbs(origin, "Écoles et cyclone", path), webPage(origin, path, TITLE, description, data)], alerte }, band.texte, body.texte);
}
