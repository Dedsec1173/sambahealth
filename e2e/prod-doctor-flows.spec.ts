import { expect, test } from "@playwright/test";
import { attachProbes, expectCleanPage, installCspCollector } from "./probes";

/**
 * Production doctor-panel flows: not just "the screen loads", but the panel's
 * logic. Every tab is opened, a link attempt with an impossible code must be
 * refused cleanly, and both write paths (availability, profile) are saved,
 * reloaded to prove persistence, then put back the way they were.
 *
 *   E2E_PROVIDER_USERNAME=… E2E_PROVIDER_PIN=… npx playwright test prod-doctor-flows
 */

const USER = process.env.E2E_PROVIDER_USERNAME ?? "";
const PIN = process.env.E2E_PROVIDER_PIN ?? "";

const TABS = [
  "overview",
  "patients",
  "access",
  "notes",
  "prescriptions",
  "labs",
  "referrals",
  "appointments",
  "availability",
  "messages",
] as const;

test.describe("doctor panel flows", () => {
  test("every tab loads, a bad link is refused and both saves persist", async ({ page }) => {
    test.skip(!USER || !PIN, "set E2E_PROVIDER_USERNAME and E2E_PROVIDER_PIN");

    const probes = attachProbes(page);
    await installCspCollector(page);

    const serverErrors: string[] = [];
    page.on("response", (response) => {
      if (response.status() >= 500) {
        serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`);
      }
    });

    await page.goto("/provider/", { waitUntil: "domcontentloaded" });
    await page.locator('input[autocomplete="username"]').fill(USER);
    await page.locator('input[type="password"]').fill(PIN);
    await page.locator('button[type="submit"]').click();
    await expect(page.locator(".appShell")).toBeVisible({ timeout: 90_000 });

    // 1. Every tab renders real content, in order, the way a doctor clicks them.
    for (const tab of TABS) {
      await page.locator(`#doc-tab-${tab}`).click();
      await expect(page.locator(`#doc-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
      const panel = page.locator(`#doc-panel-${tab}`);
      await expect(panel, `panel ${tab}`).toBeVisible();
      await expect(panel, `content ${tab}`).not.toHaveText("", { timeout: 60_000 });
    }

    // 2. A share code that cannot exist must be refused with a message, not a crash.
    await page.locator("#doc-tab-patients").click();
    const shareCode = page.locator('input[placeholder="SH-XXXX-XXXX"]');
    await expect(shareCode).toBeVisible({ timeout: 60_000 });
    await shareCode.fill("SH-ZZZZ-0000");
    const linkRefusal = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/v1/care/link" &&
        response.request().method() === "POST",
      { timeout: 60_000 },
    );
    await page.locator("form.linkForm button[type=submit]").first().click();
    await expect(page.locator("#doc-panel-patients [role=alert]").first()).toBeVisible({
      timeout: 60_000,
    });
    // The refusal must be a deliberate 4xx, never a 5xx and never a silent success.
    const refused = await linkRefusal;
    expect([400, 403, 404, 409], `link status ${refused.status()}`).toContain(refused.status());

    // 3. Availability: change the slot length, save, reload, and read it back.
    await page.locator("#doc-tab-availability").click();
    const slot = page.getByLabel("Slot length");
    await expect(slot).toBeVisible({ timeout: 60_000 });
    const originalSlot = await slot.inputValue();
    const choices = await slot.locator("option").evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    );
    const otherSlot = choices.find((choice) => choice !== originalSlot);
    expect(otherSlot, "a second slot length must exist").toBeTruthy();

    await slot.selectOption(otherSlot!);
    await page.locator("#doc-panel-availability button[type=submit]").click();
    await expect(page.locator("#doc-panel-availability .chipInfo")).toBeVisible({
      timeout: 60_000,
    });

    await page.goto("/provider/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".appShell")).toBeVisible({ timeout: 90_000 });
    await page.locator("#doc-tab-availability").click();
    await expect(page.getByLabel("Slot length")).toHaveValue(otherSlot!, { timeout: 60_000 });

    // Put the clinician's real setting back.
    await page.getByLabel("Slot length").selectOption(originalSlot);
    await page.locator("#doc-panel-availability button[type=submit]").click();
    await expect(page.locator("#doc-panel-availability .chipInfo")).toBeVisible({
      timeout: 60_000,
    });

    // 4. Profile: a real edit is saved, survives a reload, then is reverted.
    await page.goto("/provider/profile", { waitUntil: "domcontentloaded" });
    const bio = page.getByLabel("Bio");
    await expect(bio).toBeVisible({ timeout: 90_000 });
    const originalBio = await bio.inputValue();
    // A clinician with an empty bio would have the leading space trimmed, so the
    // marker must not start with one.
    const marker = originalBio ? " [flow-test]" : "[flow-test]";
    await bio.fill(`${originalBio}${marker}`);
    await page.locator('button[type="submit"]:has-text("Save profile")').click();
    await expect(page.locator(".chipInfo:has-text('Profile saved.')")).toBeVisible({
      timeout: 60_000,
    });

    await page.goto("/provider/profile", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Bio")).toHaveValue(`${originalBio}${marker}`, {
      timeout: 90_000,
    });
    await page.getByLabel("Bio").fill(originalBio);
    await page.locator('button[type="submit"]:has-text("Save profile")').click();
    await expect(page.locator(".chipInfo:has-text('Profile saved.')")).toBeVisible({
      timeout: 60_000,
    });

    // 5. Sign out returns the sign-in form, not a stale shell.
    await page.goto("/provider/", { waitUntil: "domcontentloaded" });
    const signOut = page.locator(".sidebar nav button:visible, .dock button:visible").first();
    await expect(signOut).toBeVisible({ timeout: 60_000 });
    await signOut.click();
    await expect(page.locator('input[autocomplete="username"]')).toBeVisible({ timeout: 30_000 });

    expect(serverErrors, "5xx responses").toEqual([]);
    // Exactly one 404 is expected: the share code invented above. A second one
    // would mean a missing asset or endpoint, so the count has to match.
    const resourceNotFound = probes.consoleErrors.filter((message) =>
      message.includes("Failed to load resource: the server responded with a status of 404"),
    );
    expect(resourceNotFound.length, "only the invented share code may 404").toBe(1);
    await expectCleanPage(page, probes, {
      allowConsole: [/Failed to load resource: the server responded with a status of 404/],
    });
  });
});
