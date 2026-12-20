// Core Web Audio plumbing: buses, procedural buffers (noise, reverb IR), voices and voice pools.
// Everything here only runs after AudioEngine.unlock() created an AudioContext.

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const chance = (p: number): boolean => Math.random() < p;
export const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)] as T;
export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export type NoiseColor = 'white' | 'pink' | 'brown';
export type PoolName = 'sfx' | 'music' | 'ambient';

/** Seamlessly looping mono noise buffer. */
function makeNoise(ctx: BaseAudioContext, color: NoiseColor, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const fade = Math.floor(sr * 0.05);
  const gen = new Float32Array(len + fade);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < gen.length; i++) {
    const w = Math.random() * 2 - 1;
    if (color === 'white') gen[i] = w;
    else if (color === 'pink') {
      // Paul Kellet's refined pink filter
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      gen[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
    } else {
      last = (last + 0.02 * w) / 1.02;
      gen[i] = last;
    }
  }
  // remove DC, crossfade the tail into the head so the loop seam is inaudible
  let mean = 0;
  for (let i = 0; i < gen.length; i++) mean += gen[i]!;
  mean /= gen.length;
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let peak = 1e-6;
  for (let i = 0; i < len; i++) {
    let s = gen[i]! - mean;
    if (i < fade) {
      const w = i / fade;
      s = s * w + (gen[len + i]! - mean) * (1 - w);
    }
    d[i] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }
  const norm = 0.9 / peak;
  for (let i = 0; i < len; i++) d[i]! *= norm;
  return buf;
}

/** Procedural stereo impulse response: early reflections + darkening decaying noise tail. */
function makeImpulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(sr * 0.012);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, decay);
      const k = 0.8 - 0.68 * t; // high frequencies die first
      lp += k * (Math.random() * 2 - 1 - lp);
      d[i] = lp * env;
    }
    for (let r = 0; r < 9; r++) {
      const at = Math.floor(sr * rand(0.012, 0.085));
      if (at < len) d[at]! += (Math.random() < 0.5 ? -1 : 1) * rand(0.25, 0.6) * (1 - r / 12);
    }
  }
  return buf;
}

/** A mixing bus with a dry path and a reverb-send path; both follow the same volume and duck. */
export class Bus {
  readonly input: GainNode;
  readonly send: GainNode;
  private readonly duckDry: GainNode;
  private readonly duckWet: GainNode;
  private readonly volDry: GainNode;
  private readonly volWet: GainNode;
  constructor(private readonly ctx: AudioContext, out: AudioNode, reverbIn: AudioNode, volume: number) {
    this.input = ctx.createGain();
    this.send = ctx.createGain();
    this.duckDry = ctx.createGain();
    this.duckWet = ctx.createGain();
    this.volDry = ctx.createGain();
    this.volWet = ctx.createGain();
    this.volDry.gain.value = volume;
    this.volWet.gain.value = volume;
    this.input.connect(this.duckDry).connect(this.volDry).connect(out);
    this.send.connect(this.duckWet).connect(this.volWet).connect(reverbIn);
  }
  setVolume(v: number): void {
    const now = this.ctx.currentTime;
    for (const g of [this.volDry, this.volWet]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(v, now, 0.05);
    }
  }
  duck(seconds: number, depth: number): void {
    const now = this.ctx.currentTime;
    for (const g of [this.duckDry, this.duckWet]) {
      const p = g.gain;
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(depth, now + 0.12);
      p.setValueAtTime(depth, now + 0.12 + seconds);
      p.linearRampToValueAtTime(1, now + 0.12 + seconds + 1.2);
    }
  }
}

export class VoicePool {
  private voices: Voice[] = [];
  constructor(readonly cap: number) {}
  add(v: Voice): void {
    this.voices.push(v);
    while (this.voices.length > this.cap) this.voices.shift()?.kill();
  }
  remove(v: Voice): void {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
  }
  get count(): number {
    return this.voices.length;
  }
  killAll(): void {
    const all = this.voices;
    this.voices = [];
    for (const v of all) v.kill();
  }
}

export interface VoiceOpts {
  gain?: number;
  pan?: number;
  /** reverb send amount 0..1 */
  reverb?: number;
  /** extra low-pass on the voice output (distance) */
  lowpass?: number;
  dest?: AudioNode;
  wet?: AudioNode;
}

/**
 * One fire-and-forget sound event. Recipes add sources/filters to it with times relative
 * to the voice start (`at` in seconds). When every source has ended all nodes are disconnected.
 */
export class Voice {
  readonly ctx: AudioContext;
  readonly out: GainNode;
  private readonly srcs: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private live = 0;
  private dead = false;
  private cleaned = false;

  constructor(
    private readonly core: AudioCore,
    private readonly pool: VoicePool,
    readonly t: number,
    o: VoiceOpts & { dest: AudioNode; wet: AudioNode },
  ) {
    const ctx = core.ctx;
    this.ctx = ctx;
    this.out = this.track(ctx.createGain());
    this.out.gain.value = o.gain ?? 1;
    let tail: AudioNode = this.out;
    if (o.lowpass !== undefined && o.lowpass < 16000) {
      const f = this.track(ctx.createBiquadFilter());
      f.type = 'lowpass';
      f.frequency.value = Math.max(200, o.lowpass);
      f.Q.value = 0.5;
      tail.connect(f);
      tail = f;
    }
    if (o.pan) {
      const p = this.track(ctx.createStereoPanner());
      p.pan.value = clamp(o.pan, -1, 1);
      tail.connect(p);
      tail = p;
    }
    tail.connect(o.dest);
    if (o.reverb && o.reverb > 0) {
      const s = this.track(ctx.createGain());
      s.gain.value = o.reverb;
      tail.connect(s);
      s.connect(o.wet);
    }
    pool.add(this);
  }

  private track<N extends AudioNode>(n: N): N {
    this.nodes.push(n);
    return n;
  }

  /** absolute context time for a voice-relative offset */
  T(at: number): number {
    return this.t + at;
  }

  private addSrc(s: AudioScheduledSourceNode, at: number, dur: number): void {
    this.srcs.push(s);
    this.live++;
    s.onended = () => {
      this.live--;
      if (this.live <= 0) this.cleanup();
    };
    const start = this.T(at);
    s.start(start);
    s.stop(start + Math.max(0.01, dur));
  }

  osc(type: OscillatorType, freq: number, at: number, dur: number, dest: AudioNode = this.out, detune = 0): OscillatorNode {
    const o = this.track(this.ctx.createOscillator());
    o.type = type;
    o.frequency.setValueAtTime(clamp(freq, 1, 20000), this.T(at));
    if (detune) o.detune.value = detune;
    o.connect(dest);
    this.addSrc(o, at, dur);
    return o;
  }

  /** Low-frequency oscillator routed through a depth gain into `param`. */
  lfo(freq: number, depth: number, at: number, dur: number, param: AudioParam, type: OscillatorType = 'sine'): GainNode {
    const g = this.gain(depth);
    g.connect(param);
    this.osc(type, freq, at, dur, g);
    return g;
  }

  noise(color: NoiseColor, at: number, dur: number, dest: AudioNode = this.out, rate = 1): AudioBufferSourceNode {
    const s = this.track(this.ctx.createBufferSource());
    const buf = this.core.noise[color];
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(dest);
    this.srcs.push(s);
    this.live++;
    s.onended = () => {
      this.live--;
      if (this.live <= 0) this.cleanup();
    };
    const start = this.T(at);
    s.start(start, Math.random() * buf.duration);
    s.stop(start + Math.max(0.01, dur));
    return s;
  }

  buffer(buf: AudioBuffer, at: number, dest: AudioNode = this.out, rate = 1): AudioBufferSourceNode {
    const s = this.track(this.ctx.createBufferSource());
    s.buffer = buf;
    s.playbackRate.value = rate;
    s.connect(dest);
    this.addSrc(s, at, buf.duration / rate + 0.02);
    return s;
  }

  gain(value: number, dest?: AudioNode): GainNode {
    const g = this.track(this.ctx.createGain());
    g.gain.value = value;
    if (dest) g.connect(dest);
    return g;
  }

  filter(type: BiquadFilterType, freq: number, Q: number, dest?: AudioNode, gainDb = 0): BiquadFilterNode {
    const f = this.track(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = clamp(freq, 10, 20000);
    f.Q.value = Q;
    if (gainDb) f.gain.value = gainDb;
    if (dest) f.connect(dest);
    return f;
  }

  shaper(curve: Float32Array<ArrayBuffer>, dest?: AudioNode): WaveShaperNode {
    const w = this.track(this.ctx.createWaveShaper());
    w.curve = curve;
    if (dest) w.connect(dest);
    return w;
  }

  pan(value: number, dest?: AudioNode): StereoPannerNode {
    const p = this.track(this.ctx.createStereoPanner());
    p.pan.value = clamp(value, -1, 1);
    if (dest) p.connect(dest);
    return p;
  }

  // ---- envelope helpers (times relative to voice start) ----

  /** attack to peak, exponential decay to silence */
  ad(param: AudioParam, at: number, attack: number, peak: number, decay: number): void {
    const t0 = this.T(at);
    const pk = Math.max(peak, 1e-4);
    param.setValueAtTime(0, t0);
    param.linearRampToValueAtTime(pk, t0 + Math.max(0.001, attack));
    param.exponentialRampToValueAtTime(1e-4, t0 + Math.max(0.001, attack) + Math.max(0.005, decay));
    param.setValueAtTime(0, t0 + attack + decay + 0.001);
  }

  /** attack, decay to sustain, hold until `hold` (relative), release */
  adsr(param: AudioParam, at: number, a: number, peak: number, d: number, sus: number, hold: number, r: number): void {
    const t0 = this.T(at);
    const pk = Math.max(peak, 1e-4);
    const s = Math.max(sus, 1e-4);
    const tA = t0 + Math.max(0.001, a);
    const tD = tA + Math.max(0.001, d);
    const tH = Math.max(tD, this.T(at + hold));
    param.setValueAtTime(0, t0);
    param.linearRampToValueAtTime(pk, tA);
    param.exponentialRampToValueAtTime(s, tD);
    param.setValueAtTime(s, tH);
    param.exponentialRampToValueAtTime(1e-4, tH + Math.max(0.01, r));
    param.setValueAtTime(0, tH + r + 0.001);
  }

  /** slow swell: linear attack, hold, linear release (pads) */
  swell(param: AudioParam, at: number, a: number, peak: number, hold: number, r: number): void {
    const t0 = this.T(at);
    param.setValueAtTime(0, t0);
    param.linearRampToValueAtTime(peak, t0 + a);
    param.setValueAtTime(peak, t0 + a + hold);
    param.linearRampToValueAtTime(0, t0 + a + hold + r);
  }

  sweep(param: AudioParam, at: number, from: number, to: number, dur: number, exp = true): void {
    const t0 = this.T(at);
    param.setValueAtTime(from, t0);
    if (exp) param.exponentialRampToValueAtTime(Math.max(1e-3, to), t0 + Math.max(0.002, dur));
    else param.linearRampToValueAtTime(to, t0 + Math.max(0.002, dur));
  }

  /** frequency path through several points over `dur` seconds (exponential segments) */
  path(param: AudioParam, at: number, dur: number, pts: readonly number[]): void {
    if (pts.length === 0) return;
    const t0 = this.T(at);
    param.setValueAtTime(Math.max(1e-3, pts[0]!), t0);
    const n = pts.length - 1;
    for (let i = 1; i <= n; i++) param.exponentialRampToValueAtTime(Math.max(1e-3, pts[i]!), t0 + (dur * i) / n);
  }

  /** Steal this voice: fast fade, stop everything. */
  kill(): void {
    if (this.dead) return;
    this.dead = true;
    try {
      const now = this.ctx.currentTime;
      const g = this.out.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.04);
      for (const s of this.srcs) {
        try {
          s.stop(now + 0.06);
        } catch {
          /* already stopped */
        }
      }
    } catch {
      /* context closed */
    }
    setTimeout(() => this.cleanup(), 400);
  }

  private cleanup(): void {
    if (this.cleaned) return;
    this.cleaned = true;
    this.pool.remove(this);
    for (const s of this.srcs) s.onended = null;
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.srcs.length = 0;
    this.nodes.length = 0;
  }
}

/** The shared audio graph. */
export class AudioCore {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  /** final output (after compressor + limiter) */
  readonly output: DynamicsCompressorNode;
  readonly muffle: BiquadFilterNode;
  readonly reverbIn: GainNode;
  readonly music: Bus;
  readonly sfx: Bus;
  readonly ambient: Bus;
  readonly noise: Record<NoiseColor, AudioBuffer>;
  readonly pools: Record<PoolName, VoicePool> = {
    sfx: new VoicePool(32),
    music: new VoicePool(96),
    ambient: new VoicePool(28),
  };
  private readonly nodes: AudioNode[] = [];

  constructor(ctx: AudioContext, vol: { master: number; music: number; sfx: number; ambient: number }) {
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(ctx.destination);
    this.output = limiter;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.3;
    comp.connect(limiter);

    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    this.muffle.Q.value = 0.6;
    this.muffle.connect(comp);

    this.master = ctx.createGain();
    this.master.gain.value = vol.master;
    this.master.connect(this.muffle);

    const convolver = ctx.createConvolver();
    convolver.buffer = makeImpulse(ctx, 2.6, 2.8);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = 0.55;
    convolver.connect(reverbOut).connect(this.master);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 180;
    this.reverbIn = ctx.createGain();
    this.reverbIn.connect(hp).connect(convolver);

    this.music = new Bus(ctx, this.master, this.reverbIn, vol.music);
    this.sfx = new Bus(ctx, this.master, this.reverbIn, vol.sfx);
    this.ambient = new Bus(ctx, this.master, this.reverbIn, vol.ambient);

    this.noise = {
      white: makeNoise(ctx, 'white', 3),
      pink: makeNoise(ctx, 'pink', 3),
      brown: makeNoise(ctx, 'brown', 4),
    };
    this.nodes.push(limiter, comp, this.muffle, this.master, convolver, reverbOut, hp, this.reverbIn);
  }

  bus(pool: PoolName): Bus {
    return pool === 'music' ? this.music : pool === 'sfx' ? this.sfx : this.ambient;
  }

  voice(pool: PoolName, t: number, o: VoiceOpts = {}): Voice {
    const bus = this.bus(pool);
    return new Voice(this, this.pools[pool], t, { ...o, dest: o.dest ?? bus.input, wet: o.wet ?? bus.send });
  }

  setMuffle(amount: number): void {
    const a = clamp(amount, 0, 1);
    const f = 20000 * Math.pow(350 / 20000, a);
    const now = this.ctx.currentTime;
    this.muffle.frequency.cancelScheduledValues(now);
    this.muffle.frequency.setTargetAtTime(f, now, 0.12);
  }

  setMaster(v: number): void {
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(v, now, 0.05);
  }

  killAll(): void {
    for (const p of Object.values(this.pools)) p.killAll();
  }
}

/** soft-clip curve for gentle saturation */
export function softClipCurve(amount: number, n = 1024): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  const k = Math.max(0.01, amount);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / norm;
  }
  return c;
}

/** half-wave rectify + power: turns a sine LFO into sharp positive pulses (crickets, frogs) */
export function pulseCurve(power: number, n = 512): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = x > 0 ? Math.pow(x, power) : 0;
  }
  return c;
}
