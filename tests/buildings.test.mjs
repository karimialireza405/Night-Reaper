import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene } from "three";
import { buildings } from "../src/buildings.ts";
import { Mission } from "../src/mission.ts";
import { blockCenter, regions } from "../src/regions.ts";

test("five distinct regions each contain four developed blocks", () => {
  const base = buildings(new Scene());
  assert.deepEqual(
    new Set(regions.map(({ x, z }) => [x, z])),
    new Set([
      [0, 0],
      [-420, -300],
      [420, -300],
      [-420, 300],
      [420, 300],
    ]),
  );
  const centers = Array.from({ length: 20 }, (_, i) =>
    blockCenter(i % 5, Math.floor(i / 5)),
  );
  for (const region of regions) {
    const local = centers.filter(
      (c) => Math.abs(c.x - region.x) < 200 && Math.abs(c.z - region.z) < 150,
    );
    assert.equal(local.length, 4, region.name);
  }
  const assigned = new Set();
  for (const center of centers) {
    const sites = base.filter(
      (site) =>
        Math.abs(site.x - center.x) < 48 && Math.abs(site.z - center.z) < 45,
    );
    assert.equal(sites.length, 4);
    for (const site of sites) assigned.add(site);
  }
  assert.equal(assigned.size, 80);
  const { sites } = new Mission(base);
  assert.equal(sites.length, 4);
  for (const [i, { obj: a }] of sites.entries())
    for (const { obj: b } of sites.slice(i + 1))
      assert(
        Math.hypot(a.x - b.x, a.z - b.z) > 300,
        "marked sites should require travel",
      );
});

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

function localBoxes(scene, site) {
  const mesh = scene.children[0],
    pieces = [];
  for (let i = 0; i < mesh.count; i++) {
    const m = mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    if (
      Math.abs(m[12] - site.x) > site.w / 2 + 0.5 ||
      Math.abs(m[14] - site.z) > site.d / 2 + 0.5
    )
      continue;
    pieces.push(m);
  }
  return pieces;
}

test("a breached command roof leaves an opening and retains part of the shell", () => {
  const scene = new Scene(),
    base = buildings(scene);
  const post = base.find((site) => site.kind === "Command");
  const panels = () =>
    localBoxes(scene, post).filter((m) => Math.abs(m[13] - 11.76) < 0.01);
  assert.equal(panels().length, 12);
  post.damage(0.43, post.x, post.z);
  post.update(3, () => {});
  assert.equal(post.damageStage, 2);
  assert(panels().length > 0 && panels().length < 12);
  assert(
    panels().every((m) => Math.abs(m[12] - post.x) > 3),
    "Central roof removed",
  );
  post.damage(0.82, post.x, post.z);
  post.update(3, () => {});
  assert.equal(post.damageStage, 3);
  assert.equal(panels().length, 0);
  const pieces = localBoxes(scene, post);
  assert(
    pieces.some((m) => m[5] > 6),
    "Standing walls remain",
  );
  assert(
    pieces.every((m) => m[13] < 8),
    "No unsupported equipment hanging above roof",
  );
  post.destroy();
  post.update(4, () => {});
  assert.equal(post.damageStage, 5);
  for (const m of localBoxes(scene, post)) {
    const minY =
      m[13] - 0.5 * (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9]));
    assert(minY >= -0.04, "Rotated slabs should rest above the ground");
  }
});

test("tower frames rotate at their footings, raise dust at contact, and then sleep", () => {
  const scene = new Scene(),
    base = buildings(scene);
  for (const name of ["Relay", "Control tower"]) {
    const site = base.find((s) => s.kind === name);
    const beacon = scene.children.at(-1);
    let offset = -1;
    for (let i = 0; i < beacon.count; i++) {
      const m = beacon.instanceMatrix.array;
      if (Math.hypot(m[16 * i + 12] - site.x, m[16 * i + 14] - site.z) < 4)
        offset = 16 * i;
    }
    assert(offset >= 0);
    const m = beacon.instanceMatrix.array;
    const start = m[offset + 13],
      direction = name === "Relay" ? 1 : -1;
    const dust = [];
    const step = (dt) =>
      site.update(dt, (x, z, size) => dust.push({ x, z, size }));
    site.destroy();
    step(0.8);
    assert(m[offset + 13] < start && m[offset + 13] > start * 0.6);
    assert((m[offset + 14] - site.z) * direction > 3);
    const before = dust.length;
    step(2);
    assert(m[offset + 13] < start * 0.4);
    assert(
      dust.slice(before).some((p) => (p.z - site.z) * direction > site.h * 0.7),
    );
    assert.equal(site.damageStage, 5);
    assert.equal(step(0.25), false);
  }
});
