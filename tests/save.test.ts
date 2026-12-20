import { describe, it, expect } from 'vitest';
import { SAVE_VERSION, serializeSave, parseSave, newSaveData, type SaveData } from '../src/logic/save';
import { createInventory, addItem, equip } from '../src/logic/inventory';
import { makeItem } from '../src/logic/items';
import { gainSkillXp } from '../src/logic/progression';
import { startQuest } from '../src/logic/quests';

function sample(): SaveData {
  const d = newSaveData();
  const inv = createInventory();
  equip(inv, addItem(inv, makeItem('steel_sword', { level: 3, rarity: 'rare' })).uid);
  addItem(inv, makeItem('potion_hp', { count: 4 }));
  d.inventory = inv;
  gainSkillXp(d.progress, 'blade', 200);
  startQuest(d.quests, 'main');
  d.flags = ['opening_done', 'shard1'];
  d.player = { x: 10.5, y: 2, z: -40, hp: 80, mp: 30, sp: 90 };
  d.dayTime = 0.7; d.weather = 'rain';
  d.discovered = ['ashford', 'wolfwood']; d.openedChests = ['chest_1']; d.defeatedBosses = ['wolfMother'];
  d.playTime = 1234; d.stats = { kills: 12, deaths: 1 };
  d.spells = ['firebolt', 'heal'];
  return d;
}

describe('save', () => {
  it('round-trips', () => {
    const d = sample();
    const back = parseSave(serializeSave(d));
    expect(back).toEqual(d);
    expect(back!.version).toBe(SAVE_VERSION);
  });
  it('rejects garbage without throwing', () => {
    for (const bad of ['', 'null', '{', '[]', '42', '"x"', '{"version":1}', 'undefined']) expect(parseSave(bad), bad).toBeNull();
  });
  it('rejects a wrong version', () => {
    const o = JSON.parse(serializeSave(sample())); o.version = 99;
    expect(parseSave(JSON.stringify(o))).toBeNull();
  });
  it('rejects wrong types and non-finite numbers deep inside', () => {
    const mutations: ((o: any) => void)[] = [
      o => { o.player.x = 'a'; },
      o => { o.player.hp = null; },
      o => { delete o.progress; },
      o => { o.progress.skills.blade.level = -3; },
      o => { delete o.progress.skills.stealth; },
      o => { o.inventory.items[0].uid = 5; },
      o => { o.inventory.items[0].rarity = 'mythic'; },
      o => { o.inventory.items = 'nope'; },
      o => { o.inventory.gold = 1e400; },
      o => { o.inventory.equipped.weapon = 3; },
      o => { o.flags = [1, 2]; },
      o => { o.quests.quests.main.status = 'weird'; },
      o => { o.weather = 'snow'; },
      o => { o.dayTime = 'noon'; },
      o => { o.stats.kills = 'many'; },
      o => { o.discovered = null; },
    ];
    for (const m of mutations) {
      const o = JSON.parse(serializeSave(sample())); m(o);
      expect(parseSave(JSON.stringify(o)), m.toString()).toBeNull();
    }
  });
  it('never throws on random truncations', () => {
    const s = serializeSave(sample());
    for (let i = 0; i < s.length; i += 7) expect(() => parseSave(s.slice(0, i))).not.toThrow();
  });
  it('a fresh save is valid', () => {
    expect(parseSave(serializeSave(newSaveData()))).not.toBeNull();
  });
});
