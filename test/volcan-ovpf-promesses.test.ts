import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import type { Info } from "../src/providers/actualites.js";
import { parse } from "../src/providers/seismes.js";
import { phaseOf, type Post } from "../src/providers/volcan.js";
import { buildVolcan } from "../src/web/data.js";
import { volcanPage } from "../src/web/volcan.js";
import { alerteVolcan, bannerText } from "../src/web/volcan-alerte.js";

// What volcan_seismes and /volcan promise the person when the OVPF speaks before the prefecture: the OVPF's level above
// the release, with its post's time and link, the Enclos closed by the plan whatever the release said, and the eruption's
// start and end as the OVPF announced them. The OVPF's own posts of 13/02/2026 and 13/04/2026 (test/volcan-officiel.test.ts),
// the releases as the prefecture titles them.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const DEBUT = "🌋  Eruption en cours au Piton de la Fournaise Suite à la crise sismique débutée à 09h25 heure locale le 13 février 2026, le trémor volcanique est enregistré depuis 10h00 environ heure locale. Les fissure(s) éruptives se sont ouvertes proche du sommet au flanc sud du volcan. Alerte 2-1";
const ARRET = "Communiqué OVPF-IPGP - 13/04/2026 - 06h 🌋 Arrêt de l'éruption ✅ Arrêt du trémor le 12/004/026 vers 23h10 heure locale (19h10 UTC).";
const LIEN_DEBUT = "https://bsky.app/profile/ovpf.bsky.social/post/3mepvumvjyc2s";
const LIEN_ARRET = "https://bsky.app/profile/ovpf.bsky.social/post/3mjdrynd4ns2g";
const debut: Post = { texte: DEBUT, date: "2026-02-13T06:45:58.423Z", lien: LIEN_DEBUT };
const arret: Post = { texte: ARRET, date: "2026-04-13T02:10:39.411Z", lien: LIEN_ARRET };
const release = (titre: string, day: string) => phaseOf([{ titre, lien: `https://www.reunion.gouv.fr/x/${day}`, publie: new Date(`${day}T12:00:00+04:00`).toISOString() } as Info])!;

async function volcano(now: Date, phase: ReturnType<typeof release>, posts: Post[]) {
  const store = new MemoryStore();
  const t = now.getTime();
  void store.put("seismes", { value: parse(fixture("ipgp_seismes.txt")), fetchedAt: t });
  void store.put("volcan:ovpf", { value: posts, fetchedAt: t });
  // pitonlive at « Vigilance »: lower than every official level here, so never said.
  void store.put("volcan:pitonlive", { value: JSON.parse(fixture("pitonlive_state.json")), fetchedAt: t });
  void store.put("volcan:prefecture:phase", { value: phase, fetchedAt: t });
  const v = await buildVolcan(new Cache(store, () => t), now);
  return { v, page: volcanPage("https://rundata.re", { value: v, fetchedAt: now, stale: false }, now), banner: bannerText(alerteVolcan(v)!) };
}

const MORNING = new Date("2026-02-13T08:00:00Z");
const OVPF_LEVEL = `Alerte 2-1, selon l'OVPF (publication du 13/02 à 10:45, ${LIEN_DEBUT}). Le communiqué de la préfecture sur ce niveau n'est pas encore dans les textes lus par rundata.re.`;

describe("volcan_seismes and /volcan: the OVPF's level above the prefecture's release", () => {
  it("an eruption the OVPF announces after a release at alert 1: said first, as the OVPF's, with its time and link", async () => {
    const { v, page, banner } = await volcano(MORNING, release("Piton de la Fournaise : passage en alerte 1, fermeture de l’enclos", "2026-02-13"), [debut]);
    expect(v.resume.startsWith(`ÉRUPTION EN COURS au Piton de la Fournaise, annoncée par l'OVPF (publication du 13/02 à 10:45, ${LIEN_DEBUT}). ${OVPF_LEVEL}`)).toBe(true);
    expect(v.etat).toMatchObject({
      eruption_en_cours: true,
      niveau_orsec: "Alerte 2-1",
      niveau_ovpf: { date: "13/02 10:45 heure de La Réunion", lien: LIEN_DEBUT },
      communique_prefecture: { niveau: "Alerte 1" },
    });
    // The access lines still quote the release in force, said as at its own level.
    expect(v.resume).toContain("Les lignes ci-dessous citent le communiqué de la préfecture du 13/02/2026, au niveau « alerte 1 ». Enclos : interdit");
    expect(page).toContain(`<p class="lead">Alerte 2-1, selon l&#39;OVPF (publication du 13/02 à 10:45, <a href="${LIEN_DEBUT}">lien</a>). Le communiqué de la préfecture sur ce niveau n&#39;est pas encore dans les textes lus par rundata.re.</p>`);
    expect(page).toContain("<h1>Éruption en cours au Piton de la Fournaise");
    expect(banner).toBe("🌋 Éruption en cours au Piton de la Fournaise (alerte 2-1 selon l'OVPF, publication du 13/02 à 10:45). Accès à l'Enclos interdit.");
    expect(banner).not.toMatch(/préfet\b/);
  });

  it("the OVPF in alert above a release in vigilance: the Enclos closed by the plan, never the release's reopening", async () => {
    const { v, page, banner } = await volcano(MORNING, release("Piton de la Fournaise : retour en vigilance, réouverture partielle de l'enclos", "2026-02-13"), [debut]);
    expect(v.etat).toMatchObject({ niveau_orsec: "Alerte 2-1", acces_enclos: { ovpf: { niveau: "Alerte 2-1", lien: LIEN_DEBUT } }, communique_prefecture: { niveau: "Vigilance" } });
    // The access part only: the list of past alerts further on names past reopenings, rightly.
    const monter = v.resume.slice(v.resume.indexOf("Puis-je monter au volcan ?"), v.resume.indexOf("Alertes précédentes"));
    expect(monter.length).toBeGreaterThan(200);
    expect(monter).toMatch(/^Puis-je monter au volcan \? Enclos : accès interdit à ce niveau d'alerte \(dispositif ORSEC Volcan\)\. Le communiqué de la préfecture sur ce niveau n'est pas encore dans les textes lus par rundata\.re : vérifiez sur reunion\.gouv\.fr avant de monter au volcan\./);
    expect(monter).not.toMatch(/réouverture|partiel|sentiers balisés et ouverts/);
    expect(page).toContain("<b>Accès à l&#39;Enclos interdit.</b>");
    expect(banner).toContain("Accès à l'Enclos interdit.");
  });
});

describe("volcan_seismes and /volcan: the end of the eruption announced by the OVPF", () => {
  it("never « éruption en cours » once the OVPF said it stopped, the level still the release's alert 2-2", async () => {
    const now = new Date("2026-04-13T04:00:00Z");
    const { v, page, banner } = await volcano(now, release("Piton de la Fournaise : passage en alerte 2-2, éruption en cours", "2026-03-12"), [arret]);
    expect(v.resume.startsWith(`Alerte 2-2 au Piton de la Fournaise. L'OVPF a annoncé l'arrêt de l'éruption (publication du 13/04 à 06:10, ${LIEN_ARRET}). Communiqué de la préfecture du 12/03/2026`)).toBe(true);
    expect(v.resume).not.toMatch(/ÉRUPTION EN COURS/);
    expect(v.etat).toMatchObject({ eruption_en_cours: false, niveau_orsec: "Alerte 2-2", eruption_ovpf: { en_cours: false, date: "13/04 06:10 heure de La Réunion", lien: LIEN_ARRET } });
    // The Enclos stays closed: the release in force says so, until the prefecture's next.
    expect(v.resume).toContain("Enclos : interdit (communiqué de la préfecture du 12/03/2026 : https://www.reunion.gouv.fr/x/2026-03-12)");
    expect(page).toContain("<h1>Piton de la Fournaise : alerte 2-2");
    expect(page).not.toContain("<h1>Éruption en cours");
    expect(page).toContain("<b>L&#39;OVPF a annoncé l&#39;arrêt de l&#39;éruption (publication du 13/04 à 06:10).");
    expect(banner).toBe("🌋 Piton de la Fournaise : alerte 2-2 du préfet (communiqué du 12 mars). L'OVPF a annoncé l'arrêt de l'éruption (publication du 13/04 à 06:10). Accès à l'Enclos interdit.");
  });
});
