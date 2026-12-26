/**
 * The month's maximum fuel prices (/carburants), set by the prefect's order: the same in every station of the island.
 * Read from the stored copy of the order (providers/carburants.ts): nothing else is fetched. Before its 1st, a new
 * order is announced above the month in force, and the page turns by itself at 0 h (it is rendered per request).
 */
import type { Cached } from "../cache.js";
import * as carburants from "../providers/carburants.js";
import { eve, firstOf, fuelSay, INDISPONIBLE, keep } from "../tools/carburants.js";
import { connectorCta, crumbBar, crumbs, jourMois, lienNom, webPage } from "./domains.js";
import { controleTechniqueBlock } from "./controle-technique.js";
import type { Alerte } from "./data.js";
import { brut, href as lienSur, html } from "./html.js";
import { credits, DESCRIPTION_MAX, folded, layout } from "./pages.js";
import { faqPage, texteStable, type Faq } from "./texte-stable.js";

const eur = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
const signed = (p: carburants.Produit) =>
  p.precedent_eur == null ? "" : p.prix_eur === p.precedent_eur ? "stable" : `${p.prix_eur > p.precedent_eur ? "+" : "−"}${eur(Math.abs(p.prix_eur - p.precedent_eur))}`;
const find = (p: carburants.Prix, re: RegExp) => p.produits.find((x) => re.test(x.produit));

const say = (s: string) => jourMois(keep(s));

// The texts of the page, worded for the site.
// The title in the words people type (« prix carburant », « prix essence reunion », « prix gazole 974 »; wording validated on
// 24/11/2026, « carburant » first after the search audit of 26/12/2026, Bing showing the page on it), with the
// month of the prices the description gives; in fewer words when a long month would not fit. No GNR: the prefect does
// not set its price, as the page says.
const TITLE_MAX = 60;
export function titleOf(p: carburants.Prix | undefined): string {
  if (!p) return "Prix de l'essence et du gazole à La Réunion (974)";
  const mois = carburants.monthOf(p.depuis);
  return [`Prix carburant, essence, gazole · La Réunion, ${mois}`].find((t) => t.length <= TITLE_MAX) ?? `Prix essence et gazole à La Réunion · ${mois}`;
}

/**
 * « Prix de l'essence à La Réunion en octobre 2026 : sans plomb 2,00 €/L, gazole (gasoil) 1,80 €/L, gaz 20,81 € la
 * bouteille. Prix maximum du préfet. » (wording validated on 24/11/2026): « gasoil » as people type it, and no gap with last
 * month's prices, which the page's first line gives.
 */
/**
 * The stable text (wording validated on 14/11/2026), in place of the card « Des prix maximum, les mêmes dans toute l'île ». « Les
 * stations l'affichent en général tel quel » left out: nothing published says what the stations display.
 */
const LIRE = `<p>À La Réunion, le préfet fixe chaque mois les <b>prix maximum</b> des carburants et de la bouteille de gaz, par un arrêté. Ils tiennent compte des cours internationaux, du taux de change et du fret. Ils s'appliquent le 1er du mois, dans toutes les stations de l'île : aucune ne peut vendre plus cher.</p>
<p>La page donne les prix du mois en cours et ceux du mois précédent, avec l'écart pour chaque produit. Elle reprend aussi la phrase du communiqué de la préfecture qui résume la hausse ou la baisse. rundata.re relit l'arrêté chaque jour : un nouveau prix apparaît sur le site dès que l'arrêté est publié.</p>
<p><b>Ce que la page réunit :</b></p>
<ul class="plain"><li>l'arrêté du mois, le précédent et l'écart entre les deux, sur une seule ligne par produit ;</li>
<li>les produits que l'on cherche moins souvent, comme le GNR, le pétrole lampant ou les carburants des professionnels de la mer.</li></ul>
<p><a href="/trafic">La circulation et l'état des routes →</a></p>`;

const FAQ: Faq[] = [
  { q: "Le prix est-il le même dans toutes les stations ?", a: "Le préfet fixe un prix maximum pour toute l'île : aucune station ne peut vendre plus cher." },
  { q: "Quand les prix changent-ils ?", a: "Le 1er de chaque mois, d'après l'arrêté du préfet. La page affiche le nouveau prix dès que l'arrêté est publié." },
  { q: "Où trouver le prix d'une station précise ?", a: "Il n'existe pas de relevé des prix station par station à La Réunion : les départements d'outre-mer ne sont pas dans le relevé national. Le prix maximum de cette page est donc la référence." },
  { q: "Pourquoi deux prix pour la bouteille de gaz ?", a: "L'arrêté donne le prix maximum de la bouteille de 12,5 kg, et un second prix une fois déduites les aides locales. La page reprend les deux tels quels." },
];

export function descriptionOf(p: carburants.Prix | undefined): string {
  if (!p) return "Prix maximum des carburants à La Réunion (974), fixés chaque mois par le préfet : sans plomb, gazole, bouteille de gaz. Partout sur l'île.";
  const sp = find(p, /^supercarburant$/i);
  const go = find(p, /^gazole$/i);
  const gaz = find(p, /^gaz$/i);
  const litre = (x: carburants.Produit) => `${eur(x.prix_eur)}/L`;
  const head = `Prix de l'essence à La Réunion en ${carburants.monthOf(p.depuis)} : ${[sp && `sans plomb ${litre(sp)}`, go && `gazole (gasoil) ${litre(go)}`, gaz && `gaz ${eur(gaz.prix_eur)} la bouteille`].filter(Boolean).join(", ")}.`;
  // What search engines show: the end goes first when it does not fit.
  return [`${head} Prix maximum du préfet.`].find((x) => x.length <= DESCRIPTION_MAX) ?? head;
}

/** « le litre », « la bouteille de 12,5 kg ». */
const par = (x: carburants.Produit) => {
  const u = carburants.uniteOf(x).replace(/^€\//, "");
  return u ? `${u === "litre" ? "le" : "la"} ${u}` : "";
};

/**
 * The month's three prices people look for (sans plomb, gazole, gas bottle) in big figures under the title, each with
 * its gap to last month: the page's first look (UX review 23/12/2026). The same prices as the tool's resume.
 */
function chiffres(m: carburants.Mois, precedent?: string): string {
  const main = ["supercarburant", "gazole", "gaz"].map((k) => m.produits.find((x) => x.produit.toLowerCase() === k)).filter((x): x is carburants.Produit => !!x);
  if (!main.length) return "";
  const mois = precedent && carburants.monthOf(precedent).replace(/ \d{4}$/, "");
  const ecart = (x: carburants.Produit) => {
    const d = signed(x);
    return d && mois ? `${d} par rapport à ${mois}` : "";
  };
  // Spaces between the spans: the li is a grid (no visible gap), and a screen reader reads « Sans plomb 2,00 € », not « Sans plomb2,00 € ».
  return html`<ul class="cf" aria-label="Les prix du mois">${main.map((x) => html`<li><span class="cf-n">${carburants.label(x.produit)}</span> <span class="cf-v">${brut(keep(eur(x.prix_eur)))}</span> <span class="cf-u">${brut(say(par(x)))}</span>${ecart(x) ? html` <span class="cf-u">${brut(say(ecart(x)))}</span>` : ""}${x.note ? html` <span class="cf-u">${brut(say(x.note))}</span>` : ""}</li>`)}</ul>`.texte;
}

export function carburantsPage(origin: string, data: Cached<carburants.Prix> | null, now = new Date(), alerte?: Alerte): string {
  const p = data?.value;
  const s = p && fuelSay(p, now);
  // Early in a month, before the new order is published or read: the order in force, said as such.
  // say(): the text escaped, each day with its month kept together (jourMois): HTML the site writes itself.
  const pending = s?.attente ? html`<p class="note">${brut(say(s.attente))}</p>` : "";
  const path = "/carburants";
  const description = descriptionOf(p);
  const title = titleOf(p);
  // The month in force: before the 1st, not the announced one.
  const h1 = s?.vigueur ? `Prix des carburants à La Réunion, ${carburants.monthOf(s.vigueur.depuis)}` : "Prix des carburants à La Réunion";
  // The prices unread (none in the store, the only place the Worker reads them): the tool's words, with the prefecture's link.
  // lienNom(), crumbBar(): HTML the site writes itself.
  const lead = !s ? html`<p class="lead">${INDISPONIBLE.slice(0, -1)}\u00a0: voir la préfecture (${brut(lienNom(carburants.SOURCE.url, "reunion.gouv.fr", ' rel="noopener"'))}).</p>`
    : s.annonce ? html`<p class="lead">${brut(say(s.annonce))}.</p>${s.jusquau ? html`<p class="lead">${brut(say(s.jusquau))}.</p>` : ""}`
    : html`${brut(chiffres(s.vigueur!, p!.precedent_depuis))}<p class="lead">${brut(say(`${s.depuis}, fixés par le préfet`))}\u00a0: les mêmes dans toute l'île.</p>${pending}`;

  const band = html`${brut(crumbBar("Prix des carburants"))}
<div class="wrap intro"><div class="pitch">
  <p class="pill">Arrêté du préfet${s?.vigueur ? ` · Prix depuis le ${firstOf(s.vigueur.depuis).replace(/ \d{4}$/, "")}` : ""}</p>
  <h1>${h1}</h1>
  ${lead}
</div></div>`;

  // Before the 1st, the columns say which prices apply when.
  const head = (day: string, prev: boolean) => (s?.avenir ? (prev ? `Jusqu'au ${firstOf(eve(p!.depuis))}` : `Au ${firstOf(day)}`) : firstOf(day));
  // Two columns, readable at 390 px (UX review 23/12/2026): last month's price and the gap under each price.
  const avant = (x: carburants.Produit) =>
    p?.precedent_depuis && x.precedent_eur != null
      ? html`<br><span class="note">${brut(say(`${signed(x)} ; ${head(p.precedent_depuis, true).replace(/ \d{4}$/, "").replace(/^J/, "j")} : ${eur(x.precedent_eur)}`))}</span>`
      : "";
  // The order's long wordings, said short in the table, given whole under it, folded.
  const longs = p ? p.produits.flatMap((x) => { const l = carburants.libelleArrete(x.produit); return l ? [html`<li><b>${carburants.label(x.produit)}</b>\u00a0: « ${l} »</li>`] : []; }) : [];
  const libelles = longs.length ? folded(true, "Les libellés exacts de l'arrêté", html`<ul class="plain">${longs}</ul>`.texte) : "";
  const table = p
    ? html`<section aria-labelledby="h-prix"><div class="sec-h"><h2 id="h-prix">Tous les prix maximum</h2></div>
  <div class="card table-wrap"><table class="drought"><caption class="sr">Tous les prix maximum</caption><thead><tr><th scope="col">Produit</th><th scope="col">${brut(say(head(p.depuis, false)))}</th></tr></thead><tbody>
  ${p.produits.map((x, i) => html`${i ? "\n  " : ""}<tr><th scope="row">${carburants.label(x.produit)}${carburants.uniteOf(x) ? html` <span class="note">(${carburants.uniteOf(x)})</span>` : ""}</th><td><b>${brut(keep(eur(x.prix_eur)))}</b>${x.note ? html`<br><span class="note">${brut(say(x.note))}</span>` : ""}${avant(x)}</td></tr>`)}
  </tbody></table></div>${brut(libelles)}
  <p class="note">D'après <a href="${lienSur(p.lien)}" rel="noopener">le communiqué de la préfecture</a> : « ${p.titre} ».</p></section>`
    : "";


  // credits(), texteStable(), connectorCta(): HTML the site writes itself.
  const body = html`${table}
<section>${p && data ? html`<p class="note">Source : ${brut(credits([{ source: carburants.SOURCE.nom, licence: carburants.SOURCE.licence, attribution: carburants.SOURCE.attribution }]))}.</p>` : ""}</section>
${brut(controleTechniqueBlock(now))}
${brut(texteStable(LIRE, FAQ))}
${brut(connectorCta("annuaire_services_publics", "les prix des carburants"))}`;
  return layout(origin, { title, description, path, jsonld: [crumbs(origin, "Prix des carburants", path), webPage(origin, path, title, description, data), faqPage(FAQ)], alerte, iaAside: true }, band.texte, body.texte);
}
