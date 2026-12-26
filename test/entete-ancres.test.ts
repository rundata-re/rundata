import { describe, expect, it } from "vitest";
import { aProposPage } from "../src/web/a-propos.js";
import { ENTETE_SCRIPT } from "../src/web/pages.js";
import { CSS } from "../src/web/style.js";

// The sticky header and the anchors: what a link to #id or the focus brings up stops under the header, whatever its height.
// 5 rem was short of the header from 320 to 560 px at 100 to 150 % (97 to 151 px), and of 277 px with the text at 200 % by
// the root's size (in-app browsers), where the rule in em on the window's height does not apply.

/** Runs the script on a header of `hauteur` px in a window `fenetre` px tall; returns what it set and a way to resize. */
function lance(hauteur: number, fenetre: number) {
  const etat = { prop: new Map<string, string>(), attr: new Set<string>(), observe: [] as (() => void)[], resize: [] as (() => void)[] };
  const header = { offsetHeight: hauteur };
  const root = {
    style: { setProperty: (k: string, v: string) => etat.prop.set(k, v) },
    toggleAttribute: (a: string, on: boolean) => (on ? etat.attr.add(a) : etat.attr.delete(a)),
  };
  const win = {
    innerHeight: fenetre,
    ResizeObserver: class {
      constructor(private cb: () => void) {}
      observe() { etat.observe.push(this.cb); }
    },
    addEventListener: (t: string, cb: () => void) => { if (t === "resize") etat.resize.push(cb); },
  };
  const document = { querySelector: (s: string) => (s === "header.top" ? header : null), documentElement: root };
  // The window's globals through `with`, so that innerHeight is read when the script reads it.
  new Function("document", "window", `with(window){${ENTETE_SCRIPT}}`)(document, win);
  return { etat, header, win };
}

describe("en-tête collant et ancres", () => {
  it("puts the header's real height in --entete, and the page's scroll-padding follows it, 5 rem without the script", () => {
    expect(CSS).toContain("html{scroll-padding-top:calc(var(--entete,4.5rem) + .5rem);");
    expect(CSS).not.toContain("scroll-padding-top:5rem");
    expect(lance(97, 640).etat.prop.get("--entete")).toBe("97px");
    expect(lance(277, 1100).etat.prop.get("--entete")).toBe("277px");
  });

  it("lets the header scroll away when it is taller than a quarter of the window, and only then", () => {
    expect(lance(97, 640).etat.attr.has("data-entete-libre")).toBe(false);
    expect(lance(161, 640).etat.attr.has("data-entete-libre")).toBe(true);
    expect(lance(277, 800).etat.attr.has("data-entete-libre")).toBe(true);
    expect(lance(59, 800).etat.attr.has("data-entete-libre")).toBe(false);
    expect(CSS).toContain("html[data-entete-libre] header.top{position:relative}html[data-entete-libre]{scroll-padding-top:.5rem}");
    expect(CSS).toContain("html[data-entete-libre] :is(.tgt,.stations li.stv,.sttools .stp,#alertes-precedentes){scroll-margin-top:0}");
  });

  it("follows the header as it wraps and the window as it turns", () => {
    const { etat, header, win } = lance(59, 844);
    header.offsetHeight = 101;
    etat.observe.forEach((f) => f());
    expect(etat.prop.get("--entete")).toBe("101px");
    expect(etat.attr.has("data-entete-libre")).toBe(false);
    win.innerHeight = 390;
    etat.resize.forEach((f) => f());
    expect(etat.attr.has("data-entete-libre")).toBe(true);
  });

  it("keeps the weather's sticky map under the header too", () => {
    expect(CSS).toContain(".live .mapcard{position:sticky;top:calc(var(--entete,4.5rem) + .5rem)}");
  });

  it("draws the focus ring of the vigilance's short line inside it: just under the header, a ring outside was under it", () => {
    expect(CSS).toContain("[data-court]>.ligne:focus-visible{outline:2px solid currentColor;outline-offset:-4px}");
  });

  it("keeps the open menu within the screen: one column as wide as the sheet, whatever its widest child", () => {
    expect(CSS).toContain(".sheet .wrap{padding-block:1rem 1.4rem;display:grid;gap:.9rem;grid-template-columns:minmax(0,1fr)}");
  });

  it("narrows « Mon IA » and the theme switch under 12.5 rem: « Mon IA » shares a line with « Menu », the switch fits in the menu", () => {
    const under12 = CSS.indexOf("@container page (max-width:12.5rem){.status{");
    expect(under12).toBeGreaterThan(-1);
    const bloc = CSS.slice(under12, CSS.indexOf("@container page (max-width:9rem)", under12));
    expect(bloc).toContain(".cta-ia{padding-inline:.45rem;gap:.3rem}.theme{gap:.4rem;padding-inline:.45rem;max-width:100%}.theme .lune{display:none}}");
  });

  it("is on the pages, once", () => {
    const page = aProposPage("https://rundata.re");
    expect(page.split(ENTETE_SCRIPT).length).toBe(2);
  });

  it("unsticks the side map of /meteo when the header scrolls away or the window is too short for it", () => {
    // At 1280 px with the text at 200 %, the map is 753 px tall: stuck 293 px down, its last 246 px never showed.
    expect(CSS).toContain(".live .mapcard{position:sticky;top:calc(var(--entete,4.5rem) + .5rem)}");
    expect(CSS).toContain("html[data-entete-libre] .live .mapcard{position:static}");
    // At 100 %, 557 px of map under a 59 px header: a window under 40 rem does not hold it whole.
    expect(CSS).toContain("@media (min-width:58rem) and (max-height:40rem){.live .mapcard{position:static}}");
    expect(CSS.indexOf("html[data-entete-libre] .live .mapcard")).toBeGreaterThan(CSS.indexOf(".live .mapcard{position:sticky"));
  });
});
