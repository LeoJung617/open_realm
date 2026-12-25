// World layout and terrain height function. Pure: no three.js, no DOM.
// Coordinates: x east, z south (north = -z). 1 unit = 1 m. Water level = 0.
import { POIS } from '../data/pois';

export const WORLD_SIZE = 1600;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WATER_LEVEL = 0;
export const PLAYABLE_HALF = 700;

// ---------- 2D simplex noise (seeded) ----------
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = [
  [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1],
];

export function makeNoise2D(seed: number): (x: number, y: number) => number {
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = seed >>> 0 || 1;
  for (let i = 255; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return (xin: number, yin: number) => {
    const s2 = (xin + yin) * F2;
    const i = Math.floor(xin + s2);
    const j = Math.floor(yin + s2);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { const g = GRAD[perm[ii + perm[jj]] & 7]; t0 *= t0; n += t0 * t0 * (g[0] * x0 + g[1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { const g = GRAD[perm[ii + i1 + perm[jj + j1]] & 7]; t1 *= t1; n += t1 * t1 * (g[0] * x1 + g[1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { const g = GRAD[perm[ii + 1 + perm[jj + 1]] & 7]; t2 *= t2; n += t2 * t2 * (g[0] * x2 + g[1] * y2); }
    return 70 * n; // ~[-1,1]
  };
}

const n1 = makeNoise2D(1337);
const n2 = makeNoise2D(4242);
const n3 = makeNoise2D(9001);

export function fbm(x: number, z: number, oct = 4): number {
  let a = 1, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += a * n1(x * f, z * f);
    norm += a; a *= 0.5; f *= 2.03;
  }
  return sum / norm;
}

// ---------- Locations ----------
export interface Location { id: string; name: string; x: number; z: number; radius: number; region: Region; discoverable?: boolean }
export type Region = 'meadow' | 'village' | 'forest' | 'bog' | 'snow' | 'castle';

export const LOCATIONS: Location[] = [
  { id: 'ashford', name: '애쉬포드', x: 0, z: 320, radius: 70, region: 'village', discoverable: true },
  { id: 'ashford_square', name: '애쉬포드 광장', x: 0, z: 320, radius: 12, region: 'village' },
  { id: 'elda_house', name: '촌장의 집', x: -22, z: 336, radius: 6, region: 'village' },
  { id: 'smithy', name: '대장간', x: 24, z: 308, radius: 6, region: 'village' },
  { id: 'herbalist', name: '약초상', x: -26, z: 300, radius: 6, region: 'village' },
  { id: 'inn', name: '구부러진 뿔 여관', x: 22, z: 342, radius: 8, region: 'village' },
  { id: 'guard_post', name: '경비 초소', x: 0, z: 268, radius: 6, region: 'village' },
  { id: 'camp_ashford', name: '애쉬포드 모닥불', x: 6, z: 312, radius: 4, region: 'village' },
  { id: 'wolfwood', name: '늑대숲', x: -420, z: 130, radius: 190, region: 'forest', discoverable: true },
  { id: 'wolf_den', name: '잿털 굴', x: -540, z: 40, radius: 24, region: 'forest', discoverable: true },
  { id: 'camp_wolfwood', name: '늑대숲 야영지', x: -300, z: 210, radius: 4, region: 'forest' },
  { id: 'mirefen', name: '잿빛 늪', x: 440, z: 170, radius: 190, region: 'bog', discoverable: true },
  { id: 'witch_hut', name: '모르가의 오두막', x: 530, z: 110, radius: 20, region: 'bog', discoverable: true },
  { id: 'camp_mirefen', name: '늪가 야영지', x: 300, z: 270, radius: 4, region: 'bog' },
  { id: 'frosthelm', name: '서리봉', x: 380, z: -400, radius: 220, region: 'snow', discoverable: true },
  { id: 'frost_ruins', name: '서리봉 폐허', x: 430, z: -470, radius: 34, region: 'snow', discoverable: true },
  { id: 'camp_frost', name: '서리봉 기슭 야영지', x: 250, z: -270, radius: 4, region: 'snow' },
  { id: 'bandit_camp', name: '도적 야영지', x: -230, z: -120, radius: 30, region: 'meadow', discoverable: true },
  { id: 'old_watchtower', name: '옛 감시탑', x: -380, z: -380, radius: 20, region: 'meadow', discoverable: true },
  { id: 'castle_gate', name: '발드렌 왕성 정문', x: 0, z: -488, radius: 20, region: 'castle', discoverable: true },
  { id: 'castle_keep', name: '왕성 안뜰', x: 0, z: -555, radius: 50, region: 'castle' },
  { id: 'camp_castle', name: '왕성 앞 야영지', x: 0, z: -400, radius: 4, region: 'castle' },
  { id: 'lake', name: '거울 호수', x: 150, z: 430, radius: 70, region: 'meadow', discoverable: true },
];

export const LOC: Record<string, Location> = Object.fromEntries(LOCATIONS.map((l) => [l.id, l]));

// Roads as polylines (x,z pairs)
export const ROADS: [number, number][][] = [
  [[0, 400], [0, 320], [0, 260], [-10, 150], [0, 20], [10, -150], [0, -300], [0, -400], [0, -490]], // north road to castle
  [[0, 320], [-90, 300], [-200, 250], [-300, 210], [-400, 140], [-490, 70], [-530, 45]], // west road to den
  [[0, 320], [100, 310], [200, 290], [300, 270], [400, 210], [480, 150], [525, 115]], // east road to bog
  [[10, -150], [120, -200], [250, -270], [340, -360], [420, -455]], // to frost ruins
  [[-10, 150], [-120, 40], [-230, -110]], // to bandit camp
  [[-230, -110], [-300, -250], [-375, -370]], // to watchtower
];

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx, cz = az + t * dz;
  return Math.hypot(px - cx, pz - cz);
}

export function roadDistance(x: number, z: number): number {
  let best = Infinity;
  for (const r of ROADS) {
    for (let i = 0; i < r.length - 1; i++) {
      // cheap bbox reject
      const [ax, az] = r[i], [bx, bz] = r[i + 1];
      if (x < Math.min(ax, bx) - 40 || x > Math.max(ax, bx) + 40 || z < Math.min(az, bz) - 40 || z > Math.max(az, bz) + 40) continue;
      const d = distToSegment(x + n2(x * 0.01, z * 0.01) * 4, z, ax, az, bx, bz);
      if (d < best) best = d;
    }
  }
  return best;
}

function radial(x: number, z: number, cx: number, cz: number, r: number): number {
  // 1 at center, 0 at radius, smooth
  const d = Math.hypot(x - cx, z - cz) / r;
  return 1 - smoothstep(0.0, 1.0, d);
}

/** Region weights (0..1) */
export function regionMasks(x: number, z: number) {
  const warp = n2(x * 0.004, z * 0.004) * 60;
  const forest = radial(x + warp, z, -420, 120, 260);
  const bog = radial(x, z + warp, 450, 170, 230);
  const snow = radial(x + warp * 0.5, z, 380, -420, 280);
  const castle = radial(x, z, 0, -540, 140);
  const village = radial(x, z, 0, 320, 95);
  return { forest, bog, snow, castle, village };
}

export function regionAt(x: number, z: number): Region {
  const m = regionMasks(x, z);
  if (m.village > 0.3) return 'village';
  if (m.castle > 0.35) return 'castle';
  let best: Region = 'meadow', bv = 0.35;
  if (m.forest > bv) { best = 'forest'; bv = m.forest; }
  if (m.bog > bv) { best = 'bog'; bv = m.bog; }
  if (m.snow > bv) { best = 'snow'; bv = m.snow; }
  return best;
}

// ---------- Interior zones: underground places, built far outside the map ----------
/**
 * A walled place with a level floor (a crypt, a barrow chamber). It lies outside the terrain, so the
 * open world can never be seen from inside it; the game moves the wanderer in and out at its door.
 */
export interface InteriorZone {
  id: string;
  /** bounds in world metres (inclusive) */
  x0: number; z0: number; x1: number; z1: number;
  /** floor height */
  floor: number;
  /** which spots inside the bounds can be stood on (default: all of them) */
  isFloor?: (x: number, z: number) => boolean;
}
const ZONES: InteriorZone[] = [];
/** Registers a zone (or replaces the one with the same id). Zones must lie outside the terrain. */
export function registerZone(zone: InteriorZone): void {
  if (Math.min(Math.abs(zone.x0), Math.abs(zone.x1)) <= WORLD_HALF && Math.min(Math.abs(zone.z0), Math.abs(zone.z1)) <= WORLD_HALF) {
    throw new Error(`interior zone ${zone.id} overlaps the terrain`);
  }
  const i = ZONES.findIndex((o) => o.id === zone.id);
  if (i >= 0) ZONES[i] = zone; else ZONES.push(zone);
}
export function clearZones(): void { ZONES.length = 0; }
/** The interior zone a point lies in, or null in the open world. */
export function zoneAt(x: number, z: number): InteriorZone | null {
  if (Math.abs(x) <= WORLD_HALF && Math.abs(z) <= WORLD_HALF) return null;
  for (const zn of ZONES) if (x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1) return zn;
  return null;
}

/** Terrain height in meters. Deterministic. */
export function heightAt(x: number, z: number): number {
  const zone = zoneAt(x, z);
  if (zone) return zone.floor;
  const m = regionMasks(x, z);
  // base rolling hills
  let h = 6 + fbm(x * 0.0035, z * 0.0035, 5) * 14 + n3(x * 0.012, z * 0.012) * 2.2;
  // ridged hills in meadow/forest
  const ridge = 1 - Math.abs(n2(x * 0.0022, z * 0.0022));
  h += ridge * ridge * 10 * (1 - m.bog) * (1 - m.village);

  // forest: hillier
  h += m.forest * (fbm(x * 0.008 + 10, z * 0.008, 3) * 8);

  // snow highlands
  h = lerp(h, 46 + fbm(x * 0.006, z * 0.006 + 5, 4) * 22 + ridge * 18, smoothstep(0.05, 0.6, m.snow));

  // bog lowlands with pools
  const bogH = 0.35 + n3(x * 0.03, z * 0.03) * 1.1 + n1(x * 0.009, z * 0.009) * 0.8;
  h = lerp(h, bogH, smoothstep(0.1, 0.55, m.bog));

  // lake
  const lake = radial(x + n2(x * 0.02, z * 0.02) * 10, z, 150, 430, 85);
  h = lerp(h, -5, smoothstep(0.15, 0.6, lake));

  // castle hill (flat top), keep area
  const castleTop = 34;
  h = lerp(h, castleTop + n3(x * 0.02, z * 0.02) * 0.6, smoothstep(0.1, 0.42, m.castle));

  // village plateau
  h = lerp(h, 8 + n3(x * 0.02, z * 0.02) * 0.4, smoothstep(0.05, 0.45, m.village));

  // roads: gently flatten local bumps
  const rd = roadDistance(x, z);
  if (rd < 14) {
    // remove small-scale bumps along roads
    h -= n3(x * 0.012, z * 0.012) * 2.2 * (1 - smoothstep(4, 14, rd));
    if (h < 0.8 && m.bog < 0.5) h = lerp(h, 0.8, 1 - smoothstep(3, 10, rd));
  }

  // flatten specific sites
  for (const s of FLAT_SITES) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < s.r * 1.8) {
      const t = 1 - smoothstep(s.r, s.r * 1.8, d);
      const target = s.h ?? baseSiteHeight(s.x, s.z);
      h = lerp(h, target, t);
    }
  }

  // border mountains
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const mount = smoothstep(PLAYABLE_HALF - 90, WORLD_HALF - 20, edge + n2(x * 0.01, z * 0.01) * 40);
  h += mount * (90 + ridge * 60 + fbm(x * 0.01, z * 0.01, 3) * 25);

  return h;
}

interface FlatSite { x: number; z: number; r: number; h?: number }
/** Radius (m) of the level ground around a point of interest. */
export const POI_PAD = 9;
const FLAT_SITES: FlatSite[] = [];
function baseSiteHeight(x: number, z: number): number {
  // evaluate height without flatten sites (avoid recursion by temporarily skipping)
  const saved = FLAT_SITES.splice(0, FLAT_SITES.length);
  const h = heightAt(x, z);
  FLAT_SITES.push(...saved);
  return Math.max(h, 1.2);
}
// Site heights are computed once lazily
function registerSite(x: number, z: number, r: number) {
  FLAT_SITES.push({ x, z, r, h: undefined });
}
registerSite(-540, 40, 26); // wolf den
registerSite(530, 110, 16); // witch hut
registerSite(430, -470, 36); // frost ruins
registerSite(-230, -120, 30); // bandit camp
registerSite(-380, -380, 16); // watchtower
registerSite(-300, 210, 8);
registerSite(300, 270, 8);
registerSite(250, -270, 8);
registerSite(0, -400, 10);
// points of interest: the ground is levelled under each (flat to POI_PAD, blending out to 1.8x), so
// ruins, stones and graves stand true instead of floating over a slope
for (const p of POIS) registerSite(p.x, p.z, POI_PAD);
// resolve heights once
{
  const resolved = FLAT_SITES.map((s) => ({ ...s, h: baseSiteHeight(s.x, s.z) }));
  FLAT_SITES.splice(0, FLAT_SITES.length, ...resolved);
}

/** Approximate normal via central differences. Returns [nx, ny, nz]. */
export function normalAt(x: number, z: number, e = 1.5): [number, number, number] {
  const hl = heightAt(x - e, z), hr = heightAt(x + e, z);
  const hd = heightAt(x, z - e), hu = heightAt(x, z + e);
  const nx = hl - hr, nz = hd - hu, ny = 2 * e;
  const len = Math.hypot(nx, ny, nz);
  return [nx / len, ny / len, nz / len];
}

export function slopeAt(x: number, z: number): number {
  if (zoneAt(x, z)) return 0;
  const n = normalAt(x, z);
  return Math.acos(Math.min(1, n[1])) * 180 / Math.PI;
}

export function isWalkable(x: number, z: number): boolean {
  const zone = zoneAt(x, z);
  if (zone) return zone.isFloor ? zone.isFloor(x, z) : true;
  if (Math.abs(x) > PLAYABLE_HALF || Math.abs(z) > PLAYABLE_HALF) return false;
  const h = heightAt(x, z);
  if (h < -1.4) return false; // deep water
  return slopeAt(x, z) < 52;
}

export function nearestLocation(x: number, z: number, filter?: (l: Location) => boolean): Location | null {
  let best: Location | null = null, bd = Infinity;
  for (const l of LOCATIONS) {
    if (filter && !filter(l)) continue;
    const d = Math.hypot(l.x - x, l.z - z);
    if (d < bd) { bd = d; best = l; }
  }
  return best;
}

/** Distance (m) to the nearest point of interest; Infinity when there is none. Plants keep clear of them. */
export function poiDistance(x: number, z: number): number {
  let best = Infinity;
  for (const p of POIS) { const d = Math.hypot(p.x - x, p.z - z); if (d < best) best = d; }
  return best;
}

export const CAMPS = ['camp_ashford', 'camp_wolfwood', 'camp_mirefen', 'camp_frost', 'camp_castle'];

// ---------- Terrain grid: the rendered mesh and gameplay share the exact same surface ----------
export const GRID_STEP = 4;
export const GRID_N = WORLD_SIZE / GRID_STEP + 1; // vertices per side
let grid: Float32Array | null = null;

export function getHeightGrid(): Float32Array {
  if (grid) return grid;
  grid = new Float32Array(GRID_N * GRID_N);
  for (let iz = 0; iz < GRID_N; iz++) {
    const z = -WORLD_HALF + iz * GRID_STEP;
    for (let ix = 0; ix < GRID_N; ix++) {
      const x = -WORLD_HALF + ix * GRID_STEP;
      grid[iz * GRID_N + ix] = heightAt(x, z);
    }
  }
  return grid;
}

/** Height of the rendered terrain surface (triangle-interpolated grid). */
export function groundHeight(x: number, z: number): number {
  const zone = zoneAt(x, z);
  if (zone) return zone.floor;
  const g = getHeightGrid();
  let fx = (x + WORLD_HALF) / GRID_STEP, fz = (z + WORLD_HALF) / GRID_STEP;
  fx = Math.max(0, Math.min(GRID_N - 1.001, fx));
  fz = Math.max(0, Math.min(GRID_N - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const u = fx - ix, v = fz - iz;
  const ha = g[iz * GRID_N + ix];
  const hb = g[(iz + 1) * GRID_N + ix];
  const hc = g[(iz + 1) * GRID_N + ix + 1];
  const hd = g[iz * GRID_N + ix + 1];
  if (u + v <= 1) return ha + (hd - ha) * u + (hb - ha) * v;
  return hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}
