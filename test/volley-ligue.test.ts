import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as ffck from "../src/providers/ffck.js";
import { parseResultatsLigue, type PostLigue } from "../src/providers/sport.js";
import { jourLigue, semaine, sportTool } from "../src/tools/sport.js";
import { buildSport } from "../src/web/data.js";
import { RENDU_REVISION } from "../src/web/revisions.js";
import { sportPage } from "../src/web/sport.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

// The league's posts of 23/12/2026 (WordPress API), the one of another kind cut short.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/sport/${f}`, import.meta.url));
const POSTS = JSON.parse(fixture("lrvb_resultats.json").toString("utf8")) as PostLigue[];
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const ARTICLE = "https://lrvb.re/resultats-seniors-semaine-du-07-au-13-decembre-2026/";

describe("volley: the league's articles of results", () => {
  it("reads every match played, pool by pool, with its week and its article; never one waiting for its score", () => {
    const m = parseResultatsLigue(POSTS);
    const week = m.filter((x) => x.article === ARTICLE);
    // 17 matches that week, 2 « en attente du score ».
    expect(week).toHaveLength(15);
    expect(week[0]).toEqual({
      date: "2026-12-13",
      domicile: "VBC ST LEU",
      exterieur: "VBC SD",
      score: "3-2",
      detail: "25:16, 22:25, 20:25, 25:17, 15:12",
      poule: "R1F",
      semaine: { du: "2026-12-07", au: "2026-12-13" },
      article: ARTICLE,
    });
    expect(week.some((x) => x.domicile === "PAC" || x.exterieur === "PAC")).toBe(false);
    expect(new Set(week.map((x) => x.poule))).toEqual(new Set(["R1F", "R1M", "R2F", "2MA", "2MB"]));
    // A week over two months: each its own month.
    expect(m.find((x) => x.article?.includes("2026-2/"))?.semaine).toEqual({ du: "2026-11-30", au: "2026-12-06" });
    // The article of another kind (« Résultats de ce mois de mai… ») gives nothing.
    expect(m.some((x) => x.article?.includes("mois-de-mai"))).toBe(false);
  });

  it("dates a week over the new year from the year before", () => {
    const post = (titre: string): PostLigue => ({
      date: "2027-01-04T06:00:00",
      link: "https://lrvb.re/resultats-seniors-semaine-du-28-decembre-au-3-janvier-2027/",
      title: { rendered: titre },
      content: { rendered: "<h3>R1M</h3><ul><li>-R1M <u>TGV</u> // SDOVB : 3/0 score final : (25:15, 25:14, 25:20)</li></ul>" },
    });
    expect(parseResultatsLigue([post("Résultats seniors : semaine du 28 décembre au 3 janvier 2027")])[0].semaine).toEqual({ du: "2026-12-28", au: "2027-01-03" });
    // Both years written.
    expect(parseResultatsLigue([post("Résultats seniors : semaine du 28 décembre 2026 au 3 janvier 2027")])[0].semaine).toEqual({ du: "2026-12-28", au: "2027-01-03" });
  });

  it("says the week, or the day the league's calendar gave that match", () => {
    expect(semaine({ du: "2026-12-07", au: "2026-12-13" })).toBe("semaine du lundi 07/12 au dimanche 13/12");
    const m = { domicile: "VBC ST LEU", exterieur: "VBC SD", poule: "R1F", semaine: { du: "2026-12-07", au: "2026-12-13" } };
    const ligue = [
      { poule: "R1F", date: "2026-11-28T20:00", domicile: "VBC ST LEU", exterieur: "VBC SD" },
      { poule: "R1F", date: "2026-12-12T18:00", domicile: "VBC St Leu", exterieur: "VBC SD", gymnase: "Plateau Caillou" },
    ];
    expect(jourLigue(m, ligue)).toBe("2026-12-12T18:00");
    // Another week, another pool, the teams the other way: not that match.
    expect(jourLigue(m, ligue.slice(0, 1))).toBeUndefined();
    expect(jourLigue({ ...m, poule: "R1M" }, ligue)).toBeUndefined();
    expect(jourLigue({ ...m, domicile: "VBC SD", exterieur: "VBC ST LEU" }, ligue)).toBeUndefined();
  });
});

describe("volley in the sport tool: the league's results while the FFVB refuses us", () => {
  let posts: PostLigue[] = POSTS;
  let ffvb: ((url: string) => Response) | undefined;
  beforeEach(() => {
    posts = POSTS;
    ffvb = undefined;
    dansLeWorker({ [ffck.KEY]: () => ({ listes: {}, candidates: [], fiches: {}, essai: Date.now(), lu: Date.now() - 3_600_000 }) });
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("lrvb.re/wp-json")) return new Response(JSON.stringify(posts));
      if (url.includes("ffvbbeach")) return ffvb ? ffvb(url) : new Response("<html>403 Forbidden</html>", { status: 403 });
      return new Response("", { status: 503 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    horsWorker();
  });

  it("gives the week's results with the league's article, its week, and the league credited; the FFVB said unanswering", async () => {
    const now = new Date("2026-12-14T04:00:00Z");
    const cache = new Cache(new MemoryStore(), () => now.getTime());
    const b = body(await sportTool(cache, "volley", undefined, "resultats", now, false, 20, 1000));
    const leu = b.resultats.find((r: { epreuve: string }) => r.epreuve === "VBC ST LEU – VBC SD");
    expect(leu).toMatchObject({ competition: "R1 féminine", quand: "semaine du lundi 07/12 au dimanche 13/12", score: "3-2", detail: "25-16, 22-25, 20-25, 25-17, 15-12", lien: ARTICLE });
    // Every week of the last 30 days (four articles), the newest first.
    expect(b.resultats.length).toBe(parseResultatsLigue(POSTS).filter((m) => m.date >= "2026-11-14").length);
    expect(b.resultats.length).toBe(15 + 21 + 20 + 6);
    expect(b.resultats[0].lien).toBe(ARTICLE);
    expect(JSON.stringify(b.sources)).toContain("résultats seniors de la Ligue réunionnaise");
    expect(b.mise_a_jour.find((x: { source: string }) => /résultats seniors/.test(x.source))?.dernier_resultat).toBe("semaine du lundi 07/12 au dimanche 13/12");
    // No standings from the articles; the FFVB, which refuses us, still said unanswering.
    expect((b.classements ?? []).every((c: { lien: string }) => !c.lien.includes("lrvb.re"))).toBe(true);
    expect(b.indisponible).toContain("Volley-ball : championnats régionaux de la Ligue de La Réunion (FFVB)");
  });

  it("shows on /sport each result of the league with its article and its week", async () => {
    const now = new Date("2026-12-14T04:00:00Z");
    const cache = new Cache(new MemoryStore(), () => now.getTime());
    const page = sportPage("https://rundata.re", { value: await buildSport(cache, now), fetchedAt: now, stale: false }, now);
    expect(page).toContain(`<a href="${ARTICLE}" rel="noopener">VBC ST LEU – VBC SD</a> <small>R1 féminine · semaine du\u00a007/12 au\u00a013/12\u00a0· 25-16, 22-25, 20-25, 25-17, 15-12</small>`);
    expect(page).toContain("articles de la semaine");
  });

  it("does not cite the league's articles on /sport, nor in the tool, without one of their results shown", async () => {
    // Every article older than the 30 days of results.
    const now = new Date("2027-02-01T04:00:00Z");
    const cache = new Cache(new MemoryStore(), () => now.getTime());
    const page = sportPage("https://rundata.re", { value: await buildSport(cache, now), fetchedAt: now, stale: false }, now);
    expect(page).not.toContain("lrvb.re/resultats");
    expect(page).not.toContain("articles de la semaine");
    const b = body(await sportTool(cache, "volley", undefined, "resultats", now, false, 20, 1000));
    expect(JSON.stringify(b.sources)).not.toContain("résultats seniors");
    expect(JSON.stringify(b.mise_a_jour)).not.toContain("résultats seniors");
    // The copy of /sport built before still cites them: built again.
    expect(RENDU_REVISION.sport).toBeGreaterThanOrEqual(38);
  });

  it("gives a result the FFVB's pages give too only once, the FFVB's", async () => {
    // Friday 23/10/2026, R1 masculine: VBC ST LEU – VBSP 0-3, in the FFVB's page and in an article of the league.
    const now = new Date("2026-10-26T04:00:00Z");
    ffvb = (url) => new Response(fixture(`ffvb_${url.split("poule=")[1].toLowerCase()}.html`));
    posts = [{
      date: "2026-10-26T06:00:00",
      link: "https://lrvb.re/resultats-seniors-semaine-du-19-au-25-octobre-2026/",
      title: { rendered: "Résultats seniors : semaine du 19 au 25 octobre 2026" },
      content: { rendered: "<h3>R1M</h3><ul><li>-R1M VBC ST LEU // <u>VBSP</u> : 0/3 score final : (21:25, 20:25, 22:25)</li></ul>" },
    }];
    const cache = new Cache(new MemoryStore(), () => now.getTime());
    const b = body(await sportTool(cache, "volley", undefined, "resultats", now, false, 20, 1000));
    const same = b.resultats.filter((r: { epreuve: string }) => r.epreuve === "VBC ST LEU – VBSP");
    expect(same).toHaveLength(1);
    expect(same[0].lien).toContain("ffvbbeach");
    // Its only result given by the FFVB: the league's articles not cited.
    expect(JSON.stringify(b.sources)).not.toContain("résultats seniors");
  });
});
