/**
 * /sites-sans-reponse: the public sites of La Réunion that do not answer at the moment, since when, what was seen and
 * what is missing here because of it (sans-reponse.ts). Worded for the site (25/10): a silent site is never said
 * down, closed or empty, nor why it is silent, and one that answers but not to our reads is never said to refuse.
 */
import { constatEnMots, jour, jourHeure, publiques, siteDe, statutEnMots, type Ligne, type Public } from "../sans-reponse.js";
import type { Alerte } from "./data.js";
import { crumbBar, crumbs, lienNom, webPage } from "./domains.js";
import { brut, href as lienSur, html, type Html } from "./html.js";
import { PATH as GUIDE } from "./ouvrir-donnees.js";
import { layout } from "./pages.js";

export const PATH = "/sites-sans-reponse";
const H1 = "Sites publics sans réponse";
const TITLE = "Sites publics sans réponse · La Réunion (974)";
// Shorter than the lead, for the previews and the search engines (within DESCRIPTION_MAX).
const DESCRIPTION = "Les sites publics de La Réunion qui ne répondent pas en ce moment, depuis quand, et ce qui manque alors sur rundata.re. Revérifiés chaque jour.";
const CHAPEAU = html`Certains sites publics de La Réunion ne répondent pas en ce moment. Ce qu'ils publient manque alors sur rundata.re. Cette page dit lesquels, depuis quand, et ce qui manque ici. Chaque site est revérifié chaque jour et quitte la liste dès qu'il répond.`;
const BLOQUES = html`Ces sites s'affichent dans un navigateur, mais ne répondent pas aux lectures de rundata.re. Cela peut venir d'un réglage de leur hébergeur.`;
const OPEN_DATA = html`Une donnée publique déposée en fichier ouvert sur data.gouv.fr reste lisible même quand le site de son éditeur ne répond pas.`;

/** The site's own address, for anyone to check: its home, not the file or the API read. */
const accueil = (l: Ligne) => {
  try {
    return `${new URL(l.url).origin}/`;
  } catch {
    return `https://${l.hote}/`;
  }
};

function item(l: Public, n?: number): Html {
  const constat = l.statut === "injoignable" ? constatEnMots(l.constat) : undefined;
  const essai = l.statut === "revenu" ? undefined : l.dernier_essai ? `dernier essai le ${jourHeure(l.dernier_essai, n)}${constat ? ` : ${constat}` : ""}` : constat;
  const manque = l.statut === "revenu" || !l.manque ? undefined : html`ce qui manque ici : ${l.page ? html`<a href="${lienSur(l.page)}">${l.manque}</a>` : l.manque}`;
  // lienNom writes its link escaped, by the site.
  return html`<li>${brut(lienNom(accueil(l), siteDe(l.nom), ' rel="nofollow noopener"'))} : ${statutEnMots(l, n)}${essai ? html`<br>${essai}` : ""}${manque ? html`<br>${manque}` : ""}</li>`;
}

/** The rows of one part, grouped by theme, the oldest first (publiques() sorts them). */
function parTheme(rows: Public[], n?: number): Html {
  const themes = [...new Set(rows.map((l) => l.theme))];
  return html`${themes.map((t) => html`<h3>${t}</h3><ul>${rows.filter((l) => l.theme === t).map((l) => item(l, n))}</ul>`)}`;
}

/**
 * The page. `relue`: the time of the last copy, when the list could not be read again since (sans-reponse.ts
 * `pasRelue`); `illisible`: no list at all could be read, never said « no site ». `now` adds the year to a day of another one.
 */
export function sansReponsePage(origin: string, rows: Ligne[], passage: number | undefined, alerte?: Alerte, lecture?: { relue?: Date; illisible?: true }, now?: Date): string {
  const n = now && Math.floor(now.getTime() / 1000);
  const shown = publiques(rows);
  const muets = shown.filter((l) => l.statut === "injoignable");
  const bloques = shown.filter((l) => l.statut === "bloque");
  const revenus = shown.filter((l) => l.statut === "revenu");
  // crumbBar writes the site's navigation, escaped.
  const band = html`${brut(crumbBar(H1))}
<div class="wrap intro solo"><div class="pitch">
  <h1>${H1}</h1>
  <p class="lead">${CHAPEAU}</p>
</div></div>`;
  const parts = [
    muets.length ? html`<h2 id="sans-reponse">Sans réponse</h2>${parTheme(muets, n)}` : "",
    bloques.length ? html`<h2 id="pas-a-nos-lectures">Répondent, mais pas aux lectures de rundata.re</h2><p>${BLOQUES}</p>${parTheme(bloques, n)}` : "",
    revenus.length ? html`<h2 id="repondent-de-nouveau">Répondent de nouveau</h2>${parTheme(revenus, n)}` : "",
  ].filter(Boolean);
  const relue = lecture?.relue && html`<p class="note">Liste relue le ${jourHeure(Math.floor(lecture.relue.getTime() / 1000), n)}\u00a0; elle n'a pas pu être relue depuis et a pu changer.</p>`;
  const vide = lecture?.illisible
    ? html`<p>La liste n'a pas pu être lue pour l'instant\u00a0: réessayez plus tard.</p>`
    : html`<p>${passage ? `Aucun site public sans réponse à la revérification du ${jour(passage, n)}.` : html`Aucun site public sans réponse pour l'instant.`}</p>`;
  const body = html`<section style="max-width:44rem;display:grid;gap:1rem">
  ${relue ?? ""}
  ${parts.length ? parts.map((x, i) => html`${i ? "\n  " : ""}${x}`) : vide}
  <aside class="card"><p>${OPEN_DATA}</p></aside>
  <p>Revérifié chaque jour${passage ? `, dernier passage le ${jourHeure(passage, n)}` : ""}. Un site de cette liste répond pour vous ? Écrivez à ${brut(lienNom("mailto:contact@rundata.re", "contact@rundata.re"))}. Et pour rendre ses informations faciles à reprendre\u00a0: <a href="${lienSur(GUIDE)}">le guide</a>.</p>
  <p>Voir aussi : <a href="/chiffres">rundata.re en chiffres</a>.</p>
</section>`;
  return layout(origin, { title: TITLE, description: DESCRIPTION, path: PATH, jsonld: [crumbs(origin, H1, PATH), webPage(origin, PATH, TITLE, DESCRIPTION, null)], alerte }, band.texte, body.texte);
}
