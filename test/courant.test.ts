import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted, PAGE_BUDGET } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { coupures, namedDay, parseMedia, parsePosts, slotsOf } from "../src/providers/coupures-courant.js";
import { ahead, type CourantAnswer, courantBlock, courantCopy, honesty, injoignable, none, sentence, shortOf } from "../src/tools/courant.js";
import { electricite } from "../src/tools/electricite.js";
import { resume } from "../src/tools/resume.js";
import { aujourdhuiPage } from "../src/web/aujourdhui.js";
import { buildCourant } from "../src/web/data.js";
import { courantItem, electricitePage } from "../src/web/domains.js";
import { SHARED } from "../src/web/partagees.js";
import { pageOf } from "../src/web/places.js";

// Every mairie agreed: their notices read (what is said while some have not: test/autorisations.test.ts).
await vi.hoisted(async () => (await import("./autorisees.js")).chargeesToutesAccordees());

// Saturday 24 October 2026, 14:00 at La Réunion.
const NOW = new Date("2026-10-24T10:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const post = (date: string, title: string, html: string, link = `https://example.org/${encodeURIComponent(title)}`) => ({ date, title: { rendered: title }, link, content: { rendered: html } });

// The mairies' posts, written for the tests in the shapes they publish (WordPress gives the local time, no offset).
const POSTS: Record<string, ReturnType<typeof post>[]> = {
  "ville-saintemarie.re": [
    post("2026-10-21T10:00:00", "Avis de coupure d&rsquo;électricité", "<p>Travaux d'EDF Réunion sur le réseau.</p><p><strong>Le lundi 26 octobre de 9h00 à 15h00 :</strong></p><ul><li>Rue des Jésuites</li><li>RUE MÉDARD</li></ul><p><strong>Le mardi 27 octobre de 9h30 à 12h00 :</strong></p><ul><li>Chemin Conteur</li></ul><p>Merci de votre compréhension, une phrase qui ne doit jamais être reprise.</p>"),
    post("2026-10-05T15:20:00", "Appel à candidatures pour des bornes électriques", "<p>La commune cherche un exploitant.</p>"),
    post("2026-09-02T15:31:00", "Avis de coupure d&rsquo;électricité", "<p>Travaux le Lundi 07 septembre 2026 de 14h30 à 16h00, coupures sur le réseau.</p><ul><li>Rue Aurore</li></ul>"),
  ],
  "saintphilippe.re": [
    post("2026-10-24T08:00:00", "INFORMATION EDF – COUPURE D’ÉLECTRICITÉ", "<p>Une coupure d’électricité affecte actuellement les secteurs suivants :</p><ul><li>Chemin Paul Hoareau</li><li>Chemin Ceinture</li></ul>"),
    post("2025-09-30T09:05:00", "EDF &#8211; visites des lignes par drones", "<p>Des drones survolent les lignes du réseau électrique.</p>"),
  ],
  "ville-cilaos.fr": [
    post("2026-10-21T14:33:00", "Travaux sur le réseau électrique à Cilaos", "<p>Du&nbsp;<strong>26 au 30 octobre 2026</strong>, travaux sur le réseau électrique dans les secteurs de l&rsquo;Îlet à Cordes et de Mare Sèche.</p><p>Des coupures d&rsquo;électricité ponctuelles sont possibles.</p>"),
  ],
};

describe("the power cuts the mairies relay", () => {
  it("reads the days, the hours and the streets of each cut, in the notices' shapes", () => {
    const published = new Date("2026-10-21T06:00:00Z");
    expect(slotsOf("Le lundi 26 octobre de 9h00 à 15h00 :\nRue des Jésuites\nRUE MÉDARD\nLe mardi 27 octobre de 9h30 à 12h00 :\nChemin Conteur", published)).toEqual([
      { jour: "2026-10-26", de: "09:00", a: "15:00", secteurs: ["Rue des Jésuites", "Rue Médard"] },
      { jour: "2026-10-27", de: "09:30", a: "12:00", secteurs: ["Chemin Conteur"] },
    ]);
    expect(slotsOf("Du 26 au 30 octobre 2026, travaux dans les secteurs de l’Îlet à Cordes et de Mare Sèche.", published)).toEqual([
      { jour: "2026-10-26", au: "2026-10-30", secteurs: ["L’Îlet à Cordes", "Mare Sèche"] },
    ]);
    expect(slotsOf("Coupures aux dates suivantes :\nMardi 25 novembre 2025\n– De 09h00 à 14h30\nSecteurs concernés :\n– Rue Commerson\n– impasse DES CANNELLES", published)).toEqual([
      { jour: "2025-11-25", de: "09:00", a: "14:30", secteurs: ["Rue Commerson", "Impasse des Cannelles"] },
    ]);
    // A notice of December about January is of the next year.
    expect(slotsOf("coupure le lundi 4 janvier de 8h à 12h", new Date("2026-12-20T06:00:00Z"))[0]).toMatchObject({ jour: "2027-01-04", de: "08:00", a: "12:00" });
    // Neither the day a letter was registered nor a street named after a date is a day of cut.
    expect(slotsOf("Courrier enregistré le 27 mars 2026 : coupure pour travaux – MERCREDI 29 avril 2026 – Rue Payet, du 24 septembre", published).map((s) => s.jour)).toEqual(["2026-04-29"]);
  });

  it("reads a notice written in the bold letters of Unicode, as Saint-André pastes them from Facebook", () => {
    // Its title, days and hours in « 𝗖𝗢𝗨𝗣𝗨𝗥𝗘𝗦 », « 𝟮𝟯 » and the accent beside its letter (« 𝗘́ »): the notice of 19/11/2026, unread.
    const bold = (s: string) => [...s.normalize("NFD")].map((c) => {
      const n = c.codePointAt(0)!;
      if (n >= 65 && n <= 90) return String.fromCodePoint(0x1d5d4 + n - 65);
      if (n >= 97 && n <= 122) return String.fromCodePoint(0x1d5ee + n - 97);
      if (n >= 48 && n <= 57) return String.fromCodePoint(0x1d7ec + n - 48);
      return c;
    }).join("");
    const html = `<p>EDF Réunion informe les administrés de coupures d’électricité programmées dans le cadre de travaux sur le réseau électrique.</p>
<p><strong>${bold("LUNDI 23 NOVEMBRE 2026")}</strong><br>${bold("De 9h00 à 12h30")}<br>${bold("Secteurs concernés")} :</p>
<p>185 avenue de la République</p>
<p><strong>${bold("MARDI 24 NOVEMBRE 2026")}</strong><br>${bold("De 9h00 à 10h30")}</p><p>650 chemin Balance</p><p>${bold("De 10h00 à 14h00")}</p><p>N176 ruelle Lacotte</p>`;
    const [avis, ...rest] = parsePosts([post("2026-11-19T08:53:29", `❗${bold("INFORMATION – COUPURES D’ÉLECTRICITÉ À SAINT-ANDRÉ")}`, html)], "Saint-André");
    expect(rest).toEqual([]);
    expect(avis.titre).toBe("INFORMATION – COUPURES D’ÉLECTRICITÉ À SAINT-ANDRÉ");
    expect(avis.nature).toBe("programmée");
    // Each range of hours of a day its own cut, with its streets, a house number before them (« 650 chemin Balance »).
    expect(avis.creneaux).toEqual([
      { jour: "2026-11-23", de: "09:00", a: "12:30", secteurs: ["185 avenue de la République"] },
      { jour: "2026-11-24", de: "09:00", a: "10:30", secteurs: ["650 chemin Balance"] },
      { jour: "2026-11-24", de: "10:00", a: "14:00", secteurs: ["N176 ruelle Lacotte"] },
    ]);
    const said = sentence(avis, new Date("2026-11-21T08:00:00Z"));
    expect(said).toMatch(/^Dernier avis de coupure d'électricité publié par la mairie de Saint-André le 19\/11 : coupure programmée le lundi 23\/11 de 09:00 à 12:30, secteur 185 avenue de la République/);
    // « Secteur » at the head of a name said once, alone or in a list; further in a name, kept.
    const chrystel = { ...avis, creneaux: [{ jour: "2026-11-23", de: "09:00", a: "12:30", secteurs: ["Secteur Le Chrystel"] }] };
    expect(sentence(chrystel, new Date("2026-11-21T08:00:00Z"))).toMatch(/de 09:00 à 12:30, secteur Le Chrystel\.$/);
    const list = { ...avis, creneaux: [{ jour: "2026-11-23", de: "09:00", a: "12:30", secteurs: ["237 avenue de la République", "secteur Le Chrystel", "Rue du Secteur Nord"] }] };
    expect(sentence(list, new Date("2026-11-21T08:00:00Z"))).toMatch(/de 09:00 à 12:30, secteurs 237 avenue de la République, Le Chrystel, Rue du Secteur Nord\.$/);
    expect(said).toMatch(/le mardi 24\/11 de 09:00 à 10:30, secteur 650 chemin Balance\s?; le mardi 24\/11 de 10:00 à 14:00, secteur N176 ruelle Lacotte\.$/);
  });

  it("reads a place a house number starts, and says the places it cannot read are in the notice", () => {
    const html = `<p>LUNDI 23 NOVEMBRE 2026</p><p>De 9h00 à 12h30</p><p>Secteurs concernés :</p>
<p>237 avenue de la République – secteur Le Chrystel ; 65 Centre commercial, bâtiment B ; Zone d'activités Est</p>
<p>MARDI 24 NOVEMBRE 2026</p><p>De 10h00 à 14h00</p><p>Zone d'activités Est ; Quartier Bel-Air</p>
<p>Recommandations</p><p>EDF Réunion recommande de débrancher les appareils sensibles. En cas de coupure persistante, contactez le 0800 333 974.</p>`;
    const [avis] = parsePosts([post("2026-11-19T08:53:29", "INFORMATION – COUPURES D'ÉLECTRICITÉ", html)], "Saint-André");
    expect(avis.creneaux).toEqual([
      // « 65 Centre commercial, bâtiment B » read for its number; « Zone d'activités Est », on the same line, not a street.
      { jour: "2026-11-23", de: "09:00", a: "12:30", secteurs: ["237 avenue de la République", "Secteur Le Chrystel", "65 Centre commercial, bâtiment B"], autres_lieux: true },
      // No street read, a list of names between « ; »: in the notice; the advice and the phone number are no places.
      { jour: "2026-11-24", de: "10:00", a: "14:00", secteurs: [], autres_lieux: true },
    ]);
    const said = sentence(avis, new Date("2026-11-21T08:00:00Z"));
    expect(said).toMatch(/de 09:00 à 12:30, secteurs 237 avenue de la République, Le Chrystel, 65 Centre commercial bâtiment B et d'autres lieux nommés dans l'avis\s?; /);
    expect(said).toMatch(/le mardi 24\/11 de 10:00 à 14:00, aux lieux nommés dans l'avis\.$/);
    // A place said more precisely after its comma is one place: alone it keeps the comma, in a list a space.
    const near = (secteurs: string[]) => ({ ...avis, creneaux: [{ jour: "2026-11-24", de: "09:00", a: "10:30", secteurs }] });
    expect(sentence(near(["Chemin Balance, à proximité du terrain de football"]), new Date("2026-11-21T08:00:00Z"))).toMatch(/, secteur Chemin Balance, à proximité du terrain de football\.$/);
    expect(sentence(near(["Rue des Lilas, face à l'école", "Chemin Balance, près du stade"]), new Date("2026-11-21T08:00:00Z"))).toMatch(/, secteurs Rue des Lilas face à l'école, Chemin Balance près du stade\.$/);
    expect(sentence(near(["Rue Payet, entre le n° 12 et le n° 40"]), new Date("2026-11-21T08:00:00Z"))).toMatch(/, secteur Rue Payet, entre le n° 12 et le n° 40\.$/);
    expect(sentence(near(["Chemin Balance, jusqu'au carrefour", "Rue Payet"]), new Date("2026-11-21T08:00:00Z"))).toMatch(/, secteurs Chemin Balance jusqu'au carrefour, Rue Payet\.$/);
    expect(sentence(near(["Le Chrystel, Bois Rouge"]), new Date("2026-11-21T08:00:00Z"))).toMatch(/, secteurs Le Chrystel, Bois Rouge\.$/);
    // Alone, the place keeps its comma, one « secteur ».
    const alone = { ...avis, creneaux: [{ jour: "2026-11-23", de: "09:00", a: "12:30", secteurs: ["65 Centre commercial, bâtiment B"] }] };
    expect(sentence(alone, new Date("2026-11-21T08:00:00Z"))).toMatch(/de 09:00 à 12:30, secteur 65 Centre commercial, bâtiment B\.$/);
  });

  it("ends a word before a letter or a digit, « à » and « cité » too", () => {
    const text = "Le lundi 23 novembre de 9h00 à 12h00 :\nCité Fleurie\n2 à 3 coupures brèves possibles\n12 Bois Rouge\nCh. Lefaguyes\n12 Ch. des Lilas\nChez nous rien\nCh Lilas\nCh.";
    // « 2 à 3 … » no place (`\\b` never ends « à »); « Cité Fleurie » a street; « Ch. » a chemin, never « Chez », « Ch » without its point nor « Ch. » ending the line.
    expect(slotsOf(text, new Date("2026-11-19T08:00:00Z"))).toEqual([
      { jour: "2026-11-23", de: "09:00", a: "12:00", secteurs: ["Cité Fleurie", "12 Bois Rouge", "Ch. Lefaguyes", "12 Ch. des Lilas"] },
    ]);
  });

  it("reads Saint-André's notice of 19/11/2026 as its site gives it: bold letters, dashes, « ; » ending the lines", () => {
    // The post's own markup, only its attributes and the opening picture taken out.
    const html = `<p>&nbsp;</p>
<div>
<div dir="auto">EDF Réunion informe les administrés de coupures d’électricité programmées dans le cadre de travaux sur le réseau électrique.</div>
</div>
<div>
<div dir="auto"><span><img alt="📅" /></span> 𝗟𝗨𝗡𝗗𝗜 𝟮𝟯 𝗡𝗢𝗩𝗘𝗠𝗕𝗥𝗘 𝟮𝟬𝟮𝟲</div>
<div dir="auto"><span><img alt="🕘" /></span> 𝗗𝗲 𝟵𝗵𝟬𝟬 𝗮̀ 𝟭𝟮𝗵𝟯𝟬</div>
</div>
<div>
<div dir="auto"><span><img alt="📍" /></span> 𝗦𝗲𝗰𝘁𝗲𝘂𝗿𝘀 𝗰𝗼𝗻𝗰𝗲𝗿𝗻𝗲́𝘀 :</div>
</div>
<div>
<div dir="auto">237 avenue de la République – secteur Le Chrystel ;</div>
<div dir="auto">185 avenue de la République ;</div>
<div dir="auto">65 Centre commercial, bâtiment B ;</div>
<div dir="auto">N180 avenue de la République – Centre commercial.</div>
</div>
<div>
<div dir="auto"><span><img alt="📅" /></span> 𝗠𝗔𝗥𝗗𝗜 𝟮𝟰 𝗡𝗢𝗩𝗘𝗠𝗕𝗥𝗘 𝟮𝟬𝟮𝟲</div>
<div dir="auto"><span><img alt="🕘" /></span> 𝗗𝗲 𝟵𝗵𝟬𝟬 𝗮̀ 𝟭𝟬𝗵𝟯𝟬</div>
</div>
<div>
<div dir="auto">650 chemin Balance, à proximité du terrain de football.</div>
</div>
<div>
<div dir="auto"><span><img alt="🕙" /></span> De 10h00 à 14h00</div>
<div dir="auto">N176 ruelle Lacotte.</div>
</div>
<div>
<div dir="auto"><span><img alt="⚠️" /></span> Recommandations</div>
</div>`;
    const title = "❗𝗜𝗡𝗙𝗢𝗥𝗠𝗔𝗧𝗜𝗢𝗡 – 𝗖𝗢𝗨𝗣𝗨𝗥𝗘𝗦 𝗗’𝗘́𝗟𝗘𝗖𝗧𝗥𝗜𝗖𝗜𝗧𝗘́ 𝗔̀ 𝗦𝗔𝗜𝗡𝗧-𝗔𝗡𝗗𝗥𝗘́";
    const [avis] = parsePosts([post("2026-11-19T08:53:29", title, html)], "Saint-André");
    expect(avis.creneaux).toEqual([
      {
        jour: "2026-11-23", de: "09:00", a: "12:30", autres_lieux: true,
        secteurs: ["237 avenue de la République", "Secteur Le Chrystel", "185 avenue de la République", "65 Centre commercial, bâtiment B", "N180 avenue de la République"],
      },
      { jour: "2026-11-24", de: "09:00", a: "10:30", secteurs: ["650 chemin Balance, à proximité du terrain de football"] },
      { jour: "2026-11-24", de: "10:00", a: "14:00", secteurs: ["N176 ruelle Lacotte"] },
    ]);
    expect(sentence(avis, new Date("2026-11-21T08:00:00Z"))).toMatch(
      /le lundi 23\/11 de 09:00 à 12:30, secteurs 237 avenue de la République, Le Chrystel, 185 avenue de la République, 65 Centre commercial bâtiment B, N180 avenue de la République et d'autres lieux nommés dans l'avis\s?; le mardi 24\/11 de 09:00 à 10:30, secteur 650 chemin Balance, à proximité du terrain de football\s?; le mardi 24\/11 de 10:00 à 14:00, secteur N176 ruelle Lacotte\.$/,
    );
  });

  it("keeps the notices of cuts only, with their facts, never their text", () => {
    const sm = parsePosts(POSTS["ville-saintemarie.re"], "Sainte-Marie");
    expect(sm.map((a) => a.publie)).toEqual(["2026-10-21T06:00:00.000Z", "2026-09-02T11:31:00.000Z"]);
    expect(sm[0]).toMatchObject({ commune: "Sainte-Marie", titre: "Avis de coupure d’électricité", nature: "programmée" });
    const sp = parsePosts(POSTS["saintphilippe.re"], "Saint-Philippe");
    expect(sp).toHaveLength(1);
    expect(sp[0]).toMatchObject({ nature: "en cours", creneaux: [], secteurs: ["Chemin Paul Hoareau", "Chemin Ceinture"] });
    expect(JSON.stringify([...sm, ...sp])).not.toMatch(/compréhension|affecte actuellement|Travaux d'EDF/);
  });

  const copy: CourantAnswer = {
    avis: [...parsePosts(POSTS["ville-saintemarie.re"], "Sainte-Marie"), ...parsePosts(POSTS["saintphilippe.re"], "Saint-Philippe"), ...parsePosts(POSTS["ville-cilaos.fr"], "Cilaos")],
    lues: ["Sainte-Marie", "Saint-Philippe", "Cilaos", "Saint-André"],
    indisponibles: ["Sainte-Suzanne"],
    sources: [],
  };

  it("says each notice in the validated words, and never that there is no cut", () => {
    const [sm, , sp, ci] = copy.avis;
    expect(sentence(sm, NOW)).toBe(
      "Dernier avis de coupure d'électricité publié par la mairie de Sainte-Marie le 21/10 : coupure programmée le lundi 26/10 de 09:00 à 15:00, secteurs Rue des Jésuites, Rue Médard\u00a0; le mardi 27/10 de 09:30 à 12:00, secteur Chemin Conteur.",
    );
    expect(sentence(sp, NOW)).toBe("Coupure en cours selon la mairie de Saint-Philippe (avis du 24/10) : secteurs Chemin Paul Hoareau, Chemin Ceinture.");
    // Two days later, a cut said to be happening is no longer said to be.
    const later = new Date("2026-10-26T10:00:00Z");
    expect(sentence(sp, later)).toBe("Dernier avis de coupure d'électricité publié par la mairie de Saint-Philippe le 24/10 : coupure en cours ce jour-là, secteurs Chemin Paul Hoareau, Chemin Ceinture.");
    expect(ahead(sp, later)).toBe(false);
    expect(sentence(ci, NOW)).toContain("coupure programmée du lundi 26/10 au vendredi 30/10, secteurs L’Îlet à Cordes, Mare Sèche.");
    // Its days over, within the month: each said past, right after its hours (audit of the AI tools, 20/11/2026: a 29/10 cut given as is).
    const gone = sentence(sm, new Date("2026-10-29T10:00:00Z"));
    expect(gone).toMatch(/^Dernier avis de coupure d'électricité publié par la mairie de Sainte-Marie le 21\/10 : coupure programmée /);
    expect(gone).toMatch(/ de 09:00 à 15:00 \(date passée\), secteurs Rue des Jésuites, Rue Médard\u00a0; le mardi 27\/10 de 09:30 à 12:00 \(date passée\), secteur Chemin Conteur\.$/);
    expect(sentence(sm, NOW)).not.toContain("passée");
    // A notice of another year says its year.
    const old = parsePosts([post("2025-04-30T11:48:00", "Coupure d&rsquo;électricité à Sainte Suzanne", "<p>Coupure d'électricité programmée le mercredi 14 mai 2025, entre 9h30 à 13h30.</p>")], "Sainte-Suzanne")[0];
    expect(sentence(old, NOW)).toBe("Pas d'avis récent de la mairie de Sainte-Suzanne : le dernier date du 30/04/2025. rundata.re ne sait pas si une coupure est prévue.");
    // Past 30 days, the same: no details of a cut long gone.
    expect(sentence(sm, new Date("2026-11-25T10:00:00Z"))).toBe("Pas d'avis récent de la mairie de Sainte-Marie : le dernier date du 21/10. rundata.re ne sait pas si une coupure est prévue.");
    expect(none("Le Port")).toBe("rundata.re ne lit pas d'avis de coupure d'électricité pour Le Port, et ne sait donc pas si une coupure y est prévue.");
    expect(none("Sainte-Marie")).toBe("rundata.re n'a lu aucun avis de coupure d'électricité pour Sainte-Marie, et ne sait donc pas si une coupure y est prévue.");
    // The communes of the honesty line: every mairie read, with or without a recent notice (all read here, none by its written
    // agreement: what it says then, test/autorisations.test.ts).
    expect(honesty()).toBe("EDF publie ses coupures pour travaux sur son site, mais ses mentions légales interdisent d'en reprendre le contenu sans son accord (lues le 03/11/2026). rundata.re reprend celles que relaient les mairies sur leurs sites\u00a0: aujourd'hui Sainte-Marie, Saint-Philippe, Cilaos, Saint-André et Sainte-Suzanne, quand leurs avis sont lisibles. Les coupures pour travaux qu'EDF annonce dans toute l'île sont sur son site\u00a0: https://reunion.edf.fr/edf-a-la-reunion/actualites-a-la-reunion/infos-coupures-pour-travaux.");
    const cached = { value: copy, fetchedAt: NOW, stale: false };
    expect(courantBlock(cached, "Le Port", NOW)).toMatchObject({ avis: [], note: none("Le Port") });
    expect(courantBlock(cached, "Sainte-Marie", NOW).avis.map((x) => x.publie_le)).toEqual(["21/10 10:00"]);
    expect(JSON.stringify(courantBlock(cached, undefined, NOW))).not.toMatch(/pas de coupure/i);
  });

  it("is in the day's summary only for a cut of today or later, and only where the mairie relays them", () => {
    const c = { value: copy, fetchedAt: NOW, stale: false };
    const sm = resume(pageOf("sainte-marie")!, { courant: c } as never, NOW);
    expect(sm.coupures_electricite!.avis).toHaveLength(1);
    expect(JSON.stringify(sm)).not.toMatch(/0800/);
    expect(sm.resume).toContain("coupure d'électricité programmée le lundi 26/10 de 09:00 à 15:00");
    expect(resume(pageOf("sainte-marie")!, { courant: c } as never, new Date("2026-10-28T10:00:00Z")).coupures_electricite).toBeUndefined();
    const port = resume(pageOf("le-port")!, { courant: c } as never, NOW);
    expect(port.coupures_electricite).toBeUndefined();
    expect(port.resume).not.toMatch(/électricité/);
    const html = aujourdhuiPage("https://rundata.re", pageOf("saint-philippe")!, resume(pageOf("saint-philippe")!, { courant: c } as never, NOW), null);
    expect(html).toContain('<li class="warn">Coupure en cours selon la mairie de Saint-Philippe');
  });

  it("is a shared copy refreshed every two hours, shown on /electricite under the validated header", () => {
    const every = SHARED.find((s) => s.key === "web:courant")!.every as (last: unknown) => number;
    // Every 30 minutes while a mairie followed does not answer.
    expect([every({ ...copy, indisponibles: [] }), every({ ...copy, indisponibles: ["Sainte-Marie"] })]).toEqual([120, 30]);
    const block = courantBlock({ value: copy, fetchedAt: NOW, stale: false }, undefined, NOW);
    const html = electricitePage("https://rundata.re", { value: { resume: "", avertissements: [], sources: [], coupures_annoncees: block } as never, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain('<section id="coupures" aria-labelledby="h-coupures">');
    expect(html).toContain("Coupures d'électricité annoncées par les mairies</h2>");
    expect(html).toContain("aujourd&#39;hui Sainte-Marie, Saint-Philippe, Cilaos, Saint-André et Sainte-Suzanne, quand leurs avis sont lisibles.");
    expect(html).toContain("<p><b>Panne chez vous ? Le service dépannage d&#39;EDF Réunion répond au 0800 333 974 (numéro vert).</b></p>");
    expect(html).toMatch(/Dernier avis de coupure d&#39;électricité publié par la mairie de Sainte-Marie le 21\/10 : .*<a href="https:\/\/example\.org\/[^"]+" rel="noopener">l'avis<span class="sr"> \(Sainte-Marie\)<\/span> →<\/a>/);
  });
});

describe("EDF's page of cuts for works", () => {
  const URL = "https://reunion.edf.fr/edf-a-la-reunion/actualites-a-la-reunion/infos-coupures-pour-travaux";
  it("is given as a link, its direct address, in the tool's words and on /electricite, its content never taken", () => {
    // The tool: the link written out, without « ?ref ».
    expect(honesty().endsWith(`Les coupures pour travaux qu'EDF annonce dans toute l'île sont sur son site\u00a0: ${URL}.`)).toBe(true);
    // The page: the same sentence, the address a link that may be cut on a narrow screen.
    const copy = { avis: [], a_savoir: honesty() };
    const html = electricitePage("https://rundata.re", { value: { resume: "", avertissements: [], sources: [], coupures_annoncees: copy }, fetchedAt: new Date(), stale: false } as never);
    expect(html).toContain(`sont sur son site\u00a0: <a href="${URL}" style="overflow-wrap:anywhere">${URL}</a>.`);
  });
});

describe("a mairie that does not answer", () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

  it("keeps its notices of the copy before, said with the hour they were read; without any, its read said failed, never « publishes none »", async () => {
    const withCopy = (v: CourantAnswer) => { const st = new MemoryStore(); void st.put("web:courant", { value: v, fetchedAt: NOW.getTime() }); return new Cache(st, () => NOW.getTime()); };
    // Sainte-Marie does not answer this time; the others answer with nothing.
    vi.stubGlobal("fetch", async (url: string) => (String(url).includes("saintemarie") ? new Response("", { status: 503 }) : Response.json([])));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const before = { value: { avis: parsePosts(POSTS["ville-saintemarie.re"], "Sainte-Marie"), lues: ["Sainte-Marie"], indisponibles: [], sources: [] } as CourantAnswer, fetchedAt: new Date("2026-10-24T06:00:00Z"), stale: false };
    // An hour after that read: its notices kept.
    const now = await courantCopy(before, new Date("2026-10-24T07:00:00Z"));
    const kept = { commune: "Sainte-Marie", lu_a: "24/10 10:00", lu_le: "2026-10-24T06:00:00.000Z" };
    expect([now.indisponibles, now.gardes]).toEqual([["Sainte-Marie"], [kept]]);
    const block = courantBlock({ value: now, fetchedAt: NOW, stale: false }, "Sainte-Marie", NOW);
    expect(block.avis!.map((x) => x.publie_le)).toEqual(["21/10 10:00"]);
    // Read this morning: « aujourd'hui », the site as subject, never the mairie.
    expect(block.injoignable).toEqual([{ commune: "Sainte-Marie", texte: "Lu le 24/10 à 10:00 : le site de la mairie de Sainte-Marie n'a pas répondu depuis. Ce qui suit peut avoir changé : voir son site.", court: "lu le 24/10 à 10:00, sans réponse depuis", site: "https://www.ville-saintemarie.re/" }]);
    expect(injoignable(now, "Sainte-Marie", "25/10 14:00", new Date("2026-10-25T10:00:00Z"))?.texte).toMatch(/^Lu le 24\/10 à 10:00 : /);
    // Kept again at the next failure, with the hour of the read, not of the copy that kept them.
    const again = await courantCopy({ value: now, fetchedAt: new Date("2026-10-24T07:30:00Z"), stale: false }, new Date("2026-10-24T07:45:00Z"));
    expect([again.gardes, again.avis.some((a) => a.commune === "Sainte-Marie")]).toEqual([[kept], true]);
    // Two hours after that read, its notices no longer: a notice changed or taken off its site meanwhile is not shown.
    // Only when they were read is said, without « ce qui suit », then at each failure after.
    const late = await courantCopy({ value: again, fetchedAt: new Date("2026-10-24T07:45:00Z"), stale: false }, new Date("2026-10-24T08:00:00Z"));
    expect([late.gardes, late.avis.some((a) => a.commune === "Sainte-Marie")]).toEqual([[kept], false]);
    const lateBlock = courantBlock({ value: late, fetchedAt: new Date("2026-10-24T08:00:00Z"), stale: false }, "Sainte-Marie", new Date("2026-10-24T08:00:00Z"));
    expect([lateBlock.avis, lateBlock.injoignable?.[0].texte]).toEqual([[], "Lu le 24/10 à 10:00 : le site de la mairie de Sainte-Marie n'a pas répondu depuis."]);
    expect((await courantCopy({ value: late, fetchedAt: new Date("2026-10-24T08:00:00Z"), stale: false }, new Date("2026-10-24T08:30:00Z"))).gardes).toEqual([kept]);
    // Island: its notices still there, and said kept.
    const ile = courantBlock({ value: now, fetchedAt: NOW, stale: false }, undefined, NOW);
    expect(ile.avis!.some((x) => x.commune === "Sainte-Marie")).toBe(true);
    expect(ile.injoignable).toEqual(block.injoignable);
    const tool = body(await electricite(withCopy(now), NOW, "Sainte-Marie"));
    expect(tool.resume).toContain("Lu le 24/10 à 10:00 : le site de la mairie de Sainte-Marie n'a pas répondu depuis. Ce qui suit peut avoir changé : voir son site.");
    const page = electricitePage("https://rundata.re", { value: { resume: "", avertissements: [], sources: [], coupures_annoncees: ile }, fetchedAt: NOW, stale: false } as never, NOW);
    expect(page).toContain('voir <a href="https://www.ville-saintemarie.re/" rel="noopener">son site</a>.');
    expect(page.indexOf("n&#39;a pas répondu depuis")).toBeLessThan(page.indexOf("Rue des Jésuites"));
    // The site answers and refuses the read (HTTP 404): said apart, never « n'a pas répondu ».
    vi.stubGlobal("fetch", async (url: string) => (String(url).includes("saintemarie") ? new Response("", { status: 404 }) : Response.json([])));
    const refused = await courantCopy(before, new Date("2026-10-24T07:00:00Z"));
    expect([refused.indisponibles, refused.illisibles]).toEqual([["Sainte-Marie"], ["Sainte-Marie"]]);
    expect(courantBlock({ value: refused, fetchedAt: NOW, stale: false }, "Sainte-Marie", NOW).injoignable?.[0]).toMatchObject({
      texte: "Lu le 24/10 à 10:00\u00a0: depuis, le site de la mairie de Sainte-Marie répond, mais rundata.re n'arrive pas à lire ce qu'il publie. Ce qui suit peut avoir changé\u00a0: voir son site.",
      court: "lu le 24/10 à 10:00, rundata.re n'arrive plus à le lire",
    });
    expect(now.illisibles).toBeUndefined();
    vi.stubGlobal("fetch", async (url: string) => (String(url).includes("saintemarie") ? new Response("", { status: 503 }) : Response.json([])));
    // The honesty line keeps naming it: its silence is said apart, never by leaving it out.
    expect(courantBlock({ value: now, fetchedAt: NOW, stale: false }, undefined, NOW).a_savoir).toBe(honesty());
    // Nothing kept: its read said failed.
    const bare = await courantCopy();
    const unread = courantBlock({ value: bare, fetchedAt: NOW, stale: false }, "Sainte-Marie", NOW);
    expect(unread.injoignable?.[0]).toMatchObject({ texte: "Le site de la mairie de Sainte-Marie n'a pas répondu à la dernière lecture (le 24/10 à 14:00) : rundata.re ne sait pas ce qu'il annonce en ce moment.", court: "site sans réponse à la dernière lecture de rundata.re (le 24/10 à 14:00)" });
    expect(unread.note).toBeUndefined();
    expect(JSON.stringify(unread)).not.toMatch(/Sainte-Marie ne publie pas|Aucun avis/);
    // The day's summary says it too, instead of nothing.
    const day = resume(pageOf("sainte-marie")!, { courant: { value: bare, fetchedAt: NOW, stale: false } } as never, NOW);
    expect(day.coupures_electricite?.injoignable?.texte).toBe(unread.injoignable?.[0].texte);
    expect(aujourdhuiPage("https://rundata.re", pageOf("sainte-marie")!, day, null)).toContain("n&#39;a pas répondu à la dernière lecture");
  });
});

describe("the copy of the cuts, built at an hour of its own", () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

  it("judges the notices it keeps young at the hour it is built for, never at the clock's", async () => {
    vi.stubGlobal("fetch", async (url: string) => (String(url).includes("saintemarie") ? new Response("", { status: 503 }) : Response.json([])));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const read = new Date("2026-10-24T06:00:00Z");
    const store = new MemoryStore();
    void store.put("web:courant", { value: { avis: parsePosts(POSTS["ville-saintemarie.re"], "Sainte-Marie"), lues: ["Sainte-Marie"], indisponibles: [], sources: [] }, fetchedAt: read.getTime() });
    const at = (now: Date) => buildCourant(new Cache(store, () => now.getTime()), now);
    // An hour after the read, its notices kept, whatever the clock says (weeks later as the tests run).
    const soon = await at(new Date("2026-10-24T07:00:00Z"));
    expect([soon.gardes?.[0].commune, soon.avis.some((a) => a.commune === "Sainte-Marie")]).toEqual(["Sainte-Marie", true]);
    // Three hours after it, no longer.
    const late = await at(new Date("2026-10-24T09:00:00Z"));
    expect([late.gardes?.[0].commune, late.avis.some((a) => a.commune === "Sainte-Marie")]).toEqual(["Sainte-Marie", false]);
  });
});

describe("the tool electricite and the cuts", () => {
  const requested: string[] = [];
  beforeEach(() => {
    requested.length = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = String(url);
      requested.push(u);
      const site = Object.keys(POSTS).find((s) => u.includes(s));
      return site ? Response.json(POSTS[site]) : new Response("", { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("answers for the place's commune, and says when its mairie publishes nothing", async () => {
    const r = body(await electricite(new Cache(new MemoryStore(), () => NOW.getTime()), NOW, "Sainte-Marie"));
    expect(r.resume).toMatch(/^Dernier avis de coupure d'électricité publié par la mairie de Sainte-Marie le 21\/10 : /);
    expect(r.coupures_annoncees.a_savoir).toMatch(/^EDF publie ses coupures pour travaux sur son site, mais ses mentions légales/);
    const port = body(await electricite(new Cache(new MemoryStore(), () => NOW.getTime()), NOW, "Le Port"));
    expect(port.resume).toMatch(/^rundata\.re ne lit pas d'avis de coupure d'électricité pour Le Port/);
  });

  it("never reads the mairies while a call of the Worker waits: only the scheduled event's copy", async () => {
    // EDF's production as the page copies have it; no copy of the cuts yet.
    const store = new MemoryStore();
    const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8")).results;
    await store.put("edf:mix", { value: fixture("edf_mix.json")[0], fetchedAt: NOW.getTime() });
    await store.put("edf:signal", { value: fixture("edf_signal.json"), fetchedAt: NOW.getTime() });
    const run = await counted(PAGE_BUDGET, () => electricite(new Cache(store, () => NOW.getTime()), NOW, "Sainte-Marie"));
    expect(body(run.value).coupures_annoncees.indisponible).toMatch(/pas encore été lus/);
    expect(requested.filter((u) => u.includes("wp-json"))).toEqual([]);
  });
});

describe("Saint-André's PDF letters of EDF", () => {
  // Names written for the tests in the shapes the mairie gives its files; no letter is read.
  const up = (folder: string, name: string) => `https://www.saint-andre.re/wp-content/uploads/${folder}/${name}.pdf`;
  const media = (date: string, url: string, mime_type = "application/pdf") => ({ date, source_url: url, mime_type });
  const MEDIA = [
    media("2026-10-22T09:00:00", up("2026/10", "CA00000001-EDF-Coupure-de-courant-le-2-Novembre-2026")),
    media("2026-10-20T13:00:00", up("2026/10", "EDF-REUNION-OCT")),
    media("2026-10-19T08:00:00", up("2026/10", "affiche_edf"), "image/jpeg"),
    media("2026-07-06T09:30:00", up("2026/07", "CA00000002-EDF-Coupure-de-courant-le-20-Juillet-2026")),
  ];

  it("reads the day of cut in the file's name only, its year from the upload folder", () => {
    const at = new Date("2026-04-01T06:00:00Z");
    expect(namedDay(up("2026/07", "CA00000002-EDF-Coupure-de-courant-le-20-Juillet-2026"), at)).toBe("2026-07-20");
    expect(namedDay(up("2026/04", "edf21avril"), at)).toBe("2026-04-21");
    expect(namedDay(up("2026/03", "edf_16avril"), at)).toBe("2026-04-16");
    // A letter of December about January: the next year.
    expect(namedDay(up("2026/12", "edf5janvier"), at)).toBe("2027-01-05");
    expect(namedDay(up("2024/08", "EDF-COUPURES-DELECTRICITE-LE-20-08-2024-CHEMIN"), at)).toBe("2024-08-20");
    expect(namedDay(up("2024/06", "EDF-COUPURES-DE-COURANT-POUR-TRAVAUX-24062024"), at)).toBe("2024-06-24");
    for (const name of ["EDF-REUNION-MAI", "EDF-REUNION-1", "EDF-REUNIONjui", "CA26008704-EDF-Coupure-dElectricite-pour-Travaux-Mer"]) expect(namedDay(up("2026/09", name), at)).toBeUndefined();
  });

  const avis = parseMedia(MEDIA, "Saint-André");

  it("keeps the PDFs, the day of cut when named, else the day it was put online", () => {
    expect(avis).toHaveLength(3);
    expect(avis[0]).toMatchObject({ commune: "Saint-André", nature: "programmée", creneaux: [{ jour: "2026-11-02", secteurs: [] }], pdf: true, lien: MEDIA[0].source_url });
    expect(avis[1]).toMatchObject({ nature: "information", creneaux: [], publie: "2026-10-20T09:00:00.000Z" });
  });

  it("says each letter in the validated words, the upload never as the day of cut", () => {
    expect(sentence(avis[0], NOW)).toBe("Coupure d'électricité annoncée par EDF à Saint-André le lundi 02/11 : heures et secteurs dans l'avis publié par la mairie");
    expect(sentence(avis[1], NOW)).toBe("Avis de coupure d'EDF publié par la mairie de Saint-André le 20/10 : la date, les heures et les secteurs sont dans l'avis");
    // A letter of July, its cut long gone: its upload's day only.
    expect(sentence(avis[2], NOW)).toBe("Pas d'avis récent de la mairie de Saint-André : le dernier date du 06/07. rundata.re ne sait pas si une coupure est prévue.");
    const old = parseMedia([media("2026-09-04T09:34:00", up("2026/09", "EDF-REUNION"))], "Saint-André")[0];
    expect(sentence(old, NOW)).toBe("Pas d'avis récent de la mairie de Saint-André : le dernier date du 04/09. rundata.re ne sait pas si une coupure est prévue.");
    expect(shortOf({ ...avis[0], creneaux: avis[0].creneaux }, NOW)).toBe("coupure d'électricité annoncée par EDF le lundi 02/11, heures et secteurs dans l'avis de la mairie");
  });

  const copy: CourantAnswer = {
    avis: [...parsePosts(POSTS["ville-saintemarie.re"], "Sainte-Marie"), ...parsePosts(POSTS["saintphilippe.re"], "Saint-Philippe"), ...parsePosts(POSTS["ville-cilaos.fr"], "Cilaos"), ...avis],
    lues: ["Sainte-Marie", "Saint-Philippe", "Cilaos", "Saint-André", "Sainte-Suzanne"],
    indisponibles: [],
    sources: [],
  };
  const cached = { value: copy, fetchedAt: NOW, stale: false };

  it("adds Saint-André to the honesty line, the summary and the pages, the arrow its link", () => {
    expect(honesty()).toContain("Cilaos, Saint-André et Sainte-Suzanne, quand leurs avis sont lisibles.");
    const r = resume(pageOf("saint-andre")!, { courant: cached } as never, NOW);
    expect(r.coupures_electricite!.avis.map((x) => x.texte)).toEqual([sentence(avis[0], NOW)]);
    expect(r.resume).toContain("coupure d'électricité annoncée par EDF le lundi 02/11, heures et secteurs dans l'avis de la mairie");
    // The letter without a day is not in the summary.
    expect(resume(pageOf("saint-andre")!, { courant: { ...cached, value: { ...copy, avis: [avis[1]] } } } as never, NOW).coupures_electricite).toBeUndefined();
    const arrow = `le lundi 02/11 : heures et secteurs dans <a class="tap" href="${MEDIA[0].source_url}" rel="noopener">l&#39;avis publié par la mairie (PDF)<span class="sr"> (Saint-André)</span> →</a></li>`;
    const block = courantBlock(cached, "Saint-André", NOW);
    expect(electricitePage("https://rundata.re", { value: { resume: "", avertissements: [], sources: [], coupures_annoncees: block } as never, fetchedAt: NOW, stale: false }, NOW)).toContain(arrow);
    expect(aujourdhuiPage("https://rundata.re", pageOf("saint-andre")!, r, null)).toContain(arrow);
    const undated = courantBlock({ ...cached, value: { ...copy, avis: [avis[1]] } }, "Saint-André", NOW).avis;
    expect(courantItem(undated[0])).toBe(`<li>Avis de coupure d&#39;EDF publié par la mairie de Saint-André le 20/10 : la date, les heures et les secteurs sont <a class="tap" href="${MEDIA[1].source_url}" rel="noopener">dans l&#39;avis (PDF)<span class="sr"> (Saint-André)</span> →</a></li>`);
    // A letter said by its date only keeps the link of the other notices.
    const gone = courantBlock({ ...cached, value: { ...copy, avis: [avis[2]] } }, "Saint-André", NOW).avis;
    expect(courantItem(gone[0])).toBe(`<li>${sentence(avis[2], NOW).replace(/'/g, "&#39;")} <a href="${MEDIA[3].source_url}" rel="noopener">l'avis<span class="sr"> (Saint-André)</span> →</a></li>`);
  });

  it("reads the mairie's list of media beside its posts, and names it unavailable when the list fails", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const u = String(url);
      asked.push(u);
      if (u.includes("saint-andre.re/wp-json/wp/v2/media")) return Response.json(MEDIA);
      const site = Object.keys(POSTS).find((x) => u.includes(x));
      return Response.json(site ? POSTS[site] : []);
    });
    try {
      const all = await coupures();
      expect(asked.filter((u) => u.includes("saint-andre.re"))).toHaveLength(2);
      expect(asked.find((u) => u.includes("/media?"))).toContain("mime_type=application/pdf");
      expect(all.lues).toContain("Saint-André");
      expect(all.avis.filter((a) => a.commune === "Saint-André")).toHaveLength(3);
      vi.stubGlobal("fetch", async (url: string) => (String(url).includes("/media?") ? new Response("", { status: 503 }) : Response.json([])));
      const half = await coupures();
      expect(half.indisponibles).toEqual(["Saint-André"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("every cut of the day in the day's summary", () => {
  // Saint-André's notice of 19/11/2026: three ranges, two of them on Tuesday 24/11, each with its street.
  const avis = {
    commune: "Saint-André",
    titre: "INFORMATION – COUPURES D’ÉLECTRICITÉ À SAINT-ANDRÉ",
    publie: "2026-11-19T04:53:00Z",
    lien: "https://www.saint-andre.re/information-coupures/",
    nature: "programmée" as const,
    creneaux: [
      { jour: "2026-11-23", de: "09:00", a: "12:30", secteurs: ["237 avenue de la République"], autres_lieux: true },
      { jour: "2026-11-24", de: "09:00", a: "10:30", secteurs: ["650 chemin Balance, à proximité du terrain de football"] },
      { jour: "2026-11-24", de: "10:00", a: "14:00", secteurs: ["N176 ruelle Lacotte"] },
    ],
    secteurs: [],
  };
  const copy: CourantAnswer = { avis: [avis], lues: ["Saint-André"], indisponibles: [], sources: [] };
  // Tuesday 24 November 2026, 07:45 at La Réunion.
  const TUESDAY = new Date("2026-11-24T03:45:00Z");

  it("gives both of Saint-André's cuts of the day with their streets, as the tool electricite does", () => {
    const day = resume(pageOf("saint-andre")!, { courant: { value: copy, fetchedAt: TUESDAY, stale: false } } as never, TUESDAY);
    const both = "coupure d'électricité programmée le mardi 24/11 de 09:00 à 10:30, secteur 650 chemin Balance, à proximité du terrain de football ; le mardi 24/11 de 10:00 à 14:00, secteur N176 ruelle Lacotte";
    expect(day.resume).toContain(both);
    // The tool electricite (and /electricite) says the same ranges in the same words: its sentence of the notice.
    expect(sentence(avis, TUESDAY)).toContain(both.replace("coupure d'électricité programmée", "coupure programmée"));
    expect(day.coupures_electricite!.avis![0].creneaux).toHaveLength(3);
  });
});
