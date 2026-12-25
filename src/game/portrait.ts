// Pixel portraits for the dialogue box: the speaker's own model, drawn small from the chest up
// under fixed studio light, then cut to a few colour steps and given a dark rim like the rest of
// the pixel art. A portrait is made once per speaker and kept.
//
// It is drawn inside the live scene on a layer only the portrait camera sees. That keeps the light
// setup (and so every compiled shader) identical to the game's: a separate scene would need its own
// shader variants, each about a second of compile stutter.
import * as THREE from 'three';
import type { Engine } from '../core/engine';
import type { SkySystem } from '../world/sky';
import type { HumanoidRig } from '../models/humanoid';

const SIZE = 48;
const LAYER = 5;

export class Portraits {
  private cache = new Map<string, string>();
  private rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.UnsignedByteType, depthBuffer: true });
  private cam = new THREE.PerspectiveCamera(20, 1, 0.1, 20);
  private buf = new Uint8Array(SIZE * SIZE * 4);
  private engine: Engine;
  private sky: SkySystem;
  private lightsReady = false;

  constructor(engine: Engine, sky: SkySystem) {
    this.engine = engine; this.sky = sky;
    this.cam.layers.set(LAYER);
  }

  /** The portrait of `id` as a data URL; `make` builds the model the first time (it is disposed afterwards). */
  get(id: string, make: () => HumanoidRig): string | null {
    const hit = this.cache.get(id);
    if (hit) return hit;
    try {
      const url = this.render(make());
      this.cache.set(id, url);
      return url;
    } catch { return null; }
  }

  private render(rig: HumanoidRig): string {
    const { renderer, scene } = this.engine;
    // every light must also shine on the portrait layer, or the light count (and the shaders) would differ
    if (!this.lightsReady) { scene.traverse((o) => { if ((o as THREE.Light).isLight) o.layers.enable(LAYER); }); this.lightsReady = true; }
    const holder = new THREE.Group();
    holder.add(rig.root);
    holder.position.set(0, 400, 0); // high above the world, where nothing else is
    holder.traverse((o) => o.layers.set(LAYER));
    scene.add(holder);
    for (let i = 0; i < 4; i++) rig.update(0.05, { speed: 0, action: 'idle', actionT: 0, crouch: false });
    holder.updateMatrixWorld(true);

    const h = rig.height;
    const look = new THREE.Vector3(0, 400 + h * 0.86, 0);
    const span = h * 0.36; // chest to just above the head
    const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2));
    this.cam.position.set(look.x + Math.sin(0.5) * dist, look.y + h * 0.03, look.z + Math.cos(0.5) * dist);
    this.cam.lookAt(look);
    this.cam.updateMatrixWorld(true);

    // studio light: borrow the scene's own lights for one frame, then give them back
    const s = this.sky;
    const lights: THREE.Light[] = [];
    scene.traverse((o) => { if ((o as THREE.Light).isLight) lights.push(o as THREE.Light); });
    const keep = lights.map((l) => ({ l, i: l.intensity, c: l.color.getHex() }));
    const sunPos = s.sun.position.clone(), sunTarget = s.sun.target.position.clone();
    const ground = s.hemi.groundColor.getHex();
    for (const l of lights) l.intensity = 0;
    s.sun.intensity = 2.3; s.sun.color.setHex(0xfff0dc);
    s.sun.target.position.copy(look); s.sun.position.set(look.x + 3, look.y + 4, look.z + 5);
    s.sun.target.updateMatrixWorld(true); s.sun.updateMatrixWorld(true);
    s.hemi.intensity = 0.75; s.hemi.color.setHex(0x8fa0c0); s.hemi.groundColor.setHex(0x3a2c24);
    s.ambient.intensity = 0.3; s.ambient.color.setHex(0x6a7088);

    const prevRT = renderer.getRenderTarget();
    const prevAuto = renderer.shadowMap.autoUpdate;
    const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    const prevEnv = scene.environmentIntensity, prevBg = scene.background;
    renderer.shadowMap.autoUpdate = false;
    scene.background = null;
    scene.environmentIntensity = 0.25;
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, this.cam);
    renderer.readRenderTargetPixels(this.rt, 0, 0, SIZE, SIZE, this.buf);
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.shadowMap.autoUpdate = prevAuto;
    scene.background = prevBg;
    scene.environmentIntensity = prevEnv;
    for (const k of keep) { k.l.intensity = k.i; k.l.color.setHex(k.c); }
    s.hemi.groundColor.setHex(ground);
    s.sun.position.copy(sunPos); s.sun.target.position.copy(sunTarget);
    s.sun.target.updateMatrixWorld(true); s.sun.updateMatrixWorld(true);

    scene.remove(holder);
    rig.dispose();
    return this.finish();
  }

  /** Linear picture -> pixel art: screen gamma, a few colour steps, a dark rim around the figure. */
  private finish(): string {
    const src = this.buf;
    const cv = document.createElement('canvas');
    cv.width = SIZE; cv.height = SIZE;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(SIZE, SIZE);
    const out = img.data;
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && src[((SIZE - 1 - y) * SIZE + x) * 4 + 3] > 127;
    const STEPS = 12;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 4, i = ((SIZE - 1 - y) * SIZE + x) * 4; // the read-back is bottom-up
      if (solid(x, y)) {
        for (let c = 0; c < 3; c++) {
          let v = Math.pow(src[i + c] / 255, 1 / 2.2);
          v = Math.min(1, Math.max(0, (v - 0.5) * 1.12 + 0.5));
          out[o + c] = Math.round(Math.round(v * STEPS) / STEPS * 255);
        }
        out[o + 3] = 255;
      } else if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
        out[o] = 14; out[o + 1] = 11; out[o + 2] = 16; out[o + 3] = 255;
      } else out[o + 3] = 0;
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  }

  dispose() { this.rt.dispose(); this.cache.clear(); }
}
