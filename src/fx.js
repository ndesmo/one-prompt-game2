// Motion effects: ribbons (float wakes, wingtip vapour, sack streamers) and soft particles
// (spray, splashes, signal smoke).
import * as THREE from 'three';
import { skyUniforms, SKY_GLSL } from './atmos.js';
import { waveHeight } from './ocean.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

// A strip of quads through a list of points that age and fade.
export class Ribbon {
  constructor(scene, { max = 160, life = 5, flat = true, color = [1, 1, 1], width0 = 0.4, widthGrow = 1.5, opacity = 0.8, lit = 1, onWater = false, fade = 2 }) {
    Object.assign(this, { max, life, flat, width0, widthGrow, opacity, onWater, fade });
    this.pts = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 2 * 3);
    this.dat = new Float32Array(max * 2 * 2); // across (0/1), alpha
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('dat', new THREE.BufferAttribute(this.dat, 2).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms, uColor: { value: new THREE.Color(...color) }, uLit: { value: lit } },
      vertexShader: `attribute vec2 dat; varying vec2 vDat; varying vec3 vWorld;
        void main() { vDat = dat; vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `${SKY_GLSL}
        uniform vec3 uColor; uniform float uLit; varying vec2 vDat; varying vec3 vWorld;
        float h(vec2 p) { p = fract(mod(p, 289.0) * vec2(0.1234, 0.3454)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
        float n(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float edge = 1.0 - abs(vDat.x * 2.0 - 1.0);
          float a = vDat.y * smoothstep(0.0, 0.45, edge);
          if (uLit > 0.5) {
            vec2 p = vWorld.xz;
            float foam = n(p * 1.3) * 0.4 + n(p * 4.1 + 7.0) * 0.35 + n(p * 12.7 + 3.0) * 0.25;
            float thr = mix(0.9, 0.3, clamp(vDat.y * vDat.y * 1.6, 0.0, 1.0));
            float cover = smoothstep(thr, thr + 0.3, foam);
            float rag = edge - n(p * 2.1 + 11.0) * 0.55 - n(p * 7.0) * 0.2;
            a = smoothstep(0.0, 0.25, rag) * (0.12 + 0.5 * cover) * (0.35 + 0.65 * vDat.y) * smoothstep(0.0, 0.12, vDat.y);
          }
          vec3 light = skySample(vec3(0.0, 1.0, 0.0)) * 1.1 + uSunCol * uSunVis * 0.22 + 0.02;
          light = light * (1.0 + uNight * 1.5) + uNight * vec3(0.09, 0.1, 0.13);
          vec3 col = uColor * mix(vec3(1.0), light, uLit);
          col = applyHaze(col, vWorld, cameraPosition);
          gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = onWater ? -40 : 4;
    scene.add(this.mesh);
  }

  add(x, y, z, strength = 1) {
    this.pts.push({ x, y, z, age: 0, s: strength });
    if (this.pts.length > this.max) this.pts.shift();
  }

  // break the strip (the next point will not connect to the last)
  cut() { if (this.pts.length && this.pts[this.pts.length - 1].s !== 0) this.pts.push({ ...this.pts[this.pts.length - 1], s: 0 }); }

  update(dt, camera, time) {
    const pts = this.pts;
    for (const p of pts) p.age += dt;
    while (pts.length && pts[0].age > this.life) pts.shift();
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[Math.min(i + 1, n - 1)], o = pts[Math.max(i - 1, 0)];
      _a.set(q.x - o.x, q.y - o.y, q.z - o.z);
      if (_a.lengthSq() < 1e-8) _a.set(1, 0, 0);
      if (this.flat) _b.set(-_a.z, 0, _a.x).normalize();
      else { _c.set(camera.position.x - p.x, camera.position.y - p.y, camera.position.z - p.z); _b.crossVectors(_a, _c).normalize(); }
      const w = this.width0 + this.widthGrow * p.age;
      const t = p.age / this.life;
      const alpha = p.s * this.opacity * Math.pow(1 - t, this.fade) * Math.min(1, p.age * 6 + 0.25);
      const y = this.onWater ? waveHeight(p.x, p.z, time) * 0.9 + 0.1 : p.y;
      const k = i * 6;
      this.pos[k] = p.x - _b.x * w; this.pos[k + 1] = y - _b.y * w; this.pos[k + 2] = p.z - _b.z * w;
      this.pos[k + 3] = p.x + _b.x * w; this.pos[k + 4] = y + _b.y * w; this.pos[k + 5] = p.z + _b.z * w;
      const d = i * 4;
      this.dat[d] = 0; this.dat[d + 1] = alpha; this.dat[d + 2] = 1; this.dat[d + 3] = alpha;
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.dat.needsUpdate = true;
    g.setDrawRange(0, Math.max(0, (n - 1) * 6));
  }
}

// Soft round particles. kind tints them: 0 spray (lit white), 1 signal smoke (orange), 2 dark smoke.
export class Particles {
  constructor(scene, max = 900) {
    this.max = max;
    this.p = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.dat = new Float32Array(max * 3); // size, alpha, kind
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('dat', new THREE.BufferAttribute(this.dat, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms, uScale: { value: 600 } },
      vertexShader: `attribute vec3 dat; varying vec3 vDat; varying vec3 vWorld; uniform float uScale;
        void main() { vDat = dat; vWorld = position; vec4 mv = viewMatrix * vec4(position, 1.0);
          gl_PointSize = min(dat.x * uScale / max(-mv.z, 0.1), 420.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${SKY_GLSL}
        varying vec3 vDat; varying vec3 vWorld;
        void main() {
          vec2 d = gl_PointCoord * 2.0 - 1.0;
          float r = dot(d, d);
          if (r > 1.0) discard;
          float a = (1.0 - r) * (1.0 - r) * vDat.y;
          vec3 light = skySample(vec3(0.0, 1.0, 0.0)) * 1.4 + uSunCol * uSunVis * 0.3 + 0.02;
          // lit a little more on the sunward side so puffs have some shape
          light *= 0.85 + 0.3 * dot(normalize(vec3(d.x, -d.y, 0.6)), vec3(0.3, 0.5, 0.6));
          vec3 tint = vDat.z < 0.5 ? vec3(1.0) : (vDat.z < 1.5 ? vec3(1.0, 0.36, 0.1) : vec3(0.12, 0.11, 0.1));
          vec3 col = tint * light;
          if (vDat.z > 0.5 && vDat.z < 1.5) col += vec3(0.9, 0.25, 0.03) * 0.35 * (0.3 + uNight); // flare smoke glows as it gets dark
          col = applyHaze(col, vWorld, cameraPosition);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, { size = 1, grow = 1, life = 1, alpha = 0.7, kind = 0, gravity = 9.8, drag = 0.5 } = {}) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({ x, y, z, vx, vy, vz, size, grow, life, age: 0, alpha, kind, gravity, drag });
  }

  update(dt, pixelScale) {
    const ps = this.p;
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy -= p.gravity * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.kind === 0 && p.y < 0) { p.age = p.life; continue; }
      ps[n] = p;
      const t = p.age / p.life;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.dat[n * 3] = p.size + p.grow * p.age;
      this.dat[n * 3 + 1] = p.alpha * Math.min(1, t * 8) * (1 - t) * (1 - t * 0.5);
      this.dat[n * 3 + 2] = p.kind;
      n++;
    }
    ps.length = n;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.dat.needsUpdate = true;
    g.setDrawRange(0, n);
    this.mat.uniforms.uScale.value = pixelScale;
  }
}
