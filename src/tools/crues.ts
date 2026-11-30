import { isScheduled } from "../budget.js";
import type { Cache } from "../cache.js";
import { ageMinutes, ageText, distanceKm, localTime } from "../geo.js";
import { normalize, resolvePlace } from "../places/resolve.js";
import * as vc from "../providers/vigicrues.js";
import { why } from "../types.js";
import { a, credits, de, fr, notFound, placeBlock, text } from "./format.js";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

// A gauge this close speaks for the place; past it, the nearest two are given anyway, with a note.
const NEAR_KM = 10;
const MAX_SHOWN = 4;
// Over half an hour, a river that moved less than this is steady: the gauges wobble by a centimetre or two.
const STEADY_M = 0.05;
const LATE_MINUTES = 30;

const hm = (t: number) => localTime(new Date(t)).split(" ")[1];
const dm = (iso: string) => localTime(new Date(iso)).slice(0, 11).replace(" ", " à ");

export interface Level {
  station: vc.Station;
  hauteur?: { t: number; v: number; tendance: "en hausse" | "en baisse" | "stable"; max3h: number };
  debit?: { t: number; v: number };
  /** Vigicrues answered for it with no level in the window (vigicrues.ts `NONE_PUBLISHED`). */
  vide?: true;
}

function last(list: [number, number][] | undefined) {
  return list?.length ? list[list.length - 1] : undefined;
}

export function level(station: vc.Station, h: vc.Readings, q: vc.Readings): Level {
  const hs = h[station.id];
  const now = last(hs);
  const out: Level = { station };
  if (hs && !hs.length) out.vide = true;
  if (now) {
    const before = [...hs].reverse().find(([t]) => t <= now[0] - 30 * 60_000);
    const d = before ? now[1] - before[1] : 0;
    out.hauteur = {
      t: now[0],
      v: now[1],
      tendance: d > STEADY_M ? "en hausse" : d < -STEADY_M ? "en baisse" : "stable",
      max3h: Math.max(...hs.map(([, v]) => v)),
    };
  }
  const qn = last(q[station.id]);
  if (qn) out.debit = { t: qn[0], v: qn[1] };
  return out;
}

/** Measured more than LATE_MINUTES ago: its level is said with its time, its trend never. */
const late = (l: Level, now: Date) => !!l.hauteur && ageMinutes(new Date(l.hauteur.t), now) > LATE_MINUTES;

/**
 * A flood's name as the DEAL writes it, said inside a parenthesis: « Cyclone Felleng (février 2013) » → « cyclone Felleng,
 * février 2013 », two floods of the same height joined by « et ». A name without its kind stays (« Belal »).
 */
export function crueDite(nom: string): string {
  return nom.split(/\s*\/\s*/).map((n) => n
    .replace(/^(Cyclone|Dépression|Forte|Fortes|Tempête)\b/u, (w) => w.toLowerCase())
    .replace(/\s*\(([^()]+)\)$/, ", $1")).join(", et ");
}

/** The smallest flood the DEAL keeps as a landmark: « 1,5 m (cyclone Dumile, janvier 2013) ». */
function landmark(s: vc.Station): string | undefined {
  const c = [...s.crues].sort((a, b) => a.hauteur_m - b.hauteur_m)[0];
  return c ? `${fr(c.hauteur_m)} m (${crueDite(c.nom)})` : undefined;
}

/**
 * « Mât - Escalier (rivière du Mât, Salazie) : 0,42 m, stable, 3,1 m³/s »; a station late at `now`, its last level and
 * its time, never a trend, which dates from before it: « … : 0,18 m à 04:00, pas de mesure plus récente ».
 */
export function sentence(l: Level, now?: Date): string {
  const s = l.station;
  if (l.hauteur && now && late(l, now)) return `${s.nom} (${s.riviere}, ${s.commune}) : ${fr(Math.round(l.hauteur.v * 100) / 100)} m à ${hm(l.hauteur.t)}, pas de mesure plus récente`;
  const parts = l.hauteur ? [`${fr(Math.round(l.hauteur.v * 100) / 100)} m, ${l.hauteur.tendance}`] : [l.vide ? vc.NONE_PUBLISHED : "pas de mesure récente"];
  if (l.debit) parts.push(`${fr(Math.round(l.debit.v * 100) / 100)} m³/s`);
  return `${s.nom} (${s.riviere}, ${s.commune}) : ${parts.join(", ")}`;
}

export function levelRow(l: Level, now: Date, km?: number) {
  const s = l.station;
  const age = l.hauteur ? ageMinutes(new Date(l.hauteur.t), now) : null;
  return {
    station: s.nom,
    riviere: s.riviere,
    commune: s.commune,
    ...(km != null ? { distance_km: Math.round(km * 10) / 10 } : {}),
    ...(l.hauteur
      ? {
          hauteur_m: Math.round(l.hauteur.v * 1000) / 1000,
          tendance_30_min: l.hauteur.tendance,
          hauteur_max_3h_m: Math.round(l.hauteur.max3h * 1000) / 1000,
          heure_mesure: localTime(new Date(l.hauteur.t)),
          age_texte: ageText(age!),
        }
      : { hauteur_m: null }),
    ...(l.debit ? { debit_m3s: Math.round(l.debit.v * 1000) / 1000 } : {}),
    ...(s.crues.length ? { crues_de_reference: s.crues } : {}),
    ...(age != null && age > LATE_MINUTES ? { avertissement: `Dernière mesure ${ageText(age)}.` } : {}),
    ...(!l.hauteur && l.vide ? { avertissement: `${cap(vc.NONE_PUBLISHED)}.` } : {}),
  };
}

// Vigicrues Réunion's guide (§ 4): the bulletins are made only while a river is in yellow vigilance or above. Out
// of one, the last bulletin's date is the end of the last episode, not the age of the levels.
const ONLY_IN_VIGILANCE = "Vigicrues Réunion n'en publie que lorsqu'au moins une rivière est en vigilance jaune ou plus";

/** « Vigilance crues orange pour la rivière des Galets ; jaune pour… », or that none is in force. */
export function vigilanceText(v: vc.Vigilance): string {
  if (!v.active) {
    return `Pas de vigilance crues en cours : toutes les rivières suivies sont au vert.${v.date ? ` Aucun bulletin de vigilance depuis le ${dm(v.date)} : ${ONLY_IN_VIGILANCE}.` : ""}`;
  }
  const by = (c: vc.Colour) => v.rivieres.filter((r) => r.couleur === c).map((r) => r.nom);
  const raised = (["rouge", "orange", "jaune"] as const).filter((c) => by(c).length).map((c) => `${c} pour ${by(c).join(", ")}`);
  return `Vigilance crues en cours (bulletin n° ${v.bulletin} du ${dm(v.date)}) : ${raised.length ? raised.join("\u00a0; ") : "toutes les rivières au vert"}.` +
    (v.observations ? ` Observations : ${v.observations}` : "") + (v.anticipation ? ` À venir : ${v.anticipation}` : "");
}

/**
 * The vigilance as the answer gives it: out of an episode, the last bulletin said for what it is. The tool names the
 * rivers green at both bulletins in one list: their 25 colours, all « vert », weighed 1 300 bytes of a 12 Ko answer
 * (30/11/2026); a river of another colour, or one that changed, keeps its row. The page keeps every row.
 */
function vigilanceBlock(v: vc.Vigilance, outil = false) {
  if (v.active) return v;
  const head = { active: false, ...(v.date ? { aucun_bulletin_depuis: dm(v.date), pourquoi: `${ONLY_IN_VIGILANCE}.` } : {}) };
  if (!outil) return { ...head, rivieres: v.rivieres };
  const green = (r: vc.River) => r.couleur === "vert" && r.precedente === "vert";
  const others = v.rivieres.filter((r) => !green(r));
  return { ...head, rivieres_au_vert: v.rivieres.filter(green).map((r) => r.nom), ...(others.length ? { rivieres: others } : {}) };
}

/**
 * « de 12:40 », or « de 12:35 à 12:40 » when the readings are not all of the same time: one time said for all gave a
 * gauge read at 11:30 the time 11:35, where /crues says each gauge's own (24/11/2026, Saint-Benoît).
 */
const span = (ts: number[]) => {
  const [lo, hi] = [hm(Math.min(...ts)), hm(Math.max(...ts))];
  return lo === hi ? `de ${hi}` : `de ${lo} à ${hi}`;
};

/**
 * « mesures de 12:40 », or « mesures de 12:35 à 12:40 »: the times of the gauges given, said before the vigilance;
 * nothing without one. A late gauge says its own time in its sentence, so the span is that of the others, when any.
 */
export function measuredAt(levels: Level[], now: Date): string | undefined {
  const read = levels.filter((l) => l.hauteur);
  if (!read.length) return undefined;
  const fresh = read.filter((l) => !late(l, now));
  return `mesures ${span((fresh.length ? fresh : read).map((l) => l.hauteur!.t))}`;
}

/** The gauges of a river the question names (« la rivière des Galets », « ravine Saint-Gilles »). */
export function riverAsked(asked: string): vc.Station[] {
  const q = ` ${normalize(asked)} `;
  if (!/ (riviere|ravine|bras|etang|cours d eau) /.test(q)) return [];
  const core = (r: string) =>
    normalize(r).replace(/^(grande |petite )?(riviere|ravine|bras|etang) (de la |des |du |de |d )?/, "");
  return vc.STATIONS.filter((s) => q.includes(` ${core(s.riviere)} `));
}

const COMMON = {
  donnees:
    "Hauteur d'eau à l'échelle de chaque station (un repère propre à la station : ce n'est pas la profondeur, et une valeur négative est normale) et débit, mesurés toutes les 5 minutes par la DEAL Réunion (Vigicrues Réunion).",
  consignes:
    "En cas de pluies fortes ou de crue : ne jamais traverser un radier submergé ni une ravine en eau, à pied ou en voiture\u00a0; suivre la vigilance de Météo-France et les consignes de la préfecture.",
  site: vc.SOURCE.url,
};

// Up to this many stations without a recent measurement are named; beyond, counted.
const NAMED_SILENT = 5;

/**
 * The island's levels: only the stations measured within LATE_MINUTES are said rising or not;
 * the others, « sans mesure récente », named or counted in a sentence of their own, their trend never said. With none
 * measured lately, the time of our read and that we do not know.
 */
export function islandLevels(levels: Level[], now: Date, readAt: number): string {
  const fresh = levels.filter((l) => l.hauteur && !late(l, now));
  if (!fresh.length) return `Aucune des ${levels.length} stations n'a de mesure de moins de ${LATE_MINUTES} minutes dans la lecture de ${hm(readAt)}\u00a0: rundata.re ne sait pas pour l'instant si les rivières montent.`;
  // Apart: the gauges Vigicrues publishes nothing for (never said late), then the late ones.
  const silent = levels.filter((l) => !fresh.includes(l));
  const named = (ls: Level[]) => (ls.length <= NAMED_SILENT ? ls.map((l) => l.station.nom).join(", ") : `${ls.length} stations`);
  const none = silent.filter((l) => !l.hauteur && l.vide);
  const behind = silent.filter((l) => !none.includes(l));
  const end = (none.length ? ` ${cap(vc.NONE_PUBLISHED)}\u00a0: ${named(none)}.` : "") + (behind.length ? ` Sans mesure récente\u00a0: ${named(behind)}.` : "");
  const at = (ls: Level[]) => span(ls.map((l) => l.hauteur!.t));
  const rising = fresh.filter((l) => l.hauteur!.tendance === "en hausse");
  if (rising.length) return `En hausse sur la dernière demi-heure (mesures ${at(rising)})\u00a0: ${rising.map((l) => sentence(l)).join("\u00a0; ")}.${end}`;
  if (fresh.length === 1) return `La seule station à jour, ${fresh[0].station.nom} (${fresh[0].station.riviere}), n'est pas en hausse sur la dernière demi-heure (mesure ${at(fresh)}).${end}`;
  return `Aucune des ${fresh.length} stations à jour n'est en hausse sur la dernière demi-heure (mesures ${at(fresh)}).${end}`;
}

async function read(cache: Cache, ids: string[] | undefined, now: Date) {
  let v: vc.Vigilance | null = null;
  let h: vc.Readings = {};
  let q: vc.Readings = {};
  let readAt = now.getTime();
  const failed: string[] = [];
  const lost = (what: string) => (err: unknown) => {
    console.error(`source ${vc.SOURCE.id} indisponible (${what}):`, why(err));
    failed.push(what);
  };
  const reads = [
    () => vc.vigilance(cache).then((r) => void (v = r.value), lost("vigilance")),
    () => vc.readings(cache, "hauteur", ids, now).then((r) => void ((h = r.value), (readAt = r.fetchedAt.getTime())), lost("hauteurs")),
    () => vc.readings(cache, "debit", ids, now).then((r) => void (q = r.value), lost("débits")),
  ];
  // The scheduled event, which nobody waits for, asks the site one thing at a time (vigicrues.ts): the vigilance, the
  // heights, then the flows. A question asks for them together.
  if (isScheduled()) for (const r of reads) await r();
  else await Promise.all(reads.map((r) => r()));
  return { v: v as vc.Vigilance | null, h, q, failed, readAt };
}

/**
 * `outil`: the tool's answer for the whole island, out of a vigilance, gives the reference floods only for a gauge on the
 * rise (they were 4,6 KB of 15, said for 29 gauges where nothing rises, 5/11/2026); a river or a place asked keeps them,
 * and the page /crues reads them all.
 */
export async function crues(cache: Cache, lieu: string | undefined, now = new Date(), outil = false) {
  const sources = credits([vc.SOURCE]);
  const down = () => ({ ...text({ erreur: "Vigicrues Réunion ne répond pas pour le moment.", consulter: vc.SOURCE.url, sources }), isError: true });
  // A vigilance in force, or a source that did not answer, is said first; out of both, the levels measured first.
  const context = (v: vc.Vigilance | null, failed: string[]) => {
    const head = v ? vigilanceText(v) : "La vigilance crues n'a pas pu être lue.";
    const first = !v || v.active || failed.length > 0;
    return {
      say: (levels: string) => (first ? `${head} ${levels}` : `${levels} ${head}`),
      common: { ...COMMON, ...(failed.length ? { indisponible: failed.join(", ") } : {}), sources },
    };
  };

  if (!lieu?.trim()) {
    const { v, h, q, failed, readAt } = await read(cache, undefined, now);
    if (!v && !Object.keys(h).length) return down();
    const { say, common } = context(v, failed);
    const levels = vc.STATIONS.map((s) => level(s, h, q));
    return text({
      resume: say(islandLevels(levels, now, readAt)),
      ...(v ? { vigilance_crues: vigilanceBlock(v, outil) } : {}),
      stations: levels.map((l) => {
        const row = levelRow(l, now);
        if (!outil || v?.active || l.hauteur?.tendance === "en hausse") return row;
        const { crues_de_reference: _r, ...rest } = row;
        return rest;
      }),
      ...common,
    });
  }

  const river = riverAsked(lieu);
  if (river.length) {
    const { v, h, q, failed } = await read(cache, river.map((s) => s.id), now);
    if (!v && !Object.keys(h).length) return down();
    const { say, common } = context(v, failed);
    const mine = river.map((s) => level(s, h, q));
    const ref = landmark(river[0]);
    const at = measuredAt(mine, now);
    return text({
      resume: say(`${mine.map((l) => sentence(l, now)).join("\u00a0; ")}${at ? ` (${at})` : ""}.${ref ? ` Pour repère, la plus petite crue de référence ${a(river[0].nom)} : ${ref}.` : ""}`),
      ...(v ? { vigilance_crues: vigilanceBlock(v, outil) } : {}),
      stations: mine.map((l) => levelRow(l, now)),
      ...common,
    });
  }

  const res = resolvePlace(lieu);
  if (!res) return notFound(lieu);
  const p = res.lieu;
  const by = vc.STATIONS.map((s) => ({ s, km: distanceKm(p.lon, p.lat, s.lon, s.lat) })).sort((a, b) => a.km - b.km);
  const near = by.filter((x) => x.km <= NEAR_KM).slice(0, MAX_SHOWN);
  const shown = near.length ? near : by.slice(0, 2);
  const { v, h, q, failed } = await read(cache, shown.map((x) => x.s.id), now);
  if (!v && !Object.keys(h).length) return down();
  const { say, common } = context(v, failed);
  const ref = landmark(shown[0].s);
  const levels = shown.map((x) => level(x.s, h, q));
  const at = measuredAt(levels, now);
  return text({
    lieu: placeBlock(lieu, res),
    resume: say(
      `Rivières suivies près ${de(p.nom)}${at ? `, ${at}` : ""} : ${shown.map((x, i) => `${sentence(levels[i], now)} (à ${fr(Math.round(x.km))} km)`).join("\u00a0; ")}.` +
        (ref ? ` Pour repère, la plus petite crue de référence ${a(shown[0].s.nom)} : ${ref}.` : ""),
    ),
    ...(v ? { vigilance_crues: vigilanceBlock(v, outil) } : {}),
    stations: shown.map((x, i) => levelRow(levels[i], now, x.km)),
    ...(near.length ? {} : { note: `Aucune station de mesure à moins de ${NEAR_KM} km : voici les plus proches, qui ne sont peut-être pas sur le même cours d'eau.` }),
    ...common,
  });
}
