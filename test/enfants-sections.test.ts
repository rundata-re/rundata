import { describe, expect, it } from "vitest";
import { enfantsCommunePage, enfantsPage } from "../src/web/enfants.js";
import { pageOf } from "../src/web/places.js";
import { CSS } from "../src/web/style.js";

// The gap between two sections is .corps's, a grid: it reaches its own children only. On /enfants and /enfants/<commune>, a
// <div> around the sections (for the script) left them 0 px apart, each title against the card above it.

const O = "https://rundata.re";
const NOW = new Date("2027-01-02T05:00:00Z");

/** The tags of the children of `<div id=…>`, in order. */
function children(html: string, id: string): string[] {
  const out: string[] = [];
  let depth = 0;
  for (const [, close, name] of html.slice(html.indexOf(`<div id="${id}"`)).matchAll(/<(\/?)(div|section|p|form)\b[^>]*>/g)) {
    if (close) { if (--depth === 0) return out; }
    else if (depth++ === 1) out.push(name);
  }
  throw new Error(`#${id} never closed`);
}

describe("the sections of the children's pages", () => {
  it("take the gap of .corps, through the <div> of their script", () => {
    expect(CSS).toMatch(/\.corps\{display:grid;gap:/);
    expect(CSS).toContain("#enf,#enfc{display:contents}");
  });

  it("/enfants: one block per section, the filter kept with the first one", () => {
    expect(children(enfantsPage(O, null, NOW), "enf")).toEqual(["div", "section", "section", "section", "section"]);
  });

  it("/enfants/<commune>: the link and the notes of the end in one block", () => {
    expect(children(enfantsCommunePage(O, pageOf("cilaos")!, null, NOW), "enfc")).toEqual(["section", "section", "section", "div"]);
    expect(children(enfantsCommunePage(O, pageOf("saint-denis")!, null, NOW), "enfc")).toEqual(["section", "section", "section", "section", "div"]);
  });

  it("/enfants/<commune>: the cards of the kinds of places have a gap, and only there", () => {
    // The schools' page has an #ecl too, a grid already (.zones): the rule names the children's page.
    expect(CSS.match(/[^}/]*#ecl\{[^}]*\}/g)).toEqual(["#enfc #ecl{display:grid;grid-template-columns:minmax(0,1fr);gap:1rem}"]);
    const cilaos = enfantsCommunePage(O, pageOf("cilaos")!, null, NOW);
    expect(new Set(children(cilaos, "ecl"))).toEqual(new Set(["div"]));
    // A kind hidden by the filter leaves no gap: out of the grid.
    expect(CSS).toContain("[hidden]{display:none!important}");
  });
});
