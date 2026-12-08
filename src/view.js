// Everything drawn: scene, camera, plane, rocks, sea, markers.
import * as THREE from 'three';
import { clamp, damp, lerp, angleDiff } from './util.js';
import { SPEED, DT } from './sim.js';
import { skyUniforms, applyAtmosphere } from './atmos.js';
import { Sky, loadSkyTextures } from './sky.js';
import { Ocean } from './ocean.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PlaneModel } from './planeModel.js';
import { Markers } from './markers.js';
import { Birds } from './birds.js';

function lerpAngle(a, b, t) { return a + angleDiff(b, a) * t; }

export class View {
  constructor(canvas, world, sim, rockSet, propSet) {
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

    this.props = propSet;
    scene.add(propSet.group);

    this.markers = new Markers(scene, world);
    this.birds = new Birds(scene, world);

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

  onEvent(ev, sim) { this.markers.onEvent(ev, sim); }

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
    const look = new THREE.Vector3(px + fx * 14 * cp, py + 1.6 + sp * 14 * 0.6, pz + fz * 14 * cp);
    // title and ending: a slow orbit instead of the chase view, blended in and out
    const cineOn = sim.phase !== 'play';
    this.cine = damp(this.cine ?? (cineOn ? 1 : 0), cineOn ? 1 : 0, cineOn ? 0.9 : 1.6, dt);
    if (this.cine > 0.002) {
      this.cineT = (this.cineT || 0) + dt;
      let ang, rad, hgt;
      if (sim.phase === 'ending') { const e = Math.min(sim.endTimer, 40); ang = yaw - 2.3 - e * 0.045; rad = 20 + e * 0.35; hgt = 3.5 + e * 0.22; }
      else { ang = yaw - 2.3 + Math.sin(this.cineT * 0.11) * 0.2; rad = 21; hgt = 2.4 + Math.sin(this.cineT * 0.17) * 0.5; }
      const k = this.cine * this.cine * (3 - 2 * this.cine);
      let cw, cl;
      if (sim.phase === 'ending') {
        // look past the plane at the lit harbour and the lighthouse, plane to the right of the card
        const e = Math.min(sim.endTimer, 60);
        const a0 = Math.atan2(92 - pz, 40 - px) + Math.sin(e * 0.05) * 0.25;
        const dx = Math.cos(a0), dz = Math.sin(a0);
        cw = new THREE.Vector3(px - dx * rad, py + hgt, pz - dz * rad);
        cl = new THREE.Vector3(px + dz * 8 + dx * 10, py + 4, pz - dx * 8 + dz * 10);
      } else {
        cw = new THREE.Vector3(px - Math.sin(ang) * rad, py + hgt, pz - Math.cos(ang) * rad);
        cl = new THREE.Vector3(px + Math.sin(ang - 1.1) * 5.5, py + 3.6, pz + Math.cos(ang - 1.1) * 5.5);
      }
      want.lerp(cw, k); look.lerp(cl, k);
    }
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; }
    this.camPos.lerp(want, 1 - Math.exp(-dt * (crashed ? 1.5 : 9)));
    this.camera.position.copy(this.camPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look);
    this.camera.rotateZ(-this.camRoll * (1 - this.cine));
    const fov = 60 + speedK * 14;
    if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = damp(this.camera.fov, fov, 3, dt); this.camera.updateProjectionMatrix(); }

    const pixelScale = (this.renderer.domElement.height * 0.5) / Math.tan((this.camera.fov * Math.PI) / 360);
    this.markers.update(sim, { x: px, y: py, z: pz, yaw, pitch, roll }, dt, this.camera, pixelScale);

    // atmosphere
    const tod = sim.tod;
    skyUniforms.uTime.value = (sim.tick + alpha) * DT;
    const A = applyAtmosphere(tod, this.skyTex);
    this.sun.color.setRGB(A.sun[0], A.sun[1], A.sun[2]);
    this.sun.intensity = A.sunI * skyUniforms.uSunVis.value;
    this.sun.target.position.set(px, py, pz);
    this.sun.position.set(px + A.sunDir.x * 40, py + Math.max(A.sunDir.y, 0.03) * 40, pz + A.sunDir.z * 40);
    this.planeModel.setNight(A.night, skyUniforms.uTime.value);
    this.props.update(sim, skyUniforms.uTime.value, A.night, pixelScale, dt, this.camera);
    this.birds.update(this.props.trawler.position);
    this.ready = !!(this.skyReady && this.modelReady);
    if (this.skyReady) this.sky.updateEnv(tod);
    this.ocean.update(this.camPos.x, this.camPos.z);
    this.composer.render();
  }
}
