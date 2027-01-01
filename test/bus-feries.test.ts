import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 01/01/2027: Citalis's GTFS file adds its Sunday services on the public holidays without taking out those of the week, so
// that the site gave 3 954 trips that day for 809 on a Sunday (line 5, one way: 92 departures from 05:04 for 20 from 06:30).
const SCRIPT = "scripts/build-transit.py";

/** What scripts/build-transit.py makes of these calendars: [dates changed, calendars]. */
function asSunday(calendars: unknown[]): [number[], unknown[]] {
  const code = [
    "import importlib.util, json",
    `spec = importlib.util.spec_from_file_location('transit', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    `c = json.loads(${JSON.stringify(JSON.stringify(calendars))})`,
    "print(json.dumps([m.holiday_as_sunday(c), c]))",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

const SUNDAY = 0b0000001;
const WEEK = 0b1111100;
const SATURDAY = 0b0000010;
const EVERY_DAY = 0b1111111;

describe("a public holiday in a network's file (scripts/build-transit.py `holiday_as_sunday`)", () => {
  it("runs its Sunday services alone, where the file adds them", () => {
    const [dates, [, week, saturday, daily]] = asSunday([
      [SUNDAY, 20261221, 20270704, [20270101, 20270501], []],
      [WEEK, 20261221, 20270704, [], []],
      [SATURDAY, 20261221, 20270704, [], [20270501]],
      [EVERY_DAY, 20261221, 20270704, [], []],
    ]);
    // Friday 01/01 taken out of the week; Saturday 01/05 was out of the Saturdays already; a daily service runs on.
    expect(dates).toEqual([20270101]);
    expect(week).toEqual([WEEK, 20261221, 20270704, [], [20270101]]);
    expect(saturday).toEqual([SATURDAY, 20261221, 20270704, [], [20270501]]);
    expect(daily).toEqual([EVERY_DAY, 20261221, 20270704, [], []]);
  });

  it("leaves a service the file adds that day, and a Sunday service added on a Sunday", () => {
    const calendars = [
      [SUNDAY, 20270201, 20270704, [20270101, 20270103], []],
      [WEEK, 20261221, 20270704, [20270101], []],
    ];
    expect(asSunday(calendars)).toEqual([[], calendars]);
  });
});

type Service = [number, number, number, number[], number[]];
const { services } = JSON.parse(readFileSync(new URL("../src/transit/network.json", import.meta.url), "utf8")) as { services: Record<string, Service[]> };

describe("the bundled calendars of the networks", () => {
  /** The services of a network running on a day, weekday 0 on Monday. */
  const running = (net: string, ymd: number, weekday: number) =>
    services[net].flatMap(([days, first, last, added, removed], i) =>
      !removed.includes(ymd) && (added.includes(ymd) || (first <= ymd && ymd <= last && (days >> (6 - weekday)) & 1)) ? [i] : []);
  const sundays = running("citalis", 20270103, 6);

  it("give Citalis's Sunday services alone on each public holiday its file knows", () => {
    expect(sundays).toEqual([4, 15]);
    for (const [ymd, weekday] of [[20270101, 4], [20270329, 0], [20270501, 5], [20270506, 3], [20270508, 5], [20270517, 0]])
      expect(running("citalis", ymd, weekday), String(ymd)).toEqual(sundays);
  });

  it("leave Citalis's ordinary days as they were", () => {
    expect(running("citalis", 20270108, 4)).toEqual([8, 10, 16]);
    expect(running("citalis", 20270109, 5)).toEqual([3, 14]);
  });
});
