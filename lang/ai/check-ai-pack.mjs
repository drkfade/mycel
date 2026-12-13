// check-ai-pack.mjs — proofs for the day-1 AI support pack (M5):
//   1. prompt_pack.md: every example is run with the repo CLI (`mycel check` clean, `mycel run` prints the shown output)
//   2. mycel.gbnf: accepts every parseable, warning-free Mycel sample in lang/ + docs, rejects the known-bad snippets,
//      and never accepts a mutated sample the real parser rejects
//   3. mcp/server.mjs: stdio handshake, search/get/list answers, no traversal, no network/child-process/write code
//   4. plain-Markdown reachability: llms.txt + the AI files are text, no HTML shell; site copies match lang/ai
// Run:  cd lang && npm run build && node ai/check-ai-pack.mjs        (needs dist/; no model, no network)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { parseGBNF, recognize } from "./gbnf.mjs";
import { samples, realParse, LANG, REPO, SITE } from "./corpus.mjs";

const CLI = path.join(LANG, "bin/mycel");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-ai-pack-"));
let failures = 0;
const check = (name, fn) => {
  try { const note = fn(); console.log(`ok   ${name}${note ? " — " + note : ""}`); }
  catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.message).split("\n").join("\n     ")}`); }
};
const checkAsync = async (name, fn) => {
  try { const note = await fn(); console.log(`ok   ${name}${note ? " — " + note : ""}`); }
  catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.message).split("\n").join("\n     ")}`); }
};
const mycel = (...args) => { try { return { out: execFileSync("node", [CLI, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), code: 0 }; } catch (e) { return { out: (e.stdout ?? "") + (e.stderr ?? ""), code: e.status ?? 1 }; } };

// ---------------------------------------------------------------- 1. prompt pack
const pack = fs.readFileSync(path.join(LANG, "ai/prompt_pack.md"), "utf8");
const blocks = [...pack.matchAll(/```mycel\n([\s\S]*?)```\n\nOutput:\n\n```text\n([\s\S]*?)\n```/g)].map((m) => ({ code: m[1], out: m[2] }));
check("prompt pack: 5 examples with shown output", () => { assert.equal(blocks.length, 5, `expected 5 example+output pairs, found ${blocks.length}`); return "5 pairs"; });
blocks.forEach((b, i) => {
  const f = path.join(tmp, `pack${i + 1}.myc`);
  fs.writeFileSync(f, b.code);
  check(`prompt pack: example ${i + 1} \`mycel check\` is clean`, () => {
    const r = mycel("check", f);
    assert.ok(r.code === 0 && /no problems found/.test(r.out), `mycel check said:\n${r.out}`);
  });
  check(`prompt pack: example ${i + 1} \`mycel run\` prints the shown output`, () => {
    const r = mycel("run", f);
    assert.equal(r.code, 0, `mycel run exit ${r.code}:\n${r.out}`);
    assert.equal(r.out.trimEnd(), b.out, `actual output:\n${r.out}\nshown in the pack:\n${b.out}`);
  });
});
check("prompt pack: covers the requested features", () => {
  const all = blocks.map((b) => b.code).join("\n");
  const need = { "when": /\bwhen\b/, "fail": /\bfail\b/, "choice": /\bchoice\b/, "record": /\brecord\b/, "nil": /\bnil\b/, "else fallback": /\) else |\] else /, "inclusive range 1..5": /\b1\.\.5\b/, "try..else": /\}\s*else e \{/, show: /^show \w+/m, "*%": /\*%/, "records/choices": /\.with\(/, "ranges marker": /# mycel: ranges=inclusive/ };
  for (const [what, re] of Object.entries(need)) assert.match(all, re, `no example covers ${what}`);
  return Object.keys(need).length + " features";
});

// ---------------------------------------------------------------- 2. grammar
const gbnfText = fs.readFileSync(path.join(LANG, "ai/mycel.gbnf"), "utf8");
let grammar;
check("grammar: mycel.gbnf loads", () => { grammar = parseGBNF(gbnfText); return `${grammar.nts.length} symbols, ${grammar.prods.length} productions`; });
const all = samples();
const parseable = [], withWarnings = [];
for (const s of all) { const r = realParse(s.text, s.id); if (r.ok && !r.warnings.length) parseable.push(s); else if (r.ok) withWarnings.push(s); }
check("grammar: parses every warning-free sample the real parser accepts", () => {
  const bad = [];
  for (const s of parseable) {
    const v = recognize(grammar, s.text);
    if (!v.ok) { const pre = s.text.slice(0, v.at); bad.push(`${s.id}: stuck at line ${pre.split("\n").length}: ${JSON.stringify(s.text.slice(Math.max(0, v.at - 40), v.at + 20))}`); }
  }
  assert.equal(bad.length, 0, `grammar rejects ${bad.length}/${parseable.length} valid samples:\n${bad.slice(0, 8).join("\n")}`);
  return `parses ${parseable.length}/${parseable.length} (of ${all.length} extracted; ${withWarnings.length} more parse only with old-spelling warnings, ${all.length - parseable.length - withWarnings.length} are fragments the parser rejects)`;
});
check("grammar: parses the 5 prompt-pack examples", () => { for (const [i, b] of blocks.entries()) { const v = recognize(grammar, b.code); assert.ok(v.ok, `example ${i + 1} rejected at ${v.at}: ${JSON.stringify(b.code.slice(Math.max(0, v.at - 30), v.at + 10))}`); } });
const KNOWN_BAD = {
  "python def with colon": "def add(a, b):\n  return a + b\n",
  "python if with colon": "let x = 1\nif x == 1:\n  print(\"one\")\n",
  "elif": "let x = 2\nif x == 1 { print(1) } elif x == 2 { print(2) }\n",
  "javascript function": "function add(a, b) { return a + b }\n",
  "c-style for": "for (let i = 0; i < 3; i++) { print(i) }\n",
  "print without parentheses": "print \"hi\"\n",
  "multi-character single quotes": "let s = 'hello'\n",
};
for (const [name, code] of Object.entries(KNOWN_BAD)) {
  check(`grammar: rejects known-bad (${name})`, () => {
    const real = realParse(code, "bad.myc");
    assert.equal(real.ok, false, "the real parser accepted this snippet, so it is not known-bad");
    const v = recognize(grammar, code);
    assert.equal(v.ok, false, "grammar ACCEPTED invalid Mycel");
    return `rejected at offset ${v.at}`;
  });
}
check("grammar: never accepts a mutated sample the real parser rejects (3 mutation kinds)", () => {
  const muts = { "fn->def": (t) => t.replace(/\bfn\b/, "def"), "drop last }": (t) => { const i = t.lastIndexOf("}"); return i < 0 ? t : t.slice(0, i) + t.slice(i + 1); }, ") { -> ):": (t) => t.replace(/\)\s*\{/, "):") };
  let n = 0;
  for (const s of parseable) for (const f of Object.values(muts)) {
    const m = f(s.text); if (m === s.text) continue;
    n++;
    if (!realParse(m, s.id).ok && recognize(grammar, m).ok) throw new Error(`grammar accepts a mutant the parser rejects (${s.id}):\n${m.slice(0, 300)}`);
  }
  return `${n} mutants, 0 false accepts`;
});

// ---------------------------------------------------------------- 3. MCP docs server
const SERVER = path.join(LANG, "ai/mcp/server.mjs");
await checkAsync("mcp: stdio handshake, tools, search, get_page, traversal blocked", async () => {
  const child = spawn("node", [SERVER], { stdio: ["pipe", "pipe", "pipe"] });
  const replies = new Map(); let buf = "";
  child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) { const m = JSON.parse(line); replies.set(m.id, m); } } });
  const send = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, params }) + "\n");
  const wait = async (id) => { for (let i = 0; i < 100 && !replies.has(id); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(replies.has(id), `no reply to request ${id}`); return replies.get(id); };
  try {
    send(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "check", version: "0" } });
    assert.equal((await wait(1)).result.serverInfo.name, "mycel-docs");
    send(null, "notifications/initialized", {});
    send(2, "tools/list", {});
    const names = (await wait(2)).result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["get_page", "list_examples", "search_docs"]);
    const ask = async (id, name, args) => { send(id, "tools/call", { name, arguments: args }); return await wait(id); };
    const expectTop = { "inclusive range": "ranges", "try else catch always": "prompt_pack", "percent of *%": "SPEC" };
    for (const [q, hint] of Object.entries(expectTop)) {
      const hits = JSON.parse((await ask(10 + Object.keys(expectTop).indexOf(q), "search_docs", { query: q, limit: 3 })).result.content[0].text);
      assert.ok(hits.length > 0, `search_docs("${q}") found nothing`);
      assert.ok(hits.some((h) => h.id.includes(hint) || h.snippet.toLowerCase().includes(q.split(" ")[0])), `search_docs("${q}") top hits ${JSON.stringify(hits.map((h) => h.id))} do not look right`);
    }
    const page = (await ask(20, "get_page", { id: "doc:docs/SPEC.md" })).result;
    assert.ok(!page.isError && /Mycel/.test(page.content[0].text), "get_page(doc:docs/SPEC.md) failed");
    for (const evil of ["../../etc/passwd", "/etc/passwd", "doc:../package.json", "doc:docs/../package.json"]) {
      const r = (await ask(21, "get_page", { id: evil })).result;
      assert.equal(r.isError, true, `get_page(${evil}) was served`);
      replies.delete(21);
    }
    const ex = JSON.parse((await ask(22, "list_examples", {})).result.content[0].text);
    assert.ok(ex.length >= 10 && ex.every((e) => e.id.startsWith("example:")), `list_examples returned ${ex.length}`);
    send(23, "bogus/method", {});
    assert.equal((await wait(23)).error.code, -32601);
    return `3 tools, ${ex.length} examples`;
  } finally { child.kill(); }
});
check("mcp: source has no network, child-process or write code", () => {
  const src = fs.readFileSync(SERVER, "utf8");
  const banned = [/from "node:(net|http|https|http2|dgram|tls|dns|child_process|worker_threads|cluster|vm)"/, /\brequire\(/, /\bfetch\(/, /\bwriteFile|appendFile|createWriteStream|unlink|rmSync|mkdirSync|renameSync|copyFile|writeSync\b/, /\.listen\(/];
  for (const re of banned) assert.ok(!re.test(src), `server.mjs matches ${re}`);
  const imports = [...src.matchAll(/^import .* from "(node:[a-z_/]+)"/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ["node:fs", "node:path", "node:readline", "node:url"]);
  return "imports: " + imports.join(", ");
});

// ---------------------------------------------------------------- 4. plain Markdown reachability + site copies
const MYCEL = path.join(SITE, "mycel");
check("llms.txt (both) are plain text with the AI pack links", () => {
  for (const f of [path.join(MYCEL, "llms.txt"), path.join(SITE, "llms.txt")]) {
    const t = fs.readFileSync(f, "utf8");
    assert.ok(!/<(html|head|body|script|div)\b/i.test(t), `${f} contains HTML`);
    assert.match(t, /^# /m, `${f} has no Markdown title`);
  }
  const t = fs.readFileSync(path.join(MYCEL, "llms.txt"), "utf8");
  for (const u of ["/mycel/ai-learn/prompt-pack.md", "/mycel/ai-learn/mycel.gbnf", "/mycel/ai-learn/mycel-for-ai.md", "/mycel/ai-learn/mycel-for-ai-short.md"]) assert.ok(t.includes(u), `mycel/llms.txt does not link ${u}`);
});
check("AI files are served as static .md/.gbnf (no HTML shell) and match lang/ai", () => {
  const same = (a, b) => assert.equal(fs.readFileSync(a, "utf8"), fs.readFileSync(b, "utf8"), `${path.relative(REPO, a)} differs from ${path.relative(REPO, b)} (run: cp ${path.relative(REPO, b)} ${path.relative(REPO, a)})`);
  same(path.join(MYCEL, "ai-learn/prompt-pack.md"), path.join(LANG, "ai/prompt_pack.md"));
  same(path.join(MYCEL, "ai-learn/mycel.gbnf"), path.join(LANG, "ai/mycel.gbnf"));
  for (const f of ["mycel-for-ai.md", "mycel-for-ai-short.md", "prompt-pack.md", "mycel.gbnf"]) assert.ok(!/^\s*<!doctype|^\s*<html/i.test(fs.readFileSync(path.join(MYCEL, "ai-learn", f), "utf8")), `${f} is an HTML shell`);
});
check("docs page carries its content in static HTML (readable without JS)", () => {
  const html = fs.readFileSync(path.join(MYCEL, "docs/index.html"), "utf8");
  const body = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
  const text = body.replace(/<[^>]+>/g, " ");
  assert.ok(text.length > 50_000, `only ${text.length} chars of static text`);
  for (const need of ["when", "try", "record", "*%"]) assert.ok(text.includes(need), `static docs text lacks "${need}"`);
  return `${Math.round(text.length / 1000)}k chars of text outside <script>`;
});
check("robots.txt allows the AI files", () => {
  const r = fs.readFileSync(path.join(SITE, "robots.txt"), "utf8");
  assert.ok(!/Disallow:\s*\/(mycel|ai-learn|llms)/i.test(r), "robots.txt disallows an AI path");
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) FAILED` : "\nall AI pack checks passed");
process.exit(failures ? 1 : 0);
