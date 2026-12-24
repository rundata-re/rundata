import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { stationsMap } from "../src/web/meteo-carte.js";
import { buildMeteo, meteoPage } from "../src/web/meteo-page.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-18T19:20:00Z");
const ORIGIN = "https://rundata.re";

/** The airports' METAR and the FFVL's beacons of 18/10 at 19:16. */
async function cache(): Promise<Cache> {
  const store = new MemoryStore();
  const at = NOW.getTime();
  const releves = (JSON.parse(fixture("ffvl_releves.json")) as { date: string }[]).map((r) => ({ ...r, date: "2026-10-18T19:16:00Z" }));
  await store.put("metar", { value: JSON.parse(fixture("metar.json")), fetchedAt: at });
  await store.put("ffvl:releves", { value: releves, fetchedAt: at });
  return new Cache(store, () => at);
}

beforeEach(() => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("/meteo's map of the stations, drawn at the copy's build rather than at each view", () => {
  it("is drawn into the copy from its stations, and the page shows it as it is", async () => {
    const d = await buildMeteo(await cache(), NOW);
    expect(d.toutes!.length).toBeGreaterThan(1);
    expect(d.carte).toBe(stationsMap(d.toutes!));
    // The page with the map kept is the page that draws it, byte for byte: a copy made before it (no `carte`) draws it.
    const copy = { value: d, fetchedAt: NOW, stale: false };
    const { carte: _, ...sans } = d;
    expect(meteoPage(ORIGIN, copy, NOW)).toBe(meteoPage(ORIGIN, { ...copy, value: sans }, NOW));
    // And it is the kept map the page writes, not one drawn again.
    const page = meteoPage(ORIGIN, { ...copy, value: { ...d, carte: '<figure class="kept"></figure>' } }, NOW);
    expect(page).toContain('<div class="wxbox"><figure class="kept"></figure></div>');
    expect(page).not.toContain('class="card mapcard airmap wxmap"');
  });


  it("is built by every builder of the copy: /meteo's and the home page's", () => {
    const src = readFileSync(new URL("../src/web/site.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/\bbuildHome\(/);
    expect(src).toContain('"/meteo": { key: "web:meteo", build: buildMeteo,');
  });

  // A module graph of its own, the Worker's whole: its import is slow on a loaded machine.
  it("has each of its inline scripts allowed by the page's header in an isolate that never drew a map", async () => {
    const d = await buildMeteo(await cache(), NOW);
    // The isolate that serves the visit: the Worker loaded, nothing drawn, the map read from the copy.
    vi.resetModules();
    await import("../src/worker.js");
    const { meteoPage: page } = await import("../src/web/meteo-page.js");
    const { enTetes, scriptsEnLigne } = await import("../src/web/securite.js");
    const scripts = scriptsEnLigne(d.carte!);
    // « Valeurs », the zoom, the marks' size in the full screen.
    expect(scripts).toHaveLength(3);
    const html = page(ORIGIN, { value: d, fetchedAt: NOW, stale: false }, NOW);
    const csp = (await enTetes(html))["content-security-policy"];
    for (const s of scriptsEnLigne(html)) {
      const h = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).toString("base64");
      expect(csp, s.slice(0, 60)).toContain(`'sha256-${h}'`);
    }
  }, 60_000);
});
