// North is negative Z. Local offsets use the same road pitch in every district.
export const regions = [
  { x: 0, z: 0, name: "CORE" },
  { x: -420, z: -300, name: "RIDGE" },
  { x: 420, z: -300, name: "RELAY" },
  { x: -420, z: 300, name: "STRIP" },
  { x: 420, z: 300, name: "BASIN" },
];
export const bounds = { x: 650, z: 470 };
export const mapScale = 0.31;

// Original block index -> region, lane, side of the main road.
const layout = [
  [
    [1, -1, -1],
    [1, 1, -1],
    [1, 0, 1],
    [2, 0, -1],
    [2, 1, 1],
  ],
  [
    [1, -1, 1],
    [0, -1, -1],
    [0, 0, -1],
    [0, 1, -1],
    [2, -1, -1],
  ],
  [
    [3, -1, 1],
    [3, 0, -1],
    [0, 0, 1],
    [4, 1, -1],
    [2, 0, 1],
  ],
  [
    [3, -1, -1],
    [3, 1, 1],
    [4, -1, 1],
    [4, 0, -1],
    [4, 1, 1],
  ],
];
export function blockCenter(col: number, row: number) {
  const [id, lane, side] = layout[row][col];
  const region = regions[id];
  return { x: region.x + lane * 96, z: region.z + side * 45 };
}

export const width = 1440,
  depth = 1080;
export const avenues = [-240, -144, -48, 48, 144, 240];
export const streets = [-180, -90, 0, 90, 180];

// Split the roads at each junction so lane markings stop before crossing traffic.
export const roads: [number, number, number, number][] = [];
function road(x: number, z: number, vertical: boolean, stops: number[]) {
  for (let i = 1; i < stops.length; i++) {
    const start = stops[i - 1],
      span = stops[i] - start;
    roads.push(vertical ? [x, z + start, 0, span] : [x + start, z, span, 0]);
  }
}
for (const z of streets)
  road(
    0,
    z,
    false,
    z === 0 ? [-width / 2, -564, ...avenues, 564, width / 2] : avenues,
  );
for (const x of avenues) {
  if (x !== 48)
    road(x, 0, true, x === -48 ? [-depth / 2, ...streets, depth / 2] : streets);
}
for (const side of [-1, 1])
  road(side * 564, 0, true, [-390, -300, -210, 0, 210, 300, 390]);
for (const { x, z } of regions.slice(1)) {
  for (const offset of [-90, 0, 90])
    road(x, z + offset, false, [-144, -48, 48, 144]);
  road(x - Math.sign(x) * 144, z, true, [-90, 0, 90]);
}

// Secondary clearings beside perimeter tracks, one per populated block.
// These are deliberately independent of the building and parking grid.
export const clearings = [
  [
    [-512, -417],
    [-311, -416],
    [-461, -145],
    [343, -425],
    [523, -175],
  ],
  [
    [-605, -252],
    [-194, -132],
    [12, -151],
    [192, -127],
    [214, -310],
  ],
  [
    [-602, 310],
    [-327, 162],
    [193, 139],
    [485, 151],
    [608, -331],
  ],
  [
    [-513, 165],
    [-199, 308],
    [195, 329],
    [374, 430],
    [591, 390],
  ],
];
