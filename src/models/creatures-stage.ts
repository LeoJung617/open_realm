// Dev-only: a standalone page for the creature views of creatures-gallery.ts, with the same renderer,
// pixel pass and lights as gallery.ts. It exists so the creatures can be looked at while other parts of
// the big gallery are mid-edit; it is not part of the game and no page in the project loads it.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SceneAOPass } from '../core/scenepass';
import { colored, matStandard } from './materials';
import { countTris } from './util';
import { setupCreatureGallery } from './creatures-gallery';

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'beasts';

const renderer = new THREE.WebGLRenderer({ antialias: params.get('px') === '0', preserveDrawingBuffer: true });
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

{
  const g = new THREE.PlaneGeometry(200, 200, 40, 40).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(colored(g, 0x5b6e34, 0.07), matStandard);
  ground.receiveShadow = true;
  scene.add(ground);
}

const stats: string[] = [];
function add(obj: THREE.Object3D, x: number, z: number, rotY = 0, label?: string): THREE.Object3D {
  obj.position.set(x, 0, z);
  obj.rotation.y = rotY;
  scene.add(obj);
  if (label) {
    let meshes = 0;
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
    stats.push(`${label}:${countTris(obj)}t/${meshes}m`);
  }
  return obj;
}

const beastGallery = setupCreatureGallery({ view, params, scene, camera, renderer, hemi, sun, sunDir, add });
const VIEWS: Record<string, { pos: [number, number, number]; target: [number, number, number]; shadow: number }> = {
  creatures: { pos: [24.5, 4.2, 14.5], target: [24.5, 1.1, 0], shadow: 16 },
  wolf: { pos: [18.4, 1.5, 3.6], target: [18.3, 0.6, 0], shadow: 6 },
};
if (beastGallery.view) VIEWS[view] = beastGallery.view;
const v = VIEWS[view] ?? VIEWS.creatures;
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
console.log('[gallery] tris', stats.join(' '));

const clock = new THREE.Clock();
let elapsed = 0;
let frames = 0;
// ?t=<seconds> starts the animated row at that moment of its cycle (for stills of one action)
elapsed = Number(params.get('t') ?? 0);
function frame(): void {
  const dt = Math.min(0.05, clock.getDelta());
  elapsed += dt;
  frames++;
  beastGallery.update(dt, elapsed);
  controls.update();
  if (pixelComposer) pixelComposer.render(dt); else renderer.render(scene, camera);
  if (frames === 30) (window as unknown as { __galleryReady: boolean }).__galleryReady = true;
  requestAnimationFrame(frame);
}
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  pixelComposer?.setSize(window.innerWidth, window.innerHeight);
});
requestAnimationFrame(frame);
