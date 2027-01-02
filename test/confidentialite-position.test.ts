import { describe, expect, it } from "vitest";
import { legalPage } from "../src/web/legal-page.js";

describe("the visitor's position on /confidentialite", () => {
  const p = /<p id="position">(.*?)<\/p>/s.exec(legalPage("https://rundata.re", "confidentialite"))?.[1] ?? "";

  it("is said read on a tap only, worked out on the phone, neither sent nor kept", () => {
    expect(p).toContain("Elle n'est lue que si vous appuyez sur le bouton et donnez votre accord.");
    expect(p).toContain("Tout est calculé sur votre appareil\u00a0: elle n'est ni envoyée à rundata.re, ni gardée.");
  });

  it("says what the IGN gets when the visitor brings its background closer around the dot", () => {
    expect(p).toContain("votre navigateur demande à l'IGN les images de cet endroit");
  });
});
