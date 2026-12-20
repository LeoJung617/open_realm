import * as THREE from 'three';
import { groundHeight } from '../logic/world';
import { segmentBlockedForCamera } from './cameraBlock';

export class ThirdPersonCamera {
  yaw = 0; // 0 = looking north (-z)
  pitch = 0.32;
  distance = 7.5;
  targetDistance = 7.5;
  sensitivity = 0.0024;
  private cam: THREE.PerspectiveCamera;
  private target = new THREE.Vector3();
  private shake = 0;
  private shakeT = 0;
  fovKick = 0;

  constructor(cam: THREE.PerspectiveCamera) { this.cam = cam; }

  addShake(a: number) { this.shake = Math.min(1.2, this.shake + a); }

  /** forward vector on the ground plane (direction the camera looks) */
  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  right(out = new THREE.Vector3()) { return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }

  rotate(dx: number, dy: number) {
    this.yaw -= dx * this.sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * this.sensitivity, -0.35, 1.25);
  }
  zoom(steps: number) { this.targetDistance = THREE.MathUtils.clamp(this.targetDistance + steps * 1.6, 2.6, 24); }

  update(dt: number, focus: THREE.Vector3, aiming: boolean) {
    const k = 1 - Math.exp(-dt * 12);
    this.target.lerp(focus, this.target.lengthSq() === 0 ? 1 : k);
    const want = aiming ? Math.min(this.targetDistance, 3.2) : this.targetDistance;
    this.distance += (want - this.distance) * (1 - Math.exp(-dt * 8));
    const d = this.distance;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const back = new THREE.Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    const shoulder = this.right().multiplyScalar(THREE.MathUtils.clamp((8 - d) / 8, 0, 1) * (aiming ? 0.9 : 0.55));
    const look = this.target.clone().add(new THREE.Vector3(0, 1.55 + Math.max(0, (d - 8) * 0.05), 0)).add(shoulder);
    let pos = look.clone().addScaledVector(back, d);
    // keep out of walls: shorten if blocked
    const blockedT = segmentBlockedForCamera(look, pos);
    if (blockedT < 1) pos = look.clone().addScaledVector(back, d * Math.max(0.2, blockedT - 0.05));
    const gh = groundHeight(pos.x, pos.z) + 0.45;
    if (pos.y < gh) pos.y = gh;
    if (pos.y < 0.4) pos.y = Math.max(pos.y, 0.4);
    // shake
    this.shakeT += dt * 40;
    if (this.shake > 0.001) {
      pos.x += Math.sin(this.shakeT * 1.3) * this.shake * 0.12;
      pos.y += Math.sin(this.shakeT * 1.7 + 1) * this.shake * 0.1;
      this.shake *= Math.exp(-dt * 7);
    }
    this.cam.position.copy(pos);
    this.cam.lookAt(look);
    const fov = 60 + this.fovKick;
    if (Math.abs(this.cam.fov - fov) > 0.05) { this.cam.fov += (fov - this.cam.fov) * (1 - Math.exp(-dt * 6)); this.cam.updateProjectionMatrix(); }
  }
}
