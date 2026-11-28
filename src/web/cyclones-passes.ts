/**
 * /cyclones/<nom>-<année>: what Météo-France's stations measured while a past cyclone went by, station by station,
 * under the one sentence of its passage a named document gives (historique/cyclones-passes.ts). Nothing else: no
 * casualty, damage or outage, no comparison. Worded for the site.
 */
import { jourFr, kmh, mesures, RAIN_NOTE, records, rafale, total, type Mesure, type Passe } from "../historique/cyclones-passes.js";
import { SOURCE } from "../providers/climat.js";
import type { Alerte } from "./data.js";
import { crumbBar, crumbs, webPage } from "./domains.js";
import { brut, href as lienSur, html, type Html } from "./html.js";
import { layout } from "./pages.js";

// What a search engine shows of a title: the tab's title takes the first of its forms that fits.
const TITLE_MAX = 60;

const CYCLONES = { name: "Cyclones", path: "/cyclones" };
/** How many stations show before the « autres stations » fold. */
const SHOWN = 15;
/** Below this many stations with a gust, the page says how few measured the wind then. */
const FEW_GUSTS = 10;
/** How many of the strongest gusts are listed apart. */
const GUSTS_SHOWN = 5;
/** Below this many stations with a gust, the title and the meta say only the rain (Hyacinthe, 1980: 3). */
const RAIN_ONLY = 5;
/** Beyond this many days, the table gives each station's wettest day instead of a column per day. */
const LONG = 4;

/** How many stations measured a gust during the passage. */
const gustCount = (p: Passe) => {
  const { jours, stations } = mesures(p);
  return stations.filter((s) => rafale(s, jours)).length;
};

export const titleOf = (p: Passe) => {
  const [long, short] = gustCount(p) < RAIN_ONLY ? ["pluie mesurée", "pluie"] : ["pluie, vent mesurés", "pluie, vent"];
  return [`Cyclone ${p.nom} ${p.annee} : ${long} · La Réunion (974)`, `Cyclone ${p.nom} ${p.annee} : ${short} · La Réunion (974)`]
    .find((t) => t.length <= TITLE_MAX) ?? `Cyclone ${p.nom} ${p.annee} : ${short} · 974`;
};
export const metaOf = (p: Passe) =>
  p.meta ??
  `Cyclone ${p.nom} (${p.mois}) à La Réunion (974) : ${gustCount(p) < RAIN_ONLY ? "pluie mesurée" : "pluie et rafales mesurées"} station par station par Météo-France${records(p).length ? ", et les records de station" : ""}.`;

/** 1385 → « 1 385 », 52.3 → « 52,3 ». */
const num = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const dm = (iso: string) => jourFr(iso).slice(0, 5);
/** A non-breaking space between a number and its unit: « 187 km/h » is never cut at the end of a line. */
const nb = (text: string) => text.replace(/(\d) (?=(?:km\/h|m\/s|mm|km|m)(?![\p{L}\/]))/gu, "$1\u00a0");

/** A station's wettest day of the passage. */
function wettest(s: Mesure, jours: string[]): { mm: number; jour: string } | undefined {
  let best: { mm: number; jour: string } | undefined;
  (s.rr ?? []).forEach((v, i) => {
    if (v !== null && (!best || v > best.mm)) best = { mm: v, jour: jours[i] };
  });
  return best;
}

function row(s: Mesure, jours: string[]): Html {
  const g = rafale(s, jours);
  const gust = html`<td>${g ? html`${kmh(g.ms)} <small>${dm(g.jour)}</small>` : "—"}</td>`;
  const name = html`<th scope="row">${s.station} <small>${num(s.alt)}\u00a0m</small></th>`;
  if (jours.length > LONG) {
    const w = wettest(s, jours);
    return html`<tr>${name}<td><b>${num(total(s.rr))}</b></td><td>${w ? html`${num(w.mm)} <small>${dm(w.jour)}</small>` : "—"}</td>${gust}</tr>`;
  }
  const rain = jours.map((_, i) => {
    const v = s.rr?.[i];
    return html`<td>${v === null || v === undefined ? "—" : num(v)}</td>`;
  });
  return html`<tr>${name}${rain}<td><b>${num(total(s.rr))}</b></td>${gust}</tr>`;
}

function table(stations: Mesure[], jours: string[]): Html {
  const long = jours.length > LONG;
  const head = long
    ? html`<thead><tr><th scope="col">Station</th><th scope="col">Total</th><th scope="col">Jour le plus pluvieux</th><th scope="col">Rafale</th></tr></thead>`
    : html`<thead><tr><th scope="col">Station</th>${jours.map((d) => html`<th scope="col">${dm(d)}</th>`)}<th scope="col">Total</th><th scope="col">Rafale</th></tr></thead>`;
  const caption = long
    ? `Total des ${jours.length} jours et pluie du jour le plus pluvieux en mm, rafale la plus forte en km/h`
    : "Pluie du jour et total en mm, rafale la plus forte en km/h";
  return html`<table class="drought histo passe"><caption>${caption}</caption>${head}<tbody>${stations.map((s) => row(s, jours))}</tbody></table>`;
}

export function passePage(origin: string, p: Passe, alerte?: Alerte): string {
  const path = `/cyclones/${p.slug}`;
  const title = titleOf(p);
  const meta = metaOf(p);
  const { jours, stations } = mesures(p);
  const gusts = stations.filter((s) => rafale(s, jours)).length;
  const link = html`<a href="${lienSur(p.document.url)}" rel="noopener">${p.document.titre}</a>`;
  const doc = html`${link}, ${p.document.auteur}`;
  // crumbBar(): HTML the site writes itself.
  const band = html`${brut(crumbBar(`Cyclone ${p.nom}`, CYCLONES))}
<div class="wrap intro"><div class="pitch">
  <p class="pill">Cyclones passés · Archives de Météo-France</p>
  <h1>${`Cyclone ${p.nom}, ${p.date}`}</h1>
  <p class="lead">${nb(p.passage)}</p>
  <p class="note">Source : ${doc}.</p>
</div></div>`;
  const rest = stations.slice(SHOWN);
  const measured = html`<section aria-labelledby="h-mesures">
  <div class="sec-h"><p class="eyebrow">Stations Météo-France</p><h2 id="h-mesures">Pluie et rafales mesurées</h2>
  <p>${stations.length} stations, de la plus arrosée à la moins arrosée${jours.length > LONG ? `, du ${jourFr(jours[0])} au ${jourFr(jours.at(-1)!)}` : ""}.${gusts < FEW_GUSTS ? ` Rafales : seulement ${gusts} stations les mesuraient en ${p.annee}.` : ""}</p></div>
  <div class="card table-wrap">${table(stations.slice(0, SHOWN), jours)}</div>
  ${rest.length ? html`<details class="card table-wrap"><summary>Les ${rest.length} autres stations</summary>${table(rest, jours)}</details>` : ""}
  <p class="note">${RAIN_NOTE} Rafale : la plus forte des jours du tableau, en km/h arrondis (Météo-France la donne en m/s). « — » : pas de mesure ce jour-là.</p>
</section>`;
  // The table goes by rain: the strongest gusts, often at a station that got little, said apart.
  const strongest = stations
    .map((s) => ({ s, g: rafale(s, jours) }))
    .filter((x) => x.g)
    .sort((a, b) => b.g!.ms - a.g!.ms)
    .slice(0, GUSTS_SHOWN);
  const gustList = strongest.length
    ? html`<section aria-labelledby="h-rafales">
  <div class="sec-h"><h2 id="h-rafales">Les rafales les plus fortes</h2></div>
  <div class="card"><ul class="plain">${strongest.map(({ s, g }) => html`<li><b>${s.station}</b> : ${kmh(g!.ms)}\u00a0km/h (${num(g!.ms)}\u00a0m/s) le ${jourFr(g!.jour)}</li>`)}</ul>
  ${p.rafales ? html`<p class="note">${nb(p.rafales)} (${doc})</p>` : ""}</div>
</section>`
    : "";
  const rec = records(p);
  const recs = rec.length
    ? html`<section aria-labelledby="h-records">
  <div class="sec-h"><h2 id="h-records">Records de station</h2><p>La plus forte valeur de toute la série de la station.</p></div>
  <div class="card"><ul class="plain">${rec
    .map((r) =>
      r.quoi === "pluie"
        ? html`<li><b>${r.station}</b> : ${num(r.mm!)}\u00a0mm de pluie le ${jourFr(r.jour)}, record de la station (mesures depuis ${r.depuis})</li>`
        : html`<li><b>${r.station}</b> : rafale de ${kmh(r.ms!)}\u00a0km/h (${num(r.ms!)}\u00a0m/s) le ${jourFr(r.jour)}, record de la station (mesures depuis ${r.depuis})${
            p.limite && r.ms === p.limite.ms ? html`. ${kmh(r.ms)}\u00a0km/h était « ${p.limite.citation} » (${link}).` : ""
          }</li>`,
    )}</ul></div>
</section>`
    : "";
  // What the document says beyond the daily measures, quoted, with what the daily files cannot show of it.
  const extraits = p.extraits
    ? html`<section aria-labelledby="h-extraits">
  <div class="sec-h"><h2 id="h-extraits">${p.extraits.titre}</h2></div>
  <div class="card"><p>${p.extraits.intro}</p>
  <ul class="plain">${p.extraits.citations.map((c) => html`<li>${nb(c)}</li>`)}</ul>
  <p class="note">(${link}, ${p.extraits.reference})</p>
  <p class="note">${nb(p.extraits.note)}</p></div>
</section>`
    : "";
  const alert = p.alerte
    ? html`<section aria-labelledby="h-alerte"><div class="card"><h2 id="h-alerte">Alerte cyclonique</h2><p>${nb(p.alerte)} <span class="note">(${doc})</span></p></div></section>`
    : "";
  const foot = html`<section><p class="note">Mesures : <a href="${lienSur(SOURCE.url)}" rel="noopener">données climatologiques de base quotidiennes</a> de Météo-France (${SOURCE.licence}). Passage : ${doc}.</p>
<p><a href="/cyclones">Les cyclones du bassin en ce moment →</a> · <a href="/alerte-cyclone">Alerte cyclonique : ce qui ferme, ce qui continue →</a></p></section>`;
  const body = html`${measured}\n${gustList}\n${recs}\n${extraits}\n${alert}\n${foot}`;
  return layout(origin, { title, description: meta, path, jsonld: [crumbs(origin, `Cyclone ${p.nom}`, path, CYCLONES), webPage(origin, path, title, meta, null)], alerte, image: "historique" }, band.texte, body.texte);
}
