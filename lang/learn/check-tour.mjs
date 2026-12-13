// Checks the interactive tour on /mycel/learn/, the reference on /mycel/docs/, and the Mycel site pages,
// using the playground bundle that visitors actually run (site/public/mycel/play/mycel.js):
//   1. every lesson & challenge starting code runs and prints what the lesson says it prints;
//   2. every exercise & challenge check REJECTS the untouched starting code and ACCEPTS its solution across all tests;
//   3. learn/index.html matches lessons.js, docs/index.html matches build-docs.mjs, and ?v= stamps are current;
//   4. every runnable code sample on /mycel/ and /mycel/docs/ compiles and runs cleanly in the playground bundle;
//   5. every internal link and #anchor resolves; every page's tags balance, ids are unique, and nav links /mycel/docs/.
// Run: node lang/learn/check-tour.mjs [--online]   (also run at the end of check.mjs)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import { loadLessons, render, splice, pagePath, appPagePath, renderAppPage, mycelDir, htmlPages, stamp, learnDir } from "./build-tour.mjs";
import glossary from "../../site/public/mycel/glossary.js";
import { projects } from "./app-course.mjs";
import { renderDocs, spliceDocs, docsPagePath } from "./build-docs.mjs";

const require = createRequire(import.meta.url);
require(path.join(mycelDir, "play/mycel.js"));
const Mycel = globalThis.Mycel;
const publicDir = path.resolve(mycelDir, "..");
const online = process.argv.includes("--online");
const siteOrigin = (process.env.MYCEL_SITE_ORIGIN || "https://ol1x.xyz").replace(/\/+$/, "");
const RELEASE_ARTIFACT_RE = /^mycel\/download\/[^/]+\.(?:zip|pkg|tar\.gz)$/;
const SEED = 7;
const fails = [];
const fail = (m) => { fails.push(m); console.log("  ✘ " + m); };
const ok = (m) => console.log("  ✔ " + m);
const run = (code, inputs = []) => Mycel.runSource(code, { inputs, seed: SEED, maxMillis: 5000 });
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

console.log("--- Mycel tour + docs + site (lang/learn/check-tour.mjs) ---");
const { levels, lessons, verdict, codeVerdict } = loadLessons();
if (levels.length !== 5) fail(`expected 5 levels, found ${levels.length}`);
if (lessons.length < 28 || lessons.length > 32) fail(`expected 28-32 lessons/challenges, found ${lessons.length}`);
for (const lv of levels) {
  const items = lessons.filter((l) => l.level === lv.num);
  if (!items.length) fail(`level ${lv.num} has no lessons`);
  else if (!items[items.length - 1].challenge || items[items.length - 1].id !== lv.challengeId) {
    fail(`level ${lv.num} must end with challenge ${lv.challengeId}`);
  }
}

async function grade(L, code) {
  const why = codeVerdict(L, code);
  if (why) return why;
  for (const t of L.tests) {
    const r = await run(code + (t.append || ""), t.inputs || []);
    const v = verdict(t, r);
    if (v) return v + (r.diagnosticsText ? `\n${r.diagnosticsText}` : "");
  }
  return "";
}

let interactive = 0;
let challengeCount = 0;
for (const [i, L] of lessons.entries()) {
  if (L.challenge) challengeCount++;
  const tag = `${i + 1}/${lessons.length} ${L.id}${L.challenge ? " [challenge]" : ""}`;
  const before = fails.length;
  const r = await run(L.code, L.inputs || []);
  const outp = (r.output || "").replace(/\s+$/, "");
  if (typeof L.out === "string") {
    if (!r.ok || outp !== L.out) fail(`${tag}: starting code printed ${JSON.stringify(outp)}${r.diagnosticsText ? " / " + r.diagnosticsText : r.error ? " / " + r.error.human : ""}, lesson says ${JSON.stringify(L.out)}`);
  } else if (L.id === "errors" || L.id === "corrections") {
    // the starting code is meant to fail, with the habit messages the lesson tells the reader to read
    if (r.ok || !/E0001|E0101|E0352/.test(r.diagnosticsText)) fail(`${tag}: starting code should fail with habit errors, got ${JSON.stringify(r.diagnosticsText || outp)}`);
  } else if (!r.ok || r.needInput) fail(`${tag}: starting code did not finish: ${r.diagnosticsText || (r.error && r.error.human) || "needs input"}`);
  const starter = await grade(L, L.code);
  if (!starter) fail(`${tag}: the exercise check accepts the untouched starting code`);
  const sol = await grade(L, L.solution);
  if (sol) fail(`${tag}: the lesson's own solution fails its check: ${sol}`);
  if (!L.hints || L.hints.length < 2) fail(`${tag}: needs at least two hints`);
  if (!L.commonMistakes || L.commonMistakes.length < 1) fail(`${tag}: needs at least 1 commonMistakes entry`);
  if (fails.length === before) { interactive++; ok(`${tag}: starter output ok; check rejects starter ("${starter.split("\n")[0]}"); solution passes (${L.tests.length} test${L.tests.length === 1 ? "" : "s"})`); }
}

// 2b. Verify progress finite course completion, legacy progress, export/import, offline compiler explain, and every commonMistakes entry
const storage = new Map();
const progCtx = { self: { localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) } }, TextEncoder, TextDecoder, btoa, atob };
vm.runInNewContext(fs.readFileSync(path.join(learnDir, "progress.js"), "utf8"), progCtx);
const ML = progCtx.self.MYCEL_LEARN;
if (!ML || ML.STORAGE_KEY !== "mycel.learn.v1" || ML.EXPORT_PREFIX !== "MYCEL1:") {
  fail("progress.js must define versioned STORAGE_KEY (mycel.learn.v1) and EXPORT_PREFIX (MYCEL1:)");
} else {
  ok(`progress storage is versioned (${ML.STORAGE_KEY}, ${ML.EXPORT_PREFIX})`);
}

// Check current and legacy snapshots, including completion after lessons are finished out of order.
{
  const legacy = {
    version: 1, xp: 90, daily: { count: 1 }, streak: { count: 8 }, sound: true,
    tour: { done: { [lessons.at(-1).id]: true }, code: { variables: 'print("hi")' }, unlocked: { 4: true }, at: "variables", xpById: { variables: 20 } },
    badges: { "level-4": "2026-11-24", "streak-7": "2026-11-24" },
    switching: { "switch-python": { done: { "part-1-hello": true } } },
  };
  storage.set(ML.STORAGE_KEY, JSON.stringify(legacy));
  const state = ML.loadState();
  const legacyCode = "MYCEL1:" + Buffer.from(JSON.stringify(legacy)).toString("base64url");
  const imported = ML.importProgressCode(legacyCode);
  if (!imported.ok || JSON.stringify(imported.state) !== JSON.stringify(state)
      || !state.tour.done[lessons.at(-1).id] || !state.tour.unlocked[4] || !state.badges["level-4"]
      || state.tour.at !== "variables" || state.tour.code.variables !== 'print("hi")'
      || !state.switching["switch-python"].done["part-1-hello"]
      || ["xp", "daily", "streak", "sound"].some((key) => key in state)
      || "xpById" in state.tour || "streak-7" in state.badges) {
    fail(`legacy progress migration failed: ${JSON.stringify(state)}`);
  } else ok("legacy localStorage and MYCEL1 backups retain lesson flags, code, unlocks and unit badges");

  storage.delete(ML.STORAGE_KEY);
  storage.set("mycel.tour.v2", JSON.stringify(legacy.tour));
  const older = ML.loadState();
  if (!older.tour.done[lessons.at(-1).id] || !older.tour.unlocked[4]) fail("legacy tour-only storage lost lesson flags or unlocks");
  storage.clear();

  const first = ML.courseProgress(state.tour, lessons);
  let complete;
  for (const lesson of lessons.slice(0, -1)) complete = ML.completeLesson(state, "tour", lesson, { allItems: lessons });
  const repeat = ML.completeLesson(state, "tour", lessons[0], { allItems: lessons });
  const roundTrip = ML.importProgressCode(ML.exportProgressCode(state));
  const tally = roundTrip.ok && ML.courseProgress(roundTrip.state.tour, lessons);
  if (first.done !== 1 || first.finished || !complete?.finished || !state.badges["tour-complete"]
      || !repeat.alreadyDone || repeat.newBadges.length || !tally.finished || tally.done !== lessons.length
      || !ML.renderHudHtml(tally).includes(`${lessons.length} of ${lessons.length}`)) {
    fail(`finite course progress failed: ${JSON.stringify({ first, complete, repeat, tally })}`);
  } else ok("finite tour completion ignores order and replays, and round-trips through export/import");
}

// Compiler & panic explain offline in bundle
{
  const diagExp = Mycel.explainDiagnostic && Mycel.explainDiagnostic("E0101");
  if (!diagExp || !diagExp.text) fail("Mycel.explainDiagnostic('E0101') missing in play/mycel.js");
  const badCompile = await run("elif true {\n  print(1)\n}");
  const compileAnalysis = ML.analyzeWrong({ lesson: lessons[0], code: "elif true {\n  print(1)\n}", runResult: badCompile });
  if (compileAnalysis.kind !== "compile" || compileAnalysis.code !== "E0101" || !compileAnalysis.explainText) {
    fail(`offline compile explanation failed: ${JSON.stringify(compileAnalysis)}`);
  } else ok(`offline compile explanation uses explain.ts (${compileAnalysis.code}, line ${compileAnalysis.line})`);

  const badPanic = await run("let xs = [1]\nprint(xs[5])");
  const panicAnalysis = ML.analyzeWrong({ lesson: lessons[0], code: "let xs = [1]\nprint(xs[5])", runResult: badPanic });
  if (panicAnalysis.kind !== "panic" || panicAnalysis.line !== 2 || !panicAnalysis.tip) {
    fail(`offline panic explanation failed: ${JSON.stringify(panicAnalysis)}`);
  } else ok(`offline panic explanation catches runtime line ${panicAnalysis.line}`);

  const diff = ML.diffOutputs("3 x coffee = 13.50", "3 x coffee = 13.5");
  if (diff.same || !diff.expHtml.includes("<mark class=\"diff-hi\">")) fail("diffOutputs did not highlight first difference");
  else ok("diffOutputs highlights first difference side-by-side");
}

// Every lesson's commonMistakes sampleWrong triggers its matching explanation without leaking full solution
let mistakeChecks = 0;
for (const L of lessons) {
  for (const m of L.commonMistakes || []) {
    if (!m.sampleWrong || !m.reason || !m.concept) { fail(`${L.id}: commonMistakes entry missing sampleWrong/reason/concept`); continue; }
    if (L.solution.length > 24 && m.reason.includes(L.solution)) { fail(`${L.id}: commonMistakes reason leaks full solution`); continue; }
    const wrongVerdict = await grade(L, m.sampleWrong);
    if (!wrongVerdict) { fail(`${L.id}: sampleWrong accidentally passed exercise check`); continue; }
    const r = await run(m.sampleWrong, L.tests?.[0]?.inputs || L.inputs || []);
    const got = (r.output || "").replace(/\s+$/, "");
    const matched = ML.matchMistake(L, m.sampleWrong, got);
    if (matched !== m) { fail(`${L.id}: sampleWrong did not trigger its commonMistakes entry (${m.concept})`); continue; }
    mistakeChecks++;
  }
}
ok(`verified ${mistakeChecks} commonMistakes sampleWrong explanations across all ${lessons.length} tour exercises`);

// 3. pages in sync with generators, path renders all lessons, assets stamped, zero external requests
const page = fs.readFileSync(pagePath, "utf8");
if (stamp(splice(page, render(lessons, levels))) !== page) fail("learn/index.html is out of date with lessons.js: run node lang/learn/build-tour.mjs");
else ok("learn/index.html static levels + lessons match lessons.js");
// Owner 28 Nov: the exercise editor starts empty (starter = ghost placeholder + Example box), never prefilled.
{
  const tourJs = fs.readFileSync(path.join(learnDir, "tour.js"), "utf8");
  const ideJs = fs.readFileSync(path.join(learnDir, "ide.js"), "utf8");
  if (/ed\.value\s*=[^;\n]*\?\?\s*lesson\.code/.test(tourJs) || !/track\.code\[lesson\.id\] \?\? ""/.test(tourJs)) fail("tour.js prefills the exercise editor with the starter (it must start empty)");
  else if (!/setExample\(demo \? "" : lesson\.code\)/.test(tourJs) || !/function exampleBox/.test(ideJs) || !/ed\.placeholder = code/.test(ideJs)) fail("tour.js/ide.js lost the Example box or the ghost placeholder");
  else ok("exercise editor starts empty with the starter as placeholder + Example box");
}

const pathNodes = [...page.matchAll(/data-node="([^"]+)"/g)].map((m) => m[1]);
if (pathNodes.length !== lessons.length || lessons.some((l) => !pathNodes.includes(l.id))) {
  fail(`learn/index.html learning path nodes (${pathNodes.length}) do not cover all ${lessons.length} lessons`);
} else {
  ok(`learn/index.html learning path renders all ${pathNodes.length} lessons`);
}

for (const file of [...htmlPages(), ...["site.css", "learn/learn.css", "learn/ide.css", "learn/progress.js", "learn/tour.js", "learn/ai/ai-learn.js"].map((rel) => path.join(mycelDir, rel))]) {
  const txt = fs.readFileSync(file, "utf8");
  const badAsset = txt.match(/<(?:script|img|iframe)\b[^>]+\bsrc=["'](?:https?:)?\/\/|<link\b(?=[^>]*\brel=["'](?:stylesheet|preconnect|dns-prefetch|prefetch|preload)["'])(?=[^>]*\bhref=["'](?:https?:)?\/\/)[^>]*>|(?:@import\s+|\burl\(\s*|\bfetch\s*\(\s*)["']?(?:https?:)?\/\/|new\s+XMLHttpRequest/i);
  if (badAsset) fail(`${path.relative(mycelDir, file)} makes an external request: ${badAsset[0]}`);
}
ok("Mycel pages and course assets make zero external requests");

const docsPage = fs.readFileSync(docsPagePath, "utf8");
const builtDocs = renderDocs();
if (stamp(spliceDocs(docsPage, builtDocs.html)) !== docsPage) fail("docs/index.html is out of date with lang/docs/: run node lang/learn/build-docs.mjs");
else ok(`docs/index.html matches lang/docs/ (${builtDocs.sectionCount} sections)`);

const pages = htmlPages();
for (const p of pages) {
  const h = fs.readFileSync(p, "utf8");
  glossary.validate(h);
  if (stamp(h) !== h) fail(`${path.relative(mycelDir, p)}: stale ?v= stamp (run build-tour.mjs)`);
  if (!h.includes('href="/mycel/docs/"')) fail(`${path.relative(mycelDir, p)}: missing /mycel/docs/ link in nav`);
}
{
  assert.throws(() => glossary.markup('<p><span data-glossary="made-up-key">something</span></p>'), /Unknown Mycel glossary key made-up-key/);
  const marked = glossary.markup("<p>A variable holds a value. A variable has a name.</p><pre>let variable = 4</pre>");
  assert.match(marked, /aria-describedby="mycel-glossary-variable">variable<\/button>/);
  assert.equal(glossary.markup(marked), marked);
  assert.match(marked, /<pre>let variable = 4<\/pre>/);
  assert.match(glossary.diagnostics("error: the type of this variable is unknown\n  1 | variable"), /data-glossary="type"/);
  ok("glossary checks term keys, accessible descriptions, unchanged code samples, and diagnostics");
}

const projectsPage = fs.readFileSync(appPagePath, "utf8");
if (projectsPage !== renderAppPage()) fail("learn/apps/index.html is out of date: run node lang/learn/build-tour.mjs");
if (!page.includes('href="/mycel/learn/apps/"')) fail("learn page is missing the build-an-app course link");
for (const lesson of projects.lessons) {
  const r = await run(lesson.code, lesson.inputs || []);
  if (!r.ok || r.needInput || (lesson.out !== undefined && r.output.trimEnd() !== lesson.out)) {
    fail(`build an app ${lesson.id}: starter failed: ${r.diagnosticsText || r.error?.human || r.output}`);
  } else if (!await grade(lesson, lesson.code)) fail(`build an app ${lesson.id}: starter passes the exercise`);
  else {
    const problem = await grade(lesson, lesson.solution);
    if (problem) fail(`build an app ${lesson.id}: solution failed: ${problem}`);
    else ok(`build an app ${lesson.id}: starter runs; exercise rejects starter and passes solution (${lesson.tests.length} checks)`);
  }
}
{
  const st = ML.loadState();
  const before = JSON.stringify(st.badges);
  for (const lesson of projects.lessons) ML.completeLesson(st, "projects", lesson, { allItems: projects.lessons });
  const restored = ML.importProgressCode(ML.exportProgressCode(st));
  if (!restored.ok || !ML.courseProgress(ML.trackState(restored.state, "projects"), projects.lessons).finished
      || JSON.stringify(st.badges) !== before) fail("project completion should persist without awarding badges");
  else ok("project course completion persists without badges");
}
const playPage = fs.readFileSync(path.join(mycelDir, "play/index.html"), "utf8");
const playV = (playPage.match(/worker\.js\?v=([0-9a-z]+)/) || [])[1];
const tourV = (page.match(/data-worker="\/mycel\/play\/worker\.js\?v=([0-9a-z]+)"/) || [])[1];
if (!playV || playV !== tourV) fail(`learn page worker version ${tourV} != playground's ${playV}`); else ok(`learn page uses the playground's worker (v=${playV})`);

// 4. home page + docs page runnable samples
const home = fs.readFileSync(path.join(mycelDir, "index.html"), "utf8");
let samples = 0;
for (const m of home.matchAll(/<pre data-(run|check)(?:="([^"]*)")?>([\s\S]*?)<\/pre><pre class="out( err)?">([\s\S]*?)<\/pre>/g)) {
  const [, kind, code, src, , shown] = m;
  const r = await run(unescape(src));
  const want = unescape(shown).replace(/\s+$/, "");
  if (kind === "run") { const got = (r.output || "").replace(/\s+$/, ""); if (!r.ok || got !== want) fail(`home sample prints ${JSON.stringify(got)}, page shows ${JSON.stringify(want)}`); else samples++; }
  else { const got = (r.diagnosticsText || "").replace(/main\.myc/g, "habit.myc").replace(/\s+$/, ""); if (r.ok || !got.includes(`[${code}]`) || got !== want) fail(`home error sample: compiler says ${JSON.stringify(got)}, page shows ${JSON.stringify(want)}`); else samples++; }
}
const link = home.match(/\/mycel\/play\/#code=([A-Za-z0-9_-]+)/);
const first = home.match(/<pre data-run>([\s\S]*?)<\/pre>/);
if (!link || Buffer.from(link[1], "base64url").toString("utf8") !== unescape(first[1])) fail("home 'edit and run' link does not open the sample shown next to it"); else samples++;
if (samples < 4) fail(`only ${samples} home samples verified`); else ok(`home page: ${samples} samples/links verified against the bundle`);

let docSamples = 0;
for (const m of docsPage.matchAll(/<a class="run-btn" href="\/mycel\/play\/#code=([A-Za-z0-9_-]+)">run<\/a><\/div>\s*<pre data-run><code>([\s\S]*?)<\/code><\/pre>/g)) {
  const [, b64, shown] = m;
  const src = unescape(shown);
  if (Buffer.from(b64, "base64url").toString("utf8") !== src) {
    fail(`docs sample run link does not match displayed code: ${src.slice(0, 40)}`);
    continue;
  }
  const r = await run(src);
  if (!r.ok) {
    fail(`docs sample failed to compile/run: ${src.slice(0, 40)} -> ${r.diagnosticsText || (r.error && r.error.human)}`);
    continue;
  }
  docSamples++;
}
const docsPreRunCount = [...docsPage.matchAll(/<pre data-run>/g)].length;
if (docSamples === 0 || docSamples !== docsPreRunCount) fail(`docs runnable samples mismatch: verified ${docSamples} of ${docsPreRunCount}`);
else ok(`docs page: ${docSamples}/${docsPreRunCount} code samples + playground links verified against the bundle`);

// 5. links, anchors, tag balance, unique ids
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const idsOf = (h) => new Set([...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
let links = 0;
const releaseUrls = new Set();
for (const p of pages) {
  const rel = path.relative(mycelDir, p);
  const h = fs.readFileSync(p, "utf8");
  const body = h.replace(/<script[\s\S]*?<\/script>/g, "<script></script>").replace(/<style[\s\S]*?<\/style>/g, "<style></style>").replace(/<!--[\s\S]*?-->/g, "");
  const stack = [];
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g)) {
    const [, close, name0] = m, name = name0.toLowerCase();
    if (VOID.has(name)) continue;
    if (!close) { stack.push(name); continue; }
    // <p> and <li> may be closed implicitly; pop them before matching
    while (stack.length && stack[stack.length - 1] !== name && ["p", "li", "summary"].includes(stack[stack.length - 1])) stack.pop();
    if (stack[stack.length - 1] === name) stack.pop(); else { fail(`${rel}: </${name}> closes <${stack[stack.length - 1] || "nothing"}>`); break; }
  }
  const left = stack.filter((t) => !["p", "li", "html", "head", "body"].includes(t));
  if (left.length) fail(`${rel}: unclosed <${left.join("> <")}>`);
  const ids = [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) fail(`${rel}: duplicate id ${dup.join(", ")}`);
  for (const m of h.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    let u = m[1];
    if (/^(https?:|mailto:|data:)/.test(u) || u.startsWith("#code=")) continue;
    const [pathPart, hash] = u.split("#");
    const target = pathPart ? (pathPart.startsWith("/") ? path.join(publicDir, pathPart.split("?")[0]) : path.resolve(path.dirname(p), pathPart.split("?")[0])) : p;
    let file = target;
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    const relPublic = path.relative(publicDir, file).split(path.sep).join("/");
    if (RELEASE_ARTIFACT_RE.test(relPublic)) {
      if (online) releaseUrls.add(`${siteOrigin}/${relPublic}`);
      links++;
      continue;
    }
    if (!fs.existsSync(file)) { fail(`${rel}: broken link ${u}`); continue; }
    if (hash && !hash.startsWith("code=") && !hash.startsWith("ex=") && file.endsWith(".html") && !idsOf(fs.readFileSync(file, "utf8")).has(hash)) fail(`${rel}: link ${u} points at a missing #${hash}`);
    links++;
  }
}
ok(`${pages.length} pages: ${links} internal links resolve, tags balance, ids unique`);
if (online && releaseUrls.size) {
  let verifiedOnline = 0;
  for (const url of releaseUrls) {
    try {
      let res = await fetch(url, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(10_000) });
      if (res.status === 405 || res.status === 501) res = await fetch(url, { method: "GET", headers: { range: "bytes=0-0" }, redirect: "follow", signal: AbortSignal.timeout(10_000) });
      if (!res.ok) fail(`online release artifact ${url}: HTTP ${res.status}`);
      else verifiedOnline++;
    } catch (e) {
      fail(`online release artifact ${url}: ${e.message}`);
    }
  }
  if (verifiedOnline === releaseUrls.size) ok(`online: ${verifiedOnline} release artifact(s) reachable on ${siteOrigin}`);
}

console.log(`\ntour: ${interactive}/${lessons.length} lessons+challenges verified (${lessons.length - challengeCount} lessons, ${challengeCount} challenges)`);
if (fails.length) { console.log(`FAILED: ${fails.length} problem(s)`); process.exit(1); }
console.log("tour + site checks PASSED");
