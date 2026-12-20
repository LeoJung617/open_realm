import * as THREE from 'three';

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
  /** 0..1, how dark it is (1 = full night) */
  night = 0;
  sunHeight = 0;
  private fogBase = 0.0016;
  extraFog = 0;
  overcast = 0;
  private skyU: any;
  private tmpC = new THREE.Color();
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
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyU,
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
        uniform float uNight; uniform float uOvercast; uniform float uTime; uniform float uGolden;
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
          col += uSunColor * pow(sd, 6.0) * 0.35 * sunVis * (1.0 - uOvercast*0.7);
          col += uSunColor * pow(sd, 64.0) * 0.6 * sunVis;
          col = mix(col, uSunColor * 1.6, smoothstep(0.9993, 0.9997, sd) * sunVis * (1.0 - uOvercast));
          // clouds on a dome projection
          if (y > 0.0) {
            vec2 cp = d.xz / (y + 0.12) * 1.3 + vec2(uTime * 0.006, uTime * 0.002);
            float c = fbm(cp);
            float cover = mix(0.56, 0.32, uOvercast);
            float cl = smoothstep(cover, cover + 0.25, c) * smoothstep(0.0, 0.15, y);
            vec3 cloudLit = mix(vec3(1.0, 0.98, 0.95), uSunColor * 1.1, uGolden * 0.7);
            vec3 cloudCol = mix(cloudLit, uHorizon * 0.9, 0.35 + uOvercast * 0.4);
            cloudCol = mix(cloudCol, vec3(0.06, 0.08, 0.13), uNight * 0.92);
            col = mix(col, cloudCol, cl * 0.85);
          }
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
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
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

    // Sky shader colours (art-directed palette)
    const topDay = new THREE.Color('#3b6cb4').lerp(new THREE.Color('#6d7a88'), this.overcast);
    const topGold = new THREE.Color('#4a5f9a');
    const topNight = new THREE.Color('#050913');
    this.skyU.uTop.value.copy(topDay).lerp(topGold, golden).lerp(topNight, this.night);
    this.skyU.uSunDir.value.copy(this.sunDir);
    this.skyU.uSunColor.value.set('#fff0d0').lerp(new THREE.Color('#ff8a40'), golden);
    this.skyU.uNight.value = this.night;
    this.skyU.uOvercast.value = this.overcast;
    this.skyU.uTime.value = t;
    this.skyU.uGolden.value = golden;

    // Light: sun by day, moon by night
    const moonDir = this.sunDir.clone().negate();
    if (moonDir.y < 0.25) moonDir.y = 0.25;
    moonDir.normalize();
    const lightDir = day > 0.02 ? this.sunDir : moonDir;
    this.sun.position.copy(center).addScaledVector(lightDir, 180);
    this.sun.target.position.copy(center);
    const sunCol = this.tmpC.set('#fff1dd').lerp(new THREE.Color('#ff9a52'), golden);
    const moonCol = new THREE.Color('#8ea6ff');
    this.sun.color.copy(sunCol).lerp(moonCol, this.night);
    const dim = 1 - this.overcast * 0.55;
    this.sun.intensity = (day * (0.6 + 2.6 * THREE.MathUtils.smoothstep(sh, 0.0, 0.5)) * dim) + this.night * 0.75;

    // Hemisphere
    this.hemi.color.set('#bcd4ff').lerp(new THREE.Color('#ffb98a'), golden * 0.5).lerp(new THREE.Color('#41558f'), this.night);
    this.hemi.groundColor.set('#5a4a32').lerp(new THREE.Color('#22222e'), this.night);
    this.hemi.intensity = 0.6 + day * 0.45 + this.night * 0.15;
    this.ambient.intensity = 0.14 + this.night * 0.3;

    // Horizon / fog color
    const dayH = new THREE.Color('#b7cbd8').lerp(new THREE.Color('#8e979e'), this.overcast);
    const goldH = new THREE.Color('#e7a072');
    const nightH = new THREE.Color('#0e1424');
    this.horizon.copy(dayH).lerp(goldH, golden * (1 - this.overcast * 0.6)).lerp(nightH, this.night);
    this.fog.color.copy(this.horizon);
    this.skyU.uHorizon.value.copy(this.horizon);
    this.fog.density = this.fogBase * (1 + this.night * 0.35) + this.extraFog;

    // stars and moon
    (this.stars.material as THREE.ShaderMaterial).uniforms.uOpacity.value = this.night * (1 - this.overcast);
    (this.stars.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    this.stars.position.copy(center);
    this.moon.position.copy(center).addScaledVector(moonDir, 1300);
    (this.moon.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(this.night * 1.2, 0, 1) * (1 - this.overcast * 0.8);
    this.sky.position.copy(center);

    // exposure tweak for night readability
    exposureCb?.(0.9 + day * 0.12 + this.night * 0.4);
  }

  get horizonColor() { return this.horizon; }
}
