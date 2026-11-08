/**
 * Unit tests for the consent-liveness rules (`consent-liveness.mjs`).
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  careLinkIsLive,
  daysLeft,
  grantForCareLink,
  grantIsLive,
  normalizeShareCode,
} from "./consent-liveness.mjs";

const NOW = new Date("2026-10-20T12:00:00.000Z").getTime();

const wallet = {
  consents: [
    {
      id: "g1",
      providerName: "Dr. Samuel Nkomo",
      role: "Doctor",
      status: "active",
      scope: "Record",
      grantedAt: "2026-10-15T10:00:00.000Z",
      expiresAt: "2026-10-22T10:00:00.000Z",
      shareCode: "SH-DRSA-A1B2",
    },
    {
      id: "g2",
      providerName: "Bonanjo Laboratory",
      role: "Laboratory",
      status: "revoked",
      scope: "Results",
      grantedAt: "2026-10-10T10:00:00.000Z",
      expiresAt: "2026-11-10T10:00:00.000Z",
      shareCode: "SH-BONA-042B",
    },
  ],
};

const link = {
  clinicianName: "Dr. Samuel Nkomo",
  patientPhone: "699111222",
  status: "active",
  shareCode: "SH-DRSA-A1B2",
};

test("normalizeShareCode upper-cases and strips whitespace", () => {
  assert.equal(normalizeShareCode(" sh-drsa-a1b2 "), "SH-DRSA-A1B2");
  assert.equal(normalizeShareCode(undefined), "");
});

test("grantIsLive requires an active status and a future expiry", () => {
  assert.equal(grantIsLive({ status: "active", expiresAt: "2026-12-01T00:00:00.000Z" }, NOW), true);
  assert.equal(grantIsLive({ status: "revoked", expiresAt: "2026-12-01T00:00:00.000Z" }, NOW), false);
  assert.equal(grantIsLive({ status: "active", expiresAt: "2026-10-19T00:00:00.000Z" }, NOW), false);
  assert.equal(grantIsLive({ status: "active", expiresAt: "2026-10-20T12:00:00.000Z" }, NOW), false, "expiry is exclusive");
  assert.equal(grantIsLive({ status: "active" }, NOW), true, "a legacy grant without expiry stays readable");
  assert.equal(grantIsLive(null, NOW), false);
});

test("daysLeft rounds up and goes negative after expiry", () => {
  assert.equal(daysLeft({ expiresAt: "2026-10-22T10:00:00.000Z" }, NOW), 2);
  assert.equal(daysLeft({ expiresAt: "2026-10-19T10:00:00.000Z" }, NOW), -1);
  assert.equal(daysLeft({}, NOW), null);
});

test("grantForCareLink matches by share code first", () => {
  const grant = grantForCareLink({ ...link, shareCode: "sh-drsa-a1b2" }, wallet);
  assert.equal(grant?.id, "g1");
});

test("grantForCareLink falls back to the clinician name for legacy links", () => {
  const grant = grantForCareLink({ ...link, shareCode: "" }, wallet);
  assert.equal(grant?.id, "g1");
});

test("grantForCareLink does not borrow a grant from another provider role", () => {
  const grant = grantForCareLink(
    { clinicianName: "Bonanjo Laboratory", shareCode: "SH-UNKNOWN-0000" },
    wallet,
  );
  assert.equal(grant, null, "a Laboratory grant is not a doctor referral to the record");
});

test("grantForCareLink returns null without a wallet or a link", () => {
  assert.equal(grantForCareLink(null, wallet), null);
  assert.equal(grantForCareLink(link, null), null);
  assert.equal(grantForCareLink(link, {}), null);
});

test("careLinkIsLive is the gate every provider read must use", () => {
  assert.equal(careLinkIsLive(link, wallet, NOW), true);
  assert.equal(
    careLinkIsLive(link, { consents: [{ ...wallet.consents[0], status: "revoked" }] }, NOW),
    false,
    "a revoked consent closes the door even though the link still says active",
  );
  assert.equal(
    careLinkIsLive(link, { consents: [{ ...wallet.consents[0], expiresAt: "2026-10-01T00:00:00.000Z" }] }, NOW),
    false,
    "an expired consent closes the door",
  );
  assert.equal(careLinkIsLive({ ...link, status: "ended" }, wallet, NOW), false);
  assert.equal(careLinkIsLive(link, null, NOW), false);
});
