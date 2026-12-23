import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { failed, handle } from "../src/app.js";
import { Cache } from "../src/cache.js";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CSP_RAPPORT, enTetes, PERMISSIONS, politique, rapport, scriptsEnLigne, SECURITY_EXPIRES } from "../src/web/securite.js";
import { script } from "../src/web/scripts-declares.js";
import { cles } from "./contexte.js";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("base64");

describe("the pages' security headers", () => {
  it("hash exactly the inline scripts that run: not one with src, nor a JSON-LD block", async () => {
    script(`const a="é";`), script("b()"), script("c()", "module");
    const html = `<head><script type="application/ld+json">{"a":"<b>"}</script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script></head>
<body><script>const a="é";</script><SCRIPT type="text/javascript">b()</SCRIPT><script type="module">c()</script></body>`;
    expect(scriptsEnLigne(html)).toEqual([`const a="é";`, "b()", "c()"]);
    const h = await enTetes(html);
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["content-security-policy-report-only"]).toBeUndefined();
    expect(h["permissions-policy"]).toBe("camera=(), microphone=(), payment=(), usb=(), geolocation=(self)");
    for (const s of [`const a="é";`, "b()", "c()"]) expect(h["content-security-policy"]).toContain(`'sha256-${sha(s)}'`);
    expect(politique([])).toMatch(/frame-src https:\/\/challenges\.cloudflare\.com https:\/\/embed\.waze\.com https:\/\/pv\.viewsurf\.com; .*form-action 'self'; frame-ancestors 'none'; report-uri \/csp-rapport$/);
    // Cloudflare's Web Analytics beacon, part of the site's figures: allowed; it sends them to /cdn-cgi/rum, on this site.
    expect(politique([])).toMatch(/^default-src 'self'; script-src 'self' https:\/\/challenges\.cloudflare\.com https:\/\/static\.cloudflareinsights\.com; .*connect-src 'self';/);
  });

  it("allow only the inline scripts the code declared, never one slipped into a text read elsewhere", async () => {
    const html = `<body><h3>Concert <script>alert(1)</script></h3>${script("go()")}<script>go()</script></body>`;
    expect(scriptsEnLigne(html)).toEqual(["alert(1)", "go()", "go()"]);
    const policy = (await enTetes(html))["content-security-policy"];
    expect(policy).toContain(`'sha256-${sha("go()")}'`);
    expect(policy).not.toContain(`'sha256-${sha("alert(1)")}'`);
    expect(() => script("a()</SCRIPT><script>b()")).toThrow();
  });

  it("are written by `script` alone: no other source writes the tag of an inline script that runs", () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
    const found = files("src").filter((f) => !f.endsWith("scripts-declares.ts")).flatMap((f) =>
      readFileSync(f, "utf8").split("\n").flatMap((line, i) => {
        if (/^\s*(?:\*|\/\*|\/\/)/.test(line)) return [];
        return /<script(?:\s+type=\\?["']?(?:module|text\/javascript)\\?["']?)?\s*>/i.test(line) ? [`${f}:${i + 1}`] : [];
      }),
    );
    expect(found).toEqual([]);
  });

  it("allow every inline script of every page of the sitemap", { timeout: 120_000 }, async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("hors ligne"));
    for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
    const cache = new Cache();
    const sitemap = await (await handle(new Request("https://rundata.re/sitemap.xml"), cache)).text();
    const pages = [...sitemap.matchAll(/<loc>https:\/\/rundata\.re([^<]*)<\/loc>/g)].map((m) => m[1]);
    // A floor, not the count: the sitemap lists 230 pages since its cleaning of 24/11/2026, and moves with them.
    expect(pages.length).toBeGreaterThan(150);
    const refused: string[] = [];
    let seen = 0;
    for (const path of pages) {
      const r = await handle(new Request(`https://rundata.re${path}`, { headers: { accept: "text/html" } }), cache);
      if (!(r.headers.get("content-type") ?? "").includes("html")) continue;
      const policy = r.headers.get("content-security-policy") ?? "";
      for (const s of scriptsEnLigne(await r.text())) {
        seen++;
        if (!policy.includes(`'sha256-${sha(s)}'`)) refused.push(`${path} : ${s.slice(0, 60)}`);
      }
    }
    vi.restoreAllMocks();
    expect(seen).toBeGreaterThan(150);
    expect(refused).toEqual([]);
  });

  it("are on a page of the site, every inline script of it allowed by its hash, and on the error page", async () => {
    const r = await handle(new Request("https://rundata.re/nulle-part", { headers: { accept: "text/html" } }), new Cache());
    expect(r.status).toBe(404);
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("permissions-policy")).toBe(PERMISSIONS);
    expect(r.headers.get("content-security-policy-report-only")).toBeNull();
    const policy = r.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("frame-ancestors 'none'");
    const scripts = scriptsEnLigne(await r.text());
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) expect(policy).toContain(`'sha256-${sha(s)}'`);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = failed("/x", new Error("x")).headers;
    expect(failure.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(failure.get("permissions-policy")).toBe(PERMISSIONS);
    error.mockRestore();
  });
});

describe("the browsers' reports, POST /csp-rapport", () => {
  afterEach(() => vi.restoreAllMocks());
  const report = (r: Record<string, unknown>) =>
    new Request(`https://rundata.re${CSP_RAPPORT}`, { method: "POST", headers: { "content-type": "application/csp-report" }, body: JSON.stringify({ "csp-report": r }) });

  it("say each directive and blocked host once an hour per isolate, without the secret of a club's link", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = Date.parse("2026-10-26T16:00:00Z");
    const one = { "document-uri": "https://rundata.re/associations/proposition/AbCdEfGhIjKlMnOpQrStUv?fait=annuler", "effective-directive": "script-src-elem", "blocked-uri": "https://tiers.example/x.js?k=1", "source-file": "https://rundata.re/associations/proposition/AbCdEfGhIjKlMnOpQrStUv", "line-number": 3 };
    expect((await rapport(report(one), t)).status).toBe(204);
    expect((await rapport(report(one), t + 60_000)).status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toBe("csp : script-src-elem a bloqué tiers.example sur /associations/proposition/* (rundata.re, ligne 3)");
    expect(line).not.toContain("AbCdEf");
    await rapport(report({ ...one, "blocked-uri": "inline", "script-sample": "alert(1)" }), t + 120_000);
    await rapport(report(one), t + 3600_000);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(String(warn.mock.calls[1][0])).toContain("a bloqué inline sur /associations/proposition/* (rundata.re, ligne 3) « alert(1) »");
  });

  it("say no secret of the other links e-mailed to the clubs either: the connection, the club's access and its space", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pages = {
      "/associations/connexion/AbCdEfGhIjKlMnOpQrStUv/retirer": "/associations/connexion/*",
      "/associations/club/acces/AbCdEfGhIjKlMnOpQrStUv": "/associations/club/acces/*",
      "/associations/club/AbCdEfGhIjKlMnOpQrStUv": "/associations/club/*",
      "/associations/club/demande": "/associations/club/demande",
    };
    let n = 0;
    for (const [path, said] of Object.entries(pages)) {
      await rapport(report({ "document-uri": `https://rundata.re${path}`, "effective-directive": "img-src", "blocked-uri": `https://tiers${n++}.example/x.png` }), Date.parse("2026-10-26T16:00:00Z"));
      const line = String(warn.mock.calls.at(-1)?.[0]);
      expect(line.endsWith(` sur ${said}`), line).toBe(true);
    }
    expect(warn.mock.calls.map((c) => String(c[0])).join(" ")).not.toContain("AbCdEf");
  });

  it("say « bloquerait » for a page still under the report-only policy, kept by a browser or a cache", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await rapport(report({ "document-uri": "https://rundata.re/", "effective-directive": "font-src", "blocked-uri": "https://polices.example/a.woff2", disposition: "report" }));
    expect(String(warn.mock.calls[0][0])).toBe("csp (observation) : font-src bloquerait polices.example sur /");
  });

  it("take nothing else: a GET, a body that is not a report, one too large", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await handle(new Request(`https://rundata.re${CSP_RAPPORT}`), new Cache())).status).toBe(405);
    expect((await handle(new Request(`https://rundata.re${CSP_RAPPORT}`, { method: "POST", body: "pas du json" }), new Cache())).status).toBe(204);
    expect((await rapport(new Request(`https://rundata.re${CSP_RAPPORT}`, { method: "POST", body: JSON.stringify({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "x".repeat(9000) } }) }))).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("whom to tell of a security flaw, /.well-known/security.txt (RFC 9116)", () => {
  it("says the contact, the languages and its own address, in plain text kept an hour", async () => {
    const r = await handle(new Request("https://rundata.re/.well-known/security.txt"), new Cache());
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(r.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(await r.text()).toBe(
      `Contact: mailto:contact@rundata.re\nExpires: ${SECURITY_EXPIRES}\nPreferred-Languages: fr, en\nCanonical: https://rundata.re/.well-known/security.txt\n`,
    );
  });

  it("expires in less than a year, and this test fails 30 days before it does: move SECURITY_EXPIRES forward", () => {
    expect(SECURITY_EXPIRES).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const left = Date.parse(SECURITY_EXPIRES) - Date.now();
    const day = 86_400_000;
    expect(left).toBeGreaterThan(30 * day);
    expect(left).toBeLessThan(365 * day);
  });

  it("is where the older address at the root leads, for good", async () => {
    const r = await handle(new Request("https://rundata.re/security.txt"), new Cache());
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe("/.well-known/security.txt");
    expect(r.headers.get("cache-control")).toBe("public, max-age=3600");
  });
});

describe("the domain check of OpenAI's plugin portal, /.well-known/openai-apps-challenge", () => {
  afterEach(() => cles({ defiOpenai: undefined }));

  it("serves the token alone, as plain text, once the Worker's secret is set", async () => {
    cles({ defiOpenai: " jeton-du-portail\n" });
    const r = await handle(new Request("https://rundata.re/.well-known/openai-apps-challenge"), new Cache());
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await r.text()).toBe("jeton-du-portail");
  });

  it("is not found without it", async () => {
    const r = await handle(new Request("https://rundata.re/.well-known/openai-apps-challenge"), new Cache());
    expect(r.status).toBe(404);
  });
});
