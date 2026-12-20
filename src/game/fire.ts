import * as THREE from 'three';
import type { Game } from './game';
import { createFireGrid, ignite, stepFire, burningAt, burningCells, cellCenter, cellIndex, FIRE_DPS, type FireGrid } from '../logic/fire';
import { regionMasks, groundHeight, roadDistance, LOC } from '../logic/world';
import { weatherEffects } from '../logic/weather';
import { audio } from '../audio/audio';

const SIZE = 96, CELL = 2;

/** Grassfire spread around ignition points, rendered with particles and a few lights. */
export class FireSystem {
  g: Game;
  grid: FireGrid | null = null;
  private lights: THREE.PointLight[] = [];
  private acc = 0;
  private scorch: THREE.InstancedMesh;
  private scorchN = 0;
  private crackleT = 0;

  constructor(g: Game) {
    this.g = g;
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xff7a2a, 0, 16, 1.6); g.engine.scene.add(l); this.lights.push(l); }
    const geo = new THREE.CircleGeometry(1.3, 7).rotateX(-Math.PI / 2);
    this.scorch = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x15110d, roughness: 1, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 3000);
    this.scorch.count = 0;
    this.scorch.frustumCulled = false;
    g.engine.scene.add(this.scorch);
  }

  clear() { this.grid = null; this.scorchN = 0; this.scorch.count = 0; for (const l of this.lights) l.intensity = 0; }

  private fuelAt = (x: number, z: number) => {
    const y = groundHeight(x, z);
    if (y < 0.3) return 0;
    const m = regionMasks(x, z);
    if (m.snow > 0.4 && y > 30) return 0;
    if (m.village > 0.5 && Math.hypot(x - LOC.ashford.x, z - LOC.ashford.z) < 30) return 0;
    if (roadDistance(x, z) < 3) return 0;
    if (m.bog > 0.5) return y > 1 ? 1 : 0;
    return m.forest > 0.4 ? 2 : 1;
  };

  igniteAt(x: number, z: number): boolean {
    const we = weatherEffects(this.g.state.weather);
    if (!we.fireAllowed) { this.g.fx.smoke.emit({ x, y: groundHeight(x, z) + 0.3, z, vy: 1, life: 1.5, size: 0.5, size1: 1.6, color: 0x8a8a8a }); return false; }
    if (!this.grid || cellIndex(this.grid, x, z) < 0) {
      if (this.grid && burningCells(this.grid).length > 0) return false;
      this.grid = createFireGrid(SIZE, CELL, { x: x - SIZE * CELL / 2, z: z - SIZE * CELL / 2 }, this.fuelAt);
    }
    const ok = ignite(this.grid, x, z);
    if (ok && !this.g.hints.has('fire')) { this.g.hints.add('fire'); this.g.ui.notify('마른 풀에 불이 붙었다. 바람을 타고 번진다 — 적도, 너도 탈 수 있다.', '', 6); }
    return ok;
  }

  extinguishAround(x: number, z: number, r: number) {
    if (!this.grid) return;
    for (const i of burningCells(this.grid)) { const c = cellCenter(this.grid, i); if (Math.hypot(c.x - x, c.z - z) < r) { this.grid.burn[i] = 0; this.grid.burnt[i] = 1; } }
  }

  burningAt(x: number, z: number) { return !!this.grid && burningAt(this.grid, x, z); }

  update(dt: number) {
    const g = this.g;
    if (!this.grid) return;
    this.acc += dt;
    const cells = burningCells(this.grid);
    if (this.acc > 0.2) {
      const step = this.acc; this.acc = 0;
      const wind = g.weatherFx.wind;
      const r = stepFire(this.grid, step, { windX: Math.cos(g.time * 0.01) * wind, windZ: Math.sin(g.time * 0.01) * wind, raining: g.weatherFx.rain > 0.35, rng: g.rng });
      for (const i of r.extinguished) {
        if (!this.grid.burnt[i] || this.scorchN >= 3000) continue;
        const c = cellCenter(this.grid, i);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(c.x, groundHeight(c.x, c.z) + 0.06, c.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6), new THREE.Vector3(1, 1, 1));
        this.scorch.setMatrixAt(this.scorchN++, m);
        this.scorch.count = this.scorchN;
        this.scorch.instanceMatrix.needsUpdate = true;
      }
    }
    // visuals
    const p = g.player.pos;
    let li = 0;
    const sorted = cells.length > 4 ? cells.filter((_, k) => k % Math.ceil(cells.length / 4) === 0) : cells;
    // cap particle emission so a big grassfire stays readable (≈50 emitting cells per frame)
    const emitP = Math.min(0.6, 50 / Math.max(1, cells.length));
    const cam = g.engine.camera.position;
    for (const i of cells) {
      const c = cellCenter(this.grid, i);
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > 90) continue;
      if (Math.hypot(c.x - cam.x, c.z - cam.z) < 3) continue; // nothing right in the lens
      if (Math.random() < emitP) g.fx.fire(c.x + (Math.random() - 0.5) * CELL, groundHeight(c.x, c.z), c.z + (Math.random() - 0.5) * CELL, this.grid.fuel[i] === 2 ? 1.3 : 0.9);
    }
    for (const i of sorted) {
      if (li >= this.lights.length) break;
      const c = cellCenter(this.grid, i);
      const l = this.lights[li++];
      l.position.set(c.x, groundHeight(c.x, c.z) + 1.5, c.z);
      l.intensity = 8 + Math.sin(g.time * 15 + i) * 2;
    }
    for (; li < this.lights.length; li++) this.lights[li].intensity = 0;
    // damage player standing in fire
    if (this.burningAt(p.x, p.z) && !g.player.dead && g.mode === 'play') {
      g.state.hp -= FIRE_DPS * dt;
      g.combat.hurtFlash = Math.min(1, g.combat.hurtFlash + dt);
      if (g.state.hp <= 0) { g.state.hp = 0; g.onPlayerDeath(); }
    }
    this.crackleT -= dt;
    if (cells.length && this.crackleT <= 0) {
      let nd = Infinity;
      for (const i of cells) { const c = cellCenter(this.grid, i); nd = Math.min(nd, Math.hypot(c.x - p.x, c.z - p.z)); }
      if (nd < 40) audio.play('fireCrackle', { distance: nd, volume: 0.7 });
      this.crackleT = 0.4;
    }
  }
}
