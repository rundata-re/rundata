import { describe, expect, it } from "vitest";
import type { CoupuresAnswer, EauAnswer, SecheresseAnswer } from "../src/web/data.js";
import { waterLive } from "../src/web/coupures.js";
import { PAGES } from "../src/web/places.js";

const NOW = new Date("2027-01-02T05:10:00Z");
const copie = <T>(value: unknown) => ({ value: value as T, fetchedAt: NOW });
const page = (slug: string) => PAGES.find((p) => p.slug === slug)!;

/** The tile of a commune whose notices are read and hold none, with its drought level and its tap water. */
function carte(slug: string, niveau: string | undefined, horsLimites: number, injoignable?: unknown[]) {
  const p = page(slug);
  const live = waterLive(p, {
    coupures: copie<CoupuresAnswer>({ avis: [], injoignable }),
    secheresse: copie<SecheresseAnswer>({ communes: [{ commune: p.nom, eau_du_robinet: niveau }] }),
    eau: copie<EauAnswer>({ communes: [{ commune: p.nom, analyses_6_mois: 75, non_conformes_6_mois: horsLimites }] }),
  }, NOW)!;
  return { ...live, detail: live.detail.replace(/\u00a0/g, " ") };
}

describe("la carte Eau de la page d'une commune", () => {
  it("says first what to watch, then when the notices were read", () => {
    expect(carte("saint-pierre", "alerte", 11).detail).toBe("robinet : 11 analyses hors des limites de qualité en 6 mois · sécheresse : alerte · avis lus le 02/01 à 09:10");
    expect(carte("saint-denis", "alerte renforcée", 1).detail).toBe("robinet : 1 analyse hors des limites de qualité en 6 mois · sécheresse : alerte renforcée · avis lus le 02/01 à 09:10");
  });

  it("says what is well after the hour of the notices", () => {
    expect(carte("bras-panon", "alerte", 0).detail).toBe("sécheresse : alerte · avis lus le 02/01 à 09:10 · robinet : analyses dans les limites de qualité");
    expect(carte("bras-panon", undefined, 0).detail).toBe("avis lus le 02/01 à 09:10 · sécheresse : aucune restriction · robinet : analyses dans les limites de qualité");
    expect(carte("bras-panon", undefined, 2).detail).toBe("robinet : 2 analyses hors des limites de qualité en 6 mois · avis lus le 02/01 à 09:10 · sécheresse : aucune restriction");
  });

  it("is never cut, nor names the distributor, in any of the 24 communes", () => {
    const communes = PAGES.filter((p) => p.commune);
    expect(communes).toHaveLength(24);
    for (const p of communes) {
      const live = carte(p.slug, "alerte", 0);
      expect(live.entier, p.nom).toBe(true);
      expect(live.detail, p.nom).not.toContain("distributeur");
    }
  });
});
