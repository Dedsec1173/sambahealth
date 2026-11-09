import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Version the PWA cache with the exact Flutter entrypoint.
 *
 * The browser only installs `sw.js` when its bytes change, so the cache name
 * must be derived from the build rather than bumped by hand. `main.dart.js` is
 * the one file that changes for every Dart build; its hash is stable enough to
 * identify the shell.
 *
 * Usage: node scripts/stamp-pwa.mjs [build/web]
 */
const root = process.argv[2] ?? "apps/patient/build/web";
const entrypoint = join(root, "main.dart.js");
const worker = join(root, "sw.js");

if (!existsSync(entrypoint)) {
  console.error(`No Flutter web build at ${entrypoint}. Run "flutter build web" first.`);
  process.exit(1);
}
if (!existsSync(worker)) {
  console.error(`No service worker at ${worker}. Build the web app first.`);
  process.exit(1);
}

const hash = createHash("sha256").update(readFileSync(entrypoint)).digest("hex").slice(0, 16);
const before = readFileSync(worker, "utf8");
if (!before.includes("__CACHE_VERSION__")) {
  console.error("sw.js is missing the __CACHE_VERSION__ placeholder.");
  process.exit(1);
}
const after = before.replaceAll("__CACHE_VERSION__", hash);
writeFileSync(worker, after);
console.log(`PWA cache versioned at ${hash}`);
