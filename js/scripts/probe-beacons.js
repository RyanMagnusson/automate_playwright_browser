/**
 * Probe Pointr network + DOM to find the best way to unload beacon metadata.
 */
const path = require("path");
const os = require("os");
const fs = require("fs");
const { chromium } = require("playwright");

const BEACONS_URL =
  "https://vusion-demo.pointr.cloud/cms/content/clients/83efe55e-7755-46af-92f4-6442498d1928/sites/ac561e35-5a68-4181-9e16-eededacddcae/buildings/5de913dc-385f-4206-8603-4d4477bdcf4b/levels/0/beacons";
const PROFILE_DIR = path.join(os.homedir(), "Library/Application Support/Google/Chrome-CDP");
const OUT = path.join(__dirname, "..", "output");

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "chrome",
    headless: false,
    viewport: null,
    args: ["--disable-blink-features=AutomationControlled"],
    ignoreDefaultArgs: ["--enable-automation"],
  });

  const apiHits = [];
  context.on("response", async (res) => {
    try {
      const url = res.url();
      if (!/pointr|beacon|cms|api/i.test(url)) return;
      if (!/json|beacon|content|geometry|feature/i.test(url + (res.headers()["content-type"] || ""))) return;
      const ct = res.headers()["content-type"] || "";
      if (!ct.includes("json") && !url.includes("beacon")) return;
      let body = null;
      try {
        body = await res.json();
      } catch {
        return;
      }
      apiHits.push({ url, status: res.status(), sample: JSON.stringify(body).slice(0, 500) });
      const file = path.join(OUT, `api-${apiHits.length}.json`);
      fs.writeFileSync(file, JSON.stringify({ url, status: res.status(), body }, null, 2));
    } catch {}
  });

  const page = context.pages()[0] || (await context.newPage());
  await page.goto(BEACONS_URL, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForFunction(() => /1X1\d{3}/.test(document.body?.innerText || ""), null, { timeout: 90000 });
  await page.waitForTimeout(3000);

  // Try exact search + hover edit for one beacon
  const search = page.locator('xpath=//*[normalize-space()="Search"]/following::input[@type="text"][1]').first();
  await search.click();
  await search.fill("");
  await search.fill("1X1001");
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT, "probe-search-exact.png") });

  const rowText = page.getByText("1X1001", { exact: true }).first();
  console.log("exact text visible?", await rowText.isVisible().catch(() => false));
  await rowText.hover({ force: true }).catch((e) => console.log("hover fail", e.message));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "probe-hover.png") });

  // Dump candidate edit controls
  const dump = await page.evaluate(() => {
    const nodes = [];
    for (const el of document.querySelectorAll("button, [role='button'], a, svg, mat-icon, i")) {
      const label = (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").trim();
      if (/edit|pencil|create/i.test(label) || /edit|pencil/i.test(el.outerHTML.slice(0, 200))) {
        const r = el.getBoundingClientRect();
        if (r.width && r.height) nodes.push({ tag: el.tagName, label: label.slice(0, 80), cls: el.className?.toString?.().slice(0, 80), x: r.x, y: r.y });
      }
    }
    // Also find the row containing 1X1001 and list its buttons
    const textNode = [...document.querySelectorAll("*")].find((el) => el.children.length === 0 && el.textContent?.trim() === "1X1001");
    let row = textNode;
    for (let i = 0; i < 6 && row; i++) row = row.parentElement;
    const rowHtml = row ? row.innerHTML.slice(0, 1500) : null;
    return { nodes: nodes.slice(0, 40), rowHtml };
  });
  console.log(JSON.stringify(dump, null, 2));
  fs.writeFileSync(path.join(OUT, "probe-dom.json"), JSON.stringify({ apiHits, dump }, null, 2));

  // Click any edit-looking control near the row
  const editBtn = page.getByRole("button", { name: /edit details|edit/i }).first();
  if (await editBtn.isVisible().catch(() => false)) {
    await editBtn.click();
  } else {
    // try clicking pencil icon inside hovered row via JS
    await page.evaluate(() => {
      const textNode = [...document.querySelectorAll("*")].find((el) => el.children.length === 0 && el.textContent?.trim() === "1X1001");
      let row = textNode;
      for (let i = 0; i < 8 && row; i++) {
        const btn = row.querySelector("button, [role='button'], mat-icon, .mat-icon");
        if (btn) {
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
  for (const h of apiHits.slice(0, 20)) console.log(h.status, h.url.slice(0, 140), h.sample.slice(0, 120));

  await context.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
