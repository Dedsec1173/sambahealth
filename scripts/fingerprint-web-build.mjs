import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Stamp the Flutter web entrypoint with a content hash so it can be cached as
 * immutable (P1-03).
 *
 * Flutter emits `main.dart.js` with a fixed name. The loaders (`flutter.js`,
 * `flutter_bootstrap.js`, the service worker) all decide the entrypoint URL
 * from the literal `"main.dart.js"`, so rewriting that literal to
 * `main.dart.js?v=<hash>` gives every build a distinct URL without renaming a
 * file that the engine also looks up by name. Old URLs keep their old bytes,
 * which is what `immutable` promises.
 *
 * Usage: node scripts/fingerprint-web-build.mjs [build/web]
 */
const root = process.argv[2] ?? "apps/patient/build/web";
const entrypoint = join(root, "main.dart.js");

if (!existsSync(entrypoint)) {
  console.error(`No Flutter web build at ${entrypoint}. Run "flutter build web" first.`);
  process.exit(1);
}

const hash = createHash("sha256").update(readFileSync(entrypoint)).digest("hex").slice(0, 16);
const versioned = `main.dart.js?v=${hash}`;
const files = ["flutter.js", "flutter_bootstrap.js", "flutter_service_worker.js", "index.html"];

let updated = 0;
for (const name of files) {
  const path = join(root, name);
  if (!existsSync(path)) continue;
  const before = readFileSync(path, "utf8");
  const after = before.replace(/main\.dart\.js(?:\?v=[0-9a-f]{8,64})?/g, versioned);
  if (after !== before) {
    writeFileSync(path, after);
    updated += 1;
  }
}

console.log(`Fingerprinted ${versioned} (${updated} file${updated === 1 ? "" : "s"} updated)`);
