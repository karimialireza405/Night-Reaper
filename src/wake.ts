import * as T from "three";

// A fixed-size ring stores births, not transforms. The vertex shader advects
// each sample independently, so vehicle wakes remain in world space on turns.
export function wake(scene: T.Scene) {
  const capacity = 1024,
    geo = new T.PlaneGeometry();
  const births = new T.InstancedBufferAttribute(
    new Float32Array(4 * capacity),
    4,
  ).setUsage(T.DynamicDrawUsage);
  const gusts = new T.InstancedBufferAttribute(
    new Float32Array(4 * capacity),
    4,
  ).setUsage(T.DynamicDrawUsage);
  geo.setAttribute("birth", births);
  geo.setAttribute("gust", gusts);
  const clock = { value: 0 };
  const dust = new T.InstancedMesh(
    geo,
    new T.ShaderMaterial({
      uniforms: { clock },
      depthWrite: false,
      transparent: true,
      vertexShader: `
    attribute vec4 birth, gust;
    varying vec3 plume;
    uniform float clock;
    void main(){
      float t = clamp((clock-birth.w)/1.52,0.,1.);
      if(t>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
      vec3 center = birth.xyz + t * (gust.xyz + vec3(1.7*t,0.,-.5*t));
      float size = abs(gust.w)*(.69+2.6*t);
      vec4 view=modelViewMatrix*vec4(center,1.);
      view.xy+=position.xy*size;
      plume = vec3(uv*2.-1.,sign(gust.w)*(1.-t));
      gl_Position=projectionMatrix*view;
    }`,
      fragmentShader: `
    varying vec3 plume;
    void main(){
      float f=1.-dot(plume.xy,plume.xy);
      if(f<=0.)discard;
      float strength=abs(plume.z);
      float eddy=.82+.17*sin(15.*plume.y+11.*strength+sin(7.*plume.x))+.15*cos(10.*plume.x);
      gl_FragColor=vec4(plume.z<0.?vec3(.039,.035,.03):vec3(.48,.391,.26),strength*f*f*eddy*.22);
    }`,
    }),
    capacity,
  );
  dust.name = "Exhaust and sand wakes";
  dust.frustumCulled = false;
  dust.count = 0;
  scene.add(dust);
  let emitted = 0;
  function emit(x: number, y: number, z: number, size: number) {
    const i = emitted++ % capacity;
    const exhaust = size < 0;
    births.setXYZW(i, x, y, z, clock.value);
    gusts.setXYZW(
      i,
      Math.random() - 0.5,
      exhaust ? 1.8 : 1,
      Math.random() - 0.5,
      size,
    );
    dust.count = Math.min(capacity, emitted);
  }
  let previous = 0;
  return {
    advance(t: number) {
      clock.value = t;
    },
    emit,
    upload() {
      if (previous !== emitted) {
        births.needsUpdate = gusts.needsUpdate = true;
        previous = emitted;
      }
    },
  };
}
