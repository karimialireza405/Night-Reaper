import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene } from "three";
import { buildings } from "../src/buildings.ts";
import { Mission } from "../src/mission.ts";

function snapshot(scene) {
  return scene.children.map((mesh) =>
    mesh.instanceMatrix.array.slice(0, mesh.count * 16),
  );
}

test("mission damage breaks panels and settles in persistent ruins", () => {
  const scene = new Scene();
  const base = buildings(scene);
  const post = base.find((site) => site.kind === "Command");
  const mission = new Mission([post]);
  const dust = [];
  const step = (dt) => post.update(dt, (...args) => dust.push(args));
  assert.equal(base.length, 80);
  assert.equal(post.damageStage, 0);
  const before = snapshot(scene);
  mission.impact(post.x, post.z, 0);
  assert.equal(post.damageStage, 1);
  assert.notDeepEqual(snapshot(scene), before, "Nearest panes shatter");
  mission.impact(post.x, post.z, 1);
  assert.equal(post.damageStage, 2);
  const broken = snapshot(scene);
  step(0.49);
  assert.notDeepEqual(
    snapshot(scene),
    broken,
    "Roof bays should rotate and fall",
  );
  mission.impact(post.x, post.z, 0);
  assert.equal(post.damageStage, 3);
  assert.equal(mission.sitesDown, 0);
  mission.impact(post.x, post.z, 1);
  assert.equal(mission.sitesDown, 1);
  assert.equal(post.damageStage, 4);
  for (let i = 0; i < 60; i++) step(0.05);
  assert.equal(post.damageStage, 5);
  assert(dust.length > 4);
  assert(dust.every((p) => p.every(Number.isFinite) && p[2] > 0));
  const settled = snapshot(scene);
  post.destroy();
  assert.equal(step(1), false);
  assert.deepEqual(snapshot(scene), settled);
});

test("simultaneous collapses share a bounded budget and leave finite instance batches", () => {
  const scene = new Scene(),
    base = buildings(scene);
  for (const site of base) site.destroy();
  const slots = scene.children.map((m) => m.instanceMatrix.count);
  const update = (dt) => base.forEach((site) => site.update(dt, () => {}));
  update(0.43);
  const initial = snapshot(scene);
  update(0.03);
  const moving = snapshot(scene).reduce((total, buffer, k) => {
    for (let i = 0; i < buffer.length; i += 16) {
      if (buffer[i + 13] !== initial[k][i + 13]) total++;
    }
    return total;
  }, 0);
  assert(moving > 0 && moving <= 512);
  for (let i = 0; i < 40; i++) update(0.1);
  assert(base.every((site) => site.damageStage === 5));
  assert(scene.children.every((m, i) => m.count >= 0 && m.count <= slots[i]));
  assert(snapshot(scene).every((buf) => buf.every(Number.isFinite)));
  assert(
    scene.children[0].count > base.length * 20,
    "Persistent ruins survive the physics cap",
  );
});

test("pressurised cap rises while the reflector detaches and falls", () => {
  const scene = new Scene(),
    base = buildings(scene);
  const fuel = base.find((site) => site.kind === "Fuel tank");
  const radar = base.find((site) => site.kind === "Radar");
  const cylinders = scene.children.find(
    (mesh) => mesh.geometry.parameters.radialSegments === 24,
  );
  const reflectors = scene.children.find(
    (mesh) => mesh.geometry.type === "LatheGeometry",
  );
  function localPeak(mesh, site) {
    let high = -Infinity;
    for (let i = 0; i < mesh.count; i++) {
      const m = mesh.instanceMatrix.array;
      const dx = m[i * 16 + 12] - site.x,
        dz = m[i * 16 + 14] - site.z;
      if (Math.hypot(dx, dz) < site.w) high = Math.max(high, m[i * 16 + 13]);
    }
    assert(Number.isFinite(high), "Part still present near collapse site");
    return high;
  }
  const cap = localPeak(cylinders, fuel);
  const dish = localPeak(reflectors, radar);
  fuel.destroy();
  radar.destroy();
  for (const site of [fuel, radar]) site.update(0.5, () => {});
  assert(localPeak(cylinders, fuel) > cap + 1);
  assert(localPeak(reflectors, radar) < dish - 1);
  for (const site of [fuel, radar]) site.update(3, () => {});
  assert(localPeak(cylinders, fuel) < cap * 0.5);
  assert(localPeak(reflectors, radar) < dish * 0.5);
});
