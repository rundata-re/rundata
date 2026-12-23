import { describe, expect, it } from "vitest";
import { CSS } from "../src/web/style.js";
import { traficPage } from "../src/web/trafic.js";

// A lead (p.lead) set in a card takes the page's grey: the band's light grey, made for the night blue, read 1.75:1 on a white
// card (« Les retards des bus se chargent » on /trafic, light theme).

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const dark = CSS.slice(CSS.indexOf(":root[data-theme=dark]{"));
const token = (css: string, name: string) => {
  const v = css.match(new RegExp(`--${name}:(#[0-9a-f]{3}|#[0-9a-f]{6})[;}]`))![1];
  return v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join("")}` : v;
};

describe("a lead in a card", () => {
  it("/trafic puts its loading lead in a white card", () => {
    expect(traficPage("https://rundata.re", null, new Date("2026-12-23T08:00:00Z"))).toContain(`<div class="card"><p class="lead">Les retards des bus`);
  });

  it("takes the page's grey, its bold the page's ink, at the weight of .lead alone", () => {
    expect(CSS).toContain(":where(.card:not(.mapcard)) .lead{color:var(--muted)}");
    expect(CSS).toContain(":where(.card:not(.mapcard)) .lead b{color:var(--ink)}");
    // After .lead and .lead b, so it wins over them; the volcano's red card, more specific, keeps its white lead.
    expect(CSS.indexOf(":where(.card:not(.mapcard)) .lead{")).toBeGreaterThan(CSS.indexOf(".lead{font-size:1.14rem;color:var(--on-night-muted)"));
    expect(CSS.indexOf(":where(.card:not(.mapcard)) .lead b{")).toBeGreaterThan(CSS.indexOf(".lead b{color:var(--on-night)}"));
    expect(CSS).toContain(".volcan-une .lead,.volcan-une .lead b{color:#fff}");
  });

  it("leaves the volcano's red card its white lead and its white bold (« Suivre en direct → » on the home page)", () => {
    // The last rule of each weight wins: the red card's, more specific than the card's grey, and after it.
    const red = CSS.indexOf(".volcan-une .lead,.volcan-une .lead b{color:#fff}");
    expect(red).toBeGreaterThan(CSS.indexOf(":where(.card:not(.mapcard)) .lead b{"));
    expect(CSS.slice(red + 1)).not.toMatch(/\.volcan-une \.lead b\{color:(?!#fff)/);
    expect(ratio("#ffffff", "#8c2410")).toBeGreaterThan(7);
  });

  it("reads over 4.5:1 on the card in both themes, where the band's grey read 1.75:1", () => {
    expect(ratio(token(CSS, "on-night-muted"), token(CSS, "surface"))).toBeLessThan(2);
    expect(ratio(token(CSS, "muted"), token(CSS, "surface"))).toBeGreaterThan(4.5);
    expect(ratio(token(dark, "muted"), token(dark, "surface"))).toBeGreaterThan(4.5);
  });
});
