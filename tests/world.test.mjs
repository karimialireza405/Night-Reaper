import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene, PerspectiveCamera } from "three";
import { units, setThermal } from "../src/units.ts";
import { blockCenter, regions, clearings } from "../src/regions.ts";

test("each region has a garrison, parked armor and a moving convoy", () => {
  const army = units(new Scene());
  for (const [x, z] of clearings.flat()) {
    const detachment = army.items.filter(
      (u) => Math.hypot(u.x - x, u.z - z) < 40,
    );
    assert(detachment.some((u) => u.kind === "troop"));
    assert(detachment.some((u) => u.kind !== "troop" && u.speed === 0));
  }
  const nearest = (u) => {
    const distance = (r) => Math.hypot(u.x - r.x, u.z - r.z);
    return regions.reduce((a, b) => (distance(a) < distance(b) ? a : b));
  };
  for (const region of regions) {
    const local = army.items.filter((u) => nearest(u) === region);
    const troops = local.filter((u) => u.kind === "troop");
    const vehicles = local.filter((u) => u.kind !== "troop");
    assert(troops.length >= 300 && troops.length <= 500, region.name);
    assert(
      vehicles.some((u) => u.kind === "tank" && u.speed === 0),
      region.name,
    );
    assert(vehicles.filter((u) => u.speed > 0).length >= 5, region.name);
  }
});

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
  const { x, z } = blockCenter(0, 0);
  const wall = { x, z: z + 29, w: 5, d: 8 };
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

test("patrol routes, connected elbow joints, independent motion, and close-up LOD", () => {
  const scene = new Scene(),
    army = units(scene);
  const infantry = army.items.filter((u) => u.kind === "troop");
  assert.equal(new Set(infantry.map((u) => u.group)).size, 80);
  assert.equal(new Set(infantry.map((u) => u.group.route)).size, 3);
  const arms = scene.getObjectByName("Arms"),
    forearms = scene.getObjectByName("Forearms");
  assert.equal(forearms.count, 4000);
  function checkElbow(i) {
    const j = i * 16,
      up = arms.instanceMatrix.array,
      down = forearms.instanceMatrix.array;
    for (let k = 0; k < 3; k++) {
      const expected = up[j + 12 + k] - 0.314 * up[j + 4 + k];
      assert(Math.abs(down[j + 12 + k] - expected) < 0.00004);
    }
    const cosine =
      up[j + 4] * down[j + 4] +
      up[j + 5] * down[j + 5] +
      up[j + 6] * down[j + 6];
    assert(Number.isFinite(cosine));
    return cosine;
  }
  const resting = checkElbow(0);
  const who = infantry[0];
  army.react(who.x - 5, who.z - 5, 14);
  army.update(1.2, 1.2);
  assert(who.speed > 1);
  assert(checkElbow(0) < resting - 0.1);
  checkElbow(1);
  const camera = new PerspectiveCamera(12, 1.6, 1, 1600);
  camera.position.set(158, 185, 217);
  camera.lookAt(0, 0, -18);
  const gear = scene.getObjectByName("Running gear"),
    fine = gear.geometry;
  army.update(0.05, 1.25, camera, 2);
  assert(
    gear.count > 0 &&
      gear.geometry.attributes.position.count <
        fine.attributes.position.count / 3,
  );
  assert(forearms.count > 0 && forearms.count < 4000);
  camera.fov = 1.98;
  camera.updateProjectionMatrix();
  army.update(0.05, 1.3, camera, 2);
  assert.equal(fine, gear.geometry);
  camera.fov = 47;
  camera.updateProjectionMatrix();
  army.update(0.05, 1.35, camera, 2);
  assert.equal(forearms.count, 0);
});

test("moving and parked vehicles have different heat loads, surviving slot recycling", () => {
  const scene = new Scene(),
    army = units(scene);
  const hot = army.items.find((c) => c.kind === "tank" && c.speed > 0);
  const cold = army.items.find((c) => c.kind === "tank" && c.speed === 0);
  const heat = scene
    .getObjectByName("Engine decks")
    .geometry.getAttribute("engineLoad");
  const parkedLoad = heat.getX(cold.index);
  const slot = cold.index;
  assert(parkedLoad > 0 && heat.getX(hot.index) > parkedLoad);
  hot.destroy();
  army.update(0.1, 0.1);
  assert.equal(cold.index, slot - 1);
  assert.equal(heat.getX(cold.index), parkedLoad);
  const camera = new PerspectiveCamera(18, 1.77, 1, 1800);
  camera.position.set(158, 185, 217);
  camera.lookAt(0, 0, -18);
  army.update(0.1, 0.2, camera);
  const active = army.items.filter((c) => c.kind === "tank" && c.index >= 0);
  assert(active.length > 0 && active.length < 199);
  for (const c of active)
    assert(Math.abs(heat.getX(c.index) - c.warmth) < 1e-6);
});
