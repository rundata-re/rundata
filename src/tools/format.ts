import { ageMinutes, ageText, compass, localTime, versant } from "../geo.js";
import { normalize, offIsland, type Resolution } from "../places/resolve.js";
import { withMentions } from "../mentions.js";

import { a as aCommune, le } from "../articles.js";
export { a, de, le } from "../articles.js";
import type { Reading, SourceInfo } from "../types.js";

/**
 * A time of day, in minutes since midnight, as every answer writes it: « 19:12 » with its minutes, « 18\u00a0h » on the
 * hour (« 24\u00a0h » for the end of a day). Never « 18h », nor « 19 h 12 ».
 */
/**
 * A wait, as every list of departures says it (tools/transports.ts, the stop's page): « dans 4 min », past an hour
 * « dans 1 h 19 », « dans 2 h » (24/11/2026: « dans 79 min » was said beside « dans 1 h 34 »).
 */
export const delai = (min: number) => (min < 60 ? `dans ${fr(min)} min` : `dans ${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, "0")}` : ""}`);

export function heure(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return m ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` : `${h}\u00a0h`;
}

/**
 * The hours of a source's text as the kit writes them: « de 18h à 8h » → « de 18 h à 8 h », « 7h30 » → « 07:30 ». The
 * space after « h » belongs to the text when no minutes follow: « entre 6 h et 20 h » keeps its « et ».
 */
export const heuresDites = (s: string) => s.replace(/\b(\d{1,2}) ?h(?: ?(\d\d))?\b/g, (x, h: string, m?: string) => (Number(h) < 24 && Number(m ?? 0) < 60 ? heure(Number(h) * 60 + Number(m ?? 0)) : x));

/**
 * Two times said together (a span, « entre … et … »): « 18\u00a0h » and « 21\u00a0h », or both « 12:00 », « 12:54 » when
 * one has minutes, or when `minutes` says another time of the same place has some (minutees()).
 */
export function paire(de: number, a: number, minutes = de % 60 !== 0 || a % 60 !== 0): [string, string] {
  if (!minutes) return [heure(de), heure(a)];
  const hm = (x: number) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  return [hm(de), hm(a)];
}

/** A span: « 18\u00a0h–21\u00a0h », « 08:30–12:00 ». */
export const tranche = (de: number, a: number, minutes?: boolean) => paire(de, a, minutes).join("–");

/**
 * Whether the hours of one place are all written with their minutes (the brand kit): as soon as one of its times has some,
 * « 06:00 à 18:30 ; le dimanche de 06:00 à 12:00 », never « de 6\u00a0h à 12\u00a0h » beside it.
 */
export const minutees = (spans: [number, number][]) => spans.some(([de, a]) => de % 60 !== 0 || a % 60 !== 0);

/** One reading as a short string a model can quote: "24 °C", "ESE (112°)", "65 % (calculée)". */
/**
 * A number written the French way: « 24,6 », and its thousands from 4 digits with a narrow no-break space, « 2\u202f300 »,
 * « 10\u202f200 » (the brand kit, « Nombres »), as nombre() does. Never for a year or a code, which are written as
 * they are.
 */
export function fr(n: number): string {
  const [whole, decimals] = String(n).split(".");
  const sign = whole.startsWith("-") ? "-" : "";
  const digits = sign ? whole.slice(1) : whole;
  let grouped = digits;
  if (digits.length > 3 && /^\d+$/.test(digits)) {
    grouped = "";
    for (let end = digits.length; end > 0; end -= 3) grouped = digits.slice(Math.max(0, end - 3), end) + (grouped ? `\u202f${grouped}` : "");
  }
  return `${sign}${grouped}${decimals ? `,${decimals}` : ""}`;
}

/**
 * A quantity with its thousands, as toLocaleString("fr-FR") writes them: « 3\u202f210 », from 4 digits, a narrow
 * no-break space that never cuts the number at a line's end (the brand kit, « Nombres »). Never for a year, a
 * postcode, an INSEE code, a parcel, a bus line or a phone number; a JSON number stays a number.
 */
/**
 * A text quoted from a source, between French quotes: « Fermé le 02/06/26 ». Quotes the source puts around it are dropped
 * and English ones inside it made French, so that a page or a preview never shows “…” (09/12/2026).
 */
export function entreGuillemets(s: string): string {
  const t = s.trim().replace(/^[“”"«»\s\u00a0]+|[“”"«»\s\u00a0]+$/g, "").replace(/[“"]\s*([^”"]*?)\s*[”"]/g, "«\u00a0$1\u00a0»");
  return `«\u00a0${t}\u00a0»`;
}

export function nombre(n: number): string {
  return n.toLocaleString("fr-FR", { maximumFractionDigits: 20 }).replace(/\s/g, "\u202f");
}

const VOYELLE = /[aeiouyàâäéèêëîïôöùûüœæ]/;
// The pairs never parted at a line's end (« ta-ble », « ou-vrir »), and the letters that make one sound (« ma-chine »).
const LIQUIDE = /^(?:[bcdfgkptv]|ch|ph|th)[lr]$/;
const UNE = /^(?:ch|ph|th|gn|qu|gu)/;

/**
 * Where a French word may be cut at a line's end, as a soft hyphen (U+00AD), from its syllables: before a consonant
 * between two vowels (« évé-ne-ments »), between two consonants (« an-non-cée », « érup-tion »), before a consonant
 * followed by « l » or « r » (« no-vem-bre », « dé-fi-bril-la-teurs »), never inside a group of vowels nor before an
 * « x »; at least two letters before the cut and three after it, as French typesetting does. The word unchanged when it
 * has no such place.
 */
export function syllabes(mot: string): string {
  const m = mot.toLowerCase();
  const voyelle = (k: number) => VOYELLE.test(m[k]) && !(m[k] === "u" && k > 0 && (m[k - 1] === "q" || m[k - 1] === "g") && k + 1 < m.length && VOYELLE.test(m[k + 1]));
  const coupes: number[] = [];
  let k = 0;
  while (k < m.length && !voyelle(k)) k++;
  while (k < m.length) {
    while (k < m.length && voyelle(k)) k++;
    const debut = k;
    while (k < m.length && !voyelle(k)) k++;
    if (k >= m.length) break;
    // The consonants between two vowels, a letter or a group that makes one sound each.
    const unites: number[] = [];
    for (let i = debut; i < k; ) {
      unites.push(i);
      i += i + 1 < k && UNE.test(m.slice(i, i + 2)) ? 2 : 1;
    }
    const n = unites.length;
    let coupe = unites[n - 1];
    if (n >= 2 && LIQUIDE.test(m.slice(unites[n - 2], k))) coupe = unites[n - 2];
    if (m[coupe] !== "x" && coupe >= 2 && mot.length - coupe >= 3) coupes.push(coupe);
  }
  let out = "", de = 0;
  for (const c of coupes) { out += mot.slice(de, c) + "­"; de = c; }
  return out + mot.slice(de);
}

/**
 * The long words of a tile's figure cut where French cuts them, only when they are longer than their line: from eight
 * letters, their soft hyphens put in (`syllabes`, not in a word with a capital, a name), and the word in a box never
 * wider than its line (`.mc`), so that it goes to the next line whole where it fits there. A soft hyphen alone also cuts
 * a word that fits on the next line, to fill the end of the line before it (« d'éruption » at 320 px). A compound word
 * (« Sainte-Suzanne, », « rendez-vous ») in the same box: whole where it fits, else cut at its own hyphen. Text only:
 * the tags, what an entity writes and the text of a `.nm`, `.nw` or `.nb` (nobreak) are left as they are.
 */
export function motsLongs(html: string): string {
  const mots = (texte: string) =>
    texte
      .split(/([ \t\n]+)/)
      .map((jeton) => {
        const cut = jeton.replaceAll(/\p{L}{8,}/gu, (w) => (w[0] === w[0].toLowerCase() ? syllabes(w) : w));
        return cut !== jeton || /\p{L}-\p{L}/u.test(jeton) ? `<span class="mc">${cut}</span>` : jeton;
      })
      .join("");
  let out = "", de = 0, garde = false;
  while (de < html.length) {
    const ouvre = html.indexOf("<", de);
    const ferme = ouvre < 0 ? -1 : html.indexOf(">", ouvre);
    const fin = ferme < 0 ? html.length : ouvre;
    out += garde ? html.slice(de, fin) : mots(html.slice(de, fin));
    if (ferme < 0) break;
    const balise = html.slice(ouvre, ferme + 1);
    garde = balise === `<span class="nm">` || balise === `<span class="nw">` || balise === `<span class="nb">`;
    out += balise;
    de = ferme + 1;
  }
  return out;
}

/**
 * A tile's figure, in the bold of the titles: its narrow no-break spaces become plain no-break spaces. In that font at
 * weight 800, the narrow one is 2.6 px wide at 24 px, and « 1\u202f151 » reads « 1151 » at 390 px. The running text
 * keeps the narrow one. Its long words cut where French cuts them, only when they are longer than their line (`motsLongs`).
 */
export function enGrand(html: string): string {
  return motsLongs(html.replace(/\u202f/g, "\u00a0"));
}

/** « Saint-Denis, Saint-Paul et Salazie ». */
export function enumeration(xs: string[]): string {
  return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} et ${xs.at(-1)}` : xs.join("");
}

/**
 * The commune to say beside a station: its own, when it is not `commune` (the one the answer or the page is about) and
 * the station's name does not say it already (« Saint-Leu - CIRAD », « Bellevue Bras-Panon »). Undefined otherwise, and
 * for a copy of before that does not hold it.
 */
export function communeDite(s: { station: string; commune?: string }, commune: string): string | undefined {
  if (!s.commune || s.commune === commune) return undefined;
  return ` ${normalize(s.station)} `.includes(` ${normalize(s.commune).replace(/^(?:le|la|les|l) /, "")} `) ? undefined : s.commune;
}

/**
 * Where a station of another commune than `commune` stands and how far, to put after its name: « à Grand-Coude, à
 * 9 km », or « , à 8,5 km » for « Bellevue Bras-Panon », whose name says it (Salazie, whose nearest station with a
 * temperature is Bellevue, 480 m up on the windward side). Empty for a station of the commune itself.
 */
export function ailleurs(s: { station: string; commune?: string; distance_km?: number | null }, commune: string): string {
  if (!s.commune || s.commune === commune) return "";
  const dite = communeDite(s, commune);
  return `${dite ? ` ${aCommune(dite)}` : ""}${s.distance_km != null ? `, à ${fr(s.distance_km)} km` : ""}`;
}

/**
 * What makes a station speak less well for the place, in a few words, from its warnings (tools/representativeness.ts,
 * fit): « 249 m plus haut », « autre versant\u00a0: est ». The pages say it where they name the station, as the tools do in
 * full. Nothing for a station of relevance « bonne ».
 */
export function ecartsCourts(s: { avertissements?: string[]; pertinence?: string }): string[] {
  if (!s.pertinence || s.pertinence === "bonne") return [];
  return (s.avertissements ?? []).flatMap((w) => {
    // « 1\u202f270 m »: the warning writes its thousands (fr).
    const alt = /^La station est (\d+(?:\u202f\d{3})*) m (plus haut|plus bas) que /.exec(w);
    if (alt) return [`${nombre(Number(alt[1].replace(/\u202f/g, "")))} m ${alt[2]}`];
    const side = /^La station est sur le versant (\S+)/.exec(w);
    if (side) return [`autre versant\u00a0: ${side[1] === "centre" ? "cirques et plaines" : side[1]}`];
    return [];
  });
}

export function show(r: Reading): string {
  if (r.variable === "vent_direction" && typeof r.valeur === "number") return `${compass(r.valeur)} (${r.valeur}°)`;
  const v = typeof r.valeur === "number" ? fr(r.valeur) : r.valeur;
  const unit = r.unite ? ` ${r.unite}` : "";
  return `${v}${unit}${r.nature === "derive" ? " (calculée)" : ""}`;
}

export function when(time: Date, now: Date) {
  const age = ageMinutes(time, now);
  // Models otherwise tend to read a bare "09:00" as UTC.
  return { heure_mesure: localTime(time), fuseau: "heure de La Réunion (UTC+4)", age_min: age, age_texte: ageText(age) };
}

/** Pieces of a résumé put one after the other as sentences: a point after a piece that does not end with one (. ! ? …), never two. */
export const phrases = (parts: (string | null | undefined)[]) =>
  parts.filter((x): x is string => !!x?.trim()).map((x) => x.trimEnd()).map((x) => (/[.!?…]$/.test(x) ? x : `${x}.`)).join(" ");

/**
 * A place found on part of its name only, on a name close to the one asked, or whose name other communes' places bear
 * too: said first in the answer, so that « Bellecombe » read as the Rempart de Bellecombe, or « Bellevue » read as
 * Salazie's, is not taken for the place meant. Undefined for a name found whole and borne by no other commune's place.
 */
export function placeWarning(asked: string, r: Resolution): string | undefined {
  if (r.correspondance === "exacte" && r.autres.length) {
    const p = r.lieu;
    return `Plusieurs lieux s'appellent « ${asked.trim()} » : réponse pour ${p.nom} (${p.type}, ${p.commune}) ; il y a aussi ${r.autres.map((a) => `${a.nom} (${a.type}, ${a.commune})`).join(", ")}. Le dire à l'utilisateur et, s'il parlait d'un autre, redemander avec le nom de sa commune.`;
  }
  if ((r.correspondance !== "partielle" || r.ignores) && r.correspondance !== "approchee") return undefined;
  const p = r.lieu;
  // A part of the island (places/regions.ts): its chief town stands for it, its communes said.
  if (r.region) return `«\u00a0${asked.trim()}\u00a0» est une partie de l'île, pas un lieu\u00a0: réponse pour ${r.region.pour}, sa ville principale. ${majuscule(r.region.nom)} compte ${r.region.communes.join(", ")} (zone ${r.region.zone} de la vigilance de Météo-France). Le dire à l'utilisateur et lui proposer de donner sa commune.`;
  if (r.tient_lieu) return `«\u00a0${asked.trim()}\u00a0» compris comme ${p.nom} (${p.type}, ${p.commune}), un lieu de ce secteur, pas tout le secteur\u00a0: le dire à l'utilisateur.`;
  return `«\u00a0${asked.trim()}\u00a0» compris comme ${p.nom} (${p.type}, ${p.commune}), dont le nom ne correspond ${r.correspondance === "approchee" ? "qu'à peu près" : "qu'en partie"}\u00a0: le dire à l'utilisateur.`;
}

export function placeBlock(asked: string, r: Resolution) {
  const p = r.lieu;
  return {
    avertissement: placeWarning(asked, r),
    demande: asked,
    trouve: p.nom,
    type: p.type,
    commune: p.commune || undefined,
    altitude_m: p.altitude_m ?? undefined,
    versant: versant(p.lon, p.lat),
    correspondance: r.correspondance,
    // A road is long: the answer is for one point of it, said so, not for the whole of it.
    route: p.type === "route" ? `Une route\u00a0: la réponse vaut pour un point de son tracé, ${aCommune(p.commune)}, pas pour toute sa longueur.` : undefined,
    autres_possibilites: r.autres.length ? r.autres.map((a) => `${a.nom} (${a.type}, ${a.commune})`) : undefined,
    // A point given by its coordinates is in the commune of the nearest known place: an estimate, said so.
    commune_d_apres: r.proche ? `Commune du lieu connu le plus proche, ${r.proche.nom}, à ${String(r.proche.km).replace(".", ",")} km du point : près d'une limite de commune, le point peut être dans la voisine.` : undefined,
    // Said, so that a place not known is not taken for the commune named beside it.
    mots_ignores: r.ignores ? `«\u00a0${r.ignores.join(" ")}\u00a0» laissé de côté\u00a0: la réponse vaut pour ${le(p.nom)}.` : undefined,
  };
}

// Every source credited so far, by name: what the citation of an answer is made from (citer.ts).
const CREDITED = new Map<string, SourceInfo>();

export const credited = (nom: string) => CREDITED.get(nom);

export function credits(sources: SourceInfo[]) {
  for (const s of sources) CREDITED.set(s.nom, s);
  return sources.map((s) => ({ source: s.nom, licence: s.licence, attribution: s.attribution }));
}

/**
 * « 25/10/2026 » from « 2026-10-25 »: the day a bundled list was read or its file published, in `mis_a_jour`, which
 * fraicheur.ts gives as the data's date instead of the call's « à l'instant » (23/11/2026).
 */
export const jourDuFichier = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** A tool's answer, each link to a site that asks for it with its mention beside it (mentions.ts). */
export function text(payload: unknown) {
  return { content: [{ type: "text" as const, text: withMentions(payload) }] };
}

export function notFound(asked: string) {
  return {
    ...text({
      // « Paris », « Maurice »: not to be read as a place of the island that was not found.
      erreur: offIsland(asked) ? `«\u00a0${asked.trim()}\u00a0» n'est pas à La Réunion\u00a0: ces données ne couvrent que La Réunion.` : `Lieu introuvable à La Réunion : « ${asked} ».`,
      conseil:
        "Donner une commune (Saint-Paul, Cilaos…), une plage (Boucan Canot, l'Hermitage…), un quartier, un sommet, " +
        "ou des coordonnées « latitude, longitude » (ex. « -21.05, 55.22 »).",
    }),
    isError: true,
  };
}

/**
 * A range, said once when its two ends read the same: « 26,2 °C », not « 26,2 °C à 26,2 °C ». The ends are compared
 * as they are written, so that two values rounded alike count as one.
 */
export function fourchette(bas: string, haut: string, entre = " à "): string {
  return bas === haut ? haut : `${bas}${entre}${haut}`;
}

/** A sentence's first letter in capital: « aujourd'hui à 18:00 » after a full stop. */
export const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * An answer said once where it repeats, for a tool only (the pages read the rows): each list of at least two flat rows
 * (no object inside) becomes `{ colonnes, lignes }`, null where a row lacks a field, and a text the same on every row
 * is said once, in `pour_toutes_les_lignes`, when that is shorter. Nothing is dropped. The keys in `garder` are left as they are, whole.
 */
export function enTableaux(v: unknown, garder: ReadonlySet<string> = new Set()): unknown {
  if (Array.isArray(v)) {
    const items = v.map((x) => enTableaux(x, garder));
    const flat = (x: unknown): x is Record<string, unknown> =>
      !!x && typeof x === "object" && !Array.isArray(x) && Object.values(x).every((y) => !y || typeof y !== "object" || Array.isArray(y));
    if (items.length < 2 || !items.every(flat)) return items;
    const rows = items as Record<string, unknown>[];
    const cles = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const premier = rows[0];
    const communs = cles.filter((k) => typeof premier[k] === "string" && rows.every((r) => r[k] === premier[k]));
    const colonnes = cles.filter((k) => !communs.includes(k));
    const tableau = {
      colonnes,
      lignes: rows.map((r) => colonnes.map((k) => r[k] ?? null)),
      ...(communs.length ? { pour_toutes_les_lignes: Object.fromEntries(communs.map((k) => [k, premier[k]])) } : {}),
    };
    // Few rows with sparse fields: the rows may be shorter.
    return JSON.stringify(tableau).length < JSON.stringify(rows).length ? tableau : rows;
  }
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, garder.has(k) ? x : enTableaux(x, garder)]));
}

/** A tool's answer said in tables ({@link enTableaux}), for the tool only; an error stays as it is. */
export async function enTableauxOutil<R extends { content: { type: "text"; text: string }[]; isError?: boolean }>(answer: Promise<R>, garder: ReadonlySet<string> = new Set()): Promise<R> {
  const r = await answer;
  if (r.isError) return r;
  return { ...r, content: [{ type: "text", text: JSON.stringify(enTableaux(JSON.parse(r.content[0].text), garder)) }] };
}
