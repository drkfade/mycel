// Checks the 5-part "Switching to Mycel" lessons (lang/learn/switch-course.mjs, samples/switch/, site/public/mycel/for/<lang>/).
//   1. Every language has exactly 5 parts;
//   2. Every .myc snippet (Parts 1-4 + Part 5 starter & solution + CLI arg test) runs with lang/bin/mycel and matches recorded output;
//   3. Every Part 5 habit snippet fails `lang/bin/mycel check` with the exact recorded compiler diagnostic;
//   4. Every other-language snippet runs on installed toolchains (python3, node, javac, swiftc, clang++, go, rustc, dotnet);
//      missing toolchains are explicitly marked as unrun and never claimed as run;
//   5. Every exercise passes in the CLI and browser bundle and wrong submissions get the intended feedback;
//   6. Generated pages use the tour's workspace and one progress track and badge per language.
// Run: node lang/learn/check-switch.mjs   (also run from check.mjs)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { SWITCH_LANGS } from "./switch-course.mjs";
import {
  lessonExercises,
  samplesSwitchDir,
  siteForDir,
  renderLessonPage,
  renderExtraGuidePage,
  updateExistingGuideHtml
} from "./build-switch.mjs";
import { learnDir, loadLessons, mycelDir } from "./build-tour.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const mycelBin = path.resolve(here, "../bin/mycel");

console.log("--- Switching to Mycel lessons (lang/learn/check-switch.mjs) ---");
assert.ok(fs.existsSync(mycelBin), "lang/bin/mycel must exist");
assert.ok(fs.existsSync(path.join(samplesSwitchDir, "ply.json")), "samples/switch/ply.json must exist");
assert.ok(fs.existsSync(path.join(samplesSwitchDir, "ply_modules", "tensor", "ply.json")), "samples/switch/ply_modules/tensor must exist");

function hasCmd(cmd, probeArgs = ["--version"]) {
  try {
    execFileSync(cmd, probeArgs, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const toolchains = {
  python3: hasCmd("python3", ["--version"]),
  node: hasCmd("node", ["--version"]),
  javac: hasCmd("javac", ["-version"]) && hasCmd("java", ["-version"]),
  swiftc: hasCmd("swiftc", ["--version"]),
  "clang++": hasCmd("clang++", ["--version"]),
  go: hasCmd("go", ["version"]),
  rustc: hasCmd("rustc", ["--version"]),
  dotnet: hasCmd("dotnet", ["--version"])
};

function runMycel(langSlug, file, extraArgs = []) {
  const target = path.resolve(samplesSwitchDir, langSlug, file);
  const args = ["run", target, ...(extraArgs.length ? ["--", ...extraArgs] : [])];
  return execFileSync(mycelBin, args, { cwd: samplesSwitchDir, encoding: "utf8", timeout: 60000 })
    .replace(/\r\n/g, "\n")
    .trimEnd();
}

function checkMycel(langSlug, file) {
  const cwd = path.join(samplesSwitchDir, langSlug);
  try {
    execFileSync(mycelBin, ["check", file], { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 30000 });
    return { ok: true, stderr: "" };
  } catch (e) {
    return { ok: false, stderr: String(e.stderr || "").replace(/\r\n/g, "\n").trimEnd() };
  }
}

function runOther(ext, filePath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-switch-other-"));
  try {
    if (ext === "py") {
      return execFileSync("python3", [filePath], { encoding: "utf8", timeout: 20000 }).trimEnd();
    }
    if (ext === "ts") {
      return execFileSync("node", [filePath], { encoding: "utf8", timeout: 20000 }).trimEnd();
    }
    if (ext === "java") {
      fs.copyFileSync(filePath, path.join(tmp, "Main.java"));
      execFileSync("javac", ["Main.java"], { cwd: tmp, encoding: "utf8", timeout: 20000 });
      return execFileSync("java", ["Main"], { cwd: tmp, encoding: "utf8", timeout: 20000 }).trimEnd();
    }
    if (ext === "swift") {
      const bin = path.join(tmp, "prog");
      execFileSync("swiftc", [filePath, "-o", bin], { encoding: "utf8", timeout: 30000 });
      return execFileSync(bin, [], { encoding: "utf8", timeout: 20000 }).trimEnd();
    }
    if (ext === "cpp") {
      const bin = path.join(tmp, "prog");
      execFileSync("clang++", ["-std=c++17", filePath, "-o", bin], { encoding: "utf8", timeout: 20000 });
      return execFileSync(bin, [], { encoding: "utf8", timeout: 20000 }).trimEnd();
    }
    if (ext === "go") {
      return execFileSync("go", ["run", filePath], { encoding: "utf8", timeout: 30000 }).trimEnd();
    }
    if (ext === "rs") {
      const bin = path.join(tmp, "prog");
      execFileSync("rustc", [filePath, "-o", bin], { encoding: "utf8", timeout: 30000 });
      return execFileSync(bin, [], { encoding: "utf8", timeout: 20000 }).trimEnd();
    }
    throw new Error(`Unsupported extension: ${ext}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const browser = vm.createContext({ AbortController, setTimeout, clearTimeout, TextEncoder, TextDecoder, btoa, atob, URL });
for (const asset of ["play/mycel.js", "learn/progress.js"]) {
  vm.runInContext(fs.readFileSync(path.join(mycelDir, asset), "utf8"), browser, { filename: asset });
}
const { MYCEL_LEARN: progress, Mycel: compiler } = browser;
const { verdict } = loadLessons();
const runSource = (code) => compiler.runSource(code, { seed: 7 });

let exercisesVerified = 0;
let mistakesVerified = 0;
async function verifyExercise(lesson, slug) {
  const label = `${slug}/${lesson.id}`;
  const expected = lesson.tests[0];
  assert.ok(lesson.hints[0] && lesson.solution && typeof expected.out === "string", `${label}: missing hint, solution or output`);
  assert.ok(lesson.commonMistakes.length, `${label}: no common mistakes`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-switch-exercise-"));
  const solutionFile = path.join(tmp, "solution.myc");
  try {
    fs.writeFileSync(solutionFile, lesson.solution);
    assert.equal(runMycel(slug, solutionFile), expected.out, `${label}: CLI solution output`);
  } finally {
    fs.rmSync(solutionFile, { force: true });
    fs.rmdirSync(tmp);
  }

  const result = await runSource(lesson.solution);
  assert.equal(verdict(expected, result), "", `${label}: browser solution: ${result.diagnosticsText || result.output}`);
  const starter = await runSource(lesson.code);
  assert.ok(starter.ok && verdict(expected, starter), `${label}: starter must run without solving the exercise`);
  for (const mistake of lesson.commonMistakes) {
    assert.ok(mistake.sampleWrong && mistake.concept && mistake.reason, `${label}: incomplete common mistake`);
    const wrong = await runSource(mistake.sampleWrong);
    assert.ok(verdict(expected, wrong), `${label}: wrong answer passed`);
    const analysis = progress.analyzeWrong({
      lesson, code: mistake.sampleWrong, runResult: wrong, expectedOut: expected.out,
    });
    assert.equal(analysis.matched, mistake, `${label}: wrong answer did not match ${mistake.concept}: ${wrong.diagnosticsText || wrong.output}`);
    assert.ok(progress.renderExplainHtml(analysis).includes(progress.esc(mistake.reason)), `${label}: explanation omitted the habit`);
    mistakesVerified++;
  }
  exercisesVerified++;
}

function verifyTrack(lang, exercises) {
  const id = `switch-${lang.slug}`;
  const state = progress.defaultState();
  const adjacent = `switch-${SWITCH_LANGS.find((other) => other !== lang).slug}`;
  // Passing the project early cannot award the five-part badge.
  for (const lesson of [...exercises].reverse()) {
    const result = progress.completeLesson(state, id, lesson, { allItems: exercises });
    assert.equal(result.newBadges.some((b) => b.id === id), lesson === exercises[0], `${id}: badge awarded at the wrong time`);
  }
  assert.ok(state.badges[id] && !state.badges[adjacent], `${id}: wrong badge unlocked`);
  assert.equal(progress.BADGE_CATALOG.find((b) => b.id === id).title, `${lang.name} → Mycel`);
  const repeat = progress.completeLesson(state, id, exercises[0], { allItems: exercises });
  assert.ok(repeat.alreadyDone && repeat.finished && repeat.newBadges.length === 0, `${id}: repeat changed course progress`);
  const imported = progress.importProgressCode(progress.exportProgressCode(state));
  assert.ok(imported.ok, `${id}: progress failed to import`);
  const tally = progress.courseProgress(progress.trackState(imported.state, id), exercises);
  assert.ok(tally.finished && tally.done === 5 && tally.total === 5, `${id}: wrong completion count ${JSON.stringify(tally)}`);
  assert.equal(Object.keys(progress.trackState(imported.state, adjacent).done).length, 0);
  assert.equal(Object.keys(imported.state.tour.done).length, 0);
  assert.equal(Object.keys(imported.state.ai.done).length, 0);
}

let failed = 0;
let mycelVerified = 0;
let habitsVerified = 0;
let otherRunVerified = 0;
const unrunLangs = [];

const fail = (msg) => { failed++; console.error(`  ✘ ${msg}`); };

for (const lang of SWITCH_LANGS) {
  if (lang.parts.length !== 5) {
    fail(`${lang.slug}: expected 5 parts, found ${lang.parts.length}`);
    continue;
  }

  const exercises = lessonExercises(lang);
  verifyTrack(lang, exercises);
  const hasTool = !!toolchains[lang.toolchain];
  if (!hasTool) unrunLangs.push(`${lang.name} (${lang.toolchain} not installed)`);

  for (const [i, part] of lang.parts.entries()) {
    const exercise = exercises[i];
    await verifyExercise(exercise, lang.slug);
    if (part.num < 5) {
      const mycPath = path.join(samplesSwitchDir, lang.slug, part.mycFile);
      const otherPath = path.join(samplesSwitchDir, lang.slug, part.otherFile);
      if (!fs.existsSync(mycPath)) { fail(`${lang.slug}: missing ${part.mycFile}`); continue; }
      if (!fs.existsSync(otherPath)) { fail(`${lang.slug}: missing ${part.otherFile}`); continue; }

      // No // comments in .myc samples (comments use #; // is floor division)
      const mycText = fs.readFileSync(mycPath, "utf8");
      if (/^\s*\/\//m.test(mycText)) fail(`${lang.slug}/${part.mycFile}: has // comment line`);

      const demo = await runSource(exercise.demos[part.mycFile]);
      assert.equal(verdict({ out: part.mycOut }, demo), "", `${lang.slug}/${part.mycFile}: browser demo: ${demo.diagnosticsText || demo.output}`);
      const actual = runMycel(lang.slug, part.mycFile);
      if (actual === part.mycOut) {
        mycelVerified++;
        console.log(`  ✔ ${lang.slug}/${part.mycFile}`);
      } else {
        fail(`${lang.slug}/${part.mycFile} output mismatch:\n--- ACTUAL ---\n${actual}\n--- EXPECTED ---\n${part.mycOut}`);
      }

      if (hasTool) {
        const otherActual = runOther(lang.ext, otherPath);
        if (part.otherOut !== null && otherActual !== part.otherOut) {
          fail(`${lang.slug}/${part.otherFile} output mismatch:\n--- ACTUAL ---\n${otherActual}\n--- EXPECTED ---\n${part.otherOut}`);
        } else {
          otherRunVerified++;
          console.log(`  ✔ ${lang.slug}/${part.otherFile} (${lang.toolchain})`);
        }
      } else {
        console.log(`  • ${lang.slug}/${part.otherFile}: unrun (${lang.toolchain} not installed)`);
      }
    } else {
      for (const h of part.habits) {
        const demo = await runSource(exercise.demos[h.file]);
        const message = h.diag.split("\n")[0].replace(/^error \[\w+\]: /, "");
        assert.ok(!demo.ok && demo.diagnostics.some((d) => d.message === message), `${lang.slug}/${h.file}: browser habit diagnostic: ${demo.diagnosticsText}`);
        const res = checkMycel(lang.slug, h.file);
        if (res.ok) {
          fail(`${lang.slug}/${h.file}: expected habit error, compiled OK`);
        } else if (res.stderr !== h.diag) {
          fail(`${lang.slug}/${h.file} diagnostic mismatch:\n--- ACTUAL ---\n${res.stderr}\n--- EXPECTED ---\n${h.diag}`);
        } else {
          habitsVerified++;
          console.log(`  ✔ ${lang.slug}/${h.file} diagnostic`);
        }
      }

      const starterOut = runMycel(lang.slug, part.starterFile);
      if (starterOut === part.starterOut) {
        mycelVerified++;
        console.log(`  ✔ ${lang.slug}/${part.starterFile}`);
      } else {
        fail(`${lang.slug}/${part.starterFile} output mismatch`);
      }

      const solOut = runMycel(lang.slug, part.solutionFile);
      if (solOut === part.solutionOut) {
        mycelVerified++;
        console.log(`  ✔ ${lang.slug}/${part.solutionFile}`);
      } else {
        fail(`${lang.slug}/${part.solutionFile} output mismatch:\n--- ACTUAL ---\n${solOut}\n--- EXPECTED ---\n${part.solutionOut}`);
      }

      const cliOut = runMycel(lang.slug, part.solutionFile, part.cliTestArgs);
      if (cliOut === part.cliTestOut) {
        mycelVerified++;
        console.log(`  ✔ ${lang.slug}/${part.solutionFile} (CLI args)`);
      } else {
        fail(`${lang.slug}/${part.solutionFile} CLI args mismatch:\n--- ACTUAL ---\n${cliOut}\n--- EXPECTED ---\n${part.cliTestOut}`);
      }
    }
  }

  // Verify generated lesson page & guide page
  const lessonPath = path.join(siteForDir, lang.slug, "lessons", "index.html");
  const html = fs.existsSync(lessonPath) ? fs.readFileSync(lessonPath, "utf8") : "";
  if (html !== renderLessonPage(lang)) {
    fail(`for/${lang.slug}/lessons/index.html is out of date: run node lang/learn/build-switch.mjs`);
  } else {
    for (const asset of ["ide.js", "progress.js", "tour.js", "lessons.js"]) {
      const url = `/mycel/learn/${asset}?v=`;
      assert.ok(html.includes(`<script src="${url}`) && fs.existsSync(path.join(learnDir, asset)), `${lang.slug}: page must load ${asset}`);
    }
    assert.equal((html.match(/data-node="/g) || []).length, 5, `${lang.slug}: expected five path nodes`);
    assert.equal((html.match(/data-try="/g) || []).length, exercises.flatMap((l) => Object.keys(l.demos)).length, `${lang.slug}: missing Try it control`);
    assert.equal((html.match(/data-try-exercise/g) || []).length, 5, `${lang.slug}: missing exercise control`);
    console.log(`  ✔ for/${lang.slug}/lessons/index.html matches build-switch.mjs`);
  }

  const guidePath = path.join(siteForDir, lang.slug, "index.html");
  const guideHtml = fs.existsSync(guidePath) ? fs.readFileSync(guidePath, "utf8") : "";
  if (!guideHtml.includes(`/mycel/for/${lang.slug}/lessons/`)) {
    fail(`for/${lang.slug}/index.html does not link to /mycel/for/${lang.slug}/lessons/`);
  }
  if (lang.slug === "csharp" || lang.slug === "cpp") {
    if (guideHtml !== renderExtraGuidePage(lang)) {
      fail(`for/${lang.slug}/index.html is out of date: run node lang/learn/build-switch.mjs`);
    }
  } else if (updateExistingGuideHtml(lang.slug, guideHtml) !== guideHtml) {
    fail(`for/${lang.slug}/index.html needs update: run node lang/learn/build-switch.mjs`);
  }
}

// Verify learn/index.html links to the switching lessons
const learnIndex = fs.readFileSync(path.join(mycelDir, "learn", "index.html"), "utf8");
for (const lang of SWITCH_LANGS) {
  if (!learnIndex.includes(`/mycel/for/${lang.slug}/lessons/`)) {
    fail(`learn/index.html missing link to /mycel/for/${lang.slug}/lessons/`);
  }
}

if (failed) {
  console.error(`Switching lessons: ${failed} problem(s)`);
  process.exitCode = 1;
} else {
  console.log(
    `Switching lessons PASSED: ${SWITCH_LANGS.length} languages x 5 parts | ` +
    `${exercisesVerified} checked exercises | ${mistakesVerified} matching wrong answers | ` +
    `${mycelVerified} Mycel runs | ${habitsVerified} habit diagnostics | ` +
    `${otherRunVerified} other-language runs` +
    (unrunLangs.length ? ` | unrun: ${unrunLangs.join(", ")}` : "")
  );
}
