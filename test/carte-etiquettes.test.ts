import { describe, expect, it } from "vitest";
import { cartePage, recouvertes } from "../src/web/carte.js";
import { CARTE_CSS } from "../src/web/carte-style.js";
import { NOMS_SCRIPT } from "../src/web/map.js";

// /carte at 390 px wrote the figures of stations a few pixels apart over one another (« 21°18° », UX review, 04/11/2026):
// a figure that crosses one already written is hidden, its point kept, and comes back when a zoom pulls them apart.
describe("/carte's station figures", () => {
  it("hide a figure crossing one kept before it, in the order given", () => {
    expect(recouvertes([[0, 0, 20, 10], [15, 5, 35, 15], [40, 0, 60, 10], [18, 9, 30, 20]])).toEqual([false, true, false, true]);
    // Hidden figures do not hide others: the third crosses only the second, which is hidden.
    expect(recouvertes([[0, 0, 20, 10], [15, 0, 35, 10], [30, 0, 50, 10]])).toEqual([false, true, false]);
  });

  it("keep figures that only touch, and those not drawn", () => {
    expect(recouvertes([[0, 0, 20, 10], [20, 0, 40, 10], [0, 10, 20, 20], null])).toEqual([false, false, false, false]);
    expect(recouvertes([])).toEqual([]);
  });

  it("are sorted again after each drawing, zoom and resize, hidden by visibility only", () => {
    const html = cartePage("https://rundata.re");
    expect(html).toContain(`const hide=${recouvertes},tidy=()=>`);
    expect(html).toContain('ts.forEach((t,i)=>t.classList.toggle("kx",h[i]))');
    expect(html).toContain('new MutationObserver(later).observe(svg,{attributes:true,attributeFilter:["viewBox"]});addEventListener("resize",later);');
    expect(html).toContain('KC.frame(true);later()};');
    expect(html).toContain('if(c.id==="stations"||c.id==="pluie")later();');
    expect(CARTE_CSS).toContain(".kmapc .kt.kx{visibility:hidden}");
  });

  // « 3 070 m » under the « 27° » of the station by the Piton des Neiges at 1280 px (accessibility audit, 24/11/2026): the
  // summit's name and height keep off the figures shown, as off a marker's shape (else they are not shown, the figure is),
  // and are placed again once the figures are drawn and sorted.
  it("keep the summits' names off them, placed again once they are sorted", () => {
    expect(NOMS_SCRIPT).toContain(".sp:not(.off) .rg,.sp:not(.off) .kt:not(.kx),");
    expect(NOMS_SCRIPT).toContain('if(e.matches(".mk .sh,.kt"))hard.push(e.tagName==="circle"?[b.x+b.width/2,b.y+b.height/2,b.width/2]:box(b,0))');
    expect(cartePage("https://rundata.re")).toContain('ts.forEach((t,i)=>t.classList.toggle("kx",h[i]));document.dispatchEvent(new Event("change"))};');
  });

  // Points of stations over « Salazie », « Saint-Denis », « Saint-Benoît » and over a figure of Cilaos (visual review of 19/12/2026):
  // a figure that crosses another place's point is hidden as one crossing a figure, and the names of places keep off
  // the points of /carte's layers as off any other point.
  it("hide a figure crossing the point of another place, never its own", () => {
    const dots = [[8, 12, 12, 16], [16, 2, 20, 6]];
    // The first figure's own point is under it, kept; the second point hides the second figure unless it is its own.
    expect(recouvertes([[0, 0, 14, 14], [14, 0, 30, 8]], dots, [0, 0])).toEqual([false, true]);
    expect(recouvertes([[0, 0, 14, 14], [14, 0, 30, 8]], dots, [0, 1])).toEqual([false, false]);
    expect(recouvertes([[0, 0, 15, 10]], dots, [-1])).toEqual([false]);
    expect(recouvertes([[0, 0, 22, 10]], dots, [-1])).toEqual([true]);
    expect(recouvertes([[0, 0, 22, 10]], dots, [1])).toEqual([false]);
    // Copied into the page as its text: it must stand alone.
    expect(new Function(`return ${recouvertes.toString()}`)()([[0, 0, 22, 10]], dots, [-1])).toEqual([true]);
  });

  it("measure the points of every layer shown, then keep the names off them", () => {
    const html = cartePage("https://rundata.re");
    expect(html).toContain('ps=[...svg.querySelectorAll(".kl a.sp")].filter((a)=>a.parentNode.style.display!=="none")');
    expect(html).toContain("h=hide(ts.map((t)=>{const r=t.getBoundingClientRect();return r.width?[r.left,r.top,r.right,r.bottom]:null}),ds,ts.map((t)=>ps.indexOf(t.parentNode)));");
    expect(NOMS_SCRIPT).toContain('svg.querySelectorAll(".kcs .kl").forEach((l)=>{if(!shown(l))return;');
    expect(NOMS_SCRIPT).toContain("busy.push([x-r-p,y-r-p,x+r+p,y+r+p])");
  });
});
