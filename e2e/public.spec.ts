import { expect, test } from "@playwright/test";
import { attachProbes, expectCleanPage, installCspCollector } from "./probes";

/**
 * Read-only browser E2E: no credentials, no writes, safe against production.
 * This is the check that turns "the CSP headers look right" into "a browser
 * loaded the real app, rendered it and complained about nothing".
 */

test.describe("patient PWA shell", () => {
  test("renders the Flutter app under the production CSP with no external requests", async ({ page, request, baseURL }) => {
    const probes = attachProbes(page);
    await installCspCollector(page);

    const origin = new URL(baseURL!).origin;
    const shell: Record<string, number> = {};
    const external: string[] = [];
    const missing: string[] = [];

    page.on("response", (response) => {
      const url = new URL(response.url());
      const pathname = url.pathname;
      if (["/", "/index.html", "/main.dart.js", "/flutter_bootstrap.js", "/boot.js", "/manifest.json", "/openapi.json"].includes(pathname)) {
        shell[pathname] = response.status();
      }
      if (response.status() >= 400) missing.push(`${response.status()} ${pathname}`);
    });
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol === "data:" || url.protocol === "blob:") return;
      if (url.origin !== origin) external.push(request.url());
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });

    // The app is canvas-rendered; the host element proves the engine booted.
    await expect(page.locator("flutter-view, flt-glass-pane, flt-scene-host").first()).toBeVisible({
      timeout: 90_000,
    });

    // Shell files must be served by this origin, not a CDN.
    expect(shell["/"], "app shell").toBe(200);
    expect(shell["/main.dart.js"], "Flutter bundle").toBe(200);
    expect(shell["/flutter_bootstrap.js"], "Flutter bootstrap").toBe(200);

    // L-14 / P2-01: fonts and the engine ship locally, so no third-party host
    // may be contacted. This is the assertion that would catch a regression to
    // fonts.gstatic.com or a CDN CanvasKit build.
    expect(external, "third-party requests").toEqual([]);
    expect(missing, "4xx/5xx subresources").toEqual([]);

    // P2-02: the PWA must actually register its worker. Registration is wired
    // to `window.load` in boot.js, which is late because the Flutter bundle is
    // large — so this waits instead of asserting on the first frame.
    const registered = await page
      .waitForFunction(
        async () => {
          if (!("serviceWorker" in navigator)) return false;
          const registrations = await navigator.serviceWorker.getRegistrations();
          return registrations.length > 0;
        },
        undefined,
        { timeout: 90_000 },
      )
      .then(() => true)
      .catch(() => false);
    expect(registered, "service worker registration").toBe(true);
    // A worker script is fetched by the browser, not by the page, so it never
    // shows up in `page.on("response")` — check it over HTTP instead.
    expect((await request.get("/sw.js")).status(), "service worker script").toBe(200);

    await expectCleanPage(page, probes);
  });

  test("serves security headers on the app shell", async ({ request, baseURL }) => {
    const response = await request.get("/");
    expect(response.status()).toBe(200);

    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    // The Phase 5 goal was to drop these from the script policy.
    const scriptSrc = csp.split(";").find((part) => part.trim().startsWith("script-src")) ?? "";
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");

    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response.headers()["x-frame-options"]).toBe("DENY");
    // HSTS is emitted in production over HTTPS only, so a plain-http local run
    // must not require it.
    if (baseURL!.startsWith("https://")) {
      expect(response.headers()["strict-transport-security"]).toContain("max-age=");
    }
  });
});

test.describe("provider portal", () => {
  test("serves the portal and redirects an anonymous visit to sign-in", async ({ page }) => {
    const probes = attachProbes(page);
    await installCspCollector(page);

    const assets: string[] = [];
    page.on("response", (response) => {
      const pathname = new URL(response.url()).pathname;
      if (pathname.startsWith("/provider/assets/")) assets.push(pathname);
    });

    await page.goto("/provider/", { waitUntil: "domcontentloaded" });

    // The portal is a DOM app, so the sign-in form itself is the assertion.
    await expect(page.locator('input[autocomplete="username"]')).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();

    expect(assets.length, "portal assets served from /provider/assets/").toBeGreaterThan(0);
    await expectCleanPage(page, probes);
  });

  test("rejects bad credentials through the real API without a 5xx", async ({ page }) => {
    const probes = attachProbes(page);
    await installCspCollector(page);

    const authCalls: number[] = [];
    page.on("response", (response) => {
      if (new URL(response.url()).pathname === "/v1/auth/provider") authCalls.push(response.status());
    });

    await page.goto("/provider/", { waitUntil: "domcontentloaded" });
    await expect(page.locator('input[autocomplete="username"]')).toBeVisible({ timeout: 90_000 });

    await page.locator('input[autocomplete="username"]').fill("e2e-no-such-clinician");
    await page.locator('input[type="password"]').fill("000000");
    await page.locator('button[type="submit"]').click();

    // A visible error proves portal → API wiring and the client's error path.
    await expect(page.locator(".chipAlert")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".chipAlert")).not.toHaveText("");

    expect(authCalls.length, "portal called /v1/auth/provider").toBeGreaterThan(0);
    for (const status of authCalls) {
      expect(status, "auth endpoint must not 5xx on bad credentials").toBeLessThan(500);
    }

    // The browser logs the 401 we deliberately provoked; that single line is
    // the expected outcome of this test, everything else must stay clean.
    await expectCleanPage(page, probes, {
      allowConsole: [/Failed to load resource: the server responded with a status of 401/],
    });
  });
});
