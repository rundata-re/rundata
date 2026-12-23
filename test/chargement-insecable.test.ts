import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loading } from "../src/web/domains.js";
import { emploiPage } from "../src/web/emploi.js";
import { meteoPage } from "../src/web/meteo-page.js";

const O = "https://rundata.re";
const NOW = new Date("2026-12-23T08:00:00Z");
const DIR = new URL("../src/web/", import.meta.url);

describe("Phrases de chargement : jamais un deux-points seul en tête de ligne", () => {
  it("aucune page n'écrit « se charge(nt) : » avec une espace simple", () => {
    const found: string[] = [];
    for (const f of readdirSync(DIR).filter((f) => f.endsWith(".ts"))) {
      readFileSync(new URL(f, DIR), "utf8")
        .split("\n")
        .forEach((line, i) => /se charge(nt)? :/.test(line) && found.push(`${f}:${i + 1}`));
    }
    expect(found).toEqual([]);
  });

  it("loading() garde sa classe et sa phrase d'après", () => {
    expect(loading("Les offres", "card")).toBe('<p class="card">Les offres se chargent\u00a0: rechargez la page dans quelques secondes.</p>');
    expect(loading("L'agenda")).toBe('<p class="lead">L&#39;agenda se charge\u00a0: rechargez la page dans quelques secondes.</p>');
    expect(loading("Les mesures", "lead", "Les stations publient toutes les 6 minutes.")).toBe(
      '<p class="lead">Les mesures se chargent\u00a0: rechargez la page dans quelques secondes. Les stations publient toutes les 6 minutes.</p>',
    );
  });

  it("les pages sans données le disent par loading()", () => {
    expect(emploiPage(O, null, NOW)).toContain('<p class="card">Les offres se chargent\u00a0: rechargez la page dans quelques secondes.</p>');
    expect(meteoPage(O, null, NOW)).toContain(
      '<p class="lead">Les mesures se chargent\u00a0: rechargez la page dans quelques secondes. Les stations Météo-France publient toutes les 6 minutes.</p>',
    );
  });
});
