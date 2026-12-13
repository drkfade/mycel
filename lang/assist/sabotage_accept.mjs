// assist/sabotage_accept.mjs <real.bin> <out.bin> — sabotage 1: a model that ALWAYS says "accept" (every candidate gets the
// same maximal direct + ok logits; ties go to the edit grammar's own order). Same rules/vocab as the real file, so only the
// judgement is removed. The registered precision bar (>= 99%) must FAIL with this file.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const A = require(`${process.env.M7_DIST ?? "/tmp/m7/dist"}/src/assist.js`);
const m = A.loadModel(fs.readFileSync(process.argv[2]));
if (!m) throw new Error("real weights did not load");
const z = (n) => new Int8Array(n);
const out = A.packModel({ ...m, E: z(m.B * m.D), W1: z(m.H * m.D), W2: z(m.O * m.H), b0: new Int32Array(m.D), b1: new Int32Array(m.H),
  b2: Int32Array.from([100000, 100000, -100000, -100000]), meta: { ...m.meta, version: "sabotage-always-accept" } });
fs.writeFileSync(process.argv[3], out);
console.log("wrote", process.argv[3], out.length);
