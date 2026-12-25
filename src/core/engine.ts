import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { installAtmosphere } from '../world/atmosphere';
import { SceneAOPass } from './scenepass';
import { pixelLayout, PIXEL_LINES, PIXEL_FINISH, type PixelLevel } from '../logic/pixel';

export type Quality = 'low' | 'medium' | 'high';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.24 },
    uDamage: { value: 0 },
    uSaturation: { value: 0.9 },
    uLift: { value: new THREE.Vector3(0.0, 0.0, 0.01) },
    uTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uFade: { value: 0 },
    uContrast: { value: 1.1 },
    uShadowTint: { value: new THREE.Vector3(0.9, 0.985, 1.09) },
    uHighTint: { value: new THREE.Vector3(1.06, 1.0, 0.92) },
    uGrain: { value: 0.012 },
    /** the player's brightness setting: below 1 lifts the dark end, above 1 deepens it */
    uGamma: { value: 1 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uDamage;
    uniform float uSaturation; uniform vec3 uLift; uniform vec3 uTint; uniform float uFade;
    uniform float uContrast; uniform vec3 uShadowTint; uniform vec3 uHighTint; uniform float uGrain; uniform float uGamma;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = max(c.rgb, vec3(0.0));
      // filmic contrast around mid grey (linear HDR, before tone mapping)
      col = pow(col / 0.18 + 1e-5, vec3(uContrast)) * 0.18;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // split toning: cool shadows, warm highlights
      col *= mix(uShadowTint, uHighTint, smoothstep(0.03, 0.7, l));
      // vibrance: lift saturation of muted colours more than already-saturated ones
      float mx = max(col.r, max(col.g, col.b)), mn = min(col.r, min(col.g, col.b));
      float sat = (mx - mn) / (mx + 1e-4);
      col = mix(vec3(l), col, uSaturation + (1.0 - sat) * 0.12);
      col = col * uTint + uLift * (1.0 - col);
      col = pow(max(col, vec3(0.0)), vec3(uGamma));
      vec2 d = vUv - 0.5;
      float v = smoothstep(0.85, 0.2, length(d) * (1.0 + uVignette));
      col *= mix(1.0, v, 0.9);
      // damage pulse: red edges
      float edge = smoothstep(0.25, 0.75, length(d));
      col = mix(col, vec3(0.45,0.02,0.02), edge * uDamage * 0.85);
      // film grain
      col += (hash(vUv * 900.0 + uTime) - 0.5) * uGrain * (0.3 + l);
      col = mix(col, vec3(0.0), uFade);
      gl_FragColor = vec4(col, c.a);
    }`,
};

/**
 * Last step of the pixel-art picture, after tone mapping: each colour channel is cut to a few steps,
 * and a fixed 4x4 pattern decides which of the two nearest steps a pixel takes, so smooth gradients
 * (sky, fog, torchlight) become the banded, hatched ramps of old console art instead of flat stripes.
 */
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uLevels: { value: 40 },
    uDither: { value: 0.7 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uLevels; uniform float uDither;
    varying vec2 vUv;
    float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
    float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
    void main(){
      vec3 c = clamp(texture2D(tDiffuse, vUv).rgb, 0.0, 1.0);
      float b = bayer4(gl_FragCoord.xy) - 0.46875; // centred: the 16 pattern values average to zero
      c = floor(c * uLevels + 0.5 + b * uDither) / uLevels;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  finish: ShaderPass;
  quality: Quality = 'high';
  /** pixel-art strength; 'off' draws at the screen's own resolution */
  pixel: PixelLevel = 'off';
  /** picture height in game pixels (0 when the pixel look is off) */
  pixelLines = 0;
  /** screen pixels per game pixel (1 when the pixel look is off) */
  pixelScale = 1;
  /** size of the picture on the page in CSS pixels (world-to-screen projections use this) */
  viewW = window.innerWidth; viewH = window.innerHeight;
  sceneAO: SceneAOPass;
  private lastT = 0;
  private callbacks: ((dt: number, t: number) => void)[] = [];
  fps = 60;
  /** true = the game stands still (nothing updates) but the picture is still drawn; used by the play-test tool between commands */
  frozen = false;
  private fpsAcc = 0; private fpsFrames = 0;
  frameTimes: number[] = [];

  constructor(container: HTMLElement) {
    installAtmosphere();
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // soft image-based light so metal (swords, armor) reads as metal instead of black
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.id = 'game-canvas';

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.2, 1600);

    // the scene pass renders into its own multisampled target (anti-aliasing + depth for AO)
    this.composer = new EffectComposer(this.renderer);
    this.sceneAO = new SceneAOPass(this.scene, this.camera, window.innerWidth, window.innerHeight, 4);
    this.composer.addPass(this.sceneAO);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.34, 0.55, 1.25);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.finish = new ShaderPass(FinishShader);
    this.finish.enabled = false;
    this.composer.addPass(this.finish);

    window.addEventListener('resize', () => this.resize());
  }

  setQuality(q: Quality) { this.configure(q, this.pixel); }
  setPixel(p: PixelLevel) { this.configure(this.quality, p); }

  /** Quality decides what is drawn (shadows, bloom, occlusion); the pixel level decides how finely. */
  configure(q: Quality, pixel: PixelLevel) {
    this.quality = q;
    this.pixel = pixel;
    this.pixelLines = PIXEL_LINES[pixel];
    const px = this.pixelLines > 0;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.bloom.enabled = q !== 'low';
    // pixel art wants hard edges: no multisampling, the outline pass draws the edges instead
    this.sceneAO.setSamples(px ? 0 : q === 'high' ? 4 : q === 'medium' ? 2 : 0);
    this.sceneAO.aoEnabled = px ? q !== 'low' : q === 'high';
    this.sceneAO.setPixel(px);
    this.sceneAO.outline = px ? 1 : 0;
    this.finish.enabled = px;
    const fu = this.finish.uniforms as any;
    fu.uLevels.value = PIXEL_FINISH[pixel].levels || 255;
    fu.uDither.value = PIXEL_FINISH[pixel].dither;
    // film grain would make single game pixels flicker
    (this.grade.uniforms as any).uGrain.value = px ? 0 : 0.012;
    // glow spreads over fewer, bigger pixels
    this.bloom.strength = px ? 0.5 : 0.34;
    this.bloom.radius = px ? 0.42 : 0.55;
    this.bloom.threshold = px ? 1.05 : 1.25;
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const canvas = this.renderer.domElement;
    if (this.pixelLines > 0) {
      const l = pixelLayout(w, h, this.pixelLines, window.devicePixelRatio || 1);
      this.pixelScale = l.scale;
      this.viewW = l.cssW; this.viewH = l.cssH;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(l.bufW, l.bufH, false);
      // shown at an exact whole-number scale; the browser enlarges it without smoothing
      canvas.style.width = `${l.cssW}px`;
      canvas.style.height = `${l.cssH}px`;
      canvas.style.imageRendering = 'pixelated';
      this.camera.aspect = l.bufW / l.bufH;
      this.camera.updateProjectionMatrix();
      this.composer.setPixelRatio(1);
      this.composer.setSize(l.bufW, l.bufH);
      return;
    }
    const q = this.quality;
    this.pixelScale = 1;
    this.viewW = w; this.viewH = h;
    canvas.style.imageRendering = '';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q === 'high' ? 1.5 : q === 'medium' ? 1.1 : 0.85));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  onUpdate(cb: (dt: number, t: number) => void) { this.callbacks.push(cb); }

  start() {
    this.lastT = performance.now();
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      let dt = (now - this.lastT) / 1000;
      this.lastT = now;
      if (dt > 0.1) dt = 0.1;
      this.fpsAcc += dt; this.fpsFrames++;
      this.frameTimes.push(dt);
      if (this.frameTimes.length > 600) this.frameTimes.shift();
      if (this.fpsAcc > 0.5) { this.fps = this.fpsFrames / this.fpsAcc; this.fpsAcc = 0; this.fpsFrames = 0; }
      const t = now / 1000;
      if (!this.frozen) for (const cb of this.callbacks) cb(dt, t);
      (this.grade.uniforms as any).uTime.value = t % 100;
      this.composer.render(dt);
    };
    requestAnimationFrame(loop);
  }
}
