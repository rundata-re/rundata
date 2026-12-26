/**
 * /meteo's « Pluie tombée » (the user's « Ok go » of 01/11/2026 to the mock-up C): the rain fallen around a place, in mm,
 * since the start of its shower or over the last 1, 3, 6 or 24 hours. The radar's lame d'eau of each image of 5 minutes
 * (pluie-radar.ts, `mmChar`), added up in the browser from CUMULS_PATH; the place's rain gauge, its round hours, beside
 * it: the radar estimates, the gauge measures, and the measure is said first when there is one (`phrases`).
 * The shower around a place: going back from the last image, its rain within 2 km (any class, from 0.1 mm/h) after the
 * last hour without any. Shown by default while it rains there or ended less than 3 hours ago; otherwise the 24 hours.
 * The page holds only the section's title: the map and the places, with the script, are asked only when the visitor
 * comes near it (10.8 kB compressed in the page, 70 places and the island drawn a second time).
 */
import { SOMBRE_JS } from "./theme.js";
import { html } from "./html.js";
import { H, inScript, islandMap, KM, project, W } from "./map.js";
import { GH, GW, ILE_H, ILE_W, MARGE, MM_CHARS, MM_MIN, MM_STEP } from "./pluie-radar.js";
import { de, deNom } from "../articles.js";
import * as meteofrance from "../providers/meteofrance.js";
import { hash } from "./pwa.js";
import { CUMULS_PATH, GRILLE } from "./rejeu.js";

const HOUR_MS = 3_600_000;
/** The reach of a shower around a place, in km. */
export const RAYON_KM = 2;
/** The lengths one can choose, in hours. */
const DUREES_H = [1, 3, 6, 24] as const;
/** A shower ended less than this ago is still the default length. */
export const FINIE_MS = 3 * HOUR_MS;
/** The steps of the map's colours, in mm, and the colours, light and dark: blues to violet, for totals over hours, apart from the radar's scale of now (pluie-couleurs.ts). */
export const PALIERS = [1, 5, 20, 50];
const TEINTES = { light: ["#abd8f3", "#7cb5f8", "#738be9", "#7561c5"], dark: ["#284972", "#405a9d", "#6469c3", "#8c79e0"] };

/**
 * The shower at the end of the images: `wet[i]` whether image i has rain around the place (null for a gap), `de[i]` and
 * `a[i]` its start and end (ms). From the last wet image back to the last hour without rain: its first wet image's start
 * (`de`, null when the hour is not in the images), and the last wet image's end (`fin`). Null without rain.
 */
export const averse = (wet: (boolean | null)[], de: number[], a: number[]): { de: number | null; fin: number } | null => {
  let i = wet.length - 1;
  while (i >= 0 && wet[i] !== true) i--;
  if (i < 0) return null;
  let first = de[i], dry = 0;
  for (let j = i; j >= 0; j--) {
    if (wet[j] === true) { first = de[j]; dry = 0; }
    else if (wet[j] === false && (dry += a[j] - de[j]) >= 3_600_000) return { de: first, fin: a[i] };
  }
  return { de: null, fin: a[i] };
};

/**
 * The lame d'eau in mm of each of the `n` cells summed over the images `ims` ([start, end, mm or null]) ending after
 * `from` up to `to`; NaN where none saw it. With it, the minutes of the length that no image with its mm covers.
 */
export const somme = (ims: [number, number, Float32Array | null][], n: number, from: number, to: number): [Float32Array, number] => {
  const out = new Float32Array(n).fill(NaN);
  let covered = 0;
  for (const [d, f, mm] of ims) {
    if (f <= from || f > to || !mm) continue;
    covered += f - Math.max(d, from);
    for (let k = 0; k < n; k++) if (mm[k] === mm[k]) out[k] = (out[k] === out[k] ? out[k] : 0) + mm[k];
  }
  return [out, Math.max(0, Math.round((to - from - covered) / 60_000))];
};

/**
 * A rain gauge's rain over the round hours within `from` to `to`: `rr` its hours, oldest first, the last ending at
 * `fin` (ms). [mm, start, end], mm null when an hour is not measured; null when no whole hour is within.
 */
export const pluvio = (rr: (number | null)[], fin: number, from: number, to: number): [number | null, number, number] | null => {
  let mm: number | null = 0, d = Infinity, f = -Infinity;
  rr.forEach((v, k) => {
    const e = fin - (rr.length - 1 - k) * 3_600_000;
    if (e - 3_600_000 < from || e > to) return;
    d = Math.min(d, e - 3_600_000);
    f = Math.max(f, e);
    mm = v == null || mm == null ? null : mm + v;
  });
  return f < 0 ? null : [mm, d, f];
};

/**
 * The rain gauge's hours for the length `m` chosen: for a number of hours, its own last `m` whole hours, up to its last
 * published one (`fin`), so that « 24 h » is 24 hours of the gauge whatever the radar's images (the user, 02/12/2026:
 * the 24 hours said 22, cut at the radar's first image and at the gauge's last hour); since the start of a shower
 * (« a »), its whole hours within `from` to `to`.
 */
export const heuresPluvio = (rr: (number | null)[], fin: number, m: string, from: number, to: number): [number | null, number, number] | null =>
  m === "a" ? pluvio(rr, fin, from, to) : pluvio(rr, fin, fin - +m * 3_600_000, fin);

/**
 * The block's two lines, the measure first: [the bold one, the small one as texts and [text, link] pairs].
 * `du` the place with its article (« du Port », articles.ts), `v` the radar's mm at the place over the length chosen (NaN where it does not see), `fin` the end of its sentence
 * (« sur la dernière heure »…), `pv` the rain gauge's whole hours (pluvio), `yp` the radar over those same hours and `z`
 * the radar after the last of them (NaN without), `suite` the sentences said in any case (no rain seen, images missing).
 * Case 1, the gauge measured all the whole hours of the length: its mm in bold, the radar's estimate beside it, and when
 * one of the two is at least 5 mm and twice the other on the same hours, a sentence on why they differ. When the radar
 * saw at least 1 mm since the gauge's last hour (`to` the end of the length), the measure stays in bold and the radar's
 * sentence says how much of its estimate came after it; from 5 mm after it, that sentence is the third item, said at
 * the normal size under the measure, so that a shower going on is never hidden under a small figure in bold.
 * Case 2, no whole hour or an hour not measured: the radar in bold, with « estimés ». Written for the page's script
 * (${phrases}): no name from outside, the formats are given.
 */
export const phrases = (nom: string, du: string, v: number, fin: string, pv: [number | null, number, number] | null, yp: number, z: number, suite: string,
  mm: (v: number) => string, span: (a: number, b: number) => string, to = NaN): [string, (string | [string, string])[], string?] => {
  const radar = v === v ? mm(v) : "";
  if (pv && pv[0] != null) {
    const x = pv[0], hi = Math.max(x, yp), lo = Math.min(x, yp);
    const since = radar && z >= 1 ? ", dont " + mm(z) + " " + span(pv[2], to) + ", après la dernière heure publiée du pluviomètre" : "";
    const said = radar ? " Le radar de Météo-France estime " + radar + " au même endroit" + fin + since + " : une estimation du radar, pas la mesure du pluviomètre."
      : " Le radar de Météo-France n'a pas d'estimation au même endroit" + fin + ".";
    const fort = !!since && z >= 5;
    const petit: (string | [string, string])[] = [(fort ? "" : said) + suite];
    if (yp === yp && hi >= 5 && hi >= 2 * lo) {
      petit.push(" Sur les mêmes heures, le pluviomètre a mesuré " + mm(x) + " et le radar estime " + mm(yp) + ". Le pluviomètre mesure en un point ; le radar estime d'en haut, par carrés d'environ 550 m. Un chiffre bas ne veut pas dire qu'il n'a pas plu fort tout près : avant de traverser une ravine ou un radier, voyez la ",
        ["vigilance", "/vigilance"], " et le ", ["niveau des rivières", "/crues"], ".");
    }
    const gras = nom + " : " + mm(x) + " mesurés au pluviomètre " + span(pv[1], pv[2]) + ".";
    return fort ? [gras, petit.filter((p) => p !== ""), said.trim()] : [gras, petit];
  }
  const gauge = !pv ? "Le pluviomètre " + du + " donne la pluie heure par heure : pas encore d'heure entière sur cette durée."
    : "Le pluviomètre " + du + " n'a pas mesuré toutes les heures de cette durée.";
  return [nom + " : " + (radar ? radar + " estimés par le radar" : "pas d'estimation du radar") + fin + ".", [(radar ? " Une estimation, pas une mesure. " : " ") + gauge + suite]];
};

/** The cells of a grid `w` × `h` within `r` cells of the cell cx, cy. */
export const autour = (cx: number, cy: number, w: number, h: number, r: number): number[] => {
  const out: number[] = [], n = Math.ceil(r);
  for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) {
    const gx = cx + dx, gy = cy + dy;
    if (gx >= 0 && gy >= 0 && gx < w && gy < h && dx * dx + dy * dy <= r * r) out.push(gy * w + gx);
  }
  return out;
};

/** RAYON_KM in cells of the radar's grid. */
const RAYON = Math.round((RAYON_KM / ((KM * W) / ILE_W)) * 100) / 100;

/** A station with « de » before it: « du Port », « des Avirons », and elided before a vowel, « d'Aurère », « d'Îlet à Cordes ». */
export const deStation = (nom: string): string => (/^(Le|Les) /.test(nom) ? de(nom) : deNom(nom));

/** The map and its controls, written by the script: the Météo-France stations to choose from, those without hours of rain left out then. */
function figure(): string {
  const options = meteofrance.stations().sort((a, b) => a.nom.localeCompare(b.nom, "fr")).map((s) => {
    const [x, y] = project(s.lon, s.lat);
    return html`<option value="${s.id}" data-de="${deStation(s.nom)}" data-x="${Math.round(x)}" data-y="${Math.round(y)}">${s.nom}</option>`;
  }).map((o) => o.texte).join("");
  const radios = [`<input type="radio" name="cud" id="cud-a" value="a"><label for="cud-a">Début de l'averse</label>`,
    ...DUREES_H.map((h) => `<input type="radio" name="cud" id="cud-${h}" value="${h}"><label for="cud-${h}">${h}\u00a0h</label>`)].join("");
  const legend = PALIERS.map((p, i) => `<span class="cu-sw"><i style="--c:var(--cu${i})"></i>${i < PALIERS.length - 1 ? `${p} à ${PALIERS[i + 1]}\u00a0mm` : `${p}\u00a0mm et plus`}</span>`).join(" ");
  // The radar's grid holds the sea around the island (pluie-radar.ts, MARGE): its canvas over it, the island's cut kept.
  const [mx, my] = [(MARGE * W) / ILE_W, (MARGE * H) / ILE_H];
  const canvas = `<foreignObject x="${-mx}" y="${-my}" width="${W + 2 * mx}" height="${H + 2 * my}" clip-path="url(#isl-clip)"><canvas class="voile" width="${GW}" height="${GH}"></canvas></foreignObject>`;
  const mark = `<circle class="cu-mk" r="${Math.round(RAYON_KM / KM)}" cx="-99" cy="-99"/>`;
  return `<div class="cu-c"><label for="cu-l">Lieu</label> <select id="cu-l">${options}</select></div>` +
    `<fieldset class="tabs cu-d"><legend>Depuis\u00a0:</legend>${radios}</fieldset><p class="cu-t" aria-live="polite">Chargement…</p><p class="cu-r" aria-live="polite" hidden></p>` +
    islandMap({ under: canvas, top: mark, label: "Carte de La Réunion (974) : la pluie estimée par le radar sur la durée choisie" }) +
    `<figcaption class="note"><span class="cu-lg">${legend}</span> <span class="cu-n"></span></figcaption>`;
}

/** The section, hidden until the page's script shows it and asks its own. */
export const cumulsSection = (): string => `<section id="pluie-tombee" aria-labelledby="h-cumuls" data-cumuls="${cumulsScriptPath()}" hidden>
  <div class="sec-h"><p class="eyebrow">Radar et pluviomètres</p><h2 id="h-cumuls">Pluie tombée autour d'un lieu</h2>
  <p>La pluie estimée par le radar de Météo-France, en mm, depuis le début de l'averse ou sur la durée choisie, et la pluie mesurée au pluviomètre du lieu.</p></div>
  <figure class="card mapcard cumap"></figure>
</section>`;

/**
 * The inline part, in /meteo's page: shows the section, and asks its script when the visitor comes near it.
 * A page opened on an anchor below it (#h-faq, #h-zones-roses, a link from elsewhere): the browser's smooth scroll passed
 * near the section on its way down, its map was drawn then, 670 px above the target, and the scroll stopped that much too
 * high (24/12/2026: #h-faq at 604 px from the top at 390 px instead of 80). There, the section waits for the page to be
 * loaded and the scroll to have stopped (3 readings of 150 ms) before it watches for the visitor. A target just below it:
 * the map is then drawn above the screen, and the browser keeps the target in place (scroll anchoring).
 * A browser without scroll anchoring (overflow-anchor:none, Safari likely) left it there: #communes and #h-mer stopped
 * about 850 px too low (24/12/2026). So once the page has scrolled to such a target, the section keeps it where it was
 * while its map is drawn: at each change of the section's size, the page scrolls by what the target moved, nothing when
 * the browser already kept it. It stops at the visitor's first gesture (wheel, touch, key, click) or after 15 s.
 */
export const CUMULS_LOADER = `const cu=document.getElementById("pluie-tombee");if(cu){cu.hidden=false;let vise=null;
const garde=(t)=>{if(!("ResizeObserver"in window))return;const y0=t.getBoundingClientRect().top;let on=true;const ro=new ResizeObserver(()=>{if(!on)return;const d=t.getBoundingClientRect().top-y0;if(Math.abs(d)>1)scrollBy({top:d,behavior:"instant"})}),off=()=>{on=false;ro.disconnect()};ro.observe(cu);for(const e of["wheel","touchstart","keydown","mousedown"])addEventListener(e,off,{once:true,passive:true});setTimeout(off,15e3)};
const go=()=>{if(vise)garde(vise);const s=document.createElement("script");s.src=cu.dataset.cumuls;document.head.append(s)};
const watch=()=>{if("IntersectionObserver"in window){const io=new IntersectionObserver((e)=>{if(e.some((x)=>x.isIntersecting)){io.disconnect();go()}},{rootMargin:"400px"});io.observe(cu)}else go()};
const after=()=>{let t=null;try{t=document.getElementById(decodeURIComponent(location.hash.slice(1)))}catch(e){}if(!t||!(cu.compareDocumentPosition(t)&4))return watch();vise=t;let y=-1,n=0;const still=()=>{if(scrollY===y){if(++n>=3)return watch()}else{y=scrollY;n=0}setTimeout(still,150)};still()};
if(!location.hash)watch();else if(document.readyState==="complete")after();else addEventListener("load",after,{once:true})}`;

const cumulsJs = () => `(()=>{const cu=document.getElementById("pluie-tombee");cu.querySelector("figure").innerHTML=${inScript(figure())};const sel=document.getElementById("cu-l"),t=cu.querySelector(".cu-t"),nt=cu.querySelector(".cu-n"),cr=cu.querySelector(".cu-r"),cv=cu.querySelector("canvas"),mk=cu.querySelector(".cu-mk");
const averse=${averse},somme=${somme},pluvio=${pluvio},heuresPluvio=${heuresPluvio},autour=${autour},phrases=${phrases};
const C=${inScript(MM_CHARS)},V=Array.from(C,(_,k)=>${MM_MIN}*${MM_STEP}**k),P=${inScript(PALIERS)},T=${inScript(TEINTES)},NB="\\u00a0";
const p2=(n)=>String(n).padStart(2,"0"),loc=(ms)=>new Date(ms+144e5),hm=(ms)=>{const x=loc(ms);return p2(x.getUTCHours())+":"+p2(x.getUTCMinutes())};
const dm=(ms)=>p2(loc(ms).getUTCDate())+"/"+p2(loc(ms).getUTCMonth()+1),day=(ms)=>loc(ms).toISOString().slice(0,10),quand=(ms)=>{const d=day(ms),n=Date.now();return d===day(n)?"aujourd'hui à "+hm(ms):d===day(n-864e5)?"hier à "+hm(ms):"le "+dm(ms)+" à "+hm(ms)};
const span=(a,b)=>day(a)===day(b)?(day(a)===day(Date.now())?"":"le "+dm(a)+" ")+"de "+hm(a)+" à "+hm(b):"du "+dm(a)+" à "+hm(a)+" au "+dm(b)+" à "+hm(b);
const mmTxt=(v)=>(v>0&&v<.05?"moins de 0,1":v<.05?"0":v.toLocaleString("fr-FR",{maximumFractionDigits:1,minimumFractionDigits:v<10?1:0}))+NB+"mm";
const un=(s)=>s.split(",").map((r)=>r?r[0].repeat(parseInt(r.slice(1),36)):"").join("");
let D=null,ims=[],cls=[],w=0,h=0,lieu=null,choix=null;
try{lieu=localStorage.getItem("cumuls-lieu")}catch(e){}
const decode=(e)=>{const p=un(e.pluie),c=new Uint8Array(p.length);let mm=e.mm!=null?new Float32Array(p.length):null,n=0;
for(let k=0;k<p.length;k++){const x=p[k];c[k]=x==="."?255:+x;if(!mm)continue;if(x===".")mm[k]=NaN;else if(x!=="0"){if(n>=e.mm.length){mm=null;continue}mm[k]=V[C.indexOf(e.mm[n++])]}}
return[c,mm&&n===e.mm.length?mm:null]};
const st=()=>{const o=sel.selectedOptions[0];return{id:o.value,nom:o.textContent,de:o.dataset.de,x:+o.dataset.x,y:+o.dataset.y}};
const draw=(out)=>{const g=cv.getContext("2d",{willReadFrequently:true}),im=g.createImageData(w,h),pal=T[${SOMBRE_JS}?"dark":"light"].map((c)=>[1,3,5].map((i)=>parseInt(c.slice(i,i+2),16)));
for(let k=0;k<w*h;k++){const v=out[k];if(!(v>=P[0]))continue;let b=0;while(b<P.length-1&&v>=P[b+1])b++;im.data.set([...pal[b],235],k*4)}g.putImageData(im,0,0)};
const show=()=>{if(!D)return;const s=st(),cx=Math.floor(s.x*(w-${2 * MARGE})/${W})+${MARGE},cy=Math.floor(s.y*(h-${2 * MARGE})/${H})+${MARGE},ks=autour(cx,cy,w,h,${RAYON}),wet=cls.map((c)=>c?ks.some((k)=>c[k]!==255&&c[k]>0):null);
const de=ims.map((x)=>x[0]),a=ims.map((x)=>x[1]),to=a[a.length-1],av=averse(wet,de,a),first=de[0];
const on=av&&to-av.fin<${FINIE_MS};let m=choix??(on?"a":"24");cu.querySelector("#cud-a").disabled=!av;cu.querySelector("#cud-a+label").hidden=!av;if(m==="a"&&!av)m="24";
cu.querySelector("#cud-"+m).checked=true;const from=m==="a"?(av.de??first):Math.max(first,to-(+m)*36e5);
const[out,miss]=somme(ims,w*h,from,to),v=out[cy*w+cx];
draw(out);mk.setAttribute("cx",s.x);mk.setAttribute("cy",s.y);
const fin=m==="a"?(av.de==null?" depuis "+quand(from)+", l'averse avait déjà commencé":" depuis le début de l'averse, "+quand(from)):" "+span(from,to);
const hs=D.heures,g=hs&&hs.st.find((x)=>x.id===s.id),gf=hs?Date.parse(hs.fin):0,pv=(g&&heuresPluvio(g.rr,gf,m,from,to))||null,at=(a,b)=>somme(ims,w*h,a,b)[0][cy*w+cx];
const suite=(m!=="a"&&!av?" Pas de pluie vue par le radar à moins de 2"+NB+"km.":m!=="a"&&!on?" Dernière pluie vue par le radar à moins de 2"+NB+"km "+quand(av.fin)+".":"")+
(miss>=10?" Il manque "+(miss>=60?Math.floor(miss/60)+NB+"h"+(miss%60?NB+String(miss%60).padStart(2,"0"):""):miss+NB+"min")+" d'images du radar sur cette durée"+NB+": la pluie a pu être plus forte.":"");
const[gras,petit,sous]=phrases(s.nom,s.de,v,fin,pv,pv?at(pv[1],pv[2]):NaN,pv?at(pv[2],to):NaN,suite,mmTxt,span,to);
t.textContent=gras;cr.textContent=sous||"";cr.hidden=!sous;nt.replaceChildren(...petit.map((x)=>typeof x==="string"?x:Object.assign(document.createElement("a"),{href:x[1],textContent:x[0]})))};
sel.addEventListener("change",()=>{try{localStorage.setItem("cumuls-lieu",sel.value)}catch(e){}choix=null;show()});
cu.querySelectorAll("[name=cud]").forEach((r)=>r.addEventListener("change",()=>{choix=r.value;show()}));
matchMedia("(prefers-color-scheme: dark)").addEventListener("change",show);document.addEventListener("theme",show);
fetch(${inScript(CUMULS_PATH + GRILLE)}).then((r)=>{if(!r.ok)throw 0;return r.json()}).then((d)=>{const r=d.radar;if(!r||!r.entrees.length)throw 0;w=r.w;h=r.h;cv.width=w;cv.height=h;
for(const e of r.entrees){if("trou"in e){ims.push([Date.parse(e.de),Date.parse(e.a),null]);cls.push(null);continue}const[c,mm]=decode(e),f=Date.parse(e.fin);ims.push([f-3e5,f,mm]);cls.push(c)}
if(d.heures)for(const o of[...sel.options])if(!d.heures.st.some((x)=>x.id===o.value&&x.rr.some((v)=>v!=null)))o.remove();
if(lieu&&[...sel.options].some((o)=>o.value===lieu))sel.value=lieu;else if(d.heures){let best=-1;for(const o of sel.options){const g=d.heures.st.find((x)=>x.id===o.value),s=g?g.rr.reduce((x,y)=>x+(y||0),0):-1;if(s>best){best=s;sel.value=o.value}}}
D=d;show()}).catch(()=>{t.textContent="La pluie tombée n'a pas pu être chargée."})})()`;

let text: string | undefined;
/** The section's script, served at its address (site.ts), kept a year there: it changes with the script. */
export const cumulsScript = () => (text ??= cumulsJs());
let path: string | undefined;
export const cumulsScriptPath = () => (path ??= `/meteo/cumuls-${hash(cumulsScript())}.js`);
