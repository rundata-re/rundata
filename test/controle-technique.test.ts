import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { annuaireTool, branche } from "../src/tools/annuaire.js";
import { asked } from "../src/tools/controle-technique.js";
import * as ct from "../src/vie/controle-technique.js";
import { carburantsPage } from "../src/web/carburants.js";
import { controleTechniqueBlock } from "../src/web/controle-technique.js";
import { estDeclare } from "../src/web/scripts-declares.js";

/**
 * The prices of the vehicle inspection, centre by centre (DGCCRF, Licence Ouverte 2.0): bundled by
 * scripts/build-controle-technique.py, shown on /carburants and answered by annuaire_services_publics. A price is the
 * centre's declaration, always with its day, said once on its line; one declared more than two years ago says its year.
 */
const NOW = new Date("2026-12-22T12:00:00Z");
const ask = async (quoi: string, lieu?: string) => JSON.parse((await annuaireTool(undefined as never, quoi, lieu, NOW)).content[0]!.text);

describe("prix du contrôle technique", () => {
  it("says a price, a span, a free re-inspection, an undeclared one, the day once, the names as people read them", () => {
    expect(ct.prix(78)).toBe("78 €");
    expect(ct.prix(70, 85)).toBe("de 70 à 85 €");
    expect(ct.prix(72.5)).toBe("72,50 €");
    expect(ct.prix(0, 0)).toBe("gratuite, d'après le centre");
    expect(ct.prix(null, null)).toBe("non déclaré");
    expect(ct.tarifDu("2025-03-14", NOW)).toBe("14/03/2025");
    expect(ct.tarifDu("2021-08-13", NOW)).toBe("tarif déclaré en 2021");
    // The older of the two days, said once: never a re-inspection's old price under the inspection's new day.
    expect(ct.jourDu([1, 1, 78, "2025-03-14", 20, 20, "2021-08-13"])).toBe("2021-08-13");
    expect(ct.jourDu([1, 1, 78, "2021-08-13", 20, 20, "2025-03-14"])).toBe("2021-08-13");
    const t: ct.Tarif = [1, 1, 72, "2021-08-13", 0, 0, "2021-08-13"];
    expect(ct.ligne({ ...ct.CENTRES[0], tarifs: [t] }, t, NOW)).toMatchObject({ visite: "72\u00a0€", contre_visite: "gratuite, d'après le centre", tarif_du: "tarif déclaré en 2021" });
    // Capitals as people read them, the networks' and companies' sigles kept, accents of the data's words given back.
    expect(ct.ecrit("DEKRA AUTOMOTIVE LA REUNION")).toBe("DEKRA Automotive La Réunion");
    expect(ct.ecrit("SARL CONTROLE AUTO TECH SAINT-LOUIS")).toBe("SARL Contrôle Auto Tech Saint-Louis");
    expect(ct.ecrit("23 AV DE L EUROPE")).toBe("23 Av de l'Europe");
    expect(ct.ecrit("Mon Contrôle Technique Saint Joseph")).toBe("Mon Contrôle Technique Saint Joseph");
    expect(ct.ENERGIES["5"]).toBe("Électrique");
    // In a sentence: the day after « tarif du », the year alone, never « tarif du tarif déclaré en 2020 ».
    expect(ct.tarifDit("2025-03-14", NOW)).toBe("tarif du 14/03/2025");
    expect(ct.tarifDit("2020-05-02", NOW)).toBe("tarif déclaré en 2020");
    for (const c of ct.CENTRES) expect(c.nom.split(/\s+/).filter((w) => w.length > 3 && /^\p{Lu}+$/u.test(w) && !["DEKRA", "SARL", "AUTOSUR"].includes(w)), c.nom).toEqual([]);
  });

  it("bundles the centres of the island, each in a commune, with its prices and their days", () => {
    expect(ct.CENTRES.length).toBeGreaterThan(40);
    for (const c of ct.CENTRES) {
      expect(c.commune, c.siret).toBeTruthy();
      expect(c.tarifs.length, c.siret).toBeGreaterThan(0);
      for (const t of c.tarifs) expect(t[3], c.siret).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // The locality « Sainte Anne » is a quarter: the commune comes from the position.
    expect(ct.CENTRES.map((c) => c.commune)).not.toContain("Sainte Anne");
  });

  it("is what annuaire_services_publics answers for the inspection, before the fuel prices", () => {
    expect(branche("contrôle technique")).toBe("controle_technique");
    expect(branche("prix contrôle technique diesel")).toBe("controle_technique");
    expect(branche("contre-visite moto")).toBe("controle_technique");
    expect(branche("prix du gazole")).toBe("carburants");
    expect(asked("contrôle technique")).toEqual({ vehicule: 1, energie: 1, defaut: true });
    expect(asked("contrôle technique 4x4 diesel")).toEqual({ vehicule: 2, energie: 2, defaut: false });
    expect(asked("contrôle technique moto")).toEqual({ vehicule: 7, energie: 6, defaut: false });
  });

  it("gives the nearest centres with the same lines as the page, the vehicle chosen said", async () => {
    const r = await ask("contrôle technique", "Saint-Pierre");
    expect(r.resume).toMatch(/^Le centre de contrôle technique le plus proche de Saint-Pierre : /);
    expect(r.choix).toContain("Voiture particulière, Essence");
    expect(r.resultats.length).toBeGreaterThan(1);
    const d = r.resultats.map((x: { distance_km: number }) => x.distance_km);
    expect(d).toEqual([...d].sort((a, b) => a - b));
    for (const x of r.resultats) {
      expect(x.tarif_du).toMatch(/^(\d{2}\/\d{2}\/\d{4}|tarif déclaré en \d{4})$/);
      expect(x.visite).not.toContain("tarif déclaré");
    }
    expect(r.page).toBe("https://rundata.re/carburants#controle-technique");
    expect(r.avertissements).toContain(ct.A_SAVOIR);
    expect(r.sources[0].licence).toBe("Licence Ouverte 2.0");
    const page = controleTechniqueBlock(NOW);
    for (const x of r.resultats) expect(page).toContain(`<td>${x.visite.replace(/'/g, "&#39;")}</td>`);
  });

  it("says an old price's year alone in the summary, and in the page's column « Tarif du »", async () => {
    const vieux = ct.CENTRES.find((c) => c.tarifs.some((t) => t[0] === 1 && t[1] === 1 && ct.ancien(ct.jourDu(t), NOW)));
    expect(vieux, "a centre with an old price for a private car on petrol").toBeTruthy();
    const r = await ask("contrôle technique", vieux!.adresse + ", " + vieux!.commune);
    expect(r.resume).not.toContain("tarif du tarif");
    expect(r.resume).toMatch(/(tarif du \d{2}\/\d{2}\/\d{4}|tarif déclaré en \d{4})\.$/);
    const page = controleTechniqueBlock(NOW);
    expect(page).toMatch(/<td>tarif déclaré en \d{4}<\/td><\/tr>/);
    expect(page).not.toContain("tarif du tarif");
    // The nearest centre itself, its old price said by its year alone.
    const t = ct.tarifOf(vieux!, 1, 1)!;
    expect(`${ct.tarifDit(ct.jourDu(t), NOW)}`).toBe(`tarif déclaré en ${ct.jourDu(t).slice(0, 4)}`);
  });

  it("shows on /carburants as a block folded by commune that sorts but never judges, every line dated once, its script declared", () => {
    const page = carburantsPage("https://rundata.re", null, NOW);
    expect(page).toContain('<h2 id="h-ct">Le prix du contrôle technique, centre par centre</h2>');
    expect(page).toContain("Trier par prix de la visite");
    expect(page).toContain(ct.A_SAVOIR.replace(/'/g, "&#39;"));
    expect(page).toContain("jeu de données de la DGCCRF (Licence Ouverte 2.0), lu le ");
    // The fuel part says « aucune station ne peut vendre plus cher » of the prefect's maximum: only the block is read here.
    expect(controleTechniqueBlock(NOW)).not.toMatch(/moins cher|plus cher|meilleur prix|bon plan|économisez|comparateur|prix officiel/i);
    const rows = [...page.matchAll(/<tr data-i="\d+" data-g="\d+">.*?<\/tr>/g)].map((m) => m[0]);
    expect(rows.length).toBeGreaterThan(40);
    for (const row of rows) {
      const cells = [...row.matchAll(/<td>(.*?)<\/td>/g)].map((m) => m[1]);
      expect(cells[3], row).toMatch(/^(\d{2}\/\d{2}\/\d{4}|tarif déclaré en \d{4})$/);
      expect(cells.slice(0, 3).join(" "), row).not.toContain("tarif déclaré");
    }
    // Each commune folded, closed, every row inside a fold: the whole list readable without the script.
    const block = controleTechniqueBlock(NOW);
    const folds = block.match(/<div class="card kind ct-communes">|<details data-g="\d+"( hidden)?><summary><h3>/g) ?? [];
    expect(folds.length).toBeGreaterThan(10);
    expect(block).not.toContain("<details open");
    expect(block.split("<details data-g=").slice(1).join("").match(/<tr data-i=/g)?.length).toBe(ct.CENTRES.length);
    // Each fold a direct child of the card, for the site's rules of a folded title.
    expect(block).toMatch(/<div class="card kind ct-communes"><details data-g="0"/);
    const s = page.match(/<script>(\(\(\)=>\{const s=document.getElementById\("controle-technique"\)[\s\S]*?)<\/script>/)?.[1];
    expect(s && estDeclare(s)).toBe(true);
  });

  it("is built from the export's rows of La Réunion, even with a byte-order mark too many", () => {
    const dir = mkdtempSync(join(tmpdir(), "ct-"));
    const head = "cct_siret;cct_denomination;cct_adresse;cct_code_postal;cct_commune;code_departement;nom_departement;code_region;nom_region;cct_tel;cct_url;cct_update_date_time;longitude;latitude;cat_vehicule_id;cat_vehicule_libelle;cat_energie_id;cat_energie_libelle;prix_visite;date_application_visite;prix_contre_visite_mini;prix_contre_visite_maxi;date_application_contre_visite";
    const row = (siret: string, dep: string, e: string, prix: string) =>
      `${siret};CENTRE  TEST;1 RUE A;97410;Saint-Pierre;${dep};X;4;Réunion;0262000000;http://pas-sur.test;2025-01-02;55.47;-21.33;1;Voiture particulière;${e};Essence;${prix};2025-01-02;0.0;20.0;2025-01-02`;
    writeFileSync(join(dir, "ct.csv"), `﻿﻿${head}\n${row("1", "974", "1", "89.0")}\n${row("1", "974", "2", "72.5")}\n${row("2", "01", "1", "60.0")}\n`);
    const code = [
      "import importlib.util, json, sys",
      "spec = importlib.util.spec_from_file_location('ct', 'scripts/build-controle-technique.py')",
      "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
      `print(json.dumps(m.build(m.read(sys.argv[1]))))`,
    ].join("\n");
    const r = spawnSync("python3", ["-I", "-c", code, join(dir, "ct.csv")], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.centres).toHaveLength(1);
    expect(out.centres[0].nom).toBe("CENTRE TEST");
    // Only an https site is kept.
    expect(out.centres[0].site).toBeUndefined();
    expect(out.centres[0].tarifs).toEqual([[1, 1, 89, "2025-01-02", 0, 20, "2025-01-02"], [1, 2, 72.5, "2025-01-02", 0, 20, "2025-01-02"]]);
  });
});
