import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted, SCHEDULED_BUDGET, scheduled } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { withLectures } from "../src/lectures.js";

// Its mocks its own: loaded for this file, dropped after it (test/modules-neufs.ts).
await vi.hoisted(async () => (await import("./modules-neufs.js")).modulesNeufs());

// The vigilance read, with or without a cyclone alert (`alerte`), as the tool's alert() turns it into its text.
let alerte: string | undefined;
vi.mock("../src/providers/vigilance.js", async (original) => ({
  ...(await original<typeof import("../src/providers/vigilance.js")>()),
  enabled: () => true,
  vigilance: async () => ({ value: {}, fetchedAt: new Date(), stale: false }),
}));
vi.mock("../src/tools/vigilance.js", async (original) => ({
  ...(await original<typeof import("../src/tools/vigilance.js")>()),
  cyclone: () => alerte,
}));
vi.mock("../src/tools/ecoles.js", async (original) => ({
  ...(await original<typeof import("../src/tools/ecoles.js")>()),
  ecolesBlock: () => undefined,
  quotidienLine: () => undefined,
}));
const { cyclones } = await import("../src/tools/cyclones.js");
const gdacs = await import("../src/providers/cyclones.js");

const fixture = (f: string) => readFileSync(new URL(`./fixtures/cyclones/${f}`, import.meta.url));
const NOW = new Date("2026-10-24T06:00:00Z");
const LISTE = [
  ...gdacs.parseList(JSON.parse(fixture("liste_page1.json").toString())),
  ...gdacs.parseList(JSON.parse(fixture("liste_page2.json").toString())),
];
// Each page of GDACS's list answering in 1.5 s.
const GDACS_MS = 1500;

/** A cache holding GDACS's list as copied `minutes` ago, `actif` with a system active in it. */
async function avecCopie(minutes: number, actif = false) {
  const store = new MemoryStore();
  const value = actif
    ? [{ ...LISTE[0], debut: new Date(NOW.getTime() - 2 * 86400_000).toISOString(), fin: new Date(NOW.getTime() - 2 * 3600_000).toISOString() }, ...LISTE.slice(1)]
    : LISTE;
  await store.put("cyclones:liste", { value, fetchedAt: NOW.getTime() - minutes * 60_000 });
  return new Cache(store, () => NOW.getTime());
}

let copies: Record<string, Cache> = {};
const cache40 = () => copies.c40;
const cacheActif = () => copies.actif;
const cache120 = () => copies.c120;
beforeEach(async () => {
  copies = { c40: await avecCopie(40), actif: await avecCopie(40, true), c120: await avecCopie(120) };
});

/** `work` run on the simulated clock, every timer through (GDACS's late read included): its value and its time. */
async function onClock<T>(work: () => Promise<T>) {
  const t = Date.now();
  let took = -1;
  const p = work().then((v) => ((took = Date.now() - t), v));
  await vi.advanceTimersByTimeAsync(4 * GDACS_MS);
  return { value: await p, took };
}

const GDACS_DOWN = "Le suivi des systèmes tropicaux (GDACS) ne répond pas pour le moment.";
const timeouts = () => vi.spyOn(AbortSignal, "timeout");
const asked = (spy: ReturnType<typeof timeouts>) => spy.mock.calls.map(([ms]) => ms);

// GDACS's API took 9 to 30 s and more on 01, 03 and 04/12/2026: only the scheduled event reads its list, and waits.
describe("cyclones: GDACS's list read by the scheduled event only", { timeout: 15_000 }, () => {
  let lus = 0;
  beforeEach(() => {
    // The simulated clock: the 1.5 s of GDACS without waiting, steady under load.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    alerte = undefined;
    lus = 0;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      if (new URL(u).hostname === "www.gdacs.org" && u.includes("geteventlist")) {
        lus++;
        await new Promise((r) => setTimeout(r, GDACS_MS));
        return new Response(fixture(u.includes("pagenumber=2") ? "liste_page2.json" : "liste_page1.json"));
      }
      return new Response("", { status: 503 });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("answers a call from the copy without asking GDACS, however old, a system active or a cyclone alert up", async () => {
    const calme = await onClock(() => withLectures(() => cyclones(cache40(), undefined, NOW)));
    expect(calme.took).toBeLessThan(GDACS_MS);
    expect(JSON.parse(calme.value.value.content[0].text).resume).toContain("Aucun système tropical actif dans le sud-ouest de l'océan Indien.");
    // The answer is as old as the copy (tools/fraicheur.ts).
    expect(calme.value.lectures).toContainEqual(expect.objectContaining({ key: "cyclones:liste", fetchedAt: NOW.getTime() - 40 * 60_000 }));
    const actif = await onClock(() => cyclones(cacheActif(), undefined, NOW));
    expect(JSON.parse(actif.value.content[0].text).systemes_actifs?.length).toBe(1);
    alerte = "Alerte orange cyclonique en cours à La Réunion.";
    const old = await onClock(() => cyclones(cache120(), undefined, NOW));
    expect(old.took).toBeLessThan(GDACS_MS);
    expect(lus).toBe(0);
  });

  it("asks GDACS for a call only without any copy, and waits 20 s at most", async () => {
    const spy = timeouts();
    const { value } = await onClock(() => cyclones(new Cache(new MemoryStore(), () => NOW.getTime()), undefined, NOW));
    expect(lus).toBeGreaterThan(0);
    expect(asked(spy)).toContain(gdacs.LIST_TIMEOUT_QUESTION_MS);
    expect(asked(spy)).not.toContain(gdacs.LIST_TIMEOUT_MS);
    expect(gdacs.LIST_TIMEOUT_QUESTION_MS).toBe(20_000);
    expect(JSON.parse(value.content[0].text).resume).toContain("Aucun système tropical actif");
  });

  it("without any copy and GDACS slower than 20 s, a call gets the error, not a 45 s wait", async () => {
    vi.stubGlobal("fetch", async (url: string | Request, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.url;
      if (new URL(u).hostname !== "www.gdacs.org") return new Response("", { status: 503 });
      lus++;
      // GDACS as on 04/12/2026: 27 s, cut by the call's own timeout.
      return new Promise<Response>((resolve, reject) => {
        const t = setTimeout(() => resolve(new Response(fixture("liste_page1.json"))), 27_000);
        init?.signal?.addEventListener("abort", () => (clearTimeout(t), reject(init.signal!.reason)));
      });
    });
    // AbortSignal.timeout runs on the real clock: here on the simulated one.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      const c = new AbortController();
      setTimeout(() => c.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")), ms);
      return c.signal;
    });
    const { value: r, took } = await (async () => {
      const t = Date.now();
      let took = -1;
      const p = cyclones(new Cache(new MemoryStore(), () => NOW.getTime()), undefined, NOW).then((v) => ((took = Date.now() - t), v));
      await vi.advanceTimersByTimeAsync(30_000);
      return { value: await p, took };
    })();
    expect(lus).toBe(1);
    expect(took).toBeGreaterThanOrEqual(20_000);
    expect(took).toBeLessThan(27_000);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0].text).erreur).toBe(GDACS_DOWN);
  });

  it("is read by the scheduled event past its freshness, with 45 s", async () => {
    const spy = timeouts();
    const { value } = await onClock(() => counted(SCHEDULED_BUDGET, async () => {
      scheduled();
      return gdacs.systemes(cache40(), NOW);
    }));
    expect(lus).toBeGreaterThan(0);
    expect(asked(spy)).toContain(45_000);
    expect(value.value.fetchedAt.getTime()).toBe(NOW.getTime());
  });
});

// The Worker: each data center its own cache, KV shared by all (cache.ts `island`). From 25/11 to 01/12/2026, 202 of the
// tool's 236 calls read GDACS again (2.8 s in the middle) while the scheduled event read it every few minutes elsewhere.
describe("cyclones: GDACS's list read by the scheduled event in one data center", { timeout: 15_000 }, () => {
  let lus = 0;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    alerte = undefined;
    lus = 0;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      if (u.includes("geteventlist")) {
        lus++;
        await new Promise((r) => setTimeout(r, GDACS_MS));
        return new Response(fixture(u.includes("pagenumber=2") ? "liste_page2.json" : "liste_page1.json"));
      }
      return new Response("", { status: 503 });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("serves a call in another data center, 10 minutes later, from KV without asking GDACS", async () => {
    const kv = new MemoryStore();
    let t = NOW.getTime() - 10 * 60_000;
    const centre = () => new Cache(new MemoryStore(), () => t, false, kv);
    await onClock(() => gdacs.systemes(centre(), new Date(t)));
    const parLaTache = lus;
    expect(parLaTache).toBeGreaterThan(0);
    t = NOW.getTime();
    const { value, took } = await onClock(() => cyclones(centre(), undefined, NOW));
    expect(lus).toBe(parLaTache);
    expect(took).toBeLessThan(GDACS_MS);
    expect(JSON.parse(value.content[0].text).resume).toContain("Aucun système tropical actif dans le sud-ouest de l'océan Indien.");
    // Nor the scheduled event's next turn, in a third data center.
    await onClock(() => gdacs.systemes(centre(), NOW));
    expect(lus).toBe(parLaTache);
  });
});
