import * as THREE from 'three';
import { getHeightGrid, GRID_N, WORLD_SIZE } from '../logic/world';
import { atmosphereUniforms } from './atmosphere';

/** Stylized water: depth tint from the terrain height grid, shoreline foam, sun glints, gentle waves. */
export function createWater(): { mesh: THREE.Mesh; update: (t: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, night: number, rain: number, zenith?: THREE.Color) => void } {
  const g = getHeightGrid();
  const data = new Float32Array(GRID_N * GRID_N);
  data.set(g);
  const tex = new THREE.DataTexture(data, GRID_N, GRID_N, THREE.RedFormat, THREE.FloatType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uZenith: { value: new THREE.Color('#3f6fb0') },
      uTime: { value: 0 },
      uHeight: { value: tex },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uSky: { value: new THREE.Color('#9bb5cc') },
      uNight: { value: 0 },
      uRain: { value: 0 },
      uWorld: { value: WORLD_SIZE },
    },
  ]);
  uniforms.uHeight.value = tex;
  Object.assign(uniforms, atmosphereUniforms()); // shared (not cloned) so fog in-scatter matches
  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    transparent: true,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vW;
      void main(){
        vec4 wp = modelMatrix * vec4(position,1.0);
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime; uniform sampler2D uHeight; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSky;
      uniform float uNight; uniform float uRain; uniform float uWorld; uniform vec3 uZenith;
      varying vec3 vW;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float nn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec2 uv = (vW.xz + uWorld*0.5) / uWorld;
        float ground = texture2D(uHeight, uv).r;
        float depth = clamp(-ground, 0.0, 8.0);
        // waves: two drifting swell layers + fine ripples (faded with distance against aliasing)
        float t = uTime;
        float camD = length(cameraPosition - vW);
        float fine = 1.0 - smoothstep(25.0, 90.0, camD);
        vec2 p = vW.xz * 0.18;
        float e = 0.06;
        #define WAVE(q) (nn((q) + vec2(t*0.3, t*0.2)) + 0.5*nn((q)*2.3 - vec2(t*0.5, -t*0.35)) + fine*0.28*nn((q)*7.1 + vec2(-t*1.1, t*0.9)))
        float h0 = WAVE(p);
        float hx = WAVE(p + vec2(e, 0.0));
        float hz = WAVE(p + vec2(0.0, e));
        vec3 n = normalize(vec3((h0-hx)*1.9, 1.0, (h0-hz)*1.9));
        // rain ripples
        if (uRain > 0.01) {
          vec2 cell = floor(vW.xz*0.8); vec2 f = fract(vW.xz*0.8)-0.5;
          float ph = fract(uTime*0.9 + hh(cell)*7.0);
          float r = abs(length(f) - ph*0.5);
          n.xz += (1.0 - smoothstep(0.0, 0.04, r)) * (1.0-ph) * uRain * 0.6 * f;
          n = normalize(n);
        }
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 shallow = vec3(0.2, 0.44, 0.38);
        vec3 deep = vec3(0.03, 0.1, 0.15);
        vec3 col = mix(shallow, deep, smoothstep(0.0, 4.5, depth));
        col = mix(col, vec3(0.16,0.15,0.08), smoothstep(0.0,1.0, 1.0 - depth) * 0.25);
        // light dancing on the shallow bed
        float caus = pow(1.0 - abs(nn(vW.xz*1.3 + vec2(t*0.4, -t*0.3)) - nn(vW.xz*1.7 - vec2(t*0.35, t*0.25))), 6.0);
        col += vec3(0.25, 0.3, 0.2) * caus * (1.0 - smoothstep(0.0, 2.0, depth)) * fine * (1.0 - uNight);
        // reflection: sky gradient along the reflected ray, plus the haze glow toward the sun
        vec3 R = reflect(-V, n);
        vec3 sky = mix(uSky, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.6));
        #ifdef USE_FOG
        sky += fogSunColor * pow(max(dot(R, fogSunDir), 0.0), 6.0) * fogParams.z;
        #endif
        col = mix(col, sky, clamp(fres * 1.15, 0.0, 0.9));
        // sun / moon specular
        vec3 L = normalize(uSunDir.y > -0.05 ? uSunDir : vec3(-uSunDir.x, max(0.25, -uSunDir.y), -uSunDir.z));
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(n, H), 0.0), 220.0) * 2.6 + pow(max(dot(n, H), 0.0), 24.0) * 0.12;
        col += uSunColor * spec * mix(1.0, 0.35, uNight) * (1.0 - uRain * 0.6);
        col *= mix(1.0, 0.35, uNight);
        // shoreline foam: a soft rim plus thin bands lapping toward the shore
        float bands = smoothstep(0.75, 1.0, sin(depth * 9.0 - t * 1.6 + nn(vW.xz * 0.5) * 4.0)) * smoothstep(1.2, 0.15, depth);
        float foam = max(smoothstep(0.45, 0.0, depth), bands * 0.7) * (0.55 + 0.45*nn(vW.xz*0.9 + t*0.6));
        col = mix(col, vec3(0.85,0.9,0.88) * mix(1.0, 0.3, uNight), foam * 0.55);
        float alpha = mix(0.72, 0.94, smoothstep(0.0, 2.5, depth));
        alpha = max(alpha, foam*0.8);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.renderOrder = 1;
  mesh.name = 'water';
  return {
    mesh,
    update(t, sunDir, sunColor, skyColor, night, rain, zenith) {
      if (zenith) uniforms.uZenith.value.copy(zenith);
      uniforms.uTime.value = t;
      uniforms.uSunDir.value.copy(sunDir);
      uniforms.uSunColor.value.copy(sunColor);
      uniforms.uSky.value.copy(skyColor);
      uniforms.uNight.value = night;
      uniforms.uRain.value = rain;
    },
  };
}
