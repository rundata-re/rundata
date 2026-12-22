import { left } from "../budget.js";
import type { Cache, Cached } from "../cache.js";
import { ageMinutes, ageText, daysApart, localTime } from "../geo.js";
import { resolvePlace } from "../places/resolve.js";
import * as cc from "../providers/coupures-courant.js";
import * as edf from "../providers/edf.js";
import { why } from "../types.js";
import { type CourantAnswer, courantBlock, courantCopy } from "./courant.js";
import { credits, fr, notFound, paire, placeBlock, text } from "./format.js";

/**
 * EDF's columns that produce, its name for each and whether it is renewable, as EDF titles them: the columns `charbon`
 * and `diesel` kept their keys, but EDF titles them « Biomasse (MW) » and « Bioliquide (MW) », renewable (its yearly
 * balance for 2024, 92.5 % renewable). Not the batteries (`stockage`): they give back what the others produced.
 */
const SOURCES: [keyof edf.Mix, string, boolean][] = [
  ["photovoltaique", "solaire photovoltaïque", true],
  ["eolien", "éolien", true],
  ["hydraulique", "hydraulique", true],
  ["bioenergies", "bioénergies", true],
  ["charbon", "biomasse", true],
  ["diesel", "bioliquide", true],
  ["turbines_combustion", "turbines à combustion", false],
];

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/**
 * What the shares are of: the columns that produce, the batteries left out, in charge or not, and a column's small
 * negative values (its own use, the turbines at -0.25 MW) taken as 0. The MW said stay EDF's own `total`.
 */
export function produced(m: edf.Mix): number {
  return SOURCES.reduce((s, [k]) => s + Math.max(0, m[k] as number), 0);
}

/** What the renewable filières produce, as `produced` counts. */
export function renewable(m: edf.Mix): number {
  return SOURCES.filter(([, , enr]) => enr).reduce((s, [k]) => s + Math.max(0, m[k] as number), 0);
}

/** The share of each source and the renewable part, from one line of production, both of what produces (`produced`). */
export function breakdown(m: edf.Mix) {
  const total = produced(m);
  const parts = SOURCES.filter(([k]) => (m[k] as number) > 0.05).map(([k, nom, enr]) => ({
    filiere: nom,
    mw: Math.round((m[k] as number) * 10) / 10,
    part_pct: Math.round(((m[k] as number) / total) * 1000) / 10,
    renouvelable: enr,
  }));
  return { parts: parts.sort((a, b) => b.mw - a.mw), renouvelable_pct: Math.round((renewable(m) / total) * 1000) / 10 };
}

/** Hours that are not "optimal", run together per day: « jeudi 23/10 de 18h à 21h : heures de pointe (recharge conseillée 50 %) ». */
export function constraints(hours: edf.Hour[]) {
  const out: { debut: string; fin: string; signal: string; recharge_conseillee_pct: number }[] = [];
  for (const h of hours) {
    if (h.signal_horaire_texte === "Optimal") continue;
    const last = out[out.length - 1];
    const end = new Date(Date.parse(h.dateheure) + 3600_000).toISOString();
    if (last && last.signal === h.signal_horaire_texte && Date.parse(last.fin) === Date.parse(h.dateheure)) last.fin = end;
    else out.push({ debut: new Date(h.dateheure).toISOString(), fin: end, signal: h.signal_horaire_texte, recharge_conseillee_pct: h.signal_horaire_taux_recharge_conseille });
  }
  const days = out.map((c) => {
    const d = new Date(Date.parse(c.debut) + 4 * 3600_000);
    const m = (iso: string) => {
      const [h, mn] = localTime(new Date(iso)).split(" ")[1].split(":").map(Number);
      return h * 60 + mn;
    };
    const [start, end] = paire(m(c.debut), m(c.fin));
    return { jour: `${WEEKDAYS[d.getUTCDay()]} ${localTime(new Date(c.debut)).split(" ")[0]}`, heures: `de ${start} à ${end}`, debut: Date.parse(c.debut), signal: c.signal.toLowerCase(), recharge_conseillee_pct: c.recharge_conseillee_pct };
  });
  // The same hours day after day said once (« du samedi 21/11 au jeudi 26/11, chaque jour de 18 h à 22 h »): six
  // identical lines were a fifth of the answer (21/11/2026), and the page lists them the same way.
  const runs: (typeof days)[] = [];
  for (const d of days) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    const same = last && last.heures === d.heures && last.signal === d.signal && last.recharge_conseillee_pct === d.recharge_conseillee_pct;
    if (same && d.debut - last.debut === 86400_000) run.push(d);
    else runs.push([d]);
  }
  return runs.map((run) => ({
    quand: run.length > 1 ? `du ${run[0].jour} au ${run[run.length - 1].jour}, chaque jour ${run[0].heures}` : `${run[0].jour} ${run[0].heures}`,
    signal: run[0].signal,
    recharge_conseillee_pct: run[0].recharge_conseillee_pct,
  }));
}

async function settle<T>(p: Promise<{ value: T }>): Promise<T | null> {
  try {
    return (await p).value;
  } catch (err) {
    console.error(`source ${edf.SOURCE.id} indisponible:`, why(err));
    return null;
  }
}

/**
 * The power cuts the mairies relay, from the copy the scheduled event keeps (web/partagees.ts): read, never fetched
 * while a call of the Worker waits. Outside the Worker (the local server, the tests), built when there is no copy.
 */
async function cuts(cache: Cache) {
  const copy = await cache.peek<CourantAnswer>("web:courant").catch(() => undefined);
  if (copy || left() !== Infinity) return copy;
  return cache.get("web:courant", 3600, () => courantCopy()).catch((err) => (console.error(`source ${cc.SOURCE.id} indisponible:`, why(err)), undefined));
}

/**
 * Past this age EDF's latest line is no longer the production of now. EDF publishes a line every 5 minutes, about
 * 5 minutes after its time (17:45 put online at 17:50 on 05/11/2026); in the 24 hours it kept that day, two lines were
 * at most 15 minutes apart. An hour is several lines missed, never a line late.
 */
export const PERIMEE_MIN = 60;

/** The time of a line, with its day when it is not today's, a line of 23:55 read at 00:05 included: « à 17:35 », « le 04/11 à 23:55 ». */
const quand = (t: Date, now: Date) => (daysApart(t, now) === 0 ? `à ${localTime(t).split(" ")[1]}` : `le ${localTime(t).replace(" ", " à ")}`);

/**
 * Said first when EDF's latest line is older than PERIMEE_MIN, in the validated words (05/11/2026): never that EDF
 * published nothing since, which is not known (our reading may be what fails). « Dernière mesure de production lue chez
 * EDF : le 04/11 à 04:35, il y a 23 h. Ce n'est pas la production de maintenant. » From the line's « 04/11 04:35 ».
 */
export const perimeeTexte = (dayTime: string, age: number) =>
  `Dernière mesure de production lue chez EDF : le ${dayTime.replace(" ", " à ")}, ${ageText(age)}. Ce n'est pas la production de maintenant.`;

/** Said in place of the production when EDF did not answer and no copy of it is kept: no figure, and where to look. */
export const PRODUCTION_MUETTE = `EDF ne répond pas pour le moment\u00a0: aucune mesure de la production d'électricité à donner. Elle est publiée sur ${edf.SOURCE.url}.`;

/** « 30/10 à 22:00 », when EDF last updated the signal's dataset. */
const annonce = (iso: string) => localTime(new Date(iso)).replace(" ", " à ");

/**
 * The latest line of production: edf:mix, or the page's copy of the day (edf:journee) when it holds a newer one, peeked
 * without asking EDF again. The two copies are read at different times: on 20/11/2026 the tool said 12:10 while
 * /electricite and resume_du_jour said 12:15 (audit of the AI tools).
 */
export async function newestMix(cache: Cache): Promise<Cached<edf.Mix>> {
  const [mx, day] = await Promise.all([edf.mix(cache).catch((err) => err as Error), cache.peek<edf.Journee>("edf:journee").catch(() => undefined)]);
  const d = day?.value?.lignes?.length ? edf.latest(day) : undefined;
  if (mx instanceof Error) {
    if (d) return d;
    throw mx;
  }
  return d && Date.parse(d.value.date) > Date.parse(mx.value.date) ? d : mx;
}

// `live`: the latest line when the caller has read it already (the page's copy, with its 24 hours).
// `complet`: every field of the mairies' notices, for the page's copy (its commune tiles); the tool's answer for the
// island says each notice briefly (tools/courant.ts courantBlock).
export async function electricite(cache: Cache, now = new Date(), lieu?: string, live?: Promise<Cached<edf.Mix>>, complet = false) {
  const res = lieu?.trim() ? resolvePlace(lieu) : null;
  if (lieu?.trim() && !res) return notFound(lieu);
  const [m, sig, courant] = await Promise.all([settle(live ?? newestMix(cache)), settle(edf.signal(cache, now)), cuts(cache)]);
  const hours = sig?.heures;
  const coupures = courantBlock(courant, res?.lieu.commune, now, !complet);
  if (!m && !hours && !courant) {
    return { ...text({ erreur: "EDF ne répond pas pour le moment.", consulter: edf.SOURCE.url }), isError: true };
  }
  const parts: string[] = [];
  let production;
  if (m) {
    const b = breakdown(m);
    const t = new Date(m.date);
    const age = ageMinutes(t, now);
    const filieres = `Principales filières : ${b.parts.slice(0, 4).map((p) => `${p.filiere} ${fr(p.part_pct)} %`).join(", ")}.`;
    // A line of yesterday said « à 04:35 » was read as this morning's (05/11/2026): its age first, the value in the past.
    const avertissement = age > PERIMEE_MIN ? perimeeTexte(localTime(t), age) : undefined;
    parts.push(
      avertissement
        ? `${avertissement} La production était alors de ${fr(Math.round(m.total))} MW, dont ${fr(b.renouvelable_pct)} % renouvelable. ${filieres}`
        : `Production d'électricité ${quand(t, now)} (${ageText(age)}) : ${fr(Math.round(m.total))} MW, dont ${fr(b.renouvelable_pct)} % renouvelable. ${filieres}`,
    );
    production = {
      heure_mesure: `${localTime(t)} heure de La Réunion`,
      age_min: age,
      ...(avertissement && { perimee: true, avertissement }),
      total_mw: Math.round(m.total * 10) / 10,
      ...b,
      statut: m.statut === "Estimé" ? "estimé (télémesures, consolidé chaque mois)" : m.statut,
    };
  } else {
    // EDF unread and no copy kept, but the mairies' notices answered: say so, never a silent answer without production.
    parts.push(PRODUCTION_MUETTE);
  }
  let signal;
  if (hours) {
    const nowHour = hours.find((h) => Date.parse(h.dateheure) <= now.getTime() && now.getTime() < Date.parse(h.dateheure) + 3600_000);
    const next = constraints(hours.filter((h) => Date.parse(h.dateheure) + 3600_000 > now.getTime()));
    const cyclone = hours.some((h) => h.cyclone_en_cours);
    // EDF's terms: « EDF » and the dataset's last update with its data (31/10/2026).
    // An announcement of EDF for this hour, not a measurement (31/10/2026).
    if (nowHour) parts.push(`Météo de l'électricité EDF pour cette heure : ${nowHour.signal_horaire_texte.toLowerCase()}${sig?.mis_a_jour ? ` (annoncée par EDF le ${annonce(sig.mis_a_jour)})` : ""}.`);
    parts.push(
      next.length
        ? `Moments à éviter pour les gros usages (recharge de véhicule, chauffe-eau, clim) : ${next.slice(0, 4).map((c) => `${c.quand} (${c.signal})`).join("\u00a0; ")}.`
        : "Aucune période de tension annoncée par EDF dans les jours qui viennent.",
    );
    if (cyclone) parts.push("EDF signale une situation cyclonique.");
    signal = {
      // The hour it is for, « 06/11 14:00 »: the page says its day and its hour, never « cette heure ».
      maintenant: nowHour ? { de: localTime(new Date(nowHour.dateheure)), signal: nowHour.signal_horaire_texte, couleur: nowHour.signal_horaire_couleur, recharge_conseillee_pct: nowHour.signal_horaire_taux_recharge_conseille } : undefined,
      periodes_de_tension: next,
      jusqu_au: hours.length ? localTime(new Date(hours[hours.length - 1].dateheure)).split(" ")[0] : undefined,
      mis_a_jour: sig?.mis_a_jour ? localTime(new Date(sig.mis_a_jour)) : undefined,
      cyclone_en_cours: cyclone,
      explication:
        "Signal horaire d'EDF : « optimal » = réseau à l'aise\u00a0; « heures de pointe » (souvent 18\u00a0h–21\u00a0h)\u00a0; « contraint » et « très contraint » = " +
        "réseau tendu, décaler les gros usages. La recharge conseillée est la part de la puissance de recharge d'un véhicule électrique.",
    };
  }
  // A mairie's site that did not answer: in the validated words, as in coupures_annoncees.injoignable.
  const silent = (coupures.injoignable ?? []).map((s) => s.texte);
  if (res) parts.unshift(coupures.avis?.length ? coupures.avis[0].texte : coupures.note ?? "", ...silent);
  else parts.push(...silent);
  return text({
    ...(res ? { lieu: placeBlock(lieu!, res) } : {}),
    resume: parts.filter(Boolean).join(" "),
    production,
    ...(!m && { consulter: edf.SOURCE.url }),
    meteo_electricite: signal,
    coupures_annoncees: coupures,
    avertissements: [
      "La Réunion n'est pas reliée au réseau européen : toute l'électricité est produite sur l'île, d'où les périodes de tension.",
      "La part renouvelable est celle publiée par filière, hors stockage.",
    ],
    // The mairies' notices credited here, in this instance: the copy's own credits were registered where it was built,
    // so citer named EDF alone (audit of the AI tools, 20/11/2026). Only when one of their notices is in the answer:
    // « rundata.re ne lit pas d'avis… pour Saint-Denis » credited five mairies that gave nothing to it.
    sources: credits(courant && (coupures.avis?.length || coupures.sans_date_a_venir) ? [edf.SOURCE, cc.SOURCE] : [edf.SOURCE]),
  });
}
