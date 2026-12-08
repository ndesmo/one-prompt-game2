// World layout: where the islands, stacks, gates and delivery targets are.
// Pure data, built from a seed. x = east, z = south, y = up, metres. The sun sets in the west (-x).
import { mulberry32, clamp } from './util.js';

export const SEA_Y = 0;
export const FLOAT_H = 1.85; // height of the plane's origin above the water when floating

export const HOME = { x: 0, z: 0 };
export const START = { x: 42, z: 37, yaw: Math.PI / 2 }; // facing west

// Delivery targets in route order. `y` is the height a sack lands at.
export const TARGETS = [
  { id: 'raft', name: 'Kettle Buoy', blurb: 'the mail raft', x: -1700, y: 0.6, z: 350, kind: 'raft' },
  { id: 'village', name: "Gannet's Rest", blurb: 'the village jetty', x: -2935, y: 1.5, z: -1752, kind: 'jetty' },
  { id: 'cove', name: "Needle's Eye", blurb: "the hermit's jetty under the Needle", x: -900, y: 1.5, z: -3700, kind: 'jetty' },
  { id: 'trawler', name: 'the Marigold', blurb: 'a trawler under way', x: 2000, y: 3.0, z: -2700, kind: 'boat', orbitR: 380, orbitSpeed: 6.5 },
  { id: 'station', name: 'Old Tom', blurb: 'the weather station on the summit', x: 2900, y: 236, z: 500, kind: 'summit' },
];

export const RADII = { bull: 7, good: 16, ok: 32 };

// Named, hand-placed rock bodies. kind: 'island' (broad, low, lived on) or 'stack'.
const FIXED = [
  { name: 'Harrow', kind: 'island', x: 520, z: 150, r: 220, h: 60, seed: 11 },
  { name: "Gannet's Rest", kind: 'island', x: -3290, z: -2060, r: 250, h: 120, seed: 12 },
  { name: 'Needle', kind: 'stack', x: -1010, z: -3900, r: 120, h: 150, seed: 13 },
  { name: 'Old Tom', kind: 'stack', x: 2900, z: 500, r: 85, h: 236, seed: 16, flatTop: true },
  { name: 'Kettle', kind: 'stack', x: -1820, z: 520, r: 45, h: 80, seed: 17 },
];

export function trawlerPos(target, t) {
  const a = (t * target.orbitSpeed) / target.orbitR;
  return {
    x: target.x + Math.cos(a) * target.orbitR,
    z: target.z + Math.sin(a) * target.orbitR,
    heading: a + Math.PI / 2, // direction of travel as an angle in the xz plane (atan2(dz, dx))
  };
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function buildWorld(seed = 7) {
  const rng = mulberry32(seed);
  const rocks = FIXED.map((r) => ({ ...r }));

  // Route waypoints: home -> each target -> home.
  const route = [{ x: START.x, z: START.z }, ...TARGETS.map((t) => ({ x: t.x, z: t.z })), { x: HOME.x, z: HOME.z }];

  // Scattered stacks. Denser near the route so there is always something to fly past,
  // but never closer than `clear` to the direct line, so the direct line is always flyable.
  const tries = 2600;
  for (let i = 0; i < tries && rocks.length < 120; i++) {
    const x = (rng() * 2 - 1) * 5200 + -200;
    const z = (rng() * 2 - 1) * 4400 - 1500;
    const big = rng() < 0.25;
    const r = big ? 55 + rng() * 45 : 18 + rng() * 30;
    const h = big ? 110 + rng() * 130 : 35 + rng() * 90;
    let dRoute = 1e9;
    for (let k = 0; k < route.length - 1; k++) {
      dRoute = Math.min(dRoute, distToSegment(x, z, route[k].x, route[k].z, route[k + 1].x, route[k + 1].z));
    }
    const clear = 95 + r;
    if (dRoute < clear) continue;
    // probability falls off away from the route
    if (rng() > Math.exp(-dRoute / 700) * 0.9 + 0.04) continue;
    // keep the take-off run, harbour and targets open
    if (Math.hypot(x - HOME.x, z - HOME.z) < 620 + r) continue;
    let ok = true;
    for (const t of TARGETS) {
      const keep = t.kind === 'boat' ? t.orbitR + 260 : 260;
      if (Math.hypot(x - t.x, z - t.z) < keep + r) ok = false;
    }
    for (const o of rocks) {
      if (Math.hypot(x - o.x, z - o.z) < (o.r + r) * 1.25 + 30) ok = false;
    }
    if (!ok) continue;
    rocks.push({ name: 'stack' + rocks.length, kind: 'stack', x, z, r, h, seed: 100 + rocks.length });
  }

  // Which Blender-built shape each rock uses: the one whose proportions are closest, with some variety.
  const ASPECTS = [2.5, 4.0, 1.6, 3.0, 3.2, 1.1, 5.0, 2.8];
  for (const rock of rocks) {
    const want = rock.h / rock.r;
    const ranked = ASPECTS.map((a, i) => ({ i, d: Math.abs(Math.log(a / want)) })).sort((p, q) => p.d - q.d);
    rock.variant = ranked[rng() < 0.6 ? 0 : 1].i;
    rock.rot = rng() * Math.PI * 2;
  }
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const r of rocks) { minX = Math.min(minX, r.x - r.r * 2.5); maxX = Math.max(maxX, r.x + r.r * 2.5); minZ = Math.min(minZ, r.z - r.r * 2.5); maxZ = Math.max(maxZ, r.z + r.r * 2.5); }
  const side = Math.max(maxX - minX, maxZ - minZ) + 200;
  const rect = { x: (minX + maxX) / 2 - side / 2, z: (minZ + maxZ) / 2 - side / 2, w: side, h: side };

  // Gates: three per leg, offset from the direct line so the route weaves.
  const gates = [];
  const legs = [];
  for (let k = 0; k < route.length - 1; k++) {
    const a = route[k], b = route[k + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const nx = -dz / len, nz = dx / len;
    const yEnd = k < TARGETS.length ? TARGETS[k].y : 0;
    const yStart = k === 0 ? 0 : TARGETS[k - 1].y;
    const legGates = [];
    for (let g = 0; g < 3; g++) {
      const f = [0.28, 0.52, 0.76][g];
      const off = (g % 2 === 0 ? 1 : -1) * (k % 2 === 0 ? 1 : -1) * (25 + rng() * 30);
      const baseY = yStart + (yEnd - yStart) * f;
      const y = Math.max(34, baseY + 40 + rng() * 30) + (k === 4 ? 30 : 0);
      const gate = {
        leg: k,
        x: a.x + dx * f + nx * off,
        y,
        z: a.z + dz * f + nz * off,
        yaw: Math.atan2(-dx, -dz),
        r: 24,
      };
      gates.push(gate);
      legGates.push(gate);
    }
    legs.push({ index: k, from: a, to: b, length: len, gates: legGates, target: k < TARGETS.length ? TARGETS[k] : null });
  }

  return { seed, rocks, gates, legs, targets: TARGETS, route, rect };
}
