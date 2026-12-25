import * as THREE from 'three';
import { ATMOS } from './atmosphere';

const UP = new THREE.Vector3(0, 1, 0);

/** Sky dome, sun/moon lights, stars, fog — all driven by dayTime (0=midnight, 0.5=noon). */
export class SkySystem {
  sky: THREE.Mesh;
  sun = new THREE.DirectionalLight(0xffffff, 3);
  hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4030, 0.8);
  ambient = new THREE.AmbientLight(0x404a60, 0.15);
  stars: THREE.Points;
  moon: THREE.Mesh;
  fog: THREE.FogExp2;
  sunDir = new THREE.Vector3();
  /** direction to the light that casts shadows (sun by day, moon by night) */
  lightDir = new THREE.Vector3(0, 1, 0);
  private shadowExtent = 70;
  private shadowSize = 2048;
  /** 0..1, how dark it is (1 = full night) */
  night = 0;
  sunHeight = 0;
  private fogBase = 0.0021;
  extraFog = 0;
  overcast = 0;
  /** colour the region lays over fog and horizon (bog: sick green, heights: blue-grey, castle: violet) and how much (0..1) */
  regionTint = new THREE.Color(0, 0, 0);
  regionTintAmt = 0;
  /** 1 = underground: no sky light, black fog; only torches and the lantern light the place */
  indoor = 0;
  private skyU: any;
  private tmpA = new THREE.Color();
  private tmpB = new THREE.Color();
  private tmpV3 = new THREE.Vector3();
  private tmpC = new THREE.Color();
  private tmpC2 = new THREE.Color();
  private tmpC3 = new THREE.Color();
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private snapped = new THREE.Vector3();
  private horizon = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.skyU = {
      uTop: { value: new THREE.Color('#3f6fb0') },
      uHorizon: { value: new THREE.Color('#bcd2e2') },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color('#fff2d8') },
      uNight: { value: 0 },
      uOvercast: { value: 0 },
      uTime: { value: 0 },
      uGolden: { value: 0 },
      uScatter: { value: new THREE.Color(0, 0, 0) },
      uFogAmt: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyU,
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
        uniform float uNight; uniform float uOvercast; uniform float uTime; uniform float uGolden;
        uniform vec3 uScatter; uniform float uFogAmt;
        varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.07; a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float y = d.y;
          float t = pow(clamp(y, 0.0, 1.0), 0.55);
          vec3 col = mix(uHorizon, uTop, t);
          // below horizon: fade to horizon colour slightly darker
          if (y < 0.0) col = uHorizon * (0.92 + 0.08 * (1.0 + y));
          // sun glow and disc
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          float sunVis = smoothstep(-0.15, 0.05, uSunDir.y);
          // same in-scatter the fog uses, so far terrain melts into the sky at the horizon
          col += uScatter * pow(sd, 6.0) * mix(1.0, 0.45, t);
          col += uSunColor * pow(sd, 64.0) * 0.6 * sunVis;
          col = mix(col, uSunColor * 1.6, smoothstep(0.9993, 0.9997, sd) * sunVis * (1.0 - uOvercast));
          // clouds on a dome projection
          if (y > 0.0) {
            vec2 wind = vec2(uTime * 0.006, uTime * 0.002);
            vec2 cp = d.xz / (y + 0.12) * 1.3;
            float c = fbm(cp + wind);
            float cover = mix(0.56, 0.32, uOvercast);
            float dens = smoothstep(cover, cover + 0.22, c);
            // self-shadowing: brighter where the cloud thins out toward the sun, darker bellies
            vec2 sunStep = normalize(uSunDir.xz + vec2(1e-4)) * 0.09;
            float c2 = fbm(cp + wind + sunStep);
            float lit = clamp((c - c2) * 5.0 + 0.55, 0.0, 1.0);
            float rim = smoothstep(cover, cover + 0.06, c) * (1.0 - smoothstep(cover + 0.06, cover + 0.24, c));
            vec3 sunLit = mix(vec3(1.0, 0.98, 0.95), uSunColor * 1.15, uGolden * 0.8);
            vec3 belly = mix(uHorizon * 0.74, vec3(0.52, 0.58, 0.7), 0.35);
            vec3 cloudCol = mix(belly, sunLit, lit);
            cloudCol += uSunColor * pow(sd, 8.0) * rim * 1.3 * sunVis; // silver lining near the sun
            cloudCol = mix(cloudCol, uHorizon * 0.95, uOvercast * 0.45);
            cloudCol = mix(cloudCol, vec3(0.06, 0.08, 0.13), uNight * 0.92);
            float fadeH = smoothstep(0.0, 0.15, y);
            col = mix(col, cloudCol, dens * 0.9 * fadeH);
            // thin high cirrus streaks
            float ci = fbm(vec2(cp.x * 0.35, cp.y * 1.6) * 1.5 + wind * 2.0 + 13.0);
            float cir = smoothstep(0.56, 0.82, ci) * 0.28 * (1.0 - uNight * 0.85) * fadeH * (1.0 - uOvercast);
            col = mix(col, sunLit, cir * (1.0 - dens));
          }
          // thick fog (bog, weather) swallows the lower sky too, so fogged hills never look brighter than the sky
          col = mix(col, uHorizon + uScatter * pow(sd, 6.0), uFogAmt * (1.0 - smoothstep(-0.05, 0.8, y)));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    scene.add(this.sun, this.sun.target, this.hemi, this.ambient);

    // stars
    const n = 2200;
    const p = new Float32Array(n * 3);
    const s = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      p[i * 3] = r * Math.cos(th) * 1500; p[i * 3 + 1] = Math.abs(u) * 1500; p[i * 3 + 2] = r * Math.sin(th) * 1500;
      s[i] = Math.random();
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    sg.setAttribute('seed', new THREE.BufferAttribute(s, 1));
    const sm = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: `attribute float seed; varying float vS; uniform float uTime;
        void main(){ vS = seed; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = (1.0 + seed*2.2) * (0.75 + 0.25*sin(uTime*2.0 + seed*50.0)); }`,
      fragmentShader: `uniform float uOpacity; varying float vS;
        void main(){ vec2 c = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(c));
        gl_FragColor = vec4(mix(vec3(0.8,0.85,1.0), vec3(1.0,0.9,0.75), vS), a*uOpacity*(0.5+vS*0.5)); }`,
      transparent: true, depthWrite: false, fog: false,
    });
    this.stars = new THREE.Points(sg, sm);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -9;
    scene.add(this.stars);

    // moon
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 16), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false, transparent: true }));
    this.moon.renderOrder = -8;
    scene.add(this.moon);

    this.fog = new THREE.FogExp2(0x9fb4c8, this.fogBase);
    scene.fog = this.fog;
  }

  /** dayTime 0..1, center: point the shadow camera follows */
  update(dayTime: number, center: THREE.Vector3, t: number, exposureCb?: (e: number) => void) {
    const theta = (dayTime - 0.25) * Math.PI * 2;
    this.sunDir.set(Math.cos(theta) * 0.75, Math.sin(theta), -0.42).normalize();
    this.sunHeight = this.sunDir.y;
    const sh = this.sunHeight;
    const day = THREE.MathUtils.smoothstep(sh, -0.12, 0.18);
    this.night = 1 - day;
    const golden = THREE.MathUtils.smoothstep(sh, -0.1, 0.05) * (1 - THREE.MathUtils.smoothstep(sh, 0.12, 0.38));

    // Sky shader colours. The world is under a curse: skies are steel grey-blue, never postcard blue;
    // dusk burns blood orange; night is deep blue with a cold moon.
    const oc = this.overcast;
    const topDay = this.tmpA.set('#3c5676').lerp(this.tmpB.set('#555d66'), oc);
    this.skyU.uTop.value.copy(topDay).lerp(this.tmpB.set('#3f4a78'), golden).lerp(this.tmpB.set('#04070f'), this.night);
    this.skyU.uSunDir.value.copy(this.sunDir);
    this.skyU.uSunColor.value.set('#f6e6c8').lerp(this.tmpB.set('#ff7a3a'), golden);
    this.skyU.uNight.value = this.night;
    this.skyU.uOvercast.value = Math.min(1, 0.22 + oc * 0.78); // some cloud always hangs over the realm
    this.skyU.uTime.value = t;
    this.skyU.uGolden.value = golden;

    // Light: sun by day, moon by night
    const moonDir = this.tmpV3.copy(this.sunDir).negate();
    if (moonDir.y < 0.25) moonDir.y = 0.25;
    moonDir.normalize();
    const lightDir = day > 0.02 ? this.sunDir : moonDir;
    this.lightDir.copy(lightDir);
    // snap the shadow camera to whole texels so shadows don't shimmer while moving
    const right = this.tmpV.crossVectors(UP, lightDir).normalize();
    const up = this.tmpV2.crossVectors(lightDir, right);
    const texel = (2 * this.shadowExtent) / this.shadowSize;
    const cr = Math.round(center.dot(right) / texel) * texel;
    const cu = Math.round(center.dot(up) / texel) * texel;
    const cf = center.dot(lightDir);
    this.snapped.copy(right).multiplyScalar(cr).addScaledVector(up, cu).addScaledVector(lightDir, cf);
    this.sun.position.copy(this.snapped).addScaledVector(lightDir, 180);
    this.sun.target.position.copy(this.snapped);
    const sunCol = this.tmpC.set('#f4e4c9').lerp(this.tmpB.set('#ff8a48'), golden);
    this.sun.color.copy(sunCol).lerp(this.tmpB.set('#8aa2ff'), this.night);
    const dim = 1 - oc * 0.55;
    const out = 1 - this.indoor;
    this.sun.intensity = ((day * (0.55 + 2.1 * THREE.MathUtils.smoothstep(sh, 0.0, 0.5)) * dim) + this.night * 0.95) * out;

    // Sky fill light: cold from above, earth-dark from below. Underground only a faint cold fill is
    // left, the floor under which nothing ever goes fully black.
    this.hemi.color.set('#a7b6ca').lerp(this.tmpB.set('#ffab7c'), golden * 0.5).lerp(this.tmpB.set('#3d5290'), this.night).lerp(this.tmpB.set('#5a6388'), this.indoor);
    this.hemi.groundColor.set('#3d362b').lerp(this.tmpB.set('#1c1c28'), this.night).lerp(this.tmpB.set('#191922'), this.indoor);
    this.hemi.intensity = (0.5 + day * 0.32 + this.night * 0.2) * out + this.indoor * 0.62;
    this.ambient.intensity = (0.12 + this.night * 0.32) * out + this.indoor * 0.42;

    // Horizon / fog colour, then the region's own haze on top
    const dayH = this.tmpA.set('#8fa0aa').lerp(this.tmpB.set('#6d7477'), oc);
    this.horizon.copy(dayH).lerp(this.tmpB.set('#d98a5c'), golden * (1 - oc * 0.6)).lerp(this.tmpB.set('#0b1120'), this.night);
    if (this.regionTintAmt > 0) {
      // the tint keeps its hue but follows the time of day in brightness
      const lum = 0.35 + 0.65 * day;
      this.horizon.lerp(this.tmpB.copy(this.regionTint).multiplyScalar(lum), this.regionTintAmt);
    }
    this.fog.color.copy(this.horizon).lerp(this.tmpB.set('#030305'), this.indoor);
    this.skyU.uHorizon.value.copy(this.horizon);
    this.fog.density = (this.fogBase * (1 + this.night * 0.3) + this.extraFog) * out + this.indoor * 0.017;
    // atmosphere in-scatter: warm glow toward a low sun, faint cool glow toward the moon
    ATMOS.sunDir.x = lightDir.x; ATMOS.sunDir.y = lightDir.y; ATMOS.sunDir.z = lightDir.z;
    const scat = this.tmpC2.copy(sunCol).multiplyScalar((0.26 + golden * 0.55) * day * (1 - oc * 0.75));
    scat.lerp(this.tmpC3.set('#34447a'), this.night * 0.6);
    scat.multiplyScalar((1 - this.night * 0.6) * out);
    ATMOS.sunColor.r = scat.r; ATMOS.sunColor.g = scat.g; ATMOS.sunColor.b = scat.b;
    this.skyU.uScatter.value.copy(scat);
    this.skyU.uFogAmt.value = THREE.MathUtils.clamp(this.extraFog / 0.0045, 0, 1) * 0.92;

    // stars and moon
    const open = this.indoor < 0.5;
    (this.stars.material as THREE.ShaderMaterial).uniforms.uOpacity.value = this.night * (1 - oc);
    (this.stars.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    this.stars.position.copy(center);
    this.moon.position.copy(center).addScaledVector(moonDir, 1300);
    (this.moon.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(this.night * 1.2, 0, 1) * (1 - oc * 0.8);
    this.sky.position.copy(center);
    this.sky.visible = open; this.stars.visible = open; this.moon.visible = open;

    // exposure: a touch under neutral by day (grim, not sunny), lifted at night and underground so
    // the dark stays readable
    exposureCb?.((0.84 + day * 0.1 + this.night * 0.5) * out + this.indoor * 1.2);
  }

  get horizonColor() { return this.horizon; }
  get zenithColor(): THREE.Color { return this.skyU.uTop.value; }

  /** Shadow map resolution and coverage per quality level. */
  setShadowQuality(q: 'low' | 'medium' | 'high') {
    const size = q === 'high' ? 4096 : 2048;
    const ext = q === 'high' ? 80 : 60;
    this.shadowExtent = ext;
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
    sc.updateProjectionMatrix();
    if (size !== this.shadowSize) {
      this.shadowSize = size;
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }
}
