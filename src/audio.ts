// The engine bed, breech clacks and blast tails are synthesized locally.
export class Sound {
  ctx?: AudioContext;
  master?: GainNode;
  noise?: AudioBuffer;
  muted = false;
  start() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.46;
      const comp = ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const a = this.noise.getChannelData(0);
      for (let j = 0; j < a.length; j++) a[j] = 2 * Math.random() - 1;
      this.hiss(230, 0.28, 0);
      for (const frequency of [52, 53.8, 106, 158.3]) {
        const g = ctx.createGain(),
          o = ctx.createOscillator();
        o.frequency.value = frequency;
        g.gain.value = 0.032;
        o.connect(g).connect(this.master);
        o.start();
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }
  toggle() {
    this.muted = !this.muted;
    this.start();
    this.master!.gain.setTargetAtTime(
      this.muted ? 0 : 0.46,
      this.ctx!.currentTime,
      0.01,
    );
  }
  hiss(frequency: number, power: number, life: number) {
    const c = this.ctx!;
    const n = c.createBufferSource(),
      g = c.createGain(),
      f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = frequency;
    g.gain.value = power;
    n.buffer = this.noise!;
    n.connect(f).connect(g).connect(this.master!);
    n.loop = !life;
    n.start(0, Math.random());
    if (life) {
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + life);
      n.stop(c.currentTime + life);
    }
  }
  tone(hz: number, end: number, volume: number, duration: number) {
    if (!this.ctx) return;
    const c = this.ctx,
      o = c.createOscillator(),
      g = c.createGain();
    o.frequency.value = hz;
    o.frequency.exponentialRampToValueAtTime(end, c.currentTime + duration);
    g.gain.value = volume;
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    o.connect(g).connect(this.master!);
    o.start();
    o.stop(c.currentTime + duration);
  }
  shot(i: number) {
    if (!this.ctx) return;
    this.hiss(2200 - i * 450, 0.97, 0.22 + 0.12 * i);
    this.hiss(440, 0.78, 0.5 + i * 0.15);
    this.tone(173 - 25 * i, 32, 0.65, 0.22 + 0.19 * i);
  }
  hit(i: number) {
    if (!this.ctx) return;
    this.hiss(170, 1.5, 0.87 + i * 0.54);
    this.tone(78, 22, 0.31 + i * 0.12, 0.56 + i * 0.3);
  }
}
