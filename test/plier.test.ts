import { waterLive } from "../src/web/coupures.js";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import * as enfants from "../src/vie/enfants.js";
import { buildDae } from "../src/web/data.js";
import { NOUVEAUTES, parJour } from "../src/nouveautes.js";
import * as col from "../src/vie/collecte.js";
import { collectePage } from "../src/web/collecte.js";
import type { AgendaAnswer, EauAnswer, SentiersAnswer, SportAnswer } from "../src/web/data.js";
import { daePage, eauPage } from "../src/web/domains.js";
import { sportPage } from "../src/web/sport.js";
import { sentiersPage } from "../src/web/sentiers.js";
import { agendaPage } from "../src/web/agenda.js";
import { enfantsCommunePage } from "../src/web/enfants.js";
import { nouveautesPage } from "../src/web/nouveautes.js";
import { FOLD_ROWS, folded, UNFOLD_SCRIPT } from "../src/web/pages.js";
import { pageOf } from "../src/web/places.js";
import { CSS } from "../src/web/style.js";

const O = "https://rundata.re";
const NOW = new Date("2026-10-29T08:00:00Z");
const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0;

/**
 * The page's script with a link to `hash`, the row of id `id` being `target`: whether the <details> it should open was
 * opened, the address it reads, and what it listens to.
 */
function follow(hash: string, target: { inside?: boolean; holds?: boolean } | null, id = hash.slice(1)) {
  const seen = { scrolled: 0 };
  const location = { hash };
  const el: { closest(s: string): unknown; querySelector(s: string): unknown; scrollIntoView(): void } | null = target && {
    closest: (s: string) => (s === "details" && target.inside ? d : null),
    querySelector: (s: string) => (s === ":scope>details" && target.holds ? d : null),
    scrollIntoView: () => void seen.scrolled++,
  };
  const d = { open: false, contains: (x: unknown) => x === el && !!target?.inside };
  const heard: Record<string, () => void> = {};
  runInNewContext(UNFOLD_SCRIPT, {
    location,
    document: { getElementById: (x: string) => (x === id ? el : null) },
    addEventListener: (event: string, f: () => void) => (heard[event] = f),
  });
  return { d, location, heard, seen };
}

describe("long lists folded by category, each opened with a tap", () => {
  it("folds a category over its rows, its line kept as it was, and leaves it as it was when not folding", () => {
    expect(folded(true, "<h3>Aires de jeux</h3>", "<ul></ul>")).toBe("<details><summary><h3>Aires de jeux</h3></summary><ul></ul></details>");
    expect(folded(false, "<h3>Aires de jeux</h3>", "<ul></ul>")).toBe("<h3>Aires de jeux</h3><ul></ul>");
  });

  it("opens the category of a row a link leads to, or the one in the card it leads to, at the load and on a new link", () => {
    expect(follow("#lieu-3", { inside: true }).d.open).toBe(true);
    expect(follow("#c-saint-pierre", { holds: true }).d.open).toBe(true);
    expect(follow("", null).d.open).toBe(false);
    // A link followed once the page is open: the category opens on the new address.
    const later = follow("", { inside: true }, "lieu-3");
    expect(later.d.open).toBe(false);
    later.location.hash = "#lieu-3";
    later.heard.hashchange!();
    expect(later.d.open).toBe(true);
  });

  it("goes down to a heading it opened in a closed fold, and leaves the reading point alone otherwise", () => {
    // A heading inside the fold (« Comment lire cette page », a question): opened, then shown.
    expect(follow("#h-lire", { inside: true }).seen.scrolled).toBe(1);
    // The card that holds the fold: the browser already went there.
    expect(follow("#c-saint-pierre", { holds: true }).seen.scrolled).toBe(0);
    // A fold already open: nothing moves.
    const open = follow("", { inside: true }, "h-faq");
    open.d.open = true;
    open.location.hash = "#h-faq";
    open.heard.hashchange!();
    expect(open.seen.scrolled).toBe(0);
  });

  it("folds each kind of a commune's places for children, « Aires de jeux · 11 », a short list left open", () => {
    const big = enfantsCommunePage(O, pageOf("saint-denis")!, null, NOW);
    const kinds = new Set(enfants.inCommune("Saint-Denis").map((l) => l.type)).size;
    expect(count(big, /<div class="card kind" data-k><details><summary><h3>/g)).toBe(kinds);
    const play = enfants.inCommune("Saint-Denis").filter((l) => l.type === "aire_de_jeux").length;
    expect(big).toContain(`<summary><h3>Aires de jeux\u00a0<span class="note">· ${play}</span></h3></summary>`);
    // Every row still has its anchor, for the map's « Voir dans la liste ».
    expect(count(big, /<li id="lieu-\d+"/g)).toBe(enfants.inCommune("Saint-Denis").length);
    // A filter opens the kinds that keep a place.
    expect(big).toContain(`if(t)document.querySelectorAll("#ecl details").forEach((d)=>{d.open=!!d.querySelector("li[data-i]:not([hidden])")})`);

    for (const slug of ["les-avirons", "sainte-rose"]) {
      const c = pageOf(slug)!;
      expect(enfants.inCommune(c.nom).length).toBeLessThanOrEqual(FOLD_ROWS);
      expect(enfantsCommunePage(O, c, null, NOW)).not.toContain("<details><summary><h3>");
    }
    expect(enfantsCommunePage(O, pageOf("la-plaine-des-palmistes")!, null, NOW)).toContain("<details><summary><h3>");
  });

  it("folds each commune of /defibrillateurs, its line saying how many and how many at any hour", async () => {
    const d = await buildDae();
    const page = daePage(O, { value: d, fetchedAt: NOW, stale: false }, NOW);
    expect(count(page, /<li class="card tgt" id="c-[a-z-]+"><details><summary><h3>/g)).toBe(d.communes.length);
    const sp = d.communes.find((c) => c.commune === "Saint-Pierre")!;
    expect(page).toContain(`<summary><h3>Saint-Pierre\u00a0<span class="note">· ${sp.nombre}\u00a0défibrillateurs, dont ${sp.toute_heure}\u00a0accessible${sp.toute_heure > 1 ? "s" : ""} à toute heure</span></h3></summary><ul class="rows eau dae">`);
  });
});

describe("long lists folded, the second pages", () => {
  it("keeps the sentence under a fold's line apart from the block after it, a list keeping its own space", () => {
    // Seen on /bus (24/12/2026): « Toutes les lignes qui partent de chaque gare… » touched the first station's card.
    expect(CSS).toContain("details.pli>p+:not(p){margin-top:.8rem}");
    // A list after the sentence keeps its own .6rem: « details.pli .rows » weighs more, wherever it is declared.
    expect(CSS).toContain("details.pli .rows{margin-top:.6rem}");
  });

  const cached = <T>(value: T) => ({ value, fetchedAt: NOW, stale: false });

  it("folds each sector of /sentiers, cirque or massif, its line saying how many are closed and their common cause, a short list left open", () => {
    // Trails the bundle does not know: their sector from their point, in the cirque of Cilaos and in the one of Salazie.
    const at: Record<string, [number, number]> = { A: [55.475, -21.13], B: [55.515, -21.05] };
    const trails = (n: number, k: string) => [...Array(n)].map((_, i) => ({ sentier: `Sentier ${k}${i}`, cause: i || k === "B" ? "éboulement" : "travaux" }));
    const answer = (n: number) => ({
      resume: "", routes_forestieres_fermees: [], a_savoir: [], sources: [], suivis: 351, randonnees: [],
      points: ["A", "B"].flatMap((k) => [...Array(n)].map((_, i) => ({ nom: `Sentier ${k}${i}`, lon: at[k][0], lat: at[k][1] }))),
      fermes_par_commune: [{ commune: "Cilaos", sentiers_fermes: trails(n, "A") }, { commune: "Salazie", sentiers_fermes: trails(n, "B") }],
    }) as unknown as SentiersAnswer;
    const page = sentiersPage(O, cached(answer(5)), NOW);
    expect(page).toContain(`<li class="card"><details><summary><h3>Cilaos\u00a0<span class="note">· 5\u00a0fermés</span></h3></summary><ul class="rows eau">`);
    // The same cause for every trail of the sector: said once, on its line, and the rows give their commune.
    expect(page).toContain(`<li class="card"><details><summary><h3>Salazie\u00a0<span class="note">· 5\u00a0fermés · éboulement</span></h3></summary>`);
    expect(page).toContain(`Sentier B0 <small>Salazie</small>`);
    expect(page).toContain(`Sentier A1 <small>Cilaos · éboulement</small>`);
    // The map's cross leads to the trail's row, inside its sector: the common script opens it.
    expect(page).toMatch(/<details><summary><h3>Cilaos[^]*?<li class="tgt" id="t-sentier-a0">/);
    expect(sentiersPage(O, cached(answer(4)), NOW)).not.toContain("<details><summary><h3>");
  });

  it("folds /eau's beaches by coast and its communes' tap water, what asks to act first, the sites to watch out of the lead sentence", () => {
    const site = (s: string, commune: string, q: string) => ({ site: s, commune, lon: 55.3, lat: -21.1, dernier_prelevement: "20/10/2026", qualite_dernier_prelevement: q, derniers_prelevements: [] });
    const town = (commune: string, watch = 0) => ({ commune, reseaux: 3, analyses_6_mois: 10, non_conformes_6_mois: watch, derniere_analyse: "2026-10-01",
      a_surveiller: [...Array(watch)].map((_, i) => ({ reseau: `R${i}`, non_conformes_6_mois: 1, non_conformites: [{ date: "01/09/2026" }] })) });
    const value = { lu: NOW.toISOString(), a_savoir: {}, sources: [],
      baignades: [site("Plage A", "Saint-Paul", "bonne"), site("Bassin B", "Saint-Benoît", "mauvaise"), site("Plage C", "Saint-Pierre", "bonne")],
      communes: [town("Bras-Panon"), town("Saint-Denis"), town("Le Port", 2), town("Saint-Paul")], ne_pas_boire: { "Saint-Denis": { dit: "Eau à ne pas boire à Saint-Denis." } } } as unknown as EauAnswer;
    const page = eauPage(O, cached(value), NOW);
    const lead = page.slice(page.indexOf('<div class="now">'), page.indexOf("</div>", page.indexOf('<div class="now">')));
    expect(lead).toContain("; 1 à surveiller.");
    expect(lead).not.toContain("Bassin B");
    // The site to watch first, to its row; every coast folded, its count on its line.
    expect(page).toContain(`<div class="card warn"><h3>À surveiller</h3><ul class="rows eau"><li><span><a href="#b-bassin-b">Bassin B</a> <small>Saint-Benoît</small></span> <span class="q-mauvaise">mauvaise</span></li></ul></div>`);
    expect(page).toContain(`<details class="pli"><summary><h3>Est</h3> <span class="note">1\u00a0site · 1 à surveiller</span></summary><h4>Saint-Benoît</h4>`);
    expect(page.match(/<details class="pli"><summary><h3>(\w+)<\/h3>/g)).toEqual(["Est", "Sud", "Ouest"].map((r) => `<details class="pli"><summary><h3>${r}</h3>`));
    // The tap water: the notice unfolded first, then the networks to watch, then the others together, nothing left out.
    const tap = page.slice(page.indexOf('id="h-robinet"'));
    expect(tap.indexOf("<h3>Saint-Denis</h3>")).toBeLessThan(tap.indexOf("<h3>Le Port</h3>"));
    expect(tap).toContain('<details class="card plus cplie warn" open><summary><span><h3>Saint-Denis</h3>');
    expect(tap).toContain('<h3>Le Port</h3> <span class="note">3 réseaux, 10 analyses en 6 mois · <b>2 réseaux à surveiller</b></span>');
    expect(tap).toContain("<h3>Les 2 autres communes</h3>");
    // The count on a commune's line bold in the text's colour: red only for « hors limites » inside (the charter).
    expect(tap).toMatch(/<h3>Le Port<\/h3> <span class="note">[^<]*<b>2 réseaux à surveiller<\/b><\/span>/);
    expect(CSS).not.toContain(".cplie .nc");
    for (const c of ["Bras-Panon", "Saint-Paul"]) expect(tap).toContain(`<span>${c} <small>3 réseaux, 10 analyses en 6 mois · dernière le 01/10/2026</small></span> <span class="q-bonne">dans les limites</span>`);
    // The count reads the quality limits only, not the references (Bras-Panon, within the first and off the second): said
    // as such everywhere, a commune without a published analysis still true under the fold's note.
    expect(tap).toContain('<span class="note">aucune analyse hors limites en 6 mois</span>');
    expect(tap).toContain("<p>Toutes les analyses dans les limites de qualité (dernière le 01/10/2026).</p>");
    expect(tap).toContain('<span class="q-mauvaise">1 hors limites</span>');
    expect(tap).toContain("Des analyses hors des limites de qualité en 6 mois dans 1 commune sur 4. ");
    const nul = { ...value, communes: [town("Bras-Panon"), { ...town("Cilaos"), analyses_6_mois: 0, derniere_analyse: undefined }], ne_pas_boire: {} } as unknown as EauAnswer;
    const calme = eauPage(O, cached(nul), NOW);
    expect(calme).toContain("Toutes les analyses des 6 derniers mois sont dans les limites de qualité.");
    expect(calme).toMatch(/<span class="q-none">pas d(?:'|&#39;)analyse<\/span>/);
    for (const html of [page, calme]) expect(html).not.toMatch(/conformes?\b/i);
    const tuile = (watch: number) => waterLive({ nom: "Bras-Panon", slug: "bras-panon" } as never, { coupures: cached({ avis: [], sources: [] }), eau: cached({ ...value, communes: [town("Bras-Panon", watch)] }) } as never, NOW)!.detail;
    expect(String(tuile(0))).toContain("robinet : analyses dans les limites de qualité");
    expect(String(tuile(1))).toContain("robinet : 1 analyse hors des limites de qualité en 6 mois");
  });

  it("says a trail of two communes once on /sentiers, with both communes", () => {
    const t = { sentier: "Sentier du Taïbit", cause: "éboulement" };
    const answer = { resume: "", routes_forestieres_fermees: [], a_savoir: [], sources: [], suivis: 351, randonnees: [], points: [{ nom: t.sentier, lon: 55.43, lat: -21.1 }],
      fermes_par_commune: [{ commune: "Cilaos", sentiers_fermes: [t] }, { commune: "La Possession", sentiers_fermes: [t] }] } as unknown as SentiersAnswer;
    const page = sentiersPage(O, cached(answer), NOW);
    expect(page.match(/Sentier du Taïbit <small>/g)).toHaveLength(1);
    expect(page).toContain("Sentier du Taïbit <small>Cilaos, La Possession · éboulement</small>");
  });

  it("folds the results and the standings of /sport, what is to come left open, a championship's page inside it", () => {
    const row = (sport: string, i: number) => ({ sport, epreuve: `Match ${i}`, quand: "samedi 24/10 à 18:00", competition: "D1", score: "25-20" });
    const rows = [...Array(6)].map((_, i) => row("handball", i)).concat([...Array(5)].map((_, i) => row("volley-ball", i)));
    const table = (competition: string) => ({ competition, lien: `https://example.org/${competition.length}`, lignes: [...Array(6)].map((_, i) => ({ place: i + 1, equipe: `Club ${i}`, joues: 5, points: 10 - i })) });
    const answer = { resume: "", non_couvert: "", sources: [], a_venir: rows, resultats: rows, classements: [table("Handball, D1 masculine"), table("Volley-ball, R1")] } as unknown as SportAnswer;
    const page = sportPage(O, cached(answer), NOW);
    const venir = page.slice(page.indexOf('id="h-venir"'), page.indexOf('id="h-res"'));
    expect(venir).not.toContain("<details><summary>");
    expect(venir).toContain(`<h3>Handball <span class="note">6\u00a0rendez-vous</span></h3>`);
    expect(page).toContain(`<li class="card"><details><summary><h3>Handball\u00a0<span class="note">· 6\u00a0résultats</span></h3></summary>`);
    expect(page).toContain(`<details><summary><h3>Handball, D1 masculine\u00a0<span class="note">· 6\u00a0équipes</span></h3></summary><p class="note"><a href="https://example.org/22" rel="noopener">Le classement sur le site de la fédération<span class="sr"> : Handball, D1 masculine</span> ↗</a></p>`);
    // One championship: as it was, its name the link.
    const one = sportPage(O, cached({ ...answer, classements: [table("Handball, D1 masculine")] }), NOW);
    expect(one).toContain(`<li class="card"><h3><a href="https://example.org/22" rel="noopener">Handball, D1 masculine</a></h3>`);
    // The standings folded under their title, with how many championships.
    expect(page).toContain(`<section aria-labelledby="h-class">\n  <details class="pli"><summary><h2 id="h-class">Classements</h2> <span class="note">·\u00a02\u00a0championnats\u00a0régionaux</span></summary>`);
  });

  it("folds a Grand Raid whose every course is over on /sport, and leaves one still to run or running open", () => {
    const course = (statut: string) => ({ course: "Diagonale des Fous (175\u00a0km, 10\u202f150\u00a0m D+)", depart: "jeudi 15/10 à 22:00, Saint-Pierre", statut, podium: ["1. A 23:00:00"] });
    const raid = (statut: string) => ({ resume: "", non_couvert: "", sources: [], a_venir: [], resultats: [], classements: [],
      grand_raid: { edition: "Grand Raid de la Réunion 2026", dates: "du jeudi 15/10 au dimanche 18/10", courses: [course("terminée"), course(statut)], lien: "https://example.org/gr" } }) as unknown as SportAnswer;
    const over = sportPage(O, cached(raid("terminée")), NOW);
    expect(over).toContain(`<details class="pli"><summary><h2 id="h-raid">Grand Raid de la Réunion 2026</h2> <span class="note">·\u00a0du jeudi 15/10 au dimanche 18/10 · terminé</span></summary>`);
    // Its podiums inside, as before.
    expect(over).toMatch(/<summary><h2 id="h-raid">[^]*?<li>1\. A 23:00:00<\/li>[^]*?<\/details>/);
    for (const statut of ["en cours", "à venir"]) {
      const open = sportPage(O, cached(raid(statut)), NOW);
      expect(open).toContain(`<div class="sec-h"><p class="eyebrow">du jeudi 15/10 au dimanche 18/10</p><h2 id="h-raid">Grand Raid de la Réunion 2026</h2>`);
      expect(open).not.toContain(`<summary><h2 id="h-raid">`);
    }
  });

  it("opens today and tomorrow on /evenements, folds the days after, and a genre opens the days that keep an event", () => {
    // Thursday 29/10/2026 at La Réunion.
    const ev = (day: string, i: number) => ({ titre: `Concert ${day} ${i}`, date: `${day}T19:00:00+04:00`, quand: "19:00", genres: ["concert"], lien: "https://example.org", publie_par: "Salle" });
    const evenements = ["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"].flatMap((d) => [ev(d, 1), ev(d, 2), ev(d, 3)]);
    const answer = { resume: "", nombre: evenements.length, evenements, ce_week_end: [], couverture: "", a_savoir: "", sources: [] } as unknown as AgendaAnswer;
    const page = agendaPage(O, cached(answer), NOW);
    expect(count(page, /<details open><summary><h3>/g)).toBe(2);
    expect(count(page, /<details><summary><h3>/g)).toBe(2);
    expect(page).toContain(`<details open><summary><h3>Jeudi <span class="jm">29 octobre</span>\u00a0<span class="note">· 3\u00a0événements</span></h3></summary>`);
    expect(page).toContain(`if(g)document.querySelectorAll("#jours details").forEach((d)=>{if(d.querySelector("li[data-g]:not([hidden])"))d.open=true})`);
    const short = agendaPage(O, cached({ ...answer, evenements: evenements.slice(0, FOLD_ROWS), nombre: FOLD_ROWS }), NOW);
    expect(short).not.toMatch(/<details( open)?><summary><h3>/);
  });

  it("leaves the last day of /nouveautes open and folds the days before it, each day still its <h2> and its anchor", () => {
    const days = parJour();
    expect(NOUVEAUTES.length).toBeGreaterThan(FOLD_ROWS);
    const page = nouveautesPage(O);
    expect(page).toContain(`<div class="sec-h"><h2 id="h-${days[0].jour}">`);
    expect(count(page, /<div class="card"><details><summary><h2 id="h-/g)).toBe(days.length - 1);
    const d = days[1];
    expect(page).toContain(`<details><summary><h2 id="h-${d.jour}"><time datetime="${d.jour}">${d.titre.replace(/(\d+(?:er)?) (\p{L}+)/u, '<span class="jm">$1 $2</span>')}</time>\u00a0<span class="note">· ${d.textes.length}\u00a0nouveauté${d.textes.length > 1 ? "s" : ""}</span></h2></summary>`);
  });

  it("folds each group of streets of /collecte under its rhythm, and a search opens the groups it finds", () => {
    const page = collectePage(O, NOW);
    const groups = count(page, /<div class="card groupe"/g);
    expect(groups).toBeGreaterThan(100);
    // On the island's page, under their commune, folded under its name, its calendars and its streets (h4 under its h3);
    // the streets without a calendar after them, each commune's a group.
    expect(count(page, /<div class="card groupe"[^>]*><details><summary><h[34]>/g)).toBe(groups);
    const communes = [...page.matchAll(/<details class="pli commune"><summary><h3>([^<]+) <small>· (\d+)\u00a0calendriers?, ([\d\u202f\u00a0]+)\u00a0rues?<\/small><\/h3><\/summary>/g)];
    expect(communes.map((m) => m[1].replaceAll("&#39;", "'")).sort()).toEqual([...col.COMMUNES].sort());
    expect(communes.reduce((n, m) => n + Number(m[2]), 0)).toBe(count(page, /<div class="card groupe"[^>]*><details><summary><h4>/g));
    expect(page).not.toMatch(/<details class="pli commune" open/);
    expect(page).toContain('d.hidden=!k;if(t.length>=3&&k)d.open=true');
    expect(collectePage(O, NOW, "Saint-Paul")).not.toContain('<details class="pli commune"');
    expect(page).toContain(`if(t.length>=3)document.querySelectorAll(".groupe>details").forEach((d)=>{if(!d.parentNode.hidden)d.open=true})`);
    // Every street still in the page, for the search.
    expect(count(page, /<ul class="voies plain">/g)).toBe(groups);
    // Its line, the rhythm's first part (with, under it, what parts it from a group that shares it); the whole rhythm
    // the first line inside.
    const sp = collectePage(O, NOW, "Saint-Paul");
    const lines = [...sp.matchAll(/<details><summary><h3>([^<]*)\u00a0<span class="note">· \d+\u00a0rues?<\/span>(?:<br><span class="note">[^<]+<\/span>)?<\/h3><\/summary><p>([^<]*)\.<\/p>/g)];
    expect(lines.length).toBe(count(sp, /<div class="card groupe"[^>]*><details>/g));
    expect(lines.length).toBeGreaterThan(0);
    for (const [, line, whole] of lines) {
      expect(line).not.toContain(";");
      expect(whole.startsWith(`${line}\u00a0; `)).toBe(true);
    }
    // On the island's page, the commune after it, its article kept with its name.
    expect(page).toMatch(/<h4>Ordures ménagères [^<]*\u00a0<span class="note">· Le\u00a0<span>Port,<\/span> \d+\u00a0rues<\/span><\/h4>/);
    // A commune's page: its streets without a calendar in one group, not folded.
    const port = collectePage(O, NOW, "Le Port");
    expect(port).toMatch(/<div class="card groupe" data-c="Le Port" data-r="[^"]*"><ul class="voies plain">/);
    expect(col.COMMUNES).toContain("Le Port");
  });
});
