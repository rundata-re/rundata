import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache } from "../src/cache.js";
import { temperatureMer, WEBCAMS_PLAGES } from "../src/tools/mer.js";
import { seaPage } from "../src/web/mer-page.js";
import { legalPage } from "../src/web/legal-page.js";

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
/** A beach's toggle button: its IRT page and its player for the script, its short name, its commune in small. */
const plageBouton = (plage: string, commune: string, lien: string, lecteur: string, courant: boolean) =>
  `<button type="button" aria-pressed="${courant}" data-plage="${plage}" data-lien="${lien}" data-lecteur="${lecteur}">${plage} <small>${commune}</small></button>`;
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
    PLAGES.forEach(([plage, commune, lien, lecteur], i) => {
      const k = html.indexOf(plageBouton(esc(plage), commune, lien, lecteur, i === 0));
      expect(k, plage).toBeGreaterThan(at);
      at = k;
    });
    // One line before the click: the button and the cookies said; the player's box opens on the click only.
    const row = '<p id="vs-row" class="vs-row"><button type="button" id="vs-go" class="btn sun">Voir la webcam (Viewsurf)</button> <small>Viewsurf y dépose des cookies, rundata.re aucun. <a href="/confidentialite#webcams">En savoir plus</a></small></p>';
    expect(html.indexOf(row)).toBeGreaterThan(at);
    expect(html).toContain('<div id="vs-box" class="vs-box" hidden></div>');
    // The IRT's sentence and credit, with the chosen camera's page; then the other webcams on one line.
    expect(html).toContain(`<p class="note">Mises à jour toutes les 15 minutes par l&#39;IRT (Île de La Réunion Tourisme), sur son site et ici. Webcam IRT, technologie Viewsurf\u00a0: <a id="vs-open" href="${PLAGES[0][2]}" target="_blank" rel="noopener"><span id="vs-nom">Boucan Canot</span> sur le site de l'IRT<span aria-hidden="true">\u00a0↗</span></a></p>`);
    expect(html).toContain(`<p class="note">Autres webcams\u00a0: ${dehors(LISTE, "IRT")} · ${dehors("https://lareunion.site/", "La Réunion 974 en images")}</p>`);
    // Once only: the old line lower on the page is gone.
    expect(html.split(`href="${LISTE}"`).length).toBe(2);
    expect(html).not.toMatch(/hermitage|roches-noires|pv\.viewsurf\.com\/882\b/);
    expect(html).not.toMatch(/reunion\.fr[^"]*\?ref=/);
    // Nothing of Viewsurf's loads with the page: no frame, picture or video in the block, never broadcast.viewsurf.com.
    const bloc = html.slice(top, html.indexOf("</section>", top));
    expect(bloc).not.toMatch(/<(iframe|img|video)\b/i);
    expect(html).not.toMatch(/<(iframe|img|video)[^>]*(reunion\.fr|viewsurf)/i);
    expect(html).not.toContain("broadcast.viewsurf.com");
    // The script makes the frame on the button's click only, sandboxed, opens its box, and moves the IRT link.
    const debut = html.indexOf('document.getElementById("vs-box")') - 40;
    const js = html.slice(debut, html.indexOf("</script>", debut));
    expect(js).toMatch(/go\.addEventListener\("click",\(\)=>\{const f=document\.createElement\("iframe"\)/);
    expect(js).toContain('f.setAttribute("sandbox","allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");box.replaceChildren(f);box.hidden=false;row.hidden=true');
    expect(js).toContain("open.href=b.dataset.lien;nom.textContent=b.dataset.plage");
    expect(js).toContain('f.title="Webcam IRT : "+cur.dataset.plage');
    expect(js).not.toMatch(/en direct/);
    expect(js).not.toMatch(/loading|DOMContentLoaded|IntersectionObserver/);
  });

  it("says on /confidentialite what Viewsurf, Quanteec, Google and Waze receive when their frame is asked for", () => {
    const html = legalPage("https://rundata.re", "confidentialite");
    expect(html).toContain("Si vous appuyez sur «\u00a0Voir la webcam (Viewsurf)\u00a0» sur la page de la mer, votre navigateur charge le lecteur de Viewsurf (");
    expect(html).toContain("et le service qu&#39;il utilise pour diffuser la vidéo (Quanteec). Ils reçoivent alors votre adresse IP, et Viewsurf dépose ses cookies\u00a0; rundata.re n&#39;en pose aucun. Quanteec fait passer la vidéo d&#39;un spectateur à l&#39;autre (pair à pair)\u00a0: d&#39;autres personnes qui regardent la même webcam peuvent voir votre adresse IP. Rien n&#39;est chargé tant que vous n&#39;appuyez pas sur ce bouton.</p>".replace(/&#39;/g, "'"));
    expect(html).toContain("Si vous appuyez sur «\u00a0Afficher la carte Waze en direct\u00a0» sur la page de la circulation, votre navigateur charge la carte de Waze (");
    expect(html).toContain("Google et Waze reçoivent alors votre adresse IP et déposent leurs cookies\u00a0; rundata.re n'en pose aucun.");
  });

  it("links /mer to the webcams of La Réunion 974 en images, their home page only: never their volcano page", () => {
    const html = seaPage("https://rundata.re", null, new Date("2026-12-06T06:00:00Z"));
    expect(html).toContain(dehors("https://lareunion.site/", "La Réunion 974 en images"));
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
    expect(r.webcams_plages.credit).toBe("Webcam IRT, technologie Viewsurf");
    expect(r.webcams_plages.toutes.lien).toBe(LISTE);
    expect(r.webcams_plages.mise_a_jour).toBe("toutes les 15 minutes");
    expect(asked.some((u) => u.includes("reunion.fr") || u.includes("viewsurf"))).toBe(false);
  });
});
