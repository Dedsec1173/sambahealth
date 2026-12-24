import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/backfill-lab-opening-days.mjs", import.meta.url));

function run(storePath, args = []) {
  return execFileSync(process.execPath, [SCRIPT, `--store=${storePath}`, ...args], {
    encoding: "utf8",
    env: { ...process.env, MONGODB_URI: "" },
  });
}

test("lab opening-days backfill is a dry run until --apply", () => {
  const dir = mkdtempSync(join(tmpdir(), "samba-lab-days-"));
  const storePath = join(dir, "store.json");
  writeFileSync(
    storePath,
    JSON.stringify({
      clinicians: {
        legacy: {
          role: "lab",
          labProfile: { hours: { open: "08:00", close: "17:00", days: [1, 2, 3, 4, 5, 6] } },
        },
        missing: { role: "lab", labProfile: { published: true } },
        custom: {
          role: "lab",
          labProfile: { hours: { open: "08:00", close: "17:00", days: [1, 2, 3, 4, 5] } },
        },
        pharmacy: {
          role: "pharmacist",
          labProfile: { hours: { open: "08:00", close: "17:00", days: [1, 2, 3, 4, 5, 6] } },
        },
      },
    }),
  );

  const dry = run(storePath);
  assert.match(dry, /mode:\s+dry run/);
  assert.match(dry, /legacy Mon-Sat:\s+1/);
  assert.match(dry, /missing days:\s+1/);
  assert.match(dry, /needs change:\s+2/);
  assert.match(dry, /updated:\s+0/);
  const unchanged = JSON.parse(readFileSync(storePath, "utf8"));
  assert.deepEqual(unchanged.clinicians.legacy.labProfile.hours.days, [1, 2, 3, 4, 5, 6]);

  const applied = run(storePath, ["--apply"]);
  assert.match(applied, /mode:\s+APPLY/);
  assert.match(applied, /updated:\s+2/);
  const stored = JSON.parse(readFileSync(storePath, "utf8"));
  assert.deepEqual(stored.clinicians.legacy.labProfile.hours.days, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(stored.clinicians.legacy.labProfile.hours.open, "08:00");
  assert.equal(stored.clinicians.legacy.labProfile.hours.close, "17:00");
  assert.deepEqual(stored.clinicians.missing.labProfile.hours.days, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(stored.clinicians.custom.labProfile.hours.days, [1, 2, 3, 4, 5]);
  assert.deepEqual(stored.clinicians.pharmacy.labProfile.hours.days, [1, 2, 3, 4, 5, 6]);
});
