import * as THREE from "three";
import {
  clearings,
  blockCenter,
  bounds,
  regions,
  roads,
  width,
  depth,
  streets,
  avenues,
} from "./regions.ts";
import { outpost } from "./outpost.ts";
import { parkingBays } from "./units.ts";

// All canvas paths are in world metres. +Z points down the atlas.
const sand = "#b09a78";
const helipads = [
  [-276, -45],
  [276, 45],
  [-420, -345],
  [516, -345],
];
// Quadratic service paths remain clear of the main circuits and parking strips.
const tracks: [number, number, number, number, number, number][] = [];
for (const { x, z } of regions.slice(1)) {
  const side = Math.sign(x),
    end = Math.sign(z);
  tracks.push(
    [side * 240, end * 180, side * 264, end * 185, side * 276, end * 210],
    [-48, z, side * 152, z + end * 60, side * 276, z],
    [side * 420, 0, side * 334, end * 115, side * 372, end * 210],
  );
}

function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Periodic value noise shared by the ridged terrain and the tileable detail map.
function noiseField(period = 256) {
  const rand = randomSource(1129);
  const tile = Float32Array.from({ length: 256 * 256 }, () => rand());
  function sample(i: number, j: number) {
    return tile[(i & (period - 1)) + ((j & (period - 1)) << 8)];
  }
  return (x: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(z);
    const a = x - i,
      b = z - j;
    const u = a * a * (3 - 2 * a),
      v = b * b * (3 - 2 * b);
    return (
      (1 - v) * ((1 - u) * sample(i, j) + u * sample(i + 1, j)) +
      v * ((1 - u) * sample(i, j + 1) + u * sample(i + 1, j + 1))
    );
  };
}

function gravel(noise: ReturnType<typeof noiseField>) {
  const side = 512;
  const pixels = new Uint8Array(side * side * 2);
  // Fine gravel and soft cloud density use different spatial frequencies.
  const veil = noiseField(8);
  const rand = randomSource(205);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const grit =
        rand() * 0.28 +
        noise(x / 2, y / 2) * 0.22 +
        noise(x / 4, y / 4) * 0.2 +
        noise(x / 8, y / 8) * 0.16 +
        noise(x / 16, y / 16) * 0.14;
      const i = 2 * (y * side + x);
      pixels[i] = grit * 255;
      pixels[i + 1] =
        (veil(x / 64, y / 64) * 0.58 +
          veil(x / 32, y / 32) * 0.27 +
          veil(x / 16, y / 16) * 0.15) *
        255;
    }
  }
  const texture = new THREE.DataTexture(pixels, side, side, THREE.RGFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function compoundAtlas() {
  const rand = randomSource(2097);
  const canvas = document.createElement("canvas");
  const scale = (window.innerWidth < 800 ? 2560 : 4096) / width;
  canvas.width = width * scale;
  canvas.height = depth * scale;
  const g = canvas.getContext("2d", { alpha: false })!;
  g.scale(scale, scale);
  g.translate(width / 2, depth / 2);
  function rect(x: number, z: number, w: number, d: number, fill: string) {
    g.fillStyle = fill;
    g.fillRect(x, z, w, d);
  }
  function line(
    x: number,
    z: number,
    w: number,
    d: number,
    weight: number,
    color: string,
  ) {
    g.strokeStyle = color;
    g.lineWidth = weight;
    g.beginPath();
    g.moveTo(x, z);
    g.lineTo(x + w, z + d);
    g.stroke();
  }
  function stain(
    x: number,
    z: number,
    r: number,
    opacity: number,
    flatten: number,
  ) {
    g.save();
    g.translate(x, z);
    g.rotate(rand() * Math.PI);
    g.scale(r, r * flatten);
    const fade = g.createRadialGradient(0, 0, 0.12, 0, 0, 1);
    fade.addColorStop(0, rand() < 0.8 ? "#231c15" : "#f6d79d");
    fade.addColorStop(1, "#362f2000");
    g.globalAlpha = opacity;
    g.fillStyle = fade;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  rect(-width / 2, -depth / 2, width, depth, sand);
  // Windblown sand and compacted shoulders.
  for (let i = 0; i < 2400; i++)
    stain(
      (rand() - 0.5) * width,
      (rand() - 0.5) * depth,
      rand() * 17 + 3,
      0.13,
      0.42,
    );
  // Narrow unsealed spurs curve between the districts and beyond the wall.
  // Leave the seven moving convoy circuits on the paved grid.
  function spur(
    x: number,
    z: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    ex: number,
    ez: number,
  ) {
    g.save();
    g.lineCap = "round";
    function stroke(weight: number, ink: string, offset: number) {
      const length = Math.hypot(ex - x, ez - z);
      const ox = (offset * (ez - z)) / length,
        oz = (offset * (x - ex)) / length;
      g.beginPath();
      g.moveTo(x + ox, z + oz);
      g.bezierCurveTo(ax + ox, az + oz, bx + ox, bz + oz, ex + ox, ez + oz);
      g.lineWidth = weight;
      g.strokeStyle = ink;
      g.stroke();
    }
    stroke(12.6, "#75583732", 0);
    stroke(9.7, "#947e5a84", 0);
    stroke(8.7, "#ceab79a3", 0);
    for (let i = 0; i < 8; i++) {
      const lane = (rand() - 0.5) * 3.95;
      for (const wheel of [-1.12, 1.12]) {
        stroke(0.38 + rand() * 0.46, "#3e2d1941", lane + wheel);
        stroke(0.19, "#e1c19269", lane + wheel - 0.42);
      }
    }
    g.restore();
  }
  for (const [x, z, cx, cz, ex, ez] of tracks)
    spur(
      x,
      z,
      x + ((cx - x) * 2) / 3,
      z + ((cz - z) * 2) / 3,
      ex + ((cx - ex) * 2) / 3,
      ez + ((cz - ez) * 2) / 3,
      ex,
      ez,
    );
  for (const { x, z } of regions) {
    for (const dx of [-48, 48]) {
      if (!x && dx < 0) continue;
      const u = x + dx;
      spur(u, z - 90, u + 3, z - 47, u - 2, z + 41, u, z + 90);
    }
  }
  for (const [w, fill] of [
    [20, "#65573840"],
    [17, "#968569"],
    [14, "#635e55"],
  ] as const)
    for (const [x, z, dx, dz] of roads)
      rect(x - w / 2, z - w / 2, dx + w, dz + w, fill);

  function lane(x: number, z: number, len: number, angle: number) {
    g.save();
    g.translate(x, z);
    g.rotate(angle);
    const paint = rand() < 0.34 ? "#ded6ba4e" : "#ded6ba93";
    for (const s of [-1, 1]) {
      // Narrow longitudinal resurfacing seams, aggregate and faded tyre tracks.
      rect(0, s * 6.3 - 0.1, len, 0.2, paint);
      rect(0, s * 6.8 - 0.22, len, 0.44, "#423a3245");
      for (let j = 0; j < 20; j++) {
        rect(
          0,
          s * (3 + (j % 2 ? 1 : -1) + rand() - 0.5),
          len,
          0.3 + rand() * 0.45,
          "#0c090609",
        );
      }
      if (len > 42) {
        const stop = s < 0 ? 1 : len - 1.6;
        rect(stop, s < 0 ? -6.2 : 0, 0.6, 6.2, paint);
        if (rand() < 0.45) {
          const cx = stop - s * 6;
          line(cx, 3 * s, 4 * s, 0, 0.45, paint);
          line(cx + 2.4 * s, 3 * s - 1.1, 1.8 * s, 1.1, 0.42, paint);
          line(cx + 2.4 * s, 3 * s + 1.1, 1.8 * s, -1.1, 0.42, paint);
        }
      }
    }
    for (let i = 0; i < len - 3; i += 6) rect(i, -0.14, 3, 0.28, "#e1ba6994");
    for (let i = 0; i < len / 13; i++) {
      const u = rand() * len,
        v = rand() * 11 - 5.5;
      rect(u, v, 0.6 + rand() * 3, 0.25 + rand() * 1.5, "#27211b35");
      line(u, v, 0.2, 1.1, 0.13, "#c0ab881f");
    }
    g.restore();
  }
  for (const [x, z, dx, dz] of roads)
    lane(
      x + (dx ? 8 : 0),
      z + (dz ? 8 : 0),
      dx + dz - 16,
      dz ? Math.PI / 2 : 0,
    );

  for (const [x, z] of clearings.flat()) {
    for (let i = 0; i < 36; i++)
      stain(
        x + rand() * 68 - 34,
        z + rand() * 32 - 16,
        3 + rand() * 9,
        0.16,
        0.56,
      );
    spur(x - 36, z + 3, x - 16, z + 8, x + 10, z - 11, x + 37, z - 2);
  }

  // The Strip has a weathered runway and a taxiway to the southern gate.
  const strip = regions[3];
  g.save();
  g.translate(strip.x, strip.z + 133);
  rect(-54, -43, 12, 43, "#827460");
  rect(-202, -15, 404, 30, "#98836a");
  rect(-198, -12, 396, 24, "#645f56");
  for (const side of [-1, 1]) {
    rect(-193, side * 10, 386, 0.47, "#d1c9aa9f");
    for (let j = -4; j <= 4; j++)
      if (j) rect(side * 184 - 6, j * 2.1 - 0.55, 12, 1.1, "#e8e2c9b0");
    for (let i = 0; i < 14; i++)
      rect(
        side * 124 - 28,
        side * (3 + rand() * 2),
        34 + rand() * 42,
        0.62,
        "#231b141b",
      );
  }
  for (let i = -161; i < 162; i += 16) rect(i, -0.34, 8, 0.68, "#efdfb1a6");
  g.restore();

  // Shallow evaporation pans distinguish the basin from the dry uplands.
  g.save();
  g.translate(regions[4].x, regions[4].z + 45);
  for (const dx of [-30, -10, 10, 30]) {
    rect(dx - 10, -24, 20, 48, "#d7c7a2");
    rect(dx - 9, -23, 18, 46, "#8a8064");
    rect(dx - 8, -22, 16, 44, dx < 0 ? "#85917f" : "#b3aa8e");
    for (let i = 0; i < 64; i++)
      rect(
        dx - 7 + rand() * 11,
        rand() * 42 - 21,
        rand() * 3,
        0.33,
        "#fff7dd40",
      );
  }
  g.restore();

  for (const [x, z] of helipads) {
    g.save();
    g.translate(x, z);
    rect(-4.5, -45, 9, 90, "#787166");
    rect(-16, -16, 32, 32, "#746d5e");
    rect(-15, -15, 30, 30, "#908675");
    for (let k = -10; k <= 10; k += 5) {
      line(-15, k, 30, 0, 0.14, "#2a21194d");
      line(k, -15, 0, 30, 0.14, "#2a21194d");
    }
    g.lineWidth = 0.65;
    g.strokeStyle = "#edd599";
    g.beginPath();
    g.arc(0, 0, 11.8, 0, 2 * Math.PI);
    g.stroke();
    for (const x of [-4, 4]) rect(x - 1, -6, 2, 12, "#e8e1c9");
    rect(-3, -1, 6, 2, "#e8e1c9");
    g.restore();
  }
  for (const x of avenues)
    for (const z of streets) {
      for (let j = 0; j < 8; j++) {
        const ax = rand() < 0.5 ? 1 : -1,
          az = rand() < 0.5 ? 1 : -1;
        const r = 9 + rand() * 10;
        const u = x + ax * (r + rand() * 4 - 2),
          v = z + az * (r + rand() * 4 - 2);
        g.strokeStyle = "#15100a1f";
        g.lineWidth = 0.55;
        g.beginPath();
        for (const off of [-1.15, 1.15]) {
          g.moveTo(u - ax * (r + off), v);
          g.quadraticCurveTo(
            u - ax * (r + off),
            v - az * (r + off),
            u,
            v - az * (r + off),
          );
        }
        g.stroke();
      }
    }

  for (let col = 0; col < 5; col++)
    for (let row = 0; row < 4; row++) {
      g.save();
      const center = blockCenter(col, row);
      g.translate(center.x, center.z);
      // Slab joints beneath the buildings and a recessed loading apron.
      const yardTone = ["#988969", "#a08e71", "#b09b7d", "#8c8672", "#b09f85"][
        (row * 7 + col * 3 + Math.floor(rand() * 5)) % 5
      ];
      rect(-37.6, -33.5, 75.2, 38, "#726654");
      rect(-37, -33, 74, 37, yardTone);
      for (let i = 0; i < 12; i++)
        for (let j = 0; j < 6; j++) {
          const x = -37 + (i * 74) / 12,
            z = -33 + (j * 37) / 6;
          rect(x, z, 74 / 12, 37 / 6, rand() < 0.5 ? "#40342c13" : "#dfdac114");
          line(x, z, 74 / 12, 0, 0.11, "#211d193d");
          line(x, z, 0, 37 / 6, 0.11, "#211d193d");
        }
      // Each yard has a different maintenance history. Leave the main
      // roads and parking positions clear, including the reversing bays.
      const wear = randomSource((row * 5 + col + 1) * 7501);
      const marking = wear() > 0.38;
      if (marking) rect(-36, 3.35, 72, 0.25, "#f3c45eb4");
      for (let x = -35; marking && x < 35; x += 10) {
        for (let i = 0; i < 5; i++)
          line(x + i * 1.1, 3.8, 0.85, -1.2, 0.43, "#f4cd76a8");
      }

      const rearParking = (col + row * 2) % 3 === 1;
      g.save();
      if (rearParking) g.translate(0, 16);
      const asphalt = (col + row * 2) % 3 !== 0;
      rect(-36, 6.5, 72, 13, asphalt ? "#736c5f" : "#9f8d72");
      const stripe = asphalt ? "#e7d8b287" : "#e7d8b25c";
      const bays = parkingBays(col, row),
        pitch = 70 / bays;
      for (let i = 0; i <= bays; i++) {
        const x = -35 + i * pitch;
        rect(x - 0.11, 7.5, 0.22, 10.6, stripe);
        if (i === bays) continue;
        rect(x, 7.5, pitch, 0.2, stripe);
        stain(x + pitch / 2, 13, 2.7, 0.48, 0.8);
        for (let j = 0; j < 4; j++) {
          const dx = x + pitch / 2 - 1.45 + (j % 2) * 2.8 + rand() * 0.32;
          const reach = 6 + rand() * 14;
          const sign = rearParking ? -1 : 1;
          g.strokeStyle = "#231e1630";
          g.lineWidth = 0.55;
          g.beginPath();
          g.moveTo(dx, 13 - 4 * sign);
          g.bezierCurveTo(
            dx,
            13 + 5 * sign,
            dx,
            13 + 5 * sign,
            dx + (rand() - 0.5) * 8,
            13 + reach * sign,
          );
          g.stroke();
        }
      }
      // Faded aggregate patches, repaired sections and circular tire scuffs.
      for (let j = 0; j < 4; j++) {
        const x = wear() * 50 - 31;
        const z = wear() * 9 + 8;
        rect(
          x,
          z,
          2 + wear() * 9,
          1 + wear() * 3,
          wear() < 0.5 ? "#413c3328" : "#dfd0ac26",
        );
        g.save();
        g.translate(x, z);
        g.rotate(wear() * Math.PI);
        g.strokeStyle = "#2a231936";
        g.lineWidth = 0.27 + wear() * 0.35;
        const a = wear() * 2.2 + 0.63;
        for (const r of [5.5, 8.2]) {
          g.beginPath();
          g.arc(0, 0, r, 0, a);
          g.stroke();
        }
        g.restore();
      }
      g.restore();
      if (rearParking) g.translate(0, -14);
      // A few of the assembly yards are paved. Other units drill over packed sand.
      if ((row * 3 + col) % 4 === 1) {
        rect(-36, 19.5, 72, 17, "#918777");
        for (let x = -35; x < 36; x += 7)
          line(x, 19.5, 0, 17, 0.11, "#34251945");
        rect(-36, 27.7, 72, 0.13, "#34251945");
      }
      for (let j = 0; j < 18; j++) {
        const x = rand() * 66 - 33,
          z = rand() * 11 + 23;
        line(x, z, 2 + rand() * 2, 0.25, 0.3, "#55412e24");
      }
      g.restore();
    }

  // Crosswinds drop streaks of sand on the lee side of road intersections.
  for (let i = 0; i < 410; i++) {
    const [u, v, dx, dz] = roads[Math.floor(rand() * roads.length)];
    const along = rand(),
      across = 22 * (rand() - 0.5);
    const x = u + dx * along + (dz ? across : 0);
    const z = v + dz * along + (dx ? across : 0);
    g.save();
    g.translate(x, z);
    g.rotate(-0.43 + rand() * 0.15);
    const size = 5 + rand() * 21;
    const fan = g.createRadialGradient(0, 0, 0, 0, 0, size);
    fan.addColorStop(0, "#c6a6787c");
    fan.addColorStop(1, "#b09a7800");
    g.scale(1, 0.06 + rand() * 0.21);
    g.fillStyle = fan;
    g.fillRect(-size, -size, 2 * size, 2 * size);
    g.restore();
  }
  // Concentrate fine wear around occupied yards instead of the empty desert.
  const yard = () =>
    blockCenter(Math.floor(rand() * 5), Math.floor(rand() * 4));
  // Repair seams, loose aggregate, oil spills and dry runoff.
  for (let i = 0; i < 1600; i++) {
    const center = yard();
    let x = center.x + rand() * 96 - 48,
      z = center.z + rand() * 90 - 45,
      a = rand() * Math.PI * 2;
    for (let j = 0; j < 6; j++) {
      a += rand() * 1.7 - 0.85;
      const dx = Math.cos(a) * rand() * 1.5,
        dz = Math.sin(a) * rand() * 1.5;
      line(x, z, dx, dz, 0.125, "#261e1345");
      x += dx;
      z += dz;
    }
  }
  for (let i = 0; i < 2100; i++) {
    const center = yard();
    stain(
      center.x + rand() * 96 - 48,
      center.z + rand() * 90 - 45,
      0.4 + rand() * 4,
      0.24,
      0.55,
    );
  }
  for (let i = 0; i < 34000; i++) {
    const center = yard();
    const r = 0.12 + rand() * 0.48;
    rect(
      center.x + rand() * 108 - 54,
      center.z + rand() * 102 - 51,
      r,
      r * 0.65,
      rand() < 0.7 ? "#32261932" : "#f3d9ac42",
    );
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// A single, continuous grid prevents cracks between distant ridges and the compound.
// Spacing widens gradually beyond the play area.
function axis(flat: number) {
  // Interior triangles are coplanar. Keep dense samples only at the foothills.
  const values = [0];
  const inner = flat - 24;
  for (let x = 24; x < inner; x += 24) values.push(x);
  values.push(inner);
  let delta = 6;
  for (let x = inner; x < 3900;) {
    x += delta;
    values.push(x);
    if (x > flat) delta *= 1.083;
  }
  return [
    ...values
      .slice(1)
      .reverse()
      .map((v) => -v),
    ...values,
  ];
}

function valley(noise: ReturnType<typeof noiseField>) {
  const smooth = THREE.MathUtils.smoothstep;
  function elevation(x: number, z: number) {
    const d = Math.max(
      Math.abs(x) - bounds.x - 12,
      Math.abs(z) - bounds.z - 12,
    );
    if (d <= 0) return 0;
    const u = x + noise(x / 150, z / 150) * 70;
    const v = z + noise(x / 140 + 200, z / 140) * 70;
    let amplitude = 216,
      sum = 0,
      period = 490;
    for (let i = 0; i < 6; i++) {
      const ridge = 1 - Math.abs(2 * noise(u / period, v / period) - 1);
      sum += amplitude * ridge * ridge;
      period *= 0.49;
      amplitude *= 0.52;
    }
    const channel = Math.min(Math.abs(z), Math.abs(x + 48));
    const edge = smooth(d, 0, 240) * 0.55 + smooth(d, 60, 650) * 0.45;
    return (sum * 0.84 + d * 0.14) * edge * smooth(channel, 16, 120);
  }
  const xs = axis(bounds.x + 12),
    zs = axis(bounds.z + 12);
  const geometry = new THREE.PlaneGeometry(1, 1, xs.length - 1, zs.length - 1);
  const pos = geometry.getAttribute("position"),
    uv = geometry.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const x = xs[i % xs.length],
      z = zs[Math.floor(i / xs.length)];
    pos.setXYZ(i, x, elevation(x, z), z);
    uv.setXY(i, 0.5 + x / width, 0.5 - z / depth);
  }
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute("normal");
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const steep = smooth(1 - normals.getY(i), 0.02, 0.42);
    const bands = Math.sin(pos.getY(i) * 0.48 + pos.getX(i) * 0.02);
    const tone = 1 - (0.34 + 0.1 * bands) * steep;
    colors.setXYZ(i, tone, tone * (1 - 0.09 * steep), tone * (1 - 0.1 * steep));
  }
  geometry.setAttribute("color", colors);
  const material = new THREE.MeshLambertMaterial({
    map: compoundAtlas(),
    vertexColors: true,
  });
  const aggregate = gravel(noise);
  const conditions = { value: new THREE.Vector2() };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.aggregate = { value: aggregate };
    shader.uniforms.conditions = conditions;
    shader.uniforms.sand = { value: new THREE.Color(sand) };
    shader.fragmentShader =
      "uniform sampler2D aggregate; uniform vec3 sand; uniform vec2 conditions;\n" +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
      vec2 m = (vMapUv - 0.5) * vec2(${width}.0,${depth}.0);
      float fleck = texture2D(aggregate,m/48.0).r - 0.5;
      float dust = texture2D(aggregate,m.yx/173.0).r - 0.5;
      float largeGrain = texture2D(aggregate,m/829.0).r - 0.5;
      float outer = smoothstep(0.91, 0.998, 2.0*max(abs(vMapUv.x-.5),abs(vMapUv.y-.5)));
      vec3 pavement = texture2D(map,vMapUv+(dust*0.00032 + fleck*0.00026)).rgb;
      float road = min(abs(m.y), abs(m.x+48.0));
      float edge = smoothstep(6.6, 8.3,road+dust*1.1);
      vec3 accessWay = mix(vec3(0.123,0.112,0.091),sand,edge);
      accessWay += 0.16 * (1.0-smoothstep(0.06,0.22,abs(road-6.3)));
      vec3 base = mix(pavement,accessWay,outer);
      base = mix(base, sand,smoothstep(0.14,0.44,dust+fleck*0.5)*0.46);
      // Long windrows run obliquely across district boundaries. Broader
      // deposits mask some of the paint and collect in old wheel ruts.
      vec2 drift = mat2(.88,-.47,.47,.88)*m;
      float bank = texture2D(aggregate,drift*vec2(.0013,.0061)+largeGrain*.052).g;
      float deposit = smoothstep(.5,.8,bank+dust*.39+fleck*.2);
      base = mix(base, sand*vec3(1.05,1.,.94), deposit*.53);
      vec2 wind=vec2(-.008,-.0027)*conditions.x;
      float cloud=texture2D(aggregate,m/910.+wind).g;
      float shelter=smoothstep(.35,.68,cloud);
      float pockets=texture2D(aggregate,m.yx/137.).g-.5;
      float detail=clamp(1.0+fleck*1.48+dust*1.11+largeGrain*.91,0.29,1.82);
      // Stone, packed earth, and tarmac cool at different rates. IR
      // retains a weaker imprint of the moving cloud layer than daylight.
      float mass=smoothstep(.09,.31,base.r);
      float temperature=mix(.16,.35,mass)+.163*pockets+.046*largeGrain+.026*deposit;
      base=mix(base,vec3(temperature),conditions.y*.84);
      diffuseColor.rgb *= base*detail*(1.-shelter*mix(.31,.094,conditions.y));
    `,
    );
  };
  const ground = new THREE.Mesh(geometry, material);
  ground.name = "Dry lake and garrison";
  ground.receiveShadow = true;
  return { ground, elevation, conditions };
}

export function terrain(scene: THREE.Scene) {
  const { ground, elevation, conditions } = valley(noiseField());
  scene.add(ground);
  scenery(scene, elevation);
  scene.userData.conditions = conditions;
  return (time: number, thermal: boolean) => {
    conditions.value.set(time, thermal ? 1 : 0);
  };
}

function scenery(
  scene: THREE.Scene,
  elevation: (x: number, z: number) => number,
) {
  const rand = randomSource(201);
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  function batch(
    name: string,
    geometry: THREE.BufferGeometry,
    capacity: number,
  ) {
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshLambertMaterial(),
      capacity,
    );
    mesh.count = 0;
    mesh.material.userData.cold = name === "Perimeter walls and lights";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    scene.add(mesh);
    return (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      tint: number,
      angle = 0,
      tilt = 0,
      roll = 0,
    ) => {
      pose.position.set(x, y, z);
      pose.rotation.set(tilt, angle, roll, "YXZ");
      pose.scale.set(w, h, d);
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count, pose.matrix);
      mesh.setColorAt(mesh.count++, color.setHex(tint));
    };
  }

  const box = batch(
    "Perimeter walls and lights",
    new THREE.BoxGeometry(),
    5400,
  );
  const stone = batch("Rock scree", new THREE.DodecahedronGeometry(1, 0), 750);
  const bush = batch("Scrub", new THREE.IcosahedronGeometry(1, 0), 1800);
  const stoneColors = [0x75614f, 0x806951, 0x9e886f, 0x887968];
  const brushColors = [0x686240, 0x746e48, 0x554f37, 0x89764c];
  // Reserve district footprints, the runway and curved tracks before scattering rocks.
  const pathSamples: [number, number][] = [];
  for (const [x, z, cx, cz, ex, ez] of tracks)
    for (let i = 0; i <= 60; i++) {
      const t = i / 60,
        u = 1 - t;
      pathSamples.push([
        x * u * u + 2 * u * t * cx + t * t * ex,
        z * u * u + 2 * u * t * cz + t * t * ez,
      ]);
    }
  const camps = clearings.flat();
  function nearPavement(x: number, z: number, margin: number) {
    return (
      camps.some(
        ([u, v]) =>
          Math.abs(x - u) < 41 + margin && Math.abs(z - v) < 23 + margin,
      ) ||
      Math.min(Math.abs(z), Math.abs(x + 48)) < 9 + margin ||
      (Math.abs(x) < 297 + margin && Math.abs(z) < 212 + margin) ||
      (Math.abs(Math.abs(x) - 564) < 10 + margin &&
        Math.abs(z) < 390 + margin) ||
      regions
        .slice(1)
        .some(
          (r) =>
            Math.abs(x - r.x) < 163 + margin &&
            Math.abs(z - r.z) < 107 + margin,
        ) ||
      (Math.abs(x - regions[3].x) < 212 + margin &&
        Math.abs(z - regions[3].z - 133) < 27 + margin) ||
      pathSamples.some(
        ([u, v]) =>
          Math.abs(x - u) < 9 + margin && Math.abs(z - v) < 9 + margin,
      )
    );
  }
  for (let i = 0; i < 360; i++) {
    const x = (rand() - 0.5) * 1860,
      z = (rand() - 0.5) * 1430;
    const radius =
      1.8 +
      Math.max(
        0,
        Math.min(
          7,
          Math.max(Math.abs(x) - bounds.x, Math.abs(z) - bounds.z) * 0.07,
        ),
      );
    for (let n = 0; n < 2; n++) {
      const u = x + rand() * 11,
        v = z + rand() * 11,
        r = radius * (0.18 + rand() * 0.82);
      if (nearPavement(u, v, r * 1.4)) continue;
      stone(
        u,
        elevation(u, v) - 0.22 * r,
        v,
        r,
        r * (0.5 + rand() * 0.8),
        r * 1.35,
        stoneColors[i % 4],
        rand() * Math.PI,
        rand() * 0.56,
      );
    }
  }
  for (let i = 0; i < 540; i++) {
    const x = (rand() - 0.5) * width,
      z = (rand() - 0.5) * depth;
    for (let j = 0; j < 3; j++) {
      const u = x + rand() * 4,
        v = z + rand() * 4,
        r = 0.28 + rand() * 1.14;
      if (nearPavement(u, v, r)) continue;
      bush(
        u,
        elevation(u, v),
        v,
        r,
        r * 0.81,
        r * 0.86,
        brushColors[i % 4],
        rand() * Math.PI,
      );
    }
  }

  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = avenues[i] + 48;
      box(x, 1.05, 197 * s, 80, 2.1, 0.42, 0x877b67);
      for (let j = -40; j <= 40; j += 5)
        box(x + j, 1.15, 197 * s, 0.67, 2.3, 0.68, 0x746853);
    }
    for (let i = 0; i < 4; i++) {
      const z = streets[i] + 45;
      box(257 * s, 1.05, z, 0.42, 2.1, 74, 0x877b67);
      for (let j = -37; j <= 37; j += 4.625)
        box(257 * s, 1.15, z + j, 0.68, 2.3, 0.67, 0x746853);
    }
  }

  // Hang a pair of insulated cables between adjacent lamps. A shallow parabola
  // approximates the sag of a short span without extra tube geometry.
  const cables: number[] = [];
  const lampRows = [
    ...streets.map((z) => ({ start: -216, z, count: 10 })),
    ...regions.slice(1).map(({ x, z }) => ({ start: x - 120, z, count: 6 })),
  ];
  for (const { start, z, count } of lampRows) {
    for (let i = 0; i < count; i++) {
      const x = start + i * 48;
      const rear = z - 7.5;
      box(x, 4.35, rear, 0.21, 8.7, 0.21, 0x463d33);
      box(x, 0.66, rear, 0.58, 1.32, 0.58, 0x766e5d);
      box(x, 8.34, rear, 0.14, 0.12, 2.35, 0x5e5243);
      box(x, 7.44, rear + 1.6, 0.15, 0.15, 3.3, 0x564f45);
      box(x, 7.33, rear + 3.16, 0.63, 0.24, 1.04, 0x4e473e);
      box(x, 7.19, rear + 3.16, 0.52, 0.06, 0.94, 0xdbcda5);
      const brush = 0.45 + rand() * 0.42;
      bush(x + 0.83, 0, rear, brush, 0.44, 0.49, 0x726545);
      for (const s of [-1, 1]) {
        box(x, 8.5, rear + s, 0.18, 0.38, 0.18, 0x332b23);
        if (i === count - 1) continue;
        for (let segment = 0; segment < 8; segment++) {
          for (let n = segment; n <= segment + 1; n++) {
            const t = n / 8;
            cables.push(x + t * 48, 8.66 - 5.8 * t * (1 - t), rear + s);
          }
        }
      }
    }
  }
  // Exposed strata in the unoccupied southeast lot of Ridge.
  for (let i = 0; i < 30; i++) {
    const scale = 1 + rand() * 2.9;
    stone(
      regions[1].x + 96 + rand() * 50 - 25,
      -scale * 0.26,
      regions[1].z + 44 + rand() * 26 - 13,
      scale * 1.6,
      scale,
      scale,
      stoneColors[i % 4],
      rand() * 0.45,
    );
  }
  outpost(box, cables, randomSource(517));
  const lines = new THREE.BufferGeometry();
  lines.setAttribute("position", new THREE.Float32BufferAttribute(cables, 3));
  const wire = new THREE.LineSegments(
    lines,
    new THREE.LineBasicMaterial({
      color: 0x201e18,
      transparent: true,
      opacity: 0.43,
      depthWrite: false,
    }),
  );
  wire.name = "Power lines";
  scene.add(wire);
}
