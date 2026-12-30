import { playDev } from "./harness.mjs";
import assert from "node:assert/strict";
// Frame a parked tank and a group of walkers in the development scene.
// Only camera focus is assigned. Zoom, optics and movement run normally.
await playDev(
  { width: 1024, height: 576, quality: 2, syncFrames: true },
  async ({ page, step, shot }) => {
    const press = (k) => page.keyboard.press(k);
    for (let i = 0; i < 3; i++) await press("v");
    for (let i = 0; i < 11; i++) await press("=");
    await page.mouse.move(800, 330);
    await page.evaluate(() => {
      const { sensor } = window.simulation,
        draw = sensor.draw;
      sensor.draw = () => {};
      try {
        window.advance(9, 100);
      } finally {
        sensor.draw = draw;
      }
    });
    for (const kind of ["tank", "troop", "apc"]) {
      await page.evaluate((kind) => {
        const { game, focus } = window.simulation;
        const distance = ({ obj }) => Math.hypot(obj.x, obj.z + 20);
        const { obj } = game.targets
          .filter(
            (t) =>
              t.obj.kind === kind && (kind !== "tank" || t.obj.speed === 0),
          )
          .sort((a, b) => distance(a) - distance(b))[0];
        focus.set(obj.x - 1.6, 0, obj.z - 2.1);
      }, kind);
      await step();
      assert.equal(await page.locator("#zoom b").textContent(), "30.0×");
      await shot("detail-" + kind);
      if (kind === "troop") {
        await step(3);
        await shot("detail-stride");
      }
    }
  },
);
