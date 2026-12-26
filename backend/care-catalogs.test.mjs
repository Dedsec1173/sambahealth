// Pure checks for the care-network building blocks: geography, the lab exam
// catalog and slots, the medicine reference and interactions, personal
// reminder times and the appointment reminder stages.
import test from "node:test";
import assert from "node:assert/strict";

import { haversineKm, parseCoordinates, resolveOrigin, sortByDistance } from "./geo.mjs";
import {
  decodeLabReport,
  hoursLabel,
  isLabSlot,
  labSlotsFor,
  labTransition,
  matchExams,
  normalizeLabProfile,
  normalizeLabResult,
  repairLabResultSummaries,
  localizeHoursText,
  parseFacilityHours,
  referenceLabProfile,
  resolveExamCodes,
} from "./lab-catalog.mjs";
import {
  checkInteractions,
  findMedication,
  lookupMedication,
  normalizePharmacyProfile,
  stockFor,
} from "./formulary.mjs";
import { nextReminderAt, normalizeReminderInput, parseLocalWhen } from "./care-network.mjs";
import {
  appointmentReminderMarker,
  dueReminderStage,
  normalizeReminderLeads,
} from "./appointment-reminders.mjs";

const HOUR = 3600000;
const DAY = 24 * HOUR;

test("coordinates: GPS wins, the city centre is the fallback, 0,0 is rejected", () => {
  assert.equal(parseCoordinates(0, 0), null);
  assert.equal(parseCoordinates(91, 10), null);
  assert.deepEqual(parseCoordinates("4.05", "9.7"), { lat: 4.05, lng: 9.7 });
  assert.equal(resolveOrigin({ lat: 4.05, lng: 9.7, city: "Yaoundé" }).source, "gps");
  assert.equal(resolveOrigin({ city: "yaounde" }).source, "city");
  assert.equal(resolveOrigin({ city: "Atlantis" }), null);
});

test("distance sorting puts places without a position last", () => {
  const douala = { lat: 4.0511, lng: 9.7043 };
  const yaounde = { lat: 3.8667, lng: 11.5167 };
  const km = haversineKm(douala, yaounde);
  assert.ok(km > 190 && km < 215, `Douala–Yaoundé is ~200 km, got ${km}`);
  const sorted = sortByDistance(
    [
      { name: "far", lat: yaounde.lat, lng: yaounde.lng },
      { name: "unknown", lat: null, lng: null },
      { name: "near", lat: 4.06, lng: 9.71 },
    ],
    douala,
  );
  assert.deepEqual(sorted.map((item) => item.name), ["near", "far", "unknown"]);
  assert.equal(sorted[2].distanceKm, null);
});

test("doctor's wording maps to catalog exams in French and English", () => {
  assert.deepEqual(matchExams("NFS, glycémie"), ["nfs", "glycemie"]);
  assert.deepEqual(matchExams("Full blood count and HbA1c"), ["nfs", "hba1c"]);
  assert.ok(matchExams("goutte épaisse").includes("malaria"));
  assert.deepEqual(matchExams("follow-up visit"), []);
  assert.deepEqual(resolveExamCodes(["NFS", "bogus", "glycemie"]), ["nfs", "glycemie"]);
});

test("a lab profile publishes only with a position and at least one exam", () => {
  assert.equal(normalizeLabProfile({ published: true, exams: [{ code: "nfs", price: 5000 }] }).ok, false);
  assert.equal(normalizeLabProfile({ lat: 4.05, lng: 9.7, published: true, exams: [] }).ok, false);
  assert.equal(normalizeLabProfile({ exams: [{ code: "made-up" }] }).ok, false);
  const ok = normalizeLabProfile({
    lat: 4.05,
    lng: 9.7,
    published: true,
    hours: { open: "07:30", close: "16:30", days: [1, 2, 3, 4, 5, 6] },
    exams: [{ code: "nfs", price: 5000 }],
  });
  assert.equal(ok.ok, true);
  assert.equal(hoursLabel(ok.profile.hours, "fr"), "Lun–Sam 07:30–16:30");
});

test("lab slots follow opening hours, capacity and Douala time", () => {
  const profile = normalizeLabProfile({
    lat: 4.05,
    lng: 9.7,
    hours: { open: "08:00", close: "10:00", days: [1, 2, 3, 4, 5] },
    slotCapacity: 1,
    exams: [{ code: "nfs", price: 5000 }],
  }).profile;
  // 2030-01-07 is a Monday; a Sunday gets no slots.
  const past = Date.parse("2030-01-01T00:00:00Z");
  const monday = labSlotsFor(profile, "2030-01-07", [], past);
  assert.deepEqual(monday, [
    "2030-01-07T07:00:00.000Z",
    "2030-01-07T07:30:00.000Z",
    "2030-01-07T08:00:00.000Z",
    "2030-01-07T08:30:00.000Z",
  ]);
  assert.deepEqual(labSlotsFor(profile, "2030-01-06", [], past), []);
  const full = labSlotsFor(profile, "2030-01-07", ["2030-01-07T07:00:00.000Z"], past);
  assert.equal(full.includes("2030-01-07T07:00:00.000Z"), false, "capacity 1 is taken");
  assert.equal(isLabSlot(profile, new Date("2030-01-07T07:30:00.000Z")), true);
  assert.equal(isLabSlot(profile, new Date("2030-01-07T07:45:00.000Z")), false);
  assert.equal(parseLocalWhen("2030-01-07T08:30").toISOString(), "2030-01-07T07:30:00.000Z");
});

test("lab bookings move forward only", () => {
  assert.equal(labTransition({ status: "requested" }, "confirm").to, "confirmed");
  assert.equal(labTransition({ status: "confirmed" }, "sample").to, "sample_received");
  assert.equal(labTransition({ status: "sample_received" }, "result").to, "completed");
  assert.equal(labTransition({ status: "requested" }, "result").ok, false);
  assert.equal(labTransition({ status: "completed" }, "decline").ok, false);
});

test("results need a summary, values or a real PDF", () => {
  assert.equal(normalizeLabResult({}).ok, false);
  assert.equal(normalizeLabResult({ values: [{ name: "Hb", value: "12" }] }).ok, true);
  const fake = Buffer.from("not a pdf").toString("base64");
  assert.equal(decodeLabReport({ name: "x.pdf", dataUrl: `data:application/pdf;base64,${fake}` }).ok, false);
  const real = Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
  const decoded = decodeLabReport({ name: "x.pdf", dataUrl: `data:application/pdf;base64,${real}` });
  assert.equal(decoded.ok, true);
  assert.equal(decoded.file.mime, "application/pdf");
  assert.equal(decodeLabReport(undefined).ok, true, "the PDF is optional");
});

test("older lab records show the saved value before the lab's note", () => {
  const wallet = {
    records: [
      {
        id: "note-only",
        kind: "lab",
        summary: "QA r6 result",
        values: [{ name: "Malaria RDT", value: "Negative" }],
      },
      {
        id: "value-only",
        kind: "lab",
        summary: "Negative",
        values: [{ name: "Malaria RDT", value: "Negative" }],
      },
      {
        id: "already-fixed",
        kind: "lab",
        summary: "Haemoglobin 10.9 g/dL — Mild anaemia",
        values: [{ name: "Haemoglobin", value: "10.9", unit: "g/dL" }],
      },
      {
        id: "details-only",
        kind: "lab",
        summary: "QA r2 result",
        details: {
          "Malaria RDT": "Negative (ref Negative) [Normal]",
          Report: "PDF attached (result.pdf)",
        },
      },
      {
        id: "short-value",
        kind: "lab",
        summary: "QA r7 result",
        values: [{ name: "Glycémie", value: "7", unit: "mmol/L" }],
      },
      { id: "visit", kind: "visit", summary: "Follow-up" },
    ],
  };
  assert.equal(repairLabResultSummaries(wallet), true);
  const byId = Object.fromEntries(wallet.records.map((item) => [item.id, item]));
  assert.equal(byId["note-only"].summary, "Malaria RDT Negative — QA r6 result");
  assert.equal(byId["value-only"].summary, "Negative", "a value already shown is not repeated");
  assert.equal(
    byId["already-fixed"].summary,
    "Haemoglobin 10.9 g/dL — Mild anaemia",
    "a repaired subtitle stays unchanged",
  );
  assert.equal(byId["details-only"].summary, "Malaria RDT Negative — QA r2 result");
  assert.equal(
    byId["short-value"].summary,
    "Glycémie 7 mmol/L — QA r7 result",
    "a digit inside a code is not the result value",
  );
  assert.equal(byId.visit.summary, "Follow-up", "other record kinds are untouched");
  assert.equal(repairLabResultSummaries(wallet), false, "a second pass changes nothing");
});

test("medicines are found by brand, generic or a typo; others get guidance", () => {
  assert.equal(findMedication("Amlor 5mg")?.id, "amlodipine");
  assert.equal(findMedication("amlodipin")?.id, "amlodipine");
  assert.equal(findMedication("Ventoline")?.id, "salbutamol");
  const unknown = lookupMedication("Zestoretic 20/12.5");
  assert.equal(unknown.inCatalog, false);
  assert.ok(unknown.guidance.length > 20);
  const sitagliptine = lookupMedication("Sitagliptine 100 mg");
  assert.equal(sitagliptine.inCatalog, false);
  assert.ok(
    sitagliptine.closestCatalogMatches.some((item) => item.id === "metformin"),
    "an out-of-catalog gliptin offers diabetes medicines from the catalog",
  );
});

test("interaction checks flag the dangerous pairs", () => {
  const result = checkInteractions(["Ibuprofen", "Warfarin", "Paracetamol"]);
  assert.ok(result.interactions.some((item) => item.severity === "major"));
  assert.ok(result.disclaimer);
  const unknown = checkInteractions(["Zestoretic", "Paracetamol"]);
  assert.deepEqual(unknown.unrecognised, ["Zestoretic"]);
});

test("pharmacy stock matches brand and generic names", () => {
  const parsed = normalizePharmacyProfile({
    lat: 4.06,
    lng: 9.71,
    published: true,
    stock: [
      { name: "Amlodipine 5 mg", status: "in_stock", price: 1500 },
      { name: "Augmentin 1 g", status: "out" },
    ],
  });
  assert.equal(parsed.ok, true);
  assert.equal(stockFor(parsed.profile, "Amlor").status, "in_stock");
  assert.equal(stockFor(parsed.profile, "amoxicilline acide clavulanique").status, "out");
  assert.equal(stockFor(parsed.profile, "Insulin").status, "unknown");
  assert.equal(normalizePharmacyProfile({ stock: [{ name: "Quinine", status: "maybe" }] }).ok, false);
  // Reference pharmacies store stock names only (no catalog id yet).
  const reference = { stock: [{ name: "Amlodipine 5 mg", status: "in_stock", price: 1200 }] };
  assert.equal(stockFor(reference, "Amlor").status, "in_stock");
  assert.equal(stockFor(reference, "Amlor").price, 1200);
});

test("personal reminders compute the next Douala time", () => {
  const now = Date.parse("2030-01-07T09:00:00.000Z"); // 10:00 in Douala
  assert.equal(nextReminderAt({ time: "08:00", repeat: "daily" }, now), "2030-01-08T07:00:00.000Z");
  assert.equal(nextReminderAt({ time: "20:00", repeat: "daily" }, now), "2030-01-07T19:00:00.000Z");
  assert.equal(nextReminderAt({ time: "08:00", repeat: "once", date: "2030-01-06" }, now), null);
  assert.equal(normalizeReminderInput({ text: "Pills", time: "8h" }).ok, false);
  assert.equal(normalizeReminderInput({ text: "Pills", time: "08:00" }).ok, true);
});

test("appointment reminders: 14 days, 7 days, the day before and 2 hours before", () => {
  const now = Date.parse("2030-01-01T08:00:00.000Z");
  const at = (ms) => ({ id: "a1", status: "approved", when: new Date(now + ms).toISOString() });
  assert.equal(dueReminderStage(at(20 * DAY), now), null, "too far out");
  assert.equal(dueReminderStage(at(13 * DAY), now), "14d");
  assert.equal(dueReminderStage(at(6 * DAY), now), "7d");
  assert.equal(dueReminderStage(at(20 * HOUR), now), "1d");
  assert.equal(dueReminderStage(at(90 * 60000), now), "2h");
  assert.equal(dueReminderStage({ ...at(20 * HOUR), status: "negotiating" }, now), null);
  assert.equal(dueReminderStage(at(6 * DAY), now, ["1d"]), null, "switched-off stages never fire");

  const visit = at(20 * HOUR);
  visit.remindersSent = [appointmentReminderMarker(visit, dueReminderStage(visit, now))];
  assert.equal(dueReminderStage(visit, now), null, "a stage is sent once");
  assert.equal(dueReminderStage(visit, now + 19 * HOUR), "2h", "the next stage still fires");
  const moved = { ...visit, when: new Date(now + 22 * HOUR).toISOString() };
  assert.equal(dueReminderStage(moved, now), "1d", "a moved visit is announced again");

  assert.deepEqual(normalizeReminderLeads(["2h", "1d", "bogus"]), ["1d", "2h"]);
  assert.equal(normalizeReminderLeads("1d"), null);
});

test("lab prices reject blank, zero, negative and non-numeric values", () => {
  for (const bad of ["abc", "", " -100", -100, 0, null, undefined]) {
    const res = normalizeLabProfile({
      lat: 4.05,
      lng: 9.7,
      exams: [{ code: "nfs", price: bad }],
    });
    assert.equal(res.ok, false, `price ${JSON.stringify(bad)} must be rejected`);
  }
  const good = normalizeLabProfile({
    lat: 4.05,
    lng: 9.7,
    exams: [{ code: "nfs", price: 5000 }],
  });
  assert.equal(good.ok, true);
  assert.equal(good.profile.exams[0].price, 5000);
});

test("a laboratory open all seven days gets Sunday slots and a daily label", () => {
  const profile = normalizeLabProfile({
    lat: 4.05,
    lng: 9.7,
    hours: { open: "08:00", close: "10:00", days: [0, 1, 2, 3, 4, 5, 6] },
    exams: [{ code: "nfs", price: 5000 }],
  }).profile;
  assert.match(hoursLabel(profile.hours, "en"), /Daily/);
  assert.match(hoursLabel(profile.hours, "fr"), /Tous les jours/);
  // 2030-01-06 is a Sunday.
  const sunday = labSlotsFor(profile, "2030-01-06", [], Date.parse("2030-01-01T00:00:00Z"));
  assert.ok(sunday.length > 0, "Sunday slots exist");
});

test("reference lab opening days follow the facility's own hours line", () => {
  const weekdays = parseFacilityHours("Mon-Sat 07:00-18:00");
  assert.deepEqual(weekdays.days, [1, 2, 3, 4, 5, 6]);
  assert.equal(weekdays.open, "07:00");
  assert.equal(weekdays.close, "18:00");
  assert.equal(hoursLabel(weekdays, "en"), "Mon–Sat 07:00–18:00");

  const weekdaysOnly = parseFacilityHours("Mon-Fri 08:00-17:00");
  assert.deepEqual(weekdaysOnly.days, [1, 2, 3, 4, 5]);
  assert.equal(hoursLabel(weekdaysOnly, "en"), "Mon–Fri 08:00–17:00");

  const daily = parseFacilityHours("Daily 08:00-21:00");
  assert.deepEqual(daily.days, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(hoursLabel(daily, "en"), "Daily 08:00–21:00");

  const open24 = parseFacilityHours("Open 24 hours");
  assert.deepEqual(open24.days, [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(open24.close > open24.open);
  assert.deepEqual(parseFacilityHours("").days, [0, 1, 2, 3, 4, 5, 6]);

  assert.equal(localizeHoursText("Daily 08:00-20:00", "fr"), "Tous les jours 08:00–20:00");
  assert.equal(localizeHoursText("Mon-Sat 07:00-18:00", "fr"), "Lun–Sam 07:00–18:00");
  assert.equal(localizeHoursText("Open 24 hours", "fr"), "Ouvert 24 h sur 24");
  assert.equal(localizeHoursText("Daily 08:00-20:00", "en"), "Daily 08:00-20:00");

  const profile = referenceLabProfile({
    lat: 4.0521,
    lng: 9.6978,
    hours: "Mon-Fri 08:00-17:00",
    exams: ["nfs"],
  });
  assert.deepEqual(profile.hours.days, [1, 2, 3, 4, 5], "Sunday is not offered when the lab is closed");
  assert.equal(profile.exams[0].price, 5000);
});

test("a new lab profile is open all seven days unless the owner changes the days", () => {
  const profile = normalizeLabProfile({
    lat: 4.05,
    lng: 9.7,
    published: true,
    exams: [{ code: "nfs", price: 5000 }],
  }).profile;
  assert.deepEqual(profile.hours.days, [0, 1, 2, 3, 4, 5, 6]);
  assert.match(hoursLabel(profile.hours, "en"), /^Daily /);
  // 2030-01-06 is a Sunday: the default profile still offers slots that day.
  const sunday = labSlotsFor(profile, "2030-01-06", [], Date.parse("2030-01-01T00:00:00Z"));
  assert.ok(sunday.length > 0, "Sunday slots exist by default");
});

test("reminder wording is based on the real time left, not the stage name", async () => {
  const { appointmentReminderTemplate } = await import("./appointment-reminders.mjs");
  const now = Date.parse("2026-12-23T10:00:00Z");
  const tomorrow = new Date(now + 25 * HOUR).toISOString();
  const en = appointmentReminderTemplate({
    language: "en",
    patientName: "Amina Fouda",
    clinicianName: "Dr Nkomo",
    facility: "Bonanjo Clinic",
    when: tomorrow,
    stage: "7d",
    now,
  });
  assert.match(en.message, /tomorrow/);
  assert.doesNotMatch(en.message, /in one week/);
  const fr = appointmentReminderTemplate({
    language: "fr",
    patientName: "Amina Fouda",
    clinicianName: "Dr Nkomo",
    facility: "Bonanjo Clinic",
    when: tomorrow,
    stage: "7d",
    now,
  });
  assert.match(fr.message, /demain/);
  assert.doesNotMatch(fr.message, /dans une semaine/);
});
