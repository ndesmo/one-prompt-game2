// The whole game state and its rules, advanced at a fixed 60 Hz. No rendering in here.
import { clamp, damp, lerp, mulberry32, angleDiff } from './util.js';
import { FLOAT_H, START, HOME, RADII, trawlerPos } from './world.js';

export const DT = 1 / 60;
const G = 9.81;
export const SPEED = { slow: 27, cruise: 44, boost: 68, liftoff: 30 };
const CRASH_TIME = 2.4;

export function forwardOf(yaw, pitch, out) {
  const cp = Math.cos(pitch);
  out.x = -Math.sin(yaw) * cp;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * cp;
  return out;
}

export class Sim {
  constructor(world, collider, opts = {}) {
    this.world = world;
    this.collider = collider;
    this.rng = mulberry32((world.seed || 1) * 7919 + 13);
    this.tick = 0;
    this.time = 0; // seconds of play since take-off was allowed
    this.events = []; // drained by the presentation layer each step
    this.phase = 'title'; // title | play | ending
    this.leg = 0;
    this.legTime = 0;
    this.todOverride = null;
    this.deliveries = []; // {target, grade, dist, attempts}
    this.attempts = 0;
    this.crashes = 0;
    this.gatesHit = 0;
    this.sacks = [];
    this.gateDone = new Set();
    this.plane = {
      x: START.x, y: FLOAT_H, z: START.z,
      vx: 0, vy: 0, vz: 0,
      yaw: START.yaw, pitch: 0, roll: 0,
      pitchVel: 0, rollVel: 0, yawRate: 0,
      speed: 0, throttle: 0,
      onWater: true, crashed: 0, boost: 1,
      gload: 1, flaps: 0, dropCooldown: 0, cx: 0, cy: 0,
      spin: [0, 0, 0],
    };
    this.prev = { ...this.plane };
    this.checkpoint = { x: START.x, y: FLOAT_H, z: START.z, yaw: START.yaw, onWater: true };
    this.trail = []; // recent safe states, for putting the plane back after a crash
    this.impact = { x: 0, y: 0, z: 0, valid: false, t: 0 };
    this.endTimer = 0;
    this.finalTime = 0;
    if (opts.leg != null) this.startAtLeg(opts.leg);
  }

  emit(type, data) {
    this.events.push({ type, ...data });
  }

  // Test hook and checkpoint helper: begin a given delivery already in the air.
  startAtLeg(n) {
    const legs = this.world.legs;
    n = clamp(n | 0, 0, legs.length - 1);
    this.phase = 'play';
    this.leg = n;
    this.legTime = 0;
    this.deliveries = [];
    for (let i = 0; i < n; i++) this.deliveries.push({ target: this.world.targets[i], grade: 'good', dist: 10, attempts: 1 });
    if (n === 0) return;
    const leg = legs[n];
    const p = this.plane;
    const dx = leg.to.x - leg.from.x, dz = leg.to.z - leg.from.z;
    const len = Math.hypot(dx, dz);
    p.x = leg.from.x + (dx / len) * 150;
    p.z = leg.from.z + (dz / len) * 150;
    p.y = Math.max(60, (this.world.targets[n - 1]?.y || 0) + 60);
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = 0; p.roll = 0; p.onWater = false; p.speed = SPEED.cruise; p.throttle = 0.8;
    p.vx = -Math.sin(p.yaw) * p.speed; p.vy = 0; p.vz = -Math.cos(p.yaw) * p.speed;
    this.checkpoint = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, onWater: false };
    this.prev = { ...p };
  }

  placePlane(x, y, z, yaw) {
    const p = this.plane;
    p.x = x; p.y = y; p.z = z;
    if (yaw != null) p.yaw = yaw;
    p.onWater = y <= FLOAT_H + 0.01;
    p.speed = p.onWater ? 0 : SPEED.cruise;
    p.throttle = p.onWater ? 0 : 0.8;
    p.pitch = 0; p.roll = 0;
    p.vx = -Math.sin(p.yaw) * p.speed; p.vy = 0; p.vz = -Math.cos(p.yaw) * p.speed;
    this.prev = { ...p };
    if (this.phase === 'title') this.phase = 'play';
  }

  // 0 = golden hour at take-off, 1 = deep dusk at landing.
  get tod() {
    if (this.todOverride != null) return this.todOverride;
    const n = this.world.legs.length;
    if (this.phase === 'ending') return 1;
    const within = clamp(this.legTime / 80, 0, 1);
    return clamp((this.leg + within) / n, 0, 1);
  }

  targetPos(target, t = this.time) {
    if (target.kind === 'boat') {
      const b = trawlerPos(target, t);
      return { x: b.x, y: target.y, z: b.z, heading: b.heading };
    }
    return { x: target.x, y: target.y, z: target.z, heading: 0 };
  }

  get currentLeg() {
    return this.world.legs[Math.min(this.leg, this.world.legs.length - 1)];
  }

  // Where the player should be heading right now.
  objective() {
    const leg = this.currentLeg;
    if (leg.target) return { ...this.targetPos(leg.target), kind: 'drop', name: leg.target.name };
    return { x: HOME.x, y: 0, z: HOME.z, kind: 'land', name: 'Harrow harbour' };
  }

  step(ctrl) {
    this.tick++;
    this.prev = { ...this.plane };
    if (this.phase === 'title') {
      if (ctrl.start) {
        this.phase = 'play';
        this.emit('start');
      }
      return;
    }
    if (this.phase === 'ending') {
      this.endTimer += DT;
      this.stepEndingPlane();
      this.stepSacks();
      return;
    }
    this.time += DT;
    this.legTime += DT;
    const p = this.plane;
    p.cx = ctrl.x; p.cy = ctrl.y;
    if (p.crashed > 0) this.stepCrash();
    else if (p.onWater) this.stepWater(ctrl);
    else this.stepAir(ctrl);
    if (p.crashed <= 0 && this.tick % 30 === 0) {
      this.trail.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, onWater: p.onWater, speed: p.speed, throttle: p.throttle });
      if (this.trail.length > 16) this.trail.shift();
    }
    this.stepDrop(ctrl);
    this.stepSacks();
    this.stepGates();
    this.stepMission();
    this.predictImpact();
  }

  stepAir(ctrl) {
    const p = this.plane;
    const x = clamp(ctrl.x, -1, 1), y = clamp(ctrl.y, -1, 1);

    // Roll toward the commanded bank with a little inertia.
    const targetRoll = x * 1.2;
    const rollAcc = (targetRoll - p.roll) * 14 - p.rollVel * 6.5;
    p.rollVel += rollAcc * DT;
    p.roll += p.rollVel * DT;

    // Pitch: stick commands a pitch rate; hands-off, the nose eases back to level.
    // Slowed right down near the sea with hands off, she settles gently: that is how you land.
    const settle = ctrl.slow && Math.abs(y) < 0.05 && p.y < 70 ? -0.075 : 0;
    const wantPitchVel = y * 0.95 - (Math.abs(y) < 0.05 ? (p.pitch - settle) * 0.55 : 0);
    p.pitchVel = damp(p.pitchVel, wantPitchVel, 7, DT);
    p.pitch = clamp(p.pitch + p.pitchVel * DT, -1.0, 1.0);
    if (Math.abs(p.pitch) >= 1.0) p.pitchVel = 0;

    // Coordinated turn from bank, tightened by pulling back.
    const v = Math.max(p.speed, 22);
    const pull = 1 + 0.75 * Math.max(0, y) * Math.min(1, Math.abs(p.roll) / 0.6);
    p.yawRate = (-(G * Math.tan(clamp(p.roll, -1.25, 1.25))) / v) * 1.75 * pull;
    p.yaw += p.yawRate * DT;

    // Throttle and speed.
    const boosting = ctrl.boost && p.boost > 0.02 && !ctrl.slow;
    const wantThrottle = ctrl.slow ? 0.45 : boosting ? 1.25 : 0.8;
    p.throttle = damp(p.throttle, wantThrottle, 3, DT);
    if (boosting) p.boost = Math.max(0, p.boost - DT / 9);
    else p.boost = Math.min(1, p.boost + DT / 40);
    p.flaps = damp(p.flaps, ctrl.slow ? 1 : 0, 4, DT);
    const targetSpeed = ctrl.slow ? SPEED.slow : boosting ? SPEED.boost : SPEED.cruise;
    const acc = (targetSpeed - p.speed) * (targetSpeed > p.speed ? 0.9 : 0.7) - G * Math.sin(p.pitch) * 0.55;
    p.speed = clamp(p.speed + acc * DT, 18, 82);

    // Velocity follows the nose with a touch of lag, which gives the plane weight.
    const cp = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
    const k = 1 - Math.exp(-5.5 * DT);
    let vx = lerp(p.vx, fx * p.speed, k), vy = lerp(p.vy, fy * p.speed, k), vz = lerp(p.vz, fz * p.speed, k);
    const vl = Math.hypot(vx, vy, vz) || 1;
    vx *= p.speed / vl; vy *= p.speed / vl; vz *= p.speed / vl;
    p.gload = damp(p.gload, 1 / Math.max(0.3, Math.cos(p.roll)) + p.pitchVel * p.speed / G * 0.5, 6, DT);
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.x += vx * DT; p.y += vy * DT; p.z += vz * DT;

    // Ceiling: thin air gently pushes the nose down.
    if (p.y > 520) p.pitch = damp(p.pitch, Math.min(p.pitch, -0.1), 1.5, DT);

    // Sea.
    if (p.y <= FLOAT_H) {
      const soft = p.vy > -10 && p.pitch > -0.3 && Math.abs(p.roll) < 0.7;
      if (soft) {
        p.onWater = true;
        p.y = FLOAT_H;
        this.emit('splash', { strength: clamp(-p.vy / 6 + p.speed / 60, 0.3, 1.5), x: p.x, z: p.z });
        p.vy = 0;
        p.pitchVel = 0;
      } else {
        this.crash('sea');
        return;
      }
    }
    // Rock.
    if (this.hitsRock()) this.crash('rock');
  }

  hitsRock() {
    const p = this.plane, c = this.collider;
    if (!c) return false;
    if (c.hitSphere(p.x, p.y, p.z, 1.6)) return true;
    // wing tips
    const cr = Math.cos(p.roll), sr = Math.sin(p.roll);
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw); // plane's right, level
    const span = 4.8;
    const ox = rx * cr * span, oy = -sr * span, oz = rz * cr * span;
    return c.hitSphere(p.x + ox, p.y + oy, p.z + oz, 0.8) || c.hitSphere(p.x - ox, p.y - oy, p.z - oz, 0.8);
  }

  stepWater(ctrl) {
    const p = this.plane;
    const x = clamp(ctrl.x, -1, 1), y = clamp(ctrl.y, -1, 1);
    // On the water the throttle stays where you leave it: Shift opens it, Ctrl closes it.
    if (ctrl.boost) p.throttle = Math.min(1.1, p.throttle + DT * 1.6);
    else if (ctrl.slow) p.throttle = Math.max(0, p.throttle - DT * 1.4);
    else if (p.throttle > 0.3) p.throttle = Math.max(0.3, p.throttle - DT * 0.25); // eases back if left alone
    p.flaps = damp(p.flaps, ctrl.slow ? 1 : 0.3, 4, DT);
    p.boost = Math.min(1, p.boost + DT / 40);

    const thrust = p.throttle * 11.5;
    const drag = 0.9 + 0.0085 * p.speed * p.speed + (ctrl.slow ? 2.2 : 0);
    p.speed = Math.max(0, p.speed + (thrust - (p.speed > 0.05 ? drag : Math.min(drag, thrust))) * DT);

    const steer = clamp(p.speed / 9, 0.25, 1) * (p.speed < 0.3 ? 0.4 : 1);
    p.yawRate = damp(p.yawRate, -x * 0.75 * steer, 4, DT);
    p.yaw += p.yawRate * DT;
    p.roll = damp(p.roll, x * 0.16 * clamp(p.speed / 20, 0, 1), 4, DT);
    p.rollVel = 0;
    const plane = clamp(p.speed / SPEED.liftoff, 0, 1);
    p.pitch = damp(p.pitch, 0.02 + 0.07 * plane * (1 - plane * 0.5) + Math.max(0, y) * 0.1 * plane, 4, DT);
    p.pitchVel = 0;
    p.vx = -Math.sin(p.yaw) * p.speed; p.vz = -Math.cos(p.yaw) * p.speed; p.vy = 0;
    p.x += p.vx * DT; p.z += p.vz * DT; p.y = FLOAT_H;
    p.gload = 1;

    if (p.speed > SPEED.liftoff && (y > 0.25 || p.speed > SPEED.liftoff + 5) && p.throttle > 0.5) {
      p.onWater = false;
      p.pitch = 0.1;
      p.pitchVel = 0.25;
      p.vy = 2;
      p.y = FLOAT_H + 0.05;
      this.emit('liftoff', {});
    }
    if (this.hitsRock()) {
      if (p.speed > 9) this.crash('rock');
      else {
        // nudging the shore at taxi speed just stops you
        p.x -= p.vx * DT * 2; p.z -= p.vz * DT * 2;
        p.speed = 0; p.throttle = 0;
      }
    }
  }

  crash(kind) {
    const p = this.plane;
    if (p.crashed > 0) return;
    p.crashed = CRASH_TIME;
    this.crashes++;
    p.spin = [(this.rng() - 0.5) * 5, (this.rng() - 0.5) * 3, (this.rng() - 0.5) * 7];
    if (kind === 'rock') { p.vx *= -0.25; p.vz *= -0.25; p.vy = Math.abs(p.vy) * 0.3 + 3; }
    else { p.vx *= 0.4; p.vz *= 0.4; p.vy = 2; }
    this.emit('crash', { kind, x: p.x, y: p.y, z: p.z });
  }

  stepCrash() {
    const p = this.plane;
    p.crashed -= DT;
    p.vy -= G * 1.4 * DT;
    p.x += p.vx * DT; p.y += p.vy * DT; p.z += p.vz * DT;
    p.pitch += p.spin[0] * DT; p.yaw += p.spin[1] * DT; p.roll += p.spin[2] * DT;
    if (p.y < FLOAT_H - 0.6) {
      if (p.vy < -3) this.emit('splash', { strength: 1.5, x: p.x, z: p.z });
      p.y = FLOAT_H - 0.6; p.vy = 0; p.vx *= 0.9; p.vz *= 0.9;
      p.spin[0] *= 0.9; p.spin[1] *= 0.9; p.spin[2] *= 0.9;
    }
    if (p.crashed <= 0) this.respawn();
  }

  respawn() {
    const p = this.plane;
    // Go back about six seconds along the path actually flown, a little higher, wings level.
    let c = this.checkpoint;
    if (this.trail.length) {
      const i = Math.max(0, this.trail.length - 12);
      const t = this.trail[i];
      c = t.onWater ? { ...t } : { ...t, y: t.y + 12 };
      this.trail.length = i;
    }
    p.crashed = 0;
    p.x = c.x; p.y = c.y; p.z = c.z; p.yaw = c.yaw;
    p.pitch = 0; p.roll = 0; p.rollVel = 0; p.pitchVel = 0; p.yawRate = 0;
    p.onWater = c.onWater;
    p.speed = c.onWater ? 0 : SPEED.cruise;
    p.throttle = c.onWater ? 0 : 0.8;
    p.vx = -Math.sin(p.yaw) * p.speed; p.vy = 0; p.vz = -Math.cos(p.yaw) * p.speed;
    p.boost = Math.max(p.boost, 0.5);
    p.invuln = 1.0;
    this.prev = { ...p };
    this.emit('respawn', {});
  }

  stepDrop(ctrl) {
    const p = this.plane;
    p.dropCooldown = Math.max(0, p.dropCooldown - DT);
    if (!ctrl.drop) return;
    ctrl.drop = false;
    const leg = this.currentLeg;
    if (!leg.target || p.crashed > 0 || p.dropCooldown > 0 || p.onWater) return;
    p.dropCooldown = 0.8;
    this.attempts++;
    this.sacks.push({ x: p.x, y: p.y - 1.2, z: p.z, vx: p.vx, vy: p.vy - 1.5, vz: p.vz, age: 0, state: 'fall', target: leg.target, leg: this.leg, rot: this.rng() * 6 });
    this.emit('drop', {});
  }

  // One step of sack flight. Shared by the real sacks and the aiming prediction.
  static sackStep(s, dt) {
    const drag = 0.35;
    s.vx -= s.vx * drag * dt; s.vz -= s.vz * drag * dt;
    s.vy -= G * 1.6 * dt;
    if (s.vy < -34) s.vy = -34;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  }

  stepSacks() {
    for (const s of this.sacks) {
      s.age += DT;
      if (s.state !== 'fall') continue;
      Sim.sackStep(s, DT);
      const tp = this.targetPos(s.target);
      const d = Math.hypot(s.x - tp.x, s.z - tp.z);
      const landY = d < RADII.ok * 1.6 ? tp.y : 0;
      if (s.y <= landY) {
        s.y = landY;
        s.state = 'landed';
        s.age = 0;
        this.resolveSack(s, d);
      } else if (s.target.kind !== 'summit' && this.collider && s.age > 0.3 && this.collider.hitRock(s.x, s.y, s.z, 0.5)) {
        s.state = 'landed'; s.age = 0;
        this.resolveSack(s, 999);
      }
    }
    this.sacks = this.sacks.filter((s) => s.age < (s.state === 'fall' ? 30 : 14));
  }

  resolveSack(s, d) {
    if (s.leg !== this.leg || this.phase !== 'play') {
      this.emit('sackLost', { x: s.x, y: s.y, z: s.z, late: true });
      return;
    }
    // After a few misses the catch radius grows, so nobody is stuck on one delivery.
    const mercy = 1 + Math.max(0, this.attemptsThisLeg() - 2) * 0.35;
    let grade = null;
    if (d <= RADII.bull) grade = 'bullseye';
    else if (d <= RADII.good) grade = 'good';
    else if (d <= RADII.ok * mercy) grade = 'ok';
    if (!grade) {
      this.missesThisLeg = (this.missesThisLeg || 0) + 1;
      this.emit('miss', { x: s.x, y: s.y, z: s.z, dist: d });
      return;
    }
    s.state = 'delivered';
    this.deliveries.push({ target: s.target, grade, dist: d, attempts: (this.missesThisLeg || 0) + 1, time: this.legTime });
    this.emit('delivered', { grade, dist: d, target: s.target, x: s.x, y: s.y, z: s.z, index: this.leg });
    this.missesThisLeg = 0;
    this.leg++;
    this.legTime = 0;
    const p = this.plane;
    this.checkpoint = { x: p.x, y: Math.max(p.y, 40), z: p.z, yaw: p.yaw, onWater: false };
  }

  attemptsThisLeg() {
    return this.missesThisLeg || 0;
  }

  stepGates() {
    const p = this.plane;
    if (p.crashed > 0) return;
    const leg = this.currentLeg;
    for (const g of leg.gates) {
      if (this.gateDone.has(g)) continue;
      // plane crosses the gate's plane within its radius
      const nx = -Math.sin(g.yaw), nz = -Math.cos(g.yaw);
      const d0 = (this.prev.x - g.x) * nx + (this.prev.z - g.z) * nz;
      const d1 = (p.x - g.x) * nx + (p.z - g.z) * nz;
      if (d0 < 0 === d1 < 0) continue;
      const lat = Math.hypot(p.x - g.x - nx * d1, p.y - g.y, p.z - g.z - nz * d1);
      if (lat > g.r) continue;
      this.gateDone.add(g);
      this.gatesHit++;
      p.boost = Math.min(1, p.boost + 0.5);
      this.checkpoint = { x: g.x, y: g.y, z: g.z, yaw: p.yaw, onWater: false };
      this.emit('gate', { gate: g });
    }
  }

  stepMission() {
    const p = this.plane;
    if (this.leg >= this.world.targets.length && this.phase === 'play') {
      // Last leg: land in the harbour.
      const d = Math.hypot(p.x - HOME.x, p.z - HOME.z);
      if (p.onWater && d < 230 && p.speed < 16 && p.crashed <= 0) {
        this.phase = 'ending';
        this.finalTime = this.time;
        this.endTimer = 0;
        this.emit('landed', {});
      }
    }
  }

  stepEndingPlane() {
    // The plane taxis itself toward the jetty and settles.
    const p = this.plane;
    const want = Math.atan2(-(HOME.x + 40 - p.x), -(HOME.z - p.z));
    const d = Math.hypot(HOME.x + 40 - p.x, HOME.z - p.z);
    p.yaw += clamp(angleDiff(want, p.yaw), -0.4, 0.4) * DT * (d > 15 ? 1 : 0);
    p.throttle = damp(p.throttle, 0, 2, DT);
    p.speed = damp(p.speed, d > 25 ? 5 : 0, 0.8, DT);
    p.roll = damp(p.roll, 0, 3, DT);
    p.pitch = damp(p.pitch, 0.02, 3, DT);
    p.vx = -Math.sin(p.yaw) * p.speed; p.vz = -Math.cos(p.yaw) * p.speed; p.vy = 0;
    p.x += p.vx * DT; p.z += p.vz * DT; p.y = FLOAT_H;
  }

  predictImpact() {
    const p = this.plane, leg = this.currentLeg, im = this.impact;
    im.valid = false;
    if (!leg.target || p.onWater || p.crashed > 0) return;
    const s = { x: p.x, y: p.y - 1.2, z: p.z, vx: p.vx, vy: p.vy - 1.5, vz: p.vz };
    const tp0 = this.targetPos(leg.target);
    let t = 0;
    const h = 1 / 30;
    for (let i = 0; i < 600; i++) {
      Sim.sackStep(s, h);
      t += h;
      const d = Math.hypot(s.x - tp0.x, s.z - tp0.z);
      const landY = d < RADII.ok * 1.6 ? tp0.y : 0;
      if (s.y <= landY) {
        im.x = s.x; im.y = landY; im.z = s.z; im.t = t; im.valid = true;
        // for a moving target, report the miss distance against where it will be
        const tp = this.targetPos(leg.target, this.time + t);
        im.dist = Math.hypot(s.x - tp.x, s.z - tp.z);
        return;
      }
    }
  }

  summary() {
    const pts = { bullseye: 3, good: 2, ok: 1 };
    let score = 0;
    for (const d of this.deliveries) score += pts[d.grade] || 0;
    const max = this.world.targets.length * 3;
    const acc = score / max;
    const t = this.finalTime || this.time;
    let rank = 'Deckhand';
    const q = acc * 0.6 + clamp(1 - (t - 420) / 600, 0, 1) * 0.25 + clamp(1 - this.crashes / 6, 0, 1) * 0.15;
    if (q > 0.86) rank = 'Skerry Legend';
    else if (q > 0.7) rank = 'Post Captain';
    else if (q > 0.5) rank = 'Mail Pilot';
    else if (q > 0.3) rank = 'Relief Pilot';
    return { score, max, time: t, crashes: this.crashes, gates: this.gatesHit, gatesTotal: this.world.gates.length, rank, deliveries: this.deliveries };
  }
}
