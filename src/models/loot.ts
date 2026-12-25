// Small models of things lying in the world after a kill or a dig: one per kind of item, built once
// and shared. Chunky and upright so they read at a glance at the game's pixel size (a drop is only
// about a dozen pixels tall on screen).
import * as THREE from 'three';
import { colored, mergeColored, matStandard, type SurfaceKind } from './materials';
import type { Item } from '../logic/items';

export type LootKind =
  | 'sword' | 'axe' | 'greatsword' | 'dagger' | 'bow' | 'staff' | 'shield' | 'helm' | 'armor' | 'trinket'
  | 'potion_hp' | 'potion_mp' | 'potion_sp' | 'food' | 'tome' | 'scroll' | 'sack' | 'coins' | 'key';

const STEEL = 0xb9c0c8, STEEL_D = 0x6f757d, WOOD = 0x6a4a2c, LEATHER = 0x5a3e26, GOLD = 0xe2b64a, GOLD_D = 0xa87a22, PAPER = 0xd8c9a0;

function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number, surf: SurfaceKind = 'metal', rz = 0, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  return colored(g.translate(x, y, z), hex, 0.04, 2, surf);
}
function prism(r0: number, r1: number, h: number, sides: number, x: number, y: number, z: number, hex: number, surf: SurfaceKind = 'metal'): THREE.BufferGeometry {
  return colored(new THREE.CylinderGeometry(r1, r0, h, sides).translate(x, y + h / 2, z), hex, 0.04, 2, surf);
}

/** Every token stands on y = 0 and is about 0.5-0.9 m tall. */
function build(kind: LootKind): THREE.BufferGeometry[] {
  switch (kind) {
    case 'sword': return [
      box(0.09, 0.56, 0.03, 0, 0.5, 0, STEEL), box(0.06, 0.1, 0.03, 0, 0.83, 0, STEEL), // blade, point down is drawn by the taper below
      box(0.3, 0.05, 0.06, 0, 0.2, 0, STEEL_D), box(0.05, 0.16, 0.05, 0, 0.1, 0, LEATHER, 'leather'), box(0.09, 0.05, 0.07, 0, 0.0 + 0.025, 0, GOLD_D),
    ];
    case 'greatsword': return [
      box(0.13, 0.74, 0.035, 0, 0.66, 0, STEEL), box(0.08, 0.12, 0.035, 0, 1.08, 0, STEEL),
      box(0.42, 0.06, 0.07, 0, 0.27, 0, STEEL_D), box(0.055, 0.24, 0.055, 0, 0.13, 0, LEATHER, 'leather'), box(0.11, 0.06, 0.09, 0, 0.03, 0, GOLD_D),
    ];
    case 'dagger': return [
      box(0.07, 0.3, 0.025, 0, 0.36, 0, STEEL), box(0.045, 0.08, 0.025, 0, 0.55, 0, STEEL),
      box(0.18, 0.04, 0.05, 0, 0.19, 0, STEEL_D), box(0.045, 0.14, 0.045, 0, 0.1, 0, LEATHER, 'leather'),
    ];
    case 'axe': return [
      box(0.055, 0.74, 0.055, 0, 0.37, 0, WOOD, 'wood'),
      box(0.26, 0.24, 0.035, 0.13, 0.6, 0, STEEL), box(0.08, 0.34, 0.035, 0.28, 0.6, 0, STEEL), box(0.1, 0.1, 0.05, -0.05, 0.6, 0, STEEL_D),
    ];
    case 'bow': return [
      box(0.05, 0.3, 0.04, 0.1, 0.45, 0, WOOD, 'wood'),
      box(0.05, 0.26, 0.04, 0.04, 0.7, 0, WOOD, 'wood', 0.5), box(0.05, 0.26, 0.04, 0.04, 0.2, 0, WOOD, 'wood', -0.5),
      box(0.012, 0.72, 0.012, -0.06, 0.45, 0, PAPER, 'cloth'),
    ];
    case 'staff': return [
      box(0.05, 0.9, 0.05, 0, 0.45, 0, WOOD, 'wood'), box(0.14, 0.05, 0.14, 0, 0.9, 0, GOLD_D),
      colored(new THREE.OctahedronGeometry(0.09).translate(0, 1.02, 0), 0x8f6cff, 0.02, 2, 'plain'),
    ];
    case 'shield': return [
      box(0.44, 0.5, 0.05, 0, 0.34, 0, 0x6e3b2c, 'wood'), box(0.3, 0.12, 0.05, 0, 0.06, 0, 0x6e3b2c, 'wood'),
      box(0.48, 0.04, 0.07, 0, 0.6, 0, STEEL_D), box(0.12, 0.12, 0.09, 0, 0.36, 0, STEEL),
    ];
    case 'helm': return [
      prism(0.2, 0.15, 0.22, 6, 0, 0.12, 0, STEEL), prism(0.15, 0.06, 0.1, 6, 0, 0.34, 0, STEEL),
      box(0.3, 0.04, 0.045, 0, 0.2, 0.17, STEEL_D), box(0.04, 0.16, 0.045, 0, 0.12, 0.18, STEEL_D), box(0.34, 0.12, 0.3, 0, 0.06, -0.02, STEEL_D),
    ];
    case 'armor': return [
      box(0.4, 0.34, 0.2, 0, 0.3, 0, 0x6a6f78), box(0.34, 0.14, 0.18, 0, 0.07, 0, 0x5a5f68),
      box(0.16, 0.12, 0.2, -0.27, 0.44, 0, STEEL), box(0.16, 0.12, 0.2, 0.27, 0.44, 0, STEEL), box(0.14, 0.05, 0.16, 0, 0.5, 0, 0x2a2420, 'leather'),
    ];
    case 'trinket': return [
      colored(new THREE.TorusGeometry(0.13, 0.035, 4, 8).translate(0, 0.3, 0), GOLD, 0.03, 2, 'metal'),
      colored(new THREE.OctahedronGeometry(0.075).translate(0, 0.47, 0), 0x6fd0ff, 0.02, 2, 'plain'),
    ];
    case 'potion_hp': case 'potion_mp': case 'potion_sp': {
      const liquid = kind === 'potion_hp' ? 0xc2302c : kind === 'potion_mp' ? 0x3f6fd8 : 0x5fa83a;
      return [prism(0.13, 0.15, 0.2, 6, 0, 0, 0, liquid, 'plain'), prism(0.15, 0.06, 0.08, 6, 0, 0.2, 0, liquid, 'plain'), prism(0.055, 0.055, 0.1, 6, 0, 0.28, 0, 0xb8c8c8, 'plain'), prism(0.065, 0.065, 0.05, 6, 0, 0.38, 0, WOOD, 'wood')];
    }
    case 'food': return [
      prism(0.17, 0.19, 0.1, 7, 0, 0, 0, 0xb07a3a, 'plain'), prism(0.19, 0.12, 0.09, 7, 0, 0.1, 0, 0xc08a44, 'plain'), box(0.2, 0.02, 0.03, 0, 0.195, 0, 0x7a5222, 'plain', 0, 0.5),
    ];
    case 'tome': return [
      box(0.34, 0.44, 0.1, 0, 0.26, 0, 0x5a2430, 'leather', 0.12), box(0.3, 0.4, 0.07, 0.02, 0.26, 0, PAPER, 'cloth', 0.12), box(0.1, 0.1, 0.11, 0, 0.28, 0, GOLD_D, 'metal', 0.12),
    ];
    case 'scroll': return [
      colored(new THREE.CylinderGeometry(0.07, 0.07, 0.42, 6).rotateZ(Math.PI / 2 - 0.25).translate(0, 0.2, 0), PAPER, 0.04, 2, 'cloth'),
      box(0.05, 0.16, 0.16, 0, 0.2, 0, 0x8a2a2a, 'cloth', -0.25),
    ];
    case 'key': return [
      box(0.045, 0.4, 0.04, 0, 0.3, 0, GOLD_D), colored(new THREE.TorusGeometry(0.1, 0.03, 4, 7).translate(0, 0.58, 0), GOLD_D, 0.03, 2, 'metal'),
      box(0.14, 0.045, 0.04, 0.07, 0.14, 0, GOLD_D), box(0.1, 0.045, 0.04, 0.05, 0.24, 0, GOLD_D),
    ];
    case 'coins': return [
      prism(0.09, 0.09, 0.03, 7, -0.1, 0, 0.02, GOLD), prism(0.09, 0.09, 0.03, 7, 0.08, 0, -0.06, GOLD_D), prism(0.09, 0.09, 0.03, 7, 0.02, 0.03, 0.03, GOLD),
      prism(0.09, 0.09, 0.03, 7, 0.05, 0, 0.14, GOLD), prism(0.09, 0.09, 0.03, 7, -0.03, 0.06, 0.0, GOLD_D), prism(0.09, 0.09, 0.03, 7, -0.02, 0.09, 0.02, GOLD),
    ];
    default: return [ // a tied sack
      prism(0.17, 0.21, 0.16, 7, 0, 0, 0, 0x7a5a32, 'cloth'), prism(0.21, 0.1, 0.14, 7, 0, 0.16, 0, 0x7a5a32, 'cloth'), prism(0.07, 0.1, 0.07, 6, 0, 0.3, 0, 0x8a6a3e, 'cloth'), box(0.16, 0.03, 0.16, 0, 0.3, 0, 0x3a2a1a, 'leather'),
    ];
  }
}

const cache = new Map<LootKind, THREE.BufferGeometry>();

/** The shared geometry of one kind of token (do not dispose). */
export function lootGeometry(kind: LootKind): THREE.BufferGeometry {
  let g = cache.get(kind);
  if (!g) {
    const parts = build(kind);
    g = mergeColored(parts);
    for (const p of parts) p.dispose();
    cache.set(kind, g);
  }
  return g;
}

/** Which token stands for an item. */
export function lootKindOf(it: Item): LootKind {
  if (it.baseId === 'gold') return 'coins';
  if (it.weapon) return it.weapon;
  if (it.slot === 'offhand') return 'shield';
  if (it.slot === 'head') return 'helm';
  if (it.slot === 'body') return 'armor';
  if (it.slot === 'trinket') return 'trinket';
  if (it.kind === 'tome') return 'tome';
  if (it.kind === 'consumable') {
    const p = it.potency;
    if (p?.hp && !p.mp && !p.sp && /potion|물약/.test(it.baseId + it.name)) return 'potion_hp';
    if (p?.mp) return 'potion_mp';
    if (p?.sp && /potion|물약/.test(it.baseId + it.name)) return 'potion_sp';
    return p?.hp && /potion/.test(it.baseId) ? 'potion_hp' : 'food';
  }
  if (it.kind === 'quest') return /key|열쇠/.test(it.baseId + it.name) ? 'key' : 'scroll';
  return 'sack';
}

/** A token mesh for an item: one draw call, shared geometry and material. */
export function createLootToken(kind: LootKind): THREE.Mesh {
  const m = new THREE.Mesh(lootGeometry(kind), matStandard);
  m.castShadow = true;
  return m;
}
