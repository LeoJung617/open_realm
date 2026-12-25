import * as THREE from 'three';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; size1: number; r: number; g: number; b: number; drag: number; grav: number; alive: boolean; a: number }

/** Pooled point-sprite particle system. One draw call per blending mode. */
export class ParticleSystem {
  points: THREE.Points;
  private ps: P[] = [];
  private geo: THREE.BufferGeometry;
  private pos: Float32Array; private col: Float32Array; private siz: Float32Array; private alp: Float32Array;
  private next = 0;
  private additive: boolean;
  constructor(max: number, additive: boolean, soft = true) {
    this.additive = additive;
    for (let i = 0; i < max; i++) this.ps.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 1, size1: 1, r: 1, g: 1, b: 1, drag: 0, grav: 0, alive: false, a: 1 });
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.siz = new Float32Array(max); this.alp = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('palpha', new THREE.BufferAttribute(this.alp, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uHard: { value: 0 } },
      vertexShader: `attribute vec3 pcolor; attribute float psize; attribute float palpha; varying vec3 vC; varying float vA; uniform float uScale;
        void main(){ vC = pcolor; vA = palpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = psize * uScale / max(0.5, -mv.z); }`,
      fragmentShader: `varying vec3 vC; varying float vA; uniform float uHard;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); float a = ${soft ? 'smoothstep(0.5, 0.0, d)' : '1.0 - step(0.45, d)'};
        // pixel-art look. Lights: a small diamond of whole pixels with a brighter core. Smoke and dust: a disc
        // of whole pixels that thins out through a fixed 4x4 pattern instead of fading smoothly.
        if (uHard > 1.5) {
          vec2 q = floor(gl_FragCoord.xy);
          float b = fract(dot(floor(q * 0.5), vec2(0.5, 0.75)) + 0.0) * 0.5 + fract(q.x * 0.5 + q.y * q.y * 0.75) * 0.5;
          if ((1.0 - d * 2.0) * vA * 1.5 < b + 0.08) discard;
          gl_FragColor = vec4(vC, 1.0); return;
        }
        if (uHard > 0.5) { d = abs(c.x) + abs(c.y); a = d < 0.26 ? 1.0 : 0.5; }
        if (d > 0.5) discard;
        gl_FragColor = vec4(vC, a * vA); }`,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Point size follows the picture height (in drawn pixels); `hard` switches to whole-pixel shapes. */
  setView(heightPx: number, hard: boolean) {
    const u = (this.points.material as THREE.ShaderMaterial).uniforms;
    u.uScale.value = heightPx * (hard ? 0.83 : 0.556);
    u.uHard.value = hard ? (this.additive ? 1 : 2) : 0;
  }

  emit(o: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life: number; size: number; size1?: number; color: THREE.Color | number; drag?: number; grav?: number; spread?: number; vspread?: number; alpha?: number }) {
    const p = this.ps[this.next];
    this.next = (this.next + 1) % this.ps.length;
    const s = o.spread ?? 0, vs = o.vspread ?? s;
    p.x = o.x; p.y = o.y; p.z = o.z;
    p.vx = (o.vx ?? 0) + (Math.random() - 0.5) * s; p.vy = (o.vy ?? 0) + (Math.random() - 0.5) * vs; p.vz = (o.vz ?? 0) + (Math.random() - 0.5) * s;
    p.life = 0; p.max = o.life * (0.75 + Math.random() * 0.5); p.size = o.size; p.size1 = o.size1 ?? o.size * 0.2;
    const c = typeof o.color === 'number' ? tmpC.setHex(o.color) : o.color;
    p.r = c.r; p.g = c.g; p.b = c.b; p.drag = o.drag ?? 0; p.grav = o.grav ?? 0; p.alive = true; p.a = o.alpha ?? 1;
  }

  update(dt: number) {
    const n = this.ps.length;
    for (let i = 0; i < n; i++) {
      const p = this.ps[i];
      if (!p.alive) { this.alp[i] = 0; this.siz[i] = 0; continue; }
      p.life += dt;
      if (p.life >= p.max) { p.alive = false; this.alp[i] = 0; this.siz[i] = 0; continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.grav * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.life / p.max;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.r; this.col[i * 3 + 1] = p.g; this.col[i * 3 + 2] = p.b;
      this.siz[i] = p.size + (p.size1 - p.size) * t;
      this.alp[i] = (t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9) * p.a;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.pcolor as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.psize as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.palpha as THREE.BufferAttribute).needsUpdate = true;
  }
}
const tmpC = new THREE.Color();

/** High-level effects built on two particle systems. */
export class FX {
  glow = new ParticleSystem(5000, true);
  smoke = new ParticleSystem(1500, false);
  group = new THREE.Group();
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private fireflies: THREE.Points;
  private ffU = { uTime: { value: 0 }, uOpacity: { value: 0 } };

  constructor() {
    this.group.add(this.glow.points, this.smoke.points);
    // rain streaks around the camera
    const N = 2400;
    this.rainPos = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) {
      const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60;
      this.rainPos.set([x, y, z, x + 0.08, y - 0.9, z + 0.03], i * 6);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x9fb2c8, transparent: true, opacity: 0, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.group.add(this.rain);
    // fireflies (night meadows / bog)
    const F = 500;
    const fp = new Float32Array(F * 3);
    for (let i = 0; i < F; i++) { fp[i * 3] = (Math.random() - 0.5) * 80; fp[i * 3 + 1] = Math.random() * 3 + 0.3; fp[i * 3 + 2] = (Math.random() - 0.5) * 80; }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.fireflies = new THREE.Points(fg, new THREE.ShaderMaterial({
      uniforms: this.ffU,
      vertexShader: `uniform float uTime; varying float vB;
        void main(){ vec3 p = position; float s = float(gl_VertexID);
        p.x += sin(uTime*0.4 + s)*1.5; p.y += sin(uTime*0.9 + s*1.7)*0.4; p.z += cos(uTime*0.3 + s*0.7)*1.5;
        vB = 0.5 + 0.5*sin(uTime*2.5 + s*3.1);
        vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = 90.0 / max(1.0, -mv.z); }`,
      fragmentShader: `uniform float uOpacity; varying float vB; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard;
        gl_FragColor = vec4(vec3(1.0,0.9,0.4)*1.6, smoothstep(0.5,0.0,d)*vB*uOpacity); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.fireflies.frustumCulled = false;
    this.group.add(this.fireflies);
  }

  // --- effects ---
  fire(x: number, y: number, z: number, intensity = 1) {
    if (Math.random() < 0.9 * intensity) this.glow.emit({ x: x + (Math.random() - 0.5) * 0.4, y, z: z + (Math.random() - 0.5) * 0.4, vy: 1.6, spread: 0.5, vspread: 0.6, life: 0.7, size: 0.55 * intensity, size1: 0.05, color: Math.random() < 0.5 ? 0xff7a1a : 0xffb547, drag: 1.5 });
    if (Math.random() < 0.15 * intensity) this.glow.emit({ x, y: y + 0.5, z, vy: 2.5, spread: 1.2, life: 1.6, size: 0.07, size1: 0.02, color: 0xffa040, drag: 0.5 });
    // pale wood smoke by day (reads against the sky), dim blue-grey at night (no glowing puffs)
    if (Math.random() < 0.18 * intensity) this.smoke.emit({ x, y: y + 0.8, z, vy: 1.2, spread: 0.4, life: 2.8, size: 0.6, size1: 2.6, color: this.night > 0.5 ? 0x34363c : 0xa8a29a, drag: 0.6, alpha: 0.4 });
  }
  burst(x: number, y: number, z: number, color: number, n = 20, speed = 4, size = 0.25, life = 0.5, grav = 0) {
    for (let i = 0; i < n; i++) this.glow.emit({ x, y, z, spread: speed * 2, vspread: speed * 2, life, size, size1: 0.02, color, drag: 3, grav });
  }
  sparks(x: number, y: number, z: number, n = 12) {
    for (let i = 0; i < n; i++) this.glow.emit({ x, y, z, spread: 7, vspread: 6, vy: 2, life: 0.35, size: 0.08, size1: 0.02, color: 0xffd27a, drag: 2, grav: 9 });
  }
  blood(x: number, y: number, z: number, n = 10, color = 0x6a0a0a) {
    for (let i = 0; i < n; i++) this.smoke.emit({ x, y, z, spread: 4, vspread: 3, vy: 1.5, life: 0.5, size: 0.14, size1: 0.05, color, drag: 1, grav: 12 });
  }
  dust(x: number, y: number, z: number, n = 8) {
    for (let i = 0; i < n; i++) this.smoke.emit({ x, y: y + 0.1, z, spread: 3, vspread: 0.6, vy: 0.4, life: 0.9, size: 0.3, size1: 1.0, color: 0x8a7a62, drag: 2 });
  }
  trail(x: number, y: number, z: number, color: number, size = 0.35) {
    this.glow.emit({ x, y, z, spread: 0.4, life: 0.35, size, size1: 0.02, color, drag: 2 });
  }
  heal(x: number, y: number, z: number) {
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.9;
      this.glow.emit({ x: x + Math.cos(a) * r, y: y + Math.random() * 0.5, z: z + Math.sin(a) * r, vy: 1.6 + Math.random(), life: 1.0, size: 0.18, size1: 0.02, color: Math.random() < 0.5 ? 0x9cffb0 : 0xfff3a0, drag: 0.8 });
    }
  }
  ring(x: number, y: number, z: number, color: number, radius: number, n = 60) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.glow.emit({ x, y: y + 0.3, z, vx: Math.cos(a) * radius * 2.2, vz: Math.sin(a) * radius * 2.2, vy: 0.4, life: 0.45, size: 0.4, size1: 0.05, color, drag: 2.5 });
    }
  }
  /** Flakes of ash drifting up from a burning body, with a few live embers of the given colour. */
  ash(x: number, y: number, z: number, n = 4, ember = 0xff7a2a) {
    for (let i = 0; i < n; i++) this.smoke.emit({ x, y, z, spread: 1.1, vspread: 0.7, vy: 1.0, life: 1.4, size: 0.13, size1: 0.04, color: Math.random() < 0.5 ? 0x191716 : 0x3b3734, drag: 1.1, grav: -0.5, alpha: 0.95 });
    if (Math.random() < 0.7) this.glow.emit({ x, y, z, spread: 0.9, vspread: 0.6, vy: 1.7, life: 1.0, size: 0.075, size1: 0.02, color: ember, drag: 0.7, grav: -0.3 });
  }
  /** A short star of bright shards: the mark of a critical hit. */
  crit(x: number, y: number, z: number) {
    for (let i = 0; i < 14; i++) this.glow.emit({ x, y, z, spread: 13, vspread: 11, life: 0.22, size: 0.16, size1: 0.03, color: i % 3 ? 0xfff3c4 : 0xffb347, drag: 5 });
  }
  setView(heightPx: number, hard: boolean) { this.glow.setView(heightPx, hard); this.smoke.setView(heightPx, hard); }
  hollowWisp(x: number, y: number, z: number) {
    this.glow.emit({ x: x + (Math.random() - 0.5) * 0.8, y: y + Math.random(), z: z + (Math.random() - 0.5) * 0.8, vy: 0.8, spread: 0.3, life: 1.2, size: 0.18, size1: 0.02, color: Math.random() < 0.5 ? 0x9a4dff : 0x4a1a8a, drag: 0.5 });
  }

  private night = 0;
  update(dt: number, t: number, cam: THREE.Vector3, rain: number, night: number, fireflyZone: number) {
    this.night = night;
    this.glow.update(dt); this.smoke.update(dt);
    // rain
    const rm = this.rain.material as THREE.LineBasicMaterial;
    rm.opacity = rain * 0.45;
    this.rain.visible = rain > 0.02;
    if (this.rain.visible) {
      const a = this.rainPos;
      const fall = 22 * dt;
      for (let i = 0; i < a.length; i += 6) {
        a[i + 1] -= fall; a[i + 4] -= fall;
        if (a[i + 1] < -2) {
          const x = (Math.random() - 0.5) * 60, z = (Math.random() - 0.5) * 60, y = 25 + Math.random() * 5;
          a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = x + 0.08; a[i + 4] = y - 0.9; a[i + 5] = z + 0.03;
        }
      }
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.rain.position.set(cam.x, cam.y - 10, cam.z);
    }
    this.ffU.uTime.value = t;
    this.ffU.uOpacity.value = night * fireflyZone * (1 - rain);
    this.fireflies.position.set(Math.round(cam.x / 40) * 40, 0, Math.round(cam.z / 40) * 40);
    this.fireflies.position.y = 0;
  }
}
