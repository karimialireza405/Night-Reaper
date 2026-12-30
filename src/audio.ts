// All sources are synthesized locally. Time offsets use the audio clock,
// so suspending the context pauses blast tails and reloads too.
export class Sound {
  ctx?: AudioContext;
  master?: GainNode;
  noise?: AudioBuffer;
  muted = false;
  volume = 0.46;
  private cabin?: GainNode;
  private fire?: GainNode;
  private crackleAt = 0;

  start() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 5;
      this.master.connect(comp).connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let j = 0; j < samples.length; j++)
        samples[j] = Math.random() * 2 - 1;
      this.cabin = this.hiss(243, 0.26, 0);
      this.fire = this.hiss(980, 0, 0);
      for (const frequency of [52, 53.8, 106, 158.3, 315.7]) {
        const gain = ctx.createGain(),
          o = ctx.createOscillator();
        o.frequency.value = frequency;
        gain.gain.value = frequency > 300 ? 0.006 : 0.026;
        o.connect(gain).connect(this.cabin);
        o.start();
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }
  setVolume(value: number) {
    this.volume = value;
    this.master?.gain.setTargetAtTime(
      this.muted ? 0 : value,
      this.ctx!.currentTime,
      0.02,
    );
  }
  toggle() {
    this.muted = !this.muted;
    this.start();
    this.setVolume(this.volume);
  }
  private hiss(frequency: number, power: number, life: number, delay = 0) {
    const c = this.ctx!,
      at = c.currentTime + delay;
    const source = c.createBufferSource(),
      gain = c.createGain(),
      filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = frequency * (0.88 + 0.24 * Math.random());
    gain.gain.value = power;
    source.buffer = this.noise!;
    source.connect(filter).connect(gain).connect(this.master!);
    source.loop = true;
    source.start(at, Math.random() * 2);
    if (life) {
      gain.gain.setValueAtTime(power, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + life);
      source.stop(at + life);
    }
    return gain;
  }
  tone(hz: number, end: number, volume: number, duration: number, delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx,
      at = c.currentTime + delay,
      o = c.createOscillator(),
      g = c.createGain();
    o.frequency.setValueAtTime(hz * (0.96 + 0.08 * Math.random()), at);
    o.frequency.exponentialRampToValueAtTime(end, at + duration);
    g.gain.setValueAtTime(volume, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    o.connect(g).connect(this.master!);
    o.start(at);
    o.stop(at + duration);
  }
  reload(done: boolean) {
    if (!this.ctx) return;
    this.hiss(3600, 0.34, 0.155);
    this.tone(done ? 715 : 495, 117, 0.13, 0.115);
    this.hiss(1500, 0.4, 0.11, done ? 0.064 : 0.24);
  }
  shot(i: number) {
    if (!this.ctx) return;
    if (i >= 3) {
      this.hiss(3900, 0.63, 0.36);
      this.tone(i === 3 ? 170 : 98, 29, 0.67, 0.95);
      this.hiss(i === 3 ? 1230 : 610, 1.3, 2.1, 0.08);
      this.tone(88, i === 3 ? 490 : 231, 0.17, 1.44, 0.05);
    } else {
      this.hiss(2850 - i * 790, 0.96, 0.2 + 0.14 * i);
      this.hiss(520, 0.8, 0.44 + i * 0.18);
      this.tone(181 - 39 * i, 31, 0.65, 0.22 + 0.22 * i);
      this.hiss(3220, 0.23, 0.09, 0.04 + 0.037 * i);
    }
  }
  hit(i: number, collapse = false) {
    if (!this.ctx) return;
    const power = [0.36, 0.63, 1, 0.9, 1.22][i];
    this.hiss(288, 1.57 * power, 0.5 + power);
    this.tone(88, 23, 0.72 * power, 0.4 + 0.75 * power);
    const now = this.ctx.currentTime;
    this.cabin!.gain.cancelScheduledValues(now);
    this.cabin!.gain.setTargetAtTime(0.24 - 0.17 * power, now, 0.018);
    this.cabin!.gain.setTargetAtTime(0.26, now + 0.12, 0.37);
    if (i > 0) {
      this.hiss(506, 0.45 * power, 1.68, 0.17 + Math.random() * 0.09);
      this.tone(62, 31, 0.21 * power, 1.7, 0.32);
      this.hiss(185, 0.3 * power, 2.4, 0.51);
    }
    if (collapse) {
      this.hiss(368, 0.93, 2.45, 0.38);
      for (let j = 0; j < 11; j++) {
        const d = 0.32 + Math.random() * 1.42;
        this.hiss(1830, 0.21, 0.23, d);
        this.tone(217, 51, 0.14, 0.21, d);
      }
    }
  }
  update(fires: number) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (t < this.crackleAt) return;
    this.crackleAt = t + 0.09 + Math.random() * 0.23;
    this.fire!.gain.setTargetAtTime(Math.min(0.27, fires * 0.064), t, 0.42);
    if (fires) this.hiss(2360, 0.035 + Math.random() * 0.05, 0.061);
  }
}
