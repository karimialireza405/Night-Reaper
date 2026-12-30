import * as THREE from "three";

type Random = () => number;
type Position = [number, number];
const tau = Math.PI * 2;

// A tapered rib and paired leaflets. Varying both spacing and reach breaks
// the uniform outline of a solid ribbon at intermediate zoom levels.
function pinnateLeaf(rand: Random) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const g = canvas.getContext("2d")!;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 50; i++) {
      const t = i / 50;
      const x = 48 + t * 451 + rand() * 3;
      const width =
        (0.24 + Math.sin(Math.PI * t) * 0.72) * (0.76 + rand() * 0.28);
      const reach = side * 95 * width;
      const advance = width * (36 + rand() * 54);
      const tone = Math.floor(136 + rand() * 110);
      g.beginPath();
      g.moveTo(x - 3, 96);
      g.quadraticCurveTo(
        x + advance * 0.28,
        96 + reach * 0.75,
        x + advance,
        96 + reach,
      );
      g.quadraticCurveTo(
        x + advance * 0.44 + 13,
        96 + reach * 0.75,
        x + 14,
        96,
      );
      g.closePath();
      g.fillStyle = "rgb(" + tone + "," + tone + "," + (tone - 25) + ")";
      g.fill();
      g.beginPath();
      g.moveTo(x + 4, 96);
      g.quadraticCurveTo(
        x + advance * 0.39 + 5,
        96 + reach * 0.77,
        x + advance,
        96 + reach,
      );
      g.strokeStyle = "#feffd866";
      g.lineWidth = 1.6;
      g.stroke();
    }
  }
  g.beginPath();
  g.moveTo(0, 89);
  g.lineTo(512, 96);
  g.lineTo(0, 103);
  g.fillStyle = "#efe2b1";
  g.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 4;
  return map;
}

// Staggered old leaf bases wrap around the curved trunk in rough scales.
function bark(rand: Random) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#42342a";
  g.fillRect(0, 0, 256, 256);
  for (let j = -1; j < 9; j++)
    for (let i = -1; i <= 8; i++) {
      const x = 32 * i + (j % 2) * 16,
        y = j * 32;
      const light = 38 + rand() * 16;
      g.fillStyle = "hsl(32 28% " + light + "%)";
      g.beginPath();
      g.moveTo(x - 15, y);
      g.lineTo(x, y - 18);
      g.lineTo(x + 15, y);
      g.lineTo(x, y + 21);
      g.fill();
      g.beginPath();
      g.moveTo(x - 14, y);
      g.lineTo(x, y + 21);
      g.lineTo(x + 15, y);
      g.fillStyle = "#39200c75";
      g.fill();
    }
  const map = new THREE.CanvasTexture(c);
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function trunk() {
  const profile = [
    [-0.14, 0.42],
    [0.4, 0.34],
    [1.6, 0.27],
    [4, 0.23],
    [6, 0.22],
    [8, 0.235],
    [9, 0.3],
    [9.8, 0.52],
    [10.28, 0.37],
    [10.5, 0.1],
  ];
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const [j, [y, r]] of profile.entries()) {
    const bend = Math.sin(y * 0.19) * 0.76;
    for (let i = 0; i <= 8; i++) {
      const n = vertices.length / 3,
        a = (tau * i) / 8;
      vertices.push(bend + r * Math.cos(a), y, r * Math.sin(a));
      uv.push(i / 8, y * 0.6);
      if (i * j) indices.push(n - 10, n - 1, n, n - 10, n, n - 9);
    }
  }
  return geometry(vertices, uv, indices);
}

function geometry(vertices: number[], uv: number[], indices: number[]) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function crown(rand: Random) {
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  const stages = [
    // fronds, horizontal reach, initial rise, final height, spread, tint
    [6, 2.1, 0.12, -2.62, 0.73, 0x947046],
    [10, 4.7, 1.96, -1.47, 0.96, 0x677137],
    [9, 4.18, 3.8, 0.24, 0.89, 0x779144],
    [7, 3.08, 4.85, 1.85, 0.78, 0x8eaa4c],
    [3, 1.54, 4.8, 3.19, 0.58, 0xb7bd54],
  ];
  for (const [
    layer,
    [count, length, rise, drop, width, tint],
  ] of stages.entries()) {
    for (let leaf = 0; leaf < count; leaf++) {
      const a = layer * 2.39 + (tau * leaf) / count + rand() * 0.37;
      const lengthScale = 0.83 + rand() * 0.29;
      const twist = rand() - 0.5;
      const shade = new THREE.Color(tint).multiplyScalar(0.69 + rand() * 0.65);
      const lift = drop + rand() - 0.5;
      const height = 9.76 + layer * 0.18;
      for (let j = 0; j <= 6; j++) {
        const t = j / 6;
        const reach = t * length * lengthScale;
        const y = height + rise * t * (1 - t) + lift * t * t;
        const angle = a + twist * t * 0.52;
        for (const s of [-1, 0, 1]) {
          const n = vertices.length / 3;
          const cross = width * s;
          vertices.push(
            0.72 + reach * Math.cos(angle) - cross * Math.sin(angle),
            y - Math.abs(cross) * (0.48 - t * 0.25) + twist * t * cross,
            reach * Math.sin(angle) + cross * Math.cos(angle),
          );
          uv.push(t, (s + 1) / 2);
          const light = (0.44 + Math.min(0.62, t * 1.6)) * (s < 0 ? 0.91 : 1);
          colors.push(shade.r * light, shade.g * light, shade.b * light);
          if (j && s > -1) indices.push(n - 4, n - 3, n, n - 4, n, n - 1);
        }
      }
    }
  }
  const geo = geometry(vertices, uv, indices);
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function contact() {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d")!;
  const shade = g.createRadialGradient(48, 48, 1, 48, 48, 47);
  shade.addColorStop(0, "#1c1309de");
  shade.addColorStop(0.21, "#1c13096b");
  shade.addColorStop(0.48, "#1c130940");
  shade.addColorStop(1, "#1c130900");
  g.fillStyle = shade;
  g.fillRect(0, 0, 96, 96);
  return new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(c),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
}

export function palms(scene: THREE.Scene) {
  let seed = 18579;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const positions: Position[] = [];
  // Narrow shoulders between the compound yards and the roads.
  for (const [x, z, count] of [
    [-153.3, -158, 2],
    [-38.7, -143, 2],
    [134.7, -154, 3],
    [-134.7, -54, 2],
    [-57.3, -63, 3],
    [38.7, -47, 2],
    [57.3, -63, 2],
    [153.3, -58, 2],
    [-153.3, 36, 2],
    [-38.7, 24, 3],
    [57.3, 46, 2],
    [134.7, 19, 3],
    [-134.7, 114, 3],
    [38.7, 133, 2],
    [153.3, 111, 2],
  ]) {
    for (let i = 0; i < count; i++)
      positions.push([x + (rand() - 0.5) * 0.8, z + i * 8 + rand() * 2]);
  }
  // Small scattered groves beyond the perimeter wall.
  for (const side of [-1, 1]) {
    for (const z of [-135, -45, 45, 135]) {
      for (let j = 0; j < 3; j++)
        positions.push([
          side * (260 + rand() * 8),
          z + (j - 1) * 8 + rand() * 3,
        ]);
    }
    for (const x of [-192, 0, 192]) {
      for (let j = 0; j < 3; j++)
        positions.push([
          x + (j - 1) * 9 + rand() * 4,
          side * (201 + rand() * 7),
        ]);
    }
  }

  // Sparse young offshoots on the irrigation cuts. Keep the existing palm
  // sequence ahead of the additional groves in the vertex batches.
  const legacyCount = positions.length;
  for (const [x, z, count] of [
    [-38, -30, 3],
    [38, -27, 3],
    [57, 19, 3],
    [-133, 30, 3],
    [156, -141, 2],
    [-38, 114, 2],
    [155, 56, 2],
    [-227, 202, 4],
    [214, -204, 4],
  ]) {
    for (let i = 0; i < count; i++)
      positions.push(
        Math.abs(z) > 198
          ? [x + i * 4.2, z + Math.sin(i * 2) * 2]
          : [x + Math.sin(i * 2.7), z + i * 4.35],
      );
  }
  const stems = new THREE.InstancedMesh(
    trunk(),
    new THREE.MeshLambertMaterial({ map: bark(rand) }),
    positions.length,
  );
  const leaves = new THREE.InstancedMesh(
    crown(rand),
    new THREE.MeshLambertMaterial({
      map: pinnateLeaf(rand),
      vertexColors: true,
      side: THREE.DoubleSide,
      alphaTest: 0.39,
      alphaToCoverage: true,
    }),
    positions.length,
  );
  const bases = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(6.7, 6.7).rotateX(-Math.PI / 2),
    contact(),
    positions.length,
  );
  const tree = new THREE.Object3D();
  positions.forEach(([x, z], i) => {
    const girth = 0.76 + rand() * 0.35;
    const height = (i < legacyCount ? 1 : 0.64) * (0.66 + rand() * 0.63);
    tree.position.set(x, 0, z);
    tree.scale.set(girth, height, girth);
    tree.rotation.y = rand() * tau;
    tree.updateMatrix();
    stems.setMatrixAt(i, tree.matrix);
    leaves.setMatrixAt(i, tree.matrix);
    leaves.setColorAt(
      i,
      new THREE.Color(1, 0.84 + rand() * 0.32, 0.8 + rand() * 0.23),
    );
    tree.position.y = 0.018;
    tree.updateMatrix();
    bases.setMatrixAt(i, tree.matrix);
  });
  stems.name = "Date palm trunks";
  leaves.name = "Date palm crowns";
  bases.name = "Date palm contact shadows";
  // Bend frond tips with the same wind clock that drives cloud shadow drift.
  const wind = scene.userData.conditions ?? { value: new THREE.Vector2() };
  leaves.material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind;
    shader.vertexShader =
      "uniform vec2 wind;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      vec2 locationXZ=instanceMatrix[3].xz;
      float gustPhase=wind.x*1.72-dot(locationXZ,vec2(.13,-.05));
      float gust=sin(gustPhase)+.37*sin(gustPhase*2.9+position.z);
      float bend=uv.x*uv.x;
      transformed += vec3(.155,-.12,.06)*bend*gust;`,
      );
  };
  leaves.castShadow = stems.castShadow = true;
  leaves.receiveShadow = stems.receiveShadow = true;
  scene.add(stems, leaves, bases);

  // Compact the shared instance buffers only when a tree enters/leaves
  // the view. Shadow refreshes need the full stand, including offscreen trees.
  const frustum = new THREE.Frustum(),
    vp = new THREE.Matrix4();
  const bounds = new THREE.Sphere(new THREE.Vector3(), 12);
  const matrices = stems.instanceMatrix.array.slice();
  const colors = leaves.instanceColor!.array.slice();
  const visible = new Int16Array(positions.length).fill(-1);
  for (const mesh of [stems, leaves]) {
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  return (camera: THREE.Camera, shadowPass: boolean) => {
    frustum.setFromProjectionMatrix(
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    let count = 0,
      dirty = false;
    for (let i = 0; i < positions.length; i++) {
      const [x, z] = positions[i];
      bounds.center.set(x, 8, z);
      if (!shadowPass && !frustum.intersectsSphere(bounds)) continue;
      if (visible[count] !== i) {
        visible[count] = i;
        dirty = true;
        const transform = matrices.subarray(i * 16, i * 16 + 16);
        stems.instanceMatrix.array.set(transform, count * 16);
        leaves.instanceMatrix.array.set(transform, count * 16);
        leaves.instanceColor!.array.set(
          colors.subarray(i * 3, i * 3 + 3),
          count * 3,
        );
      }
      count++;
    }
    stems.count = leaves.count = count;
    if (dirty)
      stems.instanceMatrix.needsUpdate =
        leaves.instanceMatrix.needsUpdate =
        leaves.instanceColor!.needsUpdate =
          true;
  };
}
