import * as T from "three";
import { setThermal } from "./units";
export const modes = ["WHOT", "BHOT", "DAY"];
export const qualities = ["LOW", "MEDIUM", "HIGH", "ULTRA"];
export class Sensor {
  renderer: T.WebGLRenderer;
  camera = new T.PerspectiveCamera(30, 1, 1, 3600);
  scene = new T.Scene();
  mode = 0;
  quality = 2;
  sun = new T.DirectionalLight(0xffedcd, 2.52);
  target = new T.WebGLRenderTarget(1, 1, {
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
  });
  post = new T.Scene();
  planeCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  uni = {
    feed: { value: this.target.texture },
    pixel: { value: new T.Vector2() },
    time: { value: 0 },
    mode: { value: 0 },
    classic: { value: false },
    flash: { value: 0 },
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
    this.sun.position.set(-150, 190, -90).multiplyScalar(2.4);
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, {
      left: -335,
      right: 335,
      top: 305,
      bottom: -305,
      near: 1,
      far: 1150,
    });
    this.sun.shadow.normalBias = 0.24;
    this.sun.shadow.bias = -0.00015;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.scene.add(this.sun, new T.HemisphereLight(0xd0e0ff, 0xd7b78d, 1.27));
    this.scene.fog = new T.FogExp2(0xcabda6, 0.00069);
    this.scene.background = new T.Color(0xcabda6);
    this.post.add(
      new T.Mesh(
        new T.PlaneGeometry(2, 2),
        new T.ShaderMaterial({
          uniforms: this.uni,
          depthTest: false,
          depthWrite: false,
          vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`,
          fragmentShader: `
      uniform sampler2D feed;
      uniform vec2 pixel;
      uniform float time,flash;
      uniform int mode;
      uniform bool classic;
      varying vec2 v;
      float hash(vec2 p){
        vec3 p3=fract(vec3(p.xyx)*.1031);
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float lum(vec3 c){return dot(c,vec3(.31,.55,.14));}
      void main(){
        vec2 uv=v;
        vec3 src=texture2D(feed,uv).rgb;
        vec3 blur=.25*(texture2D(feed,uv+pixel*vec2(.85,.85)).rgb+
          texture2D(feed,uv-pixel*vec2(.85,.85)).rgb+
          texture2D(feed,uv+pixel*vec2(-.85,.85)).rgb+
          texture2D(feed,uv-pixel*vec2(-.85,.85)).rgb);
        vec2 q=uv-.5;
        float vignette=1.-.64*dot(q,q);
        float noise=hash(gl_FragCoord.xy+fract(time)*997.)-.5;
        vec3 col;
        if(mode==2){
          col=pow(max(vec3(0.),src*.91+blur*.09),vec3(.475));
          col=(col-vec3(.4))*1.21+.407;
          col*=vec3(1.043,1.,.963);
          col=mix(col,vec3(lum(col)),.12);
          col+=vec3(.015,.033,.055)*(1.-smoothstep(.0,.44,lum(col)));
          col+=vec3(.097,.075,.05)*smoothstep(.53,1.,uv.y);
          col+=noise*.023;
        }else{
          float y=lum(src);
          float detail=lum(blur);
          float f=mix(y,detail,.18);
          float s=pow(clamp((f-.033)*1.57,0.,1.),.78);
          s+=max(0.,detail-.44)*.43;
          vec3 halo=.25*(texture2D(feed,uv+vec2(pixel.x*2.35,0.)).rgb+
            texture2D(feed,uv-vec2(pixel.x*2.35,0.)).rgb+
            texture2D(feed,uv+vec2(0.,pixel.y*2.35)).rgb+
            texture2D(feed,uv-vec2(0.,pixel.y*2.35)).rgb);
          s+=max(0.,lum(halo)-.39)*.26;
          s+=.5*max(0.,y-.6);
          if(classic){
            s=mix(s,pow(max(0.,detail-.028)*1.62,.75),.26);
            s+=max(0.,lum(halo)-.41)*.55;
          }
          if(mode==1)s=1.-s;
          col=mix(vec3(.026,.043,.055),vec3(.97,.991,1.),clamp(s,0.,1.));
          col+=noise*.062+sin(gl_FragCoord.y*2.7)*.007;
          if(classic)col=vec3(lum(col)+noise*.044+sin(gl_FragCoord.y*1.63)*.015);
        }
        col=(col+flash*.17)*vignette;
        gl_FragColor=vec4(col,1.);
      }`,
        }),
      ),
    );
  }
  setMode(i: number) {
    this.mode = this.uni.mode.value = i;
    setThermal(i !== 2);
    const canopy = this.scene.getObjectByName("Date palm crowns");
    if (canopy instanceof T.InstancedMesh)
      canopy.material.emissive.setScalar(i === 2 ? 0 : 0.19);
  }
  resize(quality = this.quality) {
    this.quality = quality;
    const limit = Math.min(4096, this.renderer.capabilities.maxTextureSize);
    const ratio = Math.min(
      limit / Math.max(innerWidth, innerHeight),
      Math.min(devicePixelRatio, 1.5) * [0.62, 0.82, 1, 1.22][quality],
    );
    const w = Math.round(innerWidth * ratio),
      h = Math.round(innerHeight * ratio);
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = quality > 0;
    const size = Math.min(limit, quality >= 2 ? 4096 : 2048);
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(size, size);
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.target.samples = quality === 3 ? 4 : quality === 2 ? 2 : 0;
    this.target.setSize(w, h);
    this.uni.pixel.value.set(1 / w, 1 / h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  draw(t: number, flash: number) {
    this.uni.time.value = t;
    this.uni.flash.value = flash;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.post, this.planeCam);
  }
}
