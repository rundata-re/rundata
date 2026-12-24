import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jourEnLettres } from "../src/geo.js";
import { dayOf } from "../src/web/domains.js";

const RE = { timeZone: "Indian/Reunion" } as const;

describe("jourEnLettres: the first of a month said « 1er »", () => {
  it("says « 1er » for the first, whatever the format", () => {
    const jour = new Date("2027-01-01T08:00:00Z");
    expect(jourEnLettres(jour, { ...RE, weekday: "long", day: "numeric", month: "long", year: "numeric" })).toBe("vendredi 1er janvier 2027");
    expect(jourEnLettres(jour, { ...RE, day: "numeric", month: "long" })).toBe("1er janvier");
    expect(jourEnLettres(jour, new Intl.DateTimeFormat("fr-FR", { ...RE, weekday: "long", day: "numeric", month: "long" }))).toBe("vendredi 1er janvier");
  });

  it("leaves the other days as Intl writes them: « 11 novembre », « 21 mai », « 31 janvier »", () => {
    for (const [iso, said] of [["2026-11-11", "11 novembre"], ["2027-05-21", "21 mai"], ["2027-01-31", "31 janvier"]]) {
      expect(jourEnLettres(new Date(`${iso}T08:00:00Z`), { ...RE, day: "numeric", month: "long" })).toBe(said);
    }
  });

  it("is what the pages' dates say: « 1er novembre 2026 »", () => {
    expect(dayOf("2026-11-01T10:00:00+04:00")).toBe("1er novembre 2026");
  });

  it("is the one way a day and its month are written in long form", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts")) files.push(p);
      }
    };
    walk("src");
    const raw = files.flatMap((p) =>
      readFileSync(p, "utf8").split("\n").map((line, i) => ({ p, i, line })).filter(({ line }) =>
        /toLocaleDateString\("fr-FR", \{[^}]*day: "numeric"[^}]*month: "long"/.test(line) && !line.includes("jourEnLettres(")));
    expect(raw.map(({ p, i }) => `${p}:${i + 1}`)).toEqual([]);
    // The two formats made once and kept are said through it too.
    for (const p of ["src/nouveautes.ts", "src/tools/resume.ts"]) {
      expect(readFileSync(p, "utf8")).not.toMatch(/DAY_FR\.format\(/);
    }
  });
});
