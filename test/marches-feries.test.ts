import { describe, expect, it } from "vitest";
import { marchesDesJours, periode } from "../src/tools/agenda.js";
import { resume } from "../src/tools/resume.js";
import { aujourdhuiPage } from "../src/web/aujourdhui.js";
import { marchesCount, marchesSection } from "../src/web/marches-agenda.js";
import { pageOf } from "../src/web/places.js";
import { CHANGEMENTS, FERIE, apart, ferieDu, heldOn, marchesDuJour, type Changement } from "../src/vie/marches.js";

// A public holiday leaves a market's line, said neither held nor cancelled; a change of day its town hall announced is
// said with that announcement and its date, the day it leaves and the day it takes, and no longer after its end date.
const at = (day: string, hour = 9) => new Date(`${day}T${String(hour - 4).padStart(2, "0")}:00:00Z`);
const SAINT_JOSEPH = "https://saintjoseph.re/Modification-exceptionnelle-des";

describe("a market on a public holiday", () => {
  it("keeps its line with its usual hours, and says the town hall did not say whether it is held", () => {
    expect(ferieDu("2026-12-25")).toBe("Noël");
    // Friday 25/12/2026: La Rivière's market (Saint-Louis), on Fridays from 6 to 13.
    const [m] = marchesDuJour("2026-12-25", "Saint-Louis", at("2026-12-25", 15)).filter((x) => x.nom === "Marché forain de La Rivière");
    expect(m.horaires).toBe(`${FERIE} (Noël\u00a0; habituellement de 6\u00a0h à 13\u00a0h)`);
    expect(FERIE).toBe("jour férié\u00a0: la mairie n'a pas dit si ce marché se tient");
    // Never said over at its usual hours, held, closed or cancelled.
    expect(m.termine).toBeUndefined();
    expect(JSON.stringify({ ...m, adresse: undefined })).not.toMatch(/\bouvert|\bfermé|annulé|terminé/i);
    // Its source stays its own.
    expect(m.d_apres).toMatch(/site lu le \d\d\/\d\d\/\d{4}/);
  });

  it("is said so by a market open all week, and by none on an ordinary day", () => {
    // Saturday 26/12 is no holiday: hours as usual.
    expect(marchesDuJour("2026-12-26").every((m) => !m.horaires.startsWith(FERIE))).toBe(true);
    const covered = apart("Saint-Pierre", at("2027-01-01")).filter((m) => m.horaires_aujourd_hui !== "fermé aujourd'hui");
    expect(covered.length).toBeGreaterThan(0);
    for (const m of covered) expect(m.horaires_aujourd_hui).toMatch(/^jour férié\u00a0: la mairie n'a pas dit si ce marché se tient \(jour de l'an\u00a0; habituellement de /);
  });

  it("is said the same in the tool evenements, on /evenements and in the day of the commune", () => {
    const tool = marchesDesJours(periode("2026-12-25", at("2026-12-23")), "Saint-Louis", true)!;
    expect(tool.jours[0].marches.find((m) => m.nom === "Marché forain de La Rivière")?.horaires).toMatch(/^jour férié/);
    expect(marchesSection(["2026-12-25"], (d) => d)).toContain(`<span class="q-none">jour férié\u00a0: la mairie n&#39;a pas dit si ce marché se tient (Noël\u00a0; habituellement de 6\u00a0h à 13\u00a0h)</span>`);
    const sl = pageOf("saint-louis")!;
    const r = resume(sl, {} as never, at("2026-12-25"));
    expect(r.marches_du_jour!.liste.find((m) => m.nom === "Marché forain de La Rivière")?.horaires_aujourd_hui).toMatch(/^jour férié/);
    // One level of brackets in the summary, and never « marché aujourd'hui ».
    expect(r.resume).toContain("marché, jour férié : Marché forain de La Rivière, la mairie n'a pas dit si ce marché se tient (Noël\u00a0; habituellement de 6\u00a0h à 13\u00a0h)");
    expect(r.resume).not.toMatch(/marché aujourd'hui[^,]*La Rivière/);
  });

  it("is said « Marché, jour férié » on /aujourdhui, with the town hall's doubt, never « Marché aujourd'hui »", () => {
    const sl = pageOf("saint-louis")!;
    const html = aujourdhuiPage("https://rundata.re", sl, resume(sl, {} as never, at("2026-12-25")), null);
    expect(html).toMatch(/<li>Marché, jour férié : <a [^>]*><b>Marché forain de La Rivière<\/b><\/a> <span class="note">la mairie n&#39;a pas dit si ce marché se tient \(Noël\u00a0; habituellement de 6\u00a0h à 13\u00a0h\)/);
    expect(html).not.toMatch(/Marché aujourd'hui : <a [^>]*><b>Marché forain de La Rivière/);
    // The head of its text, « jour férié : », is the label's: not said twice.
    expect(html).not.toMatch(/Marché, jour férié : <a [^>]*>.*?<\/a> <span class="note">jour férié/);
  });

  it("keeps the town hall's doubt for a market whose hours no source gives (Saint-Paul, Wednesday 14/07/2027)", () => {
    const sp = pageOf("saint-paul")!;
    const manque = (day: string) => resume(sp, {} as never, at(day)).marches_du_jour?.heures_non_trouvees?.find((m) => m.nom === "Marché le Mercredi")?.manque;
    expect(manque("2027-07-14")).toMatch(/^heures non données .+\u00a0; jour férié\u00a0: la mairie n'a pas dit si ce marché se tient \(14 juillet\)$/);
    // An ordinary Wednesday: no holiday said.
    expect(manque("2027-07-07")).toMatch(/^heures non données /);
    expect(manque("2027-07-07")).not.toMatch(/férié/);
    // Never « marché aujourd'hui » in the summary, and the doubt on /aujourdhui as in the tool.
    const r = resume(sp, {} as never, at("2027-07-14"));
    expect(r.resume).not.toMatch(/marché aujourd'hui[^,]*Marché le Mercredi/);
    expect(aujourdhuiPage("https://rundata.re", sp, r, null)).toContain("la mairie n&#39;a pas dit si ce marché se tient (14 juillet)");
  });

  it("is said by a market open all week on /aujourdhui as in the tool (Saint-Pierre, 25/12)", () => {
    const sp = pageOf("saint-pierre")!;
    const r = resume(sp, {} as never, at("2026-12-25"));
    const covered = r.marches_du_jour!.permanents!.filter((m) => m.horaires_aujourd_hui.startsWith(FERIE));
    expect(covered.length).toBeGreaterThan(0);
    const html = aujourdhuiPage("https://rundata.re", sp, r, null);
    for (const m of covered) expect(html).toContain(`, ${m.horaires_aujourd_hui.replace(/'/g, "&#39;")}`);
  });
});

describe("a change of day announced by the town hall", () => {
  it("is in the town halls' file with its page, the day of its announcement and an end date after its days", () => {
    expect(CHANGEMENTS.length).toBeGreaterThan(0);
    for (const c of CHANGEMENTS) {
      expect(c.url).toMatch(/^https:\/\//);
      expect(c.annonce <= c.lu).toBe(true);
      expect(c.le <= c.jusqu_au && c.au_lieu_de <= c.jusqu_au).toBe(true);
      expect(heldOn(c.commune, at("2026-11-20")).concat(heldOn(c.commune, at(c.au_lieu_de))).some((m) => m.nom === c.nom)).toBe(true);
    }
  });

  it("gives Saint-Joseph's market on Thursday 24/12 at its Friday hours, from the town hall's announcement of 07/12", () => {
    const thu = marchesDuJour("2026-12-24", "Saint-Joseph", at("2026-12-24"));
    expect(thu).toEqual([{
      nom: "Marché forain du Sud Sauvage",
      commune: "Saint-Joseph",
      horaires: "de 6\u00a0h à 12\u00a0h (au lieu du vendredi 25/12)",
      adresse: "Place François Mitterrand (parc fermé)",
      d_apres: "Ville de Saint-Joseph, annonce du 07/12/2026",
      lien: SAINT_JOSEPH,
    }]);
    // And on Thursday 31/12, instead of New Year's Day.
    expect(marchesDuJour("2026-12-31", "Saint-Joseph")[0].horaires).toBe("de 6\u00a0h à 12\u00a0h (au lieu du vendredi 01/01)");
  });

  it("says it is not held on Friday 25/12, never a public holiday's doubt nor its usual hours", () => {
    const [fri] = marchesDuJour("2026-12-25", "Saint-Joseph", at("2026-12-25", 13));
    expect(fri.horaires).toBe("pas ce jour-là\u00a0: tenu le jeudi 24/12 à la place, aux mêmes heures");
    expect(fri.d_apres).toBe("Ville de Saint-Joseph, annonce du 07/12/2026");
    expect(fri.lien).toBe(SAINT_JOSEPH);
    expect(fri.termine).toBeUndefined();
    expect(marchesDuJour("2027-01-01", "Saint-Joseph")[0].horaires).toBe("pas ce jour-là\u00a0: tenu le jeudi 31/12 à la place, aux mêmes heures");
  });

  it("is said the same in the tool evenements and in the day of the commune, with the announcement's page", () => {
    const tool = marchesDesJours(periode("2026-12-24", at("2026-12-23")), "Saint-Joseph", true)!;
    expect(tool.jours[0].marches).toEqual(marchesDuJour("2026-12-24", "Saint-Joseph", at("2026-12-23")));
    const sj = pageOf("saint-joseph")!;
    const r = resume(sj, {} as never, at("2026-12-24"));
    expect(r.marches_du_jour!.liste).toEqual([expect.objectContaining({
      nom: "Marché forain du Sud Sauvage",
      horaires_aujourd_hui: "de 6\u00a0h à 12\u00a0h (au lieu du vendredi 25/12)",
      lien: SAINT_JOSEPH,
      d_apres: "site de la mairie de Saint-Joseph (annonce du 07/12/2026)",
    })]);
    // One level of brackets.
    expect(r.resume).toContain("marché aujourd'hui : Marché forain du Sud Sauvage de 6\u00a0h à 12\u00a0h (au lieu du vendredi 25/12)");
  });

  it("is said on /aujourdhui from the town hall's site and the day of its announcement", () => {
    const sj = pageOf("saint-joseph")!;
    const html = aujourdhuiPage("https://rundata.re", sj, resume(sj, {} as never, at("2026-12-24")), null);
    expect(html).toContain("d&#39;après le site de la mairie de Saint-Joseph (annonce du 07/12/2026)");
    expect(html).not.toContain("d&#39;après le Ville");
    expect(html).toMatch(/<li>Marché aujourd'hui : <a href="[^"]*Modification-exceptionnelle-des"/);
  });

  it("cites the announcement among the sources, with its day, beside the market's page, in the tool and on /aujourdhui", () => {
    const sj = pageOf("saint-joseph")!;
    for (const day of ["2026-12-24", "2026-12-25"]) {
      const r = resume(sj, {} as never, at(day));
      const names = r.sources.map((s) => s.source);
      expect(names).toContain("Ville de Saint-Joseph : annonce du 07/12/2026");
      // The page still gives the market's place and usual hours.
      expect(names).toContain("Mairie de Saint-Joseph : « Marché forain du Sud Sauvage », page du 05/01/2018");
      expect(names.filter((n) => n.startsWith("Ville de Saint-Joseph : annonce"))).toHaveLength(1);
      const html = aujourdhuiPage("https://rundata.re", sj, r, null);
      expect(html).toContain("Ville de Saint-Joseph : annonce du 07/12/2026 (Information publique de la commune");
    }
    // Once the announcement is over, the market's page alone.
    const after = resume(sj, {} as never, at("2027-01-08")).sources.map((s) => s.source);
    expect(after.some((n) => n.includes("annonce du"))).toBe(false);
  });

  it("is « Pas de marché aujourd'hui » on Friday 25/12, in the summary and on /aujourdhui, and not counted among the day's markets", () => {
    const sj = pageOf("saint-joseph")!;
    const r = resume(sj, {} as never, at("2026-12-25"));
    expect(r.marches_du_jour!.liste).toEqual([expect.objectContaining({ nom: "Marché forain du Sud Sauvage", pas_tenu: true })]);
    expect(r.resume).toContain("pas de marché aujourd'hui : Marché forain du Sud Sauvage, tenu le jeudi 24/12 à la place, aux mêmes heures");
    expect(r.resume).not.toMatch(/(?<!pas de )marché aujourd'hui : Marché forain du Sud Sauvage/);
    const html = aujourdhuiPage("https://rundata.re", sj, r, null);
    // « pas ce jour-là : », the label's, not said twice.
    expect(html).toMatch(/<li>Pas de marché aujourd'hui : <a [^>]*><b>Marché forain du Sud Sauvage<\/b><\/a> <span class="note">tenu le jeudi 24\/12 à la place, aux mêmes heures/);
    // The count of the day's markets leaves it out; the line stays, saying so.
    const all = marchesDuJour("2026-12-25");
    const moved = all.filter((m) => m.pas_tenu).map((m) => m.nom);
    expect(moved).toContain("Marché forain du Sud Sauvage");
    expect(marchesCount(["2026-12-25"])).toBe(all.length - moved.length);
    const section = marchesSection(["2026-12-25"], (d) => d);
    expect(section).toContain(`${all.length - moved.length}\u00a0marché`);
    expect(section).toContain("pas ce jour-là");
  });

  it("is no longer said after its end date: the market is back at its usual day and hours", () => {
    // A change whose end date has passed (the same days a year later): nothing of it is said.
    const old: Changement = { ...CHANGEMENTS[0], au_lieu_de: "2027-12-24", le: "2027-12-23", jusqu_au: "2027-01-01" };
    expect(marchesDuJour("2027-12-23", "Saint-Joseph", undefined, [old])).toEqual([]);
    const [fri] = marchesDuJour("2027-12-24", "Saint-Joseph", undefined, [old]);
    expect(fri.horaires).toBe("de 6\u00a0h à 12\u00a0h");
    expect(fri.lien).toBe("https://saintjoseph.re/Marche-forain-du-Sud-Sauvage");
    // The file's own changes: nothing after 01/01/2027, the Friday market as usual.
    expect(marchesDuJour("2027-01-08", "Saint-Joseph")[0].horaires).toBe("de 6\u00a0h à 12\u00a0h");
    expect(marchesDuJour("2027-01-07", "Saint-Joseph")).toEqual([]);
  });
});

describe("the markets moved for the holidays by Saint-Paul and Le Port", () => {
  const SAINT_PAUL = "https://www.mairie-saintpaul.re/marches-forains-les-dates-a-retenir-pour-noel-et-le-nouvel-an/";
  const LE_PORT = "https://www.ville-port.re/marche-forain-de-loasis-avance-pour-les-fetes-2/";

  it("gives each on Thursdays 24/12 and 31/12 at its Friday hours, from its town hall's announcement", () => {
    expect(marchesDuJour("2026-12-24", "Saint-Paul", at("2026-12-24"))).toContainEqual(expect.objectContaining({
      nom: "Marché forain de Saint-Paul",
      horaires: "de 7\u00a0h à 16\u00a0h (au lieu du vendredi 25/12)",
      d_apres: "Ville de Saint-Paul, annonce du 11/12/2026",
      lien: SAINT_PAUL,
    }));
    expect(marchesDuJour("2026-12-31", "Le Port", at("2026-12-31"))).toContainEqual(expect.objectContaining({
      nom: "Marché forain de l'Oasis",
      horaires: "de 5\u00a0h à 12\u00a0h (au lieu du vendredi 01/01)",
      d_apres: "Ville du Port, annonce du 22/12/2026",
      lien: LE_PORT,
    }));
  });

  it("says each is not held on the Fridays 25/12 and 01/01", () => {
    for (const [commune, nom, day, le] of [
      ["Saint-Paul", "Marché forain de Saint-Paul", "2026-12-25", "jeudi 24/12"],
      ["Saint-Paul", "Marché forain de Saint-Paul", "2027-01-01", "jeudi 31/12"],
      ["Le Port", "Marché forain de l'Oasis", "2026-12-25", "jeudi 24/12"],
      ["Le Port", "Marché forain de l'Oasis", "2027-01-01", "jeudi 31/12"],
    ]) {
      const m = marchesDuJour(day, commune, at(day)).find((x) => x.nom === nom);
      expect(m?.horaires).toBe(`pas ce jour-là\u00a0: tenu le ${le} à la place, aux mêmes heures`);
    }
  });

  it("leaves the markets of the same communes on their other days as usual", () => {
    expect(marchesDuJour("2026-12-26", "Saint-Paul", at("2026-12-26")).find((x) => x.nom === "Marché forain de Saint-Paul")?.horaires).toBe("de 7\u00a0h à 12\u00a0h");
    expect(marchesDuJour("2026-12-30", "Le Port", at("2026-12-30")).find((x) => x.nom === "Marché forain de la place des Cheminots")?.horaires).toBe("de 5\u00a0h à 12\u00a0h");
  });
});
