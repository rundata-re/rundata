/**
 * /collecte and /collecte/<commune>: the day each street's bins are collected in the West and the East (vie/collecte.ts), in
 * the validated words. The streets are grouped by calendar, the rhythm said once per group; a search box shows the
 * line of the streets typed. Built from the bundled calendars and the day: no source is read.
 */
import * as tco from "../providers/tco-communiques.js";
import { TCO_UNREAD } from "../tools/collecte.js";
import * as col from "../vie/collecte.js";
import { a, de, nombre } from "../tools/format.js";
import { insecables } from "../typographie.js";
import type { Alerte } from "./data.js";
import { connectorCta, crumbBar, crumbs, lienNom, webPage } from "./domains.js";
import { brut, echappe as esc, href as lienSur, html, type Html } from "./html.js";

/**
 * A sentence whose commune names keep their article glued (« pour La\u00a0Plaine-des-Palmistes », notYet()): the rest of the
 * name in a <span>, with what ends it, so that Chrome hyphenates it again and puts nothing alone after it (see below).
 */
const glued = (s: string) => brut(esc(s).replace(/\b(Le|La|Les)\u00a0([^\s,.:;]+[,.]?)/g, "$1\u00a0<span>$2</span>"));
import { cityLd, folded, layout } from "./pages.js";
import { PAGES } from "./places.js";
import { script } from "./scripts-declares.js";

/** A sentence of col.waiting(): « le site de la CINOR » of an intercommunality being read is the link to its page. */
const attente = (s: string, es: col.Epci[], today: number) => {
  const e = es.find((x) => col.enLecture(x, col.yearOf(today)) && col.notYet(x, today) === s);
  if (!e) return glued(s);
  const [avant, apres] = s.split(col.siteDe(e));
  return html`${avant}<a href="${lienSur(e.source.url)}" rel="noopener">${col.siteDe(e)}</a>${apres}`;
};

// The texts of the pages, worded for the site.
// The titles and a commune's description say the year of the calendars read, never a year whose days are not given: people
// search « collecte des déchets saint-paul 2026 » and « calendrier tco » (wording validated on 24/11/2026). From the 1st
// of January until the new calendars are read, no year at all (at 00:05 on 01/01/2027 the pages said « 2026 » above
// no day of 2026, and /collecte « 2027 » of five intercommunalities when one had published).
const TITLE_MAX = 60;
const yr = (y?: number, before = " ") => (y ? `${before}${y}` : "");
const titleAll = (y?: number) => `Collecte des déchets${yr(y)} à La Réunion : jours par rue`;
const H1 = "Quel jour passent les poubelles ?";
const META = `Ordures ménagères, tri, déchets verts : le jour de collecte rue par rue dans toute l'île sauf Sainte-Rose (TCO, CIREST, CINOR, CASUD, CIVIS).`;
/** Who collects in a commune whose calendars are read, as the sentences say it; all five on /collecte. */
const qui = (c?: string) => (c ? col.epciOf(col.STREETS.find((s) => s.commune === c)!).nom : "le TCO, la CIREST, la CINOR, la CASUD et la CIVIS");
/** The intercommunalities named in the band and the lead: « le TCO », « la CIREST », in their order. */
const quiDe = (es: col.Epci[]) => col.list(es.map((e) => e.nom));
const desDe = (es: col.Epci[]) => col.duOf(es).du;
// Who collects named (« calendrier tco », search audit of 26/12/2026); a long name (La Plaine-des-Palmistes) without it.
const titleOf = (c: string, y?: number) => {
  const e = col.epciOf(col.STREETS.find((s) => s.commune === c)!).id.toUpperCase();
  return [`Collecte des déchets ${c} (${e}) : jours par rue${yr(y, " · ")}`, `Collecte des déchets ${c} : jours par rue${yr(y, " · ")}`].find((t) => t.length <= TITLE_MAX) ?? `Collecte des déchets ${c}${yr(y)} · 974`;
};
const h1Of = (c: string) => `Quel jour passent les poubelles ${a(c)} ?`;
const COLLECTE = { name: "Collecte des déchets", path: "/collecte" };
// Past 160 signs (La Plaine-des-Palmistes, 166), without « (974) »: the commune's name says the island.
const metaFull = (c: string, y?: number) => `Calendrier${yr(y)} de collecte des déchets ${a(c)} (974) : ordures ménagères, tri et déchets verts, le jour de passage de votre rue, d'après ${qui(c)}.`;
const metaOf = (c: string, y?: number) => (metaFull(c, y).length <= 160 ? metaFull(c, y) : metaFull(c, y).replace(" (974)", ""));
const leadOf = (y: number | undefined, by: col.Epci[]) => `Tapez le nom de votre rue : le jour de passage pour les ordures ménagères, le tri et les déchets verts, d'après les calendriers${yr(y)} publiés par ${quiDe(by)}.`;
const { honesty, communeSlug } = col;
// With the list just below, and the tool's first words of `a_savoir` (honesty): every commune but Sainte-Rose is read.
/** « Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne. », the tool's words: under the field, and after a street not found. */
const OUEST = col.TOUTES;
const NOT_FOUND_HERE = `Rue non trouvée dans les calendriers du TCO, de la CIREST, de la CINOR, de la CASUD et de la CIVIS. Vérifiez l'orthographe, essayez le nom du quartier, ou cherchez dans la liste ci-dessous. ${OUEST}`;
/**
 * The communes of the other intercommunalities, for the search box: typed alone or ending what is typed (« rue de
 * Paris, Saint-Denis »), the same sentence as the tool's (vie/collecte.ts `ailleurs`, the validated words of 04/11/2026),
 * its last words a link to the site of who collects there, rather than a street to spell again.
 */
const ELSEWHERE = col.AILLEURS.flatMap((e) => e.communes.map((c) => {
  const said = col.ailleurs(c, e);
  const link = `le site de ${e.nom}`;
  const at = said.lastIndexOf(link);
  // Typed by the script, out of typoPage's reach: its no-break spaces put here.
  return { c, avant: insecables(said.slice(0, at)), lien: link, apres: insecables(said.slice(at + link.length)), url: e.site };
}));

/**
 * The commune of ELSEWHERE that ends what is typed, compared without accents, case or punctuation, as the tool does
 * (tools/collecte.ts `elsewhere`). Put in the page's script as it is: self-contained.
 */
export const horsTco = <T extends { c: string }>(typed: string, list: T[]): T | undefined => {
  // No function named inside: the build would wrap it in a helper the page does not have (esbuild's keepNames).
  const t = " " + typed.replace(/\b974\d\d\b/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return list.find((x) => t.endsWith(" " + x.c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()));
};
export { ELSEWHERE };
export const communeOf = (slug: string) => col.COMMUNES.find((c) => communeSlug(c) === slug);

// Shows the full line of the streets typed (3 letters at least, 20 at most), hides the groups without a match, and
// the communes of /collecte without one; opens those it finds. In a block: the page's own script has names of its own.
const SCRIPT = `{const q=document.getElementById("rue");if(q){const n=(s)=>s.normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase();const out=document.getElementById("trouve");
const rien=document.getElementById("rien"),dit=[...rien.childNodes],AI=${JSON.stringify(ELSEWHERE).replace(/</g, "\\u003c")},hors=${horsTco};
q.addEventListener("input",()=>{const t=n(q.value.trim());const hits=[];document.querySelectorAll(".voies li").forEach((li)=>{const ok=t.length<3||n(li.textContent).includes(t);li.hidden=!ok;if(ok&&t.length>=3)hits.push(li)});
document.querySelectorAll(".groupe").forEach((g)=>{g.hidden=![...g.querySelectorAll("li")].some((li)=>!li.hidden)});
document.querySelectorAll("details.commune").forEach((d)=>{const k=[...d.querySelectorAll(".groupe")].some((g)=>!g.hidden);d.hidden=!k;if(t.length>=3&&k)d.open=true});
if(t.length>=3)document.querySelectorAll(".groupe>details").forEach((d)=>{if(!d.parentNode.hidden)d.open=true});
document.querySelectorAll(".sans").forEach((s)=>{s.hidden=![...s.querySelectorAll(".groupe")].some((g)=>!g.hidden)});
out.className=hits.length?"card":"";out.replaceChildren(...hits.slice(0,20).map((li)=>{const p=document.createElement("p");const g=li.closest(".groupe");p.textContent=li.textContent+", "+g.dataset.c+" : "+g.dataset.r;return p}));
const o=hits.length?null:hors(q.value,AI);if(o){const l=document.createElement("a");l.href=o.url;l.rel="noopener";l.textContent=o.lien;rien.replaceChildren(o.avant,l,o.apres)}else rien.replaceChildren(...dit);
rien.hidden=t.length<3||hits.length>0})}}`;

/**
 * What the search says of a street it does not find: « Rue non trouvée » once every calendar of the page is held; before,
 * the sentences of the cards, as the tool does (« rue de paris » at Saint-Denis on 02/01/2027, none of whose streets was
 * held, was said misspelled, above a list that was not there).
 */
function rienDit(missing: col.Epci[], today: number, y: number, commune?: string): Html {
  if (!missing.length) return html`<p id="rien" hidden>${NOT_FOUND_HERE}</p>`;
  return html`<div id="rien" hidden>${col.waiting(missing, today, y, col.notYet, commune).map((s) => html`<p>${attente(s, missing, today)}</p>`)}</div>`;
}

function groups(today: number, commune?: string): Html {
  // The streets of the day's year: an intercommunality whose calendars of that year are not out has none.
  const ofYear = col.streetsOf(today);
  const streets = commune ? ofYear.filter((s) => s.commune === commune) : ofYear;
  const byCal = new Map<string, { c: number; cals: number[]; commune: string; noms: string[] }>();
  for (const s of streets) {
    const k = `${s.calendrier}|${s.commune}`;
    const g = byCal.get(k) ?? { c: s.calendrier, cals: [s.calendrier], commune: s.commune, noms: [] };
    g.noms.push(col.streetName(s));
    byCal.set(k, g);
  }
  // Two calendars of a commune with the same days to the end of the year: one group, their streets together, both PDFs
  // (their codes, « 2026_SP2a_07 », tell nothing to whom reads them).
  const groupsOf: { c: number; cals: number[]; commune: string; noms: string[] }[] = [];
  for (const g of byCal.values()) {
    const cal = col.CALENDARS[g.c];
    const same = cal && groupsOf.find((o) => o.commune === g.commune && col.CALENDARS[o.c] && col.sameDays(col.CALENDARS[o.c], cal, today));
    if (same) {
      same.cals.push(g.c);
      same.noms.push(...g.noms);
    } else groupsOf.push(g);
  }
  const list = (g: { noms: string[] }) => html`<ul class="voies plain">${[...new Set(g.noms)].sort((x, y) => x.localeCompare(y, "fr")).map((n) => html`<li>${n}</li>`)}</ul>`;
  // Each group folded under its rhythm's first part and its number of streets. Groups of a commune that
  // share that line get, under it, what tells them apart: the next collection whose rhythm differs, then the one
  // after while two still share it, or the first day that parts calendars said alike. A search opens the groups it
  // finds (SCRIPT).
  const count = (g: { noms: string[] }) => { const n = new Set(g.noms).size; return `${n}\u00a0rue${n > 1 ? "s" : ""}`; };
  const all = groupsOf;
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const rhythms = all.filter((g) => col.CALENDARS[g.c]).map((g) => {
    const parts = col.rhythmParts(col.CALENDARS[g.c], today);
    // A calendar with no day left in its year (29-31/12 for some): an empty rhythm, as before, never no part at all.
    return { g, parts: parts.length ? parts.map((p) => p.texte) : [""], byKind: new Map(parts.map((p) => [p.kind, p.texte])), apart: [] as string[] };
  });
  const sharing = () => {
    const by = new Map<string, typeof rhythms>();
    for (const x of rhythms) {
      const k = [x.g.commune, x.parts[0], count(x.g), ...x.apart].join("|");
      by.set(k, [...(by.get(k) ?? []), x]);
    }
    return [...by.values()].filter((xs) => xs.length > 1);
  };
  for (const kind of ["CS", "DV", "EN"] as const) {
    for (const xs of sharing()) if (new Set(xs.map((x) => x.byKind.get(kind))).size > 1) for (const x of xs) x.apart.push(x.byKind.get(kind) ?? "");
  }
  for (const xs of sharing()) {
    for (const x of xs) x.apart.push(col.firstApart(col.CALENDARS[x.g.c], xs.filter((o) => o !== x).map((o) => col.CALENDARS[o.g.c]), today) ?? "");
  }
  // On a line of its own under the heading, inside it: the heading is inline on a commune's page.
  const apart = (x: (typeof rhythms)[number]) => {
    const said = x.apart.filter(Boolean).join(", ");
    return said ? html`<br><span class="note">${said}</span>` : "";
  };
  // The calendars' PDFs: in a row up to three; past that (12 of them at Saint-Paul on 28/12, calendars that differ
  // no more by the year's last days), folded under their number.
  const pdfs = (g: { cals: number[]; commune: string }) => {
    const where = commune ? "" : html`${g.commune} · `;
    // lienNom(): the site's link. A calendar whose PDF was taken down (col.pdfOf): its page, once for all of them.
    const avec = g.cals.filter((c) => col.pdfOf(col.CALENDARS[c]));
    const pages = [...new Set(g.cals.filter((c) => !col.pdfOf(col.CALENDARS[c])).map((c) => col.CALENDARS[c].pdf))];
    const links = [
      ...avec.map((c) => brut(lienNom(col.CALENDARS[c].pdf, `calendrier ${col.CALENDARS[c].code} ${col.epciOf(col.CALENDARS[c]).du} (PDF)`, ' rel="noopener"'))),
      ...pages.map((u) => brut(lienNom(u, `calendriers ${col.epciOf(col.CALENDARS[g.cals[0]]).du}`, ' rel="noopener"'))),
    ].map((l, i) => html`${i ? " · " : ""}${l}`);
    if (!avec.length) return html`<p class="note">${where}${links}</p>`;
    return avec.length > 3
      ? html`<details class="note"><summary>${where}${g.cals.length}\u00a0calendriers ${col.epciOf(col.CALENDARS[g.cals[0]]).du} (PDF)</summary><p>${links}</p></details>`
      : html`<p class="note">${where}${links}</p>`;
  };
  // « La Possession » is glued by a no-break space: Chrome hyphenates no word of such a group and cut it bare,
  // « Posse|ssion ». In a <span>, the name gets its hyphen again, « Pos-session », with no new break before it. Its comma
  // goes in the span too: WebKit put a bracket that followed a span alone on the next line (installationsList).
  const dated = rhythms
    .map((x) => {
      const { g } = x;
      const hx = commune ? "h3" : "h4";
      const cal = col.CALENDARS[g.c];
      const r = x.parts.join("\u00a0; ");
      const e = col.epciOf(cal);
      const feries = col.holidays(cal, today).map((h) => (h.reportee ? html`${col.holidayLine(h, e)}` : html`Jour férié : vérifiez <a href="${lienSur(cal.pdf)}" rel="noopener">le calendrier ${e.du}${col.pdfOf(cal) ? " (PDF)" : ""} →</a>`));
      // The article glued to the escaped name, its <span> written by the site (see above).
      const lieu = commune ? "" : html`${brut(`${esc(g.commune)},`.replace(/^(Le|La|Les) (.+)/, "$1\u00a0<span>$2</span>"))} `;
      // folded(): the site's fold, around HTML built here.
      return html`<div class="card groupe" data-c="${g.commune}" data-r="${col.stop(r)}">${brut(folded(true,
        html`<${hx}>${cap(x.parts[0])}\u00a0<span class="note">· ${lieu}${count(g)}</span>${apart(x)}</${hx}>`.texte,
        html`<p>${col.stop(cap(r))}</p>${feries.map((f) => html`<p>${f}</p>`)}
${list(g)}
${pdfs(g)}`.texte))}</div>`;
    });
  // The streets without a calendar, after the others: the plural above their list, the singular in a street's line.
  const without = all.filter((g) => !col.CALENDARS[g.c]);
  const sans = col.noCalendarList(col.yearOf(today));
  const said = sans.slice(0, sans.lastIndexOf("Renseignez"));
  const nc = without.length
    ? html`<div class="sans"><h3>Voies sans calendrier du TCO</h3><p>${said}<a href="${lienSur(col.TCO_CONTACT)}" rel="noopener">Renseignez-vous auprès du TCO →</a></p>
${without.map((g, i) => html`${i ? "\n" : ""}<div class="card groupe" data-c="${g.commune}" data-r="${col.noCalendar(col.yearOf(today))}">${commune ? list(g) : brut(folded(true, html`<h3>${g.commune}\u00a0<span class="note">· ${count(g)}</span></h3>`.texte, list(g).texte))}</div>`)}</div>`
    : "";
  // On /collecte, the calendars by commune, each folded under its name, its number of calendars and of streets: the
  // 130 calendars' lines made 16 000 px on a phone. The search opens the ones it finds (SCRIPT).
  const byCommune = commune ? dated : [...new Set(rhythms.map((x) => x.g.commune))].map((c) => {
    const mine = rhythms.flatMap((x, i) => (x.g.commune === c ? [i] : []));
    const rues = new Set(mine.flatMap((i) => rhythms[i].g.noms)).size;
    return html`<details class="pli commune"><summary><h3>${c} <small>· ${mine.length}\u00a0calendrier${mine.length > 1 ? "s" : ""}, ${nombre(rues)}\u00a0rue${rues > 1 ? "s" : ""}</small></h3></summary>
${mine.map((i, k) => html`${k ? "\n" : ""}${dated[i]}`)}</details>`;
  });
  const lignes = byCommune.map((b, i) => html`${i ? "\n" : ""}${b}`);
  return html`${commune ? lignes : html`<div class="plis">\n${lignes}\n</div>`}\n${nc}`;
}

/**
 * The TCO's notices running (a collection put off), on a commune of the West's page and on /collecte, with their
 * communes there; `avis` undefined when not read (outside the West), null when the feed did not answer.
 */
function tcoNotices(avis: readonly tco.Communique[] | null | undefined, now: Date, commune?: string): Html | Html[] | "" {
  if (avis === undefined || (commune && !(tco.TCO_COMMUNES as readonly string[]).includes(commune))) return "";
  if (avis === null) return commune ? html`<p class="note">${TCO_UNREAD}</p>` : "";
  return tco.running(avis, now, "collecte", commune).map((c) =>
    html`<p class="card" role="note">${tco.line(c)}${commune ? "" : html` (${c.communes.join(", ")})`}. <a href="${lienSur(c.lien)}" rel="noopener">Lire le communiqué</a></p>`);
}

export function collectePage(origin: string, now: Date, commune?: string, alerte?: Alerte, avis?: readonly tco.Communique[] | null): string {
  const path = commune ? `/collecte/${communeSlug(commune)}` : "/collecte";
  const today = col.todayOf(now);
  // Who collects: on a commune's page its intercommunality, on /collecte all five, each on the day's year.
  const who = commune ? [col.epciIn(commune)!] : col.EPCIS;
  // Of the day's year: some of their calendars out, or not all (an intercommunality may publish commune by commune).
  const y = col.yearOf(today);
  const out = who.filter((e) => col.someIn(e, y, commune));
  const missing = who.filter((e) => !col.published(e, today, y, commune));
  // Near the year's end, those whose next year's calendars are not all out yet.
  const ending = col.nearYearEnd(today) ? out.filter((e) => !col.published(e, today, y + 1, commune)) : [];
  // The year said in the titles, the band and the lead: the day's year once some of its calendars are read, with only those
  // who published it named; before that no year, and who collects named.
  const year = out.length ? y : undefined;
  const by = out.length ? out : who;
  const title = commune ? titleOf(commune, year) : titleAll(year);
  const description = commune ? metaOf(commune, year) : META;
  // A commune's page is about the commune (JSON-LD), by its place in the site's list of communes.
  const place = commune ? PAGES.find((p) => p.commune && p.nom === commune) : undefined;
  const others = col.COMMUNES.filter((c) => c !== commune).map((c, i) => html`${i ? " · " : ""}<a href="/collecte/${communeSlug(c)}">${c}</a>`);
  // crumbBar(), connectorCta(), script(): HTML the site writes itself.
  const band = html`${brut(crumbBar(commune ? `Collecte ${a(commune)}` : "Collecte des déchets", commune ? COLLECTE : undefined))}
<div class="wrap intro"><div class="pitch">
  <p class="pill">Calendriers ${desDe(by)}${yr(year, " · ")}</p>
  <h1>${commune ? h1Of(commune) : H1}</h1>
  <p class="lead">${leadOf(year, by)}</p>
  ${tcoNotices(avis, now, commune)}
  <label class="search">Votre rue <input id="rue" type="search" placeholder="Rue, chemin, impasse…" autocomplete="off" aria-describedby="ouest"></label>
  <p class="note" id="ouest">${OUEST}</p>
</div></div>`;
  const body = html`<section aria-label="Votre rue"><div id="trouve" aria-live="polite"></div>${rienDit(missing, today, y, commune)}</section>
<section aria-labelledby="h-voies">
  <div class="sec-h"><h2 id="h-voies">${commune ? html`Les rues ${de(commune)}` : html`Toutes les rues de l'île, sauf Sainte-Rose`}</h2>
  <p class="note">${honesty(today)}</p></div>
  ${col.waiting(missing, today, y, col.notYet, commune).map((s) => html`<p class="card">${attente(s, missing, today)}</p>`)}${col.waiting(ending, today, y + 1, col.untilYearEnd, commune).map((s) => html`<p class="card">${glued(s)}</p>`)}${out.length ? groups(today, commune) : ""}
</section>
<section><p>${commune ? html`Les autres communes : ${others}` : html`Par commune : ${others}`}</p>
<p><a href="/decheteries">Les déchèteries de l'Ouest et leurs bennes en direct →</a></p></section>
${brut(connectorCta("annuaire_services_publics", "les jours de collecte"))}
${brut(script(SCRIPT))}`;
  return layout(origin, { title, description, path, jsonld: [crumbs(origin, commune ? `Collecte ${a(commune)}` : "Collecte des déchets", path, commune ? COLLECTE : undefined), webPage(origin, path, title, description, null, place ? cityLd(place) : undefined)], alerte }, band.texte, body.texte);
}
