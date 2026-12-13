/**
 * The relief of each ONF trail as its page draws it, for scripts/build-traces.py: the trail's sections put end to end
 * (traces.enChaine, from where its first section starts) and their relief (tools/parcours.ts reliefOf), by the code of
 * the page itself (web/data.ts enOrdre), so that the bundle, the tool and the page say the same climb.
 *
 * Reads on stdin { [nom]: [lon, lat, ele | null][][] }, its sections in the ONF's order with the altitudes the server
 * keeps (src/providers/traces.ts altitudes); writes on stdout { [nom]: Relief | null }.
 * Usage: npx tsx scripts/relief-sentiers.ts < sections.json > reliefs.json
 */
import { readFileSync } from "node:fs";
import { reliefOf } from "../src/tools/parcours.js";
import { enChaine, type Point } from "../src/providers/traces.js";

const input = JSON.parse(readFileSync(0, "utf8")) as Record<string, [number, number, number | null][][]>;
const out: Record<string, unknown> = {};
for (const [nom, sections] of Object.entries(input)) {
  const troncons = sections.map((s) => ({ points: s.map(([lon, lat, ele]): Point => (ele == null ? { lon, lat } : { lon, lat, ele })) }));
  const { chaine, ecarts_km } = enChaine(troncons, troncons[0]?.points[0]);
  out[nom] = reliefOf(chaine.map((x) => x.points), ecarts_km) ?? null;
}
process.stdout.write(JSON.stringify(out));
