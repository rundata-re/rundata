import { describe, expect, it } from "vitest";
import { handle } from "../src/app.js";
import { counted } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { changeeLe, DATES_KEY, enDirect, lireDates, type Registre } from "../src/web/dates-pages.js";
import { PAGES } from "../src/bin/check-sources.js";
import { PAR_PASSAGE, releveDu, relever, RELEVE_BUDGET, texteDate } from "../src/web/dates-releve.js";
import { webPageLd } from "../src/web/pages.js";
import { adressesSitemap, site } from "../src/web/site.js";

const O = "https://rundata.re";
const JOUR = 24 * 3600_000;
const T = Date.parse("2026-12-17T08:00:00Z");
const page = (texte: string, banniere = "") =>
  `<html><body><main id="contenu">\n${banniere}\n<div class="band motif"><h1>Sentier des Branles</h1></div><p>${texte}</p></main><footer>pied</footer></body></html>`;
const html = (s: string, status = 200) => new Response(s, { status, headers: { "content-type": "text/html; charset=utf-8" } });

describe("the text a page's date follows", () => {
  it("is the same when only the readings' dates and hours change, or the banner of the moment", () => {
    const a = texteDate(page("Ouvert, d'après la carte de l'ONF du 10/12, relue le 15/12 à 13:45. Mis à jour le 15/12/2026 à 14:15."));
    expect(a).toBe(texteDate(page("Ouvert, d&#39;après la carte de l&#39;ONF du 15/12, relue le 16/12 à 13:45. Mis à jour le 16/12/2026 à 14:16.", "<p>Vigilance orange</p>")));
    expect(a).toContain("Sentier des Branles");
    expect(a).not.toContain("pied");
  });

  it("changes with what the page says", () => {
    expect(texteDate(page("Ouvert, carte du 10/12"))).not.toBe(texteDate(page("Fermé, carte du 10/12")));
    expect(texteDate(page("longueur 2,7 km"))).not.toBe(texteDate(page("longueur 2,8 km")));
  });
});

describe("the pass of the scheduled event", () => {
  const run = async (store: MemoryStore, t: number, chemins: string[], servir: (p: string) => Promise<Response | null>) => {
    const cache = new Cache(store, () => t);
    const r = await counted(RELEVE_BUDGET, () => relever(cache, chemins, servir, new Date(t)));
    return { ...r.value!, registre: (await cache.kept<Registre>(DATES_KEY))?.value ?? {} };
  };

  it("moves a page's date only when its text changes, and looks at it once a day", async () => {
    const store = new MemoryStore();
    let texte = "Ouvert, lu le 17/12 à 12:00";
    const servir = async () => html(page(texte));
    const un = await run(store, T, ["/sentiers/a"], servir);
    expect(un.registre["/sentiers/a"].slice(1)).toEqual([T, T]);
    // Not due again the same day.
    expect((await run(store, T + JOUR / 2, ["/sentiers/a"], servir)).vues).toBe(0);
    texte = "Ouvert, lu le 18/12 à 12:15";
    const deux = await run(store, T + JOUR, ["/sentiers/a"], servir);
    expect(deux.changees).toEqual([]);
    expect(deux.registre["/sentiers/a"].slice(1)).toEqual([T, T + JOUR]);
    texte = "Fermé, lu le 19/12 à 12:15";
    const trois = await run(store, T + 2 * JOUR, ["/sentiers/a"], servir);
    expect(trois.changees).toEqual(["/sentiers/a"]);
    expect(trois.registre["/sentiers/a"].slice(1)).toEqual([T + 2 * JOUR, T + 2 * JOUR]);
  });

  it("takes the pages looked at the longest ago first, a few at a time, and drops one that left the sitemap", async () => {
    const store = new MemoryStore();
    const chemins = Array.from({ length: PAR_PASSAGE + 2 }, (_, i) => `/p${i}`);
    const vus: string[] = [];
    const servir = async (p: string) => (vus.push(p), html(page(p)));
    await run(store, T, chemins, servir);
    expect(vus).toEqual(chemins.slice(0, PAR_PASSAGE));
    const r = await run(store, T + 900_000, chemins.slice(1), servir);
    expect(vus.slice(PAR_PASSAGE)).toEqual(chemins.slice(PAR_PASSAGE));
    expect(Object.keys(r.registre)).not.toContain("/p0");
  });

  it("keeps the date of a page that fails or still loads its data, and gives none to one never read", async () => {
    const store = new MemoryStore();
    await run(store, T, ["/a"], async () => html(page("Ouvert")));
    for (const [i, servir] of [async () => html("", 503), async () => html(page("L'état des sentiers se charge.")), async () => { throw new Error("x"); }].entries()) {
      const r = await run(store, T + (i + 1) * JOUR, ["/a", "/b"], servir as () => Promise<Response>);
      expect(r.ecartees.sort()).toEqual(["/a", "/b"].map((x) => `${x} (${["HTTP 503", "en chargement", "sans réponse"][i]})`));
      expect(r.registre["/a"][1]).toBe(T);
      expect(r.registre["/b"][1]).toBe(0);
    }
  });

  // 18/12/2026: /feux not read at 02:26, its first pass, and left without a date for 23 hours.
  it("looks again an hour on at a page not read that has no date yet, a day on at one that has", async () => {
    const store = new MemoryStore();
    const vus: string[] = [];
    let ok = false;
    const servir = async (p: string) => (vus.push(p), ok || p === "/a" ? html(page("Ouvert")) : html("", 503));
    await run(store, T, ["/a", "/b"], servir);
    expect(vus).toEqual(["/a", "/b"]);
    await run(store, T + 3600_000 - 1, ["/a", "/b"], servir);
    expect(vus).toHaveLength(2);
    ok = true;
    const r = await run(store, T + 3600_000, ["/a", "/b"], servir);
    expect(vus.slice(2)).toEqual(["/b"]);
    expect(r.registre["/b"][1]).toBe(T + 3600_000);
    // Dated now: a day on, as the others.
    await run(store, T + 2 * 3600_000, ["/a", "/b"], servir);
    expect(vus).toHaveLength(3);
  });

  it("looks first at a page not read and still without a date, before the pages come to their day", async () => {
    const store = new MemoryStore();
    const vus: string[] = [];
    let ok = true;
    const servir = async (p: string) => (vus.push(p), ok ? html(page("Ouvert")) : html("", 503));
    const pages = ["/a", "/b", "/c", "/d"];
    await run(store, T, pages, servir);
    ok = false;
    await run(store, T + 3600_000, [...pages, "/x"], servir);
    ok = true;
    // A day on, the four read at T are due as well, and were looked at before /x: /x is read all the same.
    const r = await run(store, T + 23 * 3600_000, [...pages, "/x"], servir);
    expect(vus.slice(5)).toEqual(["/x", "/a", "/b", "/c"]);
    expect(r.registre["/x"][1]).toBe(T + 23 * 3600_000);
  });

  it("runs every 15 minutes", () => {
    const runs = Array.from({ length: 12 }, (_, i) => i * 5).filter((m) => releveDu(new Date(Date.UTC(2026, 11, 17, 8, m))));
    expect(runs).toEqual([10, 25, 40, 55]);
  });

  it("reads the site's own pages, as the scheduled event serves them, and dates them in the sitemap", async () => {
    const cache = new Cache(new MemoryStore(), () => T);
    const chemins = ["/a-propos", "/conditions", "/kit-cyclone"];
    const servir = (p: string) => site(new Request(`${O}${p}`, { headers: { accept: "text/html" } }), cache, () => {}, new Date(T));
    const { value } = await counted(RELEVE_BUDGET, () => relever(cache, chemins, servir, new Date(T)));
    expect(value).toEqual({ vues: 3, changees: chemins, ecartees: [] });
    const xml = await (await handle(new Request(`${O}/sitemap.xml`), cache)).text();
    for (const p of chemins) expect(xml).toContain(`<url><loc>${O}${p}</loc><lastmod>2026-12-17</lastmod></url>`);
  });
});

describe("the dates given to the search engines", () => {
  const store = async () => {
    const s = new MemoryStore();
    await s.put(DATES_KEY, { value: { "/sentiers/sentier-berenice": ["aa", Date.parse("2026-12-03T21:30:00Z"), T], "/crues": ["bb", 0, T] }, fetchedAt: T });
    return s;
  };

  it("are the register's in the sitemap, by the day in La Réunion, with none for a page not known and no changefreq", async () => {
    const xml = await (await handle(new Request(`${O}/sitemap.xml`), new Cache(await store(), () => T))).text();
    expect(xml).toContain(`<url><loc>${O}/sentiers/sentier-berenice</loc><lastmod>2026-12-04</lastmod></url>`);
    expect(xml).toContain(`<url><loc>${O}/crues</loc></url>`);
    expect(xml.match(/<lastmod>/g)).toHaveLength(1);
    expect(xml).not.toContain("changefreq");
    expect(xml.match(/<loc>/g)).toHaveLength(adressesSitemap().length);
  });

  it("are the register's in a page's structured data, its copy's hour for a page of the moment only", async () => {
    await lireDates(new Cache(await store(), () => T));
    const lue = new Date(T);
    const date = (p: string, d?: Date) => (webPageLd(O, p, "t", "d", d) as { dateModified?: string }).dateModified;
    expect(changeeLe("/sentiers/sentier-berenice")?.toISOString()).toBe("2026-12-03T21:30:00.000Z");
    expect(date("/sentiers/sentier-berenice", lue)).toBe("2026-12-03T21:30:00.000Z");
    expect(date("/sentiers/sentier-mollaret", lue)).toBeUndefined();
    expect(date("/trafic", lue)).toBe(lue.toISOString());
    expect(date("/conditions")).toBeUndefined();
  });

  it("call of the moment the measures and the news, not the trails, the water cuts, the collections nor the events", () => {
    for (const p of ["/", "/meteo", "/meteo/maido", "/communes/cilaos", "/mer", "/vigilance", "/trafic", "/actualites", "/volcan"]) expect(enDirect(p), p).toBe(true);
    // Each page the sources' check ages by its dateModified (src/bin/check-sources.ts): its data's hour, not its text's change.
    const ages = PAGES.filter((c) => c.max && !c.json).map((c) => c.path);
    expect(ages).toContain("/volcan");
    for (const p of ages) expect(enDirect(p), p).toBe(true);
    for (const p of ["/communes-x", "/sentiers/sentier-berenice", "/randonnees/mafate", "/coupures-eau/cilaos", "/collecte/saint-leu", "/evenements", "/carburants", "/a-propos"]) expect(enDirect(p), p).toBe(false);
  });
});
