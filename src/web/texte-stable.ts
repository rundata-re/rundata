/**
 * The stable text of a head page (/coupures-eau, /bus, /sentiers, /meteo, /carburants, /secheresse, the communes):
 * « Comment lire cette page », then « Questions fréquentes », after the page's data. The validated words
 * (wording validated on 14/11/2026): how to read the page, where each figure comes from and how often it is
 * read, what rundata.re brings together that no source shows alone, and the questions people ask, with their answer.
 * The figures in it (how many distributors, networks, trails) come from the data at render: a sentence whose figure is
 * missing is left out whole, never written with a gap.
 */
import { brut, html } from "./html.js";

/** A question and its answer, the answer in HTML (a link to another page); the JSON-LD gets its text. */
export interface Faq { q: string; a: string; /** The heading's id, where a link leads to it. */ id?: string; /** A note under the answer (when it was checked), not in the JSON-LD. */ note?: string }

const ENTITES: Record<string, string> = { nbsp: " ", "#160": " ", amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };

/**
 * Some HTML without its tags: removed again until none is left (« <scr<script>ipt> » leaves no tag behind), then without
 * any < or > left alone. Its entities stay as they are.
 */
export function sansBalises(html: string): string {
  let s = html;
  let avant: string;
  do {
    avant = s;
    s = s.replace(/<[^<>]*>/g, "");
  } while (s !== avant);
  return s.replace(/[<>]/g, "");
}

/**
 * The text of some HTML, as the FAQ's JSON-LD says it: without its tags, its entities read in one pass (« &amp;lt; »
 * stays « &lt; »), and without any < or > left, which an answer never needs.
 */
const texte = (html: string) =>
  sansBalises(html)
    .replace(/&(nbsp|#160|amp|lt|gt|quot|#39);/g, (_, e: string) => ENTITES[e])
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The two sections: `lire`, the HTML of « Comment lire cette page », then the questions, each an <h3> and its answer.
 * `plie`: each section folded under its title, its words still in the page (a page whose data comes first: /meteo,
 * the UX review of 23/12/2026); a link to one of its titles or questions opens it (meteo-carte.ts LISTE_STATIONS_JS).
 */
export function texteStable(lire: string, faq: Faq[], plie = false): string {
  // `lire`, each answer and each note are HTML the site writes, their texts escaped where they are built.
  const lireCard = html`<div class="card lire">${brut(lire)}</div>`;
  const faqCard = html`<div class="card faq">${faq.map((f) => html`<h3${f.id ? html` id="${f.id}"` : ""}>${f.q}</h3><p>${brut(f.a)}</p>${f.note ? html`<p class="note">${brut(f.note)}</p>` : ""}`)}</div>`;
  if (plie) {
    return html`<section aria-labelledby="h-lire">
  <details class="pli"><summary><h2 id="h-lire">Comment lire cette page</h2></summary>${lireCard}</details>
</section>
<section aria-labelledby="h-faq">
  <details class="pli"><summary><h2 id="h-faq">Questions fréquentes</h2></summary>${faqCard}</details>
</section>`.texte;
  }
  return html`<section aria-labelledby="h-lire">
  <div class="sec-h"><h2 id="h-lire">Comment lire cette page</h2></div>
  ${lireCard}
</section>
<section aria-labelledby="h-faq">
  <div class="sec-h"><h2 id="h-faq">Questions fréquentes</h2></div>
  ${faqCard}
</section>`.texte;
}

/** The FAQPage of schema.org for the same questions, saying only what the page says. */
export function faqPage(faq: Faq[]): object {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: texte(f.a) } })),
  };
}

/** A paragraph, and a sentence that is said only with its figure: "" when the figure is missing. */
