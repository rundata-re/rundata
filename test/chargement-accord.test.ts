import { describe, expect, it } from "vitest";
import { pageOf } from "../src/web/places.js";
import { coupuresCommunePage } from "../src/web/coupures.js";
import { coupuresPage, secheressePage } from "../src/web/domains.js";
import { sentiersPage } from "../src/web/sentiers.js";
import { traficPage } from "../src/web/trafic.js";

// While a page's data is not there yet, it says so in French: the verb agrees with its subject.

const O = "https://rundata.re";
const NOW = new Date("2026-12-23T08:00:00Z");
const RELOAD = "rechargez la page dans quelques secondes.";

describe("the loading line agrees with its subject", () => {
  it.each([
    ["/trafic", traficPage(O, null, NOW), "Les retards des bus se chargent"],
    ["/coupures-eau", coupuresPage(O, null, NOW), "Les avis des distributeurs se chargent"],
    ["/coupures-eau/saint-paul", coupuresCommunePage(O, pageOf("saint-paul")!, { coupures: null }, NOW), "Les avis des distributeurs se chargent"],
    ["/secheresse", secheressePage(O, null, NOW), "Les restrictions d'eau se chargent"],
  ])("%s: a plural subject takes « se chargent »", (_path, page, said) => {
    const text = page.replace(/&#39;/g, "'");
    expect(text).toContain(`${said}\u00a0: ${RELOAD}`);
    expect(text).not.toMatch(/Les [^<]* se charge\u00a0:/);
    expect(text).not.toContain(`${said} :`); // the colon never starts a line on a phone
  });

  it("a singular subject keeps « se charge »", () => {
    expect(sentiersPage(O, null, NOW).replace(/&#39;/g, "'")).toContain(`L'état des sentiers se charge\u00a0: ${RELOAD}`);
  });
});
