import { play } from "./harness.mjs";
import assert from "node:assert/strict";
await play(
  { width: 1366, height: 768, quality: 2, syncFrames: true },
  async ({ page, step, shot }) => {
    const press = (key) => page.keyboard.press(key);
    await shot("inferno");
    for (const name of ["negative", "night", "outpost"]) {
      await press("v");
      await step();
      await shot(name);
    }
    await press("3");
    await page.mouse.click(791, 235);
    await step(10);
    await shot("arc");
    for (
      let i = 0;
      i < 20 && (await page.locator("#sites").textContent()) === "0 / 4";
      i++
    )
      await step(1, 40);
    assert.equal(await page.locator("#sites").textContent(), "1 / 4");
    await shot("flash");
    for (const [frames, name] of [
      [3, "fireball"],
      [4, "expansion"],
      [6, "smoke"],
      [7, "secondary"],
    ]) {
      await step(frames, 50);
      await shot(name);
    }
    await press("v");
    await step(1, 30);
    await shot("thermal-impact");
    await step(11);
    await step(11);
    await shot("collapse");
    for (let i = 0; i < 3; i++) await press("v");
    await step();
    await shot("ruins");
    await press("5");
    await press("g");
    await page.mouse.click(457, 382);
    await step(11);
    await shot("chase");
    await step(11);
    await step(2);
    assert(await page.locator("#tracking").isHidden());
    await shot("ember");
    await press("v");
    await step();
    await shot("heat");
  },
);
