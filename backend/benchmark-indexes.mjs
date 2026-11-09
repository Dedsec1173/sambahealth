/**
 * P1-01 benchmark: username lookup at 10k / 100k / 1M wallets.
 *
 * Run: node benchmark-indexes.mjs [sizes...]
 * Example: node benchmark-indexes.mjs 10000 100000
 *
 * This measures the structure the API actually uses (`username-index.mjs`):
 * a full rebuild plus random hits and misses. It does not boot the HTTP server,
 * so it isolates the lookup cost from scrypt, JSON and network noise.
 */

import { createUsernameIndex } from "./username-index.mjs";

const DEFAULT_SIZES = [10_000, 100_000, 1_000_000];
const LOOKUPS = 200_000;

function buildWallets(size) {
  const wallets = {};
  for (let i = 0; i < size; i += 1) {
    const username = `patient.${i.toString(36)}`;
    wallets[`+2376${String(i).padStart(8, "0")}`] = {
      patient: { username },
      auth: { phone: `+2376${String(i).padStart(8, "0")}` },
    };
  }
  return wallets;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[index];
}

function runSize(size) {
  const wallets = buildWallets(size);
  const usernames = Object.values(wallets).map((wallet) => wallet.patient.username);
  const index = createUsernameIndex();

  const buildStart = process.hrtime.bigint();
  index.rebuild(wallets);
  const buildMs = Number(process.hrtime.bigint() - buildStart) / 1e6;

  const timings = new Float64Array(LOOKUPS);
  let hits = 0;
  let misses = 0;
  for (let i = 0; i < LOOKUPS; i += 1) {
    const existing = i % 5 !== 0;
    const query = existing
      ? usernames[(i * 7919) % usernames.length].toUpperCase()
      : `missing.${i}`;
    const started = process.hrtime.bigint();
    const found = index.get(query);
    timings[i] = Number(process.hrtime.bigint() - started) / 1e6;
    if (found) hits += 1;
    else misses += 1;
  }

  const sorted = Array.from(timings).sort((a, b) => a - b);
  const totalMs = sorted.reduce((sum, value) => sum + value, 0);
  const memoryMb = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);

  return {
    wallets: size,
    indexed: index.size,
    buildMs: Number(buildMs.toFixed(1)),
    lookups: LOOKUPS,
    hits,
    misses,
    meanUs: Number(((totalMs / LOOKUPS) * 1000).toFixed(2)),
    p50Us: Number((percentile(sorted, 50) * 1000).toFixed(2)),
    p95Us: Number((percentile(sorted, 95) * 1000).toFixed(2)),
    maxUs: Number((percentile(sorted, 100) * 1000).toFixed(2)),
    heapMb: memoryMb,
  };
}

const requested = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n) && n > 0);
const sizes = requested.length ? requested : DEFAULT_SIZES;

console.log("P1-01 username-index benchmark");
console.log(`lookups per size: ${LOOKUPS.toLocaleString()} (80% hits / 20% misses)`);
for (const size of sizes) {
  console.log(JSON.stringify(runSize(size)));
}
