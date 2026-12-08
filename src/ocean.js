// The sea: Gerstner swell near the camera, detail normals, sky reflection, sun glitter, foam.
import * as THREE from 'three';
import { skyUniforms, SKY_GLSL } from './atmos.js';
import { mulberry32 } from './util.js';

// A tileable normal map made from sines with whole-number frequencies.
function makeNormalTexture(size = 512, seed = 5) {
  const rng = mulberry32(seed);
  const waves = [];
  for (let i = 0; i < 40; i++) {
    const kx = Math.round((rng() * 2 - 1) * 11), ky = Math.round((rng() * 2 - 1) * 11);
    const k = Math.hypot(kx, ky);
    if (k < 2) continue;
    waves.push({ kx, ky, a: 1 / Math.pow(k, 1.35), p: rng() * Math.PI * 2 });
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0, dy = 0, h = 0;
      const u = (x / size) * Math.PI * 2, v = (y / size) * Math.PI * 2;
      for (const w of waves) {
        const ph = w.kx * u + w.ky * v + w.p;
        const c = Math.cos(ph) * w.a;
        dx += c * w.kx; dy += c * w.ky; h += Math.sin(ph) * w.a;
      }
      const s = 0.13;
      let nx = -dx * s, ny = -dy * s, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
      data[i + 3] = Math.max(0, Math.min(255, 128 + h * 60));
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Polar grid: dense under the camera, stretching to the horizon.
function makeGrid() {
  const rings = 150, segs = 192;
  const pos = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const f = j / rings;
    const r = j === 0 ? 0 : 2.0 * Math.pow(9000, f) + f * 40;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 + (j % 2) * (Math.PI / segs);
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * segs + i, b = j * segs + ((i + 1) % segs), c = a + segs, d = b + segs;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export const WAVES = [
  // dirX, dirZ, wavelength, amplitude, speed factor
  [0.95, 0.31, 97, 0.5], [0.72, -0.69, 61, 0.3], [0.99, -0.1, 37, 0.2], [0.4, 0.92, 23, 0.11], [-0.3, 0.95, 13.5, 0.06],
];

const WAVE_GLSL = /* glsl */ `
uniform float uTime;
const int NW = 5;
uniform vec4 uWaves[NW];
// returns height in y and xz displacement; accumulates the slope in dH
vec3 waveDisp(vec2 p, float fade, out vec2 slope) {
  vec3 d = vec3(0.0); slope = vec2(0.0);
  for (int i = 0; i < NW; i++) {
    vec4 w = uWaves[i];
    float k = 6.2831853 / w.z;
    float c = sqrt(9.81 / k);
    float ph = k * (dot(w.xy, p) - c * uTime);
    float a = w.w * fade;
    d.y += a * sin(ph);
    d.xz -= w.xy * a * 0.75 * cos(ph);
    slope += w.xy * (a * k * cos(ph));
  }
  return d;
}`;

export class Ocean {
  constructor() {
    this.uniforms = {
      ...skyUniforms,
      uWaves: { value: WAVES.map((w) => new THREE.Vector4(w[0] / Math.hypot(w[0], w[1]), w[1] / Math.hypot(w[0], w[1]), w[2], w[3])) },
      uNormalMap: { value: makeNormalTexture() },
      uShore: { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1) }, uShoreRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uWake: { value: null },
    };
    const mat = new THREE.ShaderMaterial({
      defines: location.search.includes('dbgn') ? { DEBUG_N: 1 } : {},
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        ${WAVE_GLSL}
        varying vec3 vWorld; varying vec2 vBase; varying float vFade;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float dist = length(wp.xz - cameraPosition.xz);
          vFade = 1.0 - smoothstep(120.0, 650.0, dist);
          vBase = wp.xz;
          vec2 sl;
          wp.xyz += waveDisp(wp.xz, vFade, sl);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        ${SKY_GLSL}
        ${WAVE_GLSL}
        uniform sampler2D uNormalMap; uniform sampler2D uShore; uniform vec4 uShoreRect;
        float fhash(vec2 p) { p = fract(mod(p, 289.0) * vec2(0.1234, 0.3454)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
        float fnoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(fhash(i), fhash(i + vec2(1, 0)), f.x), mix(fhash(i + vec2(0, 1)), fhash(i + vec2(1, 1)), f.x), f.y); }
        // the sky as the sea reflects it: smeared sideways, or detail on the horizon turns into vertical streaks
        vec3 skyRefl(vec3 d) {
          vec3 s = vec3(0.0);
          for (int i = 0; i < 4; i++) {
            float a = (float(i) - 1.5) * 0.1;
            float c = cos(a), sn = sin(a);
            s += skySample(vec3(d.x * c - d.z * sn, d.y, d.x * sn + d.z * c));
          }
          return s * 0.25;
        }
        varying vec3 vWorld; varying vec2 vBase; varying float vFade;
        void main() {
          vec3 V = cameraPosition - vWorld;
          float dist = length(V); V /= dist;
          vec2 slope; waveDisp(vBase, 1.0, slope);
          // swell slope fades with distance; far away only the micro-roughness is left
          float sFade = 1.0 - smoothstep(600.0, 3500.0, dist);
          // detail: three layers of the tileable map drifting in different directions
          vec2 p = vWorld.xz;
          vec4 n1 = texture2D(uNormalMap, p / 41.0 + uTime * vec2(0.012, 0.007));
          vec4 n2 = texture2D(uNormalMap, p.yx / 17.0 + uTime * vec2(-0.017, 0.021));
          vec4 n3 = texture2D(uNormalMap, p / 187.0 + uTime * vec2(0.004, -0.003));
          vec4 n4 = texture2D(uNormalMap, p / 6.3 + uTime * vec2(0.03, -0.024));
          vec2 dn = (n4.xy - 0.5) * 0.8 * (1.0 - smoothstep(30.0, 220.0, dist)) + (n1.xy - 0.5) * 0.9 + (n2.xy - 0.5) * 0.7 * (1.0 - smoothstep(150.0, 900.0, dist)) + (n3.xy - 0.5) * 1.0;
          float detail = mix(0.55, 0.28, smoothstep(200.0, 5000.0, dist));
          vec3 N = normalize(vec3(-slope.x * sFade - dn.x * detail, 1.0, -slope.y * sFade - dn.y * detail));

          float ndv = max(dot(N, V), 0.0);
          float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
          // far water is a blur of many facets: it never reaches a perfect mirror
          F = min(F, mix(1.0, 0.72, smoothstep(300.0, 4000.0, dist)));
          vec3 R = reflect(-V, N);
          R.y = abs(R.y) + 0.015; R = normalize(R);
          vec3 refl = skyRefl(R);

          // the body of the water: deep blue-green lit by the sky overhead and a little sun through wave tops
          vec3 skyUp = skySample(vec3(0.0, 1.0, 0.0));
          float crest = clamp(vWorld.y * 0.9 + 0.35, 0.0, 1.5) * vFade;
          vec3 body = vec3(0.010, 0.042, 0.070) * (dot(skyUp, vec3(0.6)) + 0.15)
                    + vec3(0.012, 0.085, 0.09) * crest * (0.25 + dot(uSunCol, vec3(0.05)));
          vec3 col = mix(body, refl, F);

          // sun glitter: a broad sheen plus sharp sparkles from the detail normals
          float sd = max(dot(R, uSunDir), 0.0);
          float spark = pow(sd, 2200.0) * 14.0 + pow(sd, 260.0) * 1.2 + pow(sd, 28.0) * 0.06;
          col += uSunCol * uSunVis * spark * F * 1.5;

          // foam around rocks, from a baked map of distance to shore
          vec2 suv = (vWorld.xz - uShoreRect.xy) / uShoreRect.zw;
          if (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) {
            float shRaw = texture2D(uShore, suv).r;
            float sh = clamp(shRaw * 2.0, 0.0, 1.0);   // 1 at the rock face, falling to 0 about 35 m out
            float fn = fnoise(p * 0.22 + uTime * vec2(0.05, 0.03)) * 0.6 + fnoise(p * 0.9 - uTime * vec2(0.09, 0.05)) * 0.4;
            float surge = 0.5 + 0.5 * sin(uTime * 0.7 + fnoise(p * 0.02) * 6.0);
            float lap = pow(sin(sh * 16.0 - uTime * 1.0 + fn * 5.0) * 0.5 + 0.5, 3.0);
            float foam = smoothstep(0.5 - surge * 0.12, 0.92, sh + (fn - 0.5) * 0.75)
                       + smoothstep(0.08, 0.45, sh) * lap * smoothstep(0.42, 0.7, fn) * 0.75;
            // under an overhanging shelf there is dark water, not a sheet of foam
            foam = clamp(foam, 0.0, 1.0) * (1.0 - 0.9 * smoothstep(0.6, 0.82, shRaw));
            // close up, foam is lace, not paint
            float lace = fnoise(p * 2.7 + uTime * vec2(0.12, -0.08)) * 0.55 + fnoise(p * 8.3 - uTime * vec2(0.1, 0.16)) * 0.45;
            float nearK = 1.0 - smoothstep(120.0, 420.0, length(vWorld.xz - cameraPosition.xz));
            foam *= mix(1.0, 0.3 + 0.7 * smoothstep(0.3, 0.62, lace + (foam - 0.6) * 0.5), nearK);
            // foam is matt white: lit by the whole sky and the sun, so it reads brighter than the water round it
            vec3 foamCol = (skyUp * 1.5 + skySample(normalize(vec3(R.x, 0.35, R.z))) * 0.7 + uSunCol * uSunVis * 0.32 + 0.02) * vec3(0.8, 0.82, 0.85);
            col = mix(col, foamCol, foam * 0.9);
            // rocks darken the reflection close in
            col *= mix(1.0, 0.6, smoothstep(0.1, 0.9, sh) * (1.0 - foam));
          }
          // whitecaps on the steepest crests, sparse
          float cap = smoothstep(0.78, 1.0, vWorld.y * 0.9 + n1.a * 0.55 + n3.a * 0.3 - 0.35) * vFade;
          col = mix(col, skyUp * 0.75 + uSunCol * 0.2, cap * 0.0);

          col = applyHaze(col, vWorld, cameraPosition);
          gl_FragColor = vec4(col, 1.0);
          #ifdef DEBUG_N
          gl_FragColor = vec4(texture2D(uShore, (vWorld.xz - uShoreRect.xy) / uShoreRect.zw).rrr, 1.0);
          #endif
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.material = mat;
    this.mesh = new THREE.Mesh(makeGrid(), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -50;
  }

  update(camX, camZ) {
    this.mesh.position.set(camX, 0, camZ);
  }
}

// Height of the swell at a point, on the CPU. Matches the shader; used to float things.
export function waveHeight(x, z, t) {
  let h = 0;
  for (const w of WAVES) {
    const l = Math.hypot(w[0], w[1]);
    const k = (Math.PI * 2) / w[2];
    h += w[3] * Math.sin(k * ((w[0] / l) * x + (w[1] / l) * z - Math.sqrt(9.81 / k) * t));
  }
  return h;
}
