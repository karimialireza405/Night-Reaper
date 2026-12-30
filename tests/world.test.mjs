import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene, PerspectiveCamera } from "three";
import { units, setThermal } from "../src/units.ts";
test("outpost population, mobile units, render culling and wreck persistence", () => {
  const scene = new Scene();
  const army = units(scene);
  for (const [kind, count] of Object.entries({
    troop: 2000,
    tank: 200,
    truck: 100,
    apc: 12,
  }))
    assert.equal(army.items.filter((u) => u.kind === kind).length, count);
  const tank = army.items.find((u) => u.kind === "tank");
  const start = [tank.x, tank.z];
  army.alarm();
  army.update(0.1, 1);
  assert.notDeepEqual([tank.x, tank.z], start);
  setThermal(true);
  assert(scene.getObjectByName("Armor").material.emissive.r > 0);
  const camera = new PerspectiveCamera(35, 1, 1, 2000);
  camera.position.set(0, 200, 250);
  camera.lookAt(0, 0, 0);
  army.update(0.05, 1.05, camera, 0);
  assert(scene.getObjectByName("Armor").count < 200);
  tank.destroy();
  tank.destroy();
  army.update(1, 2.05);
  assert.equal(scene.getObjectByName("Armor").count, 199);
  assert.equal(scene.getObjectByName("Wrecks").count, 1);
});

test("nearby squads scatter at different times and avoid walls while off screen", () => {
  const wall = { x: -192, z: -106, w: 5, d: 8 };
  const scene = new Scene(),
    army = units(scene, [wall]);
  const troops = army.items.filter((u) => u.kind === "troop");
  const camera = new PerspectiveCamera(12, 1, 1, 2000);
  camera.position.set(200, 100, 200);
  camera.lookAt(200, 0, 100);
  const local = troops.filter(
    (p) => Math.abs(p.x - wall.x) < 18 && Math.abs(p.z - wall.z) < 9,
  );
  assert(local.length > 15);
  const starts = local.map((p) => [p.x, p.z]);
  const range = (x, z) => Math.hypot(x - wall.x, z - wall.z);
  army.react(wall.x, wall.z, 12);
  assert(local.every((p) => p.flee > 0 && p.delay > 0));
  assert.equal(troops.at(-1).flee, 0);
  army.update(0.2, 0.2, camera);
  assert(local.some((p) => p.delay === 0) && local.some((p) => p.delay > 0));
  for (let i = 3; i <= 20; i++) {
    army.update(0.1, i / 10, camera);
    for (const p of local) {
      assert.equal(p.index, -1);
      assert(
        Math.abs(p.x - wall.x) >= wall.w / 2 ||
          Math.abs(p.z - wall.z) >= wall.d / 2,
      );
    }
  }
  const escaped = local.filter(
    (p, i) => range(p.x, p.z) > range(...starts[i]) + 2.5,
  );
  assert(escaped.length > local.length * 0.7);
  for (const a of local)
    for (const b of local)
      if (a !== b) assert(Math.hypot(a.x - b.x, a.z - b.z) > 0.55);
});

test("distance-driven gait and wheel rotation, detailed LOD, cooling truck wrecks", () => {
  const scene = new Scene(),
    army = units(scene);
  const wheels = scene.getObjectByName("Running gear"),
    arms = scene.getObjectByName("Arms");
  const firstRotation = wheels.instanceMatrix.array[5],
    firstArm = arms.instanceMatrix.array.slice(0, 16);
  assert.equal(arms.count, 4000);
  assert.equal(scene.getObjectByName("Track links").count, 200 * 84);
  army.update(0.16, 0.16);
  assert.notEqual(wheels.instanceMatrix.array[5], firstRotation);
  assert.notDeepEqual(arms.instanceMatrix.array.slice(0, 16), firstArm);
  const camera = new PerspectiveCamera(48, 1, 1, 2000);
  camera.position.set(0, 185, 268);
  camera.lookAt(0, 0, 0);
  army.update(0.05, 0.21, camera, 0);
  assert.equal(arms.count, 0);
  assert(scene.getObjectByName("Gait").count > 0);
  const truck = army.items.find((u) => u.kind === "truck");
  const start = [truck.x, truck.z];
  truck.destroy();
  truck.destroy();
  const wrecks = scene.getObjectByName("Truck hulks");
  const heat = wrecks.geometry.getAttribute("residual");
  assert.equal(heat.getX(0), 1);
  army.update(0.1, 0.31, camera);
  assert(heat.getX(0) < 1 && heat.getX(0) > 0);
  army.update(0.1, 81, camera);
  assert.equal(heat.getX(0), 0);
  assert.equal(wrecks.count, 1);
  assert.deepEqual([truck.x, truck.z], start);
});

test("convoy brakes behind a disabled vehicle in the narrow lane and passes on wider roads", () => {
  const army = units(new Scene());
  const moving = army.items.filter((x) => x.kind !== "troop" && x.speed > 0);
  const narrow = moving.filter((c) => Math.abs(c.z) < 5 && Math.abs(c.x) < 107);
  const open = moving.filter((c) => c.z < -180 && c.x < 130 && c.x > -130);
  const ahead = narrow[1],
    follower = narrow[0],
    passer = open[0],
    wreck = open[1];
  ahead.destroy();
  wreck.destroy();
  army.alarm();
  const camera = new PerspectiveCamera(50, 1, 1, 2000);
  let lateral = 0;
  for (let i = 1; i <= 100; i++) {
    army.update(0.1, i / 10, camera, 0);
    lateral = Math.max(lateral, Math.abs(passer.offset));
    assert(Math.hypot(ahead.x - follower.x, ahead.z - follower.z) > 9);
  }
  assert(follower.speed < 0.1);
  assert(lateral > 4 && passer.distance > wreck.distance);
});
