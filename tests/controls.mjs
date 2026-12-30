import { play } from "./harness.mjs";
import assert from "node:assert/strict";
await play(
  { width: 844, height: 390, hasTouch: true },
  async ({ page, step, shot }) => {
    const label = (selector) => page.locator(selector).textContent();
    // Use real touch events. Check the centre of each tap target is unobstructed.
    async function tap(selector) {
      const p = await page.locator(selector).evaluate((el) => {
        const r = el.getBoundingClientRect(),
          x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        if (!el.contains(document.elementFromPoint(x, y)))
          throw Error(el.outerHTML.slice(0, 100) + " blocked");
        return { x, y };
      });
      await page.touchscreen.tap(p.x, p.y);
    }
    assert.equal(await page.locator("#guns button").count(), 5);
    assert.equal(
      await page.evaluate(() => typeof window.simulation),
      "undefined",
    );
    await shot("touch-landscape");
    for (const [i, name] of ["25", "40", "105", "WISP", "EMBER"].entries()) {
      await tap("#guns button:nth-child(" + (i + 1) + ")");
      await step();
      assert.equal(await label("#guns .active b"), name);
    }
    await tap("#guns button:nth-child(3)");
    // Centre of the marked command roof at this aspect ratio.
    await page.touchscreen.tap(477, 120);
    await step(8);
    assert.equal(await label("#sites"), "0 / 4");
    await step(9);
    assert.equal(await label("#sites"), "1 / 4");
    assert.equal(await label("#guns .active em"), "011");
    await tap("#guns .active");
    await step();
    assert.match(await label("#guns .active em"), /s$/);
    await tap("#tactical");
    await step();
    await tap("#map");
    assert(await page.locator("#map").isHidden());
    await page.setViewportSize({ width: 390, height: 844 });
    await step();
    await tap("#vision");
    await step();
    assert.equal(await label("#vision span"), "BHOT");
    await tap("#plus");
    await step();
    assert(parseFloat(await label("#zoom b")) > 3.2);
    await tap("#minus");
    await step();
    await tap("#guns button:first-child");
    await tap("#touch");
    await step();
    assert.equal(await label("#guns .active em"), "179");
    await shot("touch-portrait");
    const client = await page.context().newCDPSession(page);
    for (const [type, x] of [
      ["touchStart", 180],
      ["touchMove", 265],
      ["touchEnd", 0],
    ])
      await client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: x ? [{ x, y: 350 }] : [],
      });
    await step();
    assert.equal(
      await label("#guns .active em"),
      "179",
      "a drag must not fire",
    );

    await tap("#pause");
    await shot("touch-pause");
    assert(await page.locator("#dialog").isVisible());
    await page.selectOption("#display", { label: "Modern" });
    await tap("#resume");
    await step();
    assert(!(await page.locator("body.classic").count()));
    await shot("touch-modern");
    await page.setViewportSize({ width: 844, height: 390 });
    await step();
    await tap("#touch");
    await step();
    assert.equal(await label("#guns .active em"), "178");
    await shot("touch-wide");
    console.log(
      "Touch HUD, all selectors, tap, drag, map, reload, orientation OK",
    );
  },
);
