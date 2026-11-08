/**
 * Store export/restore for pre-migration backups and incident snapshots.
 *
 * This is a logical export, not a replacement for Atlas continuous backup/PITR.
 * Output is PHI: when BACKUP_ENCRYPTION_KEY is set it is AES-256-GCM encrypted
 * before touching disk; without a key it is plain JSON and must be protected by
 * the host. Restore validates the payload before atomically replacing the file.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { createStoreSync } from "./store.mjs";
import { createS3Client, loadS3Config } from "./s3-media.mjs";

const MAGIC = Buffer.from("SAMBABK1", "ascii");
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function backupFileName(now = new Date()) {
  return `samba-store-${now.toISOString().replace(/[:.]/g, "-")}.json`;
}

export function backupEncryptionKey(env = process.env) {
  return String(env.BACKUP_ENCRYPTION_KEY || "").trim();
}

function keyBytes(key) {
  const raw = String(key || "");
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  if (!raw) throw new Error("BACKUP_ENCRYPTION_KEY is required for encrypted backups.");
  // Passphrases are acceptable operationally; the salt is fixed so a restore
  // command only needs the same passphrase.
  return scryptSync(raw, "samba-backup-v1", 32);
}

export function encryptBackup(buffer, key) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(key), iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(buffer)), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptBackup(buffer, key) {
  const data = Buffer.from(buffer);
  if (data.length < MAGIC.length + IV_BYTES + TAG_BYTES || !data.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Backup is not an encrypted Samba backup.");
  }
  const iv = data.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
  const tag = data.subarray(MAGIC.length + IV_BYTES, MAGIC.length + IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(key), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(data.subarray(MAGIC.length + IV_BYTES + TAG_BYTES)),
    decipher.final(),
  ]);
}

function assertStorePayload(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Backup does not contain a store object.");
  }
  if (!raw.wallets || typeof raw.wallets !== "object") {
    throw new Error("Backup is missing wallets; refusing to restore.");
  }
}

export async function backupStore({
  storePath,
  mongoUri = "",
  mongoDb = "samba",
  outPath,
  encryptionKey = backupEncryptionKey(),
  upload = null,
  remotePrefix = "backups",
  log = (message) => process.stderr.write(`${message}\n`),
} = {}) {
  const stamp = new Date();
  const source = storePath || join(process.cwd(), "store.json");
  const encrypted = Boolean(encryptionKey);
  const target =
    outPath || join(dirname(source), "backups", `${backupFileName(stamp)}${encrypted ? ".enc" : ""}`);
  const backend = createStoreSync({ storePath: source, mongoUri, mongoDb, log });
  try {
    await backend.connect();
    const raw = await backend.readRaw();
    if (!raw) throw new Error("Store is empty; refusing to write an empty backup.");
    const json = JSON.stringify(raw, null, 2);
    const payload = encrypted ? encryptBackup(Buffer.from(json, "utf8"), encryptionKey) : Buffer.from(json, "utf8");
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, payload, { mode: 0o600 });
    let uploaded = false;
    let remoteKey = "";
    let uploadError = "";
    if (upload) {
      remoteKey = `${String(remotePrefix || "backups").replace(/\/+$/, "")}/${target.split(/[\\/]/).pop()}`;
      try {
        const result = await upload({ key: remoteKey, body: payload });
        uploaded = Boolean(result?.ok);
        if (!uploaded) uploadError = String(result?.error || "Backup upload failed.");
      } catch (error) {
        uploadError = error?.message || String(error);
      }
      if (!uploaded) log(`Backup upload failed for ${remoteKey}: ${uploadError}`);
    }
    return {
      path: target,
      bytes: payload.length,
      collections: Object.keys(raw).length,
      encrypted,
      uploaded,
      remoteKey: uploaded ? remoteKey : "",
      uploadError,
    };
  } finally {
    await backend.close();
  }
}

export async function restoreStore({
  inPath,
  storePath,
  encryptionKey = backupEncryptionKey(),
  overwrite = false,
  log = (message) => process.stderr.write(`${message}\n`),
} = {}) {
  if (!inPath) throw new Error("A backup path is required.");
  if (!storePath) throw new Error("A destination store path is required.");
  const bytes = readFileSync(inPath);
  const plain = bytes.subarray(0, MAGIC.length).equals(MAGIC)
    ? decryptBackup(bytes, encryptionKey)
    : bytes;
  let raw;
  try {
    raw = JSON.parse(plain.toString("utf8"));
  } catch {
    throw new Error("Backup is not valid JSON.");
  }
  assertStorePayload(raw);
  if (existsSync(storePath) && !overwrite) {
    throw new Error("Destination store exists; pass overwrite=true to replace it.");
  }
  mkdirSync(dirname(storePath), { recursive: true });
  const temp = `${storePath}.restore-${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(raw, null, 2), { mode: 0o600 });
  // Windows refuses to rename over an existing file; POSIX replaces atomically.
  if (existsSync(storePath)) rmSync(storePath, { force: true });
  renameSync(temp, storePath);
  log(`Restored ${inPath} -> ${storePath} (${Object.keys(raw).length} collections).`);
  return { path: storePath, collections: Object.keys(raw).length };
}

/** Run one scheduled backup; exposed for tests and the server timer. */
export async function runScheduledBackup(options = {}) {
  const result = await backupStore(options);
  options.log?.(
    `Scheduled backup written: ${result.path}${result.uploaded ? ` (uploaded ${result.remoteKey})` : ""}`,
  );
  return result;
}

/** Build the S3 upload callback from the same env vars used for avatars. */
export function s3BackupUploader(env = process.env) {
  const client = createS3Client({ config: loadS3Config(env) });
  if (!client.configured) return null;
  return ({ key, body }) => client.putObject({ key, body, contentType: "application/octet-stream" });
}

/** Start a recurring logical backup. Returns a stop function. */
export function startBackupScheduler({
  intervalHours = Number(process.env.BACKUP_INTERVAL_HOURS || 24),
  ...options
} = {}) {
  const hours = Number(intervalHours);
  if (!Number.isFinite(hours) || hours <= 0) return () => {};
  const timer = setInterval(() => {
    void runScheduledBackup(options).catch((error) => {
      options.log?.(`Scheduled backup failed: ${error?.message || error}`);
    });
  }, hours * 3600 * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
}
