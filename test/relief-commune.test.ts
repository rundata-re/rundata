import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import island from "../src/places/island.json" with { type: "json" };
import { enfantsCommunePage } from "../src/web/enfants.js";
import { cadreRelief, FONDS_SCRIPT, H, mapCredit, RELIEF_COMMUNE_ECART, RELIEF_COMMUNE_PX, RELIEF_FIN, RELIEF_FIN_N, RELIEF_PATH, RELIEF_PX, reliefCommunePath, W } from "../src/web/map.js";
import { PAGES } from "../src/web/places.js";
import relief from "../src/web/relief.json" with { type: "json" };

const NOW = new Date("2026-12-26T08:00:00Z");
const pages = island.paths.map((p) => ({ nom: p.nom, html: enfantsCommunePage("https://rundata.re", PAGES.find((g) => g.commune && g.nom === p.nom)!, null, NOW) }));
const map = (html: string) => /<svg id="ecm"[^>]*>[\s\S]*?<\/svg>/.exec(html)![0];

describe("a commune's map takes its own cut of the finer relief", () => {
  it("on every commune's children's page, in place of the island's relief, its file named in the page", () => {
    expect(pages).toHaveLength(24);
    for (const { nom, html } of pages) {
      const svg = map(html);
      const c = (relief.communes.cadres as Record<string, number[]>)[nom];
      // The two images, the island's (dimmed) and the commune's (clear), the same file: one request.
      expect(svg.match(/<image data-relief-commune /g), nom).toHaveLength(2);
      expect(svg).toContain(`x="${c[0]}" y="${c[1]}" width="${c[2]}" height="${c[3]}" preserveAspectRatio="none" clip-path="url(#isl-clip)" href="${reliefCommunePath(nom)}"`);
      expect(svg, nom).not.toContain(RELIEF_PATH);
      expect(svg).not.toContain("<image data-relief ");
      expect(svg).toContain(`data-rpx="${Math.round((c[4] / c[2]) * 100) / 100}"`);
      // The map's frame within the cut, the island's edge aside.
      const box = /data-box="([^"]+)"/.exec(svg)![1].split(" ").map(Number);
      expect(Math.max(0, box[0]), nom).toBeGreaterThanOrEqual(c[0] - 0.01);
      expect(Math.min(W, box[0] + box[2]), nom).toBeLessThanOrEqual(c[0] + c[2] + 0.01);
      // The relief's credit still said.
      expect(mapCredit(html), nom).toContain("IGN");
    }
  });

  it("is cut from the same frame as the map, at most RELIEF_COMMUNE_PX wide, never finer than the finer relief", () => {
    for (const [nom, c] of Object.entries(relief.communes.cadres as Record<string, number[]>)) {
      expect(c[4], nom).toBeLessThanOrEqual(RELIEF_COMMUNE_PX);
      expect(c[4] / c[2], nom).toBeLessThanOrEqual((RELIEF_PX * RELIEF_FIN_N) / W + 0.01);
      expect(c[0] >= 0 && c[1] >= 0 && c[0] + c[2] <= W && c[1] + c[3] <= H, nom).toBe(true);
    }
    // A frame past the island's edge is kept within it; its margin, a twentieth of its width, on the other sides.
    expect(cadreRelief([-10, 500, 200, 150]).slice(0, 4)).toEqual([0, 490, 200, 170]);
  });

  it("has its 24 files in public/, of this set only, each lighter than the island's picture and a fine tile together", () => {
    const names = readdirSync(new URL("../public/", import.meta.url)).filter((f) => f.startsWith("relief-commune-"));
    expect(names.sort()).toEqual(island.paths.map((p) => reliefCommunePath(p.nom).slice(1)).sort());
    for (const f of names) expect(statSync(new URL(`../public/${f}`, import.meta.url)).size, f).toBeLessThanOrEqual(220 * 1024);
  });

  it("is enough for a computer's screen of density 1: no finer tile over it, on any commune", () => {
    // The map's width on a screen 1 280 px wide, measured in Chromium: 1 102 px. Over that, the tiles come when the
    // screen asks more than RELIEF_COMMUNE_ECART times the cut's pixels per unit (FONDS_SCRIPT).
    for (const { nom, html } of pages) {
      const svg = map(html);
      const rp = Number(/data-rpx="([\d.]+)"/.exec(svg)![1]);
      const vw = Number(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+)/.exec(svg)![1]);
      if (rp < (RELIEF_PX * RELIEF_FIN_N) / W) expect(1102 / vw, nom).toBeLessThanOrEqual(rp * RELIEF_COMMUNE_ECART);
    }
  });

  it("keeps the finer tiles for a screen that needs more pixels than the cut has, and none when the cut is as fine", () => {
    expect(FONDS_SCRIPT).toContain(`,RP=${(RELIEF_PX * RELIEF_FIN_N) / W};`);
    expect(FONDS_SCRIPT).toContain("const rp=+svg.dataset.rpx;if(cur||!rg||(rp?rp>=RP||(svg.clientWidth||svg.getBoundingClientRect().width)*(devicePixelRatio||1)/v.width<=rp*1.2:W/v.width<RZ))return;");
    expect(FONDS_SCRIPT).toContain('im.setAttribute("href",RF+id+".webp")');
    expect(RELIEF_FIN).toBe(`/relief-fin-${relief.fin}-`);
  });
});
