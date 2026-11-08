#!/usr/bin/env node
/**
 * CLI: export the current store before a migration or incident.
 *
 *   node backend/export-store.mjs [output.json]
 *
 * MONGODB_URI (and optional MONGODB_DB / STORE_PATH) are read from the
 * environment, exactly like the API.
 */
import { backupStore, s3BackupUploader } from "./backup.mjs";

const outPath = process.argv[2] || undefined;
try {
  const result = await backupStore({
    storePath: process.env.STORE_PATH,
    mongoUri: process.env.MONGODB_URI,
    mongoDb: process.env.MONGODB_DB,
    outPath,
    upload: s3BackupUploader(),
    remotePrefix: process.env.S3_BACKUP_PREFIX || "backups",
    log: (message) => process.stderr.write(`${message}\n`),
  });
  process.stdout.write(
    `Backup written to ${result.path} (${result.bytes} bytes, ${result.collections} collections).\n` +
      (result.uploaded ? `Uploaded to ${result.remoteKey}.\n` : ""),
  );
} catch (error) {
  process.stderr.write(`Backup failed: ${error?.message || error}\n`);
  process.exit(1);
}
