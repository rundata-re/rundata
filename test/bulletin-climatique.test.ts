import { describe, expect, it } from "vitest";
import { BULLETIN_CLIMATIQUE, bulletins, dernierBulletin, type Period } from "../src/tools/historique.js";
import { bulletinNote } from "../src/web/historique.js";

const at = (s: string) => new Date(s);
const p = (du: string, au: string): Period => ({ du, au }) as Period;

describe("Météo-France's monthly climate bulletin (historique_meteo and /historique)", () => {
  it("has the address Météo-France publishes it at", () => {
    // The one data.gouv.fr gives for October 2026 (read 25/12/2026).
    expect(BULLETIN_CLIMATIQUE.pdf("2026-10")).toBe("https://meteofrance.s3.sbg.io.cloud.ovh.net/data/BULLETIN/BULLETIN_CLIMATIQUE/BCMOM/2026/BCMOM_974_202610.pdf");
    expect(BULLETIN_CLIMATIQUE.pdf("2004-01")).toBe("https://meteofrance.s3.sbg.io.cloud.ovh.net/data/BULLETIN/BULLETIN_CLIMATIQUE/BCMOM/2004/BCMOM_974_200401.pdf");
  });

  it("counts a month out from the 10th of the second month after, in La Réunion's time", () => {
    // 25/12/2026: October out (21/11), November not yet.
    expect(dernierBulletin(at("2026-12-25T12:00:00Z"))).toBe("2026-10");
    expect(dernierBulletin(at("2027-01-09T12:00:00Z"))).toBe("2026-10");
    // 10/01 00:30 in La Réunion, still the 9th in UTC.
    expect(dernierBulletin(at("2027-01-09T20:30:00Z"))).toBe("2026-11");
    expect(dernierBulletin(at("2027-03-10T06:00:00Z"))).toBe("2027-01");
  });

  it("link each month of a period once out", () => {
    const now = at("2026-12-25T12:00:00Z");
    const one = bulletins(p("2018-01-01", "2018-01-31"), now);
    expect(one.mois).toEqual([{ mois: "janvier 2018", lien: BULLETIN_CLIMATIQUE.pdf("2018-01") }]);
    expect(one.tous).toBe(BULLETIN_CLIMATIQUE.jeu);
    expect(one.texte).toContain("Météo-France");
    expect(one.texte).toContain(BULLETIN_CLIMATIQUE.jeu);
    expect(bulletins(p("2025-11-20", "2026-01-05"), now).mois.map((m) => m.mois)).toEqual(["novembre 2025", "décembre 2025", "janvier 2026"]);
    // Only the months out: October, not November.
    expect(bulletins(p("2026-10-15", "2026-11-20"), now).mois.map((m) => m.mois)).toEqual(["octobre 2026"]);
    // None before January 2004.
    expect(bulletins(p("2003-12-01", "2004-02-29"), now).mois.map((m) => m.mois)).toEqual(["janvier 2004", "février 2004"]);
  });

  it("give the latest for a recent period, the list beyond three months, none before 2004", () => {
    const now = at("2026-12-25T12:00:00Z");
    const recent = bulletins(p("2026-11-25", "2026-12-24"), now);
    expect(recent.mois).toEqual([{ mois: "octobre 2026", lien: BULLETIN_CLIMATIQUE.pdf("2026-10") }]);
    expect(recent.texte).toContain("octobre 2026 est le plus récent");
    const year = bulletins(p("2019-01-01", "2019-12-31"), now);
    expect(year.mois).toEqual([]);
    expect(year.texte).toContain(BULLETIN_CLIMATIQUE.jeu);
    const old = bulletins(p("1998-02-01", "1998-02-28"), now);
    expect(old.mois).toEqual([]);
    expect(old.texte).toContain("depuis janvier 2004 seulement");
  });

  it("are the page's links, the same as the tool's", () => {
    const b = bulletins(p("2026-11-25", "2026-12-24"), at("2026-12-25T12:00:00Z"));
    const h = bulletinNote(b);
    expect(h).toContain(`<a href="${BULLETIN_CLIMATIQUE.pdf("2026-10")}" rel="noopener">le bulletin climatique de Météo-France pour octobre 2026</a> (PDF, publié trois à quatre semaines après la fin du mois)`);
    expect(h).toContain(`<a href="${BULLETIN_CLIMATIQUE.jeu}" rel="noopener">tous les bulletins depuis 2004</a>`);
    expect(bulletinNote(bulletins(p("2019-01-01", "2019-12-31"), at("2026-12-25T12:00:00Z")))).not.toContain("PDF");
  });

  it("say two or three months once on the page, each its link, the year once per year", () => {
    const now = at("2026-12-25T12:00:00Z");
    const a = (m: string, text: string) => `<a href="${BULLETIN_CLIMATIQUE.pdf(m)}" rel="noopener">${text}</a>`;
    const three = bulletinNote(bulletins(p("2026-08-01", "2026-10-31"), now));
    expect(three).toContain(`les bulletins climatiques de Météo-France d&#39;${a("2026-08", "août")}, `);
    expect(three).toContain(`, ${a("2026-09", "septembre")} et ${a("2026-10", "octobre 2026")} (PDF), et `);
    expect(three.match(/bulletin climatique de Météo-France pour/g)).toBeNull();
    const across = bulletinNote(bulletins(p("2025-12-01", "2026-02-28"), now));
    expect(across).toContain(`les bulletins climatiques de Météo-France de ${a("2025-12", "décembre 2025")}, ${a("2026-01", "janvier")} et ${a("2026-02", "février 2026")} (PDF)`);
    // A past month alone gives no reason: it is not the latest for want of a newer one.
    expect(bulletinNote(bulletins(p("2018-01-01", "2018-01-31"), now))).toContain("janvier 2018</a> (PDF), et ");
  });
});
