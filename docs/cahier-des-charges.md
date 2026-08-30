# Cahier des charges

**Samba Health MVP**  
Ref. SH-RFP-001/2026  
Client: Dr Benjamin Vabi  
Scope: Cameroon / low-connectivity African care settings  
Product language: English  
Version: 0.1 (prototype)

## 1. Object

Replace the paper medical booklet with a patient-owned digital health wallet. The patient keeps the record, grants time-limited access to clinicians, pharmacists and laboratories, and can have medical language explained in plain words. Clinical data stays off-chain. Only integrity hashes are recorded for trust.

Guiding idea: *I am because we are.*

## 2. Problem

Paper booklets are lost, illegible, and closed to the patient. Clinic, pharmacy and lab systems do not share a trusted record. Existing eHealth tools are rarely offline-ready and rarely patient-centred.

## 3. Objectives (Phase 1)

1. Give the patient a longitudinal wallet (visits, prescriptions, labs, vaccines) that still reads without network.
2. Let the patient grant, renew and revoke access, with a share code or QR at the counter.
3. Let authorised providers write a visit note, dispense a medicine, or post a lab result, each with an integrity hash and an audit log.
4. Explain (not diagnose) via an AI companion bound to the patient’s own record.
5. Expose a FHIR-lite gateway so other systems can read Patient, Encounter, MedicationRequest and Observation.

## 4. Users

- **Patient** (demo: Amina Fouda, Douala, SH-CM-2026-004821): own the record, consent, understand, show a code at the counter.
- **Doctor:** open an authorised summary, add a hashed visit note.
- **Pharmacist:** open a prescription only with an active pharmacy consent, log dispensing.
- **Laboratory:** post a result only with an active lab consent.
- **Operator:** see consents, access log, and the hash ledger.

## 5. In scope

**Patient wallet (Flutter, Android first, web for demo)**  
Onboarding, PIN or demo sign-in, health summary, appointment, longitudinal record, consent (grant / renew / revoke), QR present-at-counter, AI companion, offline banner and queued actions, pull-to-refresh when online.

**Provider portal (web)**  
Role-based home for doctor, pharmacy, lab, admin. Mobile-usable. Consent-gated reads and writes.

**API**  
Wallet, provider auth, consents, visits, pharmacy, lab, companion, ops/ledger, FHIR-lite. Hashes via SHA-256. Data off-chain.

**Demo journey**  
Clinic note → patient wallet refresh → pharmacy with `SH-GRANT-DEID` → lab blocked on expired `SH-GRANT-BONA` until the patient renews → result appears in the wallet → companion explains.

## 6. Out of scope (later phases)

National identity integration, production Hyperledger Fabric network, full HL7 FHIR server, production LLM/RAG, billing, teleconsultation, multi-country rollout, real Android Play Store release.

Phase 1 may simulate the permissioned ledger (hash register + audit log) rather than a live Fabric cluster.

## 7. Rules that do not move

- The AI explains. It does not diagnose, change treatment, or replace a clinician.
- No access without active, scoped, time-limited consent.
- Clinical payloads are not stored on-chain.
- Every written event carries a visible integrity hash.
- The wallet remains readable offline.
- UI copy is English. No double-dash in product text.

## 8. Non-functional

- Offline-first on the patient device; sync when the network returns.
- Usable on a phone in a clinic or pharmacy (large tap targets, no zoom on fields).
- Lightweight training for providers.
- Privacy-minded: least data at the counter (prescription only for pharmacy, result upload only for lab).

## 9. Acceptance (demo)

1. Amina opens her wallet and sees visits, medicines, labs, and the next appointment.
2. Dr Nkomo saves a note; the hash shows; Amina sees it after refresh.
3. Deido Pharmacy cannot open the record without `SH-GRANT-DEID`; with it, dispensing is logged.
4. Bonanjo Laboratory is refused on an expired code; after renew, a result is posted and appears in the wallet.
5. The companion answers in plain language and states it is not a clinician.
6. Admin sees consents, the audit log, and the hash ledger.
7. `GET /fhir/Patient` and related FHIR-lite routes return the demo patient.

## 10. Stack (prototype)

Patient: Flutter. Providers: React. API: Node (MVP). Later target if required by the tender: FastAPI, PostgreSQL, SQLite on device, Hyperledger Fabric.

## 11. Demo accounts

Providers: `nkomo`, `deido`, `bonanjo`, `admin`. PIN `123456`.  
Patient demo PIN `123456`, or Continue in demo mode.
