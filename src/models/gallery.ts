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
import { createWolf } from './creatures';
import { setupCreatureGallery } from './creatures-gallery';
import { setupHumanoidGallery } from './humanoid-gallery';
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

// creatures: the animated row here, line-ups / in-game scale / studio views on their own stage (creatures-gallery.ts)
const beastGallery = setupCreatureGallery({ view, params, scene, camera, renderer, hemi, sun, sunDir, add });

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
if (beastGallery.view) VIEWS[view] = beastGallery.view;
// ===== A BEGIN: people views (ingame, ingame2.., h-*) on their own stage: humanoid-gallery.ts =====
const peopleGallery = setupHumanoidGallery({ view, params, scene, camera, renderer, hemi, sun, sunDir });
if (peopleGallery.view) VIEWS[view] = peopleGallery.view;
// ===== A END =====
// ===== C3 BEGIN: wilderness props, POI sets and the crypt kit (own views: wp1..wpN, wpz-<label>, poi-<type>[-<seed>], crypt...; suffix -n night, -d plain daylight; default dusk) =====
if (/^(wp|poi|crypt)/.test(view)) {
  const PR = await import('./props');
  type C3Prop = ReturnType<typeof PR.createMenhir>;
  const mood = view.endsWith('-n') ? 'night' : view.endsWith('-d') ? 'day' : 'dusk';
  const name = view.replace(/-(n|d)$/, '');
  camera.fov = 60; // the game camera
  camera.updateProjectionMatrix();
  const OX = 600; // own ground, far from the shared layout
  const fireLights: { x: number; y: number; z: number; color: number; power: number; reach: number }[] = [];
  {
    const g = new THREE.PlaneGeometry(1600, 160, 320, 32).rotateX(-Math.PI / 2);
    const cg = colored(g, 0x3c4226, 0.06, 2, 'dirt');
    shadeFaces(cg, (c) => 0.82 + 0.3 * Math.sin(c.x * 0.21 + Math.sin(c.z * 0.17) * 2) * Math.cos(c.z * 0.19 + c.x * 0.05));
    const m = new THREE.Mesh(cg, matStandard);
    m.position.set(OX + 700, 0, 0);
    m.receiveShadow = true;
    scene.add(m);
  }
  const figure = (x: number, z: number, rot = 0.5) => {
    try {
      const rig = createHumanoid({ skin: 0xd9a77e, hair: 0x3b2618, hairStyle: 'short', tunic: 0x6b4a2e, pants: 0x3a3226, boots: 0x2a1d14, belt: 0x4a3018, cape: 0x6e1f1f, armor: 'leather', beard: true });
      rig.setWeapon('sword');
      rig.update(0.016, { speed: 0, action: 'idle', actionT: 0, crouch: false });
      add(rig.root, x, z, rot);
    } catch (e) { console.warn('[gallery] c3 figure failed', e); }
  };

  // ---- prop line-up: rows of about 16 m, one view per row
  const items: [string, () => C3Prop][] = [
    ['menhir0', () => PR.createMenhir(0)], ['menhir1', () => PR.createMenhir(1)], ['menhir2', () => PR.createMenhir(2)], ['menhir3', () => PR.createMenhir(3)],
    ['lore', () => PR.createLoreStone(1)], ['menhir6', () => PR.createMenhir(6)],
    ['grave0', () => PR.createLoneGrave(0)], ['grave1', () => PR.createLoneGrave(1)], ['grave2', () => PR.createLoneGrave(2)],
    ['dig', () => PR.createDigMound(1)], ['hole', () => PR.createDugHole(1)],
    ['buried', () => { const c = PR.createBuriedChest(1); c.lid.rotation.x = -1.0; return c; }],
    ['cacheW', () => PR.createCacheChest('wood', 1)], ['cacheI', () => PR.createCacheChest('iron', 1)], ['cacheR', () => PR.createCacheChest('reliquary', 1)],
    ['cacheRo', () => { const c = PR.createCacheChest('reliquary', 2); c.lid.rotation.x = -1.1; return c; }],
    ['bones', () => PR.createBonePile(1)],
    ['gallows', () => PR.createGallows(1)], ['gibbet', () => PR.createGibbet(1)],
    ['farm', () => PR.createFarmRuin(1)], ['tower', () => PR.createTowerStub(1)], ['chapel', () => PR.createChapelRuin(1)],
    ['shrine0', () => PR.createShrine(1, 0)], ['shrine1', () => PR.createShrine(1, 1)], ['shrine2', () => PR.createShrine(1, 2)],
    ['barrow0', () => PR.createBarrow(1, 0)], ['barrow1', () => PR.createBarrow(1, 1)], ['barrow2', () => PR.createBarrow(1, 2)],
    ['barrow3', () => PR.createBarrow(1, 3)], ['barrow4', () => PR.createBarrow(1, 4)],
    ['cryptin0', () => PR.createCryptEntrance(1, 0)], ['cryptin1', () => PR.createCryptEntrance(1, 1)], ['cryptin2', () => PR.createCryptEntrance(1, 2)],
    ['cave', () => PR.createCaveMouth(1)],
    ['cart0', () => PR.createBrokenCart(1, 0)], ['cart1', () => PR.createBrokenCart(1, 1)], ['boat', () => PR.createBoatWreck(1)],
    ['debris0', () => PR.createBattleDebris(1)], ['debris1', () => PR.createBattleDebris(2)], ['banner', () => PR.createTornBanner(1)],
    ['hut', () => PR.createHermitHut(1)], ['well', () => PR.createDryWell(1)],
    ['statue0', () => PR.createStatue(1, 0)], ['statue1', () => PR.createStatue(1, 1)], ['statue2', () => PR.createStatue(1, 2)],
    ['firering', () => PR.createFireRing(1, true)], ['bedroll', () => PR.createBedroll(1)], ['tent', () => PR.createTornTent(1)],
    ['pedestal', () => PR.createRelicPedestal(1)], ['wisp', () => PR.createWispLantern(1)],
  ];
  const rows: { cx: number; w: number; h: number; d: number }[] = [];
  const spots: Record<string, { x: number; z: number; w: number; h: number; d: number }> = {};
  {
    let row: { label: string; p: C3Prop }[] = [], w = 1.6;
    const flush = () => {
      if (!row.length) return;
      const cx = OX + rows.length * 46;
      let x = cx - w / 2 + 1.6, h = 2, d = 1;
      for (const it of row) {
        const fw = Math.max(1.2, it.p.footprint.w);
        add(it.p.object, x + fw / 2, 0, 0, it.label);
        const ih = new THREE.Box3().setFromObject(it.p.object).max.y;
        spots[it.label] = { x: x + fw / 2, z: 0, w: fw, h: ih, d: it.p.footprint.d };
        h = Math.max(h, ih);
        d = Math.max(d, it.p.footprint.d);
        x += fw + 1.3;
      }
      figure(cx - w / 2 + 0.5, Math.min(d / 2, 1.5));
      rows.push({ cx, w, h, d });
      row = []; w = 1.6;
    };
    for (const [label, f] of items) {
      const p = f();
      const fw = Math.max(1.2, p.footprint.w) + 1.3;
      if (w + fw > 17) flush();
      row.push({ label, p }); w += fw;
    }
    flush();
  }
  rows.forEach((r, i) => {
    const d = r.d / 2 + Math.max(7.5, r.w * 0.52, r.h * 1.0);
    VIEWS[`wp${i + 1}`] = { pos: [r.cx, 1.4 + 0.22 * d, d], target: [r.cx, Math.max(1.2, r.h * 0.42), 0], shadow: Math.max(16, r.w) };
  });
  {
    const m = /^wpz-(\w+)$/.exec(name);
    const s = m && spots[m[1]];
    if (s) VIEWS[name] = { pos: [s.x + 1.2, 2.1, Math.max(3.2, s.w * 1.5)], target: [s.x, 0.9, 0], shadow: 8 };
    // wpo-<label>[-q]: one prop framed whole at about the game camera's pitch; -q from a quarter to the right
    const mo = /^wpo-(\w+?)(-q)?$/.exec(name);
    const so = mo && spots[mo[1]];
    if (so) {
      const dd = so.d / 2 + Math.max(6.5, so.w * 0.62, so.h * 1.0);
      VIEWS[name] = { pos: [so.x + (mo![2] ? dd * 0.6 : 0), 1.6 + 0.3 * dd, mo![2] ? dd * 0.8 : dd], target: [so.x, Math.max(1, so.h * 0.4), 0], shadow: Math.max(12, so.w) };
    }
  }
  if (VIEWS[name]) VIEWS[view] = VIEWS[name];

  // ---- POI sets: poi-<place id>[-q|-far] stands one place as the game builds it; poicheck builds all and logs the checks
  const poiCheck = (id: string, built: ReturnType<typeof PR.createPoiFor>): string => {
    let tris = 0, maxR = 0, top = 0;
    const near: Record<string, number> = {};
    const A = built.anchors, v = new THREE.Vector3();
    built.object.updateMatrixWorld(true);
    built.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const pos = m.geometry.attributes.position;
      tris += (m.geometry.index ? m.geometry.index.count : pos.count) / 3;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        top = Math.max(top, v.y);
        if (v.y > 0.3) maxR = Math.max(maxR, Math.hypot(v.x, v.z));
        for (const k of ['stone', 'dig']) if (v.y > 0.3 && Math.hypot(v.x - A[k].position.x, v.z - A[k].position.z) < 0.8) near[k] = (near[k] ?? 0) + 1;
      }
    });
    const bad: string[] = [];
    const free = (label: string, x: number, z: number, pad: number) => { for (const c of built.colliders) if (Math.hypot(c.x - x, c.z - z) < c.r + pad) { bad.push(`${label} in collider (${c.x.toFixed(1)},${c.z.toFixed(1)},${c.r.toFixed(1)})`); break; } };
    for (const k of Object.keys(A)) free(k, A[k].position.x, A[k].position.z, k === 'door' || k === 'altar' ? 0.45 : 0.6);
    if (A.door) free('door+2.2', A.door.position.x, A.door.position.z + 2.2, 0.45);
    free('centre-front', 0, 2.5, 0.45);
    for (const k of Object.keys(near)) bad.push(`${near[k]} verts over ${k} spot`);
    const an = Object.keys(A).map((k) => `${k}(${A[k].position.x.toFixed(1)},${A[k].position.z.toFixed(1)})`).join(' ');
    return `[c3] ${id}: tris ${tris} meshes ${built.object.children.filter((c) => (c as THREE.Mesh).isMesh).length} r ${maxR.toFixed(1)} h ${top.toFixed(1)} fp ${built.footprint.w}x${built.footprint.d} col ${built.colliders.length} fires ${built.fires.length} | ${an}${bad.length ? ' | !! ' + bad.join('; ') : ''}`;
  };
  if (name === 'poicheck') {
    for (const id of Object.keys(PR.POI_KIND)) console.log(poiCheck(id, PR.createPoiFor(id)));
    VIEWS[view] = { pos: [OX, 5, 12], target: [OX, 1, 0], shadow: 16 };
  }
  const pm = /^poi-([a-z_]+?)(-q|-far|-top)?$/.exec(name);
  if (pm) {
    const built = PR.createPoiFor(pm[1]);
    const cx = OX - 60;
    add(built.object, cx, 0, 0);
    console.log(poiCheck(pm[1], built));
    figure(cx + 1.3, 2.8, 2.6);
    for (const f of built.fires) fireLights.push({ x: cx + f.x, y: f.y + 0.2, z: f.z, color: 0xff8a3a, power: 6 * (0.5 + f.scale), reach: 12 });
    const cams: Record<string, [number, number, number]> = { '': [cx, 6.5, 11.5], '-q': [cx + 9, 6, 8.5], '-far': [cx + 6, 9, 40], '-top': [cx, 30, 0.1] };
    VIEWS[view] = { pos: cams[pm[2] ?? ''], target: [cx, pm[2] === '-far' ? 2.5 : 1.4, pm[2] === '-far' ? 0 : -1.2], shadow: 22 };
  }

  // ---- crypt kit: a test dungeon assembled like the runtime does, lit like the runtime lights it
  const cm = /^crypt(?:-(sunken|frost|barrow))?(?:-(b|c|top))?$/.exec(view);
  if (cm) {
    const CK = await import('./cryptkit');
    const theme = (cm[1] ?? 'crypt') as 'crypt' | 'sunken' | 'frost' | 'barrow';
    const pv = CK.buildCryptPreview(theme);
    const CX = OX, CZ = 600;
    pv.object.position.set(CX, 0, CZ);
    scene.add(pv.object);
    const who: [number, number, number] = cm[2] === 'b' ? [18.5, 17, 2.6] : cm[2] === 'c' ? [19.5, 31, 3.1] : [17, 11.5, 0.4];
    figure(CX + who[0], CZ + who[1], who[2]);
    const cam: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
      a: { pos: [CX + 17.5, 5.4, CZ + 17.8], target: [CX + 17, 1.3, CZ + 10.5] },
      b: { pos: [CX + 17, 5.4, CZ + 10.6], target: [CX + 18.4, 1.0, CZ + 18.4] },
      c: { pos: [CX + 15.2, 4.4, CZ + 28.7], target: [CX + 18.6, 0.9, CZ + 33.6] },
      top: { pos: [CX + 18, 30, CZ + 40], target: [CX + 18, 0, CZ + 19] },
    };
    VIEWS[view] = { ...cam[cm[2] ?? 'a'], shadow: 30 };
    skyCol.set(0x030305); scene.fog = new THREE.FogExp2(0x030305, 0.017);
    hemi.color.set(0x5a6388); hemi.groundColor.set(0x191922); hemi.intensity = 0.62;
    scene.add(new THREE.AmbientLight(0x404a60, 0.42));
    sun.intensity = 0; scene.environmentIntensity = 0;
    renderer.toneMappingExposure = 1.2;
    const FLAME = { crypt: 0xff8a3a, barrow: 0xff7a30, sunken: 0x8fd66a, frost: 0x8ac8ff }[theme];
    for (const f of pv.flames) { const l = new THREE.PointLight(FLAME, 7.7, 15, 1.6); l.position.set(CX + f.x, f.y + 0.2, CZ + f.z); scene.add(l); }
    const ex = new THREE.PointLight(0xb9c8e6, 6.5, 13, 1.6); ex.position.set(CX + pv.exit.x, pv.exit.y, CZ + pv.exit.z); scene.add(ex);
    const v = VIEWS[view];
    const lan = new THREE.PointLight(0xffb070, 11.5, 22, 1.4);
    lan.position.set(CX + who[0] + (v.pos[0] - CX - who[0]) * 0.2, 2.0, CZ + who[1] + (v.pos[2] - CZ - who[1]) * 0.2);
    if (cm[2] !== 'top') scene.add(lan); else hemi.intensity = 3;
  }

  // ---- mood
  if (cm) { /* lit above */ } else if (mood === 'dusk') {
    skyCol.set(0x56606a); scene.fog = new THREE.Fog(0x56606a, 60, 260);
    hemi.color.set(0x8c9aaa); hemi.groundColor.set(0x3a352c); hemi.intensity = 0.95;
    sun.color.set(0xffd0a0); sun.intensity = 1.5; sunDir.set(0.62, 0.4, 0.5).normalize();
    scene.environmentIntensity = 0.2;
  } else if (mood === 'night') {
    skyCol.set(0x0a0e17); scene.fog = new THREE.Fog(0x0a0e17, 40, 200);
    hemi.color.set(0x3a4e72); hemi.groundColor.set(0x0c0d10); hemi.intensity = 0.6;
    sun.color.set(0x86a2d8); sun.intensity = 0.55; sunDir.set(-0.4, 0.72, 0.45).normalize();
    scene.environmentIntensity = 0.05;
    for (const f of fireLights) {
      const l = new THREE.PointLight(f.color, f.power, f.reach, 1.6);
      l.position.set(f.x, f.y, f.z);
      scene.add(l);
    }
  }
}
// ===== C3 END =====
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
  beastGallery.update(dt, elapsed);
  peopleGallery.update(dt, elapsed);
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
