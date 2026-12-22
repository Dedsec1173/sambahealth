/**
 * Unit tests for the WS-4 clinic availability + booking rules.
 *
 * `availability.mjs` is dependency-free, so it is imported directly — the same
 * pattern used by `otp-guards.mjs` and `store.mjs`. `server.mjs` is never
 * imported here: importing it would boot the HTTP server.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  CLINIC_TZ,
  clinicDayKey,
  confirmedVisitsOnDay,
  defaultAvailability,
  isWithinAvailability,
  isWithinTimeOff,
  listOpenSlots,
  MAX_TIME_OFF_BLOCKS,
  MAX_WEEKLY_WINDOWS,
  normalizeAvailability,
  normalizeTimeOff,
  normalizeWindow,
  parseHm,
  weekdayFromYmd,
} from "./availability.mjs";

// A fixed Wednesday in clinic time. 08:00Z == 09:00 in Africa/Douala (UTC+1).
const DAY = "2026-10-07";
const DAY_DOW = new Date(Date.UTC(2026, 9, 7, 11, 0, 0)).getUTCDay();

test("parseHm converts valid wall times and rejects the rest", () => {
  assert.equal(parseHm("09:30"), 570);
  assert.equal(parseHm("00:00"), 0);
  assert.equal(parseHm("23:59"), 1439);
  assert.equal(parseHm("24:00"), null);
  assert.equal(parseHm("9:30"), null);
  assert.equal(parseHm("noon"), null);
  assert.equal(parseHm(undefined), null);
});

test("normalizeWindow validates weekday and ordering", () => {
  assert.deepEqual(normalizeWindow({ day: 1, start: "09:00", end: "12:00" }), {
    day: 1,
    start: "09:00",
    end: "12:00",
  });
  assert.equal(normalizeWindow({ day: 7, start: "09:00", end: "12:00" }), null);
  assert.equal(normalizeWindow({ day: "x", start: "09:00", end: "12:00" }), null);
  assert.equal(normalizeWindow({ day: 1, start: "12:00", end: "09:00" }), null);
  assert.equal(normalizeWindow({ day: 1, start: "09:00", end: "09:00" }), null);
  assert.equal(normalizeWindow(null), null);
});

test("normalizeAvailability falls back for junk but honours an empty week", () => {
  assert.deepEqual(normalizeAvailability(null), defaultAvailability());
  assert.deepEqual(normalizeAvailability("nope"), defaultAvailability());

  const empty = normalizeAvailability({ weekly: [] });
  assert.deepEqual(empty.weekly, []);
  assert.equal(empty.slotMinutes, 30);
  assert.deepEqual(empty.timeOff, []);

  const fromGarbage = normalizeAvailability({ weekly: [{ day: 1, start: "x", end: "y" }] });
  assert.deepEqual(fromGarbage.weekly, []);
});

test("normalizeAvailability clamps slot length, sorts windows and caps sizes", () => {
  const tooSmall = normalizeAvailability({ slotMinutes: 5, weekly: [{ day: 3, start: "09:00", end: "10:00" }] });
  assert.equal(tooSmall.slotMinutes, 30);

  const sorted = normalizeAvailability({
    slotMinutes: 20,
    weekly: [
      { day: 5, start: "14:00", end: "17:00" },
      { day: 1, start: "14:00", end: "17:00" },
      { day: 1, start: "09:00", end: "12:00" },
    ],
  });
  assert.deepEqual(
    sorted.weekly.map((item) => `${item.day} ${item.start}`),
    ["1 09:00", "1 14:00", "5 14:00"],
  );

  const many = normalizeAvailability({
    weekly: Array.from({ length: MAX_WEEKLY_WINDOWS + 10 }, () => ({ day: 1, start: "09:00", end: "10:00" })),
  });
  assert.equal(many.weekly.length, MAX_WEEKLY_WINDOWS);
});

test("normalizeTimeOff validates ranges, trims reasons and caps count", () => {
  assert.deepEqual(normalizeTimeOff({ from: "2026-10-07T08:00:00Z", to: "2026-10-07T10:00:00Z", reason: "  theatre  " }), {
    from: "2026-10-07T08:00:00.000Z",
    to: "2026-10-07T10:00:00.000Z",
    reason: "theatre",
  });
  assert.equal(normalizeTimeOff({ from: "2026-10-07T10:00:00Z", to: "2026-10-07T08:00:00Z" }), null);
  assert.equal(normalizeTimeOff({ from: "nope", to: "2026-10-07T08:00:00Z" }), null);

  const capped = normalizeAvailability({
    timeOff: Array.from({ length: MAX_TIME_OFF_BLOCKS + 5 }, (_, i) => ({
      from: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T08:00:00Z`,
      to: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T10:00:00Z`,
    })),
  });
  assert.equal(capped.timeOff.length, MAX_TIME_OFF_BLOCKS);
});

test("weekdayFromYmd and clinicDayKey agree with the calendar", () => {
  assert.equal(weekdayFromYmd(DAY), DAY_DOW);
  assert.equal(weekdayFromYmd("bad"), -1);
  assert.equal(clinicDayKey("2026-10-07T08:00:00.000Z"), DAY);
  assert.equal(clinicDayKey("2026-10-07T23:30:00.000Z"), "2026-10-08");
  assert.equal(CLINIC_TZ, "Africa/Douala");
});

test("confirmedVisitsOnDay keeps only approved visits from that clinic day", () => {
  const visits = confirmedVisitsOnDay(
    [
      { id: "a", status: "approved", when: "2026-10-07T08:00:00.000Z" },
      { id: "b", status: "negotiating", when: "2026-10-07T09:00:00.000Z" },
      { id: "c", status: "declined", when: "2026-10-07T10:00:00.000Z" },
      { id: "d", status: "approved", when: "2026-10-08T08:00:00.000Z" },
    ],
    DAY,
  );
  assert.deepEqual(visits.map((item) => item.id), ["a"]);
});

test("isWithinAvailability respects windows, gaps and time-off", () => {
  const availability = normalizeAvailability({
    weekly: [{ day: DAY_DOW, start: "09:00", end: "12:00" }],
  });

  // 10:00 clinic time (09:00Z).
  assert.equal(isWithinAvailability(availability, "2026-10-07T09:00:00.000Z"), true);
  // 08:00 clinic time — before the window.
  assert.equal(isWithinAvailability(availability, "2026-10-07T07:00:00.000Z"), false);
  // 12:00 clinic time — the end is exclusive.
  assert.equal(isWithinAvailability(availability, "2026-10-07T11:00:00.000Z"), false);

  const withTimeOff = normalizeAvailability({
    weekly: [{ day: DAY_DOW, start: "09:00", end: "12:00" }],
    timeOff: [{ from: "2026-10-07T09:30:00.000Z", to: "2026-10-07T10:30:00.000Z", reason: "theatre" }],
  });
  assert.equal(isWithinTimeOff(withTimeOff, "2026-10-07T09:45:00.000Z"), true);
  assert.equal(isWithinAvailability(withTimeOff, "2026-10-07T09:45:00.000Z"), false);
  // 09:00 clinic time is still inside both the window and before the block.
  assert.equal(isWithinAvailability(withTimeOff, "2026-10-07T08:15:00.000Z"), true);
});

test("listOpenSlots walks the window, skips taken/blocked/past slots", () => {
  const availability = normalizeAvailability({
    slotMinutes: 30,
    weekly: [{ day: DAY_DOW, start: "09:00", end: "10:00" }],
  });

  const all = listOpenSlots({ availability, dayYmd: DAY, nowMs: 0 });
  assert.deepEqual(
    all.map((slot) => slot.label),
    ["09:00", "09:30"],
  );

  const taken = listOpenSlots({
    availability,
    dayYmd: DAY,
    takenWhens: ["2026-10-07T08:00:00.000Z"],
    nowMs: 0,
  });
  assert.deepEqual(
    taken.map((slot) => slot.label),
    ["09:30"],
  );

  const blocked = openSlotsWithTimeOff(availability, {
    from: "2026-10-07T08:30:00.000Z",
    to: "2026-10-07T09:30:00.000Z",
  });
  assert.deepEqual(
    blocked.map((slot) => slot.label),
    ["09:00"],
  );

  // 09:00 clinic time == 08:00Z; "now" at 08:15Z removes the first slot only.
  const later = listOpenSlots({ availability, dayYmd: DAY, nowMs: Date.parse("2026-10-07T08:15:00.000Z") });
  assert.deepEqual(
    later.map((slot) => slot.label),
    ["09:30"],
  );
});

test("listOpenSlots returns nothing for a closed day or a bad date", () => {
  const availability = normalizeAvailability({
    weekly: [{ day: (DAY_DOW + 1) % 7, start: "09:00", end: "10:00" }],
  });
  assert.deepEqual(listOpenSlots({ availability, dayYmd: DAY, nowMs: 0 }), []);
  assert.deepEqual(listOpenSlots({ availability, dayYmd: "", nowMs: 0 }), []);
  assert.deepEqual(listOpenSlots({ availability, dayYmd: "nope", nowMs: 0 }), []);
});

function openSlotsWithTimeOff(base, block) {
  const availability = normalizeAvailability({ ...base, timeOff: [block] });
  return listOpenSlots({ availability, dayYmd: DAY, nowMs: 0 });
}
