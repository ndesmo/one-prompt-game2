// Everything people built: harbour, lighthouse, village, raft, trawler, weather station, cove jetty.
// Models come from tools/blender/build_props.py; materials are assigned here by name.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HOME, trawlerPos } from './world.js';
import { skyUniforms } from './atmos.js';
import { waveHeight } from './ocean.js';
import { Ribbon } from './fx.js';

const TEXTURED = ['planks', 'plaster', 'slate', 'iron', 'stone'];

function loadTex(url) {
  const t = new THREE.TextureLoader().load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function loadProps() {
  return new Promise((resolve, reject) => new GLTFLoader().load('./models/props.glb', (g) => resolve(g.scene), undefined, reject));
}

// which way a jetty's local "inland" (-Z in three) should face: from the target to its rock
function yawToward(from, to) { return Math.atan2(-(to.x - from.x), -(to.z - from.z)); }

export class PropSet {
  constructor(world, root) {
    this.group = new THREE.Group();
    this.items = []; // static colliders
    this.lamps = []; // { pos, color, size, obj }
    this._sphere = new THREE.Sphere();

    const mats = {};
    for (const m of TEXTURED) mats[m] = new THREE.MeshStandardMaterial({ map: loadTex(`./tex/prop_${m}.jpg`), vertexColors: true, roughness: m === 'slate' ? 0.75 : 0.92, metalness: 0, envMapIntensity: 1.5 });
    const gain = { planks: 1.5, stone: 1.55, plaster: 1.3, slate: 1.25, iron: 1.3 };
    for (const m of TEXTURED) mats[m].color.setScalar(gain[m]);
    mats.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
    mats.glass = new THREE.MeshBasicMaterial({ vertexColors: true });
    mats.lamp = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.mats = mats;

    const rockOf = (name) => world.rocks.find((r) => r.name === name);
    const tgt = (id) => world.targets.find((t) => t.id === id);
    const place = {
      Raft: { at: tgt('raft'), y: 0, yaw: 0.5 },
      Cove: { at: tgt('cove'), y: 0, yaw: yawToward(tgt('cove'), rockOf('Needle')) },
      Village: { at: tgt('village'), y: 0, yaw: yawToward(tgt('village'), rockOf("Gannet's Rest")) },
      Station: { at: tgt('station'), y: tgt('station').y, yaw: 0.4 },
      Harbour: { at: HOME, y: 0, yaw: 0 },
      Trawler: { at: tgt('trawler'), y: 0, yaw: 0, moving: true },
    };
    this.objects = {};
    for (const node of [...root.children]) {
      const p = place[node.name];
      if (!p) continue;
      node.traverse((o) => {
        if (!o.isMesh) return;
        o.material = mats[o.material.name] || mats.paint;
        o.castShadow = false;
      });
      node.position.set(p.at.x, p.y, p.at.z);
      node.rotation.set(0, p.yaw, 0);
      node.updateMatrixWorld(true);
      this.group.add(node);
      this.objects[node.name] = node;
      // lamps were exported as empties
      node.traverse((o) => {
        if (o.isMesh || !/_Lamp_/.test(o.name)) return;
        const red = node.name === 'Station' && /mast/.test(o.name);
        const win = /_Lamp_win/.test(o.name);
        this.lamps.push({ obj: o, pos: new THREE.Vector3(), big: /lighthouse/.test(o.name), color: red ? [1, 0.16, 0.08] : win ? [1, 0.6, 0.25] : [1, 0.78, 0.45], blink: red, win });
      });
      if (!p.moving) {
        const geos = [];
        node.traverse((o) => { if (o.isMesh) { const g = o.geometry.clone().applyMatrix4(o.matrixWorld); for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k); geos.push(g); } });
        const merged = mergeGeometries(geos);
        merged.computeBoundingSphere();
        this.items.push({ bvh: new MeshBVH(merged), c: merged.boundingSphere.center.clone(), r: merged.boundingSphere.radius });
      }
    }
    this.trawler = this.objects.Trawler;
    this.trawlerTarget = tgt('trawler');
    this.raft = this.objects.Raft;
    this.wake = new Ribbon(this.group, { max: 150, life: 16, flat: true, width0: 2.4, widthGrow: 0.7, opacity: 1.15, onWater: true, fade: 0.8 });
    this.wakeT = 0;
    for (let t = -15; t < 0; t += 0.12) { const q = trawlerPos(this.trawlerTarget, t); this.wake.add(q.x - Math.cos(q.heading) * 10.5, 0, q.z - Math.sin(q.heading) * 10.5, 1); this.wake.pts[this.wake.pts.length - 1].age = -t; }

    // lamp glows: additive points that come up as the light goes
    const n = this.lamps.length;
    const g = new THREE.BufferGeometry();
    this.lampPos = new Float32Array(n * 3);
    const lc = new Float32Array(n * 4);
    this.lamps.forEach((l, i) => { lc[i * 4] = l.color[0]; lc[i * 4 + 1] = l.color[1]; lc[i * 4 + 2] = l.color[2]; lc[i * 4 + 3] = l.big ? 5 : l.blink ? 1.6 : l.win ? 0.6 : 1; });
    g.setAttribute('position', new THREE.BufferAttribute(this.lampPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('lc', new THREE.BufferAttribute(lc, 4));
    this.glowMat = new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms, uScale: { value: 600 }, uGlow: { value: 0 } },
      vertexShader: `attribute vec4 lc; varying vec4 vC; varying float vDist; uniform float uScale; uniform float uGlow;
        void main() { vC = lc; vec4 mv = viewMatrix * vec4(position, 1.0); vDist = -mv.z;
          // glows keep a minimum size on screen so distant lamps read as points of light
          gl_PointSize = clamp(lc.a * 2.6 * uScale / max(-mv.z, 1.0), 3.0 + lc.a, 220.0) * step(0.01, uGlow);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uGlow; varying vec4 vC; varying float vDist;
        void main() { vec2 d = gl_PointCoord * 2.0 - 1.0; float r = length(d);
          float a = pow(max(0.0, 1.0 - r), 2.6) + 0.6 * pow(max(0.0, 1.0 - r * 3.0), 2.0);
          float far = exp(-vDist * 0.00012);
          gl_FragColor = vec4(vC.rgb * a * uGlow * far * 4.0, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.glow = new THREE.Points(g, this.glowMat);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 8;
    this.group.add(this.glow);

    // the lighthouse beam: two long soft cones turning about the lamp
    const lh = this.lamps.find((l) => l.big);
    this.beam = new THREE.Group();
    if (lh) {
      lh.obj.getWorldPosition(this.beam.position);
      const L = 650;
      const cone = new THREE.CylinderGeometry(1.0, 20, L, 20, 1, true).rotateZ(Math.PI / 2).translate(L / 2, 0, 0);
      this.beamMat = new THREE.ShaderMaterial({
        uniforms: { uGlow: { value: 0 } },
        vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV;
          void main() { vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform float uGlow; varying vec3 vP; varying vec3 vN; varying vec3 vV;
          void main() { float along = clamp(vP.x / 650.0, 0.0, 1.0);
            float rim = pow(abs(dot(normalize(vN), normalize(vV))), 3.0);
            float a = rim * pow(1.0 - along, 2.2) * smoothstep(0.0, 0.02, along) * uGlow;
            gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * a, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      for (const r of [0, Math.PI]) {
        const m = new THREE.Mesh(cone, this.beamMat);
        m.rotation.y = r;
        m.frustumCulled = false;
        m.renderOrder = 7;
        this.beam.add(m);
      }
      this.group.add(this.beam);
    }
  }

  hitSphere(x, y, z, r) {
    for (const it of this.items) {
      const dx = x - it.c.x, dy = y - it.c.y, dz = z - it.c.z, br = it.r + r;
      if (dx * dx + dy * dy + dz * dz > br * br) continue;
      this._sphere.center.set(x, y, z);
      this._sphere.radius = r;
      if (it.bvh.intersectsSphere(this._sphere)) return true;
    }
    return false;
  }

  update(sim, time, night, pixelScale, dt = 0, camera = null) {
    // the trawler steams round its circuit, pitching a little
    const tp = trawlerPos(this.trawlerTarget, sim.time);
    const tr = this.trawler;
    tr.position.set(tp.x, waveHeight(tp.x, tp.z, time) * 0.5 - 0.15, tp.z);
    tr.rotation.set(Math.sin(time * 0.9) * 0.035, -tp.heading, Math.sin(time * 0.7 + 1) * 0.03, 'YXZ');
    this.wakeT -= dt;
    if (this.wakeT <= 0 && dt > 0) { this.wakeT = 0.12; this.wake.add(tp.x - Math.cos(tp.heading) * 10.5, 0, tp.z - Math.sin(tp.heading) * 10.5, 1); }
    if (camera) this.wake.update(dt, camera, time);
    const rf = this.raft;
    rf.position.y = waveHeight(rf.position.x, rf.position.z, time) * 0.35;
    rf.rotation.x = Math.sin(time * 0.8) * 0.012; rf.rotation.z = Math.sin(time * 0.65 + 2) * 0.012;

    // windows and lamps come up as it gets dark
    const lit = THREE.MathUtils.smoothstep(night, 0.05, 0.6);
    this.mats.glass.color.setScalar(1.1 + lit * 2.8);
    this.mats.lamp.color.setScalar(0.5 + lit * 7);
    this.glowMat.uniforms.uGlow.value = lit;
    this.glowMat.uniforms.uScale.value = pixelScale;
    this.lamps.forEach((l, i) => {
      l.obj.getWorldPosition(l.pos);
      const on = l.blink ? (Math.sin(time * 3.0) > 0.2 ? 1 : 0) : 1;
      this.lampPos[i * 3] = l.pos.x; this.lampPos[i * 3 + 1] = on ? l.pos.y : -1e4; this.lampPos[i * 3 + 2] = l.pos.z;
    });
    this.glow.geometry.attributes.position.needsUpdate = true;
    if (this.beamMat) {
      this.beam.rotation.y = time * 0.5;
      this.beamMat.uniforms.uGlow.value = 0.015 + lit * 0.16;
    }
  }
}
