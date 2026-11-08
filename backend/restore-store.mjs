#!/usr/bin/env node
/**
 * CLI: restore a logical backup.
 *
 *   node backend/restore-store.mjs <backup> [destination] [--overwrite]
 *
 * Set BACKUP_ENCRYPTION_KEY when the backup is encrypted. Stop the API before
 * restoring, or run the restore against a fresh instance.
 */
import { restoreStore } from "./backup.mjs";

const args = process.argv.slice(2).filter((item) => item !== "--overwrite");
const [inPath, destination] = args;
if (!inPath) {
  process.stderr.write("Usage: node backend/restore-store.mjs <backup> [destination] [--overwrite]\n");
  process.exit(2);
}
try {
  const result = await restoreStore({
    inPath,
    storePath: destination || process.env.STORE_PATH || "store.json",
    encryptionKey: process.env.BACKUP_ENCRYPTION_KEY || "",
    overwrite: process.argv.includes("--overwrite"),
  });
  process.stdout.write(`Restored ${result.collections} collections to ${result.path}.\n`);
} catch (error) {
  process.stderr.write(`Restore failed: ${error?.message || error}\n`);
  process.exit(1);
}
