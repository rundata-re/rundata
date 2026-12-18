import { describe, expect, it } from "vitest";
import { handle, JETON_EQUIPE, sansBalise } from "../src/app.js";
import { Cache } from "../src/cache.js";
import { AGENT, checkAnswer, checkPage, horsPanne, MARGE_DONNEES, MAX_BYTES, PAGES, parseTime, RADAR_HISTORY, sizesOf, sizesSummary, SUIT_LES_DONNEES, taillesSummary, TOOLS } from "../src/bin/check-sources.js";
import type { Hit } from "../src/metrics.js";
import { cles } from "./contexte.js";

// Saturday 24 October 2026, 07:11 in Réunion.
const NOW = new Date("2026-10-24T03:11:00Z");
const SECRET = "secret-de-test-0123456789abcdef";
const tool = (name: string) => TOOLS.find((c) => c.point.startsWith(name))!;
const page = (path: string) => PAGES.find((c) => c.path === path)!;
const answer = (p: unknown) => ({ content: [{ type: "text", text: JSON.stringify(p) }] });
const motifs = (name: string, p: unknown, now = NOW) => checkAnswer(tool(name), answer(p), now).map((x) => x.motif);

describe("the daily check of the sources", () => {
  it("reads the times as the answers write them, in Réunion time", () => {
    expect(parseTime("24/10 15:25 heure de La Réunion", NOW)?.toISOString()).toBe("2026-10-24T11:25:00.000Z");
    expect(parseTime("24/10 06:36", NOW)?.toISOString()).toBe("2026-10-24T02:36:00.000Z");
    expect(parseTime("23/10/2026 à 21:49", NOW)?.toISOString()).toBe("2026-10-23T17:49:00.000Z");
    expect(parseTime("2026-10-22", NOW)?.toISOString()).toBe("2026-10-21T20:00:00.000Z");
    expect(parseTime("2026-10-24T08:00:00.000Z", NOW)?.toISOString()).toBe("2026-10-24T08:00:00.000Z");
    // On the 1st of January, « 31/12 » is the day before, not the end of the year.
    expect(parseTime("31/12 22:00", new Date("2027-01-01T03:00:00Z"))?.toISOString()).toBe("2026-12-31T18:00:00.000Z");
    expect(parseTime("demain 5h00", NOW)).toBeUndefined();
  });

  it("fails on an error, a last copy, an old bulletin", () => {
    expect(checkAnswer(tool("vigilance"), { isError: true, content: [{ type: "text", text: "MCP error -32602" }] }, NOW)[0].motif).toMatch(/^erreur de l'outil : MCP error/);
    expect(motifs("vigilance", { emise: "24/10 06:25 heure de La Réunion", fraicheur: {} })).toEqual([]);
    expect(motifs("vigilance", { emise: "23/10 10:25 heure de La Réunion", fraicheur: {} })).toEqual(["bulletin d'il y a 20,8 h (seuil 18 h)"]);
    const avertissement = "La source « Vigilance météo » n'a pas répondu à notre dernière lecture : ce qui vient d'elle date de notre lecture du 23/10 à 18:00.";
    expect(motifs("vigilance", { emise: "24/10 06:25", fraicheur: { copies_de_secours: [{ source: "Vigilance météo", lue_le: "23/10 18:00" }], avertissement } }))
      .toEqual(["copie de secours de « Vigilance météo », lue le 23/10 18:00, il y a 13,2 h (seuil 6 h)"]);
    // A copy under its threshold is not a problem, and its avertissement is not one either.
    expect(motifs("vigilance", { emise: "24/10 06:25", fraicheur: { copies_de_secours: [{ source: "Vigilance météo", lue_le: "24/10 05:00" }], avertissement } })).toEqual([]);
    expect(motifs("meteo_actuelle", { stations: [{ heure_mesure: "24/10 02:30" }, { heure_mesure: "24/10 06:30" }], fraicheur: {} })).toEqual([]);
    expect(motifs("meteo_actuelle", { stations: [], fraicheur: {} })).toEqual(["mesure absente ou illisible"]);
    // The production's time is heure_mesure (electricite): fresh, three hours old and more, missing.
    expect(motifs("electricite", { production: { heure_mesure: "24/10 06:50 heure de La Réunion", age_min: 21 }, fraicheur: {} })).toEqual([]);
    expect(motifs("electricite", { production: { heure_mesure: "24/10 03:20 heure de La Réunion", age_min: 231 }, fraicheur: {} })).toEqual(["production d'il y a 3,9 h (seuil 3 h)"]);
    expect(motifs("electricite", { production: { heure: "24/10 06:50 heure de La Réunion" }, fraicheur: {} })).toEqual(["production absente ou illisible"]);
  });

  it("fails on a last copy only past its point's threshold, naming its source (the copies of 27 and 28/10)", () => {
    const secours = (name: string, copies: unknown[], now: Date) =>
      motifs(name, { fraicheur: { copies_de_secours: copies, avertissement: "…" } }, now).filter((m) => m.startsWith("copie de secours"));
    // 28/10 07:11, the time of the daily run.
    const at = new Date("2026-10-28T03:11:00Z");
    // The OVPF's earthquakes, silent since 26/10 19:00: over the 6 h of the volcano at 12 h already, and still at 36 h.
    expect(secours("volcan", [{ source: "Séismes sous le volcan", lue_le: "26/10 19:00" }], new Date("2026-10-27T03:11:00Z")))
      .toEqual(["copie de secours de « Séismes sous le volcan », lue le 26/10 19:00, il y a 12,2 h (seuil 6 h)"]);
    expect(secours("volcan", [{ source: "Séismes sous le volcan", lue_le: "26/10 19:00" }], at))
      .toEqual(["copie de secours de « Séismes sous le volcan », lue le 26/10 19:00, il y a 36,2 h (seuil 6 h)"]);
    // The prefecture's press releases at 3 h 30: under the 6 h.
    expect(secours("volcan", [{ source: "Communiqués de presse de la préfecture de La Réunion", lue_le: "28/10 03:41" }], at)).toEqual([]);
    // The airport's METAR at 5 h 40: over the 3 h of the measurement, not the 6 h of the others.
    expect(secours("meteo_actuelle", [{ source: "Observations aéroport (METAR)", lue_le: "28/10 01:31" }], at))
      .toEqual(["copie de secours de « Observations aéroport (METAR) », lue le 28/10 01:31, il y a 5,7 h (seuil 3 h)"]);
    expect(secours("cyclones", [{ source: "Observations aéroport (METAR)", lue_le: "28/10 01:31" }], at)).toEqual([]);
    // The agenda: Saint-Louis at 24 h 17 only, not at 1 h 18, nor the halls at 9 h.
    expect(secours("evenements", [
      { source: "Agenda de Saint-Louis", lue_le: "27/10 06:54" },
      { source: "Agenda de Saint-Louis", lue_le: "28/10 05:53" },
      { source: "Salles de spectacle et de concert de La Réunion", lue_le: "27/10 22:11" },
    ], at)).toEqual(["copie de secours de « Agenda de Saint-Louis », lue le 27/10 06:54, il y a 24,3 h (seuil 24 h)"]);
    // Without a source, a part of the answer; without a time that reads, over the threshold.
    expect(secours("cyclones", [{ lue_le: "27/10 22:00" }], at)).toEqual(["copie de secours d'une partie de la réponse, lue le 27/10 22:00, il y a 9,2 h (seuil 6 h)"]);
    expect(secours("cyclones", [{ source: "CMRS", lue_le: "hier" }, { source: "CMRS" }], at)).toEqual([
      "copie de secours de « CMRS » : date de lecture absente ou illisible",
      "copie de secours de « CMRS » : date de lecture absente ou illisible",
    ]);
  });

  it("judges the radar by its history in KV, not by the copy of the data center the check runs from (6/11)", () => {
    // 6/11 08:14: Météo-France's radar answered HTTP 500; GitHub's data center served its copy of 5/11 11:25.
    const at = new Date("2026-11-06T04:14:30Z");
    const avertissement = "La source « Lame d'eau radar de La Réunion (Météo-France) » n'a pas répondu à notre dernière lecture : ce qui vient d'elle date de notre lecture du 05/11 à 11:25.";
    const stations = [{ heure_mesure: "06/11 08:12" }];
    const radar = { source: "Lame d'eau radar de La Réunion (Météo-France)", lue_le: "05/11 11:25" };
    expect(motifs("meteo_actuelle", { stations, fraicheur: { copies_de_secours: [radar], avertissement } }, at)).toEqual([]);
    expect(motifs("resume_du_jour", { fraicheur: { copies_de_secours: [radar], avertissement } }, at)).toEqual([]);
    // Another source's copy beside it is still judged.
    expect(motifs("meteo_actuelle", { stations, fraicheur: { copies_de_secours: [radar, { source: "Observations aéroport (METAR)", lue_le: "06/11 04:00" }], avertissement } }, at))
      .toEqual(["copie de secours de « Observations aéroport (METAR) », lue le 06/11 04:00, il y a 4,2 h (seuil 3 h)"]);

    // The history: its newest image, the gaps left out (the one of 08:05, the radar answering HTTP 500).
    const history = page(RADAR_HISTORY);
    const rejeu = (entrees: unknown[]) => JSON.stringify({ radar: { w: 125, h: 100, entrees }, heures: null });
    const image = (fin: string) => ({ fin, pannes: [], pluie: "0", mal_vu: "0" });
    const trou = (de: string, a: string) => ({ trou: true, de, a });
    const motifsOf = (body: string, now = at) => checkPage(history, 200, "public, max-age=300", body, now).map((x) => x.motif);
    expect(motifsOf(rejeu([image("2026-11-06T04:00:00Z"), trou("2026-11-06T04:00:00Z", "2026-11-06T04:05:00Z"), image("2026-11-06T04:10:00Z")]))).toEqual([]);
    expect(motifsOf(rejeu([image("2026-11-06T00:30:00Z"), trou("2026-11-06T00:30:00Z", "2026-11-06T04:10:00Z")])))
      .toEqual(["dernière image radar d'il y a 3,7 h (seuil 3 h)"]);
    expect(motifsOf(rejeu([trou("2026-11-06T00:30:00Z", "2026-11-06T04:10:00Z")]))).toEqual(["aucune image radar dans les 6 dernières heures"]);
    expect(motifsOf(JSON.stringify({ radar: null, heures: null }))).toEqual(["aucune image radar dans les 6 dernières heures"]);
    expect(motifsOf("<html>")).toEqual(["réponse illisible"]);
    expect(checkPage(history, 503, "", "", at).map((x) => x.motif)).toEqual(["HTTP 503"]);
    // A JSON file is not a page: no live block nor words of a page looked for.
    expect(motifsOf(rejeu([image("2026-11-06T04:10:00Z")]).replace("0\"", "0\", \"note\": \"ne répond pas\""))).toEqual([]);
  });

  it("fails on the volcano's level unknown, and on an OVPF image left unread for a day", () => {
    const etat = { niveau_orsec: "Alerte 1", communique_prefecture: { niveau: "Alerte 1" }, image_ovpf_plus_recente: true };
    expect(motifs("volcan", { etat, publications_ovpf: [{ date: "23/10 19:46 heure de La Réunion", image: true }], fraicheur: {} })).toEqual([]);
    expect(motifs("volcan", { etat, publications_ovpf: [{ date: "23/10 06:46 heure de La Réunion", image: true }], fraicheur: {} }))
      .toEqual(["la publication la plus récente de l'OVPF est une image non lue depuis 24,4 h"]);
    expect(motifs("volcan", { etat: { niveau_orsec: "non lu par rundata.re, à vérifier sur reunion.gouv.fr" }, fraicheur: {} }))
      .toEqual(["niveau ORSEC inconnu (« non lu par rundata.re, à vérifier sur reunion.gouv.fr »)"]);
    expect(motifs("volcan", { etat: { niveau_orsec: "Alerte 1" }, fraicheur: {} })).toEqual(["niveau Alerte 1 sans communiqué de la préfecture lu"]);
    expect(motifs("volcan", { etat: { niveau_orsec: "Vigilance" }, fraicheur: {} })).toEqual([]);
    // An alert 2 with no eruption read is flagged, unless the OVPF said the eruption stopped (the level stays until the next release).
    const alerte2 = { niveau_orsec: "Alerte 2-2", eruption_en_cours: false, communique_prefecture: { niveau: "Alerte 2-2" } };
    expect(motifs("volcan", { etat: alerte2, fraicheur: {} })).toEqual(["Alerte 2 sans éruption en cours dans l'état lu"]);
    expect(motifs("volcan", { etat: { ...alerte2, eruption_ovpf: { en_cours: false, date: "2026-04-12T19:10:00Z", lien: "https://bsky.app/x" } }, fraicheur: {} })).toEqual([]);
    // A newer end of an eruption than the last eruption's dates, kept by hand: to date.
    expect(motifs("volcan", { etat: { niveau_orsec: "Vigilance", derniere_eruption_a_dater: { date: "20/10 14:00 heure de La Réunion", lien: "https://bsky.app/x" } }, fraicheur: {} }))
      .toEqual(["l'OVPF a annoncé la fin d'une éruption le 20/10 14:00 heure de La Réunion (https://bsky.app/x) : dater la dernière éruption dans volcan-historique.ts"]);
  });

  it("checks the buses' real time and the month's fuel prices", () => {
    expect(motifs("transports", { horaires: "Car Jaune : heures annoncées en direct par le réseau (flux de 07:02) quand le bus y figure", fraicheur: {} })).toEqual([]);
    expect(motifs("transports", { horaires: "Car Jaune : heures annoncées en direct par le réseau (flux de 05:40) quand le bus y figure", fraicheur: {} }))
      .toEqual(["flux temps réel d'il y a 1,5 h (seuil 30 min)"]);
    expect(motifs("transports", { horaires: "théoriques, publiés par chaque réseau", fraicheur: {} })).toEqual(["pas de temps réel dans les départs"]);
    expect(motifs("carburants", { en_vigueur_depuis: "1er octobre 2026", fraicheur: {} })).toEqual([]);
    expect(motifs("carburants", { en_vigueur_depuis: "1er octobre 2026", fraicheur: {} }, new Date("2026-11-03T03:11:00Z"))).toEqual(["prix en vigueur depuis « 1er octobre 2026 », pas novembre 2026"]);
    // The 1st and the 2nd, the new order may not be read yet.
    expect(motifs("carburants", { en_vigueur_depuis: "1er octobre 2026", fraicheur: {} }, new Date("2026-11-02T03:11:00Z"))).toEqual([]);
  });

  // 11/11/2026: resume_du_jour (Saint-Paul) at 11.8 KB, and nothing left to say which part had grown.
  it("says the bytes of each part of an answer past its size, the largest first, never their content", () => {
    const now = new Date("2026-11-11T10:47:00Z");
    const c = TOOLS.find((x) => x.point === "resume_du_jour (Saint-Paul)")!;
    const answer = { evenements_du_jour: { liste: ["é".repeat(6_000)] }, sources: ["x".repeat(4_000)], lien: "https://rundata.re/aujourdhui/saint-paul", fraicheur: {} };
    const [p] = checkAnswer(c, { content: [{ type: "text", text: JSON.stringify(answer) }] }, now);
    expect(p.motif).toBe("réponse de 16,1\u00a0Ko, au-delà de 15,8\u00a0Ko"); // 10,5 plus a half: its size follows the day's data
    expect(p.blocs).toEqual([["evenements_du_jour", 12_014], ["sources", 4_004], ["lien", 42], ["fraicheur", 2]]);
    expect(sizesOf({ a: "é", b: [1, 2] })).toEqual([["b", 5], ["a", 4]]);
    const summary = sizesSummary([p, { point: "maree (Saint-Pierre)", motif: "marée absente" }]);
    expect(summary).toBe(
      "\n### resume_du_jour (Saint-Paul) : taille de chaque bloc\n\n| Bloc | Octets |\n|---|---|\n" +
        "| evenements_du_jour | 12\u202f014 |\n| sources | 4\u202f004 |\n| lien | 42 |\n| fraicheur | 2 |\n",
    );
    expect(summary).not.toContain("é");
    expect(sizesSummary([{ point: "maree (Saint-Pierre)", motif: "marée absente" }])).toBe("");
    // Under its size: no parts said.
    expect(checkAnswer(c, { content: [{ type: "text", text: JSON.stringify({ lien: "x", fraicheur: {} }) }] }, now)).toEqual([]);
  });

  it("checks the size of each answer, the vigilance and the cyclones apart", () => {
    expect(Object.keys(MAX_BYTES).filter((k) => !TOOLS.some((c) => c.point === k))).toEqual([]);
    expect(TOOLS.filter((c) => !(c.point in MAX_BYTES)).map((c) => c.point)).toEqual(["vigilance_meteo", "cyclones"]);
    // The answers of 13 to 33 KB read on 23/11/2026, each with the place that made it the biggest.
    expect(TOOLS.find((c) => c.point === "annuaire_services_publics (enfants, Saint-Denis)")?.args).toEqual({ quoi: "enfants", lieu: "Saint-Denis" });
    expect(TOOLS.find((c) => c.point === "qualite_eau (Saint-Paul)")?.args).toEqual({ lieu: "Saint-Paul" });
    expect(TOOLS.find((c) => c.point === "sentiers_randonnee (île)")?.args).toEqual({});
    expect(TOOLS.find((c) => c.point === "resume_du_jour (Saint-Denis)")?.args).toEqual({ lieu: "Saint-Denis" });
    for (const k of ["qualite_eau (Saint-Paul)", "sentiers_randonnee (île)", "resume_du_jour (Saint-Denis)", "meteo_actuelle (Saint-Denis)"]) expect(SUIT_LES_DONNEES.has(k), k).toBe(true);
    const big = { resume: "x".repeat(40_000) };
    expect(motifs("volcan_seismes", big)).toContain("réponse de 40\u00a0Ko, au-delà de 12,2\u00a0Ko");
    expect(motifs("volcan_seismes", { resume: "x".repeat(10_000) }).some((m) => m.startsWith("réponse de"))).toBe(false);
    // Counted in bytes, as it travels: an accented letter weighs two.
    expect(motifs("electricite", { resume: "é".repeat(5_500) }).some((m) => m.startsWith("réponse de"))).toBe(true);
    expect(motifs("cyclones", big)).toEqual([]);
  });

  // 18/12/2026: the OVPF silent all night, volcan_seismes at 12,9 Ko, 1,3 Ko of them its last copies, said.
  it("holds an answer to its cap without what it says only while a source is silent, which stays in it", () => {
    const copie = { source: "Séismes localisés par l'OVPF-IPGP", lue_le: "18/12 07:00" };
    const panne = {
      resume: "x".repeat(11_000),
      fraicheur: { lue_a: "18/12 07:40", copies_de_secours: [copie, copie, copie], avertissement: "y".repeat(800) },
      injoignable: { texte: "z".repeat(250) },
      seismes: { par_jour: [{ jour: "2026-12-17", nombre: 3, jusqu_a: "22:55" }, { jour: "2026-12-18", non_lu: true }], lus_jusqu_au: "17/12 à 22:55", copie: "La source « Séismes » n'a pas répondu." },
      alertes: [{ jour: "2024-07-02", copie: "https://web.archive.org/web/2024/https://www.reunion.gouv.fr/x" }],
    };
    expect(new TextEncoder().encode(JSON.stringify(panne)).length).toBeGreaterThan(MAX_BYTES.volcan_seismes);
    expect(motifs("volcan_seismes", panne, new Date("2026-12-18T03:45:00Z")).filter((m) => m.startsWith("réponse de"))).toEqual([]);
    // A release's archived link is kept: it is not a silence.
    expect(horsPanne(panne)).toEqual({ resume: panne.resume, fraicheur: { lue_a: "18/12 07:40" }, seismes: { par_jour: [{ jour: "2026-12-17", nombre: 3, jusqu_a: "22:55" }] }, alertes: panne.alertes });
    // The answer itself keeps them.
    expect(panne.fraicheur.copies_de_secours).toHaveLength(3);
    // The rest still counts.
    expect(motifs("volcan_seismes", { ...panne, resume: "x".repeat(12_200) }, new Date("2026-12-18T03:45:00Z")).some((m) => m.startsWith("réponse de"))).toBe(true);
  });

  it("holds each answer to its own cap: at it, nothing; one byte over, the problem", () => {
    for (const [point, max] of Object.entries(MAX_BYTES)) {
      // {"resume":""} is 13 bytes around the text.
      const at = motifs(point, { resume: "x".repeat(max - 13) });
      expect(at.filter((m) => m.startsWith("réponse de")), point).toEqual([]);
      const over = motifs(point, { resume: "x".repeat(max - 12) });
      expect(over.filter((m) => m.startsWith("réponse de")), point).toHaveLength(1);
      // An answer whose size follows the day's data, warned at its cap, fails past its margin.
      const marge = SUIT_LES_DONNEES.has(point) ? Math.round(max * MARGE_DONNEES) : max;
      const far = checkAnswer(TOOLS.find((c) => c.point === point)!, { content: [{ type: "text", text: JSON.stringify({ resume: "x".repeat(marge - 12) }) }] }, NOW);
      expect(far.filter((p) => p.motif.startsWith("réponse de") && !p.avertissement), point).toHaveLength(1);
    }
  });

  // 23/11/2026: coupures_eau at 12,8 Ko for 12,5, 16 notices of which 9 cuts to come; the job red each morning.
  it("warns, without failing, for an answer whose size follows the day's data, up to its cap plus a half", () => {
    const now = new Date("2026-11-23T04:10:00Z");
    const c = TOOLS.find((x) => x.point === "coupures_eau")!;
    const answer = (n: number) => ({ content: [{ type: "text", text: JSON.stringify({ resume: "x".repeat(n - 13) }) }] });
    const busy = checkAnswer(c, answer(12_800), now);
    expect(busy).toEqual([
      { point: "coupures_eau", motif: "réponse de 12,8\u00a0Ko, au-delà de 12,5\u00a0Ko (taille qui suit les données du jour, échec au-delà de 18,8\u00a0Ko)", blocs: [["resume", 12_789]], avertissement: true },
    ]);
    expect(checkAnswer(c, answer(18_750), now)[0].avertissement).toBe(true);
    // Past the margin, the check fails again, the margin said.
    const [far] = checkAnswer(c, answer(18_751), now);
    expect(far.motif).toBe("réponse de 18,8\u00a0Ko, au-delà de 18,8\u00a0Ko");
    expect(far.avertissement).toBeUndefined();
    // A fixed-form answer keeps its cap as a failure.
    const [carburants] = checkAnswer(TOOLS.find((x) => x.point === "carburants")!, answer(3_001), now);
    expect(carburants.avertissement).toBeUndefined();
    // 01/12/2026: maree at 3 011 bytes for 3 000, the weather vigilance of the day said first: a warning, not a failure.
    const [maree] = checkAnswer(TOOLS.find((x) => x.point === "maree (Saint-Pierre)")!, answer(3_011), now);
    expect(maree.avertissement).toBe(true);
    expect(maree.motif).toBe("réponse de 3\u00a0Ko, au-delà de 3\u00a0Ko (taille qui suit les données du jour, échec au-delà de 4,5\u00a0Ko)");
    // Said in the summary with each part's bytes; nothing without a warning.
    const summary = taillesSummary(busy);
    expect(summary).toContain("### Tailles qui suivent les données du jour : 1 avertissement(s), sans échec");
    expect(summary).toContain("| coupures_eau | réponse de 12,8");
    expect(summary).toContain("| resume | 12\u202f789 |");
    expect(taillesSummary([])).toBe("");
    // Each such answer is one the check reads, with a cap.
    expect([...SUIT_LES_DONNEES].filter((k) => !(k in MAX_BYTES))).toEqual([]);
  });

  it("checks a page: its live block, no source down, its data's day", () => {
    const fresh = '<script type="application/ld+json">{"dateModified":"2026-10-24T02:48:27.282Z"}</script><p>Rien à signaler.</p>';
    expect(checkPage(page("/vigilance"), 200, "public, max-age=60", fresh, NOW)).toEqual([]);
    expect(checkPage(page("/vigilance"), 200, "no-store", fresh, NOW)[0].motif).toBe("servie sans son bloc en direct");
    expect(checkPage(page("/vigilance"), 503, "", "", NOW)[0].motif).toBe("HTTP 503");
    expect(checkPage(page("/trafic"), 200, "", fresh.replace("Rien à signaler.", "Le flux en direct des bus ne répond pas pour le moment."), NOW).map((x) => x.motif)).toEqual(["dit « ne répond pas »"]);
    expect(checkPage(page("/vigilance"), 200, "", fresh.replace("2026-10-24T02", "2026-10-23T22"), NOW).map((x) => x.motif)).toEqual(["donnée d'il y a 4,4 h (seuil 2 h)"]);
    expect(checkPage(page("/carburants"), 200, "", "<h1>Prix des carburants à La Réunion, septembre 2026</h1>", NOW).map((x) => x.motif)).toEqual(["le titre ne dit pas octobre 2026"]);
    expect(checkPage(page("/carburants"), 200, "", '<h1>Prix des carburants à La Réunion, octobre 2026</h1>', NOW)).toEqual([]);
    expect(checkPage(page("/volcan"), 200, "", `${fresh}<p>Accès à l'Enclos : à vérifier sur reunion.gouv.fr</p>`, NOW).map((x) => x.motif)).toEqual(["niveau ou accès à l'Enclos « à vérifier »"]);
  });

  it("is not counted as a visit by the Worker when it sends the team's secret", async () => {
    const hits: Hit[] = [];
    const get = (headers: Record<string, string>) => handle(new Request("https://rundata.re/nouveautes", { headers: { accept: "text/html", "user-agent": AGENT, ...headers } }), new Cache(), () => {}, (h) => hits.push(h));
    cles({ equipe: SECRET });
    try {
      await get({ [JETON_EQUIPE]: SECRET });
      expect(hits).toEqual([]);
      await get({});
      expect(hits).toHaveLength(1);
    } finally {
      cles({ equipe: undefined });
    }
  });

  it("keeps a page asked with the team's secret out of Cloudflare's Web Analytics: no-transform, private, its max-age kept", async () => {
    // Cloudflare's edge writes its beacon into every HTML page unless it says no-transform: the team's browsers counted
    // as visits (666 loads of the beacon on 04/11/2026, 13:15-14:00).
    const get = (path: string, headers: Record<string, string> = {}) => handle(new Request(`https://rundata.re${path}`, { headers: { accept: "text/html", "user-agent": AGENT, ...headers } }), new Cache());
    cles({ equipe: SECRET });
    try {
      const team = await get("/nouveautes", { [JETON_EQUIPE]: SECRET });
      const visitor = await get("/nouveautes");
      expect(visitor.headers.get("cache-control")).toMatch(/^public, max-age=\d+$/);
      expect(team.headers.get("cache-control")).toBe(visitor.headers.get("cache-control")!.replace("public", "private") + ", no-transform");
      // Never « no-store », which the daily check reads as a page without its live block.
      expect(checkPage(PAGES[0], 200, team.headers.get("cache-control")!, "", NOW).map((x) => x.motif)).not.toContain("servie sans son bloc en direct");
      // A wrong secret is a visitor.
      expect((await get("/nouveautes", { [JETON_EQUIPE]: SECRET.slice(0, -1) + "x" })).headers.get("cache-control")).toBe(visitor.headers.get("cache-control"));
      // What is not a page keeps its headers: a feed, the endpoint's answer.
      expect(sansBalise(new Response("{}", { headers: { "content-type": "application/json", "cache-control": "no-store" } })).headers.get("cache-control")).toBe("no-store");
      expect(sansBalise(new Response("<p>", { headers: { "content-type": "text/html", "cache-control": "no-store" } })).headers.get("cache-control")).toBe("no-store, no-transform");
    } finally {
      cles({ equipe: undefined });
    }
  });

  it("leaves out only the calls with the team's secret: not a User-Agent that says « rundata- », nor a wrong secret, nor anyone while no secret is set", async () => {
    const hits: Hit[] = [];
    const page = (ua: string, headers: Record<string, string> = {}) => handle(new Request("https://rundata.re/nouveautes", { headers: { accept: "text/html", "user-agent": ua, ...headers } }), new Cache(), () => {}, (h) => hits.push(h));
    const call = (ua: string, headers: Record<string, string> = {}) =>
      handle(
        new Request("https://rundata.re/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", "user-agent": ua, ...headers },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        }),
        new Cache(),
        () => {},
        (h) => hits.push(h),
      );
    cles({ equipe: SECRET });
    try {
      for (const ua of ["rundata-check/ship", "curl/8.5 rundata-audit", "Mozilla/5.0"]) {
        await page(ua, { [JETON_EQUIPE]: SECRET });
        await call(ua, { [JETON_EQUIPE]: SECRET });
      }
      expect(hits).toEqual([]);
      // Read in the Worker's logs, 24-26/10/2026: anyone may write these.
      for (const ua of ["rundata-check", "rundata-check/ship", "Mozilla/5.0 rundata-check", "curl/8.5 rundata-audit"]) await call(ua);
      await call("rundata-check/ship", { [JETON_EQUIPE]: SECRET.slice(0, -1) + "x" });
      await call("rundata-check/ship", { [JETON_EQUIPE]: SECRET.slice(1) });
      expect(hits.map((h) => h.kind)).toEqual(["rpc", "rpc", "rpc", "rpc", "rpc", "rpc"]);
    } finally {
      cles({ equipe: undefined });
    }
    await page("rundata-check/ship", { [JETON_EQUIPE]: SECRET });
    expect(hits).toHaveLength(7);
  });
});
