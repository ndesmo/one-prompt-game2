// Everything drawn: scene, camera, plane, rocks, sea, markers.
import * as THREE from 'three';
import { clamp, damp, lerp, angleDiff } from './util.js';
import { RADII } from './world.js';
import { SPEED, DT } from './sim.js';
import { skyUniforms, applyAtmosphere } from './atmos.js';
import { Sky, loadSkyTextures } from './sky.js';
import { Ocean } from './ocean.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PlaneModel } from './planeModel.js';

function lerpAngle(a, b, t) { return a + angleDiff(b, a) * t; }

export class View {
  constructor(canvas, world, sim, rockSet) {
    this.world = world;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    this.pixelRatio = Math.min(window.devicePixelRatio, 1.5);
    r.setPixelRatio(this.pixelRatio);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.FogExp2(0xffffff, 0.0002); // switches the shared haze on; the values come from atmos.js
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 16000);
    this.camYaw = sim.plane.yaw; this.camPitch = 0; this.camRoll = 0;
    this.camPos = new THREE.Vector3();
    this.camInit = false;

    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 3.0));
    scene.add(sun);
    scene.add(sun.target);

    this.ready = false;
    this.skyTex = loadSkyTextures(() => { this.skyReady = true; });
    this.sky = new Sky(r, scene);
    this.ocean = new Ocean();
    scene.add(this.ocean.mesh);

    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.08, 0.4, 3.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // rocks
    scene.add(rockSet.group);
    this.rockSet = rockSet;

    // plane
    this.plane = new THREE.Group();
    this.plane.rotation.order = 'YXZ';
    this.planeModel = new PlaneModel(() => { this.modelReady = true; });
    this.plane.add(this.planeModel.group);
    scene.add(this.plane);

    // the sun casts shadows only around the plane: wing on fuselage, struts on floats
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -8; sc.right = 8; sc.top = 8; sc.bottom = -8; sc.near = 10; sc.far = 80;
    sun.shadow.bias = -0.0015; sun.shadow.normalBias = 0.03;

    // gates
    this.gateMeshes = new Map();
    const gateGeo = new THREE.TorusGeometry(24, 0.9, 8, 48);
    for (const g of world.gates) {
      const m = new THREE.Mesh(gateGeo, new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.9, fog: false }));
      m.position.set(g.x, g.y, g.z);
      m.rotation.y = g.yaw;
      scene.add(m);
      this.gateMeshes.set(g, m);
    }

    // targets
    this.targetMeshes = [];
    for (const t of world.targets) {
      const grp = new THREE.Group();
      const ring = (r0, r1, c) => {
        const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
        grp.add(m); return m;
      };
      ring(0, RADII.bull, 0xd43d2a).position.y = 0.12;
      ring(RADII.bull, RADII.good, 0xf4ead8).position.y = 0.08;
      ring(RADII.good, RADII.ok, 0xd43d2a).position.y = 0.04;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 400, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.35, fog: false, depthWrite: false }));
      beam.position.y = 200;
      grp.add(beam);
      grp.userData.beam = beam;
      scene.add(grp);
      this.targetMeshes.push(grp);
    }
    // landing zone marker
    this.homeBeam = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 500, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.35, fog: false, depthWrite: false }));
    this.homeBeam.position.set(0, 250, 0);
    scene.add(this.homeBeam);

    // predicted impact ring
    this.impactRing = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, fog: false }));
    this.impactRing.renderOrder = 10;
    scene.add(this.impactRing);

    // sacks
    this.sackGeo = new THREE.BoxGeometry(1.0, 0.7, 0.7);
    this.sackMat = new THREE.MeshStandardMaterial({ color: 0xc9a56b, roughness: 0.9 });
    this.sackMeshes = new Map();

    // shoreline foam map (the rocks are borrowed for one frame, then put back)
    this.ocean.uniforms.uShore.value = rockSet.bakeShore(r, world.rect);
    this.ocean.uniforms.uShoreRect.value.set(world.rect.x, world.rect.z, world.rect.w, world.rect.h);
    scene.add(rockSet.group);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  onEvent() {}

  update(sim, alpha, dt) {
    const a = sim.prev, b = sim.plane;
    const px = lerp(a.x, b.x, alpha), py = lerp(a.y, b.y, alpha), pz = lerp(a.z, b.z, alpha);
    const yaw = lerpAngle(a.yaw, b.yaw, alpha), pitch = lerp(a.pitch, b.pitch, alpha), roll = lerpAngle(a.roll, b.roll, alpha);
    const t = performance.now() / 1000;
    const bob = b.onWater ? Math.sin(t * 1.7) * 0.06 * (1 - clamp(b.speed / 20, 0, 1)) : 0;
    this.plane.position.set(px, py + bob, pz);
    this.plane.rotation.set(pitch, yaw, -roll);
    this.planeModel.update(b, dt);

    // chase camera
    const speedK = clamp((b.speed - SPEED.slow) / (SPEED.boost - SPEED.slow), 0, 1);
    const crashed = b.crashed > 0;
    if (!crashed) {
      this.camYaw = lerpAngle(this.camYaw, yaw, 1 - Math.exp(-dt * 3.2));
      this.camPitch = damp(this.camPitch, pitch, 2.6, dt);
      this.camRoll = damp(this.camRoll, roll * 0.32, 3, dt);
    }
    const dist = 13.5 + speedK * 2.5, height = 3.4;
    const cp = Math.cos(this.camPitch * 0.75), sp = Math.sin(this.camPitch * 0.75);
    const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw);
    const want = new THREE.Vector3(px - fx * dist * cp, py + height - sp * dist + 0.6, pz - fz * dist * cp);
    want.y = Math.max(want.y, 1.2);
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; }
    this.camPos.lerp(want, 1 - Math.exp(-dt * (crashed ? 1.5 : 9)));
    this.camera.position.copy(this.camPos);
    const look = new THREE.Vector3(px + fx * 14 * cp, py + 1.6 + sp * 14 * 0.6, pz + fz * 14 * cp);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look);
    this.camera.rotateZ(-this.camRoll);
    const fov = 60 + speedK * 14;
    if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = damp(this.camera.fov, fov, 3, dt); this.camera.updateProjectionMatrix(); }

    // gates
    const leg = sim.currentLeg;
    for (const [g, m] of this.gateMeshes) {
      const live = g.leg === sim.leg && !sim.gateDone.has(g) && sim.phase === 'play';
      m.visible = live;
      if (live) m.rotation.z = t * 0.3;
    }
    // targets
    this.world.targets.forEach((tg, i) => {
      const grp = this.targetMeshes[i];
      const p = sim.targetPos(tg);
      grp.position.set(p.x, p.y, p.z);
      grp.userData.beam.visible = i === sim.leg && sim.phase === 'play';
    });
    this.homeBeam.visible = sim.leg >= this.world.targets.length && sim.phase === 'play';

    // impact prediction
    const im = sim.impact;
    this.impactRing.visible = im.valid && sim.phase === 'play' && Math.hypot(im.x - px, im.z - pz) < 900;
    if (im.valid) {
      this.impactRing.position.set(im.x, im.y + 0.3, im.z);
      const s = clamp(Math.hypot(im.x - this.camPos.x, im.z - this.camPos.z) / 120, 0.6, 5);
      this.impactRing.scale.setScalar(s);
      const c = im.dist <= RADII.bull ? 0x7dff8a : im.dist <= RADII.good ? 0xd8ff7a : im.dist <= RADII.ok ? 0xffe27a : 0xffffff;
      this.impactRing.material.color.setHex(c);
    }

    // sacks
    const seen = new Set();
    for (const s of sim.sacks) {
      let m = this.sackMeshes.get(s);
      if (!m) { m = new THREE.Mesh(this.sackGeo, this.sackMat); this.scene.add(m); this.sackMeshes.set(s, m); }
      m.position.set(s.x, s.y + 0.35, s.z);
      if (s.state === 'fall') m.rotation.set(s.age * 3 + s.rot, s.rot, s.age * 2);
      seen.add(s);
    }
    for (const [s, m] of this.sackMeshes) if (!seen.has(s)) { this.scene.remove(m); this.sackMeshes.delete(s); }

    // atmosphere
    const tod = sim.tod;
    skyUniforms.uTime.value = (sim.tick + alpha) * DT;
    const A = applyAtmosphere(tod, this.skyTex);
    this.sun.color.setRGB(A.sun[0], A.sun[1], A.sun[2]);
    this.sun.intensity = A.sunI * skyUniforms.uSunVis.value;
    this.sun.target.position.set(px, py, pz);
    this.sun.position.set(px + A.sunDir.x * 40, py + Math.max(A.sunDir.y, 0.03) * 40, pz + A.sunDir.z * 40);
    this.planeModel.setNight(A.night, skyUniforms.uTime.value);
    this.ready = !!(this.skyReady && this.modelReady);
    if (this.skyReady) this.sky.updateEnv(tod);
    this.ocean.update(this.camPos.x, this.camPos.z);
    this.composer.render();
  }
}
