/**
 * The light or dark theme, picked by a switch in the menu of every page (the user, 02/12/2026). By default the site follows the
 * phone's setting (prefers-color-scheme); a choice that differs from it is kept in the browser (localStorage « theme »)
 * and set as <html data-theme="light|dark"> by a script in the head, before the first paint, so that a page never shows
 * the other theme for a moment. A choice equal to the phone's is dropped: the site then follows the phone again.
 */

/** Where the choice is kept in the browser. */
export const THEME_CLE = "theme";

/** Whether the page is dark, in the pages' scripts: the choice when there is one, else the phone's setting. */
export const SOMBRE_JS =
  '(document.documentElement.dataset.theme?document.documentElement.dataset.theme==="dark":matchMedia("(prefers-color-scheme: dark)").matches)';

/**
 * In the head, before the stylesheet: the kept choice on <html>, and data-script, which shows the switch (a switch that
 * cannot work is not drawn without scripts). A browser that refuses the storage follows the phone.
 */
export const TETE_SCRIPT = `(()=>{const r=document.documentElement;r.dataset.script="";try{const t=localStorage.getItem("${THEME_CLE}");if(t==="light"||t==="dark")r.dataset.theme=t}catch(e){}})()`;

/**
 * The switch « Thème sombre », in the menu of every page, after « Donner un avis »: on while the page is dark. A click sets the other theme,
 * keeps it, and tells the pages' drawings (the weather maps' canvases) with a « theme » event on the document.
 */
export const THEME_SCRIPT = `(()=>{const b=document.querySelector("button.theme");if(!b)return;const r=document.documentElement,m=matchMedia("(prefers-color-scheme: dark)"),` +
  `dark=()=>${SOMBRE_JS},show=()=>b.setAttribute("aria-checked",String(dark()));show();m.addEventListener("change",show);` +
  `b.addEventListener("click",()=>{const t=dark()?"light":"dark";if((t==="dark")===m.matches){delete r.dataset.theme;try{localStorage.removeItem("${THEME_CLE}")}catch(e){}}` +
  `else{r.dataset.theme=t;try{localStorage.setItem("${THEME_CLE}",t)}catch(e){}}show();document.dispatchEvent(new Event("theme"))})})()`;

/** The two selectors under which a dark rule applies: the phone is dark and no light theme was picked, or the dark one was. */
const SUR_TEL = ":root:not([data-theme=light])";
const CHOISI = ":root[data-theme=dark]";

/** `liste` split at its commas outside brackets: the selectors of one rule. */
const selecteurs = (liste: string) => {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < liste.length; i++) {
    const c = liste[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      out.push(liste.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(liste.slice(from).trim());
  return out;
};

/**
 * One selector under `racine`. « :root » itself takes the attribute (its rules, the dark palette, outweigh the light
 * one's :root); any other selector is put under :where(racine), so that it keeps its own specificity and the cascade
 * order it had inside the media query.
 */
const sous = (racine: string, s: string) => (s.startsWith(":root") ? racine + s.slice(":root".length) : `:where(${racine}) ${s}`);

/**
 * Dark-theme rules (« sel{…} » one after the other, no at-rule inside), written for both cases: inside the phone's
 * dark media query unless the light theme was picked, and when the dark one was.
 */
export function sombre(regles: string): string {
  const rules: [string, string][] = [];
  let at = 0;
  while (at < regles.length) {
    const open = regles.indexOf("{", at);
    if (open < 0) {
      if (regles.slice(at).trim()) throw new Error(`sombre() : texte hors règle « ${regles.slice(at, at + 40)} »`);
      break;
    }
    const close = regles.indexOf("}", open);
    const body = regles.slice(open + 1, close);
    if (close < 0 || body.includes("{")) throw new Error(`sombre() : règle imbriquée ou non fermée « ${regles.slice(at, at + 40)} »`);
    rules.push([regles.slice(at, open).trim(), body]);
    at = close + 1;
  }
  const write = (racine: string) => rules.map(([sel, body]) => `${selecteurs(sel).map((s) => sous(racine, s)).join(",")}{${body}}`).join("");
  return `@media (prefers-color-scheme:dark){${write(SUR_TEL)}}${write(CHOISI)}`;
}
