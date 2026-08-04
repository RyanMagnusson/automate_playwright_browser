/**
 * Extract Pointr beacon metadata for IDs matching 1X1### (major=1, minor 1000–1999).
 *
 * Uses Playwright + your synced Chrome-CDP profile to call the authenticated
 * draft beacons API (same data shown in the Metadata edit panel).
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { chromium } = require("playwright");

const CLIENT_ID = "83efe55e-7755-46af-92f4-6442498d1928";
const SITE_ID = "ac561e35-5a68-4181-9e16-eededacddcae";
const BEACONS_API =
  process.env.BEACONS_API ||
  `https://vusion-demo.pointr.cloud/api/v9/content/draft/clients/${CLIENT_ID}/sites/${SITE_ID}/beacons`;
const BEACONS_PAGE =
  process.env.BEACONS_URL ||
  `https://vusion-demo.pointr.cloud/cms/content/clients/${CLIENT_ID}/sites/${SITE_ID}/buildings/5de913dc-385f-4206-8603-4d4477bdcf4b/levels/0/beacons`;

const OUT_DIR = path.join(__dirname, "..", "output");
const PROFILE_DIR =
  process.env.CHROME_PROFILE_DIR ||
  path.join(os.homedir(), "Library/Application Support/Google/Chrome-CDP");
const LIMIT = process.env.LIMIT ? Number(process.env.LIMIT) : Infinity;
const WITH_SCREENSHOTS = process.env.SCREENSHOTS === "1";

function beaconListId(props) {
  const major = props.major;
  const minor = props.minor;
  if (major == null || minor == null) return null;
  return `${major}X${minor}`;
}

function isTargetId(id) {
  return /^1X1\d{3}$/.test(id || "");
}

const KNOWN_EXTRA_FIELDS = new Set(["modularName", "aisleName", "vusionId"]);

function toRecord(feature) {
  const p = feature.properties || {};
  const beaconId = beaconListId(p);
  const extra = p.extra && typeof p.extra === "object" ? p.extra : {};
  const customFields = {};
  for (const [key, value] of Object.entries(extra)) {
    if (KNOWN_EXTRA_FIELDS.has(key)) continue;
    customFields[key] = value;
  }
  return {
    beaconId,
    typeCode: p.typeCode || null,
    featureId: p.fid || null,
    siteId: p.sid || null,
    buildingId: p.bid || null,
    major: p.major ?? null,
    minor: p.minor ?? null,
    uuid: p.uuid || null,
    externalId: p.eid || null,
    modularName: p.modularName ?? extra.modularName ?? null,
    aisleName: p.aisleName ?? extra.aisleName ?? null,
    vusionId: p.vusionId ?? extra.vusionId ?? null,
    customFields,
    level: p.lvl ?? null,
    coordinates: feature.geometry?.coordinates || null,
  };
}

async function fetchBeaconsViaApi(context) {
  const page = context.pages()[0] || (await context.newPage());

  const beaconsResponse = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for beacons API response")), 120000);
    page.on("response", async (res) => {
      try {
        const url = res.url();
        if (!/\/sites\/[^/]+\/beacons(?:\?|$)/.test(url)) return;
        if (res.status() !== 200) return;
        const body = await res.json();
        if (body?.type === "FeatureCollection" || Array.isArray(body?.features)) {
          clearTimeout(timeout);
          resolve(body);
        }
      } catch {}
    });
  });

  await page.goto(BEACONS_PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
  // Prefer intercepted page traffic (has auth). Fallback: in-page fetch with cookies.
  try {
    return await Promise.race([
      beaconsResponse,
      (async () => {
        await page.waitForFunction(() => /1X1\d{3}/.test(document.body?.innerText || ""), null, {
          timeout: 90000,
        });
        // If list rendered but we somehow missed the response, fetch from page context
        return page.evaluate(async (api) => {
          const res = await fetch(api, { credentials: "include", headers: { Accept: "application/json" } });
          if (!res.ok) throw new Error(`in-page fetch ${res.status}`);
          return res.json();
        }, BEACONS_API);
      })(),
    ]);
  } catch (err) {
    // Last resort explicit in-page fetch
    await page.waitForFunction(() => /Beacon/i.test(document.body?.innerText || ""), null, { timeout: 90000 });
    return page.evaluate(async (api) => {
      const res = await fetch(api, { credentials: "include", headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`in-page fetch ${res.status}`);
      return res.json();
    }, BEACONS_API);
  }
}

async function screenshotMetadata(page, search, beaconId, shotPath) {
  await search.fill("");
  await search.fill(beaconId);
  await page.waitForTimeout(500);
  const row = page.getByText(beaconId, { exact: true }).first();
  await row.waitFor({ state: "visible", timeout: 10000 });
  await row.hover({ force: true });
  await page.waitForTimeout(200);
  const edit = page.locator("button.edit-button").first();
  // Prefer the edit button in the same row: click via evaluate near the text node
  const clicked = await page.evaluate((id) => {
    const textNode = [...document.querySelectorAll("*")].find(
      (el) => el.children.length === 0 && el.textContent?.trim() === id
    );
    let node = textNode;
    for (let i = 0; i < 10 && node; i++) {
      const btn = node.querySelector("button.edit-button");
      if (btn) {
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
  await page.getByText(/^Metadata$/i).first().waitFor({ state: "visible", timeout: 15000 });
  await page.screenshot({
    path: shotPath,
    clip: { x: 56, y: 48, width: 420, height: 900 },
  });
  const cancel = page.getByRole("button", { name: /^Cancel$/i }).first();
  if (await cancel.isVisible().catch(() => false)) await cancel.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
}

async function main() {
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
    const features = collection.features || [];
    const all = features.map(toRecord).filter((r) => r.beaconId);
    const matched = all.filter((r) => isTargetId(r.beaconId)).sort((a, b) => a.beaconId.localeCompare(b.beaconId));
    const results = matched.slice(0, LIMIT);

    console.log(`API returned ${features.length} beacons; ${matched.length} match 1X1###; writing ${results.length}`);

    if (WITH_SCREENSHOTS) {
      const page = context.pages()[0];
      const search = page.locator('xpath=//*[normalize-space()="Search"]/following::input[@type="text"][1]').first();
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

    fs.writeFileSync(outRaw, JSON.stringify(collection, null, 2));
    fs.writeFileSync(
      outJson,
      JSON.stringify(
        {
          extractedAt: new Date().toISOString(),
          source: BEACONS_API,
          count: results.length,
          results,
        },
        null,
        2
      )
    );

    const customKeys = [...new Set(results.flatMap((r) => Object.keys(r.customFields || {})))].sort();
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
        const row = {
          ...r,
          ...r.customFields,
          lon: r.coordinates?.[0] ?? "",
          lat: r.coordinates?.[1] ?? "",
        };
        return headers.map((h) => `"${String(row[h] ?? "").replace(/"/g, '""')}"`).join(",");
      }),
    ];
    fs.writeFileSync(outCsv, lines.join("\n"));

    console.log(`\nWrote:`);
    console.log(`  ${outJson}`);
    console.log(`  ${outCsv}`);
    console.log(`  ${outRaw}`);
    if (results[0]) {
      console.log("\nSample:");
      console.log(JSON.stringify(results[0], null, 2));
    }
  } finally {
    await context.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
