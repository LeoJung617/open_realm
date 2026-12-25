// On-screen touch controls (R-10): left stick moves, right side drags the camera, buttons fire actions.
// Shown on coarse-pointer devices or with ?touch=1. Uses Input.press/release so gameplay code is unchanged.
// The controls live inside the interface root, so they are drawn on the same pixel grid as everything else.
import type { Input, Action } from '../core/input';
import { SPELLS } from '../data/spells';
import { UIS } from '../data/strings';
import { iconId, setHtml } from './common';
import { glyph } from './icons';
import { uiUnit } from './scale';

interface Btn { a: Action; g: string; hold?: boolean; spell?: number }
const BUTTONS: Btn[] = [
  { a: 'spell1', g: 'fire', spell: 0 }, { a: 'spell2', g: 'heal', spell: 1 }, { a: 'potion', g: 'potion_hp' },
  { a: 'block', g: 'shield', hold: true }, { a: 'interact', g: 'hand' }, { a: 'roll', g: 'roll' },
  { a: 'crouch', g: 'eye_half', hold: true }, { a: 'sprint', g: 'skill_athletics', hold: true }, { a: 'attack', g: 'sword', hold: true },
];
/** the small row above the main buttons */
const EXTRA: Btn[] = [
  { a: 'spell3', g: 'frost', spell: 2 }, { a: 'spell4', g: 'ward', spell: 3 }, { a: 'sense', g: 'sense' }, { a: 'switchWeapon', g: 'bow' },
];
const MENU: Btn[] = [
  { a: 'inventory', g: 'bag' }, { a: 'skills', g: 'skill_blade' }, { a: 'map', g: 'map' }, { a: 'journal', g: 'scroll' }, { a: 'menu', g: 'gear' },
];

/** What the controls read to show the right spell on each spell button. */
export interface TouchHost { state?: { hotbar: (string | null)[] } }

export class TouchControls {
  el: HTMLElement;
  private stickId: number | null = null;
  private lookId: number | null = null;
  private stickC = { x: 0, y: 0 };
  private lookLast = { x: 0, y: 0 };
  private spellBtns: { el: HTMLElement; i: number; fallback: string; scale: number }[] = [];

  constructor(private input: Input, root: HTMLElement = document.body, private host: TouchHost = {}) {
    const el = document.createElement('div');
    el.className = 'touch';
    el.innerHTML = `<div class="look"></div><div class="stick"><b></b><i></i></div><div class="tbtns"></div><div class="textra"></div><div class="tmenu"></div>`;
    this.el = el;
    const stick = el.querySelector('.stick') as HTMLElement;
    const knob = stick.querySelector('i') as HTMLElement;
    const look = el.querySelector('.look') as HTMLElement;

    stick.addEventListener('pointerdown', (e) => {
      this.stickId = e.pointerId; stick.setPointerCapture(e.pointerId);
      const r = stick.getBoundingClientRect(); this.stickC = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      this.moveStick(e.clientX, e.clientY, knob, r.width / 2);
    });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === this.stickId) this.moveStick(e.clientX, e.clientY, knob, stick.getBoundingClientRect().width / 2); });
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

    const add = (box: HTMLElement, b: Btn, tap: boolean, scale: number) => {
      const d = document.createElement('div');
      d.className = 'tb'; d.dataset.action = b.a;
      d.setAttribute('aria-label', UIS.touch[b.a] ?? b.a);
      d.innerHTML = glyph(b.g, { scale });
      if (b.spell !== undefined) this.spellBtns.push({ el: d, i: b.spell, fallback: b.g, scale });
      if (tap) {
        d.addEventListener('pointerdown', (e) => { e.preventDefault(); input.press(b.a); d.classList.add('on'); setTimeout(() => { input.release(b.a); d.classList.remove('on'); }, 60); });
      } else {
        d.addEventListener('pointerdown', (e) => { e.preventDefault(); d.setPointerCapture(e.pointerId); input.press(b.a); d.classList.add('on'); });
        const up = () => { input.release(b.a); d.classList.remove('on'); };
        d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
      }
      box.appendChild(d);
    };
    const btns = el.querySelector('.tbtns') as HTMLElement;
    for (const b of BUTTONS) add(btns, b, false, 2);
    const extra = el.querySelector('.textra') as HTMLElement;
    for (const b of EXTRA) add(extra, b, false, 1);
    const menu = el.querySelector('.tmenu') as HTMLElement;
    for (const m of MENU) add(menu, m, true, 1);
    root.appendChild(el);
    this.show(false);
  }

  private moveStick(x: number, y: number, knob: HTMLElement, R: number) {
    let dx = x - this.stickC.x, dy = y - this.stickC.y;
    const len = Math.hypot(dx, dy);
    if (len > R) { dx *= R / len; dy *= R / len; }
    // the knob lives on the interface grid: screen pixels -> interface pixels, snapped
    const u = uiUnit();
    knob.style.transform = `translate(${Math.round(dx / u)}px, ${Math.round(dy / u)}px)`;
    this.input.touchMove.x = dx / R;
    this.input.touchMove.y = -dy / R;
  }

  /** Spell buttons show the spell that sits in that quick slot; an empty slot is dimmed. */
  private refresh() {
    const bar = this.host.state?.hotbar;
    if (!bar) return;
    for (const b of this.spellBtns) {
      const sp = bar[b.i] ? SPELLS[bar[b.i]!] : null;
      setHtml(b.el, glyph(sp ? iconId(sp.icon, sp.id) : b.fallback, { scale: b.scale }));
      b.el.classList.toggle('none', !sp);
    }
  }

  show(on: boolean) {
    this.el.style.display = on ? '' : 'none';
    if (on) this.refresh();
  }
}
