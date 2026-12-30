import { blockCenter } from "./regions.ts";
import * as THREE from "three";
import { structure } from "./collapse.ts";

export type Building = {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind: string;
  readonly damageStage: number;
  damage: (fractionLost: number, impactX: number, impactZ: number) => void;
  update: (
    dt: number,
    dust: (x: number, z: number, size: number) => void,
  ) => boolean;
  destroy: () => void;
};

type Plan = [
  kind: string,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
];

// Each block has a vehicle yard to the south. The loading doors face that yard.
const plans: Record<string, Plan[]> = {
  airfield: [
    ["Hangar", -19, -15, 30, 27, 11],
    ["Warehouse", 17, -22, 30, 14, 6],
    ["Substation", 10, -5, 14, 10, 4.5],
    ["Relay", 28, -5, 10, 10, 20],
  ],
  quarters: [
    ["Barracks", -18, -23, 30, 13, 6],
    ["Barracks", 18, -23, 30, 13, 6],
    ["Barracks", -18, -6, 30, 12, 4],
    ["Depot", 18, -6, 30, 12, 5],
  ],
  fuel: [
    ["Fuel tank", -25, -19, 17, 17, 10],
    ["Fuel tank", -4, -19, 17, 17, 10],
    ["Substation", -14, -4, 24, 9, 4.5],
    ["Depot", 21, -14, 22, 27, 7],
  ],
  command: [
    ["Command", 0, -15, 30, 22, 12],
    ["Radar", -26, -15, 17, 17, 18],
    ["Control tower", 26, -22, 12, 12, 24],
    ["Substation", 26, -5, 15, 10, 4.5],
  ],
  logistics: [
    ["Warehouse", -23, -15, 21, 28, 8],
    ["Warehouse", 2, -15, 21, 28, 8],
    ["Depot", 26, -22, 16, 15, 5],
    ["Substation", 26, -5, 16, 11, 4.5],
  ],
  signals: [
    ["Radar", 24, -16, 19, 19, 19],
    ["Depot", -20, -23, 26, 13, 5],
    ["Barracks", -20, -6, 26, 12, 5],
    ["Relay", 4, -13, 13, 14, 29],
  ],
};

const districts = [
  ["quarters", "airfield", "fuel", "logistics", "signals"],
  ["signals", "fuel", "command", "airfield", "quarters"],
  ["logistics", "airfield", "logistics", "fuel", "airfield"],
  ["airfield", "quarters", "signals", "quarters", "logistics"],
];

const concrete = 0xb5ab96;
const trim = 0xe9e3ce;
const iron = 0x535553;
const dark = 0x323331;
const glass = 0x24353d;
const pipe = 0xcbcabf;
const red = 0xbc4731;
const ochre = 0xe6a43b;
const roofPaint = [0x89887c, 0x777e70, 0x9b9485, 0x778389, 0xb7b09c];

// All scale-dependent detail is sampled in metres, regardless of mesh dimensions.
function surfaceTexture(random: () => number) {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const pattern = Float32Array.from({ length: 32 * 32 }, random);
  function noise(x: number, y: number) {
    const at = (u: number, v: number) => pattern[(u & 31) + (v & 31) * 32];
    const u = Math.floor(x),
      v = Math.floor(y);
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(u, v), at(u + 1, v), x - u),
      THREE.MathUtils.lerp(at(u, v + 1), at(u + 1, v + 1), x - u),
      y - v,
    );
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const stain = noise(x / 8, y / 8);
      const streak = noise(x / 2, y / 32);
      const seam = x % 64 === 0 || y === 0 ? 58 : 0;
      const value = 137 + 61 * stain + 31 * streak + 49 * random() - seam;
      const i = (x + size * y) * 4;
      pixels[i] = Math.min(value, 255);
      pixels[i + 1] = Math.min(value - 6 * (1 - stain), 255);
      pixels[i + 2] = Math.min(value - 12 * (1 - stain), 255);
      pixels[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  // Take centred derivatives across the periodic seams for chipped paint relief.
  const normals = new Uint8Array(pixels.length);
  const height = (x: number, y: number) =>
    pixels[4 * ((x & 255) + (y & 255) * size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (x + y * size);
      normals[i] = 128 + (height(x - 1, y) - height(x + 1, y)) * 0.45;
      normals[i + 1] = 128 + (height(x, y - 1) - height(x, y + 1)) * 0.45;
      normals[i + 2] = normals[i + 3] = 255;
    }
  const normalMap = new THREE.DataTexture(normals, size, size);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.generateMipmaps = true;
  normalMap.needsUpdate = true;
  const surface = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap: map,
    metalness: 0.11,
  });
  surface.userData.cold = true;
  surface.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `#include <uv_vertex>
      vec3 p = (instanceMatrix * vec4(position,1.)).xyz;
      vMapUv = vec2(p.x + p.z * .43, p.z + p.y) * .125;
      if (abs(normal.y) > .95) vMapUv = p.xz * .125;
      else if (abs(normal.x) > .95) vMapUv = p.zy * .125;
      vNormalMapUv = vRoughnessMapUv = vMapUv;`,
    );
  };
  return surface;
}

// Soft darkening at slab edges, vent bases and equipment contact points.
function occlusionMaterial() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const dx = Math.max(0, Math.abs(i - 31.5) - 22);
      const dy = Math.max(0, Math.abs(j - 31.5) - 22);
      pixels[(i + j * size) * 4 + 3] = Math.round(
        160 * Math.exp(-0.044 * (dx * dx + dy * dy)),
      );
    }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
  });
}

type Role =
  | "trim"
  | "glass"
  | "base"
  | "wall"
  | "roof"
  | "shade"
  | "dish"
  | "skin"
  | "cap";
export type Part = {
  role: Role;
  batch: Batch;
  slot: number;
  matrix: THREE.Matrix4;
  color: THREE.Color;
};

// Pack identical parts from all districts into one draw call. Destruction swaps
// out only the affected slots. Spare capacity for debris costs no render time.
class Batch {
  private active: Part[] = [];
  private capacity = 0;
  private mesh!: THREE.InstancedMesh;
  private geometry: THREE.BufferGeometry;
  private material: THREE.Material;
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material) {
    this.geometry = geometry;
    this.material = material;
  }
  // Lowest support of the transformed primitive relative to its local origin.
  // Box support is the projection onto the vertical axis of all three edges.
  // For a cylinder, the two radial axes contribute a single ellipse.
  support(m: THREE.Matrix4) {
    const { 1: a, 5: b, 9: c } = m.elements;
    if (this.geometry instanceof THREE.CylinderGeometry)
      return (Math.hypot(a, c) + Math.abs(b)) * 0.5;
    if (this.geometry instanceof THREE.LatheGeometry) {
      // The dish is a paraboloid, with its vertex at the origin.
      const offset = Math.hypot(a, c);
      const r = b > 0 ? Math.min(0.5, offset / (1.68 * b)) : 0.5;
      return r * (offset - 0.84 * b * r);
    }
    return (Math.abs(a) + Math.abs(b) + Math.abs(c)) * 0.5;
  }
  part(
    matrix: THREE.Matrix4,
    paint: number,
    rubble: boolean,
    role: Role,
  ): Part {
    const part = {
      role,
      batch: this,
      slot: -1,
      matrix,
      color: new THREE.Color(paint),
    };
    if (!rubble) this.active.push(part);
    this.capacity++;
    return part;
  }
  private write(p: Part, i: number) {
    p.slot = i;
    this.mesh.setMatrixAt(i, p.matrix);
    this.mesh.setColorAt(i, p.color);
    this.mesh.instanceMatrix.addUpdateRange(i * 16, 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.addUpdateRange(i * 3, 3);
    this.mesh.instanceColor!.needsUpdate = true;
  }
  build(scene: THREE.Scene) {
    const mesh = (this.mesh = new THREE.InstancedMesh(
      this.geometry,
      this.material,
      this.capacity,
    ));
    mesh.count = this.active.length;
    mesh.castShadow = mesh.receiveShadow = !this.material.transparent;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 820);
    this.active.forEach((p, i) => {
      p.slot = i;
      mesh.setMatrixAt(i, p.matrix);
      mesh.setColorAt(i, p.color);
    });
    scene.add(mesh);
  }
  move(p: Part) {
    this.mesh.setMatrixAt(p.slot, p.matrix);
    this.mesh.instanceMatrix.addUpdateRange(p.slot * 16, 16);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  stain(p: Part, amount: number) {
    p.color.multiplyScalar(amount);
    this.mesh.setColorAt(p.slot, p.color);
    this.mesh.instanceColor!.addUpdateRange(p.slot * 3, 3);
    this.mesh.instanceColor!.needsUpdate = true;
  }
  remove(p: Part) {
    if (p.slot < 0) return;
    const tail = this.active.pop()!;
    if (p !== tail) {
      this.active[p.slot] = tail;
      this.write(tail, p.slot);
    }
    this.mesh.count--;
    p.slot = -1;
  }
  add(p: Part) {
    this.write(p, this.active.length);
    this.active.push(p);
    this.mesh.count++;
  }
}

// Parabolic reflector, local Y points towards the feed horn.
function reflector() {
  const points = [];
  for (let j = 0; j <= 8; j++) {
    const radius = j / 16;
    points.push(new THREE.Vector2(radius, radius * radius * 0.84));
  }
  return new THREE.LatheGeometry(points, 32);
}

export function buildings(scene: THREE.Scene): Building[] {
  let seed = 35024;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const surface = surfaceTexture(random);
  const dishSurface = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  dishSurface.userData.cold = true;
  const budget = { slots: 512 };
  const cube = new Batch(new THREE.BoxGeometry(), surface);
  const round = new Batch(new THREE.CylinderGeometry(0.5, 0.5, 1, 24), surface);
  const rod = new Batch(new THREE.CylinderGeometry(0.5, 0.5, 1, 7), surface);
  const dish = new Batch(reflector(), dishSurface);
  const shadow = new Batch(
    new THREE.PlaneGeometry().rotateX(-Math.PI / 2),
    occlusionMaterial(),
  );
  const beacon = new Batch(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial(),
  );
  const list: Building[] = [];
  const transform = new THREE.Object3D();

  function assemble(
    plan: Plan,
    centerX: number,
    centerZ: number,
    flip: number,
  ) {
    const [kind, offset, dz, w, d, h] = plan;
    const x = centerX + offset * flip,
      z = centerZ + dz;
    const paint = roofPaint[Math.floor(random() * roofPaint.length)];
    const model: Part[] = [],
      ruins: Part[] = [];
    let rubble = false;
    // Keep detail variation separate from the district layout seed.
    let wearSeed = Math.imul(x + 257, 7151) + z;
    const wear = () =>
      (wearSeed = (Math.imul(wearSeed, 1664525) + 1013904223) >>> 0) /
      4294967296;
    const variant = Math.floor(wear() * 4);
    const patina = 0.73 + wear() * 0.48;

    function piece(
      shape: Batch,
      color: number,
      u: number,
      y: number,
      v: number,
      width: number,
      height: number,
      depth: number,
      rx = 0,
      ry = 0,
      rz = 0,
      role: Role = shape === shadow
        ? y < 0.1
          ? "base"
          : "shade"
        : shape === dish
          ? "dish"
          : color === glass
            ? "glass"
            : "trim",
    ) {
      transform.position.set(x + u, y, z + v);
      transform.rotation.set(rx, ry, rz);
      transform.scale.set(width, height, depth);
      transform.updateMatrix();
      // Keep irregular fragments grounded after rotation so that their
      // broad sides stay visible above the concrete foundation.
      if (rubble && width > 0.7 && shape === cube) {
        transform.matrix.elements[13] = Math.max(
          y,
          shape.support(transform.matrix) + 0.08,
        );
      }
      const part = shape.part(transform.matrix.clone(), color, rubble, role);
      if (role === "wall" || role === "roof") {
        part.color.multiplyScalar(patina * (0.86 + 0.25 * wear()));
      }
      (rubble ? ruins : model).push(part);
    }
    function box(
      color: number,
      u: number,
      y: number,
      v: number,
      width: number,
      height: number,
      depth: number,
      rz = 0,
      role?: Role,
    ) {
      piece(cube, color, u, y, v, width, height, depth, 0, 0, rz, role);
    }
    function ao(u: number, y: number, v: number, width: number, depth: number) {
      piece(shadow, 0xffffff, u, y + 0.045, v, width * 1.25, 1, depth * 1.25);
    }
    function cylinder(
      color: number,
      u: number,
      y: number,
      v: number,
      diameter: number,
      height: number,
      role?: Role,
    ) {
      piece(
        diameter >= 1.8 ? round : rod,
        color,
        u,
        y,
        v,
        diameter,
        height,
        diameter,
        0,
        0,
        0,
        role,
      );
    }
    function light(u: number, y: number, v: number) {
      piece(beacon, 0xff4229, u, y, v, 0.28, 0.35, 0.28);
    }
    function ac(u: number, y: number, v: number) {
      ao(u, y, v, 3, 2.1);
      box(dark, u, y + 0.23, v, 2.3, 0.4, 1.42);
      box(pipe, u, y + 0.76, v, 2.5, 0.9, 1.6);
      for (const i of [-0.57, 0.57])
        cylinder(iron, u + i, y + 1.23, v, 0.86, 0.06);
      box(iron, u, y + 0.75, v + 0.8, 2, 0.48, 0.06);
    }
    function doors(u: number, v: number, width: number, height: number) {
      box(dark, u, height / 2, v, width + 0.5, height + 0.5, 0.4);
      for (const side of [-1, 1]) {
        box(
          iron,
          u + side * width * 0.255,
          height / 2,
          v + 0.21,
          width * 0.48,
          height,
          0.12,
        );
        box(
          ochre,
          u + side * (width * 0.5 + 0.32),
          0.62,
          v + 0.35,
          0.25,
          1.24,
          0.25,
        );
      }
      box(trim, u, height + 0.32, v + 0.38, width + 0.92, 0.19, 0.95);
    }
    // Stencilled district numbers are thin strips of paint on service roofs.
    function stencil(u: number, y: number, v: number) {
      const number = 1 + (centerX / 96 + 2) + (centerZ / 90 + 1.5) * 5;
      const masks = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
      for (let digit = 0; digit < 2; digit++) {
        const mask = masks[digit ? number % 10 : Math.floor(number / 10)];
        const a = u + (digit ? 1.02 : -1.02);
        const segments = [
          [0, -1.4],
          [0.7, -0.7],
          [0.7, 0.7],
          [0, 1.4],
          [-0.7, 0.7],
          [-0.7, -0.7],
          [0, 0],
        ];
        segments.forEach(([du, dv], bit) => {
          if (mask & (1 << bit))
            box(
              trim,
              a + du,
              y,
              v + dv,
              du ? 0.33 : 1.2,
              0.035,
              du ? 1.15 : 0.33,
            );
        });
      }
    }
    function crates(u: number, v: number) {
      ao(u, 0, v, 3, 1.4);
      for (let row = 0; row < 3; row++) {
        const a = u + (row === 1 ? 0.72 : -0.72);
        const y = row < 2 ? 0.59 : 1.76;
        box(row === 2 ? 0x816549 : 0x636146, a, y, v, 1.36, 1.15, 1.25);
        for (const side of [-1, 1])
          box(iron, a + 0.39 * side, y, v, 0.095, 1.19, 1.29);
      }
    }
    function railings(y: number, width: number, depth: number) {
      for (const side of [-1, 1]) {
        box(iron, 0, y + 0.95, (side * depth) / 2, width, 0.09, 0.09);
        box(iron, (side * width) / 2, y + 0.95, 0, 0.09, 0.09, depth);
        for (const s of [-1, 0, 1])
          box(
            iron,
            (side * width) / 2,
            y + 0.5,
            (s * depth) / 2,
            0.12,
            1,
            0.12,
          );
      }
    }
    function windows(y: number, v: number, width: number) {
      const panes = Math.floor(width / 3.5);
      const pitch = width / panes;
      box(iron, 0, y, v, width + 0.1, 1.55, 0.14);
      for (let i = 0; i < panes; i++) {
        const u = (i - (panes - 1) / 2) * pitch;
        box(glass, u, y, v + 0.08, pitch - 0.22, 1.3, 0.1);
      }
      box(concrete, 0, y + 0.92, v + 0.3, width + 0.65, 0.18, 0.88);
    }

    // Separate bays let an impact expose the interior without revealing a solid block.
    function shell(
      tint: number,
      width: number,
      depth: number,
      bottom: number,
      height: number,
      centerZ = 0,
    ) {
      const y = bottom + height / 2;
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const t = (i + 0.5) / 4 - 0.5;
          box(
            tint,
            width * t,
            y,
            centerZ + sign * (depth / 2 - 0.17),
            width / 4 - 0.014,
            height,
            0.34,
            0,
            "wall",
          );
          box(
            tint,
            sign * (width / 2 - 0.17),
            y,
            centerZ + depth * t,
            0.34,
            height,
            depth / 4 - 0.014,
            0,
            "wall",
          );
        }
        for (const v of [-0.36, 0, 0.36]) {
          box(
            iron,
            sign * width * 0.42,
            y,
            centerZ + depth * v,
            0.37,
            height,
            0.37,
            0,
            "wall",
          );
        }
      }
      if (!bottom) {
        box(0x584d42, 0, 0.09, 0, width, 0.18, depth, 0, "base");
        crates(-width * 0.26, -depth * 0.32);
        crates(width * 0.24, depth * 0.18);
      }
    }
    function slab(
      tint: number,
      y: number,
      v: number,
      width: number,
      height: number,
      depth: number,
    ) {
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 4; i++)
          box(
            tint,
            width * ((i + 0.5) / 4 - 0.5),
            y,
            v + (depth * (j - 1)) / 3,
            width / 4 - 0.018,
            height,
            depth / 3 - 0.018,
            0,
            "roof",
          );
    }
    ao(0, 0, 0, w, d);
    if (kind === "Hangar" || kind === "Warehouse") {
      // Raised spine with corrugated sheet metal and separate skylight strips.
      const rise = h * 0.23,
        eave = h - rise;
      const slope = Math.atan2(rise, w / 2);
      const span = Math.hypot(w / 2, rise);
      shell(concrete, w, d, 0, eave);
      box(iron, 0, 0.21, 0, w + 0.28, 0.42, d + 0.28, 0, "base");
      for (let i = 0; i < 6; i++)
        for (const side of [-1, 1])
          box(
            paint,
            0,
            eave + (rise * (i + 0.5)) / 6,
            side * (d / 2 - 0.14),
            w * (1 - (i + 1) / 7),
            rise / 6 + 0.04,
            0.28,
          );
      for (let i = -1; i <= 1; i++) {
        const z = i * d * 0.31;
        box(iron, 0, eave - 0.15, z, w, 0.3, 0.18);
        for (const side of [-1, 1]) {
          box(
            iron,
            side * w * 0.17,
            eave + rise * 0.4,
            z,
            Math.hypot(w * 0.34, rise * 0.8),
            0.17,
            0.19,
            -side * Math.atan2(rise * 0.8, w * 0.34),
          );
        }
      }
      for (const side of [-1, 1]) {
        const angle = -side * slope;
        for (let i = 0; i < 4; i++)
          box(
            paint,
            (side * w) / 4,
            h - rise / 2,
            (d + 0.85) * ((i + 0.5) / 4 - 0.5),
            span + 0.56,
            0.34,
            (d + 0.85) / 4 - 0.025,
            angle,
            "roof",
          );
        for (let i = -4; i <= 4; i++) {
          const v = (i * d) / 8;
          box(
            pipe,
            (side * w) / 4,
            h - rise / 2 + 0.18,
            v,
            span + 0.42,
            0.12,
            0.12,
            angle,
          );
          box(paint, side * w * 0.5, eave / 2, v, 0.3, eave, 0.31);
        }
        // Ventilator banks alternate with lighter skylights on sheet roofs.
        const skylights =
          variant === 1 ? [-0.31 * d, 0, 0.31 * d] : [-d / 4, d / 4];
        for (const v of skylights) {
          const run = (variant === 1 ? 0.22 : 0.35) * d;
          const offset = variant === 3 ? 0.34 : 0.28;
          box(
            iron,
            side * w * offset,
            h - rise * (offset * 2) + 0.29,
            v,
            1.82,
            0.33,
            run,
            angle,
          );
          box(
            variant === 0 ? 0x41586a : 0x9daeb0,
            side * w * offset,
            h - rise * (offset * 2) + 0.48,
            v,
            1.48,
            0.1,
            run - 0.24,
            angle,
          );
          if (variant === 0 || variant === 2) {
            for (const near of [-0.29, 0, 0.29]) {
              box(
                pipe,
                side * w * offset,
                h - rise * offset * 2 + 0.55,
                v + run * near,
                1.67,
                0.055,
                0.09,
                angle,
              );
            }
          }
        }
        box(iron, side * (w / 2 + 0.24), eave, 0, 0.26, 0.4, d + 0.84);
      }
      box(trim, 0, h + 0.25, 0, 0.56, 0.27, d + 0.86);
      doors(0, d / 2, w * 0.74, eave * 0.84);
      box(dark, 0, eave + 0.53, d / 2, 5, 0.62, 0.23);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const u = side * w * (0.045 + i * 0.09);
          box(glass, u, eave * 0.62, d / 2 + 0.33, w * 0.072, 0.85, 0.11);
          box(paint, u, eave * 0.31, d / 2 + 0.33, 0.09, eave * 0.61, 0.1);
        }
        box(iron, side * w * 0.5, eave * 0.79, 0, 0.32, 1.12, d * 0.94);
        for (let j = -4; j < 4; j++) {
          box(
            glass,
            side * (w * 0.5 + 0.17),
            eave * 0.79,
            ((j + 0.5) * d) / 8,
            0.1,
            0.84,
            d * 0.099,
          );
        }
      }
      if (kind === "Hangar") crates(w * 0.422, d / 2 + 1.23);
      for (const v of variant === 1
        ? [-d * 0.25, d * 0.25]
        : [-d * 0.37, 0, d * 0.37]) {
        cylinder(iron, 0, h + 0.43, v, 1.36, 0.74);
        cylinder(pipe, 0, h + 0.88, v, 1.63, 0.24);
      }
    } else if (kind === "Fuel tank") {
      const diameter = w * 0.89;
      cylinder(iron, 0, 0.44, 0, w, 0.88, "base");
      cylinder(0xd0cdc2, 0, h * 0.5, 0, diameter, h, "skin");
      for (const level of [0.14, 0.36, 0.58, 0.8, 0.99]) {
        const band = level === 0.8;
        cylinder(
          band ? red : paint,
          0,
          h * level,
          0,
          diameter + 0.14,
          band ? 0.63 : 0.16,
          "skin",
        );
      }
      cylinder(pipe, 0, h + 0.15, 0, diameter + 0.28, 0.29, "cap");
      cylinder(0xaca89c, 0, h + 0.31, 0, diameter - 0.45, 0.08);
      stencil(-3.72, h + 0.405, 0);
      cylinder(iron, 0, h + 0.5, 0, 2, 0.37);
      cylinder(trim, 0, h + 0.83, 0, 2.36, 0.3);
      for (const side of [-1, 1]) {
        cylinder(
          iron,
          side * 0.5,
          h * 0.5 + 0.5,
          diameter / 2 + 0.18,
          0.12,
          h + 1,
        );
        box(
          iron,
          side * 0.55,
          h + 0.84,
          diameter / 4,
          0.11,
          0.11,
          diameter / 2,
        );
      }
      for (let i = 1; i <= 16; i++)
        box(ochre, 0, (i * h) / 16, diameter / 2 + 0.2, 1.11, 0.07, 0.07);
      box(pipe, 0, h + 0.43, diameter / 4, 1.2, 0.15, diameter / 2);
      cylinder(iron, diameter * 0.33, h + 0.8, 0, 0.42, 1.4);
      cylinder(trim, diameter * 0.33, h + 1.56, 0, 0.66, 0.21);
    } else if (kind === "Radar") {
      cylinder(iron, 0, 0.6, 0, 13, 1.2, "base");
      cylinder(concrete, 0, 3.8, 0, 9, 6.6, "skin");
      cylinder(iron, 0, 7.2, 0, 10, 0.56);
      cylinder(pipe, 0, 8.1, 0, 5, 1.43);
      box(iron, 0, 9.3, 0, 3.4, 2.7, 3);
      piece(rod, pipe, 0, 10.05, 1.6, 2.1, 1.6, 2.1, 1.03);
      const angle = 1.03,
        diameter = w * 0.81;
      // Feed horn and struts share the reflector's local coordinates.
      const at = (u: number, y: number, v: number) =>
        [
          u,
          10.4 + y * Math.cos(angle) - v * Math.sin(angle),
          2.35 + y * Math.sin(angle) + v * Math.cos(angle),
        ] as const;
      piece(
        dish,
        0xe0ded4,
        ...at(0, 0, 0),
        diameter,
        diameter,
        diameter,
        angle,
      );
      for (const side of [-1, 1]) {
        piece(
          rod,
          iron,
          ...at(side * diameter * 0.25, diameter * 0.355, 0),
          0.14,
          diameter * 0.58,
          0.14,
          angle,
          0,
          side * 1.045,
        );
        piece(
          rod,
          iron,
          ...at(0, diameter * 0.355, side * diameter * 0.25),
          0.14,
          diameter * 0.58,
          0.14,
          angle - side * 1.045,
        );
      }
      piece(rod, dark, ...at(0, diameter * 0.5, 0), 1.1, 1.26, 1.1, angle);
      piece(rod, red, ...at(0, diameter * 0.55, 0), 1.35, 0.35, 1.35, angle);
    } else if (kind === "Control tower") {
      shell(concrete, w - 2, d - 2, 0, 4.8);
      doors(0, d / 2 - 1, 4, 3.6);
      box(concrete, 0, 10, 0, 5.5, 19, 5.5);
      box(iron, 0, 10, 2.78, 1.45, 17, 0.26);
      for (const i of [-1, 1]) box(trim, i * 2.7, 10, 2.77, 0.5, 17, 0.53);
      box(iron, 0, 17.4, 0, 8, 0.95, 8);
      box(trim, 0, 18.3, 0, w, 0.86, d);
      railings(18.75, w, d);
      box(iron, 0, 19.3, 0, 9.4, 1.15, 9.4);
      box(glass, 0, 21, 0, 9.2, 2.3, 9.2);
      for (const side of [-1, 1])
        for (let i = -2; i <= 2; i++) {
          box(iron, side * 4.62, 21, i * 2.3, 0.2, 2.4, 0.2);
          box(iron, i * 2.3, 21, side * 4.62, 0.2, 2.4, 0.2);
        }
      box(trim, 0, 22.4, 0, w - 0.7, 0.55, d - 0.7);
      box(paint, 0, 22.75, 0, w - 1.6, 0.18, d - 1.6);
      ac(-2, 22.85, -1.7);
      cylinder(iron, 2, 24, 2, 0.22, 2.4);
      light(2, 25.3, 2);
    } else if (kind === "Relay") {
      box(concrete, 0, 0.47, 0, w, 0.94, d, 0, "base");
      box(paint, -w * 0.31, 2, 0, w * 0.29, 2.7, d * 0.72);
      const height = (h * 0.94) / 8,
        span = 3.2;
      for (let i = 0; i < 8; i++) {
        const color = i % 2 ? red : trim,
          y = 0.91 + (i + 0.5) * height;
        for (const side of [-1, 1]) {
          for (const j of [-1, 1])
            box(
              color,
              (side * span) / 2,
              y,
              (j * span) / 2,
              0.23,
              height,
              0.23,
            );
          const a = Math.atan2(span, height) * (i % 2 ? 1 : -1);
          box(
            color,
            0,
            y,
            (side * span) / 2,
            0.14,
            Math.hypot(span, height),
            0.14,
            a,
          );
          piece(
            cube,
            color,
            (side * span) / 2,
            y,
            0,
            0.14,
            Math.hypot(span, height),
            0.14,
            a,
          );
        }
        box(iron, 0, y + height / 2, 0, span + 0.3, 0.17, span + 0.3);
      }
      for (const side of [-1, 1]) {
        piece(
          round,
          trim,
          side * 1.5,
          h * 0.83,
          2,
          2.65,
          0.8,
          2.65,
          Math.PI / 2,
        );
        box(trim, side * 1.8, h * 0.92, 0, 0.42, 2.7, 0.76);
      }
      cylinder(iron, 0, h + 0.7, 0, 0.19, 2.6);
      light(0, h + 2.1, 0);
    } else if (kind === "Substation") {
      box(concrete, 0, 0.24, 0, w, 0.48, d, 0, "base");
      const count = w > 19 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const u = ((i - (count - 1) / 2) * w) / count;
        ao(u, 0.48, 0, 4.7, 6.5);
        box(iron, u, 1.94, 0, 3.9, 2.9, 5.8);
        box(paint, u, 3.44, 0, 4.25, 0.25, 6.12);
        box(dark, u, 2, 2.93, 3, 1.9, 0.13);
        for (let j = -2; j <= 2; j++) {
          box(pipe, u, 2 + 0.35 * j, 3.02, 3.05, 0.07, 0.1);
          box(paint, u + 2, 1.87, j, 0.4, 2.5, 0.3);
        }
        for (const j of [-1, 0, 1])
          cylinder(iron, u + j * 1.32, 4, -1, 0.42, 0.9);
        cylinder(dark, u, 4.03, 1, 0.92, 1);
      }
      box(ochre, 0, 0.58, d * 0.42, w, 0.18, 0.18);
    } else {
      const isHQ = kind === "Command",
        isDepot = kind === "Depot";
      const base = isHQ ? 6.6 : h;
      shell(isDepot ? paint : concrete, w, d, 0, base);
      box(iron, 0, 0.33, 0, w + 0.3, 0.66, d + 0.3, 0, "base");
      slab(paint, base, 0, w + 0.51, 0.32, d + 0.51);
      if (!isDepot) {
        for (const side of [-1, 1])
          box(
            0x968975,
            side * w * 0.18,
            base * 0.5,
            -d * 0.15,
            0.3,
            base,
            d * 0.69,
            0,
            "wall",
          );
      }
      for (const side of [-1, 1]) {
        box(trim, (side * w) / 2, base + 0.28, 0, 0.27, 0.54, d + 0.3);
        box(trim, 0, base + 0.28, (side * d) / 2, w, 0.54, 0.27);
      }
      if (isDepot) {
        stencil(0, base + 0.21, 0);
        const bays = w < 18 ? 2 : 3;
        for (let i = 0; i < bays; i++)
          doors(
            ((i - (bays - 1) / 2) * w) / bays,
            d / 2,
            (w / bays) * 0.67,
            base * 0.74,
          );
        for (const side of [-1, 1]) {
          box(iron, side * w * 0.24, base + 0.3, 0, 2.32, 0.37, d * 0.72);
          for (let i = -2; i <= 2; i++)
            box(
              pipe,
              side * w * 0.24,
              base + 0.57,
              i * d * 0.14,
              2,
              0.18,
              d * 0.11,
            );
        }
      } else {
        doors(-w * 0.33, d / 2, 2.4, 2.64);
        if (base > 5) windows(base - 1.65, d / 2, w - 1.65);
        for (let i = 0; i < 5; i++) {
          box(glass, -w * 0.14 + i * w * 0.13, 1.95, d / 2, 2, 1.25, 0.17);
          box(
            trim,
            -w * 0.14 + i * w * 0.13,
            2.72,
            d / 2 + 0.25,
            2.37,
            0.14,
            0.65,
          );
        }
        for (const side of [-1, 1]) {
          box(iron, side * w * 0.36, base + 0.49, 0, 0.48, 0.46, d * 0.64);
          ac(side * w * 0.35, base + 0.16, d * 0.26);
          ac(side * w * 0.35, base + 0.16, -d * 0.26);
        }
        if (isHQ) {
          shell(concrete, 17, 12, 6.6, 4.9, -1);
          crates(-7.3, 12.4);
          crates(11.5, 12.4);
          doors(0, d / 2, 4.2, 2.5);
          for (const side of [-1, 1]) {
            box(iron, side * 15, 4.7, 0, 0.3, 1.5, 20);
            for (let i = -2; i <= 2; i++)
              box(glass, side * 15.18, 4.7, i * 4, 0.08, 1.3, 3.8);
          }
          windows(9.68, 5, 15);
          slab(trim, 11.76, -1, 18.5, 0.68, 13.5);
          railings(12.1, 17, 10);
          ac(-3, 12.1, 0);
          ac(-3, 12.1, -3);
          cylinder(iron, 4, 14.4, 0, 0.27, 4.6);
          piece(round, trim, 4.2, 15, 0.55, 2.9, 0.42, 2.9, 1.13);
          light(4, 16.79, 0);
          box(iron, 0, 3, 12, 10, 0.46, 3.4);
          for (const side of [-1, 1])
            box(trim, side * 4.4, 1.5, 13, 0.4, 3, 0.4);
        } else {
          const ventX = (variant - 1.5) * 2;
          box(iron, ventX, base + 0.62, 0, 5, 0.83, 3.4);
          box(pipe, ventX, base + 1.1, 0, 5.48, 0.22, 3.85);
          if (variant % 2 === 0) {
            for (let i = 0; i < 5; i++) {
              const u = (ventX > 0 ? -1 : 1) * (2.8 + i * 1.4);
              box(iron, u, base + 0.24, 0, 1.46, 0.14, 5.3);
              box(0x46525b, u, base + 0.37, 0, 1.32, 0.1, 5.12);
            }
          } else stencil(ventX > 0 ? -5 : 5, base + 0.2, -2);
        }
      }
    }
    rubble = true;
    const steel = ["Radar", "Relay", "Fuel tank", "Control tower"].includes(
      kind,
    );
    // Jagged wall stumps and reinforcement persist under the fallen panels.
    if (!steel)
      for (const side of [-1, 1]) {
        const corner = side * w * 0.47;
        const jagged = wear() < 0.5 ? 1 : -1;
        const n = 2 + Math.floor(wear() * 4);
        for (let j = 0; j < n; j++) {
          const height = (0.15 + wear() * 0.41) * Math.min(h, 10);
          const v = jagged * d * (0.39 - j * 0.15);
          box(
            0x5c5148,
            corner,
            height / 2,
            v,
            0.58,
            height,
            d * 0.155,
            (wear() - 0.5) * 0.43,
          );
          box(
            0x382d25,
            corner,
            height * 0.91,
            v,
            0.08,
            height * 0.54,
            0.08,
            (wear() - 0.5) * 0.6,
          );
        }
      }
    const stone = [0x443d36, 0x716355, 0x655f57, 0x383635, 0x878278];
    for (let i = 0; i < 22; i++) {
      const a = random() - 0.5,
        b = random() - 0.5;
      const rise =
        Math.min(h, 12) * (0.19 - 0.22 * Math.max(Math.abs(a), Math.abs(b)));
      piece(
        cube,
        stone[i % stone.length],
        a * w * 0.88,
        rise * random() * 0.76,
        b * d * 0.88,
        w * (0.11 + 0.18 * random()),
        (0.5 + rise * random()) * (steel ? 0.46 : 1),
        d * (0.1 + 0.19 * random()) * (steel ? 0.42 : 1),
        random() - 0.5,
        random() * Math.PI,
        random() - 0.5,
      );
    }
    list.push(structure({ x, z, w, d, h, kind }, model, ruins, budget));
  }

  districts.forEach((row, j) =>
    row.forEach((layout, i) => {
      const flip = layout === "command" || random() > 0.5 ? 1 : -1;
      const { x, z } = blockCenter(i, j);
      for (const plan of plans[layout]) assemble(plan, x, z, flip);
    }),
  );
  for (const batch of [cube, round, rod, dish, shadow, beacon])
    batch.build(scene);
  return list;
}
