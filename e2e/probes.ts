import { expect, type Page } from "@playwright/test";

export type Probes = {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
};

/**
 * Collects everything that would make a human say "the page is broken":
 * console errors, uncaught exceptions and failed network requests.
 *
 * A Content-Security-Policy violation is also recorded, both as a console
 * error by the browser and through the dedicated event listener installed by
 * `installCspCollector`.
 */
export function attachProbes(page: Page): Probes {
  const probes: Probes = { consoleErrors: [], pageErrors: [], failedRequests: [] };

  page.on("console", (message) => {
    if (message.type() === "error") probes.consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => {
    probes.pageErrors.push(error.message || String(error));
  });
  page.on("requestfailed", (request) => {
    // A navigation aborted by the test itself is not a product defect.
    const reason = request.failure()?.errorText ?? "unknown";
    if (reason.includes("ERR_ABORTED")) return;
    probes.failedRequests.push(`${request.method()} ${request.url()} — ${reason}`);
  });

  return probes;
}

/**
 * Must be called before `page.goto`. Records `securitypolicyviolation` events
 * instead of inferring CSP health from the response headers alone, so a blocked
 * font, script or API call is caught even when the browser stays quiet.
 */
export async function installCspCollector(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations: string[] };
    w.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      const directive = event.effectiveDirective || event.violatedDirective;
      w.__cspViolations.push(`${directive} blocked ${event.blockedURI || "inline"}`);
    });
  });
}

export async function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __cspViolations?: string[] };
    return w.__cspViolations ?? [];
  });
}

/**
 * Asserts the page is clean. Called at the end of every test so the report
 * names the actual offending URL rather than "some console error happened".
 */
export async function expectCleanPage(
  page: Page,
  probes: Probes,
  options: { allowConsole?: RegExp[] } = {},
): Promise<void> {
  const violations = await cspViolations(page);
  const consoleErrors = probes.consoleErrors.filter(
    (message) => !(options.allowConsole ?? []).some((pattern) => pattern.test(message)),
  );
  expect(violations, "Content-Security-Policy violations").toEqual([]);
  expect(probes.pageErrors, "uncaught page errors").toEqual([]);
  expect(consoleErrors, "console errors").toEqual([]);
  expect(probes.failedRequests, "failed requests").toEqual([]);
}
