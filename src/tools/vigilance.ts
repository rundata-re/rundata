import type { Cache, Cached } from "../cache.js";
import { localTime } from "../geo.js";
import { offIsland, resolvePlace } from "../places/resolve.js";
import * as feux from "../providers/feux.js";
import * as mf from "../providers/vigilance.js";
import * as carte from "../providers/vigilance-carte.js";
import { SITE_URL } from "./citer.js";
import { why } from "../types.js";
import { vigilanceLine } from "./feux.js";
import { credits, placeBlock, text } from "./format.js";

const OFFICIAL =
  "Information officielle de Météo-France, reprise telle quelle. En cas d'alerte cyclonique, suivre les consignes " +
  "de la préfecture (reunion.gouv.fr) et la radio.";

// What each colour of the cyclone alert asks of people (vigilance.meteofrance.fr).
// The codes are those of providers/vigilance.ts, a higher one a worse alert, the phase de sauvegarde last. No colour
// for the pré-alerte: the prefecture dropped its yellow (release of 26/11/2024), Météo-France's documentation keeps it.
export const CYCLONE_STEPS: Record<number, string> = {
  2: "pré-alerte, « je m'informe » : menace potentielle dans les jours à venir",
  3: "orange, « je me prépare » : danger dans les 24 heures",
  4: "rouge, « je me confine » : danger imminent",
  5: "violette, « je me confine strictement » : même les secours ne circulent plus",
  6: "phase de sauvegarde : le cyclone s'éloigne, le danger demeure",
};

const day = (iso: string) => localTime(new Date(iso));
/**
 * The vigilance served from its last copy, said with the time of that read; undefined when it was just read. It is
 * Météo-France's API that did not answer, not its site. In the tools vigilance_meteo and cyclones, and on /cyclones.
 */
export function lectureGardee(c: Pick<Cached<unknown>, "stale" | "illisible" | "fetchedAt">): string | undefined {
  if (!c.stale) return undefined;
  const lue = `Vigilance de Météo-France lue le ${localTime(c.fetchedAt).replace(" ", " à ")} (heure de La Réunion).`;
  return `${lue} ${c.illisible ? "Depuis, Météo-France répond, mais rundata.re n'arrive pas à lire son bulletin" : "Météo-France n'a pas répondu à notre dernière lecture"}\u00a0: un bulletin plus récent est peut-être paru.`;
}
/** A zone and phenomenon where Météo-France issued nothing, not even green. */
export const NONE_ISSUED = "pas de vigilance émise";

/** The colour in force at `now`: the first period when `now` is before them all, -1 when there is none. */
export function current(periods: mf.Period[], now: Date): number {
  const t = now.toISOString();
  const p = periods.find((x) => x.debut <= t && (!x.fin || t < x.fin)) ?? periods[0];
  return p?.couleur ?? -1;
}

export function highest(periods: mf.Period[]): number {
  return Math.max(-1, ...periods.map((p) => p.couleur));
}

/** The periods above green, as « orange de 14h00 à 20h00 ». */
export function spans(periods: mf.Period[], name = mf.colour): string[] {
  return periods
    .filter((p) => p.couleur >= 2)
    .map((p) => `${name(p.couleur)} ${p.fin ? `du ${day(p.debut)} au ${day(p.fin)}` : `à partir du ${day(p.debut)}`}`);
}

/** « Alerte cyclonique orange », « Pré-alerte cyclonique », « Phase de sauvegarde cyclonique ». */
export const cycloneHead = (c: number) => (c === 2 ? "Pré-alerte cyclonique" : c === 6 ? "Phase de sauvegarde cyclonique" : `Alerte cyclonique ${mf.cycloneName(c)}`);

/**
 * The cyclone alert to show: the one in force, else the next one announced; -1 when there is none. Not the highest
 * code: the phase de sauvegarde (6) comes after a red alert, it is not worse.
 */
export function cycloneLevel(periods: mf.Period[] | undefined, now: Date): number {
  if (!periods || cycloneEnded(periods, now)) return -1;
  const c = cycloneNow(periods, now);
  if (c >= 2) return c;
  const t = now.toISOString();
  return periods.find((p) => p.couleur >= 2 && p.debut > t)?.couleur ?? -1;
}

/**
 * Whether the bulletin's cyclone alert is over: every period above green ended before now, none announced. A copy
 * served after the last end (up to the next read, or longer when Météo-France does not answer) said it « prévue » or
 * still in force (23/11/2026). The hours after the end count for nothing: Météo-France gives each of its 24 hours, -1
 * once the alert is lifted, and with them the copy said « Alerte cyclonique prévue : . » with an empty banner (24/11/2026).
 */
export function cycloneEnded(periods: mf.Period[], now: Date): boolean {
  const t = now.toISOString();
  const raised = periods.filter((p) => p.couleur >= 2);
  return raised.length > 0 && raised.every((p) => p.fin && p.fin <= t);
}

/** Whether the island is in a cyclone alert, in force or announced: neither none nor over. */
export function cycloneOn(periods: mf.Period[] | undefined, now: Date): boolean {
  return Boolean(periods) && highest(periods!) >= 2 && !cycloneEnded(periods!, now);
}

/**
 * The cyclone step in force at `now`, as current() but never a period already over: between a pré-alerte ended and
 * an orange alert announced for the evening, the copy said the pré-alerte in force rather than the orange « prévue ».
 */
export function cycloneNow(periods: mf.Period[], now: Date): number {
  const t = now.toISOString();
  return periods.some((p) => p.debut <= t && (!p.fin || t < p.fin)) || periods.every((p) => p.debut > t) ? current(periods, now) : -1;
}

export const CYCLONE_LIFTED = "Alerte cyclonique levée (bulletin de Météo-France).";

export function cyclone(v: mf.Vigilance, now: Date): string {
  const periods = v.zones[mf.ISLAND]?.[mf.CYCLONE];
  if (periods && cycloneEnded(periods, now)) return CYCLONE_LIFTED;
  if (!periods || highest(periods) < 2) return "Pas d'alerte cyclonique en cours.";
  const c = cycloneNow(periods, now);
  const step = CYCLONE_STEPS[c] ?? mf.colour(c);
  // The periods to come only: a pré-alerte over since noon is not « prévue » with the orange of the evening.
  const t = now.toISOString();
  const ahead = periods.filter((p) => !p.fin || p.fin > t);
  return c >= 2 ? `ALERTE CYCLONIQUE ${step}.` : `Alerte cyclonique prévue : ${spans(ahead, mf.cycloneName).join(", ")}.`;
}

/** Every zone with a phenomenon above green in the next 24 h, worst first. */
export function raised(v: mf.Vigilance) {
  const out: { zone: string; phenomene: string; couleur_max: string; max: number; periodes: string[] }[] = [];
  for (const [zone, byPhenomenon] of Object.entries(v.zones)) {
    if (zone === mf.ISLAND) continue;
    for (const [id, periods] of Object.entries(byPhenomenon)) {
      if (Number(id) === mf.CYCLONE) continue;
      const max = highest(periods);
      if (max < 2) continue;
      out.push({ zone: mf.ZONES[zone] ?? zone, phenomene: mf.nomPhenomene(id), couleur_max: mf.colour(max), max, periodes: spans(periods) });
    }
  }
  return out.sort((a, b) => b.max - a.max);
}

/**
 * The vigilance above green said whole, never cut: one item per colour and phenomenon, worst first, with its zones
 * (« jaune fortes pluies / orages (Est, Sud) »). Every land zone and nothing else is « jaune fortes chaleurs sur toute
 * l'île », every coastal zone « toutes les côtes ». Read by the banner of every page and by the other tools' warning
 * (24/12/2026 : the banner kept three zones of four and ended « …. »). `cotes: "comptees"`, the banner's: coasts that
 * are not all counted (« 4 zones côtières »), as its line on a phone does, never their names in brackets within
 * brackets (16 lines at 390 px with 7 coasts of 8); the tools keep their names. `pastille`, the home page's tile: the
 * colour its badge already says is not said again (« Fortes chaleurs sur toute l'île » beside « jaune », 25/12/2026),
 * the others are; the first word then takes a capital.
 */
export function vigilanceDite(r: ReturnType<typeof raised>, cotes: "nommees" | "comptees" = "nommees", pastille?: number): string[] {
  const groups = new Map<string, { titre: string; zones: string[] }>();
  for (const x of r) {
    const key = `${x.max}|${x.phenomene}`;
    const titre = x.max === pastille ? x.phenomene.toLowerCase() : `${x.couleur_max} ${x.phenomene.toLowerCase()}`;
    const g = groups.get(key) ?? groups.set(key, { titre, zones: [] }).get(key)!;
    if (!g.zones.includes(x.zone)) g.zones.push(x.zone);
  }
  // The zones in Météo-France's order (Nord, Est, Sud-Est, Sud, Ouest, then the coasts), not the bulletin's.
  const order = Object.values(mf.ZONES);
  const rang = (z: string) => (order.includes(z) ? order.indexOf(z) : order.length);
  return [...groups.values()].map(({ titre, zones: seen }) => {
    const zones = [...seen].sort((a, b) => rang(a) - rang(b));
    // raised() gives the zones by their names.
    const landNames = LAND_ZONES.map((z) => mf.ZONES[z]);
    const coastNames = COAST_ZONES.map((z) => mf.ZONES[z]);
    const land = zones.filter((z) => landNames.includes(z));
    const coast = zones.filter((z) => coastNames.includes(z));
    const other = zones.filter((z) => !land.includes(z) && !coast.includes(z));
    const allLand = land.length === landNames.length;
    const allCoast = coast.length === coastNames.length;
    if (allLand && !coast.length && !other.length) return `${titre} sur toute l'île`;
    const said = [...(allLand ? ["toute l'île"] : land.map((z) => z.split(" :")[0])), ...(allCoast ? ["toutes les côtes"] : !coast.length ? [] : cotes === "comptees" ? [`${coast.length} ${coast.length > 1 ? "zones côtières" : "zone côtière"}`] : coast), ...other];
    return `${titre} (${said.join(", ")})`;
  }).map((t, i) => (i || pastille === undefined ? t : t.charAt(0).toUpperCase() + t.slice(1)));
}

/**
 * Sentences for the other tools' warnings: empty when nothing is above green. Never throws (the vigilance is a
 * bonus there), and only asks Météo-France when its key is configured. `officiel`: where Météo-France says it, the
 * cyclone's page while a cyclone alert is among them.
 */
export async function vigilanceWarnings(cache: Cache, now = new Date()): Promise<{ lignes: string[]; officiel?: string }> {
  if (!mf.enabled()) return { lignes: [] };
  try {
    const v = (await mf.vigilance(cache)).value;
    const out: string[] = [];
    const c = cyclone(v, now);
    const alert = !c.startsWith("Pas d'");
    if (alert) out.push(`${c} Voir vigilance_meteo et les consignes de la préfecture.`);
    const r = raised(v);
    if (r.length) {
      // Said whole, as on the banner of every page: never cut, never « …. ».
      out.push(`Vigilance Météo-France en cours : ${vigilanceDite(r).join(", ")}. Détails avec vigilance_meteo.`);
    }
    return out.length ? { lignes: out, officiel: mf.officiel(alert ? mf.OFFICIEL_CYCLONE : mf.OFFICIEL_VIGILANCE) } : { lignes: [] };
  } catch (err) {
    console.error(`source ${mf.SOURCE.id} indisponible:`, why(err));
    return { lignes: [] };
  }
}

/** The land phenomena of a zone: heavy rain and thunderstorms, strong winds. */
export const LAND_PHENOMENA = [12, 1];

/**
 * The phenomena to say for a land zone: rain and wind always, then any other Météo-France issued there (heat, or a
 * code not known yet), never the cyclone (its own line) nor the waves (the coasts'). A list of known codes only left
 * a yellow « Fortes chaleurs » or an unknown code out: the zone was said green (23/12/2026).
 */
export function zonePhenomena(own: Record<number, mf.Period[]>): number[] {
  const others = Object.keys(own)
    .map(Number)
    .filter((id) => id !== mf.CYCLONE && id !== 9 && !LAND_PHENOMENA.includes(id) && own[id].some((p) => p.couleur >= 1));
  return [...LAND_PHENOMENA, ...others.sort((a, b) => a - b)];
}

/**
 * What Météo-France has in force now in a land zone, phenomenon by phenomenon: those above green, and whether
 * anything at all is issued there (green included). Never one colour for two phenomena (Météo-France).
 */
export function zoneLevels(v: mf.Vigilance, zone: string | undefined, now: Date): { above: { phenomene: string; couleur: number }[]; issued: boolean } {
  const own = zone ? v.zones[zone] ?? {} : {};
  const levels = zonePhenomena(own).map((id) => ({ phenomene: mf.nomPhenomene(id), couleur: current(own[id] ?? [], now) }));
  return { above: levels.filter((x) => x.couleur >= 2), issued: levels.some((x) => x.couleur >= 1) };
}

/** The 5 land zones of Météo-France. */
const LAND_ZONES = [...new Set(Object.values(mf.ZONE_OF_COMMUNE))];

/**
 * Green for the whole island: every land zone has each land phenomenon issued, none above green. Else, with nothing
 * above green, « pas de vigilance émise »: never a green Météo-France did not issue.
 */
export function islandGreen(v: mf.Vigilance, now: Date): boolean {
  return raised(v).length === 0 && LAND_ZONES.every((z) => LAND_PHENOMENA.every((id) => current(v.zones[z]?.[id] ?? [], now) >= 1));
}

/** « Pas de vigilance émise », to begin a sentence. */
export const NONE_ISSUED_SAID = NONE_ISSUED.charAt(0).toUpperCase() + NONE_ISSUED.slice(1);

/** The 8 coastal zones of Météo-France, in its order. */
const COAST_ZONES = Object.keys(mf.ZONES).filter((z) => z !== mf.ISLAND && !LAND_ZONES.includes(z));
/** The phenomena in the order a reader looks for them: rain first, then wind, waves, heat; one not known last. */
const ORDER = [12, 1, 9, 6];
const rank = (id: number) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

/** A phenomenon's name in a sentence: « Vagues-submersion », never « Vagues - submersion ». */
const nomDit = (id: number | string) => mf.nomPhenomene(id).replace(" - ", "-");

/** A period at a glance: « le 23/12 de 18:34 à 22:00 », « du 23/12 18:34 au 24/12 06:00 », « à partir du 23/12 18:34 ». */
export function heures(p: mf.Period): string {
  const [d1, h1] = day(p.debut).split(" ");
  if (!p.fin) return `à partir du ${d1} ${h1}`;
  const [d2, h2] = day(p.fin).split(" ");
  return d1 === d2 ? `le ${d1} de ${h1} à ${h2}` : `du ${d1} ${h1} au ${d2} ${h2}`;
}

/** Zones said once: « toute l'île » for the 5 land zones, « tout le littoral » for the 8 coastal ones, else their short names. */
function zonesDites(ids: string[]): string {
  const all = (set: string[]) => set.length === ids.length && set.every((z) => ids.includes(z));
  if (all(LAND_ZONES)) return "toute l'île";
  if (all(COAST_ZONES)) return "tout le littoral";
  const noms = ids.map((z) => (mf.ZONES[z] ?? z).split(" :")[0].replace(/^Zone côtière /, "côte "));
  return noms.length > 1 ? `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}` : noms[0];
}

/**
 * The 8 coasts split over several lines (vagues-submersion on 5 coasts yellow, 3 orange): the longest line said « le
 * reste du littoral » rather than 5 names in bold on 2 or 3 lines at 390 px. It keeps the place its colour gives it,
 * the worst first, even at the top: the coasts named come right after it.
 */
function resteDuLittoral<L extends { zones: string[] }>(lines: L[]): L | undefined {
  if (lines.length < 2) return undefined;
  const all = lines.flatMap((l) => l.zones);
  if (all.length !== COAST_ZONES.length || !COAST_ZONES.every((z) => all.includes(z))) return undefined;
  const longest = lines.reduce((a, b) => (b.zones.length > a.zones.length ? b : a));
  return longest.zones.length > 1 ? longest : undefined;
}

/** Zones of one phenomenon with the same colours at the same hours: one line, each period with its colour. */
export type LigneVigilance = { zones: string; couleur: string; max: number; heures: string[] };
export type PhenomeneVigilance = { phenomene: string; couleur: string; max: number; lignes: LigneVigilance[] };

/**
 * The vigilance as a reader looks for it (user, 23/12/2026: « des titres et les infos similaires groupées »): each
 * phenomenon above green once, worst first, its zones grouped by the same colour and the same hours; then, in
 * `sans_vigilance`, the phenomena Météo-France issued with nothing above green. A phenomenon it issued nowhere is in
 * neither: never a green it did not issue. The page /vigilance and the tool vigilance_meteo both say it this way.
 */
export function parPhenomene(v: mf.Vigilance): { phenomenes: PhenomeneVigilance[]; sans_vigilance: string[] } {
  const order = Object.keys(mf.ZONES).filter((z) => z !== mf.ISLAND);
  const ids = [...new Set(order.flatMap((z) => Object.keys(v.zones[z] ?? {}).map(Number)))].filter((id) => id !== mf.CYCLONE).sort((a, b) => rank(a) - rank(b) || a - b);
  const phenomenes: PhenomeneVigilance[] = [];
  const sans: string[] = [];
  for (const id of ids) {
    const lignes = new Map<string, { zones: string[]; max: number; heures: string[] }>();
    let issued = false;
    for (const zone of order) {
      const periods = v.zones[zone]?.[id] ?? [];
      if (periods.some((p) => p.couleur >= 1)) issued = true;
      const max = highest(periods);
      if (max < 2) continue;
      const up = periods.filter((p) => p.couleur >= 2);
      const h = up.map((p) => `${mf.colour(p.couleur)} ${heures(p)}`);
      const key = `${max}|${h.join("|")}`;
      const line = lignes.get(key) ?? { zones: [], max, heures: h };
      line.zones.push(zone);
      lignes.set(key, line);
    }
    if (lignes.size) {
      const tri = [...lignes.values()].sort((a, b) => b.max - a.max);
      const reste = resteDuLittoral(tri);
      const ls = tri.map((l) => ({ zones: l === reste ? "le reste du littoral" : zonesDites(l.zones), couleur: mf.colour(l.max), max: l.max, heures: l.heures }));
      phenomenes.push({ phenomene: nomDit(id), couleur: ls[0].couleur, max: ls[0].max, lignes: ls });
    } else if (issued) sans.push(nomDit(id));
  }
  return { phenomenes: phenomenes.sort((a, b) => b.max - a.max), sans_vigilance: sans };
}

/** « Fortes chaleurs — toute l'île : jaune le 24/12 de 07:00 à 18:00. », one sentence per phenomenon. */
export const phrasePhenomene = (p: PhenomeneVigilance) =>
  `${p.phenomene} — ${p.lignes.map((l) => `${l.zones}\u00a0: ${l.heures.join(", ")}`).join("\u00a0; ")}.`;
/** « Vents forts, vagues-submersion : pas de vigilance. » */
export const phraseSansVigilance = (noms: string[]) =>
  noms.length ? `${noms.map((n, i) => (i ? n.charAt(0).toLowerCase() + n.slice(1) : n)).join(", ")} : pas de vigilance.` : "";

const FEMININE: Record<string, string> = { vert: "verte", violet: "violette", gris: "grise" };
/** « vigilance verte »: the colours as Météo-France names them, agreed with the word. */
export const feminine = (colour: string) => FEMININE[colour] ?? colour;

/** « jaune fortes pluies / orages, orange vents forts », « pas de vigilance » (green: the island's level alone is said « verte »), or « pas de vigilance émise ». */
export function zoneText(v: mf.Vigilance, zone: string | undefined, now: Date): string {
  const { above, issued } = zoneLevels(v, zone, now);
  return above.length ? above.map((x) => `${feminine(mf.colour(x.couleur))} ${x.phenomene.toLowerCase()}`).join(", ") : issued ? "pas de vigilance" : NONE_ISSUED;
}

/** « pour le Sud », « pour l'Est »: the land zone of Météo-France a vigilance is for. */
export const forZone = (name: string) => `pour ${/^[AEIOUÉ]/.test(name) ? "l'" : "le "}${name}`;

/** « Sud », « Sud-Est »: a land zone by its short name. */
export const zoneShort = (zone: string | undefined) => (zone ? mf.ZONES[zone] ?? zone : "").split(" :")[0];

/**
 * The coasts above green, as Météo-France names them, never given to a commune: « Vagues-submersion : jaune, zone
 * côtière de … » for one, « Vagues-submersion : jaune sur 3 zones côtières » beyond.
 */
export function coastText(v: mf.Vigilance): string | undefined {
  const coast = raised(v).filter((x) => x.phenomene === mf.PHENOMENA[9]);
  if (!coast.length) return undefined;
  if (coast.length === 1) return `Vagues-submersion : ${coast[0].couleur_max}, ${coast[0].zone.charAt(0).toLowerCase()}${coast[0].zone.slice(1)}`;
  const byColour = new Map<string, number>();
  for (const c of coast) byColour.set(c.couleur_max, (byColour.get(c.couleur_max) ?? 0) + 1);
  return `Vagues-submersion : ${[...byColour].map(([c, n]) => `${c} sur ${n} ${n > 1 ? "zones côtières" : "zone côtière"}`).join(", ")}`;
}

/**
 * Météo-France's official map (providers/vigilance-carte.ts): the picture of page 1 of the newest bulletin when it was
 * made, and the bulletin in PDF, with its time of issue. Nothing without a bulletin whose time of issue was read.
 */
function carteOfficielle(c: mf.Vigilance["carte"]) {
  const b = c?.bulletin;
  if (!b || c.illisible) return undefined;
  return {
    emise: `${day(b.emis)} heure de La Réunion`,
    ...(c.image?.empreinte === b.empreinte && { image: `${SITE_URL}${carte.imagePath(b.empreinte)}` }),
    pdf: `${SITE_URL}${carte.pdfPath(b.empreinte)}`,
    source: "Météo-France",
    // A condition of the agreement, beside the map wherever it is shown.
    officiel: mf.officiel(mf.OFFICIEL_VIGILANCE),
  };
}

function unavailable(reason: string) {
  return {
    ...text({ erreur: reason, consulter: mf.SOURCE.url, officiel: mf.officiel(mf.OFFICIEL_VIGILANCE), sources: credits([mf.SOURCE]) }),
    isError: true,
  };
}

export async function vigilanceMeteo(cache: Cache, lieu: string | undefined, now = new Date()) {
  if (!mf.enabled()) return unavailable("La vigilance Météo-France n'est pas branchée sur ce serveur (clé absente).");
  let cached;
  // The fires seen by satellite: one line, only when there is one (providers/feux.ts).
  const seen = feux.feuxNow(cache, now);
  try {
    cached = await mf.vigilance(cache);
  } catch (err) {
    console.error(`source ${mf.SOURCE.id} indisponible:`, why(err));
    return unavailable("Météo-France ne répond pas pour le moment et aucune vigilance n'est en cache.");
  }
  const v = cached.value;
  const r = raised(v);
  const gardee = lectureGardee(cached);
  const fires = await seen;
  const link = mf.officiel(mf.OFFICIEL_VIGILANCE);
  const fireLine = fires ? vigilanceLine(fires, now) : undefined;
  const common = {
    emise: `${day(v.emise)} heure de La Réunion`,
    alerte_cyclonique: cyclone(v, now),
    feux_detectes: fireLine,
    suivi_meteo_france: v.suivi.length ? v.suivi.map(({ domaine: _, ...t }) => t) : undefined,
    avertissements: [OFFICIAL, ...(gardee ? [gardee] : [])],
    carte_officielle: carteOfficielle(v.carte),
    consulter: mf.SOURCE.url,
    officiel: link,
    sources: credits(fireLine ? [mf.SOURCE, feux.SOURCE] : [mf.SOURCE]),
  };

  // The whole island: asked without a place, or for a place not known (« Lieu introuvable » alone said no vigilance at all,
  // 20/11/2026), then saying so first.
  const res = lieu?.trim() ? resolvePlace(lieu) : null;
  const zone = res ? mf.ZONE_OF_COMMUNE[res.lieu.commune] : undefined;
  if (!res || !zone) {
    const unknown = lieu?.trim()
      ? offIsland(lieu)
        ? `«\u00a0${lieu.trim()}\u00a0» n'est pas à La Réunion\u00a0: voici la vigilance de toute l'île.`
        : `Lieu «\u00a0${lieu.trim()}\u00a0» non reconnu\u00a0: voici la vigilance de toute l'île. Pour celle de sa zone, redemander avec sa commune.`
      : undefined;
    // As the page says it: the level of the island, each phenomenon once with its zones and hours, the others on one
    // line, the cyclone, the bulletin (user, 23/12/2026). Never a commune list repeated phenomenon after phenomenon.
    const g = parPhenomene(v);
    const top = r.length ? Math.max(...r.map((x) => x.max)) : 0;
    const green = !top && islandGreen(v, now);
    const tete = top
      ? `Vigilance ${feminine(mf.colour(top))}.`
      : green
        ? "Aucune vigilance particulière à La Réunion (tout est vert) dans les 24 h du bulletin."
        : `${NONE_ISSUED_SAID}.`;
    // In a cyclone alert, the alert first, as on the page.
    const alerte = cycloneOn(v.zones[mf.ISLAND]?.[mf.CYCLONE], now);
    const resume = [unknown, alerte ? common.alerte_cyclonique : "", tete, ...g.phenomenes.map(phrasePhenomene), green ? "" : phraseSansVigilance(g.sans_vigilance), alerte ? "" : common.alerte_cyclonique, `Bulletin du ${common.emise}.`, link]
      .filter(Boolean)
      .join(" ");
    return text({
      lieu_non_reconnu: unknown,
      niveau_global: top ? mf.colour(top) : green ? "vert" : NONE_ISSUED,
      resume,
      phenomenes: g.phenomenes.map(({ max: _, lignes, ...p }) => ({ ...p, lignes: lignes.map(({ max: __, ...l }) => l) })),
      pas_de_vigilance: g.sans_vigilance.length && !green ? g.sans_vigilance : undefined,
      ...common,
    });
  }

  // The zone of Météo-France the place is in, said as its own: never a colour given to the commune (Météo-France).
  const own = v.zones[zone] ?? {};
  // The codes of the zone itself, named: never only those of a list, where an unknown code said the zone green.
  const land = zonePhenomena(own).map((id) => [String(id), mf.nomPhenomene(id)] as const);
  const niveaux = land.map(([id, nom]) => {
    const periods = own[Number(id)] ?? [];
    const now_ = current(periods, now);
    return {
      phenomene: nom,
      maintenant: now_ >= 1 ? mf.colour(now_) : NONE_ISSUED,
      a_venir: spans(periods).length ? spans(periods) : undefined,
    };
  });
  const coast = r.filter((x) => x.phenomene === mf.PHENOMENA[9]);
  const zoneName = mf.ZONES[zone];
  const short = zoneName.split(" :")[0];
  const issued = land.some(([id]) => (own[Number(id)] ?? []).some((p) => p.couleur >= 1));
  // Grouped as for the island: the zone's level, each phenomenon above green with its hours, the others on one line.
  const gz = parPhenomene({ ...v, zones: { [zone]: own } });
  // A green zone said « pas de vigilance », as on the page; « vigilance verte » only for the island's level.
  const said = gz.phenomenes.length ? `vigilance ${feminine(gz.phenomenes[0].couleur)}` : issued ? "pas de vigilance" : NONE_ISSUED;
  return text({
    lieu: placeBlock(lieu!, res),
    zone_vigilance: zoneName,
    resume: [
      cycloneOn(v.zones[mf.ISLAND]?.[mf.CYCLONE], now) ? common.alerte_cyclonique : "",
      `Vigilance Météo-France, zone ${short} (où se trouve ${res.lieu.commune}) : ${said}.`,
      ...gz.phenomenes.map(phrasePhenomene),
      gz.phenomenes.length ? phraseSansVigilance(gz.sans_vigilance) : "",
      // The coasts grouped too: « tout le littoral » rather than its 8 zones one after the other.
      ...parPhenomene(v).phenomenes.filter((p) => p.phenomene === nomDit(9)).map((p) => phrasePhenomene(p).replace(" — ", " sur le littoral — ")),
      cycloneOn(v.zones[mf.ISLAND]?.[mf.CYCLONE], now) ? "" : common.alerte_cyclonique,
      link,
    ]
      .filter(Boolean)
      .join(" "),
    niveaux,
    vagues_submersion: coast.length ? coast.map(({ max: _, ...x }) => x) : "pas de vigilance particulière sur le littoral",
    ...common,
    // The texts of the island, of its zone and of the coasts: never another land zone's.
    suivi_meteo_france: common.suivi_meteo_france && v.suivi.filter((t) => !t.domaine || t.domaine === zone || !LAND_ZONES.includes(t.domaine)).map(({ domaine: _, ...t }) => t),
  });
}
