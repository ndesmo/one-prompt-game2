// Rock geometry and collision. Grey-box version: noisy lathe shapes built in code.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { fbm3, smoothstep, clamp } from './util.js';

// Radius multiplier along the height of a stack: undercut at the waterline, a bulge, a shoulder.
function profile(t, rock) {
  if (rock.kind === 'island') {
    // broad base, steep cliff, nearly flat top
    return 1.0 - 0.1 * t - 0.5 * smoothstep(0.75, 1.0, t);
  }
  const waist = 1 - 0.18 * Math.exp(-((t - 0.06) ** 2) / 0.004);
  const taper = 1 - 0.3 * t;
  const top = rock.flatTop ? 1 - 0.25 * smoothstep(0.93, 1, t) : 1 - 0.75 * smoothstep(0.82, 1.0, t) ** 1.5;
  return waist * taper * top;
}

export function buildRockGeometry(rock) {
  const segs = rock.kind === 'island' ? 72 : 40;
  const rings = rock.kind === 'island' ? 22 : 30;
  const depth = 18; // metres below the waterline
  const pos = [];
  const idx = [];
  const s = rock.seed;
  for (let j = 0; j <= rings; j++) {
    const yy = -depth + ((rock.h + depth) * j) / rings;
    const t = clamp(yy / rock.h, 0, 1);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // noise sampled on a cylinder so it wraps cleanly
      const n1 = fbm3(ca * 1.3 + 5, yy / (rock.r * 2.2), sa * 1.3 + 5, s, 4) - 0.5;
      const n2 = fbm3(ca * 4 + 9, yy / (rock.r * 0.5), sa * 4 + 9, s + 50, 3) - 0.5;
      let r = rock.r * profile(t, rock) * (1 + n1 * 0.7 + n2 * 0.18);
      if (rock.bay) {
        // carve a harbour bay into one side of an island
        let d = Math.atan2(Math.sin(a - rock.bay.ang), Math.cos(a - rock.bay.ang));
        r *= 1 - rock.bay.depth * Math.exp(-(d * d) / (rock.bay.width * rock.bay.width * 0.25));
      }
      const yTop = j === rings ? yy + (fbm3(ca * 2, 0, sa * 2, s + 9) - 0.5) * rock.h * 0.08 : yy;
      pos.push(ca * r, yTop, sa * r);
    }
  }
  const row = segs + 1;
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // cap
  const capStart = pos.length / 3;
  let ty = 0;
  for (let i = 0; i <= segs; i++) ty += pos[(rings * row + i) * 3 + 1];
  ty /= row;
  pos.push(0, ty + rock.h * (rock.flatTop || rock.kind === 'island' ? 0.0 : 0.04), 0);
  for (let i = 0; i < segs; i++) idx.push(rings * row + i, capStart, rings * row + i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Collision against every rock, each with its own BVH in local space.
export class RockCollider {
  constructor() {
    this.items = [];
    this._sphere = new THREE.Sphere();
  }
  add(geometry, x, y, z, boundR, boundH) {
    const bvh = new MeshBVH(geometry);
    this.items.push({ bvh, x, y, z, boundR, boundH });
  }
  hitSphere(x, y, z, r) {
    for (const it of this.items) {
      const dx = x - it.x, dz = z - it.z;
      const br = it.boundR + r;
      if (dx * dx + dz * dz > br * br || y - r > it.y + it.boundH) continue;
      this._sphere.center.set(dx, y - it.y, dz);
      this._sphere.radius = r;
      if (it.bvh.intersectsSphere(this._sphere)) return true;
    }
    return false;
  }
}
