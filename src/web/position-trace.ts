/**
 * « Ma position sur la carte » on a trail's or a hike's page: a dot follows the phone over the trace, with the circle of
 * its accuracy, until a second tap. Nothing starts without the tap. The position never leaves the phone: no request is
 * made here, and the map never moves by itself towards the dot, since the IGN's tiles (map.ts, FONDS_SCRIPT) are asked for
 * the part of the map in view. Out of the part in view, a sentence says so and the visitor moves the map.
 *
 * While it follows, the map comes as close on the relief as on the IGN's backgrounds (`data-zoom-fd`): a short trail's
 * whole frame is 9 km wide, where a dot says little, and without network there is no other background. The relief is
 * blurred there, the trace and the dot are not. Changed through the event `zbox` on the same view: nothing moves.
 *
 * The page never says whether one is on the trail: in a ravine a phone is wrong by tens of metres. It says when the
 * position was received, and a dot that is no longer renewed (STALE_MS) turns grey: a screen that was off gives none.
 * The trace and the script are in the page itself, so that a page kept by the service worker does the same offline.
 *
 * No button on a trace closed on (nearly) its whole length (FERME_PART), nor under a cyclone alert that closes the trails (`positionBloc`).
 */
import island from "../places/island.json" with { type: "json" };
import { brut, html } from "./html.js";
import { H, W } from "./map.js";
import { script } from "./scripts-declares.js";

export const MOTS = {
  voir: "Ma position sur la carte",
  arreter: "Arrêter de suivre ma position",
  prive: "Votre position ne quitte pas votre appareil.",
  suivi: "Un point bleu suit votre position tant que cette page reste à l'écran.",
  avis: "Le GPS se trompe parfois de plusieurs dizaines de mètres, surtout en ravine\u00a0: le point ne dit pas si vous êtes sur le sentier. Une trace ne remplace ni le balisage ni une carte.",
  ferme: "En rouge sur la carte\u00a0: fermé. S'y engager est interdit, même avec la trace.",
  cherche: "Recherche de votre position…",
  sans: "Votre navigateur ne donne pas la position.",
  refus: "Position non autorisée.",
  perdue: "Position introuvable pour le moment\u00a0: la recherche continue.",
  ailleurs: "Votre position n'est pas à La Réunion.",
  dehors: "Votre position est en dehors de cette carte.",
  cache: "Votre position est en dehors de la partie affichée\u00a0: touchez «\u00a0Recentrer\u00a0» pour revoir toute la carte.",
  vague: "Votre appareil ne donne qu'une position approximative\u00a0: le cercle montre la zone où vous êtes.",
};

/** Past this without a new position, the dot is an old one. */
export const STALE_MS = 60_000;
/** An accuracy wider than this (m): the circle alone, a dot would say too much. */
export const VAGUE_M = 500;

/** The words the script writes itself; the others are in the page. */
const { prive: _p, suivi: _s, avis: _a, ferme: _f, ...DITS } = MOTS;

/** The script, for the map whose `data-fd` is « t » (traceMap). The map's first viewBox is its whole frame. */
export const SCRIPT = `(()=>{const $=(i)=>document.getElementById(i),svg=document.querySelector('svg[data-fd="t"]'),bloc=$("pos-bloc"),btn=$("pos"),msg=$("pos-msg"),det=$("pos-det"),avis=$("pos-avis"),ferme=$("pos-ferme");if(!svg||!bloc||!btn||!msg||!det||!avis)return;
const [A,B,C,D]=${JSON.stringify(island.bbox)},W=${W},H=${H},M=${JSON.stringify(DITS)},NS="http://www.w3.org/2000/svg",F=svg.getAttribute("viewBox").split(" ").map(Number);
let id=null,tic=0,pos=null,g=null;
const say=(t)=>{if(msg.textContent!==t)msg.textContent=t;msg.hidden=!t},dans=(v)=>pos.x>=v[0]&&pos.x<=v[0]+v[2]&&pos.y>=v[1]&&pos.y<=v[1]+v[3];
const el=(n,c)=>{const e=document.createElementNS(NS,n);e.setAttribute("class",c);g.appendChild(e);return e};
const pres=(m)=>m<1000?Math.max(1,Math.round(m))+"\\u00a0m":(m/1000).toFixed(1).replace(".",",")+"\\u00a0km";
const voir=()=>{if(!pos)return;say(pos.a>${VAGUE_M}?M.vague:!dans(F)?M.dehors:!dans(svg.getAttribute("viewBox").split(" ").map(Number))?M.cache:"");
const old=Date.now()-pos.t>${STALE_MS};g.setAttribute("class",old?"pos vieux":"pos");
const d=(old?"Dernière position reçue à ":"Position reçue à ")+new Date(pos.t).toLocaleTimeString("fr-FR",{timeZone:"Indian/Reunion",hour:"2-digit",minute:"2-digit"})+", à "+pres(pos.a)+" près selon votre appareil.";if(det.textContent!==d)det.textContent=d;det.hidden=false};
const Z=svg.dataset.zoom,proche=(on)=>{const v=svg.getAttribute("viewBox").split(" ").map(Number);svg.dataset.zoom=on&&svg.dataset.zoomFd||Z;svg.dispatchEvent(new CustomEvent("zbox",{detail:{x:v[0],y:v[1],w:v[2]}}))};
const stop=(t)=>{if(id!==null)navigator.geolocation.clearWatch(id);id=null;clearInterval(tic);if(g)g.remove();g=pos=null;btn.textContent=M.voir;proche(false);det.hidden=avis.hidden=true;if(ferme)ferme.hidden=true;say(t||"")};
const recu=(p)=>{if(id===null)return;const o=p.coords.longitude,a=p.coords.latitude;if(!(o>=A&&o<=C&&a>=B&&a<=D)){stop(M.ailleurs);return}
pos={x:(o-A)/(C-A)*W,y:(D-a)/(D-B)*H,a:p.coords.accuracy||0,t:Date.now()};
if(!g){g=document.createElementNS(NS,"g");g.c=el("ellipse","pos-c");g.h=el("path","pos-p");g.p=el("path","pos-p in");svg.appendChild(g)}
const k=pos.a/111320;g.c.setAttribute("cx",pos.x);g.c.setAttribute("cy",pos.y);g.c.setAttribute("rx",k/Math.cos(a*Math.PI/180)/(C-A)*W);g.c.setAttribute("ry",k/(D-B)*H);
const d=pos.a>${VAGUE_M}?"":"M"+pos.x+" "+pos.y+"h0";g.h.setAttribute("d",d);g.p.setAttribute("d",d);voir()};
const rate=(e)=>{if(id===null)return;if(e.code===1)stop(M.refus);else if(!pos)say(M.perdue)};
btn.addEventListener("click",()=>{if(id!==null){stop();return}if(!navigator.geolocation){say(M.sans);return}
btn.textContent=M.arreter;avis.hidden=false;if(ferme)ferme.hidden=false;proche(true);say(M.cherche);tic=setInterval(voir,15000);id=-1;const n=navigator.geolocation.watchPosition(recu,rate,{enableHighAccuracy:true,timeout:30000,maximumAge:0});if(id===null)navigator.geolocation.clearWatch(n);else id=n});
new MutationObserver(voir).observe(svg,{attributes:true,attributeFilter:["viewBox"]});document.addEventListener("visibilitychange",()=>{if(!document.hidden)voir()});
bloc.hidden=false})();`;

/** From this part of its length closed, a trace has no button: what is left open is a piece of its ends, or between two closures. */
export const FERME_PART = 0.9;

/**
 * The button under a trace's map, hidden until its script runs, and its words; nothing when the trace is closed on
 * (nearly) its whole length or when the alert closes the trails. `part`: its part closed (data.ts `part_fermee`).
 */
export function positionBloc(part: number, alerte: boolean): string {
  if (alerte || part >= FERME_PART) return "";
  return html`<div class="autour pos-bloc" id="pos-bloc" hidden><button type="button" class="btn glass" id="pos">${MOTS.voir}</button>
${part ? html`<p class="note" id="pos-ferme" hidden><b>${MOTS.ferme}</b></p>` : ""}<p class="note">${MOTS.prive} ${MOTS.suivi}</p><p class="note" id="pos-msg" role="status"></p><p class="note" id="pos-det" hidden></p>
<p class="note" id="pos-avis" hidden>${MOTS.avis}</p></div>${brut(script(SCRIPT))}`.texte;
}
