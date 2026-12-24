import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";

// At 390 px, the first figure of a page came about 450 px down: the breadcrumb, a pill in capitals in its frame, often on
// two lines, a title of two to four lines, a sentence in bold (UX review, 23/12/2026).
const TEL = "@media (max-width:47.99rem){.crumbs{padding-top:1.2rem}";

describe("the page's head on a phone", () => {
  const tel = CSS.slice(CSS.indexOf(TEL), CSS.indexOf("}}", CSS.indexOf(TEL)) + 2);

  it("makes the pill one plain line under the breadcrumb, without its capitals or its frame, in the bright colour of the night", () => {
    expect(CSS).toContain(TEL);
    expect(tel).toContain(".pitch>.pill{background:none;border:0;padding:0;border-radius:0;text-transform:none;letter-spacing:0;font-size:.88rem;font-weight:600;color:var(--on-night)}");
  });

  it("does not break an address of the pill after its dot, which the line now just holds", () => {
    // /trafic at 375 and 390 px: « … : infotrafic. » then « re » alone on the next line, through the <wbr> after the dot.
    expect(tel).toContain(".pitch>.pill wbr{display:none}");
  });

  it("leaves less space around the title, a little smaller, and the sentence under it no longer in bold", () => {
    expect(tel).toContain(".intro{padding-block-start:.5rem;gap:1.6rem}.pitch{gap:.75rem}");
    expect(tel).toContain(".pitch>h1{font-size:clamp(1.9rem,8.4vw,2.2rem)}.pitch>.hook{font-size:1rem;font-weight:500;margin-top:-.3rem}");
  });

  it("comes after the rules it narrows, so that it wins on a phone and leaves the wide screens as they were", () => {
    const at = CSS.indexOf(TEL);
    for (const base of [".crumbs{font-size:.88rem;", ".pill{display:inline-block;", ".pitch{display:grid;gap:1.1rem;", ".hook{font-size:1.08rem;", ".intro{display:grid;gap:2.2rem;"]) {
      expect(CSS.indexOf(base), base).toBeGreaterThan(-1);
      expect(CSS.indexOf(base), base).toBeLessThan(at);
    }
  });
});
