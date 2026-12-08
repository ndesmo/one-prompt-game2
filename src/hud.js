// The on-screen interface: task, gauges, the marker that points at the next objective, banners.
import * as THREE from 'three';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const v = new THREE.Vector3();

export class Hud {
  constructor() {
    this.el = $('hud');
    this.bannerTimer = 0;
    this.hintTimer = 0;
    this.lastTask = '';
  }

  show(on) { this.el.classList.toggle('hidden', !on); }

  banner(html, secs = 3) {
    const b = $('banner');
    b.innerHTML = html;
    b.style.opacity = 1;
    this.bannerTimer = secs;
  }

  hint(html, secs = 6) {
    const h = $('hint');
    h.innerHTML = html;
    h.style.opacity = html ? 1 : 0;
    this.hintTimer = secs;
  }

  update(sim, camera, dt) {
    if (this.bannerTimer > 0 && (this.bannerTimer -= dt) <= 0) $('banner').style.opacity = 0;
    if (this.hintTimer > 0 && (this.hintTimer -= dt) <= 0) $('hint').style.opacity = 0;
    const p = sim.plane;
    $('spd').textContent = Math.round(p.speed * 1.944);
    $('alt').textContent = Math.round(Math.max(0, p.y - 1.55) * 3.281 / 10) * 10;
    $('boostBar').style.width = (p.boost * 100).toFixed(0) + '%';

    const n = sim.world.targets.length;
    const obj = sim.objective();
    const task = obj.kind === 'drop' ? `Delivery ${sim.leg + 1} of ${n}|${obj.name}` : `Last light|Land at ${obj.name}`;
    if (task !== this.lastTask) {
      this.lastTask = task;
      const [a, b] = task.split('|');
      $('taskCount').textContent = a;
      $('taskName').textContent = b;
    }

    // marker
    const m = $('marker');
    const w = window.innerWidth, h = window.innerHeight;
    v.set(obj.x, obj.y + (obj.kind === 'drop' ? 6 : 10), obj.z);
    const dist = Math.hypot(obj.x - p.x, obj.z - p.z);
    v.project(camera);
    let sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
    const behind = v.z > 1;
    const pad = 46;
    let rot = 180, off = false;
    if (behind) { sx = w - sx; sy = h - sy; }
    if (behind || sx < pad || sx > w - pad || sy < pad || sy > h - pad) {
      off = true;
      const cx = w / 2, cy = h / 2;
      let dx = sx - cx, dy = sy - cy;
      if (behind) { const l = Math.hypot(dx, dy) || 1; dx = (dx / l) * w; dy = (dy / l) * w; }
      const k = Math.min((cx - pad) / Math.abs(dx || 1e-6), (cy - pad) / Math.abs(dy || 1e-6));
      sx = cx + dx * k; sy = cy + dy * k;
      rot = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    }
    m.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    $('markerArrow').style.transform = `rotate(${rot}deg)`;
    const lbl = $('markerLabel');
    lbl.textContent = dist > 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist / 10) * 10 + ' m';
    lbl.style.left = sx > w - 120 ? '-70px' : '14px';
    m.style.opacity = sim.phase === 'play' ? 1 : 0;
  }
}
