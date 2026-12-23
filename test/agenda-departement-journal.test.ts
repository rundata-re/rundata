import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { AGENDAS } from "../src/providers/agenda.js";

// The Département's agenda read on 31/10/2026 and 01/12/2026: its list, then each event's page, the only place of its days.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/agenda/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-24T04:00:00Z");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("says in its log what a page that does not answer does: its event is left out, as it is", async () => {
  vi.stubGlobal("fetch", async (u: string) => {
    const url = String(u);
    const f = url.endsWith("departement974.fr/agenda") ? "departement_agenda.html" : url.includes("departement974.fr/agenda/") ? `departement_${url.split("/agenda/")[1]}.html` : undefined;
    return f && !url.includes("salon-des-createurs") ? new Response(fixture(f)) : new Response("", { status: 503 });
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const got = (await AGENDAS.find((a) => a.id === "departement")!.load(new Cache(new MemoryStore(), () => NOW.getTime()), NOW)).value;
  expect(got.some((e) => e.titre === "LE SALON DES CRÉATEURS")).toBe(false);
  const said = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("salon-des-createurs"));
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/l'événement est retiré/);
  expect(said[0]).not.toMatch(/sans son lieu/);
});
