import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeText, textOf } from "../src/providers/avis-eau.js";
import type { Info } from "../src/providers/actualites.js";
import { ajouter } from "../src/providers/prefecture-copie.js";
import { type Page, volcanReleases } from "../src/providers/volcan.js";
import { AVANT_2021, avant2021, CHAPEAU, CHAPEAU_OUTIL, type Communique, DERNIERE_ERUPTION, derniereEruptionDates, derniereEruptionText, depuis, EPISODES, episodesDuReleve, FIN_DE_LISTE, liste as listeAlertes, NOTE, PLAN_2021, precedentes, resumeText } from "../src/tools/volcan-historique.js";
import { volcanPage } from "../src/web/volcan.js";
import type { VolcanAnswer } from "../src/web/data.js";

// The prefecture's releases as their Wayback Machine copies gave them on 24/10/2026, by copy.
const FIXTURES: Record<string, string> = {
  "piton-de-la-fournaise-passage-en-alerte-1-a9890.html": "2022-09-19-alerte-1.html",
  "piton-de-la-fournaise-passage-en-alerte-2-1-a9891.html": "2022-09-19-alerte-2-1.html",
  "piton-de-la-fournaise-eruption-arretee-mais-enclos-a9951.html": "2022-10-05-eruption-arretee.html",
  "Piton-de-la-Fournaise-passage-en-alerte-1-fermeture-de-l-enclos3": "2023-07-02-alerte-1.html",
  "Eruption-le-prefet-rappelle-qu-il-est-interdit-et-dangereux-de-tenter-d-acceder-aux-coulees-de-lave": "2023-07-25-rappel.html",
  "Piton-de-la-Fournaise-reouverture-totale-de-l-enclos": "2023-08-31-reouverture-totale.html",
  "Piton-de-la-Fournaise-passage-en-alerte-1-fermeture-de-l-enclos4": "2026-01-01-alerte-1.html",
  "Piton-de-la-Fournaise-retour-en-phase-de-vigilance": "2026-01-02-vigilance.html",
  "Piton-de-la-Fournaise-eruption-dans-l-enclos": "2026-01-18-alerte-2-1.html",
  "Piton-de-la-Fournaise-eruption-dans-l-enclos2": "2026-02-13-alerte-2-1.html",
  "Acces-a-l-enclos-avec-restrictions": "2026-01-27-vigilance.html",
  "Piton-de-la-Fournaise-reouverture-partielle-de-l-enclos": "2026-05-07-vigilance.html",
  // The site before 2022: the breadcrumb with its title, and the article.
  "piton-de-la-fournaise-eruption-en-cours-dans-l-a1635.html": "2016-05-26-alerte-2-2.html",
  "activite-volcanique-au-piton-de-la-fournaise-phase-a1641.html": "2016-05-27-sauvegarde.html",
  "piton-de-la-fournaise-passage-en-alerte-1-eruption-a1971.html": "2016-09-11-alerte-1.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a1972.html": "2016-09-11-alerte-2-2.html",
  "activite-volcanique-au-piton-de-la-fournaise-a2013.html": "2016-09-18-sauvegarde.html",
  "piton-de-la-fournaise-passage-en-alerte-1-eruption-a2515.html": "2017-01-31-alerte-1.html",
  "piton-de-la-fournaise-alerte-2-2-eruption-en-cours-a2516.html": "2017-01-31-alerte-2-2.html",
  "activite-volcanique-au-piton-de-la-fournaise-a2625.html": "2017-02-28-sauvegarde.html",
  "piton-de-la-fournaise-passage-en-alerte-1-eruption-a2834.html": "2017-05-17-alerte-1.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a2837.html": "2017-05-17-alerte-2-2.html",
  "piton-de-la-fournaise-retour-en-vigilance-a2886.html": "2017-06-01-vigilance.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a2994.html": "2017-07-14-alerte-2-2.html",
  "activite-volcanique-au-piton-de-la-fournaise-a3090.html": "2017-08-28-sauvegarde.html",
  "piton-de-la-fournaise-passage-en-alerte-1-eruption-a3747.html": "2018-04-04-alerte-1.html",
  "activite-volcanique-au-piton-de-la-fournaise-a3801.html": "2018-04-13-vigilance.html",
  "piton-de-la-fournaise-passage-en-alerte-1-eruption-a4333.html": "2018-09-15-alerte-1.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a4334.html": "2018-09-15-alerte-2-2.html",
  "activite-volcanique-au-piton-de-la-fournaise-a4497.html": "2018-11-01-sauvegarde.html",
  "piton-de-la-fournaise-passage-en-alerte-1-eruption-a4937.html": "2019-02-16-alerte-1.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a4938.html": "2019-02-18-alerte-2-2.html",
  "piton-de-la-fournaise-passage-en-phase-sauvegarde-a4941.html": "2019-02-19-sauvegarde.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a4948.html": "2019-02-19-alerte-2-2.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a5590.html": "2019-08-11-alerte-2-2.html",
  "piton-de-la-fournaise-retour-en-phase-de-vigilance-a5693.html": "2019-09-03-vigilance.html",
  "piton-de-la-fournaise-passage-en-alerte-1-eruption-a5881.html": "2019-10-21-alerte-1.html",
  "piton-de-la-fournaise-retour-en-phase-de-vigilance-a5902.html": "2019-10-22-vigilance.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a5903.html": "2019-10-25-alerte-2-2.html",
  "activite-volcanique-au-piton-de-la-fournaise-a5915.html": "2019-10-28-sauvegarde.html",
  "piton-de-la-fournaise-passage-en-alerte-2-2-a6476.html": "2020-04-02-alerte-2-2.html",
  "activite-volcanique-au-piton-de-la-fournaise-a6487.html": "2020-04-06-sauvegarde.html",
};
const page = (c: Communique) => {
  const f = FIXTURES[c.copie.split("/").pop()!];
  return decodeText(textOf(readFileSync(new URL(`./fixtures/volcan-historique/${f}`, import.meta.url), "utf8"))).replace(/\s+/g, " ");
};
const dd = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const moments = EPISODES.flatMap((e) => [...e.debut, e.fin, ...(e.puis ? [e.puis] : [])]);
const NOW = new Date("2026-10-24T16:30:00Z");

describe("the alerts before this one", () => {
  it("quotes each release as written, on the day its page gives", () => {
    for (const m of moments) {
      const t = page(m.communique);
      // A passage left out is marked « […] »: the parts, in their order.
      const parts = m.dit.split(" […] ");
      let at = 0;
      for (const part of parts) {
        const i = t.indexOf(part, at);
        expect(i, `${m.communique.copie} : ${part}`).toBeGreaterThanOrEqual(0);
        // A cut leaves out the plan's name or an aside, never a negation, a condition or a restriction.
        if (at) expect(t.slice(at, i), m.communique.copie).not.toMatch(/\b(ne|n’|n'|pas|sauf|si|uniquement|seulement|interdite?s?|jusqu|restreinte?|limitée?)\b/i);
        at = i + part.length;
      }
      expect(t, m.communique.copie).toContain(m.communique.mis_a_jour ? `Mis à jour le ${dd(m.communique.jour)}` : dd(m.communique.jour));
      // The day of the event: the release's own, or written in the words quoted.
      const d = new Date(`${m.jour}T12:00:00Z`);
      if (m.jour !== m.communique.jour) expect(m.dit.replace(" […] ", " "), m.jour).toMatch(new RegExp(`\\b${d.getUTCDate()}(er)? ${MOIS[d.getUTCMonth()]}( ${d.getUTCFullYear()})?`));
    }
  });

  it("keeps the episodes since 2016, each with a start and an end, newest first", () => {
    expect(EPISODES).toHaveLength(17);
    expect(EPISODES.filter((e) => !avant2021(e))).toHaveLength(5);
    expect(EPISODES.at(-1)!.debut[0].jour).toBe("2016-05-26");
    for (const e of EPISODES) {
      expect(e.debut.length).toBeGreaterThan(0);
      expect(e.debut[0].jour >= "2016-01-01").toBe(true);
      expect(e.fin.jour >= e.debut.at(-1)!.jour).toBe(true);
      // No episode across the change of plan.
      expect(e.debut[0].jour < PLAN_2021).toBe(e.fin.jour < PLAN_2021);
    }
    expect(EPISODES.map((e) => e.debut[0].jour)).toEqual([...EPISODES.map((e) => e.debut[0].jour)].sort().reverse());
  });

  it("dates the eruption of February 2026 by the release of its day, quoted as written", () => {
    const feb = EPISODES[0];
    expect(feb.debut).toEqual([expect.objectContaining({ jour: "2026-02-13", quoi: "alerte 2-1", communique: expect.objectContaining({ jour: "2026-02-13" }) })]);
    // The source's typo kept: a quote, not our words.
    expect(feb.debut[0].dit).toContain("(OPVF)");
    expect(feb.debut[0].selon).toBeUndefined();
    expect(page(feb.debut[0].communique)).toContain("Déclenchement du passage en alerte 2.1");
  });

  it("never dates a start by the release of its end, nor by a release published after the end", () => {
    for (const e of EPISODES) {
      for (const m of e.debut) {
        expect(m.communique.copie, m.jour).not.toBe(e.fin.communique.copie);
        expect(m.communique.jour <= e.fin.jour, `${m.jour} : ${m.communique.copie}`).toBe(true);
      }
    }
  });

  it("names the levels before 2021 as the releases of then write them, and the end as the first release out of the alert", () => {
    const older = EPISODES.filter(avant2021);
    expect(new Set(older.flatMap((e) => e.debut.map((m) => m.quoi)))).toEqual(new Set(["alerte 1", "alerte 2-2", "éruption débutée"]));
    expect(new Set(older.map((e) => e.fin.quoi))).toEqual(new Set(["passage en phase de sauvegarde", "retour en phase de vigilance", "retour en phase de vigilance volcanique"]));
    // Each level is in the words quoted, but not the plan's name in « », never nested in our quotes.
    for (const m of older.flatMap((e) => [...e.debut, e.fin])) {
      if (m.quoi !== "éruption débutée") expect(m.dit.toLowerCase(), m.communique.copie).toContain(m.quoi.replace(/^(passage en|retour en) /, ""));
      expect(m.dit).not.toMatch(/[«»]/);
    }
    // April 2018: the start of the eruption, by the release of the next day; its alert 1 lowers the level, not a start.
    const apr = EPISODES.find((e) => e.debut[0].jour === "2018-04-03")!;
    expect(apr.debut).toEqual([expect.objectContaining({ quoi: "éruption débutée", selon: "selon le communiqué du 04/04/2018" })]);
    expect(page(apr.debut[0].communique)).toContain("le préfet de la Réunion a décidé de passer en alerte 1");
  });

  it("labels each end with what its release writes, never what we deduce", () => {
    expect(EPISODES[4].fin).toMatchObject({ jour: "2022-10-05", quoi: "éruption arrêtée", dit: "Éruption arrêtée mais enclos toujours fermé" });
    expect(EPISODES[1].fin).toMatchObject({ jour: "2026-01-27", quoi: "réouverture des sentiers" });
    expect(EPISODES[3].fin).toMatchObject({ jour: "2023-08-31", quoi: "Enclos accessible au public" });
    expect(EPISODES[2].fin.dit).toBe("le préfet de La Réunion décide de revenir en phase de vigilance […] à compter de ce vendredi 2 janvier 2026 midi");
  });

  it("gives the AI each episode reduced to its days, level and link, the last one quoted (answer's size)", () => {
    const p = precedentes();
    expect(p.note.startsWith(CHAPEAU_OUTIL)).toBe(true);
    expect(p.note).toContain("Pour le dernier, les phrases des communiqués sont citées telles quelles\u00a0; celles des autres sont sur https://rundata.re/volcan#alertes-precedentes.");
    expect(p.episodes[0]).toMatchObject({ debut: "13/02/2026", fin: "07/05/2026, retour en phase de vigilance", niveau: "alerte 2-1", lien: EPISODES[0].debut[0].communique.copie });
    expect(p.episodes[0].citations!.fin).toContain("(communiqué du 07/05/2026 : https://web.archive.org/");
    expect(p.episodes.slice(1).every((e) => !("citations" in e) && !/«/.test(JSON.stringify(e)))).toBe(true);
    expect(p.episodes[1]).toEqual({ debut: "18/01/2026", fin: "27/01/2026, réouverture des sentiers", niveau: "alerte 2-1", lien: EPISODES[1].debut[0].communique.copie });
    // Two starts the same day, then on two days; the start dated by the next day's release.
    expect(p.episodes.find((e) => e.debut === "02/07/2023")!.niveau).toBe("alerte 1, puis alerte 2-1");
    const fev2019 = p.episodes.find((e) => e.debut === "16/02/2019")!;
    expect(fev2019.niveau).toBe("alerte 1, puis alerte 2-2 le 18/02/2019");
    // A new alert the day of the end, without its end: still said, with its release.
    expect(fev2019.puis).toMatch(/^Le même jour, nouvelle alerte 2-2 \(communiqué du 19\/02\/2019 : https:\/\/web\.archive\.org\/.+\)\. Sa fin n'est pas dans les communiqués retrouvés\.$/);
    expect(p.episodes.find((e) => e.debut === "03/04/2018")!.niveau).toBe("éruption débutée (selon le communiqué du 04/04/2018)");
    expect(p.episodes).toHaveLength(EPISODES.length);
  });

  it("tells the AI and the page what the list is, with the copies' links", async () => {
    const p = precedentes();
    expect(p.note).toContain("Ce n'est pas un historique complet");
    expect(p.note).toContain(AVANT_2021);
    expect(p.episodes[0].citations!.debut[0]).toBe("13/02/2026, alerte 2-1 : « L’observatoire volcanologique du piton de la Fournaise (OPVF) a enregistré à 09h25 une crise sismique, le trémor volcanique synonyme d’arrivée du magma à proximité de la surface a été enregistré depuis 10h00 (heure locale). » (communiqué du 13/02/2026 : https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Piton-de-la-Fournaise-eruption-dans-l-enclos2)");
    // No link of ours carries another assistant's tag.
    expect(JSON.stringify(p)).not.toContain("utm_source");
    expect(resumeText()).toBe(
      "Alertes précédentes dont le début et la fin sont écrits dans un communiqué de la préfecture (liste partielle, depuis 2016\u00a0; avant novembre 2021, les niveaux du plan précédent) : " +
        "13/02/2026 alerte 2-1 → 07/05/2026 retour en phase de vigilance\u00a0; 18/01/2026 alerte 2-1 → 27/01/2026 réouverture des sentiers\u00a0; " +
        "01/01/2026 alerte 1 → 02/01/2026 retour en phase de vigilance\u00a0; 02/07/2023 alerte 1, 02/07/2023 alerte 2-1 → 31/08/2023 Enclos accessible au public\u00a0; " +
        "19/09/2022 alerte 1, 19/09/2022 alerte 2-1 → 05/10/2022 éruption arrêtée\u00a0; " +
        "02/04/2020 alerte 2-2 → 06/04/2020 passage en phase de sauvegarde\u00a0; 25/10/2019 alerte 2-2 → 28/10/2019 passage en phase de sauvegarde\u00a0; " +
        "21/10/2019 alerte 1 → 23/10/2019 retour en phase de vigilance\u00a0; 11/08/2019 alerte 2-2 → 04/09/2019 retour en phase de vigilance\u00a0; " +
        "16/02/2019 alerte 1, 18/02/2019 alerte 2-2 → 19/02/2019 passage en phase de sauvegarde (le même jour, nouvelle alerte 2-2 : sa fin n'est pas dans les communiqués retrouvés)\u00a0; 15/09/2018 alerte 1, 15/09/2018 alerte 2-2 → 01/11/2018 passage en phase de sauvegarde\u00a0; " +
        "03/04/2018 éruption débutée (selon le communiqué du 04/04/2018) → 14/04/2018 retour en phase de vigilance volcanique\u00a0; 14/07/2017 alerte 2-2 → 28/08/2017 passage en phase de sauvegarde\u00a0; " +
        "17/05/2017 alerte 1, 17/05/2017 alerte 2-2 → 02/06/2017 retour en phase de vigilance\u00a0; 31/01/2017 alerte 1, 31/01/2017 alerte 2-2 → 28/02/2017 passage en phase de sauvegarde\u00a0; " +
        "11/09/2016 alerte 1, 11/09/2016 alerte 2-2 → 18/09/2016 passage en phase de sauvegarde\u00a0; 26/05/2016 alerte 2-2 → 27/05/2016 passage en phase de sauvegarde.",
    );
    const html = volcanPage("https://rundata.re", { value: { resume: "", sources: [], avertissements: [] } as unknown as VolcanAnswer, fetchedAt: NOW, stale: false }, NOW);
    // Folded whole, its title and count in view: a link to #alertes-precedentes opens it (UNFOLD_SCRIPT).
    expect(html).toContain(`<section id="alertes-precedentes" aria-labelledby="h-alertes"><details class="pli"><summary><h2 id="h-alertes">Les alertes précédentes <small>· 17\u00a0alertes depuis 2016</small></h2></summary><p>${CHAPEAU.replace(/'/g, "&#39;")}</p>`);
    expect(html).not.toContain('<details class="pli" open');
    // Whose the end is: the prefecture's release, often weeks after the stop the OVPF announces.
    expect(CHAPEAU).toContain("Les phrases sont citées telles quelles. Leur fin est celle de la préfecture, qui lève l'alerte par un communiqué, parfois des semaines après l'arrêt de l'éruption annoncé par l'OVPF. Ce n'est pas");
    expect(html).toContain(`<li><b>05/10/2022</b>, éruption arrêtée\u00a0: «\u00a0Éruption arrêtée mais enclos toujours fermé\u00a0» <a href="https://web.archive.org/web/20221005174746/https://www.reunion.gouv.fr/piton-de-la-fournaise-eruption-arretee-mais-enclos-a9951.html">communiqué du 05/10/2022<span class="sr">\u00a0: éruption arrêtée</span> →</a></li>`);
    expect(html).toContain("communiqué mis à jour le 06/09/2023<span class=\"sr\">\u00a0: Enclos accessible au public</span> →");
    // February 2026 dated by the release of its day, quoted as written: no « selon », never the end's release.
    expect(html).toContain(`<li><b>13/02/2026</b>, alerte 2-1\u00a0: «\u00a0L’observatoire volcanologique du piton de la Fournaise (OPVF)`);
    expect(html).not.toContain("selon le communiqué du 07/05/2026");
    // Before 2021, folded under the note, after the five since the plan.
    const section = html.slice(html.indexOf(`<section id="alertes-precedentes"`), html.indexOf("</section>", html.indexOf(`<section id="alertes-precedentes"`)));
    const [recent, older] = section.split("<details>");
    expect(recent.match(/<li class="card">/g)).toHaveLength(5);
    expect(older).toMatch(/^<summary>De 2016 à novembre 2021 \(12\u00a0épisodes\)<\/summary><p class="note">Avant novembre 2021, les niveaux d&#39;alerte étaient ceux du plan précédent\u00a0: ils sont cités tels que les communiqués les écrivent.<\/p><ul class="posts">/);
    expect(older.match(/<li class="card">/g)).toHaveLength(12);
    // February 2019: the alert again the same day, said after the end, or the reader thinks all stopped on 19/02.
    expect(older).toContain(`<p>Le même jour, nouvelle alerte 2-2\u00a0: «\u00a0le Préfet a décidé la mise en œuvre de la phase d’alerte 2-2 […] ce mardi 19 février à 18h30\u00a0» (<a href="https://web.archive.org/web/20190222142555/http://www.reunion.gouv.fr/piton-de-la-fournaise-passage-en-alerte-2-2-a4948.html">communiqué du 19/02/2019<span class="sr">\u00a0: alerte 2-2</span> →</a>). Sa fin n&#39;est pas dans les communiqués retrouvés.</p></li>`);
    expect(older.match(/Le même jour/g)).toHaveLength(1);
    const feb2019 = p.episodes.find((e) => e.fin.startsWith("19/02/2019"))!;
    expect(feb2019.puis).toBe("Le même jour, nouvelle alerte 2-2 (communiqué du 19/02/2019 : https://web.archive.org/web/20190222142555/http://www.reunion.gouv.fr/piton-de-la-fournaise-passage-en-alerte-2-2-a4948.html). Sa fin n'est pas dans les communiqués retrouvés.");
    expect(p.episodes.filter((e) => "puis" in e)).toHaveLength(1);
    expect(older).toContain(`<li><b>26/05/2016</b>, alerte 2-2\u00a0: «\u00a0le préfet de la Réunion a déclenché ce jour (jeudi 26 mai 2016) à 8h30 l’alerte 2-2\u00a0» <a href="https://web.archive.org/web/20160530083219/http://www.reunion.gouv.fr/piton-de-la-fournaise-eruption-en-cours-dans-l-a1635.html">communiqué du 26/05/2016<span class="sr">\u00a0: alerte 2-2</span> →</a></li>`);
  });
});

describe("a release newer than the list", () => {
  const release = { niveau: "Vigilance", titre: "Retour en phase de vigilance", lien: "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Retour-en-phase-de-vigilance", jour: "2026-10-26" };

  it("is said after the list, in the short answer and on the page, so that the list is not read as the latest alerts", () => {
    expect(FIN_DE_LISTE).toBe("2026-05-07");
    expect(depuis(release)).toBe("Cette liste s'arrête au 07/05/2026 : les communiqués publiés depuis n'y sont pas encore, le dernier « Retour en phase de vigilance » du 26/10/2026 (https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Retour-en-phase-de-vigilance).");
    // A release the list already tells, or none: nothing.
    expect(depuis({ ...release, jour: "2026-05-07" })).toBeUndefined();
    expect(depuis(undefined)).toBeUndefined();
    const html = volcanPage("https://rundata.re", { value: { resume: "", sources: [], avertissements: [], etat: { eruption_en_cours: false, niveau_orsec: "Vigilance", communique_prefecture: release } } as unknown as VolcanAnswer, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain("<p class=\"note\">Cette liste s&#39;arrête au 07/05/2026 : les communiqués publiés depuis n&#39;y sont pas encore, le dernier « Retour en phase de vigilance », <a href=\"https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Retour-en-phase-de-vigilance\">communiqué du 26/10/2026</a>.</p>");
    // The address said in the tool only: on the page, the link.
    expect(html).not.toContain("(https://www.reunion.gouv.fr/Actualites");
    const sansLien = volcanPage("https://rundata.re", { value: { resume: "", sources: [], avertissements: [], etat: { eruption_en_cours: false, niveau_orsec: "Vigilance", communique_prefecture: { ...release, lien: "" } } } as unknown as VolcanAnswer, fetchedAt: NOW, stale: false }, NOW);
    expect(sansLien).toMatch(/le dernier .{0,3}Retour en phase de vigilance.{0,3} du 26\/10\/2026\.<\/p>/);
  });
});

describe("the last eruption, the OVPF's dates", () => {
  it("says its days in words, the year on both when they differ, with the OVPF's post", () => {
    expect(derniereEruptionText()).toBe("Dernière éruption : du 13 février au 12 avril 2026, selon l'OVPF (https://bsky.app/profile/ovpf.bsky.social/post/3mjdrynd4ns2g).");
    expect(derniereEruptionDates({ debut: "2026-12-28", fin: "2027-01-03" })).toBe("du 28 décembre 2026 au 3 janvier 2027");
    expect(derniereEruptionDates({ debut: "2026-04-03", fin: "2026-04-12" })).toBe("du 3 au 12 avril 2026");
    expect(derniereEruptionDates({ debut: "2026-04-03", fin: "2026-04-03" })).toBe("le 3 avril 2026");
    expect(derniereEruptionDates({ debut: "2026-10-30", fin: "2026-11-01" })).toBe("du 30 octobre au 1er novembre 2026");
    // The end post is newer than the end it tells of: posted the next morning.
    expect(Date.parse(DERNIERE_ERUPTION.publiee)).toBeGreaterThan(Date.parse(`${DERNIERE_ERUPTION.fin}T00:00:00+04:00`));
  });
});

describe("the collector's record of the alerts after the list", () => {
  // The prefecture's list as the collector read it on 05/11/2026: the two releases of October 2026, and others.
  const info = (titre: string, lien: string, jour: string): Info => ({ titre, lien, publie: `${jour}T08:00:00.000Z`, heure: false, media: "Préfecture de La Réunion", communes: [] });
  const GOUV = "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/";
  const alerte1 = info("Piton de la Fournaise : passage en alerte 1, fermeture de l’enclos", `${GOUV}Piton-de-la-Fournaise-passage-en-alerte-1-fermeture-de-l-enclos5`, "2026-10-24");
  const vigilance = info("Retour en phase de vigilance", `${GOUV}Retour-en-phase-de-vigilance`, "2026-10-26");
  const liste = [
    info("Contrôle sur le domaine public maritime", `${GOUV}Controle-sur-le-domaine-public-maritime`, "2026-11-03"),
    info("Sécurisation des activités nautiques", `${GOUV}Securisation-des-activites-nautiques`, "2026-10-28"),
    vigilance,
    info("Violences urbaines à La Réunion : bilan de la nuit", `${GOUV}Violences-urbaines`, "2026-10-25"),
    alerte1,
    info("Piton de la Fournaise : le préfet rappelle les règles d'accès", `${GOUV}Piton-de-la-Fournaise-rappel`, "2026-10-20"),
  ];
  // « Retour en phase de vigilance »: its page alone names the volcano (26/10/2026).
  const pages = new Map<string, Page>([[vigilance.lien, { titre: "Piton de la Fournaise : réouverture partielle de l’enclos", phrases: ["Le préfet de La Réunion décide le retour en phase de vigilance du Piton de la Fournaise."] }]]);
  const NOW5 = new Date("2026-11-05T02:30:00Z");

  it("keeps the releases about the volcano that declare a phase, oldest first, and leaves out those that declare none", () => {
    const { phases, sans_phase } = volcanReleases(liste, pages);
    expect(phases.map((p) => [p.jour, p.niveau, p.titre])).toEqual([["2026-10-24", "Alerte 1", alerte1.titre], ["2026-10-26", "Vigilance", "Retour en phase de vigilance"]]);
    expect(sans_phase.map((r) => r.titre)).toEqual(["Piton de la Fournaise : le préfet rappelle les règles d'accès"]);
  });

  it("only ever adds: an entry is never removed nor written again, even when the list says otherwise", () => {
    const { phases } = volcanReleases(liste, pages);
    const found = phases.map((p) => ({ jour: p.jour, titre: p.titre, lien: p.lien, niveau: p.niveau }));
    const first = ajouter([], found, NOW5);
    expect(first.added).toHaveLength(2);
    expect(first.entrees[0]).toEqual({ jour: "2026-10-24", titre: alerte1.titre, lien: alerte1.lien, niveau: "Alerte 1", releve_le: "2026-11-05T02:30:00.000Z" });
    // Read again: nothing added. Its title changed on the site, then gone from the list: the entry kept as it was.
    const again = ajouter(first.entrees, [{ ...found[0], titre: "Autre titre" }], new Date("2026-11-06T00:00:00Z"));
    expect(again.added).toEqual([]);
    expect(again.entrees).toEqual(first.entrees);
    expect(ajouter(first.entrees, [], NOW5).entrees).toEqual(first.entrees);
  });

  it("tells October 2026 after the list written by hand, the titles quoted as written, the links the prefecture's", () => {
    const { entrees } = ajouter([], volcanReleases(liste, pages).phases.map((p) => ({ jour: p.jour, titre: p.titre, lien: p.lien, niveau: p.niveau })), NOW5);
    const [oct] = episodesDuReleve(entrees);
    expect(oct).toEqual({
      debut: [{ jour: "2026-10-24", quoi: "alerte 1", dit: alerte1.titre, communique: { jour: "2026-10-24", titre: alerte1.titre, copie: alerte1.lien, releve: true } }],
      fin: { jour: "2026-10-26", quoi: "retour en phase de vigilance", dit: "Retour en phase de vigilance", communique: { jour: "2026-10-26", titre: "Retour en phase de vigilance", copie: vigilance.lien, releve: true } },
    });
    const all = listeAlertes(entrees);
    expect(all).toHaveLength(EPISODES.length + 1);
    expect(all[1]).toBe(EPISODES[0]);
    expect(resumeText(3, all)).toMatch(/: 24\/10\/2026 alerte 1 → 26\/10\/2026 retour en phase de vigilance ; 13\/02\/2026 alerte 2-1 → 07\/05\/2026 retour en phase de vigilance ; 18\/01\/2026 /);
    expect(precedentes(all).episodes[0].citations!.debut[0]).toBe(`24/10/2026, alerte 1 : « ${alerte1.titre} » (communiqué du 24/10/2026 : ${alerte1.lien})`);
    expect(precedentes(all).note).toContain(`${NOTE} Les épisodes après le 07/05/2026 sont relevés au fil des communiqués de la préfecture : leurs liens mènent à son site.`);
    expect(precedentes().note).not.toContain("relevés au fil");
    // The release in force is the end of the list now: nothing said after it.
    expect(depuis({ titre: vigilance.titre, jour: "2026-10-26", lien: vigilance.lien }, all)).toBeUndefined();
    const html = volcanPage("https://rundata.re", { value: { resume: "", sources: [], avertissements: [], etat: { eruption_en_cours: false, niveau_orsec: "Vigilance", communique_prefecture: { niveau: "Vigilance", ...vigilance, jour: "2026-10-26" } }, releve: entrees } as unknown as VolcanAnswer, fetchedAt: NOW, stale: false }, NOW);
    // The page's spaces before « : » and inside « » are no-break ones (typo).
    expect(html.replace(/[\u00a0\u202f]/g, " ")).toContain(`<li><b>24/10/2026</b>, alerte 1 : « Piton de la Fournaise : passage en alerte 1, fermeture de l’enclos » <a href="${alerte1.lien}">communiqué du 24/10/2026<span class="sr"> : alerte 1</span> →</a></li>`);
    expect(html).not.toContain("Cette liste s&#39;arrête au");
    expect(html).toContain("leurs liens mènent à son site.");
  });

  it("leaves out an alert without its end yet, and what the list written by hand already tells", () => {
    const e = (jour: string, niveau: string, titre: string) => ({ jour, titre, lien: `${GOUV}${jour}`, niveau, releve_le: "2026-11-05T00:00:00Z" });
    expect(episodesDuReleve([e("2026-05-07", "Vigilance", "Retour en phase de vigilance"), e("2026-11-10", "Alerte 1", "Piton de la Fournaise : passage en alerte 1")])).toEqual([]);
    // An eruption the same day as its alert 1, then the phase de sauvegarde, then the return to vigilance: one episode.
    const [one] = episodesDuReleve([
      e("2026-12-02", "Vigilance", "Piton de la Fournaise : retour en phase de vigilance"),
      e("2026-11-20", "Sauvegarde", "Piton de la Fournaise : passage en phase de sauvegarde"),
      e("2026-11-10", "Alerte 2-1", "Piton de la Fournaise : passage en alerte 2-1, éruption dans l'enclos"),
      e("2026-11-10", "Alerte 1", "Piton de la Fournaise : passage en alerte 1"),
    ]);
    expect(one.debut.map((m) => `${m.jour} ${m.quoi}`)).toEqual(["2026-11-10 alerte 1", "2026-11-10 alerte 2-1"]);
    expect(`${one.fin.jour} ${one.fin.quoi}`).toBe("2026-12-02 retour en phase de vigilance");
  });
});
