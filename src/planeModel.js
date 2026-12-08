// The Saltwing: loads the Blender-built model and animates its moving parts.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { damp } from './util.js';

function propDiscTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 14, 128, 128, 126);
  grad.addColorStop(0, 'rgba(20,20,22,0)');
  grad.addColorStop(0.15, 'rgba(20,20,22,0.34)');
  grad.addColorStop(0.8, 'rgba(24,24,26,0.2)');
  grad.addColorStop(0.86, 'rgba(230,170,30,0.34)');
  grad.addColorStop(0.97, 'rgba(230,170,30,0.26)');
  grad.addColorStop(1, 'rgba(230,170,30,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  // three soft darker sweeps, the ghost of the blades
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 3; i++) {
    g.save();
    g.translate(128, 128);
    g.rotate((i * Math.PI * 2) / 3);
    const sw = g.createLinearGradient(-40, 0, 40, 0);
    sw.addColorStop(0, 'rgba(10,10,12,0)'); sw.addColorStop(0.5, 'rgba(10,10,12,0.3)'); sw.addColorStop(1, 'rgba(10,10,12,0)');
    g.fillStyle = sw;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-44, -128); g.lineTo(44, -128); g.closePath(); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class PlaneModel {
  constructor(onReady) {
    this.group = new THREE.Group();
    this.parts = {};
    this.spin = 0;
    this.rpm = 0;
    this.lamps = [];
    this.disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.2, 40),
      new THREE.MeshBasicMaterial({ map: propDiscTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 })
    );
    this.disc.position.set(0, 0, -3.46);
    this.disc.renderOrder = 5;
    this.group.add(this.disc);
    new GLTFLoader().load('./models/saltwing.glb', (gltf) => {
      const root = gltf.scene;
      root.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          const m = o.material;
          if (m.map) m.map.anisotropy = 8;
          if (m.name === 'Glass') { m.envMapIntensity = 1.6; }
          if (m.name === 'Paint') { m.envMapIntensity = 1.0; m.normalScale.set(0.9, 0.9); }
          if (m.name.startsWith('Lamp')) { this.lamps.push(m); m.userData.base = m.emissiveIntensity; }
        }
        if (['Prop', 'AileronL', 'AileronR', 'Elevator', 'Rudder'].includes(o.name)) this.parts[o.name] = o;
      });
      this.group.add(root);
      onReady && onReady();
    });
  }

  update(p, dt) {
    const P = this.parts;
    // engine speed follows the throttle; idle still turns
    const target = p.crashed > 0 ? 0 : 6 + p.throttle * 34;
    this.rpm = damp(this.rpm, target, 2.5, dt);
    // show the blades turning at a rate the eye can follow, and fade a blur disc in over them
    const blur = THREE.MathUtils.smoothstep(this.rpm, 9, 22);
    this.spin += dt * (blur > 0.5 ? 2.2 + this.rpm * 0.12 : this.rpm) * Math.PI * 2 * (blur > 0.5 ? -0.35 : 1);
    if (P.Prop) {
      P.Prop.rotation.z = this.spin;
      P.Prop.traverse((o) => { if (o.isMesh && o.material.name === 'Paint') { /* shared material: leave */ } });
    }
    this.disc.material.opacity = blur;
    this.disc.rotation.z = this.spin * 3.1;
    const ax = THREE.MathUtils.clamp(p.cx || 0, -1, 1), ay = THREE.MathUtils.clamp(p.cy || 0, -1, 1);
    if (P.AileronR) P.AileronR.rotation.x = damp(P.AileronR.rotation.x, -ax * 0.38, 12, dt);
    if (P.AileronL) P.AileronL.rotation.x = damp(P.AileronL.rotation.x, ax * 0.38, 12, dt);
    if (P.Elevator) P.Elevator.rotation.x = damp(P.Elevator.rotation.x, -ay * 0.36, 12, dt);
    if (P.Rudder) P.Rudder.rotation.y = damp(P.Rudder.rotation.y, ax * 0.3, 10, dt);
  }

  // night: 0..1, brightens the lamps as the light goes
  setNight(n, t) {
    const blink = (Math.sin(t * 5.2) > 0.82 ? 3 : 1);
    for (const m of this.lamps) m.emissiveIntensity = m.userData.base * (0.6 + n * 2.2) * (m.name === 'LampRed' ? blink : 1);
  }
}
