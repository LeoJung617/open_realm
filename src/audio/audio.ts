// Public audio API for Open Realm. All sound is synthesized at runtime with the Web Audio API.
// Safe to import anywhere: nothing touches audio hardware until unlock() is called from a user
// gesture, and every method is a silent no-op when Web Audio is unavailable (node, tests).
import { AmbientEngine } from './ambient';
import { AudioCore, clamp, rand } from './core';
import { clearInstrumentCache } from './instruments';
import { MusicDirector } from './music';
import { SFX } from './sfx';
import type { AmbientState, MusicMood, PlayOpts, SfxName } from './types';

export type { AmbientState, MusicMood, PlayOpts, Region, SfxName } from './types';
export { MUSIC_MOODS, SFX_NAMES } from './types';

type Volumes = { master: number; music: number; sfx: number; ambient: number };

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

const RESUME_MOODS: readonly MusicMood[] = ['explore_day', 'explore_night', 'village'];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private core: AudioCore | null = null;
  private music: MusicDirector | null = null;
  private ambient: AmbientEngine | null = null;
  private vol: Volumes = { master: 0.9, music: 0.6, sfx: 0.85, ambient: 0.7 };
  private pendingMood: MusicMood = 'silence';
  private resumeMood: MusicMood | null = null;
  private lastAmbient: AmbientState | null = null;
  private muffle = 0;
  private unlocking: Promise<void> | null = null;
  private disposed = false;

  constructor() {
    /* intentionally empty: no work before unlock() */
  }

  /** Must be called from a user gesture (click/key). Safe to call repeatedly. */
  unlock(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.ctx && this.ctx.state === 'running') return Promise.resolve();
    if (this.unlocking) return this.unlocking;
    this.unlocking = this.doUnlock().finally(() => {
      this.unlocking = null;
    });
    return this.unlocking;
  }

  private async doUnlock(): Promise<void> {
    try {
      if (!this.ctx) {
        const Ctor = getAudioContextCtor();
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.core = new AudioCore(this.ctx, this.vol);
        this.core.setMuffle(this.muffle);
        this.music = new MusicDirector(this.core, (m) => this.onPieceDone(m));
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      if (this.ctx.state === 'running' && this.music && this.music.mood !== this.pendingMood) this.music.set(this.pendingMood);
    } catch {
      /* audio unavailable: stay silent */
    }
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** current (requested) music mood */
  get mood(): MusicMood {
    return this.pendingMood;
  }

  setVolumes(v: { master?: number; music?: number; sfx?: number; ambient?: number }): void {
    const fix = (x: number | undefined, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, 0, 1) : d);
    this.vol = {
      master: fix(v.master, this.vol.master),
      music: fix(v.music, this.vol.music),
      sfx: fix(v.sfx, this.vol.sfx),
      ambient: fix(v.ambient, this.vol.ambient),
    };
    const c = this.core;
    if (!c) return;
    try {
      c.setMaster(this.vol.master);
      c.music.setVolume(this.vol.music);
      c.sfx.setVolume(this.vol.sfx);
      c.ambient.setVolume(this.vol.ambient);
    } catch {
      /* ignore */
    }
  }

  getVolumes(): Volumes {
    return { ...this.vol };
  }

  /** Fire-and-forget SFX. pan -1..1 optional; distance in meters attenuates (0 = at listener). */
  play(name: SfxName, opts: PlayOpts = {}): void {
    const c = this.core;
    if (!c || !this.ctx || this.ctx.state !== 'running') return;
    const def = SFX[name];
    if (!def) return;
    try {
      const dist = Math.max(0, opts.distance ?? 0);
      if (dist > 150) return;
      const att = 1 / (1 + dist * 0.08);
      const vol = clamp(opts.volume ?? 1, 0, 2) * def.gain * att;
      if (vol < 0.003) return;
      const basePitch = clamp(opts.pitch ?? 1, 0.25, 4);
      const pitch = def.tonal ? basePitch : basePitch * rand(0.94, 1.06);
      const v = c.voice('sfx', this.ctx.currentTime + 0.005, {
        gain: vol,
        pan: opts.pan,
        reverb: Math.min(0.9, def.reverb + dist * 0.004),
        lowpass: dist > 2 ? 18000 / (1 + dist * 0.06) : undefined,
      });
      def.fn(v, pitch);
      if (def.duck && dist < 20) this.duck(def.duck);
    } catch {
      /* never throw from audio */
    }
  }

  /** Crossfades to a mood (2-4 s). Music is generative and never loops identically. */
  setMusic(mood: MusicMood): void {
    if (mood === this.pendingMood) return;
    this.pendingMood = mood;
    if (RESUME_MOODS.includes(mood)) this.resumeMood = mood;
    if (!this.music || !this.unlocked) return;
    try {
      this.music.set(mood);
    } catch {
      /* ignore */
    }
  }

  private onPieceDone(mood: MusicMood): void {
    if (mood !== 'victory') return;
    let next = this.resumeMood;
    if (!next) {
      const t = this.lastAmbient?.dayTime ?? 0.5;
      next = t > 0.25 && t < 0.78 ? 'explore_day' : 'explore_night';
    }
    this.setMusic(next);
  }

  /** Called every frame or a few times per second; smoothly updates ambient layers. */
  updateAmbient(state: AmbientState, dt: number): void {
    this.lastAmbient = state;
    const c = this.core;
    if (!c || !this.ctx || this.ctx.state !== 'running') return;
    try {
      if (!this.ambient) this.ambient = new AmbientEngine(c);
      this.ambient.update(state, dt);
    } catch {
      /* ignore */
    }
  }

  /** Low-pass "muffled" effect e.g. when the player is at low HP or menus open. */
  setMuffle(amount: number): void {
    this.muffle = clamp(Number.isFinite(amount) ? amount : 0, 0, 1);
    try {
      this.core?.setMuffle(this.muffle);
    } catch {
      /* ignore */
    }
  }

  /** Short duck of music when big events play */
  duck(seconds = 1.5): void {
    try {
      this.core?.music.duck(clamp(seconds, 0.05, 10), 0.35);
    } catch {
      /* ignore */
    }
  }

  /** number of live voices per pool (debug / tests) */
  stats(): { sfx: number; music: number; ambient: number; state: string } {
    const c = this.core;
    return {
      sfx: c?.pools.sfx.count ?? 0,
      music: c?.pools.music.count ?? 0,
      ambient: c?.pools.ambient.count ?? 0,
      state: this.ctx?.state ?? 'none',
    };
  }

  /** for meters / visualizers: the master output node (null before unlock) */
  get output(): AudioNode | null {
    return this.core?.output ?? null;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.music?.dispose();
      this.ambient?.dispose();
      this.core?.killAll();
      void this.ctx?.close();
    } catch {
      /* ignore */
    }
    clearInstrumentCache();
    this.music = null;
    this.ambient = null;
    this.core = null;
    this.ctx = null;
  }
}

export const audio: AudioEngine = new AudioEngine();
