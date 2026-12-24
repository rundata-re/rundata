import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache } from "../src/cache.js";
import { temperatureMer, WEBCAMS_PLAGES } from "../src/tools/mer.js";
import { seaPage } from "../src/web/mer-page.js";

const CSV = readFileSync(new URL("./fixtures/coraux_dhw_5km_7j.csv", import.meta.url), "utf8");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const LISTE = "https://www.reunion.fr/organisez/webcams/";
const PLAGES = [
  ["Boucan Canot", "Saint-Paul", `${LISTE}webcam-plage-de-boucan-canot/`],
  ["La Saline-les-Bains", "Saint-Paul", `${LISTE}webcam-plage-de-la-saline-les-bains/`],
  ["Trou d'Eau", "Saint-Paul", `${LISTE}webcam-plage-de-trou-d-eau/`],
  ["Les Colimaçons", "Saint-Leu", `${LISTE}webcam-colimacons-a-saint-leu/`],
];
/** A beach's link: its short name with the arrow held to it, then its commune in small. */
const plageLien = (plage: string, commune: string, lien: string) =>
  `<a href="${lien}" target="_blank" rel="noopener"><span>${plage}<span aria-hidden="true">\u00a0↗</span></span> <small>${commune}</small></a>`;
const dehors = (lien: string, texte: string) => `<a href="${lien}" target="_blank" rel="noopener">${texte}<span aria-hidden="true"> ↗</span></a>`;
const esc = (s: string) => s.replace(/'/g, "&#39;");

afterEach(() => vi.unstubAllGlobals());

describe("webcams des plages", () => {
  it("puts the IRT's beach webcams at the top of /mer, a link per beach, a link only: no picture, frame or thumbnail", () => {
    const html = seaPage("https://rundata.re", null, new Date("2026-12-22T06:00:00Z"));
    const top = html.indexOf('<h2 id="h-webcams">Les webcams des plages, presque en direct</h2>');
    expect(top).toBeGreaterThan(html.indexOf("<h1>"));
    // Under the map (the user, 23/12/2026: the map first), before the folded blocks.
    expect(top).toBeLessThan(html.indexOf('id="h-plages"'));
    expect(top).toBeGreaterThan(html.indexOf("Les mesures de la mer se chargent"));
    let at = top;
    expect(html).toContain("<p>Mises à jour toutes les 15 minutes par l&#39;IRT (Île de La Réunion Tourisme), elles s&#39;ouvrent sur son site.</p>");
    for (const [plage, commune, lien] of PLAGES) {
      const i = html.indexOf(plageLien(esc(plage), commune, lien));
      expect(i, plage).toBeGreaterThan(at);
      at = i;
    }
    expect(html).toContain(dehors(LISTE, esc("Toutes les webcams de l'IRT, dont le volcan et Sainte-Rose")));
    // Once only: the old line lower on the page is gone.
    expect(html.split(`href="${LISTE}"`).length).toBe(2);
    expect(html).not.toContain("Les webcams des plages en direct");
    // Outside the scripts: the search field's list of places names every beach.
    // Cut on the page's own tags, without a pattern: each piece after « <script » starts in a script, to its « </script> ».
    const horsScripts = html.split("<script").map((p, i) => (i ? p.slice(p.indexOf("</script>") + "</script>".length) : p)).join("");
    expect(horsScripts.length).toBeLessThan(html.length);
    expect(horsScripts).not.toContain("<script");
    expect(horsScripts).not.toMatch(/hermitage|roches-noires/);
    expect(html).not.toMatch(/reunion\.fr[^"]*\?ref=/);
    expect(html).not.toMatch(/<(iframe|img|video)[^>]*(reunion\.fr|viewsurf)/i);
  });

  it("links /mer to the webcams of La Réunion 974 en images, their home page only: never their volcano page", () => {
    const html = seaPage("https://rundata.re", null, new Date("2026-12-06T06:00:00Z"));
    expect(html).toContain(`${dehors("https://lareunion.site/", esc("D'autres webcams de l'île"))}, sur le site de La Réunion 974 en images.`);
    expect(html).not.toMatch(/volkan\.site|lareunion\.site\/volcan/);
    expect(html).not.toMatch(/<(iframe|img|video)[^>]*lareunion\.site/i);
  });

  it("gives temperature_mer the same links as /mer, read from nothing", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(String(url));
      if (String(url).includes("dhw_5km")) return new Response(CSV);
      throw new Error("offline");
    });
    const now = new Date("2026-12-22T06:00:00Z");
    const r = body(await temperatureMer(new Cache(undefined, () => now.getTime()), undefined, now));
    expect(r.webcams_plages).toEqual(WEBCAMS_PLAGES);
    expect(r.webcams_plages.webcams).toEqual(PLAGES.map(([plage, commune, lien]) => ({ plage, commune, lien })));
    expect(r.webcams_plages.toutes.lien).toBe(LISTE);
    // How often they change and whose site they open on, in its text once.
    expect(r.webcams_plages.texte).toContain("toutes les 15 minutes par l'IRT (Île de La Réunion Tourisme)");
    expect(asked.some((u) => u.includes("reunion.fr") || u.includes("viewsurf"))).toBe(false);
  });
});
