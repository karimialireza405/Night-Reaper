import * as T from "three";
import { setThermal } from "./units";
import { meter, optics, screenVertex } from "./optics";
export const modes = ["WHOT", "BHOT", "NVG", "EO DAY"];
export const qualities = ["LOW", "MEDIUM", "HIGH", "ULTRA", "CINEMATIC"];
export class Sensor {
  renderer: T.WebGLRenderer;
  camera = new T.PerspectiveCamera(30, 1, 1, 3600);
  scene = new T.Scene();
  mode = 0;
  quality = 2;
  sun = new T.DirectionalLight(0xffedcd, 2.52);
  target = new T.WebGLRenderTarget(1, 1, {
    minFilter: T.LinearMipmapLinearFilter,
    generateMipmaps: true,
    magFilter: T.LinearFilter,
  });
  private metering = new T.Scene();
  private meters = [
    new T.WebGLRenderTarget(1, 1, { depthBuffer: false }),
    new T.WebGLRenderTarget(1, 1, { depthBuffer: false }),
  ];
  private lastTime = -1;
  scale = 1;
  private cold = new Map<
    T.MeshLambertMaterial | T.MeshStandardMaterial,
    T.Color
  >();
  private sky = new T.HemisphereLight(0xd0e0ff, 0xd7b78d, 1.27);
  post = new T.Scene();
  planeCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  uni = {
    feed: { value: this.target.texture },
    pixel: { value: new T.Vector2() },
    time: { value: 0 },
    mode: { value: 0 },
    classic: { value: false },
    flash: { value: 0 },
    muzzle: { value: 0 },
    dt: { value: 0 },
    lod: { value: 1 },
    history: { value: this.meters[0].texture },
  };
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      powerPreference: "high-performance",
      antialias: false,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.sun.position.set(-150, 190, -90).multiplyScalar(4.5);
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, {
      left: -780,
      right: 780,
      top: 650,
      bottom: -650,
      near: 1,
      far: 2100,
    });
    this.sun.shadow.normalBias = 0.24;
    this.sun.shadow.bias = -0.00015;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.scene.add(this.sun, this.sky);
    this.scene.fog = new T.FogExp2(0xcabda6, 0.00069);
    this.scene.background = new T.Color(0xcabda6);
    this.renderer.info.autoReset = false;
    const quad = new T.PlaneGeometry(2, 2);
    for (const [scene, fragmentShader] of [
      [this.metering, meter],
      [this.post, optics],
    ] as const) {
      scene.add(
        new T.Mesh(
          quad,
          new T.ShaderMaterial({
            uniforms: this.uni,
            depthTest: false,
            depthWrite: false,
            vertexShader: screenVertex,
            fragmentShader,
          }),
        ),
      );
    }
  }
  setMode(i: number) {
    this.mode = this.uni.mode.value = i;
    const thermal = i < 2;
    setThermal(thermal);
    this.sun.intensity = thermal ? 1.32 : i === 2 ? 1.08 : 2.52;
    this.sky.intensity = thermal ? 1.04 : i === 2 ? 0.75 : 1.27;
    const fog = this.scene.fog as T.FogExp2;
    fog.color.setHex(thermal ? 0x808589 : i === 2 ? 0x787f84 : 0xd3c5ad);
    fog.density = thermal ? 0.00112 : 0.0009;
    this.scene.background = fog.color;
    if (!this.cold.size)
      this.scene.traverse((obj) => {
        if (obj instanceof T.Mesh && obj.material.userData?.cold)
          this.cold.set(obj.material, obj.material.color.clone());
      });
    this.cold.forEach((base, material) => {
      material.color.copy(base).multiplyScalar(thermal ? 0.57 : 1);
      material.emissive.setScalar(thermal ? 0.028 : 0);
    });
    const canopy = this.scene.getObjectByName("Date palm crowns");
    if (canopy instanceof T.InstancedMesh)
      canopy.material.emissive.setScalar(thermal ? 0.069 : 0);
    this.lastTime = -1;
  }
  resize(quality = this.quality, scale = 1) {
    const changed = this.quality !== quality;
    this.scale = scale;
    this.quality = quality;
    const limit = Math.min(4096, this.renderer.capabilities.maxTextureSize);
    const ratio = Math.min(
      limit / Math.max(innerWidth, innerHeight),
      Math.min(devicePixelRatio, 1.5) *
        [0.62, 0.82, 1, 1.12, 1.32][quality] *
        scale,
    );
    const w = Math.max(1, Math.round(innerWidth * ratio)),
      h = Math.max(1, Math.round(innerHeight * ratio));
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = quality > 0;
    const size = Math.min(limit, quality >= 3 ? 4096 : 2048);
    if (!quality || this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(size, size);
    }
    if (changed || !this.sun.shadow.map)
      this.renderer.shadowMap.needsUpdate = true;
    const samples =
      quality >= 3 ? Math.min(4, this.renderer.capabilities.maxSamples) : 0;
    if (
      samples !== this.target.samples &&
      w === this.target.width &&
      h === this.target.height
    )
      this.target.dispose();
    this.target.samples = samples;
    this.uni.lod.value = Math.max(1, Math.log2(Math.min(w, h)) - 2);
    this.target.setSize(w, h);
    this.uni.pixel.value.set(1 / w, 1 / h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  draw(t: number, flash: number, muzzle: number) {
    this.renderer.info.reset();
    this.uni.dt.value = this.lastTime < 0 ? 5 : t - this.lastTime;
    this.lastTime = t;
    this.uni.muzzle.value = muzzle;
    this.uni.time.value = t;
    this.uni.flash.value = flash;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(this.meters[1]);
    this.renderer.render(this.metering, this.planeCam);
    this.meters.reverse();
    this.uni.history.value = this.meters[0].texture;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.post, this.planeCam);
  }
}
