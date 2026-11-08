/**
 * Phase 3 / P1-12: read-path load scenario.
 *
 * Seed synthetic accounts first:
 *   LOAD_BASE_URL=https://staging.example.com LOAD_COUNT=500 \
 *     node scripts/load/seed-patients.mjs
 *
 * Then run at the 500-user target, or 2x peak:
 *   BASE_URL=https://staging.example.com k6 run scripts/load/k6-500.js
 *   BASE_URL=https://staging.example.com PEAK_VUS=1000 k6 run scripts/load/k6-500.js
 *
 * This is deliberately read-heavy: wallet summary (the optimized projection),
 * full wallet and care-team views. It does not create clinical records, so the
 * load does not mutate or bloat the staging database.
 */
import http from "k6/http";
import { check, sleep } from "k6";

const patientsFile = __ENV.LOAD_PATIENTS || "./work/patients.json";
const seeded = JSON.parse(open(patientsFile));
const patients = Array.isArray(seeded.patients) ? seeded.patients : [];
const BASE_URL = String(__ENV.BASE_URL || seeded.baseUrl || "http://127.0.0.1:8080").replace(
  /\/+$/,
  "",
);
const PEAK_VUS = Math.min(Math.max(Number(__ENV.PEAK_VUS || 500), 1), 2000);
const HOLD = String(__ENV.HOLD || "10m");
const THINK_SECONDS = Math.max(0, Number(__ENV.THINK_SECONDS || 1));

export const options = {
  scenarios: {
    read_path: {
      executor: "ramping-vus",
      startVus: 0,
      stages: [
        { duration: "5m", target: PEAK_VUS },
        { duration: HOLD, target: PEAK_VUS },
        { duration: "2m", target: 0 },
      ],
      gracefulRampDown: "30s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500", "p(99)<1500"],
    checks: ["rate>0.99"],
  },
};

export function setup() {
  if (!patients.length) {
    throw new Error(`no seeded patients in ${patientsFile}; run seed-patients.mjs first`);
  }
  return { patients };
}

export default function (data) {
  const patient = data.patients[(__VU - 1) % data.patients.length];
  const roll = Math.random();
  let path = "/v1/wallet/summary";
  let route = "wallet_summary";
  if (roll > 0.9) {
    path = "/v1/wallet";
    route = "wallet";
  } else if (roll > 0.75) {
    path = "/v1/wallet/care-team";
    route = "care_team";
  }

  const response = http.get(`${BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${patient.token}` },
    tags: { route },
  });
  check(response, {
    "authenticated read returns 200": (res) => res.status === 200,
    "response carries a request id": (res) =>
      Boolean(res.headers["X-Request-Id"] || res.headers["x-request-id"]),
  });
  sleep(THINK_SECONDS);
}
