// On-screen touch controls (R-10): left stick moves, right side drags the camera, buttons fire actions.
// Shown on coarse-pointer devices or with ?touch=1. Uses Input.press/release so gameplay code is unchanged.
import type { Input, Action } from '../core/input';
import { STR } from '../data/strings';

const BUTTONS: { a: Action; label: string; hold?: boolean }[] = [
  { a: 'spell1', label: '🔥' }, { a: 'spell2', label: '✚' }, { a: 'potion', label: '♥' },
  { a: 'block', label: '🛡', hold: true }, { a: 'interact', label: 'E' }, { a: 'roll', label: '⤾' },
  { a: 'crouch', label: '◒', hold: true }, { a: 'sprint', label: '»', hold: true }, { a: 'attack', label: '⚔', hold: true },
];
const MENU: { a: Action; label: string }[] = [
  { a: 'inventory', label: STR.inventory }, { a: 'skills', label: STR.skills }, { a: 'map', label: STR.map }, { a: 'journal', label: STR.journal }, { a: 'menu', label: '☰' },
];

export class TouchControls {
  el: HTMLElement;
  private stickId: number | null = null;
  private lookId: number | null = null;
  private stickC = { x: 0, y: 0 };
  private lookLast = { x: 0, y: 0 };

  constructor(private input: Input) {
    const el = document.createElement('div');
    el.className = 'touch';
    el.innerHTML = `<div class="look"></div><div class="stick"><i></i></div><div class="tbtns"></div><div class="tmenu"></div>`;
    this.el = el;
    const stick = el.querySelector('.stick') as HTMLElement;
    const knob = stick.querySelector('i') as HTMLElement;
    const look = el.querySelector('.look') as HTMLElement;
    const R = 60;

    stick.addEventListener('pointerdown', (e) => {
      this.stickId = e.pointerId; stick.setPointerCapture(e.pointerId);
      const r = stick.getBoundingClientRect(); this.stickC = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      this.moveStick(e.clientX, e.clientY, knob, R);
    });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === this.stickId) this.moveStick(e.clientX, e.clientY, knob, R); });
    const endStick = (e: PointerEvent) => { if (e.pointerId !== this.stickId) return; this.stickId = null; input.touchMove.x = 0; input.touchMove.y = 0; knob.style.transform = ''; };
    stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);

    look.addEventListener('pointerdown', (e) => { this.lookId = e.pointerId; look.setPointerCapture(e.pointerId); this.lookLast = { x: e.clientX, y: e.clientY }; });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      input.touchLook.x += (e.clientX - this.lookLast.x) * 0.006;
      input.touchLook.y += (e.clientY - this.lookLast.y) * 0.006;
      this.lookLast = { x: e.clientX, y: e.clientY };
    });
    const endLook = (e: PointerEvent) => { if (e.pointerId === this.lookId) this.lookId = null; };
    look.addEventListener('pointerup', endLook); look.addEventListener('pointercancel', endLook);

    const btns = el.querySelector('.tbtns') as HTMLElement;
    for (const b of BUTTONS) {
      const d = document.createElement('div');
      d.className = 'tb'; d.textContent = b.label; d.dataset.action = b.a;
      d.addEventListener('pointerdown', (e) => { e.preventDefault(); d.setPointerCapture(e.pointerId); input.press(b.a); d.classList.add('on'); });
      const up = () => { input.release(b.a); d.classList.remove('on'); };
      d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
      btns.appendChild(d);
    }
    const menu = el.querySelector('.tmenu') as HTMLElement;
    for (const m of MENU) {
      const d = document.createElement('div');
      d.className = 'tb'; d.style.cssText = 'width:auto;height:40px;border-radius:6px;padding:0 12px;font-size:14px'; d.textContent = m.label;
      d.addEventListener('pointerdown', (e) => { e.preventDefault(); input.press(m.a); setTimeout(() => input.release(m.a), 50); });
      menu.appendChild(d);
    }
    document.body.appendChild(el);
    this.show(false);
  }

  private moveStick(x: number, y: number, knob: HTMLElement, R: number) {
    let dx = x - this.stickC.x, dy = y - this.stickC.y;
    const len = Math.hypot(dx, dy);
    if (len > R) { dx *= R / len; dy *= R / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.input.touchMove.x = dx / R;
    this.input.touchMove.y = -dy / R;
  }

  show(on: boolean) { this.el.style.display = on ? '' : 'none'; }
}
