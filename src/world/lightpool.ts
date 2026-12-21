// A fixed set of point lights shared by every small light source (settlement fires, shards, spell
// bolts). three.js compiles the light count into every lit shader, so adding, removing or hiding a
// light recompiles all materials — a stall of seconds with the procedural surface shader. Sources
// ask for light each frame; the pool gives its slots to the requests closest to the camera and
// leaves the rest at intensity 0, so the scene's light count never changes.
import * as THREE from 'three';

interface Req { x: number; y: number; z: number; color: number; intensity: number; distance: number; decay: number; d2: number }

export class LightPool {
  readonly lights: THREE.PointLight[] = [];
  private reqs: Req[] = [];
  private n = 0;

  constructor(scene: THREE.Scene, size = 6) {
    for (let i = 0; i < size; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 1.6);
      l.name = 'pool-light';
      scene.add(l);
      this.lights.push(l);
    }
  }

  /** Ask for a light this frame. */
  request(x: number, y: number, z: number, color: number, intensity: number, distance: number, decay = 1.6): void {
    if (intensity <= 0) return;
    let r = this.reqs[this.n];
    if (!r) { r = { x: 0, y: 0, z: 0, color: 0, intensity: 0, distance: 0, decay: 0, d2: 0 }; this.reqs.push(r); }
    r.x = x; r.y = y; r.z = z; r.color = color; r.intensity = intensity; r.distance = distance; r.decay = decay;
    this.n++;
  }

  /** Assign this frame's requests (nearest to the camera first) and clear them. */
  flush(cam: THREE.Vector3): void {
    const n = this.n;
    for (let i = 0; i < n; i++) { const r = this.reqs[i]; r.d2 = (r.x - cam.x) ** 2 + (r.y - cam.y) ** 2 + (r.z - cam.z) ** 2; }
    // partial selection sort: only the first `size` slots matter
    const k = Math.min(n, this.lights.length);
    for (let i = 0; i < k; i++) {
      let best = i;
      for (let j = i + 1; j < n; j++) if (this.reqs[j].d2 < this.reqs[best].d2) best = j;
      if (best !== i) { const t = this.reqs[i]; this.reqs[i] = this.reqs[best]; this.reqs[best] = t; }
      const r = this.reqs[i], l = this.lights[i];
      l.position.set(r.x, r.y, r.z);
      l.color.setHex(r.color);
      l.intensity = r.intensity;
      l.distance = r.distance;
      l.decay = r.decay;
    }
    for (let i = k; i < this.lights.length; i++) this.lights[i].intensity = 0;
    this.n = 0;
  }
}
