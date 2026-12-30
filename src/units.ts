import * as THREE from "three";
import { crowd, patrol, stride, type Foot, type Footprint } from "./crowd.ts";
import { blockCenter, clearings, regions } from "./regions.ts";
import { wake } from "./wake.ts";

export type Unit = {
  x: number;
  z: number;
  kind: "tank" | "truck" | "apc" | "troop";
  destroy: () => void;
};

// A periodic mottled paint with two different scales of sand abrasion.
// Project from object coordinates so that the paint moves with each hull.
function fieldPaint() {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 127;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const grid = Float32Array.from({ length: 64 * 64 }, random);
  function noise(x: number, y: number, n: number) {
    const u = (x * n) / size,
      v = (y * n) / size;
    const a = Math.floor(u),
      b = Math.floor(v);
    const s = THREE.MathUtils.smoothstep(u - a, 0, 1),
      t = THREE.MathUtils.smoothstep(v - b, 0, 1);
    const nextX = (a + 1) % n,
      nextY = (b + 1) % n;
    return (
      ((1 - s) * grid[b * 64 + a] + s * grid[b * 64 + nextX]) * (1 - t) +
      ((1 - s) * grid[nextY * 64 + a] + s * grid[nextY * 64 + nextX]) * t
    );
  }
  for (let i = 0; i < size * size; i++) {
    const x = i % size,
      y = Math.floor(i / size);
    const detail = noise(x, y, 64) - 0.5;
    const cloud =
      0.66 * noise(x, y, 8) +
      0.22 * noise(x, y, 16) +
      0.12 * noise(x, y, 32) +
      detail * 0.063;
    const value =
      cloud < 0.36 ? 0.38 : cloud < 0.48 ? 0.71 : cloud < 0.64 ? 0.91 : 1.04;
    const grain = (random() - 0.5) * 0.24 + detail * 0.33;
    pixels[i * 4] = Math.min(
      255,
      255 * (value * (cloud < 0.48 ? 0.88 : 1) + grain),
    );
    pixels[i * 4 + 1] = Math.min(
      255,
      255 * (value * (cloud < 0.36 ? 0.9 : 1) + grain),
    );
    pixels[i * 4 + 2] = Math.min(255, 255 * (value * 0.94 + grain));
    pixels[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const armor = new THREE.MeshLambertMaterial({
  vertexColors: true,
  map: fieldPaint(),
});
const truckPaint = armor.clone();
const turretPaint = armor.clone();
const engine = new THREE.MeshLambertMaterial({ vertexColors: true });
const soldier = new THREE.MeshLambertMaterial({
  vertexColors: true,
  map: armor.map,
});
// Keep hot engines distinct without turning an entire truck hood into a
// featureless white patch. Cooler intake ribs remain attached to the model.
engine.onBeforeCompile = (shader) => {
  shader.vertexShader =
    "attribute float engineLoad; varying float loadHeat; varying vec3 heatPos;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nheatPos=position; loadHeat=engineLoad;",
    );
  shader.fragmentShader =
    "varying float loadHeat; varying vec3 heatPos;\n" +
    shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
    float hood=step(2.,heatPos.z);
    float ribs = cos(heatPos.z*28.) * (1.-smoothstep(.05,.2,fwidth(heatPos.z)));
    float skin = 1.-smoothstep(.35,1.3,abs(heatPos.x));
    float glow = mix(.60+.19*skin+.12*ribs,.19+.34*skin+.055*ribs,hood);
    totalEmissiveRadiance *= glow * loadHeat;`,
    );
};
const boots = new THREE.MeshLambertMaterial({ vertexColors: true });
const burnt = new THREE.MeshLambertMaterial({ vertexColors: true });
const wheelPaint = new THREE.MeshLambertMaterial({ vertexColors: true });
// Figure temperature comes from clothing, skin, helmet and equipment
// independently of the visible albedo. Keep the wide silhouette readable.
soldier.onBeforeCompile = (shader) => {
  shader.vertexShader =
    "varying float signature;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
    signature = position.y < .5 ? .68 : position.z < -.198 ? .32 : position.y > 1.72 ? .49 : position.y > 1.5 ? 1. : .78;`,
    );
  shader.fragmentShader =
    "varying float signature;\n" +
    shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
    totalEmissiveRadiance *= signature;`,
    );
};
const heatVision = { value: 0 };
burnt.onBeforeCompile = (shader) => {
  shader.uniforms.heatVision = heatVision;
  shader.vertexShader =
    "attribute float residual; varying float hotMetal;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
  hotMetal = residual * clamp(.29 + .41 * position.y + .14 * sin(4. * position.z), .0, 1.);`,
    );
  shader.fragmentShader =
    "uniform float heatVision; varying float hotMetal;\n" +
    shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
    totalEmissiveRadiance += hotMetal * mix(vec3(.33,.032,.004),vec3(.86),heatVision);`,
    );
};

export function setThermal(on: boolean) {
  heatVision.value = on ? 1 : 0;
  wheelPaint.emissive.setScalar(on ? 0.09 : 0);
  armor.emissive.setScalar(on ? 0.185 : 0);
  turretPaint.emissive.setScalar(on ? 0.34 : 0);
  truckPaint.emissive.setScalar(on ? 0.1 : 0);
  engine.emissive.setScalar(on ? 1.03 : 0);
  soldier.emissive.setScalar(on ? 0.76 : 0);
  boots.emissive.setScalar(on ? 0.38 : 0);
}

// Local +Z is forward. Each assembly is batched into one flat-shaded,
// vertex-painted geometry, including the small details visible through zoom.
class Parts {
  positions: number[] = [];
  colors: number[] = [];

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    roofW = w,
    roofD = d,
    roofOffset = 0,
    bevel = 0,
  ) {
    const ring = (a: number, b: number, elevation: number, shift: number) => {
      const corners = bevel
        ? [
            [-a + bevel, -b],
            [-a, -b + bevel],
            [-a, b - bevel],
            [-a + bevel, b],
            [a - bevel, b],
            [a, b - bevel],
            [a, -b + bevel],
            [a - bevel, -b],
          ]
        : [
            [-a, -b],
            [-a, b],
            [a, b],
            [a, -b],
          ];
      return corners.map(([u, v]) => [x + u, elevation, z + v + shift]);
    };
    const floor = ring(w / 2, d / 2, y - h / 2, 0),
      roof = ring(roofW / 2, roofD / 2, y + h / 2, roofOffset);
    const rgb = new THREE.Color(color);
    const n = roof.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.positions.push(
        ...floor[i],
        ...floor[j],
        ...roof[i],
        ...roof[i],
        ...floor[j],
        ...roof[j],
      );
      for (const shade of [0.68, 0.68, 1, 1, 0.68, 1])
        this.colors.push(rgb.r * shade, rgb.g * shade, rgb.b * shade);
      if (i > 0 && i < n - 1) {
        this.positions.push(...roof[0], ...roof[i], ...roof[i + 1]);
        for (let k = 0; k < 3; k++) this.colors.push(rgb.r, rgb.g, rgb.b);
      }
    }
  }

  // A shaped profile around a vertical axis for the curved kit, helmets and
  // limb joints. Each ring defines height, two radii and a forward offset.
  profile(
    color: number,
    sections: [number, number, number, number][],
    sides = 8,
  ) {
    const paint = new THREE.Color(color);
    let previous: number[][] | undefined;
    for (const [height, rx, rz, dz] of sections) {
      const ring = Array.from({ length: sides }, (_, i) => {
        const angle = (i * 2 * Math.PI) / sides;
        return [rx * Math.sin(angle), height, dz + rz * Math.cos(angle)];
      });
      if (previous) {
        for (let i = 0; i < sides; i++) {
          const j = (i + 1) % sides;
          this.positions.push(
            ...previous[i],
            ...previous[j],
            ...ring[i],
            ...ring[i],
            ...previous[j],
            ...ring[j],
          );
          for (const shade of [0.82, 0.82, 1, 1, 0.82, 1])
            this.colors.push(paint.r * shade, paint.g * shade, paint.b * shade);
        }
      }
      previous = ring;
    }
  }

  cylinder(
    x: number,
    y: number,
    z: number,
    r: number,
    length: number,
    color: number,
    axis: "x" | "y" | "z",
    segments = 8,
  ) {
    const geo = new THREE.CylinderGeometry(r, r, length, segments);
    if (axis === "x") geo.rotateZ(Math.PI / 2);
    if (axis === "z") geo.rotateX(Math.PI / 2);
    geo.translate(x, y, z);
    const rgb = new THREE.Color(color);
    const p = geo.getAttribute("position");
    const index = geo.getIndex()!;
    for (let i = 0; i < index.count; i++) {
      const v = index.getX(i);
      this.positions.push(p.getX(v), p.getY(v), p.getZ(v));
      this.colors.push(rgb.r, rgb.g, rgb.b);
    }
  }

  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(this.positions, 3),
    );
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    const uv = new Float32Array((this.positions.length / 3) * 2);
    for (let i = 0, k = 0; i < this.positions.length; i += 3, k += 2) {
      uv[k] = (this.positions[i] + this.positions[i + 1] * 0.45) * 0.13;
      uv[k + 1] = (this.positions[i + 2] + this.positions[i + 1] * 0.85) * 0.13;
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  }
}

function tankModel() {
  const hull = new Parts(),
    turret = new Parts(),
    heat = new Parts();
  const paint = 0xb3a47e,
    dark = 0x73684c,
    edge = 0xb3a47c,
    steel = 0x41413a;
  hull.box(0, 0.62, 0, 2.4, 0.74, 6.45, dark);
  hull.box(0, 1.18, 0, 3.54, 0.72, 7.16, paint, 3.38, 6.1, -0.38, 0.26);
  hull.box(0, 1.56, 2.04, 0.8, 0.12, 0.68, dark);
  hull.box(0, 1.66, 2.25, 0.48, 0.12, 0.14, steel);
  heat.box(0, 1.55, -2.62, 1.95, 0.055, 1.34, steel);
  for (let n = 0; n < 6; n++)
    hull.box(0, 1.6, -3.15 + n * 0.215, 2, 0.07, 0.07, dark);
  for (const s of [-1, 1]) {
    hull.box(s * 1.41, 0.47, 0, 0.68, 0.88, 6.4, 0x2a2922, 0.68, 7);
    for (let n = 0; n < 6; n++) {
      hull.box(
        s * 1.846,
        1.18,
        -2.65 + n * 1.06,
        0.08,
        0.28,
        0.84,
        n % 2 ? edge : dark,
      );
      hull.box(s * 1.893, 1.17, -2.86 + n * 1.06, 0.04, 0.07, 0.07, steel);
      hull.box(
        s * 1.77,
        0.99,
        -2.65 + n * 1.06,
        0.13,
        0.8,
        1.025,
        n % 3 === 0 ? dark : paint,
      );
    }
    hull.box(s * 1.44, 1.54, -2.6, 0.6, 0.18, 1.86, dark);
    hull.box(s * 1.39, 1.23, 3.25, 0.31, 0.16, 0.15, 0xded8bc);
    hull.box(s * 1.69, 1.55, 0, 0.065, 0.09, 5.62, edge);
    hull.box(s * 0.97, 1.51, 2.65, 0.18, 0.12, 0.43, dark);
    heat.box(s * 1.3, 1.25, -3.53, 0.61, 0.22, 0.11, 0x302d28);
  }
  turret.box(0, 1.91, 0.02, 3.22, 0.84, 3.84, 0xa49b73, 2.64, 3.44, -0.16, 0.5);
  turret.box(0, 2.08, -1.92, 2.47, 0.45, 0.65, dark);
  turret.box(0, 2.07, 1.72, 0.8, 0.56, 0.63, dark);
  turret.cylinder(0, 2.08, 3.91, 0.145, 4.35, 0x6d6a53, "z");
  turret.cylinder(0, 2.08, 3.74, 0.18, 0.74, paint, "z");
  turret.cylinder(0, 2.08, 6.06, 0.166, 0.35, steel, "z");
  for (const s of [-1, 1]) {
    turret.cylinder(s * 0.67, 2.36, -0.52, 0.46, 0.12, dark, "y", 10);
    turret.cylinder(s * 0.67, 2.44, -0.52, 0.37, 0.075, paint, "y", 10);
    turret.box(s * 0.66, 2.41, 0.46, 0.45, 0.19, 0.33, dark);
    turret.box(s * 0.66, 2.45, 0.64, 0.34, 0.075, 0.05, steel);
    turret.box(s * 1.39, 2.12, -0.87, 0.39, 0.39, 1.37, dark);
    turret.box(s * 1.39, 2.12, 0.62, 0.39, 0.36, 0.91, paint);
    turret.box(s * 1.41, 2.33, -0.77, 0.37, 0.05, 0.13, edge);
    turret.box(s * 0.95, 2.35, -1.15, 0.49, 0.05, 0.16, edge);
    turret.box(s * 1.39, 2.33, -1.21, 0.37, 0.05, 0.13, edge);
  }
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      turret.cylinder(
        s * 1.47,
        2.18,
        1.28 - k * 0.185,
        0.08,
        0.34,
        steel,
        "x",
        6,
      );
      turret.box(
        s * 0.86,
        2.36,
        1.21 - k * 0.21,
        0.65,
        0.085,
        0.17,
        k % 2 ? edge : paint,
      );
    }
    hull.cylinder(s * 1.42, 1.78, -2.68, 0.22, 1.22, steel, "z");
    hull.box(s * 1.42, 1.975, -2.68, 0.13, 0.09, 1.29, dark);
  }
  // Raised stowage basket, separate lashings and worn hatch rims.
  turret.box(0, 2.1, -2.14, 2.82, 0.15, 0.55, steel);
  for (const x of [-0.89, 0, 0.89]) {
    turret.box(
      x,
      2.27,
      -2.15,
      0.84,
      0.27,
      0.54,
      0x6a6648,
      0.79,
      0.48,
      0,
      0.065,
    );
    turret.box(x, 2.3, -2.15, 0.078, 0.26, 0.56, 0x352e26);
  }
  for (const s of [-1, 1]) {
    turret.box(s * 0.65, 2.49, -0.55, 0.29, 0.047, 0.067, steel);
    hull.box(s * 1.12, 1.36, -3.45, 0.42, 0.16, 0.13, 0x7e3019);
    hull.box(s * 1.03, 1.53, 2.3, 0.24, 0.14, 0.35, dark);
    hull.box(s * 1.03, 1.61, 2.3, 0.165, 0.04, 0.22, steel);
  }
  turret.box(0.66, 2.72, -0.36, 0.12, 0.48, 0.14, steel);
  turret.box(0.66, 2.94, -0.1, 0.11, 0.14, 1.12, steel);
  turret.box(-1.06, 3.06, -1.49, 0.029, 1.74, 0.029, steel);
  return [hull.build(), turret.build(), heat.build()];
}

function truckModel() {
  const body = new Parts(),
    heat = new Parts();
  body.box(0, 0.8, 0, 2.4, 0.42, 7.96, 0x3c3930);
  body.box(0, 1.41, 2.06, 2.58, 1.05, 1.98, 0x757449);
  body.box(0, 2.25, 2.09, 2.44, 0.89, 1.86, 0x2c3636, 2.38, 1.65, -0.095);
  body.box(0, 2.13, 3.04, 0.08, 1.03, 0.14, 0x686b55, 0.08, 0.14, -0.24);
  body.box(0, 2.77, 2.01, 2.61, 0.2, 1.93, 0x757854);
  heat.box(0, 1.32, 3.47, 2.04, 0.95, 1.28, 0x747650, 1.94, 1.11);
  body.box(0, 1.23, 4.13, 1.38, 0.67, 0.15, 0x272927);
  for (let i = 0; i < 5; i++)
    body.box(0, 1.01 + i * 0.11, 4.22, 1.37, 0.04, 0.06, 0x656452);
  body.box(0, 0.69, 4.12, 2.55, 0.29, 0.26, 0x4a4b41);
  body.box(0, 1.4, -1.58, 2.58, 0.81, 4.99, 0x5d5e43);
  body.box(0, 2.31, -1.58, 2.64, 1.24, 5.04, 0x9f936e, 2.33, 4.94);
  body.box(0, 2.96, -1.58, 2.33, 0.25, 4.94, 0x918562, 1.29, 4.94);
  for (let i = 0; i < 5; i++)
    body.box(
      0,
      2.43,
      -3.76 + i * 1.1,
      2.71,
      1.47,
      0.075,
      0x635f45,
      2.22,
      0.075,
    );
  for (const s of [-1, 1]) {
    body.box(s * 1.06, 1.28, 3.62, 0.49, 0.33, 1.13, 0x70714c);
    body.box(s * 1.04, 1.23, 4.2, 0.26, 0.18, 0.065, 0xeeddb1);
    body.box(s * 1.22, 2.11, 1.38, 0.13, 1.19, 0.44, 0x70704a);
    body.box(
      s * 1.22,
      2.23,
      2.83,
      0.13,
      1.15,
      0.12,
      0x70704a,
      0.13,
      0.12,
      -0.18,
    );
    body.box(s * 1.42, 2.31, 2.8, 0.24, 0.31, 0.13, 0x4a483c);
    body.box(s * 1.28, 1.75, 2.65, 0.09, 0.08, 0.48, 0xb7af8e);
    body.box(s * 1.34, 1.22, -2.23, 0.14, 0.12, 3.8, 0x4a4b41);
    body.box(s * 1.21, 0.84, -4, 0.23, 0.18, 0.11, 0xac3319);
    for (let n = 0; n < 7; n++)
      body.box(s * 1.33, 1.49, -3.52 + n * 0.66, 0.07, 0.61, 0.07, 0x817c58);
  }
  // Tie-downs span the folded canvas, including its crown.
  for (let n = 0; n < 5; n++) {
    const z = -3.76 + n * 1.1;
    body.box(0, 3.073, z, 1.64, 0.06, 0.085, 0x524e36);
    for (const s of [-1, 1])
      body.box(s * 0.96, 3.012, z, 0.48, 0.054, 0.084, 0x524e36, 0.23, 0.084);
  }
  body.box(0, 1.36, -4.07, 2.48, 0.74, 0.15, 0x666346);
  body.box(0, 2.38, -4.12, 2.18, 1.12, 0.08, 0x34362d, 2.03, 0.08);
  body.box(0, 2.93, -4.105, 2.38, 0.22, 0.21, 0x797357);
  body.box(0, 2.91, 2.02, 1.27, 0.1, 0.79, 0x52533b, 1.16, 0.71, 0, 0.07);
  body.cylinder(1.09, 2.35, 0.96, 0.095, 2.52, 0x363430, "y");
  body.cylinder(-0.96, 3.63, 1.35, 0.025, 1.68, 0x34372e, "y", 5);
  return [body.build(), heat.build()];
}

function apcModel() {
  const hull = new Parts(),
    deck = new Parts();
  const paint = 0x9a916d,
    steel = 0x48483b;
  hull.box(0, 1.04, 0, 2.32, 1, 6.42, steel, 3.12, 6.96, 0.06, 0.36);
  hull.box(0, 1.72, 0.05, 3.14, 0.91, 6.99, paint, 2.6, 5.75, -0.4, 0.36);
  hull.cylinder(0, 2.23, -0.33, 1.02, 0.16, steel, "y", 12);
  hull.box(0, 2.52, -0.26, 1.73, 0.54, 1.68, 0x796f51, 1.33, 1.27, 0, 0.26);
  hull.cylinder(0.15, 2.61, 1.36, 0.1, 2.45, steel, "z");
  hull.cylinder(-0.26, 2.86, -0.33, 0.44, 0.17, steel, "y", 10);
  hull.cylinder(-0.26, 2.97, -0.33, 0.36, 0.065, paint, "y", 10);
  hull.box(0.46, 2.9, 0.12, 0.43, 0.29, 0.33, steel);
  hull.box(0.46, 2.91, 0.307, 0.36, 0.12, 0.07, 0x192132);
  hull.cylinder(0.55, 3.23, -0.87, 0.022, 2.18, steel, "y", 5);
  for (const s of [-1, 1]) {
    hull.box(s * 1.28, 1.28, -3.42, 0.22, 0.145, 0.12, 0x912915);
    hull.box(s * 1.24, 2.03, -1.23, 0.3, 0.28, 0.62, steel);
    hull.box(s * 1.24, 2.14, -1.23, 0.34, 0.11, 0.68, paint);
    hull.box(s * 0.59, 2.12, 2.25, 0.84, 0.21, 0.37, 0x29302a);
    hull.box(s * 1.12, 1.64, 3.31, 0.38, 0.21, 0.14, 0xd4cfae);
    hull.box(s * 0.55, 1.35, -3.36, 0.95, 1.3, 0.12, steel);
    deck.box(s * 0.65, 2.18, -2.26, 1.04, 0.1, 1.14, steel);
    for (let n = 0; n < 5; n++) {
      hull.box(
        s * 1.53,
        1.66,
        -2.46 + n * 1.17,
        0.23,
        0.54,
        1.1,
        n % 2 ? 0xa9a07b : 0x797153,
      );
      hull.box(s * 0.65, 2.25, -2.63 + n * 0.2, 1.07, 0.08, 0.085, paint);
    }
  }
  return [hull.build(), deck.build()];
}

function wheelModel(detail = true) {
  const wheel = new Parts();
  wheel.cylinder(0, 0, 0, 1, 0.85, 0x272822, "x", detail ? 12 : 7);
  wheel.cylinder(0, 0, 0, 0.66, 0.92, 0x6a654a, "x", detail ? 10 : 6);
  if (!detail) return wheel.build();
  wheel.cylinder(0, 0, 0, 0.24, 0.99, 0x282821, "x");
  for (let n = 0; n < 6; n++) {
    const a = (n * Math.PI) / 3;
    wheel.cylinder(
      0,
      Math.sin(a) * 0.47,
      Math.cos(a) * 0.47,
      0.081,
      0.955,
      n ? 0x38352e : 0xd9c899,
      "x",
      4,
    );
  }
  return wheel.build();
}

function infantryModel() {
  const body = new Parts(),
    thigh = new Parts(),
    shin = new Parts(),
    arm = new Parts(),
    sleeve = new Parts(),
    foot = new Parts();
  const fatigues = 0x73684f,
    armor = 0x5b5940,
    skin = 0x956952;
  body.box(0, 1.03, 0, 0.4, 0.32, 0.28, fatigues, 0.42, 0.3, 0, 0.055);
  body.box(0, 1.28, 0, 0.39, 0.45, 0.32, 0x908166, 0.5, 0.34, 0, 0.076);
  body.box(0, 1.23, -0.22, 0.39, 0.46, 0.2, armor, 0.37, 0.18, 0, 0.045);
  body.profile(0x5b5945, [
    [1.42, 0.14, 0.145, 0.01],
    [1.55, 0.122, 0.123, 0.02],
    [1.58, 0.1, 0.1, 0.02],
  ]);
  body.box(0, 1.28, 0.154, 0.26, 0.24, 0.091, 0x71694b, 0.32, 0.107, 0, 0.041);
  body.box(0, 1.42, 0.195, 0.19, 0.075, 0.026, 0x38392d);
  body.box(0, 1.18, -0.34, 0.31, 0.16, 0.073, 0x807558, 0.27, 0.062, 0, 0.024);
  body.box(0, 1.36, -0.338, 0.32, 0.109, 0.058, 0x363628);
  body.box(0, 1.375, -0.379, 0.22, 0.062, 0.032, 0x9f936e);
  body.profile(skin, [
    [1.524, 0.092, 0.096, 0.051],
    [1.61, 0.116, 0.133, 0.036],
    [1.738, 0.14, 0.135, 0.034],
  ]);
  body.profile(0x514b3c, [
    [1.521, 0.095, 0.102, 0.056],
    [1.603, 0.122, 0.146, 0.039],
  ]);
  body.profile(
    0x827658,
    [
      [1.689, 0.161, 0.175, 0.015],
      [1.742, 0.184, 0.198, 0.011],
      [1.814, 0.15, 0.165, 0.007],
      [1.851, 0.105, 0.115, 0.008],
      [1.868, 0, 0, 0.006],
    ],
    10,
  );
  body.profile(
    0x474735,
    [
      [1.733, 0.185, 0.199, 0.012],
      [1.767, 0.177, 0.192, 0.011],
    ],
    10,
  );
  body.box(0, 1.73, 0.17, 0.3, 0.04, 0.12, fatigues);
  body.box(0, 1.67, 0.164, 0.25, 0.075, 0.05, 0x31332e);
  body.box(0, 1.05, 0, 0.445, 0.1, 0.325, 0x353229);
  for (const side of [-1, 1]) {
    body.box(
      side * 0.19,
      1.033,
      -0.027,
      0.129,
      0.15,
      0.202,
      0x6c5e40,
      0.11,
      0.18,
      0,
      0.03,
    );
    body.box(side * 0.17, 1.39, 0.143, 0.06, 0.21, 0.057, 0x494134);
    body.box(side * 0.12, 1.17, 0.174, 0.15, 0.23, 0.089, armor);
    body.box(side * 0.14, 1.28, -0.33, 0.047, 0.43, 0.042, fatigues);
    body.box(side * 0.148, 1.655, 0.01, 0.046, 0.16, 0.17, 0x443f34);
  }
  // Slung equipment leaves both arms free while running.
  body.box(0.21, 1.28, -0.29, 0.087, 0.6, 0.11, 0x2e3027);
  body.box(0.21, 1.71, -0.29, 0.037, 0.31, 0.05, 0x252822);
  thigh.box(0, -0.22, 0, 0.171, 0.46, 0.193, fatigues, 0.2, 0.234, 0, 0.05);
  thigh.box(0, -0.4, 0.07, 0.167, 0.16, 0.104, armor);
  shin.box(0, -0.215, 0, 0.146, 0.458, 0.152, fatigues, 0.17, 0.182, 0, 0.039);
  shin.box(0, -0.39, 0, 0.16, 0.16, 0.176, 0x3a3528);
  foot.box(
    0,
    -0.041,
    0.051,
    0.172,
    0.12,
    0.305,
    0x322f25,
    0.158,
    0.22,
    -0.03,
    0.026,
  );
  arm.profile(
    fatigues,
    [
      [-0.356, 0.064, 0.071, 0],
      [-0.18, 0.081, 0.083, 0],
      [-0.054, 0.092, 0.094, 0],
      [0.025, 0.064, 0.061, 0],
      [0.04, 0, 0, 0],
    ],
    6,
  );
  arm.box(0, -0.116, 0, 0.174, 0.071, 0.074, armor, 0.172, 0.074, 0, 0.017);
  sleeve.profile(
    0x817459,
    [
      [-0.29, 0.052, 0.054, 0.013],
      [-0.107, 0.071, 0.076, 0.008],
      [-0.018, 0.061, 0.062, 0],
    ],
    6,
  );
  sleeve.box(
    0,
    -0.318,
    0.023,
    0.104,
    0.147,
    0.117,
    0x443b2d,
    0.116,
    0.124,
    0,
    0.032,
  );
  return [body, thigh, shin, foot, arm, sleeve].map((p) => p.build());
}

// Silhouette models preserve hot areas and the gait in wide shots, where
// full tread links, visors and other subpixel triangles waste fill time.
function silhouettes() {
  const hull = new Parts(),
    turret = new Parts(),
    lorry = new Parts(),
    man = new Parts(),
    foot = new Parts();
  hull.box(0, 1.04, 0, 3.55, 1.02, 7.1, 0x94896b, 3.4, 6.6, -0.2, 0.3);
  for (const s of [-1, 1]) {
    hull.box(s * 1.42, 0.51, 0, 0.7, 0.98, 6.42, 0x2d2b24, 0.7, 7);
    turret.box(s * 0.65, 2.4, -0.49, 0.78, 0.14, 0.83, 0x716544);
    lorry.box(s * 1.09, 0.51, -2.36, 0.63, 0.95, 2.49, 0x292620);
    lorry.box(s * 1.09, 0.51, 2.77, 0.63, 0.95, 1.05, 0x292620);
  }
  turret.box(0, 1.92, 0, 3.15, 0.85, 3.9, 0xa49b73, 2.7, 3.6, -0.15, 0.42);
  turret.box(0, 2.1, 3.8, 0.34, 0.3, 4.7, 0x696950);
  lorry.box(0, 1.12, 0, 2.6, 1.22, 8, 0x5d5e43);
  lorry.box(0, 2.42, -1.58, 2.67, 1.38, 5.04, 0x9f936e, 2.36, 5);
  lorry.box(0, 2.24, 2.1, 2.4, 1.07, 1.95, 0x414836);
  man.box(0, 1.19, 0.025, 0.39, 0.68, 0.46, 0x94896b, 0.55, 0.42);
  for (const side of [-1, 1])
    man.box(
      side * 0.276,
      1.21,
      0.084,
      0.144,
      0.49,
      0.263,
      0x726644,
      0.16,
      0.197,
      -0.125,
    );
  man.box(0, 1.67, 0.02, 0.319, 0.38, 0.35, 0x797557, 0.26, 0.287);
  foot.box(0, -0.39, 0, 0.2, 0.9, 0.24, 0x6d644c);
  return [hull, turret, lorry, man, foot].map((part) => part.build());
}

function wreckModel(truck = false) {
  const wreck = new Parts();
  wreck.box(0, 0.66, 0, 3.14, 1.12, 6.76, 0x352e27, 3, 6.28, 0, 0.32);
  wreck.box(0, 1.21, 0.17, 2.38, 0.49, 4.74, 0x1e1a17, 1.81, 4, -0.23, 0.52);
  wreck.box(-0.8, 1.57, -1.1, 1.52, 0.63, 2.3, 0x493a2e, 1.37, 0.88, 0.25);
  wreck.box(0.92, 1.38, 0.63, 0.95, 0.41, 2.78, 0x221f1c);
  wreck.box(0.73, 1.71, 1.66, 0.35, 0.17, 2.82, 0x31271e, 0.12, 2.76, -0.22);
  for (const s of [-1, 1])
    wreck.box(s * 1.42, 0.51, 0, 0.53, 0.98, 6.6, 0x151410);
  if (truck) {
    wreck.box(
      0,
      1.51,
      2.19,
      2.57,
      1.32,
      1.95,
      0x382f25,
      2.17,
      1.73,
      -0.18,
      0.1,
    );
    wreck.box(0, 1.94, 3.14, 2.13, 0.46, 0.13, 0x151410);
    for (let i = 0; i < 5; i++) {
      const h = 1.44 + Math.sin(i * 2) * 0.34;
      wreck.box(0, h, -3.37 + i * 0.96, 2.47, 0.17, 0.17, 0x27241d);
      wreck.box(1.13, h - 0.39, -3.37 + i * 0.96, 0.14, 0.8, 0.14, 0x26221b);
    }
  } else {
    wreck.cylinder(-0.29, 1.6, -0.21, 1.11, 0.25, 0x191510, "y", 10);
    wreck.box(
      -0.61,
      1.78,
      -0.31,
      2.44,
      0.68,
      2.55,
      0x30291f,
      1.9,
      1.81,
      -0.32,
      0.21,
    );
    wreck.cylinder(-0.73, 1.93, 2.54, 0.136, 3.6, 0x1e1a15, "z");
  }
  for (const s of [-1, 1])
    for (let i = 0; i < (truck ? 3 : 6); i++) {
      const z = truck ? [-2.8, -1.34, 2.67][i] : i * 1.04 - 2.59;
      wreck.cylinder(s * 1.66, 0.38, z, 0.36, 0.25, 0x2c2922, "x", 7);
    }
  const geo = wreck.build();
  geo.setAttribute(
    "residual",
    new THREE.InstancedBufferAttribute(new Float32Array(312), 1),
  );
  return geo;
}

function softShadow() {
  const size = 64,
    data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (((i % size) + 0.5) * 2) / size - 1,
      z = ((Math.floor(i / size) + 0.5) * 2) / size - 1;
    const radius = Math.pow(x ** 4 + z ** 4, 0.25);
    data[i * 4 + 3] = Math.round(
      255 * THREE.MathUtils.smoothstep(1 - radius, 0, 0.47),
    );
  }
  const map = new THREE.DataTexture(data, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
}

type Vehicle = Unit & {
  kind: "truck" | "tank" | "apc";
  dead: boolean;
  index: number;
  yaw: number;
  turretYaw: number;
  tint: THREE.Color;
  distance: number;
  speed: number;
  travel: number;
  phase: number;
  death: number;
  wreckSlot: number;
  wake: number;
  offset: number;
  lean: number;
  warmth: number;
};

// Measure the route by arc length. Vehicles maintain their intervals while
// negotiating the rounded corners, and queue behind a wreck if blocked.
function circuit(
  width: number,
  depth: number,
  radius: number,
  cruise: number,
  originX = 0,
  originZ = 0,
) {
  const horizontal = 2 * (width - radius),
    vertical = 2 * (depth - radius);
  const curve = (Math.PI * radius) / 2;
  const half = horizontal + vertical + curve * 2;
  const length = half * 2;
  const cars: Vehicle[] = [];
  function pose(car: Vehicle) {
    const sign = car.distance < half ? 1 : -1;
    let d = car.distance % half;
    let x: number, z: number, yaw: number;
    if (d < horizontal) {
      x = d - horizontal / 2;
      z = -depth;
      yaw = Math.PI / 2;
    } else if (d < horizontal + curve) {
      d = (d - horizontal) / radius;
      x = horizontal / 2 + radius * Math.sin(d);
      z = -vertical / 2 - radius * Math.cos(d);
      yaw = Math.PI / 2 - d;
    } else if (d < horizontal + curve + vertical) {
      x = width;
      z = d - horizontal - curve - vertical / 2;
      yaw = 0;
    } else {
      d = (d - horizontal - curve - vertical) / radius;
      x = horizontal / 2 + radius * Math.cos(d);
      z = vertical / 2 + radius * Math.sin(d);
      yaw = -d;
    }
    const heading = yaw + (sign < 0 ? Math.PI : 0);
    car.x = originX + x * sign + Math.cos(heading) * car.offset;
    car.z = originZ + z * sign - Math.sin(heading) * car.offset;
    car.yaw = heading + car.lean;
  }
  function advance(dt: number, alert: boolean) {
    // The two broad avenues can pass a wreck on the spare lane. At the
    // central U-turn, both lanes carry traffic so a blocked convoy queues.
    const lane = width > 200 ? -4.6 : 4.6;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.dead) continue;
      let gap = length,
        sidestep = 0;
      for (let j = 1; j < cars.length; j++) {
        const next = cars[(i + j) % cars.length];
        const diff = (length + next.distance - c.distance) % length;
        if (!next.dead || depth < 8 || Math.abs(next.offset) > 1) {
          gap = diff;
          break;
        }
        if (diff < 30) sidestep = lane;
      }
      if (depth > 8) {
        // Remain in the passing lane until the rear of the hull clears.
        for (const other of cars)
          if (
            other.dead &&
            (length + c.distance - other.distance) % length < 12
          ) {
            sidestep = lane;
            break;
          }
      }
      const target = Math.min(
        cruise * (alert ? 1.58 : 1),
        Math.max(0, (gap - 10) * 0.93),
      );
      c.speed += THREE.MathUtils.clamp(target - c.speed, -5.7 * dt, 2.2 * dt);
      c.warmth = THREE.MathUtils.damp(
        c.warmth,
        0.71 + 0.36 * Math.min(1, c.speed / cruise),
        0.18,
        dt,
      );
      const shift = THREE.MathUtils.clamp(
        sidestep - c.offset,
        -0.31 * c.speed * dt,
        0.31 * c.speed * dt,
      );
      c.offset += shift;
      c.lean = THREE.MathUtils.damp(
        c.lean,
        Math.atan2(shift, 0.001 + c.speed * dt),
        6,
        dt,
      );
      const dist = Math.min(c.speed * dt, Math.max(0, gap - 10));
      c.distance = (c.distance + dist) % length;
      c.travel += dist;
      pose(c);
    }
  }
  return { length, cars, advance, cruise };
}

// Distribute 50 parked vehicles per district row. Sparse yards leave a
// run of empty bays. Terrain uses the same pitch for the painted striping.
function parkingCount(col: number, row: number) {
  return [7, 11, 8, 12, 12][(col + row * 2) % 5];
}
export const parkingBays = (col: number, row: number) =>
  Math.max(10, parkingCount(col, row));

export function units(scene: THREE.Scene, buildings: Footprint[] = []) {
  const items: Unit[] = [];
  let seed = 217036,
    alert = false;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  }
  const dirty = new Set<THREE.InstancedMesh>();
  const frustum = new THREE.Frustum();
  const check = new THREE.Sphere();
  function visible(x: number, z: number, radius: number) {
    check.center.set(x, 1, z);
    check.radius = radius;
    return frustum.intersectsSphere(check);
  }
  const bone = new THREE.Matrix4(),
    matrix = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeTranslation(0, -10000, 0);
  function batch(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    count: number,
    name: string,
  ) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = name;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 820);
    scene.add(mesh);
    return mesh;
  }
  function pose(mesh: THREE.InstancedMesh, i: number, m: THREE.Matrix4) {
    mesh.setMatrixAt(i, m);
    if (!dirty.has(mesh)) {
      dirty.add(mesh);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  const contact = softShadow();
  const [chassis, gun, power] = tankModel();
  const [cargo, hood] = truckModel();
  const [torso, thigh, shin, foot, arm, sleeve] = infantryModel();
  const [carrier, deck] = apcModel();
  const carriers = [
    batch(carrier, armor, 12, "Personnel carriers"),
    batch(deck, engine, 12, "Carrier engines"),
  ];
  const fineWheels = wheelModel(),
    distantWheels = wheelModel(false);
  const wheels = batch(fineWheels, wheelPaint, 312 * 12, "Running gear");
  for (const [geometry, count] of [
    [power, 200],
    [hood, 100],
    [deck, 12],
  ] as const) {
    geometry.setAttribute(
      "engineLoad",
      new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
  }
  const links = batch(
    new THREE.BoxGeometry(0.78, 0.072, 0.296),
    new THREE.MeshLambertMaterial({ color: 0x393631 }),
    200 * 2 * 42,
    "Track links",
  );
  const wheelScale = new THREE.Vector3();
  const trails = wake(scene);
  const tanks = [
    batch(chassis, armor, 200, "Armor"),
    batch(power, engine, 200, "Engine decks"),
    batch(gun, turretPaint, 200, "Turrets"),
  ];
  const trucks = [
    batch(cargo, truckPaint, 100, "Logistics"),
    batch(hood, engine, 100, "Truck engines"),
  ];
  const shadowPlane = new THREE.PlaneGeometry(5.96, 10.42).rotateX(
    -Math.PI / 2,
  );
  const vehicleShade = batch(shadowPlane, contact, 312, "Vehicle shadows");
  const footPlane = new THREE.PlaneGeometry(0.96, 2.44).rotateX(-Math.PI / 2);
  const wrecks = batch(wreckModel(), burnt, 212, "Wrecks");
  const hulks = batch(wreckModel(true), burnt, 100, "Truck hulks");
  hulks.count = wrecks.count = 0;
  let clock = 0;
  const fleet: Vehicle[] = [];
  const footMeshes = [
    batch(torso, soldier, 2000, "Patrol"),
    batch(thigh, boots, 4000, "Gait"),
    batch(footPlane, contact, 2000, "Patrol shadows"),
    batch(shin, boots, 4000, "Calves"),
    batch(foot, boots, 4000, "Boots"),
    batch(arm, soldier, 4000, "Arms"),
    batch(sleeve, soldier, 4000, "Forearms"),
  ];
  const reduced = silhouettes();
  const full = [chassis, gun, cargo, torso, thigh];
  const scalable = [
    tanks[0],
    tanks[2],
    trucks[0],
    footMeshes[0],
    footMeshes[1],
  ];
  function vehicle(
    kind: "tank" | "truck" | "apc",
    x: number,
    z: number,
    yaw: number,
    moving: boolean,
  ) {
    const meshes = kind === "tank" ? tanks : kind === "apc" ? carriers : trucks;

    const car: Vehicle = {
      x,
      z,
      yaw,
      kind,
      index: -1,
      dead: false,
      distance: 0,
      speed: 0,
      travel: 0,
      phase: random() * 6.28,
      death: 0,
      wreckSlot: -1,
      wake: random() * 0.2,
      offset: 0,
      lean: 0,
      warmth: moving ? 1.07 : 0.5 + 0.21 * Math.cos(x * 0.17 + z * 0.13),
      tint: new THREE.Color(
        [0xe5e6bf, 0xfff9e3, 0xfffad6, 0xc0c7a6, 0xcccabb][
          Math.floor(random() * 5)
        ],
      ),
      turretYaw: (random() - 0.5) * (moving ? 0.21 : 1.12),
      destroy() {
        if (car.dead) return;
        car.dead = true;
        if (car.index >= 0)
          for (const mesh of meshes) pose(mesh, car.index, hidden);
        car.death = clock;
        const batch = kind === "truck" ? hulks : wrecks;
        car.wreckSlot = batch.count++;
        pose(
          batch,
          car.wreckSlot,
          matrix.makeRotationY(car.yaw).setPosition(car.x, 0, car.z),
        );
        const heat = batch.geometry.getAttribute("residual");
        heat.setX(car.wreckSlot, 1);
        heat.needsUpdate = true;
      },
    };
    fleet.push(car);
    items.push(car);
    return car;
  }

  const axles = {
    tank: [-2.66, -1.6, -0.54, 0.52, 1.58, 2.64],
    truck: [-3.02, -1.55, 2.76],
    apc: [-2.54, -1.13, 1.02, 2.41],
  };
  function drive(car: Vehicle) {
    // Move tread shoes continuously along a closed loop. Wheel angles are
    // accumulated from actual travel, including coasting and stops.
    const tracked = car.kind === "tank",
      radius = tracked ? 0.4 : 0.56;
    const axle = tracked ? 1.66 : car.kind === "apc" ? 1.38 : 1.16;
    wheelScale.set(radius, radius, radius);
    matrix.makeRotationY(car.yaw).setPosition(car.x, 0, car.z);
    const offsets = axles[car.kind];
    for (let s = -1; s <= 1; s += 2) {
      for (const z of offsets) {
        bone
          .makeRotationX(car.travel / radius)
          .scale(wheelScale)
          .setPosition(s * axle, tracked ? 0.46 : 0.57, z);
        pose(wheels, wheels.count++, bone.premultiply(matrix));
      }
      if (!tracked) continue;
      const r = 0.422,
        length = 5.56,
        half = length + Math.PI * r;
      for (let n = 0; n < 42; n++) {
        const t = (car.travel + (n * half) / 21) % (half * 2);
        const sign = t < half ? 1 : -1,
          d = t % half;
        const a = Math.max(0, d - length) / r;
        const y = 0.468 + sign * r * Math.cos(a);
        const z = sign * (Math.min(length, d) - length / 2 + Math.sin(a) * r);
        bone.makeRotationX(a).setPosition(s * 1.43, y, z);
        pose(links, links.count++, bone.premultiply(matrix));
      }
    }
  }
  const pitch = new THREE.Matrix4();
  function displayVehicle(car: Vehicle, wide: boolean, dt: number) {
    const { x, z, yaw } = car;
    matrix.makeRotationY(yaw).setPosition(x + 0.68, 0.035, z + 0.43);
    pose(vehicleShade, vehicleShade.count++, matrix);
    if (car.dead) return;
    const meshes =
      car.kind === "tank" ? tanks : car.kind === "apc" ? carriers : trucks;
    const index = (car.index = meshes[0].count);
    for (const mesh of meshes) {
      mesh.setColorAt(index, car.tint);
      mesh.count++;
    }
    meshes[1].geometry.getAttribute("engineLoad").setX(index, car.warmth);
    const phase = car.phase + car.travel * 1.14;
    const travel = Math.min(1, car.speed * 0.21);
    pitch.makeRotationX(Math.sin(phase) * 0.011 * travel);
    matrix
      .makeRotationY(yaw)
      .multiply(pitch)
      .setPosition(x, Math.sin(phase * 1.73) * 0.041 * travel, z);
    pose(meshes[0], index, matrix);
    pose(meshes[1], index, matrix);
    if (car.kind === "tank")
      pose(
        meshes[2],
        index,
        matrix.multiply(bone.makeRotationY(car.turretYaw)),
      );
    if (!wide || car.kind === "apc") drive(car);
    if (car.speed < 1) return;
    car.wake -= dt;
    if (car.wake <= 0) {
      car.wake = wide ? 0.32 : 0.17;
      const s = Math.sin(yaw),
        c = Math.cos(yaw);
      trails.emit(x - 3.55 * s, 0.34, z - 3.55 * c, 1.22 + travel * 1.32);
      const truck = car.kind === "truck",
        rear = truck ? -0.96 : 3.47;
      trails.emit(
        x + 1.12 * c - rear * s,
        truck ? 3.5 : 1.49,
        z - 1.12 * s - rear * c,
        -1.12,
      );
    }
  }

  const roads = [
    circuit(241.5, 181.5, 13, 5.6),
    circuit(142.8, 88.8, 9, 4.2),
    circuit(106, 3.55, 3.55, 3.8),
  ];
  for (const [lane, road] of roads.entries()) {
    const count = [61, 34, 17][lane];
    const escortEvery = [10, 8, 8][lane];
    let regular = 0;
    for (let i = 0; i < count; i++) {
      const escort = (i + 1) % escortEvery === 0;
      const car = vehicle(
        escort ? "apc" : (regular++ + lane) % 5 < 3 ? "tank" : "truck",
        0,
        0,
        0,
        true,
      );
      car.speed = road.cruise;
      car.distance = ((i + 0.28 + random() * 0.38) * road.length) / count;
      road.cars.push(car);
    }
  }

  // Reassign every third vehicle from the outer ring without disturbing
  // the spacing or deterministic starting positions of the other convoys.
  const outer = roads[0];
  const transfers: Vehicle[] = [];
  for (let i = outer.cars.length - 1; i >= 0; i--)
    if (i % 3 === 2) transfers.push(...outer.cars.splice(i, 1));
  for (const { x, z } of regions.slice(1)) {
    const road = circuit(142.8, 88.8, 9, outer.cruise, x, z);
    roads.push(road);
    for (let i = 0; i < 5; i++) {
      const car = transfers.pop()!;
      car.distance = ((i + car.phase / 12) * road.length) / 5;
      road.cars.push(car);
    }
  }

  const groups: ReturnType<typeof patrol>[] = [];
  const infantry: Foot[] = [];
  for (let col = 0; col < 5; col++)
    for (let row = 0; row < 4; row++) {
      const { x: cx, z: cz } = blockCenter(col, row);
      const [campX, campZ] = clearings[row][col];
      const alternate = (col + row * 2) % 3 === 1;
      const centerZ = cz + (alternate ? 13.5 : 28.5);
      const yaw = alternate ? 0 : Math.PI;
      const count = parkingCount(col, row);
      const bays = parkingBays(col, row);
      const pitch = 70 / bays;
      const split = 2 + Math.floor(random() * (count - 4));
      const stagger = (col * 5 + row) % 3 === 1;
      const angle = (random() - 0.5) * (bays > 10 ? 0.36 : 0.68);
      const truckSlot = Math.floor(random() * count);
      for (let j = 0; j < count; j++) {
        const truck = (j + truckSlot) % count < 3;
        const bay = j < split ? j : j + bays - count;
        const bank = j < split ? 1 : -1;
        const parked = vehicle(
          truck ? "truck" : "tank",
          cx -
            35 +
            pitch * (bay + 0.5) +
            (random() - 0.5) * (bays > 10 ? 0.48 : 1.04),
          cz +
            (alternate ? 29 : 13) +
            (stagger ? bank * 1.52 : 0) +
            (random() - 0.5) * 1.73,
          yaw +
            angle * bank +
            (random() - 0.5) * (bays > 10 ? 0.13 : 0.24) +
            (random() < 0.23 ? Math.PI : 0),
          false,
        );
        // Leave gaps between vehicles in the yard. Outlying groups use
        // short staggered rows with a separate heading in each clearing.
        if ((j + row + col) % 3 === 0) {
          parked.x = campX + (j - count / 2) * 4.6;
          parked.z = campZ + 8 + Math.sin(j * 1.6) * 4;
          parked.yaw += col * 0.68 + row;
        }
      }
      // Twenty patrols per row, dispersed between crowded staging yards and
      // smaller groups. Alternate loose clusters, ranks and chevrons.
      const squads = [4, 5, 3, 3, 5][(col * 3 + row) % 5];
      const width = 72 / squads;
      for (let squad = 0; squad < squads; squad++) {
        const route = (row + col * 2 + squad) % 3;
        const group = patrol(
          random() * Math.PI * 2,
          0.23 + random() * 0.18,
          route,
        );
        groups.push(group);
        const style = Math.floor(random() * 4);
        const skew = (random() - 0.5) * 0.49;
        const lanes =
          style === 0 ? 5 : 5 + Math.floor(random() * (squads > 4 ? 2 : 4));
        const detached = squad === 0 || (squad === squads - 1 && squads > 3);
        const homeX = detached ? campX : cx,
          homeZ = detached ? campZ - 10 : centerZ;
        const slotX =
          homeX + (squad - (squads - 1) * 0.5) * width + (random() - 0.5) * 2;
        const slotZ = homeZ + (random() - 0.5) * (detached ? 6 : 2.65);
        const spacing = Math.min((width - 2) / lanes, 1.52 + random() * 0.77);
        for (let slot = 0; slot < 25; slot++) {
          const jitter = style === 0 ? 0.37 : style === 1 ? 0.86 : 1.76;
          const u = ((slot % lanes) - (lanes - 1) * 0.5) * spacing;
          const bend = style === 1 ? (Math.abs(u) - 2.5) * 0.56 : 0;
          const v =
            (Math.floor(slot / lanes) - Math.floor(24 / lanes) * 0.5) *
            (style === 0 ? 1.64 : 2.08);
          // Break up the square along the length of the yard. Keep a few
          // tight ranks, mix them with staggered files and two loose knots.
          const noiseX = jitter * (random() - 0.5),
            noiseZ = jitter * (random() - 0.5);
          let x = slotX + u + v * skew + noiseX;
          let z = slotZ + v - u * skew + bend + noiseZ;
          if (style === 2) {
            const r = Math.sqrt((slot + 0.5) / 25),
              a = 2.39996 * slot + group.phase;
            x = slotX + Math.cos(a) * r * (width * 0.41) + noiseX;
            z = slotZ + Math.sin(a) * r * 5.87 + noiseZ;
          } else if (style === 3) {
            const r = Math.sqrt((1 + (slot >> 1)) / 13),
              a = 2.39996 * (slot >> 1) + group.phase;
            const side = slot % 2 ? 1 : -1;
            x =
              slotX + (side * 0.22 + Math.cos(a) * r * 0.186) * width + noiseX;
            z = slotZ + Math.sin(a) * r * 3.94 + side * 1.83 + noiseZ;
          }
          const person: Foot = {
            kind: "troop",
            x,
            z,
            index: -1,
            dead: false,
            group,
            startX: x,
            startZ: z,
            boundsX: homeX,
            boundsZ: homeZ,
            destinationX: x,
            destinationZ: z,
            wait: random() * 2,
            step: random(),
            phase: random() * 6.28,
            speed: 0,
            vx: 0,
            vz: 0,
            turn: 0,
            idle: 0,
            decision: random() * 8,
            delay: 0,
            flee: 0,
            escapeX: 0,
            escapeZ: 0,
            pace: 3.3 + random() * 1.97,
            yaw: random() * Math.PI * 2,
            destroy() {
              if (person.dead) return;
              person.dead = true;
              const index = person.index;
              if (index < 0) return;
              pose(footMeshes[0], index, hidden);
              for (const i of [1, 3, 4, 5, 6]) {
                pose(footMeshes[i], index * 2, hidden);
                pose(footMeshes[i], index * 2 + 1, hidden);
              }
              pose(footMeshes[2], index, hidden);
            },
          };
          infantry.push(person);
          items.push(person);
        }
      }
    }
  const walkers = crowd(infantry, fleet, buildings, groups, random);
  const pelvis = new THREE.Matrix4(),
    shoulder = new THREE.Matrix4(),
    rotation = new THREE.Euler();
  function drawPerson(p: Foot, wide: boolean) {
    const { x, z, yaw, speed, step } = p;
    const index = (p.index = footMeshes[0].count++);
    footMeshes[1].count += 2;
    footMeshes[2].count++;
    const active = Math.min(1, speed * 2);
    const run = THREE.MathUtils.smoothstep(speed, 1.4, 4.7);
    const swing = Math.cos(step * 2 * Math.PI) * active;
    const breathing = Math.sin(clock * 2.35 + p.phase) * (1 - active);
    const hip =
      0.997 -
      0.048 * run +
      0.007 * breathing -
      active * (0.021 + 0.075 * swing * swing);
    const stature = 0.93 + (0.113 * p.phase) / 6.28;
    const lean = -0.036 * p.turn * active;
    const pitch = 0.047 * active + 0.19 * run + 0.023 * breathing;
    pelvis.makeRotationY(yaw).setPosition(x, hip * stature, z);
    pelvis.elements[5] = stature;
    // Rotate around the pelvis, keeping the leg roots planted through turns.
    rotation.set(pitch, -0.118 * swing + 0.098 * breathing, lean, "YXZ");
    matrix.makeRotationFromEuler(rotation).premultiply(pelvis);
    matrix.multiply(bone.makeTranslation(0, -0.89, 0));
    pose(footMeshes[0], index, matrix);

    const contact = 0.57 - 0.255 * run;
    const reach = active * stride(speed) * contact * 0.5;
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1,
        slot = index * 2 + i;
      const side = sign * 0.113;
      if (wide) {
        bone
          .makeRotationX(sign * swing * (0.42 + 0.21 * run))
          .setPosition(side, 0, 0);
        pose(footMeshes[1], slot, bone.premultiply(pelvis));
        continue;
      }
      // During contact, the foot travels backward exactly as far as the
      // pelvis advances. During recovery the toe arcs up and the knee folds.
      const phase = (step + 0.5 * i) % 1;
      const flight = Math.max(0, (phase - contact) / (1 - contact));
      const delta =
        phase < contact
          ? 1 - (2 * phase) / contact
          : -Math.cos(flight * Math.PI);
      const forward = reach * delta;
      const lift = Math.sin(flight * Math.PI) * (0.142 + run * 0.26) * active;
      const height = hip - 0.105 - lift;
      const span = Math.sqrt(height * height + forward * forward);
      const bend = Math.acos(Math.min(1, span / 0.92));
      const angle = Math.atan2(-forward, height);
      const upper = angle - bend;
      bone.makeRotationX(upper).setPosition(side, 0, 0);
      pose(footMeshes[1], slot, bone.premultiply(pelvis));
      bone
        .makeRotationX(angle + bend)
        .setPosition(side, -0.46 * Math.cos(upper), -0.46 * Math.sin(upper));
      pose(footMeshes[3], slot, bone.premultiply(pelvis));
      bone
        .makeRotationX(lift * (1 - flight))
        .setPosition(side, -height, forward);
      pose(footMeshes[4], slot, bone.premultiply(pelvis));
      // Opposite arm moves forward with each step. An independent elbow
      // folds during recovery and gradually relaxes when the body stops.
      const bendArm =
        0.34 +
        0.14 * Math.sin(p.phase) +
        active * (0.45 + 0.53 * run - 0.17 * delta);
      shoulder
        .makeRotationX(
          active * delta * (0.49 + 0.27 * run) +
            bendArm * 0.32 +
            breathing * 0.041,
        )
        .setPosition(sign * 0.279, 1.438, 0)
        .premultiply(matrix);
      pose(footMeshes[5], slot, shoulder);
      bone.makeRotationX(-bendArm).setPosition(0, -0.314, 0);
      pose(footMeshes[6], slot, bone.premultiply(shoulder));
    }
    matrix.makeRotationY(1.03).setPosition(x + 0.51, 0.035, z + 0.31);
    pose(footMeshes[2], index, matrix);
  }

  const engineBatches = [tanks[1], trucks[1], carriers[1]];
  const vehicles = [...tanks, ...trucks, ...carriers];
  const dynamic = [...vehicles, vehicleShade, ...footMeshes, wheels, links];
  // Simulate everyone, but only submit visible instances. Rendering slots
  // are temporary and do not determine object identity or mission state.
  function update(
    dt: number,
    time: number,
    camera?: THREE.PerspectiveCamera,
    quality = 2,
  ) {
    dirty.clear();
    // A wide-angle follow shot can still approach ground objects very closely.
    const wide =
      !!camera &&
      camera.fov * Math.min(1, camera.position.y / 150) >
        [6, 9, 15, 20, 23][quality];
    clock = time;
    trails.advance(time);
    // Lug nuts are invisible at medium range. Retain animated rims and tires
    // but spend the detailed wheel budget on close-ups and low passes.
    const magnified =
      !camera ||
      camera.fov * Math.min(1, camera.position.y / 150) <
        [3, 4, 6, 8, 10][quality];
    wheels.geometry = magnified ? fineWheels : distantWheels;
    const models = wide ? reduced : full;
    for (let i = 0; i < models.length; i++) scalable[i].geometry = models[i];
    if (camera) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(
        matrix.multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        ),
      );
    }
    for (const mesh of dynamic) mesh.count = 0;
    const steps = Math.max(1, Math.ceil(dt / 0.1));
    for (let i = 0; i < steps; i++) {
      for (const road of roads) road.advance(dt / steps, alert);
      walkers.step(dt / steps, time - ((steps - 1 - i) * dt) / steps, alert);
    }
    for (const car of fleet) {
      car.index = -1;
      if (car.dead) {
        const heat = (
          car.kind === "truck" ? hulks : wrecks
        ).geometry.getAttribute("residual");
        const age = time - car.death;
        if (heat.getX(car.wreckSlot) > 0) {
          heat.setX(car.wreckSlot, age < 80 ? Math.exp(-age / 15) : 0);
          heat.needsUpdate = true;
        }
      }
      if (!camera || visible(car.x, car.z, 8)) displayVehicle(car, wide, dt);
    }
    trails.upload();
    for (const mesh of engineBatches)
      if (mesh.count)
        mesh.geometry.getAttribute("engineLoad").needsUpdate = true;
    for (const mesh of vehicles)
      if (mesh.instanceColor && mesh.count) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
        mesh.instanceColor.needsUpdate = true;
      }

    for (const p of infantry) {
      if (p.dead) continue;
      p.index = -1;
      if (!camera || visible(p.x, p.z, 2.4)) drawPerson(p, wide);
    }
    if (!wide)
      for (let k = 3; k < footMeshes.length; k++)
        footMeshes[k].count = footMeshes[1].count;
    // Only upload visible slots of dynamic batches. The large tread and
    // articulated limb buffers need just a small prefix in a close shot.
    for (const mesh of dirty) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, 16 * mesh.count);
    }
    dirty.clear();
  }
  update(0, 0);
  return {
    items,
    update,
    react: walkers.react,
    alarm() {
      alert = true;
    },
  };
}
