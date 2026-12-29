import { chromium } from "playwright-core";
import { readFile, mkdir } from "node:fs/promises";
import { strict as assert } from "node:assert";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader",
  ],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(err);
    console.error(err);
  });
  page.on("console", (e) => {
    if (e.type() === "error") {
      errors.push(e.text());
      console.error(e.text());
    }
  });
  await mkdir("test-results", { recursive: true });
  const shot = async (n) => {
    await page.screenshot({
      path: "test-results/" + n + ".png",
      timeout: 45000,
    });
    console.log(n);
  };
  await page.setContent(await readFile("dist/index.html", "utf8"));
  await page.waitForSelector("#load", { state: "hidden", timeout: 45000 });
  await page.evaluate(() => document.fonts.ready);
  await shot("thermal");
  await page.keyboard.press("c");
  await page.waitForSelector("body.classic #tactical");
  await shot("classic-hd");
  await page.keyboard.press("c");
  await page.keyboard.press("3");
  await page.mouse.click(683, 384);
  await page.waitForFunction(
    () => document.querySelector("#guns .active em")?.textContent === "011",
  );
  await page.waitForFunction(
    () => document.querySelector("#clock").textContent !== "04:00",
  );
  await shot("impact");
  assert(Number(await page.locator("#points").textContent()) > 0);
  await page.keyboard.press("v");
  await page.waitForFunction(
    () => document.querySelector("#vision span").textContent === "BHOT",
  );
  await page.keyboard.press("v");
  await page.waitForFunction(
    () => document.querySelector("#vision span").textContent === "DAY",
  );
  await shot("day");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#dialog");
  await shot("pause");
  await page.selectOption("#quality", { label: "Low" });
  await page.click("#resume");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("portrait");
  await page.setViewportSize({ width: 844, height: 390 });
  await shot("landscape");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
