/**
 * /antennes, « Zones sans couverture déclarée »: where an operator declares no mobile coverage, by the Arcep's theoretical
 * coverage maps (« Mon Réseau Mobile », Licence Ouverte 2.0), built once a quarter by scripts/build-couverture.py into
 * src/vie/couverture.json. Declared by the operators, checked by sampling by the Arcep: never a measure, and the page says
 * so in those words. The layer shown first (no operator at all, 4G) is in the page; the nine others are one file at its
 * hashed address, read when a button asks for another one. No request to the Arcep at serve time.
 */
import data from "../vie/couverture.json" with { type: "json" };
import { nombre } from "../tools/format.js";
import { islandMap, W, zoomIsland } from "./map.js";
import { brut, html, type Html } from "./html.js";
import { hash } from "./pwa.js";
import { SOURCE_COUVERTURE } from "../vie/couverture.js";

/** The Arcep's operators, as the site names them (scripts/build-antennes.py: Telco OI sells as Free, SRR as SFR Réunion). */
const OPS = [["OF", "Orange"], ["SRR", "SFR Réunion"], ["TELC", "Free"], ["ZEOP", "Zeop"]] as const;
const TECHNOS = [["4g", "Internet 4G"], ["voix", "Appels (2G, 3G)"]] as const;
const PREMIERE = "aucun-4g";

const [an, t] = data.trimestre.split("_T");
const date = `${data.date.slice(8, 10)}/${data.date.slice(5, 7)}/${data.date.slice(0, 4)}`;

// The source, in vie/couverture.ts with the reading at a point (fiche_terrain).
export { SOURCE_COUVERTURE };

// The words, the validated ones (25/11/2026): « déclarée par les opérateurs, vérifiée par sondage par
// l'Arcep », never « mesurée ».
export const MOTS = {
  titre: "Zones sans couverture déclarée",
  intro: `Les zones où aucun opérateur, ou l'opérateur choisi, ne déclare de couverture mobile, d'après les cartes de l'Arcep du ${t}e\u00a0trimestre ${an} (situation au ${date}). C'est la couverture déclarée par les opérateurs, vérifiée par sondage par l'Arcep\u00a0: une carte théorique, pas une mesure. À l'intérieur d'un bâtiment, le signal peut manquer même en zone couverte.`,
  operateur: "Opérateur :",
  aucun: "Aucun opérateur",
  techno: "Réseau :",
  legende: "Hachures\u00a0: pas de couverture déclarée par l'opérateur choisi (Arcep)",
  part: (p: number) => `${nombre(p)}\u00a0% de l'île`,
  tableau: "Part de l'île sans couverture déclarée",
  cote: "Calculé hors d'une bande de 100\u00a0m le long du littoral, où les contours de l'Arcep et ceux des communes diffèrent.",
  echec: "La carte n'a pas pu être chargée\u00a0: réessayez.",
};

const couches = () => Object.fromEntries(Object.entries(data.couches).filter(([k]) => k !== PREMIERE));
let file: string | undefined;
const fichier = () => (file ??= JSON.stringify(couches()));
let path: string | undefined;

export const COUVERTURE_FILE = /^\/antennes\/couverture-\w+\.json$/;
/** The layers other than the first, at an address that changes with them (immutable for a year). */
export const couverturePath = () => (path ??= `/antennes/couverture-${hash(fichier())}.json`);

export function couvertureFile(p: string): Response | null {
  if (!COUVERTURE_FILE.test(p)) return null;
  return new Response(fichier(), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": p === couverturePath() ? "public, max-age=31536000, immutable" : "public, max-age=300", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" },
  });
}

const choix = (name: string, label: string, list: readonly (readonly [string, string])[], on: string) =>
  html`<div class="tabs aqtabs" role="radiogroup" aria-label="${label.replace(/ :$/, "")}"><span class="tl" aria-hidden="true">${label}</span>${
    list.map(([v, tab]) => html`<input type="radio" name="${name}" id="${name}-${v}" value="${v}"${v === on ? brut(" checked") : ""}><label for="${name}-${v}">${tab}</label>`)}</div>`;

const parts = data.parts as Record<string, Record<string, number>>;

function tableau(): Html {
  const rows = [["aucun", MOTS.aucun] as const, ...OPS].map(([k, nom]) =>
    html`<tr><th scope="row">${nom}</th>${TECHNOS.map(([tk, tn]) => html`<td data-label="${tn}">${nombre(parts[k][tk])}\u00a0%</td>`)}</tr>`);
  return html`<div class="card table-wrap"><table class="drought niveaux"><caption>${MOTS.tableau}</caption><thead><tr><th scope="col">Opérateur</th>${TECHNOS.map(([, tn]) => html`<th scope="col">${tn}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div><p class="note">${MOTS.cote}</p>`;
}

/**
 * The zones hatched in the map's two tones, the same in both themes as the aerial photo under them does not change
 * (the site's map charter, 27/11/2026: a zone where nothing is declared): night and white strokes of 2.5 px, 5 px
 * apart, at 45°, no veil under them. A grey or a navy at 60 % read as clouds or shadows on the photo at 390 px, and a
 * new colour is not in the kit. The pattern is 10 units wide, scaled so that a unit is a CSS pixel: by the page's
 * script from the map's width and viewBox (a zoom changes it), from a map 330 px wide until then.
 */
const ECHELLE0 = W / 330;
const HACHURES = `<defs><pattern id="couv-h" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45) scale(${ECHELLE0.toFixed(3)})"><rect width="2.5" height="10" fill="rgba(11,31,54,.85)"/><rect x="5" width="2.5" height="10" fill="rgba(241,245,249,.85)"/></pattern></defs>`;

export function couvertureSection(): string {
  const overlay = HACHURES + `<path class="trou" fill="url(#couv-h)" fill-rule="evenodd" d="${data.couches[PREMIERE]}"/>`;
  const filtres = html`<div class="couvf" hidden>${choix("co", MOTS.operateur, [["aucun", MOTS.aucun], ...OPS], "aucun")}${choix("ct", MOTS.techno, TECHNOS, "4g")}</div>`;
  // zoomIsland(islandMap()): the map the site draws, its label escaped there.
  return html`<section aria-labelledby="h-couv"><h2 id="h-couv">${MOTS.titre}</h2>
  <p>${MOTS.intro}</p>
  <figure class="card mapcard couvmap">${filtres}${brut(zoomIsland(islandMap({ overlay, label: `Carte de La Réunion (974) : ${MOTS.titre.toLowerCase()} (Arcep)` }), "c", { id: "cmap" }))}<figcaption class="note"><span class="sw"><i></i>${MOTS.legende}</span> <span class="cpart">${MOTS.aucun}, ${TECHNOS[0][1]} : ${MOTS.part(parts.aucun["4g"])}</span></figcaption></figure>
  ${tableau()}</section>`.texte;
}

/** The buttons: the layer asked for, from the page (the first) or the file, read once. */
// JSON put inside a <script>: never a « </script> », a « <!-- » nor a line separator that ends it or the statement.
const SANS: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "&": "\\u0026", "\u2028": "\\u2028", "\u2029": "\\u2029" };
const js = (v: unknown) => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => SANS[c]);

export function couvertureScript(): string {
  const P = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v]));
  const N = Object.fromEntries([["aucun", MOTS.aucun], ...OPS]);
  const TN = Object.fromEntries(TECHNOS);
  return `(()=>{const f=document.querySelector(".couvf");if(!f)return;const fig=f.closest("figure"),path=fig.querySelector("path.trou"),part=fig.querySelector(".cpart"),
P=${js(P)},N=${js(N)},TN=${js(TN)},L={${js(PREMIERE)}:path.getAttribute("d")};let data=null,wait=null;
const nb=(x)=>String(x).replace(".",",");
const draw=()=>{const o=f.querySelector("input[name=co]:checked").value,t=f.querySelector("input[name=ct]:checked").value,k=o+"-"+t,show=(d)=>{path.setAttribute("d",d);part.textContent=N[o]+", "+TN[t]+" : "+nb(P[o][t])+"\\u00a0% de l'île"};
if(L[k]!=null)return show(L[k]);if(data)return show(data[k]);
wait??=fetch(${js(couverturePath())}).then((r)=>{if(!r.ok)throw 0;return r.json()});wait.then((d)=>{data=d;Object.assign(L,d);draw()}).catch(()=>{wait=null;part.textContent=${js(MOTS.echec)}})};
f.addEventListener("change",draw);f.hidden=false;
const svg=fig.querySelector("svg"),pat=fig.querySelector("pattern");if(svg&&pat){const fit=()=>{const vb=svg.viewBox.baseVal,cw=svg.clientWidth;if(vb&&vb.width&&cw)pat.setAttribute("patternTransform","rotate(45) scale("+(vb.width/cw).toFixed(3)+")")};
fit();if(window.ResizeObserver)new ResizeObserver(fit).observe(svg);new MutationObserver(fit).observe(svg,{attributes:true,attributeFilter:["viewBox"]})}})();`;
}
