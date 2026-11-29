import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { VERSION as browserVersion } from "../src/browser";

const version: string = JSON.parse(readFileSync(path.resolve(__dirname, "../../package.json"), "utf8")).version;
const cli = path.resolve(__dirname, "../src/cli.js");

test("CLI, browser and REPL report the package.json version", () => {
  assert.equal(browserVersion, version);
  assert.equal(execFileSync(process.execPath, [cli, "--version"], { encoding: "utf8" }).trim(), `mycel ${version}`);
  const repl = execFileSync(process.execPath, [cli, "repl"], { input: ":quit\n", encoding: "utf8" });
  assert.equal(repl.split("\n")[0], `mycel ${version} repl — :help for commands, :quit to leave`);
});
