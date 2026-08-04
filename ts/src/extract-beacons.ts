/**
 * Extract Pointr beacon metadata for IDs matching 1X1### (major=1, minor 1000–1999).
 *
 * Uses Playwright + a synced Chrome-CDP profile to call the authenticated
 * draft beacons API (same data shown in the Metadata edit panel).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, type BrowserContext, type Locator, type Page } from "playwright";

import { isTargetId, toRecord, csvEscape } from "./beacons.js";
import { BEACONS_API, BEACONS_PAGE, chromeProfileDir, parseLimit } from "./config.js";
import type { BeaconFeatureCollection, BeaconRecord, ExtractDocument } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, "..", "output");
const PROFILE_DIR = chromeProfileDir(os.homedir());
const LIMIT = parseLimit(process.env.LIMIT);
const WITH_SCREENSHOTS = process.env.SCREENSHOTS === "1";

async function fetchBeaconsViaApi(context: BrowserContext): Promise<BeaconFeatureCollection> {
  const page = context.pages()[0] ?? (await context.newPage());

  const beaconsResponse = new Promise<BeaconFeatureCollection>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Timed out waiting for beacons API response")),
      120_000,
    );
    page.on("response", async (res) => {
      try {
        const url = res.url();
        if (!/\/sites\/[^/]+\/beacons(?:\?|$)/.test(url)) return;
        if (res.status() !== 200) return;
        const body = (await res.json()) as BeaconFeatureCollection;
        if (body.type === "FeatureCollection" || Array.isArray(body.features)) {
          clearTimeout(timeout);
          resolve(body);
        }
      } catch {
        // ignore non-JSON / aborted responses
      }
    });
  });

  await page.goto(BEACONS_PAGE, { waitUntil: "domcontentloaded", timeout: 120_000 });

  try {
    return await Promise.race([
      beaconsResponse,
      (async () => {
        await page.waitForFunction(() => /1X1\d{3}/.test(document.body?.innerText || ""), null, {
          timeout: 90_000,
        });
        return page.evaluate(async (api) => {
          const res = await fetch(api, {
            credentials: "include",
            headers: { Accept: "application/json" },
          });
          if (!res.ok) throw new Error(`in-page fetch ${res.status}`);
          return res.json() as Promise<BeaconFeatureCollection>;
        }, BEACONS_API);
      })(),
    ]);
  } catch {
    await page.waitForFunction(() => /Beacon/i.test(document.body?.innerText || ""), null, {
      timeout: 90_000,
    });
    return page.evaluate(async (api) => {
      const res = await fetch(api, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`in-page fetch ${res.status}`);
      return res.json() as Promise<BeaconFeatureCollection>;
    }, BEACONS_API);
  }
}

async function screenshotMetadata(
  page: Page,
  search: Locator,
  beaconId: string,
  shotPath: string,
): Promise<void> {
  await search.fill("");
  await search.fill(beaconId);
  await page.waitForTimeout(500);
  const row = page.getByText(beaconId, { exact: true }).first();
  await row.waitFor({ state: "visible", timeout: 10_000 });
  await row.hover({ force: true });
  await page.waitForTimeout(200);

  const edit = page.locator("button.edit-button").first();
  const clicked = await page.evaluate((id) => {
    const textNode = [...document.querySelectorAll("*")].find(
      (el) => el.children.length === 0 && el.textContent?.trim() === id,
    );
    let node: Element | null | undefined = textNode;
    for (let i = 0; i < 10 && node; i++) {
      const btn = node.querySelector("button.edit-button");
      if (btn instanceof HTMLElement) {
        btn.click();
        return true;
      }
      node = node.parentElement;
    }
    return false;
  }, beaconId);

  if (!clicked) {
    await edit.click({ force: true });
  }

  await page.getByText(/^Metadata$/i).first().waitFor({ state: "visible", timeout: 15_000 });
  await page.screenshot({
    path: shotPath,
    clip: { x: 56, y: 48, width: 420, height: 900 },
  });

  const cancel = page.getByRole("button", { name: /^Cancel$/i }).first();
  if (await cancel.isVisible().catch(() => false)) await cancel.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
}

async function main(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(path.join(OUT_DIR, "screenshots"), { recursive: true });

  if (!fs.existsSync(PROFILE_DIR)) {
    console.error(`Missing profile dir: ${PROFILE_DIR}`);
    console.error("Run: npm run chrome:debug");
    process.exit(1);
  }

  console.log(`Launching Chrome with profile: ${PROFILE_DIR}`);
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "chrome",
    headless: false,
    viewport: null,
    args: ["--disable-blink-features=AutomationControlled"],
    ignoreDefaultArgs: ["--enable-automation"],
  });

  try {
    console.log(`Fetching ${BEACONS_API}`);
    const collection = await fetchBeaconsViaApi(context);
    const features = collection.features ?? [];
    const all = features
      .map(toRecord)
      .filter((r): r is BeaconRecord => r !== null);
    const matched = all
      .filter((r) => isTargetId(r.beaconId))
      .sort((a, b) => a.beaconId.localeCompare(b.beaconId));
    const results = matched.slice(0, LIMIT);

    console.log(
      `API returned ${features.length} beacons; ${matched.length} match 1X1###; writing ${results.length}`,
    );

    if (WITH_SCREENSHOTS) {
      const page = context.pages()[0];
      if (!page) throw new Error("No browser page available for screenshots");
      const search = page
        .locator('xpath=//*[normalize-space()="Search"]/following::input[@type="text"][1]')
        .first();
      for (const r of results) {
        process.stdout.write(`screenshot ${r.beaconId} ... `);
        try {
          const shot = path.join(OUT_DIR, "screenshots", `${r.beaconId}.png`);
          await screenshotMetadata(page, search, r.beaconId, shot);
          r.screenshot = shot;
          console.log("ok");
        } catch (err) {
          console.log("FAIL", String(err).split("\n")[0]);
        }
      }
    }

    const outJson = path.join(OUT_DIR, "beacons-1X1-metadata.json");
    const outCsv = path.join(OUT_DIR, "beacons-1X1-metadata.csv");
    const outRaw = path.join(OUT_DIR, "beacons-api-raw.json");

    const doc: ExtractDocument = {
      extractedAt: new Date().toISOString(),
      source: BEACONS_API,
      count: results.length,
      results,
    };

    fs.writeFileSync(outRaw, JSON.stringify(collection, null, 2));
    fs.writeFileSync(outJson, JSON.stringify(doc, null, 2));

    const customKeys = [
      ...new Set(results.flatMap((r) => Object.keys(r.customFields))),
    ].sort();
    const headers = [
      "beaconId",
      "typeCode",
      "featureId",
      "siteId",
      "buildingId",
      "major",
      "minor",
      "uuid",
      "externalId",
      "modularName",
      "aisleName",
      "vusionId",
      ...customKeys,
      "level",
      "lon",
      "lat",
    ];
    const lines = [
      headers.join(","),
      ...results.map((r) => {
        const row: Record<string, unknown> = {
          ...r,
          ...r.customFields,
          lon: r.coordinates?.[0] ?? "",
          lat: r.coordinates?.[1] ?? "",
        };
        return headers.map((h) => csvEscape(row[h])).join(",");
      }),
    ];
    fs.writeFileSync(outCsv, lines.join("\n"));

    console.log(`\nWrote:\n  ${outJson}\n  ${outCsv}\n  ${outRaw}`);
    if (results[0]) {
      console.log("\nSample:");
      console.log(JSON.stringify(results[0], null, 2));
    }
  } finally {
    await context.close().catch(() => undefined);
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
