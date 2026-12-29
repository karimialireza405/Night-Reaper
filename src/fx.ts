import * as T from "three";
import { weapons, type Target } from "./mission";

function plumeTexture() {
  const c = document.createElement("canvas"),
    n = 128;
  c.width = c.height = n;
  const ctx = c.getContext("2d")!;
  const data = ctx.createImageData(n, n);
  const grid = Float32Array.from({ length: 65536 }, Math.random);
  function sample(x: number, y: number) {
    const a = Math.floor(x),
      b = Math.floor(y) * 256,
      u = x - a,
      v = y - Math.floor(y);
    return (
      (grid[a + b] * (1 - u) + grid[a + b + 1] * u) * (1 - v) +
      (grid[a + b + 256] * (1 - u) + grid[a + b + 257] * u) * v
    );
  }
  for (let i = 0; i < n * n; i++) {
    const x = (i % n) / n,
      y = Math.floor(i / n) / n;
    let f = 0;
    for (let s = 4; s <= 64; s *= 2)
      f += (sample(x * s, y * s) - 0.5) * Math.pow(4 / s, 0.65);
    const a = 1 - Math.hypot(x - 0.5, y - 0.5) * 2;
    data.data.set(
      [255, 255, 255, Math.max(0, Math.min(255, 650 * a * (0.62 + f * 1.35)))],
      4 * i,
    );
  }
  ctx.putImageData(data, 0, 0);
  return new T.CanvasTexture(c);
}
type Puff = {
  x: number;
  y: number;
  z: number;
  r: number;
  life: number;
  t: number;
  vx: number;
  vy: number;
  vz: number;
  fire: boolean;
};
type Wreck = { x: number; z: number; t: number; r: number; next: number };
const rand = () => Math.random() - 0.5;
const capacity = 680;
export class Effects {
  puffs: Puff[] = [];
  wrecks: Wreck[] = [];
  smoke: T.InstancedMesh;
  fire: T.InstancedMesh;
  scars: T.InstancedMesh;
  marks = 0;
  flash = 0;
  kick = 0;
  private dummy = new T.Object3D();
  private color = new T.Color();
  private light = new T.PointLight(0xff9f40, 0, 60, 1.35);
  constructor(scene: T.Scene) {
    const tex = plumeTexture();
    const batch = (add = false) => {
      const geo = new T.PlaneGeometry();
      geo.setAttribute(
        "alpha",
        new T.InstancedBufferAttribute(new Float32Array(capacity), 1),
      );
      const mat = new T.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        blending: add ? T.AdditiveBlending : T.NormalBlending,
      });
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader =
          "attribute float alpha;varying float fade;\n" +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\n fade=alpha;",
          );
        shader.fragmentShader =
          "varying float fade;\n" +
          shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#include <color_fragment>\n diffuseColor.a*=fade;",
          );
      };
      const b = new T.InstancedMesh(geo, mat, capacity);
      b.frustumCulled = false;
      b.count = 0;
      b.renderOrder = add ? 8 : 7;
      b.instanceMatrix.setUsage(T.DynamicDrawUsage);
      scene.add(b);
      return b;
    };
    this.smoke = batch();
    this.fire = batch(true);
    this.scars = new T.InstancedMesh(
      new T.PlaneGeometry().rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        map: tex,
        color: 0x15120f,
        transparent: true,
        opacity: 0.87,
        depthWrite: false,
      }),
      200,
    );
    this.scars.count = 0;
    this.scars.frustumCulled = false;
    scene.add(this.scars, this.light);
  }
  private puff(
    x: number,
    y: number,
    z: number,
    r: number,
    life: number,
    vx: number,
    vy: number,
    vz: number,
    fire = false,
  ) {
    if (this.puffs.length >= capacity) this.puffs.shift();
    this.puffs.push({ x, y, z, r, life, t: 0, vx, vy, vz, fire });
  }
  impact(x: number, z: number, i: number, dead: Target[]) {
    const r = weapons[i].radius * 0.54;
    this.flash = [0.1, 0.3, 1][i];
    this.kick = [0.032, 0.13, 0.45][i];
    this.light.position.set(x, r * 0.6, z);
    this.light.intensity = r * 155;
    this.dummy.position.set(x, 0.065, z);
    this.dummy.rotation.set(0, Math.random() * 6, 0);
    this.dummy.scale.setScalar(r * 2.7);
    this.dummy.updateMatrix();
    this.scars.setMatrixAt(this.marks++ % 200, this.dummy.matrix);
    this.scars.count = Math.min(this.marks, 200);
    this.scars.instanceMatrix.needsUpdate = true;
    for (let j = 0; j < 7 + i * 10; j++) {
      const a = j * 2.399 + rand() * 0.28;
      const dx = Math.cos(a) * r,
        dz = Math.sin(a) * r;
      this.puff(
        x + dx * 0.22,
        1,
        z + dz * 0.22,
        r * (0.9 + rand()),
        0.92 + Math.random() * 1.7,
        dx * 0.66,
        Math.random() * r * 0.65,
        dz * 0.66,
      );
      this.puff(
        x + dx * 0.18,
        r * 0.24,
        z + dz * 0.18,
        r * (1.26 + rand()),
        0.23 + Math.random() * 0.42,
        dx * (0.95 + rand()),
        r * (1.3 + rand()),
        dz * (0.95 + rand()),
        true,
      );
      this.puff(
        x,
        1,
        z,
        0.45 + Math.random() * 0.77,
        0.42 + Math.random() * 0.62,
        dx * (2.5 + rand() * 2),
        Math.random() * r * 2,
        dz * (2.5 + rand() * 2),
        true,
      );
    }
    for (const { obj } of dead) {
      if (obj.kind === "troop") continue;
      // Secondary bursts fan out across wrecks at slightly different times.
      const size = obj.w ? 12 : 5;
      for (let j = 0; j < 9; j++) {
        this.puff(
          obj.x + rand() * size,
          1.8,
          obj.z + rand() * size,
          size * (1.15 + rand()),
          0.49 + Math.random() * 0.75,
          rand() * size,
          size * (0.85 + rand()),
          rand() * size,
          true,
        );
      }
      this.wrecks.push({
        x: obj.x,
        z: obj.z,
        r: obj.w ? 7 : 3.6,
        t: 13 + Math.random() * 13,
        next: 0,
      });
    }
    this.wrecks = this.wrecks.slice(-18);
  }
  update(dt: number, camera: T.Camera, thermal: boolean) {
    this.flash *= Math.exp(-dt * 9);
    this.kick *= Math.exp(-dt * 10);
    this.light.intensity *= Math.exp(-dt * 8);
    this.wrecks = this.wrecks.filter((w) => w.t > 0);
    for (const w of this.wrecks) {
      w.t -= dt;
      w.next -= dt;
      if (w.next <= 0) {
        w.next = 0.19;
        const r = w.r;
        this.puff(
          w.x + rand() * r,
          1.6,
          w.z + rand() * r,
          r * (2.08 + rand()),
          4 + Math.random() * 1.7,
          3.8 + rand() * 1.6,
          5.3 + rand() * 2,
          -1 + rand(),
        );
        if (w.t > 4)
          this.puff(
            w.x + rand() * r,
            1.4,
            w.z + rand() * r,
            r * (1.46 + rand()),
            0.78,
            1,
            5 + rand() * 3,
            0,
            true,
          );
      }
    }
    this.smoke.count = this.fire.count = 0;
    this.puffs = this.puffs.filter((p) => p.t < p.life);
    for (const p of this.puffs) {
      p.t += dt;
      const a = Math.min(1, p.t / p.life),
        b = p.fire ? this.fire : this.smoke;
      const scale = p.r * (p.fire ? 1.38 - a * 0.85 : 0.53 + a * 2.7);
      const d = this.dummy;
      const spark = p.fire && p.r < 1.3;
      d.position.set(
        p.x + p.vx * p.t,
        Math.max(0.05, p.y + p.vy * p.t - (spark ? 14 * p.t * p.t : 0)),
        p.z + p.vz * p.t,
      );
      d.quaternion.copy(camera.quaternion);
      d.rotateZ(p.x + 1.25 * a);
      d.scale.setScalar(scale);
      d.updateMatrix();
      b.setMatrixAt(b.count, d.matrix);
      const v = 0.012 + a * 0.098;
      if (p.fire)
        this.color.setRGB(
          1.95,
          thermal ? 1.9 : 0.62 * (1 - a),
          thermal ? 1.9 : 0.07,
        );
      else this.color.setRGB(v * 1.1, v, v * 0.95);
      b.setColorAt(b.count, this.color);
      b.geometry
        .getAttribute("alpha")
        .setX(b.count++, (p.fire ? 1 : 0.69) * (1 - a));
    }
    for (const b of [this.smoke, this.fire]) {
      if (!b.count) continue;
      b.instanceMatrix.needsUpdate = true;
      b.instanceColor!.needsUpdate = true;
      b.geometry.getAttribute("alpha").needsUpdate = true;
    }
  }
}
