import { describe, expect, it } from "vitest";
import { counted, isOnCopy, onCopy, PAGE_BUDGET } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { ROBOT_COPY_SECONDS, snapshot } from "../src/web/data.js";
import { robotIndex } from "../src/web/site.js";

const NOW = new Date("2026-12-11T09:00:00Z"); // 13:00 in La Réunion
const MIN = 60_000;
const asking = (ua: string) => new Request("https://rundata.re/meteo/saint-joseph", { headers: { "user-agent": ua } });

// The User-Agents as these robots and fetchers send them.
const INDEX: Record<string, string> = {
  "OAI-SearchBot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
  Googlebot: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  bingbot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36",
  KeenableBot: "Mozilla/5.0 (compatible; KeenableBot/1.0; +https://keenable.ai/bot)",
  Amazonbot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot) Chrome/119.0.6045.214 Safari/537.36",
  PerplexityBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
};
const UNCHANGED: Record<string, string> = {
  "ChatGPT-User": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
  "Claude-User": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
  "Perplexity-User": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)",
  facebookexternalhit: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "rundata-check": "rundata-check/ux",
  "Google-InspectionTool": "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
  navigateur: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
};

/** A page's own copy `ageMin` old, viewed now by `ua` as site() marks it: what is served, and how many builds. */
async function served(ua: string, ageMin: number) {
  let t = NOW.getTime() - ageMin * MIN;
  const c = new Cache(new MemoryStore(), () => t);
  let n = 0;
  const build = async () => ++n;
  await snapshot(c, "web:lieu:saint-joseph", build, () => {}, new Date(t));
  t = NOW.getTime();
  const behind: Promise<unknown>[] = [];
  const { value: got } = await counted(PAGE_BUDGET, async () => {
    if (robotIndex(asking(ua))) onCopy();
    return snapshot(c, "web:lieu:saint-joseph", build, (p) => behind.push(p), NOW);
  });
  await Promise.all(behind);
  return { value: got?.value, built: n };
}

// 11/12/2026: OAI-SearchBot took 209 000 ms of the Worker's CPU, 963 of its 1 704 views having their copy built again
// behind the answer (Worker logs).
describe("a search engine's robot and a recent copy (web/site.ts `robotIndex`, web/data.ts `snapshot`)", () => {
  it("knows the robots of search engines, and none of the fetchers that answer someone now, previews, checks or people", () => {
    for (const [nom, ua] of Object.entries(INDEX)) expect(robotIndex(asking(ua)), nom).toBe(true);
    for (const [nom, ua] of Object.entries(UNCHANGED)) expect(robotIndex(asking(ua)), nom).toBe(false);
  });

  it("gives such a robot a copy of the day younger than 2 hours as it is, nothing built for it", async () => {
    expect(ROBOT_COPY_SECONDS).toBe(7200);
    for (const ua of Object.values(INDEX)) {
      expect(await served(ua, 40)).toEqual({ value: 1, built: 1 });
      expect(await served(ua, 119)).toEqual({ value: 1, built: 1 });
      // Older: built again behind the answer, as before.
      expect(await served(ua, 121)).toEqual({ value: 1, built: 2 });
    }
  });

  it("leaves every other visitor's view as it was: a copy past its freshness built again", async () => {
    for (const [nom, ua] of Object.entries(UNCHANGED)) expect((await served(ua, 40)).built, nom).toBe(2);
  });

  it("is marked for that invocation only, and outside one, never", async () => {
    onCopy();
    expect(isOnCopy()).toBe(false);
    const { value } = await counted(PAGE_BUDGET, async () => (onCopy(), isOnCopy()));
    expect(value).toBe(true);
    expect((await counted(PAGE_BUDGET, async () => isOnCopy())).value).toBe(false);
  });
});
