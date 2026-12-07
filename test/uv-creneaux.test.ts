import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as uv from "../src/providers/uv.js";
import { uvPrevuBlock } from "../src/tools/meteo.js";
import { placePage } from "../src/web/lieu-page.js";
import { CSS } from "../src/web/style.js";
import { pageOf } from "../src/web/places.js";

// Avis n° 32 (07/12/2026): « Indice UV actuel et horaire absent des données météo de Saint-Pierre ». The UV index of
// each hour, CAMS's FORECAST: by 3-hour step in prevision_meteo and on the place pages, and for the hour under way in
// meteo_actuelle, which sends to prevision_meteo for the rest.
const cells = uv.parse(JSON.parse(readFileSync(new URL("./fixtures/cams_uv.json", import.meta.url), "utf8")));
const SAINT_PIERRE = { lon: 55.478, lat: -21.339 };

describe("the UV index of each hour", () => {
  it("is kept by local date and hour, rounded like the day's highest, and the day's highest is the highest of its hours", () => {
    const c = uv.at(cells, SAINT_PIERRE.lon, SAINT_PIERRE.lat)!;
    const day = Object.keys(c.max)[0];
    const hours = Array.from({ length: 24 }, (_, h) => c.heures![uv.hourKey(day, h)]);
    expect(hours.every((v) => Number.isInteger(v))).toBe(true);
    expect(Math.max(...hours)).toBe(c.max[day]);
    // Night: 0.
    expect(c.heures![uv.hourKey(day, 2)]).toBe(0);
    expect(uv.hoursMax(c, [uv.hourKey(day, 12), uv.hourKey(day, 13), uv.hourKey(day, 14)])).toBe(
      Math.max(c.heures![uv.hourKey(day, 12)], c.heures![uv.hourKey(day, 13)], c.heures![uv.hourKey(day, 14)]),
    );
    // An hour the copy does not have, or a copy kept from before the hours: nothing, never a 0.
    expect(uv.hoursMax(c, [uv.hourKey("2030-01-01", 12)])).toBeUndefined();
    expect(uv.hoursMax({ lat: c.lat, lon: c.lon, max: c.max }, [uv.hourKey(day, 12)])).toBeUndefined();
  });
});

describe("meteo_actuelle's UV index", () => {
  it("is the forecast of the hour under way, said a forecast, with the way to the 3-hour steps", () => {
    // 22/10 at 12:40 in La Réunion.
    const b = uvPrevuBlock(cells, SAINT_PIERRE.lon, SAINT_PIERRE.lat, new Date("2026-10-22T08:40:00Z"))!;
    const c = uv.at(cells, SAINT_PIERRE.lon, SAINT_PIERRE.lat)!;
    const v = c.heures!["2026-10-22T12"];
    expect(v).toBeGreaterThan(5);
    expect(b).toEqual({
      nature: "prevision",
      heure: "12 h",
      valeur: `${v} (${uv.level(v)})`,
      source: "Copernicus CAMS",
      resume: `Indice UV : aucune de ces stations ne le mesure ; PRÉVISION du service européen Copernicus (CAMS) pour 12 h : ${v} (${uv.level(v)}). ` +
        "Par créneau de 3 h et le maximum du jour : outil prevision_meteo.",
    });
    // Out of the forecast's days: nothing.
    expect(uvPrevuBlock(cells, SAINT_PIERRE.lon, SAINT_PIERRE.lat, new Date("2030-01-01T08:00:00Z"))).toBeUndefined();
  });
});

describe("a place page's forecast", () => {
  const NOW = new Date("2026-10-24T05:42:00Z");
  const prevision = {
    resume: "",
    jours: [
      { jour: "samedi 24/10", temperature_min: "22 °C", temperature_max: "29 °C", indice_uv_max: "11 (extrême)" },
      { jour: "dimanche 25/10", temperature_min: "21 °C", temperature_max: "28 °C", indice_uv_max: "10 (très élevé)" },
    ],
    pas_de_3h: [
      { heures: "samedi 24/10 9 h–12 h", indice_uv: "9 (très élevé)" },
      { heures: "samedi 24/10 12 h–15 h", indice_uv: "11 (extrême)" },
      { heures: "samedi 24/10 15 h–18 h", indice_uv: "4 (modéré)" },
      { heures: "samedi 24/10 18 h–21 h" },
      { heures: "dimanche 25/10 6 h–9 h", indice_uv: "2 (faible)" },
    ],
    avertissements: [],
    sources: [],
  };
  const html = placePage("https://rundata.re", pageOf("saint-pierre")!, { value: { prevision }, fetchedAt: NOW, stale: false } as never, NOW);

  it("gives each day's UV index by 3-hour step, under its highest, each step held to its value", () => {
    // Today from the step under way; 18 h–21 h has no index (below 1).
    expect(html).toContain(
      '<p>UV : 11 (extrême)</p><p class="uvh">Par 3\u00a0h : <span>9\u00a0h–12\u00a0h\u00a0: 9</span>\u00a0; <span>12\u00a0h–15\u00a0h\u00a0: 11</span>\u00a0; <span>15\u00a0h–18\u00a0h\u00a0: 4</span></p>',
    );
    expect(CSS).toContain(".day p.uvh span{white-space:nowrap}");
  });

  it("gives no line for a day whose steps stop before 15 h–18 h: the next 24 h end partway through tomorrow", () => {
    const sunday = html.slice(html.indexOf("<h3>dimanche 25/10</h3>"));
    expect(sunday.slice(0, sunday.indexOf("</li>"))).toContain("<p>UV : 10 (très élevé)</p>");
    expect(sunday.slice(0, sunday.indexOf("</li>"))).not.toContain('class="uvh"');
    // The same day with its four day steps read: its line.
    const full = placePage("https://rundata.re", pageOf("saint-pierre")!, { value: { prevision: { ...prevision, pas_de_3h: [
      ...prevision.pas_de_3h,
      { heures: "dimanche 25/10 9\u00a0h–12\u00a0h", indice_uv: "8 (très élevé)" },
      { heures: "dimanche 25/10 12\u00a0h–15\u00a0h", indice_uv: "10 (très élevé)" },
      { heures: "dimanche 25/10 15\u00a0h–18\u00a0h", indice_uv: "4 (modéré)" },
    ] } }, fetchedAt: NOW, stale: false } as never, NOW);
    expect(full).toContain(
      '<p>UV : 10 (très élevé)</p><p class="uvh">Par 3\u00a0h : <span>6\u00a0h–9\u00a0h\u00a0: 2</span>\u00a0; <span>9\u00a0h–12\u00a0h\u00a0: 8</span>\u00a0; <span>12\u00a0h–15\u00a0h\u00a0: 10</span>\u00a0; <span>15\u00a0h–18\u00a0h\u00a0: 4</span></p>',
    );
  });

  it("gives no line once today's peak is past: at 16:00, the steps left are below the day's highest", () => {
    const at16 = placePage("https://rundata.re", pageOf("saint-pierre")!, { value: { prevision: { ...prevision, pas_de_3h: [
      { heures: "samedi 24/10 15\u00a0h–18\u00a0h", indice_uv: "4 (modéré)" },
      { heures: "samedi 24/10 18\u00a0h–21\u00a0h" },
      { heures: "dimanche 25/10 6\u00a0h–9\u00a0h", indice_uv: "2 (faible)" },
    ] } }, fetchedAt: NOW, stale: false } as never, NOW);
    expect(at16).toContain("<p>UV : 11 (extrême)</p>");
    expect(at16).not.toContain('class="uvh"');
  });

  it("says nothing more for a copy kept from before the steps", () => {
    const old = placePage("https://rundata.re", pageOf("saint-pierre")!, { value: { prevision: { ...prevision, pas_de_3h: undefined } }, fetchedAt: NOW, stale: false } as never, NOW);
    expect(old).toContain("<p>UV : 11 (extrême)</p>");
    expect(old).not.toContain('class="uvh"');
  });
});
