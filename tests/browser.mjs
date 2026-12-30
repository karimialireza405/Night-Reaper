import { play } from "./harness.mjs";
import assert from "node:assert/strict";
await play({ width: 960, height: 540 }, async ({ page, step, shot }) => {
  const press = (key) => page.keyboard.press(key);
  const label = (selector) => page.locator(selector).textContent();
  assert(await page.locator("body.classic #tactical").isVisible());
  await shot("whot");
  for (const [name, file] of [
    ["BHOT", "bhot"],
    ["NVG", "nvg"],
    ["EO DAY", "day"],
  ]) {
    await press("v");
    await step();
    assert.equal(await label("#vision span"), name);
    await shot(file);
  }
  await press("3");
  await page.mouse.click(549, 200);
  await step();
  assert.equal(await label("#guns .active em"), "011");
  assert.equal(Number(await label("#points")), 0);
  await step(9);
  assert.equal(Number(await label("#points")), 0);
  await shot("in-flight");
  await step(7);
  console.log("score", await label("#points"), await label("#sites"));
  await shot("impact");
  assert(Number(await label("#points")) > 0);
  await press("c");
  await step(2);
  assert.equal(await label("#clock"), "03:59");
  await shot("modern");
  await press("r");
  await step();
  assert.match(await label("#guns .active em"), /s$/);
  await press("Escape");
  assert(await page.locator("#dialog").isVisible());
  await shot("pause");
  await page.selectOption("#quality", { label: "Medium" });
  await page.click("#resume");
  await page.setViewportSize({ width: 390, height: 844 });
  await step();
  await shot("portrait");
  await page.setViewportSize({ width: 844, height: 390 });
  await step();
  await shot("landscape");
});
