import { describe, expect, it } from "vitest";
import { alertWords, untold } from "../src/tools/transports.js";

const NB = "\u00a0";

describe("a bus network's alert cited in a sentence (live check of 01/01/2027)", () => {
  it("gives the network's full text, with its day and hours, in place of the title it says again", () => {
    // Car Jaune's feed of 01/01/2027: the stop is closed for an hour, ten days later.
    expect(alertWords({ titre: 'Arrêt "St-Gilles les Bains" non desservi', detail: 'Arrêt "St-Gilles les Bains" non desservi dans les deux sens de circulation le lundi 11 janvier 2027 de 11h00 à 12h00.' }))
      .toBe('Arrêt "St-Gilles les Bains" non desservi dans les deux sens de circulation le lundi 11 janvier 2027 de 11h00 à 12h00');
    // Its words in another order of the sentence: « et reporté », « et est reporté ».
    const barachois = 'Arrêt "Barachois" non desservi et est reporté sur celui desservi le dimanche et jours fériés le vendredi 01 janvier 2027 et le dimanche 03 janvier 2027 de 14h00 à 19h00.';
    expect(alertWords({ titre: 'Arrêt "Barachois" non desservi et reporté', detail: barachois })).toBe(barachois.slice(0, -1));
  });

  it("keeps the title before a full text that does not say it", () => {
    expect(alertWords({ titre: "Travaux à Sainte-Suzanne.", detail: "Ligne E1 déviée du 12/01 au 14/01." })).toBe(`Travaux à Sainte-Suzanne${NB}: Ligne E1 déviée du 12/01 au 14/01`);
  });

  it("keeps the title alone without a full text, or with one that says no date and no hour", () => {
    expect(alertWords({ titre: "Grève : lignes E1 et E2 non assurées." })).toBe("Grève : lignes E1 et E2 non assurées");
    expect(alertWords({ titre: "Quais déplacés", detail: "Les quais 1 à 4 sont déplacés rue Luc Lorion." })).toBe("Quais déplacés");
  });

  it("knows a date or an hour however the network writes it", () => {
    for (const quand of ["le 1er août", "le 11 Février 2027", "le 15/11/2026", "le 03.01", "à partir de 14 h", "de 5h30 à 7h", "jusqu'à 18:00", "chaque samedi"]) {
      expect(alertWords({ titre: "Ligne T déviée", detail: `Arrêt reporté ${quand}.` }), quand).toBe(`Ligne T déviée${NB}: Arrêt reporté ${quand}`);
    }
  });

  it("leaves out of the list the title of an alert the summary says, whichever words it took", () => {
    const a = { titre: "Arrêt A non desservi et reporté", detail: "Arrêt A non desservi et est reporté le 11/01/2027." };
    expect(untold([a], `Info trafic : ${alertWords(a)}.`)).toEqual([{ detail: a.detail }]);
    expect(untold([a], "Prochains départs.")).toEqual([a]);
  });
});
