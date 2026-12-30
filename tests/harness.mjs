import { chromium } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";

// Serve the one file from memory, deny all subrequests, and use Chromium's
// offline mode. Works on managed browsers that restrict file://.
export async function play(options, exercise) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: [
      "--enable-unsafe-swiftshader",
      "--use-angle=swiftshader",
      "--enable-precise-memory-info",
    ],
  });
  try {
    const {
      devUrl,
      syncFrames = false,
      quality = 0,
      width = 854,
      height = 480,
      hasTouch = false,
    } = options;
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch,
      offline: !devUrl,
    });
    page.setDefaultTimeout(120000);
    const errors = [];
    function error(e) {
      errors.push(String(e));
      console.error(e);
    }
    page.on("pageerror", error);
    page.on("console", (m) => {
      if (m.type() === "error") error(m.text());
    });
    const html = devUrl ? "" : await readFile("dist/Night-Reaper.html", "utf8");
    await mkdir("test-results", { recursive: true });
    await page.route("**/*", (r) => {
      if (devUrl && r.request().url().startsWith(devUrl)) return r.continue();
      if (r.request().url() === "http://offline.test/Night-Reaper.html")
        return r.fulfill({ body: html, contentType: "text/html" });
      error("External request " + r.request().url());
      return r.abort();
    });
    // Advance one actual game frame at a time for repeatable impact timing
    // on both the software renderer and hardware GPU.
    await page.addInitScript((q) => {
      localStorage.setItem("nr-quality", String(q));
      const pending = [];
      window.requestAnimationFrame = (fn) => pending.push(fn);
      let t = 0;
      window.advance = (count, ms) => {
        for (let i = 0; i < count; i++) {
          t += ms;
          for (const fn of pending.splice(0)) fn(t);
        }
      };
    }, quality);
    const step = async (n = 1, ms = 100) =>
      page.evaluate(
        ([n, ms, sync]) => {
          window.advance(n, ms);
          if (sync) {
            const gl = document.querySelector("#world").getContext("webgl2");
            // Flush pending GPU commands before Chromium composites a capture.
            gl.readPixels(
              0,
              0,
              1,
              1,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              new Uint8Array(4),
            );
            if (gl.isContextLost()) throw Error("Lost WebGL context");
          }
        },
        [n, ms, syncFrames],
      );
    const shot = async (n) => {
      await page.screenshot({ path: "test-results/" + n + ".png" });
      console.log(n);
    };
    await page.goto(
      devUrl ? devUrl + "?qa" : "http://offline.test/Night-Reaper.html",
    );
    await step();
    assert.equal(await page.locator("#load").isHidden(), true);
    await page.evaluate(() => document.fonts.ready);
    await exercise({ page, step, shot });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

// Only integration tests can access a live simulation. The production tests
// above operate solely through input and visible UI in the standalone file.
export async function playDev(options, exercise) {
  const { createServer } = await import("vite");
  const server = await createServer({
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  try {
    await server.listen();
    const devUrl = "http://127.0.0.1:" + server.httpServer.address().port + "/";
    await play({ ...options, devUrl }, exercise);
  } finally {
    await server.close();
  }
}
