import * as THREE from 'three';
import type { Game } from './game';
import type { Item } from '../logic/items';
import { groundHeight } from '../logic/world';
import { resolveCircle } from './collision';
import { createLootToken, lootKindOf } from '../models/loot';
import { audio } from '../audio/audio';
import { isTreasureMap, mapSpent } from '../logic/secrets';
import { countOf } from '../logic/inventory';

interface Pickup {
  /** where it is now (it flies out in an arc before it settles) */
  pos: THREE.Vector3;
  from: THREE.Vector3; to: THREE.Vector3;
  /** seconds before it leaves the body or the chest, then seconds in the air */
  wait: number; fly: number; flyDur: number; arc: number;
  item: Item | null; gold: number;
  mesh: THREE.Group; token: THREE.Mesh; beam?: THREE.Mesh;
  life: number; rarity: string; grounded: number; spin: number; pull: number;
}

const RANK: Record<string, number> = { common: 0, magic: 1, rare: 2, legendary: 3 };
const COL: Record<string, number> = { common: 0xbfbfbf, magic: 0x4f8cff, rare: 0xffd34f, legendary: 0xff8c1a };
/** a thin shaft of light over anything better than common: taller with the rarity */
const beamGeo = new THREE.CylinderGeometry(0.045, 0.1, 1, 5, 1, true).translate(0, 0.5, 0);
const BEAM_H = [0, 2.6, 4.2, 6.5];
const GOLDEN = 2.399963;
const GOLD = { baseId: 'gold' };

/**
 * What falls out of the dead, the chests and the ground. Each thing leaps out on its own arc and lands
 * as a small model of itself; walking over it picks it up, coins come to the wanderer by themselves,
 * and a shaft of light in the colour of its rarity stands over anything worth a second look.
 */
export class Pickups {
  g: Game;
  list: Pickup[] = [];
  constructor(g: Game) { this.g = g; }

  clear() { for (const p of [...this.list]) this.remove(p); }
  /** Removes the drops lying where `test` says (left behind in a place the wanderer has gone from). */
  clearWhere(test: (pos: THREE.Vector3) => boolean) { for (const p of [...this.list]) if (test(p.to)) this.remove(p); }

  /**
   * Throws loot out from (x, z). `toward`: the side it should fall on (out of a chest toward the wanderer,
   * not into the wall behind it).
   */
  drop(x: number, z: number, items: Item[], kind: 'normal' | 'boss' | 'chest', toward?: { x: number; z: number }) {
    const gold = items.filter((i) => i.baseId === 'gold').reduce((a, i) => a + (i.stack ?? 1), 0);
    const st = this.g.state;
    // a treasure map is found once: not again while the wanderer holds it, and never after its hoard is dug up
    const real = items.filter((i) => i.baseId !== 'gold' && !(isTreasureMap(i.baseId) && (mapSpent(i.baseId, st) || countOf(st.inventory, i.baseId) > 0 || this.list.some((p) => p.item?.baseId === i.baseId))));
    const n = real.length + (gold > 0 ? 1 : 0);
    if (!n) return;
    const y0 = groundHeight(x, z);
    const base = toward ? Math.atan2(toward.x - x, toward.z - z) : Math.random() * Math.PI * 2;
    const far = kind === 'boss' ? 1.5 : 1;
    let best = 0;
    for (let i = 0; i < n; i++) {
      const it = i < real.length ? real[i] : null;
      // a fan toward the wanderer for chests, a ring around the body otherwise
      const a = toward ? base + ((i + 0.5) / n - 0.5) * 2.1 + (Math.random() - 0.5) * 0.2 : base + i * GOLDEN;
      const d = (0.85 + 0.42 * Math.sqrt(i) + Math.random() * 0.35) * far;
      const fix = resolveCircle(x + Math.sin(a) * d, z + Math.cos(a) * d, 0.3);
      const to = new THREE.Vector3(fix.x, groundHeight(fix.x, fix.z), fix.z);
      const rarity = it ? it.rarity : 'common';
      best = Math.max(best, RANK[rarity] ?? 0);
      const mesh = new THREE.Group();
      const token = createLootToken(it ? lootKindOf(it) : 'coins');
      token.scale.setScalar(kind === 'boss' ? 1.15 : 1);
      mesh.add(token);
      let beam: THREE.Mesh | undefined;
      const rank = kind === 'boss' && it ? Math.max(1, RANK[rarity] ?? 0) : RANK[rarity] ?? 0;
      if (rank >= 1) {
        beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: COL[rarity] ?? COL.magic, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        beam.scale.set(1 + rank * 0.25, BEAM_H[rank], 1 + rank * 0.25);
        beam.visible = false;
        mesh.add(beam);
      }
      const from = new THREE.Vector3(x, y0 + 0.7, z);
      mesh.position.copy(from);
      mesh.visible = false;
      this.g.engine.scene.add(mesh);
      this.list.push({
        pos: from.clone(), from, to, wait: i * 0.07, fly: 0, flyDur: 0.42 + Math.random() * 0.14, arc: 1.1 + Math.random() * 0.6,
        item: it, gold: it ? 0 : gold, mesh, token, beam, life: 300, rarity, grounded: 0, spin: 6 + Math.random() * 6, pull: 0,
      });
    }
    audio.play('lootPop', { volume: best >= 2 ? 0.8 : 0.5, distance: Math.hypot(x - this.g.player.pos.x, z - this.g.player.pos.z) });
  }

  update(dt: number) {
    const g = this.g, p = g.player.pos, t = g.time;
    for (const pk of [...this.list]) {
      // hidden until its turn to leap out (the first one goes at once)
      if (!pk.mesh.visible) { pk.wait -= dt; if (pk.wait > 0) continue; pk.mesh.visible = true; }
      if (pk.fly < pk.flyDur) {
        // out in an arc, tumbling
        pk.fly = Math.min(pk.flyDur, pk.fly + dt);
        const k = pk.fly / pk.flyDur;
        pk.pos.lerpVectors(pk.from, pk.to, k);
        pk.pos.y += pk.arc * 4 * k * (1 - k);
        pk.mesh.position.copy(pk.pos);
        pk.token.rotation.set(k * pk.spin, k * pk.spin * 0.7, 0);
        if (pk.fly >= pk.flyDur) this.land(pk);
        continue;
      }
      pk.life -= dt;
      pk.grounded += dt;
      const d = Math.hypot(pk.pos.x - p.x, pk.pos.z - p.z);
      // standing a hand above the ground, turning slowly, so it is never lost in the grass
      pk.token.position.y = 0.16 + Math.sin(t * 2.4 + pk.spin) * 0.05;
      pk.token.rotation.set(0, t * 1.3 + pk.spin, 0);
      if (pk.beam) {
        const rank = RANK[pk.rarity] ?? 1;
        (pk.beam.material as THREE.MeshBasicMaterial).opacity = Math.min(1, pk.grounded * 3) * (0.42 + 0.14 * Math.sin(t * 3.3 + pk.spin));
        pk.beam.scale.y = BEAM_H[Math.max(1, rank)] * Math.min(1, pk.grounded * 2.5);
        if (rank >= 2 && d < 40) g.lightPool.request(pk.pos.x, pk.pos.y + 0.8, pk.pos.z, COL[pk.rarity], 2.2 + rank, 6);
      }
      if (g.player.dead || pk.grounded < 0.3) continue;
      // coins come by themselves once the wanderer is near
      if (pk.gold && (d < 4.2 || pk.pull > 0)) {
        pk.pull += dt;
        const sp = Math.min(1, (4 + pk.pull * 26) * dt / Math.max(0.2, d));
        pk.pos.x += (p.x - pk.pos.x) * sp; pk.pos.z += (p.z - pk.pos.z) * sp;
        pk.pos.y = groundHeight(pk.pos.x, pk.pos.z) + Math.min(0.9, pk.pull * 2.5);
        pk.mesh.position.copy(pk.pos);
      }
      if (d < (pk.gold ? 0.9 : 1.5)) {
        if (pk.item) { g.giveItem(pk.item); g.gainXp('stealth', g.player.crouching ? 1 : 0); }
        if (pk.gold) g.giveGold(pk.gold);
        this.remove(pk);
      } else if (pk.life <= 0) this.remove(pk);
    }
  }

  private land(pk: Pickup) {
    const g = this.g;
    pk.pos.copy(pk.to);
    pk.mesh.position.copy(pk.to);
    g.fx.dust(pk.to.x, pk.to.y, pk.to.z, 2);
    const rank = RANK[pk.rarity] ?? 0;
    const d = Math.hypot(pk.to.x - g.player.pos.x, pk.to.z - g.player.pos.z);
    if (pk.beam) pk.beam.visible = true;
    if (rank >= 2) {
      audio.play('lootRare', { volume: rank >= 3 ? 1 : 0.7, distance: d });
      g.fx.burst(pk.to.x, pk.to.y + 0.4, pk.to.z, COL[pk.rarity], 12, 2.2, 0.14, 0.6);
    } else if (pk.gold) audio.play('gold', { volume: 0.25, distance: d });
  }

  /** Names to show over the things lying near the wanderer (the HUD draws them). */
  labels(reach = 13): { x: number; y: number; z: number; name: string; rarity: string }[] {
    const p = this.g.player.pos, out: { x: number; y: number; z: number; name: string; rarity: string }[] = [];
    for (const pk of this.list) {
      if (!pk.item || pk.fly < pk.flyDur || Math.hypot(pk.pos.x - p.x, pk.pos.z - p.z) > reach) continue;
      out.push({ x: pk.pos.x, y: pk.pos.y + 0.95, z: pk.pos.z, name: (pk.item.stack ?? 1) > 1 ? `${pk.item.name} ×${pk.item.stack}` : pk.item.name, rarity: pk.item.rarity });
    }
    return out;
  }

  /** Everything still lying on the ground (written into a save as gathered, so quitting never costs loot). */
  lying(): Item[] {
    const out: Item[] = [];
    for (const pk of this.list) {
      if (pk.item) out.push(pk.item);
      else if (pk.gold) out.push({ ...GOLD, stack: pk.gold } as Item);
    }
    return out;
  }

  remove(pk: Pickup) {
    const i = this.list.indexOf(pk);
    if (i >= 0) this.list.splice(i, 1);
    this.g.engine.scene.remove(pk.mesh);
    if (pk.beam) (pk.beam.material as THREE.Material).dispose();
  }
}
