import "./style.css";
import { bounds, mapScale } from "./regions";
import * as T from "three";
import { buildings } from "./buildings";
import { terrain } from "./terrain";
import { palms } from "./palms";
import { units } from "./units";
import { Flight, type Shot } from "./flight";
import { Mission, weapons, type Target } from "./mission";
import { Sensor } from "./sensor";
import { Sound } from "./audio";
import { Effects } from "./fx";
import { el, Hud } from "./hud";

const clamp = T.MathUtils.clamp;
function boot() {
  const world = el("world") as HTMLCanvasElement;
  const sensor = new Sensor(world);
  const { scene, camera, renderer } = sensor;
  const weather = terrain(scene);
  const cullPalms = palms(scene);
  const base = buildings(scene),
    army = units(scene, base);
  const game = new Mission([...base, ...army.items]);
  const flight = new Flight(scene, (gun) => {
    audio.shot(gun);
    fx.kick = Math.max(fx.kick, [0.075, 0.19, 0.48, 0.22, 0.38][gun]);
  });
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
  setDisplay(new URLSearchParams(location.search).get("hud") !== "modern");
  display.onchange = () => setDisplay(display.selectedIndex === 1);
  el("classic").onclick = () => setDisplay(true);
  el("tactical").onclick = () => document.body.classList.toggle("show-map");
  const dialog = el("dialog");
  const coarse = matchMedia("(pointer:coarse)").matches;
  let saved = coarse ? 1 : 2;
  try {
    const q = Number(localStorage.getItem("nr-quality") ?? saved);
    if ([0, 1, 2, 3, 4].includes(q)) saved = q;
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
  let zoom = 3.2,
    desired = zoom,
    angle = 0.63;
  const focus = new T.Vector3(0, 0, -34);
  const follow = el("follow") as HTMLInputElement;
  const stats = el("stats"),
    diagnostic = el("diagnostic") as HTMLInputElement;
  const volume = el("volume") as HTMLInputElement;
  const adaptive = el("adaptive") as HTMLInputElement;
  let chasing = false;
  el("tracking").onclick = () => follow.click();
  follow.onchange = () => (flight.following = follow.checked);
  diagnostic.onchange = () => (stats.hidden = !diagnostic.checked);
  adaptive.onchange = () => sensor.resize();
  volume.oninput = () => audio.setVolume(Number(volume.value) / 100);
  const trail = fx.trail.bind(fx),
    dust = fx.dust.bind(fx);
  function impact(s: Shot) {
    const { x, y, z } = s.end;
    const result = game.impact(x, z, s.gun);
    if (result.hits) hud.hit(result.points, time);
    for (const { obj } of result.breached) fx.ignite(obj.x, obj.z, 3.8, 9);
    fx.impact(x, z, s.gun, result.destroyed, y);
    army.react(x, z, [14, 25, 48, 42, 66][s.gun]);
    audio.hit(
      s.gun,
      result.destroyed.some((t) => t.obj.w),
    );
  }
  function reload() {
    const g = game.guns[game.selected];
    if (!g.reloading && g.ammo < weapons[game.selected].capacity)
      audio.reload(false);
    game.reload();
  }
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
  function openPause() {
    if (!paused) togglePause(true);
  }
  el("pause").onclick = el("help").onclick = openPause;
  // Chromium may suppress a compatibility click after panning the canvas.
  // Handle a touch release inside the pause control exactly once.
  el("pause").onpointerup = (e) => {
    if (
      e.pointerType === "touch" &&
      el("pause").contains(document.elementFromPoint(e.clientX, e.clientY))
    )
      openPause();
  };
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
    if (chasing) return;
    desired = clamp(desired * Math.exp(amount), 1, 30);
    zoomAnchor = anchor;
  }
  el("plus").onclick = () => changeZoom(0.34);
  el("minus").onclick = () => changeZoom(-0.34);
  function cycle() {
    sensor.setMode((sensor.mode + 1) % 4);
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
    if (game.selected === i) reload();
    game.selected = i;
    audio.tone(760, 470, 0.08, 0.105);
  }
  hud.buttons.forEach(({ b }, i) => (b.onclick = () => select(i)));
  function pan(right: number, down: number) {
    focus.x = clamp(
      focus.x + Math.cos(angle) * right + Math.sin(angle) * down,
      -bounds.x,
      bounds.x,
    );
    focus.z = clamp(
      focus.z - Math.sin(angle) * right + Math.cos(angle) * down,
      -bounds.z,
      bounds.z,
    );
  }
  el("map").onclick = (e) => {
    const r = el("map").getBoundingClientRect();
    focus.x = (((e.clientX - r.left) / r.width - 0.5) * 440) / mapScale;
    focus.z = (((e.clientY - r.top) / r.height - 0.5) * 330) / mapScale;
    zoomAnchor = undefined;
    pan(0, 0);
    document.body.classList.remove("show-map");
    aimX = innerWidth / 2;
    aimY = innerHeight / 2;
  };
  world.oncontextmenu = (e) => e.preventDefault();
  world.onwheel = (e) => {
    e.preventDefault();
    if (!paused && !chasing)
      changeZoom(
        -Math.sign(e.deltaY) * 0.18,
        new T.Vector2(
          (2 * e.clientX) / innerWidth - 1,
          1 - (2 * e.clientY) / innerHeight,
        ),
      );
  };
  world.onpointerdown = (e) => {
    if (paused || chasing) return;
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
    if (paused || chasing) return;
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
    single = holding = false;
    drag = null;
  };
  window.onblur = () => {
    keys.clear();
    single = holding = false;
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
      single = !chasing;
    }
    if (e.code === "KeyR") reload();
    if (e.code === "KeyM") sound();
    if (e.code === "KeyF") fullscreen();
    if (e.code === "KeyV") cycle();
    if (e.code === "KeyG") follow.click();
    if (e.code === "KeyI") diagnostic.click();
    if (e.code === "KeyC") setDisplay(!hud.classic);
    if (e.code === "Tab" && hud.classic) {
      e.preventDefault();
      el("tactical").click();
    }
    if (e.code === "Equal") changeZoom(0.24);
    if (e.code === "Minus") changeZoom(-0.24);
    if (/^Digit[12345]$/.test(e.code)) select(Number(e.code.slice(-1)) - 1);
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
    let lock: Target | undefined;
    // Resolve the closest intact roof or hull in front of the ground plane.
    for (const target of game.targets) {
      const { obj: o, hp, size } = target;
      if (!hp || o.kind === "troop") continue;
      const rx = o.w ? o.w / 2 : size * 0.79,
        rz = o.d ? o.d / 2 : size * 0.79;
      box.min.set(o.x - rx, 0, o.z - rz);
      box.max.set(o.x + rx, o.h ?? 2.8, o.z + rz);
      if (ray.ray.intersectBox(box, point) && point.y > spot.y) {
        spot.copy(point);
        lock = target;
      }
    }

    if (game.guns[game.selected].reloading) audio.reload(false);
    flight.launch(game.selected, camera, spot, lock);
  }
  function frame(dt: number) {
    time += dt;
    for (const g of game.guns)
      if (g.reloading > 0 && g.reloading <= dt) audio.reload(true);
    game.step(dt);
    weather(time, sensor.mode < 2);
    zoom = T.MathUtils.damp(zoom, desired, 12, dt);
    if (Math.abs(zoom - desired) < 0.001) {
      zoom = desired;
      zoomAnchor = undefined;
    }
    angle = (angle + dt * 0.011) % (Math.PI * 2);
    const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
    const dx = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft");
    const dy = key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp");
    const speed = (dt * (keys.has("ShiftLeft") ? 320 : 158)) / zoom;
    if (!chasing) pan(dx * speed, dy * speed);
    camera.position.set(
      focus.x + 268 * Math.sin(angle),
      151 + Math.sin(time * 0.084) * 1.24,
      focus.z + 268 * Math.cos(angle),
    );
    camera.lookAt(
      focus.x +
        (fx.kick * Math.sin(time * 146) +
          0.17 * Math.sin(time * 0.71) +
          0.011 * Math.sin(time * 51)) /
          Math.sqrt(zoom),
      (fx.kick * Math.cos(time * 113) + 0.09 * Math.cos(time * 0.55)) /
        Math.sqrt(zoom),
      focus.z,
    );
    camera.updateMatrixWorld();
    // Anchor wheel zoom to the terrain under the mouse, even in an oblique view.
    if (chasing) zoomAnchor = undefined;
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
    flight.step(dt, trail, impact);
    if (!chasing && (single || holding || keys.has("Space"))) shoot();
    single = false;
    chasing = !game.ended && flight.chase(camera);
    if (chasing) {
      holding = false;
      keys.delete("Space");
      drag = null;
    }
    for (const site of base)
      if (site.update(dt, dust)) renderer.shadowMap.needsUpdate = true;
    cullPalms(
      camera,
      renderer.shadowMap.enabled && renderer.shadowMap.needsUpdate,
    );
    army.update(dt, time, camera, quality.selectedIndex);
    fx.update(dt, camera, sensor.mode < 2, quality.selectedIndex);
    audio.update(fx.stats.fires);
    sensor.draw(time, fx.flash, flight.muzzle);
    hud.update(
      game,
      camera,
      chasing
        ? T.MathUtils.radToDeg(
            Math.atan2(
              -camera.matrixWorld.elements[8],
              camera.matrixWorld.elements[10],
            ),
          )
        : -T.MathUtils.radToDeg(angle),
      zoom,
      sensor.mode,
      chasing ? innerWidth / 2 : aimX,
      chasing ? innerHeight / 2 : aimY,
      time,
    );
    el("tracking").hidden = !chasing;
    document.body.classList.toggle("following", chasing);
    if (game.ended) togglePause(true);
  }
  // Development-only instrumentation for integration tests. Vite strips it
  // from the distributable single file.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("qa")) {
    Object.assign(window, {
      simulation: { game, army, base, sensor, fx, flight, focus, audio },
    });
  }
  let last = 0,
    frames = 0,
    elapsed = 0,
    slow = 0;
  function loop(now: number) {
    const dt = Math.min(0.1, (now - last) / 1000);
    if (!paused) {
      if (last) {
        elapsed += (now - last) / 1000;
        frames++;
        if (elapsed >= 1 && frames >= 3) {
          const fps = frames / elapsed;
          if (!stats.hidden)
            stats.textContent = [
              fps.toFixed(1) + " FPS",
              renderer.domElement.width + "×" + renderer.domElement.height,
              renderer.info.render.calls + " draws",
              Math.round(renderer.info.render.triangles / 1000) + "k tris",
              fx.stats.particles + " FX",
              renderer.info.memory.textures + " textures",
            ].join(" · ");
          if (adaptive.checked) {
            slow =
              fps < 38
                ? Math.max(1, slow + 1)
                : fps > 56
                  ? Math.min(-1, slow - 1)
                  : 0;
            if (slow >= 2 || slow <= -4) {
              const scale = clamp(
                sensor.scale + (slow > 0 ? -0.1 : 0.05),
                0.66,
                1,
              );
              if (scale !== sensor.scale) sensor.resize(sensor.quality, scale);
              slow = 0;
            }
          }
          elapsed = frames = 0;
        }
      }
      // Resizing clears the WebGL canvas. Always draw after adapting the size.
      frame(dt);
    }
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
