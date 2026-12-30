import * as THREE from "three";
import { outpost } from "./outpost.ts";
import { parkingBays } from "./units.ts";

// All canvas paths are in world metres. +Z points down the atlas.
const width = 640,
  depth = 480;
const sand = "#b09a78";
const avenues = [-240, -144, -48, 48, 144, 240];
const streets = [-180, -90, 0, 90, 180];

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
  const scale = window.innerWidth < 800 ? 4 : 6.4;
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
  for (let i = 0; i < 800; i++)
    stain(
      (rand() - 0.5) * width,
      (rand() - 0.5) * depth,
      rand() * 17 + 3,
      0.13,
      0.42,
    );
  // Narrow unsealed spurs curve between the districts and beyond the wall.
  // Leave the three moving convoy circuits on the paved grid.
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
  for (const side of [-1, 1]) {
    for (let row = 0; row < 4; row++) {
      const x = 48 * side,
        z = streets[row];
      spur(x, z, x + side * 4, z + 28, x - side * 4, z + 49, x, z + 90);
    }
    spur(
      side * 48,
      side * 90,
      side * 48,
      side * 63,
      side * 5,
      side * 87,
      side * 4,
      side * 59,
    );
    spur(
      side * 48,
      0,
      side * 46,
      side * 26,
      side * 77,
      side * 20,
      side * 95,
      side * 22,
    );
    spur(
      side * 275,
      0,
      side * 253,
      side * -44,
      side * 318,
      side * -62,
      side * 269,
      side * -124,
    );
    spur(
      side * 269,
      side * -124,
      side * 252,
      side * -167,
      side * 290,
      side * -174,
      side * 190,
      side * -212,
    );
    spur(
      side * 240,
      side * -180,
      side * 233,
      side * -220,
      side * 130,
      side * -184,
      side * 80,
      side * -222,
    );
    spur(
      side * 48,
      side * 180,
      side * 63,
      side * 232,
      side * 157,
      side * 165,
      side * 206,
      side * 223,
    );
    spur(
      side * 48,
      side * -90,
      side * 42,
      side * -106,
      side * 45,
      side * -121,
      side * 12,
      side * -112,
    );
  }
  for (const [w, fill] of [
    [20, "#65573840"],
    [17, "#968569"],
    [14, "#635e55"],
  ] as const) {
    for (const x of avenues) {
      if (Math.abs(x) !== 48) rect(x - w / 2, -240, w, 480, fill);
      else if (x === -48)
        for (const z of [-240, 180]) rect(x - w / 2, z, w, 60, fill);
    }
    for (const z of streets) rect(-320, z - w / 2, 640, w, fill);
  }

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
  for (const z of streets)
    for (const x of [-336, ...avenues]) lane(x + 8, z, 80, 0);
  for (const x of avenues) {
    if (Math.abs(x) === 48) continue;
    for (const z of [-270, ...streets]) lane(x, z + 8, 74, Math.PI / 2);
  }
  // Two concrete helipads beyond the west and east walls.
  for (const side of [-1, 1]) {
    g.save();
    g.translate(276 * side, 45 * side);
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
      g.translate(avenues[col] + 48, streets[row] + 45);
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
    const x =
      avenues[Math.floor(rand() * avenues.length)] + 22 * (rand() - 0.5);
    const z = (rand() - 0.5) * 360;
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
  // Repair seams, loose aggregate, oil spills and dry runoff.
  for (let i = 0; i < 1600; i++) {
    let x = rand() * 500 - 250,
      z = rand() * 380 - 190,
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
  for (let i = 0; i < 2100; i++)
    stain(rand() * 510 - 255, rand() * 390 - 195, 0.4 + rand() * 4, 0.24, 0.55);
  for (let i = 0; i < 34000; i++) {
    const r = 0.12 + rand() * 0.48;
    rect(
      rand() * 560 - 280,
      rand() * 420 - 210,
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
  const values = [0];
  let delta = 6;
  for (let x = 0; x < 3900;) {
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
    const d = Math.max(Math.abs(x) - 295, Math.abs(z) - 210);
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
  const xs = axis(330),
    zs = axis(270);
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
      vec2 m = (vMapUv - 0.5) * vec2(640.0,480.0);
      float fleck = texture2D(aggregate,m/48.0).r - 0.5;
      float dust = texture2D(aggregate,m.yx/173.0).r - 0.5;
      float largeGrain = texture2D(aggregate,m/829.0).r - 0.5;
      float outer = smoothstep(0.91, 0.998, max(abs(m.x)/320.0, abs(m.y)/240.0));
      vec3 pavement = texture2D(map,vMapUv+(dust*0.00072 + fleck*0.00058)).rgb;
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
    4800,
  );
  const stone = batch("Rock scree", new THREE.DodecahedronGeometry(1, 0), 750);
  const bush = batch("Scrub", new THREE.IcosahedronGeometry(1, 0), 1800);
  const stoneColors = [0x75614f, 0x806951, 0x9e886f, 0x887968];
  const brushColors = [0x686240, 0x746e48, 0x554f37, 0x89764c];
  function nearPavement(x: number, z: number, margin: number) {
    return (
      Math.min(Math.abs(z), Math.abs(x + 48)) < 8 + margin ||
      (Math.abs(x) < 320 &&
        streets.some((r) => Math.abs(z - r) < 8 + margin)) ||
      (Math.abs(z) < 240 &&
        avenues.some((r) => Math.abs(x - r) < 8 + margin)) ||
      (Math.abs(z) < 90 + margin && Math.abs(Math.abs(x) - 276) < 17 + margin)
    );
  }
  for (let i = 0; i < 320; i++) {
    const x = (rand() - 0.5) * 1220,
      z = (rand() - 0.5) * 1020;
    if (Math.abs(x) < 265 && Math.abs(z) < 205) continue;
    const radius =
      0.5 + Math.min(8, Math.max(Math.abs(x) - 265, Math.abs(z) - 205) * 0.04);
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
    const x = (rand() - 0.5) * 620,
      z = (rand() - 0.5) * 470;
    if (Math.abs(x) < 250 && Math.abs(z) < 190) continue;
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
  for (const z of streets) {
    for (let i = 0; i < 10; i++) {
      const x = -216 + i * 48;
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
        if (i === 9) continue;
        for (let segment = 0; segment < 8; segment++) {
          for (let n = segment; n <= segment + 1; n++) {
            const t = n / 8;
            cables.push(x + t * 48, 8.66 - 5.8 * t * (1 - t), rear + s);
          }
        }
      }
    }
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
