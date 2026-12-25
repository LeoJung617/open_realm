// Dev-only model gallery: lays out every procedural model and animates the rigs.
// Open /gallery.html?view=overview|chars|poses|buildings|castle|props|creatures|nature
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SceneAOPass } from '../core/scenepass';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createNatureGeometries } from './nature';
import { createHumanoid, type HumanAction, type HumanAnim, type HumanoidOptions, type HumanoidRig, type WeaponKind } from './humanoid';
import { createBoar, createDeer, createTroll, createWolf, type BeastAction, type BeastRig } from './creatures';
import * as S from './structures';
import { colored, matMetal, matStandard, type SurfaceKind } from './materials';
import { blob, countTris, rng, roundedBox, shadeFaces } from './util';

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'overview';

const renderer = new THREE.WebGLRenderer({ antialias: new URLSearchParams(location.search).get('px') === '0', preserveDrawingBuffer: true });
// ?px=360 previews the game's pixel-art look: that many internal lines, scaled up without smoothing (?px=0 = off)
const pxLines = Number(params.get('px') ?? 360);
if (pxLines > 0) {
  const scale = Math.max(1, Math.round(window.innerHeight / pxLines));
  renderer.setPixelRatio(1 / scale);
  renderer.domElement.style.imageRendering = 'pixelated';
} else renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const skyCol = new THREE.Color(0xa8bccb);
scene.background = skyCol;
scene.fog = new THREE.Fog(skyCol, 90, 320);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 800);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// In the pixel preview the picture goes through the game's own scene pass, so models show the same
// dark one-pixel outlines and contact shading they get in the game (?outline=0 turns it off).
const pixelComposer = pxLines > 0 && params.get('outline') !== '0' ? new EffectComposer(renderer) : null;
if (pixelComposer) {
  const pass = new SceneAOPass(scene, camera, window.innerWidth, window.innerHeight, 0);
  pass.setPixel(true);
  pass.outline = 1;
  pixelComposer.addPass(pass);
  pixelComposer.addPass(new OutputPass());
}

const hemi = new THREE.HemisphereLight(0xc8d8e8, 0x5a5040, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe8cc, 2.8);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3(0.55, 0.75, 0.38).normalize();

// ------------------------------------------------------------- ground
{
  const size = 420;
  const g = new THREE.PlaneGeometry(size, size, 140, 140);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const far = Math.max(0, Math.hypot(x, z + 20) - 110);
    pos.setY(i, Math.sin(x * 0.05) * Math.cos(z * 0.04) * 0.25 * Math.min(1, far / 30) + far * 0.04 - 0.02);
  }
  const cg = colored(g, 0x5b6e34, 0.07);
  const r = rng(5);
  shadeFaces(cg, (c) => {
    const n = Math.sin(c.x * 0.13) * Math.cos(c.z * 0.11) + Math.sin(c.x * 0.031 + c.z * 0.027) * 0.8;
    return 0.86 + n * 0.08 + (r() - 0.5) * 0.04;
  });
  const ground = new THREE.Mesh(cg, matStandard);
  ground.receiveShadow = true;
  scene.add(ground);
  // dirt plazas under buildings / characters
  for (const [x, z, w, d] of [[0, 2, 26, 8], [-10, -28, 70, 14], [0, -75, 50, 40], [0, 23, 36, 12]] as const) {
    const p = colored(new THREE.PlaneGeometry(w, d, Math.ceil(w / 2), Math.ceil(d / 2)).rotateX(-Math.PI / 2), 0x6e5e44, 0.08);
    const m = new THREE.Mesh(p, matStandard);
    m.position.set(x, 0.01, z);
    m.receiveShadow = true;
    scene.add(m);
  }
}

const stats: string[] = [];
function add(obj: THREE.Object3D, x: number, z: number, rotY = 0, label?: string): THREE.Object3D {
  obj.position.set(x, 0, z);
  obj.rotation.y = rotY;
  scene.add(obj);
  if (label) stats.push(`${label}:${countTris(obj)}`);
  return obj;
}

// ------------------------------------------------------------- nature
const nat = createNatureGeometries();
{
  const kinds = Object.keys(nat) as (keyof typeof nat)[];
  kinds.forEach((k, row) => {
    nat[k].forEach((geo, i) => {
      const m = new THREE.Mesh(geo, matStandard);
      m.castShadow = m.receiveShadow = true;
      add(m, -58 + i * (k === 'pine' || k === 'oak' || k === 'birch' || k === 'snowPine' || k === 'deadTree' ? 7 : 3), 2 + row * 4.5, 0, `${k}${i}`);
    });
  });
  // a forest ring with instancing to judge density/readability
  const r = rng(9);
  const forest: { k: keyof typeof nat; n: number }[] = [{ k: 'pine', n: 90 }, { k: 'oak', n: 40 }, { k: 'birch', n: 30 }, { k: 'bush', n: 80 }, { k: 'rock', n: 30 }, { k: 'flower', n: 120 }];
  for (const { k, n } of forest) {
    nat[k].forEach((geo, vi) => {
      const count = Math.ceil(n / nat[k].length);
      const im = new THREE.InstancedMesh(geo, matStandard, count);
      im.castShadow = im.receiveShadow = true;
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        let x = 0, z = 0;
        for (let t = 0; t < 20; t++) {
          const a = r() * Math.PI * 2, d = 95 + r() * 60;
          x = Math.cos(a) * d; z = Math.sin(a) * d - 20;
          if (!(x < -30 && x > -70 && z > -5 && z < 50)) break;
        }
        if (k === 'flower' || k === 'bush') { x = (r() - 0.5) * 160; z = (r() - 0.5) * 30 + 45; if (Math.abs(x) < 20) x += 40; }
        const s = 0.8 + r() * 0.45;
        m4.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28), new THREE.Vector3(s, s, s));
        im.setMatrixAt(i, m4);
      }
      void vi;
      scene.add(im);
    });
  }
}

// ------------------------------------------------------------- buildings
add(S.createHouse(1).object, -42, -26, 0, 'house1');
add(S.createHouse(2).object, -31, -26, 0.0, 'house2');
add(S.createHouse(3).object, -20, -26, 0, 'house3');
add(S.createHouse(4).object, -9, -26, 0, 'house4');
add(S.createLonghouse(5).object, 5, -26, 0, 'longhouse');
add(S.createBlacksmith().object, 21, -26, 0, 'smithy');
const windmill = S.createWindmill();
add(windmill.object, 33, -27, 0, 'windmill');
add(S.createWitchHut().object, 45, -27, -0.3, 'witchhut');
add(S.createWell().object, -14, -16, 0, 'well');
add(S.createMarketStall(1).object, -4, -16, 0, 'stall1');
add(S.createMarketStall(2).object, 1, -16, 0, 'stall2');
add(S.createHouse(6).object, -42, -40, Math.PI, 'house6');
add(S.createHouse(7).object, -31, -40, Math.PI, 'house7');

// castle
const gate = S.createGate();
add(gate.object, 0, -62, 0, 'gate');
for (const s of [-1, 1]) {
  add(S.createWallSegment(16, 9).object, s * (6 + 8), -62, 0, 'wall16');
  add(S.createTower(15).object, s * 23, -62, 0, 'tower15');
}
add(S.createKeep().object, 0, -86, 0, 'keep');
add(S.createTower(9).object, 22, -82, 0, 'tower9');
const barrier = S.createWarpBarrier(5, 9);
add(barrier.object, 0, -56, 0, 'barrier');

// props row
const props: [() => S.Built, number, number, number?][] = [
  [() => S.createCampfire(), -14, 22],
  [() => S.createTent(0x6a5a3a), -11, 25.5, 0.4],
  [() => S.createTent(0x5a3a2a), -16.5, 25.5, -0.4],
  [() => S.createChest(), -8, 21],
  [() => S.createShardAltar(), -3, 23],
  [() => S.createBanner(0x7a1c1c), 1, 21],
  [() => S.createBanner(0x2a3a5a), 2.2, 21],
  [() => S.createTorchPost(), 3.6, 21],
  [() => S.createSignpost(), 5, 21],
  [() => S.createHayBale(), 7, 21.5],
  [() => S.createBarrel(), 9, 21],
  [() => S.createCrate(), 10.2, 21],
  [() => S.createCart(), 12.5, 22, -0.6],
  [() => S.createFence(8), 0, 26.5],
  [() => S.createBridge(10), 12, 27],
  [() => S.createTombstone(0), -8, 27],
  [() => S.createTombstone(1), -6.8, 27],
  [() => S.createTombstone(2), -5.6, 27],
  [() => S.createRuinPillar(1), 20, 20],
  [() => S.createRuinPillar(2), 22.5, 21],
  [() => S.createRuinArch(), 26, 22],
  [() => S.createRuinWall(1), 21, 26],
  [() => S.createDen(), 32, 23, -0.3],
];
let chestLid: THREE.Object3D | null = null;
for (const [f, x, z, ry] of props) {
  const b = f();
  add(b.object, x, z, ry ?? 0, b.object.name);
  if ('lid' in b) chestLid = (b as S.Built & { lid: THREE.Object3D }).lid;
}
const shard = S.createShard();
add(shard.object, -3, 23, 0, 'shard');
shard.object.position.y = 1.98;

// ------------------------------------------------------------- characters
type Step = { action: HumanAction; dur: number; speed?: number; crouch?: boolean; air?: boolean };
const CYCLE: Step[] = [
  { action: 'idle', dur: 2 },
  { action: 'idle', dur: 2, speed: 1.6 },
  { action: 'idle', dur: 2, speed: 6 },
  { action: 'attack1', dur: 0.6 },
  { action: 'attack2', dur: 0.6 },
  { action: 'attack3', dur: 0.75 },
  { action: 'heavy', dur: 1.2 },
  { action: 'block', dur: 1.4 },
  { action: 'cast', dur: 1.0 },
  { action: 'bowDraw', dur: 1.6 },
  { action: 'roll', dur: 0.8, speed: 4 },
  { action: 'hit', dur: 0.5 },
  { action: 'talk', dur: 2 },
  { action: 'interact', dur: 1.2 },
  { action: 'idle', dur: 2, speed: 1.2, crouch: true },
  { action: 'idle', dur: 0.6, speed: 4, air: true },
  { action: 'dead', dur: 1.6 },
  { action: 'dead', dur: 1 },
];
interface CharDef { o: HumanoidOptions; w: WeaponKind; shield?: boolean; tint?: number; script?: Step[] }
const chars: CharDef[] = [
  { o: { skin: 0xd9a77e, hair: 0x3b2618, tunic: 0x6b4a2e, pants: 0x3a3226, boots: 0x2a1d14, belt: 0x4a3018, cape: 0x6e1f1f, armor: 'leather', beard: true }, w: 'sword', shield: true },
  { o: { skin: 0xe0b896, hair: 0x7a4a26, hairStyle: 'long', tunic: 0x3f5a72, pants: 0x5a4a3a, boots: 0x3a2a1f }, w: 'none' },
  { o: { skin: 0xb88a68, hair: 0x2a1d14, hairStyle: 'hood', cape: 0x3a3a30, tunic: 0x4a4a3a, pants: 0x3a3428, armor: 'leather' }, w: 'dagger' },
  { o: { armor: 'plate', helmet: 'helm', tunic: 0x7a1c1c, cape: 0x2a2a3a, pants: 0x3a3a3a, boots: 0x2a2a2a, bulk: 1.15 }, w: 'sword', shield: true, tint: 0x2a3a5a },
  { o: { robe: true, helmet: 'hood', tunic: 0x3a2f5a, cape: 0x2e2648, beard: true, hair: 0xb8b0a0, skin: 0xd0a888 }, w: 'staff' },
  { o: { tunic: 0x4a5a32, pants: 0x4a3e30, hairStyle: 'short', hair: 0x8a5a2a, armor: 'leather' }, w: 'bow' },
  { o: { skeleton: true, glowEyes: 0x6ad8ff, pants: 0x3a3028 }, w: 'sword' },
  { o: { helmet: 'crown', cape: 0x6a1a2a, tunic: 0x5a2a4a, robe: true, beard: true, hair: 0xd8d0c0, bulk: 1.1 }, w: 'none' },
  { o: { hairStyle: 'bald', beard: true, hair: 0x4a3020, tunic: 0x5a4a3a, bulk: 1.3, skin: 0xc08a68 }, w: 'axe' },
  { o: { armor: 'plate', helmet: 'helm', tunic: 0x2a1a3a, cape: 0x1a1420, glowEyes: 0xa060ff, bulk: 1.2 }, w: 'greatsword' },
  { o: { skin: 0xd9b090, hair: 0x2a1d14, tunic: 0x6a5a3a, pants: 0x4a4030 }, w: 'torch' },
];
const rigs: { rig: HumanoidRig; offset: number; script: Step[]; frozen?: HumanAnim }[] = [];
chars.forEach((c, i) => {
  const rig = createHumanoid(c.o);
  rig.setWeapon(c.w);
  if (c.shield) rig.setShield(true, c.tint);
  add(rig.root, -10 + i * 2, 0, 0, i === 0 ? 'human' : undefined);
  rigs.push({ rig, offset: i * 1.37, script: c.script ?? CYCLE });
});

// game looks lineup (z = 10): enemies and NPCs exactly as the game builds them
{
  const looks: [string, HumanoidOptions, WeaponKind, boolean?, number?][] = [
    ['bandit', { tunic: 0x4a3a2a, pants: 0x2e2a24, hairStyle: 'hood', helmet: 'hood', armor: 'leather', cape: null, skin: 0xc8956c, beard: true, bulk: 1.1 }, 'axe'],
    ['archer', { tunic: 0x3a4a2a, pants: 0x2e2a24, helmet: 'hood', armor: 'leather', cape: null, skin: 0xd1a07a }, 'bow'],
    ['skel', { skeleton: true, glowEyes: 0x6ad0ff }, 'sword', true, 0x4a3a2a],
    ['witch', { robe: true, tunic: 0x2f3a24, helmet: 'hood', hairStyle: 'long', hair: 0x8a8a7a, skin: 0x9aa58a, glowEyes: 0x7aff6a }, 'staff'],
    ['knight', { armor: 'plate', helmet: 'helm', cape: 0x241a30, tunic: 0x2a2a34, glowEyes: 0xa060ff, bulk: 1.2 }, 'greatsword'],
    ['king', { armor: 'plate', helmet: 'crown', cape: 0x3a1050, tunic: 0x1a1020, glowEyes: 0xb070ff, skin: 0x8a8090, bulk: 1.3, beard: true, hair: 0xbababa }, 'greatsword'],
    ['elda', { robe: true, tunic: 0x5a3e5e, hair: 0xcfcfcf, hairStyle: 'long', skin: 0xd8b08c, cape: 0x3a2a40 }, 'staff'],
    ['bron', { tunic: 0x5a4030, pants: 0x2a241e, hair: 0x1a1210, beard: true, bulk: 1.35, skin: 0xb98060, armor: 'leather' }, 'axe'],
    ['mira', { tunic: 0x3e5a3a, pants: 0x3a3226, hair: 0x7a3a1a, hairStyle: 'long', skin: 0xe0b896, cape: 0x2a3a24 }, 'none'],
    ['tomlin', { tunic: 0x7a5a3a, pants: 0x3a2e22, hair: 0x5a4030, beard: true, bulk: 1.25, skin: 0xd4a07a }, 'none'],
    ['hagen', { armor: 'plate', helmet: 'helm', tunic: 0x6a1a1a, cape: 0x6a1a1a, skin: 0xc49070, beard: true }, 'sword'],
    ['pip', { tunic: 0x6a7a3a, pants: 0x4a3a2a, hair: 0xc89a4a, skin: 0xe8c4a0, scale: 0.62 }, 'none'],
    ['odd', { tunic: 0x7a6a4a, pants: 0x4a3e2e, helmet: 'hood', skin: 0xc8956c }, 'none'],
    ['lin', { tunic: 0x8a7a6a, robe: true, hair: 0x2a1a10, hairStyle: 'long', skin: 0xd8b08c }, 'none'],
    ['guard', { armor: 'leather', helmet: 'helm', tunic: 0x6a1a1a, skin: 0xc8956c }, 'sword'],
    ['player', { skin: 0xd9a77e, hair: 0x3b2618, hairStyle: 'short', tunic: 0x6b4a2e, pants: 0x3a3226, boots: 0x2a1d14, belt: 0x4a3018, cape: 0x6e1f1f, armor: 'leather', helmet: 'none', beard: true }, 'sword'],
  ];
  looks.forEach(([name, o, w, sh, st], i) => {
    const rig = createHumanoid(o);
    rig.setWeapon(w);
    if (sh) rig.setShield(true, st);
    add(rig.root, -16 + i * 1.6, 10, 0, name);
    rigs.push({ rig, offset: i * 0.77, script: [{ action: 'idle', dur: 4 }, { action: 'idle', dur: 2, speed: 1.4 }] });
  });
}

// API smoke test: weapon swap, recolor, tip query, dispose
{
  const t0 = performance.now();
  const h = createHumanoid({ hairStyle: 'long', cape: 0x334455 });
  const t1 = performance.now();
  h.setWeapon('bow');
  h.setShield(true, 0x445566);
  h.setColors({ armor: 'plate', helmet: 'helm', tunic: 0x224433 });
  h.update(0.016, { speed: 2, action: 'bowDraw', actionT: 0.5, crouch: false });
  const tip = h.weaponTip();
  h.setWeapon('staff');
  const tip2 = h.weaponTip();
  h.dispose();
  const w0 = performance.now();
  const wolf = createWolf({ hollow: true });
  const w1 = performance.now();
  wolf.update(0.016, { speed: 3, action: 'bite', actionT: 0.5 });
  wolf.dispose();
  console.log(`[gallery] smoke ok: humanoid build ${(t1 - t0).toFixed(1)}ms, wolf ${(w1 - w0).toFixed(1)}ms, tip ${tip.toArray().map((n) => n.toFixed(2))} staffTip ${tip2.toArray().map((n) => n.toFixed(2))}`);
}

// frozen pose lineup (two rows)
const POSES: HumanAnim[] = [
  { speed: 0, action: 'idle', actionT: 0, crouch: false },
  { speed: 1.6, action: 'idle', actionT: 0, crouch: false },
  { speed: 6, action: 'idle', actionT: 0, crouch: false },
  { speed: 0, action: 'attack1', actionT: 0.28, crouch: false },
  { speed: 0, action: 'attack1', actionT: 0.5, crouch: false },
  { speed: 0, action: 'attack2', actionT: 0.5, crouch: false },
  { speed: 0, action: 'attack3', actionT: 0.3, crouch: false },
  { speed: 0, action: 'attack3', actionT: 0.52, crouch: false },
  { speed: 0, action: 'heavy', actionT: 0.2, crouch: false },
  { speed: 0, action: 'block', actionT: 0.6, crouch: false },
  { speed: 0, action: 'cast', actionT: 0.55, crouch: false },
  { speed: 0, action: 'bowDraw', actionT: 0.8, crouch: false },
  { speed: 0, action: 'roll', actionT: 0.4, crouch: false },
  { speed: 0, action: 'hit', actionT: 0.2, crouch: false },
  { speed: 0, action: 'dead', actionT: 1, crouch: false },
  { speed: 0, action: 'idle', actionT: 0, crouch: true },
  { speed: 0, action: 'talk', actionT: 0, crouch: false },
  { speed: 0, action: 'interact', actionT: 0.5, crouch: false },
];
POSES.forEach((p, i) => {
  const rig = createHumanoid({ skin: 0xd9a77e, hair: 0x3b2618, tunic: 0x6b4a2e, cape: 0x6e1f1f, armor: 'leather', beard: true });
  const w: WeaponKind = p.action === 'bowDraw' ? 'bow' : p.action === 'cast' ? 'staff' : 'sword';
  rig.setWeapon(w);
  if (p.action === 'block') rig.setShield(true);
  const col = i % 9, row = Math.floor(i / 9);
  add(rig.root, -9 + col * 2.25, 40 + row * 20, 0);
  for (let k = 0; k < 90; k++) rig.update(1 / 60, p);
  rigs.push({ rig, offset: 0, script: [], frozen: p });
});

// creatures
type BStep = { action: BeastAction; dur: number; speed?: number };
const BCYCLE: BStep[] = [
  { action: 'idle', dur: 2 }, { action: 'idle', dur: 2, speed: 1.5 }, { action: 'idle', dur: 2, speed: 4 }, { action: 'idle', dur: 2, speed: 9 },
  { action: 'bite', dur: 0.7 }, { action: 'pounce', dur: 1.0 }, { action: 'howl', dur: 2.2 }, { action: 'hit', dur: 0.5 }, { action: 'roar', dur: 1.4 }, { action: 'slam', dur: 1.3 }, { action: 'dead', dur: 1.6 }, { action: 'dead', dur: 1 },
];
const beasts: { rig: BeastRig; offset: number }[] = [];
const beastDefs: [() => BeastRig, number, number][] = [
  [() => createWolf(), 17, 0],
  [() => createWolf({ hollow: true, glowEyes: 0xa060ff }), 19.5, 0],
  [() => createWolf({ fur: 0x8a8580, hollow: true, glowEyes: 0xff9a3a, scale: 1.6 }), 22.5, -1],
  [() => createDeer(), 25.5, 0],
  [() => createBoar(), 28, 0],
  [() => createTroll(), 31.5, -0.5],
];
beastDefs.forEach(([f, x, z], i) => {
  const rig = f();
  add(rig.root, x, z, 0, rig.root.name);
  beasts.push({ rig, offset: i * 0.9 });
});

// creature studio (built only for its views): /gallery.html?view=bst-<kind>-<side|q|front|face|row>
// a row of frozen poses facing +x at z=12: idle, trot, gallop, bite, pounce, howl/roar, hit, dead
let studioView: { pos: [number, number, number]; target: [number, number, number]; shadow: number } | null = null;
{
  const m = /^bst-(\w+)-(\w+)$/.exec(view);
  const makers: Record<string, [() => BeastRig, number]> = {
    wolf: [() => createWolf({ fur: 0x5b5148 }), 2.2],
    hollow: [() => createWolf({ hollow: true, glowEyes: 0xa060ff }), 2.2],
    mother: [() => createWolf({ fur: 0x8a8580, hollow: true, glowEyes: 0xff9a3a, scale: 1.9 }), 3.6],
    deer: [() => createDeer(), 2.6],
    boar: [() => createBoar(), 2.2],
    troll: [() => createTroll(), 4],
  };
  const mk = m ? makers[m[1]] : undefined;
  if (m && mk) {
    type BA = Parameters<BeastRig['update']>[1];
    const poses: BA[] = [
      { speed: 0, action: 'idle', actionT: 0 }, { speed: 2.2, action: 'idle', actionT: 0 }, { speed: 9, action: 'idle', actionT: 0 },
      { speed: 0, action: 'bite', actionT: 0.5 }, { speed: 0, action: m[1] === 'troll' ? 'slam' : 'pounce', actionT: m[1] === 'troll' ? 0.38 : 0.45 },
      { speed: 0, action: m[1] === 'troll' ? 'roar' : 'howl', actionT: 0.5 }, { speed: 0, action: 'hit', actionT: 0.2 }, { speed: 0, action: 'dead', actionT: 1 },
    ];
    let h = 1, len = 1;
    poses.forEach((p, i) => {
      const rig = mk[0]();
      add(rig.root, 40 + i * mk[1], 12, Math.PI / 2, i === 0 ? rig.root.name : undefined);
      for (let k = 0; k < 90; k++) rig.update(1 / 60, p);
      h = rig.height; len = rig.length;
    });
    const D = Math.max(h, len) * 1.25, cy = h * 0.5;
    const cam = m[2];
    studioView = cam === 'side' ? { pos: [40, cy + 0.1 * D, 12 + D * 1.4], target: [40, cy * 0.8, 12], shadow: 8 }
      : cam === 'q' ? { pos: [40 + D, cy + 0.35 * D, 12 + D], target: [40, cy * 0.85, 12], shadow: 8 }
      : cam === 'front' ? { pos: [40 + D * 1.3, cy + 0.2 * D, 12 + D * 0.35], target: [40, cy * 0.9, 12], shadow: 8 }
      : cam === 'face' ? { pos: [40 + len * 0.95, h * 0.85, 12 + len * 0.55], target: [40 + len * 0.38, h * 0.78, 12], shadow: 6 }
      : { pos: [40 + mk[1] * 3.5, h * 1.6, 12 + mk[1] * 5.2], target: [40 + mk[1] * 3.5, h * 0.4, 12], shadow: 20 };
  }
}

// ------------------------------------------------------------- surface sample board
{
  const kinds: [SurfaceKind, number][] = [
    ['plain', 0x9a8f80], ['masonry', 0x8d8579], ['stone', 0x9b968c], ['plaster', 0xd8cdb4], ['wood', 0x7a5634], ['bark', 0x5a4a3a],
    ['cloth', 0x8a2f2a], ['leather', 0x6b4a2c], ['metal', 0xa8acb0], ['skin', 0xd9a587], ['fur', 0x7d7266], ['foliage', 0x4f7a32],
    ['tile', 0x9a4b32], ['thatch', 0xb59a5c], ['rock', 0x8a857c], ['dirt', 0x6e5a40], ['hair', 0x4a3020], ['bone', 0xd8cfb8],
  ];
  kinds.forEach(([k, col], i) => {
    const x = 62 + (i % 6) * 2.4, z = 4 + Math.floor(i / 6) * 3.2;
    const mat = k === 'metal' ? matMetal : matStandard;
    const sph = new THREE.Mesh(colored(blob(0.5, { detail: 4, amp: k === 'rock' ? 0.18 : 0.0, seed: i + 1 }), col, 0, 1, k), mat);
    sph.position.set(x - 0.55, 0.55, z);
    const box = new THREE.Mesh(colored(roundedBox(0.9, 1.1, 0.9, 0.06, 3), col, 0, 1, k), mat);
    box.position.set(x + 0.55, 0.55, z - 0.2);
    box.rotation.y = 0.5;
    const slab = new THREE.Mesh(colored(roundedBox(1.9, 0.08, 1.0, 0.02, 1), col, 0, 1, k), mat);
    slab.position.set(x, 0.9, z - 1.2);
    slab.rotation.x = 0.75;
    for (const m of [sph, box, slab]) { m.castShadow = m.receiveShadow = true; scene.add(m); }
  });
}

// ------------------------------------------------------------- views
const VIEWS: Record<string, { pos: [number, number, number]; target: [number, number, number]; shadow: number }> = {
  overview: { pos: [60, 48, 62], target: [0, 2, -22], shadow: 110 },
  chars: { pos: [-5, 1.9, 6.2], target: [-5, 1.0, 0], shadow: 12 },
  chars2: { pos: [5, 1.9, 6.2], target: [5, 1.0, 0], shadow: 12 },
  face: { pos: [-9.3, 1.62, 1.5], target: [-10, 1.45, 0], shadow: 6 },
  poses: { pos: [0, 3.6, 57], target: [0, 0.9, 40], shadow: 16 },
  poses2: { pos: [0, 3.6, 77], target: [0, 0.9, 60], shadow: 16 },
  buildings: { pos: [-12, 13, 4], target: [-12, 3, -27], shadow: 50 },
  house: { pos: [-24, 5, -14], target: [-26, 2.5, -26], shadow: 20 },
  castle: { pos: [42, 26, -28], target: [0, 6, -74], shadow: 60 },
  props: { pos: [-5, 8.5, 36], target: [-5, 0.5, 23], shadow: 24 },
  ruins: { pos: [27, 8, 36], target: [27, 1, 23], shadow: 22 },
  creatures: { pos: [24.5, 4.2, 14.5], target: [24.5, 1.1, 0], shadow: 16 },
  wolf: { pos: [18.4, 1.5, 3.6], target: [18.3, 0.6, 0], shadow: 6 },
  nature: { pos: [-44, 9, 52], target: [-46, 2.5, 22], shadow: 50 },
  surfaces: { pos: [68, 4.4, 17.5], target: [68, 0.5, 7.5], shadow: 14 },
  surfaces2: { pos: [65, 1.6, 7.6], target: [65, 0.6, 3.6], shadow: 8 },
  enemies: { pos: [-12, 1.7, 15.2], target: [-12, 1.05, 10], shadow: 10 },
  npcs: { pos: [-3.2, 1.6, 15.2], target: [-3.2, 1.0, 10], shadow: 10 },
  npcs2: { pos: [4.8, 1.5, 14.6], target: [4.8, 1.0, 10], shadow: 10 },
  heads: { pos: [-14.4, 1.66, 11.6], target: [-14.4, 1.58, 10], shadow: 5 },
  heads2: { pos: [-5.6, 1.66, 11.7], target: [-5.6, 1.56, 10], shadow: 5 },
  knight: { pos: [-8.4, 1.5, 12.8], target: [-8.8, 1.1, 10], shadow: 6 },
  backs: { pos: [-6, 1.8, 5.2], target: [-6, 1.0, 10], shadow: 10 },
  trees: { pos: [-76, 6, 0], target: [-54, 4.5, 9], shadow: 30 },
  trees2: { pos: [-76, 6, 14], target: [-54, 4, 20], shadow: 30 },
  smallnature: { pos: [-62, 2.2, 47], target: [-55, 0.4, 36], shadow: 14 },
  houseDoor: { pos: [-29, 2.6, -18], target: [-31, 1.8, -24], shadow: 12 },
  smithy: { pos: [21, 5, -14], target: [21, 2, -26], shadow: 16 },
  gateBack: { pos: [9, 6, -79], target: [0, 5, -62], shadow: 22 },
  mill: { pos: [39, 6, -11], target: [39, 3.5, -27], shadow: 20 },
};
if (studioView) VIEWS[view] = studioView;
const v = VIEWS[view] ?? VIEWS.overview;
camera.position.set(...v.pos);
controls.target.set(...v.target);
controls.update();
const target = new THREE.Vector3(...v.target);
sun.position.copy(target).addScaledVector(sunDir, 120);
sun.target.position.copy(target);
const sc = sun.shadow.camera;
sc.left = -v.shadow; sc.right = v.shadow; sc.top = v.shadow; sc.bottom = -v.shadow;
sc.near = 1; sc.far = 300;
sc.updateProjectionMatrix();

const statsEl = document.getElementById('stats');
if (statsEl) statsEl.textContent = ' ';
console.log('[gallery] tris', stats.join(' '));

// ------------------------------------------------------------- loop
function stepAt<T extends { dur: number }>(script: T[], t: number): { step: T; local: number } {
  const total = script.reduce((s, x) => s + x.dur, 0);
  let tt = ((t % total) + total) % total;
  for (const s of script) {
    if (tt < s.dur) return { step: s, local: tt / s.dur };
    tt -= s.dur;
  }
  return { step: script[0], local: 0 };
}

const clock = new THREE.Clock();
let elapsed = 0;
let frames = 0;
function frame(): void {
  const dt = Math.min(0.05, clock.getDelta());
  elapsed += dt;
  frames++;
  for (const r of rigs) {
    if (r.frozen) { r.rig.update(dt, r.frozen); continue; }
    const { step, local } = stepAt(r.script, elapsed + r.offset);
    r.rig.update(dt, { speed: step.speed ?? 0, action: step.action, actionT: local, crouch: !!step.crouch, airborne: step.air });
  }
  for (const b of beasts) {
    const { step, local } = stepAt(BCYCLE, elapsed + b.offset);
    b.rig.update(dt, { speed: step.speed ?? 0, action: step.action, actionT: local });
  }
  windmill.blades.rotation.z += dt * 0.6;
  gate.portcullis.position.y = 2.5 + Math.sin(elapsed * 0.5) * 2.5;
  if (chestLid) chestLid.rotation.x = -Math.max(0, Math.sin(elapsed * 0.8)) * 1.3;
  shard.object.rotation.y += dt * 0.8;
  shard.object.position.y = 1.98 + Math.sin(elapsed * 1.6) * 0.08;
  controls.update();
  if (pixelComposer) pixelComposer.render(dt); else renderer.render(scene, camera);
  if (frames === 30) (window as unknown as { __galleryReady: boolean }).__galleryReady = true;
  if (statsEl && frames % 30 === 0) statsEl.textContent = `  calls ${renderer.info.render.calls}  tris ${renderer.info.render.triangles}`;
  requestAnimationFrame(frame);
}
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  pixelComposer?.setSize(window.innerWidth, window.innerHeight);
});
requestAnimationFrame(frame);
