import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 01/01/2027: from 17/03 to 18/05/2027, Citalis's GTFS file runs its ordinary weekday timetable and that of the school
// holidays together: 6 308 departures a day in the holidays for 3 145, 5 288 between them for 3 163.
const SCRIPT = "scripts/build-transit.py";

type Calendar = [number, number, number, number[], number[]];
type Outcome = { cal: Record<string, Calendar>; stop?: string; said: string };

const SCHOOL_ROWS = [
  { start_date: "2027-03-15T23:00:00+00:00", end_date: "2027-03-29T22:00:00+00:00" },
  { start_date: "2027-05-04T22:00:00+00:00", end_date: "2027-05-18T22:00:00+00:00" },
];

/** scripts/build-transit.py `once_a_day` on these calendars, each with its departures' times on one line. */
function build(net: string, cal: Record<string, Calendar>, times: Record<string, number[]>, allowed: Record<string, [string, number]> = {}, rows: object[] = SCHOOL_ROWS): Outcome {
  const code = [
    "import contextlib, importlib.util, io, json, sys",
    "from collections import Counter",
    `spec = importlib.util.spec_from_file_location('transit', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    "net, cal, times, allowed, rows = json.load(sys.stdin)",
    "dep = {s: Counter(('5', '0', 1, t) for t in ts) for s, ts in times.items()}",
    "stop, said = None, io.StringIO()",
    "with contextlib.redirect_stdout(said):",
    "    try: m.once_a_day(net, cal, dep, lambda: m.school_holidays(rows), allowed, 20270101)",
    "    except SystemExit as e: stop = str(e)",
    "print(json.dumps({'cal': cal, 'said': said.getvalue(), **({'stop': stop} if stop else {})}))",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8", input: JSON.stringify([net, cal, times, allowed, rows]) });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

const WEEK = 0b1111100;
const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);
/** The weekdays from a date to another, YYYYMMDD. */
const weekdays = (from: string, to: string) => {
  const out: number[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) out.push(Number(d.toISOString().slice(0, 10).replaceAll("-", "")));
  }
  return out;
};
const HOLIDAYS = [...weekdays("2027-03-17", "2027-03-29"), ...weekdays("2027-05-06", "2027-05-18")];
const TERM = weekdays("2027-03-30", "2027-05-05");

/** As Citalis's file: two parts for each timetable, one part of the holidays' cut out of the term, nothing else. */
const file = (): Record<string, Calendar> => ({
  p: [WEEK, 20270201, 20270704, [], []],
  q: [WEEK, 20270201, 20270704, [], []],
  r: [WEEK, 20270317, 20270518, [], []],
  s: [WEEK, 20270317, 20270518, [], [...TERM]],
});
const TIMES = { p: range(60), q: range(40, 60), r: range(58), s: range(40, 60) };

describe("one weekday timetable a day (scripts/build-transit.py `once_a_day`)", () => {
  it("keeps that of the school holidays in them, and the ordinary one on the other days", () => {
    const { cal, stop } = build("citalis", file(), TIMES);
    expect(stop).toBeUndefined();
    expect([cal.p[4], cal.q[4]]).toEqual([HOLIDAYS, HOLIDAYS]);
    expect([cal.r[4], cal.s[4]]).toEqual([TERM, TERM]);
    expect(Object.values(cal).map((c) => c.slice(0, 4))).toEqual(Object.values(file()).map((c) => c.slice(0, 4)));
  });

  it("changes nothing in a file already right, without reading the school calendar", () => {
    const right = file();
    right.p[4] = [...HOLIDAYS];
    right.q[4] = [...HOLIDAYS];
    right.r[4] = [...TERM];
    expect(build("citalis", right, TIMES, {}, [{}])).toEqual({ cal: right, said: "" });
  });

  it("stops when the days of the file are not the school holidays, or when nothing says which is which", () => {
    const uncut = file();
    uncut.s[4] = [];
    expect(build("citalis", uncut, TIMES).stop).toMatch(/calendrier scolaire : 27 jours, du 20270330 au 20270505/);
    const same = file();
    for (const k of ["r", "s"]) [same[k][1], same[k][2]] = [20270201, 20270704];
    const across = file();
    for (const k of ["r", "s"]) across[k][2] = 20270801;
    expect(build("citalis", across, TIMES).stop).toMatch(/impossible de dire lequel est celui des vacances/);
    // One period for all: one set of services, its departures given twice.
    expect(build("citalis", same, TIMES).stop).toMatch(/départs donnés deux fois/);
  });

  it("stops for any network whose departures are given twice, unless the file is allowed for a time", () => {
    const { stop } = build("carsud", file(), TIMES);
    expect(stop).toMatch(/^carsud: départs donnés deux fois 45 jours, du 20270317 au 20270518 \(98 sur 198 le premier\)/);
    const allowed = build("carsud", file(), TIMES, { carsud: ["fichier signalé au réseau", 20270110] });
    expect(allowed.stop).toBeUndefined();
    expect(allowed.cal).toEqual(file());
    expect(allowed.said).toContain("admis jusqu'au 20270110 : fichier signalé au réseau");
    expect(build("carsud", file(), TIMES, { carsud: ["fichier signalé au réseau", 20261231] }).stop).toMatch(/deux fois/);
    // Days gone: no longer a fault.
    const past: Record<string, Calendar> = { a: [WEEK, 20261201, 20270704, [], []], b: [WEEK, 20261201, 20261231, [], []] };
    expect(build("carsud", past, { a: range(60), b: range(60) })).toEqual({ cal: past, said: "" });
    // A few departures at the same time, two buses together: not a fault.
    expect(build("carsud", { a: file().p, b: file().q }, { a: range(60), b: range(40, 55) })).toEqual({ cal: { a: file().p, b: file().q }, said: "" });
  });
});

const { services } = JSON.parse(readFileSync(new URL("../src/transit/network.json", import.meta.url), "utf8")) as { services: Record<string, Calendar[]> };

describe("Citalis's bundled calendars, from 17/03 to 18/05/2027", () => {
  const running = (ymd: number, weekday: number) =>
    services.citalis.flatMap(([days, first, last, added, removed], i) =>
      !removed.includes(ymd) && (added.includes(ymd) || (first <= ymd && ymd <= last && (days >> (6 - weekday)) & 1)) ? [i] : []);
  it("run one weekday timetable, as in the weeks before, never both", () => {
    const term = running(20270311, 3);
    for (const d of [20270401, 20270429, 20270520]) expect(running(d, 3), String(d)).toEqual(term);
    const holidays = running(20270318, 3);
    for (const d of [20270325, 20270513]) expect(running(d, 3), String(d)).toEqual(holidays);
    expect(holidays.filter((i) => term.includes(i))).toEqual([]);
  });
});
