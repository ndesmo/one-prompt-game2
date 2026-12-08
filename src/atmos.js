// Time of day: one function from tod (0 golden hour .. 1 deep dusk) to every lighting value,
// the shared sky uniforms, and a directional fog that every material uses.
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './util.js';

const KEYS = [
  // t, sky exposure, sun elevation (deg), sun colour, sun intensity, fog colour, fog toward the sun, fog density, ambient scale
  { t: 0.0, exp: 0.56, el: 7.4, sun: [1.0, 0.74, 0.46], sunI: 4.2, fog: [0.92, 0.95, 1.0], fogSun: [1, 1, 1], dens: 0.00013, env: 1.0 },
  { t: 0.5, exp: 0.5, el: 2.4, sun: [1.0, 0.52, 0.26], sunI: 3.0, fog: [0.9, 0.9, 1.0], fogSun: [1, 1, 1], dens: 0.00015, env: 1.0 },
  { t: 0.78, exp: 0.3, el: -1.5, sun: [1.0, 0.42, 0.3], sunI: 0.5, fog: [0.85, 0.88, 1.0], fogSun: [1, 1, 1], dens: 0.00017, env: 1.0 },
  { t: 1.0, exp: 0.14, el: -6, sun: [0.6, 0.5, 0.7], sunI: 0.0, fog: [0.8, 0.85, 1.0], fogSun: [1, 1, 1], dens: 0.00018, env: 1.0 },
];

export const skyUniforms = {
  uSkyA: { value: null }, uSkyB: { value: null }, uSkyMix: { value: 0 },
  uExpA: { value: 1 }, uExpB: { value: 1 },
  uSunDir: { value: new THREE.Vector3(-1, 0.1, 0).normalize() },
  uSunCol: { value: new THREE.Color(1, 0.7, 0.4) },
  uSunVis: { value: 1 },
  uFogCol: { value: new THREE.Color() }, uFogSunCol: { value: new THREE.Color() }, uFogDens: { value: 0.0002 },
  uNight: { value: 0 },
  uGradeWarm: { value: new THREE.Color(1, 1, 1) }, uGradeCool: { value: new THREE.Color(1, 1, 1) },
  uTime: { value: 0 },
};

export const SKY_GLSL = /* glsl */ `
uniform sampler2D uSkyA; uniform sampler2D uSkyB; uniform float uSkyMix; uniform float uExpA; uniform float uExpB;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSunVis;
uniform vec3 uGradeWarm; uniform vec3 uGradeCool; uniform vec3 uFogCol; uniform vec3 uFogSunCol; uniform float uFogDens; uniform float uNight;
vec3 skyDecode(vec3 s) { s = min(s, vec3(0.965)); return s / (0.6 * (1.0 - s)); }
vec3 skySample(vec3 d) {
  float az = atan(d.z, -d.x);
  vec2 uv = vec2(az / 6.2831853 + 0.5, asin(clamp(d.y, 0.0, 1.0)) / 1.5707963);
  uv.y = clamp(uv.y, 0.006, 0.994);
  vec3 a = skyDecode(texture2D(uSkyA, uv).rgb) * uExpA;
  vec3 b = skyDecode(texture2D(uSkyB, uv).rgb) * uExpB;
  vec3 c = mix(a, b, uSkyMix);
  // grade: warm the half of the sky the sun is in, deepen the other half
  float sunSide = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);
  float low = 1.0 - clamp(d.y * 1.6, 0.0, 1.0);
  c *= mix(vec3(1.0), uGradeWarm, sunSide * sunSide * low);
  c *= mix(uGradeCool, vec3(1.0), sunSide * 0.6 + 0.4 * low);
  return c / (1.0 + c * 0.11); // soft shoulder: the area round the sun keeps its colour
}
// Haze colour for a view direction: warmer and brighter looking toward the sun.
vec3 hazeColor(vec3 viewDir) {
  // the haze is the sky just above the horizon in that direction, so distant things melt into it
  vec3 d = normalize(vec3(viewDir.x, 0.0, viewDir.z));
  return min(skySample(vec3(d.x * 0.9986, 0.052, d.z * 0.9986)), vec3(3.2)) * uFogCol;
}
vec3 applyHaze(vec3 col, vec3 worldPos, vec3 camPos) {
  vec3 v = worldPos - camPos;
  float dist = length(v);
  // haze sits low over the water: thinner with height
  float h = max(0.5 * (worldPos.y + camPos.y), 0.0);
  float dens = uFogDens * mix(1.0, 0.35, clamp(h / 500.0, 0.0, 1.0));
  float f = 1.0 - exp(-dens * dens * dist * dist);
  return mix(col, hazeColor(v / max(dist, 1e-3)), f);
}
`;

// Replace three's fog with the directional haze above, for every built-in material.
THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `#ifdef USE_FOG
  varying vec3 vHazeWorld;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */ `#ifdef USE_FOG
  {
    vec4 hw = vec4(transformed, 1.0);
    #ifdef USE_BATCHING
      hw = batchingMatrix * hw;
    #endif
    #ifdef USE_INSTANCING
      hw = instanceMatrix * hw;
    #endif
    vHazeWorld = (modelMatrix * hw).xyz;
  }
#endif`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `#ifdef USE_FOG
  varying vec3 vHazeWorld;
  uniform vec3 fogColor;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear; uniform float fogFar;
  #endif
  ${SKY_GLSL.replace(/`/g, '')}
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `#ifdef USE_FOG
  gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vHazeWorld, cameraPosition);
#endif`;

// Every material gets the shared sky uniforms the haze needs.
THREE.Material.prototype.onBeforeCompile = function (shader) { Object.assign(shader.uniforms, skyUniforms); };

// For materials that also want their own shader edits.
export function hazed(material, extra) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    Object.assign(shader.uniforms, skyUniforms);
    if (extra) extra(shader);
    if (prev) prev(shader, renderer);
  };
  if (extra) material.customProgramCacheKey = () => extra.toString().length + ':' + (extra.key || '');
  return material;
}

const _c = new THREE.Color();
function lerp3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

export function atmosphere(tod) {
  tod = clamp(tod, 0, 1);
  let i = 0;
  while (i < KEYS.length - 2 && tod > KEYS[i + 1].t) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = clamp((tod - a.t) / (b.t - a.t), 0, 1);
  const el = (lerp(a.el, b.el, t) * Math.PI) / 180;
  return {
    tod,
    exp: lerp(a.exp, b.exp, t),
    sunEl: el,
    sunDir: new THREE.Vector3(-Math.cos(el), Math.sin(el), 0),
    sun: lerp3(a.sun, b.sun, t), sunI: lerp(a.sunI, b.sunI, t),
    fog: lerp3(a.fog, b.fog, t), fogSun: lerp3(a.fogSun, b.fogSun, t), dens: lerp(a.dens, b.dens, t),
    night: smoothstep(0.55, 1.0, tod),
  };
}

export function expAt(tod) { return atmosphere(tod).exp; }

// Push a time of day into the shared uniforms. `tex` = { gold, sunset, dusk }.
export function applyAtmosphere(tod, tex) {
  const A = atmosphere(tod), u = skyUniforms;
  if (tod < 0.5) {
    u.uSkyA.value = tex.gold; u.uSkyB.value = tex.sunset;
    u.uSkyMix.value = smoothstep(0, 0.5, tod);
    u.uExpA.value = A.exp; u.uExpB.value = A.exp;
  } else {
    u.uSkyA.value = tex.sunset; u.uSkyB.value = tex.dusk;
    u.uSkyMix.value = smoothstep(0.5, 0.95, tod);
    u.uExpA.value = A.exp; u.uExpB.value = A.exp * 1.6;
  }
  u.uSunDir.value.copy(A.sunDir);
  u.uSunCol.value.setRGB(A.sun[0] * A.sunI, A.sun[1] * A.sunI, A.sun[2] * A.sunI);
  u.uSunVis.value = smoothstep(-0.03, 0.03, A.sunEl + 0.01);
  u.uFogCol.value.setRGB(...A.fog); u.uFogSunCol.value.setRGB(...A.fogSun); u.uFogDens.value = A.dens;
  u.uNight.value = A.night;
  const w = 1 - smoothstep(0.6, 1.0, tod);
  u.uGradeWarm.value.setRGB(1 + 0.12 * w, 1 - 0.14 * w, 1 - 0.42 * w);
  u.uGradeCool.value.setRGB(1 - 0.22 * w, 1 - 0.1 * w, 1 + 0.04 * w);
  return A;
}
