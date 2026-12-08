// Gulls: small flocks wheeling round the lighthouse, the village, a few stacks, and following the trawler.
// All motion is in the vertex shader; one draw call.
import * as THREE from 'three';
import { skyUniforms, SKY_GLSL } from './atmos.js';
import { mulberry32 } from './util.js';

export class Birds {
  constructor(scene, world) {
    const rng = mulberry32(99);
    const flocks = [
      { x: -52, y: 34, z: 92, r: 38, n: 9, follow: 0 },
      { x: 180, y: 22, z: 110, r: 60, n: 7, follow: 0 },
      { x: 0, y: 26, z: 0, r: 26, n: 8, follow: 1 }, // the trawler
    ];
    const tg = (id) => world.targets.find((t) => t.id === id);
    flocks.push({ x: tg('village').x - 40, y: 30, z: tg('village').z - 60, r: 70, n: 10, follow: 0 });
    flocks.push({ x: tg('cove').x - 20, y: 40, z: tg('cove').z - 60, r: 60, n: 7, follow: 0 });
    flocks.push({ x: tg('raft').x, y: 18, z: tg('raft').z, r: 30, n: 5, follow: 0 });
    // and round some of the bigger stacks
    const big = world.rocks.filter((r) => !r.name && r.h > 120).slice(0, 9);
    for (const r of big) flocks.push({ x: r.x, y: r.h * 0.8, z: r.z, r: r.r * 1.7 + 20, n: 5, follow: 0 });

    // one bird: body at the origin, two wings of two segments each, along x
    const pos = [], wing = [];
    const seg = [[0, 0.16], [0.55, 0.13], [1.1, 0.03]]; // span position, half chord
    for (const s of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        const [x0, c0] = seg[i], [x1, c1] = seg[i + 1];
        const q = [[x0, -c0], [x1, -c1 - 0.05], [x1, c1 - 0.05], [x0, c0]];
        const tri = s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const k of tri) { pos.push(q[k][0] * s, 0, q[k][1]); wing.push(q[k][0]); }
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('wing', new THREE.Float32BufferAttribute(wing, 1));
    const a = [], b = [];
    for (const f of flocks) {
      for (let i = 0; i < f.n; i++) {
        a.push(f.x, f.y + (rng() - 0.5) * f.y * 0.5, f.z, f.r * (0.55 + rng() * 0.6));
        b.push(rng() * 6.283, (rng() < 0.5 ? -1 : 1) * (7 + rng() * 4), 3.2 + rng() * 1.6, f.follow);
      }
    }
    g.setAttribute('orbit', new THREE.InstancedBufferAttribute(new Float32Array(a), 4));
    g.setAttribute('fly', new THREE.InstancedBufferAttribute(new Float32Array(b), 4));
    g.instanceCount = a.length / 4;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms, uTrawler: { value: new THREE.Vector3() } },
      vertexShader: `attribute float wing; attribute vec4 orbit; attribute vec4 fly; uniform float uTime; uniform vec3 uTrawler;
        varying vec3 vWorld; varying float vShade;
        void main() {
          vec3 c = orbit.xyz + uTrawler * fly.w;
          float ang = fly.x + uTime * fly.y / orbit.w;
          float wob = sin(uTime * 0.31 + fly.x * 3.0);
          float rad = orbit.w * (1.0 + 0.18 * wob);
          vec3 p0 = c + vec3(cos(ang) * rad, sin(uTime * 0.23 + fly.x) * 3.5, sin(ang) * rad);
          // heading is the tangent; bank into the turn
          float sgn = sign(fly.y);
          vec3 fwd = vec3(-sin(ang), 0.0, cos(ang)) * sgn;
          vec3 side = vec3(-fwd.z, 0.0, fwd.x);
          float bank = -0.45 * sgn;
          // glide, with bursts of flapping
          float burst = smoothstep(0.1, 0.5, sin(uTime * 0.6 + fly.x * 7.0));
          float flap = sin(uTime * fly.z * 2.2 + fly.x * 5.0) * (0.12 + 0.5 * burst);
          float w = abs(wing);
          float lift = w * flap + w * w * 0.12 - max(0.0, w - 0.55) * flap * 0.5;
          vec3 local = position * 1.7;
          vec3 up = normalize(vec3(0.0, cos(bank), 0.0) + side * sin(bank));
          vec3 sd = normalize(side * cos(bank) - vec3(0.0, sin(bank), 0.0));
          vec3 wp = p0 + sd * local.x + fwd * local.z + up * lift * 1.7;
          vWorld = wp;
          vShade = 0.75 + 0.25 * w;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: `${SKY_GLSL}
        varying vec3 vWorld; varying float vShade;
        void main() {
          vec3 light = skySample(vec3(0.0, 1.0, 0.0)) * 1.2 + uSunCol * uSunVis * 0.35 + 0.015;
          vec3 col = vec3(0.5, 0.5, 0.5) * light * vShade;
          col = applyHaze(col, vWorld, cameraPosition);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(trawlerPos) {
    this.mat.uniforms.uTrawler.value.set(trawlerPos.x, 0, trawlerPos.z);
  }
}
