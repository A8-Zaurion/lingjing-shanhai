// HUD & overlay controller.
import { clamp } from './noise.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.el = {
      biome: $('biomeName'), biomeIcon: $('biomeIcon'),
      compass: $('compass'),
      questPanel: $('questPanel'),
      camCard: $('camCard'), camDot: $('camDot'), camText: $('camText'),
      gestureChip: $('gestureChip'), demoBadge: $('demoBadge'),
      minimap: $('minimap'), coords: $('coords'),
      moveChip: $('moveChip'), speedPips: $('speedPips'),
      toasts: $('toasts'),
      start: $('startOverlay'), loadBar: $('loadBar'), loadText: $('loadText'),
      complete: $('completeOverlay'), completeStats: $('completeStats'),
      pause: $('pauseOverlay'),
      settings: $('settings'), help: $('helpModal'),
      btnSound: $('btnSound'), btnCam: $('btnCam'),
      hint: $('hintBar'),
      cinematic: $('cinematic'),
    };
    this.mapCtx = this.el.minimap.getContext('2d');
    this.compassCtx = this.el.compass.getContext('2d');
    this.mapBase = null;
    this._toastId = 0;
    this._lastBiome = '';
    this._buildPips();
    this._bindScrollbars();
  }

  _buildPips() {
    this.el.speedPips.innerHTML = '';
    for (let i = 0; i < 8; i++) {
      const d = document.createElement('i');
      this.el.speedPips.appendChild(d);
    }
    this.pips = [...this.el.speedPips.children];
  }

  _bindScrollbars() { /* styled via CSS */ }

  toast(msg, kind = 'info', ms = 2600) {
    const t = document.createElement('div');
    t.className = `toast toast-${kind}`;
    t.innerHTML = `<span class="toast-ico">${kind === 'ok' ? '✦' : kind === 'warn' ? '⚠' : kind === 'gold' ? '❖' : '◈'}</span><span>${msg}</span>`;
    this.el.toasts.appendChild(t);
    requestAnimationFrame(() => t.classList.add('in'));
    setTimeout(() => {
      t.classList.remove('in');
      setTimeout(() => t.remove(), 400);
    }, ms);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }

  setBiome(name) {
    if (name === this._lastBiome) return;
    this._lastBiome = name;
    this.el.biome.textContent = name;
    const icons = { 花甸: '❀', 樱花谷: '🌸', 镜湖: '◍', 金秋林: '🍂', 流沙丘: '〰', 雪岭: '❄', 云阶神社: '⛩', 苍山: '▲', 青野: '✿' };
    this.el.biomeIcon.textContent = icons[name] || '◈';
    this.el.biome.parentElement.classList.remove('biome-pop');
    void this.el.biome.parentElement.offsetWidth;
    this.el.biome.parentElement.classList.add('biome-pop');
  }

  setQuests(q) {
    const rows = [
      ['orbs', '灵光', q.orbs.got, q.orbs.total, '#37d39a'],
      ['lanterns', '石灯', q.lanterns.got, q.lanterns.total, '#f2b544'],
      ['gates', '鸟居', q.gates.got, q.gates.total, '#e0503a'],
      ['summit', '登顶', q.summit.got, q.summit.total, '#7fd7e8'],
    ];
    for (const [key, label, got, total, color] of rows) {
      const row = this.el.questPanel.querySelector(`[data-q="${key}"]`);
      if (!row) continue;
      row.querySelector('.q-num').textContent = `${got}/${total}`;
      row.querySelector('.q-bar i').style.width = `${(got / total) * 100}%`;
      row.querySelector('.q-bar i').style.background = color;
      row.classList.toggle('done', got >= total);
    }
  }

  setGesture(text, active) {
    this.el.gestureChip.textContent = text;
    this.el.gestureChip.classList.toggle('active', !!active);
  }

  setCamStatus(state, text) {
    this.el.camText.textContent = text;
    this.el.camDot.className = `dot dot-${state}`;
    this.el.demoBadge.style.display = state === 'demo' ? 'inline-flex' : 'none';
  }

  setMoveChip(text, active) {
    this.el.moveChip.textContent = text;
    this.el.moveChip.classList.toggle('active', !!active);
  }

  setSpeed(v) {
    const n = Math.round(clamp(v, 0, 1) * 8);
    this.pips.forEach((p, i) => p.classList.toggle('on', i < n));
  }

  setCoords(x, z) {
    this.el.coords.textContent = `X ${Math.round(x)} · Z ${Math.round(z)}`;
  }

  setCompass(yaw) {
    const g = this.compassCtx;
    const W = this.el.compass.width, H = this.el.compass.height;
    g.clearRect(0, 0, W, H);
    const heading = (Math.atan2(Math.sin(yaw), -Math.cos(yaw)) * 180) / Math.PI;
    const cx = W / 2, pxPerDeg = 2.2;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const cards = [[0, '北'], [45, '东北'], [90, '东'], [135, '东南'], [180, '南'], [225, '西南'], [270, '西'], [315, '西北']];
    for (let d = -180; d <= 540; d += 15) {
      let off = ((d - heading) % 360 + 540) % 360 - 180;
      const x = cx + off * pxPerDeg;
      if (x < -20 || x > W + 20) continue;
      const card = cards.find((c) => ((c[0] % 360) + 360) % 360 === ((d % 360) + 360) % 360);
      const fade = clamp(1 - Math.abs(off) / 85, 0, 1);
      if (card) {
        g.fillStyle = card[1] === '北' ? `rgba(224,80,58,${fade})` : `rgba(245,234,209,${fade * 0.9})`;
        g.font = card[1].length > 1 ? '10px "Microsoft YaHei"' : 'bold 13px "KaiTi","Microsoft YaHei"';
        g.fillText(card[1], x, H / 2 - 3);
      } else {
        g.fillStyle = `rgba(127,215,232,${fade * 0.5})`;
        g.fillRect(x - 0.5, H / 2 - 4, 1, 8);
      }
    }
    g.fillStyle = '#f2b544';
    g.beginPath(); g.moveTo(cx, H - 2); g.lineTo(cx - 4, H + 2); g.lineTo(cx + 4, H + 2); g.fill();
    g.fillRect(cx - 0.75, 2, 1.5, H - 6);
  }

  setMapBase(canvas) { this.mapBase = canvas; }

  drawMinimap(world, player, yaw) {
    const g = this.mapCtx;
    const S = this.el.minimap.width;
    if (this.mapBase) g.drawImage(this.mapBase, 0, 0);
    const toMap = (x, z) => [(x / 3000 + 0.5) * S, (z / 3000 + 0.5) * S];
    // orbs
    for (const o of world.orbs) {
      if (o.taken) continue;
      const [x, y] = toMap(o.x, o.z);
      g.fillStyle = '#37d39a';
      g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill();
    }
    for (const l of world.lanterns) {
      const [x, y] = toMap(l.x, l.z);
      g.fillStyle = l.lit ? '#f2b544' : 'rgba(245,234,209,0.45)';
      g.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    for (const gt of world.gates) {
      const [x, y] = toMap(gt.x, gt.z);
      g.strokeStyle = gt.passed ? 'rgba(224,80,58,0.4)' : '#e0503a';
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y - 3); g.moveTo(x - 2, y - 3); g.lineTo(x - 2, y + 3); g.moveTo(x + 2, y - 3); g.lineTo(x + 2, y + 3); g.stroke();
    }
    {
      const [x, y] = toMap(60, -470);
      g.fillStyle = '#7fd7e8';
      g.font = '10px serif'; g.textAlign = 'center';
      g.fillText('⛩', x, y + 3);
    }
    // player arrow
    const [px, py] = toMap(player.x, player.z);
    g.save();
    g.translate(px, py);
    g.rotate(Math.atan2(Math.sin(yaw), -Math.cos(yaw)));
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#0d1512';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -6); g.lineTo(4.5, 5); g.lineTo(0, 2.5); g.lineTo(-4.5, 5); g.closePath();
    g.fill(); g.stroke();
    g.restore();
    // view cone
    g.save();
    g.translate(px, py);
    g.rotate(Math.atan2(Math.sin(yaw), -Math.cos(yaw)));
    const grad = g.createLinearGradient(0, 0, 0, -26);
    grad.addColorStop(0, 'rgba(242,181,68,0.35)');
    grad.addColorStop(1, 'rgba(242,181,68,0)');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-11, -26); g.lineTo(11, -26); g.closePath(); g.fill();
    g.restore();
  }

  setLoad(p, text) {
    this.el.loadBar.style.width = `${Math.round(p * 100)}%`;
    if (text) this.el.loadText.textContent = text;
  }

  hideStart() {
    this.el.start.classList.add('gone');
    setTimeout(() => { this.el.start.style.display = 'none'; }, 900);
  }

  showComplete(stats) {
    this.el.completeStats.innerHTML = `
      <div class="stat"><b>${stats.time}</b><span>漫游时长</span></div>
      <div class="stat"><b>${stats.steps}</b><span>踏步次数</span></div>
      <div class="stat"><b>${stats.orbs}</b><span>灵光采集</span></div>
      <div class="stat"><b>${stats.lanterns}</b><span>石灯点亮</span></div>`;
    this.el.complete.classList.add('show');
  }

  hideComplete() { this.el.complete.classList.remove('show'); }
  setPaused(on) { this.el.pause.classList.toggle('show', on); }
  setSettings(on) { this.el.settings.classList.toggle('open', on); }
  setHelp(on) { this.el.help.classList.toggle('show', on); }
  setCinematic(on) { this.el.cinematic.classList.toggle('on', on); }

  setSoundIcon(muted) {
    this.el.btnSound.innerHTML = muted ? '🔇' : '🔊';
    this.el.btnSound.classList.toggle('off', muted);
    this.el.btnSound.title = muted ? '开启声音 (M)' : '静音 (M)';
  }

  setCamIcon(fp) {
    this.el.btnCam.innerHTML = fp ? '👁' : '🧍';
    this.el.btnCam.title = fp ? '切换第三人称 (C)' : '切换第一人称 (C)';
    this.el.btnCam.classList.toggle('fp', fp);
  }

  setHint(text) {
    this.el.hint.textContent = text;
    this.el.hint.classList.toggle('show', !!text);
  }

  bindSettings(h) {
    const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
    on('setSpeed', 'input', (e) => h.onSpeed(+e.target.value));
    on('setTurn', 'input', (e) => h.onTurn(+e.target.value));
    on('setSens', 'input', (e) => h.onSens(+e.target.value));
    on('setQuality', 'change', (e) => h.onQuality(e.target.value));
    on('setTime', 'change', (e) => h.onTime(e.target.value));
    on('setCycle', 'change', (e) => h.onCycle(e.target.checked));
    on('setSkeleton', 'change', (e) => h.onSkeleton(e.target.checked));
    on('setStair', 'change', (e) => h.onStair(e.target.checked));
    on('btnRecal2', 'click', h.onRecal);
    on('btnResetJourney', 'click', h.onReset);
    on('btnBackSpawn', 'click', h.onSpawn);
    on('btnCloseSettings', 'click', () => this.setSettings(false));
    on('btnCloseHelp', 'click', () => this.setHelp(false));
    for (const id of ['setSpeed', 'setTurn', 'setSens']) {
      const inp = $(id);
      const out = inp.parentElement.querySelector('output');
      inp.addEventListener('input', () => { out.textContent = (+inp.value).toFixed(2); });
    }
  }
}