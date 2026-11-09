#!/usr/bin/env node
/**
 * P0-10 / L-07: scan git history for PHI-bearing files and markers.
 *
 * This is a read-only audit. It prints file paths, commit counts and blob
 * counts, never patient values. Rewriting history is deliberately not done
 * here: that needs an explicit owner decision and a coordinated force-push.
 *
 * Run from the repository root:
 *   node scripts/scan-git-history.mjs
 */

import { execFileSync } from "node:child_process";

const MAX_BUFFER = 64 * 1024 * 1024;

function git(args, options = {}) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    ...options,
  });
}

function safeGit(args) {
  try {
    return git(args);
  } catch (error) {
    return "";
  }
}

const root = safeGit(["rev-parse", "--show-toplevel"]).trim();
if (!root) {
  console.error("Not inside a git repository.");
  process.exit(2);
}

console.log(`P0-10 git-history PHI scan`);
console.log(`repository: ${root}`);
console.log(`generated:  ${new Date().toISOString()}`);

// ---------------------------------------------------------------------------
// 1. Files that could contain PHI, ever committed
// ---------------------------------------------------------------------------
const objectListing = safeGit(["rev-list", "--objects", "--all"]);
const historicalPaths = new Set();
for (const line of objectListing.split("\n")) {
  const match = /^[0-9a-f]{40,64} (.+)$/.exec(line);
  if (match) historicalPaths.add(match[1]);
}

const suspiciousPatterns = [
  { id: "json-store", pattern: /(^|\/)store(\.|-|_)?.*\.json$/i },
  { id: "env-file", pattern: /(^|\/)\.env(\.|$)/i },
  { id: "media-object", pattern: /(^|\/)media\/.+\.(jpe?g|png|webp|heic)$/i },
  { id: "backup", pattern: /(^|\/).*(backup|dump|restore).*\.(json|gz|enc|age)$/i },
  { id: "patient-export", pattern: /(^|\/).*(patient|wallet|export).*\.(json|txt|csv)$/i },
];

const suspicious = [];
for (const path of [...historicalPaths].sort()) {
  const rule = suspiciousPatterns.find((item) => item.pattern.test(path));
  if (!rule) continue;
  const commits = safeGit(["log", "--all", "--format=%h", "--", path]).trim().split("\n").filter(Boolean);
  const trackedNow = safeGit(["ls-files", "--error-unmatch", path]).trim();
  suspicious.push({
    path,
    rule: rule.id,
    commits: commits.length,
    first: commits.length ? commits[commits.length - 1] : "",
    latest: commits.length ? commits[0] : "",
    trackedNow: Boolean(trackedNow),
  });
}

console.log(`\nSuspicious paths ever committed: ${suspicious.length}`);
for (const item of suspicious) {
  console.log(
    `  ${item.path}  rule=${item.rule} commits=${item.commits} trackedNow=${item.trackedNow} range=${item.first || "-"}..${item.latest || "-"}`,
  );
}

// ---------------------------------------------------------------------------
// 2. PHI markers inside historical versions of those files
// ---------------------------------------------------------------------------
const PHI_MARKERS = [
  "pinHash",
  "sambaId",
  "emergencyContactPhone",
  "emergencyContactName",
  "fullName",
  "dateOfBirth",
  "birthDate",
  "allergies",
  "conditions",
];

// Only inspect JSON/env-like paths; media is binary and not greppable here.
const blobListing = safeGit(["rev-list", "--objects", "--all"]);
const blobsToInspect = [];
for (const line of blobListing.split("\n")) {
  const match = /^([0-9a-f]{40,64}) (.+)$/.exec(line);
  if (!match) continue;
  const [, hash, path] = match;
  if (!suspiciousPatterns.some((rule) => rule.pattern.test(path))) continue;
  if (/\.(jpe?g|png|webp|heic|gz|enc|age)$/i.test(path)) continue;
  blobsToInspect.push({ hash, path });
}

let blobsWithPhi = 0;
const phiByFile = new Map();
for (const { hash, path } of blobsToInspect) {
  let body = "";
  try {
    body = execFileSync("git", ["cat-file", "-p", hash], {
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    });
  } catch {
    continue;
  }
  const found = PHI_MARKERS.filter((marker) => body.includes(`"${marker}"`));
  if (!found.length) continue;
  blobsWithPhi += 1;
  const entry = phiByFile.get(path) || { blobs: 0, markers: new Set() };
  entry.blobs += 1;
  for (const marker of found) entry.markers.add(marker);
  phiByFile.set(path, entry);
}

console.log(`\nHistorical blobs containing PHI field names: ${blobsWithPhi}`);
for (const [path, entry] of [...phiByFile.entries()].sort()) {
  console.log(`  ${path}: ${entry.blobs} blob(s), markers=${[...entry.markers].sort().join(",")}`);
}

// ---------------------------------------------------------------------------
// 3. Current-tree hygiene
// ---------------------------------------------------------------------------
const trackedStore = safeGit(["ls-files", "backend/store.json"]).trim();
const ignoredStore = safeGit(["check-ignore", "-v", "backend/store.json"]).trim();
console.log(`\nCurrent tree:`);
console.log(`  backend/store.json tracked: ${trackedStore ? "YES" : "no"}`);
console.log(`  backend/store.json ignored: ${ignoredStore || "NO"}`);

const verdict = blobsWithPhi > 0 ? "HISTORY CONTAINS PHI FIELD NAMES" : "no PHI field names found in scanned history";
console.log(`\nVerdict: ${verdict}`);
console.log(
  "No history rewrite was performed. If PHI is confirmed, plan a git filter-repo rewrite with owner approval, force-push coordination and credential rotation.",
);
