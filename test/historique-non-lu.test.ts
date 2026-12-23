import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache } from "../src/cache.js";
import type * as climat from "../src/providers/climat.js";
import { HEURES_NON_LUES, historiqueMeteo, RECORDS_NON_LUS } from "../src/tools/historique.js";
import { buildHistorique } from "../src/web/data.js";
import { historiquePage } from "../src/web/historique.js";
import { recordsSection } from "../src/web/meteo-page.js";
import { bases } from "./contexte.js";

// The hourly archive or the records that do not answer are said, with where to look, by the tool and by the pages of the
// same subject: never the days given as if nothing were missing. Real rows of the archive (scripts/build-climat.py):
// eight stations, the years 2006, 2025 and 2026 up to 23 October.
const NOW = new Date("2026-10-24T08:00:00Z");
const db = new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("./fixtures/historique/climat.sql", import.meta.url), "utf8"));
const hdb = new DatabaseSync(":memory:");
hdb.exec(readFileSync(new URL("./fixtures/historique/climat-h.sql", import.meta.url), "utf8"));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
/** The archive, with the queries on `refused` tables failing. */
const archive = (...refused: string[]): climat.ClimatDb => ({
  all: async <T>(sql: string, ...params: unknown[]) => {
    if (refused.some((t) => sql.includes(`FROM ${t}`))) throw new Error("down");
    return db.prepare(sql).all(...(params as (string | number)[])) as T[];
  },
});
const hourly: climat.ClimatDb = { all: async <T>(sql: string, ...params: unknown[]) => hdb.prepare(sql).all(...(params as (string | number)[])) as T[] };
const silent: climat.ClimatDb = { all: async () => { throw new Error("down"); } };

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  vi.restoreAllMocks();
  bases({ climat: undefined, climatHoraire: undefined });
});

describe("historique_meteo", () => {
  it("says the records were not read, with the archive's link, and still gives the days", async () => {
    bases({ climat: archive("records") });
    const a = body(await historiqueMeteo(new Cache(), "Petite-Île", { jours: 14 }, NOW));
    expect(a.avertissements).toEqual([RECORDS_NON_LUS]);
    expect(RECORDS_NON_LUS).toContain("https://meteo.data.gouv.fr/datasets/6569b51ae64326786e4e8e1a");
    expect(a.records).toBeUndefined();
    expect(a.jours).toHaveLength(14);
  });

  it("says the hours were not read, with the hourly archive's link, and still gives yesterday's day", async () => {
    bases({ climat: archive(), climatHoraire: silent });
    const a = body(await historiqueMeteo(new Cache(), "Cilaos", { du: "2026-10-23" }, NOW));
    expect(a.avertissements).toEqual([HEURES_NON_LUES]);
    expect(HEURES_NON_LUES).toContain("https://meteo.data.gouv.fr/datasets/6569b4473bedf2e7abad3b72");
    expect(a.heure_par_heure).toBeUndefined();
    expect(a.jours).toHaveLength(1);
  });

  it("warns of nothing when the archive answers", async () => {
    bases({ climat: archive() });
    const a = body(await historiqueMeteo(new Cache(), "Petite-Île", { jours: 14 }, NOW));
    expect(a.avertissements).toBeUndefined();
    expect(a.records).toBeDefined();
  });
});

describe("the pages of the same subject", () => {
  const page = (d: Awaited<ReturnType<typeof buildHistorique>>) => historiquePage("https://rundata.re", { value: d, fetchedAt: NOW, stale: false }, NOW);

  it("/historique says yesterday's hours at Saint-Denis were not read, never leaves them out quietly", async () => {
    bases({ climat: archive(), climatHoraire: silent });
    const d = await buildHistorique(new Cache(), NOW);
    expect(d.heures).toBeUndefined();
    expect(d.heures_non_lues).toBe(true);
    expect(page(d)).toContain("rundata.re n'a pas pu relire sa copie de l'archive horaire de Météo-France : les heures de Saint-Denis ne sont pas affichées pour le moment.");
    expect(page(d)).toContain('<a href="https://meteo.data.gouv.fr/datasets/6569b4473bedf2e7abad3b72" rel="noopener" aria-label="meteo.data.gouv.fr">');
  });

  it("/meteo says the records of the stations of reference were not read, never leaves the block out quietly", async () => {
    bases({ climat: archive("records") });
    const d = await buildHistorique(new Cache(), NOW);
    expect(d.records_reference).toBeUndefined();
    expect(d.records_non_lus).toBe(true);
    const s = recordsSection(d);
    expect(s).toContain('<a href="https://meteo.data.gouv.fr/datasets/6569b51ae64326786e4e8e1a" rel="noopener" aria-label="meteo.data.gouv.fr">');
    expect(s).toContain('<h2 id="h-records">Les records des stations de référence</h2>');
    expect(s).toContain("rundata.re n'a pas pu relire sa copie de l'archive des mesures de Météo-France : les records ne sont pas affichés pour le moment.");
  });

  it("says nothing of the kind when the archives answer", async () => {
    bases({ climat: archive(), climatHoraire: hourly });
    const d = await buildHistorique(new Cache(), NOW);
    expect([d.heures_non_lues, d.records_non_lus]).toEqual([undefined, undefined]);
    expect(page(d)).not.toContain("n'a pas pu relire sa copie");
    expect(recordsSection(d)).not.toContain("n'a pas pu relire sa copie");
  });
});
