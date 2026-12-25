// Underground places. Each one is drawn as text in data/dungeons.ts and built here, on first entry,
// in an interior zone far outside the open world (logic/world.ts): a level floor walled in by its
// own plan, no sky, black fog, and only torches, the wanderer's lantern and the pale light of the
// way out to see by.
import * as THREE from 'three';
import type { Game } from './game';
import type { ExtTarget } from './interact';
import type { Enemy } from '../entities/enemy';
import { registerZone } from '../logic/world';
import { addBox, addCircle } from './collision';
import { DUNGEONS, type DungeonDef } from '../data/dungeons';
import { rollLoot, makeItem, type Item } from '../logic/items';
import { LOOT_TABLES } from '../data/items';
import { SURVEY_XP } from '../logic/survey';
import { matStandard, colored, mergeColored } from '../models/materials';
import { createChest, type Built } from '../models/structures';
import { rng } from '../models/util';
import { audio } from '../audio/audio';

/** The pieces a dungeon is assembled from (the crypt kit supplies them per theme). */
export interface CryptKit {
  /** 4 x 4 m tiles centred on the cell, top at y = 0 */
  floor: THREE.BufferGeometry[];
  /** a wall face 4 m wide standing on a cell edge: centred at x = 0, face at z = 0 looking +z */
  wall: THREE.BufferGeometry[];
  pillar: THREE.BufferGeometry;
  ceiling: THREE.BufferGeometry;
  arch: THREE.BufferGeometry;
  wallHeight: number;
  sarcophagus(): Built; coffin(): Built; altar(): Built; gate(): Built;
  sconce(): Built & { fireAnchor: THREE.Object3D };
  brazier(): Built & { fireAnchor: THREE.Object3D };
  stairsUp(): Built & { doorAnchor: THREE.Object3D };
  rubble(seed: number): Built; bones(seed: number): Built; urns(seed: number): Built; column(seed: number): Built;
  rewardChest(): Built & { lid: THREE.Object3D };
}
export type KitFactory = (theme: DungeonDef['theme']) => CryptKit;

export const CELL = 4;
const FLOOR_Y = 20;
/** dungeons stand in a row east of the world, well apart from each other */
const SLOT_X = 2000, SLOT_STEP = 400;

const FLAME: Record<DungeonDef['theme'], number> = { crypt: 0xff8a3a, barrow: 0xff7a30, sunken: 0x8fd66a, frost: 0x8ac8ff };
const DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

interface Chest { id: string; x: number; z: number; lid?: THREE.Object3D; open: number; reward: boolean }
interface Site {
  def: DungeonDef;
  ox: number; oz: number; w: number; h: number;
  rows: string[];
  /** cells the wanderer and monsters can stand on */
  walk: boolean[];
  entrance: { x: number; z: number; facing: number };
  exit: { x: number; z: number };
  packs: { x: number; z: number; enemies: string[] }[];
  chests: Chest[];
  flames: { x: number; y: number; z: number; scale: number }[];
  group: THREE.Group | null;
  /** playTime when its monsters were last cleared out, for the respawn wait */
  emptiedAt: number;
}

export class Dungeons {
  g: Game;
  private kit: KitFactory;
  private sites = new Map<string, Site>();
  private current: Site | null = null;
  private mobs: Enemy[] = [];
  /** where each dungeon's door stands in the open world (set when the points of interest are placed) */
  doors = new Map<string, { x: number; z: number; facing: number }>();

  constructor(g: Game, kit: KitFactory = plainKit) {
    this.g = g; this.kit = kit;
    DUNGEONS.forEach((def, i) => this.register(def, i));
    g.interact.providers.push((p, add) => this.targets(p, add));
  }

  get inside(): DungeonDef | null { return this.current?.def ?? null; }

  /** The name of a dungeon that can be entered, or null for an unknown id. */
  nameOf(id: string): string | null { return this.sites.get(id)?.def.name ?? null; }

  /** Chests still shut in the dungeon the wanderer is in (the survey pulse shows them). */
  unopened(): { id: string; x: number; z: number }[] {
    return this.current ? this.current.chests.filter((c) => c.open <= 0) : [];
  }

  /** Reads a plan and stakes out its zone and walls. Nothing is drawn until someone goes in. */
  register(def: DungeonDef, index = this.sites.size): void {
    const rows = def.layout;
    const h = rows.length, w = Math.max(...rows.map((r) => r.length));
    const ox = SLOT_X, oz = index * SLOT_STEP;
    const at = (cx: number, cz: number) => (cx < 0 || cz < 0 || cx >= w || cz >= h ? '#' : rows[cz][cx] ?? '#');
    const open = (cx: number, cz: number) => { const c = at(cx, cz); return c !== '#' && c !== ' '; };
    const walk: boolean[] = [];
    for (let cz = 0; cz < h; cz++) for (let cx = 0; cx < w; cx++) walk.push(open(cx, cz));
    const centre = (cx: number, cz: number) => ({ x: ox + (cx + 0.5) * CELL, z: oz + (cz + 0.5) * CELL });
    const site: Site = { def, ox, oz, w, h, rows, walk, entrance: { x: ox, z: oz, facing: 0 }, exit: { x: ox, z: oz }, packs: [], chests: [], flames: [], group: null, emptiedAt: -1e9 };
    let nChest = 0;
    for (let cz = 0; cz < h; cz++) for (let cx = 0; cx < w; cx++) {
      const c = at(cx, cz), p = centre(cx, cz);
      if (!open(cx, cz)) {
        // rock next to open floor stops bodies, arrows, sight and the camera
        let edge = false;
        for (let dz = -1; dz <= 1 && !edge; dz++) for (let dx = -1; dx <= 1; dx++) if (open(cx + dx, cz + dz)) { edge = true; break; }
        if (edge) addBox(p.x, p.z, CELL, CELL, 0, 'crypt');
        continue;
      }
      if (c === 'E') {
        // arrive facing away from the wall the stairs climb through
        const back = DIRS.find(([dx, dz]) => !open(cx + dx, cz + dz)) ?? [0, -1];
        site.entrance = { x: p.x, z: p.z, facing: Math.atan2(-back[0], -back[1]) };
        site.exit = { x: p.x + back[0] * 1.2, z: p.z + back[1] * 1.2 };
      } else if (c === 'B') site.chests.push({ id: `dg:${def.id}:reward`, x: p.x, z: p.z, open: 0, reward: true });
      else if (c === 'c') site.chests.push({ id: `dg:${def.id}:c${nChest++}`, x: p.x, z: p.z, open: 0, reward: false });
      else if (c === 'p') addCircle(p.x, p.z, 0.95, 'crypt');
      else if (c >= '1' && c <= '9') site.packs.push({ x: p.x, z: p.z, enemies: def.groups[c] ?? [] });
    }
    registerZone({
      id: `dungeon:${def.id}`, x0: ox, z0: oz, x1: ox + w * CELL, z1: oz + h * CELL, floor: FLOOR_Y,
      isFloor: (x, z) => { const cx = Math.floor((x - ox) / CELL), cz = Math.floor((z - oz) / CELL); return cx >= 0 && cz >= 0 && cx < w && cz < h && walk[cz * w + cx]; },
    });
    this.sites.set(def.id, site);
  }

  // ------------------------------------------------------------------ building
  private build(s: Site): THREE.Group {
    const kit = this.kit(s.def.theme);
    const H = kit.wallHeight;
    const group = new THREE.Group();
    group.name = `dungeon:${s.def.id}`;
    const r = rng(hashStr(s.def.id));
    const at = (cx: number, cz: number) => (cx < 0 || cz < 0 || cx >= s.w || cz >= s.h ? '#' : s.rows[cz][cx] ?? '#');
    const open = (cx: number, cz: number) => { const c = at(cx, cz); return c !== '#' && c !== ' '; };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    const put = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rot = 0) =>
      geo.clone().applyMatrix4(m.compose(v.set(x, y, z), q.setFromAxisAngle(up, rot), one));
    const solid: THREE.BufferGeometry[] = [];
    const capGeo = colored(new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2), 0x08080a, 0);
    const prop = <T extends Built>(b: T, x: number, z: number, rot: number): T => { b.object.position.set(x, FLOOR_Y, z); b.object.rotation.y = rot; group.add(b.object); return b; };
    const flame = (anchor: THREE.Object3D, scale: number) => { group.updateMatrixWorld(true); const p = anchor.getWorldPosition(new THREE.Vector3()); s.flames.push({ x: p.x, y: p.y, z: p.z, scale }); };

    for (let cz = 0; cz < s.h; cz++) for (let cx = 0; cx < s.w; cx++) {
      const x = s.ox + (cx + 0.5) * CELL, z = s.oz + (cz + 0.5) * CELL;
      const c = at(cx, cz);
      if (!open(cx, cz)) {
        // the top of the rock, so a room reads as cut out of something solid when seen from above
        let edge = false;
        for (let dz = -1; dz <= 1 && !edge; dz++) for (let dx = -1; dx <= 1; dx++) if (open(cx + dx, cz + dz)) { edge = true; break; }
        if (edge) solid.push(put(capGeo, x, FLOOR_Y + H, z));
        continue;
      }
      solid.push(put(kit.floor[Math.floor(r() * kit.floor.length)], x, FLOOR_Y, z, Math.floor(r() * 4) * Math.PI / 2));
      const walls: [number, number][] = [];
      for (const [dx, dz] of DIRS) {
        if (open(cx + dx, cz + dz)) continue;
        walls.push([dx, dz]);
        // the face stands on the shared edge and looks back into the open cell
        solid.push(put(kit.wall[Math.floor(r() * kit.wall.length)], x + dx * CELL / 2, FLOOR_Y, z + dz * CELL / 2, Math.atan2(-dx, -dz)));
      }
      const [wx, wz] = walls[0] ?? [0, -1];
      const inward = Math.atan2(-wx, -wz);
      if (c === 't') { const b = prop(kit.sconce(), x + wx * (CELL / 2 - 0.02), z + wz * (CELL / 2 - 0.02), inward); flame(b.fireAnchor, 0.55); }
      else if (c === 'p') prop(kit.column(Math.floor(r() * 1e6)), x, z, r() * Math.PI * 2);
      else if (c === 'E') prop(kit.stairsUp(), x + wx * (CELL / 2 - 0.02), z + wz * (CELL / 2 - 0.02), inward);
      else if (c === 'B' || c === 'c') {
        const ch = s.chests.find((k) => Math.abs(k.x - x) < 0.1 && Math.abs(k.z - z) < 0.1)!;
        const b = prop(c === 'B' ? kit.rewardChest() : createChest(), x, z, walls.length ? inward : Math.atan2(s.entrance.x - x, s.entrance.z - z));
        ch.lid = b.lid;
        addCircle(x, z, 0.75, 'crypt');
      } else if (c === '.' && walls.length === 1 && r() < 0.2 && !this.nearSpecial(s, cx, cz)) {
        // the dead and their leavings along the walls
        const roll = r(), seed = Math.floor(r() * 1e6);
        const off = CELL / 2 - 0.9;
        if (roll < 0.22 && s.def.theme !== 'barrow') { prop(kit.sarcophagus(), x + wx * (off - 0.25), z + wz * (off - 0.25), inward + Math.PI / 2); addCircle(x + wx * (off - 0.25), z + wz * (off - 0.25), 1.0, 'crypt'); }
        else if (roll < 0.36) { prop(kit.coffin(), x + wx * off, z + wz * off, inward + Math.PI / 2 + (r() - 0.5) * 0.3); addCircle(x + wx * off, z + wz * off, 0.7, 'crypt'); }
        else if (roll < 0.6) prop(kit.urns(seed), x + wx * off, z + wz * off, inward);
        else if (roll < 0.82) prop(kit.bones(seed), x + wx * (off - 0.3), z + wz * (off - 0.3), r() * 6.28);
        else prop(kit.rubble(seed), x + wx * off, z + wz * off, inward);
      }
    }
    const mesh = new THREE.Mesh(mergeColored(solid), matStandard);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    for (const g of solid) g.dispose();
    capGeo.dispose();
    return group;
  }

  private nearSpecial(s: Site, cx: number, cz: number): boolean {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = s.rows[cz + dz]?.[cx + dx];
      if (c && c !== '.' && c !== '#' && c !== ' ') return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ going in and out
  /** Walks the wanderer down into a dungeon (through a fade). */
  enter(id: string): void {
    const s = this.sites.get(id);
    if (!s || this.current) return;
    audio.play('stoneDoor');
    this.g.fadeThrough(() => {
      this.arrive(s, s.entrance.x, s.entrance.z, s.entrance.facing);
      this.g.ui.banner(this.g.state.dungeonsCleared.includes(id) ? '다시 찾은 곳' : '땅 밑으로', s.def.name);
      this.g.save();
    });
  }

  /** After loading a game saved underground. */
  restore(): void {
    const id = this.g.state.dungeon;
    const s = id ? this.sites.get(id) : undefined;
    if (!s) { this.g.state.dungeon = null; this.g.setIndoor(false); return; }
    const p = this.g.state.player;
    const zoneOk = p.x >= s.ox && p.x <= s.ox + s.w * CELL && p.z >= s.oz && p.z <= s.oz + s.h * CELL && s.walk[Math.floor((p.z - s.oz) / CELL) * s.w + Math.floor((p.x - s.ox) / CELL)];
    if (zoneOk) this.arrive(s, p.x, p.z, p.facing); else this.arrive(s, s.entrance.x, s.entrance.z, s.entrance.facing);
  }

  private arrive(s: Site, x: number, z: number, facing: number) {
    const g = this.g;
    if (!s.group) { s.group = this.build(s); g.engine.scene.add(s.group); }
    s.group.visible = true;
    this.current = s;
    g.state.dungeon = s.def.id;
    g.setIndoor(true);
    g.player.placeAt(x, z);
    g.player.facing = facing;
    g.player.vel.set(0, 0, 0);
    g.cam.yaw = facing + Math.PI;
    // chests keep the state the save remembers
    for (const c of s.chests) { c.open = g.state.openedChests.includes(c.id) ? 1 : 0; if (c.lid) c.lid.rotation.x = -c.open * 1.9; }
    this.spawn(s);
  }

  /** Climbs back out to the door in the open world. */
  leave(): void {
    const s = this.current;
    if (!s) return;
    audio.play('stoneDoor', { volume: 0.7 });
    this.g.fadeThrough(() => { this.depart(); this.g.save(); });
  }

  /** Puts the wanderer back in the open world at once (also used when they fall underground and wake at a camp). */
  depart(to?: { x: number; z: number; facing?: number }): void {
    const s = this.current, g = this.g;
    if (!s) return;
    for (const e of this.mobs) if (g.enemies.includes(e)) g.removeEnemy(e);
    if (this.mobs.every((e) => !e.alive)) s.emptiedAt = g.state.playTime;
    this.mobs = [];
    g.pickups.clearWhere((p) => p.x > SLOT_X - 100);
    if (s.group) s.group.visible = false;
    this.current = null;
    g.state.dungeon = null;
    g.setIndoor(false);
    const door = to ?? this.doors.get(s.def.id);
    if (door) { g.player.placeAt(door.x, door.z); g.player.facing = door.facing ?? 0; g.cam.yaw = g.player.facing + Math.PI; }
    g.player.vel.set(0, 0, 0);
  }

  /** One more for this place's count (a split elite's halves), so it leaves with the rest. */
  adopt(e: Enemy) { if (this.inside) this.mobs.push(e); }

  private spawn(s: Site) {
    const g = this.g;
    this.mobs = [];
    // the dead need a while to gather again after they have all been put down
    if (g.state.playTime - s.emptiedAt < 600) return;
    for (const pack of s.packs) {
      pack.enemies.forEach((id, i) => {
        const a = (i / Math.max(1, pack.enemies.length)) * Math.PI * 2 + Math.random();
        const d = pack.enemies.length > 1 ? 1.2 + Math.random() * 1.6 : 0;
        const e = g.spawnFoe(id, pack.x + Math.cos(a) * d, pack.z + Math.sin(a) * d, { level: s.def.level, tag: 'dungeon', dungeon: true });
        if (e) this.mobs.push(e);
      });
    }
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, t: number) {
    const s = this.current, g = this.g;
    if (!s) return;
    const p = g.player.pos;
    const col = FLAME[s.def.theme];
    for (const f of s.flames) {
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d > 46) continue;
      const flicker = 7.5 + Math.sin(t * 11 + f.x) * 0.9 + Math.sin(t * 6.3 + f.z) * 0.7;
      g.lightPool.request(f.x, f.y + 0.2, f.z, col, flicker * (0.7 + f.scale * 0.6), 15);
      if (Math.random() < dt * 34) g.fx.fire(f.x, f.y, f.z, f.scale);
    }
    // the way out: cold daylight falling down the stairs
    g.lightPool.request(s.exit.x, FLOOR_Y + 2.6, s.exit.z, 0xb9c8e6, 6.5, 13);
    for (const c of s.chests) if (c.open > 0 && c.open < 1 && c.lid) { c.open = Math.min(1, c.open + dt * 2.5); c.lid.rotation.x = -c.open * 1.9; }
  }

  private targets(p: THREE.Vector3, add: (t: ExtTarget) => void) {
    const s = this.current;
    if (!s) return;
    const dExit = Math.hypot(s.exit.x - p.x, s.exit.z - p.z);
    if (dExit < 3.2) add({ d: dExit, prompt: '<b>지상으로</b> 올라간다', activate: () => this.leave() });
    for (const c of s.chests) {
      if (c.open > 0) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < 2.6) add({ d, prompt: c.reward ? `<b style="color:#ffd34f">${s.def.name}</b>의 궤를 연다` : '상자 열기', activate: () => this.openChest(s, c) });
    }
  }

  private openChest(s: Site, c: Chest) {
    const g = this.g;
    if (g.state.openedChests.includes(c.id)) return;
    if (c.reward && this.mobs.some((e) => e.alive && e.isBoss)) { g.ui.notify('지키는 자가 아직 서 있다', 'warn', 3); audio.play('error'); return; }
    g.state.openedChests.push(c.id);
    c.open = 0.001;
    audio.play('chestOpen');
    const level = Math.max(s.def.level, g.state.progress.charLevel);
    let gold = 0;
    const out: Item[] = [];
    const take = (table: string) => { for (const it of rollLoot(g.rng, table, level)) { if (it.baseId === 'gold') gold += it.stack ?? 1; else out.push(it); } };
    if (c.reward) {
      const rw = s.def.reward ?? {};
      if (rw.table && LOOT_TABLES[rw.table]) take(rw.table); else take('chest_rare');
      if (rw.gold) gold += Math.round(rw.gold[0] + g.rng.next() * (rw.gold[1] - rw.gold[0]));
      if (rw.relic) g.giveRelic(rw.relic);
      if (!g.state.dungeonsCleared.includes(s.def.id)) {
        g.state.dungeonsCleared.push(s.def.id);
        g.gainSurvey(SURVEY_XP.dungeon);
        g.ui.banner('끝까지 내려갔다', s.def.name);
      }
    } else take(LOOT_TABLES.chest_common ? 'chest_common' : Object.keys(LOOT_TABLES)[0]);
    // the hoard leaps out toward the one who opened it
    if (gold) out.push(makeItem('gold', { count: gold }));
    if (out.length) g.pickups.drop(c.x, c.z, out, c.reward ? 'boss' : 'chest', g.player.pos);
    g.save(true);
  }
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 1000003;
}

// ---------------------------------------------------------------------------------------------
// Plain stand-in pieces: bare blocks in the theme's stone colour. Used until the crypt kit is given
// to the constructor, and a fallback if a theme has none.
// ---------------------------------------------------------------------------------------------
const STONE: Record<DungeonDef['theme'], [number, number]> = { crypt: [0x56545a, 0x6a676c], barrow: [0x4d4538, 0x5f5646], sunken: [0x3b463c, 0x4a5a48], frost: [0x5a6a7a, 0x7890a6] };

export function plainKit(theme: DungeonDef['theme']): CryptKit {
  const [dark, light] = STONE[theme];
  const H = 4.5;
  const box = (w: number, h: number, d: number, y: number, hex: number, surf: 'stone' | 'wood' | 'metal' = 'stone') =>
    colored(new THREE.BoxGeometry(w, h, d).translate(0, y, 0), hex, 0.07, 2, surf);
  const built = (geos: THREE.BufferGeometry[], w = 1, d = 1): Built => {
    const object = new THREE.Group();
    const mesh = new THREE.Mesh(mergeColored(geos), matStandard);
    mesh.castShadow = true; mesh.receiveShadow = true;
    object.add(mesh);
    return { object, footprint: { w, d } };
  };
  const anchor = (b: Built, x: number, y: number, z: number) => { const a = new THREE.Object3D(); a.position.set(x, y, z); b.object.add(a); return a; };
  const lidded = (b: Built, y: number, w: number, d: number, hex: number) => {
    const lid = new THREE.Group(); lid.position.set(0, y, -d / 2);
    const m = new THREE.Mesh(colored(new THREE.BoxGeometry(w, 0.14, d).translate(0, 0.07, d / 2), hex, 0.05, 2, 'wood'), matStandard);
    m.castShadow = true; lid.add(m); b.object.add(lid);
    return lid;
  };
  return {
    wallHeight: H,
    floor: [box(CELL, 0.2, CELL, -0.1, dark), box(CELL, 0.2, CELL, -0.1, light)],
    wall: [box(CELL, H, 0.3, H / 2, light).translate(0, 0, -0.15), box(CELL, H, 0.3, H / 2, dark).translate(0, 0, -0.15)],
    pillar: box(0.7, H, 0.7, H / 2, light),
    ceiling: box(CELL, 0.2, CELL, H + 0.1, dark),
    arch: box(CELL, 0.6, 0.5, H - 0.3, light),
    sarcophagus: () => built([box(1.1, 0.7, 2.3, 0.35, light), box(1.2, 0.16, 2.4, 0.78, dark)], 1.2, 2.4),
    coffin: () => built([box(0.7, 0.45, 1.9, 0.23, 0x4a3524, 'wood')], 0.7, 1.9),
    altar: () => built([box(1.8, 0.9, 0.9, 0.45, light), box(2.0, 0.12, 1.1, 0.96, dark)], 2, 1.1),
    gate: () => built([box(0.3, 3, 0.3, 1.5, dark).translate(-1.6, 0, 0), box(0.3, 3, 0.3, 1.5, dark).translate(1.6, 0, 0), box(3.5, 0.3, 0.3, 3.1, dark)], 3.5, 0.3),
    sconce: () => { const b = built([box(0.16, 0.5, 0.3, 2.3, 0x2a2420, 'metal').translate(0, 0, 0.15), box(0.1, 0.5, 0.1, 2.5, 0x4a3524, 'wood').translate(0, 0, 0.3)], 0.3, 0.4); return Object.assign(b, { fireAnchor: anchor(b, 0, 2.85, 0.3) }); },
    brazier: () => { const b = built([box(0.7, 0.9, 0.7, 0.45, 0x2a2420, 'metal')], 0.7, 0.7); return Object.assign(b, { fireAnchor: anchor(b, 0, 1.05, 0) }); },
    stairsUp: () => {
      const steps = [0, 1, 2, 3, 4].map((i) => box(2.6, 0.35, 0.6, 0.18 + i * 0.35, light).translate(0, 0, 1.7 - i * 0.6));
      const b = built(steps, 2.6, 2.4);
      return Object.assign(b, { doorAnchor: anchor(b, 0, 0, 1.6) });
    },
    rubble: (seed) => { const r = rng(seed); return built([0, 1, 2, 3].map(() => box(0.3 + r() * 0.5, 0.25 + r() * 0.3, 0.3 + r() * 0.5, 0.15, dark).translate((r() - 0.5) * 1.2, 0, (r() - 0.5) * 0.8)), 1.6, 1.2); },
    bones: (seed) => { const r = rng(seed); return built([0, 1, 2, 3, 4].map(() => box(0.08, 0.06, 0.3 + r() * 0.3, 0.04, 0xcfc6b0).rotateY(r() * 3).translate((r() - 0.5) * 0.9, 0, (r() - 0.5) * 0.9)), 1, 1); },
    urns: (seed) => { const r = rng(seed); return built([0, 1, 2].map((i) => box(0.3, 0.45 + r() * 0.25, 0.3, 0.3, 0x6a4a34).translate((i - 1) * 0.42, 0, (r() - 0.5) * 0.3)), 1.3, 0.5); },
    column: () => built([box(0.9, H, 0.9, H / 2, light), box(1.2, 0.3, 1.2, 0.15, dark)], 1.2, 1.2),
    rewardChest: () => { const b = built([box(1.3, 0.7, 0.8, 0.35, 0x5a3e26, 'wood'), box(1.36, 0.08, 0.86, 0.3, 0xb89a4a, 'metal')], 1.3, 0.8); return Object.assign(b, { lid: lidded(b, 0.7, 1.3, 0.8, 0x6a4a2c) }); },
  };
}
