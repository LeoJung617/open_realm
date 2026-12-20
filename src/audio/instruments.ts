// Shared synthesized instruments. Each adds sources to an existing Voice at a voice-relative time,
// so both the music director and SFX recipes (fanfares, chimes) use the same timbres.
import { type Voice, mtof, rand, softClipCurve } from './core';

// ---------------------------------------------------------------------------
// Karplus-Strong plucked strings, rendered once per note into a cached buffer.
// ---------------------------------------------------------------------------
export type PluckKind = 'lute' | 'harp';
const KS_RATE = 24000;
const ksCache = new Map<string, { buf: AudioBuffer; rate: number }>();

function ksBuffer(ctx: BaseAudioContext, midi: number, kind: PluckKind): { buf: AudioBuffer; rate: number } {
  const key = kind + midi;
  const hit = ksCache.get(key);
  if (hit) return hit;
  const f = mtof(midi);
  const N = Math.max(2, Math.round(KS_RATE / f));
  const dur = kind === 'harp' ? 2.8 : 1.7;
  const t60 = kind === 'harp' ? 2.6 : 1.25;
  const stretch = kind === 'harp' ? 0.32 : 0.5; // 0.5 = darkest/fastest high-frequency loss
  const loss = Math.pow(10, -3 / (f * t60));
  const len = Math.floor(KS_RATE * dur);
  const buf = ctx.createBuffer(1, len, KS_RATE);
  const out = buf.getChannelData(0);
  const line = new Float32Array(N);
  // excitation: low-passed noise (softer for lute = finger pluck, brighter for harp)
  const bright = kind === 'harp' ? 0.75 : 0.42;
  let lp = 0;
  let mean = 0;
  for (let i = 0; i < N; i++) {
    lp += bright * (Math.random() * 2 - 1 - lp);
    line[i] = lp;
    mean += lp;
  }
  mean /= N;
  // pluck position comb: removes some harmonics like plucking 1/5 along the string
  const pos = Math.max(1, Math.floor(N / 5));
  const exc = new Float32Array(N);
  for (let i = 0; i < N; i++) exc[i] = line[i]! - mean - 0.6 * (line[(i + pos) % N]! - mean);
  line.set(exc);
  let idx = 0;
  let peak = 1e-6;
  for (let n = 0; n < len; n++) {
    const cur = line[idx]!;
    const nxt = line[(idx + 1) % N]!;
    out[n] = cur;
    const a = Math.abs(cur);
    if (a > peak) peak = a;
    line[idx] = loss * ((1 - stretch) * cur + stretch * nxt);
    idx = (idx + 1) % N;
  }
  const fadeLen = Math.floor(KS_RATE * 0.08);
  const norm = 0.8 / peak;
  for (let n = 0; n < len; n++) {
    let g = norm;
    if (n > len - fadeLen) g *= (len - n) / fadeLen;
    out[n]! *= g;
  }
  const entry = { buf, rate: (f * N) / KS_RATE };
  if (ksCache.size > 72) {
    const first = ksCache.keys().next().value;
    if (first !== undefined) ksCache.delete(first);
  }
  ksCache.set(key, entry);
  return entry;
}

export function clearInstrumentCache(): void {
  ksCache.clear();
}

/** Plucked lute (warm, short) or harp (bright, long). */
export function pluck(v: Voice, at: number, midi: number, vel: number, kind: PluckKind, dest: AudioNode = v.out): void {
  const m = Math.round(midi);
  const { buf, rate } = ksBuffer(v.ctx, m, kind);
  const detune = Math.pow(2, (midi - m + rand(-0.04, 0.04)) / 12);
  const g = v.gain(vel, dest);
  if (kind === 'lute') {
    const lpf = v.filter('lowpass', 1600 + vel * 2600, 0.6, g);
    const body = v.filter('peaking', 240, 1.2, lpf, 4);
    const hp = v.filter('highpass', 75, 0.7, body);
    v.buffer(buf, at, hp, rate * detune);
  } else {
    const lpf = v.filter('lowpass', 5200, 0.5, g);
    v.buffer(buf, at, lpf, rate * detune);
  }
}

/** Recorder / wooden flute: sine + soft harmonics + breath noise + delayed vibrato. */
export function flute(v: Voice, at: number, midi: number, dur: number, vel: number, dest: AudioNode = v.out): void {
  const f = mtof(midi);
  const env = v.gain(0, dest);
  const lpf = v.filter('lowpass', 3800, 0.5, env);
  v.adsr(env.gain, at, 0.07, vel, 0.12, vel * 0.8, dur, 0.18);
  const total = dur + 0.3;
  const o1 = v.osc('sine', f, at, total, lpf);
  const h2g = v.gain(0.12, lpf);
  const o2 = v.osc('triangle', f * 2, at, total, h2g);
  const vib = v.gain(0);
  vib.connect(o1.frequency);
  const vib2 = v.gain(0);
  vib2.connect(o2.frequency);
  vib.gain.setValueAtTime(0, v.T(at));
  vib.gain.linearRampToValueAtTime(f * 0.007, v.T(at + Math.min(0.45, dur)));
  vib2.gain.setValueAtTime(0, v.T(at));
  vib2.gain.linearRampToValueAtTime(f * 0.014, v.T(at + Math.min(0.45, dur)));
  const vr = rand(4.6, 5.4);
  v.osc('sine', vr, at, total, vib);
  v.osc('sine', vr, at, total, vib2);
  // breath: chiff at onset then a little air
  const bg = v.gain(0, env);
  const bp = v.filter('bandpass', Math.min(9000, f * 2.2), 1.2, bg);
  bg.gain.setValueAtTime(0, v.T(at));
  bg.gain.linearRampToValueAtTime(0.5, v.T(at + 0.02));
  bg.gain.exponentialRampToValueAtTime(0.09, v.T(at + 0.14));
  v.noise('white', at, total, bp);
}

/** Bowed low strings: detuned saws through a low-pass. */
export function strings(v: Voice, at: number, midi: number, dur: number, vel: number, attack = 0.04, dest: AudioNode = v.out, bright = 0.5): void {
  const f = mtof(midi);
  const env = v.gain(0, dest);
  const lpf = v.filter('lowpass', 350 + bright * 2400 * (0.5 + vel), 0.8, env);
  v.adsr(env.gain, at, attack, vel, 0.1, vel * 0.75, dur, Math.max(0.12, attack * 1.5));
  const total = dur + attack * 1.5 + 0.2;
  const vib = v.gain(0);
  vib.gain.setValueAtTime(0, v.T(at));
  vib.gain.linearRampToValueAtTime(7, v.T(at + Math.min(0.6, dur)));
  v.osc('sine', rand(5, 6), at, total, vib);
  for (const c of [-9, 0, 8]) {
    const o = v.osc('sawtooth', f, at, total, lpf, c + rand(-2, 2));
    vib.connect(o.detune);
  }
}

export type Vowel = 'a' | 'o' | 'u' | 'e';
const FORMANTS: Record<Vowel, readonly [number, number, number]> = {
  a: [700, 1150, 2500],
  o: [450, 800, 2700],
  u: [330, 700, 2450],
  e: [420, 1750, 2550],
};

/** Choir-like pad: detuned saws -> parallel formant band-passes, slow swell, shared vibrato. */
export function choir(v: Voice, at: number, midis: readonly number[], dur: number, vel: number, vowel: Vowel = 'a', attack = 1.6, release = 1.8, dest: AudioNode = v.out): void {
  const env = v.gain(0, dest);
  v.swell(env.gain, at, attack, vel, Math.max(0, dur - attack), release);
  const total = dur + release + 0.1;
  const mix = v.gain(0.22);
  const fm = FORMANTS[vowel];
  const fg = [1.0, 0.55, 0.22];
  const out = v.filter('lowpass', 3200, 0.5, env);
  for (let i = 0; i < 3; i++) {
    const g = v.gain(fg[i]! * 2.2, out);
    const bp = v.filter('bandpass', fm[i]!, 5 + i * 2, g);
    mix.connect(bp);
  }
  const body = v.filter('lowpass', 700, 0.5, v.gain(0.45, out));
  mix.connect(body);
  const vib = v.gain(5);
  v.osc('sine', rand(4.4, 5.2), at, total, vib);
  for (const m of midis) {
    const f = mtof(m);
    for (const c of [-11, 3, 13]) {
      const o = v.osc('sawtooth', f, at, total, mix, c + rand(-3, 3));
      vib.connect(o.detune);
    }
  }
  const breath = v.gain(0.05);
  breath.connect(mix);
  v.noise('pink', at, total, breath);
}

/** Low drone: triangle + quiet saw through a slowly breathing low-pass. */
export function drone(v: Voice, at: number, midis: readonly number[], dur: number, vel: number, dest: AudioNode = v.out): void {
  const env = v.gain(0, dest);
  const fade = Math.min(3, dur * 0.3);
  v.swell(env.gain, at, fade, vel, Math.max(0, dur - fade * 2), fade);
  const lpf = v.filter('lowpass', 420, 0.7, env);
  v.lfo(rand(0.05, 0.11), 160, at, dur, lpf.frequency);
  for (const m of midis) {
    const f = mtof(m);
    v.osc('triangle', f, at, dur, lpf, rand(-4, 4));
    const sg = v.gain(0.22, lpf);
    v.osc('sawtooth', f, at, dur, sg, rand(-6, 6));
  }
}

/** Frame drum, low open stroke. */
export function drumLow(v: Voice, at: number, vel: number, dest: AudioNode = v.out, pitch = 1): void {
  const g = v.gain(0, dest);
  v.ad(g.gain, at, 0.002, vel, 0.42);
  const o = v.osc('sine', 120 * pitch, at, 0.5, g);
  v.sweep(o.frequency, at, 125 * pitch, 58 * pitch, 0.1);
  const rg = v.gain(0, dest);
  v.ad(rg.gain, at, 0.002, vel * 0.18, 0.22);
  v.osc('triangle', 185 * pitch, at, 0.3, rg);
  const ng = v.gain(0, dest);
  v.ad(ng.gain, at, 0.001, vel * 0.5, 0.06);
  v.noise('pink', at, 0.1, v.filter('lowpass', 500, 0.7, ng));
}

/** Frame drum, rim slap. */
export function drumSlap(v: Voice, at: number, vel: number, dest: AudioNode = v.out): void {
  const ng = v.gain(0, dest);
  v.ad(ng.gain, at, 0.001, vel * 0.7, 0.09);
  v.noise('white', at, 0.12, v.filter('bandpass', rand(850, 1050), 1.3, ng));
  const g = v.gain(0, dest);
  v.ad(g.gain, at, 0.001, vel * 0.35, 0.07);
  v.osc('sine', rand(320, 350), at, 0.1, g);
}

/** Deep war drum for boss fights. */
export function drumBoom(v: Voice, at: number, vel: number, dest: AudioNode = v.out): void {
  const sat = v.shaper(softClipCurve(1.6), dest);
  const g = v.gain(0, sat);
  v.ad(g.gain, at, 0.003, vel, 1.1);
  const o = v.osc('sine', 72, at, 1.2, g);
  v.sweep(o.frequency, at, 78, 36, 0.45);
  const ng = v.gain(0, dest);
  v.ad(ng.gain, at, 0.002, vel * 0.6, 0.18);
  v.noise('brown', at, 0.25, v.filter('lowpass', 380, 0.8, ng));
}

/** Inharmonic church-ish bell. */
const BELL_PARTIALS: readonly (readonly [number, number, number])[] = [
  [0.5, 0.5, 1.0],
  [1.0, 1.0, 0.8],
  [1.19, 0.6, 0.6],
  [1.5, 0.45, 0.5],
  [2.0, 0.4, 0.4],
  [2.51, 0.28, 0.3],
  [2.66, 0.2, 0.25],
  [3.01, 0.16, 0.2],
  [4.17, 0.09, 0.14],
];
export function bell(v: Voice, at: number, midi: number, vel: number, decay = 3, dest: AudioNode = v.out): void {
  const f = mtof(midi);
  for (const [ratio, amp, dk] of BELL_PARTIALS) {
    const pf = f * ratio;
    if (pf > 14000) continue;
    const g = v.gain(0, dest);
    v.ad(g.gain, at, 0.002, vel * amp * 0.5, decay * dk);
    v.osc('sine', pf * rand(0.998, 1.002), at, decay * dk + 0.05, g);
  }
}

/** Soft brass: detuned saws with a filter "blat" and a small pitch scoop. */
export function brass(v: Voice, at: number, midi: number, dur: number, vel: number, dest: AudioNode = v.out): void {
  const f = mtof(midi);
  const env = v.gain(0, dest);
  v.adsr(env.gain, at, 0.05, vel, 0.15, vel * 0.7, dur, 0.25);
  const lpf = v.filter('lowpass', 400, 1.4, env);
  const t0 = v.T(at);
  lpf.frequency.setValueAtTime(350, t0);
  lpf.frequency.linearRampToValueAtTime(900 + 2600 * vel, t0 + 0.07);
  lpf.frequency.exponentialRampToValueAtTime(700 + 900 * vel, t0 + 0.3);
  const total = dur + 0.35;
  for (const c of [-6, 5]) {
    const o = v.osc('sawtooth', f, at, total, lpf, c);
    o.detune.setValueAtTime(c - 35, t0);
    o.detune.linearRampToValueAtTime(c, t0 + 0.06);
  }
  const sub = v.gain(0.3, lpf);
  v.osc('triangle', f / 2, at, total, sub);
}

/** Simple sine chime with an octave partial (UI / magic). */
export function chime(v: Voice, at: number, freq: number, vel: number, decay = 0.9, dest: AudioNode = v.out): void {
  const g = v.gain(0, dest);
  v.ad(g.gain, at, 0.003, vel, decay);
  v.osc('sine', freq, at, decay + 0.05, g);
  const g2 = v.gain(0, dest);
  v.ad(g2.gain, at, 0.002, vel * 0.3, decay * 0.5);
  v.osc('sine', freq * 2.01, at, decay * 0.5 + 0.05, g2);
  const g3 = v.gain(0, dest);
  v.ad(g3.gain, at, 0.001, vel * 0.12, decay * 0.25);
  v.osc('sine', freq * 3.98, at, decay * 0.25 + 0.05, g3);
}

/** Vocal-ish creature/human sound: saw (+ optional noise) through formant filters along a pitch path. */
export function vocal(
  v: Voice,
  at: number,
  dur: number,
  pitch: readonly number[],
  formants: readonly (readonly [number, number])[],
  vel: number,
  opts: { noise?: number; attack?: number; release?: number; vibrato?: number; vibratoRate?: number; dest?: AudioNode; wave?: OscillatorType } = {},
): OscillatorNode {
  const dest = opts.dest ?? v.out;
  const env = v.gain(0, dest);
  const a = opts.attack ?? 0.03;
  const r = opts.release ?? Math.min(0.25, dur * 0.4);
  v.adsr(env.gain, at, a, vel, 0.05, vel * 0.85, Math.max(a + 0.05, dur - r), r);
  const mix = v.gain(1);
  for (const [ff, q] of formants) {
    const bp = v.filter('bandpass', ff, q, v.gain(1.6, env));
    mix.connect(bp);
  }
  mix.connect(v.filter('lowpass', 500, 0.5, v.gain(0.25, env)));
  const o = v.osc(opts.wave ?? 'sawtooth', pitch[0] ?? 200, at, dur + 0.05, mix);
  v.path(o.frequency, at, dur, pitch);
  if (opts.vibrato) v.lfo(opts.vibratoRate ?? 5.5, opts.vibrato, at, dur + 0.05, o.detune);
  if (opts.noise) {
    const ng = v.gain(opts.noise, mix);
    v.noise('pink', at, dur + 0.05, ng);
  }
  return o;
}
