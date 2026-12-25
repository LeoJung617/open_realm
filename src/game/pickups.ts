import * as THREE from 'three';
import type { Game } from './game';
import type { Item } from '../logic/items';
import { groundHeight } from '../logic/world';
import { matEmissive } from '../models/materials';
import { audio } from '../audio/audio';

interface Pickup { pos: THREE.Vector3; items: Item[]; gold: number; mesh: THREE.Object3D; beam?: THREE.Mesh; life: number; best: string }

const RANK: Record<string, number> = { common: 0, magic: 1, rare: 2, legendary: 3 };
const COL: Record<string, number> = { common: 0xbfbfbf, magic: 0x4f8cff, rare: 0xffd34f, legendary: 0xff8c1a };
const bagGeo = new THREE.IcosahedronGeometry(0.22, 0).scale(1, 0.8, 1);
const bagMat = new THREE.MeshStandardMaterial({ color: 0x7a5a32, roughness: 0.9, flatShading: true });
const beamGeo = new THREE.CylinderGeometry(0.06, 0.18, 4, 6, 1, true).translate(0, 2, 0);

/** Loot bags dropped by enemies; walking over them picks them up (Diablo-style), beams show rarity. */
export class Pickups {
  g: Game;
  list: Pickup[] = [];
  constructor(g: Game) { this.g = g; }

  clear() { for (const p of this.list) this.g.engine.scene.remove(p.mesh); this.list = []; }
  /** Removes the drops lying where `test` says (left behind in a place the wanderer has gone from). */
  clearWhere(test: (pos: THREE.Vector3) => boolean) { for (const p of [...this.list]) if (test(p.pos)) this.remove(p); }

  drop(x: number, z: number, items: Item[], kind: 'normal' | 'boss' | 'chest') {
    const gold = items.filter((i) => i.baseId === 'gold').reduce((a, i) => a + (i.stack ?? 1), 0);
    const real = items.filter((i) => i.baseId !== 'gold');
    if (!real.length && !gold) return;
    const best = real.reduce((b, i) => (RANK[i.rarity] > RANK[b] ? i.rarity : b), 'common');
    const g = new THREE.Group();
    const bag = new THREE.Mesh(bagGeo, bagMat); bag.castShadow = true; bag.position.y = 0.2;
    g.add(bag);
    let beam: THREE.Mesh | undefined;
    if (RANK[best] >= 1 || kind === 'boss') {
      beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: COL[best], transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      g.add(beam);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), matEmissive(COL[best], 2.5));
      gem.position.y = 0.55; g.add(gem);
    }
    const y = groundHeight(x, z);
    g.position.set(x, y, z);
    this.g.engine.scene.add(g);
    this.list.push({ pos: new THREE.Vector3(x, y, z), items: real, gold, mesh: g, beam, life: 300, best });
    if (RANK[best] >= 2) audio.play('discover', { volume: 0.4 });
  }

  update(dt: number) {
    const g = this.g, p = g.player.pos;
    for (const pk of [...this.list]) {
      pk.life -= dt;
      pk.mesh.rotation.y += dt;
      if (pk.beam) (pk.beam.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(g.time * 3) * 0.1;
      const d = Math.hypot(pk.pos.x - p.x, pk.pos.z - p.z);
      if (d < 1.6 && !g.player.dead) {
        for (const it of pk.items) g.giveItem(it);
        if (pk.gold) g.giveGold(pk.gold);
        if (pk.items.length) g.gainXp('stealth', g.player.crouching ? 1 : 0);
        this.remove(pk);
      } else if (pk.life <= 0) this.remove(pk);
    }
  }

  remove(pk: Pickup) { const i = this.list.indexOf(pk); if (i >= 0) this.list.splice(i, 1); this.g.engine.scene.remove(pk.mesh); }
}
