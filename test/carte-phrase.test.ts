import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";
import { SPORT_LIEN } from "../src/web/marches-agenda.js";

// A card is a grid: in a card that is one sentence (p.card), a name, a bold word or a link would each be a line of the grid
// (« Les agendas lus par », then « rundata.re » alone, then the rest, on /enfants/saint-denis).

describe("a card of one sentence", () => {
  it("flows as text, on every page", () => {
    const card = CSS.indexOf("}.card{background");
    expect(card).toBeGreaterThan(-1);
    expect(CSS.slice(card, CSS.indexOf("}", card + 1))).toContain("display:grid");
    expect(CSS.match(/p\.card\{display:[a-z]+\}/g)).toEqual(["p.card{display:block}"]);
    // One rule for the whole site, not one per section.
    expect(CSS).toMatch(/[}/]p\.card\{display:block\}/);
  });

  it("keeps a space in its text before its link: no gap of the grid stands for it", () => {
    expect(SPORT_LIEN).toMatch(/^<p class="card">[^<]+ <a href="\/sport">/);
  });
});
