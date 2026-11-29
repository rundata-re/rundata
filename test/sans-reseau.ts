// No test reaches the network: fetch throws, as it does offline, unless a test stubs its own. Assigned, not
// vi.stubGlobal: vi.unstubAllGlobals() after a test's own stub puts this one back, never the real fetch.
globalThis.fetch = async (input: string | URL | Request) => {
  throw new TypeError(`network refused in tests: ${input instanceof Request ? input.url : String(input)}`);
};

// The scheduled event's requests to one commune's site go a minute apart (http.ts `siteSpacing`): at once in the tests,
// which would otherwise wait for it; test/rythme-sites.test.ts sets the minute back to check it.
import { siteSpacing } from "../src/http.js";
siteSpacing.ms = 0;

// The work each test and each test file hand to `later` and the cut of what they left (test/fin-de-fichier.ts), told to
// these modules.
import { finDeFichier } from "../src/budget.js";
import type { AsyncLocalStorage } from "node:async_hooks";
import type { Fichier } from "./fin-de-fichier.js";
const fichiers = (globalThis as { fichiers?: AsyncLocalStorage<Fichier> }).fichiers;
finDeFichier.suivre = (work) => {
  const f = fichiers?.getStore();
  if (!f) return;
  f.travail.add(work);
  const fait = () => f.travail.delete(work);
  work.then(fait, fait);
};
finDeFichier.coupure = () => fichiers?.getStore()?.signal;

// A file that puts the modules in the Worker's context (test/contexte.ts `dansLeWorker`, `bases`, `cles`…) takes it
// back before its end (`horsWorker`, or each helper given nothing): the next file of the worker would otherwise run in
// it, its modules reading a store that does not hold what they need (« copie des communiqués absente du stockage » on
// /volcan after test/meteofrance-kv.test.ts, 29/11/2026), red or green as the files fall to the workers. A file that
// leaves it fails, by its name; the next one starts outside the Worker all the same.
import { afterAll, expect } from "vitest";
import { contexte, retirer, type Contexte } from "../src/contexte.js";
// What is left that counts: the Worker, a store, a binding, a database or a secret given (an empty set of them is none).
const laisse = (c: Contexte) =>
  Object.entries(c).flatMap(([k, v]) =>
    v === undefined || v === false || ((k === "bases" || k === "secrets") && !Object.values(v as object).some((x) => x !== undefined && x !== "")) ? [] : [k],
  );
// Once a file, in the modules all the files share: a file that loads its own (test/modules-neufs.ts) runs this file again
// in them, and drops them, its context with them.
const garde = globalThis as { contexteGarde?: string };
const fichier = expect.getState().testPath ?? "";
if (garde.contexteGarde !== fichier) {
  garde.contexteGarde = fichier;
  afterAll(() => {
    const reste = laisse(contexte());
    retirer();
    if (reste.length) throw new Error(`contexte laissé par ce fichier : ${reste.join(", ")} ; le reprendre à sa fin (test/contexte.ts horsWorker)`);
  });
}
