// Pose-driven stylized avatar (third person) + first-person viewmodel arms.
import * as THREE from '../vendor/three.module.js';
import { clamp, damp, lerp } from './noise.js';

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

function limb(len, r, mat, taper = 0.8) {
  const g = new THREE.CapsuleGeometry(r, len, 4, 8);
  g.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

export class Avatar {
  constructor(scene) {
    this.scene = scene;
    this.poseWeight = 0;
    this.walkPhase = 0;
    this.smooth = {};
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._build();
    this._buildFP();
  }

  _build() {
    const skin = new THREE.MeshStandardMaterial({ color: 0xf2c9a0, roughness: 0.7 });
    const robe = new THREE.MeshStandardMaterial({ color: 0x2f7f6f, roughness: 0.75 });
    const robeLight = new THREE.MeshStandardMaterial({ color: 0x3f9f8a, roughness: 0.75 });
    const sash = new THREE.MeshStandardMaterial({ color: 0xf2b544, roughness: 0.5, metalness: 0.2 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x3a4a5f, roughness: 0.8 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x2a2230, roughness: 0.6 });
    const shoe = new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.8 });

    this.group = new THREE.Group();
    this.hips = new THREE.Group();
    this.hips.position.y = 0.98;
    this.group.add(this.hips);

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.26), pants);
    pelvis.castShadow = true;
    this.hips.add(pelvis);

    this.torso = new THREE.Group();
    this.hips.add(this.torso);
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.34, 4, 10), robe);
    chest.position.y = 0.34; chest.castShadow = true;
    this.torso.add(chest);
    const sashM = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.05, 6, 14), sash);
    sashM.rotation.x = Math.PI / 2; sashM.position.y = 0.16;
    this.torso.add(sashM);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 12), robeLight);
    collar.rotation.x = Math.PI / 2 - 0.3; collar.position.y = 0.56;
    this.torso.add(collar);

    this.headP = new THREE.Group();
    this.headP.position.y = 0.62;
    this.torso.add(this.headP);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), skin);
    head.position.y = 0.14; head.castShadow = true;
    this.headP.add(head);
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    hairCap.position.y = 0.16;
    this.headP.add(hairCap);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), hair);
    bun.position.set(0, 0.32, -0.04);
    this.headP.add(bun);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 5), sash);
    pin.rotation.z = Math.PI / 2.4; pin.position.set(0.06, 0.32, -0.04);
    this.headP.add(pin);

    // scarf ribbon
    this.scarf = [];
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.22), new THREE.MeshStandardMaterial({ color: 0xe0503a, roughness: 0.7, side: THREE.DoubleSide }));
      s.position.set(0, 0.5 - i * 0.02, -0.24 - i * 0.2);
      this.torso.add(s);
      this.scarf.push(s);
    }

    const mkArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.34, 0.5, 0);
      this.torso.add(shoulder);
      const delt = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), robe);
      delt.castShadow = true;
      shoulder.add(delt);
      const sleeve = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 8), robeLight);
      sleeve.position.y = -0.13; sleeve.castShadow = true;
      shoulder.add(sleeve);
      shoulder.add(limb(0.26, 0.07, robe));
      const elbow = new THREE.Group();
      elbow.position.y = -0.32;
      shoulder.add(elbow);
      elbow.add(limb(0.24, 0.06, skin));
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), skin);
      hand.position.y = -0.3; hand.castShadow = true;
      elbow.add(hand);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._handGlow(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      glow.scale.set(0.9, 0.9, 1);
      glow.position.y = -0.32;
      elbow.add(glow);
      return { shoulder, elbow, hand, glow };
    };
    // anatomical right -> local -X (mirrors the user as seen from behind)
    this.armR = mkArm(-1);
    this.armL = mkArm(1);

    const mkLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.16, -0.06, 0);
      this.hips.add(hip);
      hip.add(limb(0.36, 0.09, pants));
      const knee = new THREE.Group();
      knee.position.y = -0.42;
      hip.add(knee);
      knee.add(limb(0.36, 0.075, pants));
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.28), shoe);
      foot.position.set(0, -0.42, 0.06); foot.castShadow = true;
      knee.add(foot);
      return { hip, knee, foot };
    };
    this.legR = mkLeg(-1);
    this.legL = mkLeg(1);

    this.scene.add(this.group);
  }

  _handGlow() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    gr.addColorStop(0, '#eafff5'); gr.addColorStop(0.3, '#37d39a'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _buildFP() {
    this.fp = new THREE.Group();
    this.fp.visible = false;
    const skin = new THREE.MeshStandardMaterial({ color: 0xf2c9a0, roughness: 0.7 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x2f7f6f, roughness: 0.75 });
    const mkFPArm = (side) => {
      const root = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.062, 1, 8), sleeve);
      upper.geometry.translate(0, 0.5, 0);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1, 8), skin);
      fore.geometry.translate(0, 0.5, 0);
      const hand = new THREE.Group();
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.13), skin);
      hand.add(palm);
      const fingers = [];
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.08, 3, 6), skin);
        f.position.set(-0.04 + i * 0.027, 0, 0.1);
        f.rotation.x = Math.PI / 2;
        hand.add(f); fingers.push(f);
      }
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.06, 3, 6), skin);
      thumb.position.set(side * 0.07, 0, 0.03);
      thumb.rotation.z = side * 0.8;
      hand.add(thumb);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._handGlow(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      glow.scale.set(0.32, 0.32, 1);
      hand.add(glow);
      root.add(upper, fore, hand);
      this.fp.add(root);
      return { root, upper, fore, hand, fingers, thumb, glow, side };
    };
    this.fpR = mkFPArm(-1);
    this.fpL = mkFPArm(1);
  }

  attachFP(camera) {
    camera.add(this.fp);
  }

  _segDir(lm, a, b, out, depthScale = 2.2) {
    const ax = 1 - lm[a].x, bx = 1 - lm[b].x;
    const dx = bx - ax, dy = lm[b].y - lm[a].y, dz = (lm[b].z - lm[a].z) * depthScale;
    out.set(-dx, -dy, -dz);
    if (out.lengthSq() < 1e-6) return false;
    out.normalize();
    return true;
  }

  _applyQ(pivot, dir, rest, key, w, dt) {
    this._q.setFromUnitVectors(rest, dir);
    if (!this.smooth[key]) this.smooth[key] = this._q.clone();
    this.smooth[key].slerp(this._q, clamp(w * dt * 14, 0, 1));
    pivot.quaternion.copy(this.smooth[key]);
  }

  setPose(lm, weight, dt, state) {
    this.poseWeight = damp(this.poseWeight, weight, 6, dt);
    const w = this.poseWeight;
    const { speed, crouch, airborne, reachL, reachR, t } = state;

    // procedural layer
    this.walkPhase += dt * (4 + speed * 1.4);
    const sf = clamp(speed / 6, 0, 1.3);
    const swing = Math.sin(this.walkPhase) * 0.65 * sf;
    const swing2 = Math.sin(this.walkPhase + Math.PI) * 0.65 * sf;
    const idle = Math.sin(t * 1.8) * 0.03;
    const bob = Math.abs(Math.sin(this.walkPhase)) * 0.06 * sf;

    this.hips.position.y = 0.98 - (crouch ? 0.28 : 0) + bob + idle * 0.3;
    this.group.rotation.z = damp(this.group.rotation.z, 0, 8, dt);

    const proc = (pivot, rx, rz, key) => {
      this._q.setFromEuler(new THREE.Euler(rx, 0, rz));
      if (!this.smooth[key]) this.smooth[key] = this._q.clone();
      this.smooth[key].slerp(this._q, clamp(dt * 12, 0, 1));
      if (w < 0.98) pivot.quaternion.slerp(this.smooth[key], 1 - w);
    };

    // torso & head procedural
    proc(this.torso, crouch ? 0.35 : sf * 0.08, 0, 'torsoP');
    proc(this.headP, 0, 0, 'headP');

    // arms procedural
    proc(this.armR.shoulder, swing2, -0.08, 'armRP');
    proc(this.armR.elbow, -0.25 - Math.max(0, swing2) * 0.5, 0, 'elbRP');
    proc(this.armL.shoulder, swing, 0.08, 'armLP');
    proc(this.armL.elbow, -0.25 - Math.max(0, swing) * 0.5, 0, 'elbLP');
    // legs procedural
    const tuck = airborne ? 0.7 : 0;
    proc(this.legR.hip, swing + tuck, 0, 'legRP');
    proc(this.legR.knee, Math.max(0, -swing) * 0.9 + tuck * 0.8 + (crouch ? 0.9 : 0), 0, 'kneeRP');
    proc(this.legL.hip, swing2 + tuck, 0, 'legLP');
    proc(this.legL.knee, Math.max(0, -swing2) * 0.9 + tuck * 0.8 + (crouch ? 0.9 : 0), 0, 'kneeLP');

    if (lm && w > 0.02) {
      const vis = (i) => !!lm[i] && (lm[i].visibility ?? 1) > 0.4;
      const dir = this._v;
      if (vis(11) && vis(12) && vis(23) && vis(24)) {
        const hm = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2, z: (lm[23].z + lm[24].z) / 2 };
        const sm = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2, z: (lm[11].z + lm[12].z) / 2 };
        const dx = (1 - sm.x) - (1 - hm.x), dy = sm.y - hm.y, dz = (sm.z - hm.z) * 1.6;
        dir.set(-dx, -dy, -dz).normalize();
        this._applyQ(this.torso, dir, UP, 'torso', w, dt);
        if (vis(0)) {
          const nd = { x: 1 - lm[0].x, y: lm[0].y, z: lm[0].z };
          dir.set(-(nd.x - (1 - sm.x)), -(nd.y - sm.y), -(nd.z - sm.z) * 1.6).normalize();
          this._applyQ(this.headP, dir, UP, 'head', w * 0.7, dt);
        }
      }
      const arm = (sh, el, wr, A, B, C, kA, kB) => {
        if (vis(A) && vis(B)) { this._segDir(lm, A, B, dir); this._applyQ(sh, dir, DOWN, kA, w, dt); }
        if (vis(B) && vis(C)) { this._segDir(lm, B, C, dir); this._applyQ(el, dir, DOWN, kB, w, dt); }
      };
      arm(this.armR.shoulder, this.armR.elbow, null, 12, 14, 16, 'armR', 'elbR');
      arm(this.armL.shoulder, this.armL.elbow, null, 11, 13, 15, 'armL', 'elbL');
      const leg = (hip, knee, A, B, C, kA, kB) => {
        if (vis(A) && vis(B)) { this._segDir(lm, A, B, dir, 1.4); this._applyQ(hip, dir, DOWN, kA, w, dt); }
        if (vis(B) && vis(C)) { this._segDir(lm, B, C, dir, 1.4); this._applyQ(knee, dir, DOWN, kB, w, dt); }
      };
      leg(this.legR.hip, this.legR.knee, 24, 26, 28, 'legR', 'kneeR');
      leg(this.legL.hip, this.legL.knee, 23, 25, 27, 'legL', 'kneeL');
    }

    // reach glow on hands
    this.armR.glow.material.opacity = damp(this.armR.glow.material.opacity, reachR ? 0.85 : 0, 8, dt);
    this.armL.glow.material.opacity = damp(this.armL.glow.material.opacity, reachL ? 0.85 : 0, 8, dt);

    // scarf sway
    this.scarf.forEach((s, i) => {
      s.rotation.x = Math.sin(t * 3 + i * 0.8) * 0.2 - sf * 0.3;
      s.rotation.y = Math.sin(t * 2.2 + i) * 0.15;
    });

    this._updateFP(lm, w, dt, state);
  }

  _updateFP(lm, w, dt, state) {
    const { reachL, reachR, t, speed } = state;
    const sway = Math.sin(this.walkPhase) * 0.03 * clamp(speed / 6, 0, 1);
    const targets = [
      { arm: this.fpR, reach: reachR, lmIdx: [12, 14, 16], side: -1 },
      { arm: this.fpL, reach: reachL, lmIdx: [11, 13, 15], side: 1 },
    ];
    for (const { arm, reach, lmIdx, side } of targets) {
      let hx = side * 0.42, hy = -0.26, hz = -0.72;
      let open = 0.5;
      if (lm && w > 0.3 && lm[lmIdx[2]]) {
        const wr = lm[lmIdx[2]];
        const mx = 1 - wr.x;
        hx = side * 0.2 + (mx - 0.5) * 1.5;
        hy = (0.5 - wr.y) * 1.3 - 0.12;
        hz = -0.62 + wr.z * 1.2;
        const idx = lm[lmIdx[2] + 4];
        if (idx) open = clamp(Math.hypot(idx.x - wr.x, idx.y - wr.y) * 6, 0.1, 1);
      }
      if (reach) { hz -= 0.3; hy += 0.1; }
      hx = clamp(hx, -0.7, 0.7); hy = clamp(hy, -0.5, 0.34); hz = clamp(hz, -1.3, -0.6);
      const S = new THREE.Vector3(side * 0.46, -0.5 + sway, -0.6);
      const H = new THREE.Vector3(hx, hy + sway, hz);
      const mid = S.clone().lerp(H, 0.5).add(new THREE.Vector3(side * 0.1, -0.1, 0.02));
      const setSeg = (mesh, a, b) => {
        const d = b.clone().sub(a);
        const len = d.length();
        mesh.position.copy(a);
        mesh.scale.set(1, len, 1);
        mesh.quaternion.setFromUnitVectors(UP, d.normalize());
      };
      setSeg(arm.upper, S, mid);
      setSeg(arm.fore, mid, H);
      arm.hand.position.copy(H);
      arm.hand.lookAt(H.clone().add(new THREE.Vector3(0, 0.1, -1)));
      arm.fingers.forEach((f, i) => {
        f.rotation.x = Math.PI / 2 - (1 - open) * 1.1;
        f.position.z = 0.1 - (1 - open) * 0.03;
      });
      arm.glow.material.opacity = damp(arm.glow.material.opacity, reach ? 0.55 : 0, 8, dt);
    }
  }

  setFPMode(on) {
    this.fp.visible = on;
    this.group.visible = !on;
  }

  setVisible(v) {
    this.group.visible = v;
  }
}