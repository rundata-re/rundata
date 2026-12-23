import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { Cache, MemoryStore } from "../src/cache.js";
import { BAR_LEFT_OUT, follow, hook, layout, SOCIAL, type Social } from "../src/web/pages.js";
import { placePage } from "../src/web/lieu-page.js";
import { CSS } from "../src/web/style.js";
import { homePage } from "../src/web/home.js";
import { pressePage } from "../src/web/presse.js";
import { pageOf } from "../src/web/places.js";
import { CAPTURES, manifest, site } from "../src/web/site.js";
import { LOGO_PETIT_SVG } from "../src/web/logo.js";
import { sentiersPage } from "../src/web/sentiers.js";
import { textOf } from "../src/providers/avis-eau.js";

const NOW = new Date("2026-10-24T04:00:00Z");
const O = "https://rundata.re";

describe("on a phone's home screen", () => {
  it("has a manifest that opens the home page counted apart, with the symbol's icons", async () => {
    const m = manifest();
    expect(m).toMatchObject({ name: "rundata.re · La Réunion 974 en direct", short_name: "rundata.re", start_url: "/?ref=pwa", display: "standalone", lang: "fr" });
    // Every icon a file beside the Worker, the symbol's, and one at 512 for the phones that cut their own shape.
    for (const i of m.icons) {
      expect(i.src).toMatch(/^\/(icons|logo)\/logo[\w-]*\.[0-9a-f]{10}\.(png|svg)$/);
      expect(existsSync(new URL(`../public${i.src}`, import.meta.url))).toBe(true);
    }
    expect(m.icons).toContainEqual(expect.objectContaining({ sizes: "512x512", type: "image/png", purpose: "maskable" }));
    expect(m.icons.filter((i) => i.purpose === "any").map((i) => i.sizes)).toEqual(["192x192", "512x512", "any"]);
    const r = await site(new Request(`${O}/manifest.webmanifest`), new Cache(new MemoryStore(), () => NOW.getTime()), () => {}, NOW);
    expect(r!.headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");
    expect(JSON.parse(await r!.text()).start_url).toBe("/?ref=pwa");
  });

  it("keeps the identity the apps installed before have, and shows phone captures in the install window", () => {
    const m = manifest();
    // Without an id, a browser took start_url, query included.
    expect(m.id).toBe(m.start_url);
    expect(m.id).toBe("/?ref=pwa");
    expect(m.screenshots.map((c) => c.label)).toEqual(["La Réunion en direct, avec la carte des températures mesurées", "La météo mesurée aux stations de l'île"]);
    expect(m.screenshots.length).toBe(CAPTURES.length);
    for (const c of m.screenshots) {
      expect(c).toMatchObject({ sizes: "1080x1920", type: "image/webp", form_factor: "narrow" });
      // A file beside the Worker, named after its content (a year in the browsers' cache, public/_headers), light.
      const bytes = readFileSync(new URL(`../public${c.src}`, import.meta.url));
      expect(c.src).toMatch(/^\/icons\/capture-[a-z]+\.[0-9a-f]{10}\.webp$/);
      expect(c.src).toContain(`.${createHash("sha256").update(bytes).digest("hex").slice(0, 10)}.webp`);
      expect(bytes.length).toBeLessThan(160_000);
      // A WebP (RIFF … WEBPVP8 ), 1080×1920 in its frame header.
      expect(bytes.subarray(0, 4).toString("latin1") + bytes.subarray(8, 16).toString("latin1")).toBe("RIFFWEBPVP8 ");
      expect([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]).toEqual([1080, 1920]);
    }
  });

  it("is linked from every page, with the icon iOS asks for and a PNG for the favicon services", () => {
    const html = placePage(O, pageOf("cilaos")!, null, NOW);
    expect(html).toContain(`<link rel="manifest" href="/manifest.webmanifest">`);
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\/icons\/logo-180\.[0-9a-f]{10}\.png">/);
    expect(html).toMatch(/<link rel="icon" href="\/icons\/logo-192\.[0-9a-f]{10}\.png" type="image\/png" sizes="192x192">/);
  });

  it("serves the small symbol as /favicon.svg and a real PNG as /favicon.ico", async () => {
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    const svg = await site(new Request(`${O}/favicon.svg`), cache, () => {}, NOW);
    expect(svg!.headers.get("content-type")).toBe("image/svg+xml");
    expect(await svg!.text()).toBe(LOGO_PETIT_SVG);
    const ico = await site(new Request(`${O}/favicon.ico`), cache, () => {}, NOW);
    expect(ico!.headers.get("content-type")).toBe("image/png");
    const png = new Uint8Array(await ico!.arrayBuffer());
    expect([...png.slice(1, 4)].map((c) => String.fromCharCode(c)).join("")).toBe("PNG");
    // 48 px wide and high (the IHDR chunk).
    expect(new DataView(png.buffer).getUint32(16)).toBe(48);
    expect(new DataView(png.buffer).getUint32(20)).toBe(48);
  });

  it("sends /apple-touch-icon.png, asked at the root by tools that do not read the page, to the tile at 180", async () => {
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    for (const path of ["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"]) {
      const r = await site(new Request(`${O}${path}`), cache, () => {}, NOW);
      expect(r!.status, path).toBe(302);
      expect(r!.headers.get("location")).toMatch(/^\/icons\/logo-180\.[0-9a-f]{10}\.png$/);
      expect(r!.headers.get("cache-control")).toBe("public, max-age=86400");
    }
  });

  it("puts the symbol in the header and the footer, never the flag", () => {
    const html = placePage(O, pageOf("cilaos")!, null, NOW);
    const top = html.slice(html.indexOf(`<header class="top">`), html.indexOf("</header>"));
    const foot = html.slice(html.indexOf(`<footer class="foot`));
    for (const part of [top, foot]) {
      expect(part).toContain(`<a class="brand" href="/"><svg class="logo" viewBox="0 0 48 48" role="img" aria-label="rundata.re"><title>rundata.re</title><rect width="48" height="48" rx="11" fill="#2563d8"/>`);
      expect(part).not.toContain("Lo Mahavéli");
      expect(part).not.toContain('viewBox="0 0 60 40"');
    }
    expect(foot).toContain("<p>La Réunion 974 en direct, pour vous et votre assistant IA.</p>");
  });
});

describe("each page's hook", () => {
  it("says what the page is good for, right under its title", () => {
    expect(hook("/sentiers")).toBe("Avant de partir : les sentiers fermés d'après la carte de l'ONF, et pourquoi.");
    expect(hook("/coupures-eau")).toBe("Coupure d'eau ou eau à ne pas boire : les avis en cours des distributeurs.");
    expect(hook("/evenements/concerts")).toBe(hook("/evenements"));
    expect(hook("/meteo/cilaos")).toBe(hook("/meteo"));
    // A trail's page is about its trace, not the day's list.
    expect(hook("/sentiers/le-bloc-piton-des-neiges")).toBe("La trace à télécharger et l'état du sentier d'après la carte de l'ONF, avant de partir.");
    expect(hook("/randonnees/gr-r2")).toBe(hook("/sentiers/le-bloc-piton-des-neiges"));
    expect(hook("/presse")).toBeUndefined();
    expect(sentiersPage(O, null, NOW)).toMatch(/<\/h1>\s*<p class="hook">Avant de partir : les sentiers fermés d&#39;après la carte de l&#39;ONF, et pourquoi\.<\/p>/);
  });
});

describe("sharing and following", () => {
  it("puts a WhatsApp link with the page's title and ?ref=wa, and rundata.re's accounts, above the feedback form", () => {
    const html = placePage(O, pageOf("cilaos")!, null, NOW);
    const text = "Météo Cilaos en direct et prévisions : https://rundata.re/meteo/cilaos?ref=wa";
    expect(html).toContain(`<a class="sh wa" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Partager sur WhatsApp`);
    expect(html).toContain(`<p>Suivez rundata.re\u00a0: une info utile chaque matin sur <a href="https://www.facebook.com/rundata.re" rel="noopener">Facebook</a>, les sorties du week-end le vendredi sur sa <a href="https://www.whatsapp.com/channel/0029VbEDFav5Ui2agqGyG63Q?ref=site" rel="noopener">chaîne WhatsApp</a>. Aussi sur <a href="https://www.instagram.com/rundata.re/?ref=site" rel="noopener">Instagram</a>, <a href="https://www.threads.com/@rundata.re?ref=site" rel="noopener">Threads</a>, <a href="https://www.tiktok.com/@rundatare?ref=site" rel="noopener">TikTok</a>, <a href="https://www.youtube.com/@rundatare?ref=site" rel="noopener">YouTube</a> et <a href="https://x.com/rundata_re?ref=site" rel="noopener" aria-label="rundata.re sur X">X</a>.</p>`);
    expect(html.indexOf('class="share wrap"')).toBeLessThan(html.indexOf('id="avis"'));
  });

  it("leaves out of that sentence an account without an address, and promises a rhythm on Facebook and WhatsApp only", () => {
    const sentence = () => textOf(placePage(O, pageOf("cilaos")!, null, NOW).match(/class="share wrap"[^]*?<p>(.*?)<\/p>/)![1]);
    const urls = SOCIAL.map((s) => s.url);
    const only = (...noms: string[]) => SOCIAL.forEach((s, k) => (s.url = noms.includes(s.nom) ? urls[k] : ""));
    try {
      only("Facebook");
      expect(sentence()).toBe("Suivez rundata.re\u00a0: une info utile chaque matin sur Facebook.");
      only("Facebook", "Instagram");
      expect(sentence()).toBe("Suivez rundata.re\u00a0: une info utile chaque matin sur Facebook. Aussi sur Instagram.");
      only("Facebook", "WhatsApp");
      expect(sentence()).toBe("Suivez rundata.re\u00a0: une info utile chaque matin sur Facebook, les sorties du week-end le vendredi sur sa chaîne WhatsApp.");
      only("Facebook", "WhatsApp", "Instagram", "Threads", "TikTok", "YouTube", "X", "GitHub");
      expect(sentence()).toBe("Suivez rundata.re\u00a0: une info utile chaque matin sur Facebook, les sorties du week-end le vendredi sur sa chaîne WhatsApp. Aussi sur Instagram, Threads, TikTok, YouTube et X.");
      // No rhythm is promised for the networks after « Aussi sur »; a list of where rundata.re is, joined by « et ».
      only("Threads");
      expect(sentence()).toBe("Suivez rundata.re sur Threads.");
      only("Threads", "X");
      expect(sentence()).toBe("Suivez rundata.re sur Threads et X.");
      only("Instagram", "WhatsApp");
      expect(sentence()).toBe("Suivez rundata.re\u00a0: les sorties du week-end le vendredi sur sa chaîne WhatsApp. Aussi sur Instagram.");
      only("WhatsApp");
      expect(sentence()).toBe("Suivez rundata.re\u00a0: les sorties du week-end le vendredi sur sa chaîne WhatsApp.");
      only("GitHub");
      expect(placePage(O, pageOf("cilaos")!, null, NOW).match(/<aside class="share wrap"[^]*?<\/aside>/)![0]).not.toContain("Suivez");
      only();
      expect(placePage(O, pageOf("cilaos")!, null, NOW).match(/<aside class="share wrap"[^]*?<\/aside>/)![0]).not.toContain("Suivez");
    } finally {
      SOCIAL.forEach((s, k) => (s.url = urls[k]));
    }
  });
});

describe("rundata.re's accounts", () => {
  const facebook = SOCIAL.find((s) => s.nom === "Facebook")!;

  it("keep « Suivre rundata.re : » in one piece, one span that the footer's flex gap cannot split", () => {
    const line = follow();
    const inner = line.slice('<p class="social">'.length, -"</p>".length);
    expect(inner.startsWith('<span class="suivre">Suivre rundata.re :</span> <span>')).toBe(true);
    expect(inner.endsWith("</span>")).toBe(true);
    expect(inner.split("Suivre").length).toBe(2);
    expect(CSS).toContain(".social>.suivre{display:block}");
  });

  it("are once at the foot of a page: in the sentence above the form, else in the footer with their logo, their name and ?ref=site, but for Facebook and GitHub", () => {
    // A page with the sentence « Suivez rundata.re » (share()): the footer does not name them again.
    const place = placePage(O, pageOf("cilaos")!, null, NOW);
    const shared = place.slice(place.indexOf('<aside class="share'), place.indexOf("</aside>", place.indexOf('<aside class="share')));
    expect(shared).toContain('<a href="https://www.instagram.com/rundata.re/?ref=site" rel="noopener">Instagram</a>');
    expect(place.slice(place.indexOf('<footer class="foot'))).not.toContain('<p class="social">');
    // A page without that sentence: the row of the footer.
    const html = layout(O, { title: "Alertes", description: "Les alertes", path: "/alertes", jsonld: [], sansPartage: true }, "", "<p>Corps.</p>");
    const foot = html.slice(html.indexOf('<footer class="foot'));
    expect(foot).toContain(`<p class="social"><span class="suivre">Suivre rundata.re :</span> <span><span class="pair"><a href="https://www.facebook.com/rundata.re" rel="noopener" aria-label="rundata.re sur Facebook"><svg`);
    expect(foot).toContain(`<a href="https://www.instagram.com/rundata.re/?ref=site" rel="noopener" aria-label="rundata.re sur Instagram"><svg`);
    expect(foot).toContain(`<a href="https://www.threads.com/@rundata.re?ref=site" rel="noopener" aria-label="rundata.re sur Threads"><svg`);
    expect(foot).toContain(`<a href="https://www.tiktok.com/@rundatare?ref=site" rel="noopener" aria-label="rundata.re sur TikTok"><svg`);
    expect(foot).toContain(`<a href="https://www.youtube.com/@rundatare?ref=site" rel="noopener" aria-label="rundata.re sur YouTube"><svg`);
    expect(foot).toContain(`<a href="https://x.com/rundata_re?ref=site" rel="noopener" aria-label="rundata.re sur X"><svg`);
    expect(foot).toContain(`<a href="https://www.whatsapp.com/channel/0029VbEDFav5Ui2agqGyG63Q?ref=site" rel="noopener" aria-label="rundata.re sur WhatsApp"><svg`);
    // Facebook with no ?ref=site: `ref` is Facebook's own parameter, and some older Android phones did not open the Page
    // with it (25/11/2026). The code last, with no ?ref=site: GitHub brings no visit back to count.
    expect(html).not.toContain("facebook.com/rundata.re?ref");
    expect(foot).toContain(`<a href="https://github.com/rundata-re/rundata" rel="noopener" aria-label="rundata.re sur GitHub"><svg`);
    // Two by two, so that a narrow line never leaves one alone.
    expect(foot).toMatch(/<\/svg>Facebook<\/a><a [^>]+><svg[^]*?<\/svg>Instagram<\/a><\/span><span class="pair"><a [^>]+><svg[^]*?<\/svg>Threads<\/a><a [^>]+><svg[^]*?<\/svg>TikTok<\/a><\/span><span class="pair"><a [^>]+><svg[^]*?<\/svg>YouTube<\/a><a [^>]+><svg[^]*?<\/svg>X<\/a><\/span><span class="pair"><a [^>]+><svg[^]*?<\/svg>WhatsApp<\/a><a [^>]+><svg[^]*?<\/svg>GitHub<\/a><\/span><\/span><\/p>/);
  });

  it("draw each logo from one <symbol> per page, in the bar and the menu (the bar's six networks)", () => {
    const html = placePage(O, pageOf("cilaos")!, null, NOW);
    for (const s of SOCIAL) {
      const id = `c-${s.nom.toLowerCase()}`;
      expect(html.match(new RegExp(`<symbol id="${id}" viewBox="0 0 24 24"`, "g")), s.nom).toHaveLength(1);
      expect(html.match(new RegExp(`aria-label="rundata.re sur ${s.nom}"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`, "g")), s.nom).toHaveLength(BAR_LEFT_OUT.includes(s.nom) ? 1 : 2);
    }
    // Before the bar, out of the page's flow; each logo keeps its own fill or stroke, in the colour of its link.
    expect(html.indexOf('<svg hidden aria-hidden="true"><symbol id="c-facebook"')).toBeLessThan(html.indexOf('<header class="top">'));
    expect(html).toContain('<symbol id="c-tiktok" viewBox="0 0 24 24" fill="currentColor"><path d="M12.525');
    expect(html).toContain('<symbol id="c-instagram" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect');
  });

  it("show nothing for an account without an address", () => {
    const later: Social = { nom: "Instagram", url: "", svg: "<svg></svg>" };
    expect(follow([later])).toBe("");
    expect(follow([facebook, later])).not.toContain("Instagram");
    expect(follow([facebook, { ...later, url: "https://www.instagram.com/essai" }])).toContain(`<a href="https://www.instagram.com/essai?ref=site" rel="noopener" aria-label="rundata.re sur Instagram"><svg></svg>Instagram</a>`);
  });

  it("are the home page's sameAs, and listed on /presse", () => {
    const page = homePage(O, null, NOW);
    const ld = JSON.parse(page.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]);
    const org = ld.find((x: { "@type": string }) => x["@type"] === "Organization");
    expect(org.sameAs.slice(0, 7)).toEqual(["https://www.facebook.com/rundata.re", "https://www.instagram.com/rundata.re/", "https://www.threads.com/@rundata.re", "https://www.tiktok.com/@rundatare", "https://www.youtube.com/@rundatare", "https://x.com/rundata_re", "https://www.whatsapp.com/channel/0029VbEDFav5Ui2agqGyG63Q"]);
    // The accounts, GitHub among them, then the data.gouv.fr reuse, Glama and LobeHub, each once.
    expect(org.sameAs).toHaveLength(SOCIAL.filter((s) => s.url).length + 3);
    expect(org.sameAs.slice(-2)).toEqual(["https://glama.ai/mcp/servers/rundata-re/rundata", "https://lobehub.com/mcp/rundata-re-rundata"]);
    expect(new Set(org.sameAs).size).toBe(org.sameAs.length);
    expect(org.sameAs).toContain("https://github.com/rundata-re/rundata");
    // The reuse's slug since 25/10 (the old one 301s).
    expect(org.sameAs).toContain("https://www.data.gouv.fr/reuses/rundata-re-la-reunion-974-en-direct-pour-vous-et-votre-assistant-ia");
    expect(org.logo).toMatch(/^https:\/\/[^/]+\/icons\/logo-512\.[0-9a-f]{10}\.png$/);
    const presse = pressePage(O, []);
    expect(presse.slice(0, presse.indexOf('<div class="wrap corps">')).match(/<p class="social">/g)).toHaveLength(1);
  });
});
