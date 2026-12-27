import { describe, expect, it } from "vitest";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";
import * as arome from "../src/providers/arome.js";
import * as uv from "../src/providers/uv.js";
import * as uvMf from "../src/providers/uv-mf.js";
import { citation } from "../src/tools/citer.js";
import { credits } from "../src/tools/format.js";

const now = new Date("2026-12-25T10:00:00Z");
const page = (jours: Record<string, string>[]) => {
  const prevision = { resume: "", sources: [], jours, modele: { nom: "AROME outre-mer de Météo-France", maille_km: 2.5, run_du_modele: "25/12 04:00" } };
  const data = { value: { meteo: { resume: "", stations: [], sources: [] }, prevision }, fetchedAt: now, stale: false };
  return placePage("https://rundata.re", pageOf("cilaos")!, data as never, now);
};

describe("the UV index of each day on a place's page", () => {
  it("says whose forecast it is when the days mix Météo-France's and CAMS's, as the tool does", () => {
    const h = page([
      { jour: "Vendredi 25/12", indice_uv_max: "10 (très élevé)", source_uv: "Météo-France" },
      { jour: "Samedi 26/12", indice_uv_max: "9 (très élevé)", source_uv: "Météo-France" },
      { jour: "Dimanche 27/12", indice_uv_max: "12 (extrême)", source_uv: "Copernicus CAMS" },
    ]);
    expect(h).toContain('<p>UV : 10 (très élevé, <span class="nw">Météo-France)</span></p>');
    expect(h).toContain('<p>UV : 9 (très élevé, <span class="nw">Météo-France)</span></p>');
    // CAMS's says what it is, near the clear sky (27/12/2026).
    expect(h).toContain('<p>UV : 12 (extrême, <span class="uvs"><span class="nw">Copernicus CAMS</span>, proche du ciel clair)</span></p>');
  });

  it("says tomorrow's is to come before Météo-France's is read, with no figure of CAMS's in its card", () => {
    const h = page([
      { jour: "Vendredi 25/12", indice_uv_max: "10 (très élevé)", source_uv: "Météo-France" },
      { jour: "Samedi 26/12", indice_uv_attendu: "Indice UV de demain\u00a0: pas encore de chiffre." },
      { jour: "Dimanche 27/12", indice_uv_max: "12 (extrême)", source_uv: "Copernicus CAMS" },
    ]);
    expect(h).toContain('<p class="note">Indice UV de demain\u00a0: celui de Météo-France arrive vers 13\u00a0h.</p>');
    const samedi = h.slice(h.indexOf("<h3>Samedi 26/12</h3>"), h.indexOf("<h3>Dimanche 27/12</h3>"));
    expect(samedi).not.toContain("UV");
    // No note when every day has its figure.
    expect(page([{ jour: "Vendredi 25/12", indice_uv_max: "10 (très élevé)", source_uv: "Météo-France" }])).not.toContain("Indice UV de demain");
  });

  it("says nothing more with one forecast only", () => {
    const h = page([
      { jour: "Vendredi 25/12", indice_uv_max: "12 (extrême)", source_uv: "Copernicus CAMS" },
      { jour: "Samedi 26/12", indice_uv_max: "11 (extrême)", source_uv: "Copernicus CAMS" },
    ]);
    expect(h).toContain("<p>UV : 12 (extrême)</p>");
    expect(h).not.toContain("Copernicus CAMS)</p>");
  });
});

describe("the citation of a forecast with Météo-France's UV index", () => {
  it("names Météo-France once", () => {
    const c = citation({ sources: credits([arome.SOURCE, uvMf.SOURCE, uv.SOURCE]) });
    expect(c.match(/Météo-France/g)).toHaveLength(1);
    expect(c).toContain("Copernicus (CAMS)");
  });
});
