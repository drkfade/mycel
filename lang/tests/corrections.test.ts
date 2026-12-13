// M6: `-ac` / `-aac` / `-aacs` (apply corrections in memory, then run), the safe/risky classes and the confirmation menus.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { check } from "../src/host";
import { FIX_RISK, classifyFix } from "../src/diag";
import { HABITS } from "../src/habits";
import { applyCorrections, chooseCorrections } from "../src/corrections";
import { Confirmer, Prompter, SKIP_WARNING } from "../src/confirm";
import { main } from "../src/cli";

const CLI = path.resolve(__dirname, "../src/cli.js");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-m6-"));
let n = 0;
function fixture(text: string): string {
  const f = path.join(scratch, `f${n++}.myc`);
  fs.writeFileSync(f, text);
  return f;
}
/** No terminal: stdin is a closed pipe, exactly like CI. */
function cli(args: string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", input: "", timeout: 30000 });
  return { out: r.stdout, err: r.stderr, code: r.status };
}
/** A person typing the given answers; records every question so a test can prove nothing was asked. */
function scripted(answers: string[], interactive = true): Prompter & { asked: string[]; said: string[] } {
  const asked: string[] = [], said: string[] = [];
  return { interactive, asked, said, say: (l) => said.push(l), ask: async (q) => { asked.push(q); return answers.shift() ?? null; } };
}
const checkOf = (file: string) => (text: string) => check({ source: text, file }).diagnostics;
async function correct(text: string, count: "first" | "all", p: Prompter, skipAll = false) {
  const said: string[] = [];
  const r = await applyCorrections({ text, file: "t.myc", count, confirm: new Confirmer(p, skipAll), say: (l) => said.push(l), check: checkOf("t.myc") });
  return { ...r, said };
}

const HABIT = `// greet\nlet name = "Ada"\nprint(name)\n`;
const TYPO = `let name = "Ada"\nprnt(name)\n`;
const TWO = `// greet\nlet name = "Ada"\nprnt(name)\n`;
const AMBIGUOUS = `let car = 1\nlet cat = 2\nprint(cax)\n`;
const RANGE = `for i in 0..3 { print(i) }\n`;

test("-ac on a habit fixture: applies the comment fix, prints the line, the file is untouched", () => {
  const f = fixture(HABIT);
  const r = cli(["run", f, "-ac"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /^line 1: \/\/ -> # \(comment syntax\)$/m);
  assert.equal(r.out, "Ada\n");
  assert.equal(fs.readFileSync(f, "utf8"), HABIT);
});

test("-ac on a did-you-mean fixture: prnt -> print", () => {
  const f = fixture(TYPO);
  const r = cli(["run", f, "--apply-correction"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /^line 2: prnt -> print \(did you mean\)$/m);
  assert.equal(r.out, "Ada\n");
  assert.equal(fs.readFileSync(f, "utf8"), TYPO);
});

test("-ac applies only the first correction; -aac applies all", () => {
  const first = cli(["run", fixture(TWO), "-ac"]);
  assert.match(first.err, /line 1: \/\/ -> #/);
  assert.doesNotMatch(first.err, /line 3: prnt ->/, "only the first correction is applied");
  assert.notEqual(first.code, 0, "the typo is still there, so the run fails: " + first.err);
  assert.match(first.err, /prnt/);
  const all = cli(["run", fixture(TWO), "-aac"]);
  assert.equal(all.code, 0, all.err);
  assert.match(all.err, /line 1: \/\/ -> #/);
  assert.match(all.err, /line 3: prnt -> print \(did you mean\)/);
  assert.equal(all.out, "Ada\n");
});

test("--apply-all-corrections is the long form of -aac, and -aac leaves the file alone", () => {
  const f = fixture(TWO);
  const r = cli(["run", f, "--apply-all-corrections"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(f, "utf8"), TWO);
});

test("-aacs saves the corrections; the saved file runs clean and passes fmt --check", () => {
  const f = fixture(TWO);
  const r = cli(["run", f, "-aacs"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /saved .*\(2 correction\(s\)\)/);
  assert.equal(fs.readFileSync(f, "utf8"), `# greet\nlet name = "Ada"\nprint(name)\n`);
  const again = cli(["run", f]);
  assert.equal(again.code, 0, again.err);
  const fmt = cli(["fmt", f, "--check"]);
  assert.equal(fmt.code, 0, fmt.out + fmt.err);
});

test("--apply-all-corrections-save on a did-you-mean fixture", () => {
  const f = fixture(TYPO);
  const r = cli(["run", f, "--apply-all-corrections-save"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(f, "utf8"), `let name = "Ada"\nprint(name)\n`);
});

test("a file with no corrections says so and runs", () => {
  const f = fixture(`print("hi")\n`);
  const r = cli(["run", f, "-aac"]);
  assert.equal(r.code, 0);
  assert.match(r.err, /no corrections to apply/);
  assert.equal(r.out, "hi\n");
});

test("classes: one candidate is safe, 2+ candidates is risky, a deletion is risky, the range migration is risky", async () => {
  const safe = collectFix(TYPO), amb = collectFix(AMBIGUOUS), range = await correct(RANGE, "all", scripted([], false));
  assert.equal(safe.risk, "safe");
  assert.equal(amb.risk, "risky");
  assert.deepEqual(amb.alternatives, ["car", "cat", "max"], "the built-in `max` is a third close match");
  assert.equal(classifyFix("E0101", { replacement: "", original: "fn" }), "risky");
  assert.equal(range.refused.length, 1, "W0223 range migration must be risky, so with no terminal it is refused");
  assert.equal(range.refused[0].to, "for i in 0..3 - 1 { print(i) }");
});
function collectFix(text: string) {
  const d = check({ source: text, file: "t.myc" }).diagnostics.find((x) => x.fix)!;
  return { risk: d.fix!.risk, alternatives: d.fix!.alternatives };
}

test("every fix code the habit table produces has an entry in the risk table (nothing is classed by accident)", () => {
  const codes = new Set<string>();
  for (const h of HABITS) {
    if (h.ok) continue;
    for (const d of check({ source: h.probe + "\n", file: "t.myc" }).diagnostics) if (d.fix) codes.add(d.code);
  }
  assert.ok(codes.size >= 3);
  for (const c of codes) assert.ok(c in FIX_RISK, `${c} carries a fix but is not in FIX_RISK (diag.ts)`);
});

test("risky + y: a deletion-free risky fix (range) is applied after `y`, and the prompt reads Apply \"...\"? [y/N]", async () => {
  const p = scripted(["y"]);
  const r = await correct(RANGE, "all", p);
  assert.equal(p.asked.length, 1);
  assert.match(p.asked[0], /^Apply "line 1: for i in 0\.\.3 \{ print\(i\) \} -> for i in 0\.\.3 - 1 \{ print\(i\) \} \(range migration\)"\? \[y\/N\] $/);
  assert.equal(r.applied.length, 1);
  assert.match(r.text, /^# mycel: ranges=inclusive\nfor i in 0\.\.3 - 1/);
});

test("risky + n (and a bare Enter): not applied, declined, and the text is unchanged", async () => {
  for (const answer of ["n", ""]) {
    const r = await correct(RANGE, "all", scripted([answer]));
    assert.equal(r.applied.length, 0);
    assert.equal(r.declined.length, 1);
    assert.equal(r.text, RANGE);
  }
});

test("ambiguous near-miss: numbered pick applies the chosen candidate; skip applies nothing", async () => {
  const p = scripted(["2"]);
  const r = await correct(AMBIGUOUS, "all", p);
  assert.match(p.said.join("\n"), /1\) car\n\s+2\) cat\n\s+3\) max\n\s+s\) skip/);
  assert.equal(r.text, `let car = 1\nlet cat = 2\nprint(cat)\n`);
  assert.match(r.said[0], /line 3: cax -> cat \(did you mean\)/);
  const skipped = await correct(AMBIGUOUS, "all", scripted(["s"]));
  assert.equal(skipped.text, AMBIGUOUS);
  assert.equal(skipped.declined.length, 1);
});

test("-aacs never saves a declined correction", async () => {
  // quiet program: the test reporter shares stdout, so nothing here may print there
  const quiet = `for i in 0..3 { let y = i }\n`;
  const f = fixture(`// note\n${quiet}`);
  const errs: string[] = [];
  const spy = console.error; console.error = (...a: unknown[]) => { errs.push(a.join(" ")); };
  let code: number;
  try { code = await main(["run", f, "-aacs"], { prompter: scripted(["n"]) }); } finally { console.error = spy; }
  assert.equal(fs.readFileSync(f, "utf8"), `# note\n${quiet}`, "the comment (safe) is saved, the declined range migration is not: " + errs.join("\n"));
  assert.equal(code, 0, errs.join("\n"));
  assert.match(errs.join("\n"), /saved .*\(1 correction\(s\)\)/);
});

test("no terminal: a risky correction is refused, listed, exit 3, nothing run, file untouched", () => {
  const f = fixture(RANGE);
  const r = cli(["run", f, "-aacs"]);
  assert.equal(r.code, 3, r.err);
  assert.match(r.err, /1 risky correction\(s\) were NOT applied/);
  assert.match(r.err, /line 1: for i in 0\.\.3 \{ print\(i\) \} -> for i in 0\.\.3 - 1 \{ print\(i\) \} \(range migration, risky\)/);
  assert.equal(r.out, "", "nothing runs");
  assert.equal(fs.readFileSync(f, "utf8"), RANGE);
});

test("no terminal: an ambiguous near-miss is refused too, safe ones in the same file are still applied in memory (not run)", () => {
  const f = fixture(`// c\n${AMBIGUOUS}`);
  const r = cli(["run", f, "-aac"]);
  assert.equal(r.code, 3, r.err);
  assert.match(r.err, /line 1: \/\/ -> # \(comment syntax\)/);
  assert.match(r.err, /line 4: cax -> car \(did you mean, risky\)/);
});

test("-dsc applies risky corrections without asking and prints one warning", () => {
  const f = fixture(`${RANGE}`);
  const r = cli(["run", f, "-aac", "-dsc"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err.split("\n").filter((l) => l.startsWith("warning: --dangerously-skip-confirmation")).length, 1);
  assert.match(r.err, /line 1: for i in 0\.\.3 \{ print\(i\) \} -> for i in 0\.\.3 - 1/);
  assert.equal(r.out, "0\n1\n2\n");
  const long = cli(["run", fixture(AMBIGUOUS), "-aac", "--dangerously-skip-confirmation"]);
  assert.match(long.err, /line 3: cax -> car \(did you mean\)/, "the first candidate is picked");
});

test("-dsc removes every confirmation menu: nothing is asked, y/n and numbered picks both answer themselves", async () => {
  const p = scripted([], true);
  const r = await correct(AMBIGUOUS + RANGE, "all", p, true);
  assert.equal(p.asked.length, 0);
  assert.equal(r.applied.length, 2);
  assert.ok(p.said.filter((l) => l === SKIP_WARNING).length === 1, "one warning only");
  const c = new Confirmer(scripted([], false), true);
  assert.equal(await c.yesNo("Allow x?"), "yes");
  assert.equal(await c.pick("which?", ["a", "b"]), 0);
  const strict = new Confirmer(scripted([], false), false);
  assert.equal(await strict.yesNo("Allow x?"), "unavailable");
});

test("help and explain mention the flags", () => {
  const h = cli(["help", "run"]);
  for (const f of ["-ac", "-acs", "--apply-correction-save", "-aac", "-aacs", "-dsc", "--apply-correction", "--apply-all-corrections-save", "--dangerously-skip-confirmation"]) assert.ok(h.out.includes(f), f);
  const e = cli(["explain", "corrections"]);
  assert.match(e.out, /SAFE/);
  assert.match(e.out, /RISKY/);
});

test("ply install accepts -dsc / --dangerously-skip-confirmation (it is a confirmation menu too)", () => {
  const dir = fs.mkdtempSync(path.join(scratch, "proj-"));
  const made = spawnSync(process.execPath, [CLI, "new", "demo"], { cwd: dir, encoding: "utf8", input: "" });
  assert.equal(made.status, 0, made.stderr);
  for (const flag of ["-dsc", "--dangerously-skip-confirmation"]) {
    const r = spawnSync(process.execPath, [CLI, "install", "nosuchpkg", flag], { cwd: path.join(dir, "demo"), encoding: "utf8", input: "" });
    assert.doesNotMatch(r.stderr, /unknown (flag|option)/, r.stderr);
    assert.match(r.stderr, /not found in the registry/);
  }
});

test("-acs / --apply-correction-save: first correction only, run, then save just that one", () => {
  for (const flag of ["-acs", "--apply-correction-save"]) {
    const f = fixture(TWO);
    const r = cli(["run", f, flag]);
    assert.match(r.err, /saved .*\(1 correction\(s\)\)/, r.err);
    assert.equal(fs.readFileSync(f, "utf8"), TWO.replace("// greet", "# greet"), "only the first correction is saved, the typo is left");
    assert.notEqual(r.code, 0, "the typo that was not corrected still fails the run");
  }
  const g = fixture(TYPO);
  const ok = cli(["run", g, "-acs"]);
  assert.equal(ok.code, 0, ok.err);
  assert.equal(fs.readFileSync(g, "utf8"), TYPO.replace("prnt", "print"));
  const h = cli(["run", fixture(RANGE), "-acs"]);
  assert.equal(h.code, 3, "risky first correction, no terminal: refused");
});

test("chooser: the deterministic chooser ranks top to bottom and abstains when nothing is offered", () => {
  const ds = check({ source: TWO, file: "t.myc" }).diagnostics;
  const c = chooseCorrections(ds, TWO);
  assert.equal(c.abstain, false);
  assert.ok(c.candidates.length >= 1);
  const none = chooseCorrections(check({ source: `print("hi")\n`, file: "t.myc" }).diagnostics, `print("hi")\n`);
  assert.deepEqual(none, { candidates: [], abstain: true });
});

test("chooser seam: a custom chooser picks and orders, but never decides safety, never invents an edit", async () => {
  // a chooser that abstains: nothing is offered
  const abstain = await applyCorrections({ text: TYPO, file: "t.myc", count: "all", confirm: new Confirmer(scripted([], false)), say: () => {},
    check: checkOf("t.myc"), choose: () => ({ candidates: [], abstain: true }) });
  assert.equal(abstain.text, TYPO);
  // a chooser that insists the risky range migration is fine, and points at garbage indices too: still risky, garbage ignored
  const pushy = await applyCorrections({ text: RANGE, file: "t.myc", count: "all", confirm: new Confirmer(scripted([], false)), say: () => {},
    check: checkOf("t.myc"), choose: (ds) => ({ candidates: [{ diagnostic: 99 }, ...ds.map((_, i) => ({ diagnostic: i })), { diagnostic: -1 }], abstain: false }) });
  assert.equal(pushy.refused.length, 1, "risk comes from FIX_RISK after the chooser, so no terminal still refuses");
  assert.equal(pushy.text, RANGE);
  // a chooser may prefer another tied candidate (reorder), the pick still goes through the risky menu
  const p = scripted(["1"]);
  const pick = await applyCorrections({ text: AMBIGUOUS, file: "t.myc", count: "first", confirm: new Confirmer(p), say: () => {},
    check: checkOf("t.myc"), choose: (ds) => ({ candidates: ds.map((_, i) => ({ diagnostic: i, alternative: 1 })), abstain: false }) });
  assert.match(p.said.join("\n"), /1\) cat\n\s+2\) car/);
  assert.equal(pick.text, `let car = 1\nlet cat = 2\nprint(cat)\n`);
});
