import { mapScale, regions, roads } from "./regions";
import { Vector3, type PerspectiveCamera } from "three";
import { Mission, weapons, armorGoal } from "./mission";
import { modes } from "./sensor";
export const el = (id: string) => document.getElementById(id)!;
const gold = "#ffc454",
  white = "#eff6fa";
const pad = (n: number, d = 2) => String(n).padStart(d, "0");
function write(node: Element, value: string) {
  if (node.textContent !== value) node.textContent = value;
}
const shell = (i: number) =>
  i > 2
    ? `<svg viewBox="0 0 84 24" aria-hidden="true"><path d="M1 1L17 7H65L83 12 65 17H17L1 23 5 12Z"/><path fill="#14191c" d="M15 13H64L60 16H15ZM54 7H58V17H54Z"/></svg>`
    : `<svg viewBox="0 0 84 24" aria-hidden="true">
<g transform="translate(0 ${[5, 3, 1][i]}) scale(1 ${[0.58, 0.75, 0.93][i]})">
<path d="M1 1h3v20H1zM6 2h36l7 3v12l-7 3H6zM51 5h4v12h-4zM57 5h8q9 1 18 6-9 5-18 6h-8Z"/>
<path fill="#14191c" opacity=".8" d="M8 6h29v1H8zM8 14h35v3H8zM60 13h14l-8 2h-6Z"/>
</g></svg>`;
export class Hud {
  canvas = el("overlay") as HTMLCanvasElement;
  ctx = this.canvas.getContext("2d")!;
  map = el("map").querySelector("canvas")!.getContext("2d")!;
  buttons = weapons.map((w, i) => {
    const b = document.createElement("button");
    b.className = "gun";
    b.innerHTML = `<div><kbd>${i + 1}</kbd>${shell(i)}</div><div class="ammo"><span><b>${w.name}</b> <small>${i === 3 ? "MSL" : i === 4 ? "RKT" : "MM"}</small></span><em></em></div><i></i>`;
    b.title =
      "Select " + w.name + (i < 3 ? "mm" : "") + " • Press again to reload";
    el("guns").append(b);
    return { b, ammo: b.querySelector("em")!, bar: b.querySelector("i")! };
  });
  hitTime = 0;
  classic = false;
  classicOptics(x: number, y: number, bearing: number, pitch: number) {
    const c = this.ctx;
    const radius = Math.min(innerWidth * 0.235, innerHeight * 0.32);
    c.save();
    c.strokeStyle = "rgba(255,255,255,.82)";
    c.fillStyle = white;
    c.shadowColor = "#0009";
    c.shadowBlur = 2;
    c.lineWidth = 1;
    c.translate(Math.round(x) + 0.5, Math.round(y) + 0.5);
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(9, 0);
      c.lineTo(radius * 0.81, 0);
      c.moveTo(radius * 0.86, 0);
      c.lineTo(radius, 0);
      for (let j = 1; j <= 8; j++) {
        const d = (radius * j) / 8;
        const tick = j % 4 === 0 ? 6 : j % 2 === 0 ? 3.5 : 1.75;
        c.moveTo(d, -tick);
        c.lineTo(d, tick);
      }
      const inset = radius * 0.36;
      c.moveTo(inset - 9, inset);
      c.lineTo(inset, inset);
      c.lineTo(inset, inset - 9);
      c.stroke();
      c.rotate(Math.PI / 2);
    }
    c.fillRect(-1, -1, 2, 2);
    c.restore();

    const compact = innerWidth < 720;
    c.save();
    c.font = '12px "IBM Plex Mono"';
    c.textAlign = "center";
    c.fillStyle = white;
    c.shadowColor = "#000e";
    c.shadowBlur = 3;
    // A rotating north cue and camera tilt indicator, independent of aim.
    if (innerHeight > 500 || compact) {
      c.save();
      const cx = innerWidth - (compact ? 72 : Math.max(130, innerWidth * 0.16));
      const cy =
        compact && innerHeight < 500 ? innerHeight * 0.56 : innerHeight - 132;
      c.translate(cx, cy);
      c.strokeStyle = "rgba(255,255,255,.72)";
      c.lineWidth = 1;
      c.beginPath();
      c.arc(0, 0, 18, 0, Math.PI * 2);
      c.moveTo(-33, -23);
      c.lineTo(-33, 23);
      for (let j = -2; j <= 2; j++) {
        c.moveTo(-36, j * 10);
        c.lineTo(-30, j * 10);
      }
      c.stroke();
      c.fillRect(-38, Math.min(21, Math.max(-21, (pitch - 45) * 0.5)), 10, 2);
      const north = (-bearing * Math.PI) / 180;
      const nx = Math.sin(north),
        ny = -Math.cos(north);
      c.fillRect(nx * 18 - 1.5, ny * 18 - 1.5, 3, 3);
      c.fillText("N", nx * 26, ny * 26 + 4);
      c.fillRect(-1, -1, 2, 2);
      const value = compact
        ? Math.round(bearing + 360) % 360
        : Math.round(pitch);
      c.fillText(
        (compact ? "" : "EL ") + pad(value, compact ? 3 : 2) + "°",
        -8,
        45,
      );
      c.restore();
    }
    if (compact) {
      c.restore();
      return;
    }
    c.translate(innerWidth * 0.5, 36);
    c.fillText(pad(Math.round(bearing + 360) % 360, 3) + "°", 0, -2);
    for (let i = Math.floor(bearing) - 17; i <= bearing + 17; i++) {
      const u = (i - bearing) * 6.5;
      const deg = (i + 360) % 360;
      c.globalAlpha = Math.min(
        0.87,
        Math.max(0, (17 - Math.abs(i - bearing)) * 0.21),
      );
      c.fillRect(Math.round(u), 5, 1, i % 5 === 0 ? 8 : 3);
      if (i % 10 === 0 && Math.abs(u) > 28)
        c.fillText(["N", "E", "S", "W"][deg / 90] ?? pad(deg, 3), u, -2);
    }
    c.globalAlpha = 1;
    c.beginPath();
    c.moveTo(-4, 19);
    c.lineTo(0, 13);
    c.lineTo(4, 19);
    c.fill();
    c.restore();
  }
  resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  hit(n: number, t: number) {
    this.hitTime = t + 0.42;
    el("hit").textContent = n ? "+" + n : "";
  }
  compass(bearing: number) {
    const c = this.ctx;
    const width = Math.min(450, innerWidth - 550);
    if (width < 155) return;
    c.save();
    c.translate(innerWidth * 0.5, innerHeight <= 620 ? 25 : 38);
    c.font = '11px "IBM Plex Mono"';
    c.textAlign = "center";
    c.lineWidth = 1;
    for (let i = Math.floor(bearing / 5) * 5 - 45; i <= bearing + 45; i += 5) {
      const x = (i - bearing) * 5.25;
      if (Math.abs(x) < 28 || Math.abs(x) > width / 2) continue;
      c.globalAlpha = Math.min(1, (width / 2 - Math.abs(x)) / 50);
      c.fillStyle = c.strokeStyle = white;
      c.fillRect(x, 10, 1, i % 15 === 0 ? -8 : -4);
      if (i % 15 === 0) {
        const a = (i + 360) % 360;
        c.fillText(
          ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][a / 45] ?? pad(a, 3),
          x,
          -4,
        );
      }
    }
    c.globalAlpha = 1;
    c.fillStyle = gold;
    c.font = '15px "IBM Plex Mono"';
    c.fillText(pad(Math.round(bearing + 360) % 360, 3), 0, 4);
    c.beginPath();
    c.moveTo(-5, 9);
    c.lineTo(5, 9);
    c.lineTo(0, 15);
    c.fill();
    c.restore();
  }
  reticle(x: number, y: number, t: number) {
    const c = this.ctx;
    c.save();
    c.translate(Math.round(x) + 0.5, Math.round(y) + 0.5);
    if (innerWidth < 680 || innerHeight < 480) c.scale(0.66, 0.66);
    c.strokeStyle = white;
    c.lineWidth = 1.35;
    c.shadowColor = "#000d";
    c.shadowBlur = 3;
    for (let j = 0; j < 4; j++) {
      c.beginPath();
      c.moveTo(11, 0);
      c.lineTo(51, 0);
      for (let n = 0; n < 3; n++) {
        c.moveTo(24 + n * 10, -3);
        c.lineTo(24 + n * 10, 3);
      }
      c.moveTo(52, 65);
      c.lineTo(65, 65);
      c.lineTo(65, 52);
      c.stroke();
      c.beginPath();
      c.arc(0, 0, 21, 0.24, 1.33);
      c.stroke();
      if (this.hitTime > t) {
        c.strokeStyle = gold;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(7, 7);
        c.lineTo(13, 13);
        c.stroke();
        c.strokeStyle = white;
        c.lineWidth = 1.35;
      }
      c.rotate(Math.PI / 2);
    }
    c.fillStyle = gold;
    c.fillRect(-2, -2, 4, 4);
    c.restore();
    const hit = el("hit");
    hit.style.cssText =
      "left:" +
      (x + 26) +
      "px;top:" +
      (y - 38) +
      "px;opacity:" +
      Math.min(1, Math.max(0, this.hitTime - t) * 6);
  }
  drawMap(m: Mission, camera: PerspectiveCamera) {
    const c = this.map;
    c.clearRect(0, 0, 440, 330);
    c.save();
    c.translate(220, 165);
    c.scale(mapScale, mapScale);
    c.strokeStyle = "#b4c6cf59";
    c.lineWidth = 6;
    c.beginPath();
    for (const [x, z, dx, dz] of roads) {
      c.moveTo(x, z);
      c.lineTo(x + dx, z + dz);
    }
    c.stroke();
    if (this.classic) {
      c.font = '42px "IBM Plex Mono"';
      c.fillStyle = white;
      c.textAlign = "center";
      for (const { x, z, name } of regions)
        c.fillText(name, x, z + (z > 0 ? 157 : -116));
    }
    c.fillStyle = "#b9c9d380";
    for (const { obj: o, hp } of m.targets)
      if (hp && o.w) c.fillRect(o.x - o.w / 2, o.z - o.d! / 2, o.w, o.d!);
    c.fillStyle = "#e7e8e4a8";
    for (const { obj: o, hp } of m.targets)
      if (hp && o.kind === "tank") c.fillRect(o.x - 4, o.z - 4, 8, 8);
    c.fillStyle = "#d9e3eb18";
    c.strokeStyle = "#e9f2f7b0";
    c.lineWidth = 4;
    c.beginPath();
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const p = new Vector3(x, y, 0.5).unproject(camera).sub(camera.position);
      p.multiplyScalar(camera.position.y / Math.max(0.0001, -p.y)).add(
        camera.position,
      );
      c.lineTo(p.x, p.z);
    }
    c.closePath();
    c.fill();
    c.stroke();
    for (const { obj: o, hp } of m.sites)
      if (hp) {
        c.save();
        c.translate(o.x, o.z);
        c.rotate(Math.PI / 4);
        c.fillStyle = gold;
        c.fillRect(-16, -16, 32, 32);
        c.restore();
      }
    const ctr = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    ctr.multiplyScalar(camera.position.y / -ctr.y).add(camera.position);
    c.fillStyle = white;
    c.beginPath();
    c.arc(ctr.x, ctr.z, 10, 0, 6.284);
    c.fill();
    c.restore();
  }
  update(
    m: Mission,
    camera: PerspectiveCamera,
    bearing: number,
    zoom: number,
    mode: number,
    x: number,
    y: number,
    t: number,
  ) {
    const c = this.ctx,
      w = innerWidth,
      h = innerHeight;
    c.clearRect(0, 0, w, h);
    if (!this.classic) this.compass(bearing);
    if (!this.classic || document.body.classList.contains("show-map"))
      this.drawMap(m, camera);
    for (const { obj: o, hp, max } of m.sites) {
      if (!hp) continue;
      const p = new Vector3(o.x, o.h!, o.z).project(camera);
      if (Math.abs(p.x) > 0.92 || Math.abs(p.y) > 0.9 || p.z > 1) continue;
      const px = ((p.x + 1) * w) / 2,
        py = ((1 - p.y) * h) / 2;
      if (py < 60 || py > h - 68) continue;
      c.save();
      c.translate(px, py);
      c.shadowColor = "black";
      c.shadowBlur = 4;
      c.strokeStyle = c.fillStyle = this.classic ? white : gold;
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(0, -10);
      c.lineTo(10, 0);
      c.lineTo(0, 10);
      c.lineTo(-10, 0);
      c.closePath();
      c.stroke();
      c.fillRect(-2, -2, 4, 4);
      if (hp < max) c.fillRect(-12, 15, (24 * hp) / max, 2);
      if (Math.hypot(x - px, y - py) < 55) {
        c.font = '12px "IBM Plex Mono"';
        c.textAlign = "center";
        c.fillText(o.kind.toUpperCase(), 0, -22);
      }
      c.restore();
    }
    if (this.classic)
      this.classicOptics(
        x,
        y,
        bearing,
        (Math.asin(camera.matrixWorld.elements[9]) * 180) / Math.PI,
      );
    else this.reticle(x, y, t);
    const secs = Math.ceil(m.remaining);
    write(
      el("clock"),
      m.freePlay ? "FREE" : pad(Math.floor(secs / 60)) + ":" + pad(secs % 60),
    );
    el("clock").style.color = !m.freePlay && secs < 30 ? "#ff7057" : "";
    write(el("points"), pad(m.score, 6));
    write(el("sites"), m.sitesDown + " / " + m.sites.length);
    write(el("armor"), Math.min(m.armor, armorGoal) + " / " + armorGoal);
    write(el("vision").querySelector("span")!, modes[mode]);
    write(el("zoom").querySelector("b")!, zoom.toFixed(1) + "×");
    el("zoom").querySelector("i")!.style.bottom =
      (100 * Math.log(zoom)) / Math.log(30) + "%";
    this.buttons.forEach(({ b, ammo, bar }, i) => {
      const g = m.guns[i];
      b.classList.toggle("reloading", !!g.reloading);
      b.classList.toggle("active", m.selected === i);
      b.setAttribute("aria-pressed", String(m.selected === i));
      write(ammo, g.reloading ? g.reloading.toFixed(1) + "s" : pad(g.ammo, 3));
      bar.style.setProperty(
        "--fill",
        100 *
          (g.reloading
            ? 1 - g.reloading / weapons[i].reload
            : g.ammo / weapons[i].capacity) +
          "%",
      );
      bar.style.width =
        100 *
          (g.reloading
            ? 1 - g.reloading / weapons[i].reload
            : g.ammo / weapons[i].capacity) +
        "%";
    });
  }
}
