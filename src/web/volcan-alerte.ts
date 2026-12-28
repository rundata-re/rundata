/**
 * The volcano put forward while the ORSEC plan is at Alerte 1 or higher, or an eruption is under way: a banner on every
 * page, the first place on the home page, /volcan in its alert dress. Read from the /volcan page's copy, whose level is
 * the official texts' alone (tools/volcan.ts `officiel`), so that the banner never says other than the page. The times
 * are the official texts' own: the prefecture's releases give their day only, so no hour is written for them; the
 * OVPF's posts have theirs. pitonlive.com is never here (the user, 25/10/2026).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Cache } from "../cache.js";
import { jourEnLettres, localTime } from "../geo.js";
import { type ActualitesAnswer, type VolcanAnswer, VOLCAN_ETAT } from "./data.js";
import { fenetre } from "./map.js";
import { brut, echappe, href, html } from "./html.js";
import { DESCRIPTION_MAX, ligne } from "./pages.js";
import { givenAt as postAt, NON_ANNONCEE } from "../tools/volcan.js";
import { libelle } from "../tools/volcan-acces.js";
import { OVPF, OVPF_FACEBOOK } from "../providers/volcan.js";

export interface VolcanAlerte {
  /** « Alerte 1 », « Alerte 2-1 »… as the plan names it; undefined when only the eruption is known. */
  niveau?: string;
  eruption: boolean;
  /** The prefecture's release that declared the level. `jour`: its day, « 2026-10-24 ». */
  communique?: { titre: string; lien: string; jour: string };
  /** The level is the OVPF's, from this post (`date` « 25/10 08:00 heure de La Réunion »), newer and higher than the release. */
  ovpf?: { date: string; lien: string };
  /** The OVPF said the eruption stopped, the level still an alert 2 until the prefecture's next release. */
  arret?: { date: string; lien: string };
}

/** The day of the prefecture's release in a copy of /volcan, « 2026-10-24 », that copy made by this version or an earlier one. */
export const releaseDay = (c: { jour?: string; publie?: string }) => c.jour ?? new Date(Date.parse(c.publie ?? "") + 4 * 3600_000).toISOString().slice(0, 10);

/** The alert or the eruption the copy of /volcan tells of, or undefined when the volcano is quiet. */
export function alerteVolcan(v: VolcanAnswer | undefined): VolcanAlerte | undefined {
  const e = v?.etat;
  if (!e || typeof e !== "object") return undefined;
  const c = e.communique_prefecture;
  const niveau = /^Alerte/i.test(e.niveau_orsec ?? "") ? e.niveau_orsec : undefined;
  if (!niveau && !e.eruption_en_cours) return undefined;
  return {
    niveau,
    // Alerte 2 is the eruption under way, in the plan's own terms, unless the OVPF said it stopped (tools/volcan.ts).
    eruption: typeof e.eruption_en_cours === "boolean" ? e.eruption_en_cours || (/^Alerte 2/i.test(niveau ?? "") && e.eruption_ovpf?.en_cours !== false) : /^Alerte 2/i.test(niveau ?? ""),
    communique: c && { titre: c.titre, lien: c.lien, jour: releaseDay(c) },
    ...(e.niveau_ovpf && { ovpf: e.niveau_ovpf }),
    ...(e.eruption_ovpf?.en_cours === false && { arret: e.eruption_ovpf }),
  };
}

// --- The banner of every page: read once per request, before the page is built ---------------------------------------

const scope = new AsyncLocalStorage<VolcanAlerte | undefined>();
// The banner is read again from the copies at most this often in an isolate (one read of the data center's cache).
const MEMORY_MS = 60_000;
// The read must never hold a page: past this, the page goes without the banner.
const READ_MS = 500;

/** Runs `fn` with `a` as the volcano banner of the pages it builds. */
export const withVolcan = <T>(a: VolcanAlerte | undefined, fn: () => T): T => scope.run(a, fn);
export const volcanBanner = (): VolcanAlerte | undefined => scope.getStore();

// What the last read found, per cache: the pages of the next minute go without a read of their own.
const lastRead = new WeakMap<Cache, { at: number; alerte: VolcanAlerte | undefined }>();

/** The alert, from the copy of /volcan however old it is (the scheduled event keeps it within minutes during an alert). */
export async function volcanNow(cache: Cache, now = new Date()): Promise<VolcanAlerte | undefined> {
  const last = lastRead.get(cache);
  if (last && Math.abs(now.getTime() - last.at) < MEMORY_MS) return last.alerte;
  const alerte = await read(cache, now);
  lastRead.set(cache, { at: now.getTime(), alerte });
  return alerte;
}

async function read(cache: Cache, now: Date): Promise<VolcanAlerte | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), READ_MS)));
  try {
    const got = await Promise.race([cache.peek<VolcanAnswer>(VOLCAN_ETAT, now.getTime() - MEMORY_MS), late]);
    return alerteVolcan(got?.value);
  } catch {
    return undefined; // a store problem must never cost a page
  } finally {
    clearTimeout(timer);
  }
}

// --- The words, the validated ---------------------------------------------------------------------------------------

// « 24 octobre », of a day « 2026-10-24 ».
const day = (jour: string) => jourEnLettres(new Date(`${jour}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" });
// The release dated, never « depuis le … »: we know what the last release read says, not that the alert still holds;
// the day and its month never apart.
const dated = (a: VolcanAlerte) => (a.communique ? `communiqué du ${day(a.communique.jour).replace(" ", "\u00a0")}` : "");
// « 24/10 », of a day « 2026-10-24 ».
const dm = (jour: string) => `${jour.slice(8, 10)}/${jour.slice(5, 7)}`;
const released = (a: VolcanAlerte) => (a.communique ? ` (${dated(a)})` : "");
// « Alerte 1 », the level never apart from its word, and the arrow never alone on its line.
const nb = (s: string) => s.replace(/^(alerte) /i, "$1\u00a0");
const FOLLOW = "Suivre en direct\u00a0→";
// Whose the level is: the prefect's, with the release's day, or the OVPF's, with its post's time.
const by = (a: VolcanAlerte) => (a.ovpf ? ` selon l'OVPF (publication du ${postAt(a.ovpf.date)})` : ` du préfet${released(a)}`);
// Draft, to validate: the eruption stopped according to the OVPF, the level still an alert 2.
const arretSaid = (a: VolcanAlerte) => `L'OVPF a annoncé l'arrêt de l'éruption (publication du ${postAt(a.arret!.date)})`;
const level = (a: VolcanAlerte) => a.niveau!.toLowerCase();
// The level's words in the plan, true for any alert 1, never a release's of the day nor ours: « éruption
// probable ou imminente ». Only what the level names: back in vigilance, no « éruption probable ».
const plan = (a: VolcanAlerte) => libelle(a.niveau) ?? "";
const planSaid = (a: VolcanAlerte) => (plan(a) ? ` : « ${plan(a)} », selon le dispositif ORSEC Volcan` : "");

export const ENCLOS = "Accès à l'Enclos interdit.";
// The head of « Les annonces officielles » on /volcan (wording validated on 26/10/2026): who announces, then whose posts are read.
export const ANNONCERONT = "Seuls l'OVPF et la préfecture annonceront une éruption\u00a0: leurs textes s'affichent ici dès que rundata.re les a lus.";
export const BLUESKY_SEUL = "L'OVPF publie aussi sur Facebook et X, qui ne sont pas lus ici\u00a0: ses messages ci-dessous viennent de Bluesky.";

export function bannerText(a: VolcanAlerte): string {
  return a.eruption
    ? `🌋 Éruption en cours au Piton de la Fournaise${a.niveau ? ` (${level(a)}${a.ovpf ? ` selon l'OVPF, publication du ${postAt(a.ovpf.date)}` : ` du préfet${a.communique ? `, ${dated(a)}` : ""}`})` : ""}. ${ENCLOS}`
    : `🌋 Piton de la Fournaise : ${level(a)}${by(a)}${a.arret ? `. ${arretSaid(a)}` : plan(a) ? `, « ${plan(a)} » (dispositif ORSEC Volcan)` : ""}. ${ENCLOS}`;
}

// The banner's line on a phone and the home page's card there (pages.ts `ligne`), the validated ones: the eruption or the
// level always with whose it is, « Enclos interdit » always, no date (the release is on /volcan, one touch away).
export function volcanLigne(a: VolcanAlerte): string {
  const said = a.eruption
    ? `Éruption selon ${a.niveau && !a.ovpf ? "le préfet" : "l'OVPF"}`
    : a.arret
    ? "Éruption arrêtée selon l'OVPF"
    : `Volcan\u00a0: ${nb(level(a))} ${a.ovpf ? "selon l'OVPF" : "du préfet"}`;
  return `${said} · Enclos interdit`;
}

export function bannerHtml(a: VolcanAlerte | undefined, path: string): string {
  if (!a) return "";
  const more = path === "/volcan" ? "" : ` <a href="/volcan">${FOLLOW}</a>`;
  const short = path === "/volcan" ? "" : ligne("/volcan", "🌋", volcanLigne(a));
  return html`<div class="alerte volcan"${short ? " data-court" : ""} role="status">${brut(short)}<div class="wrap"><span>${bannerText(a)}</span>${brut(more)}</div></div>`.texte;
}

/**
 * The tab's and the preview's title, its state with the day of the copy it was read in (« au 06/11 »): a title shared
 * stays in the message, a state without its day would be read as today's (05/11/2026).
 * An alert's title passes the 60 characters a search engine shows (66 to 68): a crisis title, kept whole on purpose.
 * « éruption probable » is what the stage means to whoever gets the shared link; do not shorten it (07/11/2026).
 */
export const volcanTitle = (a: VolcanAlerte, at: Date) => {
  const au = `Piton de la Fournaise au ${localTime(at).slice(0, 5)}`;
  return a.eruption ? `${au} : éruption en cours · 974` : a.arret ? `${au} : ${level(a)} · 974` : `${au} : ${level(a)}, éruption probable · 974`;
};

export const volcanH1 = (a: VolcanAlerte) =>
  a.eruption ? "Éruption en cours au Piton de la Fournaise" : `Piton de la Fournaise : ${level(a)}${!a.arret && plan(a) ? `, ${plan(a)}` : ""}`;

export const volcanMeta = (a: VolcanAlerte) =>
  a.eruption
    ? `Éruption en cours (OVPF, préfecture)${a.niveau ? `, ${level(a)}` : ""}. ${ENCLOS} Communiqués, séismes et consignes en direct · 974`
    : alertMeta(a);

// Worded for the site, as the home page's card: the plan's words whole or not at all, within DESCRIPTION_MAX.
function alertMeta(a: VolcanAlerte): string {
  const tail = `. ${ENCLOS} Communiqués de l'OVPF en direct · 974`;
  const short = `${nb(a.niveau!)}${by(a)}${tail}`;
  return [plan(a) && !a.arret ? `${nb(a.niveau!)}${by(a)} : « ${plan(a)} »${tail}` : short, short].find((x) => x.length <= DESCRIPTION_MAX) ?? short;
}

export const volcanLead = (a: VolcanAlerte) =>
  a.arret
    ? `${arretSaid(a)}. Seuls l'OVPF et la préfecture disent la suite\u00a0: leurs communiqués s'affichent ici dès que rundata.re les a lus.`
    : a.eruption
    ? "Où, quelle intensité, quelles routes : ce que publient l'OVPF et la préfecture, dans l'ordre, avec l'heure. Respectez les consignes et les fermetures de routes."
    // Never « n'a pas commencé » on our word: the OVPF's newest post may be an image we do not read.
    : `${NON_ANNONCEE} Seuls l'OVPF et la préfecture l'annonceront\u00a0: leurs communiqués s'affichent ici dès qu'ils sont lus.`;

/**
 * The home page's first card, above the weather, the only volcano block there: what the banner of the other pages says
 * besides, the release's day and the way to /volcan, is in it.
 */
export function homeCard(a: VolcanAlerte): string {
  const [h, lead] = a.eruption
    ? ["Éruption en cours au Piton de la Fournaise", `${a.niveau ? `${nb(a.niveau)}${by(a)}. ` : ""}${ENCLOS}`]
    : [`Piton de la Fournaise : ${nb(level(a))}`, `${nb(a.niveau!)}${by(a)}${a.arret ? `. ${arretSaid(a)}` : planSaid(a)}. ${ENCLOS}`];
  return html`<div class="wrap volcan-une" data-court>${brut(ligne("/volcan", "🌋", volcanLigne(a)))}<a class="card" href="/volcan"><h2>🌋 ${h}</h2><p class="lead">${lead} <b>${FOLLOW}</b></p></a></div>`.texte;
}

/** The home tile's figure and line during an alert. */
export function tileLive(a: VolcanAlerte): { valeur: string; detail: string; source?: string } {
  // Whose the level is, on the tile's line of its own.
  const source = a.ovpf ? `OVPF, publication du ${a.ovpf.date.slice(0, 5)}` : a.communique ? `Préfecture, communiqué du ${dm(a.communique.jour)}/${a.communique.jour.slice(0, 4)}` : undefined;
  return a.eruption
    ? { valeur: "Éruption en cours", detail: [a.niveau ? echappe(level(a)) : "", "Enclos interdit"].filter(Boolean).join(" · "), source }
    // No quotes, for room.
    : { valeur: echappe(a.niveau!), detail: [echappe(plan(a)), "Enclos interdit"].filter(Boolean).join(" · "), source };
}

// --- /volcan during an alert -----------------------------------------------------------------------------------------

// The IPGP took its site offline after two security flaws (the OVPF's director, 25/10/2026): no link to it until it is back.
// Facebook first, the page's only link to it (the user, 26/10/2026).
export const OVPF_LINKS = [
  { nom: "Facebook", url: OVPF_FACEBOOK },
  { nom: "Bluesky", url: OVPF.url },
  { nom: "X", url: "https://x.com/obsfournaise" },
];
/** « Suivre l'OVPF : Facebook ↗ · Bluesky ↗ · X ↗ », at the top of /volcan during an alert. */
export const followOvpf = () => html`Suivre l'OVPF\u00a0: ${OVPF_LINKS.map((l, i) => html`${i ? " · " : ""}<a href="${href(l.url)}">${l.nom} ↗</a>`)}`.texte;

/** Whose the level is, in the banner's words: « Alerte 1 du préfet, communiqué du 24 octobre. ». */
export const levelSaid = (a: VolcanAlerte) =>
  a.niveau ? `${nb(a.niveau)}${a.ovpf ? ` selon l'OVPF, publication du ${postAt(a.ovpf.date)}` : ` du préfet${a.communique ? `, ${dated(a)}` : ""}`}.` : "";

const ABOUT_VOLCANO = /fournaise|volcan|enclos|[ée]ruption/i;

/** The media's headlines about the volcano in the news copy, newest first; the prefecture's own are shown apart. */
export function mediaHeadlines(news: ActualitesAnswer | undefined, max = 8) {
  if (!news) return [];
  return [...news.en_direct, ...news.infos]
    .filter((i) => i.media !== "Préfecture de La Réunion" && ABOUT_VOLCANO.test(`${i.titre} ${i.resume ?? ""}`))
    .sort((a, b) => (a.publie < b.publie ? 1 : a.publie > b.publie ? -1 : 0))
    .slice(0, max);
}

/** The prefecture's release, the only link to it on /volcan. */
export const releaseCard = (a: VolcanAlerte) =>
  a.communique
    ? html`<div class="card"><h3>Le communiqué de la préfecture</h3><p class="note">publié le ${day(a.communique.jour)}</p><p><a href="${href(a.communique.lien)}">${a.communique.titre}</a></p></div>`.texte
    : "";

/** What the media say, their time and name above each headline (a line of its own at 390 px). */
export function mediaSection(news: ActualitesAnswer | undefined): string {
  const heads = mediaHeadlines(news);
  return html`<section aria-labelledby="h-medias"><div class="sec-h"><h2 id="h-medias">Ce que disent les médias de l'île</h2><p>Titres repris tels quels, avec leur heure : selon les médias, pas une source officielle.</p></div>${heads.length
      ? html`<ul class="rows medias">${heads.map((i) => html`<li><span class="note">${i.quand} · ${i.media}</span><a href="${href(i.lien)}"${brut(fenetre(i.lien))}>${i.titre}</a></li>`)}</ul>`
      : html`<p class="card">Pas encore d'article des médias de l'île sur cette alerte. Les annonces officielles sont ci-dessus.</p>`}</section>`.texte;
}
