/**
 * The home page: what rundata.re is, the island right now (one tile per category, from each category page's last
 * copy), how to add the connector to an assistant, and the page of each commune.
 */
import { alerteVolcan, homeCard, volcanBanner } from "./volcan-alerte.js";
import type { Cached } from "../cache.js";
import type * as mf from "../providers/vigilance.js";
import { PATH as A_PROPOS, QUI } from "./a-propos.js";
import icons from "./icons.json" with { type: "json" };
import { byUse, CATEGORIES, LIENS_SORTIR, type Category, type Urgent } from "./categories.js";
import type { ActualitesAnswer, AgendaAnswer, AirAnswer, Alerte, BusData, CalendrierAnswer, CruesAnswer, ElectriciteAnswer, HomeData, VelosAnswer, VolcanAnswer, BornesAnswer, CoupuresAnswer, EauAnswer, SecheresseAnswer, SentiersAnswer, SportAnswer, CyclonesAnswer, HistoriqueAnswer, TraficAnswer } from "./data.js";
import { actualitesLive, atDay, bornesLive, coupable, feuxLive, busLive, coupuresLive, daeLive, eauLive, secheresseLive, randonneesLive, electriciteLive, velosLive, saidNow, soulignesCoupables, stillToCome } from "./domains.js";
import { imageLinks, volcanLive } from "./volcan.js";
import { airLive } from "./air.js";
import { sportLive } from "./sport.js";
import { calendrierLive } from "./calendrier.js";
import { cruesLive, floodRaised } from "./crues.js";
import { traficLive } from "./trafic.js";
import { cyclonesLive } from "./cyclones.js";
import { historiqueLive } from "./historique.js";
import { agendaLive } from "./agenda.js";
import type { InfoRow } from "../tools/actualites.js";
import { a, de, enGrand } from "../tools/format.js";
import { enImagesApres, enImagesLuesAilleurs, jusquALecture, NON_ANNONCEE } from "../tools/volcan.js";
import { libelle } from "../tools/volcan-acces.js";
import { enfantsLive } from "./enfants.js";
import { antennesLive } from "./antennes.js";
import { emploiLive, type EmploiAnswer } from "./emploi.js";
import { marchesLive, type MarchesAnswer } from "./marches-publics.js";
import { pecheLive } from "./peche.js";
import { esc, fenetre, islandMap, type Marker } from "./map.js";
import { brut, href as lienSur, html, type Html } from "./html.js";
import { script } from "./scripts-declares.js";
import { accueilCarte } from "./accueil-carte.js";
import { casse } from "../tools/casse.js";
import {
  ask,
  chip,
  coldest,
  connector,
  COPIED,
  copies,
  DATAGOUV_REUSE,
  deg,
  followed,
  GLAMA,
  icon,
  layout,
  type Live,
  leAt,
  leDeA,
  leJour,
  lienAdresse,
  LOBEHUB,
  merLive,
  meteoLive,
  apresNom,
  metres,
  nomDitAltitude,
  since,
  placeLinks,
  shortName,
  stationId,
  SITE,
  thin,
  vigilanceLive,
  windText,
  withTemp,
  champ,
} from "./pages.js";
import { ACCUEIL, NOTE_ACCUEIL } from "../providers/accueils-medias.js";

/** The last copy of each category page, as the home page found it; null or missing when there is none yet. */
export interface HomeLive {
  meteo: Cached<HomeData> | null;
  vigilance?: Cached<mf.Vigilance> | null;
  volcan?: Cached<VolcanAnswer> | null;
  air?: Cached<AirAnswer> | null;
  electricite?: Cached<ElectriciteAnswer> | null;
  calendrier?: Cached<CalendrierAnswer> | null;
  bus?: Cached<BusData> | null;
  trafic?: Cached<TraficAnswer> | null;
  velos?: Cached<VelosAnswer> | null;
  bornes?: Cached<BornesAnswer> | null;
  eau?: Cached<EauAnswer> | null;
  sentiers?: Cached<SentiersAnswer> | null;
  secheresse?: Cached<SecheresseAnswer> | null;
  coupures?: Cached<CoupuresAnswer> | null;
  sport?: Cached<SportAnswer> | null;
  cyclones?: Cached<CyclonesAnswer> | null;
  historique?: Cached<HistoriqueAnswer> | null;
  agenda?: Cached<AgendaAnswer> | null;
  actualites?: Cached<ActualitesAnswer> | null;
  crues?: Cached<CruesAnswer> | null;
  emploi?: Cached<EmploiAnswer> | null;
  marches?: Cached<MarchesAnswer> | null;
}

function lives(h: HomeLive | null, now: Date): Record<string, Live | undefined> {
  return {
    meteo: meteoLive(h?.meteo ?? null, now),
    vigilance: vigilanceLive(h?.vigilance ?? null, now),
    crues: cruesLive(h?.crues ?? null, now),
    mer: merLive(h?.meteo ?? null, now),
    volcan: volcanLive(h?.volcan ?? null, now),
    bus: busLive(h?.bus ?? null, now),
    trafic: traficLive(h?.trafic ?? null),
    velos: velosLive(h?.velos ?? null, now),
    bornes: bornesLive(h?.bornes ?? null, now),
    eau: eauLive(h?.eau ?? null, now),
    sentiers: randonneesLive(h?.sentiers ?? null),
    secheresse: secheresseLive(h?.secheresse ?? null),
    coupures: coupuresLive(h?.coupures ?? null),
    sport: sportLive(h?.sport ?? null),
    cyclones: cyclonesLive(h?.cyclones ?? null),
    historique: historiqueLive(h?.historique ?? null, now),
    agenda: agendaLive(h?.agenda ?? null, now),
    actualites: actualitesLive(h?.actualites ?? null),
    air: airLive(h?.air ?? null, now),
    electricite: electriciteLive(h?.electricite ?? null, now),
    calendrier: calendrierLive(h?.calendrier ?? null, now),
    // The bundled places: always there, nothing to fetch. The playgrounds, parks and pools first, not the most numerous
    // (the skateparks and city stadiums).
    enfants: enfantsLive(undefined, ["aire_de_jeux", "parc", "piscine"]),
    dae: daeLive(),
    feux: feuxLive(h?.sentiers ?? null),
    // From the decrees and the ANFR's files bundled with the server: nothing read.
    peche: pecheLive(now),
    antennes: antennesLive(),
    // Their page's copy, rebuilt from the scheduled event's copy in KV, never from their site.
    emploi: emploiLive(h?.emploi ?? null),
    marches: marchesLive(h?.marches ?? null),
  };
}

/** The buttons that send the question to an assistant, with no connector: on /mcp. */
export function askHome(origin: string): string {
  const url = `${origin}/`;
  return ask(`Kwélafé La Rényon astèr ? Gèt si ${url} é di amwin lo tan, lo volkan é lo kouran.`,
    `Que se passe-t-il en ce moment à La Réunion ? Lis ${url} et résume-moi la météo, la vigilance, le volcan, l'électricité, l'air et les bus, avec l'heure des données.`);
}

interface Demo {
  question: string;
  call: string;
  answer: string;
}

/**
 * The temperatures of the home page, on its map and in its sample exchange: Météo-France's stations and the airports'
 * only, as before MétéoR-OI's were added to the weather (09/11/2026). Its 38 stations crowded the island here, and
 * neither the map's bubbles nor the exchange carry their credit. /meteo, the communes' pages and the connector keep them.
 */
const homeStations = (h: HomeLive | null) => withTemp(h?.meteo ?? null).filter((s) => s.source === "meteofrance" || s.source === "metar");

/** Sample exchanges, each answered with the data of the moment: what the connector changes, shown. */
export function demos(h: HomeLive | null, now: Date): Demo[] {
  const out: Demo[] = [];
  const l = homeStations(h);
  if (l.length) {
    // The coldest station, in the Hauts: the answer a model could not give from memory.
    const s = coldest(l);
    const where = shortName(s.nom);
    const by = s.source === "meteofrance" ? "la station Météo-France" : s.source === "metar" ? "la station de l'aéroport" : "la station";
    out.push({
      question: html`Il fait combien ${a(where)} en ce moment ?`.texte,
      call: html`meteo_actuelle(lieu: "${where}")`.texte,
      // The site's own words, written as they are: « l'aéroport » keeps its apostrophe.
      answer: html`${[
        // A name that carries its altitude (« Bois-de-Nèfles (350 m) ») is not followed by it again.
        html`${thin(deg(s.temperature!))}, mesurés ${leAt(s.time)} (${brut(since(s.time, now))}) par ${brut(by)} ${s.nom}`,
        html`${nomDitAltitude(s.nom) ? "" : html`, à ${metres(s.altitude_m)} d'altitude`}.${windText(s) ? html` ${thin(windText(s)!.replace(/^vent/, "Vent"))}.` : ""}`,
      ]}`.texte,
    });
  }
  const e = h?.volcan?.value.etat;
  if (e) {
    const q = typeof h!.volcan!.value.seismes === "object" ? h!.volcan!.value.seismes : undefined;
    const p0 = Array.isArray(h!.volcan!.value.publications_ovpf) ? h!.volcan!.value.publications_ovpf[0] : undefined;
    out.push({
      question: "Le volcan est en éruption ?",
      call: "volcan_seismes()",
      // In alert, never « pas encore » on our word: what the texts read say, then the level in the plan's words.
      answer: html`${[
        !e.eruption_en_cours && /^Alerte/.test(e.niveau_orsec)
          ? html`${NON_ANNONCEE}${e.image_ovpf_plus_recente && p0?.lien ? html` ${(p0.texte_lu_dans_l_image ? enImagesLuesAilleurs : enImagesApres)(...(p0.date.split(" ") as [string, string]))} : ${brut(imageLinks(p0.lien))}.` : ""} Le volcan est en ${e.niveau_orsec.toLowerCase()}${libelle(e.niveau_orsec) ? html` : « ${libelle(e.niveau_orsec)!} » (dispositif ORSEC Volcan)` : ""}.`
          : e.eruption_en_cours
          ? html`Oui, le Piton de la Fournaise est en éruption (niveau ORSEC : ${e.niveau_orsec}).`
          // What the texts read say, with when, never « Non » on our word nor pitonlive's.
          : html`Pas d'éruption annoncée par l'OVPF ni par la préfecture dans les textes lus par rundata.re (${leAt(h!.volcan!.fetchedAt)}).${e.niveau_inconnu ? "" : html` Niveau ORSEC : ${e.niveau_orsec}.`}`,
        q ? html` L'observatoire a localisé ${q.sous_le_volcan["7_jours"]} séisme${q.sous_le_volcan["7_jours"] > 1 ? "s" : ""} sous le volcan en 7 jours${q.lus_jusqu_au ? html`, ${jusquALecture(q.lus_jusqu_au)}` : ""}.` : "",
      ]}`.texte,
    });
  }
  const bus = h?.bus;
  const next = bus?.value.gares.map((g) => ({ g, left: stillToCome(g.departs, bus.fetchedAt, now) })).find(({ left }) => left.length >= 2);
  if (next) {
    const { g } = next;
    const [a, b] = next.left.map(({ x, at }) => ({ ...x, heure: atDay(saidNow(x.heure, at, now)) }));
    out.push({
      question: html`Le prochain bus à la gare ${de(g.commune)} ?`.texte,
      call: html`transports(arret: "gare routière ${g.commune}")`.texte,
      answer: html`Ligne ${a.ligne} vers ${casse(a.direction)} ${a.heure}, puis ligne ${b.ligne} vers ${casse(b.direction)} ${b.heure} (${a.reseau}${b.reseau !== a.reseau ? html`, ${b.reseau}` : ""}), d'après les horaires publiés.`.texte,
    });
  }
  const p = h?.electricite?.value.production;
  if (p) {
    const top = [...p.parts].sort((x, y) => y.mw - x.mw).slice(0, 2);
    out.push({
      question: "L'électricité vient d'où en ce moment ?",
      call: "electricite()",
      answer: html`${[
        html`${Math.round(p.renouvelable_pct)}\u202f% de sources renouvelables, sur ${Math.round(p.total_mw)} MW produits ${leJour(p.heure_mesure)}. `,
        html`En tête : ${top.map((x, i) => html`${i ? " et " : ""}${x.filiere.split(" (")[0]} (${Math.round(x.part_pct)}\u202f%)`)}, d'après EDF.`,
      ]}`.texte,
    });
  }
  return out;
}

/** One exchange, a different one every five minutes. */
function chatDemo(h: HomeLive | null, now: Date): Html {
  const all = demos(h, now);
  const d = all.length
    ? all[Math.floor(now.getTime() / 300_000) % all.length]
    : { question: "Le prochain bus à la gare de Saint-Pierre ?", call: `transports(arret: "gare routière Saint-Pierre")`, answer: "Il va chercher la donnée publique du moment, avec son heure et sa source, au lieu de répondre de mémoire." };
  // The exchange is written as HTML already, escaped by `demos`.
  return html`<figure class="chat" aria-label="Exemple de conversation avec le connecteur">
    <p class="who"><span class="dot"></span>Exemple, avec les données de maintenant</p>
    <p class="bubble me">${brut(d.question)}</p>
    <p class="call">↳ ${brut(soulignesCoupables(d.call))}</p>
    <p class="bubble ai">${brut(d.answer)}</p>
  </figure>`;
}

/** The time of day in La Réunion (UTC+4), for the sky of the hero. */
export function sky(now: Date): "nuit" | "aube" | "jour" | "soir" {
  const h = (now.getUTCHours() + 4) % 24;
  return h < 5 || h >= 19 ? "nuit" : h < 7 ? "aube" : h < 17 ? "jour" : "soir";
}

/**
 * The island with the temperatures measured now, as on the weather page: the home page's map when none of its subjects
 * has a value (accueil-carte.ts).
 */
function heroMap(h: HomeLive | null): Html {
  const l = homeStations(h);
  // The times of the temperatures shown, not the latest of every station read (a beacon at 14:05 for temperatures of
  // 13:48 to 14:00, 04/11/2026), with their day: « le 05/11 à 14:00 », or « le 05/11 de 13:48 à 14:00 ».
  const times = l.map((s) => s.time).sort();
  const [first, at] = [times[0], times[times.length - 1]];
  const when = at ? leDeA(first, at) : "";
  // Each temperature leads to its station's row on the weather page; its bubble says the station, its altitude, the
  // value to the tenth as measured, and when and by whom.
  const by = (s: { source: string }) => (s.source === "meteofrance" ? " par Météo-France" : s.source === "metar" ? " par la station de l'aéroport" : "");
  const markers: Marker[] = l.map((s) => ({
    lon: s.lon, lat: s.lat, label: `${Math.round(s.temperature!)}°`, say: `${Math.round(s.temperature!)} °C`, name: shortName(s.nom),
    color: chip(s.temperature!), round: true, href: `/meteo#${stationId(s.nom)}`,
    tip: { place: `${shortName(s.nom)}${apresNom(s.nom, s.altitude_m)}`, value: thin(deg(s.temperature!)), detail: `mesurée ${leAt(s.time)}${by(s)}` },
  }));
  // The bubble of the marker hovered, tapped or focused, filled and placed by the page's script; hidden without it.
  const bubble = html`<a class="mtip" data-mtip hidden aria-hidden="true" tabindex="-1" href="/meteo"><span class="mt-p"></span><b class="mt-v"></b><span class="mt-d"></span><span class="mt-go">Voir le détail →</span></a>`;
  return html`${[
    html`<figure class="hero-map">${brut(islandMap({ markers, relief: true, label: `Carte de La Réunion (974)${when ? ` avec les températures mesurées ${when}` : ""}` }))}${bubble}`,
    html`<figcaption>${when ? html`<span class="dot"></span>Températures mesurées ${when} · <a href="/meteo">toutes les stations →</a>` : "Les stations publient toutes les 6 minutes."}</figcaption></figure>`,
  ]}`;
}

function tile(c: Category, l: Live | undefined, odd = false, large = false): string {
  const name = c.path ? `<h3><a href="${c.path}">${esc(c.nom)}</a></h3>` : `<h3>${esc(c.nom)}</h3>`;
  const now = l?.vide
    ? `<p class="td all">${l.detail}</p>`
    : l
    ? `<p class="tv">${enGrand(l.valeur)}</p><p class="td${l.entier ? " all" : ""}">${l.detail}</p>`
    : c.exemple
      ? `<p class="tq">« ${esc(c.exemple)} »</p>`
      // No copy at all: the read is under way (a copy with nothing to show says so, `vide`).
      : `<p class="td all">Se met à jour : rechargez la page dans quelques secondes.</p>`;
  const more = c.path ? `<span class="go" aria-hidden="true">→</span>` : "";
  const foot = c.path ? (c.key === "agenda" ? `<p class="tl">${LIENS_SORTIR}</p>` : "") : `<a class="tl" href="#assistant">Demandez à votre IA →</a>`;
  return `<li class="tile k-${c.key}${c.path ? "" : " wide"}${odd ? " odd" : ""}${large ? " large" : ""}"><div class="th"><span class="kb">${icon(c.icon)}</span>${name}${more}</div>${now}` +
    `<p class="ta">${esc(c.about)}</p>${foot}</li>`;
}

// On a phone the tiles go two by two: an odd one out at the end of those with a page takes the whole row.
const PAGED = CATEGORIES.filter((c) => c.path).length;

/**
 * Each tile's place on a phone's two columns: a long one (`large`, the vigilance with many zones) takes the whole row
 * when it starts one (it is first while in force), and the odd one out at the end of those with a page is counted after
 * it, so that no tile is left beside a hole.
 */
function phoneRows(all: Category[], live: Record<string, Live | undefined>): { c: Category; odd: boolean; large: boolean }[] {
  let slots = 0;
  const rows = all.map((c, i) => {
    const large = i < PAGED && !!live[c.key]?.large && slots % 2 === 0;
    if (i < PAGED) slots += large ? 2 : 1;
    return { c, odd: false, large };
  });
  if (slots % 2 === 1 && PAGED && !rows[PAGED - 1].large) rows[PAGED - 1].odd = true;
  return rows;
}

const NOW_MAX = 5;
const NOW_HOURS = 6;
/** Lines of the live blogs at most, so that a busy one leaves room for the headlines. */
const NOW_LIVE = 3;

const newest = (x: { publie: string }, y: { publie: string }) => (x.publie < y.publie ? 1 : x.publie > y.publie ? -1 : 0);

/**
 * The island's newest news, above the tiles: the live blogs first, three lines at most, then the latest headlines (the
 * user, 29/10/2026: « il faut qu'on garde tout ce qui est en direct sur la Réunion, pas juste routes et mobilisations »).
 * One story told by several media is one headline already (providers/actualites.ts `merge`). In the colours of an
 * alert on a day of mobilisation or of a live blog only (`chaud`).
 */
function happening(h: HomeLive | null, now: Date): Html | "" {
  const d = h?.actualites?.value;
  if (!d) return "";
  const since = new Date(now.getTime() - NOW_HOURS * 3600_000).toISOString();
  // Known to the minute only (`il_y_a`): Le Quotidien's « il y a 4 heures », or its day alone, put at the time of the
  // read, would come first with a time it never gave.
  const recent = (rows: InfoRow[]) => rows.filter((r) => r.il_y_a && r.publie >= since).sort(newest);
  const live = recent(d.en_direct);
  // More entries than lines: the last line of the live blogs leads to the live blog of the first entry left out.
  const more = live.length > NOW_LIVE ? live[NOW_LIVE - 1] : undefined;
  const shown = more ? live.slice(0, NOW_LIVE - 1) : live;
  const news = recent(d.infos).slice(0, NOW_MAX - (more ? NOW_LIVE : shown.length));
  if (!shown.length && !news.length) return "";
  const link = (r: InfoRow, text: string) => html`<a href="${lienSur(r.lien)}" rel="noopener"${brut(fenetre(r.lien))}>${text}</a>`;
  const line = (r: InfoRow) =>
    html`<li><b>${leAt(r.publie)}</b> ${link(r, r.titre)} <span class="note">${r.media}${r.communes?.length ? html` · ${r.communes.join(", ")}` : ""}${ACCUEIL[r.media] === r.lien ? html` · ${NOTE_ACCUEIL[r.media]}` : ""}</span></li>`;
  // Not how many are left: the copy keeps twelve entries of the day only (data.ts `buildActualites`).
  const follow = more ? html`<li><b>${leAt(more.publie)}</b> ${link(more, "Toutes les entrées du direct")} <span class="note">${more.media}</span></li>` : "";
  return html`${[
    html`<div class="card${d.chaud ? " warn" : ""} now-news"><h3>${brut(icon("news"))} En ce moment sur l'île</h3><ul class="plain">${shown.map(line)}${follow}${news.map(line)}</ul>`,
    html`<p class="note"><a href="/actualites">Toute l'actualité, commune par commune →</a></p></div>`,
  ]}`;
}

function tiles(live: Record<string, Live | undefined>, u: Urgent, news: Html | "" = ""): Html {
  // In the order of the menu, but the traffic, a quiet vigilance and a quiet volcano at the end, before the sea and the
  // buses; those without a page after them all, but one that is there only for /chiffres (`horsAccueil`). The tiles stay
  // written as strings, escaped by `tile`.
  const all = [...byUse(CATEGORIES.filter((c) => c.path), u, true), ...CATEGORIES.filter((c) => !c.path && !c.horsAccueil)];
  return html`<section id="en-ce-moment" class="loin" aria-labelledby="h-ile">
  <div class="sec-h"><p class="eyebrow">En direct</p>
    <h2 id="h-ile">L'île en ce moment</h2>
    <p>Une page par sujet, mise à jour en continu. Chaque donnée vient d'un organisme public ou d'un projet ouvert, avec son heure et sa source.</p></div>
  ${news}
  <ul class="tiles" aria-label="Catégories">${phoneRows(all, live).map(({ c, odd, large }) => brut(tile(c, live[c.key], odd, large)))}</ul>
</section>`;
}

/**
 * What the connector does, shown with an exchange of the moment, and the way to /mcp, which keeps the buttons, the steps
 * assistant by assistant and the plans: the whole of it here made a quarter of the home page (559 words, UX review of
 * 23/12/2026). The hero's « Brancher mon IA » leads to /mcp too; the tiles' « Demandez à votre IA », to this card.
 */
function assistant(h: HomeLive | null, now: Date): Html {
  return html`<section id="assistant" class="loin" aria-labelledby="h-assistant">
  <div class="sec-h"><p class="eyebrow">Comment ça marche</p>
    <h2 id="h-assistant">Branché en 2 minutes, gratuit, sans compte</h2>
    <p>Le connecteur suit le protocole ouvert MCP (Model Context Protocol), compris par la plupart des assistants IA. Il ne reçoit que la question posée à l'outil, par exemple «\u00a0Saint-Paul\u00a0», jamais votre conversation.</p></div>
  <div class="duo">${chatDemo(h, now)}<div class="card ia-carte"><p>Ajoutez l'adresse du connecteur à ChatGPT, Claude ou Le Chat : votre IA lira les données de La Réunion en direct.</p><p class="ia-suite"><a href="/mcp">Brancher mon IA →</a></p></div></div>
</section>`;
}

/**
 * The three steps to plug the connector, assistant by assistant, on /mcp. Claude's tab sends to
 * its directory's card first; /mcp adds the other way, with the address (`custom`), as its Claude card does.
 */
export function connectSteps(origin: string): string {
  return html`<ol class="steps">
    <li class="card step"><span class="num">1</span><h3>Copiez l'adresse</h3>${brut(connector(origin, "mcp-url"))}</li>
    <li class="card step"><span class="num">2</span><h3>Ajoutez-la à votre assistant</h3>
      <div class="tabs">
        <input type="radio" name="app" id="app-chatgpt" checked><label for="app-chatgpt">ChatGPT</label>
        <input type="radio" name="app" id="app-claude"><label for="app-claude">Claude</label>
        <input type="radio" name="app" id="app-gemini"><label for="app-gemini">Gemini</label>
        <input type="radio" name="app" id="app-meta"><label for="app-meta">Meta AI</label>
        <input type="radio" name="app" id="app-lechat"><label for="app-lechat">Le Chat</label>
        <input type="radio" name="app" id="app-local"><label for="app-local">Autres</label>
        <div class="tab t-chatgpt"><p><b>Sur un ordinateur</b>, sur chatgpt.com (le menu n'est pas dans l'appli) : ouvrez <b>Plugins</b> dans le menu de gauche (ou ${brut(lienAdresse("https://chatgpt.com/plugins", "chatgpt.com/plugins", copies(`${origin}/mcp`, "Adresse du connecteur copiée : collez-la dans le champ URL du serveur.", "Copiez l'adresse avec le bouton de l'étape 1.")))}), cliquez sur <b>Ajouter</b> en haut à droite, puis <b>Ajouter un serveur MCP personnalisé</b>.</p>${brut(COPIED)}
        <p>Nom : <b>rundata.re</b>. Connexion : <b>URL du serveur</b>, collez l'adresse. Authentification : remplacez <b>OAuth</b>, proposé par défaut, par <b>aucune authentification</b>. Cochez <b>Je comprends et souhaite continuer</b>, créez le plugin, puis installez-le. Un message rouge sur OAuth peut rester affiché : il n'empêche pas de continuer.</p>
        <p>Ensuite, dans une conversation (appli comprise), nommez rundata.re dans la question, par exemple <b>« Avec rundata.re : il fait combien à Cilaos en ce moment ? »</b>, ou tapez <b>@</b> et choisissez rundata.re. Sinon, ChatGPT peut répondre avec sa propre météo, sans station ni heure de mesure. Testé avec l'offre ChatGPT Go. Si le menu Plugins n'apparaît pas sur votre compte, utilisez les boutons « Domann out IA » plus haut.</p>
        <p><b>Des outils manquent ?</b> ChatGPT garde la liste d'outils du jour où vous avez ajouté le connecteur. Sur chatgpt.com (pas dans l'appli), ouvrez <b>Paramètres → Intégrations → Plugins</b>, cliquez sur rundata.re, puis, en bas, dans <b>Gérer l'application</b>, sur <b>Actualiser les outils</b>, et commencez une nouvelle conversation. Pas de bouton ? Sur la même page, <b>Supprimer l'application</b> (ou <b>Désinstaller</b> en haut), puis ajoutez-la de nouveau. Dans un espace Business ou Enterprise, c'est l'administrateur qui actualise dans les réglages de l'espace, puis coche les nouveaux outils.</p></div>
        <div class="tab t-claude"><p><b>Toutes les offres, y compris la gratuite.</b> rundata.re est disponible dans l'annuaire des connecteurs de Claude : ouvrez <a href="https://claude.ai/directory/rundata-re">sa fiche</a>, puis <b>Connecter</b>. Il marche ensuite aussi dans l'appli iPhone et Android.</p><p><b>Autre façon :</b> <b>Personnaliser → Connecteurs → + → Ajouter un connecteur personnalisé</b>, avec l'adresse ci-dessus (sur l'offre gratuite, un seul connecteur personnalisé).</p></div>
        <div class="tab t-gemini"><p><b>Aux États-Unis seulement, pour l'instant.</b> Google ouvre les applications personnalisées de Gemini aux personnes de 18 ans et plus, connectées avec un compte Google personnel (pas un compte professionnel ou scolaire), avec l'historique de Gemini activé et Gemini en anglais. Si votre compte y a droit : dans un navigateur, sur gemini.google.com (l'ajout ne se fait pas dans l'appli), ouvrez <b>Settings → Connected Apps</b>, cliquez sur <b>Add a custom app</b>, collez l'adresse, puis <b>Next</b>. Ensuite, dans une conversation, sur le web comme dans l'appli Gemini, tapez <b>@</b> et choisissez rundata.re. Nous n'avons pas pu l'essayer nous-mêmes.</p></div>
        <div class="tab t-meta"><p>Meta AI (WhatsApp, Messenger, Instagram) ne permet pas encore d'ajouter un connecteur. En attendant, envoyez-lui le lien de la page de votre commune, par exemple <b>rundata.re/meteo/saint-denis</b>, ou ouvrez-la directement : elle se met à jour en continu, chaque donnée avec son heure et sa source.</p></div>
        <div class="tab t-lechat"><p>Dans <a href="https://chat.mistral.ai/">Le Chat</a> de Mistral : <b>Connecteurs → Ajouter un connecteur → MCP personnalisé</b>, puis collez l'adresse.</p></div>
        <div class="tab t-local"><p>Claude Desktop, Cursor, VS Code et autres logiciels compatibles MCP : collez l'adresse comme serveur distant (HTTP).</p></div>
      </div></li>
    <li class="card step"><span class="num">3</span><h3>Posez votre question</h3>
      <ul class="qs"><li>Le prochain bus à la gare de Saint-Pierre ?</li><li>Il fait quelle température à l'Hermitage ?</li>
      <li>Le volcan est en éruption ?</li><li>La mairie de Saint-Paul est ouverte ?</li></ul></li>
  </ol>`.texte;
}

/**
 * Before the sections under the hero: until the page has loaded, they are drawn only when they near the screen (style.ts),
 * so the hero's map is drawn sooner; then, after the frame that follows the load, <html data-dessine> draws them all. Their
 * reserved heights are in px, so wrong as soon as the text grows: a jump to an anchor, a search or a scroll put back by the
 * browser would land far from its target (12 000 px below, with the text at 200 %). A visit that arrives at an anchor
 * (/#communes), a reload and a return draw them all at once, since the browser puts the page at its place while it loads.
 */
export const LOIN_SCRIPT =
  `(()=>{const r=document.documentElement,f=()=>{r.dataset.dessine=""},n=performance.getEntriesByType?performance.getEntriesByType("navigation")[0]:null;` +
  `if(location.hash||n&&(n.type==="reload"||n.type==="back_forward"))f();else addEventListener("load",()=>requestAnimationFrame(()=>setTimeout(f)))})()`;

const PRINCIPLES = html`<section class="loin" aria-labelledby="h-lire">
  <div class="sec-h"><p class="eyebrow">Bon à savoir</p><h2 id="h-lire">D'où viennent ces données</h2></div>
  <div class="three">
    <div class="card">${brut(icon("gauge"))}<h3>Datées et sourcées</h3><p>Chaque valeur vient avec son heure et sa source. Une mesure vient d'un capteur, un horaire est celui que publie le réseau, une prévision vient d'un modèle et porte toujours l'étiquette <span class="badge p">Prévision</span>.</p></div>
    <div class="card">${brut(icon("book"))}<h3>Des données publiques</h3><p>Météo-France, l'observatoire du Piton de la Fournaise, EDF, Atmo Réunion, les réseaux de bus, l'IGN, service-public.fr : rundata.re ne fait que réunir ce qu'ils publient, sous licence ouverte. L'outil <code>${brut(coupable("sources_donnees"))}</code> les cite toutes.</p></div>
    <div class="card warn">${brut(icon("alert"))}<h3>En cas d'alerte, les autorités d'abord</h3><p>Cyclone, fortes pluies, éruption : seules comptent la vigilance de <a href="https://meteofrance.re/fr">Météo-France La Réunion</a> et les consignes de la préfecture. La vigilance en cours, zone par zone : <a href="/vigilance">page vigilance</a>.</p></div>
  </div>
</section>`;

export function homePage(origin: string, h: HomeLive | null, now = new Date(), alerte?: Alerte): string {
  const live = lives(h, now);
  const jsonld = [
    { "@context": "https://schema.org", "@type": "WebSite", name: SITE, url: `${origin}/`, inLanguage: "fr-FR" },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": `${origin}/#editeur-5521`,
      name: SITE,
      url: `${origin}/`,
      // Square, at least 112 px and readable on white, as Google asks of a logo: the symbol's tile, not the share picture.
      logo: `${origin}${icons["512"]}`,
      email: "contact@rundata.re",
      description: QUI,
      foundingDate: "2026-10",
      areaServed: { "@type": "AdministrativeArea", name: "La Réunion" },
      publishingPrinciples: `${origin}${A_PROPOS}#engagements`,
      contactPoint: { "@type": "ContactPoint", email: "contact@rundata.re", contactType: "presse", availableLanguage: "fr" },
      sameAs: [...followed().map((s) => s.url), DATAGOUV_REUSE, GLAMA, LOBEHUB],
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "rundata.re, connecteur MCP La Réunion en direct",
      description:
        "Serveur MCP (Model Context Protocol) gratuit qui donne à Claude, ChatGPT ou Le Chat les données publiques de La Réunion (974) " +
        "en direct : sorties et événements, randonnée, mesures météo, prévisions, vigilance, routes, volcan, mer, électricité, qualité de l'air, services publics, horaires de bus, terrain et risques.",
      url: `${origin}/mcp`,
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
      inLanguage: "fr-FR",
    },
  ];
  // An alert at the volcano goes first, above the weather, in place of the banner of the other pages; the banner's own
  // read when the home page's copy of /volcan is missing.
  const fire = alerteVolcan(h?.volcan?.value) ?? volcanBanner();
  const u = { vigilance: !!alerte, crues: floodRaised(h?.crues?.value).length > 0, volcan: !!fire };
  const carte = h ? accueilCarte(h, now) : null;
  const band = html`${fire ? brut(homeCard(fire)) : ""}<div class="hero sky-${sky(now)}"><div class="wrap hero-in">
  <div class="hero-txt">
    <h1>La Réunion <span class="n974">974</span> en direct</h1>
    <p class="hero-cta"><a class="btn sun" href="#en-ce-moment">Voir l'île</a><a class="btn glass" href="/mcp">${brut(icon("spark"))}Brancher mon IA</a></p>
  </div>
  ${carte != null ? brut(carte) : heroMap(h)}
</div></div>`.texte;
  const body = html`${brut(champ("aller"))}
${brut(script(LOIN_SCRIPT))}
${tiles(live, u, happening(h, now))}
${assistant(h, now)}
<section id="communes" class="loin" aria-labelledby="h-communes">
  <div class="sec-h"><p class="eyebrow">Partout sur l'île</p><h2 id="h-communes">Votre commune en direct</h2>
  <p>Pour chaque commune : ses prochaines sorties, ses sentiers, la météo de sa station et sa mairie ouverte ou non ; la mer, les bus et le reste sont sur sa page. Les cirques, le volcan et les plages ont leur page météo. <a href="/communes">Toutes les communes →</a></p></div>
  ${brut(placeLinks(undefined, true))}
</section>
${PRINCIPLES}`.texte;
  return layout(origin, {
    title: "La Réunion (974) en direct : météo, routes, rando, sorties",
    description:
      "Sorties, randos, météo mesurée, routes\u00a0: les données publiques de La Réunion 974 en direct, datées et sourcées. " +
      "Gratuit, sans compte, aussi dans votre IA.",
    path: "/",
    jsonld,
    alerte,
    volcan: !!fire,
  }, band, body);
}
