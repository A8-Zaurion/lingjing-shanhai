// 灵境·山海 — procedural world: terrain, biomes, water, vegetation, structures, interactables, sky & particles.
import * as THREE from '../vendor/three.module.js';
import { fbm, ridged, noiseB, noiseC, clamp, lerp, smoothstep, damp } from './noise.js';

export const WATER_Y = 2.0;
export const SPAWN = { x: 0, z: 260 };
export const LAKE = { x: 300, z: -140, r: 240 };
export const STAIR = { x: 60, z0: -360, z1: -415, w: 10, top: 30, steps: 48 };
export const SHRINE = { x: 60, z: -470, r: 80, y: 30 };
export const PAV = { x: 330, z: -200, y: 4.3, r: 7.5 };
export const DOCK = { ax: 210, az: -95, bx: 323, bz: -193, y: 3.1, w: 1.9 };
export const MILL = { x: -140, z: 330 };
export const SAKURA = { x: -380, z: -60, r: 380 };
export const AUTUMN = { x: -420, z: 420, r: 330 };
export const DUNES = { x: 620, z: 380, r: 420 };

const dist2 = (x, z, a, b) => Math.hypot(x - a, z - b);
const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
};

export const TIME_PRESETS = {
  dawn: {
    label: '清晨', top: 0x5fa8dc, mid: 0xffcf9e, bot: 0xffe9c9, sun: 0xffd9a0,
    sunDir: [0.72, 0.24, 0.4], fog: 0xcfe3ea, fogD: 0.0016, dirI: 2.0,
    hemiS: 0xbfd9e8, hemiG: 0x4f6f4f, hemiI: 0.75, night: 0, cloud: 0.55, exp: 1.05,
  },
  noon: {
    label: '正午', top: 0x3f8fd9, mid: 0x9fd0f0, bot: 0xdfeeff, sun: 0xfff4e0,
    sunDir: [0.3, 0.92, 0.2], fog: 0xdfeeff, fogD: 0.0011, dirI: 2.6,
    hemiS: 0xbfe0ff, hemiG: 0x5f7f4f, hemiI: 0.9, night: 0, cloud: 0.7, exp: 1.0,
  },
  dusk: {
    label: '黄昏', top: 0x35276b, mid: 0xb0567a, bot: 0xff9e5e, sun: 0xffb347,
    sunDir: [-0.45, 0.3, -0.84], fog: 0xd99a6e, fogD: 0.0016, dirI: 2.5,
    hemiS: 0xc08aa6, hemiG: 0x4a6b52, hemiI: 0.85, night: 0.12, cloud: 0.6, exp: 1.12,
  },
  night: {
    label: '夜晚', top: 0x070b22, mid: 0x14204a, bot: 0x2c3a7a, sun: 0xcfe0ff,
    sunDir: [0.4, 0.55, -0.6], fog: 0x101838, fogD: 0.0022, dirI: 0.72,
    hemiS: 0x3a4c9f, hemiG: 0x1c2a4a, hemiI: 0.52, night: 1, cloud: 0.25, exp: 0.98,
  },
};

function terrainH(x, z) {
  let h = 6 + fbm(x * 0.0016, z * 0.0016, 4) * 14 + fbm(x * 0.008, z * 0.008, 3) * 2.5;
  const mMask = smoothstep(-320, -720, z);
  h += mMask * (ridged(x * 0.0011 + 7, z * 0.0011, 5) * 128 + 18);
  const dMask = smoothstep(DUNES.r, DUNES.r * 0.4, dist2(x, z, DUNES.x, DUNES.z));
  h += dMask * (Math.sin(x * 0.045 + fbm(x * 0.004, z * 0.004, 2) * 3) * 0.5 + 0.5) * 9;
  const basin = smoothstep(LAKE.r, LAKE.r * 0.45, dist2(x, z, LAKE.x, LAKE.z));
  h = lerp(h, -5 + fbm(x * 0.01, z * 0.01, 2) * 1.5, basin);
  const sakMask = smoothstep(SAKURA.r, SAKURA.r * 0.5, dist2(x, z, SAKURA.x, SAKURA.z));
  h = lerp(h, 5.5 + fbm(x * 0.006, z * 0.006, 2) * 2.0, sakMask * 0.92);
  const autMask = smoothstep(AUTUMN.r, AUTUMN.r * 0.5, dist2(x, z, AUTUMN.x, AUTUMN.z));
  h = lerp(h, 6.5 + fbm(x * 0.006 + 3, z * 0.006, 2) * 2.5, autMask * 0.92);
  const sMask = smoothstep(300, 120, dist2(x, z, SPAWN.x, SPAWN.z));
  h = lerp(h, 6 + fbm(x * 0.01, z * 0.01, 2) * 1.2, sMask * 0.8);
  const pMask = smoothstep(SHRINE.r + 40, SHRINE.r * 0.6, dist2(x, z, SHRINE.x, SHRINE.z));
  h = lerp(h, SHRINE.y, pMask);
  const cz = clamp((-360 - z) / 55, 0, 1);
  const rampY = lerp(8, STAIR.top, cz);
  const cMask = smoothstep(18, 10, Math.abs(x - STAIR.x)) * smoothstep(-330, -352, z) * smoothstep(-452, -430, z);
  h = lerp(h, rampY, cMask);
  return h;
}

const BIOME_COLORS = {
  meadow: new THREE.Color(0x6fbf5e),
  sakura: new THREE.Color(0x7cc96f),
  autumn: new THREE.Color(0xb98a4a),
  sand: new THREE.Color(0xe8c877),
  snow: new THREE.Color(0xf2f6ff),
  rock: new THREE.Color(0x8d8a92),
  lakebed: new THREE.Color(0x3f7f8c),
  wild: new THREE.Color(0x5f9f6a),
  shrine: new THREE.Color(0x9a948a),
};

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.t = 0;
    this.stairBaseY = terrainH(STAIR.x, STAIR.z0);
    this.presetKey = 'dusk';
    this.blend = 1;
    this.from = TIME_PRESETS.dusk;
    this.to = TIME_PRESETS.dusk;
    this.autoCycle = false;
    this.cycleT = 0;
    this.bursts = [];
    this.treeGrid = new Map();
    this._tmpC = new THREE.Color();
    this._buildLights();
    this._buildSky();
    this._buildTerrain();
    this._buildWater();
    this._buildVegetation();
    this._buildStructures();
    this._buildInteractables();
    this._buildParticles();
    this.setTimePreset('dusk', true);
  }

  // ---------- height & biome queries ----------
  getHeightAt(x, z) {
    let y = terrainH(x, z);
    let surface = 'grass';
    if (Math.abs(x - STAIR.x) <= STAIR.w / 2 && z <= STAIR.z0 && z >= STAIR.z1) {
      const t = (STAIR.z0 - z) / (STAIR.z0 - STAIR.z1);
      y = lerp(this.stairBaseY, STAIR.top, t);
      return { y, surface: 'stairs' };
    }
    if (dist2(x, z, SHRINE.x, SHRINE.z) < SHRINE.r * 0.85 && y > 26) {
      y = Math.max(y, SHRINE.y); surface = 'stone';
    }
    if (dist2(x, z, PAV.x, PAV.z) < PAV.r) return { y: PAV.y, surface: 'wood' };
    if (segDist(x, z, DOCK.ax, DOCK.az, DOCK.bx, DOCK.bz) < DOCK.w) return { y: DOCK.y, surface: 'wood' };
    const h = y;
    if (h > 72) surface = 'snow';
    else if (smoothstep(DUNES.r, DUNES.r * 0.45, dist2(x, z, DUNES.x, DUNES.z)) > 0.5) surface = 'sand';
    else if (h < WATER_Y - 0.05 && dist2(x, z, LAKE.x, LAKE.z) < LAKE.r * 1.02) surface = 'water';
    else if (h > 52) surface = 'stone';
    return { y, surface };
  }

  biomeAt(x, z) {
    if (Math.abs(x - STAIR.x) < 20 && z < -330 && z > -560) return '云阶神社';
    if (dist2(x, z, SHRINE.x, SHRINE.z) < SHRINE.r) return '云阶神社';
    if (dist2(x, z, LAKE.x, LAKE.z) < LAKE.r * 0.92) return '镜湖';
    const h = terrainH(x, z);
    if (h > 72) return '雪岭';
    if (smoothstep(DUNES.r, DUNES.r * 0.45, dist2(x, z, DUNES.x, DUNES.z)) > 0.5) return '流沙丘';
    if (dist2(x, z, SAKURA.x, SAKURA.z) < SAKURA.r) return '樱花谷';
    if (dist2(x, z, AUTUMN.x, AUTUMN.z) < AUTUMN.r) return '金秋林';
    if (dist2(x, z, SPAWN.x, SPAWN.z) < 300) return '花甸';
    if (h > 48) return '苍山';
    return '青野';
  }

  // ---------- lights ----------
  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xb07a9e, 0x3f5f4f, 0.7);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffc07a, 2.3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 1800;
    const s = 80;
    this.sun.shadow.camera.left = -s; this.sun.shadow.camera.right = s;
    this.sun.shadow.camera.top = s; this.sun.shadow.camera.bottom = -s;
    this.sun.shadow.bias = -0.0006;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.fill = new THREE.DirectionalLight(0xff9ec4, 0.35);
    this.fill.position.set(200, 120, 300);
    this.scene.add(this.fill);
    this.scene.fog = new THREE.FogExp2(0xd99a6e, 0.0016);
  }

  // ---------- sky ----------
  _buildSky() {
    this.skyUni = {
      top: { value: new THREE.Color(0x35276b) },
      mid: { value: new THREE.Color(0xb0567a) },
      bot: { value: new THREE.Color(0xff9e5e) },
      sunDir: { value: new THREE.Vector3(-0.45, 0.15, -0.88).normalize() },
      sunColor: { value: new THREE.Color(0xffb347) },
      night: { value: 0.12 },
      time: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUni,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top, mid, bot, sunDir, sunColor; uniform float night, time;
        varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(bot, mid, smoothstep(-0.08, 0.14, h));
          col = mix(col, top, smoothstep(0.12, 0.62, h));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          col += sunColor * (pow(sd, 700.0)*1.6 + pow(sd, 10.0)*0.28 + pow(sd, 3.0)*0.08);
          vec3 cell = floor(d*260.0);
          float star = step(0.9965, hash(cell)) * night;
          float tw = 0.6 + 0.4*sin(time*2.0 + hash(cell.zyx)*40.0);
          col += vec3(0.9,0.95,1.0) * star * tw * smoothstep(0.0,0.25,h);
          col += (hash(d*913.0)-0.5)*0.012;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 16), skyMat);
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    const sunTex = this._glowTexture('#fff6d8', '#ffb347');
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    this.sunSprite.scale.set(700, 700, 1);
    this.scene.add(this.sunSprite);

    this.clouds = [];
    const cloudTex = this._cloudTexture();
    for (let i = 0; i < 16; i++) {
      const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.5, fog: false });
      const sp = new THREE.Sprite(m);
      const a = (i / 16) * Math.PI * 2 + Math.random();
      const r = 700 + Math.random() * 900;
      sp.position.set(Math.cos(a) * r, 200 + Math.random() * 160, Math.sin(a) * r);
      const sc = 160 + Math.random() * 220;
      sp.scale.set(sc, sc * 0.42, 1);
      sp.userData.v = 1 + Math.random() * 1.6;
      this.scene.add(sp);
      this.clouds.push(sp);
    }
  }

  _glowTexture(inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    gr.addColorStop(0, inner); gr.addColorStop(0.25, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _cloudTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const g = c.getContext('2d');
    for (let i = 0; i < 14; i++) {
      const x = 30 + Math.random() * 196, y = 45 + Math.random() * 40, r = 18 + Math.random() * 30;
      const gr = g.createRadialGradient(x, y, 1, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // ---------- terrain ----------
  _buildTerrain() {
    const SIZE = 3200, SEG = 256;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = this._tmpC;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = terrainH(x, z);
      pos.setY(i, h);
      const dx = terrainH(x + 4, z) - h, dz = terrainH(x, z + 4) - h;
      const slope = Math.hypot(dx, dz) / 4;
      const n = fbm(x * 0.02, z * 0.02, 2) * 0.5 + 0.5;
      const sak = smoothstep(SAKURA.r, SAKURA.r * 0.5, dist2(x, z, SAKURA.x, SAKURA.z));
      const aut = smoothstep(AUTUMN.r, AUTUMN.r * 0.5, dist2(x, z, AUTUMN.x, AUTUMN.z));
      const dun = smoothstep(DUNES.r, DUNES.r * 0.45, dist2(x, z, DUNES.x, DUNES.z));
      const mea = smoothstep(320, 140, dist2(x, z, SPAWN.x, SPAWN.z));
      const shr = smoothstep(SHRINE.r + 20, SHRINE.r * 0.7, dist2(x, z, SHRINE.x, SHRINE.z));
      c.copy(BIOME_COLORS.wild);
      c.lerp(BIOME_COLORS.meadow, mea);
      c.lerp(BIOME_COLORS.sakura, sak * 0.85);
      c.lerp(BIOME_COLORS.autumn, aut * 0.9);
      c.lerp(BIOME_COLORS.sand, dun);
      c.lerp(BIOME_COLORS.shrine, shr * 0.7);
      if (h < WATER_Y + 0.8) c.lerp(BIOME_COLORS.lakebed, smoothstep(WATER_Y + 0.8, WATER_Y - 2, h));
      c.lerp(BIOME_COLORS.rock, smoothstep(0.45, 0.8, slope));
      c.lerp(BIOME_COLORS.rock, smoothstep(52, 70, h) * 0.8);
      c.lerp(BIOME_COLORS.snow, smoothstep(68, 84, h));
      const v = 0.88 + n * 0.24;
      colors[i * 3] = c.r * v; colors[i * 3 + 1] = c.g * v; colors[i * 3 + 2] = c.b * v;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  // ---------- water ----------
  _buildWater() {
    const N = 128, EXT = 270;
    const data = new Uint8Array(N * N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = LAKE.x - EXT + (i / (N - 1)) * EXT * 2;
        const z = LAKE.z - EXT + (j / (N - 1)) * EXT * 2;
        data[j * N + i] = clamp(((terrainH(x, z) + 10) / 50) * 255, 0, 255);
      }
    }
    const htex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    htex.magFilter = htex.minFilter = THREE.LinearFilter;
    htex.needsUpdate = true;
    this.waterUni = {
      time: { value: 0 },
      hmap: { value: htex },
      center: { value: new THREE.Vector2(LAKE.x, LAKE.z) },
      ext: { value: EXT },
      waterY: { value: WATER_Y },
      sunDir: { value: new THREE.Vector3(-0.45, 0.15, -0.88).normalize() },
      sunColor: { value: new THREE.Color(0xffb347) },
      skyTop: { value: new THREE.Color(0x35276b) },
      skyBot: { value: new THREE.Color(0xff9e5e) },
      night: { value: 0.12 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.waterUni,
      transparent: true,
      fog: false,
      vertexShader: `
        uniform float time; varying vec3 vWorld; varying vec2 vUv;
        void main(){
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position,1.0);
          wp.y += sin(time*1.2 + wp.x*0.12)*0.07 + cos(time*0.9 + wp.z*0.1)*0.07;
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform float time, ext, waterY, night; uniform sampler2D hmap;
        uniform vec2 center; uniform vec3 sunDir, sunColor, skyTop, skyBot;
        varying vec3 vWorld; varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec2 muv = (vWorld.xz - center)/(ext*2.0) + 0.5;
          float h = texture2D(hmap, clamp(muv,0.0,1.0)).r * 50.0 - 10.0;
          float depth = waterY - h;
          vec3 deep = vec3(0.06,0.28,0.34), shal = vec3(0.32,0.72,0.66);
          vec3 col = mix(shal, deep, clamp(depth/7.0, 0.0, 1.0));
          float rip = noise(vWorld.xz*0.35 + time*0.5) + noise(vWorld.xz*0.9 - time*0.35)*0.5;
          vec3 n = normalize(vec3((rip-0.75)*0.1, 1.0, (noise(vWorld.zx*0.4+time*0.4)-0.5)*0.1));
          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - max(dot(V, n), 0.0), 4.0);
          vec3 Rv = reflect(-V, n);
          vec3 skyRef = mix(skyBot, skyTop, clamp(Rv.y*2.4, 0.0, 1.0));
          skyRef += sunColor * pow(max(dot(normalize(Rv), normalize(sunDir)), 0.0), 6.0)*0.25;
          col = mix(col, skyRef, clamp(0.12 + fres*1.1, 0.0, 0.94));
          vec3 R = reflect(-normalize(sunDir), n);
          float glint = pow(max(dot(R, V), 0.0), 220.0)*2.2 + pow(max(dot(R, V), 0.0), 24.0)*0.35;
          col += sunColor * glint;
          float foam = smoothstep(0.65, 0.05, depth) * (0.5 + 0.5*noise(vWorld.xz*1.4 + time*0.8));
          col = mix(col, vec3(0.92,0.97,0.95), foam*0.7);
          col *= 1.0 - night*0.35;
          col += vec3(0.75,0.82,1.0) * (glint*0.6 + foam*0.1) * night;
          gl_FragColor = vec4(col, 0.93);
        }`,
    });
    this.water = new THREE.Mesh(new THREE.CircleGeometry(EXT, 72), mat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(LAKE.x, WATER_Y, LAKE.z);
    this.water.renderOrder = 1;
    this.scene.add(this.water);

    this.koi = [];
    const koiGeo = new THREE.CapsuleGeometry(0.22, 0.7, 4, 8);
    koiGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(koiGeo, new THREE.MeshStandardMaterial({ color: i % 2 ? 0xff7a3a : 0xf5ead1, roughness: 0.5 }));
      m.userData = { a: Math.random() * 7, r: 30 + Math.random() * 90, sp: 0.25 + Math.random() * 0.3, cx: LAKE.x - 20 + Math.random() * 60, cz: LAKE.z + Math.random() * 50 };
      this.scene.add(m);
      this.koi.push(m);
    }
  }

  // ---------- vegetation ----------
  _nearStructure(x, z) {
    if (Math.abs(x - STAIR.x) < 16 && z < -330 && z > -560) return true;
    if (dist2(x, z, SHRINE.x, SHRINE.z) < SHRINE.r + 8) return true;
    if (dist2(x, z, PAV.x, PAV.z) < PAV.r + 5) return true;
    if (segDist(x, z, DOCK.ax, DOCK.az, DOCK.bx, DOCK.bz) < 5) return true;
    if (dist2(x, z, MILL.x, MILL.z) < 8) return true;
    if (dist2(x, z, SPAWN.x, SPAWN.z) < 10) return true;
    for (const g of this.gateSpots) if (dist2(x, z, g.x, g.z) < 7) return true;
    return false;
  }

  _buildVegetation() {
    this.gateSpots = [{ x: 0, z: 120 }, { x: -250, z: -20 }, { x: 180, z: -40 }];
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const types = [
      { key: 'sakura', n: 1400, canopy: 0xff9ec4, vary: 0xffc4dd, shape: 'blob', cx: SAKURA.x, cz: SAKURA.z, cr: SAKURA.r * 0.95, test: (x, z, h) => h > WATER_Y + 0.8 && dist2(x, z, SAKURA.x, SAKURA.z) < SAKURA.r * 0.95 && Math.random() < 0.9 },
      { key: 'autumn', n: 1000, canopy: 0xe8853a, vary: 0xd9542f, shape: 'blob', cx: AUTUMN.x, cz: AUTUMN.z, cr: AUTUMN.r * 0.95, test: (x, z, h) => h > WATER_Y + 0.8 && dist2(x, z, AUTUMN.x, AUTUMN.z) < AUTUMN.r * 0.95 && Math.random() < 0.9 },
      { key: 'pine', n: 560, canopy: 0x2f6f4f, vary: 0x3f8f5f, shape: 'cone', test: (x, z, h) => h > 20 && h < 74 && Math.random() < 0.8 },
      { key: 'green', n: 420, canopy: 0x4f9f5f, vary: 0x6fbf6f, shape: 'blob', test: (x, z, h) => h > WATER_Y + 0.8 && h < 40 && dist2(x, z, SPAWN.x, SPAWN.z) > 40 && Math.random() < 0.6 },
    ];
    this.treeMeshes = [];
    for (const t of types) {
      const spots = [];
      let guard = 0;
      while (spots.length < t.n && guard++ < t.n * 40) {
        const x = t.cr ? t.cx + (Math.random() * 2 - 1) * t.cr : (Math.random() * 2 - 1) * 1350;
        const z = t.cr ? t.cz + (Math.random() * 2 - 1) * t.cr : (Math.random() * 2 - 1) * 1350;
        const h = terrainH(x, z);
        if (this._nearStructure(x, z)) continue;
        const dx = terrainH(x + 3, z) - h, dz = terrainH(x, z + 3) - h;
        if (Math.hypot(dx, dz) / 3 > 0.6) continue;
        if (!t.test(x, z, h)) continue;
        spots.push({ x, z, h, s: 0.75 + Math.random() * 0.8, r: Math.random() * Math.PI * 2 });
      }
      const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 2.8, 6);
      trunkGeo.translate(0, 1.4, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6f4a32, roughness: 0.9 });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
      const canopyGeo = t.shape === 'cone'
        ? new THREE.ConeGeometry(1.9, 5.2, 7)
        : new THREE.IcosahedronGeometry(2.1, 1);
      if (t.shape === 'cone') canopyGeo.translate(0, 4.6, 0);
      else canopyGeo.translate(0, 3.6, 0);
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });
      const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
      spots.forEach((s, i) => {
        dummy.position.set(s.x, s.h - 0.15, s.z);
        dummy.rotation.set(0, s.r, 0);
        dummy.scale.setScalar(s.s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        canopies.setMatrixAt(i, dummy.matrix);
        col.setHex(t.canopy).lerp(new THREE.Color(t.vary), Math.random());
        canopies.setColorAt(i, col);
        const cell = `${(s.x / 24) | 0},${(s.z / 24) | 0}`;
        if (!this.treeGrid.has(cell)) this.treeGrid.set(cell, []);
        this.treeGrid.get(cell).push({ x: s.x, z: s.z, r: 0.55 * s.s });
      });
      trunks.castShadow = canopies.castShadow = true;
      canopies.receiveShadow = true;
      this.scene.add(trunks, canopies);
      this.treeMeshes.push(trunks, canopies);
    }

    // rocks
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 560);
    let ri = 0, guard = 0;
    while (ri < 560 && guard++ < 12000) {
      const near = Math.random() < 0.45;
      const x = near ? SPAWN.x + (Math.random() * 2 - 1) * 320 : (Math.random() * 2 - 1) * 1300;
      const z = near ? SPAWN.z + (Math.random() * 2 - 1) * 320 : (Math.random() * 2 - 1) * 1300;
      const h = terrainH(x, z);
      if (h < WATER_Y + 0.3 || this._nearStructure(x, z)) continue;
      dummy.position.set(x, h + 0.1, z);
      dummy.rotation.set(Math.random(), Math.random() * 7, Math.random());
      dummy.scale.set(0.5 + Math.random() * 1.7, 0.4 + Math.random() * 1.2, 0.5 + Math.random() * 1.7);
      dummy.updateMatrix();
      rocks.setMatrixAt(ri, dummy.matrix);
      col.setHex(0x8b8791).offsetHSL(0, 0, (Math.random() - 0.5) * 0.15);
      rocks.setColorAt(ri, col);
      ri++;
    }
    rocks.castShadow = rocks.receiveShadow = true;
    this.scene.add(rocks);

    // flowers & grass (crossed quads)
    const flowerTex = this._flowerTexture();
    const grassTex = this._grassTexture();
    const quad = new THREE.PlaneGeometry(0.6, 0.6);
    quad.translate(0, 0.3, 0);
    const cross = this._crossGeo(quad);
    const flowerMat = new THREE.MeshBasicMaterial({ map: flowerTex, alphaTest: 0.4, side: THREE.DoubleSide });
    this.flowers = new THREE.InstancedMesh(cross, flowerMat, 2600);
    const grassMat = new THREE.MeshBasicMaterial({ map: grassTex, alphaTest: 0.35, side: THREE.DoubleSide });
    this.grass = new THREE.InstancedMesh(cross, grassMat, 5200);
    const flowerCols = [0xff9ec4, 0xf5ead1, 0xf2b544, 0xb98aff, 0xff6f61];
    let fi = 0, gi = 0; guard = 0;
    while ((fi < 2600 || gi < 5200) && guard++ < 60000) {
      let x, z;
      if (Math.random() < 0.62) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 280;
        x = SPAWN.x + Math.cos(a) * r; z = SPAWN.z + Math.sin(a) * r;
      } else {
        x = (Math.random() * 2 - 1) * 900; z = (Math.random() * 2 - 1) * 900 + 60;
      }
      const h = terrainH(x, z);
      if (h < WATER_Y + 0.5 || h > 45 || this._nearStructure(x, z)) continue;
      const inMeadow = dist2(x, z, SPAWN.x, SPAWN.z) < 340;
      const inSak = dist2(x, z, SAKURA.x, SAKURA.z) < SAKURA.r;
      if (fi < 2600 && (inMeadow || inSak) && Math.random() < 0.7) {
        dummy.position.set(x, h, z);
        dummy.rotation.set(0, Math.random() * 7, 0);
        dummy.scale.setScalar(0.6 + Math.random() * 0.8);
        dummy.updateMatrix();
        this.flowers.setMatrixAt(fi, dummy.matrix);
        this.flowers.setColorAt(fi, col.setHex(flowerCols[(Math.random() * flowerCols.length) | 0]));
        fi++;
      } else if (gi < 5200 && Math.random() < 0.8) {
        dummy.position.set(x, h, z);
        dummy.rotation.set(0, Math.random() * 7, 0);
        dummy.scale.set(0.7 + Math.random(), 0.6 + Math.random() * 0.9, 1);
        dummy.updateMatrix();
        this.grass.setMatrixAt(gi, dummy.matrix);
        this.grass.setColorAt(gi, col.setHex(0x8fd97f).offsetHSL((Math.random() - 0.5) * 0.05, 0, (Math.random() - 0.5) * 0.12));
        gi++;
      }
    }
    this.flowers.count = fi; this.grass.count = gi;
    this.scene.add(this.flowers, this.grass);

    // reeds at lake shore
    const reedGeo = new THREE.CylinderGeometry(0.03, 0.06, 1.7, 4);
    reedGeo.translate(0, 0.85, 0);
    const reedMat = new THREE.MeshStandardMaterial({ color: 0xc9b06a, roughness: 0.9 });
    const reeds = new THREE.InstancedMesh(reedGeo, reedMat, 400);
    let rdi = 0; guard = 0;
    while (rdi < 400 && guard++ < 8000) {
      const a = Math.random() * Math.PI * 2;
      const r = LAKE.r * (0.78 + Math.random() * 0.2);
      const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
      const h = terrainH(x, z);
      if (h < 1.2 || h > 3.2) continue;
      dummy.position.set(x, h, z);
      dummy.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * 7, (Math.random() - 0.5) * 0.25);
      dummy.scale.setScalar(0.7 + Math.random() * 0.8);
      dummy.updateMatrix();
      reeds.setMatrixAt(rdi++, dummy.matrix);
    }
    reeds.count = rdi;
    this.scene.add(reeds);

    // foreground sakura framing the spawn path
    const fgTrunk = new THREE.CylinderGeometry(0.24, 0.4, 3.2, 6);
    fgTrunk.translate(0, 1.6, 0);
    const fgCanopy = new THREE.IcosahedronGeometry(2.6, 1);
    fgCanopy.translate(0, 4.2, 0);
    const fgTrunkMat = new THREE.MeshStandardMaterial({ color: 0x6f4a32, roughness: 0.9 });
    const fgCanopyMat = new THREE.MeshStandardMaterial({ color: 0xff9ec4, roughness: 0.85, flatShading: true });
    for (const [fx, fz, fs] of [[-13, 235, 1.1], [13, 225, 1.25], [-16, 190, 1.0], [16, 180, 1.15], [-11, 150, 0.9], [11, 140, 1.05]]) {
      const fh = terrainH(fx, fz);
      const tr = new THREE.Mesh(fgTrunk, fgTrunkMat);
      const ca = new THREE.Mesh(fgCanopy, fgCanopyMat.clone());
      ca.material.color.offsetHSL((Math.random() - 0.5) * 0.03, 0, (Math.random() - 0.5) * 0.08);
      tr.position.set(fx, fh - 0.1, fz); tr.scale.setScalar(fs);
      ca.position.set(fx, fh - 0.1, fz); ca.scale.setScalar(fs);
      tr.castShadow = ca.castShadow = true;
      this.scene.add(tr, ca);
      const cell = `${(fx / 24) | 0},${(fz / 24) | 0}`;
      if (!this.treeGrid.has(cell)) this.treeGrid.set(cell, []);
      this.treeGrid.get(cell).push({ x: fx, z: fz, r: 0.6 * fs });
    }
  }

  _crossGeo(plane) {
    const g = new THREE.BufferGeometry();
    const p = plane.attributes.position.array;
    const uv = plane.attributes.uv.array;
    const idx = plane.index.array;
    const n = p.length / 3;
    const pos = new Float32Array(n * 2 * 3);
    const uvs = new Float32Array(n * 2 * 2);
    const indices = new Uint16Array(idx.length * 2);
    pos.set(p, 0);
    for (let i = 0; i < n; i++) {
      const x = p[i * 3], z = p[i * 3 + 2];
      pos[(n + i) * 3] = z; pos[(n + i) * 3 + 1] = p[i * 3 + 1]; pos[(n + i) * 3 + 2] = -x;
    }
    uvs.set(uv, 0); uvs.set(uv, uv.length);
    indices.set(idx, 0);
    for (let i = 0; i < idx.length; i++) indices[idx.length + i] = idx[i] + n;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex(new THREE.BufferAttribute(indices, 1));
    g.computeVertexNormals();
    return g;
  }

  _flowerTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#3f7f3f'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(32, 62); g.lineTo(32, 34); g.stroke();
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.beginPath(); g.arc(32 + Math.cos(a) * 9, 26 + Math.sin(a) * 9, 7, 0, 7); g.fill();
    }
    g.fillStyle = '#ffd23e'; g.beginPath(); g.arc(32, 26, 5, 0, 7); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _grassTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const x = 10 + i * 7;
      g.beginPath(); g.moveTo(x, 62);
      g.quadraticCurveTo(x + (i % 2 ? 6 : -6), 30, x + (i % 2 ? 10 : -10), 8 + (i % 3) * 6);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // ---------- structures ----------
  _buildStructures() {
    const M = {
      wood: new THREE.MeshStandardMaterial({ color: 0x7a5236, roughness: 0.85 }),
      darkWood: new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.9 }),
      stone: new THREE.MeshStandardMaterial({ color: 0xa9a294, roughness: 0.95 }),
      stoneDark: new THREE.MeshStandardMaterial({ color: 0x8a8478, roughness: 0.95 }),
      vermillion: new THREE.MeshStandardMaterial({ color: 0xd94f30, roughness: 0.6 }),
      black: new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.7 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x2f6f7f, roughness: 0.5, metalness: 0.15 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xf2b544, roughness: 0.35, metalness: 0.6, emissive: 0x604010, emissiveIntensity: 0.3 }),
      plaster: new THREE.MeshStandardMaterial({ color: 0xe8dcc8, roughness: 0.9 }),
    };
    this.M = M;
    const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    const cyl = (rt, rb, h, mat, seg = 10) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    const addAt = (mesh, x, y, z, parent = this.scene) => { mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
    const shadow = (m) => { m.castShadow = m.receiveShadow = true; return m; };

    // torii gates
    this.gates = [];
    const gateDefs = [
      { x: 0, z: 120, rot: 0, w: 9, axis: 'z' },
      { x: -250, z: -20, rot: Math.PI / 2, w: 8, axis: 'x' },
      { x: 180, z: -40, rot: 0, w: 8, axis: 'z' },
    ];
    for (const gd of gateDefs) {
      const g = new THREE.Group();
      const h = terrainH(gd.x, gd.z);
      for (const s of [-1, 1]) {
        const p = shadow(cyl(0.32, 0.4, 6.6, M.vermillion));
        p.position.set(s * gd.w / 2, 3.3, 0); p.rotation.z = -s * 0.04; g.add(p);
        addAt(shadow(box(0.9, 0.3, 0.9, M.black)), s * gd.w / 2, 0.15, 0, g);
      }
      addAt(shadow(box(gd.w + 2.6, 0.55, 0.8, M.black)), 0, 6.75, 0, g);
      const top = shadow(box(gd.w + 2.2, 0.4, 0.7, M.vermillion));
      top.position.set(0, 6.4, 0); g.add(top);
      addAt(shadow(box(gd.w + 0.6, 0.32, 0.5, M.vermillion)), 0, 5.4, 0, g);
      addAt(shadow(box(0.5, 0.8, 0.3, M.gold)), 0, 5.9, 0, g);
      g.position.set(gd.x, h, gd.z);
      g.rotation.y = gd.rot;
      this.scene.add(g);
      this.gates.push({ ...gd, y: h, passed: false, group: g });
    }

    // stone path slabs
    const paths = [
      [[0, 258], [0, 122], [0, 40], [30, -20], [60, -120], [60, -250], [60, -356]],
      [[0, 40], [-120, 10], [-248, -18], [-360, -60]],
      [[30, -20], [120, -30], [178, -40], [208, -92]],
    ];
    const slabGeo = new THREE.BoxGeometry(2.7, 0.22, 2.1);
    const slabMesh = new THREE.InstancedMesh(slabGeo, M.stone, 170);
    const dummy = new THREE.Object3D();
    let si = 0;
    for (const line of paths) {
      for (let k = 0; k < line.length - 1; k++) {
        const [ax, az] = line[k], [bx, bz] = line[k + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.floor(len / 2.3);
        for (let i = 0; i <= n && si < 170; i++) {
          const t = i / Math.max(n, 1);
          const x = lerp(ax, bx, t) + (Math.random() - 0.5) * 0.7;
          const z = lerp(az, bz, t) + (Math.random() - 0.5) * 0.7;
          const h = terrainH(x, z);
          if (h < WATER_Y) continue;
          dummy.position.set(x, h + 0.05, z);
          dummy.rotation.set(0, Math.atan2(bx - ax, bz - az) + (Math.random() - 0.5) * 0.3, 0);
          dummy.scale.setScalar(0.85 + Math.random() * 0.3);
          dummy.updateMatrix();
          slabMesh.setMatrixAt(si++, dummy.matrix);
        }
      }
    }
    slabMesh.count = si;
    slabMesh.receiveShadow = true;
    this.scene.add(slabMesh);

    // grand staircase
    const stairG = new THREE.Group();
    const rise = (STAIR.top - this.stairBaseY) / STAIR.steps;
    const depth = (STAIR.z0 - STAIR.z1) / STAIR.steps;
    for (let i = 0; i < STAIR.steps; i++) {
      const step = shadow(box(STAIR.w, rise + 0.3, depth + 0.12, i % 2 ? M.stone : M.stoneDark));
      step.position.set(STAIR.x, this.stairBaseY + rise * (i + 0.5) - 0.15, STAIR.z0 - depth * (i + 0.5));
      stairG.add(step);
    }
    for (const s of [-1, 1]) {
      const rail = shadow(box(0.7, 1.1, STAIR.z0 - STAIR.z1 + 2, M.stoneDark));
      rail.position.set(STAIR.x + s * (STAIR.w / 2 + 0.5), this.stairBaseY + (STAIR.top - this.stairBaseY) / 2 + 0.4, (STAIR.z0 + STAIR.z1) / 2);
      rail.rotation.x = Math.atan2(STAIR.top - this.stairBaseY, STAIR.z0 - STAIR.z1);
      stairG.add(rail);
    }
    this.scene.add(stairG);

    // shrine plateau & building
    const sh = new THREE.Group();
    addAt(shadow(box(30, 1.2, 24, M.stone)), 0, 0.4, 0, sh);
    addAt(shadow(box(18, 0.7, 13, M.wood)), 0, 1.3, -2, sh);
    for (const sx of [-7.5, -2.5, 2.5, 7.5]) {
      for (const sz of [-7, 3]) {
        addAt(shadow(cyl(0.34, 0.4, 4.4, M.vermillion)), sx, 3.8, sz, sh);
      }
    }
    addAt(shadow(box(19.5, 0.5, 14.5, M.black)), 0, 6.1, -2, sh);
    const roof = shadow(box(21, 0.9, 16, M.roof));
    roof.position.set(0, 6.7, -2); sh.add(roof);
    for (const s of [-1, 1]) {
      const eave = shadow(box(21.6, 0.35, 2.2, M.roof));
      eave.position.set(0, 6.9, -2 + s * 8.2); eave.rotation.x = s * 0.22; sh.add(eave);
      const eave2 = shadow(box(2.2, 0.35, 16.6, M.roof));
      eave2.position.set(s * 10.8, 6.9, -2); eave2.rotation.z = -s * 0.22; sh.add(eave2);
    }
    addAt(shadow(box(1.2, 1.1, 1.2, M.gold)), 0, 7.6, -2, sh);
    // altar
    addAt(shadow(box(2.4, 1.4, 2.4, M.darkWood)), 0, 1.9, 6.5, sh);
    addAt(shadow(cyl(0.5, 0.7, 0.5, M.gold)), 0, 2.8, 6.5, sh);
    sh.position.set(SHRINE.x, SHRINE.y, SHRINE.z - 16);
    this.scene.add(sh);
    this.shrineGroup = sh;

    // pavilion on lake
    const pv = new THREE.Group();
    addAt(shadow(cyl(7.5, 8, 1.1, M.stone, 6)), 0, -0.4, 0, pv);
    addAt(shadow(cyl(7.2, 7.2, 0.25, M.wood, 6)), 0, 0.25, 0, pv);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      addAt(shadow(cyl(0.26, 0.3, 3.6, M.vermillion)), Math.cos(a) * 6, 2.1, Math.sin(a) * 6, pv);
      const a2 = ((i + 1) / 6) * Math.PI * 2 + Math.PI / 6;
      const rail = shadow(box(0.16, 0.9, 6.2, M.wood));
      rail.position.set((Math.cos(a) + Math.cos(a2)) * 3, 0.85, (Math.sin(a) + Math.sin(a2)) * 3);
      rail.rotation.y = -Math.atan2(Math.sin(a2) - Math.sin(a), Math.cos(a2) - Math.cos(a)) + Math.PI / 2;
      if (i !== 4) pv.add(rail);
    }
    addAt(shadow(new THREE.Mesh(new THREE.ConeGeometry(8.8, 2.8, 6), M.roof)), 0, 5.2, 0, pv);
    addAt(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), M.gold)), 0, 6.8, 0, pv);
    pv.position.set(PAV.x, PAV.y, PAV.z);
    this.scene.add(pv);

    // dock
    const dockG = new THREE.Group();
    const dl = Math.hypot(DOCK.bx - DOCK.ax, DOCK.bz - DOCK.az);
    const dn = Math.floor(dl / 1.15);
    const dAng = Math.atan2(DOCK.bx - DOCK.ax, DOCK.bz - DOCK.az);
    for (let i = 0; i <= dn; i++) {
      const t = i / dn;
      const x = lerp(DOCK.ax, DOCK.bx, t), z = lerp(DOCK.az, DOCK.bz, t);
      const plank = shadow(box(3.6, 0.18, 1.05, i % 2 ? M.wood : M.darkWood));
      plank.position.set(x, DOCK.y, z); plank.rotation.y = dAng;
      dockG.add(plank);
      if (i % 4 === 0) {
        for (const s of [-1, 1]) {
          const post = shadow(cyl(0.14, 0.16, 3.4, M.darkWood));
          post.position.set(x + Math.cos(dAng) * s * 1.6, DOCK.y - 1.5, z - Math.sin(dAng) * s * 1.6);
          dockG.add(post);
        }
      }
    }
    this.scene.add(dockG);

    // windmill
    const wm = new THREE.Group();
    const wh = terrainH(MILL.x, MILL.z);
    addAt(shadow(cyl(1.3, 2.4, 13, M.plaster, 8)), 0, 6.5, 0, wm);
    addAt(shadow(new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.4, 8), M.roof)), 0, 14, 0, wm);
    this.blades = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const b = shadow(box(0.6, 7.5, 0.16, M.wood));
      b.position.y = 4;
      const arm = new THREE.Group();
      arm.add(b);
      arm.rotation.z = (i / 4) * Math.PI * 2;
      this.blades.add(arm);
    }
    addAt(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), M.darkWood)), 0, 0, 0, this.blades);
    this.blades.position.set(0, 12.4, 1.9);
    wm.add(this.blades);
    wm.position.set(MILL.x, wh, MILL.z);
    this.scene.add(wm);

    // prayer flags near stair top
    this.flags = [];
    const flagCols = [0x3f8fd9, 0xf5ead1, 0xd94f30, 0x37d39a, 0xf2b544];
    const p1 = new THREE.Vector3(STAIR.x - 7, STAIR.top + 3.4, STAIR.z1 - 2);
    const p2 = new THREE.Vector3(STAIR.x + 7, STAIR.top + 3.4, STAIR.z1 - 6);
    for (const p of [p1, p2]) addAt(shadow(cyl(0.1, 0.14, 4.2, M.darkWood)), p.x, p.y - 1.6, p.z);
    for (let i = 0; i < 5; i++) {
      const geo = new THREE.PlaneGeometry(1.1, 0.7, 6, 1);
      const mat = new THREE.MeshStandardMaterial({ color: flagCols[i], side: THREE.DoubleSide, roughness: 0.8 });
      const f = new THREE.Mesh(geo, mat);
      const t = (i + 0.5) / 5;
      f.position.lerpVectors(p1, p2, t);
      f.position.y -= 0.4 + Math.sin(t * Math.PI) * 0.5;
      f.userData.base = f.position.clone();
      f.userData.phase = i * 1.3;
      this.scene.add(f);
      this.flags.push(f);
    }

    // light shafts in sakura grove (additive planes)
    const shaftMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.shafts = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(7, 40), shaftMat.clone());
      s.position.set(SAKURA.x + 60 + i * 45, 22, SAKURA.z - 20 + i * 30);
      s.rotation.set(0.3, 0.6 + i * 0.2, 0.5);
      this.scene.add(s);
      this.shafts.push(s);
    }
  }

  // ---------- interactables ----------
  _buildInteractables() {
    const orbGeo = new THREE.IcosahedronGeometry(0.42, 1);
    const orbMat = new THREE.MeshStandardMaterial({ color: 0x9fffe0, emissive: 0x37d39a, emissiveIntensity: 1.6, roughness: 0.2, metalness: 0.1 });
    const glowTex = this._glowTexture('#eafff5', '#37d39a');
    const orbSpots = [
      [0, 200], [0, 80], [40, -40], [60, -160], [60, -300],
      [60, -368], [60, -380], [60, -392], [60, -404],
      [52, -452], [68, -452],
      [-200, -40], [-300, -90], [-380, -30], [-330, 40], [-420, -120],
      [240, -120], [280, -155], [330, -200], [360, -170],
      [-80, 300], [60, 330], [-380, 380], [-460, 440],
      [560, 340], [660, 420],
    ];
    this.orbs = orbSpots.map(([x, z], i) => {
      const { y } = this.getHeightAt(x, z);
      const g = new THREE.Group();
      const core = new THREE.Mesh(orbGeo, orbMat.clone());
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
      glow.scale.set(2.6, 2.6, 1);
      g.add(core, glow);
      g.position.set(x, Math.max(y, WATER_Y) + 1.7, z);
      this.scene.add(g);
      return { x, z, baseY: g.position.y, taken: false, group: g, core, glow, phase: i * 0.7 };
    });

    const lanternSpots = [
      [5, 122], [-5, 122], [55, -356], [65, -356], [55, -388],
      [65, -388], [50, -458], [70, -458], [330, -194], [-252, -16],
    ];
    const lGlowTex = this._glowTexture('#fff2cc', '#f2b544');
    this.lanterns = lanternSpots.map(([x, z]) => {
      const { y } = this.getHeightAt(x, z);
      const g = new THREE.Group();
      const add = (m, yy) => { m.position.y = yy; m.castShadow = true; g.add(m); return m; };
      add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.3, 1.1), this.M.stoneDark), 0.15);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.2, 8), this.M.stone), 0.9);
      const lightBoxMat = new THREE.MeshStandardMaterial({ color: 0xf5ead1, emissive: 0xf2b544, emissiveIntensity: 0.05, roughness: 0.6 });
      add(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 0.72), lightBoxMat), 1.8);
      add(new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.5, 4), this.M.stoneDark), 2.35);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), this.M.stone), 2.66);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: lGlowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      glow.scale.set(4.5, 4.5, 1);
      glow.position.y = 1.8;
      g.add(glow);
      g.position.set(x, y, z);
      this.scene.add(g);
      return { x, z, y, lit: false, group: g, mat: lightBoxMat, glow, phase: Math.random() * 7 };
    });

    // summit altar orb
    const altarPos = new THREE.Vector3(SHRINE.x, SHRINE.y + 3.4, SHRINE.z - 16 + 6.5);
    const altar = new THREE.Group();
    const aCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xf2b544, emissiveIntensity: 1.8, roughness: 0.2, metalness: 0.3 }));
    const aGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._glowTexture('#fff8e0', '#f2b544'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.95 }));
    aGlow.scale.set(5, 5, 1);
    altar.add(aCore, aGlow);
    altar.position.copy(altarPos);
    this.scene.add(altar);
    this.altar = { pos: altarPos, done: false, group: altar, core: aCore, glow: aGlow };

    // real point lights only for the two nearest lit lanterns (perf)
    this.lanternLights = [0, 1].map(() => {
      const l = new THREE.PointLight(0xffb347, 0, 22, 2);
      this.scene.add(l);
      return l;
    });
  }

  // ---------- particles & fauna ----------
  _buildParticles() {
    const petalTex = this._glowTexture('#ffd7e8', '#ff9ec4');
    const N = 520;
    const pos = new Float32Array(N * 3);
    this.petalData = [];
    for (let i = 0; i < N; i++) {
      const x = SAKURA.x + (Math.random() * 2 - 1) * 360;
      const z = SAKURA.z + (Math.random() * 2 - 1) * 360;
      const y = terrainH(x, z) + 2 + Math.random() * 16;
      pos.set([x, y, z], i * 3);
      this.petalData.push({ vy: 0.6 + Math.random() * 0.9, ph: Math.random() * 7 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.petals = new THREE.Points(pGeo, new THREE.PointsMaterial({ map: petalTex, size: 0.5, transparent: true, depthWrite: false, opacity: 0.9, color: 0xffc4dd }));
    this.scene.add(this.petals);

    // fireflies (shader blink)
    const FN = 160;
    const fpos = new Float32Array(FN * 3);
    const fphase = new Float32Array(FN);
    this.fireflyAnchors = [];
    for (let i = 0; i < FN; i++) {
      const anchor = this.lanterns[i % this.lanterns.length];
      const x = anchor.x + (Math.random() * 2 - 1) * 7;
      const z = anchor.z + (Math.random() * 2 - 1) * 7;
      const y = anchor.y + 1 + Math.random() * 3;
      fpos.set([x, y, z], i * 3);
      fphase[i] = Math.random() * 7;
      this.fireflyAnchors.push({ x, y, z });
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
    fGeo.setAttribute('phase', new THREE.BufferAttribute(fphase, 1));
    this.fireflyUni = { time: { value: 0 }, night: { value: 0.12 }, map: { value: this._glowTexture('#fff8d8', '#ffd97a') } };
    this.fireflies = new THREE.Points(fGeo, new THREE.ShaderMaterial({
      uniforms: this.fireflyUni,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float phase; uniform float time, night; varying float vA;
        void main(){
          vec3 p = position;
          p.x += sin(time*0.7 + phase)*1.2; p.y += sin(time*0.9 + phase*2.0)*0.6; p.z += cos(time*0.6 + phase)*1.2;
          vA = (0.35 + 0.65*pow(0.5+0.5*sin(time*2.2 + phase*5.0), 2.0)) * (0.25 + night*0.9);
          vec4 mv = modelViewMatrix * vec4(p,1.0);
          gl_PointSize = 90.0 / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map; varying float vA;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(1.0,0.85,0.45, t.a*vA); }`,
    }));
    this.scene.add(this.fireflies);

    // gold motes near player
    const MN = 200;
    const mpos = new Float32Array(MN * 3);
    for (let i = 0; i < MN; i++) mpos.set([(Math.random() * 2 - 1) * 40, Math.random() * 14, (Math.random() * 2 - 1) * 40], i * 3);
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mpos, 3));
    this.motes = new THREE.Points(mGeo, new THREE.PointsMaterial({ map: this._glowTexture('#fff8e0', '#f2b544'), size: 0.28, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5, color: 0xf2b544 }));
    this.scene.add(this.motes);

    // burst pool
    const BN = 420;
    this.burstPos = new Float32Array(BN * 3);
    this.burstCol = new Float32Array(BN * 3);
    this.burstVel = new Float32Array(BN * 3);
    this.burstLife = new Float32Array(BN);
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(this.burstPos, 3));
    bGeo.setAttribute('color', new THREE.BufferAttribute(this.burstCol, 3));
    this.burstPoints = new THREE.Points(bGeo, new THREE.PointsMaterial({ size: 0.4, map: this._glowTexture('#ffffff', '#ffffff'), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.burstPoints.frustumCulled = false;
    this.scene.add(this.burstPoints);
    this.burstCursor = 0;

    // birds
    this.birds = [];
    const wingGeo = new THREE.PlaneGeometry(1.4, 0.4);
    wingGeo.translate(0.7, 0, 0);
    const birdMat = new THREE.MeshBasicMaterial({ color: 0x2a2a35, side: THREE.DoubleSide });
    for (let i = 0; i < 9; i++) {
      const b = new THREE.Group();
      const wl = new THREE.Mesh(wingGeo, birdMat);
      const wr = new THREE.Mesh(wingGeo, birdMat);
      wr.rotation.y = Math.PI;
      b.add(wl, wr);
      b.userData = { a: Math.random() * 7, r: 60 + Math.random() * 140, h: 55 + Math.random() * 45, sp: 0.12 + Math.random() * 0.12, cx: (Math.random() * 2 - 1) * 300, cz: (Math.random() * 2 - 1) * 300, wl, wr, ph: Math.random() * 7 };
      this.scene.add(b);
      this.birds.push(b);
    }

    // butterflies
    this.butterflies = [];
    const bfGeo = new THREE.PlaneGeometry(0.4, 0.3);
    bfGeo.translate(0.2, 0, 0);
    const bfCols = [0xff9ec4, 0xf2b544, 0x7fd7e8, 0xb98aff];
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: bfCols[i % 4], side: THREE.DoubleSide });
      const b = new THREE.Group();
      const wl = new THREE.Mesh(bfGeo, mat);
      const wr = new THREE.Mesh(bfGeo, mat);
      wr.rotation.y = Math.PI;
      b.add(wl, wr);
      const x = SPAWN.x + (Math.random() * 2 - 1) * 220, z = SPAWN.z + (Math.random() * 2 - 1) * 220;
      b.userData = { x, z, y: terrainH(x, z) + 1.2 + Math.random(), ph: Math.random() * 7, wl, wr, t: Math.random() * 100 };
      this.scene.add(b);
      this.butterflies.push(b);
    }
  }

  burst(p, colorHex, n = 40, power = 5) {
    const c = new THREE.Color(colorHex);
    for (let i = 0; i < n; i++) {
      const k = this.burstCursor;
      this.burstCursor = (this.burstCursor + 1) % this.burstLife.length;
      this.burstPos.set([p.x, p.y, p.z], k * 3);
      const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1);
      const v = power * (0.4 + Math.random() * 0.8);
      this.burstVel.set([Math.sin(ph) * Math.cos(th) * v, Math.cos(ph) * v * 0.9 + 2, Math.sin(ph) * Math.sin(th) * v], k * 3);
      this.burstCol.set([c.r, c.g, c.b], k * 3);
      this.burstLife[k] = 1;
    }
  }

  fireworks(p) {
    const cols = [0xf2b544, 0xff9ec4, 0x37d39a, 0x7fd7e8, 0xff6f61];
    for (let i = 0; i < 5; i++) {
      setTimeout(() => {
        const off = new THREE.Vector3((Math.random() * 2 - 1) * 10, 8 + Math.random() * 10, (Math.random() * 2 - 1) * 10);
        this.burst(p.clone().add(off), cols[i % cols.length], 70, 9);
      }, i * 350);
    }
  }

  // ---------- time presets ----------
  setTimePreset(key, instant = false) {
    if (!TIME_PRESETS[key]) return;
    this.from = this._currentPreset();
    this.to = TIME_PRESETS[key];
    this.presetKey = key;
    this.blend = instant ? 1 : 0;
    if (instant) this._applyPreset(this.to, 1);
  }

  _currentPreset() {
    const snap = {};
    const cur = this._live || this.to;
    for (const k of Object.keys(this.to)) snap[k] = Array.isArray(cur[k]) ? [...cur[k]] : cur[k];
    return snap;
  }

  _applyPreset(p, t) {
    const f = this.from;
    const mixC = (a, b) => this._tmpC.setHex(a).lerp(new THREE.Color(b), t).getHex();
    const mixN = (a, b) => lerp(a, b, t);
    const live = {
      top: mixC(f.top, p.top), mid: mixC(f.mid, p.mid), bot: mixC(f.bot, p.bot), sun: mixC(f.sun, p.sun),
      fog: mixC(f.fog, p.fog), fogD: mixN(f.fogD, p.fogD), dirI: mixN(f.dirI, p.dirI),
      hemiS: mixC(f.hemiS, p.hemiS), hemiG: mixC(f.hemiG, p.hemiG), hemiI: mixN(f.hemiI, p.hemiI),
      night: mixN(f.night, p.night), cloud: mixN(f.cloud, p.cloud), exp: mixN(f.exp, p.exp),
      sunDir: f.sunDir.map((v, i) => lerp(v, p.sunDir[i], t)),
    };
    this._live = live;
    this.skyUni.top.value.setHex(live.top);
    this.skyUni.mid.value.setHex(live.mid);
    this.skyUni.bot.value.setHex(live.bot);
    this.skyUni.sunColor.value.setHex(live.sun);
    this.skyUni.night.value = live.night;
    const sd = new THREE.Vector3(...live.sunDir).normalize();
    this.skyUni.sunDir.value.copy(sd);
    this.sunSprite.position.copy(sd).multiplyScalar(2300);
    this.sunSprite.material.color.setHex(live.sun);
    this.sun.color.setHex(live.sun);
    this.sun.intensity = live.dirI;
    this.hemi.color.setHex(live.hemiS);
    this.hemi.groundColor.setHex(live.hemiG);
    this.hemi.intensity = live.hemiI;
    this.fill.intensity = 0.35 * (1 - live.night * 0.7);
    this.scene.fog.color.setHex(live.fog);
    this.scene.fog.density = live.fogD;
    this.renderer.toneMappingExposure = live.exp;
    this.waterUni.sunDir.value.copy(sd);
    this.waterUni.sunColor.value.setHex(live.sun);
    this.waterUni.skyTop.value.setHex(live.top);
    this.waterUni.skyBot.value.setHex(live.bot);
    this.waterUni.night.value = live.night;
    this.fireflyUni.night.value = live.night;
    for (const c of this.clouds) {
      c.material.opacity = live.cloud * 0.55;
      c.material.color.setHex(live.night > 0.5 ? 0x8a93c9 : 0xffffff).lerp(new THREE.Color(live.bot), 0.3);
    }
    for (const s of this.shafts) s.material.opacity = 0.05 * (1 - live.night);
    this.nightFactor = live.night;
  }

  setQuality(q) {
    this.quality = q;
    const ratio = q === 'low' ? 1 : q === 'mid' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 1.75);
    this.renderer.setPixelRatio(ratio);
    this.sun.castShadow = q !== 'low';
    this.sun.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.grass.visible = q !== 'low';
    this.petals.visible = q !== 'low';
  }

  // ---------- minimap ----------
  renderMinimapBase(canvas) {
    const S = canvas.width;
    const g = canvas.getContext('2d');
    const img = g.createImageData(S, S);
    const c = new THREE.Color();
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const x = (i / S - 0.5) * 3000, z = (j / S - 0.5) * 3000;
        const h = terrainH(x, z);
        const b = this.biomeAt(x, z);
        if (h < WATER_Y && dist2(x, z, LAKE.x, LAKE.z) < LAKE.r) c.setHex(0x2f7f9f);
        else if (b === '雪岭') c.setHex(0xeef3fb);
        else if (b === '流沙丘') c.setHex(0xe0c070);
        else if (b === '樱花谷') c.setHex(0xd98fb0);
        else if (b === '金秋林') c.setHex(0xc98a4a);
        else if (b === '云阶神社') c.setHex(0x9a948a);
        else if (b === '花甸') c.setHex(0x7fc96f);
        else if (h > 48) c.setHex(0x8d8a92);
        else c.setHex(0x5f9f6a);
        const shade = 0.8 + clamp(h / 120, 0, 0.35);
        const k = (j * S + i) * 4;
        img.data[k] = c.r * 255 * shade; img.data[k + 1] = c.g * 255 * shade; img.data[k + 2] = c.b * 255 * shade; img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  // ---------- per-frame ----------
  update(dt, playerPos) {
    this.t += dt;
    const t = this.t;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 2.5);
      this._applyPreset(this.to, this.blend * this.blend * (3 - 2 * this.blend));
    }
    if (this.autoCycle) {
      this.cycleT += dt;
      const order = ['dawn', 'noon', 'dusk', 'night'];
      const idx = Math.floor(this.cycleT / 45) % 4;
      if (order[idx] !== this.presetKey) this.setTimePreset(order[idx]);
    }
    this.skyUni.time.value = t;
    this.waterUni.time.value = t;
    this.fireflyUni.time.value = t;
    this.sky.position.copy(playerPos);
    this.sunSprite.position.copy(this.skyUni.sunDir.value).multiplyScalar(2300).add(playerPos);

    // sun & shadow follow player
    const sd = this.skyUni.sunDir.value;
    this.sun.position.copy(playerPos).addScaledVector(sd, 700);
    this.sun.target.position.copy(playerPos);
    this.sun.target.updateMatrixWorld();

    for (const c of this.clouds) {
      c.position.x += c.userData.v * dt;
      if (c.position.x > 1700) c.position.x = -1700;
    }

    // orbs
    for (const o of this.orbs) {
      if (o.taken) continue;
      o.group.position.y = o.baseY + Math.sin(t * 1.6 + o.phase) * 0.3;
      o.core.rotation.y = t * 1.2 + o.phase;
      o.core.rotation.x = t * 0.7;
      const s = 2.4 + Math.sin(t * 2.4 + o.phase) * 0.4;
      o.glow.scale.set(s, s, 1);
    }
    // altar
    if (!this.altar.done) {
      this.altar.core.rotation.y = t * 0.8;
      this.altar.group.position.y = this.altar.pos.y + Math.sin(t * 1.2) * 0.25;
      const s = 4.6 + Math.sin(t * 2) * 0.6;
      this.altar.glow.scale.set(s, s, 1);
    }
    // lanterns flicker + nearest lights
    const lit = this.lanterns.filter((l) => l.lit);
    for (const l of lit) {
      const fl = 1.4 + Math.sin(t * 7 + l.phase) * 0.2 + Math.sin(t * 13 + l.phase * 2) * 0.1;
      l.mat.emissiveIntensity = fl;
      l.glow.material.opacity = 0.55 + Math.sin(t * 5 + l.phase) * 0.12;
    }
    lit.sort((a, b) => dist2(a.x, a.z, playerPos.x, playerPos.z) - dist2(b.x, b.z, playerPos.x, playerPos.z));
    this.lanternLights.forEach((L, i) => {
      const l = lit[i];
      if (l && dist2(l.x, l.z, playerPos.x, playerPos.z) < 60) {
        L.position.set(l.x, l.y + 2, l.z);
        L.intensity = 14 + Math.sin(t * 6 + l.phase) * 2;
      } else L.intensity = 0;
    });

    // petals
    {
      const near = dist2(playerPos.x, playerPos.z, SAKURA.x, SAKURA.z) < 560 && this.quality !== 'low';
      this.petals.visible = near;
      if (near) {
        const pp = this.petals.geometry.attributes.position;
        for (let i = 0; i < this.petalData.length; i++) {
          const d = this.petalData[i];
          let y = pp.getY(i) - d.vy * dt;
          let x = pp.getX(i) + Math.sin(t * 0.8 + d.ph) * dt * 1.4 + dt * 0.8;
          let z = pp.getZ(i) + Math.cos(t * 0.6 + d.ph) * dt * 0.9;
          const gh = terrainH(x, z);
          if (y < gh + 0.2) { y = gh + 12 + Math.random() * 8; x = SAKURA.x + (Math.random() * 2 - 1) * 360; z = SAKURA.z + (Math.random() * 2 - 1) * 360; }
          pp.setXYZ(i, x, y, z);
        }
        pp.needsUpdate = true;
      }
    }

    // motes follow player
    const mp = this.motes.geometry.attributes.position;
    for (let i = 0; i < mp.count; i++) {
      let x = mp.getX(i), y = mp.getY(i), z = mp.getZ(i);
      x += Math.sin(t * 0.5 + i) * dt * 0.4;
      y += dt * 0.25;
      if (y > 15) y = 0.5;
      if (Math.abs(x - playerPos.x) > 42) x = playerPos.x + (Math.random() * 2 - 1) * 40;
      if (Math.abs(z - playerPos.z) > 42) z = playerPos.z + (Math.random() * 2 - 1) * 40;
      mp.setXYZ(i, x, y, z);
    }
    mp.needsUpdate = true;
    this.motes.position.y = playerPos.y;

    // bursts
    let anyB = false;
    for (let k = 0; k < this.burstLife.length; k++) {
      if (this.burstLife[k] <= 0) continue;
      anyB = true;
      this.burstLife[k] -= dt * 0.9;
      const k3 = k * 3;
      this.burstVel[k3 + 1] -= 9 * dt;
      this.burstPos[k3] += this.burstVel[k3] * dt;
      this.burstPos[k3 + 1] += this.burstVel[k3 + 1] * dt;
      this.burstPos[k3 + 2] += this.burstVel[k3 + 2] * dt;
      const f = Math.max(this.burstLife[k], 0);
      this.burstCol[k3] *= 0.985; this.burstCol[k3 + 1] *= 0.985; this.burstCol[k3 + 2] *= 0.985;
      if (f <= 0) this.burstCol[k3] = this.burstCol[k3 + 1] = this.burstCol[k3 + 2] = 0;
    }
    if (anyB) {
      this.burstPoints.geometry.attributes.position.needsUpdate = true;
      this.burstPoints.geometry.attributes.color.needsUpdate = true;
    }

    // birds
    for (const b of this.birds) {
      const u = b.userData;
      u.a += u.sp * dt;
      b.position.set(u.cx + Math.cos(u.a) * u.r, u.h + Math.sin(t * 0.5 + u.ph) * 3, u.cz + Math.sin(u.a) * u.r);
      b.rotation.y = -u.a;
      const flap = Math.sin(t * 7 + u.ph) * 0.6;
      u.wl.rotation.z = flap; u.wr.rotation.z = -flap;
    }
    // butterflies
    for (const b of this.butterflies) {
      const u = b.userData;
      u.t += dt;
      u.x += Math.sin(u.t * 0.7 + u.ph) * dt * 1.6;
      u.z += Math.cos(u.t * 0.5 + u.ph) * dt * 1.6;
      const gh = terrainH(u.x, u.z);
      u.y = damp(u.y, gh + 1.3 + Math.sin(u.t * 1.3) * 0.5, 2, dt);
      b.position.set(u.x, u.y, u.z);
      b.rotation.y = u.t * 0.7 + u.ph;
      const flap = Math.sin(t * 14 + u.ph) * 0.9;
      u.wl.rotation.z = flap; u.wr.rotation.z = -flap;
    }
    // koi
    for (const k of this.koi) {
      const u = k.userData;
      u.a += u.sp * dt;
      k.position.set(u.cx + Math.cos(u.a) * u.r, WATER_Y - 0.7 + Math.sin(t + u.a) * 0.15, u.cz + Math.sin(u.a) * u.r * 0.7);
      k.rotation.y = -u.a + Math.PI / 2;
      k.rotation.z = Math.sin(t * 4 + u.a) * 0.15;
    }
    // windmill & flags
    this.blades.rotation.z += dt * 0.7;
    for (const f of this.flags) {
      const pa = f.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i);
        pa.setZ(i, Math.sin(t * 3 + f.userData.phase + x * 2.5) * 0.12 * (x + 0.55));
      }
      pa.needsUpdate = true;
      f.geometry.computeVertexNormals();
    }
  }

  pushOutOfTrees(p) {
    const cx = (p.x / 24) | 0, cz = (p.z / 24) | 0;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = this.treeGrid.get(`${cx + i},${cz + j}`);
        if (!cell) continue;
        for (const tr of cell) {
          const d = Math.hypot(p.x - tr.x, p.z - tr.z);
          const min = tr.r + 0.5;
          if (d < min && d > 0.001) {
            const push = (min - d) / d;
            p.x += (p.x - tr.x) * push;
            p.z += (p.z - tr.z) * push;
          }
        }
      }
    }
  }

  resetInteractables() {
    for (const o of this.orbs) {
      o.taken = false; o.group.visible = true;
    }
    for (const l of this.lanterns) {
      l.lit = false; l.mat.emissiveIntensity = 0.05; l.glow.material.opacity = 0;
    }
    for (const g of this.gates) g.passed = false;
    this.altar.done = false;
    this.altar.group.visible = true;
  }
}