import { blockCenter, regions } from "./regions.ts";
// Service buildings use the existing perimeter batch and cable draw call.
type Box = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  tint: number,
  yaw?: number,
  pitch?: number,
  roll?: number,
) => void;

export function outpost(box: Box, wires: number[], rand: () => number) {
  function local(x: number, z: number, yaw: number) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw);
    return (
      u: number,
      y: number,
      v: number,
      w: number,
      h: number,
      d: number,
      tint: number,
      pitch = 0,
      roll = 0,
    ) =>
      box(
        x + c * u + s * v,
        y,
        z - s * u + c * v,
        w,
        h,
        d,
        tint,
        yaw,
        pitch,
        roll,
      );
  }
  const steel = 0x46463f,
    zinc = 0xada691,
    shade = 0x292925;
  const colors = [0x7f4734, 0x59604a, 0x435f61, 0x916a45, 0x747767, 0x786a4c];
  function container(x: number, z: number, angle: number, level: number) {
    const p = local(x, z, angle);
    const tint = colors[Math.floor(rand() * colors.length)],
      y = level * 2.52;
    p(0, y + 1.26, 0, 6.08, 2.44, 2.38, tint);
    for (const side of [-1, 1]) {
      p(0, y + 2.46, side * 1.17, 6.18, 0.12, 0.12, steel);
      p(0, y + 0.11, side * 1.17, 6.18, 0.15, 0.13, steel);
      p(side * 3.06, y + 1.25, side * 1.15, 0.12, 2.5, 0.15, steel);
      p(side * 3.06, y + 1.25, -side * 1.15, 0.12, 2.5, 0.15, steel);
      for (let j = 0; j < 10; j++)
        p(-2.7 + j * 0.6, y + 1.26, side * 1.21, 0.17, 2.22, 0.07, tint);
      p(side * 2.67, y + 1.98, side * 1.27, 0.39, 0.32, 0.03, zinc);
      p(3.08, y + 1.26, side * 0.54, 0.06, 2.23, 0.08, zinc);
    }
    for (let i = 0; i < 8; i++)
      p(-2.65 + i * 0.75, y + 2.49, 0, 0.19, 0.05, 2.16, tint);
  }

  // Rear service margins are clear of the mobile yards. Alternate stacks,
  // isolated units and a handful of angled trailers alongside the warehouses.
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 5; i++) {
      const { x, z } = blockCenter(i, j);
      if ((i + j * 3) % 4 !== 2) {
        const offset = rand() * 40 - 20;
        const count = 1 + Math.floor(rand() * 3);
        for (let n = 0; n < count; n++) {
          const yaw = (rand() - 0.5) * 0.11;
          const u = x + offset + (n - (count - 1) * 0.5) * 6.8;
          container(u, z - 33.3, yaw, 0);
          if (n === 0 && rand() < 0.49) container(u, z - 33.3, yaw, 1);
        }
      }
      if (rand() < 0.43) {
        const b = local(x + (rand() - 0.5) * 39, z + 3.46, 0);
        b(0, 0.35, 0, 2.66, 0.68, 1.48, steel);
        b(0, 0.95, 0, 2.51, 0.85, 1.35, 0x79735c);
        b(0, 1.42, 0, 2.66, 0.18, 1.48, zinc);
        for (let n = 0; n < 6; n++)
          b(-0.52 + n * 0.21, 0.98, 0.69, 0.083, 0.51, 0.06, shade);
        b(-1.04, 1.9, -0.35, 0.2, 1.19, 0.18, steel);
      }
    }
  // Freight apron between Strip's southern taxiway and the hangars.
  const strip = regions[3];
  for (let i = 0; i < 7; i++)
    container(
      strip.x - 23 + i * 7,
      strip.z + 27 + rand() * 3,
      rand() * 0.06,
      0,
    );

  // The relay field has sloped solar collectors joined by pale mounting rails.
  const relay = regions[2];
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 4; j++) {
      const panel = local(relay.x - 126 + i * 10, relay.z + 24 + j * 14, 0);
      panel(0, 1.3, 0, 0.4, 2.6, 0.4, steel);
      panel(0, 2.58, 0, 9, 0.22, 6, 0x35464b, 0.37);
      for (const dx of [-4.45, -1.5, 1.5, 4.45])
        panel(dx, 2.7, 0.05, 0.083, 0.086, 6.03, zinc, 0.37);
      panel(0, 2.7, 0.05, 9, 0.086, 0.093, zinc, 0.37);
    }
  for (const side of [-1, 1]) {
    for (let k = -190; k <= 190; k += 20) {
      const x = strip.x + k,
        z = strip.z + 133 + side * 12.7;
      box(x, 0.33, z, 0.18, 0.66, 0.18, steel);
      box(x, 0.74, z, 0.38, 0.2, 0.38, 0xc0caca);
    }
  }

  function sentry(x: number, z: number, angle: number) {
    const p = local(x, z, angle);
    const tint = rand() < 0.5 ? 0x88816a : 0x9d926e;
    p(0, 0.16, 0, 4.24, 0.32, 4.24, 0x6a655b);
    p(0, 6.42, 0, 4.64, 0.35, 4.64, steel);
    p(0, 6.99, 0, 3.8, 1.02, 3.8, tint);
    p(0, 7.99, 0, 3.65, 1, 3.65, 0x2d393b);
    p(0, 8.63, 0, 4.48, 0.23, 4.48, tint);
    p(0, 8.88, 0, 4.76, 0.25, 4.76, steel);
    p(-1.51, 10.05, -1.62, 0.08, 2.19, 0.08, shade);
    for (const side of [-1, 1]) {
      for (const cross of [-1, 1]) {
        p(side * 1.71, 3.37, cross * 1.71, 0.26, 6.2, 0.26, steel);
        p(side * 1.8, 7.99, cross * 1.8, 0.2, 1.14, 0.2, steel);
        p(side * 1.74, 3.34, 0, 0.14, 6.82, 0.14, tint, cross * 0.49);
        p(0, 3.34, side * 1.74, 0.14, 6.82, 0.14, tint, 0, cross * 0.49);
      }
      p(0, 7.99, side * 1.84, 0.12, 1.14, 0.15, steel);
      p(side * 1.84, 7.99, 0, 0.15, 1.14, 0.12, steel);
      p(side * 1.68, 8.23, 2.17, 0.54, 0.39, 0.42, steel, -0.52);
      p(side * 1.68, 8.14, 2.38, 0.46, 0.32, 0.046, 0xe0d7b6, -0.52);
    }
  }
  for (const s of [-1, 1]) {
    for (const z of [-170, -78, 14, 171]) sentry(s * 252, z, (s * Math.PI) / 2);
    for (const x of [-158, 62]) sentry(x, s * 191, s < 0 ? Math.PI : 0);
  }
  for (const { x, z } of regions.slice(1)) {
    const side = Math.sign(x);
    sentry(x + side * 157, z - 17, (side * Math.PI) / 2);
    sentry(x - side * 157, z + 17, (-side * Math.PI) / 2);
  }

  function barrier(x: number, z: number, yaw: number) {
    const p = local(x, z, yaw);
    p(0, 0.25, 0, 3.72, 0.5, 0.75, 0x857f6d);
    p(0, 0.74, 0, 3.68, 0.64, 0.36, 0xb0a892);
    for (const side of [-1, 1]) {
      p(side * 1.24, 1.075, 0, 0.39, 0.05, 0.38, 0xc0a351);
      p(side * 1.24, 0.77, 0, 0.4, 0.6, 0.38, steel, 0, 0.35);
    }
  }
  for (const sign of [-1, 1]) {
    for (const z of [-90, 0, 90])
      for (const offset of [-1, 1])
        barrier(252 * sign, z + 7.61 * offset, rand() * 0.11);
    for (const x of [-240, -144, -48, 48, 144, 240])
      for (const offset of [-1, 1])
        barrier(x + 7.8 * offset, 191 * sign, Math.PI * 0.5 + rand() * 0.09);
    for (const x of [-96, 0, 96])
      for (const delta of [-2, 2])
        barrier(x + delta + sign * 13, 10, sign * 0.08);
  }

  // Stitched canvas roofs with an open end and exposed support rods.
  function shelter(x: number, z: number, yaw: number) {
    const p = local(x, z, yaw);
    const canvas = rand() < 0.6 ? 0x75754f : 0x968357;
    p(0, 0.09, 0, 10.5, 0.18, 6.1, 0x726249);
    p(0, 3.85, 0, 10.6, 0.12, 0.14, steel);
    for (const side of [-1, 1]) {
      p(0, 1.17, side * 2.93, 10.26, 2.15, 0.12, canvas);
      p(0, 3, side * 1.52, 10.54, 0.14, 3.51, canvas, side * 0.51);
      p(side * 5.05, 1.17, 0, 0.18, 2.16, 5.91, canvas);
      for (let k = 0; k < 6; k++)
        p(side * 5.05, 2.34 + 0.25 * k, 0, 0.15, 0.28, 5.42 - 0.9 * k, canvas);
      for (let n = -2; n <= 2; n++) {
        p(n * 2.48, 3.09, side * 1.53, 0.1, 0.11, 3.54, steel, side * 0.51);
        p(n * 2.48, 1.12, side * 3.04, 0.1, 2.24, 0.1, steel);
      }
    }
    p(5.17, 1.14, 0, 0.1, 2, 2.52, shade);
    p(-3.87, 3.99, 0.85, 0.21, 1.73, 0.21, steel);
  }
  const basin = regions[4];
  for (let i = 0; i < 5; i++)
    shelter(
      basin.x - 125 + i * 15,
      basin.z - 56 + rand() * 4,
      (rand() - 0.5) * 0.18,
    );
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      shelter(s * (101 + i * 13), s * 204.9, (rand() - 0.5) * 0.19);
      shelter(s * (90 + i * 14), 46 + rand() * 3, (rand() - 0.5) * 0.24);
    }
    // Wire over the perimeter walls, with breaks at each vehicle gate.
    for (let i = -2; i <= 2; i++) {
      const x = i * 96,
        z = s * 197;
      for (let j = -40; j <= 40; j += 10)
        box(x + j, 2.51, z, 0.078, 0.75, 0.078, steel);
      for (const y of [2.46, 2.82]) wires.push(x - 40, y, z, x + 40, y, z);
    }
    for (let i = 0; i < 4; i++) {
      const x = s * 257,
        z = (i - 1.5) * 90;
      for (let j = -37; j <= 37; j += 9.25)
        box(x, 2.51, z + j, 0.078, 0.75, 0.078, steel);
      for (const y of [2.46, 2.82]) wires.push(x, y, z - 37, x, y, z + 37);
    }
  }
}
