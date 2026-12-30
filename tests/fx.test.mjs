import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene, PerspectiveCamera, Matrix4, Vector3 } from "three";
import { Effects } from "../src/fx.ts";

function setup() {
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 1, 1800);
  camera.position.set(0, 120, 190);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const fx = new Effects(scene);
  return { scene, camera, fx };
}

test("all five bursts eject debris, adapt to quality, and leave persistent cooling scars", () => {
  const { scene, camera, fx } = setup();
  let first = 0;
  for (const quality of [0, 4]) {
    fx.update(0.01, camera, true, quality);
    for (let i = 0; i < 5; i++) fx.impact(i * 8, 0, i, []);
    const stats = fx.stats;
    assert(stats.particles > 0 && stats.debris > 0);
    if (quality === 0) first = stats.particles;
    else assert(stats.particles > first);
    assert.equal(stats.queued, 2);
    assert(fx.flash > 0 && fx.kick > 0);
    for (let n = 0; n < 120; n++) fx.update(0.1, camera, false, quality);
    assert(fx.flash < 0.001 && fx.kick < 0.001);
    assert.equal(fx.stats.particles, 0);
    assert.equal(fx.stats.debris, 0);
    assert.equal(fx.stats.queued, 0);
  }
  assert.equal(fx.stats.marks, 10);
  const scars = scene.getObjectByName("Cooling blast cavities");
  assert.equal(scars.material.uniforms.thermal.value, false);
  assert(
    scars.material.uniforms.seconds.value >
      scars.geometry.getAttribute("state").getX(9),
  );
  fx.dispose();
  assert.equal(scene.children.length, 0);
});

test("secondary blasts follow vehicle and building kills, smoke outlasts the burst", () => {
  const { scene, camera, fx } = setup();
  const dead = ["troop", "tank", "truck", "Command", "Fuel tank"].map(
    (kind, i) => ({
      obj: { x: i * 7, z: 0, kind, w: i > 2 ? 16 : undefined },
    }),
  );
  fx.impact(0, 0, 1, dead, 8);
  assert.equal(fx.stats.marks, 0);
  assert.equal(fx.stats.fires, 4);
  assert.equal(fx.stats.queued, 5);
  fx.ignite(7, 0, 3, 7);
  assert.equal(fx.stats.fires, 4);
  for (let i = 0; i < 100; i++) fx.update(0.1, camera, true);
  assert.equal(fx.stats.queued, 0);
  assert(fx.stats.particles > 0);
  assert(
    scene.children.some((light) => light.isPointLight && light.intensity > 1),
  );
  const cloud = scene.getObjectByName("Rolling flame and smoke");
  assert(cloud.count > 0);
  assert(cloud.instanceMatrix.array.every(Number.isFinite));
  for (let i = 0; i < 520; i++) fx.update(0.1, camera, true);
  assert.equal(fx.stats.particles, 0);
  assert.equal(fx.stats.fires, 0);
  fx.dispose();
});

test("exhaust drifts in the wind and the pools stay bounded under load", () => {
  const { scene, camera, fx } = setup();
  fx.trail(0, 12, 0, true);
  const cloud = scene.getObjectByName("Rolling flame and smoke");
  for (let i = 0; i < 20; i++) fx.update(0.1, camera, true);
  const pose = new Matrix4();
  const state = cloud.geometry.getAttribute("state");
  const trail = Array.from({ length: cloud.count }, (_, i) => i).find(
    (i) => state.getZ(i) === 3,
  );
  assert.notEqual(trail, undefined);
  cloud.getMatrixAt(trail, pose);
  const position = new Vector3().setFromMatrixPosition(pose);
  assert(position.x > 1 && position.y > 12);
  for (let i = 0; i < 220; i++) {
    fx.impact(0, 0, 4, []);
    fx.ignite(i, 0, 4, 20);
  }
  assert.deepEqual(fx.stats, {
    particles: 1200,
    debris: 570,
    fires: 32,
    marks: 192,
    queued: 64,
  });
  fx.update(0.1, camera, true);
  for (const batch of scene.children.filter((obj) => obj.isInstancedMesh)) {
    assert(batch.count <= batch.instanceMatrix.count);
    assert(batch.instanceMatrix.array.every(Number.isFinite));
  }
  fx.dispose();
});

test("heavy blasts stagger flames and shed ejecta before the smoke clears", () => {
  const { scene, camera, fx } = setup();
  const cloud = scene.getObjectByName("Rolling flame and smoke");
  const state = cloud.geometry.getAttribute("state");
  const countKind = (kind) => {
    let count = 0;
    for (let i = 0; i < cloud.count; i++) {
      if (state.getZ(i) === kind) count++;
    }
    return count;
  };

  fx.impact(0, 0, 2, []);
  fx.update(0.01, camera, false);
  const initialFlames = countKind(0);
  assert(initialFlames > 0);
  assert.equal(countKind(4), 1);

  fx.update(0.29, camera, false);
  assert(countKind(0) > initialFlames);
  assert(countKind(6) > 0);

  // The elongated ejecta should face the camera even when it banks.
  camera.rotateZ(Math.PI / 3);
  camera.updateMatrixWorld();
  fx.update(0.01, camera, true);
  const matrix = new Matrix4();
  const normal = new Vector3();
  const axis = new Vector3().setFromMatrixColumn(camera.matrixWorld, 2);
  assert(countKind(6) > 0);
  for (let i = 0; i < cloud.count; i++) {
    if (state.getZ(i) !== 6) continue;
    cloud.getMatrixAt(i, matrix);
    normal.setFromMatrixColumn(matrix, 2).normalize();
    assert(normal.dot(axis) > 0.999);
  }

  fx.update(0.65, camera, true);
  assert.equal(countKind(6), 0);
  assert.equal(countKind(4), 0);
  assert(countKind(1) > 0);
  fx.dispose();
});
