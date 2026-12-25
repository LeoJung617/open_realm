// Procedural SFX recipes. Every sound is built from oscillators, noise buffers, filters and envelopes.
import { type Voice, chance, mtof, pick, rand, softClipCurve } from './core';
import { bell, brass, chime, choir, drumBoom, drumLow, pluck, strings, vocal } from './instruments';
import type { SfxName } from './types';

type Recipe = (v: Voice, p: number) => void;
export interface SfxDef {
  fn: Recipe;
  /** base gain */
  gain: number;
  /** reverb send */
  reverb: number;
  /** musical sound: no random pitch drift (would clash with the score) */
  tonal?: boolean;
  /** auto-duck music for this many seconds */
  duck?: number;
}

// ---------------------------------------------------------------------------
// small building blocks
// ---------------------------------------------------------------------------
function nz(
  v: Voice, at: number, dur: number, color: 'white' | 'pink' | 'brown', type: BiquadFilterType, f: number, Q: number, peak: number,
  attack = 0.002, dest: AudioNode = v.out, rate = 1,
): { f: BiquadFilterNode; g: GainNode; src: AudioBufferSourceNode } {
  const g = v.gain(0, dest);
  v.ad(g.gain, at, attack, peak, Math.max(0.005, dur - attack));
  const flt = v.filter(type, f, Q, g);
  const src = v.noise(color, at, dur + 0.03, flt, rate);
  return { f: flt, g, src };
}

function tn(
  v: Voice, at: number, type: OscillatorType, f: number, dur: number, peak: number, attack = 0.002, to?: number, dest: AudioNode = v.out,
): { o: OscillatorNode; g: GainNode } {
  const g = v.gain(0, dest);
  v.ad(g.gain, at, attack, peak, Math.max(0.005, dur - attack));
  const o = v.osc(type, f, at, dur + 0.03, g);
  if (to !== undefined) v.sweep(o.frequency, at, f, to, dur);
  return { o, g };
}

type Partial = readonly [ratio: number, amp: number, decay: number];
function partials(v: Voice, at: number, base: number, list: readonly Partial[], peak: number, dest: AudioNode = v.out): void {
  for (const [r, a, d] of list) {
    const f = base * r * rand(0.995, 1.005);
    if (f > 16000) continue;
    const g = v.gain(0, dest);
    v.ad(g.gain, at, 0.001, peak * a, d);
    v.osc('sine', f, at, d + 0.03, g);
  }
}

export function crackles(v: Voice, at: number, span: number, count: number, peak: number): void {
  for (let i = 0; i < count; i++) {
    const t = at + Math.random() * span;
    const big = chance(0.25);
    const g = v.gain(0, v.out);
    v.ad(g.gain, t, 0.0005, peak * rand(0.3, 1) * (big ? 1.3 : 1), big ? rand(0.012, 0.03) : rand(0.002, 0.008));
    const f = v.filter(big ? 'bandpass' : 'highpass', big ? rand(700, 1800) : rand(2500, 5200), big ? 1.4 : 0.7, g);
    v.noise('white', t, 0.045, f);
  }
}

export function bubble(v: Voice, at: number, f0: number, peak: number): void {
  const g = v.gain(0, v.out);
  v.ad(g.gain, at, 0.003, peak, 0.06);
  const o = v.osc('sine', f0, at, 0.08, g);
  v.sweep(o.frequency, at, f0, f0 * rand(2, 2.6), 0.055);
}

/** wooden creak: saw pulsed by a fast square through a resonant band-pass */
function creak(v: Voice, at: number, dur: number, f0: number, f1: number, peak: number): void {
  const env = v.gain(0, v.out);
  v.swell(env.gain, at, dur * 0.25, peak, dur * 0.5, dur * 0.25);
  const bp = v.filter('bandpass', rand(850, 1200), 5, env);
  const am = v.gain(0.5, bp);
  v.lfo(rand(26, 40), 0.5, at, dur + 0.05, am.gain, 'square');
  const o = v.osc('sawtooth', f0, at, dur + 0.05, am);
  const t0 = v.T(at);
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.linearRampToValueAtTime((f0 + f1) / 2 * rand(0.9, 1.1), t0 + dur * 0.5);
  o.frequency.linearRampToValueAtTime(f1, t0 + dur);
}

function thump(v: Voice, at: number, f: number, peak: number, dur = 0.14): void {
  tn(v, at, 'sine', f, dur, peak, 0.002, f * 0.42);
}

const st = (p: number): number => 12 * Math.log2(p);

const ARMOR: readonly Partial[] = [[1, 1, 0.7], [2.76, 0.6, 0.45], [5.4, 0.4, 0.26], [8.93, 0.25, 0.15], [13.34, 0.12, 0.08]];
const CLANK: readonly Partial[] = [[1, 1, 0.3], [1.58, 0.7, 0.24], [2.31, 0.5, 0.18], [3.9, 0.3, 0.12]];
const PARRY: readonly Partial[] = [[1, 1, 1.1], [2.1, 0.5, 0.8], [3.33, 0.35, 0.6], [4.72, 0.2, 0.42], [6.1, 0.1, 0.3]];
const COIN: readonly Partial[] = [[1, 1, 0.28], [1.47, 0.5, 0.2], [2.09, 0.42, 0.16], [2.56, 0.3, 0.12]];

// ---------------------------------------------------------------------------
// recipes
// ---------------------------------------------------------------------------
export const SFX: Record<SfxName, SfxDef> = {
  // ---- combat ----
  swing: { gain: 0.8, reverb: 0.08, fn: (v, p) => {
    const d = rand(0.19, 0.25);
    const { f } = nz(v, 0, d, 'white', 'bandpass', 600 * p, 1.3, 0.6, d * 0.45);
    v.path(f.frequency, 0, d, [500 * p, 2600 * p, 750 * p]);
  } },
  swingHeavy: { gain: 0.85, reverb: 0.1, fn: (v, p) => {
    const d = rand(0.36, 0.44);
    const { f } = nz(v, 0, d, 'pink', 'bandpass', 300 * p, 1.1, 0.8, d * 0.5);
    v.path(f.frequency, 0, d, [240 * p, 1400 * p, 330 * p]);
    tn(v, 0.05, 'sine', 95 * p, d, 0.3, d * 0.4, 55 * p);
  } },
  hitFlesh: { gain: 0.9, reverb: 0.1, fn: (v, p) => {
    thump(v, 0, 170 * p, 0.9, 0.18);
    nz(v, 0, 0.07, 'pink', 'lowpass', 1400 * p, 0.7, 0.55);
    nz(v, 0.006, 0.1, 'white', 'bandpass', 700 * p, 2, 0.28);
  } },
  hitArmor: { gain: 0.8, reverb: 0.18, fn: (v, p) => {
    thump(v, 0, 130 * p, 0.45, 0.1);
    partials(v, 0, 520 * p, ARMOR, 0.32);
    nz(v, 0, 0.03, 'white', 'highpass', 3000, 0.7, 0.5);
  } },
  block: { gain: 0.7, reverb: 0.15, fn: (v, p) => {
    partials(v, 0, 300 * p, CLANK, 0.38);
    nz(v, 0, 0.06, 'white', 'bandpass', 1800 * p, 1, 0.55);
    thump(v, 0, 115 * p, 0.6, 0.12);
    nz(v, 0, 0.1, 'brown', 'lowpass', 600, 0.7, 0.4);
  } },
  parry: { gain: 0.8, reverb: 0.25, fn: (v, p) => {
    partials(v, 0, 880 * p, PARRY, 0.3);
    const { f } = nz(v, 0, 0.15, 'white', 'bandpass', 5000, 3, 0.3);
    v.sweep(f.frequency, 0, 5200 * p, 2100 * p, 0.15);
    nz(v, 0, 0.02, 'white', 'highpass', 4000, 0.7, 0.4);
  } },
  whoosh: { gain: 1.1, reverb: 0.12, fn: (v, p) => {
    const d = rand(0.45, 0.55);
    const { f } = nz(v, 0, d, 'pink', 'bandpass', 300, 0.9, 0.55, d * 0.5);
    v.path(f.frequency, 0, d, [300 * p, 1500 * p, 450 * p]);
  } },
  bowDraw: { gain: 1.4, reverb: 0.08, fn: (v, p) => {
    creak(v, 0, 0.6, 95 * p, 125 * p, 0.2);
    nz(v, 0, 0.6, 'pink', 'lowpass', 1200, 0.7, 0.08, 0.3);
  } },
  bowRelease: { gain: 0.8, reverb: 0.1, fn: (v, p) => {
    tn(v, 0, 'triangle', 155 * p, 0.28, 0.4, 0.002, 120 * p);
    const { f } = nz(v, 0, 0.18, 'white', 'bandpass', 2500, 1.5, 0.35, 0.005);
    v.sweep(f.frequency, 0, 2600 * p, 700 * p, 0.18);
    thump(v, 0, 85 * p, 0.35, 0.07);
  } },
  arrowHit: { gain: 0.85, reverb: 0.12, fn: (v, p) => {
    thump(v, 0, 240 * p, 0.7, 0.09);
    nz(v, 0, 0.05, 'white', 'bandpass', 1300 * p, 1.5, 0.5);
    tn(v, 0, 'triangle', 340 * p, 0.12, 0.25);
    tn(v, 0, 'sine', 520 * p, 0.08, 0.15);
  } },

  // ---- magic ----
  fireCast: { gain: 0.85, reverb: 0.25, fn: (v, p) => {
    const { f } = nz(v, 0, 0.7, 'brown', 'lowpass', 200, 1, 0.9, 0.18);
    v.path(f.frequency, 0, 0.7, [180 * p, 2200 * p, 300 * p]);
    tn(v, 0, 'sine', 60 * p, 0.5, 0.35, 0.12, 130 * p);
    crackles(v, 0.1, 0.6, 7, 0.35);
  } },
  fireImpact: { gain: 0.9, reverb: 0.3, duck: 0.6, fn: (v, p) => {
    const { f } = nz(v, 0, 0.9, 'brown', 'lowpass', 3000, 0.7, 1, 0.005);
    v.sweep(f.frequency, 0, 3000 * p, 240 * p, 0.9);
    nz(v, 0, 0.15, 'white', 'highpass', 1500, 0.7, 0.4);
    thump(v, 0, 85 * p, 0.9, 0.6);
    crackles(v, 0.05, 0.95, 12, 0.4);
  } },
  frostCast: { gain: 0.8, reverb: 0.45, fn: (v, p) => {
    const notes = [1318, 1568, 1760, 2093, 2349, 2637, 3136, 3520];
    let t = 0;
    for (let i = 0; i < 9; i++) {
      chime(v, t, pick(notes) * p * rand(0.997, 1.003), 0.11, rand(0.3, 0.6));
      t += rand(0.04, 0.07);
    }
    nz(v, 0, 0.7, 'white', 'highpass', 5500, 0.7, 0.12, 0.35);
    const { o } = tn(v, 0, 'triangle', 660 * p, 0.6, 0.08, 0.15);
    v.lfo(9, 25, 0, 0.65, o.detune);
    nz(v, 0.55, 0.06, 'white', 'bandpass', 4000, 4, 0.2);
  } },
  lightning: { gain: 0.95, reverb: 0.4, duck: 1.2, fn: (v, p) => {
    nz(v, 0, 0.15, 'white', 'highpass', 800, 0.7, 1, 0.001);
    nz(v, 0.035, 0.25, 'white', 'bandpass', 2500 * p, 0.7, 0.7, 0.001);
    const rg = v.gain(0, v.out);
    v.ad(rg.gain, 0.03, 0.15, 0.8, 2.2);
    const trem = v.gain(0.65, rg);
    v.lfo(rand(5, 8), 0.35, 0.03, 2.45, trem.gain);
    v.noise('brown', 0.03, 2.45, v.filter('lowpass', 160 * p, 0.7, trem));
    tn(v, 0.02, 'sine', 42 * p, 1.5, 0.4, 0.05);
  } },
  healCast: { gain: 0.75, reverb: 0.5, tonal: true, fn: (v, p) => {
    const s = st(p);
    [74, 78, 81, 86].forEach((m, i) => chime(v, i * 0.09, mtof(m + s), 0.22, 1.2));
    tn(v, 0, 'sine', mtof(62 + s), 1.2, 0.08, 0.4);
    tn(v, 0, 'sine', mtof(69 + s), 1.2, 0.07, 0.45);
    nz(v, 0, 1.0, 'white', 'highpass', 7000, 0.7, 0.05, 0.5);
  } },
  wardCast: { gain: 0.8, reverb: 0.4, fn: (v, p) => {
    tn(v, 0, 'sine', 110 * p, 1.0, 0.3, 0.25);
    tn(v, 0, 'sine', 165 * p, 1.0, 0.18, 0.3);
    tn(v, 0, 'sine', 220.7 * p, 1.0, 0.1, 0.3);
    const { f } = nz(v, 0, 0.6, 'pink', 'bandpass', 400, 1.2, 0.3, 0.2);
    v.sweep(f.frequency, 0, 400 * p, 1600 * p, 0.6);
    bell(v, 0.05, 69 + st(p), 0.25, 1.6);
  } },

  // ---- movement ----
  footstepGrass: { gain: 0.55, reverb: 0.03, fn: (v, p) => {
    nz(v, 0, 0.09, 'white', 'bandpass', 2800 * p, 0.7, 0.35, 0.008);
    nz(v, 0.025, 0.06, 'white', 'highpass', 4000, 0.7, 0.15);
    thump(v, 0, 90 * p, 0.15, 0.05);
  } },
  footstepStone: { gain: 0.55, reverb: 0.08, fn: (v, p) => {
    thump(v, 0, 130 * p, 0.45, 0.06);
    nz(v, 0, 0.04, 'white', 'bandpass', 1900 * p, 2.5, 0.4, 0.001);
    nz(v, 0, 0.05, 'pink', 'lowpass', 900, 0.7, 0.2);
  } },
  footstepSnow: { gain: 1.1, reverb: 0.03, fn: (v, p) => {
    let t = 0;
    for (let i = 0; i < 6; i++) {
      nz(v, t, 0.03, 'white', 'bandpass', rand(1500, 3500) * p, 1.2, rand(0.15, 0.3), 0.002);
      t += rand(0.012, 0.022);
    }
    nz(v, 0, 0.1, 'brown', 'lowpass', 500, 0.7, 0.25);
  } },
  footstepWater: { gain: 1.1, reverb: 0.08, fn: (v, p) => {
    const { f } = nz(v, 0, 0.16, 'white', 'bandpass', 700, 1.2, 0.4, 0.01);
    v.sweep(f.frequency, 0, 700 * p, 2600 * p, 0.16);
    bubble(v, 0.04, rand(350, 500) * p, 0.12);
    bubble(v, 0.09, rand(450, 650) * p, 0.1);
    nz(v, 0, 0.1, 'pink', 'lowpass', 600, 0.7, 0.2);
  } },
  roll: { gain: 0.7, reverb: 0.06, fn: (v, p) => {
    const { g } = nz(v, 0, 0.4, 'pink', 'bandpass', 900 * p, 0.8, 0.4, 0.12);
    const am = v.gain(0.6);
    g.disconnect();
    g.connect(am);
    am.connect(v.out);
    v.lfo(14, 0.4, 0, 0.42, am.gain);
    thump(v, 0.32, 100 * p, 0.4, 0.12);
  } },
  jumpLand: { gain: 0.75, reverb: 0.06, fn: (v, p) => {
    thump(v, 0, 95 * p, 0.7, 0.16);
    nz(v, 0, 0.1, 'pink', 'lowpass', 1100, 0.7, 0.45);
    nz(v, 0, 0.05, 'white', 'bandpass', 2500, 1, 0.15);
  } },

  // ---- items / world ----
  pickup: { gain: 0.7, reverb: 0.2, fn: (v, p) => {
    tn(v, 0, 'sine', 520 * p, 0.05, 0.3, 0.001, 380 * p);
    chime(v, 0.03, 1318 * p, 0.12, 0.35);
    chime(v, 0.09, 1975 * p, 0.1, 0.45);
    nz(v, 0, 0.08, 'white', 'bandpass', 3000, 1, 0.1);
  } },
  gold: { gain: 0.7, reverb: 0.2, fn: (v, p) => {
    const n = 3 + Math.floor(Math.random() * 3);
    let t = 0;
    for (let i = 0; i < n; i++) {
      partials(v, t, rand(2200, 3000) * p, COIN, rand(0.12, 0.2));
      t += rand(0.035, 0.08);
    }
  } },
  equip: { gain: 0.75, reverb: 0.12, fn: (v, p) => {
    nz(v, 0, 0.16, 'pink', 'bandpass', 1100 * p, 1, 0.35, 0.03);
    partials(v, 0.08, 720 * p, [[1, 1, 0.22], [2.4, 0.5, 0.15], [3.9, 0.3, 0.1]], 0.18);
    nz(v, 0.14, 0.02, 'white', 'highpass', 3500, 0.7, 0.25);
  } },
  potion: { gain: 0.75, reverb: 0.15, fn: (v, p) => {
    tn(v, 0, 'sine', 450 * p, 0.04, 0.3, 0.001, 900 * p);
    nz(v, 0, 0.03, 'white', 'highpass', 2000, 0.7, 0.2);
    for (let i = 0; i < 3; i++) {
      const at = 0.2 + i * rand(0.15, 0.19);
      tn(v, at, 'sine', 180 * p, 0.1, 0.35, 0.01, 115 * p);
      bubble(v, at + 0.05, rand(280, 360) * p, 0.12);
    }
    chime(v, 0.78, 1760 * p, 0.08, 0.6);
  } },
  chestOpen: { gain: 0.8, reverb: 0.2, fn: (v, p) => {
    creak(v, 0, 0.55, 120 * p, 165 * p, 0.17);
    thump(v, 0.5, 120 * p, 0.5, 0.12);
    nz(v, 0.5, 0.1, 'brown', 'lowpass', 500, 0.7, 0.35);
    [86, 93, 98].forEach((m, i) => chime(v, 0.62 + i * 0.08, mtof(m), 0.07, 0.8));
  } },
  doorOpen: { gain: 1.4, reverb: 0.25, fn: (v, p) => {
    creak(v, 0, 0.9, 90 * p, 135 * p, 0.18);
    creak(v, 0.45, 0.45, 140 * p, 110 * p, 0.1);
    thump(v, 0.95, 90 * p, 0.35, 0.14);
    nz(v, 0.95, 0.12, 'brown', 'lowpass', 400, 0.7, 0.3);
  } },
  pageTurn: { gain: 0.6, reverb: 0.06, fn: (v, p) => {
    const { f, g } = nz(v, 0, 0.22, 'white', 'bandpass', 2000, 0.9, 0.3, 0.05);
    v.sweep(f.frequency, 0, 2000 * p, 4500 * p, 0.22);
    const am = v.gain(0.6);
    g.disconnect();
    g.connect(am);
    am.connect(v.out);
    v.lfo(rand(30, 45), 0.4, 0, 0.25, am.gain);
    nz(v, 0.18, 0.02, 'white', 'highpass', 3000, 0.7, 0.2);
  } },

  // ---- progression / UI ----
  levelUp: { gain: 0.8, reverb: 0.4, tonal: true, duck: 1.6, fn: (v, p) => {
    const s = st(p);
    brass(v, 0, 62 + s, 0.1, 0.3);
    brass(v, 0.12, 69 + s, 0.1, 0.3);
    brass(v, 0.24, 74 + s, 0.1, 0.32);
    brass(v, 0.36, 78 + s, 0.95, 0.34);
    brass(v, 0.36, 69 + s, 0.95, 0.22);
    brass(v, 0.36, 62 + s, 0.95, 0.18);
    [50, 57, 62, 66, 69, 74, 78].forEach((m, i) => pluck(v, 0.36 + i * 0.025, m + s, 0.32, 'harp'));
    drumLow(v, 0.36, 0.5, v.out, 0.8);
    drumLow(v, 0.0, 0.25, v.out, 0.8);
    [90, 93, 98].forEach((m, i) => chime(v, 0.55 + i * 0.09, mtof(m + s), 0.05, 0.9));
  } },
  skillUp: { gain: 0.75, reverb: 0.4, tonal: true, fn: (v, p) => {
    const s = st(p);
    [74, 81, 86].forEach((m, i) => pluck(v, i * 0.07, m + s, 0.38, 'harp'));
    brass(v, 0.14, 69 + s, 0.35, 0.18);
    chime(v, 0.2, mtof(98 + s), 0.06, 0.8);
  } },
  questUpdate: { gain: 0.75, reverb: 0.45, tonal: true, fn: (v, p) => {
    const s = st(p);
    pluck(v, 0, 69 + s, 0.4, 'harp');
    pluck(v, 0.16, 74 + s, 0.42, 'harp');
    bell(v, 0.16, 62 + s, 0.16, 2.5);
  } },
  discover: { gain: 0.75, reverb: 0.55, tonal: true, duck: 2, fn: (v, p) => {
    const s = st(p);
    choir(v, 0, [50 + s, 57 + s, 64 + s, 69 + s], 1.4, 0.14, 'o', 0.6, 1.4);
    [62, 69, 76, 77, 81].forEach((m, i) => pluck(v, i * 0.12, m + s, 0.34, 'harp'));
    bell(v, 0.5, 74 + s, 0.1, 2.2);
  } },
  shardGet: { gain: 0.8, reverb: 0.6, tonal: true, duck: 2.6, fn: (v, p) => {
    const s = st(p);
    for (const m of [62, 69, 76, 77, 81]) {
      const g = v.gain(0, v.out);
      v.swell(g.gain, 0, 0.45, 0.055, 1.2, 1.3);
      const trem = v.gain(0.7, g);
      v.lfo(rand(5, 7), 0.3, 0, 3, trem.gain);
      v.osc('sine', mtof(m + s), 0, 3, trem, -4);
      v.osc('sine', mtof(m + s), 0, 3, trem, 4);
    }
    let t = 0.1;
    for (let i = 0; i < 10; i++) {
      chime(v, t, mtof(pick([86, 88, 89, 93, 96, 100]) + s), 0.05, rand(0.4, 0.8));
      t += rand(0.12, 0.22);
    }
    choir(v, 0, [50 + s, 57 + s, 64 + s], 1.6, 0.1, 'u', 0.5, 1.3);
    const { f } = nz(v, 0, 0.9, 'pink', 'bandpass', 600, 1.5, 0.18, 0.6);
    v.sweep(f.frequency, 0, 500, 2200, 0.9);
    drumBoom(v, 0.6, 0.22);
  } },
  uiClick: { gain: 0.6, reverb: 0.02, fn: (v, p) => {
    tn(v, 0, 'sine', 1100 * p, 0.035, 0.22, 0.001, 700 * p);
    nz(v, 0, 0.015, 'white', 'bandpass', 2600, 2, 0.15, 0.001);
  } },
  uiHover: { gain: 0.5, reverb: 0.02, fn: (v, p) => {
    tn(v, 0, 'sine', 1700 * p, 0.025, 0.07, 0.001);
  } },
  uiOpen: { gain: 0.8, reverb: 0.1, fn: (v, p) => {
    const { f } = nz(v, 0, 0.16, 'pink', 'bandpass', 900, 1, 0.25, 0.05);
    v.sweep(f.frequency, 0, 900 * p, 2600 * p, 0.16);
    tn(v, 0, 'sine', 330 * p, 0.08, 0.18, 0.002, 420 * p);
    chime(v, 0.06, 880 * p, 0.05, 0.3);
  } },
  uiClose: { gain: 0.8, reverb: 0.08, fn: (v, p) => {
    const { f } = nz(v, 0, 0.14, 'pink', 'bandpass', 2600, 1, 0.22, 0.02);
    v.sweep(f.frequency, 0, 2600 * p, 900 * p, 0.14);
    tn(v, 0.04, 'sine', 380 * p, 0.08, 0.18, 0.002, 260 * p);
  } },
  error: { gain: 0.65, reverb: 0.05, fn: (v, p) => {
    const lp = v.filter('lowpass', 900, 0.7, v.out);
    tn(v, 0, 'triangle', 196 * p, 0.12, 0.28, 0.003, undefined, lp);
    tn(v, 0.13, 'triangle', 185 * p, 0.18, 0.28, 0.003, undefined, lp);
  } },

  // ---- creatures / people ----
  wolfGrowl: { gain: 0.6, reverb: 0.12, fn: (v, p) => {
    const d = rand(0.8, 1.1);
    const env = v.gain(0, v.out);
    v.swell(env.gain, 0, 0.15, 0.5, d - 0.35, 0.2);
    const lp = v.filter('lowpass', 900, 0.7, env);
    const bp = v.filter('bandpass', 420, 1.5, v.gain(1.4, lp));
    const am = v.gain(0.5);
    am.connect(bp);
    am.connect(lp);
    v.lfo(rand(24, 32), 0.5, 0, d, am.gain, 'triangle');
    const o = v.osc('sawtooth', 75 * p, 0, d, am);
    v.path(o.frequency, 0, d, [68 * p, 86 * p, 78 * p, 64 * p]);
    const mod = v.gain(45 * p);
    mod.connect(o.frequency);
    v.osc('sine', 37 * p, 0, d, mod);
    const ng = v.gain(0.6, am);
    v.noise('pink', 0, d, v.filter('bandpass', 350, 2, ng));
  } },
  wolfHowl: { gain: 0.5, reverb: 0.55, fn: (v, p) => {
    const d = rand(2, 2.5);
    const path = [380 * p, 560 * p, 640 * p, 610 * p, 460 * p];
    vocal(v, 0, d, path, [[620, 5], [1050, 6]], 0.28, { attack: 0.3, release: 0.7, vibrato: 18, vibratoRate: 5.5, wave: 'triangle', noise: 0.05 });
    const g = v.gain(0, v.out);
    v.adsr(g.gain, 0, 0.3, 0.12, 0.1, 0.1, d - 0.7, 0.7);
    const o = v.osc('sine', path[0]!, 0, d + 0.05, g);
    v.path(o.frequency, 0, d, path);
    v.lfo(5.5, 18, 0, d, o.detune);
  } },
  wolfBite: { gain: 0.85, reverb: 0.1, fn: (v, p) => {
    nz(v, 0, 0.06, 'white', 'bandpass', 1600 * p, 1.5, 0.7, 0.001);
    nz(v, 0.04, 0.015, 'white', 'highpass', 4000, 0.7, 0.4, 0.001);
    vocal(v, 0, 0.25, [120 * p, 95 * p], [[400, 3]], 0.25, { noise: 0.4, attack: 0.01 });
  } },
  wolfYelp: { gain: 0.75, reverb: 0.2, fn: (v, p) => {
    vocal(v, 0, 0.28, [900 * p, 1300 * p, 700 * p], [[1000, 4], [2200, 6]], 0.3, { attack: 0.01, release: 0.1 });
    if (chance(0.5)) vocal(v, 0.32, 0.2, [850 * p, 1150 * p, 650 * p], [[1000, 4], [2200, 6]], 0.18, { attack: 0.01, release: 0.08 });
  } },
  skeletonRattle: { gain: 1.4, reverb: 0.25, fn: (v, p) => {
    const n = 10 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const at = Math.random() * 0.55;
      nz(v, at, 0.025, 'white', 'bandpass', rand(1500, 3800) * p, rand(6, 10), rand(0.25, 0.5), 0.001);
      tn(v, at, 'triangle', rand(600, 1100) * p, 0.04, 0.08, 0.001);
    }
    tn(v, 0.6, 'square', 220 * p, 0.03, 0.06, 0.001);
    nz(v, 0.6, 0.03, 'white', 'bandpass', 1200, 4, 0.4, 0.001);
  } },
  trollRoar: { gain: 0.85, reverb: 0.35, duck: 1, fn: (v, p) => {
    const sat = v.shaper(softClipCurve(2.2), v.out);
    vocal(v, 0, 1.4, [60 * p, 82 * p, 72 * p, 50 * p], [[300, 3], [650, 4], [1100, 5]], 0.5, { noise: 0.5, attack: 0.12, release: 0.4, vibrato: 30, vibratoRate: 7, dest: sat });
    tn(v, 0, 'sine', 40 * p, 1.2, 0.35, 0.1);
  } },
  bossRoar: { gain: 0.9, reverb: 0.5, duck: 2.4, fn: (v, p) => {
    const sat = v.shaper(softClipCurve(2.5), v.out);
    vocal(v, 0, 2.3, [45 * p, 62 * p, 58 * p, 40 * p], [[250, 3], [550, 4], [950, 5]], 0.45, { noise: 0.6, attack: 0.2, release: 0.6, vibrato: 40, vibratoRate: 6, dest: sat });
    vocal(v, 0.05, 2.2, [68 * p, 93 * p, 86 * p, 60 * p], [[700, 4], [1150, 5], [2500, 7]], 0.25, { noise: 0.3, attack: 0.25, release: 0.6, vibrato: 35, vibratoRate: 6.6, dest: sat });
    tn(v, 0, 'sine', 32 * p, 2.0, 0.5, 0.2);
    nz(v, 0, 2.0, 'brown', 'lowpass', 200, 0.7, 0.5, 0.3);
  } },
  witchCackle: { gain: 0.7, reverb: 0.4, fn: (v, p) => {
    const n = 6 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const f0 = (620 - i * 25) * p * rand(0.97, 1.03);
      vocal(v, i * 0.13, 0.1, [f0 * 1.15, f0], [[850, 5], [1300, 6], [2700, 8]], 0.25, { attack: 0.008, release: 0.04, noise: 0.25, vibrato: 40, vibratoRate: 12 });
    }
  } },
  humanGrunt: { gain: 0.75, reverb: 0.1, fn: (v, p) => {
    vocal(v, 0, 0.22, [150 * p, 115 * p], [[550, 4], [1100, 5]], 0.32, { noise: 0.3, attack: 0.01 });
  } },
  humanDeath: { gain: 0.75, reverb: 0.25, fn: (v, p) => {
    vocal(v, 0, 1.0, [200 * p, 170 * p, 120 * p, 85 * p], [[500, 4], [850, 5]], 0.3, { noise: 0.35, vibrato: 25, vibratoRate: 6, release: 0.5 });
    thump(v, 0.9, 80, 0.5, 0.2);
    nz(v, 0.9, 0.15, 'brown', 'lowpass', 400, 0.7, 0.4);
  } },
  playerHurt: { gain: 0.8, reverb: 0.08, fn: (v, p) => {
    vocal(v, 0, 0.25, [175 * p, 130 * p], [[600, 4], [1200, 5]], 0.32, { noise: 0.35, attack: 0.008 });
    thump(v, 0, 140 * p, 0.6, 0.12);
    nz(v, 0, 0.07, 'pink', 'lowpass', 1500, 0.7, 0.35);
  } },

  // ---- environment one-shots ----
  fireCrackle: { gain: 0.7, reverb: 0.15, fn: (v) => {
    crackles(v, 0, 1.0, 14, 0.35);
    nz(v, 0, 1.0, 'brown', 'lowpass', 350, 0.7, 0.25, 0.2);
  } },
  barrierHum: { gain: 0.75, reverb: 0.35, fn: (v, p) => {
    const trem = v.gain(0.75, v.out);
    v.lfo(7, 0.25, 0, 1.7, trem.gain);
    tn(v, 0, 'sine', 110 * p, 1.6, 0.25, 0.4, undefined, trem);
    tn(v, 0, 'sine', 110.8 * p, 1.6, 0.15, 0.4, undefined, trem);
    tn(v, 0, 'sine', 220.5 * p, 1.6, 0.08, 0.5, undefined, trem);
    tn(v, 0, 'sine', 330 * p, 1.6, 0.05, 0.5, undefined, trem);
    nz(v, 0, 1.4, 'white', 'highpass', 6000, 0.7, 0.04, 0.6);
    const lp = v.filter('lowpass', 300, 0.7, trem);
    tn(v, 0, 'sawtooth', 55 * p, 1.6, 0.05, 0.4, undefined, lp);
  } },
  portcullis: { gain: 1.1, reverb: 0.35, duck: 1, fn: (v, p) => {
    for (let i = 0; i < 26; i++) {
      partials(v, Math.random() * 1.45, rand(1500, 2500) * p, [[1, 1, 0.06], [2.3, 0.5, 0.04]], rand(0.06, 0.12));
    }
    const { g } = nz(v, 0, 1.6, 'brown', 'lowpass', 250, 0.7, 0.5, 0.15);
    const am = v.gain(0.6);
    g.disconnect();
    g.connect(am);
    am.connect(v.out);
    v.lfo(9, 0.4, 0, 1.65, am.gain);
    drumBoom(v, 1.55, 0.6);
    nz(v, 1.55, 0.2, 'pink', 'lowpass', 800, 0.7, 0.5);
    partials(v, 1.55, 300 * p, CLANK, 0.3);
  } },
  heartbeat: { gain: 0.85, reverb: 0.05, fn: (v, p) => {
    const lp = v.filter('lowpass', 220, 0.7, v.out);
    tn(v, 0, 'sine', 62 * p, 0.14, 0.7, 0.004, 40 * p, lp);
    tn(v, 0.22, 'sine', 55 * p, 0.12, 0.5, 0.004, 38 * p, lp);
  } },
  death: { gain: 0.85, reverb: 0.6, tonal: true, duck: 3.5, fn: (v) => {
    choir(v, 0, [50, 53, 57, 62], 2.5, 0.16, 'o', 0.3, 1.5);
    drumBoom(v, 0, 0.7);
    bell(v, 0.05, 50, 0.3, 4);
    strings(v, 0, 50, 1.2, 0.15, 0.2, v.out, 0.3);
    strings(v, 1.2, 45, 1.6, 0.15, 0.3, v.out, 0.3);
    const lp = v.filter('lowpass', 220, 0.7, v.out);
    tn(v, 1.8, 'sine', 62, 0.14, 0.5, 0.004, 40, lp);
    tn(v, 2.02, 'sine', 55, 0.12, 0.35, 0.004, 38, lp);
    tn(v, 2.8, 'sine', 60, 0.14, 0.3, 0.004, 40, lp);
    tn(v, 3.02, 'sine', 53, 0.12, 0.2, 0.004, 38, lp);
  } },

  // ---- digging, secrets, the underground ----
  /** the spade bites into earth and the load is thrown aside */
  dig: { gain: 0.9, reverb: 0.08, fn: (v, p) => {
    thump(v, 0, 95 * p, 0.7, 0.12);
    const { f } = nz(v, 0, 0.2, 'brown', 'lowpass', 900 * p, 0.8, 0.7, 0.004);
    v.sweep(f.frequency, 0, 1400 * p, 380 * p, 0.2);
    nz(v, 0.01, 0.12, 'white', 'bandpass', 2400 * p, 1.2, 0.16, 0.002);
    crackles(v, 0.22, 0.2, 5, 0.12);
    nz(v, 0.24, 0.18, 'pink', 'lowpass', 700, 0.7, 0.22, 0.03);
  } },
  /** the spade strikes something that is not earth */
  digFind: { gain: 0.85, reverb: 0.3, fn: (v, p) => {
    thump(v, 0, 140 * p, 0.6, 0.1);
    partials(v, 0, 330 * p, CLANK, 0.3);
    nz(v, 0, 0.05, 'white', 'bandpass', 2000, 2, 0.35);
    chime(v, 0.12, mtof(81), 0.07, 1.1);
    chime(v, 0.2, mtof(88), 0.05, 1.3);
  } },
  /** a held breath going out over the ground */
  sense: { gain: 0.7, reverb: 0.55, tonal: true, fn: (v, p) => {
    const s = st(p);
    const env = v.gain(0, v.out);
    v.swell(env.gain, 0, 0.12, 0.32, 0.25, 0.9);
    const lp = v.filter('lowpass', 900, 0.8, env);
    const o = v.osc('triangle', mtof(50 + s), 0, 1.4, lp);
    v.sweep(o.frequency, 0, mtof(50 + s), mtof(57 + s), 0.9);
    v.osc('sine', mtof(62 + s), 0, 1.4, lp, 6);
    const { f } = nz(v, 0, 1.1, 'pink', 'bandpass', 500, 1.4, 0.2, 0.25);
    v.sweep(f.frequency, 0, 400, 2600, 1.0);
    chime(v, 0.55, mtof(86 + s), 0.035, 1.4);
  } },
  /** one hidden thing answers */
  senseHit: { gain: 0.6, reverb: 0.5, tonal: true, fn: (v, p) => {
    const s = st(p);
    chime(v, 0, mtof(81 + s), 0.09, 1.0);
    chime(v, 0.07, mtof(88 + s), 0.07, 1.3);
    chime(v, 0.07, mtof(88 + s) * 2.01, 0.02, 0.6);
  } },
  /** a relic of the fallen house is lifted into the light */
  relic: { gain: 0.8, reverb: 0.65, tonal: true, duck: 3.2, fn: (v, p) => {
    const s = st(p);
    choir(v, 0, [45 + s, 52 + s, 57 + s, 60 + s], 2.2, 0.15, 'a', 0.5, 1.8);
    bell(v, 0.05, 57 + s, 0.16, 3.2);
    [57, 60, 64, 69, 72, 76].forEach((m, i) => pluck(v, 0.35 + i * 0.13, m + s, 0.36, 'harp'));
    bell(v, 1.25, 81 + s, 0.08, 2.6);
    strings(v, 0.2, 45 + s, 2.0, 0.12, 0.6, v.out, 0.35);
  } },
  /** old words cut in stone, read aloud by no one */
  stoneRead: { gain: 0.75, reverb: 0.6, tonal: true, duck: 1.5, fn: (v, p) => {
    const s = st(p);
    const env = v.gain(0, v.out);
    v.swell(env.gain, 0, 0.4, 0.28, 0.5, 1.0);
    const lp = v.filter('lowpass', 420, 1.2, env);
    v.osc('sine', mtof(38 + s), 0, 2, lp);
    v.osc('triangle', mtof(45 + s), 0, 2, lp, -5);
    nz(v, 0.1, 1.2, 'pink', 'bandpass', 2600, 3, 0.05, 0.4);
    bell(v, 0.3, 62 + s, 0.1, 2.4);
  } },
  shrine: { gain: 0.8, reverb: 0.65, tonal: true, duck: 2.4, fn: (v, p) => {
    const s = st(p);
    choir(v, 0, [50 + s, 57 + s, 62 + s, 65 + s], 1.8, 0.16, 'o', 0.5, 1.6);
    bell(v, 0.1, 62 + s, 0.14, 3);
    bell(v, 0.9, 69 + s, 0.09, 2.6);
    drumLow(v, 0, 0.35, v.out, 0.8);
  } },
  /** a slab of stone dragged aside; steps going down */
  stoneDoor: { gain: 1.0, reverb: 0.5, duck: 1.2, fn: (v, p) => {
    const env = v.gain(0, v.out);
    v.swell(env.gain, 0, 0.2, 0.75, 0.9, 0.3);
    const lp = v.filter('lowpass', 520 * p, 1.2, env);
    const am = v.gain(0.6, lp);
    v.lfo(rand(17, 23), 0.4, 0, 1.5, am.gain, 'sawtooth');
    v.noise('brown', 0, 1.5, am);
    const { f } = nz(v, 0.1, 1.1, 'pink', 'bandpass', 900, 4, 0.2, 0.2);
    v.path(f.frequency, 0.1, 1.1, [700, 1100, 800, 950]);
    thump(v, 1.35, 62 * p, 0.9, 0.3);
    nz(v, 1.35, 0.25, 'brown', 'lowpass', 300, 0.7, 0.6);
    crackles(v, 1.4, 0.4, 6, 0.1);
  } },
  /** something under the earth was waiting */
  ambush: { gain: 0.85, reverb: 0.4, duck: 1.2, fn: (v, p) => {
    const s = st(p);
    drumBoom(v, 0, 0.7);
    brass(v, 0, 38 + s, 0.5, 0.3);
    brass(v, 0, 44 + s, 0.5, 0.22);
    const { f } = nz(v, 0, 0.4, 'white', 'bandpass', 800, 2, 0.3, 0.3);
    v.sweep(f.frequency, 0, 500, 4200, 0.4);
    strings(v, 0.05, 74 + s, 0.5, 0.1, 0.02, v.out, 0.9);
    strings(v, 0.05, 75 + s, 0.5, 0.1, 0.02, v.out, 0.9);
  } },
  /** a blow that found the gap */
  crit: { gain: 0.8, reverb: 0.22, fn: (v, p) => {
    partials(v, 0, 1180 * p, PARRY, 0.22);
    thump(v, 0, 120 * p, 0.85, 0.16);
    nz(v, 0, 0.035, 'white', 'highpass', 3500, 0.7, 0.5);
    nz(v, 0.004, 0.12, 'pink', 'bandpass', 900 * p, 1.4, 0.3);
  } },
  /** a body going to ash */
  ashes: { gain: 0.55, reverb: 0.35, fn: (v, p) => {
    const { f } = nz(v, 0, 1.3, 'pink', 'highpass', 2200 * p, 0.7, 0.3, 0.25);
    v.sweep(f.frequency, 0, 1400 * p, 5200 * p, 1.3);
    nz(v, 0.05, 0.9, 'brown', 'lowpass', 500, 0.7, 0.22, 0.3);
    crackles(v, 0.1, 0.9, 9, 0.06);
  } },
  /** a named horror steps out */
  elite: { gain: 0.7, reverb: 0.5, tonal: true, duck: 1, fn: (v, p) => {
    const s = st(p);
    brass(v, 0, 41 + s, 0.9, 0.28);
    brass(v, 0, 47 + s, 0.9, 0.2);
    choir(v, 0, [41 + s, 47 + s], 0.8, 0.1, 'o', 0.2, 0.8);
    drumLow(v, 0, 0.5, v.out, 0.7);
  } },
  /** loot leaping out of a body or a chest: a soft thump of cloth and a few things knocking together */
  lootPop: { gain: 0.7, reverb: 0.15, fn: (v, p) => {
    thump(v, 0, 130 * p, 0.35, 0.08);
    nz(v, 0, 0.14, 'pink', 'bandpass', 900 * p, 0.9, 0.3, 0.004);
    for (let i = 0; i < 3; i++) partials(v, 0.03 + i * rand(0.04, 0.07), rand(1500, 2600) * p, COIN, rand(0.07, 0.12));
  } },
  lootRare: { gain: 0.6, reverb: 0.45, tonal: true, fn: (v, p) => {
    const s = st(p);
    [76, 81, 88].forEach((m, i) => chime(v, i * 0.07, mtof(m + s), 0.08, 0.9));
    chime(v, 0.21, mtof(93 + s), 0.05, 1.4);
  } },

  // ---- the new dead and the things that crawl ----
  ghoulSnarl: { gain: 0.7, reverb: 0.2, fn: (v, p) => {
    const sat = v.shaper(softClipCurve(2.4), v.out);
    vocal(v, 0, 0.55, [210 * p, 260 * p, 170 * p], [[700, 4], [1500, 6], [2600, 8]], 0.4, { noise: 0.6, attack: 0.02, release: 0.15, vibrato: 45, vibratoRate: 19, dest: sat });
    nz(v, 0, 0.5, 'pink', 'bandpass', 1800, 2, 0.12, 0.05);
  } },
  wraithWail: { gain: 0.6, reverb: 0.7, fn: (v, p) => {
    vocal(v, 0, 1.6, [520 * p, 610 * p, 470 * p, 390 * p], [[900, 6], [1400, 8], [3000, 10]], 0.22, { noise: 0.35, attack: 0.3, release: 0.7, vibrato: 18, vibratoRate: 5 });
    vocal(v, 0.05, 1.5, [262 * p, 300 * p, 236 * p, 196 * p], [[600, 5], [1200, 7]], 0.14, { noise: 0.5, attack: 0.4, release: 0.7, vibrato: 12, vibratoRate: 4 });
  } },
  spiderHiss: { gain: 0.6, reverb: 0.15, fn: (v, p) => {
    const { f } = nz(v, 0, 0.5, 'white', 'bandpass', 5200 * p, 3, 0.4, 0.05);
    v.path(f.frequency, 0, 0.5, [4200 * p, 6400 * p, 5000 * p]);
    for (let i = 0; i < 7; i++) nz(v, 0.05 + i * rand(0.035, 0.06), 0.012, 'white', 'bandpass', rand(2200, 3400) * p, 8, 0.3, 0.001);
  } },
  batScreech: { gain: 0.45, reverb: 0.3, fn: (v, p) => {
    for (let i = 0; i < 3; i++) {
      const at = i * rand(0.07, 0.1);
      const { o } = tn(v, at, 'sawtooth', 3600 * p, 0.06, 0.12, 0.004, 5200 * p, v.filter('bandpass', 4400, 3, v.out));
      void o;
      nz(v, at, 0.05, 'white', 'highpass', 5000, 0.7, 0.12, 0.003);
    }
  } },
  houndBark: { gain: 0.7, reverb: 0.2, fn: (v, p) => {
    const sat = v.shaper(softClipCurve(2), v.out);
    vocal(v, 0, 0.16, [230 * p, 150 * p], [[520, 4], [1100, 5]], 0.5, { noise: 0.45, attack: 0.006, release: 0.06, dest: sat });
    vocal(v, 0.24, 0.2, [250 * p, 140 * p], [[560, 4], [1150, 5]], 0.5, { noise: 0.5, attack: 0.006, release: 0.08, dest: sat });
    for (let i = 0; i < 4; i++) nz(v, 0.05 + i * 0.1, 0.02, 'white', 'bandpass', rand(1500, 2600), 7, 0.18, 0.001);
  } },
};
