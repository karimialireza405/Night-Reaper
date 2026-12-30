import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene, PerspectiveCamera, Vector3 } from "three";
import { Flight } from "../src/flight.ts";
import { Mission, weapons } from "../src/mission.ts";

test("Mixed volley travels, tracks a moving Wisp lock and resolves each shot exactly once", () => {
  const flight = new Flight(new Scene()),
    camera = new PerspectiveCamera();
  camera.position.set(200, 160, 103);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const target = { hp: 1, obj: { x: 1, z: 0 } };
  const hits = [],
    plumes = [0, 0];
  for (let i = 0; i < 5; i++)
    flight.launch(i, camera, new Vector3(1, 1, 0), target);
  assert.equal(flight.chase(camera), false);
  const step = () =>
    flight.step(
      0.05,
      (x, y, z, heavy) => {
        assert(Number.isFinite(x + y + z));
        plumes[+heavy]++;
      },
      (s) => hits.push([s.gun, s.end.x]),
    );
  step();
  assert.equal(hits.length, 0);
  assert(
    flight.active.every(
      (s) => s.position.y > 1 && s.position.distanceTo(s.start) > 0,
    ),
  );
  flight.following = true;
  assert(flight.chase(camera));
  target.obj.x = 8;
  for (let i = 0; i < 60; i++) step();
  assert.deepEqual(hits, [
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 8],
    [4, 1],
  ]);
  assert(plumes.every((n) => n > 20));
  assert.equal(flight.chase(camera), false);
});
test("Every weapon reloads independently. Destroyed APCs score once without advancing tank objective", () => {
  let dead = 0;
  const mission = new Mission([
    {
      x: 0,
      z: 0,
      kind: "apc",
      destroy() {
        dead++;
      },
    },
  ]);
  for (const [i, w] of weapons.entries()) {
    mission.selected = i;
    assert(mission.fire());
    assert.equal(mission.guns[i].ammo, w.capacity - 1);
    mission.reload();
    assert(!mission.fire());
    mission.impact(0, 0, i);
  }
  assert.equal(dead, 1);
  assert.equal(mission.score, 60);
  assert.equal(mission.armor, 0);
  mission.step(9);
  assert(mission.guns.every((g, i) => g.ammo === weapons[i].capacity));
});

test("Both launch models appear immediately and chase framing stays finite throughout flight", () => {
  for (const gun of [3, 4]) {
    const scene = new Scene(),
      flight = new Flight(scene),
      camera = new PerspectiveCamera();
    camera.position.set(182, 151, 204);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    flight.launch(gun, camera, new Vector3(0, 0, 0));
    const visible = () => scene.children.filter((m) => m.isGroup && m.visible);
    assert.equal(visible().length, 1);
    flight.following = true;
    for (let i = 0; i < 60; i++) {
      assert(flight.chase(camera));
      assert(camera.projectionMatrix.elements.every(Number.isFinite));
      const projected = visible()[0].position.clone().project(camera);
      assert(Math.abs(projected.x) < 0.8 && Math.abs(projected.y) < 0.8);
      flight.step(
        weapons[gun].flight / 60,
        () => {},
        () => {},
      );
    }
    flight.step(
      0.01,
      () => {},
      () => {},
    );
    assert.equal(flight.chase(camera), false);
    assert.equal(visible().length, 0);
  }
});
