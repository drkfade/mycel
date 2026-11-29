import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import type { Capabilities } from "./stdlib";
import { PlyError } from "./project";
import { withinPath } from "./paths";

export type Flags = Map<string, string | true>;
export type EnvironmentKind = "isv" | "opev";
const listKeys = ["read", "write", "net", "run", "env", "python", "npm", "java", "native"] as const;
const controlKeys = ["control", "screen", "clipboard"] as const;
export type Grants = Partial<Record<typeof listKeys[number], string[]> & Record<typeof controlKeys[number], boolean> & { listen: number[] }>;
export interface Environment {
  kind: EnvironmentKind;
  allow: Grants;
  created: string;
  mycel: string;
  dir: string;
}
export const switches = ["network", "files", "run", "env", "bridges", "control"] as const;
export type Switch = typeof switches[number];
export interface RunPolicy {
  kind: EnvironmentKind | "plain";
  config?: string;
  disabled: Partial<Record<Switch, boolean>>;
  readOnly: boolean;
  allow: Grants;
  executables?: Record<string, string>;
  envValues?: Record<string, string>;
  protectedPaths?: string[];
}

const envName = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const metaDir = (root: string) => path.join(root, ".mycel");
const marker = (root: string) => path.join(metaDir(root), "env");
export const envConfig = (dir: string) => path.join(dir, "env.json");
export const envCache = (dir: string) => path.join(dir, "cache");
const fail = (message: string): never => { throw new PlyError(message); };

function stat(p: string): fs.Stats | undefined {
  try { return fs.lstatSync(p); }
  catch (e: any) { if (e.code === "ENOENT") return undefined; throw e; }
}

function readEnvironment(dir: string): Environment {
  const config = envConfig(dir);
  if (!stat(dir)?.isDirectory() || !stat(config)?.isFile()) fail(`E0700: no environment at ${dir}; use myc env new <name> --isv or --opev`);
  let value: any;
  try { value = JSON.parse(fs.readFileSync(config, "utf8")); }
  catch { fail(`E0700: invalid JSON in ${config}`); }
  if (!value || !["isv", "opev"].includes(value.kind)) fail(`E0700: ${config} needs "kind": "isv" or "opev"`);
  const allow = value.allow ?? {};
  const invalid = (key: string): never => fail(`E0700: invalid "allow.${key}" in ${config}; see mycel explain E0700`);
  if (typeof allow !== "object" || Array.isArray(allow)) invalid("allow");
  for (const [key, grant] of Object.entries(allow)) {
    if ((listKeys as readonly string[]).includes(key)) {
      if (!Array.isArray(grant) || grant.some((x) => typeof x !== "string" || !x || /[\x00-\x1f]/.test(x))) invalid(key);
    } else if ((controlKeys as readonly string[]).includes(key)) {
      if (typeof grant !== "boolean") invalid(key);
    } else if (key === "listen") {
      if (!Array.isArray(grant) || grant.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) invalid(key);
    } else invalid(key);
  }
  return { kind: value.kind, allow, created: value.created, mycel: value.mycel, dir };
}

export function initializeEnvironment(dir: string, kind: EnvironmentKind, version: string): Environment {
  const config = { kind, allow: {}, created: new Date().toISOString(), mycel: version };
  for (const name of ["ply_modules", "cache"]) fs.mkdirSync(path.join(dir, name), { mode: 0o700 });
  if (kind === "isv") fs.writeFileSync(path.join(dir, "ply.lock"), '{"lockVersion":1,"packages":{}}\n', { flag: "wx", mode: 0o600 });
  fs.writeFileSync(envConfig(dir), JSON.stringify(config, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return { ...config, dir };
}

export function requestedKind(flags: Flags): EnvironmentKind | undefined {
  if (flags.has("isv") && flags.has("opev")) fail("E0700: choose either --isv or --opev");
  for (const kind of ["isv", "opev"] as const) {
    if (!flags.has(kind)) continue;
    if (flags.get(kind) !== true) fail(`E0700: --${kind} takes no value`);
    return kind;
  }
}

export function activeEnvironment(root: string): Environment | undefined {
  const meta = stat(metaDir(root));
  if (!meta) return;
  if (!meta.isDirectory()) fail(`E0700: ${metaDir(root)} must be a directory`);
  const file = stat(marker(root));
  if (!file) return;
  if (!file.isFile()) fail(`E0700: ${marker(root)} must be a regular file`);
  const name = fs.readFileSync(marker(root), "utf8").trim();
  if (!envName.test(name)) fail(`E0700: invalid environment name in ${marker(root)}; run myc env off`);
  return readEnvironment(path.join(root, name));
}

export function scopeRoot(file?: string): string {
  const cwd = fs.realpathSync(process.cwd());
  const from = file ? fs.realpathSync(path.dirname(path.resolve(file))) : cwd;
  let marked: string | undefined;
  for (let dir = from;; dir = path.dirname(dir)) {
    if (stat(path.join(dir, "ply.json"))?.isFile()) return dir;
    if (!marked && stat(marker(dir))) marked = dir;
    if (path.dirname(dir) === dir) break;
  }
  return marked ?? (withinPath(cwd, from) && cwd !== path.parse(cwd).root ? cwd : from);
}

export function environmentCommand(action: string | undefined, name: string | undefined, flags: Flags, version: string, checkIsv: () => void): number {
  const root = scopeRoot();
  const dir = name && envName.test(name) ? path.join(root, name) : undefined;
  if (action === "new") {
    const kind = requestedKind(flags);
    if (!kind || !dir) throw new PlyError("E0700: usage: myc env new <name> --isv|--opev (letters, digits, underscores or hyphens)");
    if (stat(dir)) fail(`E0700: ${dir} already exists`);
    if (kind === "isv") checkIsv();
    fs.mkdirSync(dir, { mode: 0o700 });
    initializeEnvironment(dir, kind, version);
    console.log(`Created ${kind} ${name}. Activate it with myc env use ${name}.`);
  } else if (action === "use") {
    if (!dir) throw new PlyError("E0700: usage: myc env use <name>");
    const env = readEnvironment(dir);
    if (!stat(metaDir(root))) fs.mkdirSync(metaDir(root), { mode: 0o700 });
    if (!stat(metaDir(root))?.isDirectory()) fail(`E0700: ${metaDir(root)} must be a directory`);
    const staging = fs.mkdtempSync(path.join(metaDir(root), "select-"));
    try {
      fs.writeFileSync(path.join(staging, "env"), name + "\n", { mode: 0o600 });
      fs.renameSync(path.join(staging, "env"), marker(root));
    } finally { fs.rmSync(staging, { recursive: true, force: true }); }
    console.log(`Using ${name} (${env.kind})`);
  } else if (action === "off") {
    if (stat(metaDir(root)) && !stat(metaDir(root))?.isDirectory()) fail(`E0700: ${metaDir(root)} must be a directory`);
    if (stat(marker(root))) fs.unlinkSync(marker(root));
    console.log("No active environment");
  } else if (action === "info") {
    const env = activeEnvironment(root);
    console.log(env ? JSON.stringify({ name: path.basename(env.dir), ...env }, null, 2) : "No active environment");
  } else if (action === "list") {
    const active = activeEnvironment(root);
    const names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && envName.test(d.name) && stat(envConfig(path.join(root, d.name)))?.isFile());
    for (const { name } of names) {
      const env = readEnvironment(path.join(root, name));
      console.log(`${env.dir === active?.dir ? "*" : " "} ${name} (${env.kind})`);
    }
    if (!names.length) console.log("No environments. Create one with myc env new <name> --isv or --opev.");
  } else fail("E0700: usage: myc env new|use|off|list|info");
  return 0;
}

export function noteOnce(key: string, message: string): void {
  // Notes are best effort on read-only machines. Never follow a symlink for the marker.
  try {
    const dir = path.join(os.homedir(), ".mycel");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!stat(dir)?.isDirectory()) return;
    fs.writeFileSync(path.join(dir, key), "", { flag: "wx", mode: 0o600 });
  } catch (e: any) { if (e.code === "EEXIST") return; }
  console.error(message);
}

export function makeRunPolicy(flags: Flags, env?: Environment): RunPolicy {
  const disabled: RunPolicy["disabled"] = {};
  for (const k of switches) {
    const v = flags.get(k);
    if (v === "false") disabled[k] = true;
    else if (v !== undefined && v !== "true" && !(k === "files" && v === "read"))
      fail(`E0702: --${k} needs true or false${k === "files" ? " or read" : ""}`);
  }
  const allow = env?.allow ?? {};
  const envValues = env?.kind === "isv" ? Object.fromEntries((disabled.env ? [] : allow.env ?? [])
    .filter((k) => Object.hasOwn(process.env, k)).map((k) => [k, process.env[k]!])) : undefined;
  return {
    kind: env?.kind ?? "plain", config: env && envConfig(env.dir), allow, disabled,
    readOnly: flags.get("files") === "read", envValues,
    protectedPaths: env?.kind === "isv" ? [envConfig(env.dir), path.join(env.dir, "ply.lock")] : undefined,
  };
}

export function capabilitiesForRun(root: string, policy: RunPolicy, env?: Environment): Capabilities {
  const { allow, disabled, readOnly } = policy;
  const isv = env?.kind === "isv";
  const resolve = (p: string) => path.resolve(root, p);
  return {
    fs: disabled.files ? undefined : {
      read: isv ? [root, env.dir, ...(allow.read ?? []).map(resolve)] : true,
      write: readOnly ? undefined : isv ? [process.platform === "linux" ? envCache(env.dir) : env.dir, ...(allow.write ?? []).map(resolve)] : true,
    },
    net: disabled.network ? undefined : { hosts: true, listen: !isv || !!allow.listen?.length },
    process: disabled.run ? undefined : { run: isv ? allow.run : true },
    env: disabled.env ? undefined : { read: isv ? allow.env : true },
    packages: disabled.bridges ? undefined : isv ? { python: allow.python, npm: allow.npm, java: allow.java } : { python: true, npm: true, java: true },
    control: !disabled.control && (!isv || !!allow.control),
    screen: !disabled.control && (!isv || !!allow.screen),
    clipboard: !disabled.control && (!isv || !!allow.clipboard),
  };
}
