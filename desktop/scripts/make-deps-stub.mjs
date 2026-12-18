#!/usr/bin/env node
// Generates desktop/deps-stub/{Cargo.toml,src/main.rs} consumed by
// Dockerfile.deps.linux / Dockerfile.deps.windows.
//
// The stub mirrors the app manifest (same package name, [dependencies],
// [profile.release]) with the package version normalized to 0.0.0 and without
// [build-dependencies]/build.rs, so cargo compiles the whole dependency tree
// once in the prebuilt deps image. The version normalization keeps that image
// valid across release version bumps (the app manifest version changes on
// every release; the dependency graph usually does not).
//
// The output is derived from desktop/src-tauri/Cargo.toml on every run — do
// not edit desktop/deps-stub by hand; it is gitignored.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const manifestPath = path.join(repoRoot, "desktop", "src-tauri", "Cargo.toml");
const outDir = path.join(repoRoot, "desktop", "deps-stub");

const lines = fs.readFileSync(manifestPath, "utf8").split("\n");
const out = [];
let section = "";
let skip = false;
let sawPackageVersion = false;

for (const line of lines) {
  const header = line.trim();
  if (header.startsWith("[")) {
    section = header;
    // The deps layer has no build.rs, so build-dependencies are dropped;
    // everything else (including [profile.release], which cargo fingerprints)
    // must match the app manifest exactly.
    skip = section.startsWith("[build-dependencies");
    if (skip) continue;
  }
  if (skip) continue;
  if (section === "[package]" && /^version = "/.test(line)) {
    out.push('version = "0.0.0"');
    sawPackageVersion = true;
    continue;
  }
  out.push(line);
}

const text = out.join("\n");
const failures = [];
if (!text.includes("[package]")) failures.push("[package] section missing");
if (!text.includes("[dependencies]")) failures.push("[dependencies] section missing");
if (!text.includes('name = "steam-calendar-desktop"')) failures.push("package name mismatch");
if (!text.includes("tauri =")) failures.push("tauri dependency missing");
if (text.includes("tauri-build")) failures.push("build-dependency tauri-build leaked into the stub");
if (!sawPackageVersion) failures.push("no [package] version line to normalize");
if (failures.length > 0) {
  process.stderr.write(`make-deps-stub: ${failures.join("; ")}\n`);
  process.exit(1);
}

fs.mkdirSync(path.join(outDir, "src"), { recursive: true });
fs.writeFileSync(path.join(outDir, "Cargo.toml"), text);
fs.writeFileSync(
  path.join(outDir, "src", "main.rs"),
  "// Stub entry point: the prebuilt deps image only compiles dependencies.\nfn main() {}\n",
);
process.stdout.write(`make-deps-stub: wrote ${path.relative(repoRoot, outDir)}/Cargo.toml + src/main.rs\n`);
