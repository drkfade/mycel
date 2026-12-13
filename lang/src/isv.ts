import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { spawn, spawnSync } from "node:child_process";
// `node:sea` exists only from Node 20.12 / 21.7: a top-level import made every `mycel` command crash on Node 18 (still
// the apt Node on Debian 12) with ERR_UNKNOWN_BUILTIN_MODULE before anything ran. No such module = not a single binary.
function isSea(): boolean {
  try { return (require("node:sea") as typeof import("node:sea")).isSea(); } catch { return false; }
}
import { Environment, RunPolicy, envCache } from "./environments";
import { HttpReply, HttpTransport, brokerHttp } from "./isv-http";
import { PlyError } from "./project";
import { withinPath } from "./paths";

export const ISV_ENTRY = "__mycel-isv-worker";
const safePath = "/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin";
export interface SandboxRun {
  root: string;
  cwd: string;
  env: Environment;
  policy: RunPolicy;
  argv: string[];
}

function unavailable(message: string): never {
  throw new PlyError(`E0703: this isv requires OS isolation. ${message} (see mycel explain E0703)`);
}

const bubblewrap = () => ["/usr/bin/bwrap", "/bin/bwrap", "/usr/local/bin/bwrap"].find((p) => {
  try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); }
  catch { return false; }
});

function sandboxLauncher(): string {
  if (process.platform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec")) return "/usr/bin/sandbox-exec";
  const command = process.platform === "linux" ? bubblewrap() : undefined;
  if (command) return command;
  unavailable(process.platform === "linux" ? "Install bubblewrap and enable unprivileged user namespaces."
    : process.platform === "win32" ? "Windows has no Mycel AppContainer backend yet. Use an isv on macOS or Linux."
    : "No OS sandbox backend is available on this platform.");
}

function handoverIsvIfLite(): void {
  const liteFallback = (globalThis as any).__liteFallback as ((reason: string, opts?: { isv?: boolean; throwOnMissing?: boolean }) => string | void) | undefined;
  if (!liteFallback) return;
  const err = liteFallback("this run uses an isv environment", { isv: true, throwOnMissing: true });
  throw new PlyError(err || "E0703: this isv requires OS isolation. The full runtime (mycel-node) is unavailable (see mycel explain E0703)");
}

// Probe the same namespace and seccomp setup before creating a persistent Linux isv.
export function checkIsvCreation(): void {
  handoverIsvIfLite();
  if (process.platform !== "linux") return;
  const command = sandboxLauncher();
  const args = linuxBaseArgs();
  const executable = "/bin/true";
  const probe = spawnSync(command, [...args, "--ro-bind", executable, executable, "--chdir", "/", "--seccomp", "0", "--", executable], {
    input: linuxFilter(), encoding: "utf8", timeout: 5000, env: { PATH: safePath },
  });
  if (probe.status !== 0) {
    const reason = probe.error?.message ?? probe.stderr?.trim() ?? "";
    unavailable(`Bubblewrap could not start. Enable unprivileged user namespaces and check your host's bubblewrap policy.${reason ? " " + reason : ""}`);
  }
}

export function allowedExecutables(run: SandboxRun): Record<string, string> {
  const grants = run.policy.disabled.run ? [] : run.policy.allow.run ?? [];
  return Object.fromEntries(grants.map((name) => {
    const candidates = name.includes("/") ? [path.resolve(run.root, name)] : safePath.split(":").map((d) => path.join(d, name));
    const candidate = candidates.find((p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } });
    if (!candidate) throw new PlyError(`E0700: allow.run entry ${JSON.stringify(name)} in ${run.policy.config} is not an executable`);
    const real = fs.realpathSync(candidate);
    if (withinPath(run.env.dir, real)) throw new PlyError(`E0700: allow.run must name an executable outside the writable environment: ${real}`);
    return [name, real];
  }));
}

const realIfExists = (p: string) => fs.existsSync(p) ? fs.realpathSync(p) : p;
const literal = (p: string) => `(literal ${JSON.stringify(p)})`;
const subtree = (p: string) => `(subpath ${JSON.stringify(p)})`;

function seatbelt(run: SandboxRun, executable: string, launcher: string[], cwd: string): string {
  const { root, env, policy } = run;
  const reads = (policy.disabled.files ? [] : policy.allow.read ?? []).map((p) => realIfExists(path.resolve(root, p)));
  const writes = (policy.disabled.files || policy.readOnly ? [] : policy.allow.write ?? []).map((p) => realIfExists(path.resolve(root, p)));
  const commands = Object.values(policy.executables ?? {});
  const runtime = isSea() ? [] : [subtree(path.resolve(__dirname, "..")), subtree(path.resolve(__dirname, "../../std")), subtree(path.resolve(__dirname, "../../tools")), subtree(path.resolve(__dirname, "../../bridges")), ...launcher.map(literal)];
  const systemLibs = ["/System/Library", "/usr/lib", "/private/var/db/dyld"].map(subtree);
  const writable = !policy.disabled.files && !policy.readOnly ? [env.dir, ...writes] : [];
  const protections = [env.dir, ...policy.protectedPaths ?? [], path.join(root, ".mycel"), root, executable, ...launcher];
  const ports = policy.disabled.network ? [] : policy.allow.listen ?? [];
  return [
    "(version 1)", "(deny default)",
    '(allow sysctl-read (sysctl-name "hw.pagesize" "hw.pagesize_compat" "hw.machine" "kern.ostype" "kern.osrelease" "kern.version" "kern.osversion" "kern.hostname"))',
    `(allow process-exec ${[executable, ...commands].map(literal).join(" ")})`,
    ...(commands.length ? ["(allow process-fork)"] : []),
    `(allow file-read* ${[root, env.dir, ...reads, ...writes].map(subtree).join(" ")} ${runtime.join(" ")} ${systemLibs.join(" ")} ${[executable, cwd, "/", "/dev/urandom", "/dev/random", "/dev/null", ...commands].map(literal).join(" ")})`,
    `(allow file-map-executable ${[...systemLibs, ...reads.map(subtree), ...[executable, ...commands].map(literal)].join(" ")})`,
    `(allow file-read-metadata ${[...new Set([root, env.dir, cwd, executable, ...launcher, ...reads, ...writes, ...commands].flatMap((p) => {
      const parents = [];
      for (let d = path.dirname(p); d !== path.dirname(d); d = path.dirname(d)) parents.push(literal(d));
      return parents;
    }))].join(" ")} (literal "/"))`,
    ...(writable.length ? [`(allow file-write* ${writable.map(subtree).join(" ")})`] : []),
    // The parent later executes or trusts these (ply install runs .ply/python/venv/bin/python outside the sandbox), so sandboxed code must not plant them.
    `(deny file-write* ${protections.map(literal).join(" ")} ${literal(path.join(env.dir, "ply.json"))} ${[path.join(root, ".mycel"), path.join(env.dir, ".ply"), path.join(env.dir, "ply_modules")].map(subtree).join(" ")})`,
    // The inherited IPC socket carries HTTP. Only explicitly granted loopback listener ports get direct sockets.
    ...ports.map((port) => `(allow network-bind network-inbound (local ip "localhost:${port}"))`),
    ...(!policy.disabled.control && policy.allow.clipboard ? ['(allow mach-lookup (global-name "com.apple.pasteboard.1"))'] : []),
  ].join("\n");
}

/** Linux namespaces hide the host tree and network. The filter prevents creating child processes while allowing Node threads. */
function linuxFilter(): Buffer {
  const x64 = process.arch === "x64";
  if (!x64 && process.arch !== "arm64") unavailable(`Bubblewrap isv is unavailable on Linux ${process.arch}.`);
  // Classic BPF on seccomp_data: syscall at 0, audit arch at 4, low word of clone flags at 16.
  type Bpf = [number, number, number, number];
  const errno = (nr: number, code: number): Bpf[] => [[0x15, 0, 1, nr], [0x06, 0, 0, 0x00050000 | code]];
  const blocked = x64 ? [41, 42, 44, 49, 50, 57, 58, 425] : [198, 200, 201, 203, 206, 425];
  const statements: Bpf[] = [
    [0x20, 0, 0, 4], [0x15, 1, 0, x64 ? 0xc000003e : 0xc00000b7], [0x06, 0, 0, 0x80000000],
    [0x20, 0, 0, 0],
    ...(x64 ? [[0x35, 0, 1, 0x40000000], [0x06, 0, 0, 0x00050026]] as Bpf[] : []),
    ...errno(435, 38), // clone3 -> ENOSYS; libc falls back to clone
    ...blocked.flatMap((syscall) => errno(syscall, 1)), // raw sockets, fork/vfork, io_uring_setup
    [0x15, 0, 3, x64 ? 56 : 220], [0x20, 0, 0, 16], [0x45, 1, 0, 0x10000], [0x06, 0, 0, 0x00050001],
    [0x06, 0, 0, 0x7fff0000],
  ];
  const filter = Buffer.alloc(statements.length * 8);
  for (const [i, [op, yes, no, value]] of statements.entries()) {
    filter.writeUInt16LE(op, i * 8);
    filter.writeUInt8(yes, i * 8 + 2);
    filter.writeUInt8(no, i * 8 + 3);
    filter.writeUInt32LE(value, i * 8 + 4);
  }
  return filter;
}

function linuxBaseArgs(): string[] {
  const args = ["--unshare-all", "--unshare-user", "--disable-userns", "--cap-drop", "ALL", "--die-with-parent", "--new-session", "--dev", "/dev"];
  for (const p of ["/usr/lib", "/usr/lib64", "/lib", "/lib64", "/etc/ld.so.cache"]) {
    // Let bubblewrap resolve optional distro paths, including the dynamic loader's /lib symlinks.
    args.push("--ro-bind-try", p, p);
  }
  return args;
}

function linuxArgs(run: SandboxRun, executable: string, launcher: string[], cwd: string): string[] {
  const { root, env, policy } = run;
  if ((!policy.disabled.run && policy.allow.run?.length) || (!policy.disabled.network && policy.allow.listen?.length))
    unavailable("Named executable and listener grants currently require macOS.");
  const args = linuxBaseArgs();
  const bind = (p: string, writable = false) => args.push(writable ? "--bind" : "--ro-bind", p, p);
  bind(executable);
  if (!isSea()) {
    for (const p of [path.resolve(__dirname, ".."), path.resolve(__dirname, "../../std"), path.resolve(__dirname, "../../tools"), ...launcher]) bind(p);
  }
  bind(root);
  if (!policy.disabled.files) {
    for (const p of policy.allow.read ?? []) bind(realIfExists(path.resolve(root, p)));
    if (!policy.readOnly) for (const p of policy.allow.write ?? []) bind(realIfExists(path.resolve(root, p)), true);
  }
  // Keep the package stores and settings read-only even when a store does not exist yet.
  bind(env.dir);
  if (!policy.disabled.files && !policy.readOnly) bind(envCache(env.dir), true);
  if (fs.existsSync(path.join(root, ".mycel"))) bind(path.join(root, ".mycel"));
  args.push("--chdir", cwd, "--seccomp", "4", "--", executable, ...launcher);
  return args;
}

/** Run both the compiler and program inside the sandbox. Parent handles only setup and checked HTTP. */
export async function startIsv(run: SandboxRun, invocation?: { script: string; args: string[] }): Promise<number> {
  handoverIsvIfLite();
  const command = sandboxLauncher();
  const { root, env, policy } = run;
  if (root === path.parse(root).root || withinPath(root, realIfExists(os.homedir())))
    unavailable("Choose a project folder inside your home directory or a separate project directory.");
  policy.executables = allowedExecutables(run);
  const executable = fs.realpathSync(process.execPath);
  const launcher = isSea() ? [] : [fs.realpathSync(invocation?.script ?? process.argv[1])];
  const cwd = withinPath(root, run.cwd) ? run.cwd : root;
  const temp = envCache(env.dir);
  if (!fs.existsSync(temp) || !fs.lstatSync(temp).isDirectory() || fs.realpathSync(temp) !== temp) throw new PlyError(`E0700: isv cache must be a directory inside ${env.dir}`);
  const childEnv = { PATH: safePath, TMPDIR: temp, HOME: temp, XDG_CACHE_HOME: temp };
  const controller = new AbortController();
  const args = process.platform === "darwin"
    ? ["-p", seatbelt(run, executable, launcher, cwd), executable, ...launcher]
    : linuxArgs(run, executable, launcher, cwd);
  // The extra descriptor carries the Linux seccomp filter. It is closed by bubblewrap before Node starts.
  const filter = process.platform === "linux" ? linuxFilter() : undefined;
  // Only trusted TypeScript callers can supply an alternate invocation for OS-policy tests.
  // Node fstat()s fds 0-2 at startup and aborts when Seatbelt denies file-read-metadata on the path behind them, so
  // `mycel run --isv x.myc > /dev/null` (or > any file outside the project) died with E0703. Writes to an inherited
  // fd are not path-checked, but that fstat is: hand the child a pipe for anything that is not a TTY/pipe/socket.
  const stdio = [0, 1, 2].map((fd) => {
    if (process.platform !== "darwin") return "inherit" as const;
    try { const st = fs.fstatSync(fd); return st.isFIFO() || st.isSocket() || require("node:tty").isatty(fd) ? "inherit" as const : "pipe" as const; }
    catch { return "inherit" as const; }
  });
  const child = spawn(command, [...args, ...(invocation?.args ?? [ISV_ENTRY])], {
    cwd, env: childEnv, stdio: [...stdio, "ipc", ...(filter ? ["pipe" as const] : [])],
  });
  if (stdio[0] === "pipe") { child.stdin!.on("error", () => {}); process.stdin.pipe(child.stdin!); }
  if (stdio[1] === "pipe") child.stdout!.pipe(process.stdout);
  if (stdio[2] === "pipe") child.stderr!.pipe(process.stderr);
  if (filter) {
    const seccompFd = child.stdio[4] as NodeJS.WritableStream;
    seccompFd.on("error", () => {});
    seccompFd.end(filter);
  }
  let ready = !!invocation;
  let pending = 0;
  child.on("message", (m: any) => {
    if (m?.type === "isv-ready" && !ready) {
      ready = true;
      child.send({ type: "isv-start", run });
    } else if (ready && m?.type === "isv-http" && Number.isSafeInteger(m.id)) {
      if (pending >= 16) {
        if (child.connected) child.send({ type: "isv-http-result", id: m.id, reply: { error: "too many concurrent isv HTTP requests" } }, () => {});
        return;
      }
      pending++;
      void brokerHttp(m.request, policy, controller.signal).then((reply) => {
        pending--;
        if (child.connected) child.send({ type: "isv-http-result", id: m.id, reply }, () => {});
      });
    }
  });
  const forward = (signal: NodeJS.Signals) => child.kill(signal);
  const interrupt = () => forward("SIGINT");
  const terminate = () => forward("SIGTERM");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  try {
    const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve([code, signal]));
    }).catch((e) => unavailable(`Could not launch ${command}: ${e.message}`));
    if (!ready) unavailable(`${command} could not start the sandboxed Mycel process (exit ${code ?? signal}).${filter ? " Check that unprivileged user namespaces are enabled." : ""}`);
    return code ?? (signal === "SIGINT" ? 130 : 143);
  } finally {
    controller.abort();
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
}

export async function receiveIsv(execute: (run: SandboxRun, http: HttpTransport) => Promise<number>): Promise<number> {
  if (!process.send) unavailable("The sandbox worker must be launched by Mycel.");
  const run = await new Promise<SandboxRun>((resolve) => {
    process.once("message", (m: any) => {
      if (m?.type !== "isv-start") unavailable("Invalid sandbox startup message.");
      resolve(m.run);
    });
    process.send!({ type: "isv-ready" });
  });
  let id = 0;
  const pending = new Map<number, (reply: HttpReply) => void>();
  const onMessage = (m: any) => {
    if (m?.type !== "isv-http-result") return;
    const finish = pending.get(m.id);
    pending.delete(m.id);
    finish?.(m.reply);
  };
  const http: HttpTransport = (request) => new Promise((resolve) => {
    const key = ++id;
    pending.set(key, resolve);
    process.send!({ type: "isv-http", id: key, request }, undefined, undefined, (e: Error | null) => {
      if (e) { pending.delete(key); resolve({ error: "isv HTTP broker disconnected" }); }
    });
  });
  process.on("message", onMessage);
  // A live HTTP request holds the IPC channel open; an unrelated blocked Mycel task still gets the CLI deadlock diagnostic.
  process.channel?.unref();
  const request: HttpTransport = async (req) => {
    process.channel?.ref();
    try { return await http(req); }
    finally { if (!pending.size) process.channel?.unref(); }
  };
  try { return await execute(run, request); }
  finally { process.off("message", onMessage); if (process.connected) process.disconnect(); }
}
