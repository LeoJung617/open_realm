import * as THREE from 'three';
import * as S from '../models/structures';
import { groundHeight, LOC } from '../logic/world';
import { addBox, addCircle, type BoxCol } from '../game/collision';
import { hash2 } from './util';

export interface FireSpot { x: number; y: number; z: number; light?: THREE.PointLight; scale: number }
export interface ChestSpot { id: string; x: number; z: number; y: number; lid?: THREE.Object3D; object: THREE.Object3D; table: string; level: number }

export interface Settlements {
  group: THREE.Group;
  fires: FireSpot[];
  chests: ChestSpot[];
  windmillBlades: THREE.Object3D[];
  portcullis?: THREE.Object3D;
  barrier?: THREE.Object3D;
  barrierCollider?: BoxCol;
  shardSpots: Record<1 | 2 | 3, { x: number; y: number; z: number; object: THREE.Object3D }>;
  doors: { id: string; x: number; z: number }[];
}

type Built = { object: THREE.Object3D; footprint: { w: number; d: number } } & Record<string, any>;

export function buildSettlements(): Settlements {
  const group = new THREE.Group();
  group.name = 'settlements';
  const fires: FireSpot[] = [];
  const chests: ChestSpot[] = [];
  const windmillBlades: THREE.Object3D[] = [];
  const doors: { id: string; x: number; z: number }[] = [];

  const place = (b: Built, x: number, z: number, rot = 0, opts: { collide?: boolean; y?: number; tag?: string; sink?: number } = {}) => {
    const y = opts.y ?? minGround(x, z, b.footprint, rot) - (opts.sink ?? 0.05);
    b.object.position.set(x, y, z);
    b.object.rotation.y = rot;
    group.add(b.object);
    if (opts.collide !== false && b.footprint.w > 0.2) addBox(x, z, b.footprint.w, b.footprint.d, rot, opts.tag);
    return b;
  };
  const addFire = (b: Built, scale = 1, light = true) => {
    const a: THREE.Object3D | undefined = b.fireAnchor;
    if (!a) return;
    b.object.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    a.getWorldPosition(p);
    const f: FireSpot = { x: p.x, y: p.y, z: p.z, scale };
    if (light) {
      const l = new THREE.PointLight(0xff8a3a, 6 * scale, 14 * scale, 1.6);
      l.position.copy(p).y += 0.6;
      group.add(l);
      f.light = l;
    }
    fires.push(f);
  };
  const chest = (id: string, x: number, z: number, rot: number, table: string, level: number) => {
    const b = S.createChest() as Built;
    place(b, x, z, rot, { tag: 'low' });
    chests.push({ id, x, z, y: b.object.position.y, lid: b.lid, object: b.object, table, level });
  };

  // ================= ASHFORD =================
  const V = LOC.ashford;
  const face = (x: number, z: number) => Math.atan2(V.x - x, V.z - z); // rotation so +z faces the square
  const houses: [number, number, string?][] = [
    [-22, 336, 'elda_house'], [-26, 300, 'herbalist'], [-44, 322], [-38, 352], [44, 326], [36, 292], [-6, 362], [14, 368], [-48, 296], [52, 350],
  ];
  houses.forEach(([dx, dz, id], i) => {
    const x = V.x + dx, z = V.z + dz;
    const b = S.createHouse(17 + i * 7) as Built;
    place(b, x, z, face(x, z));
    if (id) doors.push({ id, x, z });
  });
  { const x = 24, z = 308; place(S.createBlacksmith() as Built, x, z, face(x, z)); doors.push({ id: 'smithy', x, z }); }
  { const x = 22, z = 342; const b = S.createLonghouse(5) as Built; place(b, x, z, face(x, z)); doors.push({ id: 'inn', x, z }); }
  place(S.createWell() as Built, V.x, V.z);
  place(S.createMarketStall(1) as Built, 9, 327, -0.6);
  place(S.createMarketStall(2) as Built, -9, 328, 0.6);
  { const b = S.createWindmill() as Built; place(b, 64, 368, -0.4); if (b.blades) windmillBlades.push(b.blades); }
  { const c = S.createCampfire() as Built; place(c, LOC.camp_ashford.x, LOC.camp_ashford.z, 0, { collide: false }); addFire(c, 1); addCircle(LOC.camp_ashford.x, LOC.camp_ashford.z, 0.8, 'fire'); }
  // guard post: tower + banners + fence pieces at north entrance
  place(S.createTower(9) as Built, -9, 266);
  place(S.createBanner(0x7a1c1c) as Built, 7, 268, 0, { collide: false });
  place(S.createBanner(0x7a1c1c) as Built, -5, 262, 0, { collide: false });
  for (const [x, z, r] of [[-30, 268, 0.1], [30, 270, -0.1], [-58, 280, 0.6], [58, 282, -0.6]] as [number, number, number][]) place(S.createFence(14) as Built, x, z, r, { tag: 'low' });
  for (const [x, z] of [[6, 270], [-5, 300], [8, 300], [-10, 340], [10, 340], [-30, 320], [30, 318]] as [number, number][]) {
    const t = S.createTorchPost() as Built; place(t, x, z, 0, { collide: false }); addFire(t, 0.45, true); addCircle(x, z, 0.2);
  }
  // farm fields to the south-east with fences and hay
  place(S.createFence(20) as Built, 40, 390, 0, { tag: 'low' });
  place(S.createFence(20) as Built, 40, 410, 0, { tag: 'low' });
  place(S.createFence(20) as Built, 30, 400, Math.PI / 2, { tag: 'low' });
  place(S.createFence(20) as Built, 50, 400, Math.PI / 2, { tag: 'low' });
  for (const [x, z] of [[36, 396], [44, 404], [41, 398], [-20, 378], [-26, 382]] as [number, number][]) place(S.createHayBale() as Built, x, z, hash2(x, z) * 3, { tag: 'low' });
  for (const [x, z] of [[28, 304], [29, 312], [17, 336], [27, 349], [-18, 304], [-29, 307]] as [number, number][]) place((hash2(x, z) > 0.5 ? S.createBarrel() : S.createCrate()) as Built, x, z, hash2(x, z, 2) * 3, { tag: 'low' });
  place(S.createCart() as Built, -14, 312, 0.8, { tag: 'low' });
  place(S.createSignpost() as Built, 4, 286, 0, { collide: false });
  chest('chest_ashford_inn', 30, 346, 0.3, 'chest_low', 1);

  // ================= CAMPS =================
  for (const id of ['camp_wolfwood', 'camp_mirefen', 'camp_frost', 'camp_castle']) {
    const l = LOC[id];
    const c = S.createCampfire() as Built; place(c, l.x, l.z, 0, { collide: false }); addFire(c, 1); addCircle(l.x, l.z, 0.8, 'fire');
    place(S.createTent(id === 'camp_frost' ? 0x5a5f6a : 0x6a5a3a) as Built, l.x + 4.5, l.z - 2, -1.2);
    place(S.createSignpost() as Built, l.x - 3, l.z + 3, 0, { collide: false });
  }

  // ================= WOLF DEN (shard 1) =================
  const den = LOC.wolf_den;
  const denB = S.createDen() as Built; place(denB, den.x - 4, den.z - 8, 0.4, { collide: false });
  // collide only around the den's rocky shell
  addBox(den.x - 4 - 7, den.z - 8, 3, 12, 0.4); addBox(den.x - 4 + 7, den.z - 8, 3, 12, 0.4); addBox(den.x - 4, den.z - 14, 14, 3, 0.4);
  const alt1 = S.createShardAltar() as Built; place(alt1, den.x - 4, den.z - 9, 0.4, { tag: 'low' });

  // ================= WITCH HUT (shard 2) =================
  const wh = LOC.witch_hut;
  place(S.createWitchHut() as Built, wh.x, wh.z, -1.2);
  const alt2 = S.createShardAltar() as Built; place(alt2, wh.x - 7, wh.z + 5, 0, { tag: 'low' });
  { const t = S.createTorchPost() as Built; place(t, wh.x - 9, wh.z + 2, 0, { collide: false }); addFire(t, 0.5); }
  { const t = S.createTorchPost() as Built; place(t, wh.x - 4, wh.z + 9, 0, { collide: false }); addFire(t, 0.5); }

  // ================= FROST RUINS (shard 3) =================
  const fr = LOC.frost_ruins;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = 18 + (i % 2) * 3;
    const x = fr.x + Math.cos(a) * r, z = fr.z + Math.sin(a) * r;
    if (i % 3 === 0) place(S.createRuinArch() as Built, x, z, -a + Math.PI / 2);
    else place(S.createRuinPillar(i) as Built, x, z, a);
  }
  place(S.createRuinWall(1) as Built, fr.x - 12, fr.z - 24, 0.2);
  place(S.createRuinWall(2) as Built, fr.x + 16, fr.z - 20, -0.5);
  place(S.createRuinWall(3) as Built, fr.x - 24, fr.z + 8, 1.4);
  for (let i = 0; i < 9; i++) place(S.createTombstone(i) as Built, fr.x - 30 + (i % 3) * 3.2, fr.z + 18 + Math.floor(i / 3) * 3, 0.1 * i, { tag: 'low' });
  const alt3 = S.createShardAltar() as Built; place(alt3, fr.x, fr.z - 4, 0, { tag: 'low' });
  chest('chest_frost', fr.x + 9, fr.z - 12, -0.6, 'chest_high', 6);

  // ================= BANDIT CAMP =================
  const bc = LOC.bandit_camp;
  { const c = S.createCampfire() as Built; place(c, bc.x, bc.z, 0, { collide: false }); addFire(c, 1.2); addCircle(bc.x, bc.z, 0.8, 'fire'); }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    place(S.createTent(i % 2 ? 0x5a3a2a : 0x4a4a3a) as Built, bc.x + Math.cos(a) * 11, bc.z + Math.sin(a) * 11, -a - Math.PI / 2);
  }
  for (let i = 0; i < 6; i++) place(S.createCrate() as Built, bc.x - 6 + i * 2.2, bc.z + 15, i * 0.3, { tag: 'low' });
  place(S.createFence(16) as Built, bc.x - 18, bc.z, Math.PI / 2, { tag: 'low' });
  place(S.createFence(16) as Built, bc.x + 18, bc.z, Math.PI / 2, { tag: 'low' });
  chest('chest_bandit', bc.x + 2, bc.z - 7, 0, 'chest_mid', 3);

  // ================= OLD WATCHTOWER =================
  const wt = LOC.old_watchtower;
  place(S.createTower(16) as Built, wt.x, wt.z);
  place(S.createRuinWall(7) as Built, wt.x + 9, wt.z + 3, 0.9);
  place(S.createRuinPillar(9) as Built, wt.x - 8, wt.z + 6, 0);
  chest('chest_watchtower', wt.x + 4, wt.z + 6, 0.5, 'chest_mid', 4);

  // ================= CASTLE VALDREN =================
  const K = LOC.castle_keep;
  const keepB = S.createKeep() as Built; place(keepB, K.x, K.z - 25, 0);
  // curtain wall: octagon around the courtyard, gate on the south side
  const R = 68, sides = 8;
  const corners: THREE.Vector2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
    corners.push(new THREE.Vector2(K.x + Math.sin(a) * R, K.z + Math.cos(a) * R));
  }
  let portcullis: THREE.Object3D | undefined;
  let barrier: THREE.Object3D | undefined;
  let barrierCollider: BoxCol | undefined;
  for (let i = 0; i < sides; i++) {
    const a = corners[i], b = corners[(i + 1) % sides];
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const len = a.distanceTo(b);
    const rot = Math.atan2(b.x - a.x, b.y - a.y) + Math.PI / 2;
    const southSide = mid.y > K.z + R * 0.8;
    if (southSide) {
      // gate in the middle, wall pieces left and right
      const g = S.createGate() as Built;
      place(g, mid.x, mid.y, 0, { collide: false });
      portcullis = g.portcullis;
      const gw = g.footprint.w;
      // gate towers collision (leave the passage open)
      addBox(mid.x - gw / 2 + 1.5, mid.y, 3, g.footprint.d, 0);
      addBox(mid.x + gw / 2 - 1.5, mid.y, 3, g.footprint.d, 0);
      const seg = (len - gw) / 2;
      const ws1 = S.createWallSegment(seg, 9) as Built; place(ws1, mid.x - gw / 2 - seg / 2, mid.y, 0);
      const ws2 = S.createWallSegment(seg, 9) as Built; place(ws2, mid.x + gw / 2 + seg / 2, mid.y, 0);
      const bar = S.createWarpBarrier(gw * 0.42, 9) as Built;
      place(bar, mid.x, mid.y + 2.5, 0, { collide: false, y: groundHeight(mid.x, mid.y + 2.5) });
      barrier = bar.object;
      barrierCollider = addBox(mid.x, mid.y + 2.5, gw - 5, 2, 0, 'barrier');
    } else {
      place(S.createWallSegment(len, 10) as Built, mid.x, mid.y, rot);
    }
    place(S.createTower(15) as Built, a.x, a.y);
  }
  for (const [x, z] of [[-10, -470], [10, -470], [-12, -520], [12, -520], [-20, -560], [20, -560]] as [number, number][]) {
    const t = S.createTorchPost() as Built; place(t, K.x + x, z, 0, { collide: false }); addFire(t, 0.55); addCircle(K.x + x, z, 0.2);
  }
  for (const [x, z] of [[-14, -500], [14, -500], [-24, -540], [24, -540]] as [number, number][]) place(S.createBanner(0x2a1a3a) as Built, x, z, 0, { collide: false });
  chest('chest_castle', K.x + 26, K.z + 10, -0.4, 'chest_high', 8);

  const altarTop = (b: Built) => { b.object.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(b.object); return { x: b.object.position.x, y: bb.max.y + 0.9, z: b.object.position.z }; };
  const shardSpots = {
    1: { ...altarTop(alt1), object: alt1.object },
    2: { ...altarTop(alt2), object: alt2.object },
    3: { ...altarTop(alt3), object: alt3.object },
  } as Settlements['shardSpots'];

  return { group, fires, chests, windmillBlades, portcullis, barrier, barrierCollider, shardSpots, doors };
}

function minGround(x: number, z: number, fp: { w: number; d: number }, rot: number): number {
  const c = Math.cos(rot), s = Math.sin(rot);
  let m = groundHeight(x, z);
  for (const [lx, lz] of [[-fp.w / 2, -fp.d / 2], [fp.w / 2, -fp.d / 2], [-fp.w / 2, fp.d / 2], [fp.w / 2, fp.d / 2]]) {
    const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
    m = Math.min(m, groundHeight(wx, wz));
  }
  return m;
}
