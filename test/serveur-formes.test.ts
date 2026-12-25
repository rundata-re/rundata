import { describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as serveur from "../src/server.js";

type Outils = Record<string, { inputSchema?: { shape: Record<string, unknown> } }>;
const outils = () => (serveur.createServer(new Cache(new MemoryStore())) as unknown as { _registeredTools: Outils })._registeredTools;

// A server is built for each /mcp request: the tools' input fields are built once per isolate, not each time.
describe("champs d'entrée des outils", () => {
  it("ne sont construits qu'une fois, pas à chaque serveur", () => {
    const premiers = outils();
    // Every tool with fields has them kept: a tool added with its fields written inline would rebuild them each time.
    // Named one by one, not counted: the files of a worker share the module (isolate false), and one that built a server
    // with a tool this one has not (transports, given the timetables' base in test/bus-lignes.test.ts) left its fields kept.
    const avecChamps = Object.entries(premiers).filter(([, o]) => o.inputSchema).map(([nom]) => nom);
    expect(avecChamps.length).toBeGreaterThan(0);
    expect(avecChamps.filter((nom) => !serveur.formeGardee(nom))).toEqual([]);
    const faites = serveur.formesFaites;
    const suivants = outils();
    expect(serveur.formesFaites).toBe(faites);
    expect(Object.keys(suivants)).toEqual(Object.keys(premiers));
    for (const [nom, o] of Object.entries(suivants)) {
      expect(Object.keys(o.inputSchema?.shape ?? {}), nom).toEqual(Object.keys(premiers[nom].inputSchema?.shape ?? {}));
    }
  });
});
