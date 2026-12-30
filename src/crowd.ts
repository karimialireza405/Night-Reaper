// Fixed grids for the garrison. Infantry use linked lists of nearby walkers;
// large obstacles have a coarser index and are only tested near their bounds.
import type { Unit } from "./units.ts";

export type Footprint = { x: number; z: number; w: number; d: number };
type Block = { left: number; right: number; near: number; far: number };
type Car = Unit & { yaw: number };
export function patrol(phase: number, speed: number, route = 0) {
  return { phase, speed, route, x: 0, z: 0 };
}
export type Foot = Unit & {
  dead: boolean;
  index: number;
  yaw: number;
  step: number;
  pace: number;
  wait: number;
  destinationX: number;
  destinationZ: number;
  startX: number;
  startZ: number;
  boundsX: number;
  boundsZ: number;
  group: ReturnType<typeof patrol>;
  phase: number;
  turn: number;
  vx: number;
  vz: number;
  speed: number;
  idle: number;
  decision: number;
  flee: number;
  delay: number;
  escapeX: number;
  escapeZ: number;
};

const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(x, hi));
const cell = (x: number, z: number) =>
  336 + Math.floor(x / 2) + (240 + Math.floor(z / 2)) * 672;
const area = (x: number, z: number) =>
  68 + Math.floor(x / 10) + (50 + Math.floor(z / 10)) * 136;
const margins = [-673, -672, -671, -1, 0, 1, 671, 672, 673];
function setBounds(b: Block, x: number, z: number, w: number, d: number) {
  b.left = x - w - 0.48;
  b.right = x + w + 0.48;
  b.near = z - d - 0.48;
  b.far = z + d + 0.48;
}
const block = (): Block => ({ left: 0, right: 0, near: 0, far: 0 });

export function crowd(
  people: Foot[],
  cars: Car[],
  sites: Footprint[],
  groups: ReturnType<typeof patrol>[],
  random: () => number,
) {
  const first = new Int16Array(672 * 480),
    next = new Int16Array(people.length);
  const bins: Block[][] = Array.from({ length: 136 * 100 }, () => []);
  const vehicles = cars.map(block);
  const touched: number[] = [];
  function insert(b: Block, mobile = false) {
    // Include a steering margin, plus one step at maximum running speed.
    for (
      let i = 68 + Math.floor((b.left - 3) / 10);
      i <= 68 + Math.floor((b.right + 3) / 10);
      i++
    )
      for (
        let j = 50 + Math.floor((b.near - 3) / 10);
        j <= 50 + Math.floor((b.far + 3) / 10);
        j++
      ) {
        const key = i + 136 * j;
        bins[key].push(b);
        if (mobile) touched.push(key);
      }
  }
  for (const s of sites) {
    const bounds = block();
    setBounds(bounds, s.x, s.z, s.w / 2, s.d / 2);
    insert(bounds);
  }
  function obstacles() {
    // Wrecks keep their collision footprint after the vehicle stops moving.
    for (const key of touched) bins[key].pop();
    touched.length = 0;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i],
        b = vehicles[i];
      const s = Math.abs(Math.sin(c.yaw)),
        t = Math.abs(Math.cos(c.yaw));
      const w = c.kind === "tank" ? 1.86 : 1.55,
        d = c.kind === "truck" ? 4.2 : 3.64;
      setBounds(b, c.x, c.z, w * t + d * s, w * s + d * t);
      insert(b, true);
    }
  }
  function react(x: number, z: number, radius: number) {
    const reach = radius * 1.75 + 22;
    for (const p of people) {
      const dx = p.x - x,
        dz = p.z - z;
      if (p.dead || dx * dx + dz * dz > reach * reach) continue;
      const distance = Math.sqrt(dx * dx + dz * dz);
      // Don't postpone an existing response under sustained fire.
      const delay = 0.06 + 0.35 * random() + (0.24 * distance) / reach;
      p.delay = p.flee > 0 ? Math.min(delay, p.delay) : delay;
      const angle = Math.atan2(dx, dz) + (random() - 0.5) * 1.3;
      p.escapeX = clamp(p.x + Math.sin(angle) * 27, -640, 640);
      p.escapeZ = clamp(p.z + Math.cos(angle) * 27, -460, 460);
      p.flee = 2.4 + random() * 3.5;
    }
  }
  function steer(
    p: Foot,
    dt: number,
    time: number,
    alarm: boolean,
    index: number,
  ) {
    const g = p.group;
    p.idle -= dt;
    p.decision -= dt;
    if (alarm && p.wait > 0) {
      p.wait -= dt;
      if (p.wait <= 0) p.decision = 0;
    }
    p.delay = Math.max(0, p.delay - dt);
    const fleeing = p.delay <= 0 && p.flee > 0;
    let pace = p.pace;
    if (fleeing) {
      p.flee -= dt;
      p.idle = 0;
      p.decision = 0;
      p.destinationX = p.escapeX;
      p.destinationZ = p.escapeZ;
      pace *= 1.14;
    } else if (!alarm || p.wait > 0) {
      // A squad shares the route, but each person has an independent slot,
      // speed, drift, rest interval, and distance-driven animation phase.
      p.destinationX = p.startX + g.x + Math.sin(0.73 * time + p.phase) * 0.85;
      p.destinationZ = p.startZ + g.z + Math.cos(0.57 * time + p.phase) * 0.65;
      pace *= 0.36;
      if (p.decision <= 0) {
        p.idle = random() * 2.2;
        p.decision = 4 + random() * 11;
      }
    } else {
      if (
        p.decision <= 0 ||
        Math.abs(p.destinationX - p.x) + Math.abs(p.destinationZ - p.z) < 0.65
      ) {
        p.destinationX = p.boundsX + (random() - 0.5) * 74;
        p.destinationZ = p.boundsZ + (random() - 0.5) * 14;
        p.idle = random() * 0.48;
        p.decision = 4 + random() * 6;
      }
    }
    const dx = p.destinationX - p.x,
      dz = p.destinationZ - p.z;
    const gain =
      p.idle > 0
        ? 0
        : Math.min(1.9, pace / Math.max(0.01, Math.sqrt(dx * dx + dz * dz)));
    let vx = dx * gain,
      vz = dz * gain;
    const obstacles = bins[area(p.x, p.z)];
    for (const b of obstacles) {
      const u = p.x - clamp(p.x, b.left, b.right),
        v = p.z - clamp(p.z, b.near, b.far);
      const r2 = u * u + v * v;
      if (r2 >= 4 || r2 < 0.00001) continue;
      const inv = 1 / Math.sqrt(r2);
      const along = (u * vx + v * vz) * inv;
      if (along >= 0) continue;
      // Slide along the face toward an open corner instead of running in place.
      const edgeX = p.x - (b.left + b.right) / 2;
      const edgeZ = p.z - (b.near + b.far) / 2;
      const side =
        Math.sign((v * edgeX - u * edgeZ) * 0.3 + v * vx - u * vz) || 1;
      const avoid = (0.86 - along) * (inv - 0.5);
      vx += (u + side * v * 0.68) * avoid;
      vz += (v - side * u * 0.68) * avoid;
    }
    const key = cell(p.x, p.z);
    for (const off of margins) {
      for (let j = first[key + off]; j >= 0; j = next[j]) {
        const q = people[j];
        if (q === p) continue;
        const u = p.x - q.x,
          v = p.z - q.z;
        const r2 = u * u + v * v;
        if (r2 >= 4 || r2 < 0.000001) continue;
        // Steer around oncoming walkers before their shoulders meet. At the
        // predicted nearest point, both walkers choose opposite sides.
        const du = p.vx - q.vx,
          dv = p.vz - q.vz;
        const closing = -(u * du + v * dv);
        if (closing > 0) {
          const t = Math.min(0.38, closing / (du * du + dv * dv + 0.001));
          const missX = u + t * du,
            missZ = v + t * dv;
          const clearance = missX * missX + missZ * missZ;
          if (clearance < 1.1) {
            const side = Math.sign(v * du - u * dv) || 1;
            const turn = side * (1.1 - clearance) * Math.min(1.7, closing);
            vx += v * turn;
            vz -= u * turn;
          }
        }
        const pressure = Math.max(0, 1.38 / Math.sqrt(r2) - 1) * 5.2;
        vx += u * pressure;
        vz += v * pressure;
      }
    }
    const scale = Math.min(1, pace / Math.sqrt(0.00001 + vx * vx + vz * vz));
    const a = 1 - Math.exp(-dt * (fleeing ? 6 : 4.7));
    p.vx += (vx * scale - p.vx) * a;
    p.vz += (vz * scale - p.vz) * a;
    const speed = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
    const delta = Math.atan2(p.vx, p.vz) - p.yaw;
    const turn =
      speed > 0.12
        ? clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) * 7, -5.7, 5.7)
        : 0;
    p.turn += (turn - p.turn) * a;
    p.yaw += turn * dt;
    const ox = p.x,
      oz = p.z;
    p.x = clamp(p.x + p.vx * dt, -650, 650);
    p.z = clamp(p.z + p.vz * dt, -470, 470);
    // A second nearby contact can reintroduce a penetration. Iterate only
    // for crowded cells and keep the obstacle projection as the last step.
    for (let pass = 0; pass < 5; pass++) {
      let moved = false;
      for (const off of margins) {
        for (let j = first[key + off]; j >= 0 && j < index; j = next[j]) {
          const q = people[j];
          const u = p.x - q.x,
            v = p.z - q.z;
          const r2 = u * u + v * v;
          if (r2 >= 0.72 * 0.72) continue;
          if (r2 < 0.000001) p.x += 0.73;
          else {
            const push = 0.73 / Math.sqrt(r2) - 1;
            p.x += u * push;
            p.z += v * push;
          }
          moved = true;
        }
      }
      for (const b of obstacles) {
        if (p.x > b.left && p.x < b.right && p.z > b.near && p.z < b.far) {
          const dist = Math.min(
            p.x - b.left,
            b.right - p.x,
            p.z - b.near,
            b.far - p.z,
          );
          if (dist === p.x - b.left) p.x = b.left;
          else if (dist === b.right - p.x) p.x = b.right;
          else if (dist === p.z - b.near) p.z = b.near;
          else p.z = b.far;
          moved = true;
        }
      }
      if (!moved) break;
    }
    const distance = Math.sqrt((p.x - ox) ** 2 + (p.z - oz) ** 2);
    p.speed = dt ? Math.min(distance / dt, pace) : speed;
    p.step = (p.step + distance / stride(p.speed)) % 1;
  }
  function step(dt: number, time: number, alarm: boolean) {
    obstacles();
    for (const g of groups) {
      const a = g.phase + g.speed * time;
      // Long sweeps, a loose figure eight, and a short oval give neighboring
      // squads different turning points. Avoid quarter-turn jumps on the ends.
      const c = Math.cos(a),
        s = Math.sin(a);
      if (g.route === 0) {
        g.x = 5.67 * c;
        g.z = 1.64 * s + 0.75 * c;
      } else if (g.route === 1) {
        g.x = 3.67 * c;
        g.z = 4.23 * s * c;
      } else {
        g.x = 2.25 * c - 0.85 * s;
        g.z = 2.32 * s;
      }
    }
    first.fill(-1);
    for (let i = people.length - 1; i >= 0; i--) {
      const p = people[i];
      if (p.dead) continue;
      const k = cell(p.x, p.z);
      next[i] = first[k];
      first[k] = i;
    }
    for (let i = 0; i < people.length; i++)
      if (!people[i].dead) steer(people[i], dt, time, alarm, i);
  }
  return { step, react };
}

export const stride = (speed: number) => 1.15 + Math.min(1.54, speed * 0.3);
