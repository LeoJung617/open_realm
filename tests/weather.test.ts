import { describe, it, expect } from 'vitest';
import { nextWeather, weatherEffects, timeInfo, WEATHER_KINDS, WEATHER_NAMES } from '../src/logic/weather';
import { createRng } from '../src/logic/rng';

describe('weather', () => {
  it('Markov chain visits every state and tends to persist', () => {
    const rng = createRng(2); let w = nextWeather('clear', rng); const seen = new Set<string>([w]); let stay = 0;
    for (let i = 0; i < 2000; i++) { const n = nextWeather(w, rng); if (n === w) stay++; w = n; seen.add(w); }
    expect(seen).toEqual(new Set(WEATHER_KINDS));
    expect(stay / 2000).toBeGreaterThan(0.4);
  });
  it('rain stops fire and shortens detection', () => {
    expect(weatherEffects('rain').fireAllowed).toBe(false);
    expect(weatherEffects('storm').fireAllowed).toBe(false);
    expect(weatherEffects('clear').fireAllowed).toBe(true);
    expect(weatherEffects('rain').detectMult).toBeCloseTo(0.8);
    expect(weatherEffects('clear').detectMult).toBe(1);
    expect(weatherEffects('fog').fog).toBeGreaterThan(weatherEffects('clear').fog);
    expect(weatherEffects('storm').rain).toBeGreaterThan(weatherEffects('rain').rain);
    for (const k of WEATHER_KINDS) expect(WEATHER_NAMES[k]).toMatch(/[가-힣]/);
  });
});

describe('timeInfo', () => {
  it('midnight is night, noon is day, morning dawn, evening dusk', () => {
    expect(timeInfo(0).isNight).toBe(true);
    expect(timeInfo(0).phase).toBe('night');
    expect(timeInfo(0.5).phase).toBe('day');
    expect(timeInfo(0.5).sunHeight).toBeCloseTo(1);
    expect(timeInfo(0).sunHeight).toBeCloseTo(-1);
    expect(timeInfo(0.25).phase).toBe('dawn');
    expect(timeInfo(0.75).phase).toBe('dusk');
    expect(timeInfo(0.5).isNight).toBe(false);
  });
  it('wraps values outside 0..1', () => {
    expect(timeInfo(1.5).phase).toBe('day');
    expect(timeInfo(-0.5).phase).toBe('day');
  });
});
