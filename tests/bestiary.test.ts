import { describe, it, expect } from 'vitest';
import { BESTIARY } from '../src/data/bestiary';
import { ENEMIES } from '../src/data/enemies';
import { DUNGEONS } from '../src/data/dungeons';

describe('bestiary', () => {
  it('has an entry for every enemy, and for nothing else', () => {
    expect(Object.keys(BESTIARY).sort()).toEqual(Object.keys(ENEMIES).sort());
  });

  it('describes each in a sentence or two of Korean and gives one line of advice', () => {
    for (const [id, b] of Object.entries(BESTIARY)) {
      expect(b.desc, id).toMatch(/[가-힣]/);
      expect(b.hint, id).toMatch(/[가-힣]/);
      expect(b.desc.length, id).toBeGreaterThanOrEqual(20);
      expect(b.desc.length, id).toBeLessThanOrEqual(90);
      expect(b.hint.length, id).toBeGreaterThanOrEqual(15);
      expect(b.hint.length, id).toBeLessThanOrEqual(80);
      expect(b.desc.trim().endsWith('.'), id).toBe(true);
      expect(b.hint.trim().endsWith('.'), id).toBe(true);
      expect(b.hint, id).not.toBe(b.desc);
    }
    expect(new Set(Object.values(BESTIARY).map((b) => b.desc)).size).toBe(Object.keys(BESTIARY).length);
    expect(new Set(Object.values(BESTIARY).map((b) => b.hint)).size).toBe(Object.keys(BESTIARY).length);
  });

  it('tells the truth about weaknesses: what the advice says of fire and frost matches the numbers', () => {
    for (const [id, b] of Object.entries(BESTIARY)) {
      const r = ENEMIES[id].resist ?? {};
      if (/불에 약|불에 잘 탄|불을 무서워/.test(b.hint)) expect(r.fire ?? 0, id).toBeLessThan(0);
      if (/냉기에 약/.test(b.hint)) expect(r.frost ?? 0, id).toBeLessThan(0);
      if (/냉기에 강|냉기는 덜|냉기는 거의/.test(b.hint)) expect(r.frost ?? 0, id).toBeGreaterThan(0);
      if (/불은 덜/.test(b.hint)) expect(r.fire ?? 0, id).toBeGreaterThan(0);
      if (/칼은 덜/.test(b.hint)) expect(r.physical ?? 0, id).toBeGreaterThan(0);
      if (/치유의 빛/.test(b.hint)) expect(ENEMIES[id].undead, id).toBe(true);
      if (/멀리서/.test(b.hint) && !/뛰어/.test(b.hint)) expect(ENEMIES[id].ranged || id === 'hollowKing', id).toBeTruthy();
    }
  });

  it('covers everything that waits underground', () => {
    for (const d of DUNGEONS) for (const ids of Object.values(d.groups)) for (const id of ids) expect(BESTIARY[id], `${d.id}: ${id}`).toBeDefined();
  });
});
