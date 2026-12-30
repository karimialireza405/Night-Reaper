import { playDev } from "./harness.mjs";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

await playDev(
  { width: 854, height: 480, quality: 0 },
  async ({ page, step }) => {
    const cdp = await page.context().newCDPSession(page);
    const garbageCollect = () => cdp.send("HeapProfiler.collectGarbage");
    const environment = await page.evaluate(() => {
      document.querySelector("#adaptive").click();
      const gl = window.simulation.sensor.renderer.getContext();
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        browser: navigator.userAgent,
        device: ext
          ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER),
        viewport: [innerWidth, innerHeight],
        buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        preset: "Low",
        mode: "WHOT",
      };
    });
    const samples = [];
    async function measure(phase, n) {
      await garbageCollect();
      const result = await page.evaluate(
        ([phase, n]) => {
          const {
              sensor: { renderer: r },
              fx,
            } = window.simulation,
            gl = r.getContext();
          const p = new Uint8Array(4);
          const sync = () =>
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
          sync();
          let draws = 0,
            triangles = 0,
            particles = 0,
            debris = 0;
          const start = performance.now();
          for (let f = 0; f < n; f++) {
            window.advance(1, 1000 / 60);
            sync();
            if (gl.isContextLost()) throw Error("WebGL context lost");
            draws += r.info.render.calls;
            triangles += r.info.render.triangles;
            particles = Math.max(particles, fx.stats.particles);
            debris = Math.max(debris, fx.stats.debris);
          }
          const elapsedMs = performance.now() - start;
          return {
            phase,
            n,
            elapsedMs: Math.round(elapsedMs),
            fps: +((n * 1000) / elapsedMs).toFixed(2),
            draws: Math.round(draws / n),
            triangles: Math.round(triangles / n),
            particles,
            debris,
            ...r.info.memory,
            programs: r.info.programs.length,
          };
        },
        [phase, n],
      );
      await garbageCollect();
      result.heapMiB = +(
        await page.evaluate(() => performance.memory.usedJSHeapSize / 1048576)
      ).toFixed(2);
      console.log(JSON.stringify(result));
      assert(result.particles <= 1200 && result.debris <= 570);
      samples.push(result);
    }
    console.log(environment);
    await step(3, 17);
    await measure("idle", 10);
    await page.keyboard.press("3");
    await page.mouse.click(494, 146);
    await step(16);
    assert.equal(await page.locator("#sites").textContent(), "1 / 4");
    await measure("impact", 10);
    for (let i = 0; i < 3; i++) {
      // The setup is outside the timing window. Stress only the bounded effect
      // pools at the same camera pose, without mutating mission objectives.
      await page.evaluate(() => {
        const { fx } = window.simulation;
        for (let i = 0; i < 24; i++)
          fx.impact((i % 6) * 12 - 36, Math.floor(i / 6) * 13 - 55, i % 5, []);
      });
      await step(2, 50);
      await measure("overlap-" + (i + 1), 4);
    }
    await page.evaluate(() => {
      const { fx, sensor } = window.simulation;
      for (let i = 0; i < 550; i++) fx.update(0.1, sensor.camera, true, 0);
    });
    await measure("cooled", 4);
    const removed = await page.evaluate(() => {
      const { fx, sensor } = window.simulation,
        info = sensor.renderer.info.memory;
      const before = { ...info };
      fx.dispose();
      return {
        geometries: before.geometries - info.geometries,
        textures: before.textures - info.textures,
      };
    });
    assert.equal(removed.geometries, 3);
    assert(removed.textures >= 1);
    assert.equal(samples.at(-1).particles, 0);
    assert.equal(samples.at(-1).debris, 0);
    assert.equal(samples.at(-1).textures, samples[2].textures);
    assert.equal(samples.at(-1).geometries, samples[2].geometries);
    console.log({ removed });
    await writeFile(
      "test-results/performance.json",
      JSON.stringify({ environment, samples, removed }, null, 2) + "\n",
    );
  },
);
