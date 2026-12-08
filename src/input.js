// Turns keyboard, mouse and touch into one control state the simulation reads.
import { clamp } from './util.js';

export class Input {
  constructor(el) {
    this.keys = new Set();
    this.ctrl = { x: 0, y: 0, boost: false, slow: false, drop: false, start: false };
    this.invert = false;
    this.mouse = { active: false, x: 0, y: 0, boost: false };
    this.touch = { active: false, x: 0, y: 0, boost: false, slow: false };
    this.onPause = null;
    this.onAny = null;
    this.onRestart = null;
    this._sx = 0; this._sy = 0;
    const kd = (e) => {
      if (e.repeat) return;
      const c = e.code;
      this.keys.add(c);
      if (c === 'Space') { this.ctrl.drop = true; this.ctrl.start = true; e.preventDefault(); }
      if (c === 'Enter') this.ctrl.start = true;
      if (c === 'KeyI') this.invert = !this.invert;
      if (c === 'KeyP' || c === 'Escape') this.onPause && this.onPause();
      if (c === 'KeyR') this.onRestart && this.onRestart();
      if (c.startsWith('Arrow') || c === 'Tab') e.preventDefault();
      this.onAny && this.onAny(e);
    };
    const ku = (e) => this.keys.delete(e.code);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', () => this.keys.clear());
    this.el = el;
  }

  // Called once per simulation step.
  sample(dt) {
    const k = this.keys, c = this.ctrl;
    let x = 0, y = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;
    if (this.invert) y = -y;
    // keys ramp quickly rather than snapping, which takes the twitch out of digital input
    const rate = 9;
    this._sx += clamp(x - this._sx, -rate * dt, rate * dt);
    this._sy += clamp(y - this._sy, -rate * dt, rate * dt);
    let ox = this._sx, oy = this._sy;
    if (this.mouse.active) { ox += this.mouse.x; oy += this.mouse.y; }
    if (this.touch.active) { ox += this.touch.x; oy += this.touch.y; }
    c.x = clamp(ox, -1, 1);
    c.y = clamp(oy, -1, 1);
    c.boost = k.has('ShiftLeft') || k.has('ShiftRight') || this.mouse.boost || this.touch.boost;
    // Ctrl is deliberately not a game key: Ctrl+W, Ctrl+S and Ctrl+D are browser shortcuts.
    c.slow = k.has('KeyC') || k.has('KeyX') || k.has('KeyQ') || this.touch.slow;
    return c;
  }
}
