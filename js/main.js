// 灵境·山海漫游 — main game loop, input, camera, interactions.
import * as THREE from '../vendor/three.module.js';
import { World, SPAWN, WATER_Y, STAIR, SHRINE } from './world.js';
import { Avatar } from './avatar.js';
import { Tracker } from './tracking.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { clamp, damp, lerp } from './noise.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 5000);
scene.add(camera);

const ui = new UI();
const audio = new AudioEngine();
const world = new World(scene, renderer);
const avatar = new Avatar(scene);
avatar.attachFP(camera);
const tracker = new Tracker(document.getElementById('cam'), document.getElementById('preview'), (st) => {
  const map = {
    loading: ['load', '视觉引擎加载中…'],
    ready: ['ok', '视觉引擎就绪'],
    'camera-starting': ['load', '正在开启摄像头…'],
    camera: ['ok', '摄像头已开启'],
    demo: ['demo', '演示模式 · 合成姿态'],
    error: ['err', '视觉引擎加载失败'],
  };
  const [cls, txt] = map[st] || ['idle', st];
  ui.setCamStatus(cls, txt);
});

// ---------- state ----------
const G = {
  mode: 'start',
  input: 'keyboard',
  fp: false,
  player: { x: SPAWN.x, y: 0, z: SPAWN.z, yaw: 2.55, vy: 0, airborne: false, crouch: false },
  speed: 0,
  speedMul: 1,
  turnMul: 1,
  stairAssist: true,
  orbitYaw: 0,
  orbitPitch: 0.32,
  dist: 7.5,
  fpPitch: 0,
  walkPhase: 0,
  introT: 0,
  startT: 0,
  playTime: 0,
  steps: 0,
  speedBoostUntil: 0,
  reachKey: false,
  reachTouch: false,
  jumpQueued: false,
  muted: false,
  skeleton: true,
  lastHint: '',
  hintTimer: 0,
  boundsToast: 0,
  waterToast: 0,
  completed: false,
  paused: false,
  camPos: new THREE.Vector3(SPAWN.x, 30, SPAWN.z + 50),
  camLook: new THREE.Vector3(0, 8, -60),
  camQuat: new THREE.Quaternion(),
};
G.player.y = world.getHeightAt(SPAWN.x, SPAWN.z).y;
avatar.group.position.set(G.player.x, G.player.y, G.player.z);
avatar.group.rotation.y = G.player.yaw;

const totals = { orbs: world.orbs.length, lanterns: world.lanterns.length, gates: world.gates.length, summit: 1 };
const quest = () => ({
  orbs: { got: world.orbs.filter((o) => o.taken).length, total: totals.orbs },
  lanterns: { got: world.lanterns.filter((l) => l.lit).length, total: totals.lanterns },
  gates: { got: world.gates.filter((g) => g.passed).length, total: totals.gates },
  summit: { got: world.altar.done ? 1 : 0, total: 1 },
});
ui.setQuests(quest());

// minimap base
const mapBase = document.createElement('canvas');
mapBase.width = mapBase.height = 220;
world.renderMinimapBase(mapBase);
ui.setMapBase(mapBase);

// reach ray
const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const reachRay = new THREE.Line(rayGeo, new THREE.LineBasicMaterial({ color: 0x37d39a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending }));
reachRay.visible = false;
reachRay.frustumCulled = false;
scene.add(reachRay);

// ---------- input ----------
const keys = {};
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (G.mode === 'intro') { G.introT = 1; }
  if (e.code === 'KeyC') toggleFP();
  if (e.code === 'KeyM') toggleSound();
  if (e.code === 'KeyF' || e.code === 'KeyE') G.reachKey = true;
  if (e.code === 'Space') G.jumpQueued = true;
  if (e.code === 'KeyR') backToSpawn();
  if (e.code === 'KeyP') screenshot();
  if (e.code === 'KeyH') ui.setHelp(!ui.el.help.classList.contains('show'));
  if (e.code === 'Escape') {
    if (ui.el.settings.classList.contains('open')) ui.setSettings(false);
    else if (ui.el.help.classList.contains('show')) ui.setHelp(false);
    else if (G.mode === 'play') setPaused(!G.paused);
  }
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'KeyF' || e.code === 'KeyE') G.reachKey = false;
});

let dragging = false, lastMX = 0, lastMY = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (G.mode === 'intro') G.introT = 1;
  dragging = true; lastMX = e.clientX; lastMY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastMX, dy = e.clientY - lastMY;
  lastMX = e.clientX; lastMY = e.clientY;
  if (G.fp) {
    G.player.yaw -= dx * 0.0042;
    G.fpPitch = clamp(G.fpPitch - dy * 0.0035, -1.1, 1.1);
  } else {
    G.orbitYaw -= dx * 0.005;
    G.orbitPitch = clamp(G.orbitPitch + dy * 0.004, 0.06, 1.25);
  }
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  G.dist = clamp(G.dist + e.deltaY * 0.008, 3.2, 15);
}, { passive: false });

// touch
const stick = { active: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
const look = { active: false, id: null, lx: 0, ly: 0 };
const isTouch = 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
const stickZone = document.getElementById('stickZone');
const lookZone = document.getElementById('lookZone');
stickZone.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  stick.active = true; stick.id = t.identifier; stick.ox = t.clientX; stick.oy = t.clientY; stick.dx = stick.dy = 0;
  const nub = document.getElementById('stickNub');
  nub.style.left = `${t.clientX}px`; nub.style.top = `${t.clientY}px`;
  nub.style.opacity = 1;
  e.preventDefault();
}, { passive: false });
stickZone.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier !== stick.id) continue;
    stick.dx = clamp((t.clientX - stick.ox) / 55, -1, 1);
    stick.dy = clamp((t.clientY - stick.oy) / 55, -1, 1);
    const nub = document.getElementById('stickNub');
    nub.style.transform = `translate(${stick.dx * 34}px, ${stick.dy * 34}px)`;
  }
  e.preventDefault();
}, { passive: false });
const stickEnd = (e) => {
  for (const t of e.changedTouches) if (t.identifier === stick.id) {
    stick.active = false; stick.dx = stick.dy = 0;
    document.getElementById('stickNub').style.opacity = 0;
  }
};
stickZone.addEventListener('touchend', stickEnd);
stickZone.addEventListener('touchcancel', stickEnd);
lookZone.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  look.active = true; look.id = t.identifier; look.lx = t.clientX; look.ly = t.clientY;
  e.preventDefault();
}, { passive: false });
lookZone.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier !== look.id) continue;
    const dx = t.clientX - look.lx, dy = t.clientY - look.ly;
    look.lx = t.clientX; look.ly = t.clientY;
    if (G.fp) { G.player.yaw -= dx * 0.005; G.fpPitch = clamp(G.fpPitch - dy * 0.004, -1.1, 1.1); }
    else { G.orbitYaw -= dx * 0.006; G.orbitPitch = clamp(G.orbitPitch + dy * 0.005, 0.06, 1.25); }
  }
  e.preventDefault();
}, { passive: false });
const lookEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === look.id) look.active = false; };
lookZone.addEventListener('touchend', lookEnd);
lookZone.addEventListener('touchcancel', lookEnd);
document.getElementById('btnJumpT').addEventListener('touchstart', (e) => { G.jumpQueued = true; e.preventDefault(); }, { passive: false });
const reachBtn = document.getElementById('btnReachT');
reachBtn.addEventListener('touchstart', (e) => { G.reachTouch = true; e.preventDefault(); }, { passive: false });
reachBtn.addEventListener('touchend', () => { G.reachTouch = false; });
document.getElementById('btnCamT').addEventListener('touchstart', (e) => { toggleFP(); e.preventDefault(); }, { passive: false });

// ---------- top buttons ----------
function toggleSound() {
  G.muted = !G.muted;
  audio.setMuted(G.muted);
  ui.setSoundIcon(G.muted);
  ui.toast(G.muted ? '已静音' : '声音已开启', 'info', 1400);
}
function toggleFP() {
  if (G.mode !== 'play' && G.mode !== 'intro') return;
  G.fp = !G.fp;
  avatar.setFPMode(G.fp);
  ui.setCamIcon(G.fp);
  audio.toggleCam();
  ui.toast(G.fp ? '第一人称 · 伸手可见' : '第三人称 · 全身随行', 'info', 1600);
}
function screenshot() {
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `灵境山海_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  a.click();
  ui.toast('已保存当前风景截图', 'ok');
}
function backToSpawn() {
  G.player.x = SPAWN.x; G.player.z = SPAWN.z;
  G.player.y = world.getHeightAt(SPAWN.x, SPAWN.z).y;
  G.player.yaw = 2.55; G.player.vy = 0; G.speed = 0;
  G.orbitYaw = 0;
  ui.toast('已回到花甸起点', 'info');
}
function setPaused(on) {
  G.paused = on;
  ui.setPaused(on);
}
document.getElementById('btnSound').addEventListener('click', toggleSound);
document.getElementById('btnCam').addEventListener('click', toggleFP);
document.getElementById('btnShot').addEventListener('click', screenshot);
document.getElementById('btnSettings').addEventListener('click', () => { ui.setSettings(!ui.el.settings.classList.contains('open')); audio.click(); });
document.getElementById('btnHelp').addEventListener('click', () => { ui.setHelp(true); audio.click(); });
document.getElementById('btnResume').addEventListener('click', () => setPaused(false));
document.getElementById('btnPauseReset').addEventListener('click', () => { resetJourney(); setPaused(false); });
document.getElementById('btnPauseSettings').addEventListener('click', () => { setPaused(false); ui.setSettings(true); });
document.getElementById('btnCamCollapse').addEventListener('click', () => document.getElementById('camCard').classList.toggle('collapsed'));
document.getElementById('btnRecal').addEventListener('click', () => { tracker.resetCalibration(); ui.toast('重新校准 · 请全身站立不动', 'info'); });
document.getElementById('btnCompleteContinue').addEventListener('click', () => { ui.hideComplete(); G.mode = 'play'; });
document.getElementById('btnCompleteRestart').addEventListener('click', () => { ui.hideComplete(); resetJourney(); G.mode = 'play'; });

function resetJourney() {
  world.resetInteractables();
  G.steps = 0; G.playTime = 0; G.completed = false; G.startT = performance.now();
  ui.hideComplete();
  if (G.mode === 'complete') G.mode = 'play';
  backToSpawn();
  ui.setQuests(quest());
  ui.toast('旅程已重置 · 山海如初', 'gold');
}

ui.bindSettings({
  onSpeed: (v) => { G.speedMul = v; },
  onTurn: (v) => { G.turnMul = v; },
  onSens: (v) => { tracker.sensitivity = v; },
  onQuality: (v) => { world.setQuality(v); resize(); },
  onTime: (v) => { world.setTimePreset(v); document.getElementById('setCycle').checked = false; world.autoCycle = false; },
  onCycle: (v) => { world.autoCycle = v; },
  onSkeleton: (v) => { G.skeleton = v; document.getElementById('preview').style.display = v ? 'block' : 'none'; },
  onStair: (v) => { G.stairAssist = v; },
  onRecal: () => { tracker.resetCalibration(); ui.toast('重新校准 · 请全身站立不动', 'info'); },
  onReset: resetJourney,
  onSpawn: backToSpawn,
});

// ---------- start flow ----------
tracker.initModel((p) => ui.setLoad(p * 0.92, `视觉引擎加载中 ${Math.round(p * 100)}%`))
  .then(() => ui.setLoad(1, '视觉引擎就绪 · BlazePose 33 点全身追踪'))
  .catch(() => ui.setLoad(1, '视觉引擎不可用 · 仍可用键盘 / 演示模式漫游'));

async function startGame(input) {
  audio.init();
  G.input = input;
  G.mode = 'intro';
  G.introT = 0;
  G.startT = performance.now();
  ui.hideStart();
  ui.setCinematic(true);
  ui.setCamIcon(false);
  ui.setSoundIcon(G.muted);
  const camCard = document.getElementById('camCard');
  if (input === 'keyboard') {
    camCard.style.display = 'none';
    ui.setHint('WASD 移动 · 鼠标拖动转向 · 滚轮缩放 · C 切换视角 · F 伸手');
  } else {
    camCard.style.display = '';
    ui.setHint('原地踏步前进 · 侧身转向 · 伸手采集 · 双手举过头顶切换视角');
  }
  setTimeout(() => ui.setHint(''), 8000);
}
document.getElementById('btnStartCam').addEventListener('click', async () => {
  audio.init(); audio.click();
  try {
    await tracker.startCamera();
    startGame('camera');
    ui.toast('摄像头已开启 · 请后退让全身入镜', 'ok', 3500);
  } catch (e) {
    console.warn(e);
    ui.toast('摄像头不可用 · 已切换键盘模式', 'warn', 3500);
    startGame('keyboard');
  }
});
document.getElementById('btnStartKey').addEventListener('click', () => { audio.click(); startGame('keyboard'); });
document.getElementById('btnStartDemo').addEventListener('click', () => { audio.click(); tracker.startDemo(); startGame('demo'); });

document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.mode === 'play') setPaused(true);
});

// ---------- interactions ----------
const _fwd = new THREE.Vector3();
const _to = new THREE.Vector3();
const _hand = new THREE.Vector3();
function facingDot(target) {
  _fwd.set(Math.sin(G.player.yaw), 0, Math.cos(G.player.yaw));
  _to.set(target.x - G.player.x, 0, target.z - G.player.z);
  const d = _to.length();
  if (d < 0.001) return 1;
  return _fwd.dot(_to.normalize());
}

function tryInteract(reachActive, now) {
  const p = G.player;
  // walk-by orbs
  for (const o of world.orbs) {
    if (o.taken) continue;
    const d = Math.hypot(o.x - p.x, o.z - p.z);
    if (d < 1.9 && Math.abs(o.baseY - p.y) < 4) collectOrb(o);
  }
  if (!reachActive) { reachRay.visible = false; return; }
  let best = null, bestD = 1e9, bestKind = null;
  for (const o of world.orbs) {
    if (o.taken) continue;
    const d = Math.hypot(o.x - p.x, o.z - p.z);
    if (d < 7.5 && facingDot(o) > 0.3 && d < bestD) { best = o; bestD = d; bestKind = 'orb'; }
  }
  for (const l of world.lanterns) {
    if (l.lit) continue;
    const d = Math.hypot(l.x - p.x, l.z - p.z);
    if (d < 5.5 && facingDot(l) > 0.25 && d < bestD) { best = l; bestD = d; bestKind = 'lantern'; }
  }
  if (!world.altar.done) {
    const a = world.altar.pos;
    const d = Math.hypot(a.x - p.x, a.z - p.z);
    if (d < 8 && facingDot(a) > 0.25 && d < bestD) { best = world.altar; bestD = d; bestKind = 'altar'; }
  }
  if (best) {
    const targetPos = bestKind === 'altar' ? best.pos : best.group.position;
    // ray from hand to target
    const arm = tracker.state.reachL ? avatar.armL : avatar.armR;
    arm.hand.getWorldPosition(_hand);
    if (G.fp) _hand.copy(camera.position).addScaledVector(_fwd, 0.6).add(new THREE.Vector3(0, -0.2, 0));
    const pa = reachRay.geometry.attributes.position;
    pa.setXYZ(0, _hand.x, _hand.y, _hand.z);
    pa.setXYZ(1, targetPos.x, targetPos.y, targetPos.z);
    pa.needsUpdate = true;
    reachRay.visible = true;
    reachRay.material.opacity = 0.4 + Math.sin(now / 90) * 0.2;
    if (bestKind === 'orb') collectOrb(best);
    else if (bestKind === 'lantern') lightLantern(best);
    else summit();
  } else reachRay.visible = false;
}

function collectOrb(o) {
  o.taken = true;
  o.group.visible = false;
  world.burst(o.group.position, 0x37d39a, 46, 6);
  const got = world.orbs.filter((x) => x.taken).length;
  audio.collect(got);
  ui.toast(`采集灵光 · ${got}/${totals.orbs}`, 'ok', 1600);
  ui.setQuests(quest());
  checkComplete();
}
function lightLantern(l) {
  l.lit = true;
  world.burst(l.group.position.clone().add(new THREE.Vector3(0, 2, 0)), 0xf2b544, 40, 4);
  audio.lantern();
  const got = world.lanterns.filter((x) => x.lit).length;
  ui.toast(`点亮石灯 · ${got}/${totals.lanterns}`, 'gold', 1800);
  ui.setQuests(quest());
  checkComplete();
}
function passGate(g) {
  g.passed = true;
  G.speedBoostUntil = performance.now() + 5000;
  world.burst(new THREE.Vector3(g.x, g.y + 6, g.z), 0xe0503a, 60, 7);
  audio.gate();
  const got = world.gates.filter((x) => x.passed).length;
  ui.toast(`穿过鸟居 · 祝福加身 移速提升 (${got}/${totals.gates})`, 'gold', 2600);
  ui.setQuests(quest());
  checkComplete();
}
function summit() {
  world.altar.done = true;
  world.altar.group.visible = false;
  world.fireworks(world.altar.pos);
  audio.summit();
  ui.toast('登顶云阶神社 · 山海入怀 ❖', 'gold', 4000);
  ui.setQuests(quest());
  checkComplete();
}
function checkComplete() {
  const q = quest();
  if (!G.completed && q.orbs.got >= totals.orbs && q.lanterns.got >= totals.lanterns && q.gates.got >= totals.gates && q.summit.got >= 1) {
    G.completed = true;
    setTimeout(() => {
      const mm = String(Math.floor(G.playTime / 60)).padStart(2, '0');
      const ss = String(Math.floor(G.playTime % 60)).padStart(2, '0');
      ui.showComplete({ time: `${mm}:${ss}`, steps: G.steps, orbs: totals.orbs, lanterns: totals.lanterns });
      world.fireworks(new THREE.Vector3(G.player.x, G.player.y + 6, G.player.z));
      G.mode = 'complete';
    }, 1200);
  }
}

// ---------- hints ----------
function updateHint(dt) {
  G.hintTimer -= dt;
  if (G.hintTimer > 0) return;
  G.hintTimer = 0.6;
  const p = G.player;
  let hint = '';
  if (Math.abs(p.x - STAIR.x) < 14 && p.z < -330 && p.z > -430) hint = '前方石阶 · 高抬腿拾级而上';
  else if (world.lanterns.some((l) => !l.lit && Math.hypot(l.x - p.x, l.z - p.z) < 6)) hint = '石灯就在身旁 · 伸手将其点亮';
  else if (world.orbs.some((o) => !o.taken && Math.hypot(o.x - p.x, o.z - p.z) < 9)) hint = '灵光浮动 · 伸手或走近采集';
  else if (!world.altar.done && Math.hypot(p.x - SHRINE.x, p.z - SHRINE.z) < 30) hint = '神社祭坛在前 · 伸手触碰金灵';
  if (hint !== G.lastHint) {
    G.lastHint = hint;
    if (G.mode === 'play') ui.setHint(hint);
  }
}

// ---------- camera ----------
const _tpPos = new THREE.Vector3();
const _tpLook = new THREE.Vector3();
const _fpPos = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
function updateCamera(dt, t) {
  const p = G.player;
  const sf = clamp(G.speed / 6, 0, 1.2);
  if (G.mode === 'start') {
    const a = t * 0.045;
    _tpPos.set(SPAWN.x + Math.sin(a) * 46, 27 + Math.sin(t * 0.2) * 2, SPAWN.z + Math.cos(a) * 46 + 16);
    _tpLook.set(20, 9, -90);
    G.camPos.lerp(_tpPos, 1 - Math.exp(-2 * dt));
    G.camLook.lerp(_tpLook, 1 - Math.exp(-2 * dt));
    camera.position.copy(G.camPos);
    camera.lookAt(G.camLook);
    return;
  }
  if (G.mode === 'intro') {
    G.introT = Math.min(1, G.introT + dt / 4.2);
    const e = G.introT * G.introT * (3 - 2 * G.introT);
    const high = new THREE.Vector3(SPAWN.x + 60, 120, SPAWN.z + 150);
    const highLook = new THREE.Vector3(LAKE_X(), 4, -140);
    const target = tpTarget();
    _tpPos.lerpVectors(high, target.pos, e);
    _tpLook.lerpVectors(highLook, target.look, e);
    camera.position.copy(_tpPos);
    camera.lookAt(_tpLook);
    G.camPos.copy(_tpPos); G.camLook.copy(_tpLook);
    if (G.introT >= 1) {
      G.mode = 'play';
      ui.setCinematic(false);
      ui.toast(G.input === 'camera' ? '体感已连接 · 原地踏步即可前行' : G.input === 'demo' ? '演示模式 · 合成姿态驱动角色' : '键盘模式 · WASD 出发', 'ok', 3000);
    }
    return;
  }
  const target = G.fp ? fpTarget(sf, t) : tpTarget();
  const lam = G.fp ? 18 : 9;
  G.camPos.lerp(target.pos, 1 - Math.exp(-lam * dt));
  camera.position.copy(G.camPos);
  if (G.fp) {
    _e.set(G.fpPitch, p.yaw + Math.PI, clamp(-currentTurn * 0.03, -0.06, 0.06), 'YXZ');
    G.camQuat.setFromEuler(_e);
    camera.quaternion.slerp(G.camQuat, 1 - Math.exp(-20 * dt));
  } else {
    G.camLook.lerp(target.look, 1 - Math.exp(-12 * dt));
    _m.lookAt(G.camPos, G.camLook, camera.up);
    G.camQuat.setFromRotationMatrix(_m);
    camera.quaternion.slerp(G.camQuat, 1 - Math.exp(-14 * dt));
  }
}
function LAKE_X() { return 300; }
function tpTarget() {
  const p = G.player;
  const yaw = p.yaw + G.orbitYaw;
  const cp = Math.cos(G.orbitPitch), sp = Math.sin(G.orbitPitch);
  const pos = new THREE.Vector3(
    p.x - Math.sin(yaw) * cp * G.dist,
    p.y + sp * G.dist + 1.7,
    p.z - Math.cos(yaw) * cp * G.dist
  );
  const gh = world.getHeightAt(pos.x, pos.z).y;
  pos.y = Math.max(pos.y, gh + 0.6);
  const look = new THREE.Vector3(p.x, p.y + 1.5, p.z);
  return { pos, look };
}
function fpTarget(sf, t) {
  const p = G.player;
  const bob = Math.sin(G.walkPhase * 2) * 0.05 * sf;
  const pos = new THREE.Vector3(p.x, p.y + 1.62 - (p.crouch ? 0.28 : 0) + bob, p.z);
  return { pos, look: pos.clone() };
}

// ---------- main loop ----------
let last = performance.now();
let currentTurn = 0;
let prevGateSide = {};
function frame(now) {
  requestAnimationFrame(frame);
  let dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  const t = now / 1000;

  if (G.paused || G.mode === 'complete') {
    renderer.render(scene, camera);
    return;
  }

  const ts = tracker.update(now);
  const p = G.player;

  // ----- gather input -----
  let moveInput = 0, turnInput = 0, reachActive = false, crouch = false, jump = false;
  const bodyActive = (G.input === 'camera' || G.input === 'demo') && ts.locked;
  if (bodyActive) {
    moveInput = ts.marchSpeed;
    turnInput = ts.turn;
    reachActive = ts.reachL || ts.reachR;
    crouch = ts.crouch;
    if (ts.jump) jump = true;
    if (ts.toggleCam) toggleFP();
    if (ts.stepL || ts.stepR) {
      G.steps++;
      const surf = world.getHeightAt(p.x, p.z).surface;
      audio.step(surf === 'stairs' ? 'stone' : surf, ts.highStep);
      if (ts.highStep && surf === 'stairs') world.burst(new THREE.Vector3(p.x, p.y + 0.2, p.z), 0xf2b544, 6, 2);
    }
  }
  // keyboard
  if (keys.KeyW || keys.ArrowUp) moveInput = Math.max(moveInput, 1);
  if (keys.KeyS || keys.ArrowDown) moveInput = Math.min(moveInput, -0.5);
  if (keys.KeyA || keys.ArrowLeft) turnInput -= 1;
  if (keys.KeyD || keys.ArrowRight) turnInput += 1;
  if (keys.ShiftLeft || keys.ShiftRight) moveInput = Math.max(moveInput, 1) * 1.0, G.runHeld = true; else G.runHeld = false;
  if (G.jumpQueued) { jump = true; G.jumpQueued = false; }
  reachActive = reachActive || G.reachKey || G.reachTouch;
  // touch
  if (stick.active) {
    moveInput = clamp(-stick.dy, -1, 1);
    turnInput += stick.dx;
  }
  turnInput = clamp(turnInput, -1, 1);
  currentTurn = turnInput;

  // ----- movement -----
  if (G.mode === 'play' || G.mode === 'intro') {
    const boost = now < G.speedBoostUntil ? 1.4 : 1;
    const runMul = G.runHeld ? 1.6 : 1;
    let targetSpeed = moveInput * 6 * G.speedMul * boost * runMul;
    const surfNow = world.getHeightAt(p.x, p.z).surface;
    if (surfNow === 'water') targetSpeed *= 0.55;
    if (crouch) targetSpeed *= 0.5;
    if (surfNow === 'stairs' && G.stairAssist && ts.highStep) targetSpeed *= 1.3;
    G.speed = damp(G.speed, targetSpeed, 7, dt);
    p.yaw -= turnInput * 1.9 * G.turnMul * dt;
    p.crouch = crouch;

    const prevX = p.x, prevZ = p.z;
    p.x += Math.sin(p.yaw) * G.speed * dt;
    p.z += Math.cos(p.yaw) * G.speed * dt;

    // bounds
    const r = Math.hypot(p.x, p.z);
    if (r > 1480) {
      const k = 1480 / r;
      p.x *= k; p.z *= k;
      if (now - G.boundsToast > 6000) { G.boundsToast = now; ui.toast('已至山海尽头 · 前方世界未开', 'warn'); }
    }
    world.pushOutOfTrees(p);

    // vertical
    const ground = world.getHeightAt(p.x, p.z);
    if (jump && !p.airborne) {
      p.vy = 8.4; p.airborne = true; audio.jump();
    }
    p.vy -= 22 * dt;
    p.y += p.vy * dt;
    if (p.y <= ground.y) {
      if (p.airborne && p.vy < -4) {
        audio.land();
        world.burst(new THREE.Vector3(p.x, ground.y + 0.1, p.z), 0xc9b06a, 12, 2.5);
      }
      p.y = ground.y; p.vy = 0; p.airborne = false;
    }
    // deep water guard
    if (ground.surface === 'water' && ground.y < WATER_Y - 1.6) {
      p.x = prevX; p.z = prevZ;
      if (now - G.waterToast > 6000) { G.waterToast = now; ui.toast('湖水太深 · 沿栈道而行', 'warn'); audio.splash(); }
    } else if (ground.surface === 'water' && Math.abs(G.speed) > 1 && Math.random() < dt * 6) {
      world.burst(new THREE.Vector3(p.x, WATER_Y + 0.1, p.z), 0x9fd7e8, 4, 1.6);
    }

    // procedural footstep (keyboard / touch)
    if (!bodyActive && Math.abs(G.speed) > 0.8 && !p.airborne) {
      const prevPhase = G.walkPhase;
      G.walkPhase += dt * (4 + Math.abs(G.speed) * 1.4);
      if (Math.floor(prevPhase / Math.PI) !== Math.floor(G.walkPhase / Math.PI)) {
        G.steps++;
        audio.step(ground.surface === 'stairs' ? 'stone' : ground.surface, false);
      }
    }

    // gates crossing
    for (const g of world.gates) {
      if (g.passed) continue;
      const coord = g.axis === 'z' ? p.z : p.x;
      const other = g.axis === 'z' ? p.x : p.z;
      const center = g.axis === 'z' ? g.z : g.x;
      const oc = g.axis === 'z' ? g.x : g.z;
      const side = Math.sign(coord - center);
      const key = g.x + ',' + g.z;
      if (prevGateSide[key] !== undefined && prevGateSide[key] !== side && Math.abs(other - oc) < g.w / 2 && Math.abs(p.y - g.y) < 5) {
        passGate(g);
      }
      prevGateSide[key] = side;
    }

    tryInteract(reachActive && (G.mode === 'play'), now);
    if (G.mode === 'play') {
      G.playTime += dt;
      updateHint(dt);
    }

    // gesture chips
    if (G.input !== 'keyboard') {
      let gtxt = '等待全身入镜…', ga = false;
      if (ts.locked) {
        if (ts.handsUp) { gtxt = '双手举顶 · 切换视角'; ga = true; }
        else if (reachActive) { gtxt = '伸手 · 采集 / 点灯'; ga = true; }
        else if (ts.highStep && surfNow === 'stairs') { gtxt = '高抬腿 · 拾级而上'; ga = true; }
        else if (crouch) { gtxt = '下蹲 · 缓行'; ga = true; }
        else if (Math.abs(turnInput) > 0.15) { gtxt = '侧身 · 转向'; ga = true; }
        else if (moveInput > 0.1) { gtxt = '原地踏步 · 前进'; ga = true; }
        else gtxt = '已锁定 · 踏步即行';
      }
      ui.setGesture(gtxt, ga);
      ui.setMoveChip(ts.locked ? (moveInput > 0.1 ? `踏步前行 ${Math.round(Math.abs(G.speed) * 3.6)} km/h` : '静立 · 蓄势') : '请让全身进入画面', moveInput > 0.1);
    } else {
      ui.setMoveChip(Math.abs(G.speed) > 0.5 ? `移动 ${Math.round(Math.abs(G.speed) * 3.6)} km/h` : 'WASD · 蓄势', Math.abs(G.speed) > 0.5);
    }
    ui.setSpeed(Math.abs(G.speed) / 12);
  }

  // ----- avatar -----
  avatar.group.position.set(p.x, p.y, p.z);
  avatar.group.rotation.y = p.yaw;
  const poseW = bodyActive ? 1 : 0;
  avatar.setPose(ts.lm, poseW, dt, {
    speed: Math.abs(G.speed), crouch: p.crouch, airborne: p.airborne,
    reachL: ts.reachL || G.reachKey || G.reachTouch, reachR: ts.reachR || G.reachKey || G.reachTouch, t,
  });
  if (G.fp) { avatar.fp.visible = true; avatar.group.visible = false; }

  // ----- world / camera / ui -----
  world.update(dt, new THREE.Vector3(p.x, p.y, p.z));
  updateCamera(dt, t);
  ui.setBiome(world.biomeAt(p.x, p.z));
  ui.setCompass(p.yaw + (G.fp ? 0 : G.orbitYaw));
  ui.setCoords(p.x, p.z);
  ui.drawMinimap(world, p, p.yaw);
  const lakeDist = Math.hypot(p.x - 300, p.z + 140);
  audio.setEnvironment(lakeDist, world.nightFactor || 0);
  audio.update(dt);

  renderer.render(scene, camera);
}

function resize() {
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
addEventListener('resize', resize);
world.setQuality('mid');
resize();
ui.setSoundIcon(false);
ui.setCamIcon(false);
requestAnimationFrame(frame);

// test / debug hook
window.__lj = {
  G, world, avatar, tracker, ui, audio, renderer, scene, camera,
  startGame, toggleFP, resetJourney, backToSpawn, quest,
  snap() { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/jpeg', 0.72); },
  tick(now) { frame(now); },
};