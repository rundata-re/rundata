import { describe, expect, it } from "vitest";
import type { StationNow } from "../src/web/data.js";
import { rainPill, stationsMap } from "../src/web/meteo-carte.js";

const at = "2026-12-25T15:12:00Z";
const st = (o: Partial<StationNow> & { nom: string }): StationNow => ({
  source: "meteofrance", lon: 55.5, lat: -21.1, altitude_m: 10, time: at, stale: false, ...o,
});

// Météo-France's stations when one of the hour's ten slots of 6 minutes is missing: the rain of the last 6 minutes,
// no hour (providers/meteofrance.ts, rainHour). MétéoR-OI's amateur stations always have their hour.
const GILLOT = st({ nom: "Saint-Denis Gillot (aéroport)", id: "97418110", lon: 55.528667, lat: -20.892167, altitude_m: 8, temperature: 26.1, vent: 14, direction: 90, pluie_6min: 0 });
const PLAINE = st({ nom: "Plaine des Cafres", id: "97422440", lon: 55.572833, lat: -21.209167, altitude_m: 1560, temperature: 16.8, pluie_6min: 0.4 });
const BELOUVE = st({ nom: "Bélouve", id: "97421260", lon: 55.5365, lat: -21.060833, altitude_m: 1500, pluie_6min: 0 });
const AMATEUR = st({ nom: "Le Tampon (MétéoR-OI)", source: "meteor_oi", id: "mor1", lon: 55.51, lat: -21.27, altitude_m: 600, temperature: 21, pluie_1h: 1.2, amateur: true });
const AMATEUR2 = st({ nom: "Saint-Leu (MétéoR-OI)", source: "meteor_oi", id: "mor2", lon: 55.29, lat: -21.17, altitude_m: 40, temperature: 27, pluie_1h: 0, amateur: true });

const tab = (h: string) => h.includes('<input type="radio" name="wxl" id="wxl-p"><label for="wxl-p">Pluie</label>');
const radar = (h: string) => /<foreignObject class="l-p"[^>]*><div class="vt"><canvas class="voile" data-pluie=/.test(h);
const legend = (h: string) => /<span class="lg lg-p"><span class="lg-now">(.*?)<\/span> <span class="rj-lg">/.exec(h)?.[1] ?? "";

describe("the rain's tab of /meteo's map", () => {
  it("stays, radar and official gauges with it, when every official gauge misses its full hour and the amateur ones have theirs", () => {
    const h = stationsMap([GILLOT, PLAINE, BELOUVE, AMATEUR, AMATEUR2]);
    expect(tab(h)).toBe(true);
    expect(radar(h)).toBe(true);
    // The official gauges shown, each said over its 6 minutes, never as an hour.
    expect(h).toContain('data-tvp="0,4\u202fmm ces 6 dernières minutes"');
    // Gillot and Bélouve, each twice: in the official stations' group and in the one laid out with the amateur stations.
    expect(h.match(/data-tvp="pas de pluie mesurée ces 6 dernières minutes"/g)).toHaveLength(4);
    expect(h).not.toContain("mm en 1\u202fh");
    expect(legend(h)).toContain("3 pluviomètres, pluie des 6 dernières minutes seulement");
    expect(h).toContain('id="wx-rd" checked> Radar');
  });

  it("draws an official gauge without its hour apart in an hourly map, and says so", () => {
    const hourly = st({ nom: "Cilaos", id: "97424410", lon: 55.47, lat: -21.13, altitude_m: 1197, pluie_1h: 3.2 });
    const h = stationsMap([hourly, PLAINE, AMATEUR]);
    expect(h).toContain('data-tvp="3,2\u202fmm en 1\u202fh"');
    expect(h).toContain('data-tvp="0,4\u202fmm ces 6 dernières minutes (heure incomplète)"');
    // A neutral grey dot, its figure not drawn, never sized beside the hours.
    expect(h).toContain('data-pt="p:9:7d93a8"');
    expect(legend(h)).toContain("Point gris : 1 pluviomètre sans l'heure complète, avec la pluie des 6 dernières minutes.");
  });

  it("stays with the radar alone when no gauge has a measure, and says so", () => {
    const h = stationsMap([st({ ...GILLOT, pluie_6min: undefined }), st({ ...PLAINE, pluie_6min: undefined })]);
    expect(tab(h)).toBe(true);
    expect(radar(h)).toBe(true);
    expect(legend(h)).toMatch(/^Pluviomètres sans mesure le 25\/12 à 19:12\. /);
    expect(legend(h)).not.toContain("Point blanc");
  });

  it("says the 6 last minutes in the station list's pill", () => {
    // It goes to the line after its comma, the drop and the figure together; with the hour, as before.
    expect(rainPill(PLAINE)).toMatch(/^<span class="pl wet six" [^>]*><span aria-hidden="true"><span class="nw"><svg class="dr"[^]*?<\/svg>0,4\u202fmm,<\/span> 6 dernières minutes<\/span>/);
    expect(rainPill(PLAINE)).toContain('title="0,4\u202fmm de pluie ces 6 dernières minutes"');
    expect(rainPill(st({ nom: "x", pluie_1h: 2 }))).toMatch(/^<span class="pl wet" [^>]*><span aria-hidden="true"><svg class="dr"[^]*?<\/svg>2\u202fmm<\/span>/);
  });
});
