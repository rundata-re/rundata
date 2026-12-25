/**
 * « Après un cyclone : l'eau du robinet », on /coupures-eau and each commune's: the prefecture's plan quoted (dispositif
 * spécifique ORSEC Cyclones, arrêté 2026-182, p. 18), and whose notices are read, commune by commune, from the ARS's
 * table of distributors (src/eau/distributeurs.ts). Never « potable », « rétabli » nor « aucun avis » where the
 * notices are not read. Up the page in the cyclone season, at its foot the rest of the year. Nothing more is fetched.
 * Worded for the site.
 */
import { CONSIGNE, CONSIGNE_PAGE, inSeason, ORSEC_PDF as PDF } from "../eau/cyclone.js";
import { BUILT, distributeur, MAIRIE_SAINTE_MARIE, partage, phrasePartage } from "../eau/distributeurs.js";
import { a } from "../tools/format.js";
import { lienNom } from "./domains.js";
import { brut, href as lienSur, html, type Html } from "./html.js";
import { PAGES } from "./places.js";

// The plan's words and the season, shared with the tools qualite_eau and coupures_eau.
export { CONSIGNE, CONSIGNE_PAGE, inSeason };

const EAUDUROBINET = "https://www.eaudurobinet.re/";
const COMMUNES = PAGES.filter((p) => p.commune).map((p) => p.nom);

/** How many distributors' notices are read, each counted once (CISE Réunion through the CIREST and Sainte-Marie). */
export const distributeursLus = (now: Date = new Date()) => new Set(COMMUNES.map((c) => distributeur(c, now)).filter((d) => d?.avis).map((d) => d!.nom)).size;

/** Whose notices are read for a commune, in a sentence. */
export function coverageLine(commune: string, now: Date = new Date()): string {
  const d = distributeur(commune, now);
  const where = a(commune);
  if (!d) {
    // Shared between distributors none of whose notices are read: each named with its networks.
    const p = partage(commune);
    return p ? `${phrasePartage(commune, p)} Leurs avis ne sont pas lus par rundata.re\u00a0: renseignez-vous auprès de la mairie.` : `Distributeur non identifié ${where}. Renseignez-vous auprès de la mairie.`;
  }
  // Shared: each distributor with its networks, then whose notices are read.
  const shared = d.partage ? `${phrasePartage(commune, d.partage)} ` : "";
  if (!d.avis) return `Les avis de ${d.nom}, qui distribue l'eau ${where}, ne sont pas lus par rundata.re : renseignez-vous auprès de ${d.nom} ou de la mairie.`;
  // The shared copy of the notices is rebuilt every 30 minutes at least (web/partagees.ts), more often when read.
  // Said as on the commune's card (web/coupures.ts): the ville's posts, some only an image whose advice is not read.
  if (d.site === MAIRIE_SAINTE_MARIE)
    return "rundata.re lit les communiqués de CISE Réunion publiés par la ville de Sainte-Marie, au moins toutes les 30 minutes\u00a0: ils s'affichent en haut de cette page. Un communiqué publié en image ou en PDF n'est pas lu\u00a0: la page donne seulement son lien.";
  // A mairie that posts its distributor's notices (Saint-Leu, Saint-Philippe, Petite-Île, Cilaos).
  if (d.par && d.par !== "la CIREST") return `rundata.re lit les avis de coupure publiés par ${d.par}, au moins toutes les 30 minutes : ils s'affichent en haut de cette page.`;
  // The CIREST when it publishes the notices, else the distributor.
  const by = d.par ?? d.nom;
  return `${shared}rundata.re lit les avis publiés par ${by} pour ${commune}, au moins toutes les 30 minutes : ils s'affichent en haut de cette page.`;
}

const quote = () =>
  html`<div class="card"><p>« ${CONSIGNE} »</p><p class="note">Dispositif ORSEC Cyclones de la préfecture (arrêté 2026-182), consignes de la phase de sauvegarde <span>(<a href="${lienSur(PDF)}#page=${CONSIGNE_PAGE}" rel="noopener">p. ${CONSIGNE_PAGE}</a>)</span></p></div>`;
// lienNom(): HTML the site writes itself, its link checked.
const foot = html`<p class="note">Distributeurs d'après le contrôle sanitaire de l'ARS (Hub'Eau), prélèvements des six derniers mois, table du ${BUILT.split("-").reverse().join("/")}. ${brut(lienNom(EAUDUROBINET, "La qualité de l'eau de votre réseau, sur le site de l'ARS : eaudurobinet.re →", ' rel="noopener"'))}</p>`;

/** The section, for one commune or for the island; `now` says whether it leads (the season) or closes the page. */
export function cycloneWater(now: Date, commune?: string): { html: string; lead: boolean } {
  const lead = inSeason(now);
  let lines: Html;
  if (commune) lines = html`<p>${coverageLine(commune, now)}</p>`;
  else {
    const read = COMMUNES.filter((c) => distributeur(c, now)?.avis);
    const unread = COMMUNES.filter((c) => distributeur(c, now) && !distributeur(c, now)!.avis);
    // Shared between distributors none of whose notices are read: named together.
    const shared = COMMUNES.filter((c) => !distributeur(c, now) && partage(c));
    const unknown = COMMUNES.filter((c) => !distributeur(c, now) && !partage(c));
    const links = (list: string[]) => list.map((c, i) => html`${i ? ", " : ""}${link(c)}`);
    lines = html`<ul class="plain" id="communes-lues">
  <li><b>Avis lus</b> : ${links(read)}.</li>
  <li><b>Avis non lus par rundata.re</b> : ${[...new Set(unread.map((c) => distributeur(c, now)!.nom))].map((nom, i) => html`${i ? ", " : ""}${nom} (${links(unread.filter((c) => distributeur(c, now)!.nom === nom))})`)}${shared.map((c) => html`, ${partage(c)!.par.map((x) => x.nom).join(" et ")} (${link(c)})`)}.</li>
  ${unknown.length ? html`<li><b>Distributeur non identifié</b> : ${links(unknown)}.</li>` : ""}
</ul>`;
  }
  const section = html`<section aria-labelledby="h-cyclone-eau">
  <div class="sec-h"><p class="eyebrow">Plan ORSEC Cyclones</p><h2 id="h-cyclone-eau">Après un cyclone : l'eau du robinet</h2></div>
  ${quote()}
  ${lines}
  ${foot}
</section>`;
  return { html: section.texte, lead };
}

const link = (commune: string) => html`<a href="/coupures-eau/${PAGES.find((p) => p.commune && p.nom === commune)!.slug}">${commune}</a>`;
