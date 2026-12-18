#!/usr/bin/env node
// Deterministic content hashes used for desktop build-cache image tags.
//
//   node desktop/scripts/content-hash.mjs base
//     sha256 (first 12 hex chars) over exactly the files `docker build` sees
//     in the context: every file on disk minus the paths .dockerignore
//     excludes. The exclusion mirror below is ROOT-ANCHORED like docker's own
//     pattern matching (verified empirically: `build` excludes ./build but not
//     ./sub/build; `*.sqlite` excludes ./a.sqlite but not ./sub/a.sqlite), so
//     gitignore rules play no part here — a gitignored-but-not-dockerignored
//     file reaches the image and must reach the hash too. Run it AFTER
//     `scripts/release/version.mjs sync` so the tag changes exactly when the
//     app content changes; the base image is then reused only when its input
//     is byte-identical (fixes the stale-base bug where a release reused a
//     base baked from an older tag's sources).
//
//   node desktop/scripts/content-hash.mjs rust <linux|windows>
//     sha256 (first 12 hex chars) over the inputs that change the prebuilt
//     rust dependency image: Cargo.lock, the app Cargo.toml with the package
//     version normalized away (a plain version bump must NOT invalidate the
//     cache), the stub generator and Dockerfile.deps.<platform> (which pin
//     the rust toolchain and cargo-xwin versions).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// --- base: exact mirror of .dockerignore (root-anchored patterns) ---------

// Bare-name patterns: match root-level entries (file or directory) only.
const EXCLUDED_ROOT_NAMES = new Set([
  ".git",
  ".cache",
  ".github",
  ".next",
  ".tmp-validation",
  ".worktrees",
  "build",
  "coverage",
  "data",
  "docs",
  "node_modules",
  "out",
  "tests",
]);

// Exact root-relative directory patterns (subtree excluded).
const EXCLUDED_ROOT_SUBDIRS = new Set([
  "scripts",
  "desktop/.build",
  "desktop/dist",
  "desktop/src-tauri/target",
  "desktop/src-tauri/binaries",
  "desktop/src-tauri/gen",
]);

// Exact root-level file patterns.
const EXCLUDED_FILES = new Set([
  ".dockerignore",
  ".gitignore",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  ".dev-debug.log",
  "dev.pid",
  "dev.log",
  "PLAN.md",
  "AGENTS.md",
  "next-env.d.ts",
]);

// True when a root-level entry (file or directory) is excluded from the
// context. `.env*` excludes everything starting with `.env` except the
// re-included `.env.example`; same root anchoring for the other glob rules.
function rootExcluded(name) {
  if (EXCLUDED_ROOT_NAMES.has(name)) return true;
  if (EXCLUDED_FILES.has(name)) return true;
  if (name.startsWith(".env") && name !== ".env.example") return true;
  if (name.startsWith(".session-secret")) return true;
  if (name.startsWith("npm-debug.log")) return true;
  if (/\.sqlite(-wal|-shm)?$/.test(name)) return true;
  if (/\.key$/.test(name)) return true;
  if (/\.tsbuildinfo$/.test(name)) return true;
  return false;
}

function collectContextFiles(dirRel, out) {
  const abs = dirRel === "" ? repoRoot : path.join(repoRoot, dirRel);
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = dirRel === "" ? entry.name : `${dirRel}/${entry.name}`;
    if (entry.isDirectory()) {
      const excluded =
        !rel.includes("/") && rootExcluded(rel)
          ? true
          : EXCLUDED_ROOT_SUBDIRS.has(rel);
      if (!excluded) collectContextFiles(rel, out);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      if (!(!rel.includes("/") && rootExcluded(rel))) out.push(rel);
    }
    // Sockets/fifos/etc. are not sent as regular content; skip them.
  }
}

function baseHash() {
  const files = [];
  collectContextFiles("", files);
  files.sort();
  if (files.length === 0) {
    throw new Error("content-hash base: no files in the worktree");
  }
  const hash = createHash("sha256");
  for (const rel of files) {
    const full = path.join(repoRoot, rel);
    const stat = fs.lstatSync(full);
    hash.update(rel);
    if (stat.isSymbolicLink()) {
      hash.update(`link:${fs.readlinkSync(full)}`);
    } else {
      hash.update(fs.readFileSync(full));
    }
  }
  return hash.digest("hex").slice(0, 12);
}

// --- rust deps inputs ------------------------------------------------------

function rustHash(platform) {
  if (platform !== "linux" && platform !== "windows") {
    throw new Error(`content-hash rust: unknown platform "${platform}" (expected linux or windows)`);
  }
  const inputs = [
    "desktop/src-tauri/Cargo.lock",
    "desktop/src-tauri/Cargo.toml",
    "desktop/scripts/make-deps-stub.mjs",
    `desktop/Dockerfile.deps.${platform}`,
  ];
  const hash = createHash("sha256");
  for (const rel of inputs) {
    const full = path.join(repoRoot, rel);
    let content = fs.readFileSync(full);
    if (rel.endsWith("Cargo.toml")) {
      // Normalize the package version away: version sync rewrites it on every
      // release, but it must not invalidate the prebuilt deps image.
      content = Buffer.from(content.toString("utf8").replace(/^version = "[^"]*"$/m, 'version = "0"'));
    }
    hash.update(rel);
    hash.update(content);
  }
  return hash.digest("hex").slice(0, 12);
}

function printUsage() {
  process.stdout.write(
    [
      "Usage: node desktop/scripts/content-hash.mjs <base|rust> [linux|windows]",
      "  base              hash of the docker build context (base image tag)",
      "  rust <platform>   hash of the prebuilt rust deps inputs (deps image tag)",
      "",
    ].join("\n"),
  );
}

const [mode, platform] = process.argv.slice(2);
if (mode === "base") {
  process.stdout.write(`${baseHash()}\n`);
} else if (mode === "rust") {
  process.stdout.write(`${rustHash(platform)}\n`);
} else {
  printUsage();
  process.exitCode = 1;
}
