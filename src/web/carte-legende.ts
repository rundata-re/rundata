/**
 * The legend of a map of points on the island (the brand charter of the maps, 31/10/2026): under the map, each mark
 * drawn as on the map then what it means, in the secondary text's colour, never a coloured word; then on a line of its
 * own the nature, source and time of what the map shows (« Mesure de …, la plus récente à HH:MM »).
 */
import { brut, html, type Html } from "./html.js";

/** A count, which is neither good nor bad: the night's colour, on every map that counts (/enfants, /defibrillateurs). */
export const COUNT_COLOR = "#14202b";

/**
 * The discs that hold a figure in white (/bornes, /velos, /eau): each colour over 4.5:1 under its white figure (WCAG 1.4.3),
 * the same in both themes, since a disc keeps its colour on the map. They are the site's colours already chosen for the site:
 * the green of « ouvert » and « bonne » (--vert of the light theme, 5.73:1), the grey of « pas de vigilance » (--vg0, 5.46:1),
 * the orange of an average water (--q-moyenne of the light theme, 5.18:1). Before (24/11/2026): #2b8a3e 4.37:1, #868e96
 * 3.32:1, #e8590c 3.58:1.
 */
export const ROND = { vert: "#237534", gris: "#5f6b75", orange: "#c2410c" } as const;

/** A mark as the map draws it (map.ts, marker()): a disc, a pill, a hollow ring (nothing lately), the hot spot's triangle, a venue's small point, or a
 * commune's colour on a map of zones (`aplat`: /secheresse, /coupures-eau, /velos). */
export interface Cle {
  forme: "rond" | "pastille" | "anneau" | "triangle" | "point" | "aplat";
  couleur: string;
  /** What the mark holds: a count, a value, a symbol (« ✓ », « × »). */
  texte?: string;
  /** The figure's colour, when white would not read on `couleur` (as on the map, marker()'s `ink`). */
  encre?: string;
  /** Drawn 1.4 times bigger, edged thick in white, as on the map (marker()'s `big`). */
  grand?: boolean;
  /** What it means. */
  dit: string;
}

const svg = (box: string, shape: Html, texte?: string, grand = false, encre?: string) =>
  html`<svg viewBox="${box}"${grand ? brut(' class="gr"') : ""} aria-hidden="true">${shape}${texte ? grand ? html`<text y="15" style="font-size:42px">${texte}</text>` : html`<text y="11"${encre ? html` style="fill:${encre}"` : ""}>${texte}</text>` : ""}</svg>`;

function mark(c: Cle): Html {
  switch (c.forme) {
    case "pastille":
      return svg("-68 -30 136 60", html`<rect x="-64" y="-24" width="128" height="48" rx="24" fill="${c.couleur}"/>`, c.texte, false, c.encre);
    case "anneau":
      return svg("-37 -37 74 74", html`<circle r="22" fill="none" stroke="${c.couleur}" stroke-width="6"/>`);
    case "point":
      return svg("-37 -37 74 74", html`<circle r="17" fill="${c.couleur}" style="paint-order:stroke"/>`);
    case "aplat":
      // In a style, so that a colour of the theme (var(--zone-on), var(--land)) reads as on the map.
      return svg("-37 -37 74 74", html`<rect x="-30" y="-30" width="60" height="60" rx="8" style="fill:${c.couleur}"/>`);
    case "triangle":
      return svg("-40 -42 80 80", html`<path d="M0 -36L35 28H-35Z" fill="${c.couleur}"/>`);
    default:
      return c.grand
        ? svg("-53 -53 106 106", html`<circle r="48" fill="${c.couleur}" stroke="#fff" stroke-width="9"/>`, c.texte, true)
        : svg("-37 -37 74 74", html`<circle r="34" fill="${c.couleur}"/>`, c.texte);
  }
}

/** The legend's two parts: the marks, then `ligne` (HTML: it may hold a link). */
/**
 * A space for screen readers at the end of a key's words: the keys are boxes of a flex, where the space between them in
 * the HTML is dropped (TalkBack read « bonnemoyennemauvaise », 24/11/2026). Out of the flow, so the gap stays the same.
 */
export const ESPACE_LU = html`<span class="sr">\u00a0</span>`.texte;

// `ligne` is HTML already escaped by the page that gives it; ESPACE_LU is the site's.
export const legende = (cles: Cle[], ligne?: string): string =>
  html`${cles.length ? html`<span class="mlg">${cles.map((c, i) => html`${i ? " " : ""}<span>${mark(c)}${c.dit}${brut(ESPACE_LU)}</span>`)}</span>` : ""}${
    ligne ? html`${cles.length ? " " : ""}<span class="mls">${brut(ligne)}</span>` : ""}`.texte;

/** Its style, in the page's sheet. At 1.6 rem, a disc's figures are 11 px high, a pill's 13 px. */
export const LEGENDE_CSS = `.mlg{display:flex;flex-wrap:wrap;gap:.3rem .9rem;margin-bottom:.35rem}.mlg>span{display:inline-flex;align-items:center;gap:.4rem}` +
  `.mlg svg{height:1.6rem;width:auto;flex:none;overflow:visible}.mlg svg.gr{height:2.3rem}.mlg circle:not([stroke]),.mlg rect,.mlg path{stroke:#fff;stroke-width:5}` +
  `.mlg text{fill:#fff;font:700 30px system-ui,sans-serif;text-anchor:middle}.mls{display:block}`;
