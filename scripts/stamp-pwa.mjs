import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Version the PWA cache with the complete web shell.
 *
 * The browser only installs `sw.js` when its bytes change, so the cache name
 * must be derived from the build rather than bumped by hand. Hashing only
 * `main.dart.js` missed shell changes (bootstrap, boot.js, index.html) that do
 * not alter the Dart output.
 *
 * Usage: node scripts/stamp-pwa.mjs [build/web]
 */
const root = process.argv[2] ?? "apps/patient/build/web";
const shell = ["main.dart.js", "flutter_bootstrap.js", "boot.js", "index.html"];
const worker = join(root, "sw.js");

if (!existsSync(worker)) {
  console.error(`No service worker at ${worker}. Build the web app first.`);
  process.exit(1);
}
const hashInput = createHash("sha256");
for (const file of shell) {
  const path = join(root, file);
  if (!existsSync(path)) {
    console.error(`Missing web shell file ${path}. Run "flutter build web" first.`);
    process.exit(1);
  }
  hashInput.update(file).update("\0").update(readFileSync(path));
}
const hash = hashInput.digest("hex").slice(0, 16);
const before = readFileSync(worker, "utf8");
if (!before.includes("__CACHE_VERSION__")) {
  console.error("sw.js is missing the __CACHE_VERSION__ placeholder.");
  process.exit(1);
}
const after = before.replaceAll("__CACHE_VERSION__", hash);
writeFileSync(worker, after);
console.log(`PWA cache versioned at ${hash}`);
