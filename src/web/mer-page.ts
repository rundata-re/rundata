/**
 * /mer, the sea around the island: the water's temperature at each beach, the swell measured and forecast, the tides,
 * the bathing water, the risk of coral bleaching and the whales' season. The page of each commune or famous place is in
 * lieu-page.ts, the layout shared by every page in pages.ts, the vigilance in vigilance-page.ts.
 */
import { courbesSection, satelliteSection } from "./mer-courbes.js";
import { leQuand } from "../tools/mer-courbes.js";
import { porte } from "./aller.js";
import { resolvePlace } from "../places/resolve.js";
import type { Cached } from "../cache.js";
import { localTime } from "../geo.js";
import { a, enGrand, fourchette, fr } from "../tools/format.js";
import * as candhis from "../providers/candhis.js";
import type { Alerte, SeaData } from "./data.js";
import { GAUGES } from "../providers/maregraphes.js";
import * as coraux from "../providers/coraux.js";
import * as cetaces from "../tools/cetaces.js";
import { CITATION as TIDE_CITATION, LABEL as TIDE_LABEL } from "../maree/calcul.js";
import { NEAR_KM, shomPort, tidesAt } from "../tools/maree.js";
import { WEBCAMS_PLAGES } from "../tools/mer.js";
import { script } from "./scripts-declares.js";
import { brut, echappe, href as lienSur, html, type Html } from "./html.js";
import { islandMap, type Marker } from "./map.js";
import { legende } from "./carte-legende.js";
import { slugify } from "./places.js";

// Webcams of the whole island, by La Réunion 974 en images: their home page, a link only. Never their volcano page,
// whose alert levels do not follow the ORSEC plan.
const WEBCAMS_ILE = "https://lareunion.site/";
import { bathingBlock, ruleTop } from "./baignade.js";
import { coupable } from "./domains.js";
import { adressesCoupables, anchorId, chip, connector, credits, dayMonth, deg, DESCRIPTION_MAX, icon, ISLAND, jourDe, layout, leAt, leJour, lesJours, seaName, SITE, thin } from "./pages.js";

/** An outside link, opened in a new tab: the IRT's webcams and La Réunion 974 en images. */
const dehors = (lien: string, texte: string) => html`<a href="${lienSur(lien)}" target="_blank" rel="noopener">${texte}<span aria-hidden="true">\u00a0↗</span></a>`;

/** The button that loads a player, and what it says of cookies: Viewsurf's player sets its own, the site none. */
export const WEBCAM_BOUTON = "Voir la webcam (Viewsurf)";
export const WEBCAM_COOKIES = "Viewsurf y dépose des cookies, rundata.re aucun.";

// The player is Viewsurf's page: loaded on a click only, as it brings its cookies and the site promises none (like
// Waze's map on /trafic); its 16:9 box opens then, never before. Choosing a beach moves the IRT link under it, and the
// player once loaded.
const WEBCAM_SCRIPT = `(()=>{const box=document.getElementById("vs-box"),go=document.getElementById("vs-go"),row=document.getElementById("vs-row"),open=document.getElementById("vs-open"),nom=document.getElementById("vs-nom");if(!box||!go||!row||!open||!nom)return;
let cur=document.querySelector(".vs-plages button[aria-pressed=true]");const frame=()=>box.querySelector("iframe");
go.addEventListener("click",()=>{const f=document.createElement("iframe");f.title="Webcam IRT : "+cur.dataset.plage;f.src=cur.dataset.lecteur;f.allowFullscreen=true;f.referrerPolicy="strict-origin-when-cross-origin";f.setAttribute("sandbox","allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");box.replaceChildren(f);box.hidden=false;row.hidden=true});
document.querySelectorAll(".vs-plages button").forEach((b)=>b.addEventListener("click",()=>{cur.setAttribute("aria-pressed","false");b.setAttribute("aria-pressed","true");cur=b;open.href=b.dataset.lien;nom.textContent=b.dataset.plage;if(frame()){frame().src=b.dataset.lecteur;frame().title="Webcam IRT : "+b.dataset.plage}}));})();`;

/**
 * The beaches' webcams at the top of /mer, under the title (the user, 22/12/2026: what a surfer uses most), short
 * enough for the first buoy to stay on the first screen at 390 and 1280 px: the four beaches as toggle buttons, short
 * name and commune, Boucan Canot chosen; one line with the button that loads Viewsurf's player (never on its own: its
 * cookies) and what it says of cookies, the player's 16:9 box opening on the click only; the IRT's sentence and credit
 * with the chosen camera's page; the IRT's whole list and La Réunion 974 en images on one line. Never a picture copied.
 */
export function webcamsSection(): string {
  const w = WEBCAMS_PLAGES;
  const [first] = w.webcams;
  return html`<section class="card webcams" aria-labelledby="h-webcams"><h2 id="h-webcams">${w.titre}</h2>
  <div class="vs-plages" role="group" aria-label="Choisir la plage">${w.webcams.map((c, i) => html`<button type="button" aria-pressed="${i ? "false" : "true"}" data-plage="${c.plage}" data-lien="${lienSur(c.lien)}" data-lecteur="${lienSur(c.lecteur)}">${c.plage} <small>${c.commune}</small></button>`)}</div>
  <p id="vs-row" class="vs-row"><button type="button" id="vs-go" class="btn sun">${WEBCAM_BOUTON}</button> <small>${WEBCAM_COOKIES} <a href="/confidentialite#webcams">En savoir plus</a></small></p>
  <div id="vs-box" class="vs-box" hidden></div>
  <p class="note">${w.texte} ${w.credit}\u00a0: <a id="vs-open" href="${lienSur(first.lien)}" target="_blank" rel="noopener"><span id="vs-nom">${first.plage}</span> sur le site de l'IRT<span aria-hidden="true">\u00a0↗</span></a></p>
  <p class="note">Autres webcams\u00a0: ${dehors(w.toutes.lien, "IRT")} · ${dehors(WEBCAMS_ILE, "La Réunion 974 en images")}</p></section>
${brut(script(WEBCAM_SCRIPT))}`.texte;
}

const CROWDED = new Set(["Plage de la Saline les Bains", "Plage de Saint-Paul"]);

/**
 * The risk of coral bleaching at the three points of NOAA's grid, in the validated words: the level in words with a scale
 * of 0 to 7 in night blue (the level's cell full), never NOAA's yellow, orange and red, and what the level is (the
 * highest of the last 7 days, or of the days the source has). A point without a level had none on any of those days, so it
 * says so of « ces jours », never of one day.
 */
export function reefSection(c: Cached<coraux.Coraux> | null): string {
  const head = html`<div class="sec-h"><p class="eyebrow">Indice satellite, selon NOAA</p><h2 id="h-coraux">${coraux.TITRE}</h2>`;
  if (!c) return html`<section aria-labelledby="h-coraux">${head}<p>La grille de NOAA Coral Reef Watch n'a pas pu être lue pour le moment.</p></div></section>`.texte;
  const points = c.value.points.map((p) => html`<li><span class="lieu">${p.nom.charAt(0).toUpperCase() + p.nom.slice(1)}</span> ${
    p.niveau != null
      ? html`<b>${coraux.NIVEAUX[p.niveau]}</b> <span>selon NOAA</span> <span class="echelle" role="img" aria-label="niveau ${p.niveau} sur une échelle de 0 à 7">${coraux.NIVEAUX.map((_, i) => i).map((i) => (i === p.niveau ? html`<i class="on"></i>` : html`<i></i>`))}</span>`
      : html`<b>—</b> <span>pas de niveau sur ces jours</span>`}${
    p.dhw != null ? html`<span>Chaleur accumulée sur 12 semaines\u00a0: ${coraux.chaleur(p.dhw)}</span>` : ""}${
    p.sst != null ? html`<span>Mer à ${thin(deg(p.sst))}, par satellite</span>` : ""}</li>`);
  return html`<section aria-labelledby="h-coraux">${head}
  <p>${coraux.nature(c.value.jour)} ${coraux.PAS_OBSERVATION}</p></div>
  <div class="card"><ul class="reefs">${points}</ul>
  <p class="note">Niveau\u00a0: ${coraux.niveauSur(c.value.jours)}.</p>
  <p class="note">${coraux.AIDE_CHALEUR}</p>
  <p class="note">${coraux.CASE}${c.stale ? ` ${c.illisible ? coraux.GARDEE_ILLISIBLE : "Dernière valeur gardée\u00a0: le serveur de NOAA ne répond pas pour le moment."}` : ""}</p>
  <p class="sources">Source\u00a0: ${coraux.CREDIT}.</p></div>
</section>`.texte;
}

/**
 * The rules of approach of whales and dolphins, from the decrees in the code (tools/cetaces.ts), in the validated words:
 * the day's state (the humpback whales' period of rules or not), then the twelve rules with their articles. Computed
 * at each view, nothing read.
 */
export function whaleSection(now: Date): string {
  const rows = cetaces.REGLES.map((r) => html`<tr><td data-label="Règle">${r.regle}</td><td data-label="Texte">${r.article.charAt(0).toUpperCase() + r.article.slice(1)}</td></tr>`);
  const links = cetaces.LIENS.map((l, i) => html`${i ? "\u00a0; " : ""}<a href="${lienSur(l.pdf)}">${l.texte}</a> (<a href="${lienSur(l.page)}">sa page<span class="sr"> (${l.texte})</span></a>)`);
  return html`<section aria-labelledby="h-cetaces">
  <div class="sec-h"><p class="eyebrow">${cetaces.T.surtitre}</p><h2 id="h-cetaces">${cetaces.T.titre}</h2>
  <p>${cetaces.etatDuJour(now)} ${cetaces.T.presence}</p></div>
  <div class="card"><table class="drought niveaux"><caption class="sr">${cetaces.T.titre}</caption><thead><tr><th scope="col">Règle</th><th scope="col">Texte</th></tr></thead><tbody>${rows}</tbody></table>
  <p class="note">${cetaces.T.foi} ${links}.</p>
  <p class="sources">Source\u00a0: ${cetaces.T.source}.</p></div>
</section>`.texte;
}

/**
 * What the beaches' figures are, under the map: the satellite's pass, an instant, said as the tool temperature_mer says
 * it (« un instant, pas la moyenne de la journée »), or the day's mean; both when the beaches have some of each. The
 * caption said « moyenne de chaque jour » over passes (20/11/2026).
 */
export function seaMeasure(seen: { jour?: string; heure?: string }[]): string {
  const passes = [...new Set(seen.filter((b) => b.heure).map((b) => b.heure!))].sort();
  const means = seen.filter((b) => !b.heure);
  // Grouped by day: « le 27/11 à 13:11 et 14:52, et le 28/11 à 02:04 », never the same day said twice.
  const days = new Map<string, string[]>();
  for (const h of passes) {
    const [day, time] = localTime(new Date(h)).split(" ");
    days.set(day, [...(days.get(day) ?? []), time]);
  }
  const groups = [...days].map(([day, times]) => `le ${day} à ${times.join(" et ")}`);
  const said = groups.length > 1 ? `${groups.slice(0, -1).join(", ")}${groups.some((g) => g.includes(" et ")) ? ", et " : " et "}${groups.at(-1)}` : groups[0];
  const parts = [
    ...(passes.length ? [`passage du satellite ${said}, un instant et pas la moyenne de la journée${means.length ? ` (${seen.length - means.length} plage${seen.length - means.length > 1 ? "s" : ""})` : ""}`] : []),
    ...(means.length ? [`${new Set(means.map((b) => b.jour)).size > 1 ? `moyenne de chaque jour, ${lesJours(means.map((b) => b.jour!))}` : `moyenne du ${dayMonth(means[0].jour!)}`}${passes.length ? ` (${means.length} plage${means.length > 1 ? "s" : ""})` : ""}`] : []),
  ];
  return `Mesure par satellite (NOAA CoastWatch et NASA), ${parts.join("\u00a0; ")}.`;
}

export function seaPage(origin: string, data: Cached<SeaData> | null, now = new Date(), alerte?: Alerte, reef?: Cached<coraux.Coraux> | null): string {
  const g = porte(alerte);
  const d = data?.value;
  const seen = d?.plages.filter((b) => b.valeur != null) ?? [];
  const day = seen.map((b) => b.jour!).sort().pop();
  const warm = seen.length ? seen.reduce((a, b) => (b.valeur! > a.valeur! ? b : a)) : undefined;
  const cool = seen.length ? seen.reduce((a, b) => (b.valeur! < a.valeur! ? b : a)) : undefined;
  // Not every beach of the west coast: their markers would sit on one another.
  const markers: Marker[] = seen.filter((b) => !CROWDED.has(b.nom)).map((b) => ({ lon: b.lon, lat: b.lat, label: `${Math.round(b.valeur!)}°`, say: `eau à ${Math.round(b.valeur!)} °C`, name: seaName(b.nom), color: chip(b.valeur!), round: true, href: `#${anchorId("p", b.nom)}` }));

  // The buoys first, while recent at the view: measured on the half hour, where the satellite's pass is of the night or
  // the day before (the user, 28/11/2026: the first two screens said only the satellite). Each line starts with its time.
  // The newest first, as the pill says « dernière mesure »: a line at 11:20 under a pill at 11:50 read as a mistake (28/11/2026).
  const buoys = (d?.bouees ?? []).filter((b) => now.getTime() - b.t <= candhis.MESURE_MAX_HOURS * 3600_000).sort((a, b) => b.t - a.t);
  const latest = buoys[0];
  const buoysTop = html`${buoys.map((b) => {
    const [jour, h] = b.mesuree_a.split(" ");
    const what = [b.hauteur_significative && html`houle de <b>${thin(b.hauteur_significative)}</b>${b.venant ? ` ${b.venant}` : ""}`, b.vague_max && html`vagues jusqu'à ${thin(b.vague_max)}`, b.periode && html`période ${thin(b.periode)}`, b.temperature_eau && html`mer à <b>${thin(b.temperature_eau)}</b>`].filter((x): x is Html => !!x);
    return html`<div class="now"><p><b>Mesurée le ${jour} à ${h}</b> à la bouée de ${b.bouee}\u00a0: ${what.length ? what.map((w, i) => html`${i ? ", " : ""}${w}`) : "pas de hauteur mesurée"}.</p></div>`;
  })}${
    // A buoy silent for more than 6 hours says so, from its curves: it never goes away without a word.
    (d?.courbes?.bouees ?? []).filter((c) => !buoys.some((b) => b.bouee === c.nom)).map((c) => {
      const last = Math.max(...Object.values(c.chiffres).map((x) => (typeof x?.le === "number" ? x.le : 0)));
      return last ? html`<div class="now"><p>Bouée de ${c.nom}\u00a0: <b>dernière mesure ${leQuand(last)}</b>, plus rien depuis.</p></div>` : "";
    })}`.texte;
  const satelliteTop = warm && cool
    ? html`<div class="now"><p>L'eau au large des plages, vue par satellite\u00a0: <b>${thin(`${fourchette(fr(Math.round(cool.valeur! * 10) / 10), fr(Math.round(warm.valeur! * 10) / 10))} °C`)}</b>, plus chaude à ${seaName(warm.nom)}, plus fraîche à ${seaName(cool.nom)}. ${seaMeasure(seen)}</p></div>`
    : "";
  const status = buoysTop
    // buoysTop: built above with the template; enGrand(): HTML the site writes itself, around the figure escaped.
    ? html`${brut(buoysTop)}<div class="now"><p>Source\u00a0: ${candhis.SOURCE.attribution} (${candhis.SOURCE.licence}), relevée toutes les 30 minutes.</p></div>`
    : warm && cool
    ? html`<div class="now"><span class="big span">${brut(enGrand(echappe(thin(`${fourchette(fr(Math.round(cool.valeur! * 10) / 10), fr(Math.round(warm.valeur! * 10) / 10))} °C`))))}</span><p>Température de surface de la mer autour de l'île, mesurée par satellite <b>${lesJours(seen.map((b) => b.jour!))}</b>. Plus chaude à <b>${seaName(warm.nom)}</b>, plus fraîche à <b>${seaName(cool.nom)}</b>.</p></div>`
    : html`<p class="lead">Les mesures satellite se chargent : rechargez la page dans quelques secondes.</p>`;

  const list = d
    // « Y aller » to a beach, not to the centre of a town listed for its coast (Saint-Denis, Le Port…). g.aller(),
    // credits(): HTML the site writes itself.
    ? html`<ul class="seas">${d.plages.map((b) => html`<li class="tgt" id="${anchorId("p", b.nom)}"><span>${seaName(b.nom)}</span>${
        b.valeur != null
          ? html`<b>${thin(deg(b.valeur))}</b> <span>le ${dayMonth(b.jour!)}${b.heure ? ` à ${localTime(new Date(b.heure)).split(" ")[1]}` : ""}, à ${fr(b.distance_km!)} km</span>`
          : html`<b>—</b> <span>pas de mesure (nuages)</span>`}<a href="/meteo/${slugify(b.commune)}">Météo ${b.commune} →</a>${
        resolvePlace(b.nom)?.lieu.type === "commune" ? "" : brut(g.aller({ nom: seaName(b.nom), lat: b.lat, lon: b.lon }, "baignade"))}</li>`)}</ul><p class="note">Mis à jour ${leAt(data!.fetchedAt)}.</p><p class="sources">Sources : ${brut(credits(d.sources))}.</p>`
    : html`<p class="card">Les mesures satellite se chargent : rechargez la page dans quelques secondes.</p>`;

  const waves = d?.plages.filter((b) => b.houle) ?? [];
  const top = waves.length ? waves.reduce((a, b) => (b.houle!.hauteur_m > a.houle!.hauteur_m ? b : a)) : undefined;
  const swell = waves.length
    ? html`<section aria-labelledby="h-houle">
  <div class="sec-h"><p class="eyebrow">Prévision, pas une mesure</p><h2 id="h-houle">La houle prévue près de chaque plage</h2>
  <p>Hauteur, direction et période des vagues au large, pour les 3 heures en cours, puis la plus haute des 4 jours, d'après deux modèles de vagues : celui de Météo-France (MFWAM, maille d'environ 9 km), qui distingue la houle principale du reste de la mer, à l'ouest et au sud\u00a0; celui du Centre européen (ECMWF, maille de 9 km) au nord et à l'est, où le premier n'a pas de point près de la côte. Dans le lagon et derrière le récif, les vagues sont bien plus petites. Pour la sécurité : <a href="/vigilance">la vigilance vagues-submersion</a>, les drapeaux et les maîtres-nageurs.</p></div>
  <div class="card"><ul class="seas">${waves.map((b) => html`<li><span>${seaName(b.nom)}</span> <b>${thin(`${fr(b.houle!.hauteur_m)} m`)}</b> <span>${b.houle!.maintenant.replace(/^\S+ m /, "")}, vers ${b.houle!.heure}</span> <span>jusqu'à ${thin(b.houle!.max)} ${b.houle!.max_jour}</span>${
      b.houle!.modele ? html` <span>modèle ${b.houle!.modele}</span>` : ""}</li>`)}</ul></div>
</section>`
    : "";

  // The next tides: computed at the view, from the constants of the package, whatever the copy's age.
  const computed = GAUGES.map((g) => tidesAt(g, now, d?.maree ?? [], data?.fetchedAt)).filter((x) => !!x);
  const coming = computed.length
    ? html`<h3>Les prochaines marées : un calcul, pas la prédiction du SHOM</h3>
  <ul class="seas">${computed.map((x) => html`<li><span>${x.nom}</span> ${
      x.next.liste.map((e, i) => (i === 0 ? html`<b>${e.type} ${e.heure}</b> <span>${thin(`${fr(e.hauteur_m)} m`)}${"note" in e ? ", marée faible : heure plus incertaine" : ""}</span>` : html` <span>${e.type} ${e.heure} (${thin(`${fr(e.hauteur_m)} m`)}${"note" in e ? ", marée faible : heure plus incertaine" : ""})</span>`))}</li>`)}</ul>
  <p class="note">${TIDE_LABEL.replace(/^c/, "C")} : analyse harmonique de plusieurs années de mesures de ces deux marégraphes ; heures à environ ${computed.map((x) => `${x.minutes} min près ${a(x.gauge.commune)}`).join(", ")}, hauteurs à environ 5 cm près ; pas de coefficient. La marée est faible à La Réunion (20 à 80 cm) : utile pour le lagon, la pêche à pied ou la mise à l'eau, pas pour la navigation. ${brut(adressesCoupables(TIDE_CITATION))}</p>
  <p class="note">Ces heures valent près des deux marégraphes, à ${NEAR_KM} km au plus. Plus loin sur la côte, la marée arrive à une autre heure : horaires officiels du SHOM pour ${["Saint-Leu", "Saint-Pierre"].map((c, i) => html`${i ? " et " : ""}<a href="${lienSur(shomPort(c)!)}">${c}</a>`)}.</p>`
    : "";
  const tide = d?.maree?.length || coming
    ? html`<section aria-labelledby="h-maree">
  <div class="sec-h"><p class="eyebrow">Mesurée chaque minute, puis calculée</p><h2 id="h-maree">La marée en ce moment</h2>
  <p>Hauteur d'eau au-dessus du zéro des cartes marines, aux deux marégraphes du SHOM. Les dernières pleine et basse mer sont mesurées ; les prochaines, plus bas, sont calculées par rundata.</p></div>
  <ul class="seas">${(d?.maree ?? []).map((g) => html`<li><span>${g.maregraphe}</span> ${
      "hauteur_m" in g && g.hauteur_m != null
        ? html`<b>${thin(`${fr(g.hauteur_m)} m`)}</b> <span>${g.tendance === "étale" ? "mer étale" : `marée ${g.tendance!}`}, mesurée ${leJour(g.heure_mesure!)}</span>${
          g.derniers_extremes!.slice().reverse().map((e) => html` <span>${e.type} vers ${e.heure} (${fr(e.hauteur_m)} m)</span>`)}${
          "avertissement" in g && g.avertissement ? html` <span>pas de mesure depuis ${g.age_texte!.replace(/^il y a /, "")}</span>` : ""}`
        : html`<b>—</b> <span>marégraphe muet pour le moment</span>`}</li>`)}</ul>
  ${coming}
</section>`
    : "";

  // The tide at the top, after the buoys (the user, 28/11/2026, had not seen it so low on the page): what it does now at
  // each gauge, its time first, then the next high and low water, computed, and a link to the block.
  const tideTop = GAUGES.map((gauge) => {
    const g = (d?.maree ?? []).find((r) => r.maregraphe === computed.find((x) => x!.gauge === gauge)?.nom);
    const x = computed.find((c) => c!.gauge === gauge);
    const lu = g && "hauteur_m" in g && g.hauteur_m != null && !("avertissement" in g && g.avertissement)
      ? html`<b>Marée mesurée le ${g.heure_mesure!.replace(" ", " à ")}</b> au marégraphe ${g.maregraphe}\u00a0: ${g.tendance === "étale" ? "mer étale" : `marée ${g.tendance!}`}, ${thin(`${fr(g.hauteur_m)} m`)}.`
      : "";
    const pm = x?.next.liste.find((e) => e.type === "pleine mer");
    const bm = x?.next.liste.find((e) => e.type === "basse mer");
    const prochaines = x && (pm || bm)
      ? html`${lu ? "" : html`Au marégraphe ${x.nom}, `}${lu ? "Prochaines" : "prochaines"} marées, un calcul, pas la prédiction du SHOM\u00a0: ${x.next.liste.filter((e) => e === pm || e === bm).map((e) => `${e.type} ${e.heure}`).join(", ")}.`
      : "";
    return lu || prochaines ? html`<div class="now"><p>${[lu, prochaines].filter(Boolean).map((v, i) => html`${i ? " " : ""}${v}`)}</p></div>`.texte : "";
  }).join("");
  const title = "Mer : houle, température de l'eau, marée · La Réunion (974)";
  // The swell forecast from the copy's day: its day counts more than its height, which goes first when the description
  // does not fit; undated, as before, only when even that does not fit.
  const seaSays = (du: string, max = true) => `La mer à La Réunion (974) plage par plage : l'eau ${deg(cool!.valeur!) === deg(warm!.valeur!) ? `à ${deg(warm!.valeur!)}` : `de ${deg(cool!.valeur!)} à ${deg(warm!.valeur!)}`}, mesurée par satellite ${lesJours(seen.map((b) => b.jour!))}${top ? `, et la houle prévue${du}${max ? `, jusqu'à ${top.houle!.max}` : ""}` : ""}.`;
  const description = warm && cool
    ? [seaSays(` à partir du ${jourDe(data!.fetchedAt)}`), seaSays(` à partir du ${jourDe(data!.fetchedAt)}`, false), seaSays("")].find((x) => x.length <= DESCRIPTION_MAX) ?? seaSays("")
    : "La mer à La Réunion (974), plage par plage : la température mesurée par satellite, la houle prévue. Saint-Gilles, Saint-Leu, Saint-Pierre…";

  const jsonld = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE, item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: "Mer", item: `${origin}/mer` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: "Température de surface de la mer autour de La Réunion (974)",
      description: "Température de surface de la mer mesurée par satellite au large de chaque plage de La Réunion : au dernier passage du satellite, sinon en moyenne d'une journée, publiée au plus tôt le lendemain.",
      url: `${origin}/mer`,
      isAccessibleForFree: true,
      inLanguage: "fr-FR",
      license: "https://www.usa.gov/government-works",
      creator: [
        { "@type": "Organization", name: "NOAA CoastWatch", url: "https://coastwatch.noaa.gov/" },
        { "@type": "Organization", name: "NASA", url: "https://www.nasa.gov/" },
      ],
      spatialCoverage: ISLAND,
      variableMeasured: ["température de surface de la mer"],
      measurementTechnique: "radiomètres satellitaires (ACSPO L3S, MODIS Aqua)",
      ...(data ? { dateModified: data.fetchedAt.toISOString() } : {}),
    },
  ];

  // tideTop: built above with the template; ruleTop(), islandMap(), legende(): HTML the site writes itself.
  const band = html`<div class="wrap"><nav class="crumbs" aria-label="Fil d'Ariane"><ol><li><a href="/">${SITE}</a></li><li aria-current="page">Mer</li></ol></nav></div>
<div class="wrap intro solo">
  <div class="pitch">
    <p class="pill">${latest ? `Dernière mesure des bouées · ${latest.mesuree_a.replace(" ", " à ")}` : `Mesure satellite${day ? ` · ${lesJours(seen.map((b) => b.jour!)).replace(/^(le|les|du) /, "")}` : ""}`}</p>
    <h1>La mer à La Réunion\u00a0: température et houle</h1>
    ${brut(webcamsSection())}
    ${status}
    ${tideTop ? html`${brut(tideTop)}<div class="now"><p><a href="#h-maree">La marée en ce moment, et les prochaines →</a></p></div>` : ""}
    ${brut(ruleTop(now))}
    ${buoysTop ? satelliteTop : ""}
  </div>
</div>`;
  // The beaches' map, once, in their block (the user, 28/11/2026: each subject in one block); it was the band's.
  const carte = html`<figure class="card mapcard">${brut(islandMap({ markers, apart: true, listed: true, label: "Carte de La Réunion (974) avec la température de la mer au large de chaque plage" }))}
  ${day ? html`<figcaption class="note">${brut(legende([{ forme: "rond", couleur: chip(26), texte: "26°", dit: "température de l'eau au large de la plage" }], echappe(seaMeasure(seen))))}</figcaption>` : ""}</figure>`;

  // The third card of « Ce que mesure le satellite »: where the swell is measured, from the buoys shown, and forecast.
  const nomsBouees = [...new Set([...buoys.map((b) => b.bouee), ...(d?.courbes?.bouees ?? []).map((b) => b.nom)])];
  const houleDite = nomsBouees.length
    ? html`La houle est mesurée ${nomsBouees.length > 1 ? "aux bouées" : "à la bouée"} ${nomsBouees.map((n) => `de ${n}`).join(", ").replace(/, (de [^,]+)$/, " et $1")}, et prévue près des plages`
    : "La houle près des plages est une prévision";
  // courbesSection(), satelliteSection(), bathingBlock(), reefSection(), whaleSection(), icon(), coupable(), connector():
  // HTML the site writes itself, each escaping what it reads.
  const body = html`${brut(courbesSection(d?.courbes, now))}
${tide}
${swell}
<section aria-labelledby="h-plages">
  <div class="sec-h"><p class="eyebrow">Par satellite</p><h2 id="h-plages">La mer au large de chaque plage</h2>
  <p>Du nord à l'ouest en passant par l'est et le sud : la dernière mesure satellite à moins de 12 km de chaque plage.</p></div>
  ${carte}
  <div class="card">${list}</div>
  ${brut(satelliteSection(d?.courbes))}
  <p><a href="/mer/historique">Les années d'avant\u00a0: l'histoire de la mer, ses records et le même jour chaque année →</a></p>
</section>
${brut(bathingBlock(now, undefined, g) + g.feuille)}
<p class="lead"><a href="/peche">Pêche de loisir\u00a0: langouste, bichiques, capucin nain, ce qui est fermé aujourd'hui →</a></p>
${reef !== undefined ? brut(reefSection(reef)) : ""}
${brut(whaleSection(now))}
<section aria-labelledby="h-lire-mer">
  <div class="sec-h"><p class="eyebrow">Bon à savoir</p><h2 id="h-lire-mer">Ce que mesure le satellite</h2></div>
  <div class="three">
    <div class="card">${brut(icon("wave"))}<h3>La surface, au large</h3><p>Le satellite mesure la toute première couche d'eau, en moyenne sur des carrés de 2 à 4 km. Le lagon et le bord de plage, peu profonds, sont souvent plus chauds en journée.</p></div>
    <div class="card">${brut(icon("cloud"))}<h3>Pas à travers les nuages</h3><p>Un ciel couvert cache la mer : la mesure retenue est alors celle d'un jour précédent, ou d'un carré un peu plus loin. La date et la distance sont toujours données.</p></div>
    <div class="card">${brut(icon("gauge"))}<h3>Un passage, pas la journée</h3><p>Le satellite passe au-dessus de l'île vers 01:40 et vers 14:00, et sa mesure paraît moins de 1 h 30 après : un instant, pas la moyenne de la journée. Les jours de nuages, c'est la moyenne d'un jour précédent, publiée au plus tôt le lendemain. ${houleDite} ; pour la vigilance vagues-submersion, voyez <a href="/vigilance">la vigilance</a>.</p></div>
  </div>
</section>
<section class="card cta" aria-labelledby="h-ia">
  <h2 id="h-ia">Demandez à votre IA : « la mer est à combien à Saint-Leu ? », « la houle demain à Saint-Pierre ? »</h2>
  <p>Avec le connecteur, votre assistant va chercher lui-même la mesure la plus proche de la plage, avec sa date, et la houle prévue, étiquetée comme une prévision (outil <code>${brut(coupable("temperature_mer"))}</code>). Gratuit, sans compte. <a href="/mcp#h-brancher">Comment le brancher</a>.</p>
  ${brut(connector(origin, "mcp-url"))}
</section>`;
  return layout(origin, { title, description, path: "/mer", jsonld, alerte }, band.texte, g.ligne + body.texte);
}
