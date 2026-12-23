import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";

// At 390 px, a pill with an acronym or an address in it stood as columns side by side (« ANALYSES DE L' | ARS · DU 06/10 AU
// 03/12 » on /eau, « … DÉCHÈTERIES DU | TCO | ET DE LA CASUD » on /decheteries, « … TRAVAUX : | INFO-TRAFIC.RE » on /trafic):
// as an inline-flex, each piece of text, each <abbr> and each piece of a cut address was a box of its own.

describe("a pill", () => {
  it("is one run of text, never a flex box", () => {
    // The first rule of .pill itself, not one of a descendant (.pill>.dot) nor of the zoom.
    const pill = CSS.match(/(?:^|[}\s])\.pill\{([^}]*)\}/)?.[1] ?? "";
    expect(pill).toContain("display:inline-block");
    expect(CSS).not.toMatch(/\.pill\{[^}]*(?:inline-flex|display:flex|flex-wrap|gap:)/);
  });

  it("keeps its dot on the first line, before the text, as a box of the line", () => {
    expect(CSS).toContain(".pill>.dot{display:inline-block;vertical-align:.08em;margin-right:.45rem}");
  });

  it("is no longer given the screen reader's space between flex boxes: its own spaces are read", () => {
    const lecteur = CSS.slice(CSS.indexOf(":where(.rows li"), CSS.indexOf('{content:""/"\\\\a0"}'));
    expect(lecteur).toContain(".wxmap .lgs)>:not(");
    expect(lecteur).not.toContain(".pill)>:not(");
  });
});
