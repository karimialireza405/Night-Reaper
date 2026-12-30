import * as THREE from "three";
import type { Building, Part } from "./buildings.ts";

// A panel has a single owner and a stable identity even as its instance slot
// changes. Only detached panels enter the shared motion budget. At rest their
// transforms stay in the static batches and require no simulation.
type Site = Pick<Building, "x" | "z" | "w" | "d" | "h" | "kind">;
type Motion = {
  p: Part;
  start: THREE.Vector3;
  initial: THREE.Quaternion;
  scale: THREE.Vector3;
  velocity: THREE.Vector3;
  rest: THREE.Quaternion;
  duration: number;
  age: number;
  spin: number;
  pivot: boolean;
  hinge: boolean;
  clearance: number;
  crush: boolean;
  keep: boolean;
  bounce: number;
};

export function structure(
  site: Site,
  model: Part[],
  ruins: Part[],
  budget: { slots: number },
): Building {
  const { x, z, w, d, h, kind } = site;
  const tower = kind === "Control tower" || kind === "Relay";
  const fuel = kind === "Fuel tank";
  const radar = kind === "Radar";
  const hangar = kind === "Hangar";
  const shed = kind === "Warehouse";
  const command = kind === "Command";
  const gravity = 23;
  let asleep = true,
    stage = 0,
    elapsed = 0,
    dirty = false,
    dustWave = 0;
  let impactX = x,
    impactZ = z;
  const falling: Motion[] = [];
  const detached = new Set<Part>();
  const buried: Part[] = [];
  let seed = Math.imul(x + 267, 17389) + z * 179;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sign = rand() > 0.5 ? 1 : -1;
  // Pivot about the edge of the footing. The wider observation cabin
  // has to meet the ground before the narrower communications lattice.
  const relay = kind === "Relay";
  const direction = relay ? 1 : -1;
  const pivotAxis = new THREE.Vector3(direction, 0, sign * 0.06).normalize();
  const centre = new THREE.Vector3(
    x,
    0.12,
    z + direction * (relay ? 1.98 : 3.15),
  );
  const hingeAngle = relay ? 1.56 : 1.393;
  const foundation =
    kind === "Substation"
      ? 0.48
      : hangar || shed
        ? 0.42
        : command || kind === "Depot" || kind === "Barracks"
          ? 0.66
          : 0;
  let nextShadow = 0;
  let landed = false;
  const position = new THREE.Vector3(),
    dimensions = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const vertical = new THREE.Vector3(0, 1, 0);
  const support = new THREE.Matrix4();
  const proximity = (p: Part) =>
    Math.hypot(
      (p.matrix.elements[12] - impactX) / w,
      (p.matrix.elements[14] - impactZ) / d,
    );

  function drop(p: Part) {
    const { role } = p;
    detached.add(p);
    if (role === "glass" || role === "shade") {
      p.batch.remove(p);
      return;
    }
    const start = new THREE.Vector3(),
      initial = new THREE.Quaternion(),
      scale = new THREE.Vector3();
    p.matrix.decompose(start, initial, scale);
    const u = start.x - x,
      v = start.z - z,
      y = start.y;
    const roof = role === "roof",
      wall = role === "wall",
      trim = role === "trim";
    const pivot = tower && y > (relay ? 0.95 : 4.8) && stage === 4;
    const crush = role === "skin";
    const lid = role === "cap";
    // Reserve room for large slabs and masts even under overlapping blasts.
    if (budget.slots <= (trim && !pivot ? 128 : 0)) {
      // Keep overflow details until the dust front reaches them.
      buried.push(p);
      return;
    }
    budget.slots--;
    p.batch.stain(p, 0.16 + rand() * 0.32);
    let delay = 0.07 + rand() * 0.17 + Math.min(1, proximity(p)) * 0.22;
    const velocity = new THREE.Vector3();
    const rest = initial.clone();
    const loose = trim && !pivot && Math.max(scale.x, scale.z) < 5;
    const hinge = wall && y - scale.y / 2 < 0.1;
    let floor = 0.06 + rand() * 0.22;
    if (pivot) {
      delay = 0.03;
    } else if (crush) {
      delay = fuel ? 0.13 : 0.31;
    } else if (lid || role === "dish") {
      // A detached tank lid lifts under pressure. Reflectors pitch forward.
      velocity.set(sign * (lid ? 6 : 2), lid ? 11 : 2, lid ? 3 : 6);
      floor = lid ? 0.08 : 0.12;
      rest.setFromEuler(new THREE.Euler(lid ? 0.12 : 0.34, rand() * 3, 0.08));
      delay = 0;
    } else if (roof) {
      // A ridge folds inwards, a light shed peels from one end, and
      // concrete floors pancake in sequence from the lowest support up.
      if (hangar) {
        velocity.set(-u * 0.5, -1, v * 0.09);
        delay += (Math.abs(v) / d) * 0.6;
      } else if (shed) {
        velocity.set(u * 0.4, rand() * 3, v * 0.23);
        delay += (0.5 + (sign * v) / d) * 0.43;
      } else if (command) {
        velocity.set((rand() - 0.5) * 1.8, 0, (rand() - 0.5) * 1.8);
        delay += y * 0.026;
      } else {
        velocity.set(u * 0.15, 0, v * 0.11);
      }
      floor += command ? y * 0.1 : 0.25;
      rest.setFromEuler(
        new THREE.Euler(
          (rand() - 0.5) * 0.42,
          (rand() - 0.5) * 0.8,
          hangar ? Math.sign(u) * 0.33 : (rand() - 0.5) * 0.43,
        ),
      );
    } else if (wall) {
      // Lower panels fold around their sills, upper panels fall freely.
      // Prefer inward falls so debris stays close to the original footprint.
      const outward = rand() > 0.18 ? -1 : 1;
      velocity.set(outward * u * 0.29, rand() * 1.7, outward * v * 0.29);
      rest.setFromEuler(
        new THREE.Euler(
          scale.x >= scale.z ? Math.sign(v || 1) * outward * 1.44 : 0,
          (rand() - 0.5) * 0.65,
          scale.x < scale.z ? -Math.sign(u || 1) * outward * 1.44 : 0,
        ),
      );
      delay *= 0.43;
    } else {
      const scatter = (fuel ? 8 : 4.7) * (loose ? 1 : 0.24);
      velocity.set(
        (rand() - 0.5) * scatter * 2,
        loose ? rand() * 5 : 0,
        (rand() - 0.5) * scatter * 2,
      );
      rest.setFromEuler(
        new THREE.Euler(
          scale.y > 2 ? 1.42 : rand() * 0.45,
          rand() * Math.PI,
          rand() * 0.19,
        ),
      );
    }
    const clearance = floor + foundation;
    support.compose(centre, rest, scale);
    floor = clearance + p.batch.support(support);
    const duration = hinge
      ? 0.62 + 0.035 * scale.y + rand() * 0.16
      : pivot
        ? kind === "Relay"
          ? 1.5
          : 1.28
        : crush
          ? 0.68
          : (velocity.y +
              Math.sqrt(
                velocity.y * velocity.y +
                  2 * gravity * Math.max(0.12, y - floor),
              )) /
            gravity;
    falling.push({
      p,
      start,
      initial,
      scale,
      velocity,
      rest,
      duration,
      age: -delay,
      pivot,
      hinge,
      clearance,
      crush,
      spin: loose ? (rand() > 0.5 ? 1 : -1) * Math.PI * 2 : 0,
      keep: !trim || pivot || (Math.max(scale.x, scale.z) < 7 && rand() < 0.36),
      bounce: loose ? 0.43 : 0.15,
    });
  }

  function animate(m: Motion) {
    const { p, age, duration } = m;
    const t = Math.min(duration, age);
    const f = t / duration;
    const contact = Math.max(0, age - duration);
    const rebound =
      Math.max(0, 1 - contact / 0.32) *
      Math.abs(Math.sin(contact * 21)) *
      m.bounce;
    dimensions.copy(m.scale);
    if (m.pivot) {
      // Shared pivot keeps the lattice rigid until ground contact.
      turn.setFromAxisAngle(pivotAxis, (hingeAngle - rebound * 0.22) * f * f);
      position.copy(m.start).sub(centre).applyQuaternion(turn).add(centre);
      rotation.multiplyQuaternions(turn, m.initial);
    } else if (m.hinge) {
      rotation.slerpQuaternions(m.initial, m.rest, f * f - rebound * 0.18);
      position
        .set(0, m.scale.y / 2, 0)
        .applyQuaternion(rotation)
        .add(m.start);
      position.y -= m.scale.y / 2;
    } else if (m.crush) {
      const ratio = 1 - 0.81 * f * f + rebound * 0.18;
      dimensions.y *= ratio;
      position.copy(m.start);
      position.y = 0.73 * f + m.start.y * ratio;
      rotation.setFromAxisAngle(pivotAxis, 0.085 * sign * f);
    } else {
      position.copy(m.start).addScaledVector(m.velocity, t);
      position.y -= gravity * t * t * 0.5;
      position.y += rebound;
      rotation.slerpQuaternions(m.initial, m.rest, f);
      if (m.spin)
        rotation.multiply(turn.setFromAxisAngle(vertical, m.spin * f));
    }
    p.matrix.compose(position, rotation, dimensions);
    // Constrain the actual rotated lower face, not the panel centre. Blend
    // contact in so that panels do not jump up on the first frame.
    const clearance = m.pivot || m.crush ? 0 : m.clearance * f;
    p.matrix.elements[13] = Math.max(
      position.y,
      p.batch.support(p.matrix) + clearance,
    );
    p.batch.move(p);
  }

  function fracture(next: number) {
    asleep = false;
    stage = next;
    elapsed = 0;
    dustWave = 0;
    nextShadow = 0.43;
    dirty = true;
    const intact = model.filter((p) => p.role !== "base" && !detached.has(p));
    if (stage === 4) {
      // Walls and roofs have priority over small fixtures when several
      // structures are falling at once.
      intact.sort(
        (a, b) => Number(a.role === "trim") - Number(b.role === "trim"),
      );
      for (const p of intact) drop(p);
      return;
    }
    // Local shell damage is evaluated in footprint space so long hangars
    // and square depots lose a comparable portion of their envelope.
    const windows = intact
      .filter((p) => p.role === "glass")
      .sort((a, b) => proximity(a) - proximity(b));
    const broken = Math.ceil(windows.length * [0, 0.26, 0.56, 1][stage]);
    for (let i = 0; i < broken; i++) drop(windows[i]);
    for (const p of intact) {
      if (detached.has(p) || p.role === "glass" || p.role === "shade") continue;
      const r = proximity(p);
      const y = p.matrix.elements[13];
      if (r < 0.34 + stage * 0.08)
        p.batch.stain(p, 0.37 + Math.min(1, r) * 0.6);
      if (stage === 1) continue;
      // Include the two central pitched bays even at the ridge seam.
      const cutoff = stage === 2 ? 0.31 : 0.46;
      // Even at the centre of a long shed the roof is supported at its
      // perimeter. Remove a subset of those supports in a partial collapse.
      const radius = p.role === "wall" && stage === 3 ? 0.535 : cutoff;
      let fail = r < radius;
      if (tower) fail = y > h * (stage === 2 ? 0.91 : 0.66);
      if (radar) fail = stage === 2 ? y > 10.9 && p.role !== "dish" : y > 8.85;
      if (fuel)
        fail =
          stage === 2
            ? y > h + 0.52
            : y > h || (p.role === "skin" && y > h * 0.55);
      if (fail) drop(p);
    }
    if (stage < 2) return;
    // A hit near a seam can remove both supporting bays without hitting
    // the centre of an AC unit, vent or skylight. Check its footprint
    // against the remaining roof panels on the same storey.
    const panels = intact.filter((p) => p.role === "roof" && !detached.has(p));
    const eave = command ? 6.6 : hangar || shed ? h * 0.77 : h;
    for (const p of intact) {
      if (detached.has(p) || (p.role !== "trim" && p.role !== "shade"))
        continue;
      const a = p.matrix.elements;
      if (p.role === "shade" && proximity(p) < (stage === 2 ? 0.32 : 0.65)) {
        drop(p);
        continue;
      }
      if (a[13] < eave || tower || fuel || radar || kind === "Substation")
        continue;
      const supported = panels.some((panel) => {
        const b = panel.matrix.elements;
        if (command && a[13] > 11.5 !== b[13] > 11.5) return false;
        return (
          Math.abs(a[12] - b[12]) <=
            (Math.abs(a[0]) + Math.abs(b[0])) * 0.5 + 0.03 &&
          Math.abs(a[14] - b[14]) <=
            (Math.abs(a[10]) + Math.abs(b[10])) * 0.5 + 0.03
        );
      });
      if (!supported) drop(p);
    }
  }

  return {
    ...site,
    get damageStage() {
      return stage;
    },
    damage(lost, hx, hz) {
      if (stage >= 4 || lost <= 0) return;
      impactX = THREE.MathUtils.clamp(hx, x - w * 0.5, x + w * 0.5);
      impactZ = THREE.MathUtils.clamp(hz, z - d * 0.5, z + d * 0.5);
      const next = lost >= 1 ? 4 : lost >= 0.72 ? 3 : lost >= 0.38 ? 2 : 1;
      if (next > stage) fracture(next);
    },
    destroy() {
      if (stage < 4) fracture(4);
    },
    update(dt, dust) {
      if (asleep) return false;
      let refresh = dirty;
      dirty = false;
      elapsed += dt;
      // Refresh cached shadows during long collapses, especially for masts.
      if (elapsed >= nextShadow && falling.length) {
        refresh = true;
        nextShadow = elapsed + 0.43;
      }
      const waves = stage === 4 ? 3 : stage >= 2 ? 2 : 1;
      while (dustWave < waves && elapsed >= [0, 0.58, 1.14][dustWave]) {
        if (!dustWave)
          dust(impactX, impactZ, stage === 1 ? 1.35 : Math.min(w, d) * 0.35);
        else {
          const count = stage === 4 ? 4 : 2;
          for (let i = 0; i < count; i++) {
            const angle = ((i + rand() * 0.35) * 2 * Math.PI) / count;
            dust(
              x + w * Math.cos(angle) * 0.39,
              z + d * Math.sin(angle) * 0.39,
              Math.min(w, d) * (stage === 4 ? 0.36 : 0.17),
            );
          }
        }
        dustWave++;
      }
      for (let i = falling.length - 1; i >= 0; i--) {
        const m = falling[i];
        m.age += dt;
        if (m.age < 0) continue;
        animate(m);
        if (m.age >= m.duration && m.age - dt < m.duration) {
          if (m.pivot && !landed) {
            landed = true;
            dust(
              x - pivotAxis.z * h * 0.78,
              centre.z + direction * h * 0.82,
              relay ? 2.8 : 5.6,
            );
          } else if (m.p.role === "dish" || m.p.role === "cap") {
            dust(position.x, position.z, 4);
          }
        }
        if (m.age < m.duration + 0.32) continue;
        if (!m.keep) m.p.batch.remove(m.p);
        budget.slots++;
        falling.splice(i, 1);
      }
      if (elapsed >= 0.42 && buried.length) {
        for (const p of buried) p.batch.remove(p);
        buried.length = 0;
      }
      if (stage === 4 && elapsed >= 0.58 && ruins.length) {
        for (const p of ruins) p.batch.add(p);
        ruins.length = 0;
      }
      if (dustWave === waves && !falling.length && !buried.length) {
        asleep = true;
        if (stage === 4) stage = 5;
        return refresh || stage > 1;
      }
      return refresh;
    },
  };
}
