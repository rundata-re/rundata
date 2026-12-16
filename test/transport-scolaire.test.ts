import { afterEach, describe, expect, it } from "vitest";
import { INSEE } from "../src/places/insee.js";
import type * as transit from "../src/providers/transit.js";
import { cite } from "../src/tools/citer.js";
import { SCOLAIRE, SCOLAIRE_DIT, SCOLAIRE_RELEVE_LE, transports } from "../src/tools/transports.js";
import { busPage } from "../src/web/domains.js";
import { bases, horsWorker } from "./contexte.js";

/** School transport: each intercommunality runs its own. Who to call, the same on /bus and in the tool, from SCOLAIRE. */
const NOW = new Date("2026-12-16T08:00:00+04:00");
const body = async (asked?: string) => JSON.parse((await transports(asked, undefined, NOW)).content[0].text);
afterEach(() => horsWorker());

describe("the desk of school transport", () => {
  it("is known for each of the 24 communes, once", () => {
    const communes = Object.keys(INSEE);
    expect(communes).toHaveLength(24);
    expect(SCOLAIRE.flatMap((g) => g.communes).sort()).toEqual(communes.sort());
    for (const g of SCOLAIRE) {
      expect(g.telephone).toMatch(/^0[\d ]{9,13}$/);
      for (const u of [g.page, g.source]) expect(u).toMatch(/^https:\/\//);
    }
  });

  it("is on /bus, with its number, its registration and the day it was read", () => {
    const html = busPage("https://rundata.re", null, NOW);
    expect(html).toContain('id="h-scolaire">Transport scolaire\u00a0: qui contacter</h2>');
    for (const g of SCOLAIRE) {
      expect(html).toContain(`<span class="jm"><a href="tel:${g.telephone.replaceAll(" ", "")}">${g.telephone}</a></span>`);
      expect(html).toContain(`<a href="${g.page}">inscription</a>`);
    }
    expect(html).toContain(`le ${SCOLAIRE_RELEVE_LE}.`);
  });

  it("is the tool's answer when school transport is asked, for the commune named or for all, without the timetables", async () => {
    const leu = await body("transport scolaire à Saint-Leu");
    expect(leu.transport_scolaire).toHaveLength(1);
    expect(leu.transport_scolaire[0]).toMatchObject({ intercommunalite: "Territoire de l'Ouest (TCO)", telephone: "0800 605 605, puis touche 2" });
    expect((await body("bus scolaire au Tampon")).transport_scolaire[0].intercommunalite).toBe("CASUD");
    expect((await body("transport scolaire à l'Entre-Deux")).transport_scolaire).toHaveLength(1);
    expect((await body("cars scolaires Hell-Bourg")).transport_scolaire[0].intercommunalite).toBe("CIREST");
    const all = await body("transport scolaire");
    expect(all.resume).toBe(SCOLAIRE_DIT);
    expect(all.transport_scolaire).toHaveLength(5);
  });

  it("gives one link once cited, to its part of /bus, and the answer to nothing asked one too", async () => {
    bases({ transit: { all: async () => [] } as unknown as transit.TransitDb });
    const cited = async (asked?: string) => cite("transports", await transports(asked, undefined, NOW)).content[0].text;
    for (const [asked, lien] of [
      ["transport scolaire Saint-Leu", "https://rundata.re/bus?ref=mcp#h-scolaire"],
      ["transport scolaire", "https://rundata.re/bus?ref=mcp#h-scolaire"],
      [undefined, "https://rundata.re/bus?ref=mcp"],
    ] as const) {
      const written = await cited(asked);
      // The text itself: JSON.parse would keep the last of two keys and hide the first.
      expect(written.match(/"lien":/g)).toHaveLength(1);
      expect(JSON.parse(written).lien).toBe(lien);
    }
  });

  it("is in the answer to nothing asked, and never taken for a stop's name", async () => {
    bases({ transit: { all: async () => [] } as unknown as transit.TransitDb });
    expect((await body()).transport_scolaire).toHaveLength(5);
    expect((await body("Groupe scolaire Les Badamiers")).transport_scolaire).toBeUndefined();
  });
});
