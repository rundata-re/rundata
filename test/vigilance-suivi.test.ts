import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import * as mf from "../src/providers/vigilance.js";
import { unzip } from "../src/zip.js";

// The bulletin of 22/10/2026 (fixture), its follow-up texts changed as Météo-France may write them: on 01/12/2026, a
// text item with no `text` in the orange bulletin of 10:57 made every read fail, and the yellow copy of 07:11 stayed.
const zip = readFileSync(new URL("./fixtures/vigilance_om.zip", import.meta.url));

async function fichiers() {
  const buf = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  const f = await unzip(buf, (n) => n === "CDPV95_FMEE_.txt" || n === "CDPV96_FMEE_.txt");
  return { carte: JSON.parse(f.get("CDPV95_FMEE_.txt")!), textes: JSON.parse(f.get("CDPV96_FMEE_.txt")!) };
}

describe("vigilance: a follow-up text in an unexpected shape never loses the colours", () => {
  it("reads the colours, and every text it can, when a text has no `text`, a string, or null", async () => {
    const { carte, textes } = await fichiers();
    const attendu = mf.parse(carte, textes);
    const items = textes.text_bloc_items.flatMap((b: { text_items?: unknown[] }) => b.text_items ?? []);
    expect(items.length).toBeGreaterThanOrEqual(3);
    delete items[0].text;
    items[1].text = "Une seule ligne, sans tableau.";
    items[2].text = null;
    const v = mf.parse(carte, textes);
    expect(v.zones).toEqual(attendu.zones);
    expect(v.emise).toBe(attendu.emise);
    // The one with no text and the null one keep their title; the string is read as it is.
    expect(v.suivi.map((s) => s.titre)).toEqual(attendu.suivi.map((s) => s.titre));
    expect(v.suivi[0].texte).toBe("");
    expect(v.suivi[1].texte).toBe("Une seule ligne, sans tableau.");
  });

  it("reads the colours when the texts' blocks are not what they should be at all", async () => {
    const { carte } = await fichiers();
    const attendu = mf.parse(carte);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const textes of [{ text_bloc_items: "?" }, { text_bloc_items: [null, { text_items: 3 }, { text_items: [null, 7, { title: 5 }] }] }, null]) {
      const v = mf.parse(carte, textes as never);
      expect(v.zones).toEqual(attendu.zones);
      expect(v.suivi).toEqual([]);
    }
    vi.restoreAllMocks();
  });
});
