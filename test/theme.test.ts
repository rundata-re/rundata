import { describe, expect, it } from "vitest";
import { homePage } from "../src/web/home.js";
import { estDeclare } from "../src/web/scripts-declares.js";
import { CSS } from "../src/web/style.js";
import { sombre, SOMBRE_JS, TETE_SCRIPT, THEME_SCRIPT } from "../src/web/theme.js";

// The light / dark switch (the user, 02/12/2026): by default the phone's setting, a choice kept, set before the first
// paint, and every dark rule of the sheet applied by the choice as well as by the phone.
const ORIGIN = "https://rundata.re";
const NOW = new Date("2026-12-03T04:00:00Z");

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const light = CSS.slice(CSS.indexOf(":root{--bg:"), CSS.indexOf("}", CSS.indexOf(":root{--bg:")));
const token = (name: string) => light.match(new RegExp(`--${name}:(#[0-9a-f]{6})[;}]`))![1];

/** Every « @media (prefers-color-scheme:dark){…} » of `css`, with its content. */
const darkBlocks = (css: string) => {
  const out: string[] = [];
  const open = "@media (prefers-color-scheme:dark){";
  for (let at = css.indexOf(open); at >= 0; at = css.indexOf(open, at + 1)) {
    let depth = 1;
    let i = at + open.length;
    for (; i < css.length && depth; i++) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
    out.push(css.slice(at + open.length, i - 1));
  }
  return out;
};

/** A page's scripts run in a small stand-in for the browser: the phone's setting, the storage and <html>. */
function browser(phoneDark: boolean, kept: string | null) {
  const store = new Map<string, string>(kept ? [["theme", kept]] : []);
  const dataset: Record<string, string> = {};
  const attrs = new Map<string, string>();
  const heard: string[] = [];
  let click: () => void = () => {};
  const button = { setAttribute: (k: string, v: string) => attrs.set(k, v), addEventListener: (_: string, f: () => void) => (click = f) };
  const document = {
    documentElement: { dataset },
    querySelector: (s: string) => (s === "button.theme" ? button : null),
    dispatchEvent: (e: { type: string }) => heard.push(e.type),
  };
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  const matchMedia = () => ({ matches: phoneDark, addEventListener: () => {} });
  const run = (code: string) => new Function("document", "localStorage", "matchMedia", "Event", code)(document, localStorage, matchMedia, class { constructor(public type: string) {} });
  const dark = () => new Function("document", "matchMedia", `return ${SOMBRE_JS}`)(document, matchMedia) as boolean;
  return { run, dark, store, dataset, attrs, heard, click: () => click() };
}

describe("sombre(): a dark rule for the phone's setting and for the choice", () => {
  it("writes each rule twice, :root with the attribute, the others under :where() so that they keep their weight", () => {
    expect(sombre(":root{--bg:#000}.a .b,.c:is(.d,.e){color:red}")).toBe(
      "@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#000}" +
        ":where(:root:not([data-theme=light])) .a .b,:where(:root:not([data-theme=light])) .c:is(.d,.e){color:red}}" +
        ":root[data-theme=dark]{--bg:#000}:where(:root[data-theme=dark]) .a .b,:where(:root[data-theme=dark]) .c:is(.d,.e){color:red}",
    );
  });

  it("refuses what it cannot rewrite: an at-rule inside, or text outside a rule", () => {
    expect(() => sombre("@media (min-width:1px){.a{color:red}}")).toThrow();
    expect(() => sombre(".a{color:red} stray")).toThrow();
  });

  it("leaves no dark rule of the site's sheet to the phone alone: each one gives way to the light theme picked", () => {
    const blocks = darkBlocks(CSS);
    expect(blocks.length).toBeGreaterThan(5);
    for (const block of blocks) {
      for (const rule of block.split("}").filter((r) => r.includes("{"))) {
        for (const sel of rule.slice(0, rule.indexOf("{")).split(/,(?![^(]*\))/)) {
          expect(sel.trim(), block.slice(0, 80)).toMatch(/^(:root:not\(\[data-theme=light\]\)|:where\(:root:not\(\[data-theme=light\]\)\))/);
        }
      }
    }
    // The dark palette itself, under the choice too.
    expect(CSS).toContain(":root[data-theme=dark]{--bg:#08121d;");
  });
});

describe("the switch « Thème sombre »", () => {
  const html = homePage(ORIGIN, null, NOW);

  it("sets the kept choice in the head, before the stylesheet: no other theme shown for a moment", () => {
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head.indexOf(`<script>${TETE_SCRIPT}</script>`)).toBeGreaterThan(0);
    expect(head.indexOf(`<script>${TETE_SCRIPT}</script>`)).toBeLessThan(head.indexOf('<link rel="stylesheet"'));
    expect(estDeclare(TETE_SCRIPT)).toBe(true);
  });

  it("is at the top of the menu, after « Donner un avis », a switch named by its visible words, and its script is in the page", () => {
    const sheet = html.slice(html.indexOf('<nav class="sheet"'));
    expect(sheet).toMatch(/^<nav class="sheet" aria-label="Catégories"><div class="wrap">\n\s*<p><a class="sheet-app sheet-avis" href="#avis">Donner un avis →<\/a><\/p>\n\s*<p class="theme-l"><button type="button" class="theme" role="switch" aria-checked="false"><span class="lune"><svg [^>]*aria-hidden="true"[^>]*>.*?<\/svg><\/span>Thème sombre<span class="sw" aria-hidden="true"><\/span><\/button><\/p>/);
    expect(html).toContain(THEME_SCRIPT);
    // Drawn only where scripts run, 44 px tall to the touch.
    expect(CSS).toContain(".theme-l{display:none}:root[data-script] .theme-l{display:block}");
    expect(CSS).toMatch(/\.theme\{[^}]*min-height:44px/);
  });

  it("follows the phone by default, and the head keeps a choice it finds", () => {
    for (const phoneDark of [false, true]) {
      const b = browser(phoneDark, null);
      b.run(TETE_SCRIPT);
      expect(b.dataset).toEqual({ script: "" });
      expect(b.dark()).toBe(phoneDark);
    }
    const b = browser(false, "dark");
    b.run(TETE_SCRIPT);
    expect(b.dataset).toEqual({ script: "", theme: "dark" });
    expect(b.dark()).toBe(true);
    const odd = browser(true, "violet");
    odd.run(TETE_SCRIPT);
    expect(odd.dataset.theme).toBeUndefined();
  });

  it("switches, keeps the choice, tells the maps, and back to the phone's setting drops it", () => {
    const b = browser(false, null);
    b.run(TETE_SCRIPT);
    b.run(THEME_SCRIPT);
    expect(b.attrs.get("aria-checked")).toBe("false");
    b.click();
    expect([b.dataset.theme, b.store.get("theme"), b.attrs.get("aria-checked"), b.heard]).toEqual(["dark", "dark", "true", ["theme"]]);
    b.click();
    expect([b.dataset.theme, b.store.has("theme"), b.attrs.get("aria-checked")]).toEqual([undefined, false, "false"]);
    const night = browser(true, null);
    night.run(THEME_SCRIPT);
    expect(night.attrs.get("aria-checked")).toBe("true");
    night.click();
    expect([night.dataset.theme, night.store.get("theme"), night.attrs.get("aria-checked")]).toEqual(["light", "light", "false"]);
  });
});

describe("the light theme", () => {
  it("reads over 4.5:1: the text, the grey, the links and the sections' kicker, on the page and on a card", () => {
    for (const ground of [token("bg"), token("surface-2"), "#ffffff"]) {
      for (const ink of ["ink", "muted", "link", "accent"]) expect(ratio(token(ink), ground), `${ink} sur ${ground}`).toBeGreaterThan(4.5);
    }
    expect(CSS).toContain(".eyebrow{font-size:.8rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}");
  });

  it("keeps orange and red to the alerts: the weather's and the sport's colour are a blue and a violet, the dark theme's unchanged", () => {
    expect(CSS).toContain(".k-meteo{--k:#339af0}.k-sport{--k:#845ef7}");
    expect(CSS).toContain(":where(:root[data-theme=dark]) .k-meteo{--k:#ff9f43}:where(:root[data-theme=dark]) .k-sport{--k:#ffa94d}");
    expect(CSS).toContain(":where(:root[data-theme=dark]) .eyebrow{color:var(--lave)}");
  });

  it("gives a tile without a section colour its background and its border", () => {
    expect(CSS).toContain("background:linear-gradient(155deg,color-mix(in srgb,var(--k,var(--line)) 13%,var(--surface)) 0%,var(--surface) 58%);");
    expect(CSS).toContain("border:1px solid color-mix(in srgb,var(--k,var(--line)) 22%,var(--line));");
  });
});

describe("the « Prévision » label", () => {
  it("is blue in the light theme, a note and not an alert, readable over 4.5:1; the dark theme and the alerts keep their red", () => {
    const html = homePage(ORIGIN, null, NOW);
    expect(html).toContain('<span class="badge p">Prévision</span>');
    expect(CSS).toContain(".badge.p{background:color-mix(in srgb,var(--accent) 10%,var(--surface));color:var(--accent);border:1px solid color-mix(in srgb,var(--accent) 30%,var(--surface))}");
    expect(CSS).toContain(":where(:root[data-theme=dark]) .badge.p{background:var(--warn-bg);color:var(--lave);border:0}");
    // The background, 10 % of the accent in the white of the cards (--surface:#fff), against the accent.
    const mix = (a: string, b: string, t: number) =>
      "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, "0")).join("");
    expect(ratio(token("accent"), mix(token("accent"), "#ffffff", 0.1))).toBeGreaterThan(4.5);
    // The other labels (cancelled, closed) stay red.
    expect(CSS).toMatch(/\.badge\{[^}]*background:var\(--warn-bg\);color:var\(--lave\)/);
  });
});
