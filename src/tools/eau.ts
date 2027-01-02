import { apresCyclone } from "../eau/cyclone.js";
import { outOfBudget } from "../budget.js";
import { type Cache, illisible } from "../cache.js";
import { distanceKm } from "../geo.js";
import { INSEE } from "../places/insee.js";
import { normalize, resolvePlace, type Resolution } from "../places/resolve.js";
import * as baignades from "../providers/baignades.js";
import { lues } from "../eau/distributeurs.js";
import * as requin from "../eau/requin.js";
import { bathRead, keptTap, silentBath, silentTap, storedCopy, tapRead, tooOld, type Ile } from "../eau/ile.js";
import * as potable from "../providers/eaupotable.js";
import * as notices from "../providers/avis-eau.js";
import { doNotDrink, drySaid, noticeRow } from "./coupures.js";
import { why } from "../types.js";
import { bounded } from "../lectures.js";
import { a, credits, enumeration, notFound, placeBlock, text } from "./format.js";

export type Sujet = "robinet" | "baignade";

const NEAR_KM = 5;
const SHOWN = 6;
const BATHING_WORDS = /\b(plage|baignade|baigner|bassin|lagon|mer|nager|eau de mer)\b/;
const TAP_WORDS = /\b(robinet|potable|boire|buvable|eau courante|reseau)\b/;

const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Which water the question is about, when the caller did not say: by its words, then by the kind of place. */
export function sujetOf(lieu: string, res: Resolution | null): Sujet[] {
  const q = normalize(lieu);
  if (TAP_WORDS.test(q)) return ["robinet"];
  if (BATHING_WORDS.test(q) || res?.lieu.type === "plage" || res?.lieu.type === "bassin" || siteNamed(lieu)) return ["baignade"];
  return ["robinet", "baignade"];
}

const words = (s: string) => normalize(s).split(" ").filter((t) => t.length > 2 && !["des", "les", "reseau", "haut", "hauts", "bas"].includes(t));

/** The network serving the place asked, when its name or one of its quartiers says so. */
export function networkFor(reseaux: potable.Reseau[], place: string, commune: string): potable.Reseau | null {
  const asked = words(place).filter((t) => !words(commune).includes(t));
  if (!asked.length) return null;
  let best: potable.Reseau | null = null;
  let top = 0;
  let tie = false;
  for (const r of reseaux) {
    const have = new Set(words(`${r.nom} ${r.quartiers.join(" ")}`));
    const n = asked.filter((t) => have.has(t)).length;
    if (n > top) [best, top, tie] = [r, n, false];
    else if (n === top && n > 0) tie = true;
  }
  return top && !tie ? best : null;
}

/** Said instead of the ARS's conclusion on a sample it published none for, here and on the pages: never one of ours. */
export const SANS_CONCLUSION = "l'ARS n'a pas publié de conclusion pour ce prélèvement";

/** « Entérocoques : 7 pour 100 mL (limite ≤ 0 pour 100 mL) ». */
export const depasse = (x: potable.Depassement) => `${x.parametre} : ${x.resultat} (limite ${x.limite})`;

/** The samples off the limits, one line per day: the ARS often samples several taps of a network the same day. */
function byDay(bad: potable.Prelevement[]) {
  const days = new Map<string, { date: string; prelevements: number; depassements: string[] }>();
  for (const s of bad) {
    const d = days.get(day(s.date)) ?? { date: day(s.date), prelevements: 0, depassements: [] };
    d.prelevements++;
    for (const x of s.depassements) {
      const line = depasse(x);
      if (!d.depassements.includes(line)) d.depassements.push(line);
    }
    days.set(d.date, d);
  }
  return [...days.values()].map((d) => ({ ...d, depassements: d.depassements.length ? d.depassements : undefined }));
}

export function networkRow(r: potable.Reseau, samples: potable.Prelevement[]) {
  const mine = samples.filter((s) => s.reseaux.includes(r.code));
  const bad = mine.filter((s) => !s.conforme);
  const last = mine[0];
  return {
    reseau: r.nom,
    quartiers: r.quartiers.length ? r.quartiers.join("\u00a0; ") : undefined,
    derniere_analyse: last ? day(last.date) : "aucune depuis 6 mois",
    // Within the limits of quality only: the ARS also checks the references of quality, which its conclusion says
    // (« conforme aux limites de qualité et non conforme aux références de qualité »), quoted as the page does.
    derniere_analyse_dans_les_limites: last ? last.conforme : undefined,
    conclusion_ars: last?.conclusion?.trim() || undefined,
    analyses_6_mois: mine.length,
    non_conformes_6_mois: bad.length,
    non_conformites: bad.length ? byDay(bad).slice(0, 4) : undefined,
  };
}

export function tapSentence(row: ReturnType<typeof networkRow>, where: string): string {
  if (!row.analyses_6_mois) return `Pas d'analyse publiée depuis 6 mois pour le réseau ${row.reseau} ${where}.`;
  // The ARS's conclusion quoted, as on the page: never « conforme » alone where the references of quality are not met.
  const said = row.conclusion_ars ? `, conclusion de l'ARS : « ${row.conclusion_ars.replace(/\.$/, "")} »` : "";
  // Without a conclusion, what is above its limit, of the same day (byDay: the newest first).
  const over = (row.non_conformites?.[0]?.depassements ?? []).map((x) => `, ${x}`).join("");
  const last = `dernière analyse le ${row.derniere_analyse}${row.derniere_analyse_dans_les_limites ? said || `\u00a0: valeurs dans les limites de qualité\u00a0; ${SANS_CONCLUSION}` : ` : HORS DES LIMITES DE QUALITÉ${said || `${over}\u00a0; ${SANS_CONCLUSION}`}`}`;
  const bad = row.non_conformes_6_mois
    ? `${row.non_conformes_6_mois} analyse${row.non_conformes_6_mois > 1 ? "s" : ""} sur ${row.analyses_6_mois} hors des limites de qualité en 6 mois`
    : `toutes dans les limites de qualité en 6 mois (${row.analyses_6_mois})`;
  return `Eau du robinet, réseau ${row.reseau} ${where} : ${last}\u00a0; ${bad}.`;
}

/** The ARS's site did not answer in the call's time, and no copy of the site: said, with what to do instead. */
const BAIGNADE_MUETTE = "Le site de l'ARS, qui publie les résultats des plages et bassins, ne répond pas pour le moment\u00a0: réessayer plus tard, ou regarder l'affichage sur la plage.";
const ANALYSES_MUETTES = "Les analyses du contrôle sanitaire de l'ARS (Hub'Eau) ne répondent pas pour le moment.";
/** The same two, when the source answered and our read of it failed (cache.ts `illisible`, 01/12/2026). */
const BAIGNADE_ILLISIBLE = "Le site de l'ARS, qui publie les résultats des plages et bassins, répond, mais rundata.re n'arrive pas à le lire pour le moment\u00a0: réessayer plus tard, ou regarder l'affichage sur la plage.";
const ANALYSES_ILLISIBLES = "Hub'Eau, qui publie les analyses du contrôle sanitaire de l'ARS, répond, mais rundata.re n'arrive pas à le lire pour le moment.";
/** Whether a failed read is ours (the source answered), not a source that does not answer; a budget refusal is neither. */
const unreadErr = (err: unknown) => illisible(err) && !outOfBudget(err);

/**
 * A source silent for more than 7 days, its half of the island's copy too old to be shown (eau/ile.ts KEPT_MAX_MS):
 * the answer says so, in the words of /eau, instead of an error.
 */
class Silent extends Error {}

/**
 * A distributor's « ne pas boire » notice in force for the commune, if its feed is read; never fails the answer. Said
 * as coupures_eau says it (coupures.ts drySaid): its distributor and its sectors, never the whole commune's nor the
 * ARS's (23/11/2026, Dionéo's notice for one sector of Saint-Denis).
 */
async function notice(cache: Cache, commune: string, now: Date) {
  try {
    const n = doNotDrink((await notices.avis(cache)).value, commune);
    return n ? { said: drySaid(n, commune), row: noticeRow(n, now) } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The tap water of a commune from the island's copy (eau/ile.ts), Hub'Eau silent: what the copy keeps, a summary per
 * commune and each network's last sample, never the samples one by one. A district asked: its network, when the copy
 * names it among its districts.
 */
function keptRows(c: Ile["communes"][number], res: Resolution) {
  const asked = res.lieu.type === "commune" ? null
    : networkFor((c.reseaux_detail ?? []).map((r) => ({ nom: r.reseau, quartiers: r.quartiers }) as potable.Reseau), res.lieu.nom, c.commune);
  if (asked) {
    const watched = c.a_surveiller.find((r) => r.reseau === asked.nom);
    if (watched) return { resume: tapSentence(watched, a(res.lieu.nom)), reseau: watched };
    const r = c.reseaux_detail!.find((x) => x.reseau === asked.nom)!;
    const said = r.conclusion ? `, conclusion de l'ARS : « ${r.conclusion.trim().replace(/\.$/, "")} »` : `\u00a0; ${SANS_CONCLUSION}`;
    return {
      resume: r.derniere_analyse
        ? `Eau du robinet, réseau ${r.reseau} ${a(res.lieu.nom)} : dernière analyse le ${day(r.derniere_analyse)}${said}\u00a0; toutes dans les limites de qualité en 6 mois.`
        : `Pas d'analyse publiée depuis 6 mois pour le réseau ${r.reseau} ${a(res.lieu.nom)}.`,
      reseau: { reseau: r.reseau, quartiers: r.quartiers.join("\u00a0; ") || undefined, derniere_analyse: r.derniere_analyse ? day(r.derniere_analyse) : undefined, conclusion_ars: r.conclusion?.trim() || undefined },
    };
  }
  const bad = c.a_surveiller.filter((r) => r.non_conformes_6_mois);
  return {
    resume: `Eau du robinet ${a(c.commune)} : ${c.reseaux} réseau${c.reseaux > 1 ? "x" : ""}, ${c.analyses_6_mois} analyse${c.analyses_6_mois > 1 ? "s" : ""} en 6 mois` +
      (bad.length
        ? `\u00a0; analyses hors des limites de qualité sur ${bad.map((r) => `${r.reseau} (${r.non_conformes_6_mois})`).join(", ")}.`
        : c.analyses_6_mois ? ", toutes dans les limites de qualité." : ".") +
      (c.reseaux > 1 ? " La qualité dépend du réseau qui dessert le quartier : préciser le quartier." : ""),
    ...(c.derniere_analyse ? { derniere_analyse: day(c.derniere_analyse) } : {}),
    reseaux_a_surveiller: c.a_surveiller,
  };
}

/*
 * The ARS's and the bathing sites' reads without a copy are bounded in a tool call (lectures.ts `bounded`): the call's
 * deadline plus 3 s, then said not answered and ended after the answer. 22/11/2026: the ARS's site silent, its two tries
 * (8 then 12 s) waited for, qualite_eau answered in 20 and 28 s, the assistants gone before it.
 */
async function robinet(cache: Cache, res: Resolution, now: Date) {
  const commune = res.lieu.commune;
  const insee = INSEE[commune];
  if (!insee) return { resume: "Commune introuvable pour l'eau du robinet." };
  const [analyses, avis] = await Promise.all([bounded(potable.SOURCE.id, potable.commune(cache, insee, now)).catch((err: unknown) => err as Error), notice(cache, commune, now)]);
  const warn = avis ? { resume_avis: avis.said, avis_ne_pas_boire: avis.row } : {};
  if (analyses instanceof Error) {
    // Hub'Eau silent for more than 7 days, by the island's copy: said since when, as on /eau (23/11/2026).
    const copy = await storedCopy(cache, now);
    const silent = copy && tooOld(tapRead(copy), now) ? silentTap(tapRead(copy), !!copy.communes_illisible) : undefined;
    // Less than 7 days: the commune's row of the copy, with the time it was read and the sentence of /eau (23/11/2026).
    const kept = copy && !silent ? copy.communes.find((c) => c.commune === commune) : undefined;
    if (copy && kept) {
      console.error(`source ${potable.SOURCE.id} indisponible, copie de l'île reprise:`, why(analyses));
      const note = keptTap(tapRead(copy), unreadErr(analyses));
      const { resume, ...rows } = keptRows(kept, res);
      return { resume: [warn.resume_avis, resume, note].filter(Boolean).join(" "), ...warn, ...rows, copie: note };
    }
    // Hub'Eau down: the distributor's « ne pas boire » notice, read apart, is still the answer (04/11/2026, Saint-Benoît).
    if (!avis) throw silent ? new Silent(silent) : analyses;
    console.error(`source ${potable.SOURCE.id} indisponible:`, why(analyses));
    const unread = !silent && unreadErr(analyses);
    return { resume: `${warn.resume_avis} ${silent ?? (unread ? ANALYSES_ILLISIBLES : ANALYSES_MUETTES)}`, ...warn, analyses_indisponibles: true, ...(unread && { analyses_illisibles: true }) };
  }
  const { value } = analyses;
  const rows = value.reseaux.map((r) => networkRow(r, value.prelevements));
  const own = res.lieu.type === "commune" ? null : networkFor(value.reseaux, res.lieu.nom, commune);
  if (own) {
    const row = networkRow(own, value.prelevements);
    return { resume: [warn.resume_avis, tapSentence(row, a(res.lieu.nom))].filter(Boolean).join(" "), ...warn, reseau: row, autres_reseaux_de_la_commune: rows.length - 1 };
  }
  const ordered = rows.sort((x, y) => y.non_conformes_6_mois - x.non_conformes_6_mois || x.reseau.localeCompare(y.reseau));
  const badNets = ordered.filter((r) => r.non_conformes_6_mois);
  const total = value.prelevements.length;
  const resume = `Eau du robinet ${a(commune)} : ${value.reseaux.length} réseau${value.reseaux.length > 1 ? "x" : ""}, ${total} analyse${total > 1 ? "s" : ""} en 6 mois` +
    (badNets.length
      ? `\u00a0; analyses hors des limites de qualité sur ${badNets.map((r) => `${r.reseau} (${r.non_conformes_6_mois})`).join(", ")}.`
      : total ? ", toutes dans les limites de qualité." : ".") +
    (value.reseaux.length > 1 ? " La qualité dépend du réseau qui dessert le quartier : préciser le quartier." : "");
  // The commune's newest analysis, of any network: the age of the answer, not the first network's (ranked by its
  // non-conformities). A notice in force dates it instead, as before.
  const newest = value.prelevements[0];
  return { resume: [warn.resume_avis, resume].filter(Boolean).join(" "), ...warn, ...(!avis && newest ? { derniere_analyse: day(newest.date) } : {}), reseaux: ordered };
}

export function siteRow(r: baignades.Results, now: Date, from?: { lon: number; lat: number }) {
  const last = r.prelevements[0];
  const yearAgo = new Date(now.getTime() - 365 * 86400_000).toISOString().slice(0, 10);
  const year = r.prelevements.filter((s) => s.date >= yearAgo);
  return {
    site: r.site.nom,
    commune: r.site.commune,
    distance_km: from ? Math.round(distanceKm(from.lon, from.lat, r.site.lon, r.site.lat) * 10) / 10 : undefined,
    dernier_prelevement: last ? day(last.date) : "aucun",
    qualite_dernier_prelevement: last?.qualite ?? undefined,
    derniers_prelevements: r.prelevements.slice(0, SHOWN).map((s) => ({
      date: day(s.date),
      qualite: s.qualite ?? "non lue",
      enterocoques_100ml: s.enterocoques,
      e_coli_100ml: s.e_coli,
    })),
    mauvais_sur_12_mois: year.filter((s) => s.qualite === "mauvaise").length || undefined,
    prelevements_en_retard: sansPrelevement(last?.date, now),
    classement: r.classement?.texte && !/non class/i.test(r.classement.texte) ? `${r.classement.texte} (saison ${r.classement.saison})` : undefined,
  };
}

/** Two samples missed (one every two weeks): from four weeks without one, the gap is said. */
const GAP_DAYS = 28;

/**
 * What a last sample this old means, said beside it: « Aucun prélèvement publié par l'ARS depuis le 15/09/2026 (7
 * semaines), ni aucun pour la saison commencée le 01/10/2026. » (04/11/2026: none published for six weeks, the page of
 * the new season still the old one's). `last`: « YYYY-MM-DD ».
 */
export function sansPrelevement(last: string | undefined, now: Date): string | undefined {
  if (!last) return undefined;
  const days = Math.floor((now.getTime() + 4 * 3600_000 - Date.parse(`${last}T00:00:00Z`)) / 86400_000);
  if (days < GAP_DAYS) return undefined;
  const start = `${baignades.season(now) - 1}-10-01`;
  return `Aucun prélèvement publié par l'ARS depuis le ${day(last)} (${Math.floor(days / 7)} semaines)` +
    (last < start ? `, ni aucun pour la saison commencée le ${day(start)}` : "") + ".";
}

/**
 * No sample of the season under way, a month after it began, the last ones all of the season before (24/11/2026:
 * none on the ministry's site, the ARS's own site has its yearly leaflet only, Hub'Eau has no bathing API): said
 * first, on /eau and by the tool, with its dates, and that those results do not say the water of today. `lasts`:
 * each site's last sample, « DD/MM/YYYY ». Undefined in the season's first month, or with a sample of the season.
 */
export function saisonSansPrelevement(lasts: (string | undefined)[], now: Date): string | undefined {
  const iso = lasts.filter((x): x is string => !!x && /^\d\d\/\d\d\/\d{4}$/.test(x)).map((x) => x.split("/").reverse().join("-")).sort();
  const start = `${baignades.season(now) - 1}-10-01`;
  const last = iso.at(-1);
  if (!last || last >= start || !sansPrelevement(start, now)) return undefined;
  const one = iso.length === 1;
  return `Aucun prélèvement de baignade publié par l'ARS pour la saison commencée le ${day(start)}\u00a0: ` +
    (one ? `le dernier résultat est celui de la saison passée, du ${day(last)}, et ne dit` : `les derniers résultats sont ceux de la saison passée, jusqu'au ${day(last)}, et ne disent`) +
    " pas la qualité de l'eau aujourd'hui.";
}

/**
 * The sites' sentences, a gap the two share said once after them (06/11/2026: the same sentence after each of the two
 * beaches of L'Hermitage): « Pour les deux sites : aucun prélèvement publié… ».
 */
export function bathSentences(rows: Omit<ReturnType<typeof siteRow>, "derniers_prelevements">[]): string {
  const gap = rows[0]?.prelevements_en_retard;
  const pour = rows.length === 2 ? "les deux sites" : `les ${rows.length} sites`;
  const shared = rows.length > 1 && !!gap && rows.every((r) => r.prelevements_en_retard === gap);
  if (shared) return `${rows.map((r) => bathSentence(r, false)).join(" ")} Pour ${pour}\u00a0: ${gap.charAt(0).toLowerCase()}${gap.slice(1)}`;
  // Gaps of different dates (Saint-Paul's nine: the 15 and the 22/09, the same sentence nine times): each site's
  // sentence has its last sample's date already, the gap is said once with its range of weeks.
  const gaps = rows.map((r) => /^Aucun prélèvement publié par l'ARS depuis le \S+ \((\d+) semaines\)(.*)$/.exec(r.prelevements_en_retard ?? ""));
  if (rows.length > 1 && gaps.every((g) => g && g[2] === gaps[0]![2])) {
    const weeks = gaps.map((g) => Number(g![1]));
    const lo = Math.min(...weeks), hi = Math.max(...weeks);
    return `${rows.map((r) => bathSentence(r, false)).join(" ")} Pour ${pour}\u00a0: aucun prélèvement publié par l'ARS depuis le dernier de chacun (${lo === hi ? lo : `${lo} à ${hi}`} semaines)${gaps[0]![2]}`;
  }
  return rows.map((r) => bathSentence(r)).join(" ");
}

function bathSentence(row: Omit<ReturnType<typeof siteRow>, "derniers_prelevements">, gap = true): string {
  if (!row.qualite_dernier_prelevement) return `${row.site} : pas de prélèvement publié.`;
  return `${row.site} : eau de ${row.qualite_dernier_prelevement} qualité au dernier prélèvement (${row.dernier_prelevement})` +
    (row.mauvais_sur_12_mois ? `, ${row.mauvais_sur_12_mois} mauvais résultat${row.mauvais_sur_12_mois > 1 ? "s" : ""} sur 12 mois` : "") + "." +
    (gap && row.prelevements_en_retard ? ` ${row.prelevements_en_retard}` : "");
}

/** A supervised site whose name the question carries (« bassin Bleu » is the one of Saint-Benoît, not another). */
export function siteNamed(lieu: string): baignades.Site | null {
  const q = new Set(words(lieu));
  const scored = baignades.SITES.map((s) => {
    // The words of the site's own name: not « plage », not its commune (« Plage du centre-ville de Saint-Leu »), not
    // « Bains », which Saint-Gilles-les-Bains carries as well as L'Étang-Salé-les-Bains.
    const common = new Set([...words(s.commune), "plage", "bassin", "saint", "sainte", "ville", "centre", "bains"]);
    // A name made of common words only (« Plage du centre-ville de Saint-Pierre ») is found by all of them but « plage ».
    const distinct = words(s.nom).filter((t) => !common.has(t));
    const own = distinct.length ? distinct : words(s.nom).filter((t) => t !== "plage" && t !== "bassin");
    return { s, n: own.length && own.every((t) => q.has(t)) ? own.length : 0 };
  }).filter((x) => x.n).sort((x, y) => y.n - x.n);
  return scored[0]?.s ?? null;
}

/**
 * Each site's row, read from the ARS's site; when it does not answer (22/11/2026, 30 s without a byte, while /eau still
 * showed its copy), the row of the island's copy that /eau shows (eau/ile.ts), with its gap said again for today and the
 * time of the copy. No copy, or the site not in it: the failure stands.
 */
async function siteRows(cache: Cache, sites: baignades.Site[], now: Date, from?: { lon: number; lat: number }) {
  return Promise.all(sites.map(async (s) => {
    try {
      return { row: siteRow((await bounded(baignades.SOURCE.id, baignades.results(cache, s, now))).value, now, from), copie: undefined, illisible: false };
    } catch (err) {
      const copy = await storedCopy(cache, now);
      // Read more than 7 days ago: not shown, the ARS's site said silent since then, as on /eau (23/11/2026).
      if (copy && tooOld(bathRead(copy), now)) throw new Silent(silentBath(bathRead(copy), !!copy.baignades_illisible));
      const kept = copy?.baignades.find((b) => b.site === s.nom && b.commune === s.commune);
      if (!copy || !kept) throw err;
      const { lon: _lon, lat: _lat, ...row } = kept;
      const last = row.dernier_prelevement.split("/").reverse().join("-");
      return {
        row: {
          ...row,
          distance_km: from ? Math.round(distanceKm(from.lon, from.lat, s.lon, s.lat) * 10) / 10 : undefined,
          prelevements_en_retard: /^\d{4}-\d{2}-\d{2}$/.test(last) ? sansPrelevement(last, now) : undefined,
        },
        // The time the copy's bathing sites were read: older than the copy when the ARS's site was silent then too.
        copie: bathRead(copy),
        // The ARS's site answered this read, and our read of it failed: said apart in the note (copyNote).
        illisible: unreadErr(err),
      };
    }
  }));
}

/**
 * Said when a site's row comes from the island's copy: the ARS's site did not answer, and when the copy was read. Only
 * some of the sites from it (the others read live): those sites named, the note is not the others'.
 */
function copyNote(read: { row: { site: string }; copie?: string; illisible?: boolean }[]): string | undefined {
  const kept = read.filter((x) => x.copie);
  if (!kept.length) return undefined;
  const t = new Date(Date.parse(kept[0].copie!) + 4 * 3600_000).toISOString();
  const which = kept.length < read.length ? ` pour ${enumeration(kept.map((x) => x.row.site))}` : "";
  const how = kept.every((x) => x.illisible) ? "répond, mais rundata.re n'arrive pas à le lire" : "ne répond pas";
  return `Le site de l'ARS ${how}${which}${NB}: résultats de la dernière lecture de rundata.re, le ${day(t)} à ${t.slice(11, 16)} (heure de La Réunion).`;
}

async function baignade(cache: Cache, res: Resolution, now: Date, lieu: string) {
  const named = siteNamed(lieu);
  if (named) {
    const read = await siteRows(cache, [named], now);
    const [{ row }] = read;
    const note = copyNote(read);
    return { resume: ((saison) => (saison ? `${saison} ${bathSentence(row, false)}` : bathSentence(row)))(saisonSansPrelevement([row.dernier_prelevement], now)) + (note ? ` ${note}` : ""), sites: [row], ...(note ? { copie: note } : {}) };
  }
  const near = baignades.SITES
    .map((s) => ({ s, d: distanceKm(res.lieu.lon, res.lieu.lat, s.lon, s.lat) }))
    .sort((x, y) => x.d - y.d);
  // A commune asked: all its sites, as on /eau (Saint-Pierre has 5, Saint-Paul 9); a place: the two nearest.
  const ofCommune = res.lieu.type === "commune" ? near.filter((x) => x.s.commune === res.lieu.commune) : [];
  const picked = ofCommune.length ? ofCommune : near.filter((x) => x.d <= NEAR_KM).slice(0, 2);
  if (!picked.length) {
    return {
      resume: `Aucun site de baignade contrôlé par l'ARS à moins de ${NEAR_KM} km ${a(res.correspondance === "coordonnees" ? res.lieu.nom : res.lieu.commune || res.lieu.nom)}\u00a0; le plus proche : ${near[0].s.nom} (${near[0].s.commune}, ${Math.round(near[0].d)} km).`,
      sites_controles: baignades.SITES.map((s) => `${s.nom} (${s.commune})`),
    };
  }
  const read = await siteRows(cache, picked.map((x) => x.s), now, res.lieu);
  // Past the two nearest, a commune's sites without their latest samples (Saint-Paul's nine were 14 KB): asked by name,
  // a site gives them.
  const note = copyNote(read);
  const rows = read.map(({ row }, i) => {
    if (i < 2) return row;
    const { derniers_prelevements: _, ...rest } = row;
    return rest;
  });
  return {
    // Nothing of the season: said first, the sites' sentences without their gap (each row keeps it).
    resume: ((saison) => (saison ? `${saison} ${bathSentences(rows.map((r) => ({ ...r, prelevements_en_retard: undefined })))}` : bathSentences(rows)))(saisonSansPrelevement(rows.map((r) => r.dernier_prelevement), now)) + (note ? ` ${note}` : ""),
    sites: rows,
    ...(note ? { copie: note } : {}),
    ...(rows.length > 2 ? { detail: "Les derniers prélèvements des deux sites les plus proches\u00a0; pour un autre site, rappeler l'outil avec son nom." } : {}),
  };
}

const NB = "\u00a0";

/**
 * The note under the tap water, worded for the site, with the communes whose notices are read (src/eau/distributeurs.ts):
 * for the tool, which shows a commune's « ne pas boire » notice itself, and for the /eau page, which shows none
 * (web/domains.ts, with a link to /coupures-eau after it).
 */
export function tapNote(where: "outil" | "page", now: Date = new Date()): string {
  const taken = where === "outil"
    ? `Il est repris pour les communes dont rundata.re lit les avis (${enumeration(lues(now))})${NB}: dans cette réponse quand une commune est demandée, et par l'outil coupures_eau.`
    : `Il est repris sur la page des coupures d'eau pour les communes dont rundata.re lit les avis (${enumeration(lues(now))}).`;
  return `Analyses du contrôle sanitaire de l'ARS, publiées un à deux mois après le prélèvement. Un avis temporaire «${NB}ne pas boire l'eau${NB}» (après de fortes pluies, une panne de chloration…) est publié par le distributeur, la mairie ou l'ARS. ${taken} Pour les autres communes, un avis peut être en cours sans apparaître ici${NB}: voir la mairie ou le distributeur.`;
}

const SEUILS =
  "euils par prélèvement (germes pour 100 mL) : bonne jusqu'à 100 entérocoques et 100 E. coli, " +
  "mauvaise au-delà de 370 entérocoques ou 1 000 E. coli. Après de fortes pluies, l'eau est souvent polluée pendant un à trois jours (ravines, rejets).";

/** What every answer says, the communes read at `now`'s hour in its tap note (tapNote). */
export const commonAt = (now: Date) => ({
  eau_du_robinet: tapNote("outil", now),
  eau_de_baignade: BAIGNADE,
});
const BAIGNADE = `Prélèvement toutes les deux semaines environ\u00a0; s${SEUILS}`;

/** The bathing note, without « toutes les deux semaines » when no sample was published for weeks (sansPrelevement). */
export const noteBaignade = (enRetard: boolean) => (enRetard ? `S${SEUILS}` : BAIGNADE);

export async function qualiteEau(cache: Cache, lieu: string | undefined, sujet?: Sujet, now = new Date()) {
  if (!lieu?.trim()) {
    return text({
      resume: "Préciser une commune, un quartier, une plage ou un bassin : la qualité de l'eau du robinet dépend du réseau, celle de la baignade du site.",
      sites_de_baignade_controles: baignades.SITES.map((s) => `${s.nom} (${s.commune})`),
      ...commonAt(now),
      risque_requin: requin.requinBlock(now),
      sources: credits([potable.SOURCE, baignades.SOURCE, requin.SOURCE]),
    });
  }
  const res = resolvePlace(lieu);
  if (!res) return notFound(lieu);
  const wanted = sujet ? [sujet] : sujetOf(lieu, res);
  const parts: Record<string, unknown> = {};
  const summary: string[] = [];
  const failed: string[] = [];
  // The parts whose source answered and our read of it failed (unreadErr): said apart from a source that does not answer.
  const unread = new Set<string>();
  await Promise.all(wanted.map(async (w) => {
    try {
      const part = w === "robinet" ? await robinet(cache, res, now) : await baignade(cache, res, now, lieu);
      parts[w === "robinet" ? "eau_du_robinet" : "baignade"] = part;
      if ((part as { analyses_indisponibles?: boolean }).analyses_indisponibles) failed.push(w);
      if ((part as { analyses_illisibles?: boolean }).analyses_illisibles) unread.add(w);
    } catch (err) {
      const src = w === "robinet" ? potable.SOURCE : baignades.SOURCE;
      console.error(`source ${src.id} indisponible:`, why(err));
      if (err instanceof Silent) parts[w === "robinet" ? "eau_du_robinet" : "baignade"] = { resume: err.message, ne_repond_plus: true };
      else if (unreadErr(err)) unread.add(w);
      failed.push(w);
    }
  }));
  // Guessed, not asked: no bathing part for a place far from any site checked.
  if (!sujet && wanted.length === 2 && !(parts.baignade as { sites?: unknown[]; ne_repond_plus?: boolean } | undefined)?.sites && !(parts.baignade as { ne_repond_plus?: boolean } | undefined)?.ne_repond_plus) delete parts.baignade;
  for (const k of ["eau_du_robinet", "baignade"]) {
    const p = parts[k] as { resume?: string } | undefined;
    if (p?.resume) summary.push(p.resume);
  }
  // A part that did not answer, the other one did: said in the resume, not only in `indisponible` (24/11/2026: the
  // answer without the bathing sites said nothing of them).
  if (summary.length) {
    if (failed.includes("robinet") && !parts.eau_du_robinet) summary.push(unread.has("robinet") ? ANALYSES_ILLISIBLES : ANALYSES_MUETTES);
    if (failed.includes("baignade") && !parts.baignade) summary.push(unread.has("baignade") ? BAIGNADE_ILLISIBLE : BAIGNADE_MUETTE);
  }
  // Both parts: their sentences are the answer's resume, said there once, not again in each part (Saint-Paul's were
  // 2.3 KB twice).
  if (summary.length > 1) {
    for (const k of ["eau_du_robinet", "baignade"]) {
      const p = parts[k] as { resume?: string; ne_repond_plus?: boolean } | undefined;
      if (p && !p.ne_repond_plus) { const { resume: _r, ...rest } = p; parts[k] = rest; }
    }
  }
  if (!summary.length) {
    return {
      ...text({ erreur: failed.length && failed.every((w) => unread.has(w)) ? "Le service qui publie les données de qualité de l'eau répond, mais rundata.re n'arrive pas à le lire pour le moment." : "Les données de qualité de l'eau ne répondent pas pour le moment.", consulter: [potable.SOURCE.url, baignades.SOURCE.url] }),
      isError: true,
    };
  }
  const dry = !!(parts.eau_du_robinet as { avis_ne_pas_boire?: unknown } | undefined)?.avis_ne_pas_boire;
  // The shark rule goes with a bathing answer, even when the ARS results did not come.
  const sea = wanted.includes("baignade") && (!!parts.baignade || failed.includes("baignade"));
  return text({
    lieu: placeBlock(lieu, res),
    resume: summary.join(" "),
    ...parts,
    indisponible: failed.length ? failed.map((f) => (f === "robinet" ? "eau du robinet" : "eau de baignade")) : undefined,
    a_savoir: {
      ...(wanted.includes("robinet") ? { eau_du_robinet: tapNote("outil", now), ...apresCyclone(now) } : {}),
      ...(wanted.includes("baignade") ? { eau_de_baignade: noteBaignade(!!(parts.baignade as { sites?: { prelevements_en_retard?: string }[] } | undefined)?.sites?.some((r) => r.prelevements_en_retard)) } : {}),
    },
    ...(sea ? { risque_requin: requin.requinBlock(now, res.lieu) } : {}),
    consulter: wanted.map((w) => (w === "robinet" ? "https://www.lareunion.ars.sante.fr" : baignades.SOURCE.url)),
    // A distributor's notice used: its source credited beside the ARS's (23/11/2026), and named in `citer` (citer.ts).
    sources: credits([potable.SOURCE, baignades.SOURCE, ...(sea ? [requin.SOURCE] : []), ...(dry ? [notices.SOURCE] : [])]),
  });
}
