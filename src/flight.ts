import * as T from "three";
import { weapons, type Target } from "./mission.ts";

export type Shot = {
  gun: number;
  start: T.Vector3;
  end: T.Vector3;
  position: T.Vector3;
  // Negative until the queued round leaves the launcher.
  elapsed: number;
  duration: number;
  lock?: Target;
  side: T.Vector3;
};

// Authored curves in game space. Wisp follows the selected game object's
// animation. Ember arcs above the sightline and lands on the original spot.
export function positionAt(s: Shot, t: number, out: T.Vector3) {
  out.lerpVectors(s.start, s.end, t);
  const arc = Math.sin(Math.PI * t);
  if (s.gun === 3) out.addScaledVector(s.side, arc * (11 - 23 * t));
  if (s.gun < 3) out.addScaledVector(s.side, arc * (5 + 2 * s.gun));
  out.y += arc * [13, 19, 27, 11, 26][s.gun];
  return out;
}

function model(heavy: boolean) {
  const group = new T.Group();
  const paint = new T.MeshStandardMaterial({
    color: heavy ? 0x5e6250 : 0xb7b6ac,
    metalness: 0.28,
    roughness: 0.48,
  });
  const black = new T.MeshStandardMaterial({ color: 0x35312b });
  const band = new T.MeshStandardMaterial({
    color: heavy ? 0xcd8240 : 0xb9a045,
    roughness: 0.8,
  });
  function part(geo: T.BufferGeometry, mat: T.Material, z: number) {
    const piece = new T.Mesh(geo, mat);
    piece.position.z = z;
    group.add(piece);
    return piece;
  }
  part(
    new T.CylinderGeometry(0.23, 0.25, 2.5, 12).rotateX(Math.PI / 2),
    paint,
    0,
  );
  part(new T.ConeGeometry(0.23, 0.84, 12).rotateX(Math.PI / 2), black, 1.67);
  part(
    new T.CylinderGeometry(0.26, 0.26, 0.23, 12).rotateX(Math.PI / 2),
    black,
    -1.15,
  );
  // Swept silhouette and a recessed nozzle for the close tracking shot.
  const stripe = new T.CylinderGeometry(0.243, 0.244, 0.09, 16).rotateX(
    Math.PI / 2,
  );
  for (const z of [0.77, 0.94]) part(stripe, band, z);
  const fin = new T.Shape();
  fin.moveTo(0.21, -0.37);
  fin.lineTo(heavy ? 0.74 : 0.61, -0.48);
  fin.lineTo(heavy ? 0.74 : 0.61, -0.23);
  fin.lineTo(0.22, 0.39);
  fin.closePath();
  const vane = new T.ExtrudeGeometry(fin, {
    depth: 0.027,
    bevelEnabled: false,
  }).rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    part(vane, paint, -0.83).rotation.z = a;
    const front = part(vane, black, 0.4);
    front.rotation.z = a;
    front.scale.set(0.74, 0.74, 0.5);
  }
  part(
    new T.CylinderGeometry(0.17, 0.21, 0.24, 16).rotateX(Math.PI / 2),
    black,
    -1.34,
  );
  const exhaust = new T.Group();
  exhaust.position.z = -1.45;
  for (let i = 0; i < 3; i++) {
    const length = [1.54, 2.38, 3.8][i];
    const plume = new T.Mesh(
      new T.CylinderGeometry(0.13 + i * 0.05, 0.009, length, 12).rotateX(
        Math.PI / 2,
      ),
      new T.MeshBasicMaterial({
        color: [0xfffad6, 0xffac50, 0xff7432][i],
        transparent: true,
        blending: T.AdditiveBlending,
        opacity: [0.97, 0.61, 0.25][i],
        depthWrite: false,
        fog: false,
      }),
    );
    plume.position.z = -length * 0.5;
    exhaust.add(plume);
  }
  group.add(exhaust);
  group.scale.setScalar(heavy ? 1.38 : 1);
  return { group, exhaust };
}

export class Flight {
  active: Shot[] = [];
  following = false;
  private missiles = [model(false), model(true)];
  private next = new T.Vector3();
  private trailPoint = new T.Vector3();
  private axis = new T.Vector3();
  private transform = new T.Object3D();
  private tail = new T.Vector3();
  private tint = new T.Color();
  // One draw for all curved streaks, including overlapping cannon bursts.
  private tracers = new T.InstancedMesh(
    new T.CylinderGeometry(0.18, 0.15, 1, 6).rotateX(Math.PI / 2),
    new T.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      fog: false,
    }),
    32 * 8,
  );
  muzzle = 0;
  private onLaunch?: (gun: number) => void;
  constructor(scene: T.Scene, onLaunch?: (gun: number) => void) {
    this.onLaunch = onLaunch;
    this.tracers.count = 0;
    this.tracers.frustumCulled = false;
    for (const m of this.missiles) m.group.visible = false;
    scene.add(this.tracers, ...this.missiles.map((m) => m.group));
  }
  launch(
    gun: number,
    camera: T.PerspectiveCamera,
    spot: T.Vector3,
    lock?: Target,
  ) {
    const side = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const cannon = gun < 3;
    const start = camera.position
      .clone()
      .addScaledVector(side, cannon ? -44 - gun * 7 : -12);
    start.y -= cannon ? 24 : 6;
    const w = weapons[gun];
    // Modest timing variation keeps near and far shots distinct.
    const stretch = cannon
      ? T.MathUtils.clamp(start.distanceTo(spot) / 310, 0.87, 1.3)
      : 1;
    const shot = {
      gun,
      start,
      position: start.clone(),
      end: spot.clone(),
      side,
      elapsed: -w.delay,
      duration: w.flight * stretch,
      lock: gun === 3 ? lock : undefined,
    };
    this.active.push(shot);
    if (!w.delay) this.release(shot);
  }
  private release(s: Shot) {
    this.muzzle = [0.09, 0.16, 0.28, 0.18, 0.32][s.gun];
    this.onLaunch?.(s.gun);
    if (s.gun >= 3) this.pose(s, 0);
  }
  private streak(s: Shot, t: number) {
    const d = this.transform;
    this.next.copy(s.position);
    for (let i = 0; i < 8; i++) {
      const u = Math.max(0, t - (i + 1) * 0.012);
      positionAt(s, u, this.tail);
      const size = (1.25 + s.gun * 0.48) * (1 - i / 9);
      d.position.lerpVectors(this.tail, this.next, 0.5);
      d.lookAt(this.next);
      d.scale.set(size, size, this.tail.distanceTo(this.next) * 1.03);
      d.updateMatrix();
      const slot = this.tracers.count++;
      this.tracers.setMatrixAt(slot, d.matrix);
      this.tracers.setColorAt(
        slot,
        this.tint
          .setRGB(1, 0.86 - i * 0.06, 0.58 - i * 0.06)
          .multiplyScalar((1 - i / 8) ** 2),
      );
      if (!u) break;
      this.next.copy(this.tail);
    }
  }
  private pose(s: Shot, t: number) {
    const { group, exhaust } = this.missiles[s.gun - 3];
    group.visible = t < 1;
    group.position.copy(s.position);
    group.lookAt(positionAt(s, t + 0.01, this.next));
    group.rotateZ(t * (s.gun === 4 ? 1.8 : 3.6));
    exhaust.scale.z =
      1 + 0.22 * Math.sin(138 * s.elapsed) + 0.1 * Math.cos(234 * s.elapsed);
  }
  step(
    dt: number,
    trail: (x: number, y: number, z: number, heavy: boolean) => void,
    impact: (s: Shot) => void,
  ) {
    this.muzzle *= Math.exp(-dt * 15);
    this.tracers.count = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i],
        life = s.duration;
      const prev = s.elapsed / life;
      s.elapsed += dt;
      if (s.elapsed < 0) continue;
      if (prev < 0) this.release(s);
      const t = Math.min(1, s.elapsed / life);
      if (s.lock?.hp) {
        s.end.x = s.lock.obj.x;
        s.end.z = s.lock.obj.z;
      }
      positionAt(s, t, s.position);
      if (s.gun >= 3) {
        this.pose(s, t);
        // Sample by path progress, so a dropped frame doesn't break the wake.
        for (
          let k = Math.floor(prev * 128) + 1;
          k <= Math.floor(t * 128);
          k++
        ) {
          const v = positionAt(s, (k - 1) / 128, this.trailPoint);
          trail(v.x, v.y, v.z, s.gun === 4);
        }
      } else if (t > 0 && t < 1) this.streak(s, t);
      if (t >= 1) {
        this.active.splice(i, 1);
        impact(s);
      }
    }
    if (this.tracers.count) {
      this.tracers.instanceMatrix.needsUpdate = true;
      this.tracers.instanceColor!.needsUpdate = true;
    }
  }
  chase(camera: T.PerspectiveCamera) {
    if (!this.following) return false;
    let s: Shot | undefined;
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (this.active[i].gun >= 3) {
        s = this.active[i];
        break;
      }
    }
    if (!s) return false;
    const t = s.elapsed / s.duration;
    positionAt(s, t + 0.015, this.next);
    this.axis.subVectors(this.next, s.position).normalize();
    // Swing clear of the plume, then lift away to keep the impact in frame.
    const lift = T.MathUtils.smoothstep(t, 0.68, 1);
    const heavy = s.gun === 4;
    const span = Math.sin(Math.PI * t);
    camera.position
      .copy(s.position)
      .addScaledVector(this.axis, -(heavy ? 12 : 10) - 6 * lift)
      .addScaledVector(s.side, (heavy ? -1 : 1) * (5.2 + span * 2.7));
    camera.position.y += 3.8 + lift * 6;
    camera.lookAt(
      this.next.copy(s.position).addScaledVector(this.axis, 3.4 + lift * 4),
    );
    camera.rotateZ((heavy ? -0.055 : 0.075) * span);
    camera.fov = 49 - 6 * span + lift * 7;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return true;
  }
}
