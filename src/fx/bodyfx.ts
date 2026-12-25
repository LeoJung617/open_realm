// Whole-body effects for creatures: the white blink of a landed hit and burning away to ash on
// death. Both work by swapping the materials of every solid mesh in the body, so they need nothing
// from the model builders and keep working when a model is redesigned.
import * as THREE from 'three';

/** A touch brighter than white: a crisp white silhouette with only a thin rim of glow, like a struck sprite on an old console. */
const FLASH = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.32, 1.32, 1.26) });

const ASH_HEAD = /* glsl */ `varying vec3 vAshPos;\n`;
const ASH_FRAG_HEAD = /* glsl */ `varying vec3 vAshPos; uniform float uAsh; uniform vec3 uAshGlow;\n`;
const ASH_CUT = /* glsl */ `
  // the body crumbles in small blocks that stay put on its surface
  float ashN = fract(sin(dot(floor(vAshPos * 11.0) + 0.5, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  if (ashN < uAsh) discard;
  float ashEdge = (1.0 - smoothstep(uAsh, uAsh + 0.16, ashN)) * step(0.001, uAsh);
`;

function makeAsh(glow: number): { mat: THREE.MeshStandardMaterial; amount: { value: number } } {
  const amount = { value: 0 };
  const glowU = { value: new THREE.Color(glow).multiplyScalar(3.2) };
  const mat = new THREE.MeshStandardMaterial({ color: 0x1b1716, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAsh = amount;
    shader.uniforms.uAshGlow = glowU;
    shader.vertexShader = ASH_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAshPos = position;');
    shader.fragmentShader = ASH_FRAG_HEAD + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + ASH_CUT)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += uAshGlow * ashEdge;');
  };
  mat.customProgramCacheKey = () => 'body-ash';
  return { mat, amount };
}

/** Two specks that carry the effect materials, so their shaders are built with the rest of the scene instead of on the first hit. */
export function bodyFxWarmup(): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  const ash = makeAsh(0xff6a1a).mat;
  for (const receive of [false, true]) for (const m of [FLASH, ash]) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.receiveShadow = receive;
    g.add(mesh);
  }
  return g;
}

type Skin = THREE.Material | THREE.Material[];

export class BodyFx {
  private root: THREE.Object3D;
  private solid: THREE.Mesh[] = [];
  private own: Skin[] = [];
  /** glows, auras and other see-through parts: left alone by the blink, put out when the body burns */
  private sheer: THREE.Object3D[] = [];
  private mode: 'own' | 'flash' | 'ash' = 'own';
  private ash: ReturnType<typeof makeAsh> | null = null;

  constructor(root: THREE.Object3D) { this.root = root; }

  private collect() {
    this.solid.length = 0; this.own.length = 0; this.sheer.length = 0;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) { if ((o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) this.sheer.push(o); return; }
      const first = Array.isArray(m.material) ? m.material[0] : m.material;
      if (!first) return;
      if (first.transparent || first.blending !== THREE.NormalBlending || first.depthWrite === false) { this.sheer.push(m); return; }
      this.solid.push(m); this.own.push(m.material);
    });
  }

  private restore() {
    for (let i = 0; i < this.solid.length; i++) this.solid[i].material = this.own[i];
  }

  /** Turns the whole body white (true) or gives it its own look back (false). Ignored once it is ash. */
  flash(on: boolean) {
    if (this.mode === 'ash' || (this.mode === 'flash') === on) return;
    if (on) { this.collect(); for (const m of this.solid) m.material = FLASH; this.mode = 'flash'; }
    else { this.restore(); this.mode = 'own'; }
  }

  /** Chars the body; `glow` is the colour of the burning edge. Follow with setAsh(0..1). */
  startAsh(glow: number) {
    if (this.mode === 'ash') return;
    if (this.mode === 'flash') this.restore();
    this.collect();
    this.ash = makeAsh(glow);
    for (const m of this.solid) m.material = this.ash.mat;
    for (const o of this.sheer) o.visible = false;
    this.mode = 'ash';
  }

  /** 0 = whole charred body, 1 = nothing left. */
  setAsh(k: number) {
    if (!this.ash) return;
    this.ash.amount.value = k;
    if (k > 0.45) for (const m of this.solid) m.castShadow = false;
  }

  get isAsh() { return this.mode === 'ash'; }

  dispose() { this.ash?.mat.dispose(); this.ash = null; }
}
