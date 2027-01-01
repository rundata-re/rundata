import type { Cache } from "../cache.js";
import { normalize, resolvePlace } from "../places/resolve.js";
import * as src from "../providers/actualites.js";
import * as copie from "../providers/prefecture-copie.js";
import * as raa from "../providers/raa.js";
import { ACCUEIL, NOTE_ACCUEIL } from "../providers/accueils-medias.js";
import * as radars from "../routes/radars.js";
import * as inforoute from "../inforoute.js";
import { localTime } from "../geo.js";
import { why } from "../types.js";
import { a, credits, de, majuscule, notFound, placeBlock, text } from "./format.js";
import { injoignable, mediasNonLus, when } from "./injoignable.js";
import { mentionLa1ere } from "./non-repris.js";
import * as littoral from "./littoral.js";
import { rienTrouve } from "../vide.js";

/**
 * The prefecture's list kept, said with the time it was read; undefined while it is read anew (`prefectureNonRelue`).
 * The collector's copy (prefecture-copie.ts) not renewed may be our machine's doing, not the site's: then only when it
 * was read, never that the site did not answer.
 */
export function prefectureLueTexte(f: src.Fil, now: Date): string | undefined {
  const at = src.prefectureNonRelue(f);
  if (!at) return undefined;
  const lu = localTime(new Date(at));
  return copie.configured()
    ? `Dernière lecture du site de la préfecture : ${when(lu, now)}.`
    : injoignable("le site de la préfecture", lu, localTime(new Date(f.prefectureLue!)), now).texte;
}

const DEFAULT_HOURS = 24;
const MAX_HOURS = 72;
const ARTICLES_MAX = 15;
const LIVE_MAX = 8;
const PREFECTURE_DAYS = 3;
const ARRETES_MAX = 5;

// The media read (providers/actualites.ts, LUS), Imaz Press with its live blog.
const IMAZ_DIRECT = "Imaz Press (et son direct « l'actu en continu » les jours de mobilisation, de cyclone ou d'éruption)";
export const COUVERTURE =
  `Médias lus toutes les 5 minutes : ${src.LUS.map((m) => (m.media === "Imaz Press" ? IMAZ_DIRECT : m.credit)).join(", ")}, et les communiqués de la préfecture. ` +
  "Linfo.re et Zinfos974 ne se laissent pas lire par un programme : ils n'y sont pas.";
export const A_SAVOIR =
  "Titres des articles, avec leur première phrase quand le média la donne, et leur lien : lire l'article pour le détail. Qu'aucune information ne mentionne un lieu ne prouve pas " +
  "qu'il ne s'y passe rien. Pour la route en direct, écouter la radio (Freedom, Réunion La 1ère)\u00a0; en cas de danger, appeler le 17 ou le 112, et suivre " +
  "les consignes de la préfecture.";

export const NOM_SEUL = "Lieu absent du répertoire des lieux de rundata.re : cherché tel quel dans les titres et les lieux des articles.";

/** The name asked, as the articles would say it (« Cambaie »), when long enough not to be found inside any word. */
function nameAlone(lieu: string): string | undefined {
  const n = normalize(lieu).replace(/^(le|la|les|l) /, "");
  return n.replace(/ /g, "").length >= 4 ? n : undefined;
}

/**
 * A road asked as a place (« route des Tamarins », « RN2 », « la route du Maïdo »): the words of the headlines that name
 * it. The gazetteer puts a road at one point of it, in one commune: the news of that commune were given for the road,
 * a wedding in Saint-Leu for the route des Tamarins (24/11/2026). The route du Littoral has its own answer (littoral.ts).
 */
export function roadOf(lieu: string, res: ReturnType<typeof resolvePlace>): { nom: string; test: (text: string) => boolean } | undefined {
  const bare = (x: string) => normalize(x).replace(/^(?:la|le|l) /, "");
  const asked = bare(lieu);
  const road = res?.lieu.type === "route";
  if (!road && !/^(?:route (?:de|du|des|d) \S|r?n ?\d)/.test(asked)) return undefined;
  const said = new Set([asked, ...(road ? [bare(res!.lieu.nom)] : [])]);
  // The names the headlines use for the same road.
  const SAME: Record<string, string[]> = { "route des plaines": ["rn3"], "route de cilaos": ["rn5"], "route du volcan": ["rf5"], "route des laves": ["rn2"] };
  for (const x of [...said]) for (const y of SAME[x.replace(/^(r?n) (\d)/, "$1$2")] ?? []) said.add(y);
  for (const [k, v] of Object.entries(SAME)) if (v.some((y) => said.has(y) || said.has(y.replace(/^rn/, "n")))) said.add(k);
  const words = [...said].map((x) => {
    // A national road by its number: « RN2 », « RN 2 », « N2 », « route nationale 2 », never the RN2002.
    const n = x.match(/^r?n ?(\d+[a-z]?)$/)?.[1];
    if (n) return `(?:rn ?|route nationale )${n}`;
    const f = x.match(/^rf ?(\d+)$/)?.[1];
    return f ? `rf ?${f}` : x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  const re = new RegExp(`(?:^| )(?:${words.join("|")})(?= |$)`);
  const nom = road ? res!.lieu.nom : lieu.trim().replace(/^(?:la|le|l')\s*/i, "");
  return { nom: /^route/i.test(nom) ? `la ${nom[0].toLowerCase()}${nom.slice(1)}` : `la ${nom}`, test: (text) => re.test(normalize(text)) };
}

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const local = (iso: string) => new Date(Date.parse(iso) + 4 * 3600_000);

/** « 11:33 », « hier à 18:20 », « jeudi 22/10 à 09:11 », or the day alone when the hour is not given. */
export function quand(i: Pick<src.Info, "publie" | "heure">, now: Date): string {
  const t = local(i.publie);
  const today = local(now.toISOString()).toISOString().slice(0, 10);
  const day = t.toISOString().slice(0, 10);
  const hm = t.toISOString().slice(11, 16);
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const dd = `${DAYS[t.getUTCDay()]} ${day.slice(8, 10)}/${day.slice(5, 7)}`;
  if (!i.heure) return day === today ? "aujourd'hui" : day === yesterday ? "hier" : dd;
  return day === today ? `aujourd'hui à ${hm}` : day === yesterday ? `hier à ${hm}` : `${dd} à ${hm}`;
}

function ilYA(iso: string, now: Date): string {
  const min = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `il y a ${h} h${min % 60 >= 10 && h < 6 ? ` ${String(min % 60).padStart(2, "0")}` : ""}` : `il y a ${Math.round(h / 24)} jours`;
}

/**
 * The day alone, La Réunion's, of a piece of news its source dates by the day (Le Quotidien without « il y a N
 * minutes », the prefecture): never a time it did not give (04/11/2026: « 2026-11-04T08:55:40.957Z », the time of our
 * reading less an hour).
 */
const jourSeul = (iso: string) => new Date(Date.parse(iso) + 4 * 3600_000).toISOString().slice(0, 10);

/**
 * A `publie` of `infoRow` as an instant again, for the comparisons: the day alone at noon, La Réunion's time, not after
 * `now`, as the provider dates it.
 */
export const instant = (publie: string, now: Date) =>
  publie.length === 10 ? new Date(Math.min(Date.parse(`${publie}T08:00:00.000Z`), now.getTime())).toISOString() : publie;

export function infoRow(i: src.Info, now: Date) {
  return {
    quand: quand(i, now),
    /** ISO, UTC, when the source gives the time; else the day alone, « 2026-11-04 » (La Réunion's). */
    publie: i.heure ? i.publie : jourSeul(i.publie),
    il_y_a: i.heure ? ilYA(i.publie, now) : undefined,
    media: i.media,
    titre: i.titre,
    resume: i.resume,
    en_direct: i.direct || undefined,
    communes: i.communes.length ? i.communes : undefined,
    lieux: i.lieux.length ? i.lieux : undefined,
    sujets: i.sujets.length ? i.sujets : undefined,
    lien: i.lien,
    lien_accueil: ACCUEIL[i.media] === i.lien ? NOTE_ACCUEIL[i.media] : undefined,
    aussi: i.aussi,
  };
}
export type InfoRow = ReturnType<typeof infoRow>;

export const RAA_A_SAVOIR =
  "Titres tels que publiés par la préfecture, le PDF fait foi. Une absence ne veut pas dire qu'il n'y a pas d'arrêté\u00a0: seuls les titres des recueils " +
  `des ${raa.DAYS} derniers jours sont lus, et un titre qui pourrait nommer une personne n'est pas repris.`;

const jj = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
/** « des 15 derniers jours », or « des recueils lus depuis le 24/10 » when the recueils read do not cover them all. */
const periodeRaa = (c: raa.Copie) => (c.lus_depuis ? `des recueils lus depuis le ${jj(c.lus_depuis).slice(0, 5)}` : `des ${raa.DAYS} derniers jours`);
const recueilDe = (r: raa.Acte["recueil"]) => `recueil${r.numero ? ` n°\u00a0${r.numero}` : ""} du ${jj(r.date)}`;

/** The prefecture's acts that name the place asked, from the recueils the collector read (providers/raa.ts). */
export function arretesBlock(c: raa.Copie, actes: raa.Acte[], where: string) {
  return {
    actes: actes.length ? actes.slice(0, ARRETES_MAX).map((x) => ({
      titre: x.titre,
      service: x.service,
      date: x.date,
      recueil: recueilDe(x.recueil),
      lien_recueil: x.recueil.lien,
      pdf: x.pdf,
    })) : undefined,
    aucun: actes.length ? undefined : `Aucun titre ${c.lus_depuis ? periodeRaa(c) : `des recueils des ${raa.DAYS} derniers jours`} ne nomme ${where}.`,
    dernier_recueil_lu: c.recueils[0]?.titre,
    recueils_lus_depuis: c.lus_depuis,
    a_savoir: RAA_A_SAVOIR,
  };
}

/**
 * Words that say no subject: articles, prepositions, « actualités » itself. « le » was found inside « électricité » and
 * « collectivités », « des » inside nearly every headline (23/12/2026).
 */
const MOTS_VIDES = new Set([
  "les", "des", "une", "aux", "pour", "par", "sur", "dans", "avec", "sans", "chez", "entre", "vers", "sont", "qui", "que", "quoi",
  "actu", "actus", "actualite", "actualites", "info", "infos", "information", "informations", "nouvelles", "news",
]);

const motsDe = (s: string) => normalize(s).split(" ").filter((w) => w.length >= 3 && !MOTS_VIDES.has(w));

/**
 * How `sujet` is understood: one of the subjects, or else words that must all be in the headline or its first lines.
 * Several words that name a subject (« garantie émeute ») may ask for one article of another: `titre` says whether a
 * headline outside the subject has them all, each at the start of a word (« émeute » in « émeutes », not « eau » in « bureau »).
 */
export function sujetMatcher(sujet: string | undefined): { nom: string; test: (i: src.Info) => boolean; titre?: (i: src.Info) => boolean } | null {
  // Words of 1 or 2 letters and empty words dropped: what is left is the subject, or nothing (said not understood).
  const words = motsDe(sujet ?? "");
  if (!words.length) return null;
  const q = words.join(" ");
  const known = src.SUJETS.filter((s) => s.id === q || s.re.test(q) || normalize(s.nom).includes(q));
  if (known.length) {
    const test = (i: src.Info) => known.some((s) => i.sujets.includes(s.id));
    const nomSeul = words.length < 2 || known.some((s) => motsDe(s.nom).join(" ") === q);
    return { nom: known.map((s) => s.nom).join(", "), test, titre: nomSeul ? undefined : (i) => !test(i) && words.every((w) => ` ${normalize(i.titre)}`.includes(` ${w}`)) };
  }
  return { nom: `« ${sujet!.trim()} »`, test: (i) => words.every((w) => normalize(`${i.titre} ${i.resume ?? ""}`).includes(w)) };
}

export async function actualites(cache: Cache, lieu?: string, sujet?: string, heures?: number, now = new Date()) {
  let res: ReturnType<typeof resolvePlace> = null;
  // « route du Littoral » asked as a place: the island's news on the roads, and the road's last announcement.
  const road = !!lieu && littoral.asked(lieu);
  if (road) {
    lieu = undefined;
    sujet ??= "route";
  }
  // A name the gazetteer lacks (a business zone, a roundabout) may still be in the news: looked for as said in the
  // articles before it is called unknown.
  let said: string | undefined;
  if (lieu?.trim()) {
    res = resolvePlace(lieu);
    if (!res) {
      said = nameAlone(lieu);
      if (!said) return notFound(lieu);
    }
  }
  let data: src.Fil;
  let readAt: Date;
  try {
    const got = await src.fil(cache, now);
    ({ value: data, fetchedAt: readAt } = got);
  } catch (err) {
    console.error(`source ${src.SOURCES.medias.id} indisponible:`, why(err));
    return { ...text({ erreur: "Les médias ne répondent pas pour le moment.", consulter: src.SOURCES.medias.url }), isError: true };
  }

  const h = Math.min(MAX_HOURS, Math.max(1, Math.round(heures ?? DEFAULT_HOURS)));
  const since = new Date(now.getTime() - h * 3600_000).toISOString();
  const what = sujetMatcher(sujet);
  const pool = data.infos.filter((i) => i.publie >= since && (!what || what.test(i)));
  // Under no subject asked, but with all the words asked in their headline: given first, and said apart in the summary.
  const parTitre = what?.titre ? data.infos.filter((i) => i.publie >= since && !i.direct && what.titre!(i)) : [];

  // A road: what names the road, never the news of the commune of the point the gazetteer gives it.
  const way = lieu?.trim() ? roadOf(lieu, res) : undefined;
  const commune = way ? undefined : res?.lieu.commune;
  // A place inside a commune (La Plaine des Cafres) is looked for by its own name too.
  // What names it itself comes first.
  const place = said ?? (res && res.lieu.type !== "commune" ? normalize(res.lieu.nom).replace(/^(le|la|les|l) /, "") : undefined);
  const own = (i: src.Info) => way ? way.test(`${i.lieux.join(" ")} ${i.titre} ${i.resume ?? ""}`)
    : !!place && ` ${normalize(`${i.lieux.join(" ")} ${i.titre} ${i.resume ?? ""}`)} `.includes(` ${place} `);
  const names = (i: src.Info) => own(i) || (!!commune && i.communes.includes(commune));
  const asked = !!res || !!said || !!way;
  const where = way ? way.nom : said ? `« ${lieu!.trim()} »` : res ? (res.lieu.type === "commune" ? commune! : `${res.lieu.nom} (${commune})`) : undefined;
  // What a count of texts names: the place only when each of them names it, else its commune, with how many name the
  // place itself (Grand Coude, 06/11/2026: « 2 informations mentionnent Grand Coude » for articles on Manapany and Vincendo).
  const whom = (all: number, ownCount: number) => way || !place || said || ownCount === all ? where
    : `${commune}, la commune ${de(res!.lieu.nom)}${ownCount ? `, dont ${ownCount} qui nomme${ownCount > 1 ? "nt" : ""} ${res!.lieu.nom}` : ""}`;

  const live = pool.filter((i) => i.direct).slice(0, LIVE_MAX);
  const articles = pool.filter((i) => !i.direct);
  const mine = asked ? pool.filter(names).sort((x, y) => Number(own(y)) - Number(own(x))) : articles;
  const trouves = asked ? parTitre.filter(names) : parTitre;
  // Unknown to the gazetteer and named by no article read: unknown (when no media answered, that is said instead).
  if (said && !mine.length && !trouves.length && data.infos.length) return notFound(lieu!);
  const prefecture = data.prefecture.filter((i) => i.publie >= new Date(now.getTime() - PREFECTURE_DAYS * 86_400_000).toISOString() && (!what || what.test(i) || !!what.titre?.(i))).slice(0, 3);

  // The prefecture's acts that name the place: the store is read only when a place is asked.
  const raaCopie = asked ? (await raa.copie(cache))?.value : undefined;
  const arretes = raaCopie ? raa.actesDe(raaCopie, commune, place, now) : [];
  const namesPlace = (a: raa.Acte) => !!place && ` ${normalize(`${a.lieux.join(" ")} ${a.titre}`)} `.includes(` ${place} `);
  const kind = what ? ` (${what.nom})` : "";
  const latest = (i: src.Info) => `${quand(i, now)} (${i.media}${i.direct ? ", en direct" : ""}) : « ${i.titre} »`;
  // Media that did not answer, or whose read failed: said, and no « aucune information » when none of them answered (a site that does not
  // answer is neither gone nor empty).
  const silent = data.indisponible.length ? mediasNonLus(data.indisponible, localTime(readAt), now, data.illisibles, data.mediasLus && localTime(new Date(data.mediasLus))) : "";
  // The prefecture's site silent since its list was read: the list kept, said with its time.
  const prefSilent = prefectureLueTexte(data, now);
  const blind = !data.infos.length && !!silent;
  // Nothing naming the place, or nothing at all: not that nothing happens there (a media that did not answer is said apart).
  if (!blind && !trouves.length && !(asked ? mine.length : pool.length)) rienTrouve("actualites");
  const nTitre = trouves.length;
  const resume = [
    nTitre ? `Avec les mots « ${sujet!.trim()} » dans le titre, ${nTitre} information${nTitre > 1 ? "s" : ""} des dernières ${h} h${asked ? ` mentionne${nTitre > 1 ? "nt" : ""} ${whom(nTitre, trouves.filter(own).length)}` : ""}\u00a0: ` +
      trouves.slice(0, 4).map(latest).join("\u00a0; ") + "." : "",
    blind ? "" : asked
      ? mine.length
        ? `${mine.length} information${mine.length > 1 ? "s" : ""}${kind} des dernières ${h} h mentionne${mine.length > 1 ? "nt" : ""} ${whom(mine.length, mine.filter(own).length)}. ` +
          // Their titles only, the first one starting a sentence: their first sentences are in `infos`.
          mine.slice(0, 4).map((i, n) => (n ? latest(i) : majuscule(latest(i)))).join("\u00a0; ") + "."
        : `Aucune information${kind} des médias lus ne mentionne ${where} depuis ${quand({ publie: since, heure: true }, now)}.`
      : pool.length
        ? `${articles.length} information${articles.length > 1 ? "s" : ""}${kind} des médias de La Réunion depuis ${h} h\u00a0; la plus récente, ${articles[0] ? latest(articles[0]) : "—"}.`
        : `Aucune information${kind} des médias lus depuis ${h} h.`,
    live.length ? `En direct sur l'île, ${latest(live[0])}.` : "",
    silent,
    prefecture.length ? `Dernier communiqué de la préfecture, ${quand(prefecture[0], now)} : « ${prefecture[0].titre} ».` : "",
    arretes.length
      ? `Au recueil des actes administratifs de la préfecture, ${arretes.length} acte${arretes.length > 1 ? "s" : ""} ${periodeRaa(raaCopie!)} nomme${arretes.length > 1 ? "nt" : ""} ${whom(arretes.length, arretes.filter(namesPlace).length)}\u00a0: « ${arretes[0].titre} » (${recueilDe(arretes[0].recueil)}).`
      : "",
  ].filter(Boolean).join(" ");

  const roadAsked = road || littoral.ENDS.includes(commune ?? "") || /\b(?:routes?|circulation|trafic|littoral|radars?)\b/.test(normalize(sujet ?? ""));
  // The fixed speed cameras, public information, beside the news of the roads: the commune's, or the island's.
  const cameras = roadAsked || /\bradars?\b/.test(normalize(sujet ?? "")) ? radars.forTool(commune, commune && a(commune)) : undefined;
  // The Région's communiqués and bulletin entries in force (src/inforoute.ts), as /trafic orders them, when the roads are asked or a road is: the road's, the
  // commune's, or the island's; said first in the summary, as a closure matters more than a headline.
  const enVigueur = roadAsked || way ? await inforoute.enVigueur(cache, now) : [];
  const region = way ? enVigueur.filter((c) => way.test(`${c.routes.join(" ")} ${c.titre}`)) : commune ? inforoute.deLaCommune(enVigueur, commune) : enVigueur;
  const regionDit = region.length
    ? `${region.length} annonce${region.length > 1 ? "s" : ""} Inforoute de la Région en vigueur${way ? ` sur ${way.nom}` : commune ? ` ${a(commune)}` : ""}, la plus récente du ${inforoute.emisLe(inforoute.plusRecent(region))}\u00a0: « ${inforoute.plusRecent(region).titre} ».`
    : "";
  return text({
    // A road the gazetteer lacks or takes for another place (« route des Plaines », La Plaine): the road, as asked.
    lieu: way && res?.lieu.type !== "route" ? { demande: lieu, trouve: way.nom.replace(/^la /, ""), type: "route" } : res && lieu ? placeBlock(lieu, res) : said ? { demande: lieu, trouve: null, note: NOM_SEUL } : undefined,
    resume: regionDit ? `${regionDit} ${resume}` : resume,
    ...inforoute.pourOutils(region, now),
    route_du_littoral: roadAsked ? littoral.forTool(littoral.littoral(data, now), now) : undefined,
    radars_fixes: cameras,
    periode: `les dernières ${h} heures`,
    infos: [...trouves, ...mine.filter((i) => !asked || !i.direct)].slice(0, ARTICLES_MAX).map((i) => infoRow(i, now)),
    en_direct: live.length ? live.map((i) => ({ ...infoRow(i, now), mentionne_le_lieu: asked ? names(i) : undefined })) : undefined,
    prefecture: prefecture.length ? prefecture.map((i) => infoRow(i, now)) : undefined,
    prefecture_injoignable: prefSilent,
    arretes_prefecture: raaCopie ? arretesBlock(raaCopie, arretes, where!) : undefined,
    sujet_non_compris: sujet?.trim() && !what ? `« ${sujet} » n'a pas été compris : toutes les informations sont données.` : undefined,
    sujets_possibles: src.SUJETS.map((s) => `${s.id} (${s.nom})`),
    indisponible: data.indisponible.length ? data.indisponible : undefined,
    // Those of `indisponible` whose site answers, but rundata.re does not manage to read it.
    illisibles: data.illisibles?.length ? data.illisibles : undefined,
    // When `infos` were read, while no medium answers since.
    informations_lues: data.mediasLus ? localTime(new Date(data.mediasLus)) : undefined,
    couverture: COUVERTURE,
    a_savoir: A_SAVOIR,
    // Réunion La 1ère, not read (tools/non-repris.ts): said in an answer for the whole island.
    non_repris: asked ? undefined : mentionLa1ere("actualites"),
    sources: credits([src.SOURCES.medias, src.SOURCES.prefecture, ...(raaCopie ? [raa.SOURCE] : []), ...(cameras ? [radars.SOURCE] : []), ...(region.length ? [inforoute.SOURCE] : [])]),
  });
}
