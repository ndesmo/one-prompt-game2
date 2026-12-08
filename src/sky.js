// The sky dome and the image-based lighting derived from it.
import * as THREE from 'three';
import { skyUniforms, SKY_GLSL } from './atmos.js';

export function loadSkyTextures(onDone) {
  const loader = new THREE.TextureLoader();
  const tex = {};
  let left = 3;
  for (const name of ['gold', 'sunset', 'dusk']) {
    tex[name] = loader.load(`./sky/${name}.jpg`, () => { if (--left === 0) onDone && onDone(); });
    const t = tex[name];
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
  }
  return tex;
}

const skyFrag = /* glsl */ `
${SKY_GLSL}
varying vec3 vDir;
uniform float uEnvPass;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec3 d = normalize(vDir);
  vec3 col = skySample(d);
  // sun disc and a tight glow; the photographed sun is clipped, this gives it back its punch
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * uSunVis * (smoothstep(0.99992, 0.99997, sd) * 8.0 + pow(sd, 900.0) * 0.8 + pow(sd, 90.0) * 0.05);
  // stars at dusk
  if (uNight > 0.01 && uEnvPass < 0.5) {
    vec2 sp = vec2(atan(d.z, d.x), asin(d.y)) * 220.0;
    vec2 cell = floor(sp); vec2 f = fract(sp) - 0.5;
    float h = hash21(cell);
    float star = step(0.985, h) * smoothstep(0.12, 0.0, length(f + (vec2(hash21(cell + 3.1), hash21(cell + 7.7)) - 0.5) * 0.6));
    col += vec3(0.9, 0.95, 1.0) * star * uNight * uNight * 0.9 * smoothstep(0.05, 0.5, d.y) * (0.4 + h * 3.0 - 2.9);
  }
  if (d.y < 0.0) {
    // below the horizon: what the sea sends back up. Only image-based lighting ever sees this.
    vec3 sea = skySample(vec3(d.x, 0.25, d.z)) * vec3(0.16, 0.26, 0.34);
    col = mix(hazeColor(d), sea, smoothstep(0.0, -0.12, d.y));
  }
  gl_FragColor = vec4(col, 1.0);
  if (uEnvPass < 0.5) {
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
}`;

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    const geo = new THREE.SphereGeometry(1, 48, 24);
    const mk = (envPass) => new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms, uEnvPass: { value: envPass } },
      vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: skyFrag,
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mk(0));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    scene.add(this.mesh);

    // a tiny scene with only the sky, rendered to a cube map for lighting
    this.envScene = new THREE.Scene();
    const envMesh = new THREE.Mesh(geo, mk(1));
    envMesh.frustumCulled = false;
    this.envScene.add(envMesh);
    this.cubeRT = new THREE.WebGLCubeRenderTarget(96, { type: THREE.HalfFloatType });
    this.cubeCam = new THREE.CubeCamera(0.1, 10, this.cubeRT);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.lastEnvTod = -1;
  }

  updateEnv(tod, force) {
    if (!force && Math.abs(tod - this.lastEnvTod) < 0.012) return;
    this.lastEnvTod = tod;
    this.cubeCam.update(this.renderer, this.envScene);
    const rt = this.pmrem.fromCubemap(this.cubeRT.texture);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
  }
}
