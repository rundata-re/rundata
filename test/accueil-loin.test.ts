import { describe, expect, it } from "vitest";
import { LOIN_SCRIPT, homePage } from "../src/web/home.js";
import { estDeclare } from "../src/web/scripts-declares.js";
import { CSS } from "../src/web/style.js";

// The home page's sections under its hero are drawn only when they near the screen while the page loads, then all at
// once: their reserved heights would put a jump to an anchor, a search or a restored scroll far from its target. A visit
// that arrives at an anchor, a reload and a return draw them all from the start.
const NOW = new Date("2026-12-15T06:20:00Z");

describe("the home page's sections under the hero", () => {
  const home = homePage("https://rundata.re", null, NOW);

  it("wait to near the screen, all four of them", () => {
    expect(home.match(/<section [^>]*class="loin"/g)).toHaveLength(4);
    expect(CSS).toMatch(/\.loin\{content-visibility:auto;/);
  });

  it("never reach past the page's margins on a wide screen: with text enlarged by the root's size, the page scrolled sideways", () => {
    const bord = "clamp(.5rem,(100cqi - 72rem)/2,1.5rem)";
    expect(CSS).toContain(`@media (min-width:76rem){.loin{padding-inline:${bord};margin-inline:calc(-1*${bord})}}`);
    // What the formula counts on: the page's widest content, and html as the container the cqi are read on.
    expect(CSS).toContain(".wrap{max-width:72rem;");
    expect(CSS).toContain("container:page/inline-size}");
  });

  it("are all drawn after the frame that follows the load, or from the start on an anchor, a reload or a return", () => {
    const at = home.indexOf(`<script>${LOIN_SCRIPT}</script>`);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(home.search(/<section [^>]*class="loin"/));
    expect(estDeclare(LOIN_SCRIPT)).toBe(true);
    expect(CSS).toContain("[data-dessine] .loin{content-visibility:visible}");
    const run = (hash: string, type: string | null) => {
      const dataset: Record<string, string> = {}, on: Record<string, () => void> = {}, later: (() => void)[] = [];
      const performance = { getEntriesByType: () => (type ? [{ type }] : []) };
      new Function("location", "document", "performance", "addEventListener", "requestAnimationFrame", "setTimeout", LOIN_SCRIPT)(
        { hash }, { documentElement: { dataset } }, performance, (e: string, f: () => void) => { on[e] = f; },
        (f: () => void) => later.push(f), (f: () => void) => later.push(f));
      const atStart = "dessine" in dataset;
      on.load?.();
      while (later.length) later.shift()!();
      return [atStart, "dessine" in dataset];
    };
    expect(run("#communes", "navigate")).toEqual([true, true]);
    expect(run("", "reload")).toEqual([true, true]);
    expect(run("", "back_forward")).toEqual([true, true]);
    expect(run("", "navigate")).toEqual([false, true]);
    expect(run("", null)).toEqual([false, true]);
  });
});
