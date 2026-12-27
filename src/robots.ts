/**
 * What robots.txt forbids every robot (`User-agent: *`, web/site.ts writes it from INTERDITS), and the robots that
 * name themselves but read those addresses anyway: they are answered 403 before anything is read or built.
 *
 * On 30/10/2026, meta-externalagent asked 12 285 pages in 2 hours, 9 493 of them trips (/bus/trajet/…, the same one
 * 4 times in 6 s), for 22 529 subrequests, though robots.txt forbids the trips to every robot since #356 and Meta had
 * read it that day. A link preview (facebookexternalhit) or a search engine is never refused here.
 *
 * A browser is refused those addresses only from a hosting network (HEBERGEURS) and from outside the site: on 04/11/2026,
 * a Chrome from Alibaba's cloud in Singapore (AS45102) asked 8 613 trips, none with a referer, counted as people. A
 * person behind a VPN of such a network still opens every other page, and a trip from a page of the site. Such a
 * browser is refused the stops' pages too (HEBERGEUR_INTERDITS), which robots.txt leaves to the robots: on 07/11/2026 the
 * same Chrome of Singapore read 139 of them, 165 ms of CPU each, a few a minute.
 *
 * Since 23/12/2026 the same goes for a robot from these networks that names itself without being a fetcher metrics.ts
 * knows (a search engine, an assistant, a link preview): ExaSearchBot from Amazon's cloud read 9 000 ms of stops' pages a
 * day. And some robots that read the stops' pages by the thousands are forbidden them by robots.txt (ROBOTS_SANS_ARRETS),
 * in a group of their own that keeps everything the other robots are forbidden: from 16 to 22/12/2026, Amazonbot,
 * SERankingBacklinksBot, ExaSearchBot, Epochal-Search and MirendilBot read 60 000 ms of CPU a day of stops. The search
 * engines keep the stops, but Baiduspider: on 26/12/2026 it read 36 000 ms of CPU of stops' pages, for an engine almost no
 * one on the island searches with.
 *
 * Some robots are of no use to rundata.re and are refused everything but robots.txt (ROBOTS_REFUSES), which tells them
 * so: on 07/11/2026, 146 pages for DotBot (Moz) and 478 for ElevenlabsCrawler, 27 000 ms of CPU together; on 11/12/2026,
 * 833 pages for SemrushBot (63 000 ms) and 1 585 for RiverBot (33 000 ms, 1 272 of them stops' pages).
 */
import { appliDe } from "./appli.js";
import { fetcherConnu, HEBERGEURS, TEAM, visitor } from "./metrics.js";
import { RENDU_PATH } from "./providers/vigilance-carte.js";
import { TRIP_PATH } from "./tools/transports.js";
import { ATTENTE, STOP_PATH } from "./web/domains.js";
import { UV_PATH } from "./web/uv-moufia.js";

/**
 * Forbidden to every robot, as robots.txt's Disallow lines write them: the start of the path and its query. The private
 * page of an internal trial too (web/uv-moufia.ts): a mail's link scanner from a hosting network is refused it.
 */
export const INTERDITS = [`${STOP_PATH}?q=`, `${TRIP_PATH}/`, RENDU_PATH, UV_PATH];

/**
 * Forbidden to a browser of a hosting network that does not come from a page of the site: INTERDITS and the stops' pages.
 * The search engines and the assistants still read the stops (robots.txt does not forbid them).
 */
export const HEBERGEUR_INTERDITS = [...INTERDITS, `${STOP_PATH}/`];

/** Robots refused every address but robots.txt, which forbids them everything (web/site.ts): they bring nothing. */
export const ROBOTS_REFUSES = ["DotBot", "ElevenlabsCrawler", "SemrushBot", "RiverBot"];

/** Robots that name themselves in their User-Agent and are refused what robots.txt forbids them. */
export const ROBOTS_NOMMES = ["meta-externalagent", "GPTBot", "ClaudeBot", "Bytespider", "CCBot", "Amazonbot", "PerplexityBot"];

/** Robots forbidden the stops' pages too, as their own group of robots.txt says (web/site.ts), and refused them. */
export const ROBOTS_SANS_ARRETS = ["Amazonbot", "SERankingBacklinksBot", "ExaSearchBot", "Epochal-Search", "MirendilBot", "Baiduspider"];

/** What robots.txt forbids the robots of ROBOTS_SANS_ARRETS: what it forbids every robot, and the stops' pages. */
export const INTERDITS_SANS_ARRETS = [...INTERDITS, `${STOP_PATH}/`];

/** Whether robots.txt forbids `url` to every robot: its path and query start with one of INTERDITS. */
export const interdit = (url: URL) => startsWithOne(url, INTERDITS);

const startsWithOne = (url: URL, list: string[]) => list.some((p) => (url.pathname + url.search).startsWith(p));

/** The robot of ROBOTS_REFUSES a User-Agent names, whatever its case. */
export const robotRefuse = (ua: string) => ROBOTS_REFUSES.find((n) => ua.toLowerCase().includes(n.toLowerCase()));

/** The robot of ROBOTS_NOMMES a User-Agent names, whatever its case. */
export const robotNomme = (ua: string) => ROBOTS_NOMMES.find((n) => ua.toLowerCase().includes(n.toLowerCase()));

/** The robot of ROBOTS_SANS_ARRETS a User-Agent names, whatever its case. */
export const robotSansArrets = (ua: string) => ROBOTS_SANS_ARRETS.find((n) => ua.toLowerCase().includes(n.toLowerCase()));

/** The ASN of `request` (request.cf.asn), undefined outside Cloudflare. */
function asnOf(request: Request): number | undefined {
  const asn = (request as { cf?: { asn?: unknown } }).cf?.asn;
  return typeof asn === "number" ? asn : undefined;
}

/** Whether the referer is a page of the site itself. */
function fromSite(request: Request, url: URL): boolean {
  try {
    return new URL(request.headers.get("referer") ?? "").host === url.host;
  } catch {
    return false;
  }
}

/**
 * Whether a User-Agent is a browser or a robot metrics.ts does not know: neither the team, nor the site's app, nor a
 * search engine, an assistant or a link preview, which keep what robots.txt gives them from any network.
 */
function inconnu(ua: string, asn: number): boolean {
  const qui = visitor(ua, asn);
  return qui !== TEAM && !appliDe(ua) && !fetcherConnu(qui);
}

const TEXT_HEADERS = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };

/**
 * A 403 on any address but robots.txt for a robot of ROBOTS_REFUSES; on what robots.txt forbids them, for a named robot
 * (the stops' pages too for ROBOTS_SANS_ARRETS); on HEBERGEUR_INTERDITS, for a browser or a robot that is no known fetcher
 * from a hosting network, that does not come from a page of the site;
 * with a log line to count them (the robot or the network, and the path: no address). Undefined otherwise.
 */
export function refusRobot(request: Request): Response | undefined {
  const ua = request.headers.get("user-agent") ?? "";
  const url = new URL(request.url);
  const refuse = robotRefuse(ua);
  if (refuse && url.pathname !== "/robots.txt") {
    console.log(`robot refusé partout : ${refuse} (${url.pathname})`);
    return new Response(`Interdit par ${url.origin}/robots.txt\n`, { status: 403, headers: TEXT_HEADERS });
  }
  const sansArrets = robotSansArrets(ua);
  const nom = sansArrets ?? robotNomme(ua);
  if (nom) {
    if (!startsWithOne(url, sansArrets ? INTERDITS_SANS_ARRETS : INTERDITS)) return undefined;
    console.log(`robot refusé : ${nom} (${url.pathname})`);
    return new Response(`Interdit par ${url.origin}/robots.txt\n`, { status: 403, headers: TEXT_HEADERS });
  }
  const asn = asnOf(request);
  if (asn === undefined || !HEBERGEURS.includes(asn) || !inconnu(ua, asn) || !startsWithOne(url, HEBERGEUR_INTERDITS) || fromSite(request, url)) return undefined;
  console.log(`navigateur d'hébergeur refusé : AS${asn} (${url.pathname})`);
  const section = `${url.origin}/${url.pathname.startsWith(RENDU_PATH) ? "vigilance" : "bus"}`;
  // robots.txt leaves the stops' pages to the robots: the sentence does not say it forbids them.
  const pourquoi = interdit(url) ? "robots.txt l'interdit aux robots, et certains se présentent comme des navigateurs" : "certains robots s'y présentent comme des navigateurs";
  return new Response(
    `Cette page n'est pas servie au réseau d'un hébergeur (AS${asn})\u00a0: ${pourquoi}. ` +
      `Si vous passez par un VPN, coupez-le, ou ouvrez-la depuis ${section}. Les autres pages de rundata.re restent ouvertes.\n`,
    { status: 403, headers: TEXT_HEADERS },
  );
}

/**
 * « Les mesures se chargent », « L'état des sentiers se charge » : what a page says in place of data not read yet (the
 * first view after a deploy, a source slower than the wait). In the visible text only: a script's « n'a pas pu se
 * charger », shown in the browser after its own failure, is not one.
 */
const CHARGE = /\bse\s+charg(?:e|ent)\b/;

/** The visible text of a page: without its scripts, styles and tags. */
export const texteVisible = (html: string) =>
  html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;| /g, " ");

/** `html` without its blocks waiting for their refresh (web/domains.ts `ATTENTE`), each up to its first « </span> ». */
const sansAttente = (html: string) =>
  html.split(ATTENTE).map((x, i) => {
    const end = x.indexOf("</span>");
    return i === 0 || end < 0 ? x : x.slice(end + "</span>".length);
  }).join(" ");

/**
 * Whether a page's HTML says that its data is still loading. Not a block of a page that has its data, waiting for its
 * refresh (a station's departures past its copy): the rest of the page is there, and the page is served.
 */
export const enChargement = (html: string) => CHARGE.test(texteVisible(sansAttente(html)));

/** Whether a request names itself as anything but a browser or the team: a search engine, an assistant's fetcher, a script. */
export function robot(request: Request): boolean {
  const ua = request.headers.get("user-agent") ?? "";
  return ua !== "" && !["navigateur", TEAM].includes(visitor(ua, asnOf(request)));
}

/**
 * The answer to a robot in place of a page whose data is still loading: come back in a minute (503 and Retry-After, as
 * Google asks of a page briefly unavailable), never a page that would be indexed without its data.
 */
export const revenir = () =>
  new Response("La page se construit : revenez dans une minute.\n", { status: 503, headers: { ...TEXT_HEADERS, "retry-after": "60" } });
