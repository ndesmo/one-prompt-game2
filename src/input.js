// Turns keyboard, mouse and touch into one control state the simulation reads.
// Keyboard: A/D bank, W/S pitch, Shift boost, C slow, Space drop.
// Mouse: hold the left button and drag to steer; right button drops.
// Touch: tilt the phone (if allowed) or drag with the left thumb; DROP, BOOST and SLOW buttons.
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const STICK_R = 62; // pixels of drag for full deflection

export class Input {
  constructor(el) {
    this.keys = new Set();
    this.ctrl = { x: 0, y: 0, boost: false, slow: false, drop: false, start: false };
    this.invert = false;
    this.stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.tilt = { on: false, wanted: true, x: 0, y: 0, zero: null, seen: false };
    this.btn = { boost: false, slow: false };
    this.onPause = null;
    this.onAny = null;
    this.onRestart = null;
    this.onTap = null;
    this._sx = 0; this._sy = 0;
    this.el = el;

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
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.endStick(); this.btn.boost = this.btn.slow = false; });

    // steering by drag: mouse anywhere, touch on the left two thirds of the screen
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.setTouch();
      this.onTap && this.onTap(e);
      if (e.pointerType === 'mouse' && e.button === 2) { this.ctrl.drop = true; return; }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (this.stick.id !== null) return;
      this.stick.id = e.pointerId;
      this.stick.ox = e.clientX; this.stick.oy = e.clientY;
      this.stick.x = this.stick.y = 0;
      try { el.setPointerCapture(e.pointerId); } catch {}
      if (e.pointerType === 'touch') this.showStick(e.clientX, e.clientY, 0, 0);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stick.id) return;
      let dx = (e.clientX - this.stick.ox) / STICK_R, dy = (e.clientY - this.stick.oy) / STICK_R;
      const l = Math.hypot(dx, dy);
      if (l > 1) {
        // the origin follows a thumb that has gone past the edge, so reversing is immediate
        this.stick.ox += (dx - dx / l) * STICK_R; this.stick.oy += (dy - dy / l) * STICK_R;
        dx /= l; dy /= l;
      }
      this.stick.x = dx; this.stick.y = dy;
      if (e.pointerType === 'touch') this.showStick(this.stick.ox, this.stick.oy, dx, dy);
    });
    const up = (e) => { if (e.pointerId === this.stick.id) this.endStick(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    // touch buttons
    const hold = (id, key) => {
      const b = $(id);
      if (!b) return;
      const set = (v) => (e) => { e.preventDefault(); this.btn[key] = v; b.classList.toggle('on', v); };
      b.addEventListener('pointerdown', (e) => { try { b.setPointerCapture(e.pointerId); } catch {} set(true)(e); });
      b.addEventListener('pointerup', set(false));
      b.addEventListener('pointercancel', set(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold('btnBoost', 'boost');
    hold('btnSlow', 'slow');
    const drop = $('btnDrop');
    if (drop) drop.addEventListener('pointerdown', (e) => { e.preventDefault(); this.ctrl.drop = true; drop.classList.add('on'); setTimeout(() => drop.classList.remove('on'), 160); });
    const tb = $('btnTilt');
    if (tb) tb.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.tilt.wanted = !this.tilt.wanted;
      if (this.tilt.wanted) { this.tilt.zero = null; this.enableTilt(); }
      this.showTilt();
    });
    const pb = $('btnPause');
    if (pb) pb.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onPause && this.onPause(); });
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches) this.setTouch();
  }

  get touch() { return document.body.classList.contains('touch'); }
  setTouch() { if (!this.touch) { document.body.classList.add('touch'); this.showTilt(); } }

  showStick(ox, oy, dx, dy) {
    const s = $('stick'), k = $('stickKnob');
    if (!s) return;
    s.style.display = 'block';
    s.style.left = ox + 'px'; s.style.top = oy + 'px';
    k.style.transform = `translate(${dx * STICK_R}px, ${dy * STICK_R}px)`;
  }

  endStick() {
    this.stick.id = null; this.stick.x = this.stick.y = 0;
    const s = $('stick');
    if (s) s.style.display = 'none';
  }

  showTilt() {
    const tb = $('btnTilt');
    if (tb) { tb.textContent = this.tilt.wanted && this.tilt.seen ? 'TILT ON' : this.tilt.wanted ? 'TILT …' : 'TILT OFF'; tb.classList.toggle('on', this.tilt.wanted && this.tilt.seen); }
  }

  // Must be called from a tap: iOS only grants motion access from a user gesture.
  enableTilt() {
    if (this.tilt.on || typeof window.DeviceOrientationEvent === 'undefined') return;
    const listen = () => {
      this.tilt.on = true;
      window.addEventListener('deviceorientation', (e) => this.onOrient(e));
    };
    const D = window.DeviceOrientationEvent;
    if (typeof D.requestPermission === 'function') D.requestPermission().then((r) => { if (r === 'granted') listen(); }).catch(() => {});
    else listen();
  }

  onOrient(e) {
    if (e.beta == null || e.gamma == null) return;
    const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    let roll, pitch;
    if (ang === 90) { roll = e.beta; pitch = e.gamma; }
    else if (ang === 270 || ang === -90) { roll = -e.beta; pitch = -e.gamma; }
    else { roll = e.gamma; pitch = e.beta; }
    if (this.tilt.zero == null) this.tilt.zero = pitch; // however the phone is held at the start is level flight
    const dead = (v) => (Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92);
    this.tilt.x = dead(clamp(roll / 26, -1, 1));
    this.tilt.y = dead(clamp((pitch - this.tilt.zero) / 20, -1, 1));
    if (!this.tilt.seen) { this.tilt.seen = true; this.showTilt(); }
  }

  recentre() { this.tilt.zero = null; }

  // Called once per simulation step.
  sample(dt) {
    const k = this.keys, c = this.ctrl;
    let x = 0, y = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;
    // keys ramp quickly rather than snapping, which takes the twitch out of digital input
    const rate = 9;
    this._sx += clamp(x - this._sx, -rate * dt, rate * dt);
    this._sy += clamp(y - this._sy, -rate * dt, rate * dt);
    let ox = this._sx + this.stick.x, oy = this._sy + this.stick.y;
    if (this.tilt.on && this.tilt.wanted && this.tilt.seen) { ox += this.tilt.x; oy += this.tilt.y; }
    if (this.invert) oy = -oy;
    c.x = clamp(ox, -1, 1);
    c.y = clamp(oy, -1, 1);
    c.boost = k.has('ShiftLeft') || k.has('ShiftRight') || this.btn.boost;
    // Ctrl is deliberately not a game key: Ctrl+W, Ctrl+S and Ctrl+D are browser shortcuts.
    c.slow = k.has('KeyC') || k.has('KeyX') || k.has('KeyQ') || this.btn.slow;
    return c;
  }
}
