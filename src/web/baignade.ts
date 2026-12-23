/**
 * /baignade and the « Baignade et requins » block of /mer and of the coastal places' pages: the prefect's shark
 * rule and the zones of the GIP Centre Sécurité Requin, from the package (src/eau/requin.ts), with no request.
 */
import { ARRETE, arreteDe, CSR, CSR_URL, noneLine, REGLE_COURTE, regleCourte, ruleText, saysBsan, SOURCE, STORIES, T, ZONES, zoneLine, zonesNear, inForce } from "../eau/requin.js";
import type { Alerte } from "./data.js";
import { porte, type Porte } from "./aller.js";
import { lienNom } from "./domains.js";
import { brut, echappe, href as lienSur, html } from "./html.js";
import { layout, SITE, webPageLd } from "./pages.js";

export const PATH = "/baignade";
export const LINK = html`<a href="${PATH}">${T.lien} →</a>`.texte;
/** The line of the pages that only point here (the coastal communes, /eau). */
export const LINE = html`${T.h2} : <a href="${PATH}">${T.lien.charAt(0).toLowerCase() + T.lien.slice(1)} →</a>`.texte;

/**
 * The words that must not be cut at the end of a line: « n° 180 », « 300 m », « art. 2 ». A date may end a line after its last
 * « / » under 19.9 rem (wbr.adr, style.ts): Chrome found no break in « (27/10/2026). » and cut it bare, « (27/10/202 » then « 6). ».
 */
const keep = (s: string) => s.replace(/(n°|art\.) (\d)/g, "$1\u00a0$2").replace(/(\d) m(?!\p{L})/gu, "$1\u00a0m");
// The text escaped, then a break the site adds in each date: HTML.
/** A text of the rule, escaped, its no-break spaces put in and its dates cut before the year. */
export const say = (s: string) => echappe(keep(s)).replaceAll(/(\d\d\/\d\d\/)(\d{4})/g, (_, a: string, b: string) => `${a}<wbr class="adr">${b}`);

/** Where the GIP Centre Sécurité Requin announces the day's zones, with the links on « Instagram » and « Facebook ». */
const STORIES_HTML = echappe(T.stories)
  .replace("Instagram", () => html`<a href="${lienSur(STORIES.instagram)}">Instagram<span class="sr"> (Centre Sécurité Requin)</span></a>`.texte)
  .replace("Facebook", () => html`<a href="${lienSur(STORIES.facebook)}">Facebook<span class="sr"> (Centre Sécurité Requin)</span></a>`.texte);

/** « Source : » and the GIP's name, linked to its map, as its agreement asks. */
const SOURCE_HTML = echappe(T.source).replace(echappe(CSR), () => html`<a href="${lienSur(CSR_URL)}">${CSR}</a>`.texte);

const bsan = (zones: typeof ZONES, now: Date) => (saysBsan(zones, now) ? html`<p>${T.bsan}</p>` : "");

/** A zone's line, with « Y aller » (aller.ts; the page adds the sheet). */
const zoneLi = (z: (typeof ZONES)[number], now: Date, g: Porte) => {
  const go = g.aller({ nom: z.nom, lat: z.lat, lon: z.lon }, "baignade");
  const w = z.surveillance ?? z.horaires;
  const line = say(zoneLine(z, now));
  let text = w ? line.replace(echappe(w.source), () => html`<a href="${lienSur(w.url)}">${w.source}</a>`.texte) : line;
  const h = z.horaires;
  if (h) text = text.replace(say(arreteDe(h)), () => html`<a href="${lienSur(h.arrete.url)}">${brut(say(arreteDe(h)))}</a>`.texte);
  // text: the line escaped by say(), with the site's links; go: the « Y aller » link (aller.ts), HTML the site writes itself.
  return html`<li>${brut(text)}${go ? html` ${brut(go)}` : ""}</li>`;
};

function zonesHtml(zones: typeof ZONES, now: Date, g: Porte): string {
  // say() and STORIES_HTML: the text escaped, with the site's breaks and links.
  return html`<p>${brut(say(T.intro))}</p><ul>${zones.map((z) => zoneLi(z, now, g))}</ul>${bsan(zones, now)}<p>${brut(say(T.ouverture))}</p><p>${brut(STORIES_HTML)}</p>`.texte;
}

/**
 * The rule in one sentence on a place's page (/meteo/<lieu>), worded for the site (20/11): the coastal places carried the
 * order's 60 words each; /mer carries it in full. Only while the order is in force: after, the place says ruleText's own.
 */
const RULE_SHORT = `${REGLE_COURTE} ${T.reduit}`;
const RULE_SHORT_LINK = '<a href="/mer">Les règles et les zones surveillées, sur la page mer →</a>';

/** The rule at the top of /mer, under the temperature, linked to the block further down; nothing once the order has ended. */
export function ruleTop(now: Date): string {
  const r = regleCourte(now);
  return r ? html`<p class="note">${brut(say(r))} <a href="#h-requin">${T.lien} →</a></p>`.texte : "";
}

/** The block of a page: near a place (its zones, or none), or for the whole island (every zone). */
export function bathingBlock(now: Date, near?: { nom: string; lon: number; lat: number; commune?: string }, g: Porte = porte()): string {
  // bathingBody(): HTML the site writes itself.
  return html`<section aria-labelledby="h-requin"><h2 id="h-requin">${T.h2}</h2><div class="card">${brut(bathingBody(now, near, g))}</div></section>`.texte;
}

/** The bathing block's content without its title and frame: on /mer, folded under the map (23/12/2026). */
export function bathingBody(now: Date, near?: { nom: string; lon: number; lat: number; commune?: string }, g: Porte = porte()): string {
  const zones = near ? zonesNear(near.lon, near.lat, near.commune) : ZONES;
  const rule = near && inForce(now) ? `${say(RULE_SHORT)} ${RULE_SHORT_LINK}` : say(ruleText(now));
  // rule, zonesHtml(), say(), SOURCE_HTML, LINK: the text escaped, with the site's breaks and links.
  return html`<p>${brut(rule)}</p>${
    zones.length ? brut(zonesHtml(zones, now, g)) : html`<p>${brut(say(noneLine(near!.nom, now)))}</p>`}<p>${brut(say(T.drapeaux))}</p><p class="note">${brut(SOURCE_HTML)}. ${brut(LINK)}</p>`.texte;
}

const fr = (iso: string) => iso.split("-").reverse().join("/");

export function bathingPage(origin: string, now = new Date(), alerte?: Alerte): string {
  const g = porte(alerte);
  // Along the coast, from the west to the south, as the zones lie.
  const communes = ["Saint-Paul", "Les Trois-Bassins", "Saint-Leu", "L'Étang-Salé", "Saint-Pierre", "Petite-Île", "Saint-Joseph", "Saint-Philippe"];
  const title = "Baignade et requins à La Réunion (974) : où se baigner";
  const description =
    "Requins : baignade et surf interdits à moins de 300 m du rivage, sauf lagons, bassins, filets et ZONEX surveillés. Zones, drapeaux et arrêté en vigueur.";
  const band = html`<div class="wrap"><nav class="crumbs" aria-label="Fil d'Ariane"><ol><li><a href="/">${SITE}</a></li><li aria-current="page">Baignade</li></ol></nav></div>
<div class="wrap intro"><div class="pitch">
  <h1>Où se baigner à La Réunion ?</h1>
  <p class="lead">La règle de la préfecture face au risque requin, les zones où la baignade est permise et ce que disent les drapeaux. Ces zones réduisent le risque, elles ne le suppriment pas.</p>
</div></div>`;
  // say(), STORIES_HTML, SOURCE_HTML, lienNom(): the text escaped, with the site's breaks and links.
  const body = html`<section aria-labelledby="h-regle"><h2 id="h-regle">La règle</h2><div class="card"><p>${brut(say(ruleText(now)))}</p></div></section>
<section aria-labelledby="h-zones"><h2 id="h-zones">Les zones</h2><div class="card">
  <p>${T.intro}</p>
  ${communes.map((c, i) => html`${i ? "\n  " : ""}<h3>${c}</h3><ul>${ZONES.filter((z) => z.commune === c).map((z) => zoneLi(z, now, g))}</ul>`)}
  ${bsan(ZONES, now)}
  <p>${T.autres}</p>
  <p>${T.ouverture}</p>
  <p>${brut(STORIES_HTML)}</p>
</div></section>
<section aria-labelledby="h-drapeaux"><h2 id="h-drapeaux">Les drapeaux</h2><div class="card"><p>${brut(say(T.drapeaux))}</p></div></section>
<section aria-labelledby="h-qualite"><h2 id="h-qualite">Qualité de l'eau de baignade</h2>
  <p><a href="/eau">Qualité de l'eau : les contrôles de l'ARS, plage par plage et bassin par bassin →</a></p>
</section>
<section aria-labelledby="h-src"><h2 id="h-src">Sources</h2>
  <p class="note">${inForce(now)
    ? html`<a href="${lienSur(ARRETE.url)}">Arrêté préfectoral n°\u00a0${ARRETE.numero} du ${fr(ARRETE.signe)}</a> (${brut(say(ARRETE.recueil))}), applicable du ${fr(ARRETE.du)} au ${fr(ARRETE.au)}.`
    : html`${brut(lienNom("https://www.reunion.gouv.fr", "reunion.gouv.fr"))}.`} ${brut(SOURCE_HTML)}. ${SOURCE.licence}.</p>
</section>`;
  const jsonld = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE, item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: "Baignade", item: `${origin}${PATH}` },
      ],
    },
    webPageLd(origin, PATH, title, description),
  ];
  // g.ligne, g.feuille: the « Y aller » sheet (aller.ts), HTML the site writes itself.
  return layout(origin, { title, description, path: PATH, jsonld, alerte }, band.texte, html`${brut(g.ligne)}${body}${brut(g.feuille)}`.texte);
}
