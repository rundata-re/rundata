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
    expect(html).toContain(`const hide=${recouvertes},ink=`);
    expect(html).toContain('ts.forEach((t,i)=>t.classList.toggle("kx",h[i]))');
    expect(html).toContain('new MutationObserver(later).observe(svg,{attributes:true,attributeFilter:["viewBox"]});addEventListener("resize",later);');
    expect(html).toContain('KC.frame(true);later()};');
    expect(html).toContain('if(c.id==="stations"||c.id==="pluie")later();');
    expect(CARTE_CSS).toContain(".kmapc .kt.kx,.kmapc .kt.kn{visibility:hidden}");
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
    const dots = [[10, 16, 3], [18, 4, 2.5]];
    // The first figure's own point is under it, kept; the second point hides the second figure unless it is its own.
    expect(recouvertes([[0, 0, 14, 14], [14, 0, 30, 8]], dots, [0, 0])).toEqual([false, true]);
    expect(recouvertes([[0, 0, 14, 14], [14, 0, 30, 8]], dots, [0, 1])).toEqual([false, false]);
    expect(recouvertes([[0, 0, 15, 10]], dots, [-1])).toEqual([false]);
    expect(recouvertes([[0, 0, 22, 10]], dots, [-1])).toEqual([true]);
    expect(recouvertes([[0, 0, 22, 10]], dots, [1])).toEqual([false]);
    // Copied into the page as its text: it must stand alone.
    expect(new Function(`return ${recouvertes.toString()}`)()([[0, 0, 22, 10]], dots, [-1])).toEqual([true]);
  });

  // Figures hidden that touched nothing, « 25° » by a point beyond its corner, « 23° » by one under its empty bottom
  // (visual review of 19/12/2026): a point is a disc, and what it must not touch is the ink of the digits.
  it("hide a figure only when its digits touch the disc of a point", () => {
    expect(recouvertes([[0, 0, 10, 10]], [[14, 14, 5.5]], [-1])).toEqual([false]);
    expect(recouvertes([[0, 0, 10, 10]], [[13, 13, 5.5]], [-1])).toEqual([true]);
    expect(recouvertes([[0, 0, 20, 14]], [[10, 16, 4]], [-1])).toEqual([true]);
    expect(recouvertes([[0, 0, 20, 14]], [[10, 16, 4]], [-1], [[1, 3, 19, 11]])).toEqual([false]);
    expect(recouvertes([[0, 0, 20, 14]], [[10, 16, 4]], [-1], [null])).toEqual([true]);
    // Figures still keep off each other by their whole box.
    expect(recouvertes([[0, 0, 20, 14], [0, 12, 20, 26]], [], [], [[1, 3, 19, 11], [1, 15, 19, 23]])).toEqual([false, true]);
    const html = cartePage("https://rundata.re");
    expect(html).toContain('ink=document.createElement("canvas").getContext("2d"),mt=new Map();let mf="";const tidy=');
    // Measured again at each size of the figures: a measure taken at the first size and scaled read the ink of a « 21° »
    // 0.4 px narrower at the second zoom on a phone, off the disc it touched (19/12/2026).
    expect(html).toContain('const f=fo||(fo=getComputedStyle(t).font);if(f!==mf){mf=f;ink.font=f;mt.clear()}let m=mt.get(t.textContent);');
    expect(html).toContain("return m.actualBoundingBoxAscent===undefined||m.fontBoundingBoxAscent===undefined||!s?null:[r.left-m.actualBoundingBoxLeft*s,y-m.actualBoundingBoxAscent*s,r.left+m.actualBoundingBoxRight*s,y+m.actualBoundingBoxDescent*s]");
  });

  it("measure the points of every layer shown, then keep the names off them", () => {
    const html = cartePage("https://rundata.re");
    expect(html).toContain('ps=[...svg.querySelectorAll(".kl a.sp")].filter((a)=>a.parentNode.style.display!=="none")');
    expect(html).toContain("return r.width?[x,y,d]:[0,0,0]}),rs=ts.map((t)=>t.getBoundingClientRect()),h=hide(rs.map((r)=>r.width?[r.left,r.top,r.right,r.bottom]:null),ds,ts.map((t)=>ps.indexOf(t.parentNode)),");
    expect(NOMS_SCRIPT).toContain('svg.querySelectorAll(".kcs .kl").forEach((l)=>{if(!shown(l))return;');
    expect(NOMS_SCRIPT).toContain("dots.push([x,y,r,h.parentNode])");
    expect(NOMS_SCRIPT).toContain("round=(o,b)=>Math.hypot(Math.max(b[0]-o[0],0,o[0]-b[2]),Math.max(b[1]-o[1],0,o[1]-b[3]))>=o[2],cd=(o)=>o[3]===own||round(o,fb)");
  });

  // A name with no place free of the points (« Saint-Denis » on a phone, the chief town kept as a landmark, 19/12/2026):
  // a place farther first, the sea included; else its place among them, drawn again over the points so that it reads whole.
  it("look farther for a name, then draw it over the points rather than lose it", () => {
    expect(NOMS_SCRIPT).toContain('free=(b)=>inn(b)&&(fb=b)&&busy.every(cl)&&kept.every(cl)&&(lax||dots.every(cd))&&(give?figs.filter((f)=>!cf(f)).length<2:figs.every(cf));');
    expect(NOMS_SCRIPT).toContain("for(const [i,j] of far){");
    expect(NOMS_SCRIPT).toContain('if(!ok&&dots.length){lax=true;ok=fit();lax=false;if(ok&&!dots.every(cd))t.classList.add("up")}');
    expect(NOMS_SCRIPT).toContain('const top=svg.querySelector(".nmo");if(top){top.setAttribute("stroke-width",3*u);top.replaceChildren(...[...g.querySelectorAll(".up")].map((t)=>{const c=t.cloneNode(true);c.classList.remove("up");return c}))}');
    const html = cartePage("https://rundata.re");
    // Over the layers, after the points; the name left below is hidden by visibility, its room kept.
    expect(html.indexOf('<g class="nm nmo" aria-hidden="true"></g>')).toBeGreaterThan(html.indexOf('<g class="kcs">'));
    expect(CARTE_CSS).toContain(".kmapc .nm .up{visibility:hidden}");
  });

  // A commune's town out of the frame (« Saint-Paul » at the first zoom on a computer, 19/12/2026): its name stood at the
  // edge, far from its place, and hid a figure there. Kept only when it lies whole on its own commune, searched from the
  // edge nearest the town, over no point and no figure (the west of the island had no name left, 19/12/2026).
  it("keep a commune's name whose town is out of the frame only on the commune itself", () => {
    expect(NOMS_SCRIPT).toContain("const o=tx<vb.x||tx>vb.x+vb.width||ty<vb.y||ty>vb.y+vb.height,ax=Math.min(Math.max(tx,vb.x),vb.x+vb.width),ay=Math.min(Math.max(ty,vb.y),vb.y+vb.height),k=+t.dataset.k,r=bx[k],x1=r.x+r.width,y1=r.y+r.height;if(o&&(lax||give||r.x>vb.x+vb.width||r.y>vb.y+vb.height||x1<vb.x||y1<vb.y))return false;");
    expect(NOMS_SCRIPT).toContain("for(const [i,j] of far){const dx=ax+i*fs/2-cx,dy=ay+j*fs/2-cy,b=[b0[0]+dx,b0[1]+dy,b0[2]+dx,b0[3]+dy];if((!o||b[0]>=r.x&&b[1]>=r.y&&b[2]<=x1&&b[3]<=y1)&&free(b)&&(o?[[b[0],b[1]],[b[2],b[1]],[b[0],b[3]],[b[2],b[3]],[(b[0]+b[2])/2,(b[1]+b[3])/2]].every(([x,y])=>on(k,x,y)):home(b,t)&&(i*i+j*j<=NEAR||face(b,t)))){");
  });

  // « Cilaos » moved off its free place onto the point of Palmiste-Rouge when the station's « 30° » came back there
  // (visual review of 19/12/2026): with no place free, a name takes the nearest one where it touches no point and hides
  // one figure at most, which comes back at the next zoom; a figure hidden only by the one it hides comes back with it.
  it("let a name hide one figure rather than lie over a point", () => {
    expect(NOMS_SCRIPT).toContain('if(e.matches(".kcs .kt"))figs.push([box(b,r),e]);else busy.push(box(b,r));');
    expect(NOMS_SCRIPT).toContain('let ok=fit();if(!ok&&figs.length){give=true;ok=fit();give=false;if(ok)figs.forEach((f)=>{if(!f[2]&&hit(f[0],fb)){f[2]=1;f[1].classList.add("kn")}})}');
    expect(NOMS_SCRIPT).toContain('svg.querySelectorAll(".kn,.ko").forEach((e)=>e.classList.remove("kn","ko"));');
    expect(NOMS_SCRIPT).toContain('if(svg.querySelector(".kt.kn"))svg.querySelectorAll(".kcs .kt.kx").forEach((e)=>{if(!shown(e))return;const b=box(e.getBBox(),0);own=e.parentNode;if(free(b)){e.classList.add("ko");figs.push([b,e])}own=null});');
    expect(CARTE_CSS).toContain(".kmapc .kt.kx.ko{visibility:visible}");
  });
});
