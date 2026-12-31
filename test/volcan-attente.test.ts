import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted, SCHEDULED_BUDGET, scheduled } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { BULLETIN_URL, CAMERA, CAMERA_MUETTE_MS } from "../src/providers/ovpf-bulletin.js";
import { volcanSeismes } from "../src/tools/volcan.js";
import { buildVolcan } from "../src/web/data.js";
import { volcanPage } from "../src/web/volcan.js";

const BULLETIN = readFileSync(new URL("./fixtures/ovpf-bulletin.html", import.meta.url), "utf8");
const T0 = Date.parse("2026-12-09T03:40:00Z");
const MIN = 60_000;
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

type Etat = "repond" | "refuse" | "muet";
let etat: Etat;
let asked: string[];
/** Ends the reads a silent observatory left hanging, as their timeout does. */
let coupe: () => void;

beforeEach(() => {
  asked = [];
  const pendantes: (() => void)[] = [];
  coupe = () => pendantes.splice(0).forEach((f) => f());
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (new URL(url).hostname !== "www.ipgp.fr") throw new Error("réseau refusé");
    asked.push(url);
    if (etat === "refuse") return new Response("", { status: 503 });
    if (etat === "muet") return new Promise<Response>((_, non) => pendantes.push(() => non(new Error("The operation was aborted due to timeout"))));
    if (url === BULLETIN_URL) return new Response(BULLETIN, { headers: { "content-type": "text/html" } });
    return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { "content-type": "image/jpeg", "last-modified": "Wed, 09 Dec 2026 03:30:40 GMT" } });
  });
});
afterEach(() => (coupe(), vi.unstubAllGlobals(), vi.restoreAllMocks()));

const planifie = <T>(f: () => Promise<T>) => counted(SCHEDULED_BUDGET, async () => (scheduled(), f()));
/** The answer, or « attend » when it is still waiting after `ms`. */
const avant = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<"attend">((r) => setTimeout(() => r("attend"), ms))]);

/** The observatory read at T0 by the scheduled event, then found silent by a view 40 minutes later in that data center. */
async function panneConnue() {
  const kv = new MemoryStore();
  const ici = new MemoryStore();
  const isolat = (centre: MemoryStore, at: number) => new Cache(centre, () => at, false, kv);
  etat = "repond";
  await planifie(() => volcanSeismes(isolat(ici, T0), new Date(T0)));
  etat = "refuse";
  await volcanSeismes(isolat(ici, T0 + 40 * MIN), new Date(T0 + 40 * MIN));
  asked.length = 0;
  // Past the breaker (15 minutes at most): the next try falls on this question.
  return { isolat, ici, at: T0 + 80 * MIN };
}

describe("/volcan and volcan_seismes while the observatory's site is known not to answer", () => {
  it("answers from the copies without waiting for it, and tries it again behind", async () => {
    const { isolat, ici, at } = await panneConnue();
    etat = "muet";
    const r = await avant(volcanSeismes(isolat(ici, at), new Date(at)), CAMERA_MUETTE_MS - 100);
    expect(r).not.toBe("attend");
    const a = body(r as Awaited<ReturnType<typeof volcanSeismes>>);
    expect(a.bulletin_ovpf.niveau_alerte).toBe("Vigilance");
    expect(a.cameras_ovpf.derniere_image.prise_le).toBe("09/12 07:30 heure de La Réunion");
    expect([...asked].sort()).toEqual([BULLETIN_URL, CAMERA.url].sort());
  });

  it("does not wait either in a data center with no copy, and /volcan still says when the picture was taken", async () => {
    const { isolat, at } = await panneConnue();
    etat = "muet";
    const v = await avant(buildVolcan(isolat(new MemoryStore(), at), new Date(at)), CAMERA_MUETTE_MS + 3000);
    expect(v).not.toBe("attend");
    const html = volcanPage("https://rundata.re", { value: v as Awaited<ReturnType<typeof buildVolcan>>, fetchedAt: new Date(at), stale: false }, new Date(at));
    expect(html).toContain("dernière image de la caméra, du 09/12 à 07:30");
    expect([...asked].sort()).toEqual([BULLETIN_URL, CAMERA.url].sort());
  });

  it("has the scheduled event wait for it, which sees it answer again", async () => {
    const { isolat, ici, at } = await panneConnue();
    etat = "muet";
    const p = planifie(() => volcanSeismes(isolat(ici, at), new Date(at)));
    expect(await avant(p, CAMERA_MUETTE_MS + 500)).toBe("attend");
    coupe();
    await p;
    etat = "repond";
    const apres = at + 40 * MIN;
    await planifie(() => volcanSeismes(isolat(ici, apres), new Date(apres)));
    // Read again: another data center has the bulletin of that read, and nothing is asked for it.
    const kv = isolat(new MemoryStore(), apres);
    expect((await kv.island("volcan:ovpf:bulletin", 1800, async () => Promise.reject(new Error("lu")))).fetchedAt.getTime()).toBe(apres);
  });

  it("waits for the camera as before while the site answers", async () => {
    etat = "repond";
    const cache = new Cache(new MemoryStore(), () => T0);
    const a = body(await volcanSeismes(cache, new Date(T0)));
    expect(a.cameras_ovpf.derniere_image.prise_le).toBe("09/12 07:30 heure de La Réunion");
  });
});
