import { afterEach, describe, expect, it } from "vitest";
import type { Cached } from "../src/cache.js";
import * as transit from "../src/providers/transit.js";
import { CONTACTS, CONTACTS_RELEVES_LE, transports } from "../src/tools/transports.js";
import { buildBus, type BusData } from "../src/web/data.js";
import { busPage } from "../src/web/domains.js";
import { bases, horsWorker } from "./contexte.js";

/**
 * Where to ask a network what the timetables do not say (a school bus, a lost item): its information line and its site,
 * read on its own site on 15/12/2026. The tool and /bus give the same, from CONTACTS.
 */
const NOW = new Date("2026-12-15T07:20:00+04:00");
const cached = <T>(value: T): Cached<T> => ({ value, fetchedAt: NOW, stale: false }) as Cached<T>;
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
afterEach(() => horsWorker());

describe("each bus network's information line and site", () => {
  it("are known for every network, each read on a page of the network's own site", () => {
    expect(Object.keys(CONTACTS).sort()).toEqual(Object.keys(transit.NETWORKS).sort());
    for (const c of Object.values(CONTACTS)) {
      expect(c.site).toMatch(/^https:\/\/www\.[a-z]+\.re$/);
      expect(new URL(c.source).host).toBe(new URL(c.site).host);
      // A number, or the form and the sales points of a network whose site gives none.
      if (c.telephone) expect(c.telephone).toMatch(/^0[\d ]{9,13}$/);
      else expect([c.formulaire, c.points_info].every((u) => u && new URL(u).host === new URL(c.site).host)).toBe(true);
    }
    expect(CONTACTS.carsud).toMatchObject({ service: "Allo Carsud", telephone: "02 62 22 11 00", site: "https://www.carsud.re" });
  });

  it("are on /bus under each network's name, with the day they were read", async () => {
    bases({ transit: undefined });
    const d = await buildBus(NOW);
    expect(d.reseaux.find((r) => r.nom === "CarSud")?.contact).toEqual(CONTACTS.carsud);
    const html = busPage("https://rundata.re", cached<BusData>(d), NOW);
    expect(html).toContain('Allo Carsud <a href="tel:0262221100">02 62 22 11 00</a> · <a href="https://www.carsud.re">carsud.re</a>');
    expect(html).toContain('<a href="tel:0800655655">0800 655 655</a> · <a href="https://www.citalis.re">citalis.re</a>');
    expect(html).toContain(
      'pas de numéro sur son site : <a href="https://www.carjaune.re/fr/demandes-et-reclamations/14/Contact">formulaire en ligne</a> et <a href="https://www.carjaune.re/fr/nos-points-infovente/177">points Info/Vente</a> · <a href="https://www.carjaune.re">carjaune.re</a>',
    );
    expect(html).toContain(`Numéros et sites relevés sur le site de chaque réseau le ${CONTACTS_RELEVES_LE}.`);
    // An older copy, without them: the list as before, without the line of the day.
    const old = busPage("https://rundata.re", cached<BusData>({ ...d, reseaux: d.reseaux.map(({ contact: _, ...r }) => r) }), NOW);
    expect(old).not.toContain("tel:0262221100");
    expect(old).not.toContain("Numéros et sites relevés");
  });

  it("are in the tool's networks, with their source, as on /bus", async () => {
    // Nothing asked: the networks, without a read of the timetables.
    bases({ transit: { all: async () => [] } as unknown as transit.TransitDb });
    const r = body(await transports(undefined, undefined, NOW));
    const carsud = r.reseaux.find((x: { nom: string }) => x.nom === "CarSud");
    expect(carsud.informations).toEqual({
      telephone: "Allo Carsud : 02 62 22 11 00",
      site: "https://www.carsud.re",
      source: `https://www.carsud.re/fr/contactez-nous/14/Contact, relevé le ${CONTACTS_RELEVES_LE}`,
    });
    const carJaune = r.reseaux.find((x: { nom: string }) => x.nom === "Car Jaune");
    expect(carJaune.informations).toMatchObject({
      telephone: "aucun numéro sur le site du réseau : formulaire en ligne et points Info/Vente",
      formulaire: CONTACTS.carjaune.formulaire,
      points_info: CONTACTS.carjaune.points_info,
    });
    expect(r.reseaux).toHaveLength(Object.keys(transit.NETWORKS).length);
  });
});
