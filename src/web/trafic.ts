/**
 * The traffic's page (/trafic): the roads closed or slowed, the works, and the accidents' series. Moved out of
 * domains.ts as it was; the helpers common to every domain's page stay there.
 */
import { TITRE } from "../tools/volcan-acces.js";
import { adresseCoupable } from "./adresse.js";
import type { Cached } from "../cache.js";
import { casse } from "../tools/casse.js";
import { de, nombre } from "../tools/format.js";
import { LATE_MIN, type Alerte, type TraficAnswer } from "./data.js";
import { fuelSay, keep } from "../tools/carburants.js";
import { brut, echappe, href as lienSur, html } from "./html.js";
import { fenetre, islandMap, type Marker } from "./map.js";
import { COUNT_COLOR, legende } from "./carte-legende.js";
import { ask, icon, layout, type Live, leJour } from "./pages.js";
import { script } from "./scripts-declares.js";
import { vigilanceNonLue } from "./vigilance-page.js";
import * as littoral from "../tools/littoral.js";
import * as accidents from "../routes/accidents.js";
import * as radars from "../routes/radars.js";
import * as inforoute from "../inforoute.js";
import { INFOTRAFIC, alertList, atDay, connectorCta, crumbBar, crumbs, dayOf, describe, enclosShort, jourMois, lienNom, loading, saidNow, sourcesNote, webPage } from "./domains.js";
// ---------------------------------------------------------------- circulation

const WAZE_EMBED = "https://embed.waze.com/fr/iframe";
/** The views of the live map: the island, then the axes where the traffic jams are. */
const WAZE_VIEWS = [
  { nom: "Toute l'île", lat: -21.115, lon: 55.536, zoom: 10 },
  { nom: "Nord · Saint-Denis", lat: -20.895, lon: 55.475, zoom: 13 },
  { nom: "Ouest · route du Littoral", lat: -20.915, lon: 55.39, zoom: 13 },
  { nom: "Sud · Saint-Pierre", lat: -21.325, lon: 55.475, zoom: 13 },
  { nom: "Est · Saint-André, Saint-Benoît", lat: -20.985, lon: 55.66, zoom: 12 },
];
const wazeLink = (v: (typeof WAZE_VIEWS)[number]) => `https://www.waze.com/ul?ll=${v.lat},${v.lon}&zoom=${v.zoom}`;

// The live map is Waze's page: loaded on a click only, as it brings Google's cookies and the site promises none.
const WAZE_SCRIPT = `(()=>{const box=document.getElementById("wz-box"),go=document.getElementById("wz-go"),open=document.getElementById("wz-open");if(!box||!go)return;
let cur=document.querySelector(".wz-views a[aria-current]");const src=(a)=>"${WAZE_EMBED}?zoom="+a.dataset.z+"&lat="+a.dataset.lat+"&lon="+a.dataset.lon;
const frame=()=>box.querySelector("iframe");
go.addEventListener("click",()=>{const f=document.createElement("iframe");f.title="Carte Waze en direct : "+cur.textContent;f.src=src(cur);f.allowFullscreen=true;f.referrerPolicy="strict-origin-when-cross-origin";box.replaceChildren(f);box.classList.add("on")});
document.querySelectorAll(".wz-views a").forEach((a)=>a.addEventListener("click",(e)=>{e.preventDefault();cur.removeAttribute("aria-current");a.setAttribute("aria-current","true");cur=a;open.href=a.href;if(frame())frame().src=src(a)}));})();`;

/** How many cards of the Région's are shown open on /trafic, at every width: the others folded, a tap away each. */
export const INFOROUTE_OUVERTES = 4;

/** The heading of the first ones (`inforoute.ordre`), before the bulletin's sections. */
export const INFOROUTE_PREMIERS = "En cours ou dans les 48 heures";

/** The heading of the last ones (`inforoute.TERMINES`): the communiqués that say a closure is over, folded. */
export const INFOROUTE_TERMINES = "Terminées";

/**
 * The Région's communiqués and the entries of its daily bulletin in force (src/inforoute.ts), in `inforoute.ordre`,
 * each group under its heading: the first INFOROUTE_OUVERTES as cards (each text as the Région wrote it, its
 * paragraphs kept, its credit, the day it shows until and a link to infotrafic.re, never to the mailing it came by);
 * the others folded, each its own « details » (its heading and its last day; its text and credit on a tap), without a
 * frame of their own, the text the whole width: 390 px wide, the section was 4 773 px tall with 8 cards open and the
 * cards nested in the fold (04/12/2026).
 */
export function inforouteSection(list: inforoute.Communique[], now = new Date()): string {
  if (!list.length) return "";
  const rangees = inforoute.ordre(list, now);
  const titreDe = (g: number | undefined) => html`<p class="eyebrow inforoute-groupe">${g === undefined ? INFOROUTE_PREMIERS : g === inforoute.TERMINES ? INFOROUTE_TERMINES : inforoute.SECTIONS[g]}</p>`.texte;
  const texte = (c: inforoute.Communique) => html`${c.texte.split("\n").map((l) => html`<p>${l}</p>`)}`.texte;
  const lien = html`<a href="${lienSur(inforoute.INFOTRAFIC)}" rel="noopener">${brut(adresseCoupable("info\u00ADtrafic.re ↗"))}</a>`.texte;
  const carte = (c: inforoute.Communique) => html`<article class="card">${brut(icon("car"))}<h3>${c.titre}</h3>
  ${brut(texte(c))}
  <p class="note">${inforoute.credit(c)}, sur ${brut(lien)}. ${brut(inforoute.ditLaFin(c) ? "Terminé, d'après ce communiqué\u00a0; affiché" : "Affiché")} ici jusqu'au ${inforoute.jusquAu(c)}.</p></article>`.texte;
  // A communiqué that says the closure is over reads « terminé », never as a road closed until a date.
  const pli = (c: inforoute.Communique) => html`<details class="inforoute-pli"><summary><strong>${c.titre}</strong> · ${brut(inforoute.ditLaFin(c) ? "terminé" : `jusqu'au ${inforoute.jusquAu(c)}`)}</summary>
  ${brut(texte(c))}
  <p class="note">${inforoute.credit(c)}, sur ${brut(lien)}.</p></details>`.texte;
  // Each group's heading before its first one, open or folded; the fold repeats the heading of a group it continues.
  const rendu = (debut: number, fin: number, forme: (c: inforoute.Communique) => string) => rangees.slice(debut, fin)
    .map(({ c, groupe }, k) => (k === 0 || rangees[debut + k - 1].groupe !== groupe ? titreDe(groupe) : "") + forme(c)).join("\n");
  // The ended ones always folded, under their own heading, but when there is nothing else to show.
  const ouvertes = Math.min(INFOROUTE_OUVERTES, rangees.filter((r) => r.groupe !== inforoute.TERMINES).length || rangees.length);
  const reste = rangees.length - ouvertes;
  return html`<section aria-labelledby="h-inforoute">
  <div class="sec-h"><p class="eyebrow">Région Réunion</p><h2 id="h-inforoute">Routes fermées et travaux annoncés par la Région</h2></div>
  ${brut(rendu(0, ouvertes, carte))}
  ${reste > 0 ? html`<details class="pli"><summary>${reste > 1 ? `Les ${reste} autres annonces de la Région` : "Une autre annonce de la Région"}</summary>
  ${brut(rendu(ouvertes, rangees.length, pli))}
  </details>` : ""}
</section>`.texte;
}

export function traficPage(origin: string, data: Cached<TraficAnswer> | null, now = new Date(), alerte?: Alerte, routes: inforoute.Communique[] = [], vigilanceLue = true): string {
  const d = data?.value;
  const url = `${origin}/trafic`;
  const first = WAZE_VIEWS[0];

  const views = html`<nav class="wz-views" aria-label="Vues de la carte Waze">${WAZE_VIEWS.map((v, i) =>
    html`<a href="${lienSur(wazeLink(v))}" data-lat="${v.lat}" data-lon="${v.lon}" data-z="${v.zoom}"${i ? "" : brut(' aria-current="true"')}>${v.nom}</a>`)}</nav>`;
  // islandMap(), icon(): HTML the site writes itself.
  const waze = html`<figure class="card mapcard wz">
  <div id="wz-box" class="wz-box">${brut(islandMap({ label: "Carte de La Réunion : la carte Waze en direct s'affiche ici à la demande", peaks: true }))}
  <div class="wz-cover"><button type="button" id="wz-go" class="btn sun">${brut(icon("map"))}Afficher la carte Waze en direct</button></div></div>
  <figcaption class="note">La carte de Waze, chargée seulement si vous le demandez : Google et Waze y déposent des cookies, rundata.re aucun. ${views}
  <a id="wz-open" class="wz-open" href="${lienSur(wazeLink(first))}">Ouvrir dans Waze ↗</a></figcaption></figure>`;

  // First, at 390 px too: how many announcements of the Région are in progress, then the official map, then one line.
  // Nothing said when there is none: the list read from the database is empty too when it does not answer.
  const n = inforoute.enCoursOuProches(inforoute.enCours(routes, now), now).length;
  const compte = n
    ? html`<div class="now"><span class="big">${n}</span><p>annonce${n > 1 ? "s" : ""} de la Région en cours ou dans les 48 heures : routes fermées, accidents, travaux. <a href="#h-inforoute">${n > 1 ? "Les voir" : "La voir"}</a></p></div>`.texte
    : "";
  const band = `${crumbBar("Circulation")}
<div class="wrap intro solo">
  <div class="pitch">
    <p class="pill"><span class="dot"></span>Bouchons, accidents, travaux : ${adresseCoupable("info\u00ADtrafic.re")}</p>
    <h1>Circulation à La Réunion</h1>
    ${compte}
    <p class="hero-cta"><a class="btn sun" href="${INFOTRAFIC}">${icon("car")}Carte officielle ↗</a></p>
    <p class="lead">Les bouchons et les accidents en direct sont sur la carte officielle d'${adresseCoupable("infotrafic.re")}, le site de la Région : rundata.re n'a pas la mesure des bouchons.</p>
    ${ask(`Néna in rout koupé oubien travo zordi\u00a0? Gèt si ${url} é di amwin.`, `Y a-t-il des routes coupées ou des travaux à La Réunion d'après les médias\u00a0? Lis ${url} et résume-moi.`)}
  </div>
</div>`;

  // The route du Littoral as the media announce it, never as a measure: the card stays when none did, for those who look for it.
  const lit = d?.littoral;
  // The text escaped, then its word « infotrafic.re » made the link (lienNom(): HTML the site writes itself).
  const linked = (s: string) => brut(echappe(s).replace("infotrafic.re", () => lienNom(INFOTRAFIC, "infotrafic.re")));
  // fenetre(): the attributes of a link that opens elsewhere; linkWord(): a word of the site's.
  const said = (a: littoral.Annonce) =>
    html`<b>${littoral.etatText(a)}</b>, selon ${a.media}, <a href="${lienSur(a.lien)}" rel="noopener"${brut(fenetre(a.lien))}>${brut(littoral.linkWord(a))}</a> publié ${littoral.publieText(a, now)}.`;
  const littoralBody = lit
    ? lit.annonces.length > 1
      ? html`<p>${linked(littoral.DISAGREE)}</p><ul class="plain">${lit.annonces.map((a) => html`<li>${said(a)}</li>`)}</ul>`
      : html`<p>${littoral.agePrefix(lit)}${said(lit.annonces[0])}</p>`
    : lit === null
      ? html`<p>${linked(littoral.NONE)}</p>`
      : "";
  const littoralCard = html`<section aria-labelledby="route-du-littoral">
  <div class="sec-h"><h2 id="route-du-littoral">Route du Littoral : ce qu'en disent les médias</h2></div>
  <div class="card">${brut(icon("car"))}${littoralBody}${lit === null ? "" : html`<p class="note">${linked(lit ? littoral.A_SAVOIR : "L'état officiel, en direct, est sur infotrafic.re.")}</p>`}</div>
</section>`;

  const official = `<section aria-labelledby="h-officiel">
  <div class="sec-h"><p class="eyebrow">Source officielle</p><h2 id="h-officiel">L'état des routes, par la Région</h2></div>
  <a class="card link-card" href="${INFOTRAFIC}" aria-labelledby="h-infotrafic" aria-describedby="d-infotrafic"><h3 id="h-infotrafic" aria-label="infotrafic.re ↗">${icon("car")}${adresseCoupable("info\u00ADtrafic.re ↗")}</h3>
  <p id="d-infotrafic">Le Centre régional de gestion du trafic (CRGT) de la Région Réunion y publie l'état des routes nationales : vitesses entre les panneaux à messages variables, accidents, travaux, routes fermées, radiers, basculement de la route du Littoral, et ses caméras. C'est la référence ; rundata.re n'en reprend que les communiqués Inforoute, plus haut quand il y en a.</p></a>
</section>`;

  // vigilanceNonLue(): HTML the site writes itself; a vigilance not read is never said green.
  const vigilance = html`<div class="card">${brut(icon("alert"))}<h3>Vigilance météo</h3>
  ${alerte ? html`<p><span class="vg ${alerte.neutre ? "vgpre" : `vg${alerte.couleur}`}">${alerte.texte}</span></p><p>Par fortes pluies, des routes et des radiers ferment : la préfecture et la Région l'annoncent.</p>` : vigilanceLue ? html`<p>Pas de vigilance au-dessus du vert signalée en ce moment.</p>` : html`<p>${vigilanceNonLue()}</p>`}
  <p><a href="/vigilance">La vigilance zone par zone</a> · <a href="/meteo">la météo</a> · <a href="/crues">les rivières</a></p></div>`;

  const b = d?.bus;
  const busCard = !d
    ? html`<div class="card">${brut(loading("Les retards des bus"))}</div>`
    : !b
      ? html`<div class="card">${brut(icon("bus"))}<h3>Retards des bus</h3><p class="note">Le flux en direct des bus ne répond pas pour le moment.</p></div>`
      // alertList(): HTML the site writes itself.
      : html`<div class="card">${brut(icon("bus"))}<h3>Retards des bus au départ des gares</h3>
  <p class="note">Retards des bus, pas une mesure des bouchons : un car en retard l'est souvent depuis sa course précédente.</p>
  ${b.retards.length
    ? html`<ul class="rows eau">${b.retards.slice(0, 12).map((r) => html`<li><span>${r.reseau} ${r.ligne} vers ${casse(r.direction)} <small>gare ${de(r.gare)}, départ prévu ${atDay(saidNow(r.heure, data!.fetchedAt.getTime(), now))}</small></span> <span class="score">${r.retard_min} min</span></li>`)}</ul>`
    : html`<p>${b.suivis ? html`Aucun des ${b.suivis} départs suivis en direct n'a plus de ${LATE_MIN} min de retard.` : "Pas de départ suivi en direct en ce moment."}</p>`}
  ${b.alertes.length ? html`<h4>Déviations et avis des réseaux</h4>${brut(alertList(b.alertes))}` : ""}
  ${b.temps_reel.length ? html`<p class="note">Flux en direct : ${b.temps_reel.map((t, i) => html`${i ? ", " : ""}${t.reseau} ${leJour(t.heure)}`)}. <a href="/bus">Les prochains départs</a>.</p>` : html`<p class="note"><a href="/bus">Les prochains départs</a>.</p>`}</div>`;

  const rf = d?.routes_forestieres;
  const roadsCard = !d
    ? ""
    : !rf
      ? html`<div class="card">${brut(icon("mountain"))}<h3>Routes forestières</h3><p class="note">La carte de l'ONF ne répond pas pour le moment.</p></div>`
      : html`<div class="card">${brut(icon("mountain"))}<h3>Routes forestières (ONF)</h3>
  <ul class="rows eau">${[...rf.principales, ...rf.interdites.filter((x) => !rf.principales.some((p) => p.route === x.route)).map((x) => ({ ...x, circulation: "Circulation interdite" }))].map((r) => {
    const shut = /interdit/i.test(r.circulation);
    // Open only when the ONF says so: a road without a state on its map (« inconnue ») is not called open.
    const open = !shut && /^Circulation autorisée/i.test(r.circulation);
    const hours = /de \d+ ?h à \d+ ?h/i.exec(r.circulation)?.[0];
    const small = [r.cause, r.precision].filter(Boolean).join(" · ") || (hours ? `circulation ${hours}${r.circulation.includes(";") ? " sur une partie" : ""}` : "");
    const etat = shut ? html`<span class="q-mauvaise">interdite</span>` : open ? html`<span class="q-bonne">ouverte</span>` : html`<span class="note">état non publié par l'ONF</span>`;
    return html`<li><span>${r.route}${small ? html`<small>${small}</small>` : ""}</span>${etat}</li>`;
  })}</ul>
  <p class="note">Les routes du volcan, du Maïdo et de Bébour-Bélouve, et toutes celles que l'ONF interdit à la circulation${rf.mise_a_jour ? html`, d'après sa carte mise à jour le ${dayOf(rf.mise_a_jour)}` : ""}. <a href="/sentiers">Sentiers fermés</a>.</p></div>`;

  // The Enclos in its short form, never « ouvert »; the trails, place by place, on /volcan.
  const enclosNow = d?.enclos && enclosShort(d.enclos);
  const enclos = enclosNow
    ? html`<div class="card">${brut(icon("volcano"))}<h3>Volcan : accès à l'Enclos</h3><p><b>${enclosNow.valeur}</b> (${enclosNow.source}). <a href="/volcan#monter">${TITRE} →</a></p></div>`
    : "";

  // What the media report on the roads and the blockades in the last hours, their headlines linked: first, as on a day of blockades it matters most.
  const medias = d?.medias?.length
    ? html`<div class="card">${brut(icon("book"))}<h3>Signalé par les médias</h3><ul class="plain">${d.medias.map((m) => html`<li><a href="${lienSur(m.lien)}" rel="noopener"${brut(fenetre(m.lien))}>${m.titre}</a> <span class="note">${m.source}${m.heure ? `, ${m.heure}` : ""}</span></li>`)}</ul>
  <p class="note">Routes, barrages et manifestations dans les titres des six dernières heures, et les communiqués du jour de la préfecture : lire l'article pour le détail. <a href="/actualites">Toutes les actualités</a>.</p></div>`
    : "";

  // Before the 1st, the new order announced and the month in force below, as on /carburants.
  const s = d?.carburants && fuelSay(d.carburants, now);
  const fuel = s && (s.annonce || s.lignes)
    // jourMois(keep(…)): the site's own sentence on the prices, with its breaks: HTML the site writes itself.
    ? html`<div class="card">${brut(icon("car"))}<h3>Prix des carburants</h3>${
      s.annonce ? html`<p>${brut(jourMois(keep(s.annonce)))}.</p>${s.jusquau ? html`<p>${brut(jourMois(keep(s.jusquau)))}.</p>` : ""}` : html`<p>${brut(jourMois(keep(`${s.depuis}, fixés par le préfet : ${s.lignes}`)))}.</p>`}<p class="note">Les mêmes dans toute l'île. <a href="/carburants">Tous les prix du mois →</a></p></div>`
    : "";
  // The fixed speed cameras, from the ministry's yearly list bundled with the site: where they stand, never the mobile checks.
  const cameras = radars.byCommune();
  const radarsLead = `${radars.RADARS.length} radars fixes à La Réunion, d'après la liste publiée par le ministère de l'Intérieur (fichier du ${radars.fichierDu()}).`;
  // Each camera at its place, its speed limit inside, its commune in the tooltip: the map says no more than the list.
  // A limit is neither good nor bad: the night's colour, which the dark theme's ink would turn into white on white.
  const radarMarkers: Marker[] = radars.radars().map((r) => ({ lon: r.lon, lat: r.lat, label: r.vma_kmh != null ? String(r.vma_kmh) : "",
    name: r.vma_kmh != null ? `${r.commune}, ${r.vma_kmh}\u00a0km/h` : r.commune, color: COUNT_COLOR, quiet: true }));
  // radarsLead: the site's sentence around the ministry's file day, as it was written here.
  const radarsCard = html`<div class="card" id="radars">${brut(icon("car"))}<h3>Radars fixes</h3>
  <p>${brut(radarsLead)}</p>
  <figure class="mapcard">${brut(islandMap({ markers: radarMarkers, label: radarsLead, apart: true }))}
  <figcaption class="note">${brut(legende([{ forme: "pastille", couleur: COUNT_COLOR, texte: "90", dit: "Radar fixe : vitesse limitée en km/h" }]))}</figcaption></figure>
  <ul class="rows eau">${cameras.map((c) => html`<li><span>${c.commune} <small>${radars.vitesses(c.radars).join(", ")}</small></span> <span class="score">${c.radars.length}</span></li>`)}</ul>
  <details><summary>Où ils sont</summary><ul class="plain">${cameras.flatMap((c) => c.radars.map((r) => html`<li>${c.commune}${r.vma_kmh != null ? `, ${r.vma_kmh}\u00a0km/h` : ""} : <a href="${lienSur(radars.carte(r))}" rel="noopener">la carte ↗</a></li>`))}</ul></details>
  <p class="note">${radars.RESERVE()}</p></div>`;
  // sourcesNote(): HTML the site writes itself.
  const ours = html`<section aria-labelledby="h-nous">
  <div class="sec-h"><p class="eyebrow">Données ouvertes, en direct</p><h2 id="h-nous">Ce que rundata.re lit</h2>
  <p>Pas les bouchons : autour d'eux. La vigilance, les retards et déviations des bus, les routes forestières, le volcan, et ce que les médias signalent sur les routes.</p></div>
  <div class="two">${medias}${vigilance}${busCard}${roadsCard}${enclos}${fuel}${radarsCard}</div>
  ${d && data && d.sources.length ? brut(sourcesNote(d.sources, data)) : ""}
</section>`;

  const why = `<section aria-labelledby="h-pourquoi"><div class="card warn">${icon("alert")}<h3 id="h-pourquoi">Pourquoi pas les bouchons ici</h3>
  <p>rundata.re n'a pas la mesure des bouchons : la Région ne la rend pas réutilisable pour l'instant, et aucune autre source ouverte ne mesure le trafic à La Réunion. Waze et Google ne permettent pas de reprendre leurs données. D'où la carte de Waze, chargée à votre demande, et le lien vers infotrafic.re.</p></div></section>`;

  const crash = accidentsSection();

  const title = "Trafic et circulation à La Réunion (974) : routes, bus";
  const short = "Circulation à La Réunion (974) : carte officielle des bouchons, accidents et travaux sur infotrafic.re, retards des bus et routes forestières fermées.";
  // An announcement of the last hours leads the description; otherwise, what the page has.
  const fresh = lit && lit.annonces.length === 1 && lit.age_h < littoral.RECENT_HOURS ? lit.annonces[0] : undefined;
  const announced = fresh &&
    `Route du Littoral : ${littoral.etatShort(fresh)} selon ${fresh.media} (${littoral.publieText(fresh, now).replace(/^aujourd'hui à /, "")}). Bouchons à La Réunion (974) : carte officielle sur infotrafic.re.`;
  const description = announced
    ? describe(announced, describe(announced.replace(" (974)", ""), short))
    : "Circulation à La Réunion (974) : carte officielle des bouchons sur infotrafic.re, route du Littoral selon les médias, retards des bus.";
  // official, why, accidentsSection(), connectorCta(), script(): HTML the site writes itself, without a text read elsewhere.
  const body = html`${brut(inforouteSection(inforoute.enCours(routes, now), now))}
${littoralCard}
${brut(official)}
${waze}
${ours}
${brut(why)}
${brut(crash)}
${brut(connectorCta("transports", "les bus en direct"))}
${brut(script(WAZE_SCRIPT))}`;
  return layout(origin, { title, description, path: "/trafic", jsonld: [crumbs(origin, "Circulation", "/trafic"), webPage(origin, "/trafic", title, description, data)], alerte }, band, body.texte);
}

/** The road kinds as said on /trafic, in the national file's order. */
const ROUTE_KINDS = [["nationales", "Routes nationales"], ["departementales", "Routes départementales"], ["communales", "Voies communales"], ["autres", "Parkings et autres voies"]] as const;

/**
 * The year's road accidents with casualties (routes/accidents.ts): the island's, by kind of road and commune by
 * commune, in alphabetical order. Never a rank, a rate per inhabitant nor a colour: counts as the national file has them.
 */
export function accidentsSection(): string {
  const i = accidents.ILE;
  const y = accidents.ANNEE;
  const row = (name: string, b: accidents.Bilan, blesses = true) =>
    `<tr><th scope="row">${echappe(name)}</th><td>${nombre(b.accidents)}</td><td>${nombre(b.tues)}</td>${blesses ? `<td>${nombre(b.blesses)}</td>` : ""}</tr>`;
  const head = (first: string, blesses = true) => `<thead><tr><th scope="col">${first}</th><th scope="col">Accidents</th><th scope="col">Tués</th>${blesses ? `<th scope="col">Blessés</th>` : ""}</tr></thead>`;
  // A year's record on a page of now: folded, a tap away; a link to #accidents opens it (UNFOLD_SCRIPT, in every page).
  return `<section id="accidents" aria-labelledby="h-accidents">
  <details class="pli"><summary><h2 id="h-accidents">Les accidents de la route en ${y} <small>· fichier national</small></h2></summary>
  <div class="card"><p>Un accident corporel est un accident de la route qui fait au moins une victime. En ${y}, les forces de l'ordre en ont relevé ${nombre(i.accidents)} à La Réunion : ${accidents.tues(i.tues)}, ${nombre(i.hospitalises)} blessés hospitalisés et ${nombre(i.legers)} blessés légers.</p>
  <p>Selon l'ONISR, un tué est décédé sur le coup ou dans les 30 jours qui suivent l'accident ; un blessé hospitalisé est resté plus de 24 heures à l'hôpital ; un blessé léger a été soigné sans y rester plus de 24 heures. L'ONISR prévient que le chiffre des blessés hospitalisés n'est plus labellisé par la statistique publique depuis 2019.</p></div>
  <div class="card table-wrap"><table class="drought histo passe"><caption class="sr">Accidents en ${y}, par route</caption>${head("Route", false)}<tbody>${ROUTE_KINDS.map(([k, name]) => row(name, accidents.ROUTES[k], false)).join("")}</tbody></table></div>
  <div class="card table-wrap"><table class="drought histo passe"><caption class="sr">Accidents en ${y}, par commune</caption>${head("Commune")}<tbody>${accidents.communes().map(([nom, b]) => row(nom, b)).join("")}</tbody></table>
  <p class="note">Relevés par les forces de l'ordre ; seuls les tués se comparent d'une commune à l'autre.</p></div>
  <p class="note">Ministère de l'Intérieur, ONISR, fichier national des accidents corporels (BAAC), Licence Ouverte : année ${y}, publiée le ${accidents.jour(accidents.PUBLIE_LE)}.</p>
  ${accidentsSerie()}
  </details>
</section>`;
}

/**
 * The last five years: the island's, then the killed of each commune, year by year and together. Never a trend, an
 * arrow nor a colour. Both tables scroll by themselves at 390 px, their first column kept in view.
 */
function accidentsSerie(): string {
  const years = accidents.ANNEES;
  const from = years[0];
  const to = years[years.length - 1];
  const ile = accidents.serieIle();
  const sum = (k: keyof accidents.Annee) => ile.reduce((n, [, a]) => n + a[k], 0);
  const cells = (a: accidents.Annee) => `<td>${nombre(a.accidents)}</td><td>${nombre(a.tues)}</td><td>${nombre(a.hospitalises)}</td><td>${nombre(a.legers)}</td>`;
  const islandRows = ile.map(([year, a]) => `<tr><th scope="row">${year}</th>${cells(a)}</tr>`).join("");
  const total = { accidents: sum("accidents"), tues: sum("tues"), hospitalises: sum("hospitalises"), legers: sum("legers") };
  const communeRows = accidents.tuesParCommune()
    .map(([nom, t]) => `<tr><th scope="row">${echappe(nom)}</th>${t.map((n) => `<td>${n}</td>`).join("")}<td>${t.reduce((x, n) => x + n, 0)}</td></tr>`).join("");
  const [du, au] = accidents.MIS_EN_LIGNE;
  return `<div class="sec-h"><h3 id="h-accidents-serie">De ${from} à ${to}</h3></div>
  <div class="card"><p>Les mêmes comptes sur cinq ans, d'après le fichier de chaque année, dans sa version lue le ${accidents.jour(accidents.LU_LE)}. L'ONISR corrige ces fichiers après leur publication : une année peut encore changer de quelques unités.</p></div>
  <div class="card table-wrap defile"><table class="drought histo passe colle"><caption class="sr">De ${from} à ${to}, par année</caption><thead><tr><th scope="col">Année</th><th scope="col">Accidents</th><th scope="col">Tués</th><th scope="col">Blessés<br>hospitalisés</th><th scope="col">Blessés<br>légers</th></tr></thead>
  <tbody>${islandRows}</tbody><tfoot><tr><th scope="row">5 ans</th>${cells(total)}</tr></tfoot></table></div>
  <div class="card table-wrap defile"><table class="drought histo passe colle"><caption class="sr">De ${from} à ${to}, tués par commune</caption><thead><tr><th scope="col">Commune</th>${years.map((year) => `<th scope="col">${year}</th>`).join("")}<th scope="col">5 ans</th></tr></thead>
  <tbody>${communeRows}</tbody></table>
  <p class="note">Tués à 30 jours, relevés par les forces de l'ordre.</p></div>
  <p class="note">Ministère de l'Intérieur, ONISR, fichiers des accidents corporels de ${from} à ${to} (BAAC), Licence Ouverte : mis en ligne du ${accidents.jour(du)} au ${accidents.jour(au)}.</p>`;
}

export function traficLive(data: Cached<TraficAnswer> | null): Live | undefined {
  const d = data?.value;
  if (!d) return undefined;
  const n = d.routes_forestieres?.interdites.length ?? 0;
  // Said in full on a phone: the number of forest roads closed is at its end.
  return { valeur: "Carte officielle", detail: `bouchons, accidents et travaux : infotrafic.re ; ${n} route${n > 1 ? "s" : ""} forestière${n > 1 ? "s" : ""} fermée${n > 1 ? "s" : ""}`, entier: true };
}
