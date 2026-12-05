import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG } from './config.js';
import { Sound } from './audio.js';
import { buildWorld, buildSky, buildFireflies, groundAt, blocked, colliders, rng, ISLANDS, PLAZA, START, glowTexture } from './world.js';
import { toon, outline, outlineAll, shared, INK } from './style.js';

const TOTAL = CONFIG.idade;
const $ = (id) => document.getElementById(id);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOutBack = (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
const isPortrait = () => innerWidth < innerHeight;
const R = rng(2026);

const sound = new Sound();
const songBytes = fetch(CONFIG.musica).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);

// ------------------------------------------------------------------ render
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let quality = 2;
const prFor = (q) => Math.min(window.devicePixelRatio || 1, [1, 1.5, 1.75][q]);
renderer.setPixelRatio(prFor(quality));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#e7a3c2', 60, 190);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 900);

const hemi = new THREE.HemisphereLight('#c7b4ff', '#ffb39a', 1.05);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffe2c4', 1.9);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const SUN_OFFSET = V3(-10, 18, 9);

const cakeLight = new THREE.PointLight('#ffc874', 0, 9, 2);
scene.add(cakeLight);

// bloom precisa de render target HDR; sem suporte, desenha direto
const canHDR = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
let useComposer = canHDR;
if (!canHDR) {
  quality = 1;
  renderer.setPixelRatio(prFor(1));
}
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: canHDR ? 4 : 0 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(prFor(quality));
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.7, 0.5, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ------------------------------------------------------------------ mundo
const { sway } = buildWorld(scene);
const { clouds } = buildSky(scene);
const fireflyMat = buildFireflies(scene);

// ------------------------------------------------------------------ partículas
class Particles {
  constructor(max) {
    this.max = max;
    this.i = 0;
    const f = (n) => new Float32Array(max * n);
    Object.assign(this, { pos: f(3), col: f(3), size: f(1), alpha: f(1), vel: f(3), life: f(1), maxLife: f(1), grav: f(1), drag: f(1), base: f(1) });
    const g = new THREE.BufferGeometry();
    const attr = (a, n) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attr(this.pos, 3));
    g.setAttribute('pcolor', attr(this.col, 3));
    g.setAttribute('psize', attr(this.size, 1));
    g.setAttribute('palpha', attr(this.alpha, 1));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 400 } },
      vertexShader: `
        attribute vec3 pcolor; attribute float psize; attribute float palpha;
        uniform float uScale; varying vec3 vC; varying float vA;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
          vC = pcolor; vA = palpha;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = 1.0 - smoothstep(0.0, 0.5, d);
          gl_FragColor = vec4(vC * a * a * vA, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  spawn(p, v, color, size, life, grav = 0, drag = 0) {
    const i = this.i;
    this.i = (i + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.size[i] = this.base[i] = size;
    this.alpha[i] = 1;
    this.life[i] = this.maxLife[i] = life;
    this.grav[i] = grav;
    this.drag[i] = drag;
  }
  update(dt) {
    const { pos, vel, life, maxLife, alpha, size, base, grav, drag } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        alpha[i] = 0;
        size[i] = 0;
        continue;
      }
      const k = i * 3;
      vel[k + 1] -= grav[i] * dt;
      const damp = Math.max(0, 1 - drag[i] * dt);
      vel[k] *= damp;
      vel[k + 1] *= damp;
      vel[k + 2] *= damp;
      pos[k] += vel[k] * dt;
      pos[k + 1] += vel[k + 1] * dt;
      pos[k + 2] += vel[k + 2] * dt;
      const t = life[i] / maxLife[i];
      alpha[i] = t < 0.35 ? t / 0.35 : 1;
      size[i] = base[i] * (0.5 + 0.5 * t);
    }
    for (const n of ['position', 'pcolor', 'psize', 'palpha']) this.geo.attributes[n].needsUpdate = true;
  }
}
const fx = new Particles(2600);
const tmpV = new THREE.Vector3();
const randUnit = () => {
  const u = R() * 2 - 1;
  const a = R() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return V3(Math.cos(a) * s, u, Math.sin(a) * s);
};
function burst(p, colors, n = 24, speed = 3, size = 0.35, life = 0.9) {
  for (let k = 0; k < n; k++) {
    const v = randUnit().multiplyScalar(speed * (0.4 + R() * 0.8));
    v.y += speed * 0.4;
    fx.spawn(p, v, colors[k % colors.length], size * (0.6 + R() * 0.8), life * (0.6 + R() * 0.7), 3, 1.5);
  }
}

// ------------------------------------------------------------------ personagem
function makePlayer() {
  const c = CONFIG.personagem;
  const skin = toon(c.pele, { rim: 0.45 });
  const hair = toon(c.cabelo, { rim: 0.35 });
  const dress = toon(c.vestido, { rim: 0.5 });
  const gold = toon(c.chapeu, { rim: 0.4 });
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const add = (geo, m, x, y, z, parent = body) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  add(new THREE.ConeGeometry(0.46, 0.82, 18), dress, 0, 0.63, 0);
  add(new THREE.CylinderGeometry(0.17, 0.25, 0.42, 16), dress, 0, 1.08, 0);
  const belt = add(new THREE.TorusGeometry(0.235, 0.04, 8, 24), gold, 0, 0.9, 0);
  belt.rotation.x = Math.PI / 2;
  const head = add(new THREE.SphereGeometry(0.34, 28, 20), skin, 0, 1.56, 0);
  const cap = add(new THREE.SphereGeometry(0.37, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.6), hair, 0, 1.58, -0.01);
  cap.rotation.x = -0.5;
  const back = add(new THREE.SphereGeometry(0.3, 20, 16), hair, 0, 1.3, -0.17);
  back.scale.set(1.12, 1.55, 0.62);
  const bun = add(new THREE.SphereGeometry(0.13, 16, 12), hair, 0.2, 1.86, -0.12);
  bun.scale.y = 0.9;
  const hat = add(new THREE.ConeGeometry(0.15, 0.44, 16), gold, -0.1, 2.0, 0.02);
  hat.rotation.z = 0.28;
  const pom = add(new THREE.SphereGeometry(0.065, 10, 8), toon('#ff8fb8'), -0.165, 2.22, 0.02);
  outlineAll(body, 0.03);
  // rosto (sem contorno)
  const eyeMat = new THREE.MeshBasicMaterial({ color: INK });
  for (const s of [-1, 1]) {
    const e = add(new THREE.SphereGeometry(0.045, 10, 8), eyeMat, s * 0.12, 1.57, 0.31);
    e.scale.y = 1.3;
    const ch = add(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff8fae', transparent: true, opacity: 0.6 }), s * 0.2, 1.47, 0.27);
    ch.scale.set(1, 0.6, 0.4);
  }
  const smile = add(new THREE.TorusGeometry(0.055, 0.014, 6, 14, Math.PI), eyeMat, 0, 1.47, 0.322);
  smile.rotation.z = Math.PI;
  // braços e pernas com pivô
  const limb = (x, y, len, r, m) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    body.add(pivot);
    const mesh = add(new THREE.CapsuleGeometry(r, len, 4, 10), m, 0, -len / 2 - r * 0.5, 0, pivot);
    outline(mesh, 0.025);
    return pivot;
  };
  const armL = limb(-0.25, 1.22, 0.34, 0.065, skin);
  const armR = limb(0.25, 1.22, 0.34, 0.065, skin);
  armL.rotation.z = -0.18;
  armR.rotation.z = 0.18;
  const legL = limb(-0.12, 0.42, 0.24, 0.075, skin);
  const legR = limb(0.12, 0.42, 0.24, 0.075, skin);
  // sombra de contato
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.45, 20),
    new THREE.MeshBasicMaterial({ color: '#3a2146', transparent: true, opacity: 0.25, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.03;
  root.add(blob);
  return { root, body, armL, armR, legL, legR, head };
}
const player = makePlayer();
scene.add(player.root);
const P = {
  pos: V3(START.x, groundAt(START.x, START.z), START.z),
  yaw: Math.PI,
  speed: 0,
  phase: 0,
  moved: 0,
};
player.root.position.copy(P.pos);

// ------------------------------------------------------------------ velas
const CANDLE_COLORS = ['#f7a8c4', '#c9b3f5', '#9fe0c0', '#ffe08a', '#ffc2a8', '#a8d8f7'];
const waxGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.75, 16);
const ringGeo = new THREE.TorusGeometry(0.152, 0.028, 6, 20);
const wickGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.12, 5);
const flameGeo = new THREE.SphereGeometry(0.09, 12, 10);
const wickMat = new THREE.MeshBasicMaterial({ color: INK });
const flameMat = new THREE.MeshBasicMaterial({ color: hdr('#ffb347', 5) });
const coreMat = new THREE.MeshBasicMaterial({ color: hdr('#fff3c4', 7) });
const ringMat = toon('#fff6e0', { rim: 0.3 });
const beamMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  uniforms: { uTime: shared.time, uColor: { value: new THREE.Color('#ffd27a') } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
    void main(){
      float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2) * 0.55 * (0.8 + 0.2 * sin(uTime * 3.0 + vUv.y * 8.0));
      gl_FragColor = vec4(uColor * a, 1.0);
      #include <colorspace_fragment>
    }`,
});
const beamGeo = new THREE.CylinderGeometry(0.32, 0.32, 8, 16, 1, true);
beamGeo.translate(0, 4, 0);

function makeCandle(color) {
  const holder = new THREE.Group();
  const wax = new THREE.Mesh(waxGeo, toon(color, { rim: 0.55 }));
  wax.position.y = 0.375;
  wax.castShadow = true;
  holder.add(wax);
  outline(wax, 0.03);
  for (const y of [0.22, 0.5]) {
    const r = new THREE.Mesh(ringGeo, ringMat);
    r.rotation.x = Math.PI / 2;
    r.position.y = y;
    holder.add(r);
  }
  const wick = new THREE.Mesh(wickGeo, wickMat);
  wick.position.y = 0.8;
  holder.add(wick);
  const flame = new THREE.Group();
  flame.position.y = 0.94;
  const f = new THREE.Mesh(flameGeo, flameMat);
  f.scale.set(1, 1.9, 1);
  const core = new THREE.Mesh(flameGeo, coreMat);
  core.scale.set(0.5, 1.0, 0.5);
  core.position.y = -0.04;
  flame.add(f, core);
  holder.add(flame);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color: '#ffc36b', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(1.5);
  glow.position.y = 0.94;
  holder.add(glow);
  return { holder, flame, glow };
}

function candleSpots() {
  const RR = rng(26);
  const spots = [];
  const per = [16, 5, 5];
  per.forEach((count, i) => {
    const I = ISLANDS[i];
    let got = 0;
    for (let tries = 0; tries < 6000 && got < count; tries++) {
      const spacing = tries > 3000 ? 2.4 : i === 0 ? 3.6 : 2.8;
      const a = RR() * Math.PI * 2;
      const rr = Math.sqrt(RR()) * (I.r - 2);
      const x = I.x + Math.cos(a) * rr;
      const z = I.z + Math.sin(a) * rr;
      if (groundAt(x, z) === null || blocked(x, z, 1.0)) continue;
      if (i === 0 && Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 1.4) continue;
      if (Math.hypot(x - START.x, z - START.z) < 4) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < spacing)) continue;
      spots.push({ x, z });
      got++;
    }
  });
  return spots.slice(0, TOTAL);
}

const candles = candleSpots().map((s, i) => {
  const group = new THREE.Group();
  const h = groundAt(s.x, s.z);
  group.position.set(s.x, h, s.z);
  const c = makeCandle(CANDLE_COLORS[i % CANDLE_COLORS.length]);
  c.holder.scale.setScalar(1.3);
  group.add(c.holder);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  group.add(beam);
  scene.add(group);
  return { ...c, group, beam, x: s.x, z: s.z, h, i, collected: false, lit: true, outT: 0, home: new THREE.Vector3() };
});
const collectedOrder = [];
let count = 0;

// seta que aponta pra vela mais perto
const arrowShape = new THREE.Shape();
arrowShape.moveTo(0, 0.32);
arrowShape.lineTo(0.22, -0.12);
arrowShape.lineTo(0, -0.02);
arrowShape.lineTo(-0.22, -0.12);
arrowShape.closePath();
const arrowGeo = new THREE.ShapeGeometry(arrowShape);
arrowGeo.rotateX(-Math.PI / 2);
arrowGeo.rotateY(Math.PI);
const arrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: hdr('#ffd56b', 1.6), transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
arrow.visible = false;
scene.add(arrow);

// ------------------------------------------------------------------ balões com o nome
const balloons = [];
async function makeBalloons() {
  try {
    await Promise.race([document.fonts.load('800 120px Fraunces'), new Promise((r) => setTimeout(r, 2500))]);
  } catch (e) {}
  const letters = CONFIG.nome.toUpperCase().split('');
  const cols = ['#ff8fb8', '#ffd56b', '#c9a7ff', '#8fe0c0', '#ffb08a', '#a8d0ff', '#ff8fb8', '#ffd56b'];
  const n = letters.length;
  letters.forEach((ch, k) => {
    const g = new THREE.Group();
    const color = cols[k % cols.length];
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 18), toon(color, { rim: 0.6 }));
    ball.scale.set(1, 1.16, 1);
    ball.castShadow = true;
    outline(ball, 0.035);
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.14, 8), toon(color));
    knot.position.y = -0.67;
    knot.rotation.x = Math.PI;
    g.add(ball, knot);
    // letra
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const x = cv.getContext('2d');
    x.font = '800 96px Fraunces, Georgia, serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.lineWidth = 10;
    x.strokeStyle = '#3a2146';
    x.strokeText(ch, 64, 70);
    x.fillStyle = '#ffffff';
    x.fillText(ch, 64, 70);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.setScalar(0.75);
    sp.position.set(0, 0.02, 0.6);
    g.add(sp);
    const a = THREE.MathUtils.degToRad(200 + (140 * k) / Math.max(1, n - 1));
    const bx = Math.cos(a) * 3.3;
    const bz = Math.sin(a) * 3.3;
    const by = 4.6 + (k % 2) * 0.35;
    g.position.set(bx, by, bz);
    const anchor = V3(bx * 1.2, PLAZA.h + 0.1, bz * 1.2);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([anchor, V3(bx, by - 0.72, bz)]), new THREE.LineBasicMaterial({ color: '#fff3f6' }));
    scene.add(g, line);
    balloons.push({ g, line, base: V3(bx, by, bz), anchor, phase: k * 1.3, vy: 0, free: false });
  });
}

// ------------------------------------------------------------------ bolo
function makeCake() {
  const g = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.1, 0.12, 40), toon('#ffe6b0', { rim: 0.5 }));
  plate.position.y = 0.06;
  plate.receiveShadow = true;
  g.add(plate);
  const tiers = [
    { r: 1.7, h: 0.85, c: '#f9b8cf', drip: '#fff4f7' },
    { r: 1.25, h: 0.75, c: '#fff4f7', drip: '#f27fa3' },
    { r: 0.85, h: 0.65, c: '#f27fa3', drip: '#fff4f7' },
  ];
  const dripGeo = new THREE.SphereGeometry(0.1, 10, 8);
  const dollGeo = new THREE.SphereGeometry(0.11, 10, 8);
  let y = 0.12;
  const tops = [];
  tiers.forEach((t, ti) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r, t.h, 48), toon(t.c, { rim: 0.4 }));
    m.position.y = y + t.h / 2;
    m.castShadow = m.receiveShadow = true;
    outline(m, 0.035);
    g.add(m);
    const dm = toon(t.drip, { rim: 0.3 });
    const nd = Math.round(t.r * 16);
    for (let k = 0; k < nd; k++) {
      const a = (k / nd) * Math.PI * 2;
      const d = new THREE.Mesh(dripGeo, dm);
      const len = 1.2 + ((k * 7) % 5) * 0.35;
      d.scale.set(1, len, 0.7);
      d.position.set(Math.cos(a) * (t.r + 0.01), y + t.h - 0.06 * len, Math.sin(a) * (t.r + 0.01));
      d.lookAt(d.position.x * 3, d.position.y, d.position.z * 3);
      g.add(d);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(t.r - 0.02, 0.07, 8, 48), dm);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y + t.h;
    g.add(ring);
    if (ti === 0) {
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2;
        const d = new THREE.Mesh(dollGeo, toon('#ffd56b'));
        d.position.set(Math.cos(a) * (t.r + 0.02), y + 0.06, Math.sin(a) * (t.r + 0.02));
        g.add(d);
      }
    }
    y += t.h;
    tops.push(y);
  });
  // granulado no topo
  const spr = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.03, 0.1), new THREE.MeshBasicMaterial(), 60);
  const m4 = new THREE.Matrix4();
  const sc = ['#ffd56b', '#8fe0c0', '#c9a7ff', '#ffffff', '#ff8fb8'].map((h) => new THREE.Color(h));
  for (let k = 0; k < 60; k++) {
    const a = R() * Math.PI * 2;
    const r = Math.sqrt(R()) * 0.75;
    m4.compose(V3(Math.cos(a) * r, tops[2] + 0.02, Math.sin(a) * r), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, R() * 6, 0)), V3(1, 1, 1));
    spr.setMatrixAt(k, m4);
    spr.setColorAt(k, sc[k % sc.length]);
  }
  g.add(spr);
  // lugares das velas
  const slots = [];
  const inner = Math.min(10, TOTAL);
  for (let k = 0; k < inner; k++) {
    const a = (k / inner) * Math.PI * 2 + 0.2;
    slots.push(V3(Math.cos(a) * 0.56, tops[2], Math.sin(a) * 0.56));
  }
  const outer = TOTAL - inner;
  for (let k = 0; k < outer; k++) {
    const a = (k / outer) * Math.PI * 2;
    slots.push(V3(Math.cos(a) * 1.05, tops[1], Math.sin(a) * 1.05));
  }
  // vela da frente primeiro (ordem bonita de chegada)
  slots.sort((a, b) => b.z - a.z);
  g.position.set(PLAZA.x, PLAZA.h + 0.1, PLAZA.z);
  g.visible = false;
  g.scale.setScalar(0.001);
  scene.add(g);
  return { g, slots, top: tops[2] };
}
const cake = makeCake();
const cakeCollider = { x: PLAZA.x, z: PLAZA.z, r: 2.1, off: true };
colliders.push(cakeCollider);

// ------------------------------------------------------------------ porta-retrato
function heartGeometry(size = 1) {
  const s = new THREE.Shape();
  s.moveTo(25, 25);
  s.bezierCurveTo(25, 25, 20, 0, 0, 0);
  s.bezierCurveTo(-30, 0, -30, 35, -30, 35);
  s.bezierCurveTo(-30, 55, -10, 77, 25, 95);
  s.bezierCurveTo(60, 77, 80, 55, 80, 35);
  s.bezierCurveTo(80, 35, 80, 0, 50, 0);
  s.bezierCurveTo(35, 0, 25, 25, 25, 25);
  const g = new THREE.ExtrudeGeometry(s, { depth: 14, bevelEnabled: true, bevelSize: 5, bevelThickness: 5, bevelSegments: 3, curveSegments: 16 });
  g.center();
  g.rotateZ(Math.PI);
  g.scale(size / 100, size / 100, size / 100);
  return g;
}

function fallbackPhoto() {
  const cv = document.createElement('canvas');
  cv.width = 480;
  cv.height = 600;
  const x = cv.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, 600);
  gr.addColorStop(0, '#ffd1df');
  gr.addColorStop(1, '#c9a7ff');
  x.fillStyle = gr;
  x.fillRect(0, 0, 480, 600);
  x.fillStyle = '#3a2146';
  x.textAlign = 'center';
  x.font = '700 90px Caveat, cursive';
  x.fillText(CONFIG.nome, 240, 320);
  x.font = '120px serif';
  x.fillText('♥', 240, 460);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const frame = { g: new THREE.Group(), hearts: [] };
function buildFrame(tex) {
  const img = tex.image;
  const aspect = img && img.width ? img.width / img.height : 0.8;
  let H = 3.4;
  let W = H * aspect;
  if (W > 3.6) {
    W = 3.6;
    H = W / aspect;
  }
  const photo = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.93, 0.93, 0.93) }));
  photo.position.z = 0.06;
  frame.g.add(photo);
  const gold = toon('#f2c063', { rim: 0.7, emissive: '#7a4a10', emissiveIntensity: 0.25 });
  const b = 0.2;
  const bars = [
    [W + b * 2, b, 0, H / 2 + b / 2],
    [W + b * 2, b, 0, -H / 2 - b / 2],
    [b, H, -W / 2 - b / 2, 0],
    [b, H, W / 2 + b / 2, 0],
  ];
  for (const [w, h, x, y] of bars) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), gold);
    m.position.set(x, y, 0.02);
    m.castShadow = true;
    outline(m, 0.03);
    frame.g.add(m);
  }
  const backing = new THREE.Mesh(new THREE.BoxGeometry(W + b * 2, H + b * 2, 0.08), toon('#5b3b6b'));
  backing.position.z = -0.06;
  frame.g.add(backing);
  const hg = heartGeometry(0.55);
  const hmats = ['#ff7fa8', '#ffb3c8', '#ff5d8f'].map((c) => toon(c, { rim: 0.6, emissive: c, emissiveIntensity: 0.25 }));
  for (let k = 0; k < 9; k++) {
    const h = new THREE.Mesh(hg, hmats[k % 3]);
    outline(h, 0.03);
    h.userData.a = (k / 9) * Math.PI * 2;
    h.userData.r = Math.max(W, H) * 0.5 + 0.9 + (k % 2) * 0.35;
    h.scale.setScalar(0.7 + (k % 3) * 0.25);
    frame.g.add(h);
    frame.hearts.push(h);
  }
  frame.g.position.set(0, 4.6, -3.6);
  frame.g.scale.setScalar(0.001);
  frame.g.visible = false;
  scene.add(frame.g);
}
new THREE.TextureLoader().load(
  CONFIG.foto,
  (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    buildFrame(t);
  },
  undefined,
  () => buildFrame(fallbackPhoto())
);

// ------------------------------------------------------------------ confete e pétalas
const CONF_N = 260;
const confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), CONF_N);
const confData = [];
const confCols = ['#ffd56b', '#ff8fb8', '#c9a7ff', '#8fe0c0', '#ffffff', '#ffb08a'].map((h) => new THREE.Color(h));
for (let k = 0; k < CONF_N; k++) {
  confData.push({ p: V3((R() - 0.5) * 16, 3 + R() * 14, (R() - 0.5) * 12 - 1), r: V3(R() * 6, R() * 6, R() * 6), s: V3(R() * 4 - 2, R() * 4 - 2, R() * 4 - 2), fall: 1.1 + R() * 1.4, ph: R() * 6 });
  confetti.setColorAt(k, confCols[k % confCols.length]);
}
confetti.visible = false;
confetti.frustumCulled = false;
scene.add(confetti);

const PET_N = 150;
const petals = new THREE.InstancedMesh(new THREE.CircleGeometry(0.08, 5), new THREE.MeshBasicMaterial({ color: '#ffc7da', side: THREE.DoubleSide }), PET_N);
petals.frustumCulled = false;
const petData = [];
for (let k = 0; k < PET_N; k++) petData.push({ p: V3((R() - 0.5) * 32, R() * 9, (R() - 0.5) * 32), r: V3(R() * 6, R() * 6, R() * 6), s: R() * 3 + 1, ph: R() * 6 });
scene.add(petals);

// fumacinha das velas
const smokeMat = new THREE.SpriteMaterial({ map: glowTexture, color: '#e6dbea', transparent: true, opacity: 0.5, depthWrite: false });
const smokes = [];
function spawnSmoke(p) {
  for (let k = 0; k < 3; k++) {
    const s = new THREE.Sprite(smokeMat.clone());
    s.position.copy(p).add(V3((R() - 0.5) * 0.1, k * 0.15, (R() - 0.5) * 0.1));
    s.scale.setScalar(0.2);
    s.userData = { t: -k * 0.15, vx: (R() - 0.5) * 0.3 };
    scene.add(s);
    smokes.push(s);
  }
}

// ------------------------------------------------------------------ fogos
const FW = ['#ffd56b', '#ff8fb8', '#c9a7ff', '#8ff0c4', '#ffffff', '#ffb08a'];
const rockets = [];
function launchRocket() {
  const kind = R() < 0.3 ? 'heart' : R() < 0.5 ? 'ring' : 'ball';
  const color = FW[Math.floor(R() * FW.length)];
  rockets.push({
    p: V3((R() - 0.5) * 18, 0.5, -6 - R() * 8),
    v: V3((R() - 0.5) * 1.5, 13 + R() * 4, (R() - 0.5) * 1),
    fuse: 0.85 + R() * 0.35,
    color: kind === 'heart' ? '#ff7fa8' : color,
    kind,
  });
  sound.whoosh(0.7, 0.08, 400, 1800);
}
function explode(r) {
  const c1 = hdr(r.color, 3.2);
  const c2 = hdr(FW[Math.floor(R() * FW.length)], 2.6);
  const white = hdr('#ffffff', 3);
  if (r.kind === 'heart') {
    for (let k = 0; k < 90; k++) {
      const t = (k / 90) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      fx.spawn(r.p, V3(hx * 0.42, hy * 0.42 + 1, (R() - 0.5) * 0.6), c1, 0.55, 2.0 + R() * 0.4, 1.2, 1.3);
    }
  } else if (r.kind === 'ring') {
    const ax = randUnit();
    const u = V3(1, 0, 0).cross(ax).normalize();
    const w = ax.clone().cross(u).normalize();
    for (let k = 0; k < 70; k++) {
      const t = (k / 70) * Math.PI * 2;
      const v = u.clone().multiplyScalar(Math.cos(t) * 7).addScaledVector(w, Math.sin(t) * 7);
      fx.spawn(r.p, v, k % 2 ? c1 : c2, 0.5, 1.7 + R() * 0.4, 2, 1.4);
    }
  } else {
    for (let k = 0; k < 110; k++) {
      const v = randUnit().multiplyScalar(5.5 + R() * 2.5);
      fx.spawn(r.p, v, k % 5 === 0 ? white : k % 2 ? c1 : c2, 0.5, 1.5 + R() * 0.8, 2.6, 1.4);
    }
  }
  sound.boom(0.22 + R() * 0.2);
}

// ------------------------------------------------------------------ UI
const ui = {
  intro: $('intro'),
  start: $('start'),
  hud: $('hud'),
  count: $('count'),
  total: $('total'),
  mute: $('mute'),
  hint: $('hint'),
  note: $('note'),
  joy: $('joy'),
  knob: document.querySelector('.joy-knob'),
  wish: $('wish'),
  wishText: $('wish-text'),
  wishActions: $('wish-actions'),
  meter: $('meter'),
  meterFill: $('meter-fill'),
  blowMic: $('blow-mic'),
  blowTap: $('blow-tap'),
  openLetter: $('open-letter'),
  letter: $('letter'),
  closeLetter: $('close-letter'),
  fade: $('fade'),
};
ui.total.textContent = '/' + TOTAL;
document.querySelector('.intro-name').textContent = CONFIG.nome;
document.querySelector('.intro-age').textContent = TOTAL;
document.querySelector('.intro-text').textContent = `Tem ${TOTAL} velinhas perdidas nessas ilhas. Junta todas — no final tem uma surpresa.`;
document.title = `${CONFIG.nome}, ${TOTAL} ♥`;

let noteTimer = null;
function showNote(text) {
  ui.note.textContent = text;
  ui.note.classList.remove('show');
  void ui.note.offsetWidth;
  ui.note.classList.add('show');
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => ui.note.classList.remove('show'), 3600);
}

function fillLetter() {
  const c = CONFIG.carta;
  $('letter-title').textContent = c.titulo;
  const body = $('letter-body');
  body.innerHTML = '';
  for (const p of c.paragrafos) {
    const el = document.createElement('p');
    el.textContent = p;
    body.appendChild(el);
  }
  if (CONFIG.presente) {
    const el = document.createElement('p');
    el.className = 'letter-ps';
    el.textContent = 'P.S.: ' + CONFIG.presente;
    body.appendChild(el);
  }
  $('letter-sign').textContent = c.assinatura;
  $('letter-from').textContent = c.de;
}

ui.mute.addEventListener('click', () => {
  sound.setMuted(!sound.muted);
  ui.mute.classList.toggle('off', sound.muted);
  ui.mute.setAttribute('aria-label', sound.muted ? 'Ligar som' : 'Desligar som');
});

ui.openLetter.addEventListener('click', () => {
  fillLetter();
  ui.letter.hidden = false;
  ui.openLetter.hidden = true;
  sound.sparkle();
});
ui.closeLetter.addEventListener('click', () => {
  ui.letter.hidden = true;
  ui.openLetter.textContent = 'Ler a carta de novo 💌';
  ui.openLetter.hidden = false;
  launchRocket();
});

// ------------------------------------------------------------------ controles
const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
const JOY_R = 56;
const keys = new Set();
addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

canvas.addEventListener('pointerdown', (e) => {
  if (state === 'wish') {
    if (blowMode) tapBlow();
    return;
  }
  if (state !== 'play' || joy.id !== null) return;
  joy.id = e.pointerId;
  joy.ox = e.clientX;
  joy.oy = e.clientY;
  joy.x = joy.y = 0;
  ui.joy.hidden = false;
  ui.joy.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  ui.knob.style.transform = 'translate(0px, 0px)';
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch (err) {}
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox;
  let dy = e.clientY - joy.oy;
  const len = Math.hypot(dx, dy);
  if (len > JOY_R) {
    // a base acompanha o dedo, pra nunca "travar"
    joy.ox += (dx / len) * (len - JOY_R);
    joy.oy += (dy / len) * (len - JOY_R);
    dx = e.clientX - joy.ox;
    dy = e.clientY - joy.oy;
    ui.joy.style.transform = `translate(${joy.ox}px, ${joy.oy}px)`;
  }
  joy.x = dx / JOY_R;
  joy.y = dy / JOY_R;
  ui.knob.style.transform = `translate(${dx}px, ${dy}px)`;
});
const endJoy = (e) => {
  if (e.pointerId !== joy.id) return;
  joy.id = null;
  joy.x = joy.y = 0;
  ui.joy.hidden = true;
};
canvas.addEventListener('pointerup', endJoy);
canvas.addEventListener('pointercancel', endJoy);
canvas.addEventListener('lostpointercapture', endJoy);

function readInput() {
  let x = joy.x;
  let y = joy.y;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (keys.has('w') || keys.has('arrowup')) y -= 1;
  if (keys.has('s') || keys.has('arrowdown')) y += 1;
  const len = Math.hypot(x, y);
  if (len < 0.15) return { x: 0, y: 0, m: 0 };
  const m = Math.min(1, len);
  return { x: x / len, y: y / len, m };
}

// ------------------------------------------------------------------ estado
let state = 'loading';
let stateT = 0;
let blowMode = null;
let blowAcc = 0;
let lastWhoosh = 0;
let songStarted = false;
let musicBack = false;
let letterBtnShown = false;
let nextRocket = 0;
let teleported = false;
const cakeCandles = [];

function setState(s) {
  state = s;
  stateT = 0;
}

ui.start.addEventListener('click', () => {
  sound.init();
  songBytes.then((b) => sound.decodeSong(b));
  sound.startMusic();
  ui.intro.classList.add('out');
  setTimeout(() => (ui.intro.hidden = true), 700);
  ui.hud.hidden = false;
  ui.hint.hidden = false;
  setState('play');
  const de = document.documentElement;
  if (de.requestFullscreen && matchMedia('(pointer: coarse)').matches) de.requestFullscreen().catch(() => {});
});

function collect(c) {
  c.collected = true;
  c.holder.getWorldPosition(c.home);
  const fp = c.flame.getWorldPosition(new THREE.Vector3());
  burst(fp, [hdr('#ffd56b', 3), hdr('#ff8fb8', 2.5), hdr('#ffffff', 3)], 34, 3.5, 0.45, 1.0);
  scene.attach(c.holder);
  c.holder.visible = false;
  c.group.visible = false;
  sound.chime(count);
  count++;
  collectedOrder.push(c);
  ui.count.textContent = count;
  ui.count.parentElement.classList.remove('bump');
  void ui.count.offsetWidth;
  ui.count.parentElement.classList.add('bump');
  showNote(CONFIG.motivos[count - 1] || '♥');
  if (count >= TOTAL) {
    setState('done');
    joy.id = null;
    joy.x = joy.y = 0;
    ui.joy.hidden = true;
  }
}

function extinguish(n) {
  const lit = cakeCandles.filter((c) => c.lit);
  for (let k = 0; k < n && lit.length; k++) {
    const c = lit.splice(Math.floor(R() * lit.length), 1)[0];
    c.lit = false;
    c.outT = 0;
    spawnSmoke(c.flame.getWorldPosition(new THREE.Vector3()));
  }
  if (!cakeCandles.some((c) => c.lit) && state === 'wish') onBlown();
}

function windGust(strength = 1) {
  const from = P.pos.clone().add(V3(0, 1.6, 0));
  const to = cake.g.position.clone().add(V3(0, 2.2, 0));
  const dir = to.clone().sub(from).normalize();
  for (let k = 0; k < 14 * strength; k++) {
    const p = from.clone().add(V3((R() - 0.5) * 1.2, (R() - 0.5) * 0.6, (R() - 0.5) * 1.2));
    fx.spawn(p, dir.clone().multiplyScalar(5 + R() * 3), hdr('#dff3ff', 0.9), 0.22, 0.7, 0, 0.5);
  }
}

function tapBlow() {
  windGust(1);
  sound.whoosh(0.45, 0.3, 500, 1600);
  extinguish(4);
}

ui.blowTap.addEventListener('click', () => {
  blowMode = 'tap';
  ui.wishActions.hidden = true;
  ui.wishText.textContent = 'Toca na tela pra assoprar.';
});
ui.blowMic.addEventListener('click', async () => {
  ui.wishActions.hidden = true;
  ui.wishText.textContent = 'Liberando o microfone…';
  blowMode = 'tap'; // tocar na tela funciona sempre, até enquanto o microfone libera
  try {
    const timeout = new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000));
    await Promise.race([sound.startMic(), timeout]);
    if (state !== 'wish') {
      sound.stopMic();
      return;
    }
    blowMode = 'mic';
    ui.meter.hidden = false;
    ui.wishText.textContent = 'Assopra forte no celular 🌬️ (ou toca na tela)';
  } catch (e) {
    sound.stopMic();
    ui.wishText.textContent = 'Sem microfone — toca na tela pra assoprar.';
  }
});

function onBlown() {
  setState('blown');
  ui.wish.hidden = true;
  sound.stopMic();
  sound.fadeSong(3);
  sound.sparkle();
  cakeCollider.off = false;
}

// ------------------------------------------------------------------ câmera
const camLook = V3(0, 0, 0);
function followOffset() {
  return isPortrait() ? V3(0, 13, 13) : V3(0, 8.4, 10.5);
}
function finalePose(stage) {
  const p = isPortrait();
  if (stage === 0) return { pos: p ? V3(1.4, 6.0, 13.2) : V3(1.6, 4.5, 9.4), look: V3(0, 2.0, 0) };
  return { pos: p ? V3(0.5, 6.0, 9.8) : V3(0.8, 5.0, 10.5), look: V3(0, 3.5, -1.6) };
}
function setFov() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = isPortrait() ? 62 : 48;
  camera.updateProjectionMatrix();
}
setFov();

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  setFov();
  fx.mat.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  fireflyMat.uniforms.scale.value = renderer.getPixelRatio() * (innerHeight / 700);
}
addEventListener('resize', resize);
resize();

function setQuality(q) {
  quality = q;
  renderer.setPixelRatio(prFor(q));
  if (q < 2) useComposer = false;
  if (q < 1) {
    renderer.shadowMap.enabled = false;
    sun.castShadow = false;
    scene.traverse((o) => {
      if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true));
    });
  }
  resize();
}

document.addEventListener('visibilitychange', () => {
  if (!sound.ctx) {
    joy.id = null;
    joy.x = joy.y = 0;
    return;
  }
  if (document.hidden) {
    joy.id = null;
    joy.x = joy.y = 0;
    ui.joy.hidden = true;
    sound.ctx.suspend();
  }
  else sound.ctx.resume();
});

// ------------------------------------------------------------------ loop
let lastNow = performance.now();
let time = 0;
let perfT = 0;
let perfN = 0;
let perfSkip = 2.5;
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const eul = new THREE.Euler();
const one = V3(1, 1, 1);

function updatePlayer(dt, canMove) {
  const inp = canMove ? readInput() : { x: 0, y: 0, m: 0 };
  const target = inp.m * 6.2;
  P.speed += (target - P.speed) * Math.min(1, dt * 10);
  if (inp.m > 0) {
    const want = Math.atan2(inp.x, inp.y);
    let d = want - P.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    P.yaw += d * Math.min(1, dt * 12);
  }
  if (P.speed > 0.01 && inp.m > 0) {
    const dx = inp.x * P.speed * dt;
    const dz = inp.y * P.speed * dt;
    const ok = (x, z) => groundAt(x, z) !== null && !blocked(x, z);
    const nx = P.pos.x + dx;
    const nz = P.pos.z + dz;
    if (ok(nx, nz)) {
      P.pos.x = nx;
      P.pos.z = nz;
    } else if (ok(nx, P.pos.z)) P.pos.x = nx;
    else if (ok(P.pos.x, nz)) P.pos.z = nz;
    P.moved += Math.hypot(dx, dz);
  }
  const gy = groundAt(P.pos.x, P.pos.z);
  if (gy !== null) P.pos.y += (gy - P.pos.y) * Math.min(1, dt * 14);
  animatePlayer(dt, P.speed / 6.2);
}

function animatePlayer(dt, walk, cheer = 0) {
  P.phase += dt * (4 + walk * 9);
  const s = Math.sin(P.phase);
  const w = Math.min(1, walk * 1.4);
  player.legL.rotation.x = s * 0.7 * w;
  player.legR.rotation.x = -s * 0.7 * w;
  player.armL.rotation.x = -s * 0.6 * w;
  player.armR.rotation.x = s * 0.6 * w;
  player.armL.rotation.z = -0.18 - cheer * 2.4;
  player.armR.rotation.z = 0.18 + cheer * 2.4;
  player.body.position.y = Math.abs(s) * 0.07 * w + Math.sin(time * 2) * 0.015 * (1 - w);
  player.body.rotation.z = s * 0.04 * w;
  player.root.position.copy(P.pos);
  player.root.rotation.y = P.yaw;
}

function updateCandlesIdle(dt) {
  let nearest = null;
  let nd = Infinity;
  for (const c of candles) {
    if (c.collected) continue;
    c.holder.position.y = 0.55 + Math.sin(time * 2 + c.i) * 0.12;
    c.holder.rotation.y += dt * 0.8;
    const d = Math.hypot(P.pos.x - c.x, P.pos.z - c.z);
    if (state === 'play' && d < 1.25) {
      collect(c);
      continue;
    }
    if (d < nd) {
      nd = d;
      nearest = c;
    }
  }
  arrow.visible = state === 'play' && nearest && nd > 7;
  if (arrow.visible) {
    const a = Math.atan2(nearest.x - P.pos.x, nearest.z - P.pos.z);
    arrow.position.set(P.pos.x + Math.sin(a) * 1.25, P.pos.y + 0.12, P.pos.z + Math.cos(a) * 1.25);
    arrow.rotation.y = a;
    arrow.material.opacity = 0.55 + Math.sin(time * 5) * 0.3;
  }
}

function flickerFlames() {
  for (const c of candles) {
    if (!c.holder.visible && !c.group.visible) continue;
    if (c.lit) {
      const f = 1 + Math.sin(time * 13 + c.i * 3.1) * 0.08 + Math.sin(time * 23 + c.i) * 0.05;
      c.flame.scale.set(1, f, 1);
      c.glow.material.opacity = 0.75 + Math.sin(time * 9 + c.i) * 0.12;
    } else if (c.flame.visible) {
      c.outT += 1 / 60;
      const k = Math.max(0, 1 - c.outT / 0.25);
      c.flame.scale.setScalar(k);
      c.glow.material.opacity = 0.8 * k;
      if (k <= 0) c.flame.visible = c.glow.visible = false;
    }
  }
}

function updateGather(dt) {
  const t = stateT;
  if (!teleported && t > 0.4) {
    teleported = true;
    P.pos.set(1.7, PLAZA.h + 0.05, 3.7);
    P.yaw = Math.atan2(-1.7, -3.7);
    const pose = finalePose(0);
    camera.position.copy(pose.pos);
    camLook.copy(pose.look);
    cake.g.visible = true;
    ui.fade.classList.remove('on');
    sound.stopMusic(1.5);
    sound.sparkle();
  }
  if (!teleported) return;
  const k = clamp01((t - 0.5) / 1.3);
  cake.g.scale.setScalar(Math.max(0.001, easeOutBack(k)));
  if (k > 0 && k < 1 && R() < 0.5) {
    const a = R() * Math.PI * 2;
    fx.spawn(V3(Math.cos(a) * 2, PLAZA.h + 0.3, Math.sin(a) * 2), V3(0, 2 + R() * 2, 0), hdr('#ffd56b', 2.5), 0.3, 1, 0, 0.5);
  }
  const t0 = 1.9;
  const gap = 0.09;
  const dur = 1.5;
  collectedOrder.forEach((c, j) => {
    const u = clamp01((t - t0 - j * gap) / dur);
    if (u <= 0) return;
    const slot = cake.slots[j].clone().add(cake.g.position);
    if (!c.inCake) {
      c.inCake = true;
      c.holder.visible = true;
      c.holder.scale.setScalar(1.3);
      c.holder.rotation.set(0, 0, 0);
      c.from = c.home.clone();
      c.ctrl = c.from.clone().lerp(slot, 0.5).add(V3(0, 9, 0));
      cakeCandles.push(c);
    }
    const e = easeInOut(u);
    const a = c.from.clone().lerp(c.ctrl, e);
    const b = c.ctrl.clone().lerp(slot, e);
    c.holder.position.copy(a.lerp(b, e));
    c.holder.scale.setScalar(THREE.MathUtils.lerp(1.3, 0.62, e));
    if (u >= 1 && !c.landed) {
      c.landed = true;
      sound.bell(440 * Math.pow(2, (j % 12) / 12 + 1), sound.ctx ? sound.ctx.currentTime : 0, { vol: 0.06, decay: 0.8 });
      burst(c.flame.getWorldPosition(tmpV), [hdr('#ffd56b', 2.5)], 6, 1.5, 0.25, 0.6);
    }
  });
  const end = t0 + (TOTAL - 1) * gap + dur;
  cakeLight.position.set(0, cake.top + 1.2, 0);
  cakeLight.intensity = THREE.MathUtils.lerp(cakeLight.intensity, clamp01((t - t0) / (end - t0)) * 7, 0.1);
  if (t > end + 0.3 && !songStarted) {
    songStarted = true;
    sound.playSong();
  }
  if (t > end + 1.0) {
    setState('wish');
    ui.wish.hidden = false;
  }
}

function updateFinaleCamera(dt, stage) {
  const pose = finalePose(stage);
  const k = 1 - Math.exp(-dt * 1.6);
  camera.position.lerp(pose.pos, k);
  camLook.lerp(pose.look, k);
}

function updateBlown(dt) {
  const t = stateT;
  cakeLight.intensity *= 1 - Math.min(1, dt * 3);
  confetti.visible = true;
  // balões soltos sobem
  if (t > 0.6) {
    balloons.forEach((b, k) => {
      if (!b.free && t > 0.6 + k * 0.15) {
        b.free = true;
        b.line.visible = false;
      }
      if (b.free) {
        b.vy = Math.min(2.4, b.vy + dt * 1.6);
        b.g.position.y += b.vy * dt;
        b.g.position.x += Math.sin(time + b.phase) * dt * 0.4;
      }
    });
  }
  if (frame.g.children.length) {
    const k = clamp01((t - 1.0) / 1.6);
    frame.g.visible = k > 0;
    frame.g.scale.setScalar(Math.max(0.001, easeOutBack(k)));
  }
  if (t > 0.5) {
    nextRocket -= dt;
    if (nextRocket <= 0) {
      launchRocket();
      nextRocket = t < 25 ? 0.45 + R() * 0.55 : 1.4 + R() * 1.8;
    }
  }
  if (t > 3.4 && !letterBtnShown) {
    letterBtnShown = true;
    ui.openLetter.hidden = false;
  }
  if (t > 5 && !musicBack) {
    musicBack = true;
    sound.startMusic();
  }
  const cheer = t < 3 ? 1 : 0.3 + 0.3 * Math.sin(time * 2);
  P.pos.y = PLAZA.h + 0.05 + (t < 3 ? Math.abs(Math.sin(t * 6)) * 0.4 : 0);
  animatePlayer(dt, 0, cheer);
  updateFinaleCamera(dt, t > 1 ? 1 : 0);
}

function updateEffects(dt) {
  // foguetes
  for (let k = rockets.length - 1; k >= 0; k--) {
    const r = rockets[k];
    r.v.y -= 4 * dt;
    r.p.addScaledVector(r.v, dt);
    r.fuse -= dt;
    fx.spawn(r.p, V3((R() - 0.5) * 0.4, -1, (R() - 0.5) * 0.4), hdr('#ffd9a0', 2), 0.22, 0.45, 0, 2);
    if (r.fuse <= 0) {
      explode(r);
      rockets.splice(k, 1);
    }
  }
  fx.update(dt);
  // fumaça
  for (let k = smokes.length - 1; k >= 0; k--) {
    const s = smokes[k];
    s.userData.t += dt;
    const t = s.userData.t;
    if (t < 0) continue;
    s.position.y += dt * 0.7;
    s.position.x += s.userData.vx * dt;
    s.scale.setScalar(0.2 + t * 0.5);
    s.material.opacity = Math.max(0, 0.45 * (1 - t / 1.8));
    if (t > 1.8) {
      scene.remove(s);
      s.material.dispose();
      smokes.splice(k, 1);
    }
  }
  // confete
  if (confetti.visible) {
    for (let k = 0; k < CONF_N; k++) {
      const c = confData[k];
      c.p.y -= c.fall * dt;
      c.p.x += Math.sin(time * 2 + c.ph) * dt * 0.6;
      c.r.x += c.s.x * dt;
      c.r.y += c.s.y * dt;
      c.r.z += c.s.z * dt;
      if (c.p.y < 0) c.p.y += 15;
      q.setFromEuler(eul.set(c.r.x, c.r.y, c.r.z));
      confetti.setMatrixAt(k, m4.compose(c.p, q, one));
    }
    confetti.instanceMatrix.needsUpdate = true;
  }
  // pétalas ao vento, sempre em volta da câmera
  const fx0 = camLook.x;
  const fz0 = camLook.z;
  for (let k = 0; k < PET_N; k++) {
    const p = petData[k];
    p.p.x += (0.9 + Math.sin(time + p.ph) * 0.5) * dt;
    p.p.y -= 0.35 * dt;
    p.p.z += Math.cos(time * 0.7 + p.ph) * 0.4 * dt;
    p.r.x += p.s * dt;
    p.r.y += p.s * 0.7 * dt;
    const wx = ((((p.p.x - fx0 + 16) % 32) + 32) % 32) - 16 + fx0;
    const wz = ((((p.p.z - fz0 + 16) % 32) + 32) % 32) - 16 + fz0;
    if (p.p.y < -1) p.p.y += 10;
    tmpV.set(wx, p.p.y + Math.max(0, P.pos.y), wz);
    q.setFromEuler(eul.set(p.r.x, p.r.y, 0));
    petals.setMatrixAt(k, m4.compose(tmpV, q, one));
  }
  petals.instanceMatrix.needsUpdate = true;
  // balões balançando
  balloons.forEach((b) => {
    if (b.free) return;
    b.g.position.y = b.base.y + Math.sin(time * 1.3 + b.phase) * 0.15;
    b.g.rotation.z = Math.sin(time * 0.9 + b.phase) * 0.08;
    const pos = b.line.geometry.attributes.position;
    pos.setXYZ(1, b.g.position.x, b.g.position.y - 0.72, b.g.position.z);
    pos.needsUpdate = true;
  });
  // corações em volta da foto
  frame.hearts.forEach((h, k) => {
    const a = h.userData.a + time * 0.35;
    h.position.set(Math.cos(a) * h.userData.r, Math.sin(a) * h.userData.r * 0.85, 0.4 + Math.sin(time * 2 + k) * 0.2);
    h.rotation.y = Math.sin(time * 1.5 + k) * 0.5;
  });
  sway.forEach((t) => (t.rotation.z = Math.sin(time * 1.1 + t.userData.sway) * 0.035));
  fadeTrees(dt);
  clouds.rotation.y += dt * 0.004;
}

// árvore entre a câmera e ela fica transparente
function fadeTrees(dt) {
  const ax = P.pos.x;
  const az = P.pos.z;
  const dx = camera.position.x - ax;
  const dz = camera.position.z - az;
  const L2 = dx * dx + dz * dz || 1;
  const active = state === 'play' || state === 'done';
  for (const t of sway) {
    const ud = t.userData;
    let target = 1;
    if (active) {
      const px = t.position.x - ax;
      const pz = t.position.z - az;
      const u = (px * dx + pz * dz) / L2;
      if (u > -0.02 && u < 1) {
        const cx = px - u * dx;
        const cz = pz - u * dz;
        if (cx * cx + cz * cz < 2.6 * 2.6) target = 0.25;
      }
    }
    if (Math.abs(ud.fade - target) < 0.005) continue;
    ud.fade += (target - ud.fade) * Math.min(1, dt * 8);
    for (const m of ud.mats) {
      m.opacity = ud.fade;
      m.depthWrite = ud.fade > 0.95;
    }
    const ink = ud.fade > 0.95;
    if (ud.inkOn !== ink) {
      ud.inks.forEach((o) => (o.visible = ink));
      ud.inkOn = ink;
    }
  }
}

function frameLoop() {
  const now = performance.now();
  const raw = (now - lastNow) / 1000;
  lastNow = now;
  const dt = Math.min(raw, 0.05);
  time += dt;
  stateT += dt;
  shared.time.value = time;
  fireflyMat.uniforms.time.value = time;

  if (state === 'loading' || state === 'intro') {
    const a = time * 0.07;
    const r = isPortrait() ? 48 : 36;
    camera.position.set(Math.sin(a) * r, isPortrait() ? 24 : 17, Math.cos(a) * r);
    camLook.set(0, 0, -3);
    animatePlayer(dt, 0);
    updateCandlesIdle(dt);
  } else if (state === 'play' || state === 'done') {
    updatePlayer(dt, state === 'play');
    updateCandlesIdle(dt);
    if (state === 'play' && !ui.hint.hidden && P.moved > 5) ui.hint.classList.add('gone');
    if (state === 'done' && stateT > 3.6) {
      setState('gather');
      ui.fade.classList.add('on');
      ui.hint.hidden = true;
      arrow.visible = false;
    }
    const off = followOffset();
    const want = P.pos.clone().add(off);
    const k = 1 - Math.exp(-dt * (state === 'play' && stateT < 1.5 ? 1.5 : 4));
    camera.position.lerp(want, k);
    camLook.lerp(P.pos.clone().add(V3(0, 0.8, isPortrait() ? -2 : -1)), k);
  } else if (state === 'gather') {
    animatePlayer(dt, 0);
    updateGather(dt);
    if (teleported) updateFinaleCamera(dt, 0);
  } else if (state === 'wish') {
    animatePlayer(dt, 0);
    updateFinaleCamera(dt, 0);
    cakeLight.intensity = 7 + Math.sin(time * 9) * 0.6;
    if (blowMode === 'mic') {
      const m = sound.micLevel();
      ui.meterFill.style.transform = `scaleX(${Math.min(1, m.threshold ? m.rms / m.threshold : 0)})`;
      if (!m.blowing) blowAcc = 0;
      if (m.blowing) {
        blowAcc += dt;
        if (time - lastWhoosh > 0.5) {
          lastWhoosh = time;
          windGust(0.6);
        }
        while (blowAcc > 0.07) {
          blowAcc -= 0.07;
          extinguish(1);
        }
      }
    }
  } else if (state === 'blown') {
    updateBlown(dt);
  }

  flickerFlames();
  updateEffects(dt);
  camera.lookAt(camLook);

  // sol e sombra acompanham o foco
  sun.target.position.copy(camLook);
  sun.position.copy(camLook).add(SUN_OFFSET);

  if (useComposer) composer.render();
  else renderer.render(scene, camera);

  // qualidade adaptativa (celular mais fraco)
  if (state !== 'loading' && state !== 'intro') {
    // travadas (permissão de microfone, tela bloqueada) não contam como lentidão
    if (raw > 0.25) {
      perfT = 0;
      perfN = 0;
      perfSkip = 1;
    }
    perfSkip -= raw;
    if (perfSkip <= 0) {
      perfT += raw;
      perfN++;
      if (perfT > 3) {
        const fps = perfN / perfT;
        if (fps < 34 && quality > 0) setQuality(quality - 1);
        perfT = 0;
        perfN = 0;
        perfSkip = 1;
      }
    }
  }
  requestAnimationFrame(frameLoop);
}

// ------------------------------------------------------------------ início
await makeBalloons();
setState('intro');
renderer.compile(scene, camera);
ui.start.disabled = false;
ui.start.textContent = 'Começar';
requestAnimationFrame(frameLoop);

// para testes: window.__game
window.__game = {
  P,
  candles,
  snap() {
    camera.lookAt(camLook);
    if (useComposer) composer.render();
    else renderer.render(scene, camera);
    return canvas.toDataURL('image/jpeg', 0.85);
  }, collect: (n = 1) => candles.filter((c) => !c.collected).slice(0, n).forEach(collect), get state() { return state; }, extinguish, setQuality };
