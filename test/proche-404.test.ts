import { describe, expect, it } from "vitest";
import { proche, sansPage, siteUrls } from "../src/web/site.js";

// The answer `proche` gave when it read every page, stops included, at each address not found: the reference.
const avant = (path: string, pages: Set<string>): string | undefined => {
  if (path === "/" || /^\/mcp(\/|$)/i.test(path)) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const n = decoded.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").replace(/_/g, "-")
    .split("/").map((x) => x.replace(/(^|-)st(e?)-/g, (_, a: string, e: string) => `${a}saint${e}-`)).join("/").replace(/\/+$/, "") || "/";
  const [, first, ...rest] = n.split("/");
  return [n, `/${[`${first}s`, ...rest].join("/")}`].find((c) => c !== path && pages.has(c));
};

describe("404 : proche() sans lire toute la liste des pages", () => {
  const toutes = siteUrls();
  const pages = new Set(toutes);

  it("aucune page n'a une adresse que sansPage écarte", () => {
    expect(toutes.length).toBeGreaterThan(500);
    expect(toutes.filter(sansPage)).toEqual([]);
  });

  it("la liste sans les arrêts est la liste complète moins les arrêts, dans le même ordre", () => {
    expect(siteUrls(false)).toEqual(toutes.filter((u) => !u.startsWith("/bus/arret/")));
    expect(toutes.some((u) => u.startsWith("/bus/arret/"))).toBe(true);
  });

  it("la même suggestion qu'avant pour chaque page écrite autrement, arrêts compris", () => {
    const variantes = toutes.flatMap((u) => [u.toUpperCase(), `${u}/`, u.replace(/-/g, "_"), u.replace(/saint-/g, "st-"), u.replace(/s(\/|$)/, "$1")]);
    variantes.push("/bus/arret/saint-pierre/inconnu", "/Bus/Arret/x/y", "/randonnee", "/Meteo", "/%E9", "/mcp", "/");
    const differences = variantes.filter((v) => proche(v) !== avant(v, pages));
    expect(differences).toEqual([]);
    expect(proche("/Meteo")).toBe("/meteo");
    const arret = toutes.find((u) => u.startsWith("/bus/arret/"))!;
    expect(proche(arret.toUpperCase())).toBe(arret);
  });

  it("les adresses des robots qui cherchent une faille ne cherchent aucune page", () => {
    for (const a of ["/.env", "/.git/config", "/wp-login.php", "/wp-admin/", "/index.php", "/config.json", "/appsettings.json", "/api/.env", "/x/.DS_Store"]) {
      expect(sansPage(a), a).toBe(true);
      expect(proche(a), a).toBeUndefined();
      expect(avant(a, pages), a).toBeUndefined();
    }
    for (const a of ["/meteo", "/Meteo/Saint-Paul", "/randonnee", "/bus/arret/saint-denis/gare", "/communes/st-denis"]) expect(sansPage(a), a).toBe(false);
  });
});
