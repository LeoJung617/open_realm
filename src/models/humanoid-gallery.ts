// Dev-only: the people views of the model gallery (gallery.html?view=…), on their own dark stage.
//   ingame, ingame2..5     what the player sees: FOV 60, camera 7 m behind and 2.4 m above, dusk light
//   h-gear                 the wanderer through his equipment            (two tiers: backs below, fronts above)
//   h-npc / h-roles        villagers as the game builds them today / with the role outfits
//   h-foe / h-boss         human enemies as the game builds them / the two bosses at their real scale
//   h-new / h-skel         ghoul, wraith, cultist, crypt guardian / skeleton variants
//   h-move / h-fight / h-act   frozen frames of the motion, seen from behind as in play
//   h-walk                 walk and run cycles from the side
//   h-face                 heads close up (dialogue portraits are cut from the model)
// Suffix -d (or query light=day): flat daylight instead of the dusk. Suffix -n: underground, torchlight only.
import * as THREE from 'three';
import { colored, matStandard, updateSurfaceLighting } from './materials';
import { countTris, shadeFaces } from './util';
import { createCryptGuardian, createCultist, createGhoul, createHumanoid, createWraith, type HumanAnim, type HumanoidOptions, type HumanoidRig, type WeaponKind } from './humanoid';

export interface HumanoidGalleryView { pos: [number, number, number]; target: [number, number, number]; shadow: number }
export interface HumanoidGalleryCtx {
  view: string;
  params: URLSearchParams;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
}
export interface HumanoidGallery {
  view: HumanoidGalleryView | null;
  update(dt: number, elapsed: number): void;
}

type Pose = Partial<HumanAnim>;
interface Fig {
  name: string;
  o?: HumanoidOptions;
  make?: () => HumanoidRig;
  w?: WeaponKind; wt?: number;
  /** shield tint */
  sh?: number;
  a?: Pose;
}

// ---- the looks exactly as the game builds them today (entities/player.ts, npc.ts, enemy.ts)
const PLAYER: HumanoidOptions = { skin: 0xd9a77e, hair: 0x3b2618, hairStyle: 'short', tunic: 0x6b4a2e, pants: 0x3a3226, boots: 0x2a1d14, belt: 0x4a3018, cape: 0x6e1f1f, armor: 'leather', helmet: 'none', beard: true };
const NPC: Record<string, HumanoidOptions> = {
  elda: { robe: true, tunic: 0x5a3e5e, hair: 0xcfcfcf, hairStyle: 'long', skin: 0xd8b08c, cape: 0x3a2a40 },
  bron: { tunic: 0x5a4030, pants: 0x2a241e, hair: 0x1a1210, beard: true, bulk: 1.35, skin: 0xb98060, armor: 'leather' },
  mira: { tunic: 0x3e5a3a, pants: 0x3a3226, hair: 0x7a3a1a, hairStyle: 'long', skin: 0xe0b896, cape: 0x2a3a24 },
  tomlin: { tunic: 0x7a5a3a, pants: 0x3a2e22, hair: 0x5a4030, beard: true, bulk: 1.25, skin: 0xd4a07a },
  hagen: { armor: 'plate', helmet: 'helm', tunic: 0x6a1a1a, cape: 0x6a1a1a, skin: 0xc49070, beard: true },
  pip: { tunic: 0x6a7a3a, pants: 0x4a3a2a, hair: 0xc89a4a, skin: 0xe8c4a0, scale: 0.62 },
  villager1: { tunic: 0x7a6a4a, pants: 0x4a3e2e, helmet: 'hood', skin: 0xc8956c },
  villager2: { tunic: 0x8a7a6a, robe: true, hair: 0x2a1a10, hairStyle: 'long', skin: 0xd8b08c },
  guard1: { armor: 'leather', helmet: 'helm', tunic: 0x6a1a1a, skin: 0xc8956c },
};
const FOE: Record<string, HumanoidOptions> = {
  bandit: { tunic: 0x4a3a2a, pants: 0x2e2a24, hairStyle: 'hood', helmet: 'hood', armor: 'leather', cape: null, skin: 0xc8956c, beard: true, bulk: 1.1 },
  archer: { tunic: 0x3a4a2a, pants: 0x2e2a24, helmet: 'hood', armor: 'leather', cape: null, skin: 0xd1a07a },
  skeleton: { skeleton: true, glowEyes: 0x6ad0ff },
  witch: { robe: true, tunic: 0x2f3a24, helmet: 'hood', hairStyle: 'long', hair: 0x8a8a7a, skin: 0x9aa58a, glowEyes: 0x7aff6a },
  knight: { armor: 'plate', helmet: 'helm', cape: 0x241a30, tunic: 0x2a2a34, glowEyes: 0xa060ff, scale: 1.3, bulk: 1.2 },
  king: { armor: 'plate', helmet: 'crown', cape: 0x3a1050, tunic: 0x1a1020, glowEyes: 0xb070ff, skin: 0x8a8090, scale: 1.8, bulk: 1.3, beard: true, hair: 0xbababa },
};
const FOE_FIG: Record<string, Fig> = {
  bandit: { name: 'bandit', o: FOE.bandit, w: 'axe' },
  bandit2: { name: 'bandit2', o: { ...FOE.bandit, beard: false, seed: 3 }, w: 'sword' },
  archer: { name: 'archer', o: FOE.archer, w: 'bow' },
  skeleton: { name: 'skeleton', o: FOE.skeleton, w: 'sword', wt: 0x7a7a70, sh: 0x4a3a2a },
  witch: { name: 'witch', o: FOE.witch, w: 'staff', wt: 0x3a2a1a },
  knight: { name: 'knight', o: FOE.knight, w: 'greatsword', wt: 0x9090a0 },
  king: { name: 'king', o: FOE.king, w: 'greatsword', wt: 0x504060 },
};
const HERO: Fig = { name: 'player', o: PLAYER, w: 'sword' };

const SETS: Record<string, { figs: Fig[]; dx?: number }> = {
  'h-gear': {
    figs: [
      { name: 'start', o: { ...PLAYER, armor: 'cloth' }, w: 'none' },
      { name: 'rusty', o: { ...PLAYER, armor: 'cloth' }, w: 'sword', wt: 0x8a6a4a },
      { name: 'padded', o: { ...PLAYER, armor: 'leather', tunic: 0x6e6450 }, w: 'sword', wt: 0xc4ccd4, sh: 0x7a5a3a },
      { name: 'leather', o: { ...PLAYER, armor: 'leather', tunic: 0x5c3f28, helmet: 'hood' }, w: 'axe', wt: 0x9aa0a6 },
      { name: 'chain', o: { ...PLAYER, armor: 'chain', tunic: 0x6b4a2e, helmet: 'helm' }, w: 'sword', wt: 0xc4ccd4, sh: 0x8a9098 },
      { name: 'plate', o: { ...PLAYER, armor: 'plate', tunic: 0xa9b0b7, helmet: 'helm' }, w: 'sword', wt: 0xdfe6ee, sh: 0x8a9098 },
      { name: 'great', o: { ...PLAYER, armor: 'plate', tunic: 0xa9b0b7, helmet: 'greathelm' }, w: 'greatsword', wt: 0xb0b8c0 },
      { name: 'mage', o: { ...PLAYER, armor: 'cloth', helmet: 'hood' }, w: 'staff', wt: 0x3a4a6a },
      { name: 'bow', o: { ...PLAYER, armor: 'leather', tunic: 0x5c3f28 }, w: 'bow', wt: 0x5e3d22 },
    ],
    dx: 1.55,
  },
  'h-npc': {
    figs: [
      { name: 'elda', o: NPC.elda, w: 'staff' }, { name: 'bron', o: NPC.bron, w: 'axe' }, { name: 'mira', o: NPC.mira }, { name: 'tomlin', o: NPC.tomlin },
      { name: 'hagen', o: NPC.hagen, w: 'sword' }, { name: 'pip', o: NPC.pip }, { name: 'villager1', o: NPC.villager1 }, { name: 'villager2', o: NPC.villager2 }, { name: 'guard1', o: NPC.guard1, w: 'sword' },
    ],
    dx: 1.5,
  },
  'h-roles': {
    figs: [
      { name: 'elder', o: { ...NPC.elda, outfit: 'elder' }, w: 'staff' },
      { name: 'smith', o: { ...NPC.bron, outfit: 'smith', armor: 'cloth' }, w: 'hammer' },
      { name: 'herbalist', o: { ...NPC.mira, outfit: 'herbalist' } },
      { name: 'innkeeper', o: { ...NPC.tomlin, outfit: 'innkeeper' } },
      { name: 'hunter', o: { tunic: 0x4a4a2e, pants: 0x3a3226, hair: 0x4a3020, beard: true, skin: 0xc8956c, cape: 0x33402a, outfit: 'hunter', armor: 'leather' }, w: 'bow' },
      { name: 'guard', o: { ...NPC.guard1, outfit: 'guard', helmet: 'none' }, w: 'spear', sh: 0x6a1a1a },
      { name: 'peasant', o: { tunic: 0x7a6a4a, pants: 0x4a3e2e, skin: 0xc8956c, hair: 0x5a4030, outfit: 'peasant', hat: 'straw' } },
      { name: 'monk', o: { robe: true, tunic: 0x4a3a2c, skin: 0xc8a080, hairStyle: 'bald', hair: 0x5a5048, beard: true, outfit: 'monk' } },
      { name: 'digger', o: { tunic: 0x3a3a34, pants: 0x2a2824, skin: 0xb89878, hair: 0x2a2420, cape: 0x24262a, outfit: 'gravedigger' }, w: 'shovel' },
    ],
    dx: 1.5,
  },
  'h-foe': { figs: [FOE_FIG.bandit, FOE_FIG.bandit2, FOE_FIG.archer, FOE_FIG.skeleton, FOE_FIG.witch, { ...FOE_FIG.knight, o: { ...FOE.knight, scale: 1 } }, { ...FOE_FIG.king, o: { ...FOE.king, scale: 1 } }], dx: 1.75 },
  'h-boss': { figs: [HERO, FOE_FIG.knight, FOE_FIG.king], dx: 3.2 },
  'h-move': {
    figs: [
      { ...HERO, name: 'idle' },
      { ...HERO, name: 'walk-contact', a: { speed: 1.6, phase: Math.PI / 2 } },
      { ...HERO, name: 'walk-pass', a: { speed: 1.6, phase: Math.PI } },
      { ...HERO, name: 'run-contact', a: { speed: 6.2, phase: Math.PI / 2 } },
      { ...HERO, name: 'run-pass', a: { speed: 6.2, phase: Math.PI } },
      { ...HERO, name: 'run-kick', a: { speed: 6.2, phase: Math.PI * 1.5 } },
      { ...HERO, name: 'sneak', a: { speed: 1.2, phase: 1.2, crouch: true } },
      { ...HERO, name: 'jump', a: { airborne: true } },
      { ...HERO, name: 'roll', a: { action: 'roll', actionT: 0.4 } },
    ],
    dx: 1.7,
  },
  'h-fight': {
    figs: [
      { ...HERO, name: 'a1-wind', a: { action: 'attack1', actionT: 0.3 } },
      { ...HERO, name: 'a1-hit', a: { action: 'attack1', actionT: 0.45 } },
      { ...HERO, name: 'a1-follow', a: { action: 'attack1', actionT: 0.6 } },
      { ...HERO, name: 'a2-wind', a: { action: 'attack2', actionT: 0.3 } },
      { ...HERO, name: 'a2-follow', a: { action: 'attack2', actionT: 0.58 } },
      { ...HERO, name: 'a3-wind', a: { action: 'attack3', actionT: 0.3 } },
      { ...HERO, name: 'a3-hit', a: { action: 'attack3', actionT: 0.5 } },
      { ...HERO, name: 'heavy-wind', a: { action: 'heavy', actionT: 0.2 } },
      { ...HERO, name: 'heavy-spin', a: { action: 'heavy', actionT: 0.5 } },
    ],
    dx: 1.9,
  },
  'h-act': {
    figs: [
      { ...HERO, name: 'block', a: { action: 'block', actionT: 1 } },
      { ...HERO, name: 'shield', sh: 0x7a5a3a },
      { ...HERO, name: 'shield-block', sh: 0x7a5a3a, a: { action: 'block', actionT: 1 } },
      { ...HERO, name: 'draw', w: 'bow', a: { action: 'bowDraw', actionT: 0.8 } },
      { ...HERO, name: 'cast', w: 'staff', a: { action: 'cast', actionT: 0.47 } },
      { ...HERO, name: 'hit', a: { action: 'hit', actionT: 0.16 } },
      { ...HERO, name: 'interact', a: { action: 'interact', actionT: 0.5 } },
      { ...HERO, name: 'dig', a: { action: 'dig', actionT: 0.28 } },
      { ...HERO, name: 'dead', a: { action: 'dead', actionT: 1 } },
    ],
    dx: 1.9,
  },
};

const SX = 2000; // the stage is far from every other layout
const DUSK_BG = 0x2a2433;

export function setupHumanoidGallery(ctx: HumanoidGalleryCtx): HumanoidGallery {
  const { scene, camera } = ctx;
  const view = ctx.view.replace(/-[dn]$/, ''); // suffix -d: flat daylight, -n: underground
  const mine = view === 'ingame' || /^ingame\d+$/.test(view) || view.startsWith('h-');
  if (!mine) return { view: null, update() { /* not our view */ } };

  const live: { rig: HumanoidRig; anim: HumanAnim }[] = [];
  const tris: string[] = [];
  function place(f: Fig, x: number, y: number, z: number, rot: number): HumanoidRig {
    const rig = f.make ? f.make() : createHumanoid(f.o ?? {});
    if (!f.make || f.w !== undefined) rig.setWeapon(f.w ?? 'none', f.wt);
    if (f.sh != null) rig.setShield(true, f.sh);
    rig.root.position.set(SX + x, y, z);
    rig.root.rotation.y = rot;
    scene.add(rig.root);
    const anim: HumanAnim = { speed: 0, action: 'idle', actionT: 0, crouch: false, ...f.a };
    for (let k = 0; k < 50; k++) rig.update(1 / 60, anim);
    live.push({ rig, anim });
    return rig;
  }
  function slab(x: number, y: number, z: number, w: number, d: number): void {
    const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / 1.5), Math.ceil(d / 1.5)).rotateX(-Math.PI / 2);
    const cg = colored(g, 0x35322b, 0.05, 2, 'dirt');
    shadeFaces(cg, (c) => 0.85 + 0.22 * Math.sin(c.x * 0.9 + Math.sin(c.z * 0.7) * 2) * Math.cos(c.z * 0.8 + c.x * 0.3));
    const m = new THREE.Mesh(cg, matStandard);
    m.position.set(SX + x, y, z);
    m.receiveShadow = true;
    scene.add(m);
  }

  // ---- light: the game's dusk (warm low sun, cold sky), or flat daylight with ?light=day
  const day = ctx.params.get('light') === 'day' || ctx.view.endsWith('-d');
  const dark = ctx.view.endsWith('-n');
  const bg = scene.background as THREE.Color;
  const rad = new THREE.Color(), rim = new THREE.Color();
  function mood(sx: number, sy: number, sz: number): void {
    if (day) {
      bg.set(0x8f9aa2);
      scene.fog = new THREE.Fog(bg.getHex(), 60, 240);
      ctx.sunDir.set(sx, 0.75, sz).normalize();
      rad.copy(ctx.sun.color).multiplyScalar(ctx.sun.intensity); rim.set(0x8090a8);
      return;
    }
    if (dark) {
      // world/sky.ts underground: no sun, a faint cold fill, and one torch some metres off
      bg.set(0x030305);
      scene.fog = new THREE.FogExp2(0x030305, 0.017);
      scene.environmentIntensity = 0;
      ctx.hemi.color.set(0x5a6388); ctx.hemi.groundColor.set(0x191922); ctx.hemi.intensity = 0.62;
      scene.add(new THREE.AmbientLight(0x404a60, 0.42));
      ctx.sun.intensity = 0;
      // the light the wanderer carries underground (game.ts lantern), and a wall torch further in
      const lantern = new THREE.PointLight(0xffb070, 11.5, 22, 1.4);
      lantern.position.set(SX, 2.0, -0.7);
      const torch = new THREE.PointLight(0xff7a2a, 9, 16, 1.6);
      torch.position.set(SX - 5.5, 2.4, 8);
      scene.add(lantern, torch);
      ctx.sunDir.set(sx, sy, sz).normalize();
      rad.set(0x000000); rim.set(0x39405a);
      return;
    }
    bg.set(DUSK_BG);
    scene.fog = new THREE.Fog(DUSK_BG, 30, 110);
    // the values of world/sky.ts about an hour before sunset
    scene.environmentIntensity = 0.12;
    ctx.hemi.color.set(0xd0b0a4); ctx.hemi.groundColor.set(0x3d362b); ctx.hemi.intensity = 0.68;
    scene.add(new THREE.AmbientLight(0xffffff, 0.2));
    ctx.sun.color.set(0xff8f52); ctx.sun.intensity = 1.25;
    ctx.sunDir.set(sx, sy, sz).normalize();
    ctx.renderer.toneMappingExposure = 1.05;
    rad.copy(ctx.sun.color).multiplyScalar(ctx.sun.intensity); rim.set(0x7a6a8a);
  }

  let out: HumanoidGalleryView;
  const game = /^ingame(\d*)$/.exec(view);
  if (game) {
    // the play camera: pitch 0.32 rad, 7.5 m from a point 1.55 m above the player's feet
    slab(0, 0, 8, 60, 60);
    const n = Number(game[1] || 1);
    const face = Math.PI; // towards the camera
    place({ ...HERO, a: n === 2 ? { speed: 6.2, phase: 1.0 } : n === 4 ? { action: 'attack1', actionT: 0.47 } : {}, sh: n === 3 ? 0x7a5a3a : undefined }, 0, 0, 0, 0);
    if (n === 1) {
      place(FOE_FIG.bandit, -1.6, 0, 4.2, face + 0.25);
      place(FOE_FIG.archer, 2.6, 0, 7.5, face - 0.3);
      place(FOE_FIG.skeleton, 1.3, 0, 3.6, face - 0.3);
    } else if (n === 2) {
      place({ name: 'elda', o: NPC.elda, w: 'staff' }, -2.2, 0, 3.4, face + 0.5);
      place({ name: 'bron', o: NPC.bron, w: 'axe' }, 1.8, 0, 2.6, face - 0.6);
      place({ name: 'pip', o: NPC.pip, a: { speed: 1.4, phase: 0.6 } }, 0.9, 0, 5.2, 1.2);
      place({ name: 'guard', o: NPC.guard1, w: 'sword' }, -3.6, 0, 6.5, face + 0.3);
      place({ name: 'mira', o: NPC.mira }, 3.4, 0, 5.6, face - 0.5);
    } else if (n === 3) {
      place(FOE_FIG.knight, -2.3, 0, 5.2, face + 0.3);
      place(FOE_FIG.king, 2.6, 0, 7.4, face - 0.25);
    } else if (n === 4) {
      place({ ...FOE_FIG.bandit, a: { action: 'hit', actionT: 0.16 } }, 0.3, 0, 1.9, face);
      place({ ...FOE_FIG.skeleton, a: { action: 'attack1', actionT: 0.3 } }, -2.2, 0, 2.6, face + 0.6);
      place({ ...FOE_FIG.witch, a: { action: 'cast', actionT: 0.47 } }, 2.4, 0, 6.2, face - 0.3);
    } else {
      const extra = EXTRA_SETS[view];
      extra?.figs.forEach((f, i) => place(f, (i - (extra.figs.length - 1) / 2) * 2.4, 0, 4 + (i % 2) * 1.6, face + (i - 1.5) * 0.12));
    }
    camera.fov = 60;
    mood(-0.75, 0.32, -0.45);
    const lookY = 1.55, dist = 7.5, pitch = 0.32;
    out = { pos: [SX, lookY + Math.sin(pitch) * dist, -Math.cos(pitch) * dist], target: [SX, lookY, 0], shadow: 14 };
  } else if (view === 'h-walk') {
    // cycles from the side: eight frames of the walk in front, of the run behind and above
    slab(0, 0, 0, 30, 10);
    slab(0, 2.9, -3.0, 30, 3);
    for (let i = 0; i < 8; i++) {
      const ph = (i / 8) * Math.PI * 2;
      place({ ...HERO, name: 'walk' + i, a: { speed: 1.6, phase: ph } }, (i - 3.5) * 1.6, 0, 0, Math.PI / 2);
      place({ ...HERO, name: 'run' + i, a: { speed: 6.2, phase: ph } }, (i - 3.5) * 1.6, 2.9, -3.0, Math.PI / 2);
    }
    camera.fov = 30;
    mood(-0.5, 0.45, 0.75);
    out = { pos: [SX, 2.6, 14.4], target: [SX, 2.45, 0], shadow: 12 };
  } else if (view === 'h-face') {
    slab(0, 0, 0, 20, 8);
    const figs: Fig[] = [HERO, { name: 'elda', o: NPC.elda }, { name: 'bron', o: NPC.bron }, { name: 'mira', o: NPC.mira }, { name: 'hagen', o: NPC.hagen }, FOE_FIG.bandit, FOE_FIG.witch, { ...FOE_FIG.knight, o: { ...FOE.knight, scale: 1 } }, { ...FOE_FIG.king, o: { ...FOE.king, scale: 1 } }];
    figs.forEach((f, i) => place({ ...f, w: 'none', sh: undefined }, (i - (figs.length - 1) / 2) * 0.62, 0, 0, 0.35));
    camera.fov = 20;
    mood(-0.6, 0.5, 0.7);
    out = { pos: [SX + 0.4, 1.66, 9.2], target: [SX, 1.6, 0], shadow: 5 };
  } else {
    const set = SETS[view] ?? EXTRA_SETS[view] ?? SETS['h-gear'];
    const figs = set.figs, dx = set.dx ?? 1.6;
    const w = (figs.length - 1) * dx + 3;
    slab(0, 0, 0, w + 8, 9);
    slab(0, 3.3, -2.6, w + 8, 2.4);
    figs.forEach((f, i) => {
      const x = (i - (figs.length - 1) / 2) * dx;
      const r = place(f, x, 0, 0, Math.PI); // seen from behind, as in play
      place(f, x, 3.3, -2.6, 0);            // the same figure from the front
      tris.push(`${f.name}:${countTris(r.root)}`);
    });
    camera.fov = 30;
    mood(-0.6, 0.42, 0.7);
    const dist = Math.max(11, w / 0.95);
    out = { pos: [SX, 2.75, dist], target: [SX, 2.75, 0], shadow: Math.max(10, w / 2 + 2) };
  }
  camera.updateProjectionMatrix();
  if (tris.length) console.log('[gallery] people tris ' + tris.join(' '));
  if (view === 'h-newact') {
    // every action the game plays, on every creature rig: nothing may throw or go non-finite
    const acts: HumanAnim['action'][] = ['idle', 'attack1', 'attack2', 'attack3', 'heavy', 'block', 'cast', 'bowDraw', 'roll', 'hit', 'dead', 'talk', 'interact', 'dig'];
    const makers: [string, () => HumanoidRig][] = [
      ['ghoul', () => createGhoul()], ['wraith', () => createWraith()], ['cultist', () => createCultist()], ['guardian', () => createCryptGuardian()],
      ['soldier', () => createHumanoid(SKEL)], ['archer', () => { const r = createHumanoid({ ...SKEL, variant: 'archer' }); r.setWeapon('bow'); return r; }],
      ['champion', () => { const r = createHumanoid({ ...SKEL, variant: 'champion' }); r.setWeapon('greatsword'); r.setShield(true); return r; }],
    ];
    const bad: string[] = [], heights: string[] = [];
    for (const [name, mk] of makers) {
      const r = mk();
      heights.push(name + ':' + r.height.toFixed(2));
      for (const action of acts) {
        for (let i = 0; i <= 10; i++) {
          r.update(1 / 30, { speed: i % 3 ? 0 : 4, action, actionT: i / 10, crouch: false });
          r.root.updateMatrixWorld(true);
          const tip = r.weaponTip();
          let ok = Number.isFinite(tip.x + tip.y + tip.z);
          r.root.traverse((o) => { if (!o.matrixWorld.elements.every(Number.isFinite)) ok = false; });
          if (!ok) { bad.push(name + '/' + action); break; }
        }
      }
      r.dispose();
    }
    console.log('[gallery] people actions ' + (bad.length ? 'BAD ' + bad.join(' ') : 'ok') + ' heights ' + heights.join(' '));
  }

  return {
    view: out,
    update(dt) {
      for (const l of live) l.rig.update(dt, l.anim);
      if (!day) updateSurfaceLighting(camera, ctx.sunDir, rad, rim, dark ? 0.18 : 0.3);
    },
  };
}

const SKEL: HumanoidOptions = { skeleton: true, glowEyes: 0x6ad0ff };
const NEW_FIG: Record<string, Fig> = {
  ghoul: { name: 'ghoul', make: () => createGhoul() },
  wraith: { name: 'wraith', make: () => createWraith() },
  cultist: { name: 'cultist', make: () => createCultist() },
  cultist2: { name: 'cultist-dagger', make: () => createCultist({ glow: 0xff7a2a, tint: 0x2c2430, seed: 4 }), w: 'dagger' },
  guardian: { name: 'guardian', make: () => createCryptGuardian() },
  soldier: { name: 'skel-soldier', o: SKEL, w: 'sword', wt: 0x7a7a70, sh: 0x4a3a2a },
  archer: { name: 'skel-archer', o: { ...SKEL, variant: 'archer' }, w: 'bow' },
  champion: { name: 'skel-champion', o: { ...SKEL, variant: 'champion', glowEyes: 0xff5a3a }, w: 'greatsword', wt: 0x6a625c },
};
/** sets of the creatures (and any registered later) */
const EXTRA_SETS: Record<string, { figs: Fig[]; dx?: number }> = {
  'h-new': { figs: [NEW_FIG.ghoul, { ...NEW_FIG.ghoul, name: 'ghoul-run', a: { speed: 5.5, phase: 1.2 } }, NEW_FIG.wraith, { name: 'wraith-scythe', make: () => createWraith({ glow: 0x6ad0ff, tint: 0x4a4450, seed: 2 }), w: 'scythe' }, NEW_FIG.cultist, NEW_FIG.cultist2, { name: 'guardian1', make: () => createCryptGuardian({ scale: 1 }) }], dx: 1.9 },
  'h-skel': { figs: [NEW_FIG.soldier, { ...NEW_FIG.soldier, name: 'skel-axe', o: { ...SKEL, seed: 5, tunic: 0x3a4a3a }, w: 'axe', sh: undefined }, NEW_FIG.archer, NEW_FIG.champion, { name: 'skel-mace', o: { ...SKEL, variant: 'champion', cape: null }, w: 'mace', sh: 0x3a3438 }, HERO, NEW_FIG.guardian], dx: 2.1 },
  'h-newact': {
    figs: [
      { ...NEW_FIG.ghoul, name: 'ghoul-leap', a: { action: 'attack3', actionT: 0.46 } },
      { ...NEW_FIG.ghoul, name: 'ghoul-claw', a: { action: 'attack1', actionT: 0.45 } },
      { ...NEW_FIG.wraith, name: 'wraith-cast', a: { action: 'cast', actionT: 0.47 } },
      { ...NEW_FIG.wraith, name: 'wraith-hit', a: { action: 'hit', actionT: 0.16 } },
      { ...NEW_FIG.cultist, name: 'cultist-cast', a: { action: 'cast', actionT: 0.47 } },
      { ...NEW_FIG.cultist, name: 'cultist-slam', a: { action: 'heavy', actionT: 0.2 } },
      { ...NEW_FIG.archer, name: 'archer-draw', a: { action: 'bowDraw', actionT: 0.8 } },
      { name: 'guardian-slam', make: () => createCryptGuardian({ scale: 1 }), a: { action: 'heavy', actionT: 0.2 } },
      { name: 'guardian-swing', make: () => createCryptGuardian({ scale: 1 }), a: { action: 'attack1', actionT: 0.45 } },
      { ...NEW_FIG.ghoul, name: 'ghoul-dead', a: { action: 'dead', actionT: 1 } },
    ],
    dx: 2.0,
  },
  'h-wind': {
    figs: [
      { ...NEW_FIG.ghoul, name: 'ghoul-claw', a: { action: 'attack1', actionT: 0.3 } },
      { ...NEW_FIG.ghoul, name: 'ghoul-crouch', a: { action: 'attack3', actionT: 0.16 } },
      { ...NEW_FIG.ghoul, name: 'ghoul-leap', a: { action: 'attack3', actionT: 0.3 } },
      { ...NEW_FIG.wraith, name: 'wraith-cast', a: { action: 'cast', actionT: 0.3 } },
      { ...NEW_FIG.wraith, name: 'wraith-claw', a: { action: 'attack1', actionT: 0.3 } },
      { ...NEW_FIG.cultist, name: 'cultist-cast', a: { action: 'cast', actionT: 0.3 } },
      { ...NEW_FIG.cultist, name: 'cultist-slam', a: { action: 'heavy', actionT: 0.3 } },
      { ...NEW_FIG.archer, name: 'archer-draw', a: { action: 'bowDraw', actionT: 0.6 } },
      { ...NEW_FIG.champion, name: 'champion-chop', a: { action: 'attack3', actionT: 0.3 } },
      { name: 'guardian-slam', make: () => createCryptGuardian({ scale: 1 }), a: { action: 'heavy', actionT: 0.3 } },
      { name: 'guardian-swing', make: () => createCryptGuardian({ scale: 1 }), a: { action: 'attack1', actionT: 0.3 } },
    ],
    dx: 1.9,
  },
  // as the game builds the two keepers (entities/enemy.ts)
  'h-keep': {
    figs: [
      NEW_FIG.wraith, { name: 'lampKeeper', make: () => createWraith({ scale: 1.3, tint: 0x5a4a3a, glow: 0xffb24a }) },
      NEW_FIG.guardian, { name: 'tombWarden', make: () => createCryptGuardian({ scale: 1.45, tint: 0x4a5a6c, glow: 0x9fd8ff }), sh: 0x3a4450 },
    ],
    dx: 3.2,
  },
  ingame7: { figs: [NEW_FIG.ghoul, NEW_FIG.wraith, NEW_FIG.cultist, NEW_FIG.champion, NEW_FIG.guardian] },
  ingame8: { figs: [{ name: 'lampKeeper', make: () => createWraith({ scale: 1.3, tint: 0x5a4a3a, glow: 0xffb24a }) }, NEW_FIG.cultist2, NEW_FIG.soldier, { name: 'tombWarden', make: () => createCryptGuardian({ scale: 1.45, tint: 0x4a5a6c, glow: 0x9fd8ff }), sh: 0x3a4450 }] },
  ingame5: { figs: [NEW_FIG.ghoul, NEW_FIG.soldier, NEW_FIG.wraith, NEW_FIG.cultist] },
  ingame6: { figs: [NEW_FIG.archer, NEW_FIG.champion, NEW_FIG.guardian, NEW_FIG.cultist2] },
};
export function registerGallerySet(name: string, figs: Fig[], dx?: number): void {
  EXTRA_SETS[name] = { figs, dx };
}
export type { Fig as GalleryFig };
