import { chromium } from "playwright-core";
import { readFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  await mkdir("test-results", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 854, height: 480 },
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.setContent(await readFile("dist/index.html", "utf8"));
  await page.waitForSelector("#load", { state: "hidden", timeout: 60000 });
  await page.locator("#pause").tap();
  await page.selectOption("#quality", { label: "Low" });
  await page.selectOption("#display", { label: "Classic" });
  await page.locator("#resume").tap();
  await page.waitForSelector("body.classic #tactical");
  await page.screenshot({ path: "test-results/classic.png" });
  await page.locator("#guns button").last().tap();
  // The command post starts near (56%, 33.5%) of the landscape viewport.
  await page.touchscreen.tap(480, 161);
  await page.waitForFunction(
    () => document.querySelector("#sites").textContent === "1 / 4",
    undefined,
    { timeout: 60000 },
  );
  await page.screenshot({ path: "test-results/classic-impact.png" });
  await page.mouse.move(400, 200);
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(
    () => parseFloat(document.querySelector("#zoom b").textContent) > 2.1,
  );
  await page.locator("#tactical").tap();
  await page.locator("#map").tap();
  await page.locator("#vision").tap();
  await page.waitForFunction(
    () => document.querySelector("#vision span").textContent === "BHOT",
  );
  await page.screenshot({ path: "test-results/touch.png" });
  assert.deepEqual(errors, []);
  console.log("Touch, site destruction, wheel zoom, map, sensor OK");
} finally {
  await browser.close();
}
