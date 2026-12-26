import { describe, expect, it } from "vitest";
import { CSS_CHIFFRES } from "../src/web/en-chiffres.js";

// On a small phone with large text, the « en chiffres » tiles of a weather page keep their words whole.
describe("small screen, large text", () => {
  it("puts the tiles on one column when two columns of 8 rem do not fit, their tips over the whole tile", () => {
    expect(CSS_CHIFFRES).toContain(".mx{container-type:inline-size}@container (max-width:16.6rem){.mx-chips{grid-template-columns:minmax(0,1fr)}");
    expect(CSS_CHIFFRES).toContain(".mx-chips>.mk:nth-child(n) .mk-tip{left:.5rem;right:.5rem}");
    // After the two-column rules, so that it wins over them.
    expect(CSS_CHIFFRES.indexOf("@container")).toBeGreaterThan(CSS_CHIFFRES.indexOf(".mx-chips>.mk:nth-child(even) .mk-tip"));
  });
});
