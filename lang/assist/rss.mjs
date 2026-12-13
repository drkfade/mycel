// M7 RSS (owner 19:15 bar): max RSS of one -ac run per process, plain check vs rules chooser vs model chooser, through
// M6 applyCorrections. Usage: /usr/bin/time -l node assist/rss.mjs plain|rules|model <one-case.jsonl>  (L=<dist/src>, W=<weights>)
import fs from "node:fs"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const L = process.env.L ?? new URL("../dist/src", import.meta.url).pathname;
const { check } = require(`${L}/host.js`); const C = require(`${L}/corrections.js`); const A = require(`${L}/assist.js`);
const [mode, file] = process.argv.slice(2);
const c = JSON.parse(fs.readFileSync(file, "utf8").trim().split("\n")[0]);
const chk = c.project ? (t) => check({ source: t, file: c.project.entry, roots: [c.project.dir] }).diagnostics : (t) => check({ source: t, file: "main.myc" }).diagnostics;
const project = c.project ? [{ text: c.text }, ...c.project.others.map((t) => ({ text: t }))] : undefined;
let choose;
if (mode === "model") choose = A.modelChooser(A.loadModel(fs.readFileSync(process.env.W ?? new URL("weights/m7-corrector.bin", import.meta.url).pathname)), C.chooseCorrections, chk, project);
if (mode === "plain") { console.log(mode, chk(c.text).length); }
else {
  const confirm = { yesNo: async () => "no", pick: async () => "skip" };
  const r = await C.applyCorrections({ text: c.text, file: "main.myc", count: "all", confirm, say: () => {}, check: chk, choose });
  console.log(mode, r.applied.length, r.declined.length);
}
