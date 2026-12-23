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
import { a, fr } from "../tools/format.js";
import * as candhis from "../providers/candhis.js";
import type { Alerte, SeaData } from "./data.js";
import { GAUGES } from "../providers/maregraphes.js";
import * as coraux from "../providers/coraux.js";
import * as cetaces from "../tools/cetaces.js";
import { CITATION as TIDE_CITATION, LABEL as TIDE_LABEL } from "../maree/calcul.js";
import { NEAR_KM, shomPort, tidesAt } from "../tools/maree.js";
import { WEBCAMS_PLAGES } from "../tools/mer.js";
import { regleCourte, T as REQUIN } from "../eau/requin.js";
import { brut, echappe, href as lienSur, html } from "./html.js";
import { islandMap, type Marker } from "./map.js";
import { COUNT_COLOR, legende } from "./carte-legende.js";
import { slugify } from "./places.js";

// Webcams of the whole island, by La Réunion 974 en images: their home page, a link only. Never their volcano page,
// whose alert levels do not follow the ORSEC plan.
const WEBCAMS_ILE = "https://lareunion.site/";
import { bathingBody, PATH as BAIGNADE, say } from "./baignade.js";
import { coupable, loading } from "./domains.js";
import { adressesCoupables, anchorId, credits, dayMonth, deg, DESCRIPTION_MAX, ISLAND, jourDe, layout, leAt, leJour, lesJours, seaName, SITE, thin } from "./pages.js";

/** An outside link, opened in a new tab: the IRT's webcams and La Réunion 974 en images. */
const dehors = (lien: string, texte: string) => html`<a href="${lienSur(lien)}" target="_blank" rel="noopener">${texte}<span aria-hidden="true">\u00a0↗</span></a>`;

/**
 * The beaches' webcams at the top of /mer, under the title (the user, 22/12/2026: what a surfer uses most): a link per
 * beach to the IRT's page, its short name with the commune under it in small (at most 330 px high at 390 px, 22/12),
 * then its whole list and La Réunion 974 en images, never a picture, frame or thumbnail.
 */
export function webcamsSection(): string {
  const w = WEBCAMS_PLAGES;
  return html`<section class="card webcams" aria-labelledby="h-webcams"><h2 id="h-webcams">${w.titre}</h2>
  <p>${w.texte}</p>
  <ul class="plain">${w.webcams.map((c) => html`<li><a href="${lienSur(c.lien)}" target="_blank" rel="noopener"><span>${c.plage}<span aria-hidden="true">\u00a0↗</span></span> <small>${c.commune}</small></a></li>`)}</ul>
  <p>${dehors(w.toutes.lien, w.toutes.texte)}</p>
  <p class="note">${dehors(WEBCAMS_ILE, "D'autres webcams de l'île")}, sur le site de La Réunion 974 en images.</p></section>`.texte;
}

/**
 * The risk of coral bleaching at the three points of NOAA's grid, in the validated words: the level in words with a scale
 * of 0 to 7 in night blue (the level's cell full), never NOAA's yellow, orange and red, and what the level is (the
 * highest of the last 7 days, or of the days the source has). A point without a level had none on any of those days, so it
 * says so of « ces jours », never of one day.
 */
export function reefSection(c: Cached<coraux.Coraux> | null, plie = false): string {
  // Folded on /mer, its title is the fold's summary, which carries the id (23/12/2026: the title said twice).
  const head = html`<div class="sec-h"><p class="eyebrow">Indice satellite, selon NOAA</p>${plie ? "" : html`<h2 id="h-coraux">${coraux.TITRE}</h2>`}`;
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
export function whaleSection(now: Date, plie = false): string {
  const rows = cetaces.REGLES.map((r) => html`<tr><td data-label="Règle">${r.regle}</td><td data-label="Texte">${r.article.charAt(0).toUpperCase() + r.article.slice(1)}</td></tr>`);
  const links = cetaces.LIENS.map((l, i) => html`${i ? "\u00a0; " : ""}<a href="${lienSur(l.pdf)}">${l.texte}</a> (<a href="${lienSur(l.page)}">sa page<span class="sr"> (${l.texte})</span></a>)`);
  return html`<section aria-labelledby="h-cetaces">
  <div class="sec-h"><p class="eyebrow">${cetaces.T.surtitre}</p>${plie ? "" : html`<h2 id="h-cetaces">${cetaces.T.titre}</h2>`}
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


/** A value measured on the map of /mer (a buoy, a tide gauge, a satellite's pass): the night of the counts, as every measure. */
export const RELEVE = COUNT_COLOR;
/** A value forecast or computed (the waves of a model, the next tide): the secondary text's grey, its figure in night. */
export const ESTIME = "#b4c6d8";

/**
 * The points of the coast on the map (the user, 23/12/2026: the temperature, the swell and the tide on the map, at a
 * glance): eight beaches of the 14, around the island, each with its water and its swell on one pill.
 */
export const POINTS_CARTE = ["Saint-Denis", "Saint-Benoît", "Plage du Tremblet", "Grande Anse", "Plage de Saint-Pierre", "Plage de L'Étang-Salé", "Saint-Leu", "Plage de Boucan-Canot"];

/** « 26,1° », « 26,1 °C »: a temperature to a tenth. */
const dixieme = (v: number) => fr(Math.round(v * 10) / 10);
/** The forecast swell's period, from its words (« période 12 s », « période moyenne 10 s »). */
const periodeDe = (words: string) => words.match(/période (?:moyenne )?(\d+) s/)?.[1];
/** « le 23/10 à 14:00 », a satellite's pass, or « moyenne du 23/10 ». */
const satelliteQuand = (b: { jour?: string; heure?: string }) => (b.heure ? `passage du satellite le ${localTime(new Date(b.heure)).replace(" ", " à ")}` : `moyenne du ${dayMonth(b.jour!)}`);

type Gauge = (typeof GAUGES)[number];

/**
 * The map at the top of /mer: at eight points of the coast the water seen by the satellite and the swell forecast, on a
 * pill of two colours; the buoys that measured lately; the tide at the two gauges, measured, and the next high or low
 * water, computed. Each value's time and source in its bubble; the legend tells a measure from an estimate.
 */
export function seaMap(d: SeaData | undefined, buoys: NonNullable<SeaData["bouees"]>, computed: NonNullable<ReturnType<typeof tidesAt>>[], fetchedAt?: Date): string {
  const beaches: Marker[] = (d?.plages ?? []).filter((b) => POINTS_CARTE.includes(resolvePlace(b.nom)?.lieu.nom ?? b.nom)).flatMap((b) => {
    const temp = b.valeur != null ? `${dixieme(b.valeur)}°` : "";
    const per = b.houle ? periodeDe(b.houle.maintenant) : undefined;
    const swell = b.houle ? `${fr(b.houle.hauteur_m)} m${per ? ` ${per} s` : ""}` : "";
    if (!temp && !swell) return [];
    // The bubble's value short, in big type; what each is and its time below (23/12/2026: the whole sentence in big type).
    const value = [temp && `${dixieme(b.valeur!)} °C`, swell && `houle ${fr(b.houle!.hauteur_m)} m`].filter(Boolean).join(" · ");
    const detail = [temp && `eau relevée par satellite, ${satelliteQuand(b)}`, swell && `houle prévue ${b.houle!.maintenant}, vers ${b.houle!.heure}${b.houle!.modele ? `, modèle ${b.houle!.modele}` : ""}`].filter(Boolean).join(" ; ");
    return [{ quiet: true, lon: b.lon, lat: b.lat, name: seaName(b.nom), label: temp, color: RELEVE, ...(swell ? { part: { label: swell, color: ESTIME, ink: RELEVE } } : {}), href: `#${anchorId("p", b.nom)}`, tip: { place: seaName(b.nom), value, detail } }];
  });
  const atBuoys: Marker[] = buoys.flatMap((b) => {
    const at = candhis.BOUEES.find((x) => x.nom === b.bouee);
    if (at?.lon == null || at.lat == null) return [];
    const temp = b.temperature_eau ? b.temperature_eau.replace("\u00a0°C", "°") : "";
    const swell = b.hauteur_significative ? `${b.hauteur_significative}${b.periode ? ` ${b.periode}` : ""}` : "";
    if (!temp && !swell) return [];
    const [jour, h] = b.mesuree_a.split(" ");
    const value = [b.temperature_eau, b.hauteur_significative && `houle ${b.hauteur_significative}`].filter(Boolean).join(" · ");
    const said = [swell && `houle de ${b.hauteur_significative}${b.venant ? ` ${b.venant}` : ""}${b.periode ? `, période ${b.periode}` : ""}${b.vague_max ? `, vagues jusqu'à ${b.vague_max}` : ""}`, temp && `mer à ${b.temperature_eau}`].filter(Boolean).join(" ; ");
    return [{ quiet: true, lon: at.lon, lat: at.lat, name: `Bouée de ${b.bouee}`, label: [temp, swell].filter(Boolean).join(" · "), color: RELEVE, href: `#${anchorId("b", b.bouee)}`, tip: { place: `Bouée de ${b.bouee}`, value, detail: `${said}, relevée le ${jour} à ${h}, ${candhis.SOURCE.attribution}` } }];
  });
  const tides: Marker[] = computed.flatMap((x) => {
    const g = (d?.maree ?? []).find((r) => r.maregraphe === x.nom);
    const lu = g && "hauteur_m" in g && g.hauteur_m != null && !("avertissement" in g && g.avertissement) ? g : undefined;
    const next = x.next.liste[0];
    if (!lu && !next) return [];
    const at = (x.gauge as Gauge);
    const hm = next?.heure.match(/\d\d:\d\d/)?.[0];
    const value = [lu && `${fr(lu.hauteur_m!)} m`, next && hm && `${next.type === "pleine mer" ? "PM" : "BM"} ${hm}`].filter(Boolean).join(" · ");
    const detail = [lu && `${lu.tendance === "étale" ? "mer étale" : `marée ${lu.tendance!}`}, mesurée le ${lu.heure_mesure!.replace(" ", " à ")} au marégraphe du SHOM`, next && `${next.type} ${next.heure} (${fr(next.hauteur_m)} m), calculée par rundata, pas la prédiction du SHOM`].filter(Boolean).join(" ; ");
    return [{ quiet: true, lon: at.lon, lat: at.lat, name: `Marée à ${x.nom}`, label: lu ? `${fr(lu.hauteur_m!)} m` : "", color: RELEVE, ...(next && hm ? { part: { label: `${next.type === "pleine mer" ? "PM" : "BM"} ${hm}`, color: ESTIME, ink: RELEVE } } : {}), href: "#h-maree", tip: { place: `Marégraphe ${x.nom}`, value, detail } }];
  });
  const keys = legende(
    [{ forme: "pastille", couleur: RELEVE, texte: "26°", dit: "relevé\u00a0: satellite, bouée, marégraphe" }, { forme: "pastille", couleur: ESTIME, encre: RELEVE, texte: "1\u00a0m", dit: "estimation\u00a0: houle prévue, marée calculée" }],
    echappe(`Touchez un point pour l'heure et la source de chaque valeur. PM, BM\u00a0: prochaine pleine ou basse mer.${fetchedAt ? ` Lu ${leAt(fetchedAt)}.` : ""}`),
  );
  // islandMap(), legende(): HTML the site writes itself.
  return html`<figure class="card mapcard mercarte">${brut(islandMap({ markers: [...beaches, ...atBuoys, ...tides], apart: true, listed: true, label: "Carte de La Réunion (974) : la température de la mer, la houle et la marée autour de l'île" }))}
${brut(BULLE)}
  <figcaption class="note">${brut(keys)}</figcaption></figure>`.texte;
}


/** The bubble of the point hovered, tapped or focused, filled and placed by the page's script (as on /meteo); hidden without it. */
const BULLE = `<a class="mtip" data-mtip hidden aria-hidden="true" tabindex="-1" href="#h-plages"><span class="mt-p"></span><b class="mt-v"></b><span class="mt-d"></span><span class="mt-go">Voir le détail →</span></a>`;

/** A block folded under the map (the user, 23/12/2026: « retire tout le texte superflu »), its title said in its summary. */
const plie = (id: string, titre: string, contenu: string) => html`<details class="card plus merplus"><summary><h2 id="${id}">${titre}</h2></summary>${brut(contenu)}</details>`.texte;

export function seaPage(origin: string, data: Cached<SeaData> | null, now = new Date(), alerte?: Alerte, reef?: Cached<coraux.Coraux> | null): string {
  const g = porte(alerte);
  const d = data?.value;
  const seen = d?.plages.filter((b) => b.valeur != null) ?? [];
  const day = seen.map((b) => b.jour!).sort().pop();
  const warm = seen.length ? seen.reduce((a, b) => (b.valeur! > a.valeur! ? b : a)) : undefined;
  const cool = seen.length ? seen.reduce((a, b) => (b.valeur! < a.valeur! ? b : a)) : undefined;
  // The buoys while recent at the view, the newest first, as the pill says « dernière mesure » (28/11/2026).
  const buoys = (d?.bouees ?? []).filter((b) => now.getTime() - b.t <= candhis.MESURE_MAX_HOURS * 3600_000).sort((a, b) => b.t - a.t);
  const latest = buoys[0];
  // The next tides: computed at the view, from the constants of the package, whatever the copy's age.
  const computed = GAUGES.map((x) => tidesAt(x, now, d?.maree ?? [], data?.fetchedAt)).filter((x) => !!x);

  // Beach by beach, folded: the water and the swell, each with its time; the buoys, said even when silent.
  const silent = (d?.courbes?.bouees ?? []).filter((c) => !buoys.some((b) => b.bouee === c.nom)).map((c) => {
    const last = Math.max(...Object.values(c.chiffres).map((x) => (typeof x?.le === "number" ? x.le : 0)));
    return last ? html`<li><span>Bouée de ${c.nom}</span> <b>—</b> <span>dernière mesure ${leQuand(last)}, plus rien depuis</span></li>` : "";
  });
  const nomsBouees = [...new Set([...buoys.map((b) => b.bouee), ...(d?.courbes?.bouees ?? []).map((b) => b.nom)])];
  const houleDite = nomsBouees.length
    ? `La houle est mesurée ${nomsBouees.length > 1 ? "aux bouées" : "à la bouée"} ${nomsBouees.map((n) => `de ${n}`).join(", ").replace(/, (de [^,]+)$/, " et $1")}, et prévue près des plages`
    : "La houle près des plages est une prévision";
  const plages = d
    // « Y aller » to a beach, not to the centre of a town listed for its coast (Saint-Denis, Le Port…). g.aller(): HTML the site writes itself.
    ? html`<ul class="seas">${buoys.map((b) => {
        const [jour, h] = b.mesuree_a.split(" ");
        return html`<li class="tgt" id="${anchorId("b", b.bouee)}"><span>Bouée de ${b.bouee}</span>${b.hauteur_significative ? html` <b>${thin(b.hauteur_significative)}</b>` : ""} <span>${[b.venant, b.periode && `période ${b.periode}`, b.vague_max && `vagues jusqu'à ${b.vague_max}`, b.temperature_eau && `mer à ${b.temperature_eau}`].filter(Boolean).join(", ")}, relevée le ${jour} à ${h}</span></li>`;
      })}${silent}${d.plages.map((b) => html`<li class="tgt" id="${anchorId("p", b.nom)}"><span>${seaName(b.nom)}</span>${
        b.valeur != null
          ? html` <b>${thin(deg(b.valeur))}</b> <span>le ${dayMonth(b.jour!)}${b.heure ? ` à ${localTime(new Date(b.heure)).split(" ")[1]}` : ""}, à ${fr(b.distance_km!)} km, par satellite</span>`
          : html` <b>—</b> <span>pas de mesure (nuages)</span>`}${
        b.houle ? html` <span>houle prévue ${thin(`${fr(b.houle.hauteur_m)} m`)} vers ${b.houle.heure}, jusqu'à ${thin(b.houle.max)} ${b.houle.max_jour}</span>${b.houle.modele ? html` <span>modèle ${b.houle.modele}</span>` : ""}` : ""}<a href="/meteo/${slugify(b.commune)}">Météo ${b.commune} →</a>${
        resolvePlace(b.nom)?.lieu.type === "commune" ? "" : brut(g.aller({ nom: seaName(b.nom), lat: b.lat, lon: b.lon }, "baignade"))}</li>`)}</ul>
  <p class="note">${seen.length ? `${seaMeasure(seen)} ` : ""}${houleDite}, au large ; dans le lagon et derrière le récif, les vagues sont bien plus petites.</p>`.texte
    : loading("Les mesures", "card");

  // The tides, folded, in full: each gauge measured with its last high and low waters, then the next ones computed, with
  // what the computation is worth and where it holds.
  const coming = computed.length
    ? html`<h3>Les prochaines marées : un calcul, pas la prédiction du SHOM</h3>
  <ul class="seas">${computed.map((x) => html`<li><span>${x.nom}</span> ${
      x.next.liste.map((e, i) => (i === 0 ? html`<b>${e.type} ${e.heure}</b> <span>${thin(`${fr(e.hauteur_m)} m`)}${"note" in e ? ", marée faible : heure plus incertaine" : ""}</span>` : html` <span>${e.type} ${e.heure} (${thin(`${fr(e.hauteur_m)} m`)}${"note" in e ? ", marée faible : heure plus incertaine" : ""})</span>`))}</li>`)}</ul>
  <p class="note">${TIDE_LABEL.replace(/^c/, "C")} : analyse harmonique de plusieurs années de mesures de ces deux marégraphes ; heures à environ ${computed.map((x) => `${x.minutes} min près ${a(x.gauge.commune)}`).join(", ")}, hauteurs à environ 5 cm près ; pas de coefficient. La marée est faible à La Réunion (20 à 80 cm) : utile pour le lagon, la pêche à pied ou la mise à l'eau, pas pour la navigation. ${brut(adressesCoupables(TIDE_CITATION))}</p>
  <p class="note">Ces heures valent près des deux marégraphes, à ${NEAR_KM} km au plus. Plus loin sur la côte, la marée arrive à une autre heure : horaires officiels du SHOM pour ${["Saint-Leu", "Saint-Pierre"].map((c, i) => html`${i ? " et " : ""}<a href="${lienSur(shomPort(c)!)}">${c}</a>`)}.</p>`
    : "";
  const maree = computed.length || d?.maree?.length
    ? html`<ul class="seas">${(d?.maree ?? []).map((r) => html`<li><span>${r.maregraphe}</span> ${
        "hauteur_m" in r && r.hauteur_m != null
          ? html`<b>${thin(`${fr(r.hauteur_m)} m`)}</b> <span>${r.tendance === "étale" ? "mer étale" : `marée ${r.tendance!}`}, mesurée ${leJour(r.heure_mesure!)}</span>${
            r.derniers_extremes!.slice().reverse().map((e) => html` <span>${e.type} vers ${e.heure} (${fr(e.hauteur_m)} m)</span>`)}${
            "avertissement" in r && r.avertissement ? html` <span>pas de mesure depuis ${r.age_texte!.replace(/^il y a /, "")}</span>` : ""}`
          : html`<b>—</b> <span>marégraphe muet pour le moment</span>`}</li>`)}</ul>
  ${coming}`.texte
    : "";

  const title = "Mer : houle, température de l'eau, marée · La Réunion (974)";
  const waves = d?.plages.filter((b) => b.houle) ?? [];
  const top = waves.length ? waves.reduce((a, b) => (b.houle!.hauteur_m > a.houle!.hauteur_m ? b : a)) : undefined;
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

  // The safety lines, one each (the user, 23/12/2026): the shark rule when in force, the flags, the waves' vigilance.
  // say(): the rule's text escaped, with its no-break spaces.
  const rule = regleCourte(now);
  const securite = html`<ul class="plain mersecu">${rule ? html`<li>${brut(say(rule))} <a href="#h-requin">${REQUIN.lien} →</a></li>` : ""}<li>${brut(say(REQUIN.drapeaux))}</li><li>Vagues-submersion\u00a0: <a href="/vigilance">la vigilance de Météo-France →</a></li></ul>`;

  // seaMap(), webcamsSection(): HTML the site writes itself.
  const band = html`<div class="wrap"><nav class="crumbs" aria-label="Fil d'Ariane"><ol><li><a href="/">${SITE}</a></li><li aria-current="page">Mer</li></ol></nav></div>
<div class="wrap intro solo">
  <div class="pitch">
    <p class="pill">${latest ? `Dernière mesure des bouées · ${latest.mesuree_a.replace(" ", " à ")}` : `Mesure satellite${day ? ` · ${lesJours(seen.map((b) => b.jour!)).replace(/^(le|les|du) /, "")}` : ""}`}</p>
    <h1>La mer à La Réunion\u00a0: température, houle et marée</h1>
    ${d ? brut(seaMap(d, buoys, computed, data!.fetchedAt)) : brut(loading("Les mesures de la mer"))}
    ${securite}
    ${brut(webcamsSection())}
  </div>
</div>`;
  // plie(), courbesSection(), satelliteSection(), reefSection(), whaleSection(), credits(), connector(): HTML the site
  // writes itself, each escaping what it reads.
  const body = html`${brut(plie("h-plages", "Plage par plage, et les bouées", plages))}
${maree ? brut(plie("h-maree", "La marée en ce moment", maree)) : ""}
${brut(plie("h-courbes-mer", "Les courbes des bouées et du satellite", courbesSection(d?.courbes, now) + satelliteSection(d?.courbes)))}
${brut(plie("h-requin", REQUIN.h2, bathingBody(now, undefined, g)))}
${reef !== undefined ? brut(plie("h-coraux", coraux.TITRE, reefSection(reef, true))) : ""}
${brut(plie("h-cetaces", cetaces.T.titre, whaleSection(now, true)))}
${brut(g.feuille)}
<p class="lead"><a href="/mer/historique">L'histoire de la mer, ses records →</a> · <a href="/peche">Pêche de loisir →</a> · <a href="${BAIGNADE}">Baignade et requins →</a></p>
<p class="note" id="h-ia">Votre assistant IA lit ces mesures avec leur heure (outil <code>${brut(coupable("temperature_mer"))}</code>), gratuit, sans compte\u00a0: <a href="/mcp#h-brancher">le brancher →</a></p>
${d ? html`<p class="sources">Sources\u00a0: ${brut(credits(d.sources))}. Requins\u00a0: ${REQUIN.source.replace(/^Source : /, "")}.</p>` : ""}`;
  return layout(origin, { title, description, path: "/mer", jsonld, alerte }, band.texte, g.ligne + body.texte);
}
