// MediaPipe Pose Landmarker (BlazePose 33pts) wrapper + gesture state machine + skeleton preview + demo pose source.
import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { clamp, damp } from './noise.js';

const CONNECTIONS = [
  [11, 12, 'torso'], [11, 23, 'torso'], [12, 24, 'torso'], [23, 24, 'torso'],
  [11, 13, 'armL'], [13, 15, 'armL'], [12, 14, 'armR'], [14, 16, 'armR'],
  [15, 17, 'handL'], [15, 19, 'handL'], [17, 19, 'handL'],
  [16, 18, 'handR'], [16, 20, 'handR'], [18, 20, 'handR'],
  [23, 25, 'legL'], [25, 27, 'legL'], [24, 26, 'legR'], [26, 28, 'legR'],
  [27, 29, 'legL'], [29, 31, 'legL'], [27, 31, 'legL'],
  [28, 30, 'legR'], [30, 32, 'legR'], [28, 32, 'legR'],
];
const COLORS = { torso: '#7fd7e8', armL: '#f2b544', armR: '#ffb347', handL: '#ffd97a', handR: '#ffd97a', legL: '#37d39a', legR: '#6fe3a5' };

export class Tracker {
  constructor(video, preview, onStatus) {
    this.video = video;
    this.preview = preview;
    this.pctx = preview.getContext('2d');
    this.onStatus = onStatus || (() => {});
    this.mode = 'idle';
    this.running = false;
    this.landmarker = null;
    this.modelReady = false;
    this.lm = null;
    this.lastDetect = 0;
    this.lastFrame = performance.now();
    this.calib = { n: 0, ankleY: 0, hipY: 0, torso: 0, done: false };
    this.steps = [];
    this.lastStepLeg = null;
    this.lastStepTime = 0;
    this.refractory = { L: 0, R: 0 };
    this.marchSpeed = 0;
    this.highStepUntil = 0;
    this.jumpCooldown = 0;
    this.bothLiftStart = 0;
    this.handsUpStart = 0;
    this.toggleCooldown = 0;
    this.sensitivity = 1;
    this.demoT = 0;
    this.state = this._emptyState();
    this.delegate = 'GPU';
  }

  _emptyState() {
    return { locked: false, lm: null, marchSpeed: 0, turn: 0, reachL: false, reachR: false, crouch: false, jump: false, stepL: false, stepR: false, highStep: false, toggleCam: false, handsUp: false, lean: 0 };
  }

  async initModel(onProgress) {
    if (this.modelReady) return;
    this.onStatus('loading');
    try {
      const fileset = await FilesetResolver.forVisionTasks('vendor/mediapipe/wasm');
      const resp = await fetch('vendor/models/pose_landmarker_full.task');
      if (!resp.ok) throw new Error('model fetch ' + resp.status);
      const total = +resp.headers.get('Content-Length') || 9400000;
      const reader = resp.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        onProgress && onProgress(clamp(got / total, 0, 1));
      }
      const buf = new Uint8Array(got);
      let off = 0;
      for (const c of chunks) { buf.set(c, off); off += c.length; }
      const opts = (delegate) => ({
        baseOptions: { modelAssetBuffer: buf, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      try {
        this.landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU'));
        this.delegate = 'GPU';
      } catch (e) {
        this.landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
        this.delegate = 'CPU';
      }
      this.modelReady = true;
      this.onStatus('ready');
    } catch (e) {
      console.warn('Pose model init failed:', e);
      this.onStatus('error');
      throw e;
    }
  }

  async startCamera() {
    if (!this.modelReady) await this.initModel();
    this.onStatus('camera-starting');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
    this.mode = 'camera';
    this.running = true;
    this.resetCalibration();
    this.onStatus('camera');
  }

  startDemo() {
    this.mode = 'demo';
    this.running = true;
    this.demoT = 0;
    this.resetCalibration();
    this.onStatus('demo');
  }

  stop() {
    this.running = false;
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
    this.video.srcObject = null;
    this.mode = 'idle';
    this.lm = null;
    this.state = this._emptyState();
  }

  resetCalibration() {
    this.calib = { n: 0, ankleY: 0, hipY: 0, torso: 0, done: false };
    this.steps = [];
    this.marchSpeed = 0;
  }

  _demoPose(t) {
    const L = new Array(33);
    const set = (i, x, y, z = 0) => { L[i] = { x, y, z, visibility: 0.99 }; };
    const march = Math.max(0, Math.sin(t * 3.1));
    const march2 = Math.max(0, Math.sin(t * 3.1 + Math.PI));
    const highPhase = (t % 16) > 11 && (t % 16) < 14.5;
    const amp = highPhase ? 0.26 : 0.12;
    const liftL = march * amp, liftR = march2 * amp;
    const lean = Math.sin(t * 0.45) * 0.07;
    const reachPhase = (t % 9) > 6.5;
    const jumpPhase = (t % 21) > 19.4 && (t % 21) < 19.9;
    const jL = jumpPhase ? 0.16 : 0;
    const sway = Math.sin(t * 3.1) * 0.03;
    set(0, 0.5 + lean * 0.8, 0.17 + (jumpPhase ? -0.03 : 0));
    set(11, 0.42 + lean, 0.32); set(12, 0.58 + lean, 0.32);
    set(13, 0.39 + lean + sway, 0.46); set(14, 0.61 + lean - sway, 0.46);
    if (reachPhase) {
      set(15, 0.36 + lean, 0.2); set(16, 0.62 + lean - sway, 0.56);
      set(19, 0.35 + lean, 0.16); set(20, 0.63 + lean, 0.6);
    } else {
      set(15, 0.37 + lean + sway * 1.5, 0.58); set(16, 0.63 + lean - sway * 1.5, 0.58);
      set(19, 0.36 + lean, 0.62); set(20, 0.64 + lean, 0.62);
    }
    set(17, 0.36 + lean, 0.61); set(18, 0.64 + lean, 0.61);
    set(21, 0.38 + lean, 0.6); set(22, 0.62 + lean, 0.6);
    set(23, 0.45 + lean * 0.4, 0.55 + (jumpPhase ? -0.04 : 0)); set(24, 0.55 + lean * 0.4, 0.55 + (jumpPhase ? -0.04 : 0));
    set(25, 0.44, 0.72 - liftL * 0.5); set(26, 0.56, 0.72 - liftR * 0.5);
    set(27, 0.43, 0.9 - liftL - jL); set(28, 0.57, 0.9 - liftR - jL);
    set(29, 0.42, 0.92 - liftL - jL); set(30, 0.58, 0.92 - liftR - jL);
    set(31, 0.45, 0.93 - liftL - jL); set(32, 0.55, 0.93 - liftR - jL);
    for (let i = 1; i <= 10; i++) if (!L[i]) set(i, 0.5, 0.15);
    return L;
  }

  update(now) {
    const dt = clamp((now - this.lastFrame) / 1000, 0.001, 0.1);
    this.lastFrame = now;
    const s = this._emptyState();

    if (this.running) {
      if (this.mode === 'demo') {
        this.demoT += dt;
        this.lm = this._demoPose(this.demoT);
      } else if (this.mode === 'camera' && this.landmarker && this.video.readyState >= 2) {
        if (now - this.lastDetect > 33) {
          this.lastDetect = now;
          try {
            const res = this.landmarker.detectForVideo(this.video, now);
            this.lm = res.landmarks && res.landmarks[0] ? res.landmarks[0] : null;
          } catch (e) { /* frame skip */ }
        }
      }
    }

    const lm = this.lm;
    s.lm = lm;
    if (lm && lm.length >= 33) {
      const vis = (i) => (lm[i].visibility ?? 0) > 0.5;
      const locked = vis(11) && vis(12) && vis(23) && vis(24) && vis(27) && vis(28);
      s.locked = locked;
      const smx = (lm[11].x + lm[12].x) / 2, smy = (lm[11].y + lm[12].y) / 2;
      const hmx = (lm[23].x + lm[24].x) / 2, hmy = (lm[23].y + lm[24].y) / 2;
      const torso = Math.max(Math.hypot(smx - hmx, smy - hmy), 0.08);

      if (locked && !this.calib.done) {
        const c = this.calib;
        const ankleY = Math.max(lm[27].y, lm[28].y);
        c.n++;
        c.ankleY += (ankleY - c.ankleY) / c.n;
        c.hipY += (hmy - c.hipY) / c.n;
        c.torso += (torso - c.torso) / c.n;
        if (c.n >= 40) c.done = true;
      }

      if (locked && this.calib.done) {
        const c = this.calib;
        const tl = Math.max(c.torso, 0.08);
        const liftL = (c.ankleY - lm[27].y) / tl;
        const liftR = (c.ankleY - lm[28].y) / tl;
        const thr = 0.09 / this.sensitivity;

        this.refractory.L -= dt; this.refractory.R -= dt;
        if (liftL > thr && this.refractory.L <= 0) {
          this.refractory.L = 0.22;
          s.stepL = true;
          this.steps.push({ t: now, leg: 'L', high: liftL > 0.2 });
          if (liftL > 0.2) this.highStepUntil = now + 600;
        }
        if (liftR > thr && this.refractory.R <= 0) {
          this.refractory.R = 0.22;
          s.stepR = true;
          this.steps.push({ t: now, leg: 'R', high: liftR > 0.2 });
          if (liftR > 0.2) this.highStepUntil = now + 600;
        }
        this.steps = this.steps.filter((st) => now - st.t < 1300);
        const rate = this.steps.length / 1.3;
        const target = clamp((rate - 0.6) / 1.8, 0, 1);
        this.marchSpeed = damp(this.marchSpeed, now - this.lastStepTime < 700 || this.steps.length ? target : 0, 5, dt);
        if (s.stepL || s.stepR) this.lastStepTime = now;
        s.marchSpeed = this.marchSpeed;
        s.highStep = now < this.highStepUntil;

        const lean = ((1 - smx) - (1 - hmx)) / tl;
        const noseLean = ((1 - lm[0].x) - (1 - hmx)) / tl;
        s.lean = lean;
        s.turn = clamp((lean * 0.7 + noseLean * 0.3) * 2.4 * this.sensitivity, -1, 1);
        if (Math.abs(s.turn) < 0.12) s.turn = 0;

        s.crouch = (hmy - c.hipY) / tl > 0.14;

        this.jumpCooldown -= dt;
        if (liftL > 0.1 && liftR > 0.1) {
          if (!this.bothLiftStart) this.bothLiftStart = now;
          if (now - this.bothLiftStart > 60 && now - this.bothLiftStart < 260 && this.jumpCooldown <= 0) {
            s.jump = true;
            this.jumpCooldown = 0.9;
            this.bothLiftStart = 0;
          }
        } else this.bothLiftStart = 0;

        const reachTest = (wr, sh, idx) => {
          if (!vis(wr)) return false;
          const above = lm[wr].y < lm[sh].y - 0.05;
          const forward = lm[wr].z < lm[sh].z - 0.16;
          const out = Math.abs(lm[wr].x - lm[sh].x) > 0.22 && lm[wr].y < lm[sh].y + 0.1;
          return above || forward || out;
        };
        s.reachL = reachTest(15, 11, 19);
        s.reachR = reachTest(16, 12, 20);

        s.handsUp = lm[15].y < lm[0].y - 0.02 && lm[16].y < lm[0].y - 0.02;
        this.toggleCooldown -= dt;
        if (s.handsUp) {
          if (!this.handsUpStart) this.handsUpStart = now;
          if (now - this.handsUpStart > 650 && this.toggleCooldown <= 0) {
            s.toggleCam = true;
            this.toggleCooldown = 2.5;
            this.handsUpStart = 0;
          }
        } else this.handsUpStart = 0;
      } else {
        this.marchSpeed = damp(this.marchSpeed, 0, 6, dt);
        s.marchSpeed = this.marchSpeed;
      }
    } else {
      this.marchSpeed = damp(this.marchSpeed, 0, 6, dt);
    }

    this.state = s;
    this._drawPreview(s);
    return s;
  }

  _drawPreview(s) {
    const g = this.pctx;
    const W = this.preview.width, H = this.preview.height;
    g.clearRect(0, 0, W, H);
    if (this.mode === 'demo') {
      g.fillStyle = '#0d1a16';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(55,211,154,0.12)';
      g.lineWidth = 1;
      for (let x = 0; x < W; x += 20) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      for (let y = 0; y < H; y += 20) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    }
    const lm = s.lm;
    if (!lm) return;
    const px = (i) => (1 - lm[i].x) * W;
    const py = (i) => lm[i].y * H;
    g.lineCap = 'round';
    for (const [a, b, kind] of CONNECTIONS) {
      if (!lm[a] || !lm[b]) continue;
      if ((lm[a].visibility ?? 1) < 0.3 || (lm[b].visibility ?? 1) < 0.3) continue;
      g.strokeStyle = COLORS[kind];
      g.lineWidth = kind === 'torso' ? 3 : 2.2;
      g.shadowColor = COLORS[kind];
      g.shadowBlur = 6;
      g.beginPath(); g.moveTo(px(a), py(a)); g.lineTo(px(b), py(b)); g.stroke();
    }
    g.shadowBlur = 8;
    for (let i = 11; i <= 32; i++) {
      if (!lm[i]) continue;
      if ((lm[i].visibility ?? 1) < 0.3) continue;
      const isHand = i >= 15 && i <= 22;
      const isFoot = i >= 27;
      g.fillStyle = isHand ? '#ffd97a' : isFoot ? '#6fe3a5' : i <= 12 ? '#7fd7e8' : '#f2b544';
      g.beginPath(); g.arc(px(i), py(i), isHand || isFoot ? 3.4 : 2.4, 0, 7); g.fill();
    }
    g.shadowBlur = 0;
    if (s.reachL || s.reachR) {
      g.strokeStyle = 'rgba(55,211,154,0.9)';
      g.lineWidth = 1.5;
      for (const i of [15, 16]) {
        if ((s.reachL && i === 15) || (s.reachR && i === 16)) {
          g.beginPath(); g.arc(px(i), py(i), 9 + Math.sin(performance.now() / 120) * 2, 0, 7); g.stroke();
        }
      }
    }
  }
}