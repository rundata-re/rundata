import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as meteofrance from "../src/providers/meteofrance.js";
import type { HourlyRain } from "../src/providers/meteofrance.js";
import { meteoActuelle } from "../src/tools/meteo.js";
import { phrases } from "../src/tools/format.js";
import { CONVENTION, hierPartiel, recentRainBlock } from "../src/tools/pluie-recente.js";
import type { Fit } from "../src/tools/representativeness.js";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";
import { meteoFrance } from "./contexte.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

// The hourly package of 25/10/2026, read at 12:57 Réunion time: its newest hour ends at 08:00Z, 12 h in Réunion.
const NOW = new Date("2026-10-25T08:57:00Z");
const HOURLY = meteofrance.parseHourly(fixture("meteofrance_horaire.csv"), NOW.getTime());
const SLOT = 6 * 60_000;
const near: Fit = { distance_km: 1.2, direction: "SO", ecart_altitude_m: -17, versant: "sud", pertinence: "bonne", avertissements: [], score: 1 };

/** The recorded 6-minute slot copied over 08:06 to 08:54 (12:06 to 12:54 in Réunion), with `rain` at Saint-Joseph. */
async function cache(rain: Record<string, number> = {}, metar?: string, clock = NOW, hourly = true, rr: HourlyRain["rr"] = {}) {
  const store = new MemoryStore();
  const at = NOW.getTime();
  const rows = meteofrance.parseCsv(fixture("meteofrance_6min.csv"));
  const entries: Record<string, { value: unknown; fetchedAt: number }> = hourly ? { horaire: { value: { ...HOURLY, rr: { ...HOURLY.rr, ...rr } }, fetchedAt: at } } : {};
  for (let t = Date.parse("2026-10-25T08:06:00Z"); t <= Date.parse("2026-10-25T08:54:00Z"); t += SLOT) {
    const time = iso(t);
    entries[time] = { value: rows.map((r) => ({ ...r, time, rr_per: r.rr_per == null ? null : r.id === "97412384" ? rain[time] ?? 0 : 0 })), fetchedAt: at };
  }
  entries[iso(Date.parse("2026-10-25T09:00:00Z"))] = { value: [], fetchedAt: at };
  await store.put("meteofrance:6min", { value: entries, fetchedAt: at });
  const metars = metar
    ? [{ icaoId: "FMEP", obsTime: Date.parse("2026-10-25T08:30:00Z") / 1000, reportTime: "2026-10-25T08:30:00.000Z", temp: 24, dewp: 21, wdir: 130, wspd: 17, altim: 1018, metarType: "METAR", rawOb: metar, lat: -21.32, lon: 55.425, elev: 21, name: "St Pierre/Pierrefonds", cover: "BKN", clouds: [] }]
    : [];
  await store.put("metar", { value: metars, fetchedAt: at });
  return new Cache(store, () => clock.getTime());
}

describe("the rain of the last hours", () => {
  let calls = 0;
  beforeEach(() => {
    calls = 0;
    meteoFrance({ token: "test" });
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).includes("/paquet/horaire")) calls++;
      throw new Error("no network in tests");
    });
  });
  afterEach(() => {
    meteoFrance({});
    vi.unstubAllGlobals();
  });

  it("reads only the last 24 hours of the hourly package, the airports' -0.1 as no rain", () => {
    expect(HOURLY.end).toBe("2026-10-25T08:00:00Z");
    expect(Object.keys(HOURLY.rr).sort()).toEqual(["97412356", "97412384", "97416463", "97418110", "97422440", "97424410"]);
    for (const hours of Object.values(HOURLY.rr)) expect(hours).toHaveLength(meteofrance.HOURS_KEPT);
    // La Crête: 2.6 mm in the hour ending at 08:00Z, 9.1 in the one before.
    expect(HOURLY.rr["97412356"].slice(0, 3)).toEqual([2.6, 9.1, 0.6]);
    expect(Math.min(...HOURLY.rr["97418110"].map((v) => v ?? 0))).toBe(0);
    // Before 08:00Z is published, the newest hour is 07:00Z.
    expect(meteofrance.parseHourly(fixture("meteofrance_horaire.csv"), Date.parse("2026-10-25T07:59:00Z")).end).toBe("2026-10-25T07:00:00Z");
  });

  it("writes each hour from its start to its end, Réunion time: Météo-France dates an hour's rain by its end", () => {
    const rain = { hourly: HOURLY, slots: () => [] };
    const b = recentRainBlock(rain, { id: "97412356", nom: "La Crête", fit: near }, "Saint-Joseph", NOW, false)!;
    // The value dated 08:00Z (12 h in Réunion) is the rain from 11 h to 12 h.
    expect(Object.entries(b.par_heure).slice(0, 3)).toEqual([["11:00–12:00", 2.6], ["10:00–11:00", 9.1], ["09:00–10:00", 0.6]]);
    // The unit once for the hours.
    expect(b.unite).toBe("mm");
    expect(b.convention).toBe(CONVENTION);
    expect(b.derniere_pluie).toBe("aujourd'hui entre 11:00 et 12:00");
    // Midnight to noon: 2.6 + 9.1 + 0.6 (the 0.2 of yesterday 20 h–21 h left out).
    expect(b.cumul_depuis_minuit).toBe("12,3 mm de 00:00 à 12:00");
    // Twelve hours, the dry ones in a row in one line: 00:00 to 09:00.
    expect(Object.keys(b.par_heure)).toHaveLength(4);
    expect(Object.entries(b.par_heure).at(-1)).toEqual(["00:00–09:00", 0]);
  });

  it("says the hours not read when the hourly package is stuck on an old copy, never as the hour under way", () => {
    // 17:30 in Réunion, the hourly copy still ending at 12 h, the slots kept from 16 h 30 to 17 h 24, dry.
    const now = new Date("2026-10-25T13:30:00Z");
    const slots = Array.from({ length: 9 }, (_, k) => ({ time: iso(Date.parse("2026-10-25T13:24:00Z") - k * SLOT), rr: 0 }));
    const b = recentRainBlock({ hourly: HOURLY, slots: () => slots }, { id: "97412356", nom: "La Crête", fit: near }, "Saint-Joseph", now, false)!;
    expect(Object.entries(b.par_heure).slice(0, 3)).toEqual([
      ["16:30–17:24", 0],
      ["12:00–16:30", "non lue (la lecture de rundata.re n'a pas abouti)"],
      ["11:00–12:00", 2.6],
    ]);
    // The last measures read named, never as the hour under way.
    expect(b.dernieres_mesures_lues).toBe("16:30–17:24, toutes les 6 minutes");
    expect(b).not.toHaveProperty("heure_en_cours");
    // The last rain read is before the hours not read: it may have rained since.
    expect(b.derniere_pluie).toBe("aujourd'hui entre 11:00 et 12:00 (de 12:00 à 16:30, non lue : il a pu pleuvoir pendant ce temps)");
    // Rain measured after them is the last rain: said as it is.
    const wet = slots.map((x, k) => (k === 2 ? { ...x, rr: 0.2 } : x));
    expect(recentRainBlock({ hourly: HOURLY, slots: () => wet }, { id: "97412356", nom: "La Crête", fit: near }, "Saint-Joseph", now, false)!.derniere_pluie).toBe("aujourd'hui entre 17:06 et 17:12");
    // Midnight to 17 h 24 with four hours and a half not read: a floor.
    expect(b.cumul_depuis_minuit).toBe("au moins 12,3 mm de 00:00 à 17:24");
    // Dry in every hour read: not « since yesterday », the hours between were not read.
    const dry = { ...HOURLY, rr: { ...HOURLY.rr, "97412356": HOURLY.rr["97412356"].map((v) => (v == null ? v : 0)) } };
    expect(recentRainBlock({ hourly: dry, slots: () => slots }, { id: "97412356", nom: "La Crête", fit: near }, "Saint-Joseph", now, false)!.derniere_pluie).toBe(
      "pas de pluie mesurée dans les heures disponibles (de 12:00 à 16:30, non lue)",
    );
    // An hour late only (the next one not published yet): still the hour under way.
    const late = new Date("2026-10-25T09:20:00Z");
    const recent = Array.from({ length: 13 }, (_, k) => ({ time: iso(Date.parse("2026-10-25T09:18:00Z") - k * SLOT), rr: 0 }));
    expect(recentRainBlock({ hourly: HOURLY, slots: () => recent }, { id: "97412356", nom: "La Crête", fit: near }, "Saint-Joseph", late, false)!).toMatchObject({ heure_en_cours: "12:00–13:18", par_heure: { "12:00–13:18": 0 } });
  });

  it("goes back 24 hours when the last rain is older than 12 hours, yesterday's hours named", () => {
    const b = recentRainBlock({ hourly: HOURLY, slots: () => [] }, { id: "97422440", nom: "Plaine des Cafres", fit: near }, "Plaine des Cafres", NOW, false)!;
    // Twenty-four hours, the hour of rain on its own between the dry ones, each run in one line.
    expect(b.par_heure).toEqual({ "hier 23:00–12:00": 0, "hier 22:00–23:00": 0.2, "hier 12:00–22:00": 0 });
    expect(b.derniere_pluie).toBe("hier entre 22:00 et 23:00");
    expect(b.cumul_depuis_minuit).toBe("0 mm de 00:00 à 12:00");
  });

  it("says that yesterday's hours listed are part of it only, and where its whole day is, read from those hours", () => {
    // Twenty-four hours back from noon: yesterday from 12:00 to midnight, never its sum given as yesterday's rain.
    const b = recentRainBlock({ hourly: HOURLY, slots: () => [] }, { id: "97422440", nom: "Plaine des Cafres", fit: near }, "Plaine des Cafres", NOW, false)!;
    expect(Object.entries(b.par_heure).at(-1)).toEqual(["hier 12:00–22:00", 0]);
    expect(b.hier_partiel).toBe("Les heures d'hier ci-dessus ne vont que de 12:00 à 24:00 : pour la pluie de toute la journée d'hier, historique_meteo.");
    // Twelve hours back from noon, all of today: no field.
    const today = recentRainBlock({ hourly: HOURLY, slots: () => [] }, { id: "97412356", nom: "La Crête", fit: near }, "Saint-Joseph", NOW, false)!;
    expect(Object.keys(today.par_heure).some((l) => l.startsWith("hier"))).toBe(false);
    expect(today.hier_partiel).toBeUndefined();
    // Read from the hours, never written in: at 17:29, twelve hours back reach yesterday's 17:00 to midnight.
    const evening = new Date("2026-10-25T13:29:00Z");
    const end = Date.parse("2026-10-25T13:00:00Z");
    expect(hierPartiel(end, 24, evening.getTime())).toBe("Les heures d'hier ci-dessus ne vont que de 17:00 à 24:00 : pour la pluie de toute la journée d'hier, historique_meteo.");
    expect(hierPartiel(end, 12, evening.getTime())).toBeUndefined();
    // Yesterday whole (24 hours back from midnight): nothing to say.
    expect(hierPartiel(Date.parse("2026-10-24T20:00:00Z"), 24, Date.parse("2026-10-24T20:10:00Z"))).toBeUndefined();
  });

  it("answers « il a plu quand ? » at Saint-Joseph to the 6 minutes, the hour under way included", async () => {
    const r = body(await meteoActuelle(await cache({ "2026-10-25T08:30:00Z": 0.4 }), "Saint-Joseph", NOW));
    expect(r.pluie_recente).toMatchObject({
      station: "Saint-Joseph",
      pertinence: "bonne",
      nature: "mesure (pluviomètre Météo-France)",
      derniere_pluie: "aujourd'hui entre 12:24 et 12:30",
      cumul_depuis_minuit: "0,4 mm de 00:00 à 12:54",
    });
    expect(Object.entries(r.pluie_recente.par_heure).slice(0, 2)).toEqual([["12:00–12:54", 0.4], ["00:00–12:00", 0]]);
    expect(r.pluie_recente.heure_en_cours).toBe("12:00–12:54");
    expect(r.resume).toContain("Pluie à Saint-Joseph (pluviomètre, ");
    expect(r.resume).toContain("dernière pluie aujourd'hui entre 12:24 et 12:30\u00a0; 0,4 mm de 00:00 à 12:54 (depuis minuit).");
    expect(r.pluie_recente.bruine).toBeUndefined();
  });

  it("answers « il a fait combien au plus chaud aujourd'hui ? » at Saint-Pierre from the same package, the hour under way included", async () => {
    const r = body(await meteoActuelle(await cache(), "Saint-Pierre", NOW));
    expect(r.temperature_depuis_minuit).toEqual({
      station: "Saint-Pierre Pierrefonds (aéroport)",
      distance_km: 5.9,
      ecart_altitude_m: 7,
      pertinence: "bonne",
      nature: "mesure",
      periode: "de 00:00 à 12:54",
      // The unit once, beside the max and the min (the place pages read it on each).
      unite: "°C",
      maximum: { valeur: 26.5, quand: "entre 09:00 et 10:00" },
      minimum: { valeur: 22.9, quand: "entre 00:00 et 01:00" },
      avertissements: [],
    });
    expect(r.resume).toContain("Depuis minuit (de 00:00 à 12:54) à Saint-Pierre Pierrefonds (aéroport), à 5,9 km : 26,5 °C au plus (entre 09:00 et 10:00), 22,9 °C au moins (entre 00:00 et 01:00).");
  });

  it("ends the stations' sentence with a point before « Depuis minuit », never two points nor one after « ? »", async () => {
    // Two stations, the max and min since midnight, the radar left out (not configured here) and the gauge.
    const r = body(await meteoActuelle(await cache(), "Saint-Pierre", NOW));
    expect(r.resume).toMatch(/^Mesures les plus proches de Saint-Pierre — [^;]+\) ; [^;]+\)\. Depuis minuit \(de 00:00 à 12:54\)/);
    // A station far or on the other side: its warning after the stations, then the next sentence.
    const far = body(await meteoActuelle(await cache(), "Piton des Neiges", NOW));
    expect(far.resume).toContain(". Attention : ");
    for (const s of [r.resume, far.resume]) {
      expect(s).not.toMatch(/\) [A-ZÀ-Ý]/);
      expect(s).not.toMatch(/\.\./);
      expect(s).not.toMatch(/[?!]\./);
    }
    expect(phrases(["Que faire ?", "Mesures (à 12:54)", "Depuis minuit.", undefined, " "])).toBe("Que faire ? Mesures (à 12:54). Depuis minuit.");
  });

  it("says when the gauge is not at the place, so that no one says it did not rain there", async () => {
    const r = body(await meteoActuelle(await cache(), "Piton des Neiges", NOW));
    expect(r.pluie_recente.pertinence).not.toBe("bonne");
    expect(r.pluie_recente.station).toBe("Cilaos");
    expect(r.pluie_recente.avertissements[1]).toBe("Pluie mesurée à Cilaos, pas au Piton des Neiges : elle peut y être très différente. Ne pas dire qu'il a plu ou non au Piton des Neiges sans le préciser.");
  });

  it("takes the rain at Colimaçons' own gauge, nearer than Piton Saint-Leu's, though the altitude puts Piton Saint-Leu first for the temperature", async () => {
    // Both gauges in the hourly package, as on rundata.re: the recorded copy has neither.
    const hours = (mm: number) => [mm, ...Array<number>(23).fill(0)];
    const r = body(await meteoActuelle(await cache({}, undefined, NOW, true, { "97413520": hours(1.2), "97413580": hours(0) }), "Colimaçons", NOW));
    expect(r.pluie_recente.station).toBe("Colimaçons");
  });

  it("warns that a light drizzle may not be measured when the gauge and the radar see nothing under a loaded sky", async () => {
    // 24 hours back from 12 h.
    const dry = "pas de pluie mesurée depuis hier 12:00";
    const loaded = body(await meteoActuelle(await cache({}, "METAR FMEP 250830Z AUTO 13017KT 9000 FEW009 SCT013 BKN019 24/21 Q1018 TEMPO 3000 SHRA BKN010TCU"), "Saint-Joseph", NOW));
    expect(loaded.pluie_recente.derniere_pluie).toBe(dry);
    expect(loaded.pluie_recente.bruine).toMatch(/une bruine ou une pluie très faible peut leur échapper \(un pluviomètre compte la pluie par 0,2 mm\)/);
    // Clear sky now, showers only in the trend: nothing said.
    const clear = body(await meteoActuelle(await cache({}, "METAR FMEP 250830Z AUTO 13017KT 9999 FEW020 24/21 Q1018 TEMPO 3000 SHRA BKN010TCU"), "Saint-Joseph", NOW));
    expect(clear.pluie_recente.bruine).toBeUndefined();
  });

  describe("reading the hourly package again", () => {
    it("only once the next hour should be in it, keeping the hours in hand when it cannot be read", async () => {
      const at = async (now: string, hourly = true) =>
        body(await meteoActuelle(await cache({}, undefined, new Date(now), hourly), "Saint-Joseph", new Date(now)));
      // 09:10Z: the 09:00Z hour is not due before 09:15Z, the 08:00Z one in hand is enough.
      expect((await at("2026-10-25T09:10:00Z")).pluie_recente.par_heure["00:00–12:00"]).toBe(0);
      expect(calls).toBe(0);
      // 09:20Z: due, asked again; unreadable here, so the hours in hand.
      expect((await at("2026-10-25T09:20:00Z")).pluie_recente.par_heure["00:00–12:00"]).toBe(0);
      expect(calls).toBe(1);
      // Never read: the answer goes without the block.
      const r = await at("2026-10-25T09:20:00Z", false);
      expect(r.pluie_recente).toBeUndefined();
      expect(r.stations[0].station).toBe("Saint-Joseph");
    });

    it("gives the place pages the max and min since midnight only, and nothing when not asked", async () => {
      const r = body(await meteoActuelle(await cache(), "Saint-Pierre", NOW, "jour"));
      expect(r.temperature_depuis_minuit).toMatchObject({ station: "Saint-Pierre Pierrefonds (aéroport)", periode: "de 00:00 à 12:54" });
      expect(r.pluie_recente).toBeUndefined();
      expect(calls).toBe(0);
      const now = new Date("2026-10-25T09:20:00Z");
      const none = body(await meteoActuelle(await cache({}, undefined, now), "Saint-Joseph", now, false));
      expect(none.temperature_depuis_minuit).toBeUndefined();
      expect(calls).toBe(0);
    });
  });
});

describe("the max and min since midnight on a place's weather page", () => {
  beforeEach(() => meteoFrance({ token: "test" }));
  afterEach(() => meteoFrance({}));
  const p = pageOf("saint-pierre")!;

  it("shows them under the measures of now, with their station and their time", async () => {
    const meteo = body(await meteoActuelle(await cache(), p.lieu, NOW, "jour"));
    const page = placePage("https://rundata.re", p, { value: { meteo }, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toContain("<h3>Depuis minuit à Saint-Pierre Pierrefonds (aéroport)</h3>");
    expect(page).toContain("à 5,9 km · de 00:00 à 12:54");
    expect(page).toMatch(/<li><span>Au plus<\/span> <span class="v"><span class="t" style="background:#[0-9a-f]{6}">26,5\u202f°C<\/span> <span class="q">entre 09:00 et 10:00<\/span><\/span><\/li>/);
    expect(page).toMatch(/<li><span>Au moins<\/span> <span class="v"><span class="t" style="background:#[0-9a-f]{6}">22,9\u202f°C<\/span> <span class="q">entre 00:00 et 01:00<\/span><\/span><\/li>/);
    // A copy of the day before, served after midnight while the next is built: yesterday's would pass for today's.
    const late = placePage("https://rundata.re", p, { value: { meteo }, fetchedAt: NOW, stale: true }, new Date("2026-10-25T20:10:00Z"));
    expect(late).toContain("Dernière mesure près de Saint-Pierre");
    expect(late).not.toContain("Depuis minuit");
  });

  it("says each station's distance and altitude, never its « pertinence », a word that says nothing to a visitor", async () => {
    const meteo = body(await meteoActuelle(await cache(), p.lieu, NOW, "jour"));
    expect(meteo.stations.some((s: { pertinence?: string }) => s.pertinence)).toBe(true);
    const page = placePage("https://rundata.re", p, { value: { meteo }, fetchedAt: NOW, stale: false }, NOW);
    const notes = [...page.matchAll(/<div class="card stcard[^"]*"><h3>[^<]*<\/h3><p class="note">([^<]*)<\/p>/g)].map((m) => m[1]);
    expect(notes.length).toBeGreaterThan(1);
    for (const n of notes) expect(n).toMatch(/à [\d,]+\s?km/u);
    expect(notes.filter((n) => /m d&#39;altitude/.test(n)).length).toBe(notes.length - 1);
    expect(page).not.toContain("pertinence");
  });
});
