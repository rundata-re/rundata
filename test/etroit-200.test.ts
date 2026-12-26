import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";

// A 320 px phone with its text at 200 % (10 rem of 32 px): the pass of 26/12/2026 found /electricite 359 px wide, the
// Waze button out of its cover, « 16 ligne|s » on /bus, page titles cut at a letter and narrow folded cards.
const SOUS = "(max-width:12.5rem){.pitch>h1{font-size:1.45rem}";

describe("a 320 px phone with its text at 200 %", () => {
  it("has its rules at the text's size only: the media query, and its twin on the page's container", () => {
    expect(CSS).toContain(`@media ${SOUS}`);
    expect(CSS).toContain(`@container page ${SOUS}`);
    // After the rules they adjust: last of the sheet's small-screen rules.
    expect(CSS.indexOf(`@media ${SOUS}`)).toBeGreaterThan(CSS.indexOf(".an-l b{font-variant-numeric:tabular-nums;white-space:nowrap}"));
    expect(CSS.indexOf(`@media ${SOUS}`)).toBeGreaterThan(CSS.indexOf(".wz-cover{position:absolute;inset:0"));
  });

  it("keeps /electricite's buttons and figures in their card", () => {
    expect(CSS).toContain(".ecard{padding:.5rem}.ech-d button{padding-inline:.5rem;font-size:.85rem}.an-l b{white-space:normal}");
  });

  it("grows the Waze cover with its button, rather than the button going out of it over the next lines", () => {
    expect(CSS).toContain(".wz-box:not(.on){display:grid}.wz-box:not(.on)>*{grid-area:1/1}.wz-cover{position:relative;inset:auto}");
  });

  it("puts a network's count under its name, whole, and gives back their sides to folded cards and stations", () => {
    expect(CSS).toContain(".lignes summary{flex-wrap:wrap;row-gap:0}.lignes summary .note{white-space:nowrap}");
    expect(CSS).toContain("details.pli{padding:.5rem}details.pli .card{padding:.4rem}");
    expect(CSS).toContain(":is(.stz>.stations,#sta>.stations) .st{padding:.55rem .5rem}");
  });
});
