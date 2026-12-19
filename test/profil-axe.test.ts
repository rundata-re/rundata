import { describe, expect, it } from "vitest";
import { profile, PROFILE_AXIS_PX } from "../src/web/map.js";
import { CSS } from "../src/web/style.js";

/** A trace of `km` kilometres climbing then going down, `n` points. */
const trace = (km: number, n = 200) => Array.from({ length: n }, (_, i) => ({ km: (i / (n - 1)) * km, ele: 1200 + 900 * Math.sin((i / (n - 1)) * Math.PI) }));

/** The axis labels of the distance row: text, x, anchor. */
const row = (svg: string) =>
  [...svg.matchAll(/<text class="ax" x="([\d.]+)" y="([\d.]+)" text-anchor="(\w+)">([^<]*)<\/text>/g)]
    .filter((m) => m[2] === "192")
    .map((m) => ({ x: +m[1], anchor: m[3], text: m[4] }));

/** Its box at the phone's size, generously: a digit 0.62 em, a comma 0.32 em, « km » 1.5 em. */
const box = (l: { x: number; anchor: string; text: string }) => {
  const w = (l.text === "km" ? 1.5 : [...l.text].reduce((s, c) => s + (c === "," ? 0.32 : 0.62), 0)) * PROFILE_AXIS_PX;
  return l.anchor === "end" ? [l.x - w, l.x] : [l.x - w / 2, l.x + w / 2];
};

describe("the altitude profile's distance axis", () => {
  // 6,1 km put its « 6 » under « km » (a trail page on a phone); 141 km its « 140 »; the others around them.
  for (const km of [0.8, 3.2, 6.14, 9.9, 12, 19.5, 24, 41, 141.26]) {
    it(`never lets a tick reach the unit nor the edge, ${km} km`, () => {
      const labels = row(profile(trace(km), "Profil"));
      const unit = labels.find((l) => l.text === "km")!;
      const ticks = labels.filter((l) => l !== unit);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks[0].text).toBe("0");
      const [unitLeft, unitRight] = box(unit);
      expect(unitRight).toBeLessThanOrEqual(640);
      for (const t of ticks) {
        const [left, right] = box(t);
        expect(left, t.text).toBeGreaterThanOrEqual(0);
        expect(right, t.text).toBeLessThan(unitLeft);
      }
    });
  }

  it("keeps every tick that does not reach it", () => {
    expect(row(profile(trace(6.14), "Profil")).map((l) => l.text)).toEqual(["0", "1", "2", "3", "4", "5", "km"]);
    expect(row(profile(trace(7.8), "Profil")).map((l) => l.text)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "km"]);
  });

  it("is drawn larger on a phone, where the profile shows at about half its size", () => {
    expect(CSS).toContain(`@media (max-width:30rem){.profile .ax{font-size:${PROFILE_AXIS_PX}px}}`);
  });
});
