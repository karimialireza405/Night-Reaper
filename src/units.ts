import * as THREE from "three";

export type Unit = {
  x: number;
  z: number;
  kind: "tank" | "truck" | "troop";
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
const soldier = new THREE.MeshLambertMaterial({ vertexColors: true });
const boots = new THREE.MeshLambertMaterial({ vertexColors: true });
const burnt = new THREE.MeshLambertMaterial({ vertexColors: true });

export function setThermal(on: boolean) {
  armor.emissive.setScalar(on ? 0.185 : 0);
  turretPaint.emissive.setScalar(on ? 0.34 : 0);
  truckPaint.emissive.setScalar(on ? 0.1 : 0);
  engine.emissive.setScalar(on ? 2 : 0);
  soldier.emissive.setScalar(on ? 2 : 0);
  boots.emissive.setScalar(on ? 0.81 : 0);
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
      hull.cylinder(
        s * 1.73,
        0.46,
        -2.66 + n * 1.06,
        0.4,
        0.12,
        0x665f43,
        "x",
        7,
      );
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
    for (const z of [-3.02, -1.55, 2.76]) {
      body.cylinder(s * 1.11, 0.58, z, 0.57, 0.53, 0x272822, "x", 10);
      body.cylinder(s * 1.39, 0.58, z, 0.31, 0.1, 0x5c5b44, "x", 8);
    }
  }
  return [body.build(), heat.build()];
}

function infantryModel() {
  const body = new Parts(),
    leg = new Parts();
  body.box(0, 1.18, 0, 0.43, 0.65, 0.32, 0x94896b, 0.54, 0.35, 0, 0.07);
  body.box(0, 1.24, -0.22, 0.41, 0.53, 0.2, 0x544f38);
  body.box(0, 1.62, 0.03, 0.24, 0.24, 0.24, 0x996c4e);
  body.box(0, 1.76, 0.03, 0.36, 0.21, 0.38, 0x797557, 0.27, 0.25, 0, 0.085);
  body.box(-0.29, 1.31, 0.1, 0.16, 0.21, 0.49, 0x6e6a52);
  body.box(0.29, 1.3, 0.03, 0.16, 0.22, 0.36, 0x6e6a52);
  body.box(0.12, 1.32, 0.33, 0.095, 0.134, 0.58, 0x2e3027);
  body.box(0.12, 1.33, 0.68, 0.054, 0.072, 0.35, 0x252822);
  leg.box(0, -0.38, 0, 0.2, 0.79, 0.24, 0x6d644c);
  leg.box(0, -0.8, 0.046, 0.2, 0.19, 0.34, 0x3a3528);
  return [body.build(), leg.build()];
}

// Silhouette models preserve hot areas and the gait in wide shots, where
// full tread links, visors and other subpixel triangles waste fill time.
function silhouettes() {
  const hull = new Parts(),
    turret = new Parts(),
    lorry = new Parts(),
    man = new Parts(),
    foot = new Parts();
  hull.box(0, 0.84, 0, 3.55, 1.42, 7.1, 0x94896b, 3.4, 6.6, -0.2);
  turret.box(0, 1.92, 0, 3.15, 0.85, 3.9, 0xa49b73, 2.7, 3.6);
  turret.box(0, 2.1, 3.8, 0.34, 0.3, 4.7, 0x696950);
  lorry.box(0, 1.22, 0, 2.6, 1.68, 8, 0x5d5e43);
  lorry.box(0, 2.42, -1.58, 2.67, 1.38, 5.04, 0x9f936e, 2.36, 5);
  lorry.box(0, 2.24, 2.1, 2.4, 1.07, 1.95, 0x414836);
  man.box(0, 1.19, 0.08, 0.68, 0.68, 0.48, 0x94896b, 0.8, 0.42);
  man.box(0, 1.67, 0.02, 0.36, 0.38, 0.38, 0x797557);
  foot.box(0, -0.39, 0, 0.2, 0.9, 0.24, 0x6d644c);
  return [hull, turret, lorry, man, foot].map((part) => part.build());
}

function wreckModel() {
  const wreck = new Parts();
  wreck.box(0, 0.66, 0, 3.14, 1.12, 6.76, 0x352e27, 3, 6.28, 0, 0.32);
  wreck.box(0, 1.21, 0.17, 2.38, 0.49, 4.74, 0x1e1a17, 1.81, 4, -0.23, 0.52);
  wreck.box(-0.8, 1.57, -1.1, 1.52, 0.63, 2.3, 0x493a2e, 1.37, 0.88, 0.25);
  wreck.box(0.92, 1.38, 0.63, 0.95, 0.41, 2.78, 0x221f1c);
  wreck.box(0.73, 1.71, 1.66, 0.35, 0.17, 2.82, 0x31271e, 0.12, 2.76, -0.22);
  for (const s of [-1, 1])
    wreck.box(s * 1.42, 0.51, 0, 0.53, 0.98, 6.6, 0x151410);
  return wreck.build();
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
  dead: boolean;
  index: number;
  yaw: number;
  turretYaw: number;
  tint: THREE.Color;
  distance: number;
};

type Foot = Unit & {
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
};

function patrol(phase: number, speed: number) {
  return { phase, speed, x: 0, z: 0, yaw: 0, stride: 0 };
}

// Measure the route by arc length. Vehicles maintain their intervals while
// negotiating the rounded corners, and queue behind a wreck if blocked.
function circuit(width: number, depth: number, radius: number, cruise: number) {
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
    car.x = x * sign;
    car.z = z * sign;
    car.yaw = yaw + (sign < 0 ? Math.PI : 0);
  }
  function advance(dt: number, alert: boolean) {
    const travel = dt * cruise * (alert ? 1.68 : 1);
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.dead) continue;
      const next = cars[(i + 1) % cars.length];
      const gap = (length + next.distance - car.distance) % length;
      car.distance =
        (car.distance + Math.min(travel, Math.max(0, gap - 12))) % length;
      pose(car);
    }
  }
  return { length, cars, advance };
}

export function units(scene: THREE.Scene) {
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
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 320);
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
  const [torso, leg] = infantryModel();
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
  const vehicleShade = batch(shadowPlane, contact, 300, "Vehicle shadows");
  const footPlane = new THREE.PlaneGeometry(0.96, 2.44).rotateX(-Math.PI / 2);
  const wrecks = batch(wreckModel(), burnt, 300, "Wrecks");
  wrecks.count = 0;
  const fleet: Vehicle[] = [];
  const footMeshes = [
    batch(torso, soldier, 2000, "Patrol"),
    batch(leg, boots, 4000, "Gait"),
    batch(footPlane, contact, 2000, "Patrol shadows"),
  ];
  const reduced = silhouettes();
  const full = [chassis, gun, cargo, torso, leg];
  const scalable = [
    tanks[0],
    tanks[2],
    trucks[0],
    footMeshes[0],
    footMeshes[1],
  ];
  function vehicle(
    kind: "tank" | "truck",
    x: number,
    z: number,
    yaw: number,
    moving: boolean,
  ) {
    const meshes = kind === "tank" ? tanks : trucks;

    const car: Vehicle = {
      x,
      z,
      yaw,
      kind,
      index: -1,
      dead: false,
      distance: 0,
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
        pose(
          wrecks,
          wrecks.count++,
          matrix.makeRotationY(car.yaw).setPosition(car.x, 0, car.z),
        );
      },
    };
    fleet.push(car);
    items.push(car);
    return car;
  }

  function displayVehicle(car: Vehicle) {
    const { x, z, yaw } = car;
    matrix.makeRotationY(yaw).setPosition(x + 0.68, 0.035, z + 0.43);
    pose(vehicleShade, vehicleShade.count++, matrix);
    if (car.dead) return;
    const meshes = car.kind === "tank" ? tanks : trucks;
    const index = (car.index = meshes[0].count);
    for (const mesh of meshes) {
      mesh.setColorAt(index, car.tint);
      mesh.count++;
    }
    matrix.makeRotationY(yaw).setPosition(x, 0, z);
    pose(meshes[0], index, matrix);
    pose(meshes[1], index, matrix);
    if (car.kind === "tank")
      pose(
        meshes[2],
        index,
        matrix.makeRotationY(yaw + car.turretYaw).setPosition(x, 0, z),
      );
  }

  const roads = [
    circuit(241.5, 181.5, 13, 5.6),
    circuit(142.8, 88.8, 9, 4.2),
    circuit(106, 3.55, 3.55, 3.8),
  ];
  for (const [lane, road] of roads.entries()) {
    const count = [55, 30, 15][lane];
    for (let i = 0; i < count; i++) {
      const car = vehicle((i + lane) % 5 < 3 ? "tank" : "truck", 0, 0, 0, true);
      car.distance = ((i + 0.28 + random() * 0.38) * road.length) / count;
      road.cars.push(car);
    }
  }

  const groups: ReturnType<typeof patrol>[] = [];
  const infantry: Foot[] = [];
  for (let col = 0; col < 5; col++)
    for (let row = 0; row < 4; row++) {
      const cx = col * 96 - 192;
      const cz = row * 90 - 135;
      const alternate = (col + row * 2) % 3 === 1;
      const centerZ = cz + (alternate ? 13.5 : 28.5);
      const yaw = alternate ? 0 : Math.PI;
      const truckSlot = Math.floor(random() * 10);
      for (let bay = 0; bay < 10; bay++) {
        const truck = (bay + truckSlot) % 10 < 3;
        vehicle(
          truck ? "truck" : "tank",
          cx - 31.5 + bay * 7 + (random() - 0.5) * 0.51,
          cz + (alternate ? 29 : 13) + (random() - 0.5) * 0.76,
          yaw + (random() - 0.5) * 0.12 + (random() < 0.16 ? Math.PI : 0),
          false,
        );
      }
      for (let squad = 0; squad < 4; squad++) {
        const group = patrol(random() * Math.PI * 2, 0.23 + random() * 0.18);
        groups.push(group);
        const loose = random() < 0.55;
        for (let slot = 0; slot < 25; slot++) {
          const jitter = loose ? 2.45 : 0.52;
          const x =
            cx +
            (squad - 1.5) * 18.7 +
            ((slot % 5) - 2) * 2.09 +
            jitter * (random() - 0.5);
          const z =
            centerZ +
            (Math.floor(slot / 5) - 2) * 1.95 +
            jitter * (random() - 0.5);
          const person: Foot = {
            kind: "troop",
            x,
            z,
            index: -1,
            dead: false,
            group,
            startX: x,
            startZ: z,
            boundsX: cx,
            boundsZ: centerZ,
            destinationX: x,
            destinationZ: z,
            wait: random() * 2,
            step: random() * Math.PI * 2,
            pace: 3.3 + random() * 1.97,
            yaw: 0,
            destroy() {
              if (person.dead) return;
              person.dead = true;
              const index = person.index;
              if (index < 0) return;
              pose(footMeshes[0], index, hidden);
              pose(footMeshes[1], index * 2, hidden);
              pose(footMeshes[1], index * 2 + 1, hidden);
              pose(footMeshes[2], index, hidden);
            },
          };
          infantry.push(person);
          items.push(person);
        }
      }
    }
  function drawPerson(p: Foot, swing: number) {
    const { x, z, yaw } = p;
    const index = (p.index = footMeshes[0].count++);
    footMeshes[1].count += 2;
    footMeshes[2].count++;
    const lift = 0.039 * Math.abs(swing);
    matrix.makeRotationY(yaw).setPosition(x, lift, z);
    pose(footMeshes[0], index, matrix);
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1;
      bone.makeRotationX(sign * swing).setPosition(0.136 * sign, 0.89, 0);
      bone.premultiply(matrix);
      pose(footMeshes[1], index * 2 + i, bone);
    }
    matrix.makeRotationY(1.03).setPosition(x + 0.51, 0.035, z + 0.31);
    pose(footMeshes[2], index, matrix);
  }

  const vehicles = [...tanks, ...trucks];
  const dynamic = [...vehicles, vehicleShade, ...footMeshes];
  // Simulate everyone, but only submit visible instances. Rendering slots
  // are temporary and do not determine object identity or mission state.
  function update(
    dt: number,
    time: number,
    camera?: THREE.PerspectiveCamera,
    quality = 2,
  ) {
    dirty.clear();
    const wide = camera && camera.fov > [12, 22, 36, 46][quality];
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
    for (const road of roads) road.advance(dt, alert);
    for (const car of fleet) {
      car.index = -1;
      if (!camera || visible(car.x, car.z, 8)) displayVehicle(car);
    }
    for (const mesh of vehicles)
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    for (const g of groups) {
      const a = g.phase + g.speed * time;
      const s = Math.sin(a),
        c = Math.cos(a);
      g.x = 3.85 * c;
      g.z = 2.37 * s;
      g.yaw = Math.atan2(-3.85 * s, 2.37 * c);
      g.stride = Math.hypot(3.85 * s, 2.37 * c) * g.speed;
    }

    for (const p of infantry) {
      if (p.dead) continue;
      let speed = 0;
      if (!alert || p.wait > 0) {
        const g = p.group;
        p.x = p.startX + g.x;
        p.z = p.startZ + g.z;
        p.yaw = g.yaw;
        speed = g.stride;
        if (alert) {
          p.wait -= dt;
          if (p.wait <= 0) {
            p.destinationX = p.x;
            p.destinationZ = p.z;
          }
        }
      } else {
        const dx = p.destinationX - p.x,
          dz = p.destinationZ - p.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.33) {
          p.destinationX = p.boundsX + (random() - 0.5) * 74;
          p.destinationZ = p.boundsZ + (random() - 0.5) * 14;
        } else {
          const advance = Math.min(1, (dt * p.pace) / distance);
          p.x += dx * advance;
          p.z += dz * advance;
          p.yaw = Math.atan2(dx, dz);
          speed = p.pace;
        }
      }
      p.step += Math.min(14, speed * 5.7) * dt;
      p.index = -1;
      if (!camera || visible(p.x, p.z, 2.4))
        drawPerson(p, Math.sin(p.step) * Math.min(0.64, speed * 0.32));
    }
    dirty.clear();
  }
  update(0, 0);
  return {
    items,
    update,
    alarm() {
      alert = true;
    },
  };
}
