// Generative music director. Each mood is a small "piece" that decides notes one tick at a time
// (8th or 16th notes) with a lookahead scheduler on AudioContext time, so it never repeats exactly.
import { type AudioCore, type Voice, chance, pick, rand } from './core';
import { bell, brass, choir, drone, drumBoom, drumLow, drumSlap, flute, pluck, strings, type Vowel } from './instruments';
import type { MusicMood } from './types';

type Chord = readonly number[];
const hum = (): number => rand(-0.008, 0.008);

abstract class Piece {
  readonly dry: GainNode;
  readonly wet: GainNode;
  next: number;
  tick = 0;
  done = false;
  abstract readonly tickDur: number;

  constructor(protected readonly core: AudioCore, start: number, level: number) {
    const ctx = core.ctx;
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.dry.gain.value = 0;
    this.wet.gain.value = 0;
    this.dry.connect(core.music.input);
    this.wet.connect(core.music.send);
    this.level = level;
    this.next = start;
  }
  private readonly level: number;

  protected v(t: number, pan = 0, reverb = 0.35): Voice {
    return this.core.voice('music', t, { pan, reverb, dest: this.dry, wet: this.wet });
  }

  fade(now: number, to: number, secs: number): void {
    for (const g of [this.dry, this.wet]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(to * this.level, now + secs);
    }
  }

  pump(now: number, horizon: number): void {
    if (this.next < now - 0.02) {
      // fell behind (background tab): skip missed ticks but keep the bar grid
      while (this.next < now) {
        this.next += this.tickDur;
        this.tick++;
      }
    }
    let guard = 0;
    while (this.next < horizon && !this.done && guard++ < 64) {
      try {
        this.step(this.next, this.tick);
      } catch {
        /* never let a composition bug kill the scheduler */
      }
      this.next += this.tickDur;
      this.tick++;
    }
  }

  protected abstract step(t: number, tick: number): void;

  dispose(): void {
    try {
      this.dry.disconnect();
      this.wet.disconnect();
    } catch {
      /* ignore */
    }
  }

  // ---- instrument shortcuts ----
  protected lute(t: number, m: number, vel: number): void {
    pluck(this.v(t + hum(), -0.25, 0.3), 0, m, vel, 'lute');
  }
  protected harp(t: number, m: number, vel: number): void {
    pluck(this.v(t + hum(), 0.3, 0.45), 0, m, vel, 'harp');
  }
  protected flute(t: number, m: number, dur: number, vel: number): void {
    flute(this.v(t, 0.15, 0.4), 0, m, dur, vel);
  }
  protected choir(t: number, ms: Chord, dur: number, vel: number, vowel: Vowel = 'a', attack = 1.6, release = 1.8): void {
    choir(this.v(t, 0, 0.6), 0, ms, dur, vel, vowel, attack, release);
  }
  protected drone(t: number, ms: Chord, dur: number, vel: number): void {
    drone(this.v(t, 0, 0.3), 0, ms, dur, vel);
  }
  protected strings(t: number, m: number, dur: number, vel: number, attack = 0.02, bright = 0.45, pan = -0.1): void {
    strings(this.v(t + hum() * 0.5, pan, 0.25), 0, m, dur, vel, attack, undefined, bright);
  }
}

// ---------------------------------------------------------------------------
// explore_day — slow lute arpeggios in D dorian over a drone, sparse
// ---------------------------------------------------------------------------
const DOR = {
  Dm: [50, 57, 62, 65, 69],
  G: [43, 50, 55, 59, 62],
  C: [48, 55, 60, 64, 67],
  Am: [45, 52, 57, 60, 64],
  F: [41, 48, 53, 57, 60],
  Em: [40, 47, 52, 55, 59],
} as const;
const DAY_PROGS: readonly (readonly Chord[])[] = [
  [DOR.Dm, DOR.G, DOR.Dm, DOR.C],
  [DOR.Dm, DOR.Am, DOR.G, DOR.Dm],
  [DOR.Dm, DOR.C, DOR.G, DOR.Dm],
  [DOR.F, DOR.C, DOR.G, DOR.Dm],
  [DOR.Dm, DOR.G, DOR.Am, DOR.Dm],
];
const ARPS: readonly (readonly number[])[] = [
  [0, 2, 1, 3, 2, 4, 3, -1],
  [0, -1, 1, 2, -1, 3, -1, -1],
  [0, 1, 2, 3, 4, 3, 2, 1],
  [0, -1, -1, 2, -1, -1, 4, -1],
  [0, 2, 4, 2, -1, -1, 1, -1],
  [0, -1, 2, 3, -1, 2, -1, -1],
];
const REST8 = [-1, -1, -1, -1, -1, -1, -1, -1];
const D_DORIAN_HI = [62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];

function nearestIndex(scale: readonly number[], target: number): number {
  let best = 0;
  for (let i = 1; i < scale.length; i++) if (Math.abs(scale[i]! - target) < Math.abs(scale[best]! - target)) best = i;
  return best;
}

/** random-walk melody on a scale, returns map tick-offset -> [midi, lenTicks] */
function walkMelody(scale: readonly number[], startNear: number, slots: readonly number[], total: number): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>();
  let i = nearestIndex(scale, startNear);
  for (let k = 0; k < slots.length; k++) {
    const pos = slots[k]!;
    const nextPos = k + 1 < slots.length ? slots[k + 1]! : total;
    out.set(pos, [scale[i]!, nextPos - pos]);
    const step = pick([-2, -1, -1, 1, 1, 2, 0, -1]);
    i = Math.max(0, Math.min(scale.length - 1, i + step));
  }
  return out;
}

class ExploreDay extends Piece {
  readonly tickDur = 60 / 68 / 2;
  private prog: readonly Chord[] = DAY_PROGS[0]!;
  private pattern: readonly number[] = ARPS[0]!;
  private melody = new Map<number, [number, number]>();
  constructor(core: AudioCore, start: number) {
    super(core, start, 1.2);
  }
  protected step(t: number, tick: number): void {
    const bar = Math.floor(tick / 8);
    const pos = tick % 8;
    if (tick % 32 === 0) {
      this.prog = pick(DAY_PROGS);
      const root = this.prog[0]![0]! % 12 === 9 ? [33, 40] : [38, 45];
      this.drone(t, root, 32 * this.tickDur + 3, 0.1);
    }
    const chord = this.prog[bar % 4]!;
    if (pos === 0) {
      this.pattern = bar % 4 === 0 || chance(0.72) ? pick(ARPS) : REST8;
      this.melody.clear();
      if (bar % 4 >= 2 && chance(0.45)) {
        const slots = pick([[0, 3, 4, 6], [0, 2, 4], [1, 2, 4, 6], [0, 3, 6], [2, 3, 4, 5, 6]]);
        this.melody = walkMelody(D_DORIAN_HI, chord[3]! + 12, slots, 8);
      }
    }
    const idx = this.pattern[pos]!;
    if (idx >= 0) this.lute(t, chord[idx]!, rand(0.36, 0.5) * (pos === 0 ? 1.15 : 1));
    const mel = this.melody.get(pos);
    if (mel) this.harp(t, mel[0], rand(0.24, 0.32));
  }
}

// ---------------------------------------------------------------------------
// explore_night — low choir pad + sparse harp in A aeolian
// ---------------------------------------------------------------------------
const AEO = {
  Am: [45, 57, 60, 64],
  F: [41, 57, 60, 65],
  C: [48, 55, 60, 64],
  G: [43, 55, 59, 62],
  Dm: [50, 57, 62, 65],
  Em: [40, 55, 59, 64],
} as const;
const NIGHT_PROGS: readonly (readonly Chord[])[] = [
  [AEO.Am, AEO.F, AEO.C, AEO.G],
  [AEO.Am, AEO.Dm, AEO.Am, AEO.Em],
  [AEO.F, AEO.G, AEO.Am, AEO.Am],
  [AEO.Am, AEO.C, AEO.Dm, AEO.Am],
];
const A_PENTA_HI = [69, 72, 74, 76, 79, 81, 84, 86];

class ExploreNight extends Piece {
  readonly tickDur = 60 / 52 / 2;
  private prog: readonly Chord[] = NIGHT_PROGS[0]!;
  constructor(core: AudioCore, start: number) {
    super(core, start, 1.25);
  }
  protected step(t: number, tick: number): void {
    const pos = tick % 8;
    if (tick % 64 === 0) {
      this.prog = pick(NIGHT_PROGS);
      this.drone(t, [33, 40], 64 * this.tickDur + 3, 0.085);
      if (chance(0.3)) bell(this.v(t + 2, -0.4, 0.8), 0, 57, 0.07, 4);
    }
    if (tick % 16 === 0) {
      const chord = this.prog[Math.floor(tick / 16) % 4]!;
      this.choir(t, chord, 16 * this.tickDur, 0.075, chance(0.5) ? 'o' : 'u', 2.6, 2.8);
    }
    const p = pos === 0 ? 0.28 : pos % 2 === 0 ? 0.12 : 0.05;
    if (chance(p)) {
      if (chance(0.15)) {
        // a falling three-note figure
        let i = Math.floor(rand(3, A_PENTA_HI.length));
        for (let k = 0; k < 3; k++, i--) this.harp(t + k * this.tickDur * 0.5, A_PENTA_HI[Math.max(0, i)]!, rand(0.18, 0.26));
      } else this.harp(t, pick(A_PENTA_HI), rand(0.16, 0.28));
    }
  }
}

// ---------------------------------------------------------------------------
// village — warmer, faster lute + recorder melody in G mixolydian, soft hand drum
// ---------------------------------------------------------------------------
const MIX = {
  G: [43, 50, 55, 59, 62],
  F: [41, 48, 53, 57, 60],
  C: [48, 55, 60, 64, 67],
  Dm: [50, 57, 62, 65, 69],
  Em: [40, 47, 52, 55, 59],
  Am: [45, 52, 57, 60, 64],
} as const;
const VILLAGE_PROGS: readonly (readonly Chord[])[] = [
  [MIX.G, MIX.F, MIX.C, MIX.G],
  [MIX.G, MIX.C, MIX.G, MIX.Dm],
  [MIX.Em, MIX.F, MIX.G, MIX.G],
  [MIX.C, MIX.G, MIX.F, MIX.G],
  [MIX.G, MIX.Am, MIX.F, MIX.G],
];
const VILLAGE_ARPS: readonly (readonly number[])[] = [
  [0, 2, 3, 2, 1, 2, 3, 2],
  [0, 3, 4, 3, 1, 3, 4, 3],
  [0, -1, 3, 2, 1, -1, 3, 2],
  [0, 2, 3, 4, 1, 4, 3, 2],
];
const G_MIXO_HI = [67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];
const RHYTHMS: readonly (readonly number[])[] = [
  [2, 1, 1, 2, 2, 4, 4],
  [1, 1, 2, 1, 1, 2, 4, 4],
  [3, 1, 2, 2, 2, 2, 4],
  [2, 2, 1, 1, 2, 3, 1, 4],
];

class Village extends Piece {
  readonly tickDur = 60 / 96 / 2;
  private prog: readonly Chord[] = VILLAGE_PROGS[0]!;
  private arp: readonly number[] = VILLAGE_ARPS[0]!;
  private phraseA = new Map<number, [number, number]>();
  private phrase = new Map<number, [number, number]>();
  constructor(core: AudioCore, start: number) {
    super(core, start, 1.15);
  }
  private makePhrase(startNear: number): Map<number, [number, number]> {
    const rh = pick(RHYTHMS);
    const slots: number[] = [];
    let acc = 0;
    for (const d of rh) {
      slots.push(acc);
      acc += d;
    }
    const m = walkMelody(G_MIXO_HI, startNear, slots, 16);
    // land on a chord tone of G at the end
    const last = slots[slots.length - 1]!;
    const lv = m.get(last);
    if (lv) {
      const pcs = [7, 11, 2];
      let best = lv[0];
      for (let d = 0; d < 3; d++) {
        if (pcs.includes((lv[0] - d + 120) % 12)) { best = lv[0] - d; break; }
        if (pcs.includes((lv[0] + d) % 12)) { best = lv[0] + d; break; }
      }
      m.set(last, [best, lv[1]]);
    }
    return m;
  }
  protected step(t: number, tick: number): void {
    const bar = Math.floor(tick / 8);
    const pos = tick % 8;
    if (tick % 32 === 0) {
      this.prog = pick(VILLAGE_PROGS);
      this.drone(t, [43, 50], 32 * this.tickDur + 2, 0.05);
      // phrase A repeats across sections with variation; B answers
      if (this.phraseA.size === 0 || chance(0.4)) this.phraseA = this.makePhrase(pick([74, 79, 76]));
    }
    const chord = this.prog[bar % 4]!;
    if (pos === 0) {
      this.arp = chance(0.8) ? this.arp : pick(VILLAGE_ARPS);
      if (bar % 4 === 0) this.phrase = chance(0.8) ? this.phraseA : new Map();
      if (bar % 4 === 2) this.phrase = chance(0.6) ? this.makePhrase(pick([72, 74, 77])) : new Map();
    }
    const idx = this.arp[pos]!;
    if (idx >= 0) this.lute(t, chord[idx]!, rand(0.28, 0.36) * (pos === 0 ? 1.2 : pos === 4 ? 1.08 : 1));
    const local = (bar % 2) * 8 + pos;
    const note = this.phrase.get(local);
    if (note) this.flute(t, note[0], note[1] * this.tickDur * 0.92, rand(0.15, 0.18));
    // soft hand drum
    const dv = (): Voice => this.v(t + hum(), 0.05, 0.18);
    if (pos === 0) drumLow(dv(), 0, 0.22);
    else if (pos === 4) drumLow(dv(), 0, 0.14, undefined, 1.1);
    else if ((pos === 2 || pos === 6) && chance(0.7)) drumSlap(dv(), 0, 0.09);
    else if (chance(0.08)) drumSlap(dv(), 0, 0.04);
  }
}

// ---------------------------------------------------------------------------
// combat — frame drums + low strings ostinato in D minor, 100 bpm
// ---------------------------------------------------------------------------
const MIN = { Dm: 50, C: 48, Bb: 46, A: 45, Gm: 43 } as const;
const MIN_THIRD: Record<number, number> = { 50: 65, 48: 64, 46: 62, 45: 61, 43: 58 };
const COMBAT_PROGS: readonly (readonly number[])[] = [
  [MIN.Dm, MIN.Dm, MIN.Bb, MIN.A],
  [MIN.Dm, MIN.C, MIN.Bb, MIN.A],
  [MIN.Dm, MIN.Gm, MIN.Dm, MIN.A],
  [MIN.Dm, MIN.Bb, MIN.Gm, MIN.A],
];
const COMBAT_DRUMS = [
  'L.....L.S...L.S.',
  'L..L..S.L.L.S...',
  'L.s.S.s.L.s.S.sS',
  'L.....L.S..LL.S.',
];
const COMBAT_FILL = 'L...S...L.S.SSSS';
const OSTINATO = [0, 0, 12, 0, 7, 0, 12, 7];

function playDrums(p: Piece & { vv(t: number): Voice }, t: number, ch: string, vel: number): void {
  if (ch === '.') return;
  const v = p.vv(t);
  if (ch === 'L') drumLow(v, 0, vel);
  else if (ch === 'S') drumSlap(v, 0, vel * 0.8);
  else if (ch === 's') drumSlap(v, 0, vel * 0.35);
  else if (ch === 'B') drumBoom(v, 0, vel * 0.9);
}

class Combat extends Piece {
  readonly tickDur = 60 / 100 / 4;
  private prog: readonly number[] = COMBAT_PROGS[0]!;
  private drums = COMBAT_DRUMS[0]!;
  constructor(core: AudioCore, start: number) {
    super(core, start, 0.75);
  }
  vv(t: number): Voice {
    return this.v(t + hum() * 0.5, 0.05, 0.2);
  }
  protected step(t: number, tick: number): void {
    const bar = Math.floor(tick / 16);
    const pos = tick % 16;
    if (tick % 64 === 0) {
      this.prog = pick(COMBAT_PROGS);
      drumBoom(this.vv(t), 0, 0.38);
    }
    const root = this.prog[bar % 4]!;
    if (pos === 0) {
      this.drums = bar % 4 === 3 ? COMBAT_FILL : pick(COMBAT_DRUMS);
      if (bar % 2 === 0 && chance(0.65)) {
        const hi = chance(0.6) ? MIN_THIRD[root]! + 12 : root + 19;
        this.strings(t, hi, 32 * this.tickDur - 0.3, 0.06, 0.7, 0.55, 0.25);
      }
    }
    const ch = this.drums[pos]!;
    playDrums(this, t, ch, pos === 0 ? 0.55 : 0.42 + (bar % 4 === 3 && pos >= 12 ? (pos - 11) * 0.04 : 0));
    if (pos % 2 === 0) {
      const off = OSTINATO[pos / 2]!;
      this.strings(t, root - 12 + off, this.tickDur * 1.7, pos === 0 ? 0.24 : 0.16, 0.012, 0.4);
    } else if (bar % 4 === 3 && pos >= 13) {
      this.strings(t, root - 12 + (pos === 15 ? 12 : 0), this.tickDur * 0.9, 0.13, 0.008, 0.4);
    }
  }
}

// ---------------------------------------------------------------------------
// boss — heavier drums, choir, dissonant clusters, bell tolls
// ---------------------------------------------------------------------------
const BOSS_PROGS: readonly (readonly { root: number; choir: Chord }[])[] = [
  [
    { root: 38, choir: [50, 57, 62, 63] },
    { root: 34, choir: [46, 53, 58, 61] },
    { root: 33, choir: [45, 51, 55, 58] },
    { root: 33, choir: [45, 52, 55, 58, 61] },
  ],
  [
    { root: 38, choir: [50, 57, 62, 65] },
    { root: 39, choir: [51, 58, 63, 67] },
    { root: 37, choir: [49, 52, 55, 58] },
    { root: 38, choir: [50, 57, 63, 65] },
  ],
];
const BOSS_DRUMS = ['B..L..B.L.L.S.LL', 'B...L.S.B.L.S.S.', 'B..L..L.B..LS.SS'];
const BOSS_OST = [0, -1, 12, -1, 0, 0, 13, -1, 0, -1, 12, -1, 1, 0, 12, 0];

class Boss extends Piece {
  readonly tickDur = 60 / 84 / 4;
  private prog = BOSS_PROGS[0]!;
  private drums = BOSS_DRUMS[0]!;
  constructor(core: AudioCore, start: number) {
    super(core, start, 0.78);
  }
  vv(t: number): Voice {
    return this.v(t + hum() * 0.4, 0, 0.3);
  }
  protected step(t: number, tick: number): void {
    const bar = Math.floor(tick / 16);
    const pos = tick % 16;
    if (tick % 64 === 0) this.prog = pick(BOSS_PROGS);
    const c = this.prog[bar % 4]!;
    if (pos === 0) {
      this.drums = bar % 4 === 3 ? 'B..L..B.L.LLSSSS' : pick(BOSS_DRUMS);
      this.choir(t, c.choir, 16 * this.tickDur, 0.1, bar % 2 ? 'a' : 'o', 0.7, 1.4);
      if (bar % 2 === 0) bell(this.v(t, -0.3, 0.7), 0, 50, 0.12, 4);
      if (bar % 8 === 0) for (const m of [50, 57, 62]) brass(this.v(t, 0.2, 0.35), 0, m, 0.7, 0.16);
    }
    playDrums(this, t, this.drums[pos]!, pos === 0 ? 0.6 : 0.46);
    const off = BOSS_OST[pos]!;
    if (off >= 0) this.strings(t, c.root + off, this.tickDur * 1.3, pos % 4 === 0 ? 0.22 : 0.15, 0.008, 0.35);
  }
}

// ---------------------------------------------------------------------------
// title — solemn choir + harp; the game's memorable 4+4 bar theme in 3/4 (D minor)
// ---------------------------------------------------------------------------
/** The "Ashen Crown" theme: per bar, [midi, length in 8ths] (6 eighths per 3/4 bar). */
export const THEME: readonly (readonly (readonly [number, number])[])[] = [
  [[62, 2], [69, 3], [67, 1]],
  [[65, 2], [64, 2], [62, 2]],
  [[60, 2], [62, 1], [64, 1], [65, 2]],
  [[64, 6]],
  [[62, 2], [69, 2], [72, 2]],
  [[70, 3], [69, 1], [67, 2]],
  [[65, 2], [64, 2], [60, 2]],
  [[62, 6]],
];
const TC = {
  Dm: { ch: [50, 57, 62, 65], arp: [62, 65, 69, 74, 77] },
  Bb: { ch: [46, 53, 62, 65], arp: [58, 62, 65, 70, 74] },
  C: { ch: [48, 55, 60, 64], arp: [60, 64, 67, 72, 76] },
  A: { ch: [45, 52, 61, 64], arp: [57, 61, 64, 69, 73] },
  Gm: { ch: [43, 50, 58, 62], arp: [55, 58, 62, 67, 70] },
} as const;
const THEME_CHORDS = [TC.Dm, TC.Bb, TC.C, TC.A, TC.Dm, TC.Gm, TC.C, TC.Dm];
const TITLE_ARPS: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 2, 1],
  [0, 2, 4, 3, 2, -1],
  [0, -1, 2, 3, 4, -1],
  [1, 2, 3, 4, 3, 2],
];

class Title extends Piece {
  readonly tickDur = 60 / 66 / 2;
  private arp: readonly number[] = TITLE_ARPS[0]!;
  constructor(core: AudioCore, start: number) {
    super(core, start, 1);
  }
  protected step(t: number, tick: number): void {
    const bar = Math.floor(tick / 6);
    const pos = tick % 6;
    const section = Math.floor(bar / 8) % 4;
    const b8 = bar % 8;
    const chord = THEME_CHORDS[b8]!;
    if (pos === 0) {
      if (b8 === 0) {
        this.drone(t, [38, 45], 48 * this.tickDur + 3, 0.075);
        if (section === 0) bell(this.v(t, -0.2, 0.8), 0, 50, 0.1, 5);
      }
      this.choir(t, chord.ch, 6 * this.tickDur * 1.05, section === 3 ? 0.1 : 0.085, section % 2 ? 'o' : 'a', 1.0, 1.7);
      this.arp = pick(TITLE_ARPS);
    }
    // melody
    let acc = 0;
    for (const [m, len] of THEME[b8]!) {
      if (acc === pos) {
        const dur = len * this.tickDur;
        if (section === 0) this.harp(t, m + 12, 0.46);
        else if (section === 2) {
          this.flute(t, m + 12, dur * 0.95, 0.15);
          if (len >= 2) this.harp(t, m, 0.22);
        }
      }
      acc += len;
    }
    // accompaniment
    if (section === 1 || section === 2) {
      const i = this.arp[pos]!;
      if (i >= 0 && !(section === 2 && pos === 0)) this.harp(t, chord.arp[i]! - (section === 2 ? 12 : 0), section === 1 ? rand(0.26, 0.34) : 0.16);
    } else if (section === 3 && chance(pos === 0 ? 0.4 : 0.12)) {
      this.harp(t, chord.arp[Math.floor(rand(2, 5))]! + 12, rand(0.15, 0.22));
    }
  }
}

// ---------------------------------------------------------------------------
// victory — short bright IV-V-I cadence in D major, then hands back to exploring
// ---------------------------------------------------------------------------
class Victory extends Piece {
  readonly tickDur = 60 / 92 / 2;
  constructor(core: AudioCore, start: number) {
    super(core, start, 1);
  }
  private strum(t: number, ms: Chord, vel: number): void {
    ms.forEach((m, i) => this.harp(t + i * 0.028, m, vel));
  }
  protected step(t: number, tick: number): void {
    const d = this.tickDur;
    switch (tick) {
      case 0:
        this.strum(t, [43, 50, 55, 59, 62, 67], 0.3);
        for (const m of [67, 71]) brass(this.v(t, 0.2, 0.35), 0, m, d * 1.7, 0.2);
        drumLow(this.v(t, 0, 0.2), 0, 0.35);
        break;
      case 2:
        this.strum(t, [45, 52, 57, 61, 64, 69], 0.3);
        for (const m of [69, 73]) brass(this.v(t, 0.2, 0.35), 0, m, d * 1.7, 0.2);
        drumLow(this.v(t, 0, 0.2), 0, 0.3);
        break;
      case 4:
        this.strum(t, [50, 57, 62, 66, 69, 74, 78], 0.34);
        for (const m of [69, 74, 78]) brass(this.v(t, 0.2, 0.35), 0, m, d * 6, 0.2);
        drumLow(this.v(t, 0, 0.2), 0, 0.45);
        this.choir(t, [50, 57, 62, 66], 2.4, 0.1, 'a', 0.3, 1.8);
        break;
      case 5: case 6: case 7: case 8:
        this.harp(t, [74, 78, 81, 86][tick - 5]!, 0.3);
        break;
      case 10:
        this.flute(t, 86, d * 4, 0.12);
        break;
      default:
        if (tick >= 18) this.done = true;
    }
  }
}

// ---------------------------------------------------------------------------
export class MusicDirector {
  private current: Piece | null = null;
  private currentMood: MusicMood = 'silence';
  private fading: { piece: Piece; until: number }[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;

  constructor(private readonly core: AudioCore, private readonly onPieceDone: (mood: MusicMood) => void) {
    this.timer = setInterval(() => this.tick(), 40);
  }

  get mood(): MusicMood {
    return this.currentMood;
  }

  set(mood: MusicMood): void {
    if (mood === this.currentMood) return;
    this.currentMood = mood;
    const now = this.core.ctx.currentTime;
    const fast = mood === 'combat' || mood === 'boss' || mood === 'victory';
    const fadeOut = fast ? 2 : 3.5;
    const fadeIn = fast ? 1.2 : 3.5;
    if (this.current) {
      this.current.fade(now, 0, fadeOut);
      this.fading.push({ piece: this.current, until: now + fadeOut + 0.3 });
    }
    this.current = this.create(mood, now + 0.08);
    this.current?.fade(now, 1, fadeIn);
    this.tick();
  }

  private create(mood: MusicMood, t: number): Piece | null {
    switch (mood) {
      case 'explore_day': return new ExploreDay(this.core, t);
      case 'explore_night': return new ExploreNight(this.core, t);
      case 'village': return new Village(this.core, t);
      case 'combat': return new Combat(this.core, t);
      case 'boss': return new Boss(this.core, t);
      case 'title': return new Title(this.core, t);
      case 'victory': return new Victory(this.core, t);
      default: return null;
    }
  }

  private tick(): void {
    const ctx = this.core.ctx;
    if (ctx.state !== 'running') return;
    const wall = performance.now();
    const gap = this.lastTick ? (wall - this.lastTick) / 1000 : 0.04;
    this.lastTick = wall;
    const now = ctx.currentTime;
    const horizon = now + Math.min(1.5, Math.max(0.2, gap * 1.5));
    this.current?.pump(now, horizon);
    this.fading = this.fading.filter((f) => {
      if (now > f.until) {
        f.piece.dispose();
        return false;
      }
      f.piece.pump(now, horizon);
      return true;
    });
    if (this.current?.done) {
      const m = this.currentMood;
      this.onPieceDone(m);
    }
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.current?.dispose();
    for (const f of this.fading) f.piece.dispose();
    this.fading = [];
    this.current = null;
  }
}
