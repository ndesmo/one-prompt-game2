// Rocks: Blender-built stack variants, instanced across the world, textured in world space,
// with collision against the same meshes and a baked map of the shoreline for foam.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { skyUniforms } from './atmos.js';

export const VARIANT_ASPECTS = [2.5, 4.0, 1.6, 3.0, 3.2, 1.1, 5.0, 2.8];
const BASE_R = 0.9; // waterline radius of the unit models

export function loadRockVariants() {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load('./models/rocks.glb', (gltf) => {
      const variants = [];
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const i = parseInt(o.name.replace('Stack', ''), 10);
        const g = o.geometry;
        g.computeBoundingBox();
        variants[i] = { geometry: g, bvh: new MeshBVH(g) };
      });
      resolve(variants);
    }, undefined, reject);
  });
}

function loadTex(url, srgb) {
  const t = new THREE.TextureLoader().load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function rockMatrix(rock, out = new THREE.Matrix4()) {
  const s = rock.r / BASE_R;
  return out.compose(
    new THREE.Vector3(rock.x, 0, rock.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rock.rot || 0),
    new THREE.Vector3(s, rock.h, s)
  );
}

function makeRockMaterial() {
  const uniforms = {
    uCliff: { value: loadTex('./tex/cliff_diff.jpg', true) },
    uCliffN: { value: loadTex('./tex/cliff_nor.jpg', false) },
    uGrass: { value: loadTex('./tex/grass_diff.jpg', true) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, skyUniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos; varying vec3 vRockN; varying float vAO;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n vAO = color.r;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          mat4 m = modelMatrix;
          #ifdef USE_INSTANCING
            m = m * instanceMatrix;
          #endif
          vRockPos = (m * vec4(transformed, 1.0)).xyz;
          mat3 m3 = mat3(m);
          vRockN = m3 * (objectNormal / vec3(dot(m3[0], m3[0]), dot(m3[1], m3[1]), dot(m3[2], m3[2])));
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockPos; varying vec3 vRockN; varying float vAO;
        uniform sampler2D uCliff; uniform sampler2D uCliffN; uniform sampler2D uGrass;
        vec3 rockWorldN;
        float rhash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float rnoise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(rhash(i), rhash(i + vec3(1,0,0)), f.x), mix(rhash(i + vec3(0,1,0)), rhash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(rhash(i + vec3(0,0,1)), rhash(i + vec3(1,0,1)), f.x), mix(rhash(i + vec3(0,1,1)), rhash(i + vec3(1,1,1)), f.x), f.y), f.z); }
        vec3 triCliff(vec3 p, vec3 bw, float s) {
          return texture2D(uCliff, p.zy * s).rgb * bw.x + texture2D(uCliff, p.xz * s).rgb * bw.y + texture2D(uCliff, p.xy * s).rgb * bw.z;
        }`)
      .replace('#include <color_fragment>', `
        vec3 wn = normalize(vRockN);
        vec3 bw = pow(abs(wn), vec3(5.0)); bw /= (bw.x + bw.y + bw.z);
        vec3 p = vRockPos;
        // two scales of the same photographed cliff, so it neither repeats from afar nor blurs up close
        vec3 big = triCliff(p + vec3(0.0, rnoise(p * 0.02) * 9.0, 0.0), bw, 1.0 / 46.0);
        vec3 small = triCliff(p, bw, 1.0 / 9.0);
        vec3 rock = big * (0.55 + small * 1.5);
        float macro = rnoise(p * 0.035) * 0.6 + rnoise(p * 0.11) * 0.4;
        rock *= mix(vec3(0.62, 0.6, 0.62), vec3(1.05, 0.98, 0.9), macro);
        rock = mix(vec3(dot(rock, vec3(0.33))), rock, 0.72) * 0.62;
        // pale guano streaks under the tops, dark tide band at the foot
        float streak = smoothstep(0.62, 0.9, rnoise(vec3(p.x * 0.35, p.y * 0.03, p.z * 0.35))) * (1.0 - bw.y);
        rock = mix(rock, vec3(0.6, 0.58, 0.52), streak * 0.16);
        float tide = 1.0 - smoothstep(1.0, 5.5 + rnoise(p * 0.4) * 2.5, p.y);
        rock = mix(rock, rock * vec3(0.3, 0.33, 0.3), tide * 0.85);
        // grass wherever the rock is flat enough and high enough
        vec3 grass = texture2D(uGrass, p.xz / 13.0).rgb * (0.55 + 0.9 * texture2D(uGrass, p.xz / 71.0).g);
        grass = grass * vec3(0.5, 0.74, 0.34) * 1.25;
        float flatness = smoothstep(0.56, 0.8, wn.y + (rnoise(p * 0.5) - 0.5) * 0.3);
        float g = flatness * smoothstep(4.0, 9.0, p.y);
        vec3 alb = mix(rock, grass, g);
        float ao = mix(vAO, 1.0, g * 0.6);
        diffuseColor.rgb = alb * mix(0.45, 1.0, ao);
        float rockGrass = g; float rockTide = tide; float rockAO = ao;
        // surface detail from the cliff's normal map, same projection as the colour
        vec3 tx = texture2D(uCliffN, p.zy / 9.0).xyz * 2.0 - 1.0;
        vec3 tz = texture2D(uCliffN, p.xy / 9.0).xyz * 2.0 - 1.0;
        vec3 tx2 = texture2D(uCliffN, p.zy / 46.0).xyz * 2.0 - 1.0;
        vec3 tz2 = texture2D(uCliffN, p.xy / 46.0).xyz * 2.0 - 1.0;
        vec3 perturb = bw.x * vec3(0.0, tx.y + tx2.y, (tx.x + tx2.x) * sign(wn.x)) + bw.z * vec3((tz.x + tz2.x) * sign(wn.z), tz.y + tz2.y, 0.0);
        rockWorldN = normalize(wn + perturb * 0.75 * (1.0 - g));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(mix(0.93, 1.0, rockGrass), 0.42, rockTide * 0.8);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mat3(viewMatrix) * rockWorldN);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= rockAO;
        reflectedLight.indirectSpecular *= rockAO * rockAO;`);
  };
  mat.customProgramCacheKey = () => 'rock-v1';
  return mat;
}

export class RockSet {
  constructor(world, variants) {
    this.world = world;
    this.variants = variants;
    this.group = new THREE.Group();
    this.material = makeRockMaterial();
    this.items = [];
    this._sphere = new THREE.Sphere();
    this._v = new THREE.Vector3();
    const byVariant = variants.map(() => []);
    for (const rock of world.rocks) byVariant[rock.variant].push(rock);
    const m = new THREE.Matrix4();
    byVariant.forEach((rocks, vi) => {
      if (!rocks.length) return;
      const mesh = new THREE.InstancedMesh(variants[vi].geometry, this.material, rocks.length);
      rocks.forEach((rock, i) => {
        rockMatrix(rock, m);
        mesh.setMatrixAt(i, m);
        const s = rock.r / BASE_R;
        this.items.push({ rock, bvh: variants[vi].bvh, mat: m.clone(), inv: m.clone().invert(), minScale: Math.min(s, rock.h), boundR: rock.r * 2.1, boundH: rock.h * 1.08 });
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    });
  }

  // height of the highest rock surface under a point (or -Infinity over open sea)
  heightAt(x, z) {
    let best = -Infinity;
    const ray = new THREE.Ray();
    for (const it of this.items) {
      const dx = x - it.rock.x, dz = z - it.rock.z;
      if (dx * dx + dz * dz > it.boundR * it.boundR) continue;
      ray.origin.set(x, 2000, z); ray.direction.set(0, -1, 0);
      ray.applyMatrix4(it.inv);
      const hit = it.bvh.raycastFirst(ray, THREE.DoubleSide);
      if (hit) best = Math.max(best, hit.point.applyMatrix4(it.mat).y);
    }
    return best;
  }

  hitSphere(x, y, z, r) {
    for (const it of this.items) {
      const dx = x - it.rock.x, dz = z - it.rock.z;
      const br = it.boundR + r;
      if (dx * dx + dz * dz > br * br || y - r > it.boundH) continue;
      this._sphere.center.set(x, y, z).applyMatrix4(it.inv);
      this._sphere.radius = r / it.minScale;
      if (it.bvh.intersectsSphere(this._sphere)) return true;
    }
    return false;
  }

  // Bake a top-down map: 1 inside rock at the waterline, fading to 0 about 35 m out to sea.
  bakeShore(renderer, rect) {
    const size = Math.min(4096, renderer.capabilities.maxTextureSize);
    const opts = { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const a = new THREE.WebGLRenderTarget(size, size, opts), b = new THREE.WebGLRenderTarget(size, size, opts);
    const slice = new THREE.ShaderMaterial({
      uniforms: { uRect: { value: new THREE.Vector4(rect.x, rect.z, rect.w, rect.h) } },
      vertexShader: `uniform vec4 uRect; varying float vY;
        void main() {
          mat4 m = modelMatrix;
          #ifdef USE_INSTANCING
            m = m * instanceMatrix;
          #endif
          vec4 wp = m * vec4(position, 1.0);
          vY = wp.y;
          gl_Position = vec4((wp.xz - uRect.xy) / uRect.zw * 2.0 - 1.0, 0.0, 1.0);
        }`,
      fragmentShader: `varying float vY; void main() { if (vY < 0.4) discard; gl_FragColor = vec4(1.0); }`,
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
    const scene = new THREE.Scene();
    const cam = new THREE.Camera();
    const saved = [];
    for (const mesh of this.group.children) { saved.push(mesh.material); mesh.material = slice; }
    scene.add(this.group);
    const prevRT = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(scene, cam);
    this.group.children.forEach((mesh, i) => { mesh.material = saved[i]; });
    scene.remove(this.group);

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uTex: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D uTex; uniform vec2 uDir; varying vec2 vUv;
        void main() { float s = 0.0; float w = 0.0;
          for (int i = -8; i <= 8; i++) { float k = exp(-float(i * i) / 34.0); s += texture2D(uTex, vUv + uDir * float(i)).r * k; w += k; }
          gl_FragColor = vec4(s / w); }`,
      depthTest: false, depthWrite: false,
    }));
    const qs = new THREE.Scene();
    qs.add(quad);
    const px = 1.7 / size;
    for (const [src, dst, dir] of [[a, b, [px, 0]], [b, a, [0, px]]]) {
      quad.material.uniforms.uTex.value = src.texture;
      quad.material.uniforms.uDir.value.set(dir[0], dir[1]);
      renderer.setRenderTarget(dst);
      renderer.render(qs, cam);
    }
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevClear, prevAlpha);
    b.dispose();
    return a.texture;
  }
}
