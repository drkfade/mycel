/**
 * The per-user global package store (M8): `ply install leftpad` outside a project installs here, the way
 * `pip install --user` works, with no admin rights and no system directories. It is an ordinary ply root
 * (ply.json + ply.lock + ply_modules/), so install / remove / update / why reuse the project code unchanged.
 *
 * Lessons from pip: one version per package (a second install of another version replaces it, with a
 * note), never a system site-packages (PEP 668), and a project never sees a global version over its own:
 * the resolver consults these packages LAST, after the project's packages and source roots.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { installedPackages, writeManifest } from "./project";

/** Mac/Linux: ~/.mycel/global ($XDG_DATA_HOME/mycel/global on Linux when set). Windows: %LOCALAPPDATA%\Mycel\global. */
export function globalDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local");
    return path.win32.join(local, "Mycel", "global");
  }
  if (platform === "linux" && env.XDG_DATA_HOME && path.posix.isAbsolute(env.XDG_DATA_HOME)) return path.posix.join(env.XDG_DATA_HOME, "mycel", "global");
  return path.posix.join(home, ".mycel", "global");
}

/** `~/.mycel/global` for messages; Windows paths stay whole (people paste them into Explorer). */
export function displayDir(dir: string, platform: NodeJS.Platform = process.platform, home = os.homedir()): string {
  if (platform === "win32") return dir;
  return dir === home ? "~" : dir.startsWith(home + "/") ? "~/" + dir.slice(home.length + 1) : dir;
}

/** Create the store on first use; owner-only like the rest of ~/.mycel. */
export function ensureGlobal(dir = globalDir()): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(path.join(dir, "ply.json"))) writeManifest(dir, { name: "global", version: "0.0.0", dependencies: {} });
  return dir;
}

/** Installed global packages (name -> dir); empty when the store was never created. */
export function globalPackages(dir = globalDir()): Record<string, string> {
  return fs.existsSync(path.join(dir, "ply.json")) ? installedPackages(dir) : {};
}
