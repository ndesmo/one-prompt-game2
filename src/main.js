import { buildWorld, HOME } from './world.js';
import { Sim, DT } from './sim.js';
import { loadRockVariants, RockSet } from './rocks.js';
import { Input } from './input.js';
import { View } from './view.js';
import { loadProps, PropSet } from './props.js';
import { Hud } from './hud.js';
import { GameAudio } from './audio.js';

const q = new URLSearchParams(location.search);
const num = (k) => (q.has(k) ? parseFloat(q.get(k)) : null);

const world = buildWorld(7);
const [rockVariants, propRoot] = await Promise.all([loadRockVariants(), loadProps()]);
const rockSet = new RockSet(world, rockVariants);
// The summit station goes on the flattest high ground the rock really has near its marked spot.
{
  const st = world.targets.find((t) => t.id === 'station');
  const ring = (x, z, r) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const h = rockSet.heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r); lo = Math.min(lo, h); hi = Math.max(hi, h); } return [lo, hi]; };
  let best = null;
  for (let dx = -70; dx <= 70; dx += 5) for (let dz = -70; dz <= 70; dz += 5) {
    const x = st.x + dx, z = st.z + dz;
    const c = rockSet.heightAt(x, z);
    if (!(c > 0)) continue;
    const [lo1] = ring(x, z, 10), [lo2] = ring(x, z, 22);
    const score = Math.min(c, lo1) * 1.0 + Math.min(lo1, lo2) * 0.6; // high, and still high all round
    if (!best || score > best.score) best = { x, z, score };
  }
  if (best) {
    st.x = best.x; st.z = best.z;
    const [, hi] = ring(st.x, st.z, 9);
    st.y = Math.round((Math.max(hi, rockSet.heightAt(st.x, st.z)) + 0.3) * 10) / 10;
  }
}
const propSet = new PropSet(world, propRoot);
const collider = {
  hitSphere: (x, y, z, r) => rockSet.hitSphere(x, y, z, r) || propSet.hitSphere(x, y, z, r),
  hitRock: (x, y, z, r) => rockSet.hitSphere(x, y, z, r),
};

const sim = new Sim(world, collider, { leg: num('leg') });
if (num('tod') != null) sim.todOverride = num('tod');
if (q.has('pos')) {
  const [x, y, z] = q.get('pos').split(',').map(Number);
  sim.placePlane(x, y, z, num('hdg') != null ? (num('hdg') * Math.PI) / 180 : null);
}

const canvas = document.getElementById('c');
const input = new Input(canvas);
const view = new View(canvas, world, sim, rockSet, propSet);
const hud = new Hud();
const audio = new GameAudio();
const wake = () => audio.start();
window.addEventListener('keydown', wake);
window.addEventListener('pointerdown', wake);
window.addEventListener('keydown', (e) => { if (e.code === 'KeyM') audio.toggleMute(); });
const $ = (id) => document.getElementById(id);

let paused = false;
const manual = q.has('manual'); // tests advance time themselves with __game.step
input.onPause = () => {
  if (sim.phase !== 'play') return;
  paused = !paused;
  $('pause').classList.toggle('hidden', !paused);
};
input.onTap = (e) => {
  if (e.pointerType === 'touch') input.enableTilt();
  if (paused) { input.onPause(); return; }
  if (sim.phase === 'title') input.ctrl.start = true;
  if (sim.phase === 'ending' && sim.endTimer > 4) location.search = '';
};
const T = (kb, touch) => (input.touch ? touch : kb);
input.onRestart = () => { if (sim.phase === 'play' && sim.plane.crashed <= 0) sim.respawn(); };

const GRADE = { bullseye: 'Bullseye!', good: 'Good drop', ok: 'Delivered' };
function fmtTime(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }

function handle(ev) {
  view.onEvent(ev, sim);
  audio.onEvent(ev, sim);
  switch (ev.type) {
    case 'start':
      $('title').classList.add('hidden');
      hud.show(true);
      document.body.classList.add('playing');
      input.recentre();
      hud.hint(T('Hold <b>Shift</b> to open the throttle, then <b>S</b> to lift off', 'Hold <b>BOOST</b> to open the throttle; she lifts off by herself'), 12);
      break;
    case 'liftoff':
      if (sim.leg === 0 && sim.gatesHit === 0) hud.hint(T('<b>A</b> <b>D</b> bank and turn &nbsp; <b>W</b> <b>S</b> pitch &nbsp; follow the marker', 'Tilt or drag to bank and climb &nbsp; follow the marker'), 9);
      break;
    case 'gate':
      if (sim.leg === 0 && sim.gatesHit === 1) hud.hint(T('Rings refill <b>Shift</b> boost. Line the white circle up with the target and press <b>Space</b>', 'Rings refill <b>BOOST</b>. Line the white circle up with the target and press <b>DROP</b>'), 10);
      break;
    case 'delivered': {
      const next = sim.leg < world.targets.length ? `Next: ${world.targets[sim.leg].blurb}` : 'The lamp is lit. Bring her home.';
      hud.banner(`${GRADE[ev.grade]}<small>${ev.target.name} · ${next}</small>`, 4.5);
      if (sim.leg >= world.targets.length) hud.hint(T('Hold <b>C</b> to slow down and settle onto the water in the harbour', 'Hold <b>SLOW</b> and settle onto the water in the harbour'), 14);
      break;
    }
    case 'miss':
      hud.banner(`Missed<small>${Math.round(ev.dist)} m off — come around again</small>`, 3);
      break;
    case 'crash':
      hud.banner('Crashed', 2.0);
      break;
    case 'landed':
      hud.show(false);
      document.body.classList.remove('playing');
      showEnding();
      break;
  }
}

function showEnding() {
  const s = sim.summary();
  const stars = (g) => ({ bullseye: '★★★', good: '★★☆', ok: '★☆☆' }[g] || '☆☆☆');
  const rows = s.deliveries.map((d) => `<tr><td>${d.target.name}</td><td>${stars(d.grade)}</td></tr>`).join('');
  $('ending').innerHTML = `<h2 class="endTitle">The evening mail is in</h2>
    <table>${rows}</table>
    <p>${fmtTime(s.time)} in the air · ${s.gates} of ${s.gatesTotal} rings · ${s.crashes} ${s.crashes === 1 ? 'crash' : 'crashes'}</p>
    <h3>${s.rank}</h3><p class="again"><span class="kb">Press <b>Enter</b> to fly again</span><span class="tc">Tap to fly again</span></p>`;
  setTimeout(() => $('ending').classList.remove('hidden'), manual ? 0 : 2500);
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && sim.phase === 'ending' && sim.endTimer > 3) location.search = '';
});

if (sim.phase === 'play') { $('title').classList.add('hidden'); hud.show(true); document.body.classList.add('playing'); }
if (q.has('touch')) input.setTouch();

function stepOnce() {
  const ctrl = input.sample(DT);
  if (!view.ready) ctrl.start = false; // nothing starts until the world has loaded
  sim.step(ctrl);
  ctrl.start = false;
  if (sim.phase !== 'play') ctrl.drop = false;
  for (const ev of sim.events) handle(ev);
  sim.events.length = 0;
}

let last = performance.now(), acc = 0, fpsT = 0, fpsN = 0, fps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsT += dt; fpsN++;
  if (fpsT > 0.5) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0; }
  if (!manual && !paused) {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < 5) { stepOnce(); acc -= DT; n++; }
    if (n === 5) acc = 0;
  }
  const alpha = manual ? 1 : acc / DT;
  view.update(sim, alpha, paused ? 0 : dt);
  hud.update(sim, view.camera, dt);
  if (view.ready && document.body.classList.contains('loading')) document.body.classList.remove('loading');
  if (!paused) audio.update(sim, dt);
  else if (audio.ctx) { audio.engGain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.1); audio.windGain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.1); }
}
requestAnimationFrame(frame);

// Test hooks. `step` only advances time; it never changes the game state itself.
window.__game = {
  sim, view, world, audio,
  ready: () => view.ready,
  step(n = 1) { for (let i = 0; i < n; i++) stepOnce(); },
  fps: () => fps,
  state() {
    const p = sim.plane, o = sim.objective();
    return {
      phase: sim.phase, leg: sim.leg, time: sim.time, tick: sim.tick,
      x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, roll: p.roll, speed: p.speed,
      onWater: p.onWater, crashed: p.crashed > 0, boost: p.boost,
      obj: o, impact: { ...sim.impact }, deliveries: sim.deliveries.length, crashes: sim.crashes,
      gates: sim.currentLeg.gates.filter((g) => !sim.gateDone.has(g)).map((g) => ({ x: g.x, y: g.y, z: g.z })),
    };
  },
};
