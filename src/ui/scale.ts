/**
 * One pixel grid for the whole interface. The unit u = max(1, round(window height / 540)) screen pixels.
 * Every interface root is laid out in plain px at 1x and scaled up by u as a whole, so each size is a
 * whole multiple of u by construction and nothing lands between pixels.
 */
export const BASE_LINES = 540;

let u = 1, W = 1280, H = 720;
let ready = false;
const roots = new Set<HTMLElement>();
const subs: ((u: number, w: number, h: number) => void)[] = [];

function fit(el: HTMLElement) {
  el.style.width = W + 'px';
  el.style.height = H + 'px';
  el.style.transform = `scale(${u})`;
  el.classList.toggle('short', H < 440);
  el.classList.toggle('narrow', W < 880);
  el.classList.toggle('roomy', H >= 640 && W >= 1100);
}

function apply() {
  u = Math.max(1, Math.round(window.innerHeight / BASE_LINES));
  W = 2 * Math.ceil(window.innerWidth / (2 * u));
  H = 2 * Math.ceil(window.innerHeight / (2 * u));
  document.documentElement.style.setProperty('--u', u + 'px');
  for (const el of roots) fit(el);
  for (const f of subs) f(u, W, H);
}

function init() {
  if (ready || typeof window === 'undefined') return;
  ready = true;
  apply();
  window.addEventListener('resize', apply);
}

/** Screen pixels per interface pixel. */
export function uiUnit(): number { init(); return u; }
/** Size of the interface in its own pixels. */
export function uiSize(): { w: number; h: number } { init(); return { w: W, h: H }; }
/** Makes an element an interface root: sized in interface pixels, scaled to the screen, kept so on resize. */
export function fitRoot(el: HTMLElement): void { init(); roots.add(el); fit(el); }
export function dropRoot(el: HTMLElement): void { roots.delete(el); }
/** Calls fn now and after every change of size. */
export function onScale(fn: (u: number, w: number, h: number) => void): void { init(); subs.push(fn); fn(u, W, H); }
