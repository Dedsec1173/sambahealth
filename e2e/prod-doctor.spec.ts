import { expect, test } from "@playwright/test";
import { attachProbes, expectCleanPage, installCspCollector } from "./probes";

/**
 * Production doctor-panel smoke: sign in with a real clinician PIN, load every
 * care-panel screen, sign out. Read-only — it creates no records.
 *
 *   E2E_PROVIDER_USERNAME=… E2E_PROVIDER_PIN=… npx playwright test prod-doctor
 */

const USER = process.env.E2E_PROVIDER_USERNAME ?? "";
const PIN = process.env.E2E_PROVIDER_PIN ?? "";

test.describe("doctor panel", () => {
  test("signs in and loads every screen without errors or 5xx", async ({ page }) => {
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

    // The shell only renders for a signed-in clinician.
    await expect(page.locator(".appShell")).toBeVisible({ timeout: 90_000 });
    await expect(page.locator(".topbarName")).not.toHaveText("");

    // Care panel / inbox / profile are the three sidebar destinations.
    await expect(page.locator(".sidebar nav a")).toHaveCount(3);

    for (const route of ["/provider/", "/provider/messages", "/provider/profile", "/provider/"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.locator(".appShell"), `shell on ${route}`).toBeVisible({ timeout: 90_000 });
      await expect(page.locator(".main"), `content on ${route}`).not.toHaveText("");
    }

    // Signing out must return the sign-in form, not a stale shell. Below the
    // mobile breakpoint the sidebar is hidden and sign-out lives in the dock.
    const signOut = page.locator(".sidebar nav button:visible, .dock button:visible").first();
    await expect(signOut).toBeVisible({ timeout: 30_000 });
    await signOut.click();
    await expect(page.locator('input[autocomplete="username"]')).toBeVisible({ timeout: 30_000 });

    expect(serverErrors, "5xx responses").toEqual([]);
    await expectCleanPage(page, probes);
  });
});
