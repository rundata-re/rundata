import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted, scheduled, SCHEDULED_BUDGET } from "../src/budget.js";
import { Cache, MemoryStore, TieredStore } from "../src/cache.js";
import * as mf from "../src/providers/vigilance.js";
import { cyclones } from "../src/tools/cyclones.js";
import { vigilanceMeteo } from "../src/tools/vigilance.js";
import { cyclonesPage } from "../src/web/cyclones.js";
import type { CyclonesAnswer } from "../src/web/data.js";
import { type Kv, kvKey, oublierEcritures, SHARED, SharedFallback, warmShared } from "../src/web/partagees.js";
import { meteoFrance } from "./contexte.js";

// In the night of 15 to 16/12/2026, Météo-France's API answered HTTP 500 to one read in several: the copy every data
// center reads stayed at 03:35 for 40 minutes, while views' own reads had succeeded in between.
const zip = readFileSync(new URL("./fixtures/vigilance_om.zip", import.meta.url));
const T0 = Date.parse("2026-12-16T00:00:20Z");
const MIN = 60_000;

class FakeKv implements Kv {
  data = new Map<string, string>();
  async get(key: string) {
    const v = this.data.get(key);
    return v ? JSON.parse(v) : null;
  }
  async put(key: string, value: string) {
    this.data.set(key, value);
  }
  async list({ prefix }: { prefix: string }) {
    return { keys: [...this.data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
  }
}

// What the API answers to each read of the zip, in turn: its HTTP status, 200 once the list is empty.
let answers: number[] = [];
let zips = 0;
let now = T0;

beforeEach(oublierEcritures);
beforeEach(() => {
  answers = [];
  zips = 0;
  now = T0;
  mf.secondEssai.ms = 0;
  meteoFrance({ applicationId: "test" });
  for (const m of ["log", "error", "warn"] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (url: string | Request) => {
    const u = typeof url === "string" ? url : url.url;
    if (u.includes("/token")) return Response.json({ access_token: "t", expires_in: 3600 });
    if (u.includes("geteventlist")) return Response.json({ features: [] });
    if (!u.includes("vigilanceom")) return new Response("", { status: 503 });
    zips++;
    const status = answers.shift() ?? 200;
    return status === 200 ? new Response(zip) : new Response("", { status });
  });
});

afterEach(() => {
  mf.secondEssai.ms = 2000;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  meteoFrance({});
  oublierEcritures();
});

const entry = SHARED.find((s) => s.key === mf.KEY)!;
/** The scheduled event of `now`, in a data center whose cache is `edge`: what it wrote, and the time of KV's copy. */
async function event(edge: MemoryStore, kv: FakeKv) {
  const cache = new Cache(new TieredStore(new MemoryStore(), new SharedFallback(edge, kv, () => now)), () => now, false);
  const { value } = await counted(SCHEDULED_BUDGET, async () => {
    scheduled();
    return warmShared(cache, kv, new Date(now), [entry]);
  });
  const kept = kv.data.get(kvKey(mf.KEY));
  return { written: value.written, left: value.left, keptAt: kept ? (JSON.parse(kept) as { fetchedAt: number }).fetchedAt : undefined };
}

describe("the vigilance's copy when Météo-France's API answers HTTP 5xx", () => {
  it("is written all the same when the second try answers", async () => {
    answers = [500];
    const e = await event(new MemoryStore(), new FakeKv());
    expect(zips).toBe(2);
    expect(e).toMatchObject({ written: [mf.KEY], keptAt: T0 });
  });

  it("asks twice at most, and asks again at the next turn rather than skip it", async () => {
    const [edge, kv] = [new MemoryStore(), new FakeKv()];
    await event(edge, kv);
    zips = 0;
    now = T0 + 5 * MIN + 6_000;
    answers = [500, 521];
    const down = await event(edge, kv);
    expect(zips).toBe(2);
    expect(down.written).toEqual([]);
    expect(down.left).toEqual([{ key: mf.KEY, why: "copie de secours" }]);
    // Less than five minutes after that failure: the turn that was skipped.
    now = T0 + 10 * MIN;
    const back = await event(edge, kv);
    expect(zips).toBe(3);
    expect(back).toMatchObject({ written: [mf.KEY], keptAt: now });
  });

  it("is not asked twice by a view, nor after a refusal (4xx)", async () => {
    answers = [500];
    await expect(mf.read()).rejects.toThrow("HTTP 500");
    expect(zips).toBe(1);
    zips = 0;
    answers = [404];
    await event(new MemoryStore(), new FakeKv());
    expect(zips).toBe(1);
  });
});

describe("the cyclone alert read from the vigilance's last copy", () => {
  const SAID = "Vigilance de Météo-France lue le 16/12 à 03:35 (heure de La Réunion). Météo-France n'a pas répondu à notre dernière lecture : un bulletin plus récent est peut-être paru.";
  const json = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

  async function kept(): Promise<Cache> {
    const store = new MemoryStore();
    await store.put(mf.KEY, { value: await mf.read(), fetchedAt: Date.parse("2026-12-15T23:35:22Z") });
    return new Cache(store, () => T0);
  }

  it("is said with the time of that read, by the tools and on /cyclones", async () => {
    const cache = await kept();
    answers = [500];
    const d = json(await cyclones(cache, undefined, new Date(T0))) as CyclonesAnswer;
    expect(d.lecture_alerte).toBe(SAID);
    expect(d.resume).toContain(`${d.alerte_cyclonique} ${SAID}`);
    const page = cyclonesPage("https://rundata.re", { value: d, fetchedAt: new Date(T0), stale: false }, new Date(T0));
    expect(page.replaceAll("&#39;", "'")).toContain(`<p class="note">${SAID}</p>`);
    expect(page.match(/<meta name="description" content="([^"]*)"/)![1]).not.toContain("lue le");
    expect(json(await vigilanceMeteo(cache, undefined, new Date(T0))).avertissements).toContain(SAID);
  });

  it("is said alone when the vigilance was just read", async () => {
    const d = json(await cyclones(await kept(), undefined, new Date(T0))) as CyclonesAnswer;
    expect(d.alerte_cyclonique).toBeTruthy();
    expect(d.lecture_alerte).toBeUndefined();
    expect(d.resume).not.toContain("lue le");
  });
});
