"use strict";
// Run from a verified install for Accelerate. MYCEL_TENSOR_BACKEND=js selects the JS baseline.
const core = require("../native/core.cjs");
const n = Number(process.argv[2] || 256);
const dtype = process.argv[3] || "f64";
const rng = new core.Rng(1);
const a = core.randn(rng, [n, n], 1, dtype), b = core.randn(rng, [n, n], 1, dtype);
for (let i = 0; i < 5; i++) core.matmul(a, b);
const times = [];
for (let i = 0; i < 30; i++) {
  const start = process.hrtime.bigint();
  core.matmul(a, b);
  times.push(Number(process.hrtime.bigint() - start) / 1e6);
}
times.sort((a, b) => a - b);
const median = (times[14] + times[15]) / 2;
const gflops = 2 * n ** 3 / (median * 1e6);
console.log(`${core.backend()} ${dtype} ${n}: median ${median.toFixed(3)} ms, best ${times[0].toFixed(3)} ms, ${gflops.toFixed(2)} GFLOPS (median)`);
