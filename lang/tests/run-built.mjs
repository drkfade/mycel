// tsc leaves old output behind when a test source is removed. Run the
// compiled counterpart of each current test instead of sweeping dist/.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const tests = readdirSync(new URL(".", import.meta.url))
  .filter(name => name.endsWith(".test.ts"))
  .sort()
  .map(name => fileURLToPath(new URL(`../dist/tests/${name.slice(0, -3)}.js`, import.meta.url)));

if (!tests.length) throw new Error("No Mycel test sources found");
const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...process.argv.slice(2), ...tests], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
