import type { Cache } from "../cache.js";
import { localTime } from "../geo.js";
import * as gdacs from "../providers/cyclones.js";
import * as cmrs from "../providers/cmrs-carte.js";
import * as cmrsTrace from "../providers/cmrs-trace.js";
import { SITE_URL } from "./citer.js";
import * as mf from "../providers/vigilance.js";
import { why } from "../types.js";
import { credits, text } from "./format.js";
import * as prefecture from "../providers/prefecture.js";
import { when } from "./injoignable.js";
import { ecolesBlock, ORSEC, quotidienLine } from "./ecoles.js";
import { cyclone as cycloneAlert, lectureGardee } from "./vigilance.js";
import { jourFr, kmh, mesures, PASSES, passeOf, rafale, RAIN_NOTE, records, total, type Passe } from "../historique/cyclones-passes.js";
import { SOURCE as CLIMAT } from "../providers/climat.js";

/** « 03/02 à 10:00 », heure de La Réunion. */
const at = (iso: string) => localTime(new Date(iso)).replace(" ", " à ");
/** « 03/02/2026 ». */
const date = (iso: string) => {
  const l = localTime(new Date(iso)).split(" ")[0];
  return `${l}/${new Date(new Date(iso).getTime() + 4 * 3600_000).getUTCFullYear()}`;
};
export const OFFICIAL = {
  meteo_france: mf.OFFICIEL_CYCLONE,
  vigilance: mf.SOURCE.url,
  prefecture: "https://www.reunion.gouv.fr",
};

/**
 * Before the orange alert (or with no alert), what the /cyclones page shows: the link to /kit-cyclone, here with the
 * plan's own line on the kit (the same words as that page, p. 17; test/cyclones.test.ts checks they stay the same).
 */
export const SE_PREPARER = {
  conseil: "Vérifiez vos réserves (conserves, eau, piles pour radio et lampes, médicaments,…) au sein de votre kit d'urgence",
  d_apres: `${ORSEC.nom}, p. 17`,
  page: `${SITE_URL}/kit-cyclone`,
};
/** What /cyclones says under the alert scale, at all times, and the tool with it: the radio when the mobile network falls. */
export const RADIO = "Écoutez la radio en cas de cyclone\u00a0: le réseau mobile peut tomber.";
/** Whether to lead to the kit, on the page and in the tool alike: up to the pré-alerte (niveau ≤ 2), and with no alert. */
export const kitAvantOrange = (ecoles?: { niveau: number }) => (ecoles?.niveau ?? -1) <= 2;

const COMMON = {
  a_savoir:
    "Nom, stade et heure du dernier avis de chaque système, d'après le CMRS de La Réunion (Météo-France), le centre chargé des cyclones du sud-ouest de l'océan Indien, repris par GDACS toutes les 6 heures : " +
    "ils peuvent avoir quelques heures de retard. Trajectoire et bulletins officiels : consulter le site officiel de Météo-France. " +
    "Pour savoir quoi faire, seules comptent l'alerte cyclonique de la préfecture et les bulletins de Météo-France.",
  phases_alerte:
    "À La Réunion, la préfecture déclenche : la pré-alerte cyclonique (menace dans les jours à venir, s'informer), l'alerte orange (danger dans les 24 heures, se préparer), " +
    "l'alerte rouge (danger imminent, se confiner), l'alerte violette (confinement strict, même les secours ne circulent plus), puis la phase de sauvegarde (après le passage, rester prudent).",
  saison: "La saison cyclonique va de novembre à avril\u00a0; des systèmes se forment parfois hors saison.",
};

const plat = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Whether the RSMC's bulletin `b` is about GDACS's system `s`: the same name, or the same number while GDACS has no name. */
export function memeSysteme(s: gdacs.Systeme, b: cmrsTrace.Suivi): boolean {
  const n = /^système n° (\d+) \(non baptisé\)$/.exec(s.nom);
  return n ? Number(n[1]) === b.systeme : !!b.nom && plat(b.nom) === plat(s.nom);
}

/**
 * An active system as the RSMC's last advisory names it: no position, distance, wind or forecast, which Météo-France's
 * official site gives. No stage when that advisory could not be read. `bulletin`: the RSMC's own bulletin on it
 * (providers/cmrs-trace.ts), read without GDACS; when its advisory is newer than GDACS's, its stage and time are given,
 * said as the bulletin's (`d_apres`): GDACS's list went unread for an hour or more on 08/12/2026, the RSMC's newer advisory
 * already out.
 */
export function activeRow(s: gdacs.Systeme, avis: gdacs.Avis | undefined, ancien = false, bulletin?: cmrsTrace.Suivi) {
  const b = bulletin && bulletin.heure > (avis?.heure ?? "") ? bulletin : undefined;
  return {
    nom: s.nom,
    stade: b?.stade ?? avis?.stade,
    dernier_avis: `${at(b?.heure ?? avis?.heure ?? s.fin)} (heure de La Réunion)`,
    ...(b && { d_apres: `bulletin du CMRS de La Réunion (Météo-France), WTIO31 FMEE n° ${b.numero}` }),
    // The advisory served is not the last one: an earlier one of the same system, or none read yet (providers/cyclones.ts
    // `actifs`). Said, so that no one takes it for the last.
    avis_a_lire: b ? (b.heure < s.fin ? AVIS_ANCIEN : undefined) : ancien ? AVIS_ANCIEN : avis ? undefined : AVIS_NON_LU,
    centre: s.centre,
    rapport: s.rapport,
  };
}

/** « Bertrand : cyclone tropical intense, d'après le bulletin du CMRS du 08/12 à 10:00. », as the tool and the page say it. */
export function activePhrase(r: ReturnType<typeof activeRow>): string {
  const name = r.nom.charAt(0).toUpperCase() + r.nom.slice(1);
  const when = r.dernier_avis.replace(" (heure de La Réunion)", "");
  return r.stade ? `${name} : ${r.stade}, d'après ${r.d_apres ? "le bulletin" : "l'avis"} du CMRS du ${when}.` : `${name} : dernier avis du CMRS le ${when}.`;
}

/**
 * A system the RSMC follows that GDACS does not list yet (providers/cmrs-trace.ts): « zone perturbée n° 2 », or its stage and
 * name once named, and its bulletin's time and number. Never its position nor its forecast (agreement of 02/11/2026).
 */
export function suiviRow(s: cmrsTrace.Suivi) {
  return {
    systeme: s.nom ? `${s.stade} ${s.nom}` : `${s.stade} n° ${s.systeme}`,
    stade: s.stade,
    // The advisory's time (its position's), as for the systems GDACS lists (activeRow), not the bulletin's issue.
    dernier_avis: `${at(s.heure)} (heure de La Réunion)`,
    source: `Météo-France, CMRS de La Réunion, bulletin WTIO31 FMEE n° ${s.numero}`,
  };
}

export const AVIS_ANCIEN = "Un avis plus récent du CMRS est publié, pas encore lu ici.";
export const AVIS_NON_LU = "Le stade de son dernier avis n'est pas encore lu ici.";

/** What a stage is, said after it where it could be read as a storm. */
const STADE_DIT: Record<string, string> = {
  "zone perturbée": "Une zone perturbée est le stade le plus faible\u00a0: ce n'est pas une tempête.",
};

/**
 * « 1 système suivi par le CMRS de La Réunion : zone perturbée n° 2, d'après son avis du 06/11 à 10:00 (heure de La
 * Réunion). Une zone perturbée est… »; without its count, for the page, whose figure says it.
 */
export function suiviPhrase(rows: ReturnType<typeof suiviRow>[], compte = true): string {
  const n = rows.length;
  const head = `${compte ? `${n} ` : ""}système${n > 1 ? "s" : ""} suivi${n > 1 ? "s" : ""} par le CMRS de La Réunion\u00a0: `;
  const items = rows.map((r) => `${r.systeme}, d'après son avis du ${r.dernier_avis}`).join("\u00a0; ");
  return [`${head}${items}.`, ...new Set(rows.map((r) => STADE_DIT[r.stade]).filter(Boolean))].join(" ");
}

export function seasonRow(s: gdacs.Systeme) {
  return {
    nom: s.nom,
    du: date(s.debut),
    au: date(s.fin),
    centre: s.centre,
    rapport: s.rapport,
  };
}

// reunion.gouv.fr can hang for seconds (24/10/2026): the answer does not wait for it longer than this.
const PREFECTURE_WAIT_MS = 3000;
/** The vigilance not read: said first, never an answer that reads as « no alert » (23/11/2026). */
export const ALERTE_NON_LUE = "L'alerte cyclonique de Météo-France n'a pas pu être lue à l'instant : voir vigilance.meteofrance.fr et la préfecture (reunion.gouv.fr).";

/**
 * The prefecture not answering and no decision kept: a decision published since may be missing, said with the day and
 * hour of the attempt (La Réunion's, as the cyclone's section not read says it: a copy served after midnight stays
 * right) and where they are published, never an answer that reads as « no decision ».
 */
export const prefectureMuette = (now: Date) =>
  `La préfecture n'a pas répondu ${when(localTime(now))}\u00a0: une décision publiée depuis peut manquer ici. Ses décisions sont publiées sur ${OFFICIAL.prefecture}.`;

/** The cyclone alert of the prefecture through Météo-France's vigilance, and what it means for the schools; `non_lue` when it cannot be read, undefined without the key. */
async function alert(cache: Cache, now: Date) {
  if (!mf.enabled()) return undefined;
  try {
    // The prefecture's last decision beside the bulletin: never more than the bulletin's wait, and none when it fails.
    // `undefined` when the prefecture fails or is late with no decision kept; `null` when it answers without one.
    const decision = prefecture.cyclone(cache).then((x) => x.value, () => undefined);
    const [lue, c] = await Promise.all([mf.vigilance(cache), Promise.race([decision, new Promise<undefined>((r) => setTimeout(() => r(undefined), PREFECTURE_WAIT_MS))])]);
    const v = lue.value;
    // The cyclone's section of the prefecture not read: a decision may be missing, said beside the alert.
    const silent = (await prefecture.rubriqueNonLue(cache, now).catch(() => undefined)) ?? (c === undefined ? prefectureMuette(now) : undefined);
    return { texte: cycloneAlert(v, now), ecoles: ecolesBlock(v, now, c), vie_quotidienne: quotidienLine(v, now), injoignable: silent, lecture: lectureGardee(lue) };
  } catch (err) {
    console.error(`source ${mf.SOURCE.id} indisponible:`, why(err));
    return { non_lue: ALERTE_NON_LUE };
  }
}

/** The past cyclones with a page, for the tool's description. */
export const PASSES_LIST = PASSES.map((p) => `${p.nom} ${p.annee}`).join(", ");

/** A past cyclone: its passage as the named document writes it, and what Météo-France's stations measured. */
export function passe(c: Passe) {
  const { jours, stations } = mesures(c);
  const gusts = stations
    .map((s) => ({ s, g: rafale(s, jours) }))
    .filter((x): x is { s: (typeof stations)[number]; g: { ms: number; jour: string } } => !!x.g)
    .sort((a, b) => b.g.ms - a.g.ms);
  const page = `https://rundata.re/cyclones/${c.slug}`;
  return text({
    cyclone: `${c.nom} (${c.annee})`,
    passage: c.passage,
    passage_d_apres: { document: c.document.titre, auteur: c.document.auteur, lien: c.document.url },
    alerte_cyclonique: c.alerte ? `${c.alerte}, d'après le même document` : undefined,
    jours: jours.map(jourFr),
    pluie_du_jour: RAIN_NOTE,
    stations_les_plus_arrosees: stations.slice(0, 15).map((s) => ({
      station: s.station,
      altitude_m: s.alt,
      pluie_mm: Object.fromEntries(jours.map((d, i) => [jourFr(d), s.rr?.[i] ?? null])),
      total_mm: total(s.rr),
    })),
    rafales_les_plus_fortes: gusts.slice(0, 10).map(({ s, g }) => ({ station: s.station, jour: jourFr(g.jour), rafale_kmh: kmh(g.ms), rafale_ms: g.ms })),
    stations: { avec_pluie: stations.filter((s) => s.rr).length, avec_rafale: gusts.length },
    records_battus: records(c).map((r) => ({
      station: r.station,
      jour: jourFr(r.jour),
      ...(r.quoi === "pluie" ? { pluie_mm: r.mm } : { rafale_kmh: kmh(r.ms!), rafale_ms: r.ms }),
      record_de_la_station: `mesures depuis ${r.depuis}`,
    })),
    selon_meteo_france: c.extraits
      ? {
          attribution: `Citations de Météo-France, mot pour mot (${c.document.titre}, ${c.extraits.reference}) : à attribuer à Météo-France, jamais à rundata.re.`,
          // Fixed keys, for a model to read: the sentence that introduces the quotes, then the quotes.
          intro: c.extraits.intro,
          citations: c.extraits.citations,
          a_savoir: c.extraits.note,
        }
      : undefined,
    page,
    a_savoir: `Seulement ce que les stations ont mesuré et le passage tel que le document cité l'écrit : ni victimes, ni dégâts. Toutes les stations sur ${page}.`,
    sources: credits([CLIMAT]),
  });
}

/** The RSMC's forecast track map as an answer gives it: its address on rundata.re and its caption (wording validated on 27/10). */
export function carteOfficielle(c: cmrs.Carte | undefined) {
  if (!c?.image) return undefined;
  return {
    image: `${SITE_URL}${cmrs.imagePath(c.image.empreinte)}`,
    legende: `Source : Météo-France. Carte de prévision de trajectoire du CMRS de La Réunion\u00a0; son heure d'émission est écrite sur la carte. Lue sur le site de Météo-France le ${at(c.image.lue)} (heure de La Réunion).`,
    source: "Météo-France",
    // A condition of the agreement, beside the map wherever it is shown.
    officiel: mf.officiel(mf.OFFICIEL_CYCLONE),
  };
}

/** `lieu` is still accepted, for the clients that send it, and has no effect: no distance is computed any more. */
export async function cyclones(cache: Cache, _lieu: string | undefined, now = new Date(), nom?: string) {
  if (nom?.trim()) {
    const c = passeOf(nom);
    if (c) return passe(c);
  }
  const officiel = mf.officiel(mf.OFFICIEL_CYCLONE);

  // The alert is read beside GDACS's list, not after it: a slow list no longer leaves the prefecture's copy no time
  // within the answer's wait (server.ts TOOL_WAIT_MS; 06/11/2026, its copy served 48 minutes old). It never throws.
  const alerted = alert(cache, now);
  let list: gdacs.Systeme[];
  let saisonsLues = false;
  try {
    const lu = await gdacs.systemes(cache, now);
    saisonsLues = lu.saisons;
    list = lu.value.filter((s) => s.debut <= now.toISOString());
  } catch (err) {
    console.error(`source ${gdacs.SOURCE.id} indisponible:`, why(err));
    // The RSMC's own bulletins are read without GDACS (providers/cmrs-trace.ts `passage`): the systems they follow are
    // said beside the error.
    const [a, suivis] = await Promise.all([alerted, cmrsTrace.suivisKept(now).then((l) => l.map(suiviRow))]);
    return {
      ...text({
        erreur: "Le suivi des systèmes tropicaux (GDACS) ne répond pas pour le moment.",
        resume: suivis.length ? `${suiviPhrase(suivis)} ${officiel}` : undefined,
        suivi_cmrs: suivis.length ? suivis : undefined,
        alerte_cyclonique: a?.texte ?? a?.non_lue,
        lecture_alerte: a?.lecture,
        injoignable: a?.injoignable,
        ecoles: a?.ecoles,
        ...COMMON,
        officiel,
        consulter: OFFICIAL,
        sources: credits([gdacs.SOURCE, ...(suivis.length ? [cmrsTrace.SOURCE] : [])]),
      }),
      isError: true,
    };
  }

  const [active, a, bulletins] = await Promise.all([gdacs.actifs(cache, list, now), alerted, cmrsTrace.suivisKept(now)]);
  const alerte = a?.texte;
  const lies = new Set<cmrsTrace.Suivi>();
  const rows = active.map((x) => {
    const b = bulletins.find((y) => memeSysteme(x.systeme, y));
    if (b) lies.add(b);
    return activeRow(x.systeme, x.avis, x.ancien, b);
  });
  // GDACS lists a system hours or days after the RSMC follows it, and its list may go unread: meanwhile, the RSMC's own
  // bulletins say it, beside the systems GDACS lists.
  const suivis = bulletins.filter((b) => !lies.has(b)).map(suiviRow);
  const parBulletin = suivis.length > 0 || rows.some((r) => r.d_apres);
  // The RSMC's map, kept by the scheduled event while a system is active or followed by the RSMC: only when it follows
  // the newest bulletin.
  const carte = rows.length || suivis.length ? carteOfficielle(await cmrs.kept()) : undefined;
  const season = gdacs.seasonOf(now);
  const previous = `${Number(season.nom.slice(0, 4)) - 1}-${season.nom.slice(0, 4)}`;
  const thisSeason = list.filter((s) => s.debut >= season.debut);
  const lastSeason = list.filter((s) => s.debut < season.debut);
  const lastOne = list[0];

  const parts: string[] = [];
  if (alerte) parts.push(alerte);
  // An alert from a copy: said with the time of its read, beside it.
  if (a?.lecture) parts.push(a.lecture);
  if (a?.non_lue) parts.push(a.non_lue);
  if (a?.injoignable) parts.push(a.injoignable);
  if (rows.length) {
    parts.push(`${rows.length} système${rows.length > 1 ? "s" : ""} tropical${rows.length > 1 ? "aux" : ""} actif${rows.length > 1 ? "s" : ""} dans le sud-ouest de l'océan Indien.`);
    for (const r of rows) {
      parts.push(activePhrase(r));
      if (r.avis_a_lire) parts.push(r.avis_a_lire);
    }
  }
  if (suivis.length) parts.push(suiviPhrase(suivis));
  if (!rows.length && !suivis.length) {
    parts.push("Aucun système tropical actif dans le sud-ouest de l'océan Indien.");
    parts.push(
      thisSeason.length
        ? `Saison ${season.nom} : ${thisSeason.length} système${thisSeason.length > 1 ? "s" : ""} jusqu'ici.`
        : `Saison ${season.nom} : aucun système pour le moment.`,
    );
    if (lastOne) parts.push(`Dernier système : ${lastOne.nom}, du ${date(lastOne.debut)} au ${date(lastOne.fin)}.`);
  }
  // Météo-France's link last, with no full stop after its address.
  parts.push(officiel);

  return text({
    resume: parts.join(" "),
    alerte_cyclonique: alerte ?? a?.non_lue,
    lecture_alerte: a?.lecture,
    injoignable: a?.injoignable,
    vie_quotidienne: a?.vie_quotidienne,
    ecoles: a?.ecoles,
    se_preparer: kitAvantOrange(a?.ecoles) ? SE_PREPARER : undefined,
    radio: RADIO,
    systemes_actifs: rows.length ? rows : undefined,
    suivi_cmrs: suivis.length ? suivis : undefined,
    carte_officielle: carte,
    saison_en_cours: { nom: season.nom, systemes: thisSeason.map(seasonRow) },
    // Never a past season said empty when its copy was not read: only the last days are known then.
    saison_precedente: rows.length || !saisonsLues ? undefined : { nom: previous, systemes: lastSeason.map(seasonRow) },
    cyclone_passe: nom?.trim()
      ? `Pas de mesures sur rundata.re pour « ${nom.trim()} »\u00a0; cyclones passés disponibles : ${PASSES_LIST}.`
      : undefined,
    ...COMMON,
    officiel,
    consulter: OFFICIAL,
    sources: credits([gdacs.SOURCE, ...(parBulletin ? [cmrsTrace.SOURCE] : []), ...(alerte ? [mf.SOURCE] : [])]),
  });
}
