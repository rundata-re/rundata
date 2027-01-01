import { describe, expect, it } from "vitest";
import { everyMin } from "../src/tools/transports.js";

/** A departure every `seconds`, from 06:00. */
const chaque = (seconds: number, departures = 31) => everyMin(21600, 21600 + seconds * (departures - 1), departures);

describe("how often a line leaves, « environ toutes les N min »", () => {
  it("is to the minute under 5 min, never 0: the cable car's 180 departures in 3 hours", () => {
    expect(everyMin(21600, 21600 + 179 * 60, 180)).toBe(1);
    expect([20, 60, 120, 150, 240, 269].map((s) => chaque(s))).toEqual([1, 1, 2, 3, 4, 4]);
  });

  it("is to the nearest 5 min from there, as before", () => {
    expect([4.5, 5, 7, 7.5, 12, 13, 20, 58].map((min) => chaque(min * 60))).toEqual([5, 5, 5, 10, 10, 15, 20, 60]);
  });
});
