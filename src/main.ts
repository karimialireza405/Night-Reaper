import "./style.css";
import * as T from "three";
import { buildings } from "./buildings";
import { terrain } from "./terrain";
import { palms } from "./palms";
import { units } from "./units";
import { Mission, weapons } from "./mission";
import { Sensor } from "./sensor";
import { Sound } from "./audio";
import { Effects } from "./fx";
import { el, Hud } from "./hud";

const clamp = T.MathUtils.clamp;
function boot() {
  const world = el("world") as HTMLCanvasElement;
  const sensor = new Sensor(world);
  const { scene, camera, renderer } = sensor;
  terrain(scene);
  palms(scene);
  const base = buildings(scene),
    army = units(scene);
  const game = new Mission([...base, ...army.items]);
  const fx = new Effects(scene),
    audio = new Sound(),
    hud = new Hud();
  const quality = el("quality") as HTMLSelectElement;
  const display = el("display") as HTMLSelectElement;
  function setDisplay(classic: boolean) {
    document.body.classList.toggle("classic", classic);
    document.body.classList.remove("show-map");
    display.selectedIndex = classic ? 1 : 0;
    hud.classic = classic;
    sensor.uni.classic.value = classic;
  }
  setDisplay(new URLSearchParams(location.search).get("hud") === "classic");
  display.onchange = () => setDisplay(display.selectedIndex === 1);
  el("classic").onclick = () => setDisplay(true);
  el("tactical").onclick = () => document.body.classList.toggle("show-map");
  const dialog = el("dialog");
  const coarse = matchMedia("(pointer:coarse)").matches;
  let saved = coarse ? 1 : 2;
  try {
    const q = Number(localStorage.getItem("nr-quality") ?? saved);
    if ([0, 1, 2, 3].includes(q)) saved = q;
  } catch {}
  quality.selectedIndex = saved;
  function resize() {
    sensor.resize(quality.selectedIndex);
    hud.resize();
    aimX = innerWidth / 2;
    aimY = innerHeight / 2;
  }
  let aimX = 0,
    aimY = 0;
  resize();
  sensor.setMode(0);
  window.addEventListener("resize", resize);
  quality.onchange = () => {
    try {
      localStorage.setItem("nr-quality", String(quality.selectedIndex));
    } catch {}
    resize();
  };
  let paused = false,
    holding = false,
    single = false,
    time = 0;
  let zoom = 2,
    desired = zoom,
    angle = 0.51;
  const focus = new T.Vector3(0, 0, -18);
  const shots: {
    x: number;
    y: number;
    z: number;
    gun: number;
    arrival: number;
  }[] = [];
  const keys = new Set<string>();
  let drag: {
    id: number;
    x: number;
    y: number;
    distance: number;
    touch: boolean;
  } | null = null;
  function togglePause(force = !paused) {
    if (game.ended) force = true;
    paused = force;
    holding = single = false;
    drag = null;
    keys.clear();
    dialog.hidden = !paused;
    if (paused) {
      if (audio.ctx) void audio.ctx.suspend();
      if (game.ended) {
        dialog.querySelector("h2")!.textContent = game.won
          ? "MISSION COMPLETE"
          : "TIME EXPIRED";
        el("result").textContent =
          "SCORE " +
          game.score +
          "   /   " +
          game.armor +
          " TANKS   /   " +
          game.structures +
          " SITES";
        el("resume").textContent = "FREE PLAY";
      }
    } else if (audio.ctx) audio.start();
  }
  el("pause").onclick = el("help").onclick = () => togglePause(true);
  el("resume").onclick = () => {
    if (game.ended) {
      game.freePlay = true;
      dialog.querySelector("h2")!.textContent = "PAUSED";
      el("result").textContent = "";
      el("resume").textContent = "RESUME";
      el("brief").textContent =
        "حالت آزاد فعال است. می‌توانی بدون محدودیت زمانی بازی کنی. برای شروع دوبارهٔ مأموریت، RESTART را بزن.";
    }
    togglePause(false);
  };
  el("restart").onclick = () => location.reload();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) togglePause(true);
  });
  let zoomAnchor: T.Vector2 | undefined;
  function changeZoom(amount: number, anchor?: T.Vector2) {
    desired = clamp(desired * Math.exp(amount), 1, 12);
    zoomAnchor = anchor;
  }
  el("plus").onclick = () => changeZoom(0.34);
  el("minus").onclick = () => changeZoom(-0.34);
  function cycle() {
    sensor.setMode((sensor.mode + 1) % 3);
  }
  el("vision").onclick = cycle;
  function sound() {
    audio.toggle();
    el("waves").setAttribute(
      "d",
      audio.muted ? "M16 9l6 6m0-6-6 6" : "M15 8q4 4 0 8M18 5q7 7 0 14",
    );
  }
  el("sound").onclick = sound;
  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else
      document.documentElement.requestFullscreen?.().catch(() => {
        el("expand").hidden = true;
      });
  }
  if (!document.fullscreenEnabled) el("expand").hidden = true;
  el("expand").onclick = fullscreen;
  function select(i: number) {
    if (game.selected === i) game.reload();
    game.selected = i;
    audio.tone(760, 470, 0.08, 0.105);
  }
  hud.buttons.forEach(({ b }, i) => (b.onclick = () => select(i)));
  function pan(right: number, down: number) {
    focus.x = clamp(
      focus.x + Math.cos(angle) * right + Math.sin(angle) * down,
      -248,
      248,
    );
    focus.z = clamp(
      focus.z - Math.sin(angle) * right + Math.cos(angle) * down,
      -189,
      189,
    );
  }
  el("map").onclick = (e) => {
    const r = el("map").getBoundingClientRect();
    focus.x = (((e.clientX - r.left) / r.width - 0.5) * 440) / 0.83;
    focus.z = (((e.clientY - r.top) / r.height - 0.5) * 330) / 0.83;
    pan(0, 0);
    document.body.classList.remove("show-map");
    aimX = innerWidth / 2;
    aimY = innerHeight / 2;
  };
  world.oncontextmenu = (e) => e.preventDefault();
  world.onwheel = (e) => {
    e.preventDefault();
    if (!paused)
      changeZoom(
        -Math.sign(e.deltaY) * 0.18,
        new T.Vector2(
          (2 * e.clientX) / innerWidth - 1,
          1 - (2 * e.clientY) / innerHeight,
        ),
      );
  };
  world.onpointerdown = (e) => {
    if (paused) return;
    audio.start();
    world.setPointerCapture(e.pointerId);
    if (e.pointerType === "touch" || e.button !== 0) {
      drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        distance: 0,
        touch: e.pointerType === "touch",
      };
      aimX = innerWidth / 2;
      aimY = innerHeight / 2;
    } else {
      aimX = e.clientX;
      aimY = e.clientY;
      holding = single = true;
    }
  };
  world.onpointermove = (e) => {
    if (paused) return;
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      drag.distance += Math.hypot(dx, dy);
      const scale = 342 / (innerHeight * zoom);
      pan(-dx * scale, -dy * scale * 1.72);
      drag.x = e.clientX;
      drag.y = e.clientY;
    } else if (!drag && e.pointerType !== "touch") {
      aimX = e.clientX;
      aimY = e.clientY;
    }
  };
  world.onpointerup = (e) => {
    if (drag?.id === e.pointerId) {
      if (drag.touch && drag.distance < 9) {
        aimX = e.clientX;
        aimY = e.clientY;
        single = true;
      }
      drag = null;
    }
    holding = false;
  };
  el("touch").onpointerenter = (e) => {
    if (e.pointerType === "mouse") {
      aimX = innerWidth / 2;
      aimY = innerHeight / 2;
    }
  };
  el("touch").onpointerdown = (e) => {
    audio.start();
    el("touch").setPointerCapture(e.pointerId);
    holding = single = true;
  };
  el("touch").onpointerup = () => (holding = false);
  window.onpointercancel = () => {
    holding = false;
    drag = null;
  };
  window.onblur = () => {
    keys.clear();
    holding = false;
    drag = null;
  };
  window.onkeydown = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (["Escape", "KeyP", "Slash"].includes(e.code)) {
      togglePause();
      return;
    }
    if (paused) return;
    keys.add(e.code);
    if (e.code === "Space") {
      e.preventDefault();
      audio.start();
      single = true;
    }
    if (e.code === "KeyR") game.reload();
    if (e.code === "KeyM") sound();
    if (e.code === "KeyF") fullscreen();
    if (e.code === "KeyV") cycle();
    if (e.code === "KeyC") setDisplay(!hud.classic);
    if (e.code === "Tab" && hud.classic) {
      e.preventDefault();
      el("tactical").click();
    }
    if (e.code === "Equal") changeZoom(0.24);
    if (e.code === "Minus") changeZoom(-0.24);
    if (/^Digit[123]$/.test(e.code)) select(Number(e.code.slice(-1)) - 1);
  };
  window.onkeyup = (e) => keys.delete(e.code);

  const ray = new T.Raycaster(),
    flat = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const box = new T.Box3(),
    point = new T.Vector3(),
    spot = new T.Vector3();
  function shoot() {
    const first = !game.started;
    ray.setFromCamera(
      new T.Vector2((2 * aimX) / innerWidth - 1, 1 - (2 * aimY) / innerHeight),
      camera,
    );
    if (!ray.ray.intersectPlane(flat, spot) || !game.fire()) return;
    if (first) army.alarm();
    // Resolve the closest intact roof or hull in front of the ground plane.
    for (const { obj: o, hp, size } of game.targets) {
      if (!hp || o.kind === "troop") continue;
      const rx = o.w ? o.w / 2 : size * 0.79,
        rz = o.d ? o.d / 2 : size * 0.79;
      box.min.set(o.x - rx, 0, o.z - rz);
      box.max.set(o.x + rx, o.h ?? 2.8, o.z + rz);
      if (ray.ray.intersectBox(box, point) && point.y > spot.y)
        spot.copy(point);
    }
    audio.shot(game.selected);
    shots.push({
      x: spot.x,
      y: spot.y,
      z: spot.z,
      gun: game.selected,
      arrival: time + weapons[game.selected].flight,
    });
  }
  function frame(dt: number) {
    time += dt;
    game.step(dt);
    zoom = T.MathUtils.damp(zoom, desired, 12, dt);
    if (Math.abs(zoom - desired) < 0.001) {
      zoom = desired;
      zoomAnchor = undefined;
    }
    angle += dt * 0.012;
    const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
    const dx = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft");
    const dy = key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp");
    const speed = (dt * (keys.has("ShiftLeft") ? 320 : 158)) / zoom;
    pan(dx * speed, dy * speed);
    camera.position.set(
      focus.x + 268 * Math.sin(angle),
      185,
      focus.z + 268 * Math.cos(angle),
    );
    camera.lookAt(
      focus.x + fx.kick * Math.sin(time * 194),
      fx.kick * Math.cos(time * 113),
      focus.z,
    );
    camera.updateMatrixWorld();
    // Anchor wheel zoom to the terrain under the mouse, even in an oblique view.
    if (zoomAnchor) {
      ray.setFromCamera(zoomAnchor, camera);
      ray.ray.intersectPlane(flat, point);
    }
    camera.fov = 2 * T.MathUtils.radToDeg(Math.atan(0.536 / zoom));
    camera.updateProjectionMatrix();
    if (zoomAnchor) {
      ray.setFromCamera(zoomAnchor, camera);
      ray.ray.intersectPlane(flat, spot);
      const before = focus.clone();
      focus.add(point.sub(spot));
      pan(0, 0);
      camera.position.add(focus.clone().sub(before));
      camera.updateMatrixWorld();
    }
    army.update(dt, time, camera, quality.selectedIndex);
    if (single || holding || keys.has("Space")) shoot();
    single = false;
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      if (time < s.arrival) continue;
      shots.splice(i, 1);
      const impact = game.impact(s.x, s.z, s.gun);
      if (impact.hits) hud.hit(impact.points, time);
      if (impact.destroyed.some((t) => t.obj.w))
        renderer.shadowMap.needsUpdate = true;
      fx.impact(s.x, s.z, s.gun, impact.destroyed);
      audio.hit(s.gun);
    }
    fx.update(dt, camera, sensor.mode !== 2);
    sensor.draw(time, fx.flash);
    hud.update(
      game,
      camera,
      -T.MathUtils.radToDeg(angle),
      zoom,
      sensor.mode,
      aimX,
      aimY,
      time,
    );
    for (const shot of shots) hud.tracer(camera, shot, time);
    if (game.ended) togglePause(true);
  }
  let last = 0;
  function loop(now: number) {
    const dt = Math.min(0.1, (now - last) / 1000);
    if (!paused) frame(dt);
    last = now;
    requestAnimationFrame(loop);
  }
  frame(0);
  el("load").hidden = true;
  requestAnimationFrame(loop);
}
requestAnimationFrame(() => {
  try {
    boot();
  } catch (err) {
    el("load").querySelector("small")!.textContent =
      "SENSOR OFFLINE • ENABLE WEBGL 2 AND RELOAD";
    el("load").querySelector("progress")!.hidden = true;
    console.error(err);
  }
});
