import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { installAtmosphere } from '../world/atmosphere';
import { SceneAOPass } from './scenepass';

export type Quality = 'low' | 'medium' | 'high';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.32 },
    uDamage: { value: 0 },
    uSaturation: { value: 1.04 },
    uLift: { value: new THREE.Vector3(0.0, 0.0, 0.01) },
    uTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uFade: { value: 0 },
    uContrast: { value: 1.06 },
    uShadowTint: { value: new THREE.Vector3(0.95, 0.99, 1.07) },
    uHighTint: { value: new THREE.Vector3(1.05, 1.0, 0.94) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uDamage;
    uniform float uSaturation; uniform vec3 uLift; uniform vec3 uTint; uniform float uFade;
    uniform float uContrast; uniform vec3 uShadowTint; uniform vec3 uHighTint;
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
      vec2 d = vUv - 0.5;
      float v = smoothstep(0.85, 0.2, length(d) * (1.0 + uVignette));
      col *= mix(1.0, v, 0.9);
      // damage pulse: red edges
      float edge = smoothstep(0.25, 0.75, length(d));
      col = mix(col, vec3(0.45,0.02,0.02), edge * uDamage * 0.85);
      // film grain
      col += (hash(vUv * 900.0 + uTime) - 0.5) * 0.012 * (0.3 + l);
      col = mix(col, vec3(0.0), uFade);
      gl_FragColor = vec4(col, c.a);
    }`,
};

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  quality: Quality = 'high';
  sceneAO: SceneAOPass;
  private lastT = 0;
  private callbacks: ((dt: number, t: number) => void)[] = [];
  fps = 60;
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

    window.addEventListener('resize', () => this.resize());
  }

  setQuality(q: Quality) {
    this.quality = q;
    const pr = Math.min(window.devicePixelRatio, q === 'high' ? 1.5 : q === 'medium' ? 1.1 : 0.85);
    this.renderer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = q !== 'low';
    this.bloom.enabled = q !== 'low';
    this.sceneAO.setSamples(q === 'high' ? 4 : q === 'medium' ? 2 : 0);
    this.sceneAO.aoEnabled = q === 'high';
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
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
      for (const cb of this.callbacks) cb(dt, t);
      (this.grade.uniforms as any).uTime.value = t % 100;
      this.composer.render(dt);
    };
    requestAnimationFrame(loop);
  }
}
