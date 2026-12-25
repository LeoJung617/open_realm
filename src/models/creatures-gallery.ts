// Dev-only: the creature views of the model gallery (gallery.html?view=…).
//   creatures / wolf          the animated row on the gallery lawn (every creature cycling its actions)
//   beasts / beasts-side      line-up of every creature, front-quarter and profile, on a dark stage
//   beasts-game[2|3]          in-game scale: FOV 60, camera 7 m back and 2.5 m up, dusk light, attack poses
//   bst-<kind>-<q|side|front|row>   one creature: frozen pose row (idle, walk, run, wind-up, strike, leap, call, hit, dead)
//   seq-<kind>-<walk|run|bite|pounce|slam|howl|roar|hit|dead>   eight frames through one motion
// Extra query: light=day|dusk|night (default: dusk for beasts-game*, day otherwise).
import * as THREE from 'three';
import { createHumanoid } from './humanoid';
import { colored, matStandard, updateSurfaceLighting } from './materials';
import { blob, roundedBox } from './util';
import { createBoar, createDeer } from './creatures-wild';
import { createTroll } from './creatures-troll';
import { createCrow } from './creatures-crow';
import { createWolf } from './creatures-wolf';
import { createHound } from './creatures-hound';
import { createSpider } from './creatures-spider';
import { createLurker } from './creatures-lurker';
import { createBat } from './creatures-bat';
import { setGaitPhase, type BeastAction, type BeastAnim, type BeastRig } from './creatures-kit';

export interface GalleryView { pos: [number, number, number]; target: [number, number, number]; shadow: number }
export interface CreatureGalleryCtx {
  view: string;
  params: URLSearchParams;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  /** the gallery's sun direction (mutated for dusk / night) */
  sunDir: THREE.Vector3;
  add(obj: THREE.Object3D, x: number, z: number, rotY?: number, label?: string): THREE.Object3D;
}
export interface CreatureGallery {
  /** camera of the active creature view, or null when the view is not one of ours */
  view: GalleryView | null;
  update(dt: number, elapsed: number): void;
}

interface Kind {
  make: () => BeastRig;
  /** scale the game spawns it at (relative to make()) */
  game: number;
  /** the creature's signature attack and the moment its wind-up / strike read best */
  attack: BeastAction;
  call: BeastAction;
  walk: number;
  run: number;
}

const KINDS: Record<string, Kind> = {
  wolf: { make: () => createWolf({ fur: 0x5b5148 }), game: 1, attack: 'bite', call: 'howl', walk: 1.6, run: 6.5 },
  hollow: { make: () => createWolf({ hollow: true, glowEyes: 0xa060ff }), game: 1, attack: 'bite', call: 'howl', walk: 1.7, run: 7 },
  mother: { make: () => createWolf({ fur: 0x8a8580, hollow: true, glowEyes: 0xff9a3a }), game: 1.9, attack: 'bite', call: 'howl', walk: 1.8, run: 7.2 },
  deer: { make: () => createDeer(), game: 1, attack: 'bite', call: 'roar', walk: 2, run: 8 },
  boar: { make: () => createBoar(), game: 1, attack: 'bite', call: 'roar', walk: 1.5, run: 6 },
  troll: { make: () => createTroll(), game: 1.6, attack: 'slam', call: 'roar', walk: 1.1, run: 4.4 },
  hound: { make: () => createHound(), game: 1, attack: 'bite', call: 'howl', walk: 1.6, run: 6.5 },
  spider: { make: () => createSpider(), game: 1, attack: 'bite', call: 'roar', walk: 1.5, run: 5.5 },
  lurker: { make: () => createLurker(), game: 1, attack: 'slam', call: 'roar', walk: 1.0, run: 3.6 },
  bat: { make: () => createBat(), game: 1, attack: 'pounce', call: 'roar', walk: 2, run: 7.5 },
  crow: { make: () => createCrow(), game: 1, attack: 'pounce', call: 'roar', walk: 0, run: 6 },
};
const ORDER = ['wolf', 'hollow', 'mother', 'deer', 'boar', 'troll', 'hound', 'spider', 'lurker', 'bat'];

type BStep = { action: BeastAction; dur: number; speed?: number };
const BCYCLE: BStep[] = [
  { action: 'idle', dur: 2 }, { action: 'idle', dur: 2, speed: 1.6 }, { action: 'idle', dur: 2.5, speed: 6.5 },
  { action: 'bite', dur: 0.95 }, { action: 'idle', dur: 0.6 }, { action: 'pounce', dur: 1.1 }, { action: 'idle', dur: 0.6 }, { action: 'howl', dur: 1.6 },
  { action: 'hit', dur: 0.45 }, { action: 'roar', dur: 1.4 }, { action: 'slam', dur: 1.8 }, { action: 'idle', dur: 0.5 }, { action: 'dead', dur: 1.0 }, { action: 'dead', dur: 1.5 },
];

function stepAt(script: BStep[], t: number): { step: BStep; local: number } {
  const total = script.reduce((s, x) => s + x.dur, 0);
  let tt = ((t % total) + total) % total;
  for (const s of script) {
    if (tt < s.dur) return { step: s, local: tt / s.dur };
    tt -= s.dur;
  }
  return { step: script[0], local: 0 };
}

/** Height of the dark stage: far above the gallery lawn, so nothing else is in the picture. */
const STAGE_Y = 300;

export function setupCreatureGallery(ctx: CreatureGalleryCtx): CreatureGallery {
  const { view, scene, camera } = ctx;
  const live: { rig: BeastRig; offset: number }[] = [];
  const frozen: { rig: BeastRig; anim: BeastAnim; phase: number | null }[] = [];
  const extra: ((dt: number, elapsed: number) => void)[] = [];
  let out: GalleryView | null = null;

  // ---- the animated row on the lawn (views: creatures, wolf)
  ORDER.forEach((k, i) => {
    const kd = KINDS[k];
    const rig = kd.make();
    const x = 17 + i * 3 + (k === 'mother' ? 0.4 : 0) + (k === 'troll' ? 0.8 : 0);
    ctx.add(rig.root, x, k === 'troll' ? -0.5 : 0, 0, rig.root.name);
    live.push({ rig, offset: i * 0.9 });
  });

  // ---- stage
  const stage = new THREE.Group();
  stage.position.y = STAGE_Y;
  let stageBuilt = false;
  const buildStage = () => {
    if (stageBuilt) return;
    stageBuilt = true;
    scene.add(stage);
    const g = new THREE.PlaneGeometry(400, 400, 80, 80).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(colored(g, 0x3b3a30, 0.1, 2, 'dirt'), matStandard);
    m.receiveShadow = true;
    stage.add(m);
    // a few stones so the ground has scale
    for (let i = 0; i < 26; i++) {
      const a = i * 2.399, d = 5 + (i % 7) * 3.1;
      const s = new THREE.Mesh(colored(blob(0.18 + (i % 4) * 0.09, { detail: 1, amp: 0.3, seed: i + 3, scale: [1.3, 0.6, 1], flatBottom: -0.05 }), 0x55534a, 0.05, 1, 'rock'), matStandard);
      s.position.set(Math.cos(a) * d * 1.6, 0.03, Math.sin(a) * d - 6);
      s.castShadow = s.receiveShadow = true;
      stage.add(s);
    }
  };
  const put = (obj: THREE.Object3D, x: number, z: number, rotY = 0, y = 0): void => {
    obj.position.set(x, y, z);
    obj.rotation.y = rotY;
    stage.add(obj);
  };
  const freeze = (rig: BeastRig, anim: BeastAnim, phase: number | null = null): void => {
    for (let k = 0; k < 120; k++) {
      if (phase !== null) setGaitPhase(rig, phase);
      rig.update(1 / 60, anim);
    }
    frozen.push({ rig, anim, phase });
  };
  const sv = (pos: [number, number, number], target: [number, number, number], shadow: number): GalleryView =>
    ({ pos: [pos[0], pos[1] + STAGE_Y, pos[2]], target: [target[0], target[1] + STAGE_Y, target[2]], shadow });

  type Light = 'day' | 'dusk' | 'night';
  const setLight = (mode: Light): void => {
    const bg = scene.background as THREE.Color;
    const fog = scene.fog as THREE.Fog;
    const rad = new THREE.Color(), rim = new THREE.Color();
    if (mode === 'day') {
      bg.set(0x8f9aa2); fog.color.copy(bg); fog.near = 40; fog.far = 160;
      rad.set(0xffe8cc).multiplyScalar(2.4); rim.set(0x8090a8);
      extra.push(() => updateSurfaceLighting(camera, ctx.sunDir, rad, rim, 0.3));
      return;
    }
    const night = mode === 'night';
    bg.set(night ? 0x0b0f1c : 0x3a3446); fog.color.copy(bg); fog.near = night ? 10 : 20; fog.far = night ? 60 : 95;
    scene.environmentIntensity = night ? 0.06 : 0.16;
    ctx.hemi.color.set(night ? 0x3d5290 : 0x8a90b8);
    ctx.hemi.groundColor.set(night ? 0x1c1c28 : 0x40382e);
    ctx.hemi.intensity = night ? 1.0 : 1.25;
    ctx.sun.color.set(night ? 0x8aa2ff : 0xffa064);
    ctx.sun.intensity = night ? 1.2 : 2.5;
    ctx.sunDir.set(night ? -0.45 : -0.75, night ? 0.7 : 0.36, night ? 0.5 : 0.5).normalize();
    ctx.renderer.toneMappingExposure = night ? 1.34 : 1.15;
    rad.copy(ctx.sun.color).multiplyScalar(ctx.sun.intensity);
    rim.set(night ? 0x4a5a9a : 0x7a6a8a);
    extra.push(() => updateSurfaceLighting(camera, ctx.sunDir, rad, rim, night ? 0.18 : 0.3));
    if (night) {
      // a torch in the wanderer's hand: the warm accent of every night fight
      const torch = new THREE.PointLight(0xff9440, 26, 14, 1.6);
      torch.position.set(0.5, 1.9, 0.3);
      stage.add(torch);
    }
  };
  const lightParam = ctx.params.get('light') as Light | null;

  const wanderer = (): THREE.Object3D => {
    const h = createHumanoid({ skin: 0xd9a77e, hair: 0x3b2618, hairStyle: 'short', tunic: 0x6b4a2e, pants: 0x3a3226, boots: 0x2a1d14, belt: 0x4a3018, cape: 0x6e1f1f, armor: 'leather', helmet: 'none', beard: true });
    h.setWeapon('sword');
    h.setShield(true);
    for (let k = 0; k < 60; k++) h.update(1 / 60, { speed: 0, action: 'block', actionT: 0.6, crouch: false });
    return h.root;
  };

  // ---- line-ups
  if (view === 'beasts' || view === 'beasts-side') {
    buildStage();
    setLight(lightParam ?? 'day');
    const sideOn = view === 'beasts-side';
    let x = 0;
    const xs: number[] = [];
    for (const k of ORDER) {
      const kd = KINDS[k];
      const rig = kd.make();
      rig.root.scale.setScalar(kd.game);
      const w = Math.max(1.4, (sideOn ? rig.length : rig.length * 0.75) * kd.game + 0.7);
      x += w / 2;
      put(rig.root, x, 0, sideOn ? Math.PI / 2 : 0.55);
      xs.push(x);
      x += w / 2;
      freeze(rig, { speed: 0, action: 'idle', actionT: 0 });
    }
    const man = wanderer();
    put(man, -1.2, 0, sideOn ? Math.PI / 2 : 0.4);
    const cx = (x - 1.6) / 2;
    const span = x + 2.6;
    const dist = span / (2 * Math.tan((45 * Math.PI) / 360) * (window.innerWidth / window.innerHeight)) * 1.04;
    out = sv([cx + (sideOn ? 0 : dist * 0.12), 2.4 + dist * 0.12, dist], [cx, 1.5, 0], span * 0.6);
  }

  // ---- in-game scale
  const gm = /^beasts-game(\d?)$/.exec(view);
  if (gm) {
    buildStage();
    setLight(lightParam ?? 'dusk');
    camera.fov = 60;
    camera.updateProjectionMatrix();
    const man = wanderer();
    put(man, 0, 0, Math.PI);
    const spawn = (k: string, x: number, z: number, face: number, anim: BeastAnim, phase: number | null = null): BeastRig => {
      const kd = KINDS[k];
      const rig = kd.make();
      rig.root.scale.setScalar(kd.game);
      put(rig.root, x, z, face);
      freeze(rig, anim, phase);
      return rig;
    };
    const toMan = (x: number, z: number): number => Math.atan2(-x, -z);
    const page = gm[1] || '1';
    if (page === '1') {
      // wolves the way a fight shows them: wind-up, strike, leap, a run across the screen, a walk, a body
      spawn('wolf', -2.4, -1.6, toMan(-2.4, -1.6), { speed: 0, action: 'bite', actionT: 0.4 });
      spawn('wolf', 2.6, -0.4, toMan(2.6, -0.4), { speed: 0, action: 'bite', actionT: 0.55 });
      spawn('wolf', 1.2, -3.2, toMan(1.2, -3.2), { speed: 0, action: 'pounce', actionT: 0.46 });
      spawn('wolf', -4.4, -4.2, Math.PI / 2, { speed: 6.5, action: 'idle', actionT: 0 }, 0.3);
      spawn('wolf', 4.6, -5.6, -Math.PI / 2, { speed: 1.6, action: 'idle', actionT: 0 }, 0.15);
      spawn('hollow', -5.2, -1.2, Math.PI / 2 + 0.5, { speed: 7, action: 'idle', actionT: 0 }, 0.75);
      spawn('mother', -0.6, -8.2, toMan(-0.6, -8.2), { speed: 0, action: 'howl', actionT: 0.6 });
      spawn('wolf', 5.0, -2.6, 2.2, { speed: 0, action: 'dead', actionT: 1 });
    } else if (page === '2') {
      spawn('hound', -2.6, -1.4, toMan(-2.6, -1.4), { speed: 0, action: 'bite', actionT: 0.4 });
      spawn('hound', -5.0, -4.0, Math.PI / 2, { speed: 7.6, action: 'idle', actionT: 0 }, 0.3);
      spawn('wolf', -2.2, -5.4, Math.PI / 2, { speed: 0, action: 'idle', actionT: 0 });
      spawn('spider', 2.8, -1.6, toMan(2.8, -1.6), { speed: 0, action: 'bite', actionT: 0.4 });
      spawn('spider', 5.4, -5.0, toMan(5.4, -5.0), { speed: 5, action: 'idle', actionT: 0 }, 0.2);
      spawn('bat', 0.9, -2.6, toMan(0.9, -2.6), { speed: 0, action: 'pounce', actionT: 0.28 });
      spawn('bat', -1.0, -4.2, toMan(-1.0, -4.2), { speed: 0, action: 'idle', actionT: 0 });
      const lk = spawn('lurker', 1.6, -6.4, toMan(1.6, -6.4), { speed: 0, action: 'slam', actionT: 0.6 });
      lk.root.scale.setScalar(1.2);
    } else {
      spawn('troll', -2.4, -5.8, toMan(-2.4, -5.8), { speed: 0, action: 'slam', actionT: 0.58 });
      spawn('troll', 3.0, -5.4, toMan(3.0, -5.4) - 0.9, { speed: 0, action: 'bite', actionT: 0.47 });
      spawn('boar', -3.6, -1.8, toMan(-3.6, -1.8), { speed: 0, action: 'bite', actionT: 0.4 });
      spawn('boar', 2.6, -0.6, -Math.PI / 2, { speed: 6, action: 'idle', actionT: 0 }, 0.6);
      spawn('deer', 5.6, -2.6, -Math.PI / 2, { speed: 8, action: 'idle', actionT: 0 }, 0.2);
      spawn('deer', -5.6, -3.6, 0.6, { speed: 0, action: 'idle', actionT: 0 });
    }
    out = sv([0, 2.5, 7], [0, 1.0, -1.2], 14);
  }

  // ---- studio: one creature, frozen poses in a row
  const st = /^(bst|seq)-([a-z]+)-([a-z]+)$/.exec(view);
  if (st && KINDS[st[2]]) {
    buildStage();
    setLight(lightParam ?? 'day');
    const kd = KINDS[st[2]];
    const probe = kd.make();
    const h = probe.height * kd.game, len = probe.length * kd.game;
    probe.dispose();
    let poses: [BeastAnim, number | null][];
    if (st[1] === 'bst') {
      const lunge: BeastAction = kd.attack === 'slam' ? 'bite' : 'pounce';
      poses = [
        [{ speed: 0, action: 'idle', actionT: 0 }, null], [{ speed: kd.walk, action: 'idle', actionT: 0 }, 0.15], [{ speed: kd.run, action: 'idle', actionT: 0 }, 0.3],
        [{ speed: 0, action: kd.attack, actionT: kd.attack === 'slam' ? 0.5 : 0.4 }, null], [{ speed: 0, action: kd.attack, actionT: kd.attack === 'slam' ? 0.72 : 0.56 }, null],
        [{ speed: 0, action: lunge, actionT: lunge === 'bite' ? 0.56 : 0.46 }, null], [{ speed: 0, action: kd.call, actionT: 0.6 }, null],
        [{ speed: 0, action: 'hit', actionT: 0.18 }, null], [{ speed: 0, action: 'dead', actionT: 1 }, null],
      ];
    } else {
      const act = st[3];
      const N = 8;
      poses = [];
      for (let i = 0; i < N; i++) {
        if (act === 'walk' || act === 'run') poses.push([{ speed: act === 'walk' ? kd.walk : kd.run, action: 'idle', actionT: 0 }, i / N]);
        else poses.push([{ speed: 0, action: act as BeastAction, actionT: act === 'dead' ? [0, 0.08, 0.15, 0.3, 0.45, 0.6, 0.8, 1][i] : 0.08 + (i / (N - 1)) * 0.8 }, null]);
      }
    }
    const cam = st[1] === 'seq' ? 'row' : st[3];
    const single = cam !== 'row';
    const gap = Math.max(len, h * 0.8) * (st[2] === 'spider' || st[2] === 'bat' || st[2] === 'crow' ? 1.5 : 1) + (single ? 0 : 0.5);
    const list = single ? poses.slice(0, 1) : poses;
    list.forEach(([anim, phase], i) => {
      const rig = kd.make();
      rig.root.scale.setScalar(kd.game);
      put(rig.root, i * gap, 0, Math.PI / 2);
      freeze(rig, anim, phase);
    });
    const D = Math.max(h, len) * 1.25, cy = h * 0.5;
    if (cam === 'side') out = sv([0, cy + 0.1 * D, D * 1.5], [0, cy * 0.85, 0], 8);
    else if (cam === 'q') out = sv([D, cy + 0.35 * D, D], [0, cy * 0.85, 0], 8);
    else if (cam === 'front') out = sv([D * 1.4, cy + 0.2 * D, D * 0.3], [0, cy * 0.9, 0], 8);
    else {
      const span = gap * list.length;
      const dist = span / (2 * Math.tan((45 * Math.PI) / 360) * (window.innerWidth / window.innerHeight)) * 1.02;
      out = sv([span / 2 - gap / 2, h * 0.6 + dist * 0.1, dist], [span / 2 - gap / 2, h * 0.45, 0], span * 0.6);
    }
  }
  void roundedBox;

  return {
    view: out,
    update(dt, elapsed) {
      for (const b of live) {
        const { step, local } = stepAt(BCYCLE, elapsed + b.offset);
        b.rig.update(dt, { speed: step.speed ?? 0, action: step.action, actionT: local });
      }
      for (const f of frozen) {
        if (f.phase !== null) setGaitPhase(f.rig, f.phase);
        f.rig.update(dt, f.anim);
      }
      for (const e of extra) e(dt, elapsed);
    },
  };
}
