#!/usr/bin/env node
// Mycel docs MCP server — read-only, local stdio only, Node standard library only.
//
//   node lang/ai/mcp/server.mjs            (speaks MCP / JSON-RPC 2.0, one JSON message per line, on stdin/stdout)
//
// Tools: search_docs(query, limit?)  get_page(id)  list_examples(filter?)
// Why: a live docs tool made models stop inventing APIs; the answers come from the repo's own Markdown and the .myc
// samples (the same files the compiler checks), never from memory. Safety by construction:
//   - no network module is imported, no child process, no write call: it only reads files under lang/
//   - `get_page` takes an id from the index (list below), never a path, so `../` cannot leave the index
//   - stdout carries only protocol messages; diagnostics go to stderr
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const LANG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MAX_PAGE = 200_000; // bytes returned by one get_page
const SERVER = { name: "mycel-docs", version: "0.1.0" };

function walk(dir, out = []) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.name === "node_modules" || e.name === "dist" || e.name === "release" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/** The index: every doc page and example the server may serve. id -> {file, kind, title}. */
export function buildIndex(root = LANG) {
  const pages = new Map();
  const add = (kind, rel, title) => pages.set(`${kind}:${rel}`, { file: path.join(root, rel), kind, title });
  for (const top of ["README.md", "STATUS.md", "CHANGELOG.md", "ai/prompt_pack.md"]) {
    const f = path.join(root, top);
    if (fs.existsSync(f)) add("doc", top, firstHeading(fs.readFileSync(f, "utf8")) ?? top);
  }
  for (const f of walk(path.join(root, "docs")).sort()) {
    if (!f.endsWith(".md")) continue;
    const rel = path.relative(root, f);
    add("doc", rel, firstHeading(fs.readFileSync(f, "utf8")) ?? rel);
  }
  for (const dir of ["learn/samples", "examples"]) {
    for (const f of walk(path.join(root, dir)).sort()) {
      if (!f.endsWith(".myc")) continue;
      const rel = path.relative(root, f);
      const first = fs.readFileSync(f, "utf8").split("\n").find((l) => l.startsWith("#") && !/mycel:\s*ranges/.test(l));
      add("example", rel, first ? first.replace(/^#+\s*/, "").slice(0, 100) : path.basename(f));
    }
  }
  return pages;
}
const firstHeading = (t) => /^#\s+(.+)$/m.exec(t)?.[1];

/** Split Markdown into sections at headings so a hit points at a place, not a whole 100 KB file. */
function sections(text) {
  const out = [];
  let head = "", buf = [], inFence = false;
  const flush = () => { const body = buf.join("\n").trim(); if (body || head) out.push({ head, body }); buf = []; };
  for (const line of text.split("\n")) {
    if (/^```/.test(line)) inFence = !inFence;
    if (!inFence && /^#{1,4}\s/.test(line)) { flush(); head = line.replace(/^#+\s*/, ""); } else buf.push(line);
  }
  flush();
  return out;
}

const tokens = (s) => s.toLowerCase().match(/[a-z0-9_]+|\*%|\.\.=?|\/\//g) ?? [];
let CACHE;
function corpus() {
  if (CACHE) return CACHE;
  const idx = buildIndex();
  const secs = [];
  for (const [id, meta] of idx) {
    const text = fs.readFileSync(meta.file, "utf8");
    if (meta.kind === "example") secs.push({ id, head: meta.title, body: text });
    else for (const s of sections(text)) secs.push({ id, head: s.head, body: s.body });
  }
  const df = new Map();
  for (const s of secs) { s.tf = new Map(); for (const t of tokens(s.head + " " + s.head + " " + s.body)) s.tf.set(t, (s.tf.get(t) ?? 0) + 1); for (const t of s.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1); }
  CACHE = { idx, secs, df };
  return CACHE;
}

export function searchDocs(query, limit = 5) {
  const { secs, df } = corpus();
  const q = [...new Set(tokens(String(query ?? "")))];
  if (!q.length) return [];
  const N = secs.length;
  const scored = [];
  for (const s of secs) {
    let score = 0;
    for (const t of q) { const f = s.tf.get(t); if (f) score += (1 + Math.log(f)) * Math.log(1 + N / (df.get(t) ?? 1)); }
    if (score > 0) scored.push({ s, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(20, limit | 0 || 5))).map(({ s, score }) => {
    const lower = s.body.toLowerCase();
    let at = -1;
    for (const t of q) { at = lower.indexOf(t); if (at >= 0) break; }
    const from = Math.max(0, at - 120);
    return { id: s.id, section: s.head, score: Math.round(score * 100) / 100, snippet: s.body.slice(from, from + 400).trim() };
  });
}

export function getPage(id) {
  const { idx } = corpus();
  const meta = idx.get(String(id));
  if (!meta) throw new Error(`unknown page id "${id}" — ids come from search_docs or list_examples (for example "doc:docs/SPEC.md")`);
  const text = fs.readFileSync(meta.file, "utf8");
  return text.length > MAX_PAGE ? text.slice(0, MAX_PAGE) + "\n\n[truncated]" : text;
}

export function listExamples(filter = "") {
  const { idx } = corpus();
  const f = String(filter ?? "").toLowerCase();
  const out = [];
  for (const [id, m] of idx) if (m.kind === "example" && (!f || id.toLowerCase().includes(f) || m.title.toLowerCase().includes(f))) out.push({ id, title: m.title });
  return out;
}

const TOOLS = [
  { name: "search_docs", description: "Search the Mycel language docs (spec, habits, stdlib, changelog, prompt pack) and example programs. Returns ranked snippets with page ids. Use before writing Mycel you are not sure about.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "words to look for, e.g. 'try else', 'inclusive range', 'record with'" }, limit: { type: "integer", minimum: 1, maximum: 20 } }, required: ["query"], additionalProperties: false },
    annotations: { readOnlyHint: true } },
  { name: "get_page", description: "Return the full text of one docs page or example by id (ids come from search_docs / list_examples, e.g. doc:docs/SPEC.md).",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: "list_examples", description: "List runnable example programs (.myc) with a one-line title; optional substring filter on id/title. Fetch one with get_page.",
    inputSchema: { type: "object", properties: { filter: { type: "string" } }, additionalProperties: false }, annotations: { readOnlyHint: true } },
];

function callTool(name, args = {}) {
  if (name === "search_docs") return JSON.stringify(searchDocs(args.query, args.limit), null, 1);
  if (name === "get_page") return getPage(args.id);
  if (name === "list_examples") return JSON.stringify(listExamples(args.filter), null, 1);
  throw new Error(`unknown tool ${name}`);
}

/** One JSON-RPC message in -> reply object (or undefined for notifications). */
export function handle(msg) {
  const { id, method, params } = msg;
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (method === undefined) return undefined; // a response to something we never sent
  if (id === undefined) return undefined; // notification (initialized, cancelled, ...)
  switch (method) {
    case "initialize":
      return ok({ protocolVersion: params?.protocolVersion ?? "2025-03-26", capabilities: { tools: {} }, serverInfo: SERVER,
        instructions: "Read-only Mycel docs. Call search_docs before writing Mycel you are unsure of; get_page for the full page; list_examples for runnable programs." });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call":
      try { return ok({ content: [{ type: "text", text: callTool(params?.name, params?.arguments) }] }); }
      catch (e) { return ok({ isError: true, content: [{ type: "text", text: String(e.message ?? e) }] }); }
    default: return err(-32601, `method not found: ${method}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }) + "\n"); return; }
    const reply = Array.isArray(msg) ? msg.map(handle).filter(Boolean) : handle(msg);
    if (reply && (!Array.isArray(reply) || reply.length)) process.stdout.write(JSON.stringify(reply) + "\n");
  });
  process.stderr.write(`mycel-docs MCP server ready (read-only, stdio, root ${LANG})\n`);
}
