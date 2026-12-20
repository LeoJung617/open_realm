import { describe, it, expect } from 'vitest';
import { detectionRange, updateAwareness, isDetected } from '../src/logic/stealth';
import { perkMods } from '../src/logic/perks';

const base = { base: 20, crouching: false, night: false, raining: false, stealthSkill: 0, moving: true, sprinting: false };

describe('detectionRange (DESIGN R-07)', () => {
  it('plain walking in daylight = base', () => {
    expect(detectionRange(base)).toBeCloseTo(20);
  });
  it('crouch 0.5, night 0.6, rain 0.8 multiply', () => {
    expect(detectionRange({ ...base, crouching: true })).toBeCloseTo(10);
    expect(detectionRange({ ...base, night: true })).toBeCloseTo(12);
    expect(detectionRange({ ...base, raining: true })).toBeCloseTo(16);
    expect(detectionRange({ ...base, crouching: true, night: true, raining: true })).toBeCloseTo(20 * 0.5 * 0.6 * 0.8);
  });
  it('stealth skill reduces by stealth/200', () => {
    expect(detectionRange({ ...base, stealthSkill: 100 })).toBeCloseTo(10);
    expect(detectionRange({ ...base, stealthSkill: 50, stealthBonus: 50 })).toBeCloseTo(10);
  });
  it('sprinting is loud, standing still is quiet', () => {
    expect(detectionRange({ ...base, sprinting: true })).toBeCloseTo(30);
    expect(detectionRange({ ...base, moving: false })).toBeCloseTo(14);
  });
  it('그림자 걸음 perk halves crouched detection, but not standing', () => {
    const m = perkMods(['st_shadowstep']);
    expect(detectionRange({ ...base, crouching: true, crouchDetectMult: m.crouchDetectMult })).toBeCloseTo(5);
    expect(detectionRange({ ...base, crouching: false, crouchDetectMult: m.crouchDetectMult })).toBeCloseTo(20);
  });
  it('never negative even with huge bonuses', () => {
    expect(detectionRange({ ...base, stealthSkill: 100, stealthBonus: 500 })).toBeGreaterThan(0);
  });
});

describe('updateAwareness', () => {
  it('fills faster when close and only with line of sight', () => {
    const near = updateAwareness(0, 0.5, 2, 20, true);
    const far = updateAwareness(0, 0.5, 18, 20, true);
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
    expect(updateAwareness(0, 0.5, 2, 20, false)).toBe(0);
  });
  it('decays out of range and stays in [0,1]', () => {
    expect(updateAwareness(0.5, 1, 30, 20, true)).toBeLessThan(0.5);
    expect(updateAwareness(0.05, 5, 30, 20, true)).toBe(0);
    expect(updateAwareness(0.9, 5, 1, 20, true)).toBe(1);
  });
  it('point-blank detection takes well under a second; edge takes a few seconds', () => {
    let a = 0, t = 0;
    while (!isDetected(a) && t < 10) { a = updateAwareness(a, 0.05, 1, 20, true); t += 0.05; }
    expect(t).toBeLessThan(0.8);
    a = 0; t = 0;
    while (!isDetected(a) && t < 20) { a = updateAwareness(a, 0.05, 19, 20, true); t += 0.05; }
    expect(t).toBeGreaterThan(1.5);
    expect(t).toBeLessThan(6);
  });
});
