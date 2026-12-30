import type { Cache } from "../cache.js";
import { localTime } from "../geo.js";
import { resolvePlace } from "../places/resolve.js";
import * as cal from "../providers/calendrier.js";
import { why } from "../types.js";
import { a, credits, majuscule, notFound, text } from "./format.js";

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « samedi 10 octobre 2026 » for a local date YYYY-MM-DD; « samedi 10 octobre » when `year` is false. */
export function longDate(ymd: string, year = true): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate() === 1 ? "1er" : d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ""}`;
}

/** Shown instead of a date when the rectorat has not published the end of a holiday yet. */
export const UNPUBLISHED = "pas encore publiée";

/** Ordinals as the kit writes them: the academy's « Vacances après 3ème période » → « 3e », « 1ère » → « 1re ». */
export const ordinaux = (s: string) => s.replace(/(\d)ère(?=\s|$)/g, "$1re").replace(/(\d)ème(?=\s|$)/g, "$1e");

/**
 * The holidays the State's file names by their date alone, named as the others: one without its name beside named ones
 * read as forgotten (wording validated on 24/11/2026). The 20 December, its name at La Réunion.
 */
const NOMS_FERIES: Record<string, string> = {
  "1er janvier": "Jour de l'an",
  "1er mai": "Fête du Travail",
  "8 mai": "Victoire de 1945",
  "14 juillet": "Fête nationale",
  "11 novembre": "Armistice de 1918",
  "Abolition de l'esclavage": "Fête de l'abolition de l'esclavage",
};
export const nomFerie = (nom: string) => NOMS_FERIES[nom] ?? nom;

/** A holiday and its date, its name said once: « mercredi 11 novembre 2026 » for « 11 novembre », « Toussaint, dimanche 1er novembre 2026 ». */
export const ferieDit = (nom: string, date: string) => (date.toLowerCase().includes(nom.toLowerCase()) ? date : `${nom}, ${date}`);

const today = (now: Date) => new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

async function settle<T>(source: string, p: Promise<{ value: T }>): Promise<T | null> {
  try {
    return (await p).value;
  } catch (err) {
    console.error(`source ${source} indisponible:`, why(err));
    return null;
  }
}

/**
 * The Moon on the local day `day` at a place: its phase now (the main phase when it falls that day), how much is lit,
 * its rising and setting that day in the order they come, and the next main phases. Computed, never read anywhere.
 */
export function moonOf(day: string, now: Date, lon: number, lat: number, altitude_m: number) {
  const hm = (d: Date) => localTime(d).split(" ")[1];
  const localDay = (d: Date) => today(d);
  const { lever, coucher } = cal.moon(day, lon, lat, altitude_m);
  const lit = Math.round(cal.moonLight(now).fraction * 100);
  const next = cal.nextPhases(new Date(Date.parse(`${day}T00:00:00+04:00`)), 4);
  const main = next.find((x) => localDay(x.at) === day);
  const phase = main ? `${main.phase} à ${hm(main.at)}` : cal.between(cal.moonLight(now).angle);
  // « aujourd'hui » for the day of the view, else that day's date (wording validated on 31/10); the year of a next phase only
  // when it is not the year of `day`.
  const that = day === today(now) ? "aujourd'hui" : `le ${longDate(day)}`;
  const events = [
    ...(lever ? [{ at: lever, texte: `lever à ${hm(lever)}` }] : []),
    ...(coucher ? [{ at: coucher, texte: `coucher à ${hm(coucher)}` }] : []),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  return {
    // Between the main phases, the phase names the Moon already: « Lune décroissante », not « Lune : Lune décroissante ».
    phrase: `${main ? `Lune : ${phase}` : phase}, éclairée à ${lit} %${events.length ? `, ${events.map((e) => e.texte).join(", ")}` : ""} (calcul astronomique).`,
    champs: {
      phase,
      eclairee_pct: lit,
      lever: lever ? hm(lever) : `pas de lever de Lune ${that}`,
      coucher: coucher ? hm(coucher) : `pas de coucher de Lune ${that}`,
      prochaines_phases: next.filter((x) => x !== main && x.at > now).slice(0, 3).map((x) => ({ phase: x.phase, date: longDate(localDay(x.at), localDay(x.at).slice(0, 4) !== day.slice(0, 4)), heure: hm(x.at) })),
      note:
        "Calculé, pas mesuré : position de la Lune par les formules astronomiques usuelles, à quelques minutes près, pour " +
        "l'horizon dégagé. Dans les cirques et les ravines, le relief la cache plus longtemps : elle s'y lève plus tard et s'y couche plus tôt.",
    },
  };
}

/** Said with every sunrise and sunset: computed for a clear horizon, which the relief often is not (cal.horizonDe). */
export const SOLEIL_NOTE =
  "Calculé pour un horizon dégagé\u00a0; dans les cirques et les ravines, le relief cache le soleil plus longtemps\u00a0: " +
  "il s'y lève plus tard et s'y couche plus tôt.";

/** Under the sky of the night (web/lieu-page.ts, a place of the Hauts): what of it is computed, said as such (wording validated on 04/11). */
export const NUIT_NOTE =
  "Nuit noire et Lune\u00a0: calculées, pas mesurées, par les formules astronomiques usuelles, à quelques minutes près, pour " +
  "l'horizon dégagé\u00a0; dans les cirques et les ravines, le relief cache le ciel plus bas.";

/**
 * The night that starts on the evening of `evening` at a place: when it is dark, without the Sun nor the Moon above the
 * horizon, and the Moon of that night, its phase at midnight (the main phase when it falls from 18 h to 6 h), how much
 * is lit then, its rising and setting in the night. Computed, never read anywhere.
 */
export function nuitOf(evening: string, lon: number, lat: number, altitude_m: number): { nuit_noire: string; lune: string } {
  const hm = (d: Date) => localTime(d).split(" ")[1];
  const n = cal.darkNight(evening, lon, lat, altitude_m);
  const midnight = new Date(Date.parse(`${evening}T00:00:00+04:00`) + 24 * 3600_000);
  const light = cal.moonLight(midnight);
  const lit = `${Math.round(light.fraction * 100)}\u00a0%`;
  const spans = n.noire.map((x) => `de ${hm(x.de)} à ${hm(x.a)}`).join(" et ");
  let nuit_noire: string;
  if (!n.noire.length) {
    // Up all the astronomical night: from its rising that evening to its setting the next morning.
    const lever = cal.moon(evening, lon, lat, altitude_m).lever;
    const coucher = cal.moon(today(new Date(n.fin.getTime())), lon, lat, altitude_m).coucher;
    const when = lever && lever < n.debut && coucher && coucher > n.fin ? `de ${hm(lever)} à ${hm(coucher)}` : "toute la nuit";
    nuit_noire = `Pas de nuit noire cette nuit\u00a0: la Lune, éclairée à ${lit}, reste au-dessus de l'horizon ${when} (calcul astronomique).`;
  } else if (n.noire.length === 1 && n.noire[0].de > n.debut && n.noire[0].a.getTime() === n.fin.getTime()) {
    nuit_noire = `Nuit noire ${spans}, après le coucher de la Lune (calcul astronomique).`;
  } else {
    nuit_noire = `Nuit noire ${spans}, sans Soleil ni Lune au-dessus de l'horizon (calcul astronomique).`;
  }
  const main = cal.nextPhases(new Date(Date.parse(`${evening}T18:00:00+04:00`)), 1).find((x) => x.at.getTime() < midnight.getTime() + 6 * 3600_000);
  const phase = main ? `${main.phase.charAt(0).toUpperCase()}${main.phase.slice(1)} à ${hm(main.at)}` : cal.between(light.angle);
  const events = n.lune.map((x) => `${x.lever ? "lever" : "coucher"} à ${hm(x.at)}`);
  // « à minuit » said, as /calendrier's card gives the part lit at the reading (wording validated on 04/11); a main phase has its hour.
  return { nuit_noire, lune: `${phase}, éclairée à ${lit}${main ? "" : " à minuit"}${events.length ? `, ${events.join(", ")}` : ""} (calcul astronomique).` };
}

export async function calendrier(cache: Cache, lieu: string | undefined, now = new Date()) {
  const res = lieu?.trim() ? resolvePlace(lieu) : resolvePlace("Saint-Denis");
  if (!res) return notFound(lieu!);
  const day = today(now);
  const [schools, lus] = await Promise.all([
    settle(cal.SCHOOL.id, cal.schoolBreaks(cache)),
    settle(cal.HOLIDAYS.id, cal.holidays(cache, Number(day.slice(0, 4)))),
  ]);

  const parts = [`Nous sommes le ${longDate(day)} à La Réunion.`];
  let ferie;
  // A copy, named: the cached file is never changed.
  const feries = lus && Object.fromEntries(Object.entries(lus).map(([d, nom]) => [d, nomFerie(nom)]));
  if (feries) {
    // The holidays to come, after today: a holiday today is `aujourd_hui`, never « dans 0 jours » (as the page counts them).
    const next = Object.entries(feries).filter(([d]) => d > day).sort().slice(0, 4);
    if (feries[day]) parts.push(`Aujourd'hui est férié : ${feries[day]}.`);
    else if (next[0]) parts.push(`Prochain jour férié : ${ferieDit(next[0][1], longDate(next[0][0]))} (dans ${daysBetween(day, next[0][0])} jour${daysBetween(day, next[0][0]) > 1 ? "s" : ""}).`);
    ferie = {
      aujourd_hui: feries[day] ?? null,
      prochains: next.map(([d, nom]) => ({ date: longDate(d), nom, dans_jours: daysBetween(day, d) })),
      note: "Le 20 décembre (abolition de l'esclavage, Fèt Kaf) est férié à La Réunion seulement.",
    };
  }
  let scolaire;
  if (schools) {
    const named = schools.map((b) => ({ ...b, nom: ordinaux(b.nom) }));
    const current = named.find((b) => b.debut <= day && b.reprise && day < b.reprise);
    const upcoming = named.filter((b) => b.debut > day).slice(0, 4);
    if (current) parts.push(`Vacances scolaires en cours (${current.nom}) : reprise des cours le ${longDate(current.reprise!)}.`);
    else if (upcoming[0]) parts.push(`Prochaines vacances scolaires : ${upcoming[0].nom}, à partir du ${longDate(upcoming[0].debut)}.`);
    const fmt = (b: cal.SchoolBreak) => ({
      nom: b.nom,
      debut: longDate(b.debut),
      reprise_des_cours: b.reprise ? longDate(b.reprise) : UNPUBLISHED,
      annee_scolaire: b.annee_scolaire,
    });
    scolaire = {
      en_cours: current ? fmt(current) : null,
      a_venir: upcoming.map(fmt),
      note: "Académie de La Réunion : le calendrier est austral (grandes vacances de décembre à janvier), différent de la métropole.",
    };
  }
  const p = res.lieu;
  const s = cal.sun(day, p.lon, p.lat, cal.horizonDe(p));
  const hm = (d: Date) => localTime(d).split(" ")[1];
  const length = Math.round((s.coucher.getTime() - s.lever.getTime()) / 60_000);
  parts.push(`${majuscule(a(p.nom))}, lever du soleil à ${hm(s.lever)}, coucher à ${hm(s.coucher)}.`);
  const lune = moonOf(day, now, p.lon, p.lat, cal.horizonDe(p));
  parts.push(lune.phrase);

  return text({
    resume: parts.join(" "),
    jours_feries: ferie ?? "indisponible",
    vacances_scolaires: scolaire ?? "indisponible",
    soleil: {
      lieu: p.nom,
      lever: hm(s.lever),
      coucher: hm(s.coucher),
      duree_du_jour: `${Math.floor(length / 60)} h ${String(length % 60).padStart(2, "0")}`,
      note: SOLEIL_NOTE,
    },
    lune: { lieu: p.nom, ...lune.champs },
    sources: credits([...(feries ? [cal.HOLIDAYS] : []), ...(schools ? [cal.SCHOOL] : [])]),
  });
}
