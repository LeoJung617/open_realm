import * as THREE from 'three';
import { getHeightGrid, GRID_N, WORLD_SIZE } from '../logic/world';

/** Stylized water: depth tint from the terrain height grid, shoreline foam, sun glints, gentle waves. */
export function createWater(): { mesh: THREE.Mesh; update: (t: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, night: number, rain: number) => void } {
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
      uniform float uNight; uniform float uRain; uniform float uWorld;
      varying vec3 vW;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float nn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec2 uv = (vW.xz + uWorld*0.5) / uWorld;
        float ground = texture2D(uHeight, uv).r;
        float depth = clamp(-ground, 0.0, 8.0);
        // waves normal from layered noise
        vec2 p = vW.xz * 0.18;
        float t = uTime;
        float e = 0.08;
        float h0 = nn(p + vec2(t*0.3, t*0.2)) + 0.5*nn(p*2.3 - vec2(t*0.5, -t*0.35));
        float hx = nn(p + vec2(e,0.0) + vec2(t*0.3, t*0.2)) + 0.5*nn((p+vec2(e,0.0))*2.3 - vec2(t*0.5, -t*0.35));
        float hz = nn(p + vec2(0.0,e) + vec2(t*0.3, t*0.2)) + 0.5*nn((p+vec2(0.0,e))*2.3 - vec2(t*0.5, -t*0.35));
        vec3 n = normalize(vec3((h0-hx)*2.2, 1.0, (h0-hz)*2.2));
        // rain ripples
        if (uRain > 0.01) {
          vec2 cell = floor(vW.xz*0.8); vec2 f = fract(vW.xz*0.8)-0.5;
          float ph = fract(uTime*0.9 + hh(cell)*7.0);
          float r = abs(length(f) - ph*0.5);
          n.xz += (1.0 - smoothstep(0.0, 0.04, r)) * (1.0-ph) * uRain * 0.6 * f;
          n = normalize(n);
        }
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
        vec3 shallow = vec3(0.24, 0.42, 0.36);
        vec3 deep = vec3(0.04, 0.12, 0.16);
        vec3 col = mix(shallow, deep, smoothstep(0.0, 4.5, depth));
        col = mix(col, vec3(0.12,0.12,0.06), smoothstep(0.0,1.0, 1.0 - depth) * 0.2);
        vec3 sky = uSky;
        col = mix(col, sky, fres * 0.65);
        // sun / moon specular
        vec3 L = normalize(uSunDir.y > -0.05 ? uSunDir : vec3(-uSunDir.x, max(0.25, -uSunDir.y), -uSunDir.z));
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(n, H), 0.0), 180.0);
        col += uSunColor * spec * mix(2.2, 0.8, uNight);
        col *= mix(1.0, 0.35, uNight);
        // shoreline foam
        float foam = smoothstep(0.55, 0.0, depth) * (0.55 + 0.45*nn(vW.xz*0.9 + t*0.6));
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
    update(t, sunDir, sunColor, skyColor, night, rain) {
      uniforms.uTime.value = t;
      uniforms.uSunDir.value.copy(sunDir);
      uniforms.uSunColor.value.copy(sunColor);
      uniforms.uSky.value.copy(skyColor);
      uniforms.uNight.value = night;
      uniforms.uRain.value = rain;
    },
  };
}
