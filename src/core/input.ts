// Keyboard / mouse / pointer-lock / touch input. Actions are polled each frame.
export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'crouch' | 'jump' | 'roll'
  | 'attack' | 'block' | 'interact' | 'potion' | 'spell1' | 'spell2' | 'spell3' | 'spell4'
  | 'inventory' | 'skills' | 'map' | 'journal' | 'menu' | 'switchWeapon' | 'track' | 'sense';

const KEYMAP: Record<string, Action> = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyC: 'crouch', ControlLeft: 'crouch', Space: 'roll',
  KeyE: 'interact', KeyF: 'interact', KeyQ: 'potion', Digit1: 'spell1', Digit2: 'spell2', Digit3: 'spell3', Digit4: 'spell4',
  KeyI: 'inventory', Tab: 'inventory', KeyK: 'skills', KeyM: 'map', KeyJ: 'journal', Escape: 'menu', KeyR: 'switchWeapon', KeyT: 'track', KeyV: 'sense',
};

export class Input {
  private down = new Set<Action>();
  private pressed = new Set<Action>();
  private released = new Set<Action>();
  mouseDX = 0; mouseDY = 0; wheel = 0;
  locked = false;
  enabled = true;
  /** touch virtual joystick vector (x right, y forward) */
  touchMove = { x: 0, y: 0 };
  touchLook = { x: 0, y: 0 };
  isTouch = false;
  private canvas: HTMLElement;

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', (e) => {
      const a = KEYMAP[e.code];
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
      if (!a) return;
      if (!this.down.has(a)) this.pressed.add(a);
      this.down.add(a);
    });
    window.addEventListener('keyup', (e) => {
      const a = KEYMAP[e.code];
      if (!a) return;
      this.down.delete(a); this.released.add(a);
    });
    window.addEventListener('blur', () => { for (const a of this.down) this.released.add(a); this.down.clear(); });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (!this.locked && !this.isTouch) { this.requestLock(); }
      const a: Action | null = e.button === 0 ? 'attack' : e.button === 2 ? 'block' : null;
      if (a) { if (!this.down.has(a)) this.pressed.add(a); this.down.add(a); }
    });
    window.addEventListener('mouseup', (e) => {
      const a: Action | null = e.button === 0 ? 'attack' : e.button === 2 ? 'block' : null;
      if (a) { this.down.delete(a); this.released.add(a); }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.locked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; }
    });
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; });
  }

  requestLock() {
    if (this.isTouch) return;
    try { const p = (this.canvas as any).requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ }
  }
  exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  isDown(a: Action) { return this.enabled && this.down.has(a); }
  wasPressed(a: Action) { return this.enabled && this.pressed.has(a); }
  wasReleased(a: Action) { return this.released.has(a); }
  /** UI keys work even when gameplay input is disabled */
  uiPressed(a: Action) { return this.pressed.has(a); }
  press(a: Action) { this.pressed.add(a); this.down.add(a); }
  release(a: Action) { this.down.delete(a); this.released.add(a); }

  endFrame() {
    this.pressed.clear(); this.released.clear();
    this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0;
    this.touchLook.x = 0; this.touchLook.y = 0;
  }
}
