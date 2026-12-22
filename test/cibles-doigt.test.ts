import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";

// The site's controls are at least 44 px high, a finger's target (WCAG 2.5.5), without changing their look: their
// height alone, the words centred in it. Measured at 390 px on 22/12/2026: 25 to 37 px before.
describe("a finger's target on the controls", () => {
  it("gives each filter, choice and sort button 44 px", () => {
    expect(CSS).toContain(".tabs label{display:inline-flex;align-items:center;min-height:44px;box-sizing:border-box;");
    expect(CSS).toContain(".sttri .tabs button{min-height:44px}");
    expect(CSS).toContain(".wxbar .pe-b{font:inherit;font-size:.9rem;font-weight:600;min-height:44px;");
  });

  it("gives the languages of the question, « Oui » and « Non », 44 px", () => {
    expect(CSS).toContain(".lang button{display:inline-flex;align-items:center;gap:.4rem;min-height:44px;");
    expect(CSS).toMatch(/\.aide button\{[^}]*min-height:44px/);
  });

  it("gives the pages' parts and the traffic's views 44 px", () => {
    expect(CSS).toContain(".parts a{display:inline-flex;align-items:center;min-height:44px;box-sizing:border-box;");
    expect(CSS).toContain(".wz-views a{display:inline-flex;align-items:center;min-height:44px;box-sizing:border-box;");
  });

  it("gives the footer's links 44 px, their rows without a gap between them", () => {
    expect(CSS).toContain(".social .pair a{display:inline-flex;align-items:center;min-height:44px}.social,.social .pair{row-gap:0}");
  });
});
