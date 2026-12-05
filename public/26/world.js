// Ilhas flutuantes, céu de fim de tarde e decoração.
import * as THREE from 'three';
import { toon, outline, outlineAll, flat } from './style.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const ISLANDS = [
  { x: 0, z: 0, r: 17, base: 0, amp: 1 },
  { x: 0, z: -33, r: 7.5, base: 1.3, amp: 0.7 },
  { x: 29, z: 9, r: 7, base: 0.6, amp: 0.7 },
];
export const PLAZA = { x: 0, z: 0, r: 3.8, h: 0.12 };
export const POND = { x: 8.5, z: -6.5, r: 2.6 };
const HILL = { x: -8, z: 6.5, r: 5.5, h: 2.4 };
export const START = { x: 0, z: 9 };

function noise(x, z) {
  return (
    Math.sin(x * 0.31 + 1.7) * Math.cos(z * 0.27 - 0.6) * 0.55 +
    Math.sin(x * 0.13 - z * 0.17 + 2.1) * 0.45
  );
}

export function islandHeight(i, x, z) {
  const I = ISLANDS[i];
  let h = I.base + noise(x, z) * 0.45 * I.amp;
  if (i === 0) {
    const dh = Math.hypot(x - HILL.x, z - HILL.z);
    h += HILL.h * Math.exp(-(dh * dh) / (2 * (HILL.r * 0.45) ** 2));
    const dp = Math.hypot(x - PLAZA.x, z - PLAZA.z);
    h = THREE.MathUtils.lerp(PLAZA.h, h, smooth(PLAZA.r, PLAZA.r + 3, dp));
    const dq = Math.hypot(x - POND.x, z - POND.z);
    h -= 0.7 * (1 - smooth(POND.r - 0.9, POND.r + 0.6, dq));
  }
  // borda arredondada
  const d = Math.hypot(x - I.x, z - I.z);
  h -= 0.45 * smooth(I.r - 1.3, I.r, d);
  return h;
}

function makeBridge(a, b, w = 2.4) {
  const A = ISLANDS[a];
  const B = ISLANDS[b];
  const dx = B.x - A.x;
  const dz = B.z - A.z;
  const L = Math.hypot(dx, dz);
  const ux = dx / L;
  const uz = dz / L;
  const s = { x: A.x + ux * (A.r - 1.6), z: A.z + uz * (A.r - 1.6) };
  const e = { x: B.x - ux * (B.r - 1.6), z: B.z - uz * (B.r - 1.6) };
  return {
    s, e, ux, uz, w,
    len: Math.hypot(e.x - s.x, e.z - s.z),
    hs: islandHeight(a, s.x, s.z),
    he: islandHeight(b, e.x, e.z),
  };
}
export const BRIDGES = [makeBridge(0, 1), makeBridge(0, 2)];

function bridgeHeight(b, t) {
  return THREE.MathUtils.lerp(b.hs, b.he, t) + Math.sin(Math.PI * t) * 0.55;
}

// Altura do chão onde dá pra andar (null = vazio)
export function groundAt(x, z) {
  let best = null;
  ISLANDS.forEach((I, i) => {
    if (Math.hypot(x - I.x, z - I.z) < I.r - 0.7) {
      const h = islandHeight(i, x, z);
      if (best === null || h > best) best = h;
    }
  });
  for (const b of BRIDGES) {
    const rx = x - b.s.x;
    const rz = z - b.s.z;
    const t = (rx * b.ux + rz * b.uz) / b.len;
    const perp = Math.abs(-rx * b.uz + rz * b.ux);
    if (t >= 0 && t <= 1 && perp < b.w / 2 - 0.3) {
      const h = bridgeHeight(b, t) + 0.12;
      if (best === null || h > best) best = h;
    }
  }
  return best;
}

export const colliders = [];

export function blocked(x, z, r = 0.35) {
  for (const c of colliders) {
    if (c.off) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz < (c.r + r) ** 2) return true;
  }
  return false;
}

// ---------------------------------------------------------------
const mat = (color, extra = {}) => toon(color, { rim: 0.25, ...extra });

function buildIsland(i, scene) {
  const I = ISLANDS[i];
  const R = rng(100 + i);
  const segs = Math.round(I.r * 4.4);
  const ringsTop = Math.round(I.r * 1.6);
  const rings = [];
  // topo
  for (let k = 0; k <= ringsTop; k++) {
    const rr = (I.r * k) / ringsTop;
    const ring = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const jitter = k > 0 && k < ringsTop ? (R() - 0.5) * 0.25 : 0;
      const x = I.x + Math.cos(a) * (rr + jitter);
      const z = I.z + Math.sin(a) * (rr + jitter);
      ring.push([x, islandHeight(i, x, z), z, 'top']);
    }
    rings.push(ring);
  }
  // beirada e parte de baixo (rocha)
  const edge = rings[rings.length - 1];
  const depth = I.r * 1.05;
  const under = 7;
  for (let j = 1; j <= under; j++) {
    const f = j / under;
    const ring = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const shrink = j === under ? 0.04 : Math.pow(1 - f, 0.85) * (1 + (R() - 0.5) * 0.18);
      const rr = (I.r + 0.3) * shrink;
      const y = edge[s][1] - 0.35 - depth * Math.pow(f, 1.25) + (R() - 0.5) * 0.6;
      ring.push([I.x + Math.cos(a) * rr, y, I.z + Math.sin(a) * rr, 'rock' + j]);
    }
    rings.push(ring);
  }

  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const grassA = new THREE.Color('#93d6a9');
  const grassB = new THREE.Color('#b9e8b4');
  const grassC = new THREE.Color('#72c093');
  const rock = ['#8fd0a5', '#a7786f', '#93657a', '#7c5677', '#664a70', '#523f69', '#43365f'].map((h) => new THREE.Color(h));
  const colorFor = (v, seed) => {
    if (v[3] === 'top') {
      const n = (Math.sin(v[0] * 0.7) + Math.cos(v[2] * 0.6) + seed) / 3;
      c.copy(grassA).lerp(n > 0 ? grassB : grassC, Math.abs(n));
      const dp = Math.hypot(v[0] - PLAZA.x, v[2] - PLAZA.z);
      if (i === 0 && dp < PLAZA.r + 1.2) c.lerp(new THREE.Color('#c6e9c0'), 0.4);
    } else {
      const j = parseInt(v[3].slice(4), 10);
      c.copy(rock[Math.min(j - 1, rock.length - 1)]);
      c.offsetHSL(0, 0, (seed - 0.5) * 0.05);
    }
    return c;
  };
  const tri = (a, b, d) => {
    const seed = R();
    for (const v of [a, b, d]) {
      pos.push(v[0], v[1], v[2]);
    }
    // cor por triângulo (visual low-poly)
    const cc = colorFor(a, seed).clone();
    for (let k = 0; k < 3; k++) col.push(cc.r, cc.g, cc.b);
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k];
    const r1 = rings[k + 1];
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      tri(r0[s], r1[s1], r1[s]);
      tri(r0[s], r0[s1], r1[s1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, toon('#ffffff', { vertexColors: true, rim: 0.12 }));
  m.receiveShadow = true;
  scene.add(m);
}

function buildBridge(b, scene) {
  const group = new THREE.Group();
  const plankMat = mat('#c99a7a');
  const plankMat2 = mat('#b98a6c');
  const postMat = mat('#8a5f55');
  const ropeMat = mat('#f3d9c5');
  const n = Math.floor(b.len / 0.5);
  const yaw = Math.atan2(b.ux, b.uz);
  const plank = new THREE.BoxGeometry(b.w, 0.12, 0.42);
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = b.s.x + b.ux * b.len * t;
    const z = b.s.z + b.uz * b.len * t;
    const p = new THREE.Mesh(plank, k % 2 ? plankMat : plankMat2);
    p.position.set(x, bridgeHeight(b, t) + 0.05, z);
    const dt = 0.01;
    const slope = (bridgeHeight(b, t + dt) - bridgeHeight(b, t - dt)) / (2 * dt * b.len);
    p.rotation.set(0, yaw, 0);
    p.rotateX(-Math.atan(slope));
    p.receiveShadow = true;
    group.add(p);
  }
  const postGeo = new THREE.CylinderGeometry(0.07, 0.09, 1.1, 6);
  for (const side of [-1, 1]) {
    const pts = [];
    const posts = Math.max(3, Math.round(b.len / 2.2));
    for (let k = 0; k <= posts; k++) {
      const t = k / posts;
      const x = b.s.x + b.ux * b.len * t + -b.uz * side * (b.w / 2 - 0.05);
      const z = b.s.z + b.uz * b.len * t + b.ux * side * (b.w / 2 - 0.05);
      const y = bridgeHeight(b, t);
      const p = new THREE.Mesh(postGeo, postMat);
      p.position.set(x, y + 0.5, z);
      p.castShadow = true;
      group.add(p);
      pts.push(new THREE.Vector3(x, y + 0.98, z));
      if (k < posts) {
        const t2 = (k + 0.5) / posts;
        const xm = b.s.x + b.ux * b.len * t2 + -b.uz * side * (b.w / 2 - 0.05);
        const zm = b.s.z + b.uz * b.len * t2 + b.ux * side * (b.w / 2 - 0.05);
        pts.push(new THREE.Vector3(xm, bridgeHeight(b, t2) + 0.78, zm));
      }
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 6, 0.035, 5), ropeMat));
  }
  scene.add(group);
}

// Árvores
const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 1.5, 6);
const blobGeo = new THREE.IcosahedronGeometry(1, 0);
const leafColors = {
  rosa: ['#f5a3c0', '#f9c0d4', '#ee8fb2'],
  menta: ['#86d3a4', '#a6e0b4', '#6cc493'],
  lilas: ['#c6a8ee', '#d8c1f5', '#b394e6'],
};

function makeTree(R, kind) {
  const g = new THREE.Group();
  // materiais próprios por árvore: ela fica transparente quando tapa a personagem
  const trunkMat = mat('#7b5262', { transparent: true });
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = 0.75;
  trunk.castShadow = true;
  g.add(trunk);
  const mats = leafColors[kind].map((c) => mat(c, { transparent: true }));
  const blobs = 3 + Math.floor(R() * 2);
  for (let k = 0; k < blobs; k++) {
    const b = new THREE.Mesh(blobGeo, mats[k % mats.length]);
    const s = 0.75 + R() * 0.45;
    b.scale.set(s, s * 0.85, s);
    const a = R() * Math.PI * 2;
    b.position.set(Math.cos(a) * 0.45 * (k > 0), 1.75 + k * 0.32 + R() * 0.2, Math.sin(a) * 0.45 * (k > 0));
    b.rotation.set(R() * 3, R() * 3, R() * 3);
    b.castShadow = true;
    g.add(b);
  }
  const s = 0.9 + R() * 0.45;
  const inks = outlineAll(g, 0.06);
  g.userData.mats = [trunkMat, ...mats];
  g.userData.inks = inks;
  g.userData.fade = 1;
  g.scale.setScalar(s);
  g.userData.sway = R() * Math.PI * 2;
  return g;
}

function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)'));
  gr.addColorStop(1, outer);
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const glowTexture = radialTexture();

function sampleSpot(R, test, tries = 400) {
  for (let k = 0; k < tries; k++) {
    const i = R() < 0.72 ? 0 : 1 + Math.floor(R() * 2);
    const I = ISLANDS[i];
    const a = R() * Math.PI * 2;
    const rr = Math.sqrt(R()) * (I.r - 1.2);
    const x = I.x + Math.cos(a) * rr;
    const z = I.z + Math.sin(a) * rr;
    if (test(x, z, i)) return { x, z, i };
  }
  return null;
}

function nearBridge(x, z, pad = 1.2) {
  for (const b of BRIDGES) {
    for (const p of [b.s, b.e]) if (Math.hypot(x - p.x, z - p.z) < 2.8 + pad) return true;
  }
  return false;
}

export function buildWorld(scene) {
  ISLANDS.forEach((_, i) => buildIsland(i, scene));
  BRIDGES.forEach((b) => buildBridge(b, scene));
  const R = rng(7);
  const sway = [];

  // praça central
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(PLAZA.r, PLAZA.r + 0.15, 0.2, 48), mat('#f4dde6', { rim: 0.1 }));
  plaza.position.set(PLAZA.x, PLAZA.h, PLAZA.z);
  plaza.receiveShadow = true;
  scene.add(plaza);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.21, 48), mat('#ead0de', { rim: 0.1 }));
  inner.position.copy(plaza.position);
  inner.receiveShadow = true;
  scene.add(inner);
  const stoneGeo = new THREE.CylinderGeometry(0.28, 0.32, 0.22, 7);
  const stoneMat = mat('#e6c3d3');
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const s = new THREE.Mesh(stoneGeo, stoneMat);
    s.position.set(Math.cos(a) * (PLAZA.r + 0.05), PLAZA.h + 0.06, Math.sin(a) * (PLAZA.r + 0.05));
    s.receiveShadow = true;
    scene.add(s);
  }

  // lago
  const pondY = islandHeight(0, POND.x + POND.r + 0.4, POND.z) - 0.22;
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(POND.r + 0.35, 40),
    toon('#8fd3ef', { emissive: '#5aa7d6', emissiveIntensity: 0.45, rim: 0.4, transparent: true, opacity: 0.92 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(POND.x, pondY, POND.z);
  scene.add(water);
  colliders.push({ x: POND.x, z: POND.z, r: POND.r + 0.1 });
  const padGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.04, 10, 1, false, 0.4, Math.PI * 1.8);
  const padMat = mat('#6ebf8c');
  const lotus = mat('#ffc2d6', { emissive: '#ff9fc0', emissiveIntensity: 0.2 });
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + 0.3;
    const p = new THREE.Mesh(padGeo, padMat);
    p.position.set(POND.x + Math.cos(a) * 1.3, pondY + 0.03, POND.z + Math.sin(a) * 1.3);
    p.rotation.y = a * 2;
    scene.add(p);
    if (k % 2 === 0) {
      const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), lotus);
      f.position.copy(p.position).y += 0.1;
      f.scale.y = 0.7;
      scene.add(f);
    }
  }

  // árvores
  const trees = [];
  const counts = [12, 3, 3];
  const kinds = ['rosa', 'menta', 'rosa', 'lilas', 'menta', 'rosa'];
  for (let i = 0; i < 3; i++) {
    let placed = 0;
    for (let k = 0; k < 600 && placed < counts[i]; k++) {
      const I = ISLANDS[i];
      const a = R() * Math.PI * 2;
      const rr = (0.25 + Math.sqrt(R()) * 0.75) * (I.r - 2);
      const x = I.x + Math.cos(a) * rr;
      const z = I.z + Math.sin(a) * rr;
      if (i === 0 && Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 2.5) continue;
      if (Math.hypot(x - START.x, z - START.z) < 3) continue;
      if (nearBridge(x, z)) continue;
      if (blocked(x, z, 2.2)) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.6)) continue;
      const t = makeTree(R, kinds[(placed + i) % kinds.length]);
      t.position.set(x, islandHeight(i, x, z) - 0.05, z);
      t.rotation.y = R() * 6.28;
      scene.add(t);
      sway.push(t);
      trees.push({ x, z });
      colliders.push({ x, z, r: 0.55 });
      placed++;
    }
  }

  // pedras
  const rockGeo = new THREE.DodecahedronGeometry(0.5, 0);
  const rockMat = mat('#b79bb4');
  for (let k = 0; k < 10; k++) {
    const p = sampleSpot(R, (x, z, i) => !blocked(x, z, 1.5) && !nearBridge(x, z) && Math.hypot(x - PLAZA.x, z - PLAZA.z) > PLAZA.r + 2 && Math.hypot(x - START.x, z - START.z) > 3);
    if (!p) continue;
    const s = 0.5 + R() * 0.7;
    const r = new THREE.Mesh(rockGeo, rockMat);
    r.scale.set(s * 1.2, s * 0.8, s);
    r.position.set(p.x, islandHeight(p.i, p.x, p.z) + 0.1, p.z);
    r.rotation.set(R(), R() * 6, R());
    r.castShadow = r.receiveShadow = true;
    outline(r, 0.05);
    scene.add(r);
    colliders.push({ x: p.x, z: p.z, r: 0.45 * s + 0.1 });
  }

  // flores e tufos de grama (instanciados)
  const flowerGeo = new THREE.IcosahedronGeometry(0.1, 0);
  const flowers = new THREE.InstancedMesh(flowerGeo, toon('#ffffff', { rim: 0.3, wind: 0.08 }), 420);
  const grassGeo = new THREE.ConeGeometry(0.07, 0.38, 3);
  grassGeo.translate(0, 0.19, 0);
  const grass = new THREE.InstancedMesh(grassGeo, toon('#ffffff', { rim: 0.2, wind: 0.35 }), 900);
  const fCols = ['#ffffff', '#ffd56b', '#f590b5', '#c9a7f0', '#ffb3a1'].map((h) => new THREE.Color(h));
  const gCols = ['#6cbf8a', '#86cf9a', '#5aae7c', '#9fd9a6'].map((h) => new THREE.Color(h));
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const okDecor = (x, z, i) => !(i === 0 && Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 0.3) && Math.hypot(x - POND.x, z - POND.z) > POND.r + 0.3;
  for (let k = 0; k < flowers.count; k++) {
    const p = sampleSpot(R, okDecor) || { x: 0, z: 0, i: 0 };
    v.set(p.x, islandHeight(p.i, p.x, p.z) + 0.1, p.z);
    q.setFromEuler(new THREE.Euler(R(), R() * 6, R()));
    sc.setScalar(0.7 + R() * 0.8);
    flowers.setMatrixAt(k, m4.compose(v, q, sc));
    flowers.setColorAt(k, fCols[Math.floor(R() * fCols.length)]);
  }
  for (let k = 0; k < grass.count; k++) {
    const p = sampleSpot(R, okDecor) || { x: 0, z: 0, i: 0 };
    v.set(p.x, islandHeight(p.i, p.x, p.z) - 0.02, p.z);
    q.setFromEuler(new THREE.Euler((R() - 0.5) * 0.4, R() * 6, (R() - 0.5) * 0.4));
    sc.set(1, 0.6 + R() * 0.9, 1);
    grass.setMatrixAt(k, m4.compose(v, q, sc));
    grass.setColorAt(k, gCols[Math.floor(R() * gCols.length)]);
  }
  scene.add(flowers, grass);

  // postes de luz em volta da praça + varal de lampadinhas
  const lampPts = [];
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.07, 2.6, 6);
  const poleMat = mat('#6a4a63');
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffe3a3' });
  const lanternGeo = new THREE.SphereGeometry(0.16, 12, 8);
  const N = 7;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2 + 0.22;
    const x = PLAZA.x + Math.cos(a) * (PLAZA.r + 0.9);
    const z = PLAZA.z + Math.sin(a) * (PLAZA.r + 0.9);
    const y = islandHeight(0, x, z);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(x, y + 1.3, z);
    pole.castShadow = true;
    scene.add(pole);
    const l = new THREE.Mesh(lanternGeo, bulbMat);
    l.position.set(x, y + 2.68, z);
    scene.add(l);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color: '#ffc97a', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(1.6);
    glow.position.copy(l.position);
    scene.add(glow);
    lampPts.push(new THREE.Vector3(x, y + 2.55, z));
    colliders.push({ x, z, r: 0.15 });
  }
  const bulbs = [];
  for (let k = 0; k < N; k++) {
    const A = lampPts[k];
    const B = lampPts[(k + 1) % N];
    for (let s = 1; s < 8; s++) {
      const t = s / 8;
      const p = A.clone().lerp(B, t);
      p.y -= Math.sin(Math.PI * t) * 0.55;
      bulbs.push(p);
    }
  }
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 6, 4), new THREE.MeshBasicMaterial(), bulbs.length);
  const bCols = ['#ffd56b', '#ff9fc0', '#fff2c9', '#c9a7f0'].map((h) => new THREE.Color(h));
  bulbs.forEach((p, k) => {
    bulbMesh.setMatrixAt(k, m4.compose(p, q.identity(), sc.setScalar(1)));
    bulbMesh.setColorAt(k, bCols[k % bCols.length]);
  });
  scene.add(bulbMesh);
  // fio
  for (let k = 0; k < N; k++) {
    const A = lampPts[k];
    const B = lampPts[(k + 1) % N];
    const pts = [];
    for (let s = 0; s <= 8; s++) {
      const t = s / 8;
      const p = A.clone().lerp(B, t);
      p.y -= Math.sin(Math.PI * t) * 0.55;
      pts.push(p);
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#5b4560' }));
    scene.add(line);
  }

  return { sway };
}

// Céu de fim de tarde
export function buildSky(scene) {
  const sunDir = new THREE.Vector3(-0.55, 0.07, -0.83).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: {
        top: { value: new THREE.Color('#1a1442') },
        mid: { value: new THREE.Color('#5a3c8c') },
        hor: { value: new THREE.Color('#f39ab8') },
        low: { value: new THREE.Color('#ffcfa3') },
        deep: { value: new THREE.Color('#6b4f93') },
        sun: { value: sunDir },
      },
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top, mid, hor, low, deep, sun; varying vec3 vP;
        void main(){
          float y = vP.y; vec3 c;
          if (y > 0.0) { c = mix(hor, mid, smoothstep(0.0, 0.28, y)); c = mix(c, top, smoothstep(0.28, 0.85, y)); }
          else { c = mix(hor, low, (1.0 - smoothstep(-0.12, 0.0, y))); c = mix(c, deep, (1.0 - smoothstep(-0.7, -0.12, y))); }
          float g = max(dot(vP, sun), 0.0);
          c += vec3(1.0, 0.78, 0.55) * (pow(g, 40.0) * 0.9 + pow(g, 6.0) * 0.18);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    })
  );
  scene.add(sky);

  // estrelas
  const R = rng(3);
  const n = 700;
  const p = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const y = 0.12 + R() * 0.88;
    const a = R() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    p.set([Math.cos(a) * r * 380, y * 380, Math.sin(a) * r * 380], k * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff4e0', size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false, depthWrite: false }));
  scene.add(stars);

  // nuvens lá embaixo
  const clouds = new THREE.Group();
  const cGeo = flat(new THREE.IcosahedronGeometry(1, 1));
  const inst = new THREE.InstancedMesh(cGeo, toon('#f8d3e2', { emissive: '#f3a9c6', emissiveIntensity: 0.35, rim: 0.5 }), 140);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  let k = 0;
  for (let c = 0; c < 35; c++) {
    const a = R() * Math.PI * 2;
    const rr = 25 + R() * 80;
    const cx = Math.cos(a) * rr;
    const cz = Math.sin(a) * rr;
    const cy = -16 - R() * 10;
    for (let b = 0; b < 4; b++) {
      const s = 3 + R() * 4;
      m4.compose(new THREE.Vector3(cx + (R() - 0.5) * 8, cy + R() * 1.5, cz + (R() - 0.5) * 6), q, new THREE.Vector3(s * 1.4, s * 0.55, s));
      inst.setMatrixAt(k++, m4);
    }
  }
  clouds.add(inst);
  scene.add(clouds);

  return { sky, clouds, sunDir };
}

// Vagalumes / brilhinhos
export function buildFireflies(scene) {
  const n = 160;
  const R = rng(11);
  const pos = new Float32Array(n * 3);
  const ph = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const i = R() < 0.7 ? 0 : 1 + Math.floor(R() * 2);
    const I = ISLANDS[i];
    const a = R() * Math.PI * 2;
    const rr = Math.sqrt(R()) * (I.r + 2);
    pos.set([I.x + Math.cos(a) * rr, 0.6 + R() * 4, I.z + Math.sin(a) * rr], k * 3);
    ph[k] = R() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, color: { value: new THREE.Color('#ffe08a') }, scale: { value: 1 } },
    vertexShader: `
      uniform float time, scale; attribute float phase; varying float vA;
      void main(){
        vec3 p = position;
        p.x += sin(time*0.5 + phase) * 0.6; p.y += sin(time*0.8 + phase*1.3) * 0.4; p.z += cos(time*0.45 + phase) * 0.6;
        vec4 mv = modelViewMatrix * vec4(p,1.0);
        vA = 0.35 + 0.65 * (0.5 + 0.5 * sin(time*2.0 + phase*3.0));
        gl_PointSize = scale * 60.0 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 color; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = 1.0 - smoothstep(0.0, 0.5, d); gl_FragColor = vec4(color * a * vA, 1.0);
      #include <colorspace_fragment>
      }`,
  });
  const pts = new THREE.Points(g, m);
  scene.add(pts);
  return m;
}
