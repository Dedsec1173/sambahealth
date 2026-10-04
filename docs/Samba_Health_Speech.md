# Samba Health — speaker notes

Total length: about 6 to 8 minutes. Speak slowly. Pause on each screenshot.

---

## Slide 1 — Title

Good morning. My name is [your name], and this is Samba Health.

Samba Health is a digital health wallet built for patients in Cameroon and other places where paper records and weak internet still shape daily care.

The idea is simple: your health record stays in your hands. You decide who can open it. Doctors, pharmacies and labs work from the same trusted story.

Today I will show you the problem we solve, how the product works, and the live demo we already have running.

---

## Slide 2 — The problem

In many clinics, the patient story still lives in a paper booklet.

That booklet gets lost. It becomes hard to read. And when you move from the clinic to the pharmacy or the laboratory, nobody shares one trusted record.

Patients almost never control who can see their data. And many digital tools stop working the moment the network drops, which is exactly when people still need care.

That is the gap Samba Health is built for.

---

## Slide 3 — The idea

Samba Health is a patient-owned digital health wallet.

The patient keeps visits, medicines and lab results in one place.
They grant short access with a share code or a QR code.
Doctors, pharmacies and labs can write into the record only with that consent.
And an AI companion can explain the record in plain words.

Guiding line for us: I am because we are. Care is shared, but control stays with the patient.

---

## Slide 4 — Patient wallet

This is the patient wallet.

On the home screen you see a health summary, today’s date or the next visit, the latest clinician note, and quick actions.

It works on the phone, including when the network is weak or offline.
The same wallet is also available on the web.
The account is protected by a six-digit PIN.

So whether you are at home or at the counter, you open the same record.

---

## Slide 5 — Consent

Consent is the heart of the product.

The patient chooses who can read the record, for what purpose, and until when.
That can be a doctor, a pharmacist, or a laboratory.

At the counter, the patient shows a share code or a QR code.
If they change their mind, they can revoke access or renew it later.

No active consent means no access. That rule does not move.

---

## Slide 6 — Records

Here is the longitudinal record: visits, prescriptions and labs in one timeline.

Every time a clinician writes a note, dispenses a medicine, or posts a result, the event carries an integrity hash.
That hash helps prove the entry was not quietly altered.

Important: clinical data stays off the blockchain. Only the trust mark is recorded. The sensitive story stays in the wallet.

---

## Slide 7 — AI companion

This is the companion.

It reads the patient’s own record and explains it in simple language.
It can help someone understand a prescription or a lab result.

But it has a hard limit: it explains. It does not diagnose. It does not change treatment. It never replaces a clinician.

In an emergency, the message is always the same: see a qualified health professional.

---

## Slide 8 — Who uses it

Three roles, one system.

The patient owns the wallet, grants and revokes access, and shows a code at the counter.

The doctor opens a consented summary, adds a visit note, and links care with the share code.

The pharmacy or laboratory can read only with consent, dispense or post results, and every action is logged.

So the clinic, the counter and the lab finally share one patient-controlled story.

---

## Slide 9 — Live today

This is not only a slide deck. The product is live.

Patient web: ehealth-production-4d58.up.railway.app
Doctors portal: the same address, then /provider

One Railway service runs the patient web, the clinician portal and the shared API.
Registration is real. Sign-in uses a PIN. Patient and doctor stay in sync through the same backend.

The stack is Flutter for the patient app, React for the provider portal, and Node for the API.

---

## Slide 10 — Close

Samba Health.

I am because we are.

A patient-owned wallet for visits, consent and clear explanations, built for low-connectivity care settings.

Thank you. I am happy to take questions, or to walk you through the live patient wallet and the doctors portal.

---

## Optional demo lines if you open the live app

1. Register or sign in as a patient.
2. Open Consent, grant access, and show the share code.
3. Open the doctors portal, sign in as a clinician, and link the patient with that code.
4. Return to the wallet and show the record update.
5. Ask the companion to explain one entry in plain words.
