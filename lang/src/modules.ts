import { withExt } from "./exts";
import * as fs from "fs";
import * as path from "path";
import * as A from "./ast";
import { CompileError, Diagnostic, Source, formatDiagnostic, exactFix, tokenFix } from "./diag";
import { parse } from "./parser";
import { Checker } from "./checker";
import { ModuleInfo } from "./types";
import { ForeignInfo, bindingSource, resolveForeignImports } from "./foreign";
import { withinPath } from "./paths";
import { PlyError } from "./project";

export interface ResolvedModule { file: string; text: string; isStd: boolean }
export interface ProgramInput {
  entry: { name: string; file: string; text: string };
  /** Find a module by dotted name ("models.user", "std.io"). */
  resolve(name: string): ResolvedModule | undefined;
  /** the project's Python/npm packages (ply.lock "foreign"): `import requests` resolves from there */
  foreign?: ForeignInfo;
  browserSandbox?: boolean;
  legacyWords?: "warn" | "error" | boolean;
  inclusiveRanges?: boolean;
}
export interface Program {
  checker: Checker;
  modules: ModuleInfo[];            // dependency order, prelude first
  diagnostics: Diagnostic[];
  ok: boolean;
}

export const STD_DIR = path.resolve(__dirname, "..", "..", "std");
export const STD_MODULES = new Set([
  "crypto", "csv", "db", "env", "files", "foreign", "fs", "http", "io",
  "json", "log", "math", "process", "re", "sqlite", "task",
  "test", "time", "ui", "web",
]);

/** Resolver for a project: src root, std library, installed packages, host-supplied virtual modules. */
export function makeResolver(opts: { roots: string[]; packages?: Record<string, string>; globalPackages?: Record<string, string>; virtual?: Record<string, string>; stdDir?: string; foreign?: ForeignInfo; packageDenials?: Record<string, string>; globalDenials?: Record<string, string>; codeRoots?: string[] }) {
  const stdDir = opts.stdDir ?? STD_DIR;
  const readCode = (file: string) => {
    if (opts.codeRoots && !opts.codeRoots.some((root) => withinPath(root, fs.realpathSync(file))))
      throw new PlyError(`E0701: this isv blocks importing source outside its project and environment: ${file}`);
    return fs.readFileSync(file, "utf8");
  };
  const resolve = (name: string): ResolvedModule | undefined => {
    if (opts.virtual && name in opts.virtual) return { file: `<${name}>`, text: opts.virtual[name], isStd: true };
    if (opts.virtual && STD_MODULES.has(name) && `std.${name}` in opts.virtual) return { file: `<std.${name}>`, text: opts.virtual[`std.${name}`], isStd: true };
    // `python:requests` / `npm:lodash` / `java:java.time.LocalDate`: generated bindings (foreign.ts)
    if (name.includes(":")) { const t = opts.foreign && bindingSource(opts.foreign, name); return t ? { file: `<${name}>`, text: t, isStd: false } : undefined; }
    const parts = name.split(".");
    if (name === "prelude" || parts[0] === "std" || STD_MODULES.has(name)) {
      const f = withExt(path.join(stdDir, ...(name === "prelude" ? ["prelude"] : parts[0] === "std" ? parts.slice(1) : parts)), fs.existsSync);
      if (f) return { file: f, text: fs.readFileSync(f, "utf8"), isStd: true };
      return undefined;
    }
    const fromPackage = (packages: Record<string, string> | undefined, denials: Record<string, string> | undefined): ResolvedModule | undefined => {
      if (!packages || !Object.hasOwn(packages, parts[0])) return undefined;
      const denial = denials?.[parts[0]];
      if (denial) throw new PlyError(denial);
      const root = packages[parts[0]];
      const rest = parts.slice(1);
      const cand = rest.length ? [path.join(root, "src", ...rest)] : [path.join(root, "src", "lib"), path.join(root, "src", parts[0])];
      for (const b of cand) { const f = withExt(b, fs.existsSync); if (f) return { file: f, text: readCode(f), isStd: false }; }
      return undefined;
    };
    const own = fromPackage(opts.packages, opts.packageDenials);
    if (own) return own;
    for (const root of opts.roots) {
      const f = withExt(path.join(root, ...parts), fs.existsSync);
      if (f) return { file: f, text: readCode(f), isStd: false };
    }
    // M8: the user's global packages come LAST, so a project's own packages and files always win.
    return fromPackage(opts.globalPackages, opts.globalDenials);
  };
  (resolve as any).shadowOf = (modName: string): string | undefined => {
    const p = modName.split(".");
    if (p.length !== 1 || !STD_MODULES.has(p[0])) return undefined;
    for (const root of opts.roots) {
      const f = withExt(path.join(root, p[0]), fs.existsSync);
      if (f) return path.relative(process.cwd(), f) || f;
    }
    return undefined;
  };
  return resolve;
}

/** Loads an entry module and everything it imports (dependencies first). Reusable: the REPL adds entries one at a time. */
export class Loader {
  checker = new Checker();
  diagnostics: Diagnostic[] = [];
  private loaded = new Map<string, { ast: A.Module; file: string; isStd: boolean; deps: string[] }>();
  private registered = new Set<string>();
  fatal = false;
  constructor(private resolve: (name: string) => ResolvedModule | undefined, private foreign?: ForeignInfo, private browserSandbox = false, private legacyWords?: "warn" | "error" | boolean, private inclusiveRanges = false) {}

  private fail(e: unknown) {
    if (e instanceof CompileError) { this.diagnostics.push(...e.diagnostics); this.fatal = true; return; }
    throw e;
  }

  private load(name: string, r: ResolvedModule | { file: string; text: string; isStd: boolean; ast?: A.Module }, stack: string[], order: string[]) {
    if (this.loaded.has(name)) { if (!order.includes(name) && !this.registered.has(name)) order.push(name); return; }
    stack.push(name);
    let rawAst: A.Module;
    try { rawAst = (r as any).ast ?? parse(new Source(r.file, r.text)); } catch (e) { this.fail(e); stack.pop(); return; }
    // Expand `import pkg.{sub1, sub2}` and `from pkg import sub1, sub2` when `pkg.sub1` resolves to a Mycel submodule.
    const expandedDecls: A.Decl[] = [];
    for (const d of rawAst.decls) {
      if (d.k === "import" && d.names && !d.flag && !(d as any).foreign) {
        const base = d.path.join(".");
        const rest: typeof d.names = [];
        for (const n of d.names) {
          const sub = `${base}.${n.name}`;
          if (this.registered.has(sub) || this.resolve(sub)) {
            expandedDecls.push({ k: "import", path: [...d.path, n.name], alias: n.alias, all: false, pub: d.pub, span: n.span });
          } else {
            rest.push(n);
          }
        }
        if (rest.length) expandedDecls.push({ ...d, names: rest });
        else if (rest.length === 0 && d.names.length === 0) expandedDecls.push(d);
        continue;
      }
      expandedDecls.push(d);
    }
    let ast: A.Module = expandedDecls.length === rawAst.decls.length && expandedDecls.every((x, i) => x === rawAst.decls[i]) ? rawAst : { ...rawAst, decls: expandedDecls };
    if (ast.script && stack.length > 1) {
      this.diagnostics.push({ severity: "error", code: "E0206", message: `module ${name} has top-level statements`, span: ast.script, why: "statements outside a function only run in the file you start, not in files that are imported", suggestion: "put them in a function (`fn setup() { ... }`) and call it from the main file" });
      this.fatal = true;
    }
    const isInternal = name.includes(":");
    if (!r.isStd && !isInternal) {
      if (rawAst.firstRangeSpan && !rawAst.hasRangeMarker && !this.inclusiveRanges) {
        this.diagnostics.push({
          severity: "warning",
          code: "W0223",
          span: rawAst.firstRangeSpan,
          message: "`a..b` now includes both ends; if this file used exclusive ranges, run `mycel fmt --fix`",
          why: "`a..b` includes both `a` and `b` (normal math) instead of stopping before `b`",
          suggestion: "run `mycel fmt --fix` to update exclusive ranges, or add `# mycel: ranges=inclusive` at the top (or `\"ranges\": \"inclusive\"` in `ply.json`)",
        });
      }
      if (rawAst.warnings?.length) {
        const forceErr = this.legacyWords === "error" || this.legacyWords === false;
        for (const w of rawAst.warnings) {
          const d = forceErr ? { ...w, severity: "error" as const } : w;
          this.diagnostics.push(d);
          if (d.severity === "error") this.fatal = true;
        }
      }
      for (const d of ast.decls) {
        if (d.k !== "import") continue;
        if (!d.flag && !d.quoted && d.path[0] === "std" && d.path.length === 2 && STD_MODULES.has(d.path[1])) {
          const mod = d.path[1];
          const fix = d.fromForm ? `from ${mod} import ${(d.names ?? []).map((x) => x.name + (x.alias ? ` as ${x.alias}` : "")).join(", ")}` : `import ${mod}${d.alias ? ` as ${d.alias}` : ""}`;
          this.diagnostics.push({ severity: "warning", code: "W0202", span: d.span, message: `\`std.\` prefix on built-in modules is deprecated`, suggestion: `write \`${fix}\``,
            fix: d.pathStart === undefined ? undefined : tokenFix(d.span.src, d.pathStart, "std.", "") });
        }
        if (!d.flag && !d.quoted && d.path[0] !== "std" && STD_MODULES.has(d.path[0])) {
          const sf = (this.resolve as any).shadowOf?.(d.path[0]);
          if (sf) {
            this.diagnostics.push({
              severity: "error", code: "E0208", span: d.span,
              message: `module name \`${d.path[0]}\` conflicts with Mycel's built-in module \`${d.path[0]}\` (also exists at ${sf})`,
              why: "built-in modules have no `std.` prefix and cannot be shadowed by a project file",
              suggestion: `rename \`${sf}\` (for example \`my_${d.path[0]}.myc\`) and import that`,
            });
            this.fatal = true;
          }
        }
        if (d.braceForm && d.names) {
          const fix = `from ${d.path.join(".")} import ${d.names.map((x) => x.name + (x.alias ? ` as ${x.alias}` : "")).join(", ")}`;
          const span = { ...d.span, end: d.syntaxEnd ?? d.span.end };
          const source = span.src.text.slice(span.start, span.end);
          this.diagnostics.push({ severity: "warning", code: "W0201", span: d.span, message: `\`import ${d.path.join(".")}.{...}\` is deprecated`, suggestion: `write \`${fix}\``,
            fix: d.names.length && !d.pub && !d.flag && !source.includes("#") ? exactFix(span, fix) : undefined });
        }
      }
      // foreign packages: rewrite `import requests --python` to its binding, or report missing/wrong flags
      const fd = resolveForeignImports(ast, this.foreign, (n) => this.registered.has(n) || !!this.resolve(n), this.browserSandbox);
      if (fd.length) { this.diagnostics.push(...fd); this.fatal = true; }
      // Expand `from javax.swing import JFrame --java` into per-class module imports
      const javaDecls: A.Decl[] = [];
      let expandedJava = false;
      for (const d of ast.decls) {
        if (d.k === "import" && (d as any).foreign?.runtime === "java" && d.fromForm && d.names?.length) {
          const mod = (d as any).foreign.module as string;
          const tail = mod.split(".").pop() ?? "";
          if (!/^[A-Z]/.test(tail)) {
            expandedJava = true;
            for (const n of d.names) {
              const cls = `${mod}.${n.name}`;
              javaDecls.push({ k: "import", path: [`java:${cls}`], alias: n.alias ?? n.name, all: false, pub: d.pub, span: n.span, foreign: { runtime: "java", module: cls } } as any);
            }
            continue;
          }
        }
        javaDecls.push(d);
      }
      if (expandedJava) ast = { ...ast, decls: javaDecls };
    }
    const deps: string[] = [];
    this.loaded.set(name, { ast, file: r.file, isStd: r.isStd, deps });
    const canon = (modPath: string, d: Extract<A.Decl, { k: "import" }>) => (!d.flag && !d.quoted && STD_MODULES.has(modPath) ? `std.${modPath}` : modPath);
    for (const d of ast.decls) {
      if (d.k !== "import") continue;
      // `import a.b.c` is module a.b.c, or member c of module a.b
      const full = d.path.join(".");
      let target: string | undefined = canon(full, d);
      let res = this.registered.has(target) ? ({} as ResolvedModule) : this.resolve(target);
      if (!res && d.path.length > 1) { target = canon(d.path.slice(0, -1).join("."), d); res = this.registered.has(target) ? ({} as ResolvedModule) : this.resolve(target); }
      if (!res || !target) continue; // the checker reports "cannot find module"
      if (stack.includes(target)) {
        this.diagnostics.push({ severity: "error", code: "E0205", message: `circular import: ${[...stack.slice(stack.indexOf(target)), target].join(" -> ")}`, span: d.span, why: "modules cannot import each other in a loop, because neither could be initialised first", suggestion: "move the shared declarations into a third module that both import" });
        this.fatal = true; continue;
      }
      deps.push(target);
      if (!this.registered.has(target)) this.load(target, res, stack, order);
    }
    stack.pop();
    if (!order.includes(name)) order.push(name);
  }

  /** Parse + register + type-check a new entry (and any not-yet-loaded imports). Returns the new modules in dependency order. */
  add(name: string, entry: { file: string; text: string; ast?: A.Module }, isStd = false): ModuleInfo[] {
    try { return this.addUnsafe(name, entry, isStd); }
    catch (e) {
      if (e instanceof CompileError) { this.fail(e); return []; }
      const deep = e instanceof RangeError;
      this.diagnostics.push({
        severity: "error", code: deep ? "E0002" : "E0003", span: { src: new Source(entry.file, entry.text), start: 0, end: 0 },
        message: deep ? "this program is nested too deeply to compile" : `internal compiler error: ${(e as Error)?.message ?? e}`,
        why: deep ? "expressions or blocks are nested hundreds of levels deep" : "this is a bug in the compiler, not in your program",
        suggestion: deep ? "split the expression into smaller named steps" : "reduce the program to the smallest version that still fails and report it",
      });
      this.fatal = true;
      return [];
    }
  }
  private addUnsafe(name: string, entry: { file: string; text: string; ast?: A.Module }, isStd: boolean): ModuleInfo[] {
    const order: string[] = [];
    if (!this.registered.has("prelude")) {
      const prelude = this.resolve("prelude");
      if (!prelude) throw new Error("the standard prelude (std/prelude.myc or .olx) is missing");
      this.load("prelude", prelude, [], order);
    }
    this.load(name, { ...entry, isStd }, [], order);
    if (this.fatal) return [];
    const mods = order.map((n) => { const l = this.loaded.get(n)!; return this.checker.addModule(n, l.file, l.ast, l.isStd, l.deps); });
    for (const m of mods) this.registered.add(m.name);
    try { this.checker.checkAll(mods); } catch (e) { this.fail(e); }
    return mods;
  }

  /** Forget a module that failed to check (REPL: a bad line must not poison the session). */
  discard(mods: ModuleInfo[]) {
    for (const m of mods) {
      this.checker.modules.delete(m.name); this.loaded.delete(m.name); this.registered.delete(m.name);
      const i = this.checker.order.indexOf(m); if (i >= 0) this.checker.order.splice(i, 1);
    }
    this.fatal = false;
  }
}

export function compileProgram(input: ProgramInput): Program {
  const loader = new Loader(input.resolve, input.foreign, input.browserSandbox, input.legacyWords, !!input.inclusiveRanges);
  loader.checker.foreignNames = input.foreign ? Object.values(input.foreign.lock.python ?? {}).concat(Object.values(input.foreign.lock.npm ?? {})).concat(Object.values(input.foreign.lock.java ?? {})).flatMap((p) => p.provides) : [];
  const mods = loader.add(input.entry.name, input.entry);
  const diagnostics = [...loader.diagnostics, ...loader.checker.diags];
  const ok = !loader.fatal && !diagnostics.some((d) => d.severity === "error");
  return { checker: loader.checker, modules: ok || mods.length ? mods : [], diagnostics, ok };
}

export function renderDiagnostics(ds: Diagnostic[]): string {
  const errs = ds.filter((d) => d.severity === "error").length, warns = ds.length - errs;
  return ds.map(formatDiagnostic).join("\n\n") + (ds.length ? `\n\n${errs} error${errs === 1 ? "" : "s"}, ${warns} warning${warns === 1 ? "" : "s"}` : "");
}
