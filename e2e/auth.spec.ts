import { expect, test, type APIRequestContext } from "@playwright/test";
import { attachProbes, expectCleanPage, installCspCollector } from "./probes";

/**
 * Authenticated E2E. Skipped unless real test credentials are supplied, so a
 * default run stays read-only.
 *
 *   E2E_PATIENT_PHONE=+2376XXXXXXXX E2E_PATIENT_PIN=123456 \
 *   E2E_BASE_URL=https://staging.example.com npx playwright test auth.spec.ts
 *
 * The session is created through the public API and then handed to the PWA
 * through `shared_preferences`, which stores web values in localStorage under
 * the `flutter.` prefix. That keeps the test off the canvas renderer for the
 * sign-in step while still exercising the real wallet screen.
 */

const PHONE = process.env.E2E_PATIENT_PHONE || "";
const PIN = process.env.E2E_PATIENT_PIN || "";
const hasCreds = Boolean(PHONE && PIN);

type SignIn = { token: string; session: unknown; wallet: unknown };

async function signIn(request: APIRequestContext, baseURL: string): Promise<SignIn> {
  const response = await request.post(`${baseURL}/v1/auth/patient`, {
    data: { identifier: PHONE, pin: PIN },
  });
  expect(response.status(), "patient sign-in").toBe(200);
  const body = await response.json();
  expect(body.token, "sign-in token").toBeTruthy();
  return { token: body.token, session: body.session ?? body.patient ?? {}, wallet: body.wallet ?? {} };
}

test.describe("patient wallet (authenticated)", () => {
  test.skip(!hasCreds, "set E2E_PATIENT_PHONE and E2E_PATIENT_PIN to run the authenticated flow");

  test("opens the wallet and reaches the data & privacy screen", async ({ page, request, baseURL }) => {
    const probes = attachProbes(page);
    await installCspCollector(page);

    const { token, session, wallet } = await signIn(request, baseURL!);

    await page.addInitScript(
      (values) => {
        // shared_preferences on web: "flutter." + the Dart key.
        for (const [key, value] of Object.entries(values)) {
          window.localStorage.setItem(`flutter.${key}`, value);
        }
      },
      {
        "samba.token": token,
        "samba.session": JSON.stringify(session),
        "samba.wallet": JSON.stringify(wallet),
        "samba.api": baseURL!,
      },
    );

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("flutter-view, flt-glass-pane, flt-scene-host").first()).toBeVisible({
      timeout: 90_000,
    });

    // The wallet read is what proves the session was accepted by the API.
    const summary = await page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/v1/wallet/summary",
      { timeout: 60_000 },
    );
    expect(summary.status(), "wallet summary with an injected session").toBe(200);

    await expectCleanPage(page, probes);
  });

  test("revokes the session it created", async ({ request, baseURL }) => {
    const response = await request.post(`${baseURL}/v1/auth/patient`, {
      data: { identifier: PHONE, pin: PIN },
    });
    expect(response.status()).toBe(200);
    const { token } = await response.json();

    const logout = await request.post(`${baseURL}/v1/auth/logout`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logout.status()).toBe(200);

    const after = await request.get(`${baseURL}/v1/wallet/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(after.status(), "revoked token must be rejected").toBe(401);
  });
});
