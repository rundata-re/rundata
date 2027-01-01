/**
 * A page per sector of the hikes (/randonnees/mafate, /randonnees/cilaos…): its closed trails first, its routes with a
 * GPS trace, its ONF trails, how to get there and the weather of its nearest page. Cut from the hikers' page's copy
 * (web:randonnees) and the weather page's (web:lieu:<slug>), read as they are: nothing more is fetched.
 */
import type { Cached } from "../cache.js";
import * as traces from "../providers/traces.js";
import type { Secteur } from "../traces/secteurs.js";
import type { Alerte, PlaceData, RandonneesAnswer } from "./data.js";
import { joursDuJour } from "./data.js";
import { closedLi, connectorCta, etatOnf, describe, hikeCard, loading, onfCarte, plural, sectorLinks, onfDot, onfPill, randoHook, sectorTrail, sourcesNote, traceSource, trailLi, webPage } from "./domains.js";
import { brut, html } from "./html.js";
import { hikesMap } from "./map.js";
import { ask, entreParentheses, icon, layout, nomDitAltitude, thin, leJour } from "./pages.js";
import { pageOf } from "./places.js";
import { script } from "./scripts-declares.js";

const TITLE_MAX = 60;

/** The routes of a sector: those mostly in it, then those crossing it. */
export const routesIn = (d: RandonneesAnswer, s: Secteur) => {
  const of = (slug: string) => traces.randonnee(slug);
  return [...d.randonnees.filter((h) => of(h.slug)?.secteur === s.nom), ...d.randonnees.filter((h) => of(h.slug)?.secteur !== s.nom && of(h.slug)?.secteurs?.includes(s.nom))];
};

// The lines of the map open the page of the hike or trail clicked, from the lists below it.
const MAP_SCRIPT = `(()=>{const m=document.getElementById("hmap");if(m)m.addEventListener("click",(e)=>{const k=e.target.dataset?.k,a=k&&document.querySelector('li[data-k="'+k+'"] a');if(a)location.href=a.href})})();`;

// The rain said as on the place's weather page: rain in the last 6 minutes first, then the hour, and « no rain » for 0 mm.
// The measures come as text (« 0,4 mm en 1 h »): only their number is read, the duration is said once.
const rainSaid = (m: Record<string, string>): string | undefined => {
  const mm = (x?: string) => (x ? /^\d+(?:,\d+)?(?= mm)/.exec(x)?.[0] : undefined);
  const six = mm(m.pluie_6min), hour = mm(m.pluie_1h);
  if (six && Number(six.replace(",", ".")) > 0) return `il pleut\u00a0: ${six}\u202fmm en 6\u00a0min`;
  if (hour && Number(hour.replace(",", ".")) > 0) return `${hour}\u202fmm de pluie dans l'heure`;
  if (hour) return "pas de pluie depuis 1\u00a0h";
  return undefined;
};

/** The weather of the sector's page: the measure and the next days' forecast, from that page's last copy. */
function weather(s: Secteur, data: Cached<PlaceData> | null, now: Date): string {
  const p = s.meteo ? pageOf(s.meteo) : undefined;
  if (!p) return html`<div class="card">${brut(icon("mountain"))}<h3>La météo</h3><p>Voir <a href="/meteo">la météo de l'île</a>, station par station, et <a href="/vigilance">la vigilance</a>.</p></div>`.texte;
  // A station far below or on the other side says little of the hikes: only one that stands for the place.
  const st = data?.value.meteo?.stations.find((x) => x.mesures.temperature && x.pertinence !== "faible");
  const days = data ? joursDuJour(data.value.prevision?.jours, data.fetchedAt, now).slice(0, 2) : [];
  const range = (lo?: string, hi?: string) => (lo && hi ? `${thin(lo)} / ${thin(hi)}` : "");
  return html`<div class="card">${brut(icon("mountain"))}<h3>Météo ${p.nom}</h3>${st ? html`<p><b>${thin(st.mesures.temperature!)}</b> mesurés ${leJour(st.heure_mesure)} par la station ${st.station}${entreParentheses(st.station, [...(nomDitAltitude(st.station) ? [] : [`${st.altitude_m.toLocaleString("fr-FR")} m`]), ...(st.distance_km != null ? [`à ${String(st.distance_km).replace(".", ",")} km`] : [])])}${rainSaid(st.mesures) ? `, ${rainSaid(st.mesures)}` : ""}.</p>` : ""}${days.length ? html`<p>Prévision, pas une mesure : ${days.map((j, i) => html`${i ? " ; " : ""}${j.jour}${j.periode ? html` (${j.periode})` : ""} ${range(j.temperature_min, j.temperature_max)}${j.ciel_en_journee ? html`, ${j.ciel_en_journee}` : ""}`)}.</p>` : ""}<p><a href="/meteo/${p.slug}">Météo ${p.nom} en direct et prévision →</a> · <a href="/vigilance">vigilance</a></p></div>`.texte;
}

export function secteurPage(origin: string, s: Secteur, data: Cached<RandonneesAnswer> | null, meteo: Cached<PlaceData> | null, now = new Date(), alerte?: Alerte): string {
  const d = data?.value;
  const path = `/randonnees/${s.slug}`;
  const url = `${origin}${path}`;
  const trails = d?.secteurs.find((z) => z.secteur === s.nom)?.sentiers ?? [];
  const routes = d ? routesIn(d, s) : [];
  const closed = trails.filter((t) => t.etat === "fermé");
  const cut = routes.filter((h) => h.fermes.length);
  const keys = new Set([...trails.map((t) => t.k), ...routes.map((h) => h.k)]);
  // The map opens on the sector's own trails: an itinerary that runs on outside it would widen the frame to the island.
  const own = new Set((trails.length ? trails : routes).map((t) => t.k));

  const status = !d
    ? brut(loading("La carte des randonnées"))
    : html`<div class="now"><span class="big">${trails.length}</span><p>sentiers de l'ONF et <b>${plural(routes.length, "itinéraire")}</b> avec trace GPS ${s.dans}. D'après ${brut(onfCarte(d.carte_mise_a_jour))}, <b>${plural(closed.length, "sentier fermé", "sentiers fermés")}</b>${cut.length ? `, sur ${plural(cut.length, "itinéraire")}` : ""}.</p></div>`;

  const map = d && keys.size
    // hikesMap(), traceSource(), closedLi(), hikeCard(), trailLi(), sectorLinks(), sourcesNote(): HTML the site writes itself.
    ? html`<figure class="card mapcard">${brut(hikesMap(d.lignes.filter((l) => keys.has(l.k)), `Carte de La Réunion (974) : les sentiers et les itinéraires de randonnée ${s.dans}, ouverts ou fermés`, d.lignes.filter((l) => own.has(l.k))))}
  <figcaption class="note legend"><span><i class="sw rte"></i>itinéraire avec trace</span> <span><i class="sw ouvert"></i>sentier ouvert</span> <span><i class="sw ferme"></i>fermé</span> <span><i class="sw inconnu"></i>état non connu</span>${brut(traceSource(d.carte_mise_a_jour, true, d.carte_lue))}</figcaption></figure>`
    : "";

  const shut = !d
    ? ""
    : closed.length || cut.length
      ? html`<section aria-labelledby="h-fermes"><div class="card warn alarm">${brut(icon("alert"))}<h2 id="h-fermes">${closed.length ? plural(closed.length, "sentier fermé", "sentiers fermés") : "Itinéraires coupés"} ${s.dans}</h2>
  ${closed.length ? html`<ul class="plain">${closed.map((t) => brut(closedLi({ sentier: t.nom, partiel: t.partiel, slug: t.slug, cause: t.cause, precision: t.precision }, now)))}</ul>` : ""}
  ${cut.length ? html`<p>Itinéraires coupés : ${cut.map((h, i) => html`${i ? ", " : ""}<a href="/randonnees/${h.slug}">${h.nom}</a>`)}.</p>` : ""}
  <p class="note">Un sentier fermé est interdit, même avec la trace : prendre une variante ouverte ou choisir une autre randonnée.</p></div></section>`
      : html`<p class="card okay">D'après ${brut(onfCarte(d.carte_mise_a_jour))}, aucun sentier fermé ${s.dans}.</p>`;

  const routeList = routes.length
    ? html`<section aria-labelledby="h-itineraires"><div class="sec-h"><p class="eyebrow">GPX à télécharger</p><h2 id="h-itineraires">Les itinéraires avec trace GPS</h2>
  <p>Les randonnées complètes relevées par les contributeurs d'OpenStreetMap qui passent ${s.dans}, avec leur distance, leur dénivelé et l'état de leurs sentiers.</p></div>
  <ul class="zones hikes">${routes.map((h) => brut(hikeCard(h, now)))}</ul></section>`
    : "";

  const trailList = trails.length
    ? html`<section aria-labelledby="h-sentiers"><div class="sec-h"><p class="eyebrow">Carte de l'ONF</p><h2 id="h-sentiers">Les ${trails.length} sentiers de l'ONF</h2>
  <p>Chacun a sa page, avec sa carte, son profil et sa trace GPS. Un sentier est rangé dans le secteur où passe la plus grande partie de son tracé.</p></div>
  <div class="card"><ul class="rows eau">${trails.map((t) => brut(trailLi(t, now)))}</ul></div></section>`
    : "";

  const access = html`<section aria-labelledby="h-acces"><div class="sec-h"><h2 id="h-acces">Y aller</h2></div>
  <div class="two"><div class="card">${brut(icon("pin"))}<h3>Accès</h3><p>${s.acces}</p></div>
  ${brut(weather(s, meteo, now))}</div>
  ${s.rappel ? html`<div class="card warn">${brut(icon("alert"))}<h3>À savoir</h3><p>${s.rappel}</p></div>` : ""}
</section>`;

  const others = html`<section aria-labelledby="h-autres"><div class="sec-h"><h2 id="h-autres">Les autres secteurs</h2></div>${brut(sectorLinks(s.slug))}
  <p class="note"><a href="/randonnees">Toutes les randonnées sur la carte de l'île</a>, avec le filtre par distance et dénivelé · <a href="/sentiers">tous les sentiers fermés</a>.</p>
  ${d && data ? brut(sourcesNote(d.sources, data)) : ""}</section>`;

  const title = [`Randonnée ${s.nom} : traces GPS · La Réunion (974)`, `Randonnée ${s.nom} · La Réunion (974)`, `Randonnée ${s.nom} : traces GPS · 974`]
    .find((t) => t.length <= TITLE_MAX) ?? `Randonnée ${s.nom} · 974`;
  const short = `Randonnée ${s.dans} (La Réunion, 974) : sentiers de l'ONF et itinéraires avec trace GPS (GPX), leur état d'après l'ONF et la météo.`;
  const description = d
    ? describe(`${s.nom} (La Réunion, 974) : ${trails.length} sentiers de l'ONF et ${plural(routes.length, "itinéraire")} avec trace GPS (GPX), leur état d'après l'ONF (${closed.length} fermé${closed.length > 1 ? "s" : ""}) et la météo.`, short)
    : short;
  const { bar, jsonld } = sectorTrail(origin, s);
  const list = routes.length
    ? [{ "@context": "https://schema.org", "@type": "ItemList", name: `Itinéraires de randonnée ${s.dans}`, itemListElement: routes.map((h, i) => ({ "@type": "ListItem", position: i + 1, name: h.nom, url: `${origin}/randonnees/${h.slug}` })) }]
    : [];

  // The trail, the pill's dot, ask(), connectorCta(), script(): HTML the site writes itself.
  const band = html`${brut(bar)}
<div class="wrap intro">
  <div class="pitch">
    <p class="pill">${brut(onfDot(d?.carte_mise_a_jour, now))}${onfPill(d?.carte_mise_a_jour)}</p>
    <h1>Randonnée ${s.dans}</h1>
    <p class="lead">${s.quoi.replace(/^\p{L}/u, (c) => c.toUpperCase())}.</p>
    ${status}
    ${brut(ask(`Mi rod in rando ${s.slug === "littoral" ? "lo long la mèr" : `koté ${s.nom}`}, lé ouvèr ? Gèt si ${url} é di amwin.`,
      `Quelles randonnées faire ${s.dans} en ce moment, et sont-elles ouvertes ? Lis ${url} et propose-m'en une avec sa trace GPS.`))}
  </div>
  ${map}
</div>`;

  const body = html`${shut}
${routeList}
${trailList}
${access}
${others}
${brut(connectorCta("sentiers_randonnee", "la randonnée"))}
${brut(script(MAP_SCRIPT))}`;
  return layout(origin, { title, description, path, hook: randoHook(d?.carte_mise_a_jour), jsonld: [jsonld, webPage(origin, path, title, description, data), ...list], alerte }, band.texte, etatOnf(body.texte));
}
