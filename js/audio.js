// Procedural WebAudio: ambient wind/water/birds + pentatonic guzheng plucks + event SFX.
import { clamp } from './noise.js';

const PENTA = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 783.99]; // D pentatonic-ish

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.started = false;
    this.waterGain = null;
    this.windGain = null;
    this.night = 0;
    this._birdTimer = 0;
    this._pluckTimer = 4;
  }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.ctx.destination);

    const noiseBuf = this._noiseBuffer(4);

    // Wind
    const wind = this.ctx.createBufferSource();
    wind.buffer = noiseBuf; wind.loop = true;
    const windLP = this.ctx.createBiquadFilter();
    windLP.type = 'lowpass'; windLP.frequency.value = 420; windLP.Q.value = 0.4;
    this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0.05;
    wind.connect(windLP).connect(this.windGain).connect(this.master);
    wind.start();
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = 180;
    lfo.connect(lfoG).connect(windLP.frequency); lfo.start();

    // Water (gain driven by proximity)
    const water = this.ctx.createBufferSource();
    water.buffer = noiseBuf; water.loop = true; water.playbackRate.value = 0.8;
    const waterBP = this.ctx.createBiquadFilter();
    waterBP.type = 'bandpass'; waterBP.frequency.value = 900; waterBP.Q.value = 0.7;
    this.waterGain = this.ctx.createGain(); this.waterGain.gain.value = 0;
    water.connect(waterBP).connect(this.waterGain).connect(this.master);
    water.start();

    this.started = true;
  }

  _noiseBuffer(sec) {
    const len = (this.ctx.sampleRate * sec) | 0;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
    return buf;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  setEnvironment(waterDist, night) {
    if (!this.started) return;
    this.night = night;
    const w = clamp(1 - waterDist / 160, 0, 1);
    this.waterGain.gain.setTargetAtTime(w * w * 0.11, this.ctx.currentTime, 0.6);
    this.windGain.gain.setTargetAtTime(0.04 + night * 0.02, this.ctx.currentTime, 1);
  }

  update(dt) {
    if (!this.started || this.muted) return;
    this._birdTimer -= dt;
    if (this._birdTimer <= 0) {
      this._birdTimer = 3 + Math.random() * 7;
      if (this.night < 0.5 && Math.random() < 0.7) this._bird();
    }
    this._pluckTimer -= dt;
    if (this._pluckTimer <= 0) {
      this._pluckTimer = 6 + Math.random() * 9;
      this._pluck(PENTA[(Math.random() * 5) | 0] * (Math.random() < 0.3 ? 0.5 : 1), 0.05, 3.2);
    }
  }

  _env(gainNode, t0, a, peak, dec) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + a);
    g.exponentialRampToValueAtTime(0.0001, t0 + a + dec);
  }

  _pluck(freq, vol = 0.12, dec = 1.6) {
    if (!this.started) return;
    const t0 = this.ctx.currentTime;
    const o1 = this.ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = freq;
    const o2 = this.ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2.01;
    const g = this.ctx.createGain(); const g2 = this.ctx.createGain(); g2.gain.value = 0.3;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    o1.connect(g); o2.connect(g2).connect(g);
    g.connect(lp).connect(this.master);
    this._env(g, t0, 0.008, vol, dec);
    o1.start(t0); o2.start(t0); o1.stop(t0 + dec + 0.2); o2.stop(t0 + dec + 0.2);
  }

  _bird() {
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'sine';
    const g = this.ctx.createGain();
    const f = 1800 + Math.random() * 1400;
    o.frequency.setValueAtTime(f, t0);
    o.frequency.exponentialRampToValueAtTime(f * 1.5, t0 + 0.08);
    o.frequency.exponentialRampToValueAtTime(f * 0.9, t0 + 0.18);
    o.connect(g).connect(this.master);
    this._env(g, t0, 0.02, 0.025, 0.22);
    o.start(t0); o.stop(t0 + 0.4);
  }

  step(surface = 'grass', hard = false) {
    if (!this.started) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.12);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = surface === 'stone' || surface === 'wood' ? 300 : surface === 'sand' ? 500 : 700;
    bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    src.connect(bp).connect(g).connect(this.master);
    this._env(g, t0, 0.004, hard ? 0.14 : 0.07, 0.09);
    src.start(t0);
    if (surface === 'wood' || surface === 'stone') this._pluck(120 + Math.random() * 40, 0.03, 0.12);
  }

  collect(n) {
    const f = PENTA[n % PENTA.length] * (n >= PENTA.length ? 2 : 1);
    this._pluck(f, 0.16, 1.4);
    this._pluck(f * 1.5, 0.08, 1.0);
  }

  lantern() {
    if (!this.started) return;
    const t0 = this.ctx.currentTime;
    [523.25, 783.99, 1046.5].forEach((f, i) => {
      const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = this.ctx.createGain();
      o.connect(g).connect(this.master);
      this._env(g, t0 + i * 0.03, 0.01, 0.09 / (i + 1), 2.4);
      o.start(t0); o.stop(t0 + 2.8);
    });
  }

  gate() {
    if (!this.started) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.8);
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2;
    bp.frequency.setValueAtTime(300, t0);
    bp.frequency.exponentialRampToValueAtTime(2400, t0 + 0.5);
    const g = this.ctx.createGain();
    src.connect(bp).connect(g).connect(this.master);
    this._env(g, t0, 0.05, 0.12, 0.7);
    src.start(t0);
    [392, 523.25, 659.25].forEach((f) => this._pluck(f, 0.09, 2));
  }

  jump() { this._whoosh(0.3, 600, 1400, 0.06); }
  land() { this.step('grass', true); }
  splash() { this._whoosh(0.4, 900, 300, 0.1); }

  _whoosh(dec, f0, f1, vol) {
    if (!this.started) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuffer(dec + 0.1);
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(f0, t0);
    bp.frequency.exponentialRampToValueAtTime(f1, t0 + dec);
    const g = this.ctx.createGain();
    src.connect(bp).connect(g).connect(this.master);
    this._env(g, t0, 0.03, vol, dec);
    src.start(t0);
  }

  summit() {
    if (!this.started) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 98;
    const o2 = this.ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 147;
    const g = this.ctx.createGain();
    o.connect(g); o2.connect(g); g.connect(this.master);
    this._env(g, t0, 0.02, 0.22, 4.5);
    o.start(t0); o2.start(t0); o.stop(t0 + 5); o2.stop(t0 + 5);
    PENTA.forEach((f, i) => setTimeout(() => this._pluck(f * 2, 0.1, 1.8), 300 + i * 140));
  }

  click() { this._pluck(880, 0.04, 0.15); }
  toggleCam() { this._whoosh(0.25, 400, 1200, 0.05); this._pluck(659.25, 0.07, 0.5); }
}