import { describe, expect, it } from "vitest";
import { trous } from "../src/web/carte-anneaux.js";
import { cartePage } from "../src/web/carte.js";
import { CARTE_CSS } from "../src/web/carte-style.js";

describe("the rain rings' cuts on the data map", () => {
  it("cuts a figure's box with a margin for its outline, and a point's disc a pixel wider, in the map's units", () => {
    // Two map units per pixel: a 2 px margin is 4 units; a 13 px point (9 + 4) is a disc of 7.5 px, 15 units.
    expect(trous([[100, 50, 30, 12]], [[200, 80, 13]], 2)).toEqual([
      ["rect", { x: 96, y: 46, width: 38, height: 20 }],
      ["circle", { cx: 200, cy: 80, r: 15 }],
    ]);
  });

  it("cuts nothing when nothing is drawn", () => {
    expect(trous([], [], 1)).toEqual([]);
  });

  it("is a plain function the page's script can carry", () => {
    // The page writes its source into its script: no import, no outer name.
    const f = new Function(`return (${trous.toString()})`)() as typeof trous;
    expect(f([[0, 0, 10, 10]], [], 1)).toEqual([["rect", { x: -2, y: -2, width: 14, height: 14 }]]);
  });

  it("is carried by the page, the rings in one group under one mask, styled apart from the mask's cuts", () => {
    const page = cartePage("https://rundata.re");
    expect(page).toContain(`cut=${trous.toString()}`);
    expect(page).toContain('el("g",{class:"kpr"})');
    expect(page).toContain('g.setAttribute("mask","url(#kpm)")');
    expect(CARTE_CSS).toContain(".kpr circle{fill:none");
    expect(CARTE_CSS).not.toContain(".kpv circle");
  });
});
