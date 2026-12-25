import * as THREE from 'three';
import { createHumanoid, type HumanoidOptions, type HumanoidRig } from '../models/humanoid';
import { groundHeight } from '../logic/world';
import { resolveCircle } from '../game/collision';
import { lerpAngle } from './player';

export interface NpcDef {
  id: string; name: string; role: string; dialogue: string; x: number; z: number; wander: number;
  look: HumanoidOptions; weapon?: 'none' | 'sword' | 'axe' | 'staff' | 'torch' | 'dagger' | 'hammer' | 'spear'; shop?: string;
}

export const NPCS: NpcDef[] = [
  { id: 'elda', name: '엘다', role: '애쉬포드 촌장', dialogue: 'elda', x: -16, z: 330, wander: 3, look: { outfit: 'elder', robe: true, tunic: 0x5a3e5e, hair: 0xcfcfcf, hairStyle: 'long', skin: 0xd8b08c, cape: 0x3a2a40 }, weapon: 'staff' },
  { id: 'bron', name: '브론', role: '대장장이', dialogue: 'bron', x: 19, z: 311, wander: 2, shop: 'smith', look: { outfit: 'smith', tunic: 0x5a4030, pants: 0x2a241e, hair: 0x1a1210, beard: true, bulk: 1.35, skin: 0xb98060, armor: 'leather' }, weapon: 'hammer' },
  { id: 'mira', name: '미라', role: '약초상', dialogue: 'mira', x: -21, z: 305, wander: 3, shop: 'herbs', look: { outfit: 'herbalist', tunic: 0x3e5a3a, pants: 0x3a3226, hair: 0x7a3a1a, hairStyle: 'long', skin: 0xe0b896, cape: 0x2a3a24 } },
  { id: 'tomlin', name: '톰린', role: '구부러진 뿔 여관 주인', dialogue: 'tomlin', x: 17, z: 337, wander: 2, shop: 'inn', look: { outfit: 'innkeeper', tunic: 0x7a5a3a, pants: 0x3a2e22, hair: 0x5a4030, beard: true, bulk: 1.25, skin: 0xd4a07a } },
  { id: 'hagen', name: '하겐', role: '경비대장', dialogue: 'hagen', x: 3, z: 272, wander: 4, look: { armor: 'plate', helmet: 'helm', tunic: 0x6a1a1a, cape: 0x6a1a1a, skin: 0xc49070, beard: true }, weapon: 'sword' },
  { id: 'pip', name: '핍', role: '마을 아이', dialogue: 'pip', x: 4, z: 318, wander: 9, look: { tunic: 0x6a7a3a, pants: 0x4a3a2a, hair: 0xc89a4a, skin: 0xe8c4a0, scale: 0.62 } },
  { id: 'villager1', name: '농부 오드', role: '주민', dialogue: 'villager', x: 38, z: 396, wander: 8, look: { tunic: 0x7a6a4a, pants: 0x4a3e2e, helmet: 'hood', skin: 0xc8956c } },
  { id: 'villager2', name: '세탁부 린', role: '주민', dialogue: 'villager', x: -30, z: 344, wander: 6, look: { tunic: 0x8a7a6a, robe: true, hair: 0x2a1a10, hairStyle: 'long', skin: 0xd8b08c } },
  { id: 'guard1', name: '경비병', role: '애쉬포드 경비대', dialogue: 'guard', x: -6, z: 270, wander: 2, look: { outfit: 'guard', armor: 'leather', helmet: 'helm', tunic: 0x6a1a1a, skin: 0xc8956c }, weapon: 'spear' },
];

export class Npc {
  def: NpcDef;
  rig: HumanoidRig;
  root = new THREE.Group();
  pos = new THREE.Vector3();
  home: THREE.Vector3;
  facing = Math.random() * 6.28;
  target = new THREE.Vector3();
  waitT = Math.random() * 4;
  talking = false;
  speed = 0;
  hasQuest = false;

  constructor(def: NpcDef) {
    this.def = def;
    this.rig = createHumanoid(def.look);
    this.rig.setWeapon(def.weapon ?? 'none');
    this.root.add(this.rig.root);
    this.pos.set(def.x, groundHeight(def.x, def.z), def.z);
    this.home = this.pos.clone();
    this.target.copy(this.pos);
    this.root.position.copy(this.pos);
  }

  update(dt: number, playerPos: THREE.Vector3, night: number) {
    let speed = 0;
    if (this.talking) {
      this.facing = lerpAngle(this.facing, Math.atan2(playerPos.x - this.pos.x, playerPos.z - this.pos.z), 1 - Math.exp(-dt * 6));
    } else {
      const d = Math.hypot(this.target.x - this.pos.x, this.target.z - this.pos.z);
      if (d < 0.4) {
        this.waitT -= dt;
        if (this.waitT <= 0) {
          const r = this.def.wander * (night > 0.6 ? 0.3 : 1);
          const a = Math.random() * Math.PI * 2;
          this.target.set(this.home.x + Math.cos(a) * r * Math.random(), 0, this.home.z + Math.sin(a) * r * Math.random());
          this.waitT = 3 + Math.random() * 6;
        }
        // glance at a nearby player
        const pd = this.pos.distanceTo(playerPos);
        if (pd < 5) this.facing = lerpAngle(this.facing, Math.atan2(playerPos.x - this.pos.x, playerPos.z - this.pos.z), 1 - Math.exp(-dt * 2));
      } else {
        speed = this.def.id === 'pip' ? 2.6 : 1.3;
        const nx = this.pos.x + ((this.target.x - this.pos.x) / d) * speed * dt;
        const nz = this.pos.z + ((this.target.z - this.pos.z) / d) * speed * dt;
        const r = resolveCircle(nx, nz, 0.35);
        if (r.hit) this.target.copy(this.pos);
        this.pos.x = r.x; this.pos.z = r.z;
        this.facing = lerpAngle(this.facing, Math.atan2(this.target.x - this.pos.x, this.target.z - this.pos.z), 1 - Math.exp(-dt * 6));
      }
    }
    this.pos.y = groundHeight(this.pos.x, this.pos.z);
    this.speed = speed;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.facing;
    this.rig.update(dt, { speed, action: this.talking ? 'talk' : 'idle', actionT: (performance.now() / 2000) % 1, crouch: false });
  }
}
