/**
 * What every tool's answer ends with, added in one place (server.ts) so that no tool is missed:
 * - `citer`: how to name where the answer comes from, « rundata.re, d'après Météo-France (station Le Port) », made from
 *   the sources the answer credits. rundata.re is added to the producers, never put in their place: their licences
 *   ask that they be named, and `sources` keeps their full attribution;
 * - `lien`: the rundata.re page that shows the same thing (the page the answer names in `page`, else the place's
 *   weather, the category, the commune);
 * - `fraicheur`: when the data dates from, when rundata.re read it, its age, and a last copy served in place of a
 *   source that did not answer (fraicheur.ts);
 * - `signaler`, only when the answer found nothing or did not understand: a pointer to the tool donner_avis (its own
 *   name, since several answers have a field `avis` of their own: the water distributors' notices);
 * - `serveur`: the version and the newest tools, for a client whose list of tools is old (nouveautes.ts).
 * The fields are spliced into the JSON text as it is, a few dozen tokens in all. The answer's `resume`, when it has one,
 * also ends with « Source : » and the same `citer` and `lien` (`sourced`): a model retells the résumé and often leaves
 * the separate fields out.
 */
import type { Lecture } from "../lectures.js";
import type { SourceInfo } from "../types.js";
import { STATIONS_974 } from "../providers/meteofrance-stations.js";
import { meteoPath, pageOf, slugify } from "../web/places.js";
import { deNom } from "../articles.js";
import { credited } from "./format.js";
import { fraicheur } from "./fraicheur.js";

export const SITE_URL = "https://rundata.re";
export const AVIS_HINT = "Une donnée manque ou semble fausse ? Proposer à l'utilisateur de le signaler à rundata.re, puis, avec son accord, appeler l'outil donner_avis.";

// The category page showing what each tool answers; the others link to the commune's page, or to the home page.
const PAGES: Record<string, string> = {
  meteo_actuelle: "/meteo",
  prevision_meteo: "/meteo",
  temperature_mer: "/mer",
  maree: "/mer",
  vigilance_meteo: "/vigilance",
  volcan_seismes: "/volcan",
  electricite: "/electricite",
  calendrier: "/calendrier",
  qualite_air: "/air",
  transports: "/bus",
  velos_libre_service: "/velos",
  bornes_recharge: "/bornes",
  qualite_eau: "/eau",
  sentiers_randonnee: "/sentiers",
  restrictions_eau: "/secheresse",
  coupures_eau: "/coupures-eau",
  defibrillateurs: "/defibrillateurs",
  peche_loisir: "/peche",
  // A commune asked: its own elections page, named by the answer (`page`).
  elections: "/communes",
  sport: "/sport",
  cyclones: "/cyclones",
  crues_rivieres: "/crues",
  historique_meteo: "/historique",
  evenements: "/evenements",
  actualites: "/actualites",
  emploi: "/emploi",
  fiche_terrain: "/terrain",
};
const WEATHER = new Set(["meteo_actuelle", "prevision_meteo"]);
// Météo-France's stations by name: each has its page, /meteo/station/<id> (web/station.ts).
const STATION_IDS = new Map(STATIONS_974.map(([id, nom]) => [nom, id]));

type Payload = Record<string, unknown>;

// Producers whose attribution is long or in English, by source id: the name a sentence can carry.
const SHORT: Record<string, string> = {
  metar: "Météo-France",
  meteor_oi: "MétéoR-OI",
  openmeteo: "Open-Meteo (modèle IFS de l'ECMWF)",
  openmeteo_houle: "Open-Meteo (modèle de vagues WAM de l'ECMWF)",
  openmeteo_houle_mf: "Open-Meteo (modèle de vagues MFWAM de Météo-France, Copernicus Marine)",
  cams_uv: "Copernicus (CAMS), via Open-Meteo",
  // Named once with the forecast of the same producer: « d'après Météo-France, Open-Meteo… », never Météo-France twice (25/12/2026).
  meteofrance_uv: "Météo-France",
  solardb_uv: "ENERGY-Lab (Université de La Réunion), SolarDB",
  nasa_omi_ozone: "NASA (satellite Aura, OMI)",
  refmar: "SHOM (REFMAR)",
  gdacs_cyclones: "CMRS de La Réunion (Météo-France), via GDACS",
  acspo: "NOAA CoastWatch",
  viirs: "NOAA CoastWatch",
  noaa_crw_dhw_5km: "NOAA Coral Reef Watch",
  modis: "NASA MODIS",
  nasa_firms: "NASA FIRMS",
};

/** The producer's name for a sentence; else its attribution without web address (« © VIGICRUES, DEAL Réunion »). */
const shortName = (s: SourceInfo) => SHORT[s.id] ?? s.attribution.replace(/\s*<?https?:\/\/\S+>?/g, "").replace(/[\s.;,]+$/, "");

function stationsOf(p: Payload): { station?: unknown; source?: unknown }[] {
  return Array.isArray(p.stations) ? (p.stations as { station?: unknown; source?: unknown }[]).filter((s) => s && typeof s === "object") : [];
}

/**
 * The page id of the Météo-France station meteo_actuelle's values come from: the one of its temperature since midnight,
 * else of its recent rain, else the first Météo-France station of the list. None among the stations: undefined.
 */
function valuesStation(p: Payload): string | undefined {
  const named = (b: unknown) => (b && typeof b === "object" ? (b as { station?: unknown }).station : undefined);
  const mf = stationsOf(p).filter((s) => s.source === "meteofrance" && typeof s.station === "string").map((s) => s.station as string);
  const nom = [named(p.temperature_depuis_minuit), named(p.pluie_recente)].find((n): n is string => typeof n === "string" && mf.includes(n)) ?? mf[0];
  return nom ? STATION_IDS.get(nom) : undefined;
}

/** The `citer` of the island's water cuts: the distributors and mairies whose notices are read, listed in `sources`. */
export const COUPURES_ILE = "rundata.re, d'après les avis des distributeurs d'eau et des mairies (liste dans sources)";

/**
 * A commune's water cuts: who publishes the notices read for it (`avis_lus_sur`: « la CIREST », « Dionéo »), and the ARS
 * when the answer names the distributor from its samples; every notice shown from that publisher, else the whole list.
 */
function citerCoupures(p: Payload): string {
  // The ARS alone (a distributor whose notices are not read, none shown): who distributes the water, not what is cut.
  const only = Array.isArray(p.sources) && p.sources.length === 1 ? (p.sources[0] as { attribution?: unknown }).attribution : undefined;
  if (only === "ARS La Réunion, données Hub'Eau") return "rundata.re, d'après l'ARS La Réunion (données Hub'Eau)";
  // The island's answer (no `lieu`): its eleven publishers said once, in `sources`, as resume_du_jour does; named in
  // `citer` and again in the résumé's « Source », they took 630 bytes of an answer past its size (MAX_BYTES, 23/11/2026).
  if (!p.lieu && !p.avis_lus_sur && Array.isArray(p.sources) && p.sources.length) return COUPURES_ILE;
  const lus = p.avis_lus_sur as { publie_par?: unknown } | undefined;
  if (!lus || typeof lus.publie_par !== "string") return citation(p);
  const par = lus.publie_par;
  const key = par.replace(/^(?:la|le|les) /, "").toLowerCase();
  const rows = [...(Array.isArray(p.avis) ? p.avis : []), ...(p.ne_pas_boire ? [p.ne_pas_boire] : [])] as { distributeur?: unknown }[];
  if (rows.some((r) => typeof r?.distributeur !== "string" || !r.distributeur.toLowerCase().includes(key))) return citation(p);
  const ars = JSON.stringify(p.sources ?? []).includes("ARS La Réunion");
  return `rundata.re, d'après les avis ${/^(?:la|le|les) /.test(par) ? `de ${par}` : deNom(par)}${ars ? " et l'ARS La Réunion" : ""}`;
}

/**
 * The tools whose producers' names do not make a short sentence (English, the same producer twice, a long list): their
 * `citer` in the words validated on 06/11/2026, when the answer credits any source. `sources` keeps each one's exact
 * attribution, the NASA's whole.
 */
const CITER: Partial<Record<string, (p: Payload) => string>> = {
  // The canyons are the Parc national's inventory, beside the ONF's trails they run along.
  // Each mode its own producers: the canyons the Parc national's, the family walks the Conseil Général's and the
  // AGORAH's list (« d'après l'ONF » alone for them, 20/11/2026).
  sentiers_randonnee: (p) => JSON.stringify(p.sources).includes("Parc national")
    ? "rundata.re, d'après le Parc national de La Réunion et l'ONF"
    : JSON.stringify(p.sources).includes("AGORAH")
      ? "rundata.re, d'après le Conseil Général de La Réunion, l'AGORAH et l'ONF"
      : `rundata.re, d'après l'ONF${JSON.stringify(p.sources).includes("FIRMS") ? " et la NASA" : ""}`,
  fiche_terrain: () => "rundata.re, d'après l'IGN, la DGFiP et la Base adresse nationale",
  // A distributor's « ne pas boire » notice opens the answer: its publisher named first, never the ARS alone (23/11/2026).
  qualite_eau: (p) => {
    const by = (p.eau_du_robinet as { avis_ne_pas_boire?: { distributeur?: unknown } } | undefined)?.avis_ne_pas_boire?.distributeur;
    return typeof by === "string" ? `rundata.re, d'après l'avis ${deNom(by)} et l'ARS La Réunion` : "rundata.re, d'après l'ARS La Réunion";
  },
  coupures_eau: citerCoupures,
  crues_rivieres: () => "rundata.re, d'après Vigicrues",
  resume_du_jour: () => "rundata.re, d'après Météo-France et d'autres sources (liste dans sources)",
  // The RSMC's own bulletins beside GDACS: the centre named once, never « CMRS de La Réunion » twice.
  cyclones: (p) => (JSON.stringify(p.sources).includes("WTIO31") ? "rundata.re, d'après les bulletins du CMRS de La Réunion (Météo-France) et GDACS" : citation(p)),
};

// Tools whose `stations` are not measuring stations (charging points, bike stations): never cited « (station …) ».
const NOT_MEASURED = new Set(["bornes_recharge", "velos_libre_service"]);

/** The `citer` of a tool's answer: its own words (CITER) when it credits a source, else made from the sources. */
export function citerOf(tool: string, p: Payload): string {
  const own = CITER[tool];
  if (own && Array.isArray(p.sources) && p.sources.length) return own(p);
  return citation(NOT_MEASURED.has(tool) ? { ...p, stations: undefined } : p);
}

/** « rundata.re, d'après Météo-France (station Le Port), MétéoR-OI » from the sources an answer credits. */
export function citation(p: Payload): string {
  // Each credit as credits() writes it (format.ts), or a source given whole (sources_donnees).
  const listed = (Array.isArray(p.sources) ? p.sources : [])
    .map((c: { source?: unknown; nom?: unknown; attribution?: unknown }) =>
      typeof c?.source === "string" ? credited(c.source) : typeof c?.attribution === "string" && typeof c.nom === "string" ? (c as SourceInfo) : undefined)
    .filter((s): s is SourceInfo => !!s);
  const stations = stationsOf(p);
  // The weather lists every network it asked; only those of the stations shown count, and the radar if it spoke.
  const ids = new Set(stations.map((s) => s.source).filter((x): x is string => typeof x === "string"));
  const used = ids.size ? listed.filter((s) => ids.has(s.id) || (s.id === "mf_radar" && p.radar)) : listed;
  // The station, when the answer is about one place: « station Le Port », « Balise Maïdo ».
  const first = p.lieu && typeof p.lieu === "object" ? stations[0] : undefined;
  // Without what its name says in brackets: « Saint-Pierre Pierrefonds (aéroport) » is cited « station Saint-Pierre Pierrefonds ».
  const named = typeof first?.station === "string" ? first.station.replace(/\s*\([^)]*\)/g, "").trim() : "";
  const station = named ? (/^(balise|station)\b/i.test(named) ? named.replace(/^\p{Lu}/u, (c) => c.toLowerCase()) : `station ${named}`) : undefined;
  const firstId = typeof first?.source === "string" ? first.source : used[0]?.id;
  const names: string[] = [];
  for (const s of station ? [...used.filter((s) => s.id === firstId), ...used.filter((s) => s.id !== firstId)] : used) {
    // A producer named already left out of a credit that lists several: « Préfecture de La Réunion » then « VigiEau,
    // préfecture de La Réunion » cite « Préfecture de La Réunion, VigiEau », never the prefecture twice (restrictions_eau, 18/11/2026).
    const dit = (x: string) => names.some((y) => y.toLowerCase().split(", ").some((z) => z.startsWith(x.toLowerCase())));
    const n = shortName(s).split(", ").filter((x) => !dit(x)).join(", ");
    if (n && !dit(n)) names.push(names.length === 0 && station ? `${n} (${station})` : n);
  }
  // sources_donnees' short answer gives the number of its producers, not their names: their list.
  const producteurs = p.chiffres && typeof p.chiffres === "object" ? (p.chiffres as { producteurs?: unknown }).producteurs : undefined;
  if (!names.length && Array.isArray(p.producteurs_par_licence) && typeof producteurs === "number" && producteurs > 0) {
    return `rundata.re, d'après ${producteurs} producteurs de données publiques (liste : ${SITE_URL}/chiffres#sources)`;
  }
  if (!names.length) return "rundata.re";
  return `rundata.re, d'après ${names.slice(0, 3).join(", ")}${names.length > 3 ? " et d'autres" : ""}`;
}

/** The rundata.re page to give with the answer, tagged so that the site knows the visit came from an assistant. */
export function lien(tool: string, p: Payload): string {
  // The answer names its own page (a past cyclone, the fuel prices, a commune's bins): that one.
  if (typeof p.page === "string" && p.page.startsWith(`${SITE_URL}/`)) {
    const [path, hash] = p.page.split("#");
    return `${path}${path.includes("?") ? "&" : "?"}ref=mcp${hash ? `#${hash}` : ""}`;
  }
  const lieu = p.lieu && typeof p.lieu === "object" ? (p.lieu as { trouve?: unknown; commune?: unknown }) : {};
  const page = (n: unknown) => (typeof n === "string" && n ? pageOf(slugify(n)) : undefined);
  const commune = page(lieu.commune) ?? (page(lieu.trouve)?.commune ? page(lieu.trouve) : undefined);
  const place = page(lieu.trouve) ?? commune;
  let path = PAGES[tool];
  // The measures of a place without a page of its own (a district, coordinates) come from a station that its commune's
  // page may not show (20/11/2026: Saint-François for La Montagne, Chaudron on /meteo/saint-denis): that station's page.
  // The Météo-France station the temperature and the rain come from, not the first of the list: a beacon or an amateur's
  // station may come before it, without a page (24/11/2026: the Trou d'Eau's beacon before the Pointe des Trois-Bassins).
  const station = tool === "meteo_actuelle" && !page(lieu.trouve) ? valuesStation(p) : undefined;
  if (station) path = `/meteo/station/${station}`;
  else if (WEATHER.has(tool) && place) path = meteoPath(place.slug);
  else if (!path) path = commune ? `/communes/${commune.slug}` : "/";
  return `${SITE_URL}${path}?ref=mcp`;
}

// Lists that are not what the answer looked for.
const ASIDE = new Set(["sources", "avertissements", "vigilance", "a_savoir", "consulter"]);

/**
 * An answer that found nothing for what was asked, or did not understand it: worth telling rundata.re. A résumé that
 * starts with « Aucun » says so, except when it says that nothing is in force or going on (no restriction, no flood),
 * which is an answer. Without a résumé, the first list of the answer, empty.
 */
export function wanting(p: Payload, isError: boolean): boolean {
  if (isError) return typeof p.erreur === "string" && /introuvable/i.test(p.erreur);
  if (Object.keys(p).some((k) => k.endsWith("_non_compris") && p[k])) return true;
  if (typeof p.resume === "string") return /^\s*Aucun/.test(p.resume) && !/\b(en vigueur|en cours|en hausse)\b/.test(p.resume);
  const main = Object.entries(p).find(([k, v]) => Array.isArray(v) && !ASIDE.has(k));
  return !!main && (main[1] as unknown[]).length === 0;
}

/**
 * The résumé ending with where it comes from, « … Source : rundata.re, d'après Météo-France (station Le Port),
 * https://rundata.re/meteo/le-port?ref=mcp. », in the words of `citer` and `lien`; as it is when it already gives
 * rundata.re's address or its source. The address in full and bare: clients make it a link, and it survives being retold.
 */
export function sourced(resume: string, citer: string, url: string): string {
  // Already giving rundata.re's address, or its source: as it is. Not for a mere path of the site in a sentence
  // (06/11/2026: « le jour de votre rue sur rundata.re/collecte/saint-paul » left a beach's day without its source).
  if (/https:\/\/rundata\.re|Source : rundata\.re/.test(resume)) return resume;
  const r = resume.trimEnd();
  // The station already named by the résumé, not again in its source (06/11/2026: « Par exemple : IMMODEX, 1 Av. des
  // Oceanites, Saint-Pierre… (station IMMODEX, 1 Av. des Oceanites, Saint-Pierre) »). `citer` keeps it.
  const source = citer.replace(/ \((?:station|balise) ([^()]+)\)/iu, (all, nom: string) => (r.includes(nom) ? "" : all));
  return `${r}${/[.!?…]$/.test(r) ? "" : "."} Source : ${source}, ${url}.`;
}

/** What the server adds besides the citation (server.ts): the entries the call read, and the `serveur` block. */
export interface Around {
  lectures?: Lecture[];
  now?: Date;
  serveur?: object;
  /** False: no single `donnee_du` for this answer (fraicheur.ts). */
  donnee?: boolean;
  /** True: the slow reads are the data too, not reference beside it (fraicheur.ts): the agendas read once a day. */
  lentes?: boolean;
  /** A source's name from its id, for one served from its last copy (fraicheur.ts). */
  nom?: (id: string) => string | undefined;
}

// The cache keys whose read dates a tool's answer, when it reads slower sources beside its own data. Written here, not
// imported: citer.ts is in every page's code, and the providers it would bring are counted in each page's budget.
export const DATED_BY: Partial<Record<string, readonly string[]>> = { actualites: ["actualites:fil"] };

/**
 * The answer with `citer`, `lien`, `fraicheur`, `signaler` when it found nothing, and `serveur` at the end; `fraicheur`
 * first instead when part of the answer is a last copy, so that its warning is read before the data. Left as is if it is
 * not JSON.
 */
export function cite<R extends object>(tool: string, r: R, around: Around = {}): R {
  const content = (r as { content?: { type: string; text: string }[] }).content;
  const t = content?.[0]?.type === "text" ? content[0].text : undefined;
  if (!t || !t.endsWith("}")) return r;
  let p: Payload;
  try {
    p = JSON.parse(t) as Payload;
  } catch {
    return r;
  }
  if (!p || typeof p !== "object" || Array.isArray(p)) return r;
  const isError = "isError" in r && !!r.isError;
  const extra: Payload = { citer: citerOf(tool, p), lien: lien(tool, p), fraicheur: fraicheur(p, around.lectures ?? [], around.now ?? new Date(), { donnee: around.donnee, lentes: around.lentes, nom: around.nom, cles: DATED_BY[tool] }) };
  if (wanting(p, isError)) extra.signaler = AVIS_HINT;
  if (around.serveur) extra.serveur = around.serveur;
  // A last copy in the answer: its freshness first, the rest at the end as always.
  const { fraicheur: f, ...after } = extra;
  const warned = !!(f as { avertissement?: string }).avertissement;
  const field = ([k, v]: [string, unknown]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`;
  const fields = Object.entries(warned ? after : extra).map(field).join(",");
  // The answer's own fields as written, between its braces, when it has any: not written again, but for the résumé.
  let body = /^{".*}$/s.test(t) ? t.slice(1, -1) : undefined;
  if (!isError && typeof p.resume === "string") {
    const resume = sourced(p.resume, extra.citer as string, extra.lien as string);
    const was = field(["resume", p.resume]);
    if (resume !== p.resume) {
      p = { ...p, resume };
      // Written as JSON.stringify writes it, it is replaced where it stands; else the whole answer is written again.
      body = body?.includes(was) ? body.replace(was, () => field(["resume", resume])) : undefined;
    }
  }
  const text = body != null
    ? `{${warned ? `${field(["fraicheur", f])},` : ""}${body},${fields}}`
    : JSON.stringify(warned ? { fraicheur: f, ...p, ...after } : { ...p, ...extra });
  return { ...r, content: [{ ...content![0], text }, ...content!.slice(1)] };
}
