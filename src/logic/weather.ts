/** Weather Markov chain and day/night helpers. Pure. */
import type { Rng } from './rng';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'storm';
export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'cloudy', 'rain', 'fog', 'storm'];
export const WEATHER_NAMES: Record<WeatherKind, string> = { clear: '맑음', cloudy: '흐림', rain: '비', fog: '안개', storm: '폭풍우' };

/** Transition probabilities, rows sum to 1. Evaluated every WEATHER_INTERVAL game-seconds. */
const TRANSITIONS: Record<WeatherKind, Record<WeatherKind, number>> = {
  clear: { clear: 0.62, cloudy: 0.28, rain: 0.02, fog: 0.08, storm: 0 },
  cloudy: { clear: 0.25, cloudy: 0.4, rain: 0.22, fog: 0.08, storm: 0.05 },
  rain: { clear: 0.08, cloudy: 0.3, rain: 0.45, fog: 0.05, storm: 0.12 },
  fog: { clear: 0.3, cloudy: 0.2, rain: 0.05, fog: 0.45, storm: 0 },
  storm: { clear: 0, cloudy: 0.25, rain: 0.35, fog: 0, storm: 0.4 },
};

/** Real seconds between weather rolls (a game day is 12 real minutes). */
export const WEATHER_INTERVAL = 90;

export function nextWeather(current: WeatherKind, rng: Rng | { next(): number }): WeatherKind {
  const row = TRANSITIONS[current] ?? TRANSITIONS.clear;
  let r = rng.next();
  for (const k of WEATHER_KINDS) { r -= row[k]; if (r < 0) return k; }
  return current;
}

export interface WeatherEffects { rain: number; fog: number; fireAllowed: boolean; detectMult: number; wind: number }

export function weatherEffects(kind: WeatherKind): WeatherEffects {
  switch (kind) {
    case 'clear': return { rain: 0, fog: 0.1, fireAllowed: true, detectMult: 1, wind: 0.3 };
    case 'cloudy': return { rain: 0, fog: 0.25, fireAllowed: true, detectMult: 0.95, wind: 0.5 };
    case 'rain': return { rain: 0.7, fog: 0.4, fireAllowed: false, detectMult: 0.8, wind: 0.6 };
    case 'fog': return { rain: 0, fog: 0.9, fireAllowed: true, detectMult: 0.7, wind: 0.1 };
    case 'storm': return { rain: 1, fog: 0.55, fireAllowed: false, detectMult: 0.7, wind: 1 };
  }
}

export type DayPhase = 'night' | 'dawn' | 'day' | 'dusk';

/** dayTime 0..1 (0 = midnight, 0.5 = noon). sunHeight −1..1. */
export function timeInfo(dayTime: number): { isNight: boolean; sunHeight: number; phase: DayPhase } {
  const t = ((dayTime % 1) + 1) % 1;
  const sunHeight = -Math.cos(t * Math.PI * 2);
  let phase: DayPhase;
  if (sunHeight < -0.2) phase = 'night';
  else if (sunHeight > 0.2) phase = 'day';
  else phase = t < 0.5 ? 'dawn' : 'dusk';
  return { isNight: sunHeight < -0.05, sunHeight, phase };
}

/** "HH:MM" clock string for UI. */
export function clockString(dayTime: number): string {
  const t = ((dayTime % 1) + 1) % 1;
  const mins = Math.floor(t * 24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}
