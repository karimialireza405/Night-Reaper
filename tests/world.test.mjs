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
