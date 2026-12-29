import { test } from "node:test";
import assert from "node:assert/strict";
import { Mission, weapons, duration } from "../src/mission.ts";
const unit = (kind, x = 0) => ({
  kind,
  x,
  z: 0,
  destroy() {
    this.dead = true;
  },
});
test("no countdown until fire, cooldown, auto reload, timeout", () => {
  const m = new Mission([]);
  m.step(2);
  assert.equal(m.remaining, duration);
  m.selected = 2;
  for (let j = 0; j < weapons[2].capacity; j++) {
    assert(m.fire());
    assert(!m.fire());
    m.step(1.6);
  }
  assert(!m.fire());
  m.step(5);
  assert.equal(m.guns[2].ammo, weapons[2].capacity);
  m.step(duration);
  assert(m.ended && !m.won);
  assert(!m.fire());
});
test("building footprint takes damage at the edge, kill credited once", () => {
  const depot = { ...unit("Depot"), w: 30, d: 20 },
    far = unit("truck", 70);
  const m = new Mission([depot, far]);
  m.impact(15, 9, 2);
  m.impact(15, 9, 2);
  assert(depot.dead);
  assert(!far.dead);
  assert.equal(m.score, 500);
});
test("all marked sites and twenty tanks required", () => {
  const m = new Mission([
    ...Array.from({ length: 20 }, () => unit("tank")),
    ...Array.from({ length: 5 }, (_, i) => ({
      ...unit("Depot", 100 * i + 100),
      w: 9,
      d: 9,
    })),
  ]);
  m.impact(0, 0, 2);
  assert(!m.won);
  assert.equal(m.sites.length, 4);
  for (const t of m.sites) m.impact(t.obj.x, 0, 2);
  assert(m.won);
});
test("free play continues on the existing map after a timeout", () => {
  const m = new Mission([unit("truck")]);
  m.fire();
  m.step(duration);
  assert(m.ended);
  m.freePlay = true;
  m.step(2);
  assert(m.fire());
  assert.equal(m.remaining, 0);
});
