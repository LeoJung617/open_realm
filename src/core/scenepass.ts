// Scene pass with screen-space ambient occlusion.
// Renders the scene into its own (optionally multisampled) target with a depth texture, computes
// AO at half resolution from depth alone (normals rebuilt from neighbouring depths, so no second
// geometry pass), blurs it with depth-aware weights, and writes colour × AO into the composer's
// read buffer — the drop-in place of a RenderPass.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const QUAD_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH_FN = /* glsl */ `
uniform sampler2D tDepth; uniform float uNear; uniform float uFar; uniform mat4 uProjInv;
float viewZ(float d) { return (uNear * uFar) / ((uFar - uNear) * d - uFar); }
vec3 viewPos(vec2 uv, float d) { vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
`;

const AO_FRAG = /* glsl */ `
${DEPTH_FN}
uniform mat4 uProj; uniform vec2 uTexel; uniform float uRadius; uniform float uPower;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 0.99999) { gl_FragColor = vec4(1.0, 1e4, 0.0, 1.0); return; }
  vec3 P = viewPos(vUv, d0);
  vec3 Pr = viewPos(vUv + vec2(uTexel.x, 0.0), texture2D(tDepth, vUv + vec2(uTexel.x, 0.0)).x);
  vec3 Pl = viewPos(vUv - vec2(uTexel.x, 0.0), texture2D(tDepth, vUv - vec2(uTexel.x, 0.0)).x);
  vec3 Pu = viewPos(vUv + vec2(0.0, uTexel.y), texture2D(tDepth, vUv + vec2(0.0, uTexel.y)).x);
  vec3 Pd = viewPos(vUv - vec2(0.0, uTexel.y), texture2D(tDepth, vUv - vec2(0.0, uTexel.y)).x);
  vec3 dx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl;
  vec3 dy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
  vec3 N = normalize(cross(dx, dy));
  float dist = -P.z;
  float radius = uRadius * (0.7 + 0.3 * smoothstep(5.0, 40.0, dist));
  vec3 T = normalize(cross(abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), N));
  vec3 B = cross(N, T);
  float rot = hash(gl_FragCoord.xy) * 6.2831853;
  float occ = 0.0;
  const int SAMPLES = 12;
  for (int i = 0; i < SAMPLES; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / float(SAMPLES));
    float a = fi * 2.3999632 + rot;
    vec3 h = vec3(cos(a) * r, sin(a) * r, sqrt(max(0.0, 1.0 - r * r)));
    float len = radius * mix(0.25, 1.0, fract(fi * 0.618034 + rot * 0.159));
    vec3 S = P + (T * h.x + B * h.y + N * h.z) * len;
    vec4 sp = uProj * vec4(S, 1.0);
    vec2 suv = sp.xy / sp.w * 0.5 + 0.5;
    if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) continue;
    float sz = viewZ(texture2D(tDepth, suv).x);
    float range = smoothstep(0.0, 1.0, radius / max(abs(P.z - sz), 1e-3));
    occ += step(S.z + 0.025 * len + 0.01, sz) * range;
  }
  float ao = 1.0 - occ / float(SAMPLES);
  ao = pow(clamp(ao, 0.0, 1.0), uPower);
  ao = mix(ao, 1.0, smoothstep(30.0, 80.0, dist)); // gone before dense fog, so fogged bases don't get dark halos
  gl_FragColor = vec4(ao, dist, 0.0, 1.0); // linear distance keeps half-float precision for the blur
}
`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tAO; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tAO, vUv);
  float z0 = c.y;
  float sum = c.x * 0.2270270, wsum = 0.2270270;
  float W[4]; W[0] = 0.1945946; W[1] = 0.1216216; W[2] = 0.0540540; W[3] = 0.0162162;
  for (int i = 1; i <= 4; i++) {
    for (int s = -1; s <= 1; s += 2) {
      vec4 t = texture2D(tAO, vUv + uDir * float(i * s));
      float w = W[i - 1] * (1.0 - smoothstep(0.0, 0.08 * z0 + 0.1, abs(t.y - z0)));
      sum += t.x * w; wsum += w;
    }
  }
  gl_FragColor = vec4(sum / wsum, c.y, 0.0, 1.0);
}
`;

const COMP_FRAG = /* glsl */ `
uniform sampler2D tColor; uniform sampler2D tAO; uniform float uStrength; uniform float uUseAO;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tColor, vUv);
  float ao = uUseAO > 0.5 ? texture2D(tAO, vUv).x : 1.0;
  // occlusion darkens shadows and mid-tones more than sunlit highlights
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float k = mix(1.0, ao, uStrength * (1.0 - 0.45 * smoothstep(0.4, 2.0, l)));
  gl_FragColor = vec4(c.rgb * k, c.a);
}
`;

export class SceneAOPass extends Pass {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sceneRT: THREE.WebGLRenderTarget;
  aoEnabled = true;
  private aoRT: THREE.WebGLRenderTarget;
  private blurRT: THREE.WebGLRenderTarget;
  private aoQuad: FullScreenQuad;
  private blurQuad: FullScreenQuad;
  private compQuad: FullScreenQuad;
  private aoMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, width: number, height: number, samples = 4) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this.sceneRT = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples });
    this.sceneRT.depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
    const half = { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter } as const;
    this.aoRT = new THREE.WebGLRenderTarget(Math.max(1, width >> 1), Math.max(1, height >> 1), half);
    this.blurRT = new THREE.WebGLRenderTarget(Math.max(1, width >> 1), Math.max(1, height >> 1), half);
    const common = { depthTest: false, depthWrite: false, vertexShader: QUAD_VERT };
    this.aoMat = new THREE.ShaderMaterial({
      ...common,
      uniforms: {
        tDepth: { value: this.sceneRT.depthTexture }, uNear: { value: 0.2 }, uFar: { value: 1600 },
        uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() },
        uTexel: { value: new THREE.Vector2() }, uRadius: { value: 0.9 }, uPower: { value: 1.6 },
      },
      fragmentShader: AO_FRAG,
    });
    this.blurMat = new THREE.ShaderMaterial({
      ...common,
      uniforms: { tAO: { value: null }, uDir: { value: new THREE.Vector2() } },
      fragmentShader: BLUR_FRAG,
    });
    this.compMat = new THREE.ShaderMaterial({
      ...common,
      uniforms: { tColor: { value: this.sceneRT.texture }, tAO: { value: this.aoRT.texture }, uStrength: { value: 0.75 }, uUseAO: { value: 1 } },
      fragmentShader: COMP_FRAG,
    });
    this.aoQuad = new FullScreenQuad(this.aoMat);
    this.blurQuad = new FullScreenQuad(this.blurMat);
    this.compQuad = new FullScreenQuad(this.compMat);
  }

  setSamples(n: number): void {
    if (this.sceneRT.samples !== n) { this.sceneRT.samples = n; this.sceneRT.dispose(); }
  }

  setSize(width: number, height: number): void {
    this.sceneRT.setSize(width, height);
    this.aoRT.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    this.blurRT.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  }

  render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const cam = this.camera;
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(this.scene, cam);

    const useAO = this.aoEnabled;
    if (useAO) {
      const au = this.aoMat.uniforms;
      au.uNear.value = cam.near; au.uFar.value = cam.far;
      au.uProj.value.copy(cam.projectionMatrix);
      au.uProjInv.value.copy(cam.projectionMatrixInverse);
      au.uTexel.value.set(1 / this.aoRT.width, 1 / this.aoRT.height);
      renderer.setRenderTarget(this.aoRT);
      this.aoQuad.render(renderer);
      const bu = this.blurMat.uniforms;
      bu.tAO.value = this.aoRT.texture; bu.uDir.value.set(1 / this.aoRT.width, 0);
      renderer.setRenderTarget(this.blurRT);
      this.blurQuad.render(renderer);
      bu.tAO.value = this.blurRT.texture; bu.uDir.value.set(0, 1 / this.aoRT.height);
      renderer.setRenderTarget(this.aoRT);
      this.blurQuad.render(renderer);
    }
    this.compMat.uniforms.uUseAO.value = useAO ? 1 : 0;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    this.compQuad.render(renderer);
  }

  dispose(): void {
    this.sceneRT.dispose(); this.aoRT.dispose(); this.blurRT.dispose();
    this.aoMat.dispose(); this.blurMat.dispose(); this.compMat.dispose();
    this.aoQuad.dispose(); this.blurQuad.dispose(); this.compQuad.dispose();
  }
}
