"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const officialSource = "index:https://ol1x.xyz/mycel/packages/index.json";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const isHash = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

module.exports = function loadAccelerate() {
  if (process.env.MYCEL_TENSOR_BACKEND === "js" || process.platform !== "darwin") return null;
  if (process.arch !== "arm64" && process.arch !== "x64") return null;

  try {
    const dir = path.dirname(__dirname);
    const modules = path.dirname(dir);
    if (path.basename(dir) !== "tensor" || path.basename(modules) !== "ply_modules") return null;

    const lock = JSON.parse(fs.readFileSync(path.join(modules, "..", "ply.lock"), "utf8"));
    const installed = lock.packages.tensor;
    if (lock.lockVersion !== 1 || installed.source !== officialSource || !isHash(installed.verifiedTarball?.sha256)) return null;

    const manifestBytes = fs.readFileSync(path.join(dir, "ply.json"));
    if (sha256(manifestBytes) !== installed.verifiedTarball.manifestSha256) return null;
    const manifest = JSON.parse(manifestBytes);
    if (manifest.name !== "tensor" || manifest.version !== installed.version) return null;
    const platform = `${process.platform}-${process.arch}`;
    const expected = manifest.prebuilds?.[platform]?.sha256;
    const file = path.join(dir, "prebuilds", platform, "tensor_accel.node");
    if (!isHash(expected) || !fs.lstatSync(file).isFile() || fs.realpathSync(file) !== file ||
        sha256(fs.readFileSync(file)) !== expected) return null;

    const addon = require(file);
    return typeof addon.gemm === "function" && typeof addon.binary === "function" && typeof addon.sumF32 === "function" ? addon : null;
  } catch {
    return null;
  }
};
