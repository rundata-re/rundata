import { afterEach, describe, expect, it, vi } from "vitest";
import { HEBERGEUR_INTERDITS, interdit, INTERDITS, INTERDITS_SANS_ARRETS, refusRobot, ROBOTS_NOMMES, ROBOTS_REFUSES, ROBOTS_SANS_ARRETS } from "../src/robots.js";
import { HEBERGEURS } from "../src/metrics.js";
import worker from "../src/worker.js";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";

// The Worker sets the readers of its copies in the modules (worker.ts, at each request): its own modules, dropped after.
await vi.hoisted(async () => (await import("./modules-neufs.js")).modulesNeufs());

// The User-Agents as these robots send them.
const UA: Record<string, string> = {
  "meta-externalagent": "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
  GPTBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
  ClaudeBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  Bytespider: "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
  CCBot: "CCBot/2.0 (https://commoncrawl.org/faq/)",
  Amazonbot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot) Chrome/119.0.6045.214 Safari/537.36",
  PerplexityBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
};
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const TRIP = "https://rundata.re/bus/trajet/alterneo/84/0_5105";
const req = (url: string, ua: string) => new Request(url, { headers: { "user-agent": ua } });
// A request as Cloudflare gives it to the Worker: request.cf.asn.
const fromNetwork = (url: string, ua: string, asn: number, referer?: string) =>
  Object.assign(new Request(url, { headers: { "user-agent": ua, "accept-language": "en-US,en;q=0.9", "sec-fetch-mode": "navigate", ...(referer ? { referer } : {}) } }), { cf: { asn, country: "SG" } });
const ctx = { waitUntil: () => {} };

describe("named robots on what robots.txt forbids them", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are answered 403 by the Worker before anything is read: no fetch, no binding touched", async () => {
    expect(Object.keys(UA)).toEqual(ROBOTS_NOMMES);
    const fetch = vi.fn(async () => new Response(""));
    vi.stubGlobal("fetch", fetch);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    // No binding at all: anything past the refusal would fail on it.
    const env = new Proxy({}, { get: (_, k) => { throw new Error(`binding ${String(k)} read`); } });
    for (const [nom, ua] of Object.entries(UA)) {
      const r = await worker.fetch(req(TRIP, ua), env as never, ctx);
      expect(r.status, nom).toBe(403);
      expect(await r.text()).toBe("Interdit par https://rundata.re/robots.txt\n");
      expect(log).toHaveBeenLastCalledWith(`robot refusé : ${nom} (/bus/trajet/alterneo/84/0_5105)`);
    }
    expect(fetch).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("are refused every address of robots.txt's list for every robot, and only those", () => {
    for (const p of INTERDITS) expect(refusRobot(req(`https://rundata.re${p}x`, UA.GPTBot))?.status).toBe(403);
    expect(interdit(new URL("https://rundata.re/bus/arret?q=gare"))).toBe(true);
    expect(interdit(new URL("https://rundata.re/bus/arret/gare-de-saint-pierre"))).toBe(false);
    expect(interdit(new URL("https://rundata.re/bus/trajet"))).toBe(false);
    expect(refusRobot(req("https://rundata.re/bus", UA["meta-externalagent"]))).toBeUndefined();
    expect(refusRobot(req("https://rundata.re/meteo/saint-denis", UA.ClaudeBot))).toBeUndefined();
  });

  it("leave a browser, a link preview and a search engine as they were", () => {
    for (const ua of [BROWSER, GOOGLEBOT, "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", ""]) {
      expect(refusRobot(req(TRIP, ua))).toBeUndefined();
      expect(refusRobot(req("https://rundata.re/", ua))).toBeUndefined();
    }
  });

  it("is the list robots.txt gives every robot, so that the two never part", async () => {
    const robots = await (await handle(new Request("https://rundata.re/robots.txt"), new Cache(new MemoryStore()))).text();
    const all = robots.split("\n\n").find((b) => b.startsWith("User-agent: *"))!;
    expect(all.split("\n").filter((l) => l.startsWith("Disallow: ")).map((l) => l.slice(10))).toEqual(INTERDITS);
    // The same file as before the list was shared, with the group of the robots refused everything, and the private page.
    expect(robots).toBe(
      "User-agent: Googlebot\nUser-agent: GoogleOther\nUser-agent: Bingbot\nDisallow: /*?maj=\nDisallow: /bus/arret?q=\nDisallow: /bus/trajet/\nDisallow: /vigilance/bulletin-rendu\nDisallow: /essais/uv-moufia/\nAllow: /\n\n" +
        "User-agent: *\nDisallow: /bus/arret?q=\nDisallow: /bus/trajet/\nDisallow: /vigilance/bulletin-rendu\nDisallow: /essais/uv-moufia/\nAllow: /\n\n" +
        "User-agent: Amazonbot\nUser-agent: SERankingBacklinksBot\nUser-agent: ExaSearchBot\nUser-agent: Epochal-Search\nUser-agent: MirendilBot\nUser-agent: Baiduspider\n" +
        "Disallow: /bus/arret?q=\nDisallow: /bus/trajet/\nDisallow: /vigilance/bulletin-rendu\nDisallow: /essais/uv-moufia/\nDisallow: /bus/arret/\nAllow: /\n\n" +
        "User-agent: DotBot\nUser-agent: ElevenlabsCrawler\nUser-agent: SemrushBot\nUser-agent: RiverBot\nDisallow: /\n\nSitemap: https://rundata.re/sitemap.xml\n",
    );
  });
});

describe("browsers of a hosting network on what robots.txt forbids every robot", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are answered 403 without a referer from the site, before anything is read, with the network and the path logged", async () => {
    // As on 04/11/2026: Chrome from Alibaba's cloud in Singapore (AS45102), without a referer, on a trip.
    const fetch = vi.fn(async () => new Response(""));
    vi.stubGlobal("fetch", fetch);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const env = new Proxy({}, { get: (_, k) => { throw new Error(`binding ${String(k)} read`); } });
    const r = await worker.fetch(fromNetwork(TRIP, BROWSER, 45102), env as never, ctx);
    expect(r.status).toBe(403);
    expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await r.text()).toBe(
      "Cette page n'est pas servie au réseau d'un hébergeur (AS45102)\u00a0: robots.txt l'interdit aux robots, et certains se présentent comme des navigateurs. " +
        "Si vous passez par un VPN, coupez-le, ou ouvrez-la depuis https://rundata.re/bus. Les autres pages de rundata.re restent ouvertes.\n",
    );
    expect(log).toHaveBeenLastCalledWith("navigateur d'hébergeur refusé : AS45102 (/bus/trajet/alterneo/84/0_5105)");
    expect(fetch).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("are refused the trips and the stops from each hosting network, and a robot that is no known fetcher too", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const stop = "https://rundata.re/bus/arret/saint-benoit/gare-de-saint-benoit";
    expect(HEBERGEURS).toContain(150436);
    for (const asn of HEBERGEURS) for (const url of [TRIP, stop]) expect(refusRobot(fromNetwork(url, BROWSER, asn))?.status, `AS${asn} ${url}`).toBe(403);
    // A robot that names itself but that the figures do not know, from a hosting network: refused, with the same sentence.
    const inconnu = "Mozilla/5.0 (compatible; SomeIndexBot/1.0; +https://example.com/bot)";
    const r = refusRobot(fromNetwork(stop, inconnu, 150436))!;
    expect(r.status).toBe(403);
    expect(await r.text()).toContain("Cette page n'est pas servie au réseau d'un hébergeur (AS150436)");
    // From a page of the site, from a remote desktop network people use, or from a home network: served.
    expect(refusRobot(fromNetwork(stop, inconnu, 150436, "https://rundata.re/bus"))).toBeUndefined();
    for (const asn of [4229, 2914, 37002]) expect(refusRobot(fromNetwork(stop, BROWSER, asn)), `AS${asn}`).toBeUndefined();
    // The search engines, the assistants for a person and the link previews keep the stops from any of these networks.
    const keep = [GOOGLEBOT, "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"];
    for (const ua of keep) for (const asn of [43515, 8075, 150436]) expect(refusRobot(fromNetwork(stop, ua, asn)), `${ua} AS${asn}`).toBeUndefined();
    // The other pages stay open to all.
    for (const url of ["https://rundata.re/bus", "https://rundata.re/bus/arret", "https://rundata.re/sentiers"]) expect(refusRobot(fromNetwork(url, BROWSER, 150436))).toBeUndefined();
    log.mockRestore();
  });

  it("are refused every address of the list, from any of these networks, and sent to /vigilance for the bulletin's rendering", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    for (const asn of [16509, 14618, 45102]) for (const p of INTERDITS) expect(refusRobot(fromNetwork(`https://rundata.re${p}x`, BROWSER, asn))?.status, `${asn} ${p}`).toBe(403);
    expect(await refusRobot(fromNetwork("https://rundata.re/vigilance/bulletin-rendu?x=1", BROWSER, 16509))!.text()).toContain("ouvrez-la depuis https://rundata.re/vigilance. ");
    vi.restoreAllMocks();
  });

  it("are served a trip opened from a page of the site, every other page, and leave other networks as they were", () => {
    // The same browser with a referer from the site: a person behind a VPN who clicked the trip.
    expect(refusRobot(fromNetwork(TRIP, BROWSER, 45102, "https://rundata.re/bus/arret/gare-routiere-de-saint-denis"))).toBeUndefined();
    // A referer from elsewhere is not the site.
    expect(refusRobot(fromNetwork(TRIP, BROWSER, 45102, "https://rundata.re.example.com/"))?.status).toBe(403);
    for (const url of ["https://rundata.re/", "https://rundata.re/bus", "https://rundata.re/sentiers", "https://rundata.re/bus/arret"]) {
      expect(refusRobot(fromNetwork(url, BROWSER, 45102))).toBeUndefined();
    }
    // A home network (AS37002, Réunicable), Meta's checker, and a request without request.cf.
    expect(refusRobot(fromNetwork(TRIP, BROWSER, 37002))).toBeUndefined();
    expect(refusRobot(fromNetwork(TRIP, BROWSER, 32934))).toBeUndefined();
    expect(refusRobot(req(TRIP, BROWSER))).toBeUndefined();
    // A search engine from these networks keeps its own rules (Googlebot's block of robots.txt).
    expect(refusRobot(fromNetwork(TRIP, GOOGLEBOT, 16509))).toBeUndefined();
  });

  it("are refused a stop's page without a referer from the site, with a sentence that does not say robots.txt forbids it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    // As on 07/11/2026: the same Chrome of Singapore on the stops' pages, 165 ms of CPU each.
    const stop = "https://rundata.re/bus/arret/saint-benoit/gare-de-saint-benoit";
    const r = refusRobot(fromNetwork(stop, BROWSER, 45102))!;
    expect(r.status).toBe(403);
    expect(await r.text()).toBe(
      "Cette page n'est pas servie au réseau d'un hébergeur (AS45102)\u00a0: certains robots s'y présentent comme des navigateurs. " +
        "Si vous passez par un VPN, coupez-le, ou ouvrez-la depuis https://rundata.re/bus. Les autres pages de rundata.re restent ouvertes.\n",
    );
    expect(log).toHaveBeenLastCalledWith("navigateur d'hébergeur refusé : AS45102 (/bus/arret/saint-benoit/gare-de-saint-benoit)");
    expect(HEBERGEUR_INTERDITS).toEqual([...INTERDITS, "/bus/arret/"]);
    // Opened from the site, from a home network, by Meta's checker, by a search engine or an assistant: served.
    expect(refusRobot(fromNetwork(stop, BROWSER, 45102, "https://rundata.re/bus"))).toBeUndefined();
    for (const asn of [37002, 32934]) expect(refusRobot(fromNetwork(stop, BROWSER, asn))).toBeUndefined();
    const keep = [GOOGLEBOT, "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot", "Claude-User (claude-code/2.1; +https://support.anthropic.com/)", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"];
    for (const ua of keep) for (const asn of [16509, 14618, 45102]) expect(refusRobot(fromNetwork(stop, ua, asn)), `${ua} AS${asn}`).toBeUndefined();
    // robots.txt does not forbid the stops to anyone.
    expect(interdit(new URL(stop))).toBe(false);
    log.mockRestore();
  });

  it("leave a named robot's refusal as it was, from any network and with a referer from the site", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    for (const asn of [45102, 37002]) {
      const r = refusRobot(fromNetwork(TRIP, UA.GPTBot, asn, "https://rundata.re/bus"))!;
      expect([r.status, await r.text()]).toEqual([403, "Interdit par https://rundata.re/robots.txt\n"]);
      expect(log).toHaveBeenLastCalledWith("robot refusé : GPTBot (/bus/trajet/alterneo/84/0_5105)");
    }
    log.mockRestore();
  });
});

describe("robots forbidden the stops' pages", () => {
  const ROBOTS: Record<string, string> = {
    Amazonbot: UA.Amazonbot,
    SERankingBacklinksBot: "Mozilla/5.0 (compatible; SERankingBacklinksBot/1.0; +https://seranking.com/backlinks-crawler)",
    ExaSearchBot: "Mozilla/5.0 (compatible; ExaSearchBot/1.0; +https://crawler.exa.ai/)",
    "Epochal-Search": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 (compatible; Epochal-Search/1.0; +https://epochal.ai/)",
    MirendilBot: "MirendilBot/1.0 (+https://crawler.mirendil.dev/bot)",
    Baiduspider: "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)",
  };
  const STOP = "https://rundata.re/bus/arret/saint-benoit/gare-de-saint-benoit";

  async function robotsTxt() {
    return (await handle(new Request("https://rundata.re/robots.txt"), new Cache(new MemoryStore()))).text();
  }

  it("are forbidden them by robots.txt in one group that keeps everything every robot is forbidden, /bus left open", async () => {
    expect(Object.keys(ROBOTS)).toEqual(ROBOTS_SANS_ARRETS);
    const groups = (await robotsTxt()).split("\n\n");
    const all = groups.find((b) => b.startsWith("User-agent: *"))!;
    const group = groups.find((b) => b.startsWith(`User-agent: ${ROBOTS_SANS_ARRETS[0]}`))!;
    const disallow = (b: string) => b.split("\n").filter((l) => l.startsWith("Disallow: ")).map((l) => l.slice(10));
    // Each line of « * », now and when one is added: a robot named in its own group no longer reads « * ».
    for (const p of disallow(all)) expect(disallow(group), p).toContain(p);
    expect(disallow(group)).toEqual(INTERDITS_SANS_ARRETS);
    expect(disallow(group)).toContain("/bus/arret/");
    expect(group.split("\n").filter((l) => l.startsWith("User-agent: ")).map((l) => l.slice(12))).toEqual(ROBOTS_SANS_ARRETS);
    expect(group.endsWith("Allow: /")).toBe(true);
    // The bus page, the stops' search page and every other page stay open to them.
    for (const p of ["/bus", "/bus/arret", "/sentiers"]) expect(disallow(group).some((d) => p.startsWith(d)), p).toBe(false);
    // The search engines keep the stops.
    const moteurs = groups.find((b) => b.startsWith("User-agent: Googlebot"))!;
    expect(disallow(moteurs)).not.toContain("/bus/arret/");
  });

  it("are refused a stop's page and a trip, from any network, and served the rest", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    for (const [nom, ua] of Object.entries(ROBOTS)) {
      for (const url of [STOP, TRIP]) {
        const r = refusRobot(fromNetwork(url, ua, 37002))!;
        expect([r?.status, await r?.text()], `${nom} ${url}`).toEqual([403, "Interdit par https://rundata.re/robots.txt\n"]);
      }
      expect(log).toHaveBeenLastCalledWith(`robot refusé : ${nom} (/bus/trajet/alterneo/84/0_5105)`);
      for (const p of ["/bus", "/bus/arret", "/sentiers", "/"]) expect(refusRobot(req(`https://rundata.re${p}`, ua)), `${nom} ${p}`).toBeUndefined();
    }
    // The other named robots keep the stops, as robots.txt gives them.
    expect(refusRobot(req(STOP, UA.GPTBot))).toBeUndefined();
    expect(refusRobot(req(STOP, GOOGLEBOT))).toBeUndefined();
    log.mockRestore();
  });
});

describe("robots of no use to the site", () => {
  const DOTBOT = "Mozilla/5.0 (compatible; DotBot/1.2; +https://opensiteexplorer.org/dotbot; help@moz.com)";
  const ELEVENLABS = "Mozilla/5.0 (compatible; ElevenlabsCrawler/1.0; +https://elevenlabs.io/docs/bots)";
  const SEMRUSH = "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)";
  const RIVER = "RiverBot/1.0 (+https://river.ai/bot)";

  it("are refused every page before anything is read, robots.txt excepted", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const fetch = vi.fn(async () => new Response(""));
    vi.stubGlobal("fetch", fetch);
    const env = new Proxy({}, { get: (_, k) => { throw new Error(`binding ${String(k)} read`); } });
    for (const ua of [DOTBOT, ELEVENLABS, SEMRUSH, RIVER, DOTBOT.toLowerCase()]) {
      for (const p of ["/", "/sentiers", "/bus/arret/saint-benoit/gare-de-saint-benoit", "/mcp"]) {
        const r = await worker.fetch(req(`https://rundata.re${p}`, ua), env as never, ctx);
        expect([r.status, await r.text()], `${ua} ${p}`).toEqual([403, "Interdit par https://rundata.re/robots.txt\n"]);
      }
      expect(refusRobot(req("https://rundata.re/robots.txt", ua))).toBeUndefined();
    }
    expect(log).toHaveBeenLastCalledWith("robot refusé partout : DotBot (/mcp)");
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    log.mockRestore();
  });

  it("are forbidden everything by robots.txt, in a group of their own, and the other robots keep theirs", async () => {
    expect(ROBOTS_REFUSES).toEqual(["DotBot", "ElevenlabsCrawler", "SemrushBot", "RiverBot"]);
    const robots = await (await handle(new Request("https://rundata.re/robots.txt"), new Cache(new MemoryStore()))).text();
    expect(robots.split("\n\n")).toContain("User-agent: DotBot\nUser-agent: ElevenlabsCrawler\nUser-agent: SemrushBot\nUser-agent: RiverBot\nDisallow: /");
    for (const ua of [GOOGLEBOT, BROWSER, UA.GPTBot]) expect(refusRobot(req("https://rundata.re/sentiers", ua))).toBeUndefined();
  });
});
