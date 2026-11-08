import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  backupFileName,
  backupStore,
  decryptBackup,
  encryptBackup,
  restoreStore,
} from "./backup.mjs";

const KEY = "a".repeat(64);

test("backupFileName is sortable and filesystem-safe", () => {
  const name = backupFileName(new Date("2026-11-08T10:11:12.123Z"));
  assert.equal(name, "samba-store-2026-11-08T10-11-12-123Z.json");
  assert.doesNotMatch(name, /:/);
  assert.ok(name.endsWith(".json"));
});

test("encryption round-trips and detects a wrong key or tampering", () => {
  const plain = Buffer.from('{"wallets":{}}');
  const sealed = encryptBackup(plain, KEY);
  assert.equal(sealed.subarray(0, 8).toString(), "SAMBABK1");
  assert.deepEqual(decryptBackup(sealed, KEY), plain);
  assert.throws(() => decryptBackup(sealed, "b".repeat(64)), /unable|bad|authenticate/i);
  const tampered = Buffer.from(sealed);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptBackup(tampered, KEY));
});

test("backupStore exports plain JSON without a key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-backup-"));
  const storePath = join(dir, "store.json");
  const outPath = join(dir, "backups", "snapshot.json");
  const payload = {
    wallets: { "677124408": { patient: { fullName: "Test" }, consents: [] } },
    clinicians: {},
    labOrders: [{ id: "lab-1", title: "Creatinine" }],
    referrals: [],
    companionThreads: {},
    billing: { accounts: [], payments: [], preferences: {} },
  };
  writeFileSync(storePath, JSON.stringify(payload));
  try {
    const result = await backupStore({ storePath, outPath, encryptionKey: "", log: () => {} });
    assert.equal(result.path, outPath);
    assert.equal(result.encrypted, false);
    assert.equal(result.collections, Object.keys(payload).length);
    assert.deepEqual(JSON.parse(readFileSync(outPath, "utf8")), payload);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("encrypted backup restores only with the key and never overwrites silently", async () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-backup-enc-"));
  const storePath = join(dir, "store.json");
  const outPath = join(dir, "snapshot.json.enc");
  const restored = join(dir, "restored.json");
  const payload = { wallets: { "677": { patient: { fullName: "Encrypted" } } } };
  writeFileSync(storePath, JSON.stringify(payload));
  try {
    await backupStore({ storePath, outPath, encryptionKey: KEY, log: () => {} });
    const bytes = readFileSync(outPath);
    assert.equal(bytes.subarray(0, 8).toString(), "SAMBABK1");
    await assert.rejects(
      restoreStore({ inPath: outPath, storePath: restored, encryptionKey: "b".repeat(64) }),
    );
    await restoreStore({ inPath: outPath, storePath: restored, encryptionKey: KEY });
    assert.deepEqual(JSON.parse(readFileSync(restored, "utf8")), payload);
    await assert.rejects(
      restoreStore({ inPath: outPath, storePath: restored, encryptionKey: KEY }),
      /exists/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an encrypted backup can be uploaded after it is written", async () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-backup-upload-"));
  const storePath = join(dir, "store.json");
  const outPath = join(dir, "snapshot.json.enc");
  const payload = { wallets: { "677": { patient: { fullName: "Upload" } } } };
  writeFileSync(storePath, JSON.stringify(payload));
  let uploaded;
  try {
    const result = await backupStore({
      storePath,
      outPath,
      encryptionKey: KEY,
      upload: async ({ key, body }) => {
        uploaded = { key, body };
        return { ok: true };
      },
      remotePrefix: "nightly",
      log: () => {},
    });
    assert.equal(result.uploaded, true);
    assert.equal(result.remoteKey, "nightly/snapshot.json.enc");
    assert.equal(uploaded.key, result.remoteKey);
    assert.equal(uploaded.body.subarray(0, 8).toString(), "SAMBABK1");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed upload keeps the local backup and reports the error", async () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-backup-upload-fail-"));
  const storePath = join(dir, "store.json");
  const outPath = join(dir, "snapshot.json");
  writeFileSync(storePath, JSON.stringify({ wallets: {} }));
  try {
    const result = await backupStore({
      storePath,
      outPath,
      encryptionKey: "",
      upload: async () => ({ ok: false, error: "bucket down" }),
      log: () => {},
    });
    assert.equal(result.uploaded, false);
    assert.equal(result.remoteKey, "");
    assert.match(result.uploadError, /bucket down/);
    assert.ok(readFileSync(outPath).length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("backupStore refuses to write an empty backup", async () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-backup-empty-"));
  try {
    await assert.rejects(
      backupStore({
        storePath: join(dir, "missing.json"),
        outPath: join(dir, "out.json"),
        encryptionKey: "",
        log: () => {},
      }),
      /empty/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
