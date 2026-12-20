// Ambient soundscape: continuous looping layers whose levels follow the world state, plus
// randomly spawned events (birds, crickets are continuous, owls, frogs, hammer clinks, drips...).
import { type AudioCore, type Voice, clamp, pick, pulseCurve, rand, smoothstep } from './core';
import { vocal } from './instruments';
import { SFX, bubble, crackles } from './sfx';
import type { AmbientState, Region } from './types';

const REGIONS: readonly Region[] = ['meadow', 'village', 'forest', 'bog', 'snow', 'castle'];

export class AmbientEngine {
  private readonly ctx: AudioContext;
  private readonly nodes: AudioNode[] = [];
  private readonly srcs: AudioScheduledSourceNode[] = [];
  private readonly input: GainNode;
  private readonly wet: GainNode;
  private readonly g: Record<
    'wind' | 'whistle' | 'rainHiss' | 'rainBody' | 'leaves' | 'crickets' | 'fire' | 'murmur' | 'cave' | 'marsh',
    GainNode
  >;
  private readonly windLP: BiquadFilterNode;
  private readonly whistleA: BiquadFilterNode;
  private readonly whistleB: BiquadFilterNode;
  private readonly leavesGust: GainNode;
  private readonly murmurBP: BiquadFilterNode;

  private readonly mix: Record<Region, number> = { meadow: 1, village: 0, forest: 0, bog: 0, snow: 0, castle: 0 };
  private outdoor = 1;
  private walk = { wind: 0.5, wa: 0.4, wb: 0.6, gust: 0.5, murmur: 0.5 };
  private paramAcc = 1;
  private disposed = false;

  constructor(private readonly core: AudioCore) {
    const ctx = core.ctx;
    this.ctx = ctx;
    this.input = this.n(ctx.createGain());
    this.input.connect(core.ambient.input);
    this.wet = this.n(ctx.createGain());
    this.wet.gain.value = 0.18;
    this.input.connect(this.wet).connect(core.ambient.send);

    const gain = (): GainNode => {
      const x = this.n(ctx.createGain());
      x.gain.value = 0;
      x.connect(this.input);
      return x;
    };
    this.g = {
      wind: gain(), whistle: gain(), rainHiss: gain(), rainBody: gain(), leaves: gain(),
      crickets: gain(), fire: gain(), murmur: gain(), cave: gain(), marsh: gain(),
    };

    // wind: pink noise, slowly wandering low-pass
    this.windLP = this.filt('lowpass', 500, 0.8, this.g.wind);
    this.loop('pink', this.windLP, 0.85);
    // howling wind (snow / castle): two resonant band-passes sweeping
    this.whistleA = this.filt('bandpass', 600, 9, this.g.whistle);
    this.whistleB = this.filt('bandpass', 950, 12, this.g.whistle);
    this.loop('white', this.whistleA);
    this.loop('white', this.whistleB, 1.07);
    // rain
    const rh = this.filt('highpass', 1500, 0.7, this.filt('lowpass', 7500, 0.7, this.g.rainHiss));
    this.loop('white', rh);
    this.loop('pink', this.filt('lowpass', 900, 0.7, this.g.rainBody));
    // forest leaves rustle with gusts
    this.leavesGust = this.n(ctx.createGain());
    this.leavesGust.gain.value = 0.5;
    this.leavesGust.connect(this.g.leaves);
    this.loop('white', this.filt('bandpass', 3800, 0.6, this.leavesGust), 0.93);
    // crickets: two pulsed high sines
    for (const [f, am, chirp] of [[4600, 34, 2.3], [5150, 41, 3.1]] as const) {
      const chirpG = this.n(ctx.createGain());
      chirpG.gain.value = 0;
      chirpG.connect(this.g.crickets);
      const amG = this.n(ctx.createGain());
      amG.gain.value = 0;
      amG.connect(chirpG);
      this.osc('sine', f, amG);
      const s1 = this.n(ctx.createWaveShaper());
      s1.curve = pulseCurve(2);
      s1.connect(amG.gain);
      this.osc('sine', am, s1);
      const s2 = this.n(ctx.createWaveShaper());
      s2.curve = pulseCurve(5);
      s2.connect(chirpG.gain);
      this.osc('sine', chirp, s2);
    }
    // fire roar
    this.loop('brown', this.filt('lowpass', 380, 0.7, this.g.fire));
    // village murmur: babble-ish band-passed noise
    this.murmurBP = this.filt('bandpass', 450, 2, this.g.murmur);
    this.loop('pink', this.murmurBP, 0.9);
    this.loop('pink', this.filt('bandpass', 1100, 4, this.g.murmur), 1.1);
    // cave drone + bog air
    this.loop('brown', this.filt('lowpass', 110, 0.7, this.g.cave), 0.8);
    this.loop('brown', this.filt('lowpass', 260, 0.7, this.g.marsh), 1.05);
  }

  private n<N extends AudioNode>(node: N): N {
    this.nodes.push(node);
    return node;
  }
  private filt(type: BiquadFilterType, f: number, Q: number, dest: AudioNode): BiquadFilterNode {
    const x = this.n(this.ctx.createBiquadFilter());
    x.type = type;
    x.frequency.value = f;
    x.Q.value = Q;
    x.connect(dest);
    return x;
  }
  private loop(color: 'white' | 'pink' | 'brown', dest: AudioNode, rate = 1): void {
    const s = this.n(this.ctx.createBufferSource());
    s.buffer = this.core.noise[color];
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(dest);
    s.start(this.ctx.currentTime, Math.random() * s.buffer.duration);
    this.srcs.push(s);
  }
  private osc(type: OscillatorType, f: number, dest: AudioNode): void {
    const o = this.n(this.ctx.createOscillator());
    o.type = type;
    o.frequency.value = f * rand(0.98, 1.02);
    o.connect(dest);
    o.start();
    this.srcs.push(o);
  }

  private set(g: GainNode | AudioParam, target: number, tc = 0.8): void {
    const p = g instanceof GainNode ? g.gain : g;
    p.setTargetAtTime(target, this.ctx.currentTime, tc);
  }

  update(s: AmbientState, dtIn: number): void {
    if (this.disposed) return;
    const dt = clamp(Number.isFinite(dtIn) ? dtIn : 0, 0, 0.5);
    // smooth region / indoor transitions
    const k = Math.min(1, dt / 2.5);
    for (const r of REGIONS) this.mix[r] += ((s.region === r ? 1 : 0) - this.mix[r]) * k;
    this.outdoor += ((s.underground ? 0 : 1) - this.outdoor) * Math.min(1, dt / 1.5);
    const out = this.outdoor;
    const under = 1 - out;
    const m = this.mix;
    const sun = -Math.cos(2 * Math.PI * (((s.dayTime % 1) + 1) % 1));
    const day = smoothstep(-0.2, 0.25, sun);
    const night = 1 - day;
    const rain = clamp(s.rain, 0, 1);
    const wind = clamp(s.wind, 0, 1);
    const fire = clamp(s.nearFire, 0, 1);

    const W = this.walk;
    const wander = (x: number, speed: number): number => clamp(x + (Math.random() - 0.5) * speed * dt, 0, 1);
    W.wind = wander(W.wind, 0.8);
    W.wa = wander(W.wa, 1.2);
    W.wb = wander(W.wb, 1.2);
    W.gust = wander(W.gust, 1.5);
    W.murmur = wander(W.murmur, 2.5);

    this.paramAcc += dt;
    if (this.paramAcc >= 0.1) {
      this.paramAcc = 0;
      const g = this.g;
      this.set(g.wind, out * clamp((0.1 + 0.5 * wind) * (1 + 0.6 * m.snow + 0.3 * m.castle) * (1 - 0.3 * m.village), 0, 1) * 0.55);
      this.set(this.windLP.frequency, 250 + 1000 * W.wind * (0.4 + wind), 0.5);
      this.set(g.whistle, out * (m.snow * (0.18 + 0.4 * wind) + m.castle * 0.08 + wind * wind * 0.06) * 0.5);
      const sb = m.snow * 300;
      this.set(this.whistleA.frequency, 350 + sb + 900 * W.wa, 0.6);
      this.set(this.whistleB.frequency, 500 + sb + 1000 * W.wb, 0.6);
      this.set(g.rainHiss, out * Math.pow(rain, 1.2) * 0.2 + under * rain * 0.02);
      this.set(g.rainBody, out * rain * 0.28);
      this.set(g.leaves, out * m.forest * (0.05 + 0.22 * wind) * 0.8);
      this.set(this.leavesGust.gain, 0.25 + 0.75 * W.gust, 0.4);
      const cricketHabitat = m.meadow + m.village * 0.5 + m.forest * 0.6 + m.bog * 0.7 + m.castle * 0.2;
      this.set(g.crickets, out * night * cricketHabitat * (1 - rain * 0.85) * 0.035);
      this.set(g.fire, fire * 0.3, 0.3);
      this.set(g.murmur, out * m.village * (0.012 + 0.025 * day) * (1 - rain * 0.5));
      this.set(this.murmurBP.frequency, 320 + 450 * W.murmur, 0.15);
      this.set(g.cave, under * 0.35);
      this.set(g.marsh, out * m.bog * 0.1);
      this.set(this.wet.gain, 0.18 + 0.5 * under, 1);
    }

    // ---- random events (Poisson: P = 1 - e^(-rate*dt)) ----
    const ev = (rate: number, fn: () => void): void => {
      if (rate > 0 && Math.random() < 1 - Math.exp(-rate * dt)) {
        try {
          fn();
        } catch {
          /* ignore */
        }
      }
    };
    const dryness = 1 - rain * 0.85;
    ev(out * day * dryness * (m.meadow * 0.35 + m.forest * 0.85 + m.village * 0.15 + m.bog * 0.12 + m.castle * 0.03 + m.snow * 0.02), () => this.bird(m.forest > 0.5));
    ev(out * night * (m.forest * 0.045 + m.meadow * 0.02 + m.bog * 0.02 + m.castle * 0.02), () => this.owl());
    ev(out * night * (m.forest * 0.015 + m.snow * 0.03 + m.meadow * 0.008), () => this.distantWolf());
    ev(out * m.bog * (0.4 + 0.8 * night), () => this.frog());
    ev(out * m.bog * 0.45, () => this.bubbles());
    ev(out * m.village * day * 0.08 * dryness, () => this.hammer());
    ev(out * (m.castle * 0.05 + m.meadow * 0.006 + m.bog * 0.02) * (0.4 + day * 0.6), () => this.crow());
    ev(out * rain * 6, () => this.drip());
    ev(under * 0.45, () => this.caveDrip());
    ev(fire * 7, () => this.crackle(fire));
  }

  // ---- event voices ----
  private voice(gain: number, pan: number, reverb: number, lowpass?: number): Voice {
    const under = 1 - this.outdoor;
    return this.core.voice('ambient', this.ctx.currentTime + 0.02, { gain, pan, reverb: reverb + under * 0.4, lowpass });
  }

  private bird(forest: boolean): void {
    const v = this.voice(rand(0.035, 0.09), rand(-0.85, 0.85), 0.25, rand(5000, 12000));
    const kind = forest ? pick(['trill', 'warble', 'warble', 'whistle', 'chirps']) : pick(['trill', 'whistle', 'chirps', 'warble']);
    if (kind === 'trill') {
      const base = rand(3000, 4500);
      const n = 4 + Math.floor(Math.random() * 6);
      const gap = rand(0.05, 0.08);
      const mod = v.gain(rand(150, 350));
      v.osc('sine', rand(70, 120), 0, n * gap + 0.1, mod);
      for (let i = 0; i < n; i++) {
        const g = v.gain(0, v.out);
        v.ad(g.gain, i * gap, 0.005, 0.8, 0.04);
        const o = v.osc('sine', base, i * gap, 0.05, g);
        mod.connect(o.frequency);
        v.sweep(o.frequency, i * gap, base * 1.15, base * 0.85, 0.045);
      }
    } else if (kind === 'whistle') {
      const f0 = rand(2000, 3200);
      const notes = [f0, f0 * rand(0.74, 0.86)];
      if (Math.random() < 0.5) notes.push(f0 * rand(1.02, 1.12));
      let t = 0;
      for (const f of notes) {
        const d = rand(0.15, 0.24);
        const g = v.gain(0, v.out);
        v.adsr(g.gain, t, 0.02, 0.7, 0.03, 0.6, d - 0.06, 0.05);
        const o = v.osc('sine', f, t, d + 0.05, g);
        v.path(o.frequency, t, d, [f * 1.05, f, f * 0.97]);
        t += d + rand(0.05, 0.12);
      }
    } else if (kind === 'warble') {
      const d = rand(0.6, 1.2);
      const g = v.gain(0, v.out);
      v.swell(g.gain, 0, 0.05, 0.6, d - 0.1, 0.05);
      const flutter = v.gain(0.5, v.out);
      g.disconnect();
      g.connect(flutter);
      v.lfo(rand(14, 22), 0.5, 0, d, flutter.gain);
      const o = v.osc('sine', 3000, 0, d + 0.05, g);
      const pts: number[] = [];
      for (let i = 0; i < 12; i++) pts.push(rand(2400, 5200));
      v.path(o.frequency, 0, d, pts);
    } else {
      const n = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) {
        const g = v.gain(0, v.out);
        v.ad(g.gain, i * 0.12, 0.003, 0.8, 0.035);
        const o = v.osc('sine', 5000, i * 0.12, 0.05, g);
        v.sweep(o.frequency, i * 0.12, rand(4500, 5500), rand(2300, 2800), 0.03);
      }
    }
  }

  private owl(): void {
    const v = this.voice(0.11, rand(-0.7, 0.7), 0.5, 1800);
    const f = rand(330, 400);
    const lp = v.filter('lowpass', 900, 0.7, v.out);
    const hoots: readonly (readonly [number, number])[] = Math.random() < 0.5 ? [[0, 0.35], [0.55, 0.18], [0.8, 0.5]] : [[0, 0.45], [0.7, 0.55]];
    for (const [at, d] of hoots) {
      const g = v.gain(0, lp);
      v.adsr(g.gain, at, 0.06, 0.8, 0.05, 0.7, d - 0.15, 0.15);
      const o = v.osc('sine', f, at, d + 0.05, g);
      v.path(o.frequency, at, d, [f * 0.95, f, f * 0.93]);
      const g2 = v.gain(0, lp);
      v.adsr(g2.gain, at, 0.06, 0.1, 0.05, 0.08, d - 0.15, 0.15);
      v.osc('sine', f * 2, at, d + 0.05, g2);
    }
  }

  private distantWolf(): void {
    const v = this.voice(0.13, rand(-0.8, 0.8), 0.7, 2200);
    SFX.wolfHowl.fn(v, rand(0.9, 1.05));
  }

  private frog(): void {
    const v = this.voice(rand(0.06, 0.12), rand(-0.8, 0.8), 0.15, 2500);
    const n = 1 + Math.floor(Math.random() * 3);
    const f = rand(110, 190);
    const rate = rand(18, 30);
    for (let i = 0; i < n; i++) {
      const at = i * rand(0.32, 0.4);
      const d = rand(0.18, 0.32);
      const env = v.gain(0, v.out);
      v.adsr(env.gain, at, 0.02, 0.8, 0.05, 0.6, d - 0.06, 0.05);
      const am = v.gain(0, env);
      const sh = v.shaper(pulseCurve(2));
      sh.connect(am.gain);
      v.osc('sine', rate, at, d + 0.05, sh);
      const lp = v.filter('lowpass', 700, 6, am);
      v.osc('sawtooth', f, at, d + 0.05, lp);
    }
  }

  private bubbles(): void {
    const v = this.voice(0.6, rand(-0.6, 0.6), 0.15, 3000);
    const n = 1 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) bubble(v, i * rand(0.05, 0.14), rand(200, 380), 0.07);
  }

  private hammer(): void {
    const v = this.voice(0.05, rand(-0.7, 0.7), 0.4, 3500);
    const n = 3 + Math.floor(Math.random() * 4);
    const base = rand(1700, 2000);
    let t = 0;
    for (let i = 0; i < n; i++) {
      for (const [r, a, d] of [[1, 1, 0.35], [2.71, 0.5, 0.22], [4.1, 0.3, 0.12]] as const) {
        const g = v.gain(0, v.out);
        v.ad(g.gain, t, 0.001, a * 0.8, d);
        v.osc('sine', base * r * rand(0.998, 1.002), t, d + 0.03, g);
      }
      t += rand(0.55, 0.8);
    }
  }

  private crow(): void {
    const v = this.voice(0.06, rand(-0.8, 0.8), 0.4, 3500);
    const n = 2 + Math.floor(Math.random() * 2);
    const f = rand(450, 600);
    for (let i = 0; i < n; i++) {
      vocal(v, i * rand(0.32, 0.4), 0.25, [f * 1.1, f, f * 0.85], [[1200, 4], [2100, 6]], 0.5, { noise: 0.5, attack: 0.02 });
    }
  }

  private drip(): void {
    const v = this.voice(rand(0.02, 0.05), rand(-0.9, 0.9), 0.1);
    const f = rand(1800, 3800);
    const g = v.gain(0, v.out);
    v.ad(g.gain, 0, 0.001, 0.8, 0.04);
    const o = v.osc('sine', f, 0, 0.05, g);
    v.sweep(o.frequency, 0, f, f * 0.6, 0.04);
  }

  private caveDrip(): void {
    const v = this.voice(0.08, rand(-0.7, 0.7), 0.9);
    const f = rand(900, 1800);
    const g = v.gain(0, v.out);
    v.ad(g.gain, 0, 0.002, 0.8, 0.07);
    const o = v.osc('sine', f, 0, 0.08, g);
    v.sweep(o.frequency, 0, f, f * 1.6, 0.05);
  }

  private crackle(fire: number): void {
    const v = this.voice(0.3 * fire, rand(-0.3, 0.3), 0.1);
    crackles(v, 0, 0.15, 1 + Math.floor(Math.random() * 3), 0.6);
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.srcs) {
      try {
        s.stop();
      } catch {
        /* ignore */
      }
    }
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
  }
}
