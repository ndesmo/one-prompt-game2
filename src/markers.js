// Things that guide and respond: rings, target smoke, the aiming circle, mail sacks,
// and the plane's own wake, spray and vapour.
import * as THREE from 'three';
import { clamp, mulberry32 } from './util.js';
import { RADII, FLOAT_H } from './world.js';
import { Ribbon, Particles } from './fx.js';
import { waveHeight } from './ocean.js';

const HDR = (r, g, b, k) => new THREE.Color(r * k, g * k, b * k);

export class Markers {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.rng = mulberry32(99);
    this.time = 0;

    // rings: a thin bright hoop, a fainter outer hoop, and a breath of light across the opening
    this.gates = new Map();
    const hoop = new THREE.TorusGeometry(24, 0.28, 8, 72);
    const outer = new THREE.TorusGeometry(26.2, 0.1, 6, 72);
    const disc = new THREE.CircleGeometry(24, 48);
    for (const g of world.gates) {
      const grp = new THREE.Group();
      const m1 = new THREE.MeshBasicMaterial({ color: HDR(1, 0.82, 0.45, 3.2), transparent: true, fog: false });
      const m2 = new THREE.MeshBasicMaterial({ color: HDR(1, 0.9, 0.7, 1.2), transparent: true, opacity: 0.6, fog: false });
      const m3 = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false, fog: false });
      grp.add(new THREE.Mesh(hoop, m1), new THREE.Mesh(outer, m2), new THREE.Mesh(disc, m3));
      grp.position.set(g.x, g.y, g.z);
      grp.rotation.y = g.yaw;
      grp.userData = { mats: [m1, m2, m3], pop: 0 };
      scene.add(grp);
      this.gates.set(g, grp);
    }

    // predicted impact: a circle on the surface under where a sack would land
    this.impactRing = new THREE.Mesh(
      new THREE.RingGeometry(3.4, 4.3, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false, fog: false })
    );
    this.impactDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.7, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false, fog: false })
    );
    this.impactRing.renderOrder = this.impactDot.renderOrder = 10;
    this.impactRing.add(this.impactDot);
    scene.add(this.impactRing);

    // sacks
    const sg = new THREE.SphereGeometry(0.42, 10, 8);
    sg.scale(1, 1.25, 0.8);
    this.sackGeo = sg;
    this.sackMat = new THREE.MeshStandardMaterial({ color: 0xb89a66, roughness: 0.95 });
    this.tieMat = new THREE.MeshStandardMaterial({ color: 0xa3221a, roughness: 0.7 });
    this.tieGeo = new THREE.TorusGeometry(0.2, 0.06, 6, 12).rotateX(Math.PI / 2).translate(0, 0.42, 0);
    this.sacks = new Map();

    // effects
    this.particles = new Particles(scene);
    const wake = { max: 220, life: 8, flat: true, onWater: true, width0: 0.5, widthGrow: 1.3, opacity: 0.8 };
    this.wakes = [new Ribbon(scene, wake), new Ribbon(scene, wake)];
    const vap = { max: 70, life: 0.7, flat: false, width0: 0.03, widthGrow: 0.3, opacity: 0.16, lit: 0.0, color: [0.9, 0.9, 0.9] };
    this.vapour = [new Ribbon(scene, vap), new Ribbon(scene, vap)];
    this.lastWake = [null, null];
    this.lastVap = [null, null];
    this.smokeAcc = 0;
    this.sprayAcc = 0;
  }

  onEvent(ev, sim) {
    const P = this.particles, r = this.rng;
    if (ev.type === 'splash') {
      const n = Math.round(30 * ev.strength);
      for (let i = 0; i < n; i++) {
        const a = r() * 6.283, s = (2 + r() * 6) * ev.strength;
        P.spawn(ev.x + Math.cos(a) * 1.5, 0.3, ev.z + Math.sin(a) * 1.5, Math.cos(a) * s + sim.plane.vx * 0.3, 3 + r() * 7 * ev.strength, Math.sin(a) * s + sim.plane.vz * 0.3,
          { size: 0.6, grow: 2.8, life: 0.9 + r() * 0.7, alpha: 0.55 });
      }
    } else if (ev.type === 'crash') {
      for (let i = 0; i < 26; i++) {
        P.spawn(ev.x, ev.y, ev.z, (r() - 0.5) * 14, r() * 9, (r() - 0.5) * 14, { size: 1.2, grow: 5, life: 1.6 + r(), alpha: 0.5, kind: 2, gravity: -1, drag: 1.6 });
      }
    } else if (ev.type === 'gate') {
      const grp = this.gates.get(ev.gate);
      if (grp) grp.userData.pop = 0.0001;
    } else if (ev.type === 'delivered' || ev.type === 'miss' || ev.type === 'sackLost') {
      const wet = ev.y < 1;
      for (let i = 0; i < (wet ? 22 : 12); i++) {
        const a = r() * 6.283, s = 1 + r() * 4;
        if (wet) P.spawn(ev.x, 0.3, ev.z, Math.cos(a) * s, 4 + r() * 6, Math.sin(a) * s, { size: 0.5, grow: 2.2, life: 0.9 + r() * 0.5, alpha: 0.6 });
        else P.spawn(ev.x, ev.y + 0.4, ev.z, Math.cos(a) * s, 1 + r() * 2, Math.sin(a) * s, { size: 0.8, grow: 2.5, life: 1.2, alpha: 0.3, gravity: 0, drag: 2, kind: 0 });
      }
    }
  }

  update(sim, P, dt, camera, pixelScale) {
    // P: interpolated plane pose { x, y, z, yaw, pitch, roll }
    this.time = sim.tick / 60;
    const t = this.time, b = sim.plane, r = this.rng;
    const playing = sim.phase === 'play';

    // rings
    let next = null;
    for (const g of sim.currentLeg.gates) if (!sim.gateDone.has(g)) { next = g; break; }
    for (const [g, grp] of this.gates) {
      const u = grp.userData;
      const done = sim.gateDone.has(g);
      const live = g.leg === sim.leg && playing;
      if (u.pop > 0) {
        u.pop += dt * 2.2;
        grp.scale.setScalar(1 + u.pop * 0.8);
        const o = Math.max(0, 1 - u.pop);
        u.mats[0].opacity = o; u.mats[1].opacity = o * 0.6; u.mats[2].opacity = o * 0.25;
        grp.visible = u.pop < 1;
        continue;
      }
      grp.visible = live && !done;
      if (!grp.visible) continue;
      const isNext = g === next;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3);
      u.mats[0].opacity = isNext ? 0.85 + 0.15 * pulse : 0.4;
      u.mats[1].opacity = isNext ? 0.35 + 0.3 * pulse : 0.15;
      u.mats[2].opacity = isNext ? 0.04 + 0.03 * pulse : 0.02;
      grp.children[1].rotation.z = t * 0.2;
    }

    // signal smoke on the current target
    const leg = sim.currentLeg;
    if (leg.target && playing) {
      this.smokeAcc += dt;
      const tp = sim.targetPos(leg.target);
      while (this.smokeAcc > 0.11) {
        this.smokeAcc -= 0.11;
        this.particles.spawn(tp.x + (r() - 0.5) * 1.5, tp.y + 1.5, tp.z + (r() - 0.5) * 1.5, 1.6 + r() * 1.2, 6.5 + r() * 2, 0.8 + r(),
          { size: 1.6, grow: 2.1, life: 13, alpha: 0.5, kind: 1, gravity: -0.25, drag: 0.12 });
      }
    }

    // aiming circle
    const im = sim.impact;
    const show = im.valid && playing && Math.hypot(im.x - P.x, im.z - P.z) < 700;
    this.impactRing.visible = show;
    if (show) {
      this.impactRing.position.set(im.x, im.y + 0.4 + (im.y < 1 ? waveHeight(im.x, im.z, t) : 0), im.z);
      const s = clamp(Math.hypot(im.x - camera.position.x, im.y - camera.position.y, im.z - camera.position.z) / 110, 0.7, 6);
      this.impactRing.scale.setScalar(s);
      const c = im.dist <= RADII.bull ? 0x6dff7c : im.dist <= RADII.good ? 0xc9ff6a : im.dist <= RADII.ok ? 0xffd45a : 0xffffff;
      this.impactRing.material.color.setHex(c);
      this.impactDot.material.color.setHex(c);
    }

    // sacks, each with a red streamer
    const seen = new Set();
    for (const s of sim.sacks) {
      let o = this.sacks.get(s);
      if (!o) {
        const mesh = new THREE.Group();
        mesh.add(new THREE.Mesh(this.sackGeo, this.sackMat), new THREE.Mesh(this.tieGeo, this.tieMat));
        this.scene.add(mesh);
        o = { mesh, tail: new Ribbon(this.scene, { max: 40, life: 0.32, flat: false, width0: 0.07, widthGrow: 0, opacity: 0.9, color: [0.6, 0.06, 0.04], lit: 0.0 }) };
        this.sacks.set(s, o);
      }
      const floaty = s.state !== 'fall' && s.y < 1 ? waveHeight(s.x, s.z, t) * 0.9 - 0.1 : 0;
      o.mesh.position.set(s.x, s.y + 0.3 + floaty, s.z);
      if (s.state === 'fall') { o.mesh.rotation.set(s.age * 2.5 + s.rot, s.rot, s.age * 1.7); o.tail.add(s.x, s.y + 0.6, s.z); }
      else o.mesh.rotation.set(1.2, s.rot, 0.2 + Math.sin(t * 1.3 + s.rot) * 0.1);
      o.tail.update(dt, camera, t);
      seen.add(s);
    }
    for (const [s, o] of this.sacks) if (!seen.has(s)) {
      this.scene.remove(o.mesh); this.scene.remove(o.tail.mesh);
      o.tail.mesh.geometry.dispose(); o.tail.mat.dispose();
      this.sacks.delete(s);
    }

    // plane axes for placing effects
    const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw);
    const fx = -sy, fz = -cy, rx = cy, rz = -sy;
    const alive = b.crashed <= 0;

    // float wakes and spray
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const wx = P.x + rx * side * 1.42 - fx * 0.4, wz = P.z + rz * side * 1.42 - fz * 0.4;
      if (b.onWater && alive && b.speed > 1.2) {
        const l = this.lastWake[i];
        if (!l || Math.hypot(wx - l.x, wz - l.z) > 1.1) {
          this.wakes[i].add(wx, 0, wz, clamp(b.speed / 16, 0.15, 1));
          this.lastWake[i] = { x: wx, z: wz };
        }
      } else if (this.lastWake[i]) { this.wakes[i].cut(); this.lastWake[i] = null; }
      this.wakes[i].update(dt, camera, t);
    }
    if (b.onWater && alive && b.speed > 5) {
      this.sprayAcc += dt * b.speed * 3.0;
      while (this.sprayAcc > 1) {
        this.sprayAcc -= 1;
        const side = r() < 0.5 ? -1 : 1;
        const out = side * (0.3 + r() * 0.5) + (r() - 0.5) * 0.4;
        const along = 0.5 - r() * 2.5;
        const k = clamp(b.speed / 30, 0.2, 1);
        this.particles.spawn(P.x + rx * (side * 1.42 + out) + fx * along, 0.15, P.z + rz * (side * 1.42 + out) + fz * along,
          b.vx * 0.8 + rx * out * 8 * k, (1.5 + r() * 4.0) * k, b.vz * 0.8 + rz * out * 8 * k,
          { size: 0.22, grow: 1.1 * k + 0.4, life: 0.45 + r() * 0.5, alpha: 0.3 * k + 0.08, drag: 1.2 });
      }
    }

    // wingtip vapour in hard turns and at full boost
    const want = alive && !b.onWater && (b.gload > 1.55 || b.speed > 60);
    const cr = Math.cos(P.roll), sr = Math.sin(P.roll);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const span = 5.5 * side;
      const vx = P.x + rx * cr * span - fx * 0.4, vy = P.y + 1.25 - sr * span, vz = P.z + rz * cr * span - fz * 0.4;
      if (want) {
        const l = this.lastVap[i];
        if (!l || Math.hypot(vx - l.x, vy - l.y, vz - l.z) > 1.6) {
          this.vapour[i].add(vx, vy, vz, clamp(Math.max((b.gload - 1.4) * 1.3, (b.speed - 58) / 10), 0, 1));
          this.lastVap[i] = { x: vx, y: vy, z: vz };
        }
      } else if (this.lastVap[i]) { this.vapour[i].cut(); this.lastVap[i] = null; }
      this.vapour[i].update(dt, camera, t);
    }

    this.particles.update(dt, pixelScale);
  }
}
