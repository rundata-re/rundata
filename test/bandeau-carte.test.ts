import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";
import { seaPage } from "../src/web/mer-page.js";

// A white card in the night band (the beaches' webcams at the top of /mer, the form of /terrain) took the band's light
// text and white links: 1.0 to 1.1:1 in the light theme (22/12/2026). Its text is the page's ink, its links and notes
// the page's, on the card's surface. The translucent map cards of the band keep the band's colours.
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const light = CSS.slice(CSS.indexOf(":root{--bg:"), CSS.indexOf("}", CSS.indexOf(":root{--bg:")));
/** A colour of the light theme, as #rrggbb (« #fff » written short). */
const token = (name: string) => {
  const v = light.match(new RegExp(`--${name}:(#[0-9a-f]{6}|#[0-9a-f]{3})[;}]`))![1];
  return v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join("")}` : v;
};
/** The value of `prop` in the last rule of exactly this selector that sets it. */
const rule = (selector: string, prop: string) => {
  const all = [...CSS.matchAll(new RegExp(`(?:^|[}\\n])${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\{([^}]*)\\}`, "g"))];
  return all.map((m) => m[1].match(new RegExp(`(?:^|;)${prop}:([^;]+)`))?.[1]).filter(Boolean).at(-1);
};

describe("a white card in the band", () => {
  it("takes the page's ink, links and notes, readable on its surface in the light theme", () => {
    expect(rule(".card", "background")).toBe("var(--surface)");
    expect(rule(".band a", "color")).toBe("#fff");
    expect(rule(".band .card:not(.mapcard)", "color")).toBe("var(--ink)");
    expect(rule(".band .card:not(.mapcard) a", "color")).toBe("var(--link)");
    expect(rule(".band .card:not(.mapcard) .note", "color")).toBe("var(--muted)");
    for (const t of ["ink", "link", "muted"]) expect(ratio(token(t), token("surface")), t).toBeGreaterThanOrEqual(4.5);
    // The rules come after the band's own, which they must outweigh.
    expect(CSS.indexOf(".band .card:not(.mapcard){")).toBeGreaterThan(CSS.indexOf(".band a{color:#fff}"));
    expect(CSS.indexOf(".band .card:not(.mapcard) .note{")).toBeGreaterThan(CSS.indexOf(".band .note{"));
  });

  it("is what the beaches' webcams of /mer are, in the band: four beaches a row, two below 40rem, 44 px buttons, the player's box 16:9 and 34rem at most, opened on the click", () => {
    const html = seaPage("https://rundata.re", null, new Date("2026-12-22T06:00:00Z"));
    const band = html.slice(html.indexOf('<div class="band'), html.indexOf('id="h-plages"'));
    expect(band).toContain('<section class="card webcams" aria-labelledby="h-webcams">');
    expect(rule(".vs-plages", "grid-template-columns")).toBe("repeat(4,minmax(0,1fr))");
    expect(CSS).toContain("@media (max-width:40rem){.vs-plages{grid-template-columns:repeat(2,minmax(0,1fr))}}");
    expect(rule(".vs-plages button", "min-height")).toBe("44px");
    expect(rule(".vs-row .btn", "min-height")).toBe("44px");
    expect(rule(".vs-box", "aspect-ratio")).toBe("16/9");
    expect(rule(".vs-box", "max-width")).toBe("34rem");
    expect(rule(".vs-box[hidden]", "display")).toBe("none");
    // The beach chosen on the yellow, above the band's white-card colours.
    expect(rule(".card.webcams .vs-plages button[aria-pressed=true]", "color")).toBe("var(--sun-ink)");
    expect(ratio(token("sun-ink"), token("sun"))).toBeGreaterThanOrEqual(4.5);
  });
});
