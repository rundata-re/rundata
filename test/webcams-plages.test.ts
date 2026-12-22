import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache } from "../src/cache.js";
import { temperatureMer, WEBCAMS_PLAGES } from "../src/tools/mer.js";
import { seaPage } from "../src/web/mer-page.js";

const CSV = readFileSync(new URL("./fixtures/coraux_dhw_5km_7j.csv", import.meta.url), "utf8");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const LISTE = "https://www.reunion.fr/organisez/webcams/";
const PV = "https://pv.viewsurf.com/";
const PLAGES = [
  ["Boucan Canot", "Saint-Paul", `${LISTE}webcam-plage-de-boucan-canot/`, `${PV}1592/La-Reunion-Boucan-Canot-Saint-Paul`],
  ["La Saline-les-Bains", "Saint-Paul", `${LISTE}webcam-plage-de-la-saline-les-bains/`, `${PV}1590/La-Reunion-poste-MNS-de-la-Saline`],
  ["Trou d'Eau", "Saint-Paul", `${LISTE}webcam-plage-de-trou-d-eau/`, `${PV}1582/La-Reunion-Trou-d-eau`],
  ["Les Colimaçons", "Saint-Leu", `${LISTE}webcam-colimacons-a-saint-leu/`, `${PV}1584/La-Reunion-Colimacons-800`],
];
/** A beach's button: its IRT page without script, its player for the script, its short name, its commune in small. */
const plageBouton = (plage: string, commune: string, lien: string, lecteur: string, courant: boolean) =>
  `<a href="${lien}" target="_blank" rel="noopener" data-plage="${plage}" data-lecteur="${lecteur}"${courant ? ' aria-current="true"' : ""}>${plage} <small>${commune}</small></a>`;
const dehors = (lien: string, texte: string) => `<a href="${lien}" target="_blank" rel="noopener">${texte}<span aria-hidden="true"> ↗</span></a>`;
const esc = (s: string) => s.replace(/'/g, "&#39;");

afterEach(() => vi.unstubAllGlobals());

describe("webcams des plages", () => {
  it("puts the IRT's beach webcams at the top of /mer: a button per beach, Viewsurf's player loaded on a click only", () => {
    const html = seaPage("https://rundata.re", null, new Date("2026-12-22T06:00:00Z"));
    const top = html.indexOf('<h2 id="h-webcams">Les webcams des plages, presque en direct</h2>');
    expect(top).toBeGreaterThan(html.indexOf("<h1>"));
    // Under the title, before the measures and the other blocks.
    expect(top).toBeLessThan(html.indexOf('id="h-plages"'));
    expect(top).toBeLessThan(html.indexOf("Les mesures satellite se chargent"));
    let at = top;
    expect(html).toContain("<p>Mises à jour toutes les 15 minutes par l&#39;IRT (Île de La Réunion Tourisme), sur son site et ici.</p>");
    PLAGES.forEach(([plage, commune, lien, lecteur], i) => {
      const k = html.indexOf(plageBouton(esc(plage), commune, lien, lecteur, i === 0));
      expect(k, plage).toBeGreaterThan(at);
      at = k;
    });
    // The box with its button and the cookies said, then the credit and the chosen camera's IRT page.
    expect(html).toContain('<div id="vs-box" class="vs-box"><div class="vs-cover"><button type="button" id="vs-go" class="btn sun">Voir la webcam en direct (Viewsurf)</button><p>Viewsurf y dépose des cookies, rundata.re aucun.</p></div></div>');
    expect(html).toContain(`<p class="note">Webcam IRT (Île de La Réunion Tourisme), technologie Viewsurf\u00a0: <a id="vs-open" href="${PLAGES[0][2]}" target="_blank" rel="noopener"><span id="vs-nom">Boucan Canot</span> sur le site de l'IRT<span aria-hidden="true">\u00a0↗</span></a></p>`);
    expect(html.indexOf('id="vs-box"')).toBeGreaterThan(at);
    expect(html).toContain(dehors(LISTE, esc("Toutes les webcams de l'IRT, dont le volcan et Sainte-Rose")));
    // Once only: the old line lower on the page is gone.
    expect(html.split(`href="${LISTE}"`).length).toBe(2);
    expect(html).not.toMatch(/hermitage|roches-noires|pv\.viewsurf\.com\/882\b/);
    expect(html).not.toMatch(/reunion\.fr[^"]*\?ref=/);
    // Nothing of Viewsurf's loads with the page: no frame, picture or video in the HTML, never broadcast.viewsurf.com.
    const bloc = html.slice(top, html.indexOf("</section>", top));
    expect(bloc).not.toMatch(/<(iframe|img|video)\b/i);
    expect(html).not.toMatch(/<(iframe|img|video)[^>]*(reunion\.fr|viewsurf)/i);
    expect(html).not.toContain("broadcast.viewsurf.com");
    // The script makes the frame on the button's click only, sandboxed, and moves the IRT link with the beach chosen.
    const js = html.slice(html.indexOf('document.getElementById("vs-box")') - 40);
    expect(js).toMatch(/go\.addEventListener\("click",\(\)=>\{const f=document\.createElement\("iframe"\)/);
    expect(js).toContain('f.setAttribute("sandbox","allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox")');
    expect(js).toContain("open.href=a.href;nom.textContent=a.dataset.plage");
    expect(js).not.toMatch(/loading|DOMContentLoaded|IntersectionObserver/);
  });

  it("links /mer to the webcams of La Réunion 974 en images, their home page only: never their volcano page", () => {
    const html = seaPage("https://rundata.re", null, new Date("2026-12-06T06:00:00Z"));
    expect(html).toContain(`${dehors("https://lareunion.site/", esc("D'autres webcams de l'île"))}, sur le site de La Réunion 974 en images.`);
    expect(html).not.toMatch(/volkan\.site|lareunion\.site\/volcan/);
    expect(html).not.toMatch(/<(iframe|img|video)[^>]*lareunion\.site/i);
  });

  it("gives temperature_mer the same links and players as /mer, read from nothing", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(String(url));
      if (String(url).includes("dhw_5km")) return new Response(CSV);
      throw new Error("offline");
    });
    const now = new Date("2026-12-22T06:00:00Z");
    const r = body(await temperatureMer(new Cache(undefined, () => now.getTime()), undefined, now));
    expect(r.webcams_plages).toEqual(WEBCAMS_PLAGES);
    expect(r.webcams_plages.webcams).toEqual(PLAGES.map(([plage, commune, lien, lecteur]) => ({ plage, commune, lien, lecteur })));
    expect(r.webcams_plages.credit).toBe("Webcam IRT (Île de La Réunion Tourisme), technologie Viewsurf");
    expect(r.webcams_plages.toutes.lien).toBe(LISTE);
    expect(r.webcams_plages.mise_a_jour).toBe("toutes les 15 minutes");
    expect(asked.some((u) => u.includes("reunion.fr") || u.includes("viewsurf"))).toBe(false);
  });
});
