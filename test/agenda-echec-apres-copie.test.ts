import { describe, expect, it } from "vitest";
import { AGENDAS, ECHEC_ILLISIBLE, echecDepuis, echecPlanifie, gardeMs, nonServie } from "../src/providers/agenda.js";
import { echecLu, mairiesMuettes, silentOf } from "../src/tools/agenda.js";
import { derniereLecture } from "../src/tools/sport.js";

// 24/11/2026: saintjoseph.re answered the scheduled event once on 23/11 at 18:26, then no more (522). Its copy, older than
// its `garde`, was said « dernière lecture le 23/11 à 18:26 », its failures after it left out: resume_du_jour and
// /aujourdhui/saint-joseph no longer said that the commune's site does not answer, as sites_sans_reponse does.
const SJ = AGENDAS.find((a) => a.id === "saint_joseph")!;
const NOW = Date.parse("2026-11-23T23:40:00Z"); // 24/11 03:40 at La Réunion
const COPY = Date.parse("2026-11-23T14:26:00Z"); // 23/11 18:26
const TRY = Date.parse("2026-11-23T23:05:00Z"); // 24/11 03:05

const bundleOf = (entries: Record<string, { value: unknown; fetchedAt: number }>) => ({
  peek: (k: string) => (entries[k] ? { ...entries[k], ageMs: NOW - entries[k].fetchedAt } : undefined),
});

describe("an agenda of the scheduled event whose reads fail after its last good one", () => {
  it("is in the scheduled event's list, its copy kept less than a day", () => {
    expect(SJ?.planifie).toBe(true);
    expect(NOW - COPY).toBeGreaterThan(gardeMs(SJ));
  });

  it("is said read without success at its last try, its site then said without answer", () => {
    const b = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: COPY }, [echecPlanifie(SJ)]: { value: true, fetchedAt: TRY } });
    const r = nonServie(b, SJ)!;
    expect(derniereLecture(r)).toBe("dernière lecture sans succès (le 24/11 à 03:05)");
    const silent = silentOf(undefined, "Saint-Joseph", "24/11 03:40", new Date(NOW), [`${SJ.nom} : ${derniereLecture(r)}`]);
    expect(silent.map((x) => x.at)).toEqual(["24/11 03:05"]);
  });

  // 01/12/2026: its site answers, and the read fails (a 404, a page of another shape): never said « n'a pas répondu ».
  it("is said read without success, its site then said to answer but not to be read, when its read failed on a site that answers", () => {
    const b = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: COPY }, [echecPlanifie(SJ)]: { value: ECHEC_ILLISIBLE, fetchedAt: TRY } });
    const r = nonServie(b, SJ)!;
    expect(r).toEqual({ essai: "2026-11-24T03:05", illisible: true });
    expect(derniereLecture(r)).toBe("dernière lecture sans succès (le 24/11 à 03:05)");
    const nonLus = [`${SJ.nom} : ${derniereLecture(r)}`];
    const [unread] = silentOf(undefined, "Saint-Joseph", "24/11 03:40", new Date(NOW), nonLus, [SJ.nom]);
    expect([unread.at, unread.illisible, unread.texte]).toEqual(["24/11 03:05", true, "Le site de la Ville de Saint-Joseph répond, mais rundata.re n'a pas pu lire ce qu'il publie à sa dernière lecture (le 24/11 à 03:05)\u00a0: on ne sait donc pas ici ce qu'il annonce en ce moment."]);
    // A failure written before (`true`): one without answer, as it was said.
    const [silent] = silentOf(undefined, "Saint-Joseph", "24/11 03:40", new Date(NOW), nonLus);
    expect([silent.illisible, silent.texte]).toEqual([undefined, "Le site de la Ville de Saint-Joseph n'a pas répondu à la dernière lecture (le 24/11 à 03:05) : rundata.re ne sait pas ce qu'il annonce en ce moment."]);
    const young = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: NOW - 3600_000 }, [echecPlanifie(SJ)]: { value: ECHEC_ILLISIBLE, fetchedAt: NOW - 600_000 } });
    expect(echecDepuis(young, SJ)?.illisible).toBe(true);
  });

  it("is said by its last good read when no try failed after it, or when the site answered with nothing", () => {
    expect(derniereLecture(nonServie(bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: COPY } }), SJ)!)).toBe("dernière lecture le 23/11 à 18:26");
    const empty = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: COPY }, [echecPlanifie(SJ)]: { value: "vide", fetchedAt: TRY } });
    expect(derniereLecture(nonServie(empty, SJ)!)).toBe("dernière lecture le 23/11 à 18:26");
  });

  it("is served while its copy is young enough, whatever failed since, and said failing since without being said silent", () => {
    const young = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: NOW - 3600_000 }, [echecPlanifie(SJ)]: { value: true, fetchedAt: NOW - 600_000 } });
    expect(nonServie(young, SJ)).toBeUndefined();
    const r = echecDepuis(young, SJ)!;
    expect(echecLu(r)).toBe("lu le 24/11 à 02:40, sans succès depuis (dernier essai le 24/11 à 03:30)");
    // Its events are still served: its commune's tile does not say its site silent.
    expect(silentOf(undefined, "Saint-Joseph", "24/11 03:40", new Date(NOW), [`${SJ.nom} : ${echecLu(r)}`])).toEqual([]);
  });

  it("is not said failing when its site answered with nothing, nor when read after the failure", () => {
    const empty = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: NOW - 3600_000 }, [echecPlanifie(SJ)]: { value: "vide", fetchedAt: NOW - 600_000 } });
    expect(echecDepuis(empty, SJ)).toBeUndefined();
    const read = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: NOW - 600_000 }, [echecPlanifie(SJ)]: { value: true, fetchedAt: NOW - 3600_000 } });
    expect(echecDepuis(read, SJ)).toBeUndefined();
    // Too old to be served: nonServie says it.
    const old = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: COPY }, [echecPlanifie(SJ)]: { value: true, fetchedAt: TRY } });
    expect(echecDepuis(old, SJ)).toBeUndefined();
  });

  it("keeps its commune from being said to announce nothing, its site not read again", () => {
    const young = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: NOW - 3600_000 }, [echecPlanifie(SJ)]: { value: true, fetchedAt: NOW - 600_000 } });
    const value = { value: [], fetchedAt: new Date(NOW - 3600_000), stale: false };
    // Read an hour ago with nothing to come, and read since: « la mairie de Saint-Joseph n'annonce aucun événement ».
    expect(mairiesMuettes([{ agenda: SJ, value }], new Date(NOW)).map((x) => x.commune)).toEqual(["Saint-Joseph"]);
    // Its readings failing since: not said, the site said failing in non_lus instead.
    expect(mairiesMuettes([{ agenda: SJ, value, echec: echecDepuis(young, SJ) }], new Date(NOW))).toEqual([]);
    // Read again with success and still nothing to come: the sentence comes back.
    const reread = bundleOf({ [`agenda:${SJ.id}`]: { value: [], fetchedAt: NOW - 300_000 }, [echecPlanifie(SJ)]: { value: true, fetchedAt: NOW - 600_000 } });
    const again = { value: [], fetchedAt: new Date(NOW - 300_000), stale: false };
    expect(mairiesMuettes([{ agenda: SJ, value: again, echec: echecDepuis(reread, SJ) }], new Date(NOW))[0]?.phrase).toContain("la mairie de Saint-Joseph n'annonce aucun événement en ce moment");
  });
});
