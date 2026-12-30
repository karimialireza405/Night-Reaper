import { blockCenter } from "./regions.ts";
export const weapons = [
  {
    name: "25",
    capacity: 180,
    cycle: 0.068,
    reload: 2.4,
    radius: 5.5,
    power: 21,
    flight: 0.72,
    delay: 0.1,
  },
  {
    name: "40",
    capacity: 48,
    cycle: 0.31,
    reload: 3.3,
    radius: 11,
    power: 61,
    flight: 0.91,
    delay: 0.15,
  },
  {
    name: "105",
    capacity: 12,
    cycle: 1.55,
    reload: 5,
    radius: 24,
    power: 195,
    flight: 1.14,
    delay: 0.22,
  },
  {
    name: "WISP",
    capacity: 4,
    cycle: 1.8,
    reload: 6,
    radius: 19,
    power: 235,
    flight: 1.75,
    delay: 0,
  },
  {
    name: "EMBER",
    capacity: 2,
    cycle: 2.45,
    reload: 8,
    radius: 32,
    power: 280,
    flight: 2.25,
    delay: 0,
  },
];
export type Destructible = {
  x: number;
  z: number;
  kind: string;
  damage?: (lost: number, x: number, z: number) => void;
  destroy: () => void;
  w?: number;
  d?: number;
  h?: number;
};
export type Target = {
  obj: Destructible;
  hp: number;
  max: number;
  marked: boolean;
  size: number;
};
export const armorGoal = 20;
export const duration = 240;
export class Mission {
  targets: Target[];
  sites: Target[];
  guns = weapons.map((w) => ({ ammo: w.capacity, cooling: 0, reloading: 0 }));
  selected = 1;
  armor = 0;
  structures = 0;
  score = 0;
  remaining = duration;
  started = false;
  freePlay = false;
  constructor(objs: Destructible[]) {
    this.targets = objs.map((obj) => {
      const hp =
        obj.kind === "tank"
          ? 85
          : obj.kind === "apc"
            ? 62
            : obj.kind === "truck"
              ? 37
              : obj.kind === "troop"
                ? 10
                : 140;
      return {
        obj,
        hp,
        max: hp,
        marked: false,
        size:
          obj.kind === "tank"
            ? 3.2
            : obj.kind === "apc"
              ? 3
              : obj.kind === "truck"
                ? 2.9
                : 0.62,
      };
    });
    const buildings = this.targets.filter((t) => t.obj.w);
    this.sites = [];
    // Command, fuel storage, communications and a remote hangar.
    for (const [col, row] of [
      [2, 1],
      [2, 0],
      [4, 0],
      [0, 3],
    ]) {
      const { x, z: yard } = blockCenter(col, row);
      const z = yard - 15;
      const metric = (t: Target) =>
        Math.hypot(t.obj.x - x, t.obj.z - z) - (t.obj.w ?? 0) * 0.35;
      const t = buildings
        .filter((t) => !t.marked)
        .sort((a, b) => metric(a) - metric(b))[0];
      if (t) {
        this.sites.push(t);
        t.marked = true;
      }
    }
  }
  get sitesDown() {
    return this.sites.filter((t) => !t.hp).length;
  }
  get won() {
    return this.sitesDown === this.sites.length && this.armor >= armorGoal;
  }
  get ended() {
    return !this.freePlay && (this.won || this.remaining <= 0);
  }
  step(dt: number) {
    if (this.ended) return;
    if (this.started && !this.freePlay)
      this.remaining = Math.max(0, this.remaining - dt);
    this.guns.forEach((g, i) => {
      g.cooling = Math.max(0, g.cooling - dt);
      if (g.reloading) {
        g.reloading = Math.max(0, g.reloading - dt);
        if (!g.reloading) g.ammo = weapons[i].capacity;
      }
    });
  }
  reload() {
    const gun = this.guns[this.selected],
      w = weapons[this.selected];
    if (!gun.reloading && gun.ammo < w.capacity) gun.reloading = w.reload;
  }
  fire() {
    const gun = this.guns[this.selected];
    if (this.ended || gun.cooling || gun.reloading || gun.ammo === 0)
      return false;
    this.started = true;
    gun.cooling = weapons[this.selected].cycle;
    if (--gun.ammo === 0) this.reload();
    return true;
  }
  impact(x: number, z: number, i: number) {
    const w = weapons[i],
      destroyed: Target[] = [],
      breached: Target[] = [];
    let hits = 0,
      points = 0;
    for (const t of this.targets) {
      if (!t.hp) continue;
      const o = t.obj;
      const dx = Math.abs(o.x - x),
        dz = Math.abs(o.z - z);
      if (dx > w.radius + (o.w ?? 7) || dz > w.radius + (o.d ?? 7)) continue;
      const distance = o.w
        ? Math.hypot(
            Math.max(0, dx - o.w / 2),
            Math.max(0, dz - (o.d ?? 0) / 2),
          )
        : Math.max(0, Math.hypot(dx, dz) - t.size);
      if (distance >= w.radius) continue;
      hits++;
      const wasIntact = t.hp > t.max * 0.6;
      t.hp = Math.max(0, t.hp - w.power * (1 - distance / w.radius));
      if (o.damage) {
        o.damage(1 - t.hp / t.max, x, z);
        if (wasIntact && t.hp > 0 && t.hp <= t.max * 0.6) breached.push(t);
      }
      if (t.hp === 0) {
        o.destroy();
        destroyed.push(t);
        if (o.kind === "tank") this.armor++;
        if (o.w) this.structures++;
        points += t.marked
          ? 500
          : o.kind === "tank"
            ? 100
            : o.kind === "apc"
              ? 60
              : o.kind === "truck"
                ? 40
                : o.w
                  ? 75
                  : 5;
      }
    }
    this.score += points;
    return { hits, points, destroyed, breached };
  }
}
