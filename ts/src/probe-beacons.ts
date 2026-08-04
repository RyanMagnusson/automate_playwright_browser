/**
 * Probe Pointr network + DOM to find the best way to unload beacon metadata.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

import { BEACONS_PAGE, chromeProfileDir } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILE_DIR = chromeProfileDir(os.homedir());
const OUT = path.join(__dirname, "..", "output");

interface ApiHit {
  url: string;
  status: number;
  sample: string;
}

interface DomDump {
  nodes: Array<{ tag: string; label: string; cls: string; x: number; y: number }>;
  rowHtml: string | null;
}

async function main(): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "chrome",
    headless: false,
    viewport: null,
    args: ["--disable-blink-features=AutomationControlled"],
    ignoreDefaultArgs: ["--enable-automation"],
  });

  const apiHits: ApiHit[] = [];
  context.on("response", async (res) => {
    try {
      const url = res.url();
      if (!/pointr|beacon|cms|api/i.test(url)) return;
      const contentType = res.headers()["content-type"] ?? "";
      if (!/json|beacon|content|geometry|feature/i.test(url + contentType)) return;
      if (!contentType.includes("json") && !url.includes("beacon")) return;
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        return;
      }
      apiHits.push({
        url,
        status: res.status(),
        sample: JSON.stringify(body).slice(0, 500),
      });
      const file = path.join(OUT, `api-${apiHits.length}.json`);
      fs.writeFileSync(file, JSON.stringify({ url, status: res.status(), body }, null, 2));
    } catch {
      // ignore probe capture errors
    }
  });

  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(BEACONS_PAGE, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForFunction(() => /1X1\d{3}/.test(document.body?.innerText || ""), null, {
    timeout: 90_000,
  });
  await page.waitForTimeout(3000);

  const search = page
    .locator('xpath=//*[normalize-space()="Search"]/following::input[@type="text"][1]')
    .first();
  await search.click();
  await search.fill("");
  await search.fill("1X1001");
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT, "probe-search-exact.png") });

  const rowText = page.getByText("1X1001", { exact: true }).first();
  console.log("exact text visible?", await rowText.isVisible().catch(() => false));
  await rowText.hover({ force: true }).catch((e: Error) => console.log("hover fail", e.message));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "probe-hover.png") });

  const dump = await page.evaluate((): DomDump => {
    const nodes: DomDump["nodes"] = [];
    for (const el of document.querySelectorAll("button, [role='button'], a, svg, mat-icon, i")) {
      const label = (
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.textContent ||
        ""
      ).trim();
      if (/edit|pencil|create/i.test(label) || /edit|pencil/i.test(el.outerHTML.slice(0, 200))) {
        const r = el.getBoundingClientRect();
        if (r.width && r.height) {
          nodes.push({
            tag: el.tagName,
            label: label.slice(0, 80),
            cls: el.className?.toString?.().slice(0, 80) ?? "",
            x: r.x,
            y: r.y,
          });
        }
      }
    }
    const textNode = [...document.querySelectorAll("*")].find(
      (el) => el.children.length === 0 && el.textContent?.trim() === "1X1001",
    );
    let row: Element | null | undefined = textNode;
    for (let i = 0; i < 6 && row; i++) row = row.parentElement;
    return { nodes: nodes.slice(0, 40), rowHtml: row ? row.innerHTML.slice(0, 1500) : null };
  });
  console.log(JSON.stringify(dump, null, 2));
  fs.writeFileSync(path.join(OUT, "probe-dom.json"), JSON.stringify({ apiHits, dump }, null, 2));

  const editBtn = page.getByRole("button", { name: /edit details|edit/i }).first();
  if (await editBtn.isVisible().catch(() => false)) {
    await editBtn.click();
  } else {
    await page.evaluate(() => {
      const textNode = [...document.querySelectorAll("*")].find(
        (el) => el.children.length === 0 && el.textContent?.trim() === "1X1001",
      );
      let row: Element | null | undefined = textNode;
      for (let i = 0; i < 8 && row; i++) {
        const btn = row.querySelector("button, [role='button'], mat-icon, .mat-icon");
        if (btn instanceof HTMLElement) {
          btn.click();
          return true;
        }
        row = row.parentElement;
      }
      return false;
    });
  }

  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, "probe-after-edit.png") });
  const metaText = await page.evaluate(() => document.body.innerText.slice(0, 3000));
  console.log("--- page text after edit attempt ---");
  console.log(metaText);
  console.log("API hits:", apiHits.length);
  for (const h of apiHits.slice(0, 20)) {
    console.log(h.status, h.url.slice(0, 140), h.sample.slice(0, 120));
  }

  await context.close();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
