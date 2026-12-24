import { describe, expect, it } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { communeFaq } from "../src/web/commune-texte.js";
import { iaAside } from "../src/web/pages.js";
import { faqPage, sansBalises, texteStable } from "../src/web/texte-stable.js";
import type { HomeData, StationNow } from "../src/web/data.js";
import network from "../src/transit/network.json" with { type: "json" };

const get = async (path: string) => (await handle(new Request(`https://rundata.re${path}`, { headers: { accept: "text/html" } }), new Cache(new MemoryStore()))).text();
const HEAD_PAGES = ["/coupures-eau", "/bus", "/sentiers", "/meteo", "/carburants", "/secheresse", "/communes/saint-paul"];
// The same block, the same on each of them, out of <main> too since 14/11/2026: the pages of a place or a commune, and four head pages.
const IA_PAGES = [...HEAD_PAGES, "/aujourdhui/saint-paul", "/coupures-eau/saint-paul", "/meteo/saint-paul", "/volcan", "/cyclones", "/evenements", "/actualites"];
const mainOf = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));
const ldOf = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [JSON.parse(m[1])].flat());

describe("the stable text of the head pages", () => {
  it("shows every question of a page's FAQPage in a heading of its fold, /meteo with its stations too", async () => {
    const cache = new Cache(new MemoryStore());
    // /meteo as it nearly always is: with stations (an empty copy shows its other page).
    const st = { nom: "Saint-Denis-Gillot", source: "meteofrance", lon: 55.52, lat: -20.89, altitude_m: 10, time: new Date(Date.now() - 6 * 60_000).toISOString(), stale: false, temperature: 25 } as StationNow;
    await cache.get("web:meteo", 3600, async (): Promise<HomeData> => ({ stations: [st], toutes: [st], sources: [], indisponibles: [], mer: [] }));
    for (const [path, c] of [["/meteo", cache], ...HEAD_PAGES.filter((p) => p !== "/meteo").map((p) => [p, undefined] as const)] as const) {
      const html = await (await handle(new Request(`https://rundata.re${path}`, { headers: { accept: "text/html" } }), c ?? new Cache(new MemoryStore()))).text();
      if (path === "/meteo") expect(html, path).toContain('<section id="stations" aria-labelledby="h-stations">');
      const faq = ldOf(html).find((x) => x["@type"] === "FAQPage");
      expect(faq, path).toBeDefined();
      const h4 = [...mainOf(html).matchAll(/<h4[^>]*>([\s\S]*?)<\/h4>/g)].map((m) => sansBalises(m[1]).replace(/&#39;/g, "'").replace(/[\s\u00a0\u202f]+/g, " ").trim());
      for (const q of faq.mainEntity as { name: string }[]) {
        const name = q.name.replace(/[\s\u00a0\u202f]+/g, " ").trim();
        expect(h4, `${path} : ${name}`).toContain(name);
      }
      // Never a question in a hidden heading.
      expect(mainOf(html), path).not.toMatch(/<h[34][^>]*hidden/);
    }
  });

  it("says how to read the page and answers its questions in <main>, with a FAQPage of the same questions", async () => {
    for (const path of HEAD_PAGES) {
      const html = await get(path);
      const main = mainOf(html);
      // One fold, closed, its title the summary's; both anchors kept on their headings inside it.
      expect(main, path).toContain('<details class="pli"><summary><h2 id="h-lire-faq">Comment lire cette page et questions fréquentes</h2></summary>');
      expect(main.match(/<details class="pli"><summary><h2 id="h-lire-faq">/g), path).toHaveLength(1);
      expect(main, path).toContain('<div class="card lire"><h3 id="h-lire">Comment lire cette page</h3>');
      expect(main, path).toContain('<div class="card faq"><h3 id="h-faq">Questions fréquentes</h3>');
      expect(main, path).not.toMatch(/<details class="pli" open/);
      const faq = ldOf(html).find((x) => x["@type"] === "FAQPage");
      expect(faq, path).toBeDefined();
      const questions = [...main.matchAll(/<div class="card faq">([\s\S]*?)<\/div>/g)].flatMap((m) => [...m[1].matchAll(/<h4[^>]*>([^<]*)<\/h4>/g)].map((x) => x[1]));
      expect(questions.length, path).toBeGreaterThanOrEqual(3);
      // The same questions, as the page writes them (its no-break spaces too).
      expect(faq.mainEntity.map((q: { name: string }) => q.name.replace(/[\s\u00a0\u202f]+/g, " ")), path).toEqual(questions.map((q) => q.replace(/&#39;/g, "'").replace(/[\s\u00a0\u202f]+/g, " ")));
    }
  });

  it("keeps a safety rule of the folded questions in sight, by the data, on /sentiers", async () => {
    const main = mainOf(await get("/sentiers")).replace(/&#39;/g, "'");
    const fold = main.indexOf('<section aria-labelledby="h-lire-faq">');
    const rule = "Un sentier fermé l'est pour un danger constaté, et y entrer est interdit.";
    expect(fold).toBeGreaterThan(-1);
    // Once in the list of closed trails, once in its answer in the fold.
    expect(main.slice(0, fold)).toContain(`<p><b>${rule}</b></p>`);
    expect(main.slice(fold)).toContain(`Non. ${rule}`);
  });

  it("moves both blocks about the assistants out of <main>, into one aside after it, and keeps one line with the page's question", async () => {
    for (const path of IA_PAGES) {
      const html = await get(path);
      const main = mainOf(html);
      expect(main, path).not.toContain('class="askbox"');
      expect(main, path).not.toMatch(/aria-labelledby="h-ia"/);
      expect(main, path).toMatch(/<p class="ia-ligne">Demandez à votre IA[^<]*<a href="#ia" aria-label="Demandez à votre IA : brancher rundata.re">→<\/a><\/p>/);
      const aside = html.slice(html.indexOf("</main>"));
      expect(aside, path).toMatch(/^<\/main>\n<aside class="wrap ia" id="ia" aria-label="Votre IA">/);
      expect(aside.slice(0, aside.indexOf("</aside>")), path).toMatch(/aria-labelledby="h-ia"/);
    }
    // The page's own question, its first sentence in French.
    expect(mainOf(await get("/coupures-eau"))).toMatch(/<p class="ia-ligne">Demandez à votre IA\s:\s«\sY a-t-il une coupure d(?:'|&#39;)eau à Saint-Denis\s\?\s»/);
  });

  it("does the same on every page under a section, whose text is its own", async () => {
    for (const path of ["/sentiers/sentier-berenice", "/collecte/saint-paul", "/randonnees/mafate", "/randonnees/gr-r2"]) {
      const html = await get(path);
      expect(mainOf(html), path).not.toMatch(/aria-labelledby="h-ia"|class="askbox"/);
      expect(html.slice(html.indexOf("</main>")), path).toMatch(/^<\/main>\n<aside class="wrap ia" id="ia" aria-label="Votre IA">/);
    }
  });

  it("leaves the other pages as they were: the question in <main>, no aside", async () => {
    for (const path of ["/vigilance", "/mer", "/air"]) {
      const html = await get(path);
      expect(html, path).not.toContain('<aside class="wrap ia"');
      expect(mainOf(html), path).not.toContain('class="ia-ligne"');
    }
    expect(mainOf(await get("/air"))).toContain('class="askbox"');
  });

  it("asks a commune's questions only with their data, and never names a person", () => {
    const faq = communeFaq("Saint-Paul", "saint-paul");
    expect(faq.map((f) => f.q)).toEqual([
      "Qui distribue l'eau à Saint-Paul ?",
      "Quels bus desservent Saint-Paul ?",
      "Dans quelle zone de vigilance est Saint-Paul ?",
      "Combien d'écoles, de collèges et de lycées à Saint-Paul ?",
      "Quelle était la participation aux dernières municipales à Saint-Paul ?",
    ]);
    expect(faq[0].a).toContain('<a href="/coupures-eau/saint-paul">');
    expect(faq[1].a).toBe("Le réseau Kar&#39;Ouest et le Car Jaune.");
    expect(communeFaq("Saint-Denis", "saint-denis")[1].a).toBe("Les réseaux Citalis et le Car Jaune, et le téléphérique Papang.");
    // A distributor whose notices are not read: said so, never « nous ne lisons pas ».
    const tampon = communeFaq("Entre-Deux", "entre-deux")[0].a;
    expect(tampon).toContain("Ses avis ne sont pas encore lus par rundata.re");
  });

  it("names on /bus only networks that serve the station of Saint-Pierre, in their GTFS", async () => {
    expect(mainOf(await get("/bus"))).toContain("À la gare de Saint-Pierre, par exemple, on voit ensemble le Car Jaune, Alternéo et CarSud.");
    const stops = network.stops as unknown as [string, string, number, number, string][];
    const gare = (net: string) => stops.some(([n, nom, , , commune]) => n === net && commune === "Saint-Pierre" && /^gare( routi[eè]re)? (de )?s(ain)?t[ -]pierre$/i.test(nom.trim()));
    for (const net of ["carjaune", "alterneo", "carsud"]) expect(gare(net), net).toBe(true);
  });

  it("writes the JSON-LD's answers as text, without the links' tags", () => {
    const ld = faqPage([{ q: "Q ?", a: 'Voir <a href="/x">la page X</a> &amp; plus.' }]) as { mainEntity: { acceptedAnswer: { text: string } }[] };
    expect(ld.mainEntity[0].acceptedAnswer.text).toBe("Voir la page X & plus.");
    expect(texteStable("<p>L</p>", [{ q: "Q ?", a: "R.", id: "h-q", note: "Vérifié." }])).toContain('<h4 id="h-q">Q ?</h4><p>R.</p><p class="note">Vérifié.</p>');
  });

  it("never leaves a < in the text taken from HTML, whatever the HTML", () => {
    expect(sansBalises("<scr<script>ipt>x &amp;lt; <b>y</b> a < b")).toBe("x &amp;lt; y a  b");
    for (const a of ["&amp;lt;script>alert(1)&amp;lt;/script>", "<scr<script>ipt>alert(1)</scr</script>ipt>"]) {
      const ld = faqPage([{ q: "Q ?", a }]) as { mainEntity: { acceptedAnswer: { text: string } }[] };
      expect(ld.mainEntity[0].acceptedAnswer.text).not.toMatch(/[<>]/);
      // The line under the text asks the box's French question, taken from the same kind of HTML.
      const band = `<div class="askbox"><div data-l="fr"><p class="askq">« ${a} Il pleut ? Lis la page. »</p></div></div>`;
      const line = iaAside(band, "<p>Texte</p>")[1].split("\n").pop()!;
      expect(line).toContain("Il pleut ?");
      expect(line.replace(/<\/?(p|a)\b[^>]*>/g, "")).not.toMatch(/[<>]/);
    }
  });
});
