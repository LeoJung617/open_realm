import { describe, it, expect } from 'vitest';
import { ENEMIES, type EnemyModel } from '../src/data/enemies';
import { ITEM_BASES, LOOT_TABLES } from '../src/data/items';
import { DIG_SITES } from '../src/data/secrets';
import { makeItem, rollLoot } from '../src/logic/items';
import { computeDamage } from '../src/logic/combat';
import { createRng } from '../src/logic/rng';

const noCrit = { next: () => 0.99 };
/** The ten the brief names, with the model each must use (game/ai.ts keys its habits by model). */
const TEN: Record<string, EnemyModel> = {
  ghoul: 'ghoul', wraith: 'wraith', cultist: 'cultist', cryptGuardian: 'guardian', skeletonArcher: 'skeletonArcher',
  skeletonChampion: 'skeletonChampion', graveSpider: 'spider', caveBat: 'bat', bogLurker: 'lurker', boneHound: 'hound',
};
const KEEPERS = ['cryptGuardian', 'lampKeeper', 'tombWarden'];
const NEW = [...Object.keys(TEN), 'lampKeeper', 'tombWarden'];
const hitsToKill = (weapon: string, level: number, skill: number, id: string) => {
  const w = makeItem(weapon, { level });
  const hit = computeDamage({ base: w.damage!, skillLevel: skill, armor: ENEMIES[id].armor, rng: noCrit }).amount;
  return Math.ceil(ENEMIES[id].hp / hit);
};

describe('the things underground', () => {
  it('defines the ten new monsters with their models, Korean names and loot tables', () => {
    for (const [id, model] of Object.entries(TEN)) {
      const e = ENEMIES[id];
      expect(e, id).toBeDefined();
      expect(e.id).toBe(id);
      expect(e.model, id).toBe(model);
      expect(e.name, id).toMatch(/^[가-힣 ]+$/);
      expect(LOOT_TABLES[e.lootTable], id).toBeDefined();
      expect(e.lootTable, id).toBe(id);
      expect(e.hp, id).toBeGreaterThan(0);
      expect(e.damage, id).toBeGreaterThan(0);
      expect(e.speed, id).toBeGreaterThan(0);
      expect(e.passive, id).toBeFalsy();
      expect(e.level, id).toBeGreaterThanOrEqual(1);
    }
    expect(new Set(NEW.map((id) => ENEMIES[id].name)).size).toBe(NEW.length);
    expect(ENEMIES.ghoul.name).toBe('걸귀');
    expect(ENEMIES.wraith.name).toBe('망령');
    expect(ENEMIES.cultist.name).toBe('공허 사제');
    expect(ENEMIES.cryptGuardian.name).toBe('납골당 수호자');
    expect(ENEMIES.graveSpider.name).toBe('무덤 거미');
    expect(ENEMIES.caveBat.name).toBe('동굴 박쥐');
    expect(ENEMIES.bogLurker.name).toBe('늪 잠복자');
    expect(ENEMIES.boneHound.name).toBe('뼈 사냥개');
  });

  it('keeps every model the game has habits for, and adds no model beyond the brief', () => {
    const models = new Set(Object.values(ENEMIES).map((e) => e.model));
    for (const m of Object.values(TEN)) expect(models.has(m), m).toBe(true);
    // the two extra keepers reuse models, so no rig is owed for them
    expect(ENEMIES.lampKeeper.model).toBe('wraith');
    expect(ENEMIES.tombWarden.model).toBe('guardian');
  });

  it('makes the three casters and shooters fight from afar, within the range the AI expects', () => {
    for (const id of ['wraith', 'cultist', 'skeletonArcher', 'lampKeeper']) {
      const e = ENEMIES[id];
      expect(e.ranged, id).toBe(true);
      expect(e.attackRange, id).toBeGreaterThanOrEqual(12);
      expect(e.attackRange, id).toBeLessThanOrEqual(20);
      expect(e.aggroRange, id).toBeGreaterThanOrEqual(e.attackRange);
      expect(e.attackCooldown, id).toBeGreaterThanOrEqual(2);
    }
    for (const id of NEW) if (!ENEMIES[id].ranged) expect(ENEMIES[id].attackRange, id).toBeLessThan(3.5);
    // an arrow from the far end of a hall must not be noticed from the stairs: under 6 cells
    expect(ENEMIES.skeletonArcher.aggroRange).toBeLessThan(24);
  });

  it('tunes each to its habit', () => {
    // a bat is rarely in reach: when it is, one or two blows of the first sword end it
    expect(hitsToKill('rusty_sword', 1, 5, 'caveBat')).toBeLessThanOrEqual(2);
    // ghouls: fast, weak, in packs
    expect(ENEMIES.ghoul.speed).toBeGreaterThan(ENEMIES.skeleton.speed + 1.5);
    expect(ENEMIES.ghoul.hp).toBeLessThan(ENEMIES.skeleton.hp * 0.7);
    const ghoulHits = hitsToKill('steel_sword', 3, 12, 'ghoul');
    expect(ghoulHits).toBeGreaterThanOrEqual(2);
    expect(ghoulHits).toBeLessThanOrEqual(4);
    // a web already halves speed, so the spider bites softly
    expect(ENEMIES.graveSpider.damage).toBeLessThanOrEqual(ENEMIES.wolf.damage);
    // a wraith slips away every 5 s: little health, but steel finds less of it
    expect(ENEMIES.wraith.resist?.physical).toBeGreaterThan(0);
    expect(ENEMIES.wraith.resist!.physical!).toBeLessThanOrEqual(0.4);
    expect(ENEMIES.wraith.hp).toBeLessThan(ENEMIES.skeleton.hp);
    expect(ENEMIES.wraith.armor).toBe(0);
    // a lurker is noticed late and hits hard once
    expect(ENEMIES.bogLurker.aggroRange).toBeLessThanOrEqual(8);
    expect(ENEMIES.bogLurker.damage).toBeGreaterThan(ENEMIES.skeleton.damage * 1.4);
    // the hound outruns the wolf it once hunted
    expect(ENEMIES.boneHound.speed).toBeGreaterThan(ENEMIES.wolf.speed);
    // the champion is the soldier's elder brother, and still less than a troll
    expect(ENEMIES.skeletonChampion.hp).toBeGreaterThanOrEqual(ENEMIES.skeleton.hp * 2);
    expect(ENEMIES.skeletonChampion.hp).toBeLessThan(ENEMIES.troll.hp);
    expect(ENEMIES.skeletonChampion.damage).toBeLessThan(ENEMIES.troll.damage);
    for (const id of ['ghoul', 'wraith', 'skeletonArcher', 'skeletonChampion', 'boneHound', ...KEEPERS]) expect(ENEMIES[id].undead, id).toBe(true);
    expect(ENEMIES.cultist.undead).toBeFalsy();
    expect(ENEMIES.cultist.faction).toBe('hollow');
  });

  it('no ordinary one two-shots a wanderer in the armour of its level', () => {
    for (const id of NEW) {
      const e = ENEMIES[id];
      const armor = makeItem(e.level >= 5 ? 'leather_armor' : 'padded_armor', { level: e.level }).armor!;
      const heavy = computeDamage({ base: e.damage * 1.5, skillLevel: 0, armor, rng: noCrit }).amount;
      // 100 health at the start, more later: even the heaviest blow leaves well over half
      expect(heavy, id).toBeLessThan(45);
    }
  });

  it('makes the three keepers bosses that grow fiercer and call nothing up', () => {
    for (const id of KEEPERS) {
      const e = ENEMIES[id];
      expect(e.boss, id).toBe(true);
      expect(e.title, id).toMatch(/[가-힣]/);
      expect(e.phases?.length, id).toBe(2);
      expect(e.phases![0].hpFrac, id).toBe(1);
      expect(e.phases![1].hpFrac, id).toBeLessThan(0.6);
      expect(e.phases![1].damageMult, id).toBeGreaterThan(1);
      expect(e.phases![1].line, id).toMatch(/[가-힣]/);
      for (const ph of e.phases!) expect(ph.summon, id).toBeUndefined();
      expect(LOOT_TABLES[e.lootTable].drops.some((d) => d.chance === 1 && d.equip?.minRarity), id).toBe(true);
    }
    // side bosses: each below the story boss of its tier
    expect(ENEMIES.cryptGuardian.level).toBeLessThan(ENEMIES.lampKeeper.level);
    expect(ENEMIES.lampKeeper.level).toBeLessThan(ENEMIES.tombWarden.level);
    expect(ENEMIES.cryptGuardian.hp).toBeLessThan(ENEMIES.wolfMother.hp);
    expect(ENEMIES.lampKeeper.hp).toBeLessThanOrEqual(ENEMIES.morga.hp);
    expect(ENEMIES.tombWarden.hp).toBeLessThan(ENEMIES.malrec.hp);
    expect(ENEMIES.tombWarden.damage).toBeLessThan(ENEMIES.malrec.damage);
    // the first keeper can be beaten by a level-4 wanderer in a fight of fair length
    const hits = hitsToKill('steel_sword', 4, 15, 'cryptGuardian');
    expect(hits).toBeGreaterThanOrEqual(15);
    expect(hits).toBeLessThanOrEqual(40);
  });

  it('gets harder with level: health and damage rise along the ordinary ones', () => {
    const melee = ['caveBat', 'graveSpider', 'ghoul', 'boneHound', 'skeletonChampion'];
    for (let i = 1; i < melee.length; i++) {
      expect(ENEMIES[melee[i]].level, melee[i]).toBeGreaterThanOrEqual(ENEMIES[melee[i - 1]].level);
      expect(ENEMIES[melee[i]].hp, melee[i]).toBeGreaterThan(ENEMIES[melee[i - 1]].hp);
      expect(ENEMIES[melee[i]].damage, melee[i]).toBeGreaterThan(ENEMIES[melee[i - 1]].damage);
    }
  });

  it('drops only things that exist, and every table rolls', () => {
    for (const id of [...NEW, 'chest_royal']) {
      const t = LOOT_TABLES[id];
      expect(t, id).toBeDefined();
      for (const d of t.drops) {
        expect(d.chance > 0 && d.chance <= 1, id).toBe(true);
        if (d.baseId) expect(ITEM_BASES[d.baseId], `${id}: ${d.baseId}`).toBeDefined();
      }
      for (let seed = 1; seed <= 40; seed++) {
        const level = ENEMIES[id]?.level ?? 7;
        for (const it of rollLoot(createRng(seed * 7919), id, level)) {
          expect(ITEM_BASES[it.baseId] ?? it.name, `${id}: ${it.baseId}`).toBeTruthy();
          expect(it.name, id).toMatch(/[가-힣]/);
        }
      }
    }
  });

  it('names its leavings so that each shows a drawn glyph, with a line of text', () => {
    const words = ['fang', 'bone', 'hide', 'candle', 'mask', 'ring'];
    for (const id of ['bat_hide', 'spider_fang', 'gnawed_bone', 'hound_fang', 'grave_candle', 'void_mask', 'lurker_hide', 'warden_ring']) {
      const b = ITEM_BASES[id];
      expect(b, id).toBeDefined();
      expect(b.kind, id).toBe('material');
      expect(b.value, id).toBeGreaterThan(0);
      expect(b.desc ?? '', id).toMatch(/[가-힣]/);
      expect(words.some((w) => id.includes(w)), id).toBe(true);
      // every one of them can actually drop
      expect(Object.values(LOOT_TABLES).some((t) => t.drops.some((d) => d.baseId === id)), id).toBe(true);
    }
  });

  it('rises from dug graves only as something that exists and is no boss', () => {
    for (const s of DIG_SITES) {
      if (!s.ambush) continue;
      expect(ENEMIES[s.ambush], s.id).toBeDefined();
      expect(ENEMIES[s.ambush].boss, s.id).toBeFalsy();
      expect(ENEMIES[s.ambush].passive, s.id).toBeFalsy();
      expect(ENEMIES[s.ambush].ranged, s.id).toBeFalsy();
    }
    expect(new Set(DIG_SITES.filter((s) => s.ambush).map((s) => s.ambush)).size).toBeGreaterThanOrEqual(5);
  });
});
