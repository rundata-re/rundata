import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";
import { LIENS_SORTIR } from "../src/web/categories.js";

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

  it("keeps /secheresse's order number, /mer's reefs, /meteo's map tabs and a place's forecast days on the screen", () => {
    expect(CSS).toContain(".now>*{min-width:0;max-width:100%}.card .card{padding:.4rem}.reefs li{grid-template-columns:minmax(0,1fr);padding:.5rem}");
    expect(CSS).toContain(".wxbar>.aqtabs{flex-wrap:wrap;min-width:0;max-width:100%}.days{grid-auto-columns:minmax(min(10.5rem,100%),1fr)}");
  });

  it("puts /emploi's offers on one column and lets a commune's folded titles wrap", () => {
    expect(CSS).toContain(".rows.eau li{grid-template-columns:minmax(0,1fr)}.rows.eau .du{max-width:none;text-align:left}.cplie>summary .nw{white-space:normal}");
  });

  it("thins /electricite's chart axis: one hour in two (in four at 320 px), one graduation in three from the top, its unit under it", () => {
    expect(CSS).toContain(".ech-p{margin-left:2rem;margin-right:1rem}.ech-p :is(.cy,.cx){font-size:.75rem}.ech-p .cy[data-u]::after{content:attr(data-u);display:block}");
    expect(CSS).toContain(".ech-p .cx:nth-child(even of .cx),.ech-p .cy:not(:nth-last-child(3n+1 of .cy)){display:none}");
    expect(CSS).toContain("@media (max-width:10.5rem){.ech-p .cx:not(:nth-child(4n+1 of .cx)){display:none}");
    // After the chart's own rules, which they adjust.
    expect(CSS.indexOf(".ech-p{margin-left:2rem")).toBeGreaterThan(CSS.indexOf(".ech-p{position:relative;margin:.6rem 0 1.9rem 3.1rem}"));
  });

  it("narrows the « Votre IA » titles and /electricite's sector titles at 320 px only, so that no word is cut nor sticks out", () => {
    const at320 = CSS.slice(CSS.indexOf("@media (max-width:10.5rem){"));
    expect(at320).toMatch(/^@media \(max-width:10\.5rem\)\{[^@]*\.cta>h2\{font-size:1\.4rem\}\.fil-l h3\{font-size:\.9rem\}\}@container page \(max-width:10\.5rem\)\{/);
    // After /electricite's own rule, which it adjusts.
    expect(CSS.indexOf(".fil-l h3{font-size:.9rem}")).toBeGreaterThan(CSS.indexOf(".fil-l h3{display:flex"));
  });

  it("keeps « Ce week-end → » whole, never cut at its hyphen, and a little smaller on a narrow screen to stay in its tile", () => {
    expect(LIENS_SORTIR).toContain('<a href="/evenements/ce-week-end" class="lien-entier">');
    expect(CSS).toContain(".lien-entier{white-space:nowrap}");
    expect(CSS).toMatch(/@media \(max-width:12\.5rem\)\{[^@]*\.lien-entier\{font-size:\.85em\}/);
  });

  it("makes « Ce week-end → » smaller on a 320 px phone at the text's own size too, and only there", () => {
    const regle = "@media (max-width:340px){@container page (min-width:19.5rem){.lien-entier{font-size:min(.85em,.85rem)}}}";
    expect(CSS.split(regle)).toHaveLength(2);
    // No twin in rem: it would reach a 390 px phone with larger text.
    expect(CSS.split(".lien-entier{font-size:min(")).toHaveLength(2);
  });
});
