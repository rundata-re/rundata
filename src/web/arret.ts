/**
 * A stop's page (/bus/arret/<commune>/<name>): the next buses there, of all lines and networks, each leading to its
 * trip; and the search for a stop (/bus/arret?q=), which goes straight to the page when one stop answers. Built at each
 * view from the timetables, as the tool answers for a stop, never kept: some 4 900 pages, a few hundred indexed.
 */
import { deNom } from "../articles.js";
import * as transit from "../providers/transit.js";
import { distanceKm } from "../geo.js";
import { porte, type Porte } from "./aller.js";
import { SAME_STOP_M, type stopPageDepartures } from "../tools/transports.js";
import { alertList, crumbBar, crumbs, departureLi, fermetureDite, listClock, STOP_PATH, stopSearch, waitText } from "./domains.js";
import { brut, html } from "./html.js";
import { arretsAutour } from "./arrets-autour.js";
import { type Alerte, credit } from "./data.js";
import { credits, DESCRIPTION_MAX, layout, leAt } from "./pages.js";
import { pageOf, slugify } from "./places.js";
import { a } from "../tools/format.js";

// What a search engine shows of a title: the tab's title takes the first of its forms that fits.
const TITLE_MAX = 60;

type Departures = Awaited<ReturnType<typeof stopPageDepartures>>;

/** The pages of the stops their network renamed, by their old address: the same place in its next timetables (Kar'Ouest, 31/12/2026). */
export const ARRETS_RENOMMES: Readonly<Record<string, string>> = {
  "le-port/pole-d-echanges": "le-port/pole-d-echanges-du-port",
  "les-trois-bassins/la-grande-ravine": "les-trois-bassins/grande-ravine",
  "les-trois-bassins/la-souris-chaude": "les-trois-bassins/souris-chaude",
  "saint-leu/ferme-corail": "saint-leu/kelonia",
  "saint-leu/stella-1": "saint-leu/stella",
  "saint-paul/cambaie-z-a": "saint-paul/cambaie",
  "saint-paul/piton-defaud-bis": "saint-paul/piton-defaud",
  "saint-paul/tonton-marde": "saint-paul/marde-vaiti",
};

/** At most this many stops in a search's list. */
export const SEARCH_MAX = 20;

const networksOf = (p: transit.StopPage) => [...new Set(p.groups.map((g) => transit.NETWORKS[g.reseau]?.nom ?? g.reseau))];
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}` : names[0] ?? "");
/** A line's terminus, one or the other: « Gare de St-Denis, Campus ou Gare de St-Pierre » (wording validated on 22/11/2026). */
const either = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} ou ${names[names.length - 1]}` : names[0] ?? "");

/** « Arrêt Gare de St-Pierre, Saint-Pierre », without the commune when the name already says it (« Mairie Du Tampon »). */
function titled(p: transit.StopPage): string {
  const town = transit.expand(p.commune).replace(/^(?:le|la|les|l) /, "");
  return transit.expand(p.nom).includes(town) ? `Arrêt ${p.nom}` : `Arrêt ${p.nom}, ${p.commune}`;
}

/**
 * The description: the lines that stop there, as many as its 160 signs allow, then « et {n} autres ». A long name leaves
 * them no room: then the commune goes when the name says it (as in the title), then « directions et heures de passage »,
 * then the networks' names, before the last lines do.
 */
function described(p: transit.StopPage, lignes: string[]): string {
  const live = p.groups.some((g) => transit.NETWORKS[g.reseau]?.temps_reel);
  const nets = ` ${live ? deNom(list(networksOf(p))) : `par ${list(networksOf(p))}`}`;
  const say = (cut: number, shown: string[], more: number) =>
    `Prochains bus à l'arrêt ${p.nom}${cut >= 1 && titled(p) === `Arrêt ${p.nom}` ? "" : ` (${p.commune})`}, tous réseaux : ` +
    (shown.length ? `ligne${shown.length + more > 1 ? "s" : ""} ${shown.join(", ")}${more ? ` et ${more} autres` : ""}, ` : "") +
    `${cut >= 2 ? "" : "directions et heures de passage, "}d'après les horaires ${live ? "et les annonces en direct" : "publiés"}${cut >= 3 ? "" : nets}.`;
  for (let cut = 0; cut <= 3; cut++) {
    for (let n = lignes.length; n > 0; n--) {
      const d = say(cut, lignes.slice(0, n), lignes.length - n);
      if (d.length <= DESCRIPTION_MAX) return d;
    }
  }
  return [0, 1, 2, 3].map((cut) => say(cut, [], 0)).find((d) => d.length <= DESCRIPTION_MAX) ?? say(3, [], 0);
}

/** Lines a stop's text names one by one; the others counted (wording validated on 22/11/2026). */
export const LIGNES_DITES = 8;
/** Stops near it that the text links to. */
export const ARRETS_PROCHES = 5;

/**
 * The stop's own lasting text, under its departures (wording validated on 22/11/2026): its commune, its networks and lines with
 * their terminus, how its times are known, the stops nearest it and the commune's day. Nothing in it changes in the day,
 * and it differs from one stop to the next, unlike the sentence of /bus that the 815 indexed pages shared.
 */
export function stopText(p: transit.StopPage, lignes: Departures["desserte"]): string {
  // The networks of the lines that stop there, in the page's order; all of the page's when no line is known.
  const nets = lignes.length ? networksOf(p).filter((n) => lignes.some((l) => l.reseau === n)) : networksOf(p);
  const shown = lignes.slice(0, LIGNES_DITES);
  const more = lignes.length - shown.length;
  // « ou » between a line's terminus, « ; » between its lines.
  const line = (l: (typeof lignes)[number], i: number) => html`${i ? "\u00a0; " : ""}${l.ligne}${l.terminus.length ? ` vers ${either(l.terminus)}` : ""}`;
  const served = lignes.length
    ? html` Il est desservi par ${lignes.length} ligne${lignes.length > 1 ? "s" : ""} ${list(nets.map(deNom))}\u00a0: ${shown.map(line)}${more ? `\u00a0; et ${more} autre${more > 1 ? "s" : ""} ligne${more > 1 ? "s" : ""}` : ""}.`
    : "";
  // How the times are known, true of each network: those with a real-time feed announce them when they publish them;
  // the others only publish their timetables (src/transit/network.json, `temps_reel`).
  const live = nets.filter((n) => Object.values(transit.NETWORKS).some((x) => x.nom === n && x.temps_reel));
  const timetable = nets.filter((n) => !live.includes(n));
  const these = lignes.length > 1 ? " de toutes ces lignes" : lignes.length ? " de cette ligne" : "";
  const how = !timetable.length
    ? `à l'heure annoncée en direct par ${list(live)} quand ${live.length > 1 ? "ils la publient" : "il la publie"}, sinon à l'horaire théorique.`
    : !live.length
      ? `à l'horaire théorique\u00a0: rundata.re n'a pas d'heures en direct ${deNom(list(timetable))}.`
      : `à l'heure annoncée en direct par ${list(live)} quand ${live.length > 1 ? "ils la publient" : "il la publie"}, sinon à l'horaire théorique. Pour ${list(timetable)}, rundata.re n'a que l'horaire théorique.`;
  const near = transit.pagesNear(p, ARRETS_PROCHES)
    .map(({ page }, i) => html`${i ? ", " : ""}<a href="${STOP_PATH}/${page.slug}">${page.nom}</a>${page.commune === p.commune ? "" : ` (${page.commune})`}`);
  const day = pageOf(slugify(p.commune));
  return html`<section class="arret-texte"><div class="card">
<p>L'arrêt ${p.nom} se trouve ${a(p.commune)}.${served}</p>
<p>Cette page donne les prochains départs${these}, ${how} Chaque départ mène à son parcours, arrêt par arrêt.</p>
${near.length ? html`<p>Arrêts proches\u00a0: ${near}.</p>` : ""}
${day ? html`<p><a href="/aujourdhui/${day.slug}">La journée ${a(p.commune)}\u00a0: météo, vigilance, eau, sorties →</a></p>` : ""}
</div></section>`.texte;
}

/**
 * « Y aller » on foot to the stop: one button when its stops stand together, else one for each network's, named by it
 * (a stop of the Car Jaune on the main road, the town's own bus round the corner).
 */
export function toStop(p: transit.StopPage, ya: Porte = porte()): string {
  const [first] = p.groups;
  if (!first) return "";
  const together = p.groups.every((g) => distanceKm(first.lon, first.lat, g.lon, g.lat) * 1000 <= SAME_STOP_M);
  // Nothing at all, not even the network's name, for a button the cyclone alert took away.
  if (together) {
    const go = ya.aller({ nom: titled(p), lat: first.lat, lon: first.lon }, "lieu", true);
    // go: the « Y aller » button (aller.ts), HTML the site writes itself.
    return go ? html`<p class="ya">${brut(go)}</p>`.texte : "";
  }
  return p.groups.map((g) => {
    const net = transit.NETWORKS[g.reseau]?.nom ?? g.reseau;
    const go = ya.aller({ nom: `${titled(p)} (${net})`, lat: g.lat, lon: g.lon }, "lieu", true);
    return go ? html`<p class="ya">${net}\u00a0: ${brut(go)}</p>`.texte : "";
  }).join("");
}

export function stopPage(origin: string, p: transit.StopPage, d: Departures, now = new Date(), alerte?: Alerte): string {
  const ya = porte(alerte);
  const path = `${STOP_PATH}/${p.slug}`;
  const title = [`${titled(p)} : prochains bus · La Réunion (974)`, `${titled(p)} · La Réunion (974)`, `${titled(p)} : prochains bus · 974`]
    .find((t) => t.length <= TITLE_MAX) ?? `${titled(p)} · 974`;
  const description = described(p, d.lignes);
  const names = p.groups.map((g, i) => html`${i ? " · " : ""}${transit.NETWORKS[g.reseau]?.nom ?? g.reseau} : ${g.nom}`);

  // crumbBar(), toStop(), departureLi(), credits(), stopText(), alertList(), stopSearch(), arretsAutour(): HTML the site writes itself.
  const band = html`${brut(crumbBar(p.nom, { name: "Bus", path: "/bus" }))}
<div class="wrap intro">
  <div class="pitch">
    <h1>${titled(p)}\u00a0: prochains bus</h1>
    <p class="lead">${p.commune} · ${names}</p>
    ${brut(toStop(p, ya))}
    <p>Les prochains bus qui passent à cet arrêt, toutes lignes et tous réseaux confondus.</p>
  </div>
</div>`;

  // The time of the bus beside the wait, « 13:40, dans 14 min »: to catch it, the time matters as much as the wait.
  const atStop = (min: number, heure: string) => {
    const w = waitText(min, heure);
    return w.startsWith("dans ") || w === "maintenant" ? `${heure}, ${w}` : w;
  };
  const rows = d.departs.length
    // The wait under the direction (.rows.departs, as on /bus and the communes): beside it, a delay announced leaves the direction no room on a phone.
    ? html`<ul class="rows departs">${d.departs.map((x) => brut(departureLi(x, atStop(x.dans_min, listClock(x.heure_annoncee ?? x.heure)), listClock(x.heure_annoncee ?? x.heure))))}</ul>`
    // « Aucun départ aujourd'hui » (d.aucun) has said it.
    : d.aucun ? "" : html`<p>Pas de départ prévu dans les prochaines heures.</p>`;
  const flux = d.flux ? leAt(new Date(d.flux * 1000)) : undefined;
  const note = html`<p class="note">${d.direct.length && flux ? `${d.direct.join(", ")} : heures annoncées en direct par le réseau quand le bus y figure (données du réseau lues ${flux}). ` : ""}Sinon, horaires théoriques publiés par chaque réseau, sans les retards ni les déviations. Mis à jour ${leAt(now)}.</p>`;

  const body = html`<section>
  <div class="card">${d.aucun ? html`<p>${d.aucun}</p>` : ""}${(d.fermetures ?? []).map((f) => f.commencee ? html`<p>${fermetureDite(f)}</p>` : html`<p class="note">${fermetureDite(f)}</p>`)}${d.fin ? html`<p>${d.fin}</p>` : ""}${rows}</div>
  ${note}
  <p class="sources">Sources : ${brut(credits(d.sources.map(credit)))}.</p>
</section>
${brut(stopText(p, d.desserte ?? []))}
${d.alertes.length ? html`<section aria-labelledby="h-trafic"><h2 id="h-trafic">Info trafic</h2><div class="card">${brut(alertList(d.alertes))}<p class="note">Publié par les réseaux dans leur flux en direct, repris tel quel.</p></div></section>` : ""}`;

  return layout(origin, { title, description, path, ...(p.indexe ? {} : { noindex: true }), jsonld: [crumbs(origin, p.nom, path, { name: "Bus", path: "/bus" })], alerte }, band.texte, html`${brut(ya.ligne)}${body}${brut(ya.feuille)}`.texte);
}

/** A search with several stops, or none: the list to choose from, or what to type. Never indexed. */
export function searchPage(origin: string, q: string, found: transit.StopPage[], alerte?: Alerte): string {
  const shown = found.slice(0, SEARCH_MAX);
  const result = found.length
    ? html`<h2>${found.length} arrêts pour « ${q} » : choisissez le vôtre</h2>
<ul class="rows bikes">${shown.map((p) => html`<li><span><a href="${STOP_PATH}/${p.slug}">${p.nom}</a> · ${p.commune} · ${networksOf(p).join(", ")}</span></li>`)}</ul>
${found.length > SEARCH_MAX ? html`<p class="note">Les ${SEARCH_MAX} premiers sont affichés : ajoutez la commune pour affiner.</p>` : ""}`
    : html`<p>Aucun arrêt de bus trouvé pour « ${q} ». Donnez le nom de l'arrêt et sa commune (« Gare routière, Saint-Pierre »).</p>`;
  const band = html`${brut(crumbBar("Arrêt de bus", { name: "Bus", path: "/bus" }))}
<div class="wrap intro"><div class="pitch"><h1>Arrêt de bus</h1>${brut(stopSearch(q))}${brut(arretsAutour())}</div></div>`;
  return layout(origin, { title: "Arrêt de bus · La Réunion (974)", description: "Prochains bus à un arrêt de La Réunion (974), tous réseaux.", path: STOP_PATH, noindex: true, jsonld: [], alerte }, band.texte, html`<section class="card">${result}</section>`.texte);
}
