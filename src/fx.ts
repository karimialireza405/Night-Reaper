import * as T from "three";
import type { Target } from "./mission";

// Bake a periodic turbulence field and a directional height gradient once.
// Rolling two copies in the fragment shader is cheaper than evaluating
// independent octaves per pixel, especially when looking through smoke.
function turbulence() {
  const size = 256;
  let seed = 12731;
  const grid = Float32Array.from(
    { length: size * size },
    () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  );
  const field = new Float32Array(grid.length);
  for (let cells = 4; cells <= size; cells *= 2) {
    const weight = Math.pow(4 / cells, 0.62) * 0.54;
    const mask = cells - 1;
    const at = (x: number, y: number) => grid[(x & mask) + ((y & mask) << 8)];
    for (let i = 0; i < grid.length; i++) {
      const x = ((i % size) * cells) / size;
      const y = ((i >> 8) * cells) / size;
      const u = Math.floor(x),
        v = Math.floor(y);
      const a = T.MathUtils.smoothstep(x - u, 0, 1);
      const b = T.MathUtils.smoothstep(y - v, 0, 1);
      const lo = T.MathUtils.lerp(at(u, v), at(u + 1, v), a);
      const hi = T.MathUtils.lerp(at(u, v + 1), at(u + 1, v + 1), a);
      field[i] += (T.MathUtils.lerp(lo, hi, b) - 0.5) * weight;
    }
  }
  const pixels = new Uint8ClampedArray(grid.length * 4);
  for (let i = 0; i < grid.length; i++) {
    const x = i % size,
      y = i >> 8;
    const across =
      field[(y << 8) + ((x + 3) & 255)] - field[(y << 8) + ((x - 3) & 255)];
    const along =
      field[((y + 3) & 255) * size + x] - field[((y - 3) & 255) * size + x];
    pixels[4 * i] = (0.5 + field[i]) * 255;
    pixels[4 * i + 1] = (0.5 + field[x * size + y]) * 255;
    pixels[4 * i + 2] = (0.5 + (across - along) * 1.8) * 255;
    pixels[4 * i + 3] = 255;
  }
  const texture = new T.DataTexture(new Uint8Array(pixels.buffer), size, size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const vertex = /* glsl */ `
  attribute vec4 state;
  varying vec4 vState;
  varying vec2 p;
  void main() {
    vState = state;
    p = uv * 2. - 1.;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
  }`;

const cloud = /* glsl */ `
  varying vec4 vState;
  varying vec2 p;
  uniform sampler2D field;
  uniform bool thermal;
  void main() {
    float a = vState.x;
    float seed = vState.y;
    float kind = vState.z;
    vec2 uv = p*.35 + vec2(seed, seed*.53);
    vec3 n = texture2D(field, uv - a*vec2(.1,.34)).rgb;
    vec2 warp = (n.rg-.5)*.34;
    vec3 detail = texture2D(field, uv*1.72 + warp + vec2(a*.1,-a*.93)).rgb;
    float turbulence = (n.r-.5)*.74 + (detail.g-.5)*.52;
    float r = length(p);
    float edge = 1. - smoothstep(.72,1.,r);
    float density = clamp(.76 - length(p+warp) + turbulence,0.,1.);
    float opacity = smoothstep(0.,.40,density) * edge;
    float light = clamp(.39 + dot(p,vec2(-.21,.34)) + .66*turbulence
                        + .31*(n.b+detail.b-1.),0.,1.);
    vec3 col;
    if (kind < .5) {
      // The hot front rolls outward, then cools into dark, ragged soot.
      float heat = clamp(.98 + density*.51 - a*1.38 + turbulence*1.46 - r*.34,0.,1.);
      float coal = smoothstep(.05,.46,heat);
      float amber = smoothstep(.32,.85,heat);
      float white = smoothstep(.78,1.,heat);
      col = vec3(.014 + .048*light) + vec3(coal, amber*.61 + white*.33, amber*.035 + white*.52);
      if(thermal) col = vec3(.064 + .08*light + heat*heat*.91);
    } else if (kind < 1.5) {
      // Dense oil smoke, backlit on the lower face near a burning wreck.
      float scatter = .011+.15*light*light + .064*a;
      col = vec3(1.,.96,.89)*scatter + vec3(.29,.048,.005)*max(0.,.31-a)*(1.-p.y);
      if (thermal) col = vec3(.06 + .122*light + .18*max(0.,.65-a));
    } else {
      float haze = .47+.92*light;
      col = kind < 2.5 ? vec3(.48,.345,.216)*haze : vec3(.52,.50,.46)*haze;
      if(thermal) col = vec3((kind<2.5 ? .24 : .42)*haze);
      if (kind > 4.5) {
        // Long, intermittent ribbons of sand shearing along the ground.
        float strands = texture2D(field, vec2(p.x*.22-a*.5, p.y*.9)+seed+warp*.45).g;
        opacity *= smoothstep(.18,.72,strands + turbulence*.48);
        col = thermal ? vec3(.34) : vec3(.66,.49,.30);
      } else if (kind > 3.5) {
        float band = abs(r-.74+turbulence*.12);
        opacity = edge*(1.-smoothstep(.0,.11,band))*(.5+n.r);
      }
    }
    gl_FragColor = vec4(col, opacity*vState.w);
  }`;

const scar = /* glsl */ `
  varying vec4 vState;
  varying vec2 p;
  uniform float seconds;
  uniform sampler2D field;
  uniform bool thermal;
  void main() {
    vec3 rough = texture2D(field,p*.94+vState.y).rgb;
    vec3 grit = texture2D(field,p*4. + rough.rg*.18).rgb;
    float grain = (rough.g-.5)*.54+(grit.r-.5)*.23;
    float r = length(p)+grain;
    float lip = smoothstep(.2,.39,r)*(1.-smoothstep(.4,.60,r));
    float glow = exp(-.21*(seconds-vState.x))*smoothstep(.49,.82,grit.r)*lip;
    vec3 col = vec3(.023,.017,.013) + vec3(.15,.102,.069)*lip*(rough.b+.5+grain);
    col *= clamp(.78+grain*3.1+.44*p.y,.17,1.8);
    col += vec3(.64,.058,.006)*glow;
    if (thermal) col = vec3(col.r*.55 + glow*.39 + .27*exp(-.13*(seconds-vState.x)));
    gl_FragColor = vec4(col,(1.-smoothstep(.44,.95,r))*(1.-smoothstep(.78,1.,length(p))));
  }`;

// All scales, timings and impulses below are fictional animation parameters.
type Burst = {
  size: number;
  lift: number;
  life: number;
  tongues: number;
  sparks: number;
  shake: number;
  plume: number;
};
const shells: Burst[] = [
  {
    size: 2,
    lift: 0.95,
    life: 0.24,
    tongues: 3,
    sparks: 9,
    shake: 0.036,
    plume: 1,
  },
  {
    size: 5.2,
    lift: 1.23,
    life: 0.58,
    tongues: 6,
    sparks: 18,
    shake: 0.16,
    plume: 4,
  },
  {
    size: 12.6,
    lift: 1.52,
    life: 0.96,
    tongues: 13,
    sparks: 46,
    shake: 0.49,
    plume: 10,
  },
  {
    size: 15,
    lift: 2.27,
    life: 1.21,
    tongues: 16,
    sparks: 65,
    shake: 0.69,
    plume: 13,
  },
  {
    size: 20,
    lift: 1.38,
    life: 1.46,
    tongues: 22,
    sparks: 88,
    shake: 0.95,
    plume: 18,
  },
];
const tank: Burst = {
  size: 7.8,
  lift: 2.6,
  life: 1.04,
  tongues: 9,
  sparks: 30,
  shake: 0.14,
  plume: 8,
};
const truck: Burst = {
  size: 5.7,
  lift: 1.45,
  life: 1.22,
  tongues: 7,
  sparks: 17,
  shake: 0.09,
  plume: 6,
};
const fuel: Burst = {
  size: 18,
  lift: 2.65,
  life: 1.96,
  tongues: 18,
  sparks: 43,
  shake: 0.66,
  plume: 22,
};
const collapse: Burst = {
  size: 9.2,
  lift: 0.82,
  life: 0.63,
  tongues: 4,
  sparks: 23,
  shake: 0.18,
  plume: 3,
};

type Queued = { x: number; y: number; z: number; burst: Burst; delay: number };
type Wreck = { x: number; z: number; size: number; life: number; next: number };
const flame = 0,
  soot = 1,
  sand = 2,
  vapor = 3,
  wave = 4;
const random = Math.random;
const jitter = () => random() - 0.5;

class Puff {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  size = 0;
  life = 0;
  age = 0;
  seed = 0;
  kind = 0;
  depth = 0;
}
class Shard {
  pos = new T.Vector3();
  speed = new T.Vector3();
  size = 0;
  age = 0;
  life = 0;
  spin = 0;
  spark = false;
}

const ambient = 32,
  billboards = 1200,
  fragments = 570,
  craters = 192;

// One draw for the whole depth-sorted smoke/flame volume, one for physical
// fragments and one for the cooling craters. No GPU allocations at impact.
export class Effects {
  flash = 0;
  kick = 0;
  private now = 0;
  private quality = 2;
  private marks = 0;
  private lights = [
    new T.PointLight(0xff9f40, 0, 70, 1.4),
    new T.PointLight(0xff7030, 0, 60, 1.4),
  ];
  private puffs: Puff[] = [];
  private scraps: Shard[] = [];
  private freePuffs = Array.from({ length: billboards }, () => new Puff());
  private freeScraps = Array.from({ length: fragments }, () => new Shard());
  private visible: Puff[] = [];
  private fires: Wreck[] = [];
  private queue: Queued[] = [];
  private frustum = new T.Frustum();
  private bounds = new T.Sphere();
  private matrix = new T.Matrix4();
  private transform = new T.Object3D();
  private color = new T.Color();
  private direction = new T.Vector3();
  private zAxis = new T.Vector3(0, 0, 1);
  private uniforms = {
    thermal: { value: true },
    seconds: { value: 0 },
    field: { value: turbulence() },
  };
  private clouds: T.InstancedMesh;
  private scars: T.InstancedMesh;
  private chunks: T.InstancedMesh;

  constructor(scene: T.Scene) {
    const batch = (
      name: string,
      geometry: T.BufferGeometry,
      fragmentShader: string,
      count: number,
      order: number,
    ) => {
      geometry.setAttribute(
        "state",
        new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(
          T.DynamicDrawUsage,
        ),
      );
      const mesh = new T.InstancedMesh(
        geometry,
        new T.ShaderMaterial({
          uniforms: this.uniforms,
          vertexShader: vertex,
          fragmentShader,
          transparent: true,
          depthWrite: false,
        }),
        count,
      );
      mesh.name = name;
      mesh.count = 0;
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.clouds = batch(
      "Rolling flame and smoke",
      new T.PlaneGeometry(),
      cloud,
      billboards + ambient,
      7,
    );
    // Raise an asymmetric ejecta lip, with the scorched basin at ground level.
    const rim = new T.PlaneGeometry(1, 1, 14, 14).rotateX(-Math.PI / 2);
    const pos = rim.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const radius = 2 * Math.hypot(pos.getX(i), pos.getZ(i));
      pos.setY(
        i,
        0.045 * (1 + jitter()) * Math.exp(-((radius - 0.38) ** 2) / 0.012),
      );
    }
    this.scars = batch("Cooling blast cavities", rim, scar, craters, 1);
    const shard = new T.BoxGeometry();
    const corners = shard.getAttribute("position");
    for (let i = 0; i < corners.count; i++) {
      const x = corners.getX(i),
        y = corners.getY(i),
        z = corners.getZ(i);
      corners.setXYZ(
        i,
        x * (1 - 0.46 * z) + y * 0.23,
        y + 0.14 * z,
        z + 0.19 * x,
      );
    }
    this.chunks = new T.InstancedMesh(
      shard,
      new T.MeshBasicMaterial(),
      fragments,
    );
    this.chunks.name = "Ejecta";
    this.chunks.count = 0;
    this.chunks.frustumCulled = false;
    this.chunks.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(this.chunks, ...this.lights);
  }
  get stats() {
    return {
      particles: this.puffs.length,
      debris: this.scraps.length,
      fires: this.fires.length,
      marks: this.scars.count,
      queued: this.queue.length,
    };
  }
  private budget(n: number) {
    const density = [0.36, 0.62, 0.86, 1, 1.25][this.quality];
    return Math.max(
      1,
      Math.round(n * density * (1 - (0.55 * this.puffs.length) / billboards)),
    );
  }
  private puff(
    kind: number,
    x: number,
    y: number,
    z: number,
    size: number,
    life: number,
    vx: number,
    vy: number,
    vz: number,
  ) {
    const p = this.freePuffs.pop() ?? this.puffs.shift()!;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.z = z;
    p.size = size;
    p.life = life;
    p.seed = random() * 15;
    p.age = 0;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    this.puffs.push(p);
  }
  trail(x: number, y: number, z: number, heavy: boolean) {
    this.puff(
      vapor,
      x,
      y,
      z,
      (heavy ? 4.6 : 3.48) * (1 + jitter() * 0.32),
      2.7 + random() * 1.6,
      jitter(),
      0.72 + jitter(),
      jitter(),
    );
  }
  dust(x: number, z: number, size: number) {
    const n = this.budget(5 + size * 0.7);
    const offset = random() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = offset + i * 2.4 + jitter() * 0.23;
      const dx = Math.cos(a) * size,
        dz = Math.sin(a) * size;
      const v = 0.77 + random() * 1.77;
      this.puff(
        sand,
        x + dx * 0.33,
        0.56,
        z + dz * 0.33,
        size * (0.85 + random() * 0.72),
        1.83 + random() * 1.58,
        dx * v,
        size * (0.08 + random() * 0.27),
        dz * v,
      );
    }
  }
  ignite(x: number, z: number, radius: number, seconds: number) {
    // Repeated damage to the same site should prolong one source.
    const f = this.fires.find(
      (f) => Math.abs(f.x - x) < 0.05 && Math.abs(f.z - z) < 0.05,
    );
    if (f) {
      f.size = Math.max(f.size, radius);
      f.life = Math.max(f.life, seconds);
    } else {
      if (this.fires.length >= 32) this.fires.shift();
      this.fires.push({ x, z, size: radius, life: seconds, next: 0 });
    }
  }
  impact(x: number, z: number, i: number, dead: Target[], y = 0) {
    const primary = shells[i];
    this.burst(x, y, z, primary);
    const size = primary.size;
    if (y < 3.2 || i >= 2) {
      const idx = this.marks++ % craters;
      const d = this.transform;
      d.position.set(x, 0.04, z);
      d.rotation.set(0, random() * Math.PI * 2, 0);
      d.scale.set(size * (1.73 + random() * 0.38), size, size * 1.58);
      d.updateMatrix();
      this.scars.setMatrixAt(idx, d.matrix);
      const state = this.scars.geometry.getAttribute("state");
      state.setXYZW(idx, this.now, random() * 6, 0, 0);
      state.needsUpdate = this.scars.instanceMatrix.needsUpdate = true;
      this.scars.count = Math.min(this.marks, craters);
    }
    if (i === 4) {
      for (const sign of [-1, 1])
        this.schedule(
          x + sign * size * 0.48,
          2,
          z + jitter() * size,
          shells[2],
          0.22 + random() * 0.47,
        );
    }
    for (const { obj } of dead) {
      if (obj.kind === "troop") continue;
      const b =
        obj.kind === "Fuel tank"
          ? fuel
          : obj.w
            ? collapse
            : obj.kind === "tank"
              ? tank
              : truck;
      const delay = 0.11 + random() * (b === fuel ? 0.28 : 0.64);
      this.schedule(obj.x, b === fuel ? 5 : 1.6, obj.z, b, delay);
      this.ignite(
        obj.x,
        obj.z,
        b === collapse ? 6.2 : b.size * 0.47,
        (b === fuel ? 38 : 14) + random() * 15,
      );
      if (b === fuel)
        this.schedule(
          obj.x + jitter() * 10,
          2,
          obj.z + jitter() * 10,
          tank,
          delay + 1.03,
        );
    }
  }
  private schedule(
    x: number,
    y: number,
    z: number,
    burst: Burst,
    delay: number,
  ) {
    if (this.queue.length < 64) this.queue.push({ x, y, z, burst, delay });
  }
  private burst(x: number, y: number, z: number, b: Burst) {
    const r = b.size * (1 + jitter() * 0.22);
    this.flash = Math.max(this.flash, Math.min(1, b.shake * 1.86));
    this.kick = Math.max(this.kick, b.shake);
    const light =
      this.lights[0].intensity < this.lights[1].intensity
        ? this.lights[0]
        : this.lights[1];
    if (light.intensity < r * 145) {
      light.position.set(x, y + 0.51 * r, z);
      light.intensity = r * 145;
    }
    if (y < 3 || r > 5) {
      this.dust(x, z, b === collapse ? r * 1.48 : r * 0.74);
      if (r > 3)
        this.puff(wave, x, 0.18, z, 5.63 * r, 0.35 + r * 0.022, 0, 0, 0);
    }
    this.puff(flame, x, y + r * 0.24, z, r * 1.97, b.life, 0, r * 0.78, 0);
    const n = this.budget(b.tongues);
    const skew = jitter() * r;
    for (let i = 0; i < n; i++) {
      const angle = i * 2.4 + random() * 0.4;
      const scale = r * (0.47 + random() * 0.94);
      const vx = Math.cos(angle) * scale,
        vz = Math.sin(angle) * scale;
      this.puff(
        flame,
        x + vx * 0.11,
        y + r * 0.17,
        z + vz * 0.11,
        r * (0.69 + random() * 0.93),
        b.life * (0.64 + random() * 0.68),
        vx * 1.54 + skew,
        r * b.lift * (0.35 + random() * 0.73),
        vz * 1.54,
      );
    }
    const p = this.budget(b.plume);
    for (let j = 0; j < p; j++) {
      this.puff(
        soot,
        x + jitter() * r,
        y + r * 0.34,
        z + jitter() * r,
        r * (0.78 + random() * 0.71),
        2.5 + random() * 3.24,
        jitter() * r * 2,
        r * b.lift * (0.49 + random() * 0.6),
        jitter() * r * 2,
      );
    }
    const count = this.budget(b.sparks);
    for (let j = 0; j < count; j++) {
      const s = this.freeScraps.pop() ?? this.scraps.shift()!;
      s.spark = j % 4 !== 0 && b !== collapse;
      const a = random() * Math.PI * 2;
      const speed =
        (3 + Math.sqrt(r) * 7) * (random() + 0.48) * (s.spark ? 1.6 : 0.63);
      s.pos.set(x + jitter() * r * 0.33, y + 1, z + jitter() * r * 0.33);
      s.speed.set(
        Math.cos(a) * speed,
        speed * (0.26 + random()),
        Math.sin(a) * speed,
      );
      s.spin = 4 + jitter() * 18;
      s.age = 0;
      s.life = s.spark ? 0.31 + random() * 0.92 : 6 + random() * 3;
      s.size = s.spark
        ? 0.052 + random() * 0.11
        : Math.min(1.6, r * (0.022 + random() * 0.081));
      this.scraps.push(s);
    }
  }
  private updateSources(dt: number) {
    this.flash *= Math.exp(-dt * 12.5);
    this.kick *= Math.exp(-dt * 7.6);
    for (const light of this.lights) light.intensity *= Math.exp(-dt * 6.7);
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if ((q.delay -= dt) > 0) continue;
      this.burst(q.x, q.y, q.z, q.burst);
      this.queue.splice(i, 1);
    }
    const interval = [0.43, 0.3, 0.23, 0.19, 0.15][this.quality];
    let first: Wreck | undefined, second: Wreck | undefined;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.fires.splice(i, 1);
        continue;
      }
      if (f.life > 3) {
        if (!first || first.size < f.size) {
          second = first;
          first = f;
        } else if (!second || second.size < f.size) second = f;
      }
      f.next -= dt;
      if (f.next > 0) continue;
      f.next = interval * (1 + jitter() * 0.43);
      const size = f.size * Math.min(1, 0.38 + f.life * 0.093);
      const x = f.x + jitter() * size * 0.89,
        z = f.z + jitter() * size * 0.89;
      this.puff(
        soot,
        x,
        1.52,
        z,
        size * (2.5 + jitter()),
        4.6 + random() * 2.2,
        jitter() * 2,
        6 + size * 0.81 + random() * 2,
        jitter() * 2,
      );
      if (f.life > 3) {
        this.puff(
          flame,
          x,
          1.1,
          z,
          size * (1.71 + jitter()),
          0.84 + random() * 0.42,
          jitter(),
          size * 1.04 + random(),
          jitter(),
        );
      }
    }
    // Spend the same two light slots on flickering wrecks as the initial
    // impulses decay. A fresh detonation takes precedence over either fire.
    for (let i = 0; i < 2; i++) {
      const fire = i === 0 ? first : second;
      if (!fire) continue;
      const light = this.lights[i];
      const flicker =
        1 +
        0.14 * Math.sin(this.now * 15 + fire.x) +
        0.11 * Math.sin(this.now * 22 + fire.z);
      const power =
        fire.size * 13 * flicker * T.MathUtils.smoothstep(fire.life, 3, 7);
      if (light.intensity <= power) {
        light.position.set(fire.x, 2.4 + fire.size * 0.22, fire.z);
        light.intensity = power;
      }
    }
  }

  private updateShards(dt: number, thermal: boolean) {
    const d = this.transform;
    let active = 0,
      shown = 0;
    for (const s of this.scraps) {
      s.age += dt;
      if (s.age > s.life) {
        this.freeScraps.push(s);
        continue;
      }
      this.scraps[active++] = s;
      if (s.speed.lengthSq() > 0) {
        s.speed.y -= 22 * dt;
        if (s.spark) s.speed.multiplyScalar(Math.exp(-dt * 1.55));
        s.pos.addScaledVector(s.speed, dt);
        if (s.pos.y < s.size * 0.3) {
          if (s.spark) {
            s.age = s.life;
            continue;
          }
          s.pos.y = s.size * 0.3;
          if (s.speed.y < -4) {
            s.speed.y *= -0.23;
            s.speed.x *= 0.58;
            s.speed.z *= 0.58;
          } else s.speed.setScalar(0); // sleep until recycled
        }
      }
      d.position.copy(s.pos);
      d.scale.setScalar(s.size);
      if (s.spark) {
        const t = 1 - s.age / s.life;
        const length = s.speed.length() * 0.065;
        d.scale.z = length;
        d.quaternion.setFromUnitVectors(
          this.zAxis,
          this.direction.copy(s.speed).normalize(),
        );
        d.position.addScaledVector(s.speed, -0.0325);
        this.color.setRGB(1 + t, t * t * 0.97, t * t * t * 0.39);
        if (thermal) this.color.setScalar(0.43 + t);
      } else {
        const t = s.age * s.spin;
        if (s.speed.lengthSq()) d.rotation.set(t, t * 0.61, t * 0.74);
        else d.rotation.set(0, s.spin, 0.14);
        d.scale.y *= 0.31;
        d.scale.z *= 1.52;
        d.scale.multiplyScalar(Math.min(1, s.life - s.age));
        const glow = Math.exp(-s.age * 4);
        this.color.setRGB(0.043 + glow * 0.84, 0.034 + glow * 0.13, 0.021);
        if (thermal) this.color.setScalar(0.067 + glow * 0.89);
      }
      d.updateMatrix();
      this.chunks.setMatrixAt(shown, d.matrix);
      this.chunks.setColorAt(shown++, this.color);
    }
    this.scraps.length = active;
    this.chunks.count = shown;
    if (shown)
      this.chunks.instanceColor!.needsUpdate =
        this.chunks.instanceMatrix.needsUpdate = true;
  }

  private driftingSand(
    state: T.BufferAttribute | T.InterleavedBufferAttribute,
  ) {
    // These wisps are independent of the impact pool. Stagger lifetimes and
    // wrap along the valley only after the wisp leaves the compound.
    const d = this.transform;
    const total = [8, 14, 23, 28, ambient][this.quality];
    let count = 0;
    for (let i = 0; i < total; i++) {
      const phase =
        (i * 0.618034 + this.now * (0.0048 + 0.00036 * (i % 7))) % 1;
      const x = phase * 780 - 390;
      const z =
        ((i * 187.27) % 490) -
        245 -
        0.21 * x +
        6 * Math.sin(this.now * 0.19 + i);
      const width = 72 + 22 * Math.sin(i * 12.33);
      this.bounds.center.set(x, 0.76 + (i % 4) * 0.43, z);
      this.bounds.radius = width * 0.6;
      if (!this.frustum.intersectsSphere(this.bounds)) continue;
      d.position.copy(this.bounds.center);
      d.scale.set(width, 13 + 4 * (i % 3), 1);
      d.rotation.set(-Math.PI / 2, 0.21 + 0.067 * Math.sin(i), 0, "YXZ");
      d.updateMatrix();
      this.clouds.setMatrixAt(count, d.matrix);
      const fade = Math.sin(Math.PI * phase);
      state.setXYZW(
        count++,
        this.now * 0.22,
        i * 0.162,
        5,
        0.145 * fade * fade,
      );
    }
    return count;
  }

  private updateClouds(dt: number, camera: T.Camera) {
    this.frustum.setFromProjectionMatrix(
      this.matrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    const view = camera.matrixWorldInverse.elements;
    this.visible.length = 0;
    const wind = 4.12 + Math.sin(this.now * 0.82) * 0.96;
    let active = 0;
    for (const p of this.puffs) {
      p.age += dt;
      if (p.age >= p.life) {
        this.freePuffs.push(p);
        continue;
      }
      this.puffs[active++] = p;
      const drag = p.kind === flame ? 2.36 : p.kind === sand ? 1.86 : 0.82;
      const retain = Math.exp(-dt * drag);
      const follow = p.kind === wave ? 0 : p.kind === sand ? 0.36 : 1;
      p.vx += (wind * follow - p.vx) * (1 - retain);
      p.vz +=
        ((-1.15 + 0.61 * Math.sin(this.now + p.seed)) * follow - p.vz) *
        (1 - retain);
      if (p.kind === flame) p.vy *= retain;
      if (p.kind === soot) p.vy += (4.2 - p.vy) * (1 - retain);
      if (p.kind === sand) p.vy *= retain;
      p.x += dt * p.vx;
      p.y += dt * p.vy;
      p.z += dt * p.vz;
      this.bounds.center.set(p.x, p.y, p.z);
      this.bounds.radius = p.size * 1.64;
      if (!this.frustum.intersectsSphere(this.bounds)) continue;
      p.depth = -(view[2] * p.x + view[6] * p.y + view[10] * p.z + view[14]);
      if (p.depth > 0) this.visible.push(p);
    }
    this.puffs.length = active;
    this.visible.sort((a, b) => b.depth - a.depth);
    const state = this.clouds.geometry.getAttribute("state");
    const d = this.transform;
    let count = this.driftingSand(state);
    for (const p of this.visible) {
      const a = p.age / p.life;
      let scale: number, alpha: number;
      if (p.kind === flame) {
        scale = p.size * (0.4 + 0.84 * (1 - Math.exp(-a * 11)) - 0.38 * a * a);
        alpha = 1 - T.MathUtils.smoothstep(a, 0.51, 1);
      } else if (p.kind === wave) {
        scale = p.size * (0.18 + 0.82 * (1 - (1 - a) ** 2));
        alpha = 0.73 * (1 - a);
      } else if (p.kind === sand) {
        scale = p.size * (0.61 + 1.12 * a);
        alpha = 0.74 * (1 - a);
      } else if (p.kind === vapor) {
        scale = p.size * (0.94 + a * 1.16);
        alpha = 0.49 * (1 - a) * T.MathUtils.smoothstep(p.depth, 2, 9);
      } else {
        scale = p.size * (0.51 + 1.63 * a);
        alpha =
          0.93 *
          T.MathUtils.smoothstep(p.age, 0, 0.49) *
          (1 - T.MathUtils.smoothstep(a, 0.34, 1));
      }
      d.position.set(p.x, p.y, p.z);
      d.scale.setScalar(scale);
      if (p.kind === wave) {
        d.rotation.set(-Math.PI / 2, 0, p.seed, "XYZ");
      } else {
        d.quaternion.copy(camera.quaternion);
        d.rotateZ(((p.seed % 2) - 1) * (0.46 + a * 1.09));
        d.scale.y *= p.kind === sand ? 0.63 : p.kind === flame ? 1.27 : 1.04;
      }
      d.updateMatrix();
      this.clouds.setMatrixAt(count, d.matrix);
      state.setXYZW(count++, a, p.seed, p.kind, alpha);
    }
    this.clouds.count = count;
    if (count)
      state.needsUpdate = this.clouds.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, camera: T.Camera, thermal: boolean, quality = 2) {
    this.quality = quality;
    this.now += dt;
    this.uniforms.thermal.value = thermal;
    this.uniforms.seconds.value = this.now;
    this.updateSources(dt);
    this.updateShards(dt, thermal);
    this.updateClouds(dt, camera);
  }
  dispose() {
    for (const b of [this.clouds, this.scars, this.chunks]) {
      b.removeFromParent();
      b.geometry.dispose();
      (b.material as T.Material).dispose();
      b.dispose();
    }
    for (const light of this.lights) {
      light.removeFromParent();
      light.dispose();
    }
    this.uniforms.field.value.dispose();
  }
}
