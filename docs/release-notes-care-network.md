# Samba Health: care network and AI agent release notes

18 December 2026

## Summary

Six features are now on `main` in NkwesiDitrich/e-health (merged on 18 December 2026, head commit `e724113`): patients can find and book laboratories, laboratories have their own workspace, refills go to a pharmacy the patient picks by distance, the AI companion acts as an agent, appointments get automatic reminders, and the companion copes with medicines outside the catalogue.

The work touches all three apps: the Node backend, the Flutter patient app and the React provider portal. Everything was tested before the merge, and no existing tests broke.

| Feature | Who uses it | Where |
| --- | --- | --- |
| Laboratories: find, compare, book a sample slot | Patients | Patient app |
| Laboratory workspace: queue, results, profile | Laboratories (new account type) | Provider portal |
| Pharmacy finder for refills | Patients, pharmacists | Patient app, provider portal |
| AI companion as an agent | Patients | Patient app, backend |
| Medicines outside the catalogue | Patients | AI companion, backend |
| Automatic appointment reminders | Patients | Push, Messages, backend |

## Patient app (Flutter)

The Care menu has two new entries, Laboratoires and Rappels, and the refill flow now starts with a pharmacy choice.

**Laboratories** (`/labs`, `/labs/lab/:labId`)

- Lists the lab exams the doctor ordered (for example NFS, glycémie) and the labs that offer them, sorted by GPS distance from the patient.
- Each lab card shows distance, how many of the ordered exams it covers, and the total price in FCFA.
- The lab page shows address, opening hours, the exam list with prices, and slots for the next 7 days in Douala time. The patient ticks exams, picks a slot and books.
- Booking status (requested, confirmed, sample received, results ready) appears on the order card. Results land in the patient's wallet.

**Pharmacy finder for refills**

- "Request a refill" now opens "Pharmacies près de vous": nearby pharmacies sorted by distance, with stock status for the medicine (in stock, low, out of stock).
- The chosen pharmacy and an optional delivery request are attached to the refill. Refill rows show the pharmacy name and a readable status.

**Reminders** (`/reminders`)

- Patients create and delete personal reminders (medicine times, for example). Each medicine has an alarm button that opens this screen pre-filled.

**Messages and companion**

- Appointment reminders appear in Messages with Confirm and "Proposer un autre horaire" buttons.
- The companion screen shows suggestion cards (nudges), bilingual starter prompts, and action buttons under replies that open the right screen.

**Location**

- Uses the `geolocator` package (^14.0.0). Location permission strings were added for Android and iOS (EN/FR). If the patient refuses, the app falls back to their city centre.

## Provider portal (React)

Laboratories are now a third type of provider account, next to doctors and pharmacists.

**Laboratory workspace** (`features/lab/LabHome.tsx`), three tabs:

- **Queue**: incoming bookings with patient, exams, slot and status. The lab confirms, declines, marks "sample received" and enters results: a values table (each value flagged low, high, normal or abnormal against its reference range) and an optional PDF report, up to 3 MB. Results go to the patient's wallet and to the prescribing doctor.
- **Profile**: map pin with "use my location", address, opening hours and days, daily capacity, and the exam catalogue with prices. The lab appears to patients only once published.
- **Share code**: the existing upload of results for a patient who shares a code.

Booking statuses move in this order; a lab can decline from either of the first two:

1. `requested` (patient booked)
2. `confirmed` (lab accepted)
3. `sample_received`
4. `completed` (results uploaded)

**Pharmacy desk** (`features/pharmacy/PharmacyHome.tsx`)

- A new Profile tab (`PharmacyProfileEditor.tsx`): location, hours, and a stock list with in stock / low / out of stock per medicine. Patients see this stock in the pharmacy finder.
- Refill rows say whether the patient chose this pharmacy, and whether delivery was requested.

**Doctor view** (`features/doctor/LabsTab.tsx`)

- Each lab order shows the booking's progress, which lab produced the result, and an "Open PDF report" button.

All new text is translated in `en.json` and `fr.json` (sections `labWs.*` and `pharmacyDesk.*`).

## AI companion as an agent

The companion can now take actions for the patient, in French or English, instead of only answering questions. It still works with any OpenAI-compatible provider (`AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`), and runs at most `AI_MAX_STEPS` tool calls per message (default 6, capped at 8).

**Tools the model can call**

| Kind | Tools |
| --- | --- |
| Read the patient's context | `get_my_record`, `get_my_medications`, `get_my_labs`, `get_my_lab_orders`, `get_my_visits`, `get_next_appointment`, `get_my_reminders` |
| Search | `search_labs`, `get_lab_slots`, `search_pharmacies`, `find_doctors`, `get_doctor_slots` |
| Medicines | `lookup_medication`, `check_interactions` |
| Act | `book_lab_visit`, `book_doctor_visit`, `set_reminder`, `request_refill`, `message_my_doctor` |

Every action tool returns a button (label and app route) that appears under the reply, so the patient can open what was just booked or created. Actions are saved with the conversation thread.

**Medicines outside the catalogue**

The formulary (`formulary.mjs`) holds about 41 common medicines. When the patient names one that is not in it, the companion never stops at "I don't know". It explains the medicine in general terms, checks interactions with the patient's current list, proposes the closest catalogue equivalent, and offers a pharmacy search, a refill request or a message to the doctor.

**Proactive suggestions**

`GET /v1/companion/nudges` returns short suggestions from the patient's data, for example an ordered lab exam not yet booked, an upcoming appointment, new lab results to explain, or a medicine without a reminder (four at most). The app shows them as cards above the chat.

The companion gives information, not diagnoses. Its replies keep the existing disclaimer, now in both languages.

## Appointment reminders

Every confirmed appointment now gets automatic reminders 14 days, 7 days, 1 day and 2 hours before it.

- Each reminder is sent as a push notification and also appears in the patient's Messages with two buttons: **Confirm** and **Propose another time**. The answer goes back to the clinic (`POST /v1/appointments/:id/respond`).
- Patients can switch any of the four reminders off in their notification preferences (`reminderLeads`), or turn appointment reminders off entirely. Quiet hours and time zone (default Douala) are respected.
- The server checks for due reminders every 15 minutes by default (`APPOINTMENT_REMINDER_MINUTES`; 0 turns the check off). Admins can trigger a check by hand with `POST /v1/admin/appointment-reminders/sweep`.
- Each sent reminder is recorded on the appointment (`remindersSent`), so a restart does not send it again. Moving the appointment resets them.
- The AI companion also mentions the next appointment in its suggestions and can set personal reminders.

## Backend (Node)

The new logic lives in four new modules, wired into `routes.mjs` and `server.mjs` the same way as the existing `createX(deps)` modules.

| Module | What it does |
| --- | --- |
| `care-network.mjs` | Lab directory and search, slots, bookings, lab actions, PDF reports, pharmacies, refills with a pharmacy, personal reminders, appointment answers, companion nudges and actions |
| `lab-catalog.mjs` | 22 lab exams with French and English aliases (NFS, glycémie, etc.), exam matching, lab profiles and opening hours, slot generation, result flagging, PDF checks |
| `formulary.mjs` | About 41 medicines, medicine lookup with closest matches, interaction checks, pharmacy profiles and stock |
| `geo.mjs` | City centres, coordinate parsing, distance (haversine) and sorting by distance |

**New endpoints**

| Area | Endpoints |
| --- | --- |
| Labs (patient) | `GET /v1/labs/exams`, `GET /v1/labs/directory`, `GET /v1/labs/directory/:id`, `GET /v1/labs/directory/:id/slots`, `GET /v1/patient/lab-orders`, `GET / POST /v1/lab-bookings`, `POST /v1/lab-bookings/:id/cancel`, `GET /v1/lab-reports/:id` |
| Lab workspace | `GET / PUT /v1/lab-workspace/profile`, `GET /v1/lab-workspace/bookings`, `POST /v1/lab-workspace/bookings/:id/{confirm,decline,sample,result}` |
| Pharmacies and medicines | `GET /v1/pharmacies`, `GET /v1/medications/lookup`, `GET / PUT /v1/pharmacist/profile` |
| Reminders | `GET / POST /v1/reminders`, `DELETE /v1/reminders/:id`, `POST /v1/appointments/:id/respond` |
| Companion | `GET /v1/companion/nudges` |

Existing endpoints changed: refill requests accept `pharmacyId` and `delivery`; `GET /v1/provider/lab-orders` now includes each order's lab booking. All endpoints are listed in the OpenAPI document (`openapi.mjs`).

**New stored data**: three new collections, `labBookings`, `labReports` and `patientReminders`, registered in `STORE_COLLECTIONS`, so they work with both the JSON store and MongoDB. Lab and pharmacy profiles are stored on the provider's existing record.

**Privacy**: a PDF report can be downloaded only by the patient, the lab that wrote it and the prescribing doctor. Uploads are checked to really be PDFs (file signature) and limited to 3 MB.

## Setup and demo accounts

Pull `main`, then:

1. **Patient app**: run `flutter pub get` in `apps/patient` (new package: `geolocator`). Location permissions are already declared for Android and iOS.
2. **Backend**: no new required settings. The optional AI settings stay `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` and `AI_MAX_STEPS`. Without `AI_API_KEY` the companion shows "assistant unavailable" (HTTP 503); it has no canned answers. Nudges, labs, pharmacies and reminders work without it.
3. **Reminders**: optional `APPOINTMENT_REMINDER_MINUTES` (default 15).

With `DEMO_CLINICIANS=true`, the backend creates these demo provider accounts, all with PIN `123456`:

| Username | Role | Ready-made data |
| --- | --- | --- |
| `nkomo` | Doctor | Orders lab exams |
| `bonanjo` | Laboratory | Published lab profile with exam prices |
| `deido` | Pharmacist | Published pharmacy with stock |
| `admin` | Admin | Can trigger the reminder check |

A quick end-to-end check: as `nkomo`, order NFS for a patient; in the patient app open Laboratoires and book at Bonanjo; as `bonanjo`, confirm, mark the sample received and upload results; check that the patient and `nkomo` both see them.

## Testing

All checks passed on the merged code before it went to `main`.

| Check | Result |
| --- | --- |
| Backend tests (`node --test --test-concurrency=1` in `backend/`) | 389 tests: 385 pass, 0 fail, 4 skipped (need a live MongoDB) |
| Patient app tests (`flutter test`) | 23 of 23 pass |
| Patient app analysis (`flutter analyze`) | No errors or warnings |
| Provider portal type check (`tsc --noEmit`) | Pass |
| Provider portal build (`vite build`) | Pass |
| Translations | Every new text key exists in both `en.json` and `fr.json` |

New backend test files:

- `care-network-http.test.mjs`: the full lab flow over HTTP, PDF privacy, pharmacies, refills, medicine lookup, reminders, appointment answers and nudges.
- `care-catalogs.test.mjs`: exam matching, formulary, interactions, result flags.
- `ai-agent.test.mjs`: the agent loop and its tools.
- `companion-agent-http.test.mjs`: the real server against a scripted fake AI provider. It books a lab visit and a reminder from "Book my blood test near me", renews a medicine at a nearby pharmacy, and explains a medicine outside the catalogue.

Patient app tests also needed two fixes for Flutter 3.50: a stand-in for secure storage (also fixed separately on `main`) and a helper, `test/test_utils.dart`, that lets late font loads finish before a test ends.

## Known limitations and next steps

The features are tested in code but have not yet been tried on real phones or with a real AI model.

- [ ] **Try it on a phone**: GPS, the location permission prompt and push reminders were not tested on an Android or iOS device.
- [ ] **Try the companion with the real AI provider**: the agent was tested against a scripted fake provider. Check tool use and the quality of French and English answers with the model we deploy.
- [ ] **Medical review of the catalogues**: the 22 lab exams, their aliases and reference ranges, the 41 medicines and the interaction rules should be checked by a clinician before launch.
- [ ] **Widget tests for the new screens**: labs, lab detail, pharmacy picker, reminders and the reminder buttons in Messages are covered by backend tests and the analyzer, not by Flutter widget tests.
- [ ] **Several servers at once**: sent reminders are recorded, but sending from two backend instances at the same moment was not tested.
- [ ] **Agree on one Flutter version**: Flutter 3.50 marks `package:flutter/material.dart` as deprecated (46 notices) and regenerates `app_localizations.dart` differently. The team should pick one version and plan the move to `material_ui`.

Lab bookings show prices but take no payment; payment stays at the lab.
