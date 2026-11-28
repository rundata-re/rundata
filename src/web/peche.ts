/**
 * /peche: the rules of recreational fishing at La Réunion, for the day of the view: what is closed today, the sizes and
 * the quantities, the species never to take, the lagoons, from the prefect's two decrees (tools/peche.ts). Computed at
 * each view from the bundled rules: nothing is read but the vigilance's banner. In the validated words (31/10/2026).
 */
import { longDate } from "../tools/calendrier.js";
import {
  AILLEURS, CARTE_BICHIQUES, especesDuJour, type Espece, HEURES_NOTE, INTERDITS, jourLocal, LAGONS, LAGONS_ARTICLE, LUES_LE, PAGE_DEAL, PAGE_DMSOI,
  PDF_1743, PDF_BICHIQUES, type Regle, TAILLES,
} from "../tools/peche.js";
import type { Alerte } from "./data.js";
import { connectorCta, crumbBar, crumbs, webPage } from "./domains.js";
import { brut, echappe as esc, href as lienSur, html, type Html } from "./html.js";
import { layout, type Live } from "./pages.js";

export const PATH = "/peche";
export const NOM = "Pêche";
export const TITLE = "Pêche de loisir à La Réunion (974)\u00a0: fermetures, tailles";
const META = "Langouste, bichiques, capucin nain, anguille marbrée\u00a0: ce qui est fermé aujourd'hui, tailles et quantités de la pêche de loisir, d'après les arrêtés du préfet.";
const H1 = "Pêche de loisir à La Réunion";
const LEAD = "Avant de partir pêcher\u00a0: ce qui est fermé aujourd'hui, les tailles minimales et les quantités, espèce par espèce, d'après les arrêtés du préfet.";

/**
 * The home page's tile: what is closed today, from the same decrees as the page, computed at each view (nothing read).
 * A legal calendar, not a state seen: « d'après les arrêtés du préfet » always (06/11/2026).
 */
export function pecheLive(now: Date): Live {
  const day = jourLocal(now);
  const especes = especesDuJour(day);
  const fermees = especes.filter((e) => e.ferme);
  const valeur = fermees.length === 1 ? `${esc(fermees[0].nom)} : pêche fermée` : fermees.length ? `Pêche fermée pour ${fermees.length} espèces` : "Pas de fermeture aujourd'hui";
  const bichiques = especes.find((e) => e.cle === "bichiques" && !e.ferme && e.heures);
  return {
    valeur,
    // In their season, the bichiques' hours first: the tile shows three lines of its detail (06/11/2026).
    detail: `${bichiques ? `bichiques : pêche ouverte ${esc(bichiques.heures!)} ; ` : ""}aujourd'hui ${day.slice(8, 10)}/${day.slice(5, 7)}, d'après les arrêtés du préfet`,
  };
}

const upper = (s: string) => s.replace(/^\p{L}/u, (c) => c.toUpperCase());

function especeRow(e: Espece): Html {
  return html`<tr><th scope="row">${e.nom}</th><td data-label="État"><span class="badge${e.ferme ? "" : " m"}">${e.etat}</span>${
    e.bientot ? html`<p><b>${e.bientot}</b></p>` : ""}<p>${e.regles}</p><p class="note"><a href="${lienSur(e.lien)}" rel="noopener">${upper(e.texte)}</a></p></td></tr>`;
}

const regleRow = (r: Regle) =>
  html`<tr><th scope="row">${r.espece}</th><td data-label="Règle">${r.regle}</td><td data-label="Texte">${r.article}</td></tr>`;

export function pechePage(origin: string, alerte?: Alerte, now = new Date()): string {
  const day = jourLocal(now);
  const especes = especesDuJour(day);
  // crumbBar(), connectorCta(): HTML the site writes itself.
  const band = html`${brut(crumbBar(NOM))}
<div class="wrap intro solo"><div class="pitch">
  <p class="pill">Arrêtés du préfet</p>
  <h1>${H1} <span class="n974">974</span></h1>
  <p class="lead">${LEAD}</p>
</div></div>`;
  const today = html`<section aria-labelledby="h-jour">
  <div class="sec-h"><h2 id="h-jour">Aujourd'hui, ${longDate(day).replace(/ \d{4}$/, "")}</h2></div>
  <div class="card"><table class="drought niveaux"><caption class="sr">Aujourd'hui, ${longDate(day).replace(/ \d{4}$/, "")}</caption><thead><tr><th scope="col">Espèce</th><th scope="col">Aujourd'hui</th></tr></thead><tbody>${especes.map(especeRow)}</tbody></table>
  ${especes.some((e) => e.cle === "bichiques" && e.heures) ? html`<p class="note">${HEURES_NOTE}</p>` : ""}</div>
</section>`;
  const sizes = html`<section aria-labelledby="h-tailles">
  <div class="sec-h"><h2 id="h-tailles">Les tailles et les quantités</h2></div>
  <div class="card"><table class="drought niveaux"><caption class="sr">Les tailles et les quantités</caption><thead><tr><th scope="col">Espèce</th><th scope="col">Règle</th><th scope="col">Texte</th></tr></thead><tbody>${TAILLES.map(regleRow)}</tbody></table></div>
</section>`;
  const never = html`<section aria-labelledby="h-interdits">
  <div class="sec-h"><h2 id="h-interdits">Interdits à la pêche de loisir, d'après l'arrêté\u00a0:</h2></div>
  <div class="card"><table class="drought niveaux"><caption class="sr">Interdits à la pêche de loisir, d'après l'arrêté</caption><thead><tr><th scope="col">Espèce</th><th scope="col">Règle</th><th scope="col">Texte</th></tr></thead><tbody>${INTERDITS.map(regleRow)}</tbody></table></div>
</section>`;
  const lagons = html`<section aria-labelledby="h-lagons">
  <div class="sec-h"><h2 id="h-lagons">Dans les lagons</h2></div>
  <div class="card"><p>${LAGONS}</p><p class="note">${upper(LAGONS_ARTICLE)}.</p></div>
</section>
<section aria-labelledby="h-ailleurs"><div class="card warn"><h2 id="h-ailleurs">À savoir</h2><p>${AILLEURS}</p>
  <p><a href="${lienSur(CARTE_BICHIQUES)}" rel="noopener">La carte des zones de pêche des bichiques →</a></p></div></section>`;
  const lues = LUES_LE.split("-").reverse().join("/");
  const sources = html`<section aria-labelledby="h-textes">
  <div class="sec-h"><h2 id="h-textes">Les textes</h2></div>
  <p class="sources">Sources\u00a0: arrêté préfectoral n° 1743 du 15 juillet 2008, <a href="${lienSur(PDF_1743)}" rel="noopener">version consolidée par la DMSOI</a> (Direction de la mer Sud océan Indien) au 1er janvier 2023, et <a href="${lienSur(PAGE_DMSOI)}" rel="noopener">la page de la DMSOI</a>. Arrêté préfectoral n° 2026-1319 du 17 août 2026 sur les bichiques (<a href="${lienSur(PDF_BICHIQUES)}" rel="noopener">arrêté signé</a>, <a href="${lienSur(PAGE_DEAL)}" rel="noopener">page de la DEAL de La Réunion</a>). Contenus sous Licence Ouverte 2.0 (etalab). Relus le ${lues}.</p>
</section>`;
  const body = html`${today}\n${sizes}\n${never}\n${lagons}\n${sources}\n${brut(connectorCta("peche_loisir", "les règles de la pêche de loisir"))}`;
  return layout(origin, { title: TITLE, description: META, path: PATH, jsonld: [crumbs(origin, NOM, PATH), webPage(origin, PATH, TITLE, META, null)], alerte }, band.texte, body.texte);
}
