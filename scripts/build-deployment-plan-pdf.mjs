/**
 * Render docs/deployment-and-cost-plan.html to the PDF that goes out with it.
 *
 *   node scripts/build-deployment-plan-pdf.mjs
 *
 * Chrome's print engine is used directly (channel "chrome") so no browser
 * download is needed next to Playwright. Margins and page size come from the
 * document's @page rule, which keeps the PDF and the HTML in step.
 */

import { mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "docs/deployment-and-cost-plan.html");
const target = resolve(root, "docs/Samba-Health-Deployment-and-Cost-Plan.pdf");
const preview = resolve(root, "e2e/artifacts/deployment-plan-page-1.png");

mkdirSync(dirname(preview), { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
try {
  // A4 minus the @page margins is 182 mm ≈ 688 px at 96 dpi: the preview then
  // shows the same line breaks the PDF will use.
  const page = await browser.newPage({ viewport: { width: 688, height: 1000 } });
  await page.goto(pathToFileURL(source).href, { waitUntil: "load" });
  await page.emulateMedia({ media: "print" });

  await page.pdf({
    path: target,
    format: "A4",
    preferCSSPageSize: true,
    printBackground: true,
    displayHeaderFooter: false,
  });

  await page.screenshot({ path: preview, fullPage: true });

  // A second, readable crop of the section most likely to be questioned.
  const playHeading = page.getByRole("heading", {
    name: /Getting the patient app onto Google Play/,
  });
  await playHeading.scrollIntoViewIfNeeded();
  await page.screenshot({ path: preview.replace("page-1", "play") });

  const { size } = statSync(target);
  process.stdout.write(`PDF: ${target} (${Math.round(size / 1024)} KB)\n`);
  process.stdout.write(`Preview: ${preview}\n`);
} finally {
  await browser.close();
}
