import { playDev } from "./harness.mjs";
import assert from "node:assert/strict";

await playDev({ width: 720, height: 405 }, async ({ page, step, shot }) => {
  const press = (k) => page.keyboard.press(k);
  const state = () =>
    page.evaluate(() => {
      const { game: g, flight: f, fx, sensor: s, audio: a } = window.simulation;
      const missile = f.active.find((x) => x.gun >= 3);
      return {
        ammo: g.guns.map((x) => x.ammo),
        t: g.remaining,
        stage: g.sites[0].obj.damageStage,
        score: g.score,
        follow: document.body.classList.contains("following"),
        fov: s.camera.fov,
        active: f.active.length,
        muzzle: f.muzzle,
        kick: fx.kick,
        stats: fx.stats,
        aim: missile?.end.x,
        lock: missile?.lock?.obj.kind,
        pos: missile?.position.toArray(),
        moving: g.targets.filter(
          (t) => t.obj.kind === "troop" && !t.obj.dead && t.obj.speed > 0.1,
        ).length,
        fleeing: g.targets.filter((t) => t.obj.flee > 0 && !t.obj.dead).length,
        mode: s.mode,
        q: s.quality,
        muted: a.muted,
        volume: a.volume,
        free: g.freePlay,
      };
    });
  // Fast forward simulated time between assertions while drawing the last
  // frame. The timing benchmark and production tests draw every frame.
  const advance = async (n = 1) =>
    page.evaluate((n) => {
      const s = window.simulation.sensor,
        draw = s.draw;
      s.draw = () => {};
      try {
        window.advance(n - 1, 100);
      } finally {
        s.draw = draw;
      }
      window.advance(1, 100);
    }, n);
  async function aim(kind, moving = false) {
    await page.evaluate(
      ([kind, moving]) => {
        const { game, focus } = window.simulation;
        const t = game.targets.find(
          (t) =>
            t.hp > 0 &&
            t.obj.kind === kind &&
            (!moving || t.obj.speed > 1) &&
            (kind !== "tank" ||
              (t.obj.speed === 0 &&
                game.targets.some(
                  (other) =>
                    other.hp &&
                    other.obj.kind === "troop" &&
                    Math.hypot(other.obj.x - t.obj.x, other.obj.z - t.obj.z) <
                      55,
                ))),
        );
        if (!t) throw Error("missing " + kind);
        window.testTarget = t;
        focus.set(t.obj.x, 0, t.obj.z);
      },
      [kind, moving],
    );
    await step();
    const [x, y] = await page.evaluate(() => {
      const camera = window.simulation.sensor.camera,
        o = window.testTarget.obj;
      const p = camera.position
        .clone()
        .set(o.x, o.h ?? 1.7, o.z)
        .project(camera);
      return [((p.x + 1) * innerWidth) / 2, ((1 - p.y) * innerHeight) / 2];
    });
    assert.equal(
      await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y).id,
        [x, y],
      ),
      "world",
    );
    await page.mouse.click(x, y);
  }
  async function dead() {
    return page.evaluate(() => window.testTarget.hp === 0);
  }
  const counts = await page.evaluate(() => {
    const { game, base } = window.simulation;
    return [
      base.length,
      ...["troop", "tank", "truck", "apc"].map(
        (k) => game.targets.filter((t) => t.obj.kind === k).length,
      ),
    ];
  });
  assert.deepEqual(counts, [80, 2000, 200, 100, 12]);
  // Visit a distant objective through the same map used by touch players.
  await press("Tab");
  await step();
  const map = page.locator("#map canvas");
  const rect = await map.boundingBox();
  await shot("district-map");
  await page.mouse.click(
    rect.x + rect.width * 0.796,
    rect.y + rect.height * 0.218,
  );
  await step();
  const here = await page.evaluate(() => window.simulation.focus.toArray());
  assert(Math.abs(here[0] - 420) < 8 && Math.abs(here[2] + 300) < 8);
  assert(await map.isHidden());
  await shot("relay-sector");
  await advance(5);
  assert((await state()).moving > 200);
  assert.equal((await state()).stage, 0);
  for (const [i, key] of ["1", "2", "1", "2"].entries()) {
    await press(key);
    await aim("Command");
    await step();
    assert.equal((await state()).stage, i);
    await advance(2);
    assert((await state()).kick > 0 && (await state()).muzzle > 0);
    await advance(11);
    assert.equal((await state()).stage, i + 1);
  }
  await advance(28);
  assert.equal((await state()).stage, 5);
  console.log("Population, recoil, motion and six damage stages OK");
  await press("1");
  await page.keyboard.down("Space");
  await advance(8);
  await page.keyboard.up("Space");
  assert.equal((await state()).ammo[0], 170);
  await press("r");
  await advance(25);
  assert.equal((await state()).ammo[0], 180);
  await press("3");
  await aim("tank");
  await advance(17);
  assert(await dead());
  assert((await state()).fleeing > 0);
  await press("4");
  await press("g");
  await aim("truck", true);
  await step();
  const a = await state();
  assert(a.follow && a.lock === "truck" && a.fov > 40);
  await advance(8);
  const b = await state();
  assert.notDeepEqual(a.pos, b.pos);
  assert.notEqual(a.aim, b.aim);
  assert(
    await page.evaluate(() =>
      window.simulation.fx.puffs.some((p) => p.kind === 3),
    ),
  );
  await press("p");
  await step(2);
  assert.deepEqual((await state()).pos, b.pos);
  await press("Escape");
  await advance(11);
  const c = await state();
  assert(!c.follow && c.fov < 25 && (await dead()) && c.score > b.score);
  await press("5");
  await aim("apc");
  await advance(6);
  assert((await state()).follow);
  await press("g");
  await step();
  assert(!(await state()).follow);
  await press("g");
  await step();
  assert((await state()).follow);
  await advance(16);
  const d = await state();
  assert(!d.follow && (await dead()) && d.score > c.score);
  assert(d.stats.fires >= 2 && d.stats.particles > 10);
  console.log(
    "Rapid fire, reload, scatter, vehicles, tracking, two camera exits, simultaneous fires OK",
  );
  await press("3");
  await aim("Fuel tank");
  await advance(17);
  assert(await dead());
  assert((await state()).stats.queued > 0);
  await advance(19);
  for (const kind of ["Radar", "Relay"]) {
    // Pressing a selected weapon a second time requests a reload.
    await aim(kind);
    await advance(17);
    assert(await dead());
    await advance(23);
    assert.equal(
      await page.evaluate(() => window.testTarget.obj.damageStage),
      5,
    );
  }
  console.log("Fuel, dish and mast impacts OK");
  await press("m");
  assert((await state()).muted);
  await press("m");
  assert(!(await state()).muted);
  await press("Escape");
  const frozen = (await state()).t;
  await page.locator("#volume").fill("23");
  assert.equal((await state()).volume, 0.23);
  await step();
  assert.equal((await state()).t, frozen);
  await press("Escape");
  for (const [i, q] of [
    "Low",
    "Medium",
    "High",
    "Ultra",
    "Cinematic",
    "Low",
  ].entries()) {
    await press("Escape");
    await page.selectOption("#quality", { label: q });
    await press("Escape");
    await step();
    assert.equal((await state()).q, i % 5);
  }
  await press("i");
  await advance(12);
  assert.match(
    await page.locator("#stats").textContent(),
    /FPS.*draws.*tris.*FX/,
  );
  await press("i");
  for (let i = 0; i < 7; i++) await press("-");
  await advance(9);
  assert.equal(await page.locator("#zoom b").textContent(), "1.0×");
  await page.mouse.move(380, 205);
  await page.mouse.wheel(0, -100);
  await page.waitForTimeout(100);
  await step();
  assert(parseFloat(await page.locator("#zoom b").textContent()) > 1);
  for (let i = 0; i < 16; i++) await press("=");
  await advance(10);
  assert.equal(await page.locator("#zoom b").textContent(), "30.0×");
  console.log("Sound, presets, performance display and full zoom range OK");
  await page.evaluate(() => (window.simulation.game.remaining = 0.04));
  await step();
  assert.equal(await page.locator("h2").textContent(), "TIME EXPIRED");
  await page.locator("#resume").click({ force: true });
  await step();
  assert((await state()).free);
  await press("Escape");
  await Promise.all([
    page.waitForNavigation(),
    page.locator("#restart").click({ force: true }),
  ]);
  await step();
  assert.equal((await state()).score, 0);
  assert(!(await state()).free);
  // Seed the last objective through Mission's own damage path, then complete it via a real shot.
  await page.evaluate(() => {
    const { game: g } = window.simulation;
    for (const t of g.sites.slice(1)) g.impact(t.obj.x, t.obj.z, 2);
    for (const t of g.targets) {
      if (g.armor >= 20) break;
      if (t.hp && t.obj.kind === "tank" && Math.abs(t.obj.x) > 70)
        g.impact(t.obj.x, t.obj.z, 2);
    }
    if (g.sitesDown !== 3 || g.armor < 20 || g.won)
      throw Error("Victory setup failed");
  });
  await press("5");
  await press("g");
  await aim("Command");
  await advance(24);
  assert.equal(await page.locator("h2").textContent(), "MISSION COMPLETE");
  assert(!(await state()).follow);
  await page.locator("#resume").click({ force: true });
  await step();
  assert.equal(await page.locator("#clock").textContent(), "FREE");
  await press("1");
  await press("Space");
  await step();
  assert.equal((await state()).ammo[0], 179);
  console.log(
    "Timeout, restart, victory during follow and both Free Play paths OK",
  );
  // A resize clears the drawing buffer. The last operation in every
  // adaptive frame must be a draw, including frames that change scale.
  const resized = await page.evaluate(() => {
    const { sensor } = window.simulation;
    const { resize, draw } = sensor;
    let last = "",
      changes = 0;
    sensor.resize = function (...args) {
      changes++;
      last = "resize";
      return resize.apply(this, args);
    };
    sensor.draw = function (...args) {
      last = "draw";
      return draw.apply(this, args);
    };
    try {
      for (let i = 0; i < 24; i++) {
        last = "";
        window.advance(1, 100);
        if (last !== "draw")
          throw Error("Adaptive resolution cleared a rendered frame");
      }
      return changes;
    } finally {
      sensor.resize = resize;
      sensor.draw = draw;
    }
  });
  assert(resized > 0);
  console.log("Adaptive resolution redraw OK");
});
