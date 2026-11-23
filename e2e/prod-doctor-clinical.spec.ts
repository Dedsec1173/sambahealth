import { expect, test, type APIRequestContext } from "@playwright/test";
import { attachProbes, expectCleanPage, installCspCollector } from "./probes";

/**
 * Production doctor-panel CLINICAL writes, through the real forms.
 *
 * The flows spec proves the panel's tabs and its two settings forms; this one
 * proves the clinical loop the way a doctor does it: a linked patient is opened
 * from the roster, a prescription is typed into the prescription form and a note
 * into the visit-note form, both are reloaded to prove they persisted, and the
 * test patient is erased afterwards.
 *
 *   E2E_PROVIDER_USERNAME=… E2E_PROVIDER_PIN=… npx playwright test prod-doctor-clinical
 *
 * The patient is created and removed through the API on purpose: the test is
 * about the panel's write paths, not about onboarding.
 */

const USER = process.env.E2E_PROVIDER_USERNAME ?? "";
const PIN = process.env.E2E_PROVIDER_PIN ?? "";

type Patient = { token: string; phone: string; pin: string; name: string; username: string };

let patient: Patient | null = null;

async function signInProvider(request: APIRequestContext, baseURL: string): Promise<string> {
  const response = await request.post(`${baseURL}/v1/auth/provider`, {
    data: { username: USER, pin: PIN },
  });
  expect(response.ok(), `provider sign-in ${response.status()}`).toBeTruthy();
  const body = await response.json();
  return body.token as string;
}

async function createLinkedPatient(
  request: APIRequestContext,
  baseURL: string,
  providerToken: string,
): Promise<Patient> {
  const suffix = String(Date.now()).slice(-8);
  const created: Patient = {
    token: "",
    phone: `6${suffix}`,
    pin: "135790",
    name: `UI Clinical ${suffix}`,
    username: `uiclin.${suffix}`,
  };

  const registered = await request.post(`${baseURL}/v1/auth/register`, {
    data: {
      fullName: created.name,
      username: created.username,
      phone: created.phone,
      email: `${created.username}@example.com`,
      pin: created.pin,
      city: "Douala",
      birthDate: "1992-02-02",
      bloodType: "A+",
      emergencyContactName: "UI Clinical",
      emergencyContactPhone: "699999160",
    },
  });
  expect(registered.status(), `register ${await registered.text()}`).toBe(201);
  created.token = (await registered.json()).token;

  const consent = await request.post(`${baseURL}/v1/consents`, {
    headers: { Authorization: `Bearer ${created.token}` },
    data: { providerName: "Verify Sync", role: "Doctor", scope: "Record", days: 1 },
  });
  expect(consent.ok(), `consent ${consent.status()}`).toBeTruthy();
  const shareCode = (await consent.json()).shareCode;

  const linked = await request.post(`${baseURL}/v1/care/link`, {
    headers: { Authorization: `Bearer ${providerToken}` },
    data: {
      shareCode,
      patientPhone: created.phone,
      relationship: "attending",
      notes: "UI clinical write test",
    },
  });
  expect(linked.status(), `link ${await linked.text()}`).toBe(201);
  return created;
}

async function openPatient(page: import("@playwright/test").Page, name: string) {
  await page.locator("#doc-tab-patients").click();
  const row = page.locator("button.rosterItem", { hasText: name }).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.click();
  await expect(page.locator("#doc-panel-patients")).toContainText(name, { timeout: 60_000 });
}

test.afterEach(async ({ request, baseURL }) => {
  if (!patient) return;
  const target = patient;
  patient = null;
  await request.delete(`${baseURL}/v1/patient/account`, {
    headers: { Authorization: `Bearer ${target.token}` },
    data: { confirm: "DELETE", pin: target.pin },
  });
});

test.describe("doctor panel clinical writes", () => {
  test("a prescription and a visit note typed into the panel persist", async ({ page, request, baseURL }) => {
    test.skip(!USER || !PIN, "set E2E_PROVIDER_USERNAME and E2E_PROVIDER_PIN");

    const probes = attachProbes(page);
    await installCspCollector(page);
    const serverErrors: string[] = [];
    page.on("response", (response) => {
      if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });

    const providerToken = await signInProvider(request, baseURL!);
    patient = await createLinkedPatient(request, baseURL!, providerToken);
    const marker = `ui-check-${String(Date.now()).slice(-6)}`;

    // --- sign in and open the patient from the roster -----------------------
    await page.goto("/provider/", { waitUntil: "domcontentloaded" });
    await page.locator('input[autocomplete="username"]').fill(USER);
    await page.locator('input[type="password"]').fill(PIN);
    await page.locator('button[type="submit"]').click();
    await expect(page.locator(".appShell")).toBeVisible({ timeout: 90_000 });
    await openPatient(page, patient.name);

    // --- prescription form --------------------------------------------------
    await page.locator("#doc-tab-prescriptions").click();
    const medication = page.getByLabel("Medication");
    await expect(medication).toBeVisible({ timeout: 60_000 });
    await medication.fill(`Amlodipine 5 mg ${marker}`);
    await page.getByLabel("Dose").fill("1 tablet");
    await page.getByLabel("Duration").fill("30 days");
    await page.locator("#doc-panel-prescriptions button[type=submit]").click();
    await expect(page.locator("#doc-panel-prescriptions .chipInfo").first()).toContainText("added", {
      timeout: 60_000,
    });
    await expect(page.locator("#doc-panel-prescriptions")).toContainText(marker, { timeout: 60_000 });

    // --- visit note form ---------------------------------------------------
    await page.locator("#doc-tab-notes").click();
    const note = page.locator("#doc-panel-notes textarea").first();
    await expect(note).toBeVisible({ timeout: 60_000 });
    const noteText = `Clinical UI note ${marker}`;
    await note.fill(noteText);
    await page.locator('#doc-panel-notes button:has-text("Save summary")').click();
    await expect(page.locator("#doc-panel-notes .chipInfo").first()).toContainText("Summary saved", {
      timeout: 60_000,
    });

    // --- persistence: reload and read both back ----------------------------
    await page.goto("/provider/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".appShell")).toBeVisible({ timeout: 90_000 });
    await openPatient(page, patient.name);

    await page.locator("#doc-tab-prescriptions").click();
    await expect(page.locator("#doc-panel-prescriptions")).toContainText(marker, { timeout: 60_000 });

    await page.locator("#doc-tab-notes").click();
    await expect(page.locator("#doc-panel-notes")).toContainText(noteText, { timeout: 60_000 });

    expect(serverErrors, "no 5xx during clinical writes").toEqual([]);
    await expectCleanPage(page, probes);
  });
});
