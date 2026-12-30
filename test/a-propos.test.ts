import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { Cache } from "../src/cache.js";
import type { Hit } from "../src/metrics.js";
import { aProposPage, llmsTxt, QUI } from "../src/web/a-propos.js";
import { homePage } from "../src/web/home.js";
import { DESCRIPTION_MAX } from "../src/web/pages.js";

const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const get = (path: string, accept?: string, method = "GET") =>
  new Request(`https://rundata.re${path}`, { method, headers: accept === undefined ? {} : { accept } });

describe("who makes rundata.re, the connector's page, the legal notice, the 404 and /llms.txt", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline"); // nothing of these pages is read from a source
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("tells on the connector's ChatGPT tab to name rundata.re in the question, the @ menu as the other way", async () => {
    const page = await (await handle(get("/mcp", BROWSER), new Cache())).text();
    expect(page).toContain("Ensuite, dans une conversation (appli comprise), nommez <span class=\"ident\">rundata.re</span> dans la question, par exemple <b>«\u00a0Avec <span class=\"ident\">rundata.re</span>\u00a0: il fait combien à Cilaos en ce moment\u00a0?\u00a0»</b>, ou tapez <b>@</b> et choisissez <span class=\"ident\">rundata.re</span>. Sinon, ChatGPT peut répondre avec sa propre météo, sans station ni heure de mesure. Testé avec l'offre ChatGPT Go.");
  });

  it("puts each assistant's steps in a block of its own on /mcp, never a bare paragraph the tab's grid would split", async () => {
    // 26/12/2026: a <p class="tab"> shown as a grid put each <b> on its own line (« ouvrez » / « Settings → Connected Apps » / …).
    const mcp = await (await handle(get("/mcp", BROWSER), new Cache())).text();
    expect(mcp).not.toContain('<p class="tab');
    for (const t of ["chatgpt", "claude", "gemini", "meta", "lechat", "local"]) expect(mcp).toContain(`<div class="tab t-${t}"><p>`);
  });

  it("gives Gemini's custom apps with Google's own conditions and path, no paid plan said, on /mcp", async () => {
    const mcp = await (await handle(get("/mcp", BROWSER), new Cache())).text();
    const tab = mcp.slice(mcp.indexOf('<div class="tab t-gemini">'), mcp.indexOf('<div class="tab t-meta">'));
    expect(tab).toContain("<b>Aux États-Unis seulement, pour l'instant.</b> Google ouvre les applications personnalisées de Gemini aux personnes de 18 ans et plus");
    expect(tab).toContain("compte Google personnel (pas un compte professionnel ou scolaire), avec l'historique de Gemini activé et Gemini en anglais.");
    expect(tab).toContain("<b>Settings\u00a0→ Connected Apps</b>, cliquez sur <b>Add a custom app</b>, collez l'adresse, puis <b>Next</b>.");
    expect(tab).toContain("tapez <b>@</b> et choisissez");
    // Not tried: the option was not offered outside the United States (26/12/2026); said, nothing claimed.
    expect(tab).toContain("Nous n'avons pas pu l'essayer nous-mêmes.</p></div>");
    // Google's help names no plan: none is said (26/12/2026, it was « certains abonnés Google AI Pro ou Ultra »).
    expect(tab).not.toMatch(/AI Pro|Ultra|abonn|payant|gratuit/);
  });

  it("sends Claude's users to its directory's card first, the custom connector as the other way, on /mcp", async () => {
    const FICHE = "https://claude.ai/directory/rundata-re";
    const AUTRE = "<p><b>Autre façon\u00a0:</b> <b>Personnaliser\u00a0→ Connecteurs\u00a0→ +\u00a0→ Ajouter un connecteur personnalisé</b>, avec l'adresse ci-dessus (sur l'offre gratuite, un seul connecteur personnalisé).</p>";
    // The steps are on /mcp only: the home page leads there (its short card).
    const home = await (await handle(get("/", BROWSER), new Cache())).text();
    expect(home).not.toContain('class="tab t-claude"');
    expect(home).toContain('<a href="/mcp">Brancher mon IA\u00a0→</a>');
    const mcp = await (await handle(get("/mcp", BROWSER), new Cache())).text();
    expect(mcp).toContain(`<div class="card"><h3>Claude</h3><p><b>Offre\u00a0:</b> toutes, y compris la gratuite.</p><p><b>Où\u00a0:</b> <span class="ident">rundata.re</span> est disponible dans l'annuaire des connecteurs de Claude\u00a0: <a href="${FICHE}">ouvrez sa fiche</a>, puis <b>Connecter</b>.</p>${AUTRE}</div>`);
    // The steps: the card first, then the address.
    const step = mcp.slice(mcp.indexOf('<div class="tab t-claude">'), mcp.indexOf('<div class="tab t-gemini">'));
    expect(step).toContain(`<div class="tab t-claude"><p><b>Toutes les offres, y compris la gratuite.</b> <span class="ident">rundata.re</span> est disponible dans l'annuaire des connecteurs de Claude\u00a0: ouvrez <a href="${FICHE}">sa fiche</a>, puis <b>Connecter</b>. Il marche ensuite aussi dans l'appli iPhone et Android.</p>`);
    expect(step.indexOf(FICHE)).toBeGreaterThan(0);
    expect(step.indexOf(AUTRE)).toBeGreaterThan(step.indexOf(FICHE));
    const about = await (await handle(get("/a-propos", BROWSER), new Cache())).text();
    expect(about).toContain("pour les habitants et pour leurs assistants IA. Il est aussi disponible dans l'annuaire des connecteurs de Claude.</p>");
    // Available in the directory, nothing more.
    const card = mcp.slice(mcp.indexOf("<h3>Claude</h3>"), mcp.indexOf("<h3>ChatGPT</h3>"));
    for (const said of [card, step]) expect(said).not.toMatch(/officiel|certifié|vérifié|recommandé|partenaire/i);
  });

  it("shows a browser at /mcp how to add the connector, and keeps the endpoint for the MCP clients", async () => {
    const hits: Hit[] = [];
    const r = await handle(get("/mcp", BROWSER), new Cache(), () => {}, (h) => hits.push(h));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/html");
    // The page depends on the Accept header (the MCP clients get the endpoint) and on Save-Data (its picture).
    expect(r.headers.get("vary")).toBe("accept, Save-Data");
    const page = await r.text();
    expect(page).toContain("<h1>Brancher <span class=\"ident\">rundata.<wbr class=\"adr\">re</span> à votre IA</h1>");
    // Cut after a « / » or a « . » when it does not fit, never inside « rundata » or « mcp ».
    expect(page).toContain('<code id="mcp-url"><span class="adrweb">https://<wbr>rundata.<wbr>re/<wbr>mcp</span></code>');
    // The first screen at 390 px: the breadcrumb under the connector's one name, the heading, one sentence, then the
    // address and « Copier », before the step by step. The title is the one search engines know.
    expect(page).toContain("<title>Ajouter rundata.re à votre IA · connecteur MCP gratuit</title>");
    const band = page.slice(page.indexOf('class="crumbs'), page.indexOf("<section"));
    expect(band).toContain("Brancher mon IA");
    // R1: a pill names a source or a nature only; « Gratuit, sans compte » is neither.
    expect(band).not.toContain('class="pill"');
    const lead = band.match(/<p class="lead">([^<]*)<\/p>/)![1];
    expect(lead).toBe("Ajoutez cette adresse à ChatGPT, Claude ou Le Chat\u00a0: votre IA lira les données de La Réunion en direct.");
    expect(lead.split(/[\s\u00a0]+/).filter((w) => /\p{L}/u.test(w)).length).toBeLessThanOrEqual(20);
    expect(band.indexOf('<code id="mcp-adresse"><span class="adrweb">https://<wbr>rundata.<wbr>re/<wbr>mcp</span></code><button type="button" data-copy="mcp-adresse"')).toBeGreaterThan(band.indexOf("<h1>"));
    expect(page.match(/"name":"Brancher mon IA"/)).not.toBeNull();
    for (const a of ["<h3>Claude</h3>", "<h3>ChatGPT</h3>", "<h3>Le Chat</h3>", 'datetime="2026-11-02"', 'href="/confidentialite"', 'href="/conditions"']) expect(page).toContain(a);
    expect(page.match(/<meta name="description" content="([^"]*)"/)![1].length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    // ChatGPT answers with its own weather unless rundata.re is named: the card says to name it, no-break spaces as sent.
    expect(page).toContain("<b>Plugins\u00a0→ Ajouter\u00a0→ Ajouter un serveur MCP personnalisé</b>.</p>");
    expect(page).toContain("<p><b>Ensuite\u00a0:</b> nommez <span class=\"ident\">rundata.re</span> dans la question («\u00a0Avec <span class=\"ident\">rundata.re</span>\u00a0: …\u00a0») ou tapez <b>@</b> et choisissez-le.</p></div>");
    expect(hits).toMatchObject([{ kind: "page", name: "/mcp", status: 200 }]);
    // HEAD from a link preview: the page too.
    expect((await handle(get("/mcp", BROWSER, "HEAD"), new Cache())).status).toBe(200);
    // A link opened by a tool or a preview without Accept, or one that asks for something else: the page too.
    for (const accept of ["", "*/*", "application/json"]) {
      const page = await handle(get("/mcp", accept), new Cache());
      expect(page.status, accept).toBe(200);
      expect(page.headers.get("content-type"), accept).toContain("text/html");
    }
    expect((await handle(new Request("https://rundata.re/mcp/"), new Cache())).status).toBe(200);
    // The clients: the stream they ask for with GET is still refused, as before, whatever else they accept.
    for (const accept of ["text/event-stream", "application/json, text/event-stream", "text/html, text/event-stream"]) {
      const refused = await handle(get("/mcp", accept), new Cache());
      expect(refused.status, accept).toBe(405);
      expect(refused.headers.get("allow")).toBe("POST, OPTIONS");
      expect(await refused.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
    }
    expect((await handle(get("/mcp", BROWSER, "DELETE"), new Cache())).status).toBe(405);
    // POST with a browser's Accept is still a message to the endpoint.
    const post = await handle(new Request("https://rundata.re/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) }), new Cache());
    expect(post.status).toBe(200);
    expect((await post.json()).result.tools.length).toBeGreaterThan(20);
  });

  it("says who makes the site, with its commitments, never a person's name, linked from the footer", async () => {
    const r = await handle(get("/a-propos", BROWSER), new Cache());
    expect(r.status).toBe(200);
    const page = await r.text();
    expect(page).toContain("<h1>Qui fait <span class=\"ident\">rundata.<wbr class=\"adr\">re</span>\u00a0?</h1>");
    for (const id of ["pourquoi", "financement", "engagements", "contact"]) expect(page).toContain(`id="${id}"`);
    for (const s of ["projet personnel et bénévole", "habitant de l'île, développeur", "Cloudflare", "Il est gratuit, n'affiche aucune publicité et ne vend aucune donnée.", "Pour les associations à but non lucratif, il est gratuit à vie.", "contact@rundata.re", 'href="/conditions#mentions-legales"', 'href="/presse"', '"@type":"AboutPage"']) expect(page).toContain(s);
    for (const s of ["aucun revenu", "offres gratuites", "restera gratuit"]) expect(page).not.toContain(s);
    // The address in bold goes to the next line after its « @ » or a « . », never one letter before its end.
    expect(page).toContain('<b><a href="mailto:contact@rundata.re" aria-label="contact@rundata.re"><span class="adrweb">contact@<wbr>rundata.<wbr>re</span></a></b>');
    const main = aProposPage("https://rundata.re").split("<footer")[0];
    // No personal account: GitHub only as the project's own repository, in the bar and in the contributions sentence.
    expect(main).not.toMatch(/bLd75/i);
    expect(main.match(/github\.com\/[^"]*/gi)?.every((u) => u.startsWith("github.com/rundata-re/rundata"))).toBe(true);
    // About 300 words: the title, its sentence and the four sections, the contributions sentence among them (27/10). A <wbr>
    // is not a space: « contact@<wbr>rundata<wbr>.re », in its span, is one word. About 90 more with « Notre lecteur »
    // (#lecteur, 20/11), the page the readers' User-Agent names.
    const text = (from: string, to: string) => main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from)));
    const words = (text("<h1>", "</div></div>") + text("<section style=", "</section>")).replaceAll("<wbr>", "").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
    expect(words).toBeGreaterThan(200);
    expect(words).toBeLessThan(460);
    expect(page).toContain('<a href="/a-propos">qui fait <span class="ident">rundata.re</span>\u00a0?</a>');
  });

  it("sends /mentions-legales to the notice in /conditions, written as the LCEN allows an anonymous editor", async () => {
    for (const path of ["/mentions-legales", "/mentions-legales/"]) {
      const r = await handle(get(path, BROWSER), new Cache());
      expect(r.status).toBe(301);
      expect(r.headers.get("location")).toBe("/conditions#mentions-legales");
    }
    const page = await (await handle(get("/conditions", BROWSER), new Cache())).text();
    expect(page).toContain('<h2 id="mentions-legales">Mentions légales</h2>');
    expect(page).toContain("l'article 1-1, II de la loi n°\u00a02004-575 du 21 juin 2004");
    expect(page).toContain("Ses éléments d'identification ont été communiqués à l'hébergeur.");
    expect(page).toContain("enregistré auprès de l'AFNIC (.re)");
  });

  it("cuts « Ce que le site compte » and « Joindre rundata.re » in short paragraphs, and puts the breadcrumb on the legal pages", async () => {
    const page = async (path: string) => (await handle(get(path, BROWSER), new Cache())).text();
    const section = (html: string, from: string, to: string) => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));
    // The site's name counted as written, without its span.
    const paragraphs = (html: string) =>
      html.split("<p").slice(1).map((p) => p.split("</p>")[0].replaceAll('<span class="ident">rundata.re</span>', "rundata.re"));
    // One paragraph of about 2 000 characters before (31/10/2026); its first sentence alone is about 1 000.
    const compte = paragraphs(section(await page("/confidentialite"), "<h2>Ce que le site compte</h2>", '<p id="mesure-cloudflare"'));
    expect(compte.length).toBe(7); // the app's paragraph since 22/11/2026
    expect(Math.max(...compte.map((p) => p.length))).toBeLessThan(1_000);
    const joindre = paragraphs(section(await page("/a-propos"), '<h2 id="contact">', "</section>"));
    expect(joindre.length).toBe(4);
    // The span around an address (adresseCoupable) is markup, not text: left out of the count.
    expect(Math.max(...joindre.map((p) => p.replaceAll('<span class="adrweb">', "").replaceAll("</span>", "").length))).toBeLessThan(500);
    for (const [path, name] of [["/confidentialite", "Confidentialité"], ["/conditions", "Conditions d&#39;utilisation et mentions légales"]]) {
      const html = await page(path);
      expect(html).toContain(`<nav class="crumbs" aria-label="Fil d'Ariane"><ol><li><a href="/"><span class="ident">rundata.re</span></a></li><li aria-current="page">${name}</li></ol></nav>`);
      expect(html).toContain(`"@type":"BreadcrumbList"`);
      expect(html).toContain(`"item":"https://rundata.re${path}"`);
    }
  });

  it("gives each page one address: the final slash goes, an alias goes to its page in one step, never to another site", async () => {
    const to = async (path: string) => {
      const r = await handle(get(path, BROWSER), new Cache());
      return [r.status, r.headers.get("location")];
    };
    expect(await to("/a-propos/")).toEqual([301, "/a-propos"]);
    expect(await to("/evenements/?quand=demain")).toEqual([301, "/evenements?quand=demain"]);
    expect(await to("/sources")).toEqual([301, "/chiffres"]);
    expect(await to("/randos/")).toEqual([301, "/randonnees"]);
    expect(await to("/agenda/")).toEqual([301, "/evenements"]);
    expect(await to("/sorties")).toEqual([301, "/evenements"]);
    expect(await to("/sortir/")).toEqual([301, "/evenements"]);
    // Like /agenda, an alias leads to its page without the search.
    expect(await to("/sorties?quand=demain")).toEqual([301, "/evenements"]);
    expect(await to("//exemple.com/")).toEqual([301, "/exemple.com"]);
    expect((await handle(get("/a-propos", BROWSER), new Cache())).status).toBe(200);
  });

  it("sends /about to /a-propos", async () => {
    for (const path of ["/about", "/about/"]) {
      const r = await handle(get(path, BROWSER), new Cache());
      expect(r.status).toBe(301);
      expect(r.headers.get("location")).toBe("/a-propos");
    }
  });

  it("answers an unknown address with the site's page, still a 404, unless the client asks for something else", async () => {
    for (const accept of [BROWSER, "*/*", undefined]) {
      const r = await handle(get("/qui-sommes-nous", accept), new Cache());
      expect(r.status).toBe(404);
      expect(r.headers.get("content-type")).toContain("text/html");
      const page = await r.text();
      for (const a of ['href="/"', 'href="/evenements"', 'href="/randonnees"', 'href="/communes"', 'href="/a-propos"']) expect(page).toContain(a);
    }
    const json = await handle(get("/qui-sommes-nous", "application/json"), new Cache());
    expect(json.status).toBe(404);
    expect(await json.text()).toBe("Not found");
  });

  it("has a short /llms.txt, the sitemap's new pages and the home page's Organization", async () => {
    const r = await handle(get("/llms.txt"), new Cache());
    expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const txt = await r.text();
    expect(txt).toBe(llmsTxt("https://rundata.re"));
    expect(txt.trim().split("\n").filter(Boolean).length).toBeLessThanOrEqual(15);
    for (const s of ["# rundata.re", "https://rundata.re/mcp", "https://rundata.re/a-propos", "projet personnel et bénévole"]) expect(txt).toContain(s);
    const map = await (await handle(get("/sitemap.xml"), new Cache())).text();
    for (const u of ["/a-propos", "/mcp"]) expect(map).toContain(`<loc>https://rundata.re${u}</loc>`);
    expect(map).not.toContain("mentions-legales");
    const ld = JSON.parse(homePage("https://rundata.re", null).match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]);
    const org = ld.find((x: { "@type": string }) => x["@type"] === "Organization");
    expect(org).toMatchObject({
      description: QUI,
      foundingDate: "2026-10",
      areaServed: { "@type": "AdministrativeArea", name: "La Réunion" },
      publishingPrinciples: "https://rundata.re/a-propos#engagements",
      contactPoint: { "@type": "ContactPoint", email: "contact@rundata.re", contactType: "presse" },
    });
    expect(ld.find((x: { "@type": string }) => x["@type"] === "SoftwareApplication").url).toBe("https://rundata.re/mcp");
  });
});
