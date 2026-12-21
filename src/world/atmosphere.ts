// Atmosphere: replaces three's fog chunks with height fog + sun in-scattering for every material
// that uses scene.fog. Distant terrain fades into the same sky colour the sky shader draws, valleys
// hold more haze than peaks, and looking toward a low sun the haze glows warm.
import * as THREE from 'three';

/**
 * Shared atmosphere state. Plain objects (not Vector3/Color instances) on purpose: three clones
 * built-in material uniforms per material, but keeps plain-object values by reference, so one
 * update here reaches every material.
 */
export const ATMOS = {
  sunDir: { x: 0, y: 1, z: 0 },
  sunColor: { r: 1, g: 0.85, b: 0.6 },
  /** x: height falloff per meter, y: base height (m), z: in-scatter strength */
  params: { x: 0.009, y: 0, z: 0.7 },
};

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
#endif
`;

const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorldPos = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz + cameraPosition;
#endif
`;

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
  uniform vec3 fogSunDir;
  uniform vec3 fogSunColor;
  uniform vec3 fogParams;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
`;

const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  vec3 fogRay = vFogWorldPos - cameraPosition;
  float fogDist = max(length(fogRay), 1e-3);
  #ifdef FOG_EXP2
    float fogK = max(fogParams.x, 1e-5);
    float fogDy = fogRay.y * fogK;
    // mean of exp(-k (y - base)) along the ray: denser in valleys, thinner toward peaks and sky
    float fogMean = exp(-fogK * (cameraPosition.y - fogParams.y)) * (abs(fogDy) > 1e-3 ? (1.0 - exp(-fogDy)) / fogDy : 1.0);
    float fogOD = fogDensity * fogDist;
    float fogFactor = 1.0 - exp(-fogOD * fogOD * clamp(fogMean, 0.05, 4.0));
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  float fogSun = pow(max(dot(fogRay / fogDist, fogSunDir), 0.0), 6.0) * fogParams.z;
  vec3 fogCol = fogColor + fogSunColor * fogSun;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogCol, fogFactor);
#endif
`;

let installed = false;

/** Installs the atmosphere fog chunks and shared uniforms. Call once before anything renders. */
export function installAtmosphere(): void {
  if (installed) return;
  installed = true;
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  chunks.fog_pars_vertex = FOG_PARS_VERTEX;
  chunks.fog_vertex = FOG_VERTEX;
  chunks.fog_pars_fragment = FOG_PARS_FRAGMENT;
  chunks.fog_fragment = FOG_FRAGMENT;
  const lib = THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, THREE.IUniform> }>;
  for (const key of Object.keys(lib)) {
    const u = lib[key].uniforms;
    if (!u || !u.fogColor) continue;
    u.fogSunDir = { value: ATMOS.sunDir };
    u.fogSunColor = { value: ATMOS.sunColor };
    u.fogParams = { value: ATMOS.params };
  }
}

/** Uniforms to merge into custom ShaderMaterials that use fog (same shared values). */
export function atmosphereUniforms(): Record<string, THREE.IUniform> {
  return {
    fogSunDir: { value: ATMOS.sunDir },
    fogSunColor: { value: ATMOS.sunColor },
    fogParams: { value: ATMOS.params },
  };
}
