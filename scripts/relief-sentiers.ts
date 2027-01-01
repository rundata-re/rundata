/**
 * The relief of each ONF trail as its page draws it, for scripts/build-traces.py: the walk from one end to
 * the other, or its sections end to end, by the code of the page itself (tools/marche.ts marcher), so that the bundle, the tool and the page say the same climb.
 *
 * Reads on stdin { [nom]: { sections: [lon, lat, ele | null][][], cas?, bouts? } }, its sections in the ONF's order with the altitudes the server
 * keeps (src/providers/traces.ts altitudes); writes on stdout { [nom]: Relief | null }.
 * Usage: npx tsx scripts/relief-sentiers.ts < sections.json > reliefs.json
 */
import { readFileSync } from "node:fs";
import { marcher } from "../src/tools/marche.js";
import { type CasSentier, type Point } from "../src/providers/traces.js";

const input = JSON.parse(readFileSync(0, "utf8")) as Record<string, { sections: [number, number, number | null][][]; cas?: CasSentier; bouts?: [number, number][] }>;
const out: Record<string, unknown> = {};
for (const [nom, { sections, cas, bouts }] of Object.entries(input)) {
  const troncons = sections.map((s) => ({ points: s.map(([lon, lat, ele]): Point => (ele == null ? { lon, lat } : { lon, lat, ele })) }));
  out[nom] = marcher(troncons, cas, bouts?.map(([lon, lat]) => ({ lon, lat }))).relief ?? null;
}
process.stdout.write(JSON.stringify(out));
