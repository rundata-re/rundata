import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adresseCoupable, adresseTexte, avecContact } from "../src/web/adresse.js";
import { avisPage } from "../src/web/avis-envoi.js";
import { relier } from "../src/web/connecteurs.js";
import { gererPage, lienPage, proposerPage } from "../src/web/propositions.js";
import type { Ligne } from "../src/propositions.js";
import { departureLi, jourMois, lienNom, nomsCoupables } from "../src/web/domains.js";
import { traficPage } from "../src/web/trafic.js";
import { legalPage } from "../src/web/legal-page.js";
import { CSS } from "../src/web/style.js";
import { ouvrir as ouvrirAssociations } from "../src/web/associations-drapeau.js";
import { ouvrir as ouvrirConnecteurs } from "../src/web/connecteurs-drapeau.js";
import { publierPage } from "../src/web/publier.js";

// The rules of the narrow-screen block (under 19.9 rem), as the sheet writes them.
const etroit = CSS.slice(CSS.indexOf("@media (max-width:19.9rem){body{"), CSS.indexOf(".btn{flex-wrap:wrap}}", CSS.indexOf("@media (max-width:19.9rem){body{")));

describe("a name with a « . » or a capital inside, which Chrome does not hyphenate", () => {
  it("may go to the next line after its « . » and before its inner capital, in the text only", () => {
    expect(nomsCoupables("partagés sur Sensor.Community, ni étalonnés")).toBe("partagés sur Sensor.<wbr>Community, ni étalonnés");
    expect(nomsCoupables("3 · OpenAgenda")).toBe("3 · Open<wbr>Agenda");
    // An address and a sentence's end stay as they are; a tag and its attributes are never touched.
    expect(nomsCoupables("sur rundata.re. Le site")).toBe("sur rundata.re. Le site");
    expect(nomsCoupables('<a href="https://openagenda.com/OpenAgenda" title="OpenAgenda">x</a>')).toBe('<a href="https://openagenda.com/OpenAgenda" title="OpenAgenda">x</a>');
  });

  it("in a link, keeps the link's whole text as its name, as an address-link does", () => {
    expect(lienNom("https://maps.sensor.community/", "Sensor.Community", ' rel="noopener"')).toBe(
      '<a href="https://maps.sensor.community/" rel="noopener" aria-label="Sensor.Community">Sensor.<wbr>Community</a>',
    );
    // A text with neither a name nor an address is written as it is, with no aria-label.
    expect(lienNom("/trafic", "la page circulation")).toBe('<a href="/trafic">la page circulation</a>');
  });

  it("in a link, may cut an address after each « . » and « @ » (« data.gou|v.fr » at 200 %), never a sentence's end", () => {
    expect(lienNom("https://www.data.gouv.fr/x", "sa fiche sur data.gouv.fr", ' rel="noopener"')).toBe(
      '<a href="https://www.data.gouv.fr/x" rel="noopener" aria-label="sa fiche sur data.gouv.fr">sa fiche sur <span class="adrweb">data.<wbr>gouv.<wbr>fr</span></a>',
    );
    expect(lienNom("mailto:contact@rundata.re", "contact@rundata.re")).toBe(
      '<a href="mailto:contact@rundata.re" aria-label="contact@rundata.re"><span class="adrweb">contact@<wbr>rundata.<wbr>re</span></a>',
    );
    expect(lienNom("https://www.3237.fr", "Pharmacie de garde : 3237.fr")).toContain(">Pharmacie de garde : <span class=\"adrweb\">3237.<wbr>fr</span></a>");
    // A « . » before a space or a capital is a sentence's end or a name's (nomsCoupables), and « 1.0 » a version.
    expect(lienNom("/x", "Lire la suite. Puis ODbL 1.0")).toBe('<a href="/x">Lire la suite. Puis ODbL 1.0</a>');
    // The text is escaped once, the address too.
    expect(lienNom("https://x.re/?a=1&b=2", "l'eau sur eaudurobinet.re")).toBe(
      '<a href="https://x.re/?a=1&amp;b=2" aria-label="l&#39;eau sur eaudurobinet.re">l&#39;eau sur <span class="adrweb">eaudurobinet.<wbr>re</span></a>',
    );
  });

  it("is used by every link whose words hold an address, other than « rundata.re », the site's own name", () => {
    // A link written in the source with an address in its words (<a href="…">monenfant.fr</a>, also inside <b>) is cut in
    // the middle of it on a narrow line: lienNom() or lienAdresse() writes it.
    const dir = new URL("../src/web/", import.meta.url);
    const nus = readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .flatMap((f) =>
        readFileSync(new URL(f, dir), "utf8")
          .split("\n")
          .filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l))
          .flatMap((l) =>
            [...l.matchAll(/<a\b[^>]*>((?:<\/?(?:b|strong|em|i)>|[^<])*)<\/a>/g)]
              .map((m) => [m[0], m[1].replaceAll(/<\/?(?:b|strong|em|i)>/g, "")])
              .filter((m) => !m[1].includes("${") && (m[1].match(/[\w-]+(?:[.@][\w-]+)+/g) ?? []).some((x) => /[a-z0-9][.@][a-z]/.test(x) && x !== "rundata.re"))
              .map((m) => `${f} ${m[0]}`),
          ),
      );
    expect(nus).toEqual([]);
  });

  it("is written so in the pages' text and links' text, wherever a name has a « . » before a capital (a link through lienNom)", () => {
    const dir = new URL("../src/web/", import.meta.url);
    const nus = readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .flatMap((f) =>
        readFileSync(new URL(f, dir), "utf8")
          .split("\n")
          .filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l))
          .flatMap((l) => [...l.matchAll(/(<a\b[^>]*>|>)([^<>`$]*)</g)].filter((m) => /\p{Ll}\.\p{Lu}\p{Ll}/u.test(m[2])).map((m) => `${f} ${m[2]}`)),
      );
    expect(nus).toEqual([]);
  });

  it("never goes into a tool's answer: no <wbr>, nor nomsCoupables, lienNom or adresseCoupable, outside the site's pages", () => {
    const fichiers = (dir: URL): URL[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "web" ? [] : fichiers(new URL(`${e.name}/`, dir))) : e.name.endsWith(".ts") ? [new URL(e.name, dir)] : []));
    const avec = fichiers(new URL("../src/", import.meta.url)).filter((f) => /<wbr>|nomsCoupables|lienNom|adresseCoupable/.test(readFileSync(f, "utf8")));
    expect(avec.map((f) => f.pathname.split("/src/")[1])).toEqual([]);
  });

  it("has its place in /publier's titles (« Open<wbr>Agenda »), never in a link without its whole name, an attribute or the page's title", () => {
    const page = publierPage("https://rundata.re");
    expect(page).toContain('<h3 id="openagenda">3 · Open<wbr>Agenda</h3>');
    // A link may have one (lienNom: « data<wbr>.gouv<wbr>.fr » at the foot), with its whole text in aria-label.
    expect(page.match(/<a\b[^>]*>(?:(?!<\/a>).)*<\/a>/gs)!.filter((x) => x.includes("<wbr>") && !x.includes(' aria-label="'))).toEqual([]);
    expect(page).not.toMatch(/="[^"]*<wbr>/);
    expect(page.slice(page.indexOf("<title>"), page.indexOf("</title>"))).not.toContain("<wbr>");
    // No word changes: without its <wbr>, the page is the same text.
    expect(page.replaceAll("<wbr>", "")).toContain('<h3 id="openagenda">3 · OpenAgenda</h3>');
  });
});

describe("a day with its month", () => {
  const MOIS = "janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre";

  it("is kept on one line by its .jm, every one of a text, escaped (a day's title, /carburants, /trafic)", () => {
    expect(jourMois("Mardi 10 novembre")).toBe('Mardi <span class="jm">10 novembre</span>');
    expect(jourMois("Dimanche 1er novembre")).toBe('Dimanche <span class="jm">1er novembre</span>');
    expect(jourMois("Au 1er novembre, communiqué du 31 octobre : 1,54 € l'essence")).toBe(
      'Au <span class="jm">1er novembre</span>, communiqué du <span class="jm">31 octobre</span> : 1,54 € l&#39;essence',
    );
    // A figure that is not a day stays as it is: « 2025 novembre », « 12,5 mai », « 3 maisons ».
    expect(jourMois("2025 novembre, 12,5 mai, 3 maisons")).toBe("2025 novembre, 12,5 mai, 3 maisons");
  });

  it("is never glued by a no-break space in the pages' sources: Chrome would not hyphenate the month (« novem / bre »)", () => {
    const colle = new RegExp(`(?:\\d|1er)(?:\\\\u00a0|\u00a0|&nbsp;)(?:${MOIS})`);
    const dir = new URL("../src/web/", import.meta.url);
    const fichiers = [...readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => new URL(f, dir)), new URL("../src/tools/carburants.ts", import.meta.url)];
    const colles = fichiers.flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => colle.test(l)).map((l) => `${f.pathname.split("/src/")[1]} ${l.trim()}`));
    expect(colles).toEqual([]);
  });
});

describe("an address in a heading, a pill or a button", () => {
  // The words of src/web/'s sources, line by line, out of comments: [file, the element as written, its own words]. Its
  // own words leave out what ${…} writes (an icon, a value) and the tags.
  const ecrits = (motif: RegExp) => {
    const dir = new URL("../src/web/", import.meta.url);
    return readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .flatMap((f) =>
        readFileSync(new URL(f, dir), "utf8")
          .split("\n")
          .filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l))
          .flatMap((l) => [...l.matchAll(motif)].map((m) => [f, m[0], sansTags(sansExpressions(m[1]))])),
      );
  };
  // What ${…} writes, with the braces inside it (${f({a: 1})}), is left out.
  const sansExpressions = (t: string) => {
    let out = "", n = 0;
    for (let i = 0; i < t.length; i++) {
      if (n === 0 && t.startsWith("${", i)) { n = 1; i++; continue; }
      if (n > 0) { n += t[i] === "{" ? 1 : t[i] === "}" ? -1 : 0; if (n === 0) out += " "; continue; }
      out += t[i];
    }
    return out;
  };
  // The tags, cut out character by character (never a regex on markup).
  const sansTags = (t: string) => {
    let out = "", dedans = false;
    for (const c of t) { if (c === "<") dedans = true; else if (c === ">") { dedans = false; out += " "; } else if (!dedans) out += c; }
    return out;
  };
  const adresse = (t: string) => (t.match(/[\w\u00AD-]+(?:[.@][\w-]+)+/g) ?? []).some((x) => /[a-z0-9][.@][a-z]/.test(x) && x !== "rundata.re");

  it("may go to the next line after its « . » and « @ », and where a soft hyphen was put, escaped", () => {
    expect(adresseCoupable("info\u00ADtrafic.re")).toBe("<span class=\"adrweb\">info\u00ADtrafic.<wbr>re</span>");
    expect(adresseCoupable("contact@rundata.re")).toBe("<span class=\"adrweb\">contact@<wbr>rundata.<wbr>re</span>");
    expect(adresseCoupable("Bouchons, accidents, travaux. Puis <b>")).toBe("Bouchons, accidents, travaux. Puis &lt;b&gt;");
  });

  it("is never in a button: the address is in the sentence above it (a button at 200 % is narrower than « (infotrafic.re) »)", () => {
    const boutons = ecrits(/<a\b[^>]*\bclass="[^"]*\bbtn\b[^"]*"[^>]*>(.*?)<\/a>/g).filter(([, , t]) => adresse(t));
    expect(boutons.map(([f, e]) => `${f} ${e}`)).toEqual([]);
  });

  it("in a heading or a pill, is written by adresseCoupable(), never by hand (« infotrafic.r » cut by the card's edge)", () => {
    const ecrites = ecrits(/<(?:h[1-6]\b[^>]*|p class="pill"[^>]*)>(.*?)<\/(?:h[1-6]|p)>/g).filter(([, , t]) => adresse(t));
    expect(ecrites.map(([f, e]) => `${f} ${e}`)).toEqual([]);
  });

  it("on /trafic: the button says « Carte officielle ↗ », the card's title and the pill take their soft hyphen, the card keeps its name", () => {
    const page = traficPage("https://rundata.re", null, new Date("2026-11-07T08:00:00Z"));
    expect(page).toContain(`<a class="btn sun" href="https://www.infotrafic.re/">`);
    expect(page).toMatch(/<a class="btn sun" href="https:\/\/www\.infotrafic\.re\/"><svg[^]*?<\/svg>Carte officielle ↗<\/a>/);
    expect(page).toContain(`<h3 id="h-infotrafic" aria-label="infotrafic.re ↗"><svg`);
    expect(page).toContain("</svg><span class=\"adrweb\">info\u00ADtrafic.<wbr>re</span> ↗</h3>");
    expect(page.replaceAll("\u00a0", " ")).toContain("Bouchons, accidents, travaux : <span class=\"adrweb\">info\u00ADtrafic.<wbr>re</span></p>");
  });
});

describe("an address in a sentence of /confidentialite, /conditions, the foot and the forms' messages", () => {
  // The words of a page out of its tags, its links (their text goes through lienNom()), its scripts and its styles,
  // one run of text between two tags at a time, read character by character (never a regex on markup).
  const horsLiens = (html: string) => {
    const runs: string[] = [];
    let run = "", tag = "", dans = false, lien = false, saute = "";
    for (const c of html) {
      if (dans) {
        tag += c;
        if (c !== ">") continue;
        dans = false;
        const nom = tag.slice(1).split(/[\s>]/)[0].toLowerCase();
        if (saute) { if (nom === `/${saute}`) saute = ""; continue; }
        if (nom === "script" || nom === "style") saute = nom;
        else if (nom === "a") lien = true;
        else if (nom === "/a") lien = false;
        continue;
      }
      if (c === "<") { dans = true; tag = "<"; runs.push(run); run = ""; continue; }
      if (!lien && !saute) run += c;
    }
    return [...runs, run];
  };
  // An address written whole in one run: a « . » or « @ » between a letter or digit and a letter. « rundata.re » alone
  // is the site's name, written as it is everywhere; « cf.turnstile.u » is the name of a browser's key, not an address.
  const entieres = (html: string) =>
    horsLiens(html)
      .flatMap((t) => t.match(/[\w-]+(?:[.@][\w-]+)+/g) ?? [])
      .filter((x) => /[a-z0-9][.@][a-z]/.test(x) && x !== "rundata.re" && x !== "cf.turnstile.u");
  const pages = () => [legalPage("https://rundata.re", "confidentialite"), legalPage("https://rundata.re", "conditions")];

  it("is written by adresseTexte(), in the text and at the foot, whichever forms are on (« contact@rund|ata.re » at 200 %)", () => {
    try {
      for (const [associations, connecteurs] of [[true, true], [true, false], [false, true], [false, false]]) {
        ouvrirAssociations(associations);
        ouvrirConnecteurs(connecteurs);
        for (const page of pages()) expect(entieres(page)).toEqual([]);
      }
    } finally {
      ouvrirAssociations(true);
      ouvrirConnecteurs(false);
    }
  });

  it("reads and copies as before: a <wbr> holds no character, and is never in a link's name", () => {
    try {
      ouvrirConnecteurs(true);
      const [privacy, terms] = pages().map((p) => p.replaceAll("\u00a0", " "));
      for (const page of [privacy, terms]) {
        expect(page).toContain(' · <span class="adrweb">contact@<wbr class="adr">rundata.<wbr class="adr">re</span></p>');
        expect(page).not.toContain("@<wbr>");
        expect(page).not.toMatch(/<a\b[^>]*>[^<]*contact@<wbr\b/);
      }
      // The text as read: no <wbr>, no span around the address (markup only).
      const lu = (page: string) => page.replaceAll('<wbr class="adr">', "").replaceAll('<span class="adrweb">', "").replaceAll("</span>", "");
      for (const s of [
        "chez l'IGN (data.geopf.fr), qui reçoit",
        "écrire à <b>contact@rundata.re</b> en le citant.",
        "ou demande à contact@rundata.re), quand HelloAsso",
        "écrivez à <b>contact@rundata.re</b> : nous répondons sous un mois.",
        ' · <a href="/conditions">conditions et mentions légales</a> · <a href="/en" lang="en" hreflang="en">English</a> · contact@rundata.re</p>',
        "Services publics : service-public.fr. Bus : horaires publiés par les réseaux sur transport.data.gouv.fr. Vélos",
        "Lieux : © contributeurs OpenStreetMap (ODbL), IGN, geo.api.gouv.fr. Relief",
      ]) expect(lu(privacy)).toContain(s);
      for (const s of [
        "peut être signalé à contact@rundata.re ; nous le retirons",
        "Contact : <b>contact@rundata.re</b>. Hébergeur",
        "États-Unis (cloudflare.com). Nom de domaine",
      ]) expect(lu(terms)).toContain(s);
    } finally {
      ouvrirConnecteurs(false);
    }
  });

  // Every form's message that writes « contact@rundata.re », the forms open (the clubs' space is in club-pages.test.ts).
  const ligne = (over: Partial<Ligne> = {}): Ligne => ({
    id: 3, t: Date.parse("2026-10-25T08:00:00Z") / 1000, etat: "publie", titre: "Soirée dansante", date: "2026-11-27", debut: "20:00", fin: null,
    repete: null, jusqu_au: null, commune: "Saint-Paul", lieu: "Salle polyvalente", organisateur: "Association", description: "Bal.",
    prix: "", lien: null, email: "x@example.org", contact_public: null, derniere_date: "2026-11-27", motif: null, reporte_au: null, correction: null, ...over,
  });
  const messages = async () => {
    const now = new Date("2026-11-07T10:00:00Z");
    const f = new URLSearchParams("nom=Club&lien=x");
    const envoi = (body: string) =>
      new Request("https://rundata.re/associations/relier", { method: "POST", headers: { origin: "https://rundata.re", "content-type": "application/x-www-form-urlencoded" }, body });
    return [
      // Past the hour's cap, the feedback form's message gives no address.
      ...[true, false].map((gardee) => avisPage("https://rundata.re", "/", { message: "m", type: "", refus: { issue: "erreur", gardee } })),
      ...(["erreur", "limite", "verif", "indisponible"] as const).map((issue) =>
        lienPage("https://rundata.re", "/associations", { f, refus: issue === "erreur" ? { issue, erreurs: ["lien"] } : { issue } }),
      ),
      proposerPage("https://rundata.re", { kind: "limite", f }, now),
      proposerPage("https://rundata.re", { kind: "indisponible", f }, now),
      proposerPage("https://rundata.re", { kind: "envoye" }, now),
      gererPage("https://rundata.re", ligne(), "/x", { kind: "page", refuse: true }, now),
      gererPage("https://rundata.re", ligne({ etat: "refuse", motif: "Hors de l'île" }), "/x", { kind: "page" }, now),
      gererPage("https://rundata.re", ligne({ motif: "Date fausse" }), "/x", { kind: "page" }, now),
      gererPage("https://rundata.re", undefined, "/x", { kind: "inconnu" }, now),
      await (await relier(new Request("https://rundata.re/associations/relier"), now)).text(),
      await (await relier(envoi("site_web=x"), now)).text(),
    ];
  };

  it("is written by adresseTexte() in every form's message (« écrivez à contact@rundata.re »), never whole", async () => {
    try {
      ouvrirConnecteurs(true);
      const pages = await messages();
      for (const page of pages) expect(entieres(page)).toEqual([]);
      // Each page says it out of the foot: the message, not only the foot, is checked.
      for (const page of pages) expect(page.split("<footer")[0]).toContain('<span class="adrweb">contact@<wbr class="adr">rundata.<wbr class="adr">re</span>');
    } finally {
      ouvrirConnecteurs(false);
    }
  });

  it("leaves each message's words as they were, and gives none of them to a link, an attribute or a field", async () => {
    try {
      ouvrirConnecteurs(true);
      const pages = await messages();
      const lu = pages.map((p) => p.replaceAll('<wbr class="adr">', "").replaceAll('<span class="adrweb">', "").replaceAll("</span>", "").replaceAll("\u00a0", " ")).join("\n");
      for (const s of [
        "L'avis n'a pas pu être enregistré (vide ou trop long ?). Votre saisie est gardée ci-dessous. Réessayez, ou écrivez à contact@rundata.re.",
        "vérifiez les champs (un lien commence par https://), ou écrivez à contact@rundata.re. Votre saisie est gardée ci-dessous.",
        "réessayez demain, ou écrivez à contact@rundata.re. Votre saisie est gardée ci-dessous.",
        "Réessayez dans un instant ; si ça dure, écrivez à contact@rundata.re.</p>",
        "Le lien n'a pas pu être enregistré. Votre saisie est gardée ci-dessous. Réessayez dans quelques minutes, ou écrivez à contact@rundata.re.</p>",
        "Cinq événements ont déjà été proposés aujourd'hui depuis cette connexion : réessayez demain, ou écrivez à contact@rundata.re.</p>",
        "La proposition n'a pas pu être enregistrée. Réessayez dans quelques minutes, ou écrivez à contact@rundata.re.</p>",
        "Rien reçu ? Regardez dans les indésirables, ou écrivez à contact@rundata.re.</p>",
        "Ce changement n'est plus possible pour cet événement. Pour toute question, écrivez à contact@rundata.re.</p>",
        "Motif : Hors de l&#39;île. Pour toute question, écrivez à contact@rundata.re.</p>",
        "Motif : Date fausse. Pour toute question, écrivez à contact@rundata.re.</p>",
        "Ne le partagez pas. Lien perdu ? Écrivez à contact@rundata.re.</p>",
        "proposer l'événement à nouveau</a>, ou écrire à contact@rundata.re.</p>",
        "Votre association en utilise une autre ? Écrivez à contact@rundata.re</p>",
        "Réessayez dans quelques minutes ; si ça dure, écrivez à contact@rundata.re</p>",
      ]) expect(lu).toContain(s);
      for (const page of pages) {
        expect(page).not.toMatch(/="[^"]*<wbr/);
        expect(page).not.toMatch(/<a\b[^>]*>[^<]*contact@<wbr\b/);
        expect(page).not.toMatch(/<textarea\b[^>]*>[^<]*<wbr/);
      }
    } finally {
      ouvrirConnecteurs(false);
    }
  });

  it("writes a kept message's address with adresseTexte(), escaped, and nothing else", () => {
    expect(avecContact("L'adresse : contact@rundata.re.")).toBe(`L&#39;adresse : ${adresseTexte("contact@rundata.re")}.`);
    expect(avecContact("a.b <i>")).toBe("a.b &lt;i&gt;");
  });

  it("goes to the next line in its middle only under 19.9 rem: at 390 px, the sentence goes to the line as it did before", () => {
    expect(adresseTexte("contact@rundata.re")).toBe('<span class="adrweb">contact@<wbr class="adr">rundata.<wbr class="adr">re</span>');
    expect(adresseTexte("a.b <i>")).toBe('<span class="adrweb">a.<wbr class="adr">b</span> &lt;i&gt;');
    // Off outside the media query, on inside it; « .jm » is the date's rule, written just before each.
    expect(CSS).toContain(".jm{white-space:nowrap}/* An address in a sentence (adresseTexte, adresse.ts)");
    expect(CSS.split("wbr.adr{display:none}")).toHaveLength(2);
    expect(etroit).toContain(".jm{white-space:normal}wbr.adr{display:inline}");
  });
});

describe("a bus departure", () => {
  const li = departureLi({ ligne: "GECK", direction: "Gare de Saint-Joseph", reseau: "CarSud", dans_min: 12, heure: "08:40", trajet: "/bus/trajet/x" } as Parameters<typeof departureLi>[0], "dans 12 min", "08:40");

  it("has its line, its direction with the network, then its time", () => {
    expect(li).toMatch(/^<li><b>GECK<\/b> <span><a href="\/bus\/trajet\/x">vers .*<\/a> <span class="note">\(CarSud\)<\/span><\/span> <span class="note">dans 12 min<\/span><\/li>$/);
  });

  it("keeps its line's code whole at 100 %: a column as wide as the code, 2.6 rem at least (« GECK » was « GEC / K »)", () => {
    expect(CSS).toContain(".rows.departs li{grid-template-columns:minmax(2.6rem,max-content) minmax(0,1fr)}");
  });

  it("uses the whole row on a narrow screen: the direction from the line's line, the time below, « (Kar'Ouest) » whole at 200 %", () => {
    expect(etroit).toContain(".rows.departs li{display:block}.rows.departs li>b{margin-right:.6rem}.rows.departs li>:last-child{display:block;margin-top:.3rem}");
  });
});

describe("a list of figures and a page's key fact on a narrow screen", () => {
  it("puts the figure under its name, which has the whole line (« Saint-Leu » was « Sain / t- / Leu » at 200 %)", () => {
    expect(etroit).toContain(".bars li{grid-template-columns:minmax(0,1fr)}");
  });

  it("writes a key fact at 1.25 rem, so that « Réunion, » fits the line at 200 % (it was « Réunio / n »)", () => {
    expect(etroit).toContain(".facts dd{font-size:1.25rem}");
  });
});

describe("the home page's title under a page zoom", () => {
  it("keeps its block in the block's width, never the width of « Réunion »", () => {
    expect(CSS).toContain(".hero-txt{display:grid;grid-template-columns:minmax(0,1fr);");
  });

  it("is at most a fifth of the width under 190 px (a 320 px screen at 200 %), so that « Réunion » fits its column", () => {
    expect(CSS).toContain("@media (max-width:190px){.hero h1{font-size:min(2.6rem,20vw)}}");
  });
});
