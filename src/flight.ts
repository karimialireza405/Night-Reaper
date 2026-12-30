import * as T from "three";
import { weapons, type Target } from "./mission.ts";

export type Shot = {
  gun: number;
  start: T.Vector3;
  end: T.Vector3;
  position: T.Vector3;
  elapsed: number;
  lock?: Target;
  side: T.Vector3;
};

// Authored curves in game space. Wisp follows the selected game object's
// animation. Ember arcs above the sightline and lands on the original spot.
export function positionAt(s: Shot, t: number, out: T.Vector3) {
  out.lerpVectors(s.start, s.end, t);
  const arc = Math.sin(Math.PI * t);
  if (s.gun === 3) out.addScaledVector(s.side, arc * (11 - 23 * t));
  out.y += arc * [0, 0.5, 2, 11, 26][s.gun];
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
  const hot = new T.MeshBasicMaterial({ color: 0xffe8a7 });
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
  for (let i = 0; i < 2; i++) {
    part(new T.BoxGeometry(1.13, 0.052, 0.5), paint, -0.85).rotation.z =
      (i * Math.PI) / 2;
    part(new T.BoxGeometry(0.78, 0.041, 0.19), black, 0.61).rotation.z =
      (i * Math.PI) / 2;
  }
  part(new T.ConeGeometry(0.196, 1.9, 10).rotateX(-Math.PI / 2), hot, -2.14);
  group.scale.setScalar(heavy ? 1.38 : 1);
  return group;
}

export class Flight {
  active: Shot[] = [];
  following = false;
  private missiles = [model(false), model(true)];
  private next = new T.Vector3();
  private trailPoint = new T.Vector3();
  private axis = new T.Vector3();
  private transform = new T.Object3D();
  private tracers = new T.InstancedMesh(
    new T.CylinderGeometry(0.14, 0.02, 1, 6).rotateX(Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xffeabe }),
    16,
  );
  muzzle = 0;
  constructor(scene: T.Scene) {
    this.tracers.count = 0;
    this.tracers.frustumCulled = false;
    for (const m of this.missiles) m.visible = false;
    scene.add(this.tracers, ...this.missiles);
  }
  launch(
    gun: number,
    camera: T.PerspectiveCamera,
    spot: T.Vector3,
    lock?: Target,
  ) {
    const side = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const start = camera.position.clone().addScaledVector(side, -12);
    start.y -= 6;
    this.muzzle = [0.09, 0.16, 0.28, 0.18, 0.32][gun];
    this.active.push({
      gun,
      start,
      position: start.clone(),
      end: spot.clone(),
      side,
      elapsed: 0,
      lock: gun === 3 ? lock : undefined,
    });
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
        life = weapons[s.gun].flight;
      const prev = s.elapsed / life;
      s.elapsed += dt;
      const t = Math.min(1, s.elapsed / life);
      if (s.lock?.hp) {
        s.end.x = s.lock.obj.x;
        s.end.z = s.lock.obj.z;
      }
      positionAt(s, t, s.position);
      if (s.gun >= 3) {
        const m = this.missiles[s.gun - 3];
        m.visible = t < 1;
        m.position.copy(s.position);
        m.lookAt(positionAt(s, t + 0.01, this.next));
        // Sample by path progress, so a dropped frame doesn't break the wake.
        for (
          let k = Math.floor(prev * 128) + 1;
          k <= Math.floor(t * 128);
          k++
        ) {
          const v = positionAt(s, (k - 1) / 128, this.trailPoint);
          trail(v.x, v.y, v.z, s.gun === 4);
        }
      } else if (t < 1) {
        const d = this.transform;
        this.axis.subVectors(s.end, s.start).normalize();
        const length = 8 + s.gun * 3;
        d.position.copy(s.position).addScaledVector(this.axis, -length * 0.5);
        d.lookAt(s.position);
        d.scale.set(1 + s.gun * 0.55, 1 + s.gun * 0.55, length);
        d.updateMatrix();
        this.tracers.setMatrixAt(this.tracers.count++, d.matrix);
      }
      if (t >= 1) {
        this.active.splice(i, 1);
        impact(s);
      }
    }
    if (this.tracers.count) this.tracers.instanceMatrix.needsUpdate = true;
  }
  chase(camera: T.PerspectiveCamera) {
    if (!this.following) return false;
    const s = this.active
      .slice()
      .reverse()
      .find((s) => s.gun >= 3);
    if (!s) return false;
    const t = s.elapsed / weapons[s.gun].flight;
    positionAt(s, t + 0.015, this.next);
    this.axis.subVectors(this.next, s.position).normalize();
    camera.position
      .copy(s.position)
      .addScaledVector(this.axis, -16)
      .addScaledVector(s.side, 4);
    camera.position.y += 5;
    camera.lookAt(this.next.addScaledVector(this.axis, 8));
    camera.fov = 52;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return true;
  }
}
