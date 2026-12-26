/**
 * The radar's rain scale, one colour a class of web/pluie-radar.ts (CLASSES), the same on /meteo (web/meteo-carte.ts)
 * and on /carte (web/carte.ts, its legend in web/carte-style.ts): a module of its own, so that the site's sheet reads
 * it without importing a page.
 */
// The radar's rain, class 1 to 8 (web/pluie-radar.ts), one colour a class, opaque, the same in both themes: four blues
// for the light rain, then yellow, two oranges and, for the strongest class alone (more than 32 mm/h), the alerts' red
// (the user, 26/12/2026, after Windy's: « Les couleurs du radar sont plus parlantes »; the four blues going to violet
// before read badly on the satellite and ran into the rain gauges' rose). No green, the satellite's land, nor violet or
// rose, the gauges'. Measured: neighbouring classes at least 14 apart (ΔE, CIELAB) seen with each of the three colour
// blindnesses (Machado 2009), and the drops and the line around the rain, in RAIN_INK (web/meteo-carte.ts), at least 3.5:1 on each class.
export const RAIN_SCALE = ["#bde8ff", "#7cc4f7", "#4596ee", "#3a6ae0", "#fff59a", "#ffbf3a", "#f9751f", "#df253e"];
/** The scale as a legend's gradient, one even step a class, sharp between them (as /meteo's). */
export const RAIN_GRADIENT = `linear-gradient(90deg,${RAIN_SCALE.map((c, n, a) => `${c} ${(n * 100) / a.length}% ${((n + 1) * 100) / a.length}%`).join(",")})`;
