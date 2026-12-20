import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { counted, SCHEDULED_BUDGET, scheduled } from "../src/budget.js";
import { BULLETIN_URL, CAMERA, CAMERA_ABSENTE_SVG, CAMERA_ECHEC_SECONDS, CAMERA_EDGE_SECONDS, CAMERA_KEEP_SECONDS, CAMERA_KV, CAMERA_PATH, CAMERA_TIMEOUT_MS, CAMERA_TIMEOUT_VIEW_MS, camera, cameraImage, parseBulletin } from "../src/providers/ovpf-bulletin.js";
import { bulletinField, bulletinText, volcanSeismes } from "../src/tools/volcan.js";
import { bulletinSection } from "../src/web/volcan.js";
import { site } from "../src/web/site.js";
import type { VolcanAnswer } from "../src/web/data.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const BULLETIN = fixture("ovpf-bulletin.html");
const NOW = new Date("2026-12-09T03:40:00Z");
const PRISE = "Wed, 09 Dec 2026 03:30:40 GMT";
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

// The observatory's two pages answered, every other source refused (test/sans-reseau.ts does the same).
function observatoire() {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    const host = new URL(url).hostname;
    if (host === "www.ipgp.fr" && url === BULLETIN_URL) return new Response(BULLETIN, { headers: { "content-type": "text/html" } });
    if (host === "www.ipgp.fr" && url === CAMERA.url) return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { "content-type": "image/jpeg", "last-modified": PRISE } });
    throw new Error(`réseau refusé : ${host}`);
  });
  return asked;
}

afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

describe("the OVPF's preliminary bulletin", () => {
  it("reads its day, level, rockfalls and earthquakes as it writes them", () => {
    expect(parseBulletin(BULLETIN)).toEqual({
      jour: "07-12-2026",
      cree: "2026-12-08T04:24:32Z",
      niveau: "Vigilance",
      eboulements: { nombre: 5, zones: ["Cone sommital", "Enclos", "Hors Enclos"] },
      vt_sommitaux: { nombre: 12, plus_fort: { magnitude: 1.48, duree_s: 12.24 } },
      vt_profonds: { nombre: 16, plus_fort: { magnitude: 1, duree_s: 8.64 } },
      locaux: { nombre: 1, plus_fort: { magnitude: 1.98, duree_s: 23.32 } },
    });
  });

  it("gives no strongest magnitude after a count of 0, though the bulletin writes one at 0.00", async () => {
    const zero = BULLETIN.replace(/(Nombre de s&eacute;ismes locaux[^:]*: )1\b/, "$10").replace(/23\.32/, "0.00").replace(/1\.98/, "0.00");
    expect(zero).not.toBe(BULLETIN);
    const b = parseBulletin(zero);
    expect(b.locaux).toEqual({ nombre: 0 });
    expect(b.vt_profonds).toEqual({ nombre: 16, plus_fort: { magnitude: 1, duree_s: 8.64 } });
    expect(bulletinText(b)).toContain("et 0 séisme local hors du massif.");
    const html = String(bulletinSection({ bulletin_ovpf: bulletinField(b) } as unknown as VolcanAnswer));
    expect(html).toContain("Séisme local hors du massif : <b>0</b></li>");
    expect(html).toContain("(magnitude de durée max 1,48)");
  });

  it("refuses a page without its day or level rather than guess them", () => {
    expect(() => parseBulletin("<html><body><h2>Maintenance</h2></body></html>")).toThrow(/illisible/);
  });

  it("says the mention the OVPF asks for, with the bulletin's day as it writes it, and that the data are not validated", () => {
    expect(bulletinText(parseBulletin(BULLETIN))).toBe(
      "Bulletin préliminaire d'activité du 07-12-2026 de l'OVPF-IPGP (données non validées) : niveau d'alerte Vigilance ; le 07/12, 5 éboulements, " +
        "12 séismes volcano-tectoniques sommitaux (magnitude de durée max 1,48), 16 profonds (magnitude de durée max 1) et 1 séisme local hors du massif (magnitude de durée max 1,98).",
    );
  });
});

describe("volcan_seismes and /volcan with the bulletin and the camera", () => {
  it("gives the bulletin and the camera's last picture in the answer, each with its mention and link", async () => {
    observatoire();
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    const a = body(await volcanSeismes(cache, NOW, false));
    expect(a.bulletin_ovpf).toMatchObject({
      mention: "bulletin préliminaire d'activité du 07-12-2026 de l'OVPF-IPGP",
      jour: "07-12-2026",
      niveau_alerte: "Vigilance",
      eboulements: { nombre: 5 },
      seismes_volcano_tectoniques_sommitaux: { nombre: 12 },
      avertissement: "données non validées",
      lien: BULLETIN_URL,
    });
    expect(a.resume).toContain("Bulletin préliminaire d'activité du 07-12-2026 de l'OVPF-IPGP (données non validées)");
    expect(a.cameras_ovpf.derniere_image).toEqual({
      image: `https://rundata.re${CAMERA_PATH}`,
      vue: CAMERA.vue,
      prise_le: "09/12 07:30 heure de La Réunion",
      mention: "images OVPF-IPGP",
    });
    expect(a.cameras_ovpf.lien).toMatch(/^https:\/\/www\.ipgp\.fr\//);
    expect(a.sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: expect.stringMatching(/^Bulletin préliminaire d'activité/), licence: expect.stringContaining("accord écrit de l'OVPF-IPGP du 09/12/2026") }),
      expect.objectContaining({ attribution: "images OVPF-IPGP" }),
    ]));
  });

  it("shows on /volcan the figures, the mention linked to the bulletin, « données non validées », and the picture from rundata.re with its time written on it", async () => {
    observatoire();
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    const a = body(await volcanSeismes(cache, NOW)) as VolcanAnswer;
    const h = bulletinSection(a);
    expect(h).toContain(`<a href="${BULLETIN_URL}">bulletin préliminaire d&#39;activité du 07-12-2026 de l&#39;OVPF-IPGP</a>, données non validées`);
    expect(h).toContain("Éboulements : <b>5</b>");
    expect(h).toContain("Niveau d'alerte : <b>Vigilance</b>");
    expect(h).toContain(`<img src="${CAMERA_PATH}" width="1280" height="720"`);
    expect(h).toContain("images OVPF-IPGP");
    // Fresher than the copy, the picture says its own time.
    // The time it was taken (19/12/2026), read from the observatory: a picture kept while it does not answer says its age.
    expect(h).toContain("dernière image de la caméra, du 09/12 à 07:30. Son heure est écrite dessus, en temps universel (TU)\u00a0: 4\u00a0h de plus à La Réunion.");
  });

  it("without the bulletin read, links it and says nothing of its figures; without the picture, links the cameras", () => {
    const h = bulletinSection({ resume: "", avertissements: [], sources: [] } as unknown as VolcanAnswer);
    expect(h).toContain(`href="${BULLETIN_URL}"`);
    expect(h).not.toContain("<img");
    expect(h).not.toContain("Niveau d");
  });
});

describe("the camera's picture served by rundata.re", () => {
  it("passes the picture on as a JPEG with its time, kept 5 minutes", async () => {
    const asked = observatoire();
    const r = await cameraImage();
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toBe("public, max-age=300");
    expect(r.headers.get("last-modified")).toBe(PRISE);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    expect(asked).toEqual([CAMERA.url]);
  });

  it("gives the data center's copy to the browser for what is left of its 5 minutes, whatever duration the copy comes back with", async () => {
    const asked = observatoire();
    // The Cache API's copy as it came back live: the zone's 4 hours in place of the 5 minutes it was put with.
    const kept = new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
      headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=14400", age: "93", "last-modified": PRISE },
    });
    vi.stubGlobal("caches", { open: async () => ({ match: async () => kept.clone(), put: async () => undefined }) });
    const r = await cameraImage();
    expect(r.headers.get("cache-control")).toBe("public, max-age=207");
    expect(r.headers.get("last-modified")).toBe(PRISE);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    expect(asked).toEqual([]);
  });
});

// 19/12/2026: the observatory silent for hours, /volcan/camera.jpg answered 502 after 12 s, a broken picture on /volcan.
describe("the camera's picture while the observatory does not answer", () => {
  /** The data center's Cache API, as the Worker has it: what was put, given back. */
  function dataCenter() {
    const kept = new Map<string, Response>();
    vi.stubGlobal("caches", {
      open: async () => ({
        match: async (k: string) => kept.get(k)?.clone(),
        put: async (k: string, r: Response) => void kept.set(k, r.clone()),
      }),
    });
    return kept;
  }
  const silent = (how: "erreur" | "délai") => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      asked.push(String(input instanceof Request ? input.url : input));
      // A read past its time: the answer never comes (the Worker cuts it at CAMERA_TIMEOUT_VIEW_MS).
      return how === "erreur" ? Promise.resolve(new Response("", { status: 503 })) : new Promise<Response>(() => {});
    });
    return asked;
  };

  for (const how of ["erreur", "délai"] as const) {
    it(`serves the last picture kept, at once, with its own time, when the observatory answers in ${how}`, async () => {
      const kept = dataCenter();
      observatoire();
      const t0 = Date.parse("2026-12-19T10:00:00Z");
      vi.spyOn(Date, "now").mockReturnValue(t0);
      await (await cameraImage()).arrayBuffer();
      expect(kept.size).toBe(1);
      // Past its 5 minutes, the observatory silent.
      vi.spyOn(Date, "now").mockReturnValue(t0 + 40 * 60_000);
      const asked = silent(how);
      const r = await cameraImage();
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("image/jpeg");
      expect(r.headers.get("last-modified")).toBe(PRISE);
      // The browser asks again within a minute; the observatory is read after the answer, for the next view.
      expect(r.headers.get("cache-control")).toBe("public, max-age=60");
      expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
      expect(asked).toEqual([CAMERA.url]);
      expect(CAMERA_KEEP_SECONDS).toBeGreaterThan(5 * 60);
    });
  }

  it("with no picture kept, answers a picture that says so, never a broken one", async () => {
    dataCenter();
    silent("erreur");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await site(new Request(`https://rundata.re${CAMERA_PATH}`), new Cache(new MemoryStore(), () => NOW.getTime()), () => {}, NOW);
    expect(r.status).toBe(503);
    expect(r.headers.get("content-type")).toBe("image/svg+xml");
    expect(await r.text()).toBe(CAMERA_ABSENTE_SVG);
    expect(CAMERA_ABSENTE_SVG).toContain(">Image de la caméra</text>");
    expect(CAMERA_ABSENTE_SVG).toContain(">indisponible pour le moment</text>");
  });

  it("with no picture kept, answers at once after a failed read, without asking the observatory at each view", async () => {
    dataCenter();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const asked = silent("erreur");
    const t0 = Date.parse("2026-12-19T11:08:00Z");
    const view = async (at: number) => {
      vi.spyOn(Date, "now").mockReturnValue(at);
      return site(new Request(`https://rundata.re${CAMERA_PATH}`), new Cache(new MemoryStore(), () => at), () => {}, new Date(at));
    };
    expect((await view(t0)).status).toBe(503);
    expect(asked).toHaveLength(1);
    // A view 30 s later: the failure remembered, the picture that says so at once, the observatory not asked.
    vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
    const r = await view(t0 + 30_000);
    expect(r.status).toBe(503);
    expect(r.headers.get("content-type")).toBe("image/svg+xml");
    expect(asked).toHaveLength(1);
    expect(CAMERA_ECHEC_SECONDS).toBeLessThanOrEqual(120);
  });

  it("past the failure's time, still answers at once and reads the observatory once after the answer", async () => {
    dataCenter();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    silent("erreur");
    const t0 = Date.parse("2026-12-19T11:08:00Z");
    const view = async (at: number) => {
      vi.spyOn(Date, "now").mockReturnValue(at);
      return site(new Request(`https://rundata.re${CAMERA_PATH}`), new Cache(new MemoryStore(), () => at), () => {}, new Date(at));
    };
    await view(t0);
    // The observatory answers again, slowly: the views do not wait for it.
    const later: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      later.push(String(input instanceof Request ? input.url : input));
      return new Promise<Response>(() => {});
    });
    const t1 = t0 + (CAMERA_ECHEC_SECONDS + 10) * 1000;
    expect((await view(t1)).status).toBe(503);
    expect((await view(t1 + 1000)).status).toBe(503);
    expect(later).toEqual([CAMERA.url]);
  });

  it("gives a fresh copy for what is left of its 5 minutes, without reading the observatory", async () => {
    dataCenter();
    observatoire();
    const t0 = Date.parse("2026-12-19T10:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(t0);
    await (await cameraImage()).arrayBuffer();
    vi.spyOn(Date, "now").mockReturnValue(t0 + 100_000);
    const asked = silent("erreur");
    const r = await cameraImage();
    expect(r.headers.get("cache-control")).toBe("public, max-age=200");
    expect(asked).toEqual([]);
  });
});

// The camera cut at 12 s by the scheduled event 13 times a day from 10 to 12/12/2026, its views' reads under 12 s.
describe("the camera's time read by the scheduled event and by a view", () => {
  const timeouts = () => vi.spyOn(AbortSignal, "timeout");
  const asked = (spy: ReturnType<typeof timeouts>) => spy.mock.calls.map(([ms]) => ms);

  it("gives the scheduled event, which no one waits for, 30 s, and a view 12 s", async () => {
    observatoire();
    const spy = timeouts();
    await counted(SCHEDULED_BUDGET, async () => {
      scheduled();
      await camera(new Cache(new MemoryStore(), () => NOW.getTime()));
    });
    expect(asked(spy)).toEqual([CAMERA_TIMEOUT_MS]);
    expect(CAMERA_TIMEOUT_MS).toBe(30_000);
    spy.mockClear();
    const { prise } = (await camera(new Cache(new MemoryStore(), () => NOW.getTime()))).value;
    expect(asked(spy)).toEqual([CAMERA_TIMEOUT_VIEW_MS]);
    expect(CAMERA_TIMEOUT_VIEW_MS).toBe(12_000);
    expect(prise).toBe("2026-12-09T03:30:40.000Z");
  });

  it("follows the picture the observatory has now, never an edge copy older than our 5 minutes", async () => {
    // Cloudflare's edge as it behaved on 18/12/2026: a copy of the picture of 13:50 (UTC 09:50), kept two hours for a
    // file that says no Cache-Control, unless the read says how long it may be kept; the observatory has the one of 15:10.
    const EDGE_DEFAULT_S = 2 * 3600;
    const T = Date.parse("2026-12-18T11:17:00Z");
    const edge = { at: Date.parse("2026-12-18T09:52:00Z"), lastModified: "Fri, 18 Dec 2026 09:50:12 GMT" };
    const now = "Fri, 18 Dec 2026 11:10:43 GMT";
    const ttls: (number | undefined)[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit & { cf?: { cacheTtl?: number } }) => {
      expect(new URL(String(input)).hostname).toBe("www.ipgp.fr");
      ttls.push(init?.cf?.cacheTtl);
      const fresh = T - edge.at >= (init?.cf?.cacheTtl ?? EDGE_DEFAULT_S) * 1000;
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { "content-type": "image/jpeg", "last-modified": fresh ? now : edge.lastModified } });
    });
    const { prise } = (await camera(new Cache(new MemoryStore(), () => T))).value;
    expect(prise).toBe("2026-12-18T11:10:43.000Z");
    expect((await cameraImage()).headers.get("last-modified")).toBe(now);
    // The edge keeps it as long as our copies, the observatory's rhythm: at most one read there every 5 minutes.
    expect(ttls).toEqual([CAMERA_EDGE_SECONDS, CAMERA_EDGE_SECONDS]);
    expect(CAMERA_EDGE_SECONDS).toBe(300);
  });

  it("writes how long each read took, to set the delay from the Worker's own times", async () => {
    observatoire();
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await camera(new Cache(new MemoryStore(), () => NOW.getTime()));
    expect(logs.mock.calls.flat()).toContainEqual(expect.stringMatching(/^source ovpf_cameras : image lue en \d+\.\d s$/));
  });
});

describe("the camera's last picture kept in KV, for every data center", () => {
  function dataCenter() {
    const kept = new Map<string, Response>();
    vi.stubGlobal("caches", {
      open: async () => ({
        match: async (k: string) => kept.get(k)?.clone(),
        put: async (k: string, r: Response) => void kept.set(k, r.clone()),
      }),
    });
    return kept;
  }
  /** The scheduled event's read of the camera, at `at`. */
  const scheduledRead = (cache: Cache) =>
    counted(SCHEDULED_BUDGET, async () => {
      scheduled();
      await camera(cache);
    });
  const writes = (store: MemoryStore) => {
    const keys: string[] = [];
    const put = store.put.bind(store);
    vi.spyOn(store, "put").mockImplementation(async (k, e) => (keys.push(k), put(k, e)));
    return keys;
  };

  it("is written by the scheduled event, never by a view", async () => {
    observatoire();
    const parVue = new MemoryStore();
    const vues = writes(parVue);
    await camera(new Cache(parVue, () => NOW.getTime()));
    expect(vues).not.toContain(CAMERA_KV);
    const store = new MemoryStore();
    const keys = writes(store);
    await scheduledRead(new Cache(store, () => NOW.getTime()));
    expect(keys.filter((k) => k === CAMERA_KV)).toHaveLength(1);
  });

  it("is served by the route, at once and with its own time, when the data center keeps none and the observatory is silent", async () => {
    observatoire();
    const store = new MemoryStore();
    await scheduledRead(new Cache(store, () => NOW.getTime()));
    dataCenter();
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => (asked.push(String(input instanceof Request ? input.url : input)), new Promise<Response>(() => {})));
    const at = NOW.getTime() + 3600_000;
    vi.spyOn(Date, "now").mockReturnValue(at);
    const r = await site(new Request(`https://rundata.re${CAMERA_PATH}`), new Cache(store, () => at), () => {}, new Date(at));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("last-modified")).toBe(PRISE);
    expect(r.headers.get("cache-control")).toBe("public, max-age=60");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    // The observatory read once, after the answer, not at each view.
    await site(new Request(`https://rundata.re${CAMERA_PATH}`), new Cache(store, () => at + 1000), () => {}, new Date(at + 1000));
    expect(asked).toEqual([CAMERA.url]);
  });

  it("is the only picture /volcan and volcan_seismes announce while the observatory is silent: none kept, none announced", async () => {
    const t0 = NOW.getTime();
    const later = t0 + 40 * 60_000;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    /** The bulletin and the camera read at t0 (by the scheduled event too, or not), then the observatory silent. */
    const silentAfter = async (byScheduled: boolean) => {
      observatoire();
      const store = new MemoryStore();
      if (byScheduled) await scheduledRead(new Cache(store, () => t0));
      await volcanSeismes(new Cache(store, () => t0), new Date(t0));
      vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
      return body(await volcanSeismes(new Cache(store, () => later), new Date(later))) as VolcanAnswer;
    };
    // Read by views alone: its time kept by the data center, the picture nowhere.
    const a = await silentAfter(false);
    expect(a.bulletin_ovpf?.niveau_alerte).toBe("Vigilance");
    expect(a.cameras_ovpf?.lien).toBeDefined();
    expect(a.cameras_ovpf?.derniere_image).toBeUndefined();
    expect(bulletinSection(a)).not.toContain("<img");
    expect(bulletinSection(a)).not.toContain("dernière image");
    // The link and its words in one paragraph: a card lays out each child on its own row.
    expect(bulletinSection(a)).toMatch(/<div class="card"><p><a href="[^"]+">Les caméras de l&#39;OVPF en direct<\/a> \(sur le site de l'observatoire\)\.<\/p><\/div>/);
    // Read by the scheduled event: the picture kept, announced with its time.
    const b = await silentAfter(true);
    expect(b.cameras_ovpf?.derniere_image?.prise_le).toBe("09/12 07:30 heure de La Réunion");
    expect(bulletinSection(b)).toContain("dernière image de la caméra, du 09/12 à 07:30");
  });

  it("says itself unavailable in the phone's dark theme too", () => {
    expect(CAMERA_ABSENTE_SVG).toMatch(/@media \(prefers-color-scheme:dark\)\{rect\{fill:#14202b\}text\{fill:#f6f2ea\}\}/);
  });
});
