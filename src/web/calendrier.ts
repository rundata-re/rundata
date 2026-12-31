/**
 * The calendar's page (/calendrier): school holidays, public holidays, the sun's hours. Moved out of domains.ts as
 * it was; the helpers common to every domain's page stay there.
 */
import type { Cached } from "../cache.js";
import { resolvePlace } from "../places/resolve.js";
import { horizonDe } from "../providers/calendrier.js";
import { ferieDit, longDate, moonOf, ordinaux, UNPUBLISHED } from "../tools/calendrier.js";
import { a } from "../tools/format.js";
import { type Alerte, type CalendrierAnswer } from "./data.js";
import { daysApart, jourEnLettres, localTime } from "../geo.js";
import { brut, echappe as esc, html } from "./html.js";
import { ask, empty, icon, layout, type Live } from "./pages.js";
import { connectorCta, crumbBar, crumbs, describe, loading, sourcesNote, webPage } from "./domains.js";
// ---------------------------------------------------------------- calendrier

/**
 * The public holidays of a copy counted again from today: the copy, made every six hours, may be from the day before
 * (« Toussaint dans 6 j » the day after). A day reached is today's holiday; one past is left out.
 */
export function feriesDuJour(data: Cached<CalendrierAnswer> | null, now: Date): CalendrierAnswer["jours_feries"] {
  const f = data?.value.jours_feries;
  if (!f) return f;
  // Never below 0: the tool keeps today's holiday among the next ones (« dans 0 jour » on the 01/01 at 00:30).
  const late = Math.max(0, daysApart(data!.fetchedAt, now));
  if (late === 0 && f.prochains.every((x) => x.dans_jours > 0)) return f;
  const counted = f.prochains.map((x) => ({ ...x, dans_jours: x.dans_jours - late })).filter((x) => x.dans_jours >= 0);
  return { ...f, aujourd_hui: counted.find((x) => x.dans_jours === 0)?.nom ?? null, prochains: counted.filter((x) => x.dans_jours > 0) };
}

export function calendrierPage(origin: string, data: Cached<CalendrierAnswer> | null, now = new Date(), alerte?: Alerte): string {
  const d = data?.value;
  const v = d?.vacances_scolaires;
  const f = feriesDuJour(data, now);
  const next = f?.prochains[0];
  const url = `${origin}/calendrier`;
  const today = jourEnLettres(now, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Indian/Reunion" });

  // loading writes the site's notice while the copy is being made.
  const status = !d
    ? brut(loading("Le calendrier"))
    : html`<div class="status"><p class="big">${today}</p>${
      f?.aujourd_hui ? html`<p class="lead">Aujourd'hui est férié : <b>${f.aujourd_hui}</b>.</p>` : ""}${
      v?.en_cours ? html`<p class="lead">Vacances scolaires en cours, reprise des cours le <b>${v.en_cours.reprise_des_cours}</b>.</p>` : ""}${
      next ? html`<p class="lead">Prochain jour férié : ${ferieDit(next.nom, next.date) === next.date ? html`<b>${next.date}</b>` : html`<b>${next.nom}</b>, ${next.date}`} (dans ${next.dans_jours} jour${next.dans_jours > 1 ? "s" : ""}).</p>` : ""}${
      d.soleil ? html`<p class="lead">À ${d.soleil.lieu}, lever du soleil à <b>${d.soleil.lever}</b>, coucher à <b>${d.soleil.coucher}</b>.</p>` : ""}</div>`;

  // icon writes the site's pictograms.
  const holidays = f
    ? html`<div class="card">${brut(icon("calendar"))}<h3>Jours fériés</h3><ul class="plain">${f.prochains.map((h) => html`<li>${ferieDit(h.nom, h.date) === h.date ? html`<b>${h.date}</b>` : html`<b>${h.nom}</b> : ${h.date}`} <span class="note">(dans ${h.dans_jours} j)</span></li>`)}</ul><p class="note">${f.note}</p></div>`
    : "";
  const school = v
    ? html`<div class="card">${brut(icon("book"))}<h3>Vacances scolaires</h3><ul class="plain">${
      [...(v.en_cours ? [{ ...v.en_cours, now: true }] : []), ...v.a_venir.map((x) => ({ ...x, now: false }))]
        .map((x) => html`<li><b>${x.nom}</b>${x.now ? " (en cours)" : ""} : du ${x.debut}, ${x.reprise_des_cours === UNPUBLISHED ? "date de reprise pas encore publiée" : html`reprise le ${x.reprise_des_cours}`}</li>`)}</ul><p class="note">${v.note}</p></div>`
    : "";
  const sun = d?.soleil
    ? html`<div class="card">${brut(icon("mountain"))}<h3>Soleil ${a(d.soleil.lieu)}</h3><p>Lever ${d.soleil.lever}, coucher ${d.soleil.coucher} : ${d.soleil.duree_du_jour} de jour.</p><p class="note">${d.soleil.note}</p></div>`
    : "";

  // The Moon where the sun is said, computed at each view (a pure calculation, no source): its phase and how much is lit
  // stay those of the hour of the view, whatever the age of the copy.
  const moonAt = resolvePlace(d?.soleil?.lieu ?? "Saint-Denis")?.lieu;
  const lune = moonAt && moonOf(new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10), now, moonAt.lon, moonAt.lat, horizonDe(moonAt)).champs;
  const upper = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  // Rising and setting in the order they come in the day; a day without one says so after the other.
  const moonTimes = lune
    ? [{ t: lune.lever, texte: `lever à ${lune.lever}` }, { t: lune.coucher, texte: `coucher à ${lune.coucher}` }]
        .sort((x, y) => (/^\d/.test(y.t) ? (/^\d/.test(x.t) ? x.t.localeCompare(y.t) : 1) : -1))
        .map((x) => (/^\d/.test(x.t) ? x.texte : x.t))
    : [];
  const moon = lune
    ? html`<div class="card">${brut(icon("moon"))}<h3>Lune ${a(moonAt!.nom)}</h3><p>${upper(lune.phase)}, éclairée à ${lune.eclairee_pct}\u00a0%.</p><p>${upper(moonTimes.join(", "))}.</p>${
      lune.prochaines_phases.length ? html`<ul class="plain">${lune.prochaines_phases.map((x) => html`<li><b>${upper(x.phase)}</b> : ${x.date} à ${x.heure}</li>`)}</ul>` : ""}<p class="note">${lune.note}</p></div>`
    : "";

  // The school year people look up: from July, the one that starts in August.
  const [y, m] = new Date(now.getTime() + 4 * 3600_000).toISOString().split("-").map(Number);
  const year = m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
  const title = `Vacances scolaires Réunion ${year}, jours fériés · 974`;
  // The next break: its first day and its last (the day before classes resume).
  const day = new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  const coming = d?.annees_scolaires?.flatMap((a) => a.vacances).find((b) => b.reprise && b.reprise > day);
  const short = (ymd: string) => jourEnLettres(new Date(`${ymd}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" });
  const lastDay = (ymd: string) => new Date(Date.parse(`${ymd}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const span = coming ? `${coming.debut <= day ? "vacances en cours" : "prochaines vacances"} du ${short(coming.debut)} au ${short(lastDay(coming.reprise!))}` : "";
  const description = coming
    ? describe(`Vacances scolaires ${year} à La Réunion (974), calendrier austral : ${span}. Jours fériés dont le 20 décembre.`,
        `Vacances scolaires ${year} à La Réunion (974) : ${span}. Jours fériés dont le 20 décembre.`)
    : next
      ? describe(`Vacances scolaires ${year} à La Réunion (974), calendrier austral ; prochain jour férié ${ferieDit(next.nom, next.date) === next.date ? `le ${next.date}` : `${next.nom} (${next.date})`}. Le 20 décembre, lever et coucher du soleil.`,
          `Vacances scolaires ${year} à La Réunion (974), jours fériés dont le 20 décembre, lever et coucher du soleil.`)
      : `Vacances scolaires ${year} à La Réunion (974), calendrier austral : jours fériés dont le 20 décembre, lever et coucher du soleil.`;

  // Every break of the school year, and of the next once the rectorat has published it.
  const years = (d?.annees_scolaires ?? []).map((a, i) => html`${i ? "\n" : ""}<section aria-labelledby="h-vac-${i}">
  <div class="sec-h">${i ? "" : html`<p class="eyebrow">Calendrier austral</p>`}<h2 id="h-vac-${i}">Vacances scolaires ${a.annee} (académie de La Réunion)</h2></div>
  <div class="card table-wrap"><table class="drought"><caption class="sr">Vacances scolaires ${a.annee} (académie de La Réunion)</caption><thead><tr><th>Vacances</th><th>Début</th><th>Reprise des cours</th></tr></thead><tbody>${a.vacances.map((b) => {
    const now_ = b.debut <= day && !!b.reprise && day < b.reprise;
    const past = !!b.reprise && b.reprise <= day;
    return html`<tr${past ? brut(` class="past"`) : ""}><th scope="row">${ordinaux(b.nom).replace(/^\p{L}/u, (c) => c.toUpperCase())}${now_ ? html` <span class="badge m">en cours</span>` : ""}</th><td>${longDate(b.debut)}</td><td>${b.reprise ? longDate(b.reprise) : "pas encore publiée"}</td></tr>`;
  })}</tbody></table></div>
  ${i ? "" : html`<p class="note">Dates de l'académie de La Réunion, publiées par le ministère de l'Éducation nationale.</p>`}
</section>`);

  // crumbBar, ask, sourcesNote and connectorCta write the site's navigation, questions, sources and call to the assistants.
  const band = html`${brut(crumbBar("Calendrier"))}
<div class="wrap intro solo">
  <div class="pitch">
    <p class="pill"><span class="dot"></span>Aujourd'hui à La Réunion</p>
    <h1>Vacances scolaires et jours fériés à La Réunion</h1>
    ${status}
    ${brut(ask(`Na lékol domin ? Gèt si ${url} é di amwin.`,
      `Quand sont les prochaines vacances scolaires et le prochain jour férié à La Réunion ? Lis ${url} et dis-le-moi.`))}
  </div>
</div>`;

  const body = html`${years}
<section aria-labelledby="h-cal">
  <div class="sec-h"><p class="eyebrow">L'année à La Réunion</p><h2 id="h-cal">Vacances, jours fériés, soleil</h2>
  <p>L'académie de La Réunion suit un calendrier austral : les grandes vacances tombent en décembre et janvier, pendant l'été de l'hémisphère sud.</p></div>
  ${d ? html`<div class="three">${school}${holidays}<div class="pile">${sun}${moon}</div></div>${data ? brut(sourcesNote(d.sources, data)) : ""}` : brut(loading("Le calendrier", "card"))}
</section>
${brut(connectorCta("calendrier", "le calendrier de l'île"))}`;

  return layout(origin, { title, description, path: "/calendrier", jsonld: [crumbs(origin, "Calendrier", "/calendrier"), webPage(origin, "/calendrier", title, description, data)], alerte }, band.texte, body.texte);
}

/** « lundi 1er février 2027 » → « 1er février » ; any other text (« pas encore publiée ») as it is. */
export const jourSeul = (long: string) => long.replace(/^\p{L}+ (\d+(?:er)? \p{L}+) \d{4}$/u, "$1");

/**
 * The calendar in one short line, for a commune's « Soleil et calendrier » tile, whose big figure is the sun's hours: the
 * holiday of the day or the school holidays with their return, then the next holiday while the line stays within
 * {@link COURT_MAX} characters, the most that holds in the tile's three lines at 390 px (measured on the page, 29/12/2026:
 * « Vacances, reprise le 1er février · Lundi de Pâques dans 84 j », 60, is three lines; 67 is four).
 */
export const COURT_MAX = 60;
export function calendrierCourt(data: Cached<CalendrierAnswer> | null, now = new Date()): string | undefined {
  const d = data?.value;
  if (!d) return undefined;
  const v = d.vacances_scolaires?.en_cours;
  const f = feriesDuJour(data, now);
  const next = f?.prochains[0];
  const reprise = v ? (v.reprise_des_cours === UNPUBLISHED ? "reprise pas encore publiée" : `reprise le ${jourSeul(v.reprise_des_cours)}`) : undefined;
  const parts = [
    f?.aujourd_hui ? `Férié : ${f.aujourd_hui}` : undefined,
    reprise ? `${f?.aujourd_hui ? "vacances" : "Vacances"}, ${reprise}` : undefined,
    next ? `${next.nom} dans ${next.dans_jours}\u00a0j` : undefined,
  ].filter((x): x is string => !!x);
  const line = parts.slice(1).reduce((l, x) => (l.length + 3 + x.length <= COURT_MAX ? `${l} · ${x}` : l), parts[0] ?? "");
  return line ? esc(line) : undefined;
}

export function calendrierLive(data: Cached<CalendrierAnswer> | null, now = new Date()): Live | undefined {
  const d = data?.value;
  if (!d) return undefined;
  const v = d.vacances_scolaires?.en_cours;
  const f = feriesDuJour(data, now);
  const next = f?.prochains[0];
  // The number and its unit never apart (« dans 87 » at a line's end, « j » cut by the tile's three lines, 29/12/2026).
  const dans = next ? `${esc(next.nom)} dans ${next.dans_jours}\u00a0j` : undefined;
  const valeur = f?.aujourd_hui ? `Férié : ${esc(f.aujourd_hui)}` : v ? "Vacances scolaires" : dans;
  const reprise = v ? (v.reprise_des_cours === UNPUBLISHED ? "reprise pas encore publiée" : `reprise le ${esc(jourSeul(v.reprise_des_cours))}`) : undefined;
  // On a public holiday its name takes the figure's place, so the detail names the school holidays (01/01/2027).
  const retour = reprise && f?.aujourd_hui ? `vacances, ${reprise}` : reprise;
  // The date is enough here: the year's list runs out at its end, before the next one is loaded.
  if (!valeur) return empty(`Ni vacances en cours ni jour férié à venir dans le calendrier lu le ${localTime(data!.fetchedAt).split(" ")[0]}.`);
  return {
    valeur,
    // A tile is three lines of about twenty characters at 390 px: the day of the return without its weekday and year
    // (the page and the tool say them), and the sun left to /calendrier when the return and a holiday are both said.
    detail: [
      retour,
      (f?.aujourd_hui || v) ? dans : undefined,
      d.soleil && !(reprise && dans) ? `soleil ${esc(d.soleil.lever)}–${esc(d.soleil.coucher)}` : undefined,
    ].filter(Boolean).join(" · "),
    // Three lines cut its end at 320 px.
    entier: true,
  };
}
