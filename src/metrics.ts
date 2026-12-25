/**
 * What the site and the MCP endpoint are used for, without following anyone: one data point per MCP message and
 * per page view, with the kind of visitor (a browser, or the name of an assistant's or search engine's fetcher),
 * the country Cloudflare sees and the site the visitor came from. No address, no cookie, no identifier.
 *
 * In the Worker the points go to Workers Analytics Engine (`point` below says which column holds what); in Node they
 * go nowhere.
 */
import { left, perInvocation } from "./budget.js";
import { appliDe } from "./appli.js";

export interface Hit {
  /**
   * « mcp »: a tools/call; « rpc »: any other MCP message (initialize, tools/list…) or a refused request; « page »;
   * « flux »: a commune's RSS feed fetched by a reader (web/rss.ts), kept apart from the page views; « signal »: what a
   * page's browser tells (web/signaux.ts), never a page view.
   */
  kind: "mcp" | "rpc" | "page" | "flux" | "signal";
  /** The tool; the JSON-RPC method (or the HTTP method of a request without one); the page's path. */
  name: string;
  /**
   * Tool: the place asked for, as the gazetteer understood it (« Saint-Pierre », « coordonnées »), or the text asked,
   * cut to 60 characters, when it did not. Page: « bouton » when opened from a « Domann out IA » question. Signal:
   * its event (« affichage », « adresse copiée », « aide », « retour »).
   */
  detail?: string;
  ok: boolean;
  /** MCP: the JSON-RPC method. */
  method?: string;
  /** MCP: the client's own name and version, from its initialize (« claude-ai », « 0.1.0 »). */
  client?: string;
  clientVersion?: string;
  /** MCP: the protocol version asked (initialize) or sent in the mcp-protocol-version header. */
  protocol?: string;
  /**
   * MCP: « ok », « vide » (the tool answered but found nothing: vide.ts), « erreur » (the tool answered isError),
   * « lieu inconnu » (isError, place not understood), « rpc <code> », « http <status> ».
   */
  outcome?: string;
  /** Tool, as the server tells it: the JSON-RPC id of the call, for the transport's record of it (usage.ts). */
  id?: string | number;
  /**
   * MCP: the protocol error's message (JSON-RPC error or refused request), or why a tool refused its arguments (usage.ts
   * REFUS: their names and our schema's bounds, never their values). Never a tool's own answer, but for
   * resume_du_jour the names of the parts it left out (`non_inclus`, « météo mesurée et prévue, vigilance »).
   */
  message?: string;
  /** MCP: the names of the arguments given, sorted (« lieu,quand »); never their values. */
  args?: string;
  /** Tool: « résolu », « inconnu » or « coordonnées » when a place was asked. */
  place?: string;
  /** Tool: the commune of the place understood. */
  commune?: string;
  /** Tool: answered from the app's copy (appli.ts), not built again. */
  copie?: boolean;
  /** Page, feed: the HTTP status. */
  status?: number;
  /** Feed: the reader, from its User-Agent (feedReader). */
  reader?: string;
  /** Feed: how many subscribers the reader says it fetches for; 1 when it does not say. */
  subscribers?: number;
  /** Milliseconds from the request to this answer (wall time: waiting on sources included). */
  ms?: number;
  /** Subrequests made while it ran (for several messages in one request, they overlap). */
  subrequests?: number;
  /** Cache entries served fresh, and loaded or refreshed from the source, while it ran. */
  cacheHits?: number;
  cacheLoads?: number;
  /** Tool: characters of text in the answer. */
  size?: number;
  /** Signal: its value (« oui », « non », the class of a visit), and for « affichage » the LCP in ms (TTFB in `ms`). */
  value?: string;
  lcp?: number;
  /** Signal: sent from a device of the team, which its page knows (web/pwa.ts): written « interne », as its pages are. */
  team?: boolean;
}

export type Recorder = (hit: Hit) => void;

const AGENTS: [RegExp, string][] = [
  [/openai-mcp/i, "ChatGPT (connecteur)"],
  [/ChatGPT-User/i, "ChatGPT"],
  [/OAI-SearchBot/i, "OpenAI recherche"],
  [/GPTBot/i, "OpenAI robot"],
  [/Claude-User/i, "Claude"],
  [/Claude-SearchBot/i, "Anthropic recherche"],
  [/ClaudeBot/i, "Anthropic robot"],
  // PerplexityBot is Perplexity's crawler, which builds its index: a robot. Perplexity-User fetches a page for a person
  // (on 28/11/2026, 22 PerplexityBot page views in 7 days were counted « assistant »).
  [/PerplexityBot/i, "Perplexity robot"],
  [/Perplexity/i, "Perplexity"],
  [/MistralAI/i, "Mistral"],
  [/meta-external|facebookexternalhit/i, "Meta"],
  [/Googlebot|Google-Extended|Google-InspectionTool/i, "Google"],
  [/bingbot/i, "Bing"],
  [/Applebot/i, "Apple"],
  [/DuckAssistBot|DuckDuckBot/i, "DuckDuckGo"],
];

/**
 * Meta's network (AS32934). After each Facebook post, Meta reads the link with facebookexternalhit and, in the same
 * seconds, with a headless Chrome whose User-Agent is any browser's: from the United States, from facebook.com, with a
 * fbclid, running the page's script (its style sheet, its /signal). On 28/10/2026, 17 such « humains » on ref:fb-enfants.
 * Its User-Agent cannot tell it from a person's: its network can.
 */
export const META_ASN = 32934;

/**
 * Cloud networks whose browsers are « robot probable » whatever their country, with the proof found in the logs:
 * - Amazon's (AWS: AS16509, AS14618). On 30/10/2026, after #546, the 4 « humains » from the United States still left on
 *   ref:fb* after the 11:30 Facebook post (and one on ref:threads) came from AS16509, with the same Chrome, English,
 *   fbclid and seconds as Meta's checker; over 27-30/10, 35 of the 43 « humain » page views from these networks were
 *   that shape. Nothing proves they are Meta's: they are « robot probable », not « Meta ».
 * - Alibaba's (AS45102). On 04/11/2026, a Chrome from Singapore, in English, without a referer, asked about 9 000 trips
 *   that robots.txt forbids (/bus/trajet/…), counted as 8 816 « humain » visits.
 * - Other hosting networks, from the bus pages (PAGES_BUS) over 16-22/12/2026: some 110 000 ms of CPU a day went to
 *   Chromes and unknown robots from BytePlus (AS150436), Code200 (AS212238, AS55286), Hetzner (AS24940) and Oracle
 *   (AS31898) with Amazon's and Alibaba's, and some 60 000 more from Google's cloud (AS43515, AS396982), Microsoft's
 *   (AS8075), Huawei's (AS55990, AS136907), Tencent's (AS45090, AS132203), Wookra (AS62874) and EGIHosting (AS18779):
 *   a Chrome on Windows from Google's cloud in the United States alone, 43 000 ms a day. The bus pages sent no
 *   « affichage » signal from them. A remote desktop network that people use (AS4229) is not one of them.
 * A person behind a VPN of these networks is counted with them; over 22/10-05/11, one browser request from AWS out of 614
 * came from outside the United States. They are also refused what robots.txt forbids every robot and the stops' pages,
 * unless they come from a page of the site (robots.ts).
 */
export const HEBERGEURS = [16509, 14618, 45102, 150436, 212238, 55286, 24940, 31898, 43515, 396982, 8075, 55990, 136907, 45090, 132203, 62874, 18779];

/** Whether a name visitor() gives is a fetcher it knows (a search engine, an assistant, a link preview). */
export const fetcherConnu = (name: string) => AGENTS.some(([, n]) => n === name);

/** The visitor and the audience of the team's own visits, which the figures leave out (teamVisit). */
export const TEAM = "interne";

/**
 * The kind of visitor, from its User-Agent: « interne » for the team's scripts (« rundata-interne » in their
 * User-Agent), a named fetcher, « navigateur », or the first word of an unknown one. A browser from Meta's network
 * (`asn`, request.cf.asn) is Meta's, checking a link (META_ASN).
 */
export function visitor(userAgent: string, asn?: number): string {
  if (/rundata-interne/i.test(userAgent)) return TEAM;
  const app = appliDe(userAgent);
  if (app) return app.type;
  for (const [re, name] of AGENTS) if (re.test(userAgent)) return name;
  if (/bot|crawler|spider/i.test(userAgent)) return "autre robot";
  if (userAgent.startsWith("Mozilla/")) return asn === META_ASN ? "Meta" : "navigateur";
  return userAgent.split(/[\s/;(]/)[0].slice(0, 40) || "inconnu";
}

// The feed readers, online services first: those tell how many of their users follow the feed.
const FEED_READERS: [RegExp, string][] = [
  [/feedly/i, "Feedly"],
  [/inoreader/i, "Inoreader"],
  [/newsblur/i, "NewsBlur"],
  [/theoldreader/i, "The Old Reader"],
  [/feedbin/i, "Feedbin"],
  [/bazqux/i, "BazQux"],
  [/feedspot/i, "Feedspot"],
  [/netnewswire/i, "NetNewsWire"],
  [/reeder/i, "Reeder"],
  [/miniflux/i, "Miniflux"],
  [/freshrss/i, "FreshRSS"],
  [/tiny ?tiny ?rss|tt-rss/i, "Tiny Tiny RSS"],
  [/newsboat/i, "Newsboat"],
  [/thunderbird/i, "Thunderbird"],
  [/akregator/i, "Akregator"],
  [/\bfeeder\b/i, "Feeder"],
];

/**
 * The reader fetching a feed, and how many subscribers it says it fetches for (« 12 subscribers » from Feedly,
 * Inoreader, NewsBlur…): 1 when it says nothing, as an app on someone's phone. Another User-Agent: visitor().
 */
export function feedReader(userAgent: string): { name: string; subscribers: number } {
  const name = FEED_READERS.find(([re]) => re.test(userAgent))?.[1] ?? visitor(userAgent);
  const n = /(\d+)\s*(?:subscribers?|readers?|abonnés?)\b/i.exec(userAgent);
  return { name, subscribers: n ? Math.max(1, Number(n[1])) : 1 };
}

// Fetches made for a person by an assistant, as opposed to its crawler.
const ASSISTANTS = new Set(["ChatGPT", "ChatGPT (connecteur)", "Claude", "Perplexity", "Mistral"]);

/**
 * The bus pages that crawlers dressed as browsers read by the tens of thousands (web/domains.ts STOP_PATH, tools/
 * transports.ts TRIP_PATH, which a test keeps equal to these). In November 2026, 80 279 of the 90 002 page views
 * counted « humain » were bus pages: 67 318 trips and 12 955 stops, from China (35 000), the United States (29 000),
 * Singapore (11 400). They came from home networks of these countries and from proxy networks (Bright Data, Code200,
 * EGIHosting…), so no list of networks can stop them. Their headers were those of a current Chrome, down to
 * sec-ch-ua, sec-fetch-site and a referer from the site itself. They do not run the page, though. The trip pages sent
 * 37 « affichage » signals (web/signaux.ts) in the month, all from La Réunion and France. The stop pages sent 261, 256
 * of them from La Réunion and none from outside France.
 * So a browser's view of a trip page is « robot probable » wherever it comes from, as robots.txt forbids those pages
 * to robots anyway. A stop page is « robot probable » from outside the island. Those few dozen people a month are
 * still counted by their page's « affichage » signal, which keeps its own audience.
 */
export const PAGES_BUS = { trajet: "/bus/trajet/", arret: "/bus/arret/" };

/** The island's country, as Cloudflare writes it: the stops' pages are read by people from there only. */
export const ILE = "RE";

/**
 * Who a page view is for: « humain », « assistant » (an AI fetching the page for someone), « robot » (a declared crawler
 * or a script), or « robot probable »: a browser's User-Agent without what every current browser sends with a page
 * (a preferred language and the sec-fetch-mode header), the mark of a script dressed as Chrome, a browser from a
 * cloud network (`asn`: request.cf.asn, HEBERGEURS), or, for a page view (`page`: its path and country), a browser on
 * the bus pages crawlers read (PAGES_BUS).
 */
export function audience(headers: Headers, asn?: number, page?: { path: string; country: string }): string {
  const ua = headers.get("user-agent") ?? "";
  const who = visitor(ua, asn);
  if (who === TEAM) return TEAM;
  if (ASSISTANTS.has(who)) return "assistant";
  if (who !== "navigateur") return "robot";
  if (/Headless|Lighthouse|PageSpeed|PTST|Chrome-Lighthouse/i.test(ua)) return "robot";
  if (asn !== undefined && HEBERGEURS.includes(asn)) return "robot probable";
  if (!(headers.has("accept-language") && headers.has("sec-fetch-mode"))) return "robot probable";
  if (page?.path.startsWith(PAGES_BUS.trajet)) return "robot probable";
  if (page?.path.startsWith(PAGES_BUS.arret) && page.country !== ILE) return "robot probable";
  return "humain";
}

/**
 * A visit of the team, left out of the figures (written « interne » in blob4 and, for a page, in blob9): a script
 * with « rundata-interne » in its User-Agent, a page asked by the service worker of a phone marked as the team's
 * (header `rundata-equipe: 1`, web/pwa.ts), or the address that marks it (`?interne=1`). Nothing is kept to know it
 * again: the mark stays on the phone.
 */
export function teamVisit(headers: Headers, url: URL): boolean {
  return /rundata-interne/i.test(headers.get("user-agent") ?? "") || headers.get("rundata-equipe") === "1" || url.searchParams.get("interne") === "1";
}

/**
 * A page view in the installed app: marked by its service worker (header `rundata-mode: app`, web/pwa.ts), or opened from
 * its icon (`?ref=pwa`, the manifest's addresses), a request the worker leaves as the browser made it.
 */
export function appVisit(headers: Headers, url: URL): boolean {
  return headers.get("rundata-mode") === "app" || url.searchParams.get("ref") === "pwa";
}

/**
 * The device of a person's page view: « mobile », « tablette » or « ordinateur », from the Sec-CH-UA-Mobile hint that
 * Chromium browsers send (?1 on a phone), then the User-Agent (iPad, Android without « Mobile »: a tablet). Empty for
 * robots and assistants. An iPad or an Android tablet asking for the desktop site says it is a computer, and is counted so.
 */
export function device(headers: Headers, asn?: number): string {
  const ua = headers.get("user-agent") ?? "";
  if (visitor(ua, asn) !== "navigateur") return "";
  if (headers.get("sec-ch-ua-mobile") === "?1") return "mobile";
  if (/iPad|Tablet|Kindle|Silk\/|PlayBook|Android(?!.*Mobile)/i.test(ua)) return "tablette";
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return "mobile";
  return "ordinateur";
}

/** The visitor's first language (« fr », « en »), from Accept-Language; empty without one. */
export function language(acceptLanguage: string | null): string {
  return /^\s*([a-z]{2,3})\b/i.exec(acceptLanguage ?? "")?.[1].toLowerCase() ?? "";
}

/** blob6 of a page opened from another page of the site: the visit's next page, not its way in. */
export const FROM_SITE = "interne";

/**
 * Where the request came from: « ref:<canal> » for a link shared by the campaign (« ?ref=fb », « ?ref=presse-zinfos »),
 * which wins over the referer; FROM_SITE from a page of the site; else the referring site, or empty without one.
 * A visit is then a page view of a person whose blob6 is not FROM_SITE, as Simple Analytics counts them: nothing kept,
 * nothing read from the browser but its referer.
 */
export function origin(referer: string | null, url: URL): string {
  const tag = url.searchParams.get("ref")?.replace(/[^\w.-]/g, "").slice(0, 40);
  if (tag) return `ref:${tag}`;
  try {
    const host = new URL(referer ?? "").host;
    return host === url.host ? FROM_SITE : host;
  } catch {
    return "";
  }
}

/** The kind of page: « accueil », the first part of the path (« vigilance », « meteo »), with « /* » below it (« meteo/* »). */
export function category(path: string): string {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return "accueil";
  return parts[0].slice(0, 30) + (parts.length > 1 ? "/*" : "");
}

/** The cache's counts for the current invocation (cache.ts adds to them; outside an invocation they go nowhere). */
export function cacheTally(): { hits: number; loads: number } {
  return perInvocation("metrics:cache", () => ({ hits: 0, loads: 0 }));
}

/** What the request says about its visitor, filled in by the Worker. */
export interface Visit {
  /** visitor() of its User-Agent. */
  who: string;
  country: string;
  /** origin(): « ref:<canal> », « interne », the referring site, or empty. */
  from: string;
  /** For pages: audience() and language(). */
  audience: string;
  language: string;
  /** For pages: « app » in the installed app (appVisit), else empty. */
  mode?: string;
  /** For pages: device(). */
  device?: string;
}

/**
 * The Analytics Engine data point of a hit (dataset rundata_usage). Columns 1 to 6 and double1 keep their first meaning,
 * so older queries still work.
 *
 * A feed (« flux ») is written as a page, but for blob1, blob4 (the reader) and double6 (its subscribers). Readers per
 * feed per day: for each feed and reader, the day's largest double6; then their sum.
 *
 * A signal (web/signaux.ts) is written as a page too, but for blob1 (« signal »), blob3 (its event), blob6 (empty:
 * its referer is always the page), blob10 (its value: oui, non, première, même jour, lendemain, dans la semaine, plus
 * tard; for « sortie », the site the link leads to, « billetterie.example.re »), double2 (« affichage »: the TTFB seen by the browser, ms) and double6 (« affichage »: the LCP, ms, 0 where the
 * browser does not give it). A visit's class (« retour ») leaves with the page the visit came in by.
 *
 * | column  | mcp, rpc                                   | page                                   |
 * |---------|--------------------------------------------|----------------------------------------|
 * | index1  | kind                                       | kind                                   |
 * | blob1   | kind: mcp (tools/call) or rpc (the rest)   | page, flux, or signal                  |
 * | blob2   | tool, or JSON-RPC method, or HTTP method   | path                                   |
 * | blob3   | place understood, or text not understood   | « bouton » (opened from a question)    |
 * | blob4   | visitor, from the User-Agent; « interne » for the team (teamVisit) | visitor; for a feed, its reader |
 * | blob5   | country; empty for the app                 | country                                |
 * | blob6   | referring site, « ref:<canal> », or « interne » from a page of the site (origin) | same |
 * | blob7   | JSON-RPC method                            | category: accueil, meteo/*…            |
 * | blob8   | client name (initialize)                   | language: fr, en…                      |
 * | blob9   | client version (initialize); the app's version | audience: humain, assistant, robot…, interne |
 * | blob10  | protocol version                           | HTTP status                            |
 * | blob11  | outcome: ok, vide, erreur, lieu inconnu, rpc …, http … | « app » in the installed app, else empty |
 * | blob12  | protocol error message, arguments refused; resume_du_jour: parts left out | device: mobile, tablette, ordinateur; empty for a robot |
 * | blob13  | argument names                             | —                                      |
 * | blob14  | place: résolu, île, inconnu, coordonnées; « copie » for the app's copy | —                       |
 * | blob15  | commune of the place                       | —                                      |
 * | double1 | 1 if answered without error (« vide » too) | 1 if served without error              |
 * | double2 | milliseconds                               | milliseconds                           |
 * | double3 | subrequests                                | subrequests                            |
 * | double4 | cache entries served fresh                 | same                                   |
 * | double5 | cache entries loaded from the source       | same                                   |
 * | double6 | characters of the tool's answer            | feed: its reader's subscribers, else 1 |
 *
 * Analytics Engine keeps points three months.
 */
export function point(hit: Hit, v: Visit): { indexes: string[]; blobs: string[]; doubles: number[] } {
  const signal = hit.kind === "signal";
  const page = hit.kind === "page" || hit.kind === "flux" || signal;
  const seen = hit.kind === "page" || signal;
  const blobs = [
    hit.kind, hit.name, hit.detail ?? "", hit.team ? TEAM : hit.reader ?? v.who, v.country, signal ? "" : v.from,
    page ? category(hit.name) : hit.method ?? "",
    page ? v.language : hit.client ?? "",
    page ? (hit.team ? TEAM : v.audience) : hit.clientVersion ?? "",
    signal ? hit.value ?? "" : page ? String(hit.status ?? "") : hit.protocol ?? "",
    seen ? v.mode ?? "" : hit.outcome ?? "", seen ? v.device ?? "" : hit.message ?? "", hit.args ?? "", hit.copie ? "copie" : hit.place ?? "", hit.commune ?? "",
  ];
  const doubles = [hit.ok ? 1 : 0, hit.ms ?? 0, hit.subrequests ?? 0, hit.cacheHits ?? 0, hit.cacheLoads ?? 0, hit.kind === "flux" ? hit.subscribers ?? 1 : signal ? hit.lcp ?? 0 : hit.size ?? 0];
  return { indexes: [hit.kind], blobs, doubles };
}

/**
 * The app's hits, as kept (appli.ts): nothing of the place it asked for (place, commune, the text asked), its version
 * in blob9 in place of an initialize's. Any other hit, unchanged.
 */
export function sansLieu(hit: Hit, userAgent: string): Hit {
  const app = appliDe(userAgent);
  if (!app || (hit.kind !== "mcp" && hit.kind !== "rpc")) return hit;
  return { ...hit, detail: undefined, place: undefined, commune: undefined, clientVersion: app.version };
}

/**
 * Starts measuring: the returned function gives the milliseconds, subrequests and cache counts since. Outside a counted
 * invocation (Node, tests) subrequests and cache counts stay at 0.
 */
export function stopwatch(): () => Pick<Required<Hit>, "ms" | "subrequests" | "cacheHits" | "cacheLoads"> {
  const start = Date.now();
  const before = left();
  const tally = cacheTally();
  const [hits, loads] = [tally.hits, tally.loads];
  return () => ({
    ms: Date.now() - start,
    subrequests: Number.isFinite(before) ? before - left() : 0,
    cacheHits: tally.hits - hits,
    cacheLoads: tally.loads - loads,
  });
}
