/**
 * Where to go with children (/enfants): the agenda's activities for them, this weekend first, then the places of the
 * 24 communes by kind (vie/enfants.ts), each with its ages: the source's as a fact, else an indication by kind, marked.
 * Filtered by age band and kind in the page. The words are the validated ones.
 */
import type { Cached } from "../cache.js";
import { mentionOf } from "../mentions.js";
import { ACCUEILS } from "../providers/agenda.js";
import * as traces from "../providers/traces.js";
import * as creches from "../vie/creches.js";
import * as saintDenis from "../vie/creches-saint-denis.js";
import { accueil, SEUIL_PHRASE } from "../tools/creches.js";
import * as ecoles from "../vie/ecoles.js";
import * as enfants from "../vie/enfants.js";
import * as marmailles from "../vie/marmailles.js";
import { porte, type Porte } from "./aller.js";
import { PAGES, type PlacePage } from "./places.js";
import { aCommune, deCommune } from "./aujourdhui.js";
import type { Alerte, EnfantsAnswer } from "./data.js";
import { connectorCta, crumbBar, crumbs, lienNom, loading, webPage } from "./domains.js";
import { agendaHours, eventGo } from "./agenda.js";
import { communeMap, islandMap, type Spot } from "./map.js";
import { brut, echappe, href, html, type Html } from "./html.js";
import { COUNT_COLOR, legende } from "./carte-legende.js";
import { PATH as ECOLES } from "./ecoles-annuaire.js";
import { nombre } from "../tools/format.js";
import { anchorId, ask, cityLd, dayMonth, FOLD_ROWS, folded, icon, layout, type Live } from "./pages.js";
import { script } from "./scripts-declares.js";

// What a search engine shows of a title: the tab's title takes the first of its forms that fits.
const TITLE_MAX = 60;

type Row = EnfantsAnswer["evenements"][number];
const { typo } = enfants;

export const TITLE = "Avec les enfants à La Réunion (974) : lieux et activités";
export const H1 = "Avec les enfants à La Réunion";
export const LEAD = typo("Aires de jeux, parcs, piscines, médiathèques, zoos, skateparks : les lieux où aller avec les enfants, commune par commune, et les activités pour eux ce week-end et dans les deux semaines qui viennent. De 0 à 17 ans, avec l'âge quand l'organisateur ou la carte le donne.");
export const DESCRIPTION = "Où emmener les enfants à La Réunion : aires de jeux, parcs, piscines, médiathèques, zoos, skateparks, commune par commune, et les activités du week-end.";
const MISSING = typo("<b>Ce que vous ne trouverez pas ici.</b> Les accueils de loisirs (centres aérés), les crèches et les relais petite enfance sont publiés par la CAF sur monenfant.fr, dont rundata.re ne peut pas reprendre les données (sauf à Saint-Denis, dont le CCAS publie la liste de ses crèches : <a href=\"/enfants/saint-denis#creches\">sur sa page</a>) : la page donne seulement, <a href=\"#creches\">plus bas</a>, le nombre de places en crèche de chaque commune, que la CAF publie en open data. Pour trouver un mode de garde ou un accueil de loisirs : " + lienNom("https://monenfant.fr", "monenfant.fr", ' rel="noopener"') + ". Les activités privées qui ne figurent sur aucune carte ouverte manquent aussi. Un lieu oublié ? <a href=\"#avis\">Signalez-le</a>, ou ajoutez-le sur <a href=\"https://www.openstreetmap.org/\" rel=\"noopener\">OpenStreetMap</a> : il apparaîtra ici.");
const CREDITS = typo("Lieux : © les contributeurs d'OpenStreetMap (ODbL) ; recensement des équipements sportifs (Data ES, ministère des Sports) et Basilic (ministère de la Culture), sous Licence Ouverte. Activités : les agendas des communes et des salles, chacun cité sur sa ligne.");
export const ASK_KREOL = typo("Kosa néna pou fé ek marmay sé wikenn la ? Gèt si https://rundata.re/enfants é di amwin.");
export const ASK_FRANCAIS = typo("Où aller avec les enfants ce week-end à La Réunion ? Lis https://rundata.re/enfants et propose-moi des lieux et des activités pour leur âge, près de chez moi.");
// The link is to the events page: the site has no /sorties.
const EMPTY = typo("Les agendas lus par rundata.re n'annoncent pas d'activité pour les enfants dans les deux semaines qui viennent. Ils ne disent pas tout : voyez aussi les <a href=\"/evenements\">sorties</a>.");
/** The agenda's kind, first in the filter and on the page. */
const ACTIVITIES = "Activités et spectacles";

/** The words of the crèches' part. */
const CRECHES = {
  titre: "Places en crèche, commune par commune",
  creche: "En<br>crèche<br>pour 100",
  global: "Tous<br>modes<br>pour 100",
  places: "Places<br>en crèche",
  ile: "La Réunion",
  intro: (annee: number) => typo(`Combien de places la CAF compte pour 100 enfants de moins de 3 ans, fin ${annee} : en crèche, puis en comptant aussi les assistantes maternelles, la garde à domicile et l'école. C'est une offre théorique : ${accueil}.`),
  sans: (noms: string[]) => typo(`${SEUIL_PHRASE} ${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]} n'en ont pas : seul celui de leur intercommunalité, plus bas, les compte avec ses autres communes.`),
  trouver: typo(`Pour trouver une crèche et ses places : ${lienNom("https://monenfant.fr", "monenfant.fr", ' rel="noopener"')}, de la CAF.`),
  saintDenis: typo(`À Saint-Denis, le CCAS publie la liste de ses crèches, avec leurs places : <a href="/enfants/saint-denis#creches">sur la page de la commune</a> (${saintDenis.LISTE_DU}).`),
  credit: (annee: number, le: string, an: string) => typo(`Caisse nationale des Allocations familiales (Cnaf), data.caf.fr, Licence Ouverte : chiffres de décembre ${annee}, publiés le ${le}/${an}.`),
};

/** The badge of an age: bold when the source gives it, « · indicatif » when it is rundata.re's (its note on hover, set by the script). */
const badge = (a: enfants.Age) => html`<span class="age${a.fait ? "" : a.texte === enfants.NO_AGE ? " i" : " i n"}">${a.texte}</span>`;

/**
 * The tile of a list of places (the island's on the home page, a commune's on its page): how many, then three kinds,
 * the number first: « 4 aires de jeux · 2 parcs et jardins · 1 piscine · … ». Those it has most of, or the kinds of
 * `order` in that order (the island's, so that its skateparks do not come first); a kind it has none of is left out.
 */
export function enfantsLive(list = enfants.LIEUX, order?: enfants.Kind[]): Live {
  const all = enfants.TYPES.map((t) => [t.type, list.filter((l) => l.type === t.type).length] as const).filter(([, n]) => n);
  const kinds = order ? order.map((k) => all.find(([t]) => t === k)).filter((x) => x !== undefined) : all.sort((a, b) => b[1] - a[1]);
  return { valeur: `${list.length} lieu${list.length > 1 ? "x" : ""}`, detail: kinds.slice(0, 3).map(([k, n]) => enfants.counted(k, n)).join(" · ") + (all.length > 3 ? " · …" : "") };
}

function eventLi(r: Row, g: Porte): Html {
  const a = enfants.eventAge(r.age);
  const hours = agendaHours(r.quand);
  const small = [r.quand.replace(/ (de|à) \d\d:\d\d.*$/, "") + (hours ? ` · ${hours}` : ""), r.commune, r.lieu && r.lieu.length < 80 ? r.lieu : undefined, r.source ? `Source\u00a0: ${r.source}` : r.publie_par]
    .filter(Boolean).map((x, i) => html`${i ? " · " : ""}${x!}`);
  const status = r.statut && r.statut !== "complet" ? html`<span class="badge">${r.statut}</span> ` : "";
  return html`<li data-b="${a.bands.join(" ")}" data-t="agenda"><span>${status}${r.lien ? html`<a href="${href(r.lien)}" rel="noopener"${ACCUEILS.has(r.lien) ? html` target="_blank"` : ""}>${r.titre}</a>` : r.titre} <small>${small}</small>${brut(eventGo(r, g))}</span>${badge(a)}</li>`;
}

/**
 * A place's second line: its address, its age and today's hours on the left, « Y aller » on the right, so that the name
 * has the width of the first line (29/10: under the name alone, the button nearly doubled the list's height).
 */
/** A pool's hours that no open source gives, and the commune's pages that announce them when known (vie/enfants.ts). */
function poolHours(l: enfants.Lieu): Html | "" {
  const h = enfants.poolHours(l);
  if (!h) return "";
  return html` <small class="hor">${h.texte}${h.lien ? html` (<a href="${href(h.lien)}" rel="noopener">${`site de la mairie ${deCommune(l.commune)}`}</a>)` : ""}</small>`;
}

const second = (l: enfants.Lieu, nom: string, a: enfants.Age, today: string | undefined, g: Porte) =>
  html`<span class="l2"><span>${l.adresse ? html`<small class="adr">${l.adresse}</small> ` : ""}${badge(a)}${today ? html` <small>${`aujourd'hui ${today}`}</small>` : poolHours(l)}</span>${brut(g.aller({ nom, lat: l.lat, lon: l.lon, adresse: l.adresse }))}</span>`;

function placeLi(l: enfants.Lieu, now: Date, g: Porte): Html {
  const a = enfants.ageOf(l);
  const today = enfants.hoursToday(l, now);
  const link = l.site ?? l.lien;
  // A site that asks for its name with each link (mentions.ts): right after the address.
  const small = [l.detail, mentionOf(link)].filter(Boolean).map((x, i) => html`${i ? " · " : ""}${x!}`);
  const name = enfants.nameOf(l);
  return html`<li data-b="${a.bands.join(" ")}" data-t="${l.type}"><span>${link ? html`<a href="${href(link)}" rel="noopener">${name}</a>` : name}${small.length ? html`<small>${small}</small>` : ""}</span>${second(l, enfants.nameOf(l), a, today, g)}</li>`;
}

// The note of an indicated age on hover: once in the page (#enf's data-note), not on each of its hundreds of rows. The
// commune a link or the map points to is opened; a filter opens the communes that have what it keeps.
const FILTER_SCRIPT = `(()=>{const note=document.getElementById("enf").dataset.note;document.querySelectorAll("#enf .age.n").forEach((e)=>{e.title=note});
const open=()=>{const c=location.hash&&document.getElementById(location.hash.slice(1));const d=c&&c.querySelector("details");if(d)d.open=true};
open();addEventListener("hashchange",open);
const f=document.getElementById("kf");if(!f)return;f.hidden=false;
const run=()=>{const b=f.b.value,t=f.t.value;let n=0;document.querySelectorAll("#enf li[data-b]").forEach((li)=>{const ok=(!b||li.dataset.b.split(" ").includes(b))&&(!t||li.dataset.t===t);li.hidden=!ok;if(ok)n++});
document.querySelectorAll("#enf [data-k]").forEach((g)=>{g.hidden=!g.querySelector("li[data-b]:not([hidden])")});
document.querySelectorAll("#enf [data-k] details").forEach((d)=>{d.open=!!(b||t)});
document.querySelectorAll("#enf .note[data-n]").forEach((e)=>{const all=+e.dataset.n,k=e.closest("[data-k]").querySelectorAll("li[data-b]:not([hidden])").length,w=(x)=>x+" "+(x>1?e.dataset.p:e.dataset.s);e.textContent=b||t?w(k)+" sur "+all:w(all)});
document.getElementById("kf-n").textContent=b||t?n+" résultat"+(n>1?"s":""):"";};
f.addEventListener("input",run);f.addEventListener("submit",(e)=>e.preventDefault());})();`;

/** The « sentiers marmailles » part's words: the validated ones. */
const MARMAILLES = {
  intro: (n: number) => typo(`Les balades pour toute la famille recensées par le Conseil Général et l'AGORAH : ${n} sentiers marmailles, avec leur longueur et leur durée.`),
  etat: "État sur la carte de l'ONF\u00a0: ",
  reste: " (le reste du parcours n'est pas suivi par l'ONF)",
  nonSuivi: "État non suivi par l'ONF.",
  carte: "Les tracés sur la carte",
  credit: (lu: string) => typo(`Sentiers marmailles : Conseil Général de La Réunion / AGORAH, sur le portail de la Région, Licence Ouverte. Liste lue le ${lu}.`),
};

/**
 * The « sentiers marmailles », by commune, each with its length and time as the source gives them, and the ONF trails it
 * follows, whose page says their state: never read here (no read more for /enfants), never said open.
 */
export function marmaillesSection(): string {
  return sentiersMarmailles().texte;
}
function sentiersMarmailles(): Html {
  const li = (m: marmailles.Marmaille) => {
    const onf = m.sentiers_onf.map((nom, i) => {
      const t = traces.SENTIERS[nom];
      return html`${i ? ", " : ""}${t ? html`<a href="/sentiers/${t.slug}">${nom}</a>` : nom}`;
    });
    const etat = onf.length ? html`${MARMAILLES.etat}${onf}${m.part_onf < marmailles.PRESQUE ? MARMAILLES.reste : ""}` : html`${MARMAILLES.nonSuivi}`;
    return html`<li><span>${m.nom} <small>${marmailles.figures(m)}</small> <small>${etat}</small></span></li>`;
  };
  const cards = marmailles.communes().map((c) => {
    const list = marmailles.inCommune(c);
    return html`<li class="card" id="${anchorId("m", c)}"><details><summary><h3>${c} <span class="note">${list.length} sentier${list.length > 1 ? "s" : ""}</span></h3></summary><ul class="rows eau">${list.map(li)}</ul></details></li>`;
  });
  const lu = marmailles.LU_LE.split("-").reverse().join("/");
  return html`<section aria-labelledby="h-marmailles">
  <div class="sec-h"><p class="eyebrow">En famille</p><h2 id="h-marmailles">Sentiers marmailles</h2></div>
  <div class="card"><p>${MARMAILLES.intro(marmailles.SENTIERS.length)}</p><p><b>${marmailles.AVERTISSEMENT}</b></p><p><a href="/carte#c=marmailles">${MARMAILLES.carte} →</a></p></div>
  <ul class="zones top">${cards}</ul>
  <p class="note">${MARMAILLES.credit(lu)}</p>
</section>`;
}

export function enfantsPage(origin: string, data: Cached<EnfantsAnswer> | null, now = new Date(), alerte?: Alerte): string {
  const g = porte(alerte);
  const d = data?.value;
  const path = "/enfants";
  const communes = [...new Set(enfants.LIEUX.map((l) => l.commune))].sort((x, y) => x.localeCompare(y, "fr"));
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
  // The count of a card, which a filter turns into « 1 lieu sur 15 ».
  const note = (n: number, one: string, many: string) => html`<span class="note" data-n="${n}" data-s="${one}" data-p="${many}">${count(n, one, many)}</span>`;

  const markers = communes.map((c) => {
    const list = enfants.inCommune(c);
    return { lon: list.reduce((n, l) => n + l.lon, 0) / list.length, lat: list.reduce((n, l) => n + l.lat, 0) / list.length, label: String(list.length), name: `${c}\u00a0: ${count(list.length, "lieu", "lieux")}`,
      round: true, color: COUNT_COLOR, quiet: true, place: c, say: count(list.length, "lieu", "lieux"), href: pathOf(c) ?? `#${anchorId("c", c)}` };
  });

  const weekend = new Set((d?.ce_week_end ?? []).map((r) => `${r.titre}|${r.date}`));
  const later = (d?.evenements ?? []).filter((r) => !weekend.has(`${r.titre}|${r.date}`));
  const card = (title: string, rows: Row[]) =>
    rows.length ? html`<li class="card" data-k><h3>${title} ${note(rows.length, "activité", "activités")}</h3><ul class="rows eau">${rows.map((r) => eventLi(r, g))}</ul></li>` : "";
  const activities = !d
    ? brut(loading("L'agenda des enfants"))
    : d.ce_week_end.length || later.length
      ? html`<ul class="zones top">${card("Ce week-end", d.ce_week_end)}${card("Dans les deux semaines qui viennent", later)}</ul>`
      : html`<p class="card">${brut(EMPTY)}</p>`;

  const places = html`<ul class="zones top">${communes.map((c) => {
    const list = enfants.inCommune(c);
    // Folded: 24 communes, hundreds of places. The map, a link to the commune or a filter opens it.
    return html`<li class="card tgt" id="${anchorId("c", c)}" data-k><details><summary><h3>${c} ${note(list.length, "lieu", "lieux")}</h3></summary><div class="kinds">${pathOf(c) ? html`<p><a href="${pathOf(c)!}">${MOTS.versPage(c)} →</a></p>` : ""}${enfants.TYPES.map((t) => {
        const of = list.filter((l) => l.type === t.type);
        return of.length ? html`<div class="kind" data-k><h4>${t.nom}</h4><ul class="rows eau">${of.map((l) => placeLi(l, now, g))}</ul></div>` : "";
      })}</div></details></li>`;
  })}</ul>`;

  const filter = html`<form id="kf" class="card filter" hidden role="search" aria-label="Filtrer par âge et par type"><label>Âge <select name="b"><option value="">Tous</option>${enfants.BANDS.map((b) => html`<option value="${b.key}">${b.nom}</option>`)}</select></label><label>Type <select name="t"><option value="">Tous</option><option value="agenda">${ACTIVITIES}</option>${enfants.TYPES.map((t) => html`<option value="${t.type}">${t.nom}</option>`)}</select></label><p class="note">${enfants.AGES_NOTE}</p><p class="note" id="kf-n" aria-live="polite"></p></form>`;

  const band = html`${brut(crumbBar("Enfants"))}
<div class="wrap intro">
  <div class="pitch">
    <p class="pill">De 0 à 17 ans</p>
    <h1>${H1} <span class="n974">974</span></h1>
    <p class="lead">${LEAD}</p>
    ${brut(ask(ASK_KREOL, ASK_FRANCAIS))}
  </div>
  <figure class="card mapcard">${brut(islandMap({ markers, apart: true, listed: true, label: "Carte de La Réunion (974) : le nombre de lieux pour les enfants par commune" }))}
  <figcaption class="note" style="color:var(--on-night-muted)">${brut(legende([{ forme: "rond", couleur: COUNT_COLOR, texte: "12", dit: "lieux pour les enfants dans la commune" }], echappe(`Lieux d'OpenStreetMap, Data ES et Basilic, liste lue le ${dayMonth(enfants.BUILT)}.`)))}</figcaption></figure>
</div>`;

  const body = html`<div id="enf" data-note="${enfants.INDICATIF_NOTE}">
${filter}
<section aria-labelledby="h-act" data-k>
  <div class="sec-h"><p class="eyebrow">Ce week-end d'abord</p><h2 id="h-act">${ACTIVITIES}</h2></div>
  ${activities}
</section>
<section aria-labelledby="h-lieux">
  <div class="sec-h"><p class="eyebrow">Commune par commune</p><h2 id="h-lieux">Où aller avec les enfants</h2></div>
  ${places}
  <div class="card"><p>${brut(MISSING)}</p></div>
  <p class="note">${enfants.HOURS_NOTE}</p>
  <p class="note">${enfants.INDICATIF_NOTE}</p>
  <p class="note">${CREDITS}</p>
</section>
${sentiersMarmailles()}
${placesCreches()}
<section aria-labelledby="h-ecoles">
  <div class="sec-h"><p class="eyebrow">À l'école</p><h2 id="h-ecoles">Écoles</h2></div>
  <div class="card"><p>${ECOLES_TEXTE(ecoles.LIST.length)}</p><p><a href="${ECOLES}">Les écoles sur la carte →</a> · <a href="${ECOLES}#college">Quel collège pour votre adresse\u00a0? →</a></p></div>
</section>
</div>${brut(script(FILTER_SCRIPT))}${brut(g.feuille)}
${brut(connectorCta("annuaire_services_publics", "les lieux pour les enfants"))}`;

  return layout(origin, { title: TITLE, description: DESCRIPTION, path, jsonld: [crumbs(origin, "Enfants", path), webPage(origin, path, TITLE, DESCRIPTION, data)], alerte }, band.texte, g.ligne + body.texte);
}

/**
 * The places for the children under 3, commune by commune (vie/creches.ts): the CAF's own figures, the island's from
 * its file of the département, never a mean of rates; the communes below 10 000 inhabitants in their
 * intercommunalité's line only. No crèche named: monenfant.fr does not allow it.
 */
export function crechesSection(): string {
  return placesCreches().texte;
}
function placesCreches(): Html {
  const cells = (o: creches.Offre) =>
    html`<td>${creches.taux(o.creche)}</td><td>${creches.taux(o.global)}</td><td>${nombre(o.places_creche)}</td>`;
  const head = (first: string) => html`<thead><tr><th scope="col">${first}</th><th scope="col">${brut(CRECHES.creche)}</th><th scope="col">${brut(CRECHES.global)}</th><th scope="col">${brut(CRECHES.places)}</th></tr></thead>`;
  const rows = creches.communes().map(([nom, o]) => html`<tr><th scope="row">${nom}</th>${cells(o)}</tr>`);
  const ile = html`<tr><th scope="row">${CRECHES.ile}</th>${cells(creches.ILE)}</tr>`;
  const epci = creches.intercommunalites().map((e) => html`<tr><th scope="row">${e.nom[0].toUpperCase() + e.nom.slice(1)} <small>${creches.nomsDe(e).join(", ")}</small></th>${cells(e)}</tr>`);
  return html`<section id="creches" aria-labelledby="h-creches">
  <div class="sec-h"><p class="eyebrow">Avant l'école</p><h2 id="h-creches">${CRECHES.titre}</h2></div>
  <div class="card"><p>${CRECHES.intro(creches.ANNEE)}</p><p>${CRECHES.sans(creches.sansChiffre())}</p><p>${brut(CRECHES.saintDenis)}</p><p>${brut(CRECHES.trouver)}</p></div>
  <div class="card table-wrap"><table class="drought histo passe"><caption class="sr">Crèches, par commune</caption>${head("Commune")}<tbody>${ile}${rows}</tbody></table></div>
  <div class="card table-wrap"><table class="drought histo passe"><caption class="sr">Crèches, par intercommunalité</caption>${head("Inter\u00adcommunalité")}<tbody>${epci}</tbody></table></div>
  <p class="note">${CRECHES.credit(creches.ANNEE, dayMonth(creches.PUBLIE_LE), creches.PUBLIE_LE.slice(0, 4))}</p>
</section>`;
}

/** The schools' part: what /ecoles has. */
const ECOLES_TEXTE = (n: number) => `Les ${n} écoles, collèges et lycées des 24 communes, sur une carte, avec la cantine, l'internat et l'ULIS, et le collège de secteur de votre adresse.`;

// ---------------------------------------------------------------- a commune's page: its places on a map

/** The page of a commune's places. */
export const communePath = (p: PlacePage) => `/enfants/${p.slug}`;
const pathOf = (commune: string) => {
  const p = PAGES.find((x) => x.commune && x.nom === commune);
  return p && communePath(p);
};

/**
 * The words of a commune's page, the validated ones. A commune takes its own « à » and « de » (« au Port », « des Avirons »),
 * and a commune with a single place is said in the singular.
 */
const MOTS = {
  title: (c: string) => typo([`Avec les enfants ${aCommune(c)} : où aller · La Réunion (974)`, `Avec les enfants ${aCommune(c)} · La Réunion (974)`]
    .find((t) => t.length <= TITLE_MAX) ?? `Avec les enfants ${aCommune(c)} · 974`),
  description: (c: string, n: number) =>
    typo(`Aires de jeux, parcs, piscines, médiathèques : ${n === 1 ? "le lieu" : `les ${n} lieux`} où aller avec les enfants ${aCommune(c)}, sur une carte, et les activités du week-end.`),
  h1: (c: string) => `Avec les enfants ${aCommune(c)}`,
  lead: (c: string, n: number) =>
    typo(n === 1
      ? `Le lieu pour les enfants ${deCommune(c)}, sur la carte : choisissez son point pour voir sa fiche.`
      : `Les ${n} lieux pour les enfants ${deCommune(c)}, sur la carte : choisissez un type, ou un point pour voir sa fiche.`),
  carte: (c: string) => `Carte des lieux pour les enfants ${aCommune(c)}, La Réunion`,
  tous: "Tous",
  filtre: "Choisir un type de lieu",
  surCarte: (nom: string) => typo(`Voir sur la carte : ${nom}`),
  dansListe: "Voir dans la liste",
  fermer: "Fermer la fiche",
  activites: (c: string) => `Activités et spectacles ${aCommune(c)}`,
  aucune: (c: string) => typo(`Les agendas lus par rundata.re n'annoncent pas d'activité pour les enfants ${echappe(aCommune(c))} dans les deux semaines qui viennent. Ils ne disent pas tout : voyez aussi <a href="/enfants">les activités dans toute l'île</a>.`),
  lieux: "Les lieux, type par type",
  ile: "Les 24 communes",
  versPage: (c: string) => `La carte des lieux ${deCommune(c)}`,
};

/** A filter's words, a kind's plural: the validated ones. */
const FILTRES: Record<enfants.Kind, string> = {
  aire_de_jeux: "Aires de jeux",
  parc: "Parcs et jardins",
  piscine: "Piscines",
  mediatheque: "Médiathèques",
  musee: "Musées",
  animaux: "Zoos et aquariums",
  loisirs: "Parcs de loisirs",
  salle_jeux: "Salles de jeux",
  ludotheque: "Ludothèques",
  sport: "Skateparks et city-stades",
  escalade: "Escalade",
};

/**
 * The families of kinds, a colour each on the map: what the eye sorts first. A colour has no name of its own: the legend
 * names it with the filters of the kinds it has in the commune (`couleur`), so that a point is never read under two names.
 */
const FAMILLES: { f: string; types: enfants.Kind[] }[] = [
  { f: "jeux", types: ["aire_de_jeux", "salle_jeux", "ludotheque", "loisirs"] },
  { f: "nature", types: ["parc", "animaux"] },
  { f: "eau", types: ["piscine"] },
  { f: "culture", types: ["mediatheque", "musee"] },
  { f: "sport", types: ["sport", "escalade"] },
];
/**
 * A colour's name in the legend (wording validated on 29/10): the filter of its one kind in the list, word for word; else its
 * kinds' filters in the buttons' order, the next ones in lower case, « et » before the last, or commas alone when a
 * filter has its own « et » (« Parcs et jardins, zoos et aquariums »).
 */
export function couleur(types: enfants.Kind[], list: enfants.Lieu[]): string {
  const noms = enfants.TYPES.map((t) => t.type).filter((k) => types.includes(k) && list.some((l) => l.type === k))
    .map((k, i) => (i ? FILTRES[k].charAt(0).toLowerCase() + FILTRES[k].slice(1) : FILTRES[k]));
  if (noms.length < 2 || noms.some((n) => n.includes(" et "))) return noms.join(", ");
  return `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
}
const familleOf = (k: enfants.Kind) => FAMILLES.find((x) => x.types.includes(k))!;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// The map and the list, kept together: a chip hides the kinds it leaves out on both; a dot marks its row, which
// carte-points.ts then opens and brings into view; a row's button marks its dot, brought into the frame (`zshow`), and
// opens its sheet under the map. The map zooms with the others' script (web/carte-zoom.ts), and so does a tap on too
// many dots at once (`pzoom974`, carte-points.ts). Without the script, each dot is a link to its row.
const MAP_SCRIPT = `(()=>{const svg=document.getElementById("ecm"),f=document.getElementById("ecf"),sheet=document.getElementById("ecs");if(!svg||!f)return;
f.hidden=false;document.querySelectorAll("#ecl .tomap").forEach((e)=>{e.hidden=false});
const mark=(i)=>{svg.querySelectorAll(".sp.on").forEach((a)=>a.classList.remove("on"));document.querySelectorAll("#ecl li.on").forEach((l)=>l.classList.remove("on"));
const a=svg.querySelector('.sp[data-i="'+i+'"]'),li=document.getElementById("lieu-"+i);if(!a||!li)return null;a.classList.add("on");a.parentNode.appendChild(a);li.classList.add("on");return[a,li]};
const pick=(i,show)=>{const m=mark(i);if(!m)return;const[a,li]=m;
sheet.querySelector(".nm").innerHTML=li.querySelector(".nm").innerHTML;const tp=sheet.querySelector(".tp"),ad=li.querySelector(".adr"),k=[li.dataset.n,li.dataset.q,ad&&ad.textContent].filter(Boolean).join(" · ");tp.textContent=k;tp.hidden=!k;sheet.querySelector(".go").href="#lieu-"+i;const ya=li.querySelector(".aller");sheet.querySelector(".ya").replaceChildren(...(ya?[ya.cloneNode(true)]:[]));sheet.hidden=false;
if(show){const c=a.querySelector(".hit");svg.dispatchEvent(new CustomEvent("zshow",{detail:{x:+c.getAttribute("cx"),y:+c.getAttribute("cy")}}));svg.scrollIntoView({block:"center",behavior:"smooth"})}};
svg.addEventListener("click",(e)=>{const a=e.target.closest(".sp");if(!a)return;sheet.hidden=true;mark(a.dataset.i)});
document.getElementById("ecl").addEventListener("click",(e)=>{const b=e.target.closest(".tomap");if(b)pick(b.closest("li").dataset.i,true)});
sheet.querySelector(".x").addEventListener("click",()=>{sheet.hidden=true;svg.querySelectorAll(".sp.on").forEach((a)=>a.classList.remove("on"));document.querySelectorAll("#ecl li.on").forEach((l)=>l.classList.remove("on"))});
const run=()=>{const t=f.t.value;svg.querySelectorAll(".sp").forEach((a)=>a.classList.toggle("off",!!t&&a.dataset.t!==t));document.querySelectorAll("#ecl li[data-i]").forEach((l)=>{l.hidden=!!t&&l.dataset.t!==t});
document.querySelectorAll("#ecl [data-k]").forEach((g)=>{g.hidden=!g.querySelector("li[data-i]:not([hidden])")});if(t)document.querySelectorAll("#ecl details").forEach((d)=>{d.open=!!d.querySelector("li[data-i]:not([hidden])")})};f.addEventListener("input",run);f.addEventListener("submit",(e)=>e.preventDefault())})();`;

/** A place's name on its commune's page: an unnamed one by its kind and its district, else its commune. */
const nomOf = (l: enfants.Lieu) => enfants.nameOf(l, l.quartier || l.commune);

function communeLi(l: enfants.Lieu, i: number, now: Date, g: Porte): Html {
  const a = enfants.ageOf(l);
  const today = enfants.hoursToday(l, now);
  const link = l.site ?? l.lien;
  // An unnamed place has its kind and its district in its name already: its sheet says nothing more.
  const named = enfants.named(l);
  const small = [named ? l.quartier : undefined, l.detail, mentionOf(link)].filter(Boolean).map((x, j) => html`${j ? " · " : ""}${x!}`);
  const name = nomOf(l);
  // Its site, for the bubble of its dot (carte-points.ts).
  return html`<li id="lieu-${i}" class="tgt" data-i="${i}" data-t="${l.type}"${l.site ? html` data-site="${l.site}"` : ""}${named ? html` data-n="${capital(enfants.typeOf(l.type).un)}"` : ""}${named && l.quartier ? html` data-q="${l.quartier}"` : ""}><span><span class="nm">${link ? html`<a href="${href(link)}" rel="noopener">${name}</a>` : name}</span>${small.length ? html`<small>${small}</small>` : ""}</span> <span class="end"><button type="button" class="tomap f-${familleOf(l.type).f}" hidden aria-label="${MOTS.surCarte(nomOf(l))}">${brut(icon("pin"))}</button></span>${second(l, nomOf(l), a, today, g)}</li>`;
}

/** The words of Saint-Denis's crèches, on its children's page. */
const CRECHES_SD = {
  titre: "Les crèches",
  intro: typo(`${saintDenis.LISTE.length} crèches, multi-accueils et lieux d'accueil des tout-petits, d'après la ${saintDenis.LISTE_DU} : les établissements alors ouverts, avec leurs places. ${saintDenis.VERIFIER}`),
  credit: typo(`Centre communal d'action sociale (CCAS) de Saint-Denis, data.regionreunion.com, Licence Ouverte : extraction de ${saintDenis.QUAND}.`),
};

/**
 * Saint-Denis's crèches, from the list of its CCAS (vie/creches-saint-denis.ts): said with its date and « vérifiez
 * l'accueil auprès de la crèche », folded under its count. The only commune whose crèches are named.
 */
function crechesSaintDenis(g: Porte): Html {
  const rows = saintDenis.LISTE.map((c) =>
    html`<li><span><span class="nm">${c.nom}</span> <small>${saintDenis.detail(c)}</small></span>${
      html`<span class="l2"><span><small class="adr">${c.adresse}</small></span>${brut(g.aller({ nom: c.nom, lat: c.lat, lon: c.lon, adresse: c.adresse }))}</span>`}</li>`);
  const head = html`<h3>${CRECHES_SD.titre}\u00a0<span class="note">· ${saintDenis.LISTE.length}</span></h3>`;
  return html`<section id="creches" aria-labelledby="h-creches">
  <div class="sec-h"><p class="eyebrow">Avant l'école</p><h2 id="h-creches">${CRECHES_SD.titre}</h2></div>
  <p class="card">${CRECHES_SD.intro}</p>
  <div class="card kind">${brut(folded(true, head.texte, html`<ul class="rows eau">${rows}</ul>`.texte))}</div>
  <p class="note">${CRECHES_SD.credit}</p>
</section>`;
}

/** The children's places of a commune on its map, the list beside it, and the agenda's activities in the commune. */
export function enfantsCommunePage(origin: string, p: PlacePage, data: Cached<EnfantsAnswer> | null, now = new Date(), alerte?: Alerte): string {
  const g = porte(alerte);
  const path = communePath(p);
  const c = p.nom;
  // In the order of the kinds, the order of the list: a place's number is its row's.
  const list = enfants.TYPES.flatMap((t) => enfants.inCommune(c).filter((l) => l.type === t.type));
  const title = MOTS.title(c);
  const description = MOTS.description(c, list.length);
  const spots: Spot[] = list.map((l, i) => ({
    lon: l.lon, lat: l.lat, i, t: l.type, f: familleOf(l.type).f, name: enfants.named(l) ? `${l.nom} (${enfants.typeOf(l.type).un})` : nomOf(l),
    // An unnamed place has its kind in its name already.
    tip: { name: nomOf(l), kind: enfants.named(l) ? capital(enfants.typeOf(l.type).un) : undefined, address: l.adresse },
  }));
  const kinds = enfants.TYPES.filter((t) => list.some((l) => l.type === t.type));
  const families = FAMILLES.filter((x) => list.some((l) => x.types.includes(l.type)));

  const chips = html`<form id="ecf" class="kchips" hidden role="search" aria-label="${MOTS.filtre}"><label class="chip"><input type="radio" name="t" value="" checked> ${MOTS.tous} <span class="n">${list.length}</span></label>${kinds.map((t) => html`<label class="chip"><input type="radio" name="t" value="${t.type}"> <i class="ksw f-${familleOf(t.type).f}"></i>${FILTRES[t.type]} <span class="n">${list.filter((l) => l.type === t.type).length}</span></label>`)}</form>`;
  const legend = html`<p class="klegend note">${families.map((x, i) => html`${i ? " " : ""}<span><i class="ksw f-${x.f}"></i>${couleur(x.types, list)}</span>`)}</p>`;
  const sheet = html`<div id="ecs" class="card ksheet" hidden aria-live="polite"><button type="button" class="x" aria-label="${MOTS.fermer}">×</button><p class="nm"></p><p class="note tp"></p><p class="ya"></p><p><a class="go" href="#">${MOTS.dansListe}</a></p></div>`;

  // Each kind folded, its count in its line (the validated words), but in a short list or a commune of one kind.
  const fold = list.length > FOLD_ROWS && kinds.length > 1;
  const places = html`<div id="ecl">${kinds.map((t) => {
    const of = list.map((l, i) => [l, i] as const).filter(([l]) => l.type === t.type);
    // The dot kept after its last word, never starting a line; a plain space after it, so that the word can still be cut
    // with a hyphen: glued to the count too (« bibliothèques·10 »), Chrome never hyphenates it and cuts it at a letter.
    const head = html`<h3>${t.nom}${fold ? "\u00a0" : " "}<span class="note">${fold ? "· " : ""}${of.length}</span></h3>`;
    const rows = html`<ul class="rows eau">${of.map(([l, i]) => communeLi(l, i, now, g))}</ul>`;
    return html`<div class="card kind" data-k>${brut(folded(fold, head.texte, rows.texte))}</div>`;
  })}</div>`;

  const d = data?.value;
  const here = (rows: Row[]) => rows.filter((r) => r.commune === c);
  const weekend = new Set((d?.ce_week_end ?? []).map((r) => `${r.titre}|${r.date}`));
  const soon = here(d?.ce_week_end ?? []);
  const later = here((d?.evenements ?? []).filter((r) => !weekend.has(`${r.titre}|${r.date}`)));
  const activities = !d
    ? brut(loading("L'agenda des enfants"))
    : soon.length || later.length
      ? html`<ul class="rows eau card">${[...soon, ...later].map((r) => eventLi(r, g))}</ul>`
      : html`<p class="card">${brut(MOTS.aucune(c))}</p>`;

  const band = html`${brut(crumbBar(c, { name: "Enfants", path: "/enfants" }))}
<div class="wrap intro">
  <div class="pitch">
    <p class="pill">De 0 à 17 ans</p>
    <h1>${MOTS.h1(c)} <span class="n974">974</span></h1>
    <p class="lead">${MOTS.lead(c, list.length)}</p>
  </div>
</div>`;

  const body = html`<div id="enfc">
<section aria-label="${MOTS.carte(c)}" class="ecarte">
  ${chips}
  <figure class="card mapcard">${brut(communeMap({ commune: c, spots, label: MOTS.carte(c), id: "ecm", listed: true }))}${legend}</figure>
  ${sheet}
</section>
<section aria-labelledby="h-lieux">
  <div class="sec-h"><h2 id="h-lieux">${MOTS.lieux}</h2></div>
  ${places}
</section>
<section aria-labelledby="h-act">
  <div class="sec-h"><h2 id="h-act">${MOTS.activites(c)}</h2></div>
  ${activities}
</section>
${c === saintDenis.COMMUNE ? crechesSaintDenis(g) : ""}
<p><a href="/enfants">${MOTS.ile} →</a></p>
<p class="note">${enfants.HOURS_NOTE}</p>
<p class="note">${enfants.INDICATIF_NOTE}</p>
<p class="note">${CREDITS}</p>
</div>${brut(script(MAP_SCRIPT))}${brut(g.feuille)}`;

  return layout(origin, { title, description, path, jsonld: [crumbs(origin, c, path, { name: "Enfants", path: "/enfants" }), webPage(origin, path, title, description, data, cityLd(p))], alerte }, band.texte, g.ligne + body.texte);
}
