import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { office } from "../src/providers/annuaire.js";
import { annuaireTool, branche } from "../src/tools/annuaire.js";
import { APPELER, DEMANDE_EN_LIGNE, FICHE_CARTE_GRISE, PRE_DEMANDE_IDENTITE, PRE_DEMANDE_PASSEPORT, PROFESSIONNELS, RENDEZ_VOUS, SIMPLIMMAT } from "../src/tools/demarches.js";

/**
 * Where to apply for a passport, an identity card or a carte grise. No open list says which town halls of La Réunion
 * take passport and identity card requests: the answer gives the steps, the ANTS's search, and the commune's town hall
 * from the annuaire, never said to take them.
 */
// A search for « mairie » in the 974 entries of service-public.fr's directory, 23/10/2026.
const offices = JSON.parse(readFileSync(new URL("./fixtures/annuaire_mairie.json", import.meta.url), "utf8")).results.map(office);
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0]!.text);
const now = new Date("2026-12-22T06:00:00Z");

describe("passeport, carte d'identité, carte grise", () => {
  it("are asked of the démarches, not of the directory nor of the formations", () => {
    for (const q of ["où faire un passeport", "passeport", "où faire la carte d'identité", "renouveler sa CNI", "carte nationale d'identité", "où faire la carte grise", "carte grise", "certificat d'immatriculation", "perte de passeport"]) {
      expect(branche(q), q).toBe("demarches");
    }
    // The other « passeports » are not the travel document: the directory's usual answer.
    for (const q of ["passeport mobilité", "passeport pour la mobilité", "Passeport Mobilité études", "passeport vacances", "passeport culture", "passeport loisirs", "passeport sport", "passeport jeunes", "où demander le Passeport Ladom"]) {
      expect(branche(q), q).not.toBe("demarches");
    }
    expect(branche("Passeport : où le faire")).toBe("demarches");
    // A capital that starts a place is the place, not a scheme.
    expect(branche("passeport Saint-Paul")).toBe("demarches");
    expect(branche("passeport Le Port")).toBe("demarches");
    expect(branche("passeport mobilité ou carte d'identité")).toBe("demarches");
    // The contrôle technique stays its own.
    expect(branche("où faire le contrôle technique")).toBe("controle_technique");
  });

  it("gives the steps and the ANTS's search for a passport, with the commune's town hall to call, never said to take them", async () => {
    const store = new MemoryStore();
    void store.put("annuaire:97415:mairie", { value: offices.filter((o: { insee: string }) => o.insee === "97415"), fetchedAt: now.getTime() });
    const r = body(await annuaireTool(new Cache(store, () => now.getTime()), "où faire un passeport", "Saint-Paul", now));
    expect(r.resume).toMatch(/^Un passeport se demande dans une mairie qui prend ces demandes, pas forcément celle de sa commune/);
    expect(r.resume).toContain("La mairie de Saint-Paul : Place du Général-de-Gaulle, 97460 Saint-Paul, tél. 02 62 45 43 45.");
    expect(r.resume).toContain(APPELER);
    expect(r.mairie).toMatchObject({ nom: "Mairie - Saint-Paul", telephone: "02 62 45 43 45", note: APPELER });
    expect(JSON.stringify(r)).not.toMatch(/équipée|habilitée/);
    expect(r.liens.rendez_vous_ants).toBe(RENDEZ_VOUS);
    expect(r.liens.pre_demande_passeport).toBe(PRE_DEMANDE_PASSEPORT);
    expect(r.liens.pre_demande_carte_identite).toBeUndefined();
    expect(r.avertissements[0]).toMatch(/Aucune liste ouverte/);
    expect(r.sources[0].source).toMatch(/annuaire/i);
  });

  it("without a place, gives the steps and links alone; an identity card its own links", async () => {
    const r = body(await annuaireTool(new Cache(new MemoryStore(), () => now.getTime()), "carte d'identité", undefined, now));
    expect(r.resume).toMatch(/^Une carte d'identité se demande/);
    expect(r.mairie).toBeUndefined();
    expect(r.liens.pre_demande_carte_identite).toBe(PRE_DEMANDE_IDENTITE);
    expect(r.liens.pre_demande_passeport).toBeUndefined();
  });

  it("says the carte grise is not asked at a town hall: the ANTS, its app or a professional", async () => {
    const r = body(await annuaireTool(new Cache(new MemoryStore(), () => now.getTime()), "où faire la carte grise", "Saint-Paul", now));
    expect(r.resume).toMatch(/^La carte grise \(certificat d'immatriculation\) ne se demande pas en mairie/);
    expect(r.liens).toEqual({ demande_en_ligne_ants: DEMANDE_EN_LIGNE, simplimmat: SIMPLIMMAT, professionnels_habilites: PROFESSIONNELS, fiche_service_public: FICHE_CARTE_GRISE });
    expect(r.mairie).toBeUndefined();
  });
});
