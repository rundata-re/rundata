/**
 * The block « Contrôle technique » of /carburants: the price of the inspection and of the re-inspection of each centre of
 * the island, as it declared it, with the day of its price (vie/controle-technique.ts, bundled: nothing is read). The
 * page shows a private car on petrol, the centres folded under their commune (a table each, readable without the
 * script); a small script lets the reader pick the vehicle and the energy (only the energies declared for that vehicle:
 * a motorbike's is « toutes énergies ») and sort by price, in one table for the island (a sort, never a ranking: no
 * rank, no colour, the day once on each line). The words were written for this block (22/12/2026); the tool
 * annuaire_services_publics gives the same lines (tools/controle-technique.ts). Folded under its title on /carburants, a
 * page of fuel prices (23/12/2026): a link to #controle-technique opens it (UNFOLD_SCRIPT, its <details> a child of the section).
 */
import * as ct from "../vie/controle-technique.js";
import { brut, html } from "./html.js";
import { folded } from "./pages.js";
import { script } from "./scripts-declares.js";

const SOURCE_LIGNE = (lu: string) =>
  `Source : prix déclarés par les centres de contrôle technique, jeu de données de la DGCCRF (Licence Ouverte 2.0), lu le ${lu.slice(8, 10)}/${lu.slice(5, 7)}/${lu.slice(0, 4)}.`;

/**
 * Picks the vehicle and the energy, and sorts. Its words and its two-year rule are those of vie/controle-technique.ts
 * (prix, tarifDu, jourDu), written again in the browser: the server's tables are the page without the script. By
 * commune, each row in its commune's table (data-g), the empty ones hidden; by price, all rows in the one table #ct-tout.
 */
const SCRIPT = `(()=>{const s=document.getElementById("controle-technique"),f=document.getElementById("ctf");if(!s||!f)return;f.hidden=false;
const P=JSON.parse(s.dataset.p),D=JSON.parse(s.dataset.d),G=[...s.querySelectorAll(".ct-communes>[data-g]")],T=document.getElementById("ct-tout"),tb=T.querySelector("tbody"),
rows=[...s.querySelectorAll("tr[data-i]")],now=new Date(),lim=Date.UTC(now.getUTCFullYear()-2,now.getUTCMonth(),now.getUTCDate());
const nb="\\u00a0",old=(d)=>Date.parse(d+"T00:00:00Z")<lim,eu=(n)=>(Number.isInteger(n)?n:n.toFixed(2).replace(".",","))+nb+"€";
const px=(a,c)=>{if(a==null&&c==null)return"non déclaré";a=a??c;c=c??a;if(a===0&&c===0)return"gratuite, d'après le centre";return a===c?eu(a):"de "+a+nb+"à "+eu(c)};
const du=(d)=>old(d)?"tarif déclaré en "+d.slice(0,4):d.slice(8,10)+"/"+d.slice(5,7)+"/"+d.slice(0,4);
let tri="c";const run=()=>{const v=+f.v.value,ok=new Set(P.flatMap((c)=>c.filter((x)=>x[0]===v).map((x)=>x[1])));
[...f.e.options].forEach((o)=>{o.disabled=!ok.has(+o.value)});if(!ok.has(+f.e.value)){const o=[...f.e.options].find((o)=>!o.disabled);if(o)f.e.value=o.value}
const e=+f.e.value,n=G.map(()=>0);
rows.forEach((r)=>{const t=P[+r.dataset.i].find((x)=>x[0]===v&&x[1]===e);r.hidden=!t;if(!t)return;n[+r.dataset.g]++;r.dataset.x=t[2]??1e9;
const d=D[t[6]]!=null&&D[t[6]]<D[t[3]]?D[t[6]]:D[t[3]];r.cells[2].textContent=px(t[2],t[2]);r.cells[3].textContent=px(t[4],t[5]);r.cells[4].textContent=du(d)});
const k=[...rows].sort((a,c)=>tri==="p"?(+a.dataset.x)-(+c.dataset.x)||(+a.dataset.i)-(+c.dataset.i):(+a.dataset.i)-(+c.dataset.i));
k.forEach((r)=>(tri==="p"?tb:G[+r.dataset.g].querySelector("tbody")).appendChild(r));
G.forEach((g,i)=>{g.hidden=tri==="p"||!n[i];g.querySelector("[data-n]").textContent=n[i]>1?n[i]+" centres":"1 centre"});T.hidden=tri!=="p";
document.getElementById("ctf-n").textContent=n.some(Boolean)?"":"Aucun centre n'a déclaré de prix pour ce véhicule et cette énergie.";};
f.addEventListener("input",run);f.addEventListener("submit",(x)=>x.preventDefault());
f.querySelectorAll("button[data-t]").forEach((x)=>x.addEventListener("click",()=>{tri=x.dataset.t;f.querySelectorAll("button[data-t]").forEach((y)=>y.setAttribute("aria-pressed",String(y===x)));run()}));})();`;

const HEAD = html`<thead><tr><th scope="col">Centre</th><th scope="col">Commune</th><th scope="col">Visite</th><th scope="col">Contre-visite</th><th scope="col">Tarif du</th></tr></thead>`;

/** The block, a private car on petrol, the centres folded under their commune; nothing when the list is empty. */
export function controleTechniqueBlock(now = new Date()): string {
  const centres = [...ct.CENTRES].sort((a, b) => a.commune.localeCompare(b.commune, "fr") || a.nom.localeCompare(b.nom, "fr"));
  if (!centres.length) return "";
  const [V, E] = [1, 1];
  const options = (labels: Record<string, string>, on: number) =>
    Object.entries(labels).map(([k, v]) => html`<option value="${k}"${Number(k) === on ? brut(" selected") : ""}>${v}</option>`);
  const communes = [...new Set(centres.map((c) => c.commune))];
  const row = (c: (typeof centres)[number], i: number) => {
    const t = ct.tarifOf(c, V, E);
    const l = t && ct.ligne(c, t, now);
    return html`<tr data-i="${i}" data-g="${communes.indexOf(c.commune)}"${t ? "" : brut(" hidden")}><th scope="row">${c.nom}<br><span class="note">${c.adresse}${c.telephone ? ` · ${c.telephone}` : ""}</span></th><td>${c.commune}</td><td>${l?.visite ?? ""}</td><td>${l?.contre_visite ?? ""}</td><td>${l?.tarif_du ?? ""}</td></tr>`;
  };
  const groups = communes.map((commune, g) => {
    const mine = centres.map((c, i) => [c, i] as const).filter(([c]) => c.commune === commune);
    const shown = mine.filter(([c]) => ct.tarifOf(c, V, E)).length;
    const head = html`<h3>${commune} <span class="note">· <span data-n>${shown > 1 ? `${shown} centres` : `${shown} centre`}</span></span></h3>`;
    const table = html`<div class="table-wrap"><table class="drought"><caption class="sr">Le prix du contrôle technique à ${commune}</caption>${HEAD}<tbody>${mine.map(([c, i]) => row(c, i))}</tbody></table></div>`;
    // The fold a direct child of the .card, for the site's rules of a folded title (marker, 44 px, title inline).
    return brut(folded(true, head.texte, table.texte).replace("<details", `<details data-g="${g}"${shown ? "" : " hidden"}`));
  });
  // Numbers only in the attribute (no quote to escape): each day is its index in data-d.
  const days = [...new Set(centres.flatMap((c) => c.tarifs.flatMap((t) => [t[3], t[6]])))].sort();
  const di = new Map(days.map((d, i) => [d, i]));
  const packed = centres.map((c) => c.tarifs.map((t) => [t[0], t[1], t[2], di.get(t[3]), t[4], t[5], di.get(t[6])]));
  return html`<section id="controle-technique" aria-labelledby="h-ct" data-d="${JSON.stringify(days)}" data-p="${JSON.stringify(packed)}"><div class="sec-h"><h2 id="h-ct">Le prix du contrôle technique, centre par centre</h2></div>
  <p>Le prix de la visite et de la contre-visite de chaque centre de l'île, tel qu'il l'a déclaré, avec la date de ce tarif.</p>
  <details class="ct-plie"><summary>Voir les ${centres.length} centres, commune par commune</summary>
  <form id="ctf" class="card filter" hidden aria-label="Véhicule et énergie"><label>Véhicule <select name="v">${options(ct.VEHICULES, V)}</select></label><label>Énergie <select name="e">${options(ct.ENERGIES, E)}</select></label>
  <span class="tabs" role="group" aria-label="Ordre"><button type="button" data-t="p" aria-pressed="false">Trier par prix de la visite</button><button type="button" data-t="c" aria-pressed="true">Trier par commune</button></span><p class="note" id="ctf-n" aria-live="polite"></p></form>
  <div class="card kind ct-communes">${groups}</div>
  <div class="card table-wrap" id="ct-tout" hidden><table class="drought"><caption class="sr">Le prix du contrôle technique, centre par centre</caption>${HEAD}<tbody></tbody></table></div>
  <p class="note">${ct.A_SAVOIR}</p>
  <p class="note">${SOURCE_LIGNE(ct.LU_LE)}</p></details>${brut(script(SCRIPT))}</section>`.texte;
}
