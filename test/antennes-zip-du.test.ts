import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * scripts/build-antennes.py reads the day of the ANFR's newest zip in its name. On 10/12/2026 the weekly zip of the mobile
 * networks lost the end of its name (« observatoireod-20261210.zip » after
 * « observatoireod-20261022-observatoire-2g-3g-4g-5g.zip ») and the Monday check stopped without a day. The day is the
 * eight digits of the file name, else of the title, else the day the file was last changed.
 */
const SCRIPT = "scripts/build-antennes.py";

function pick(meta: string, title?: string): { status: number; out: string } {
  const code = [
    "import importlib.util",
    `spec = importlib.util.spec_from_file_location('antennes', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    `print(m.pick(${meta}${title ? `, '${title}'` : ""}))`,
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8" });
  if (r.error) throw r.error;
  return { status: r.status ?? -1, out: r.stdout + r.stderr };
}

const zip = (url: string, title: string, changed: string) =>
  `{'format': 'zip', 'url': 'https://static.example/${url}', 'title': '${title}', 'last_modified': '${changed}T09:12:00'}`;

describe("the day of the ANFR's newest zip", () => {
  it("is read in the old name of the mobile networks' file", () => {
    const r = pick(`{'resources': [
      ${zip("observatoireod-20261015-observatoire-2g-3g-4g-5g.zip", "observatoireod-20261015-observatoire-2g-3g-4g-5g.zip", "2026-10-16")},
      ${zip("observatoireod-20261022-observatoire-2g-3g-4g-5g.zip", "observatoireod-20261022-observatoire-2g-3g-4g-5g.zip", "2026-10-23")}]}`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("('https://static.example/observatoireod-20261022-observatoire-2g-3g-4g-5g.zip', '2026-10-22')");
  });

  it("is read in the new, shorter name", () => {
    const r = pick(`{'resources': [
      ${zip("observatoireod-20261203-observatoire-2g-3g-4g-5g.zip", "observatoireod-20261203-observatoire-2g-3g-4g-5g.zip", "2026-12-04")},
      ${zip("observatoireod-20261210.zip", "observatoireod-20261210-observatoire-2g-3g-4g-5g.zip", "2026-12-11")}]}`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("('https://static.example/observatoireod-20261210.zip', '2026-12-10')");
  });

  it("is read in the title when the file name has none, then in the day it was changed", () => {
    expect(pick(`{'resources': [${zip("observatoire.zip", "observatoireod-20261210-observatoire-2g-3g-4g-5g.zip", "2026-12-11")}]}`).out)
      .toContain("'2026-12-10')");
    expect(pick(`{'resources': [${zip("observatoire.zip", "Observatoire", "2026-12-11")}]}`).out).toContain("'2026-12-11')");
  });

  it("is read in the monthly name of the stations, among the zips whose title has the word", () => {
    const r = pick(`{'resources': [
      ${zip("20261130-export-etalab-data.zip", "Tables supports, antennes, emetteurs, bandes", "2026-12-02")},
      ${zip("20261130-export-etalab-ref.zip", "Tables de référence", "2026-12-03")}]}`, "Tables supports");
    expect(r.status).toBe(0);
    expect(r.out).toContain("('https://static.example/20261130-export-etalab-data.zip', '2026-11-30')");
  });
});
