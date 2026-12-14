// 景色:地面(芝)・木・街灯。(ビルや山は段階⑦で追加)
import * as THREE from 'three';
import { WALL_OFFSET } from '../sim/track.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------- 地面(芝生) ----------
export function createGround(anisotropy = 8) {
  const SIZE = 5000;
  const grass = canvasTexture(512, 512, (g, w, h) => {
    const r = rng(21);
    g.fillStyle = '#4d7a35'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40000; i++) {
      const k = r();
      const gr = 90 + Math.floor(k * 70), rd = 50 + Math.floor(k * 40), bl = 30 + Math.floor(k * 25);
      g.fillStyle = `rgba(${rd},${gr},${bl},${0.3 + r() * 0.4})`;
      const x = r() * w, y = r() * h;
      g.fillRect(x, y, 1 + r() * 2, 2 + r() * 4);
    }
  });
  grass.colorSpace = THREE.SRGBColorSpace;
  grass.repeat.set(SIZE / 14, SIZE / 14);
  grass.anisotropy = anisotropy;

  // 大きな濃淡(タイルの繰り返しが目立たないように、別のUVで重ねる)
  const patches = canvasTexture(512, 512, (g, w, h) => {
    const r = rng(5);
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      const x = r() * w, y = r() * h, rad = 25 + r() * 90;
      const v = 150 + Math.floor(r() * 105);
      const grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, `rgba(${v},${v},${v},0.55)`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      // 端でつながるように、周囲にも描く
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        g.save(); g.translate(ox, oy); g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore();
      }
    }
  });
  patches.channel = 1;

  const geo = new THREE.PlaneGeometry(SIZE, SIZE);
  const uv = geo.attributes.uv;
  const uv1 = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) { uv1[i * 2] = uv.getX(i) * 9; uv1[i * 2 + 1] = uv.getY(i) * 9; }
  geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  const mat = new THREE.MeshStandardMaterial({
    map: grass, aoMap: patches, aoMapIntensity: 1.0, roughness: 1, metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.12;
  mesh.receiveShadow = true;
  return mesh;
}

// コース中心線までの最短距離(木を置く場所の判定に使う。起動時だけの計算)
export function makeDistanceFn(track) {
  const cell = 40;
  const grid = new Map();
  for (let i = 0; i < track.N; i += 2) {
    const key = Math.floor(track.x[i] / cell) + ',' + Math.floor(track.z[i] / cell);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  return (x, z, maxR = 200) => {
    let best = Infinity;
    const R = Math.ceil(maxR / cell);
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const list = grid.get((cx + a) + ',' + (cz + b));
      if (!list) continue;
      for (const i of list) {
        const d = Math.hypot(x - track.x[i], z - track.z[i]);
        if (d < best) best = d;
      }
    }
    return best;
  };
}

// ---------- 木 ----------
export function createTrees(track, distFn) {
  const r = rng(99);
  const group = new THREE.Group();

  // 位置を決める:コースの外側、壁から少し離す
  const spots = [];
  const bounds = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < track.N; i++) {
    bounds.x0 = Math.min(bounds.x0, track.x[i]); bounds.x1 = Math.max(bounds.x1, track.x[i]);
    bounds.z0 = Math.min(bounds.z0, track.z[i]); bounds.z1 = Math.max(bounds.z1, track.z[i]);
  }
  const pad = 420;
  let tries = 0;
  while (spots.length < 1900 && tries < 40000) {
    tries++;
    const x = bounds.x0 - pad + r() * (bounds.x1 - bounds.x0 + pad * 2);
    const z = bounds.z0 - pad + r() * (bounds.z1 - bounds.z0 + pad * 2);
    const d = distFn(x, z, 260);
    if (d < WALL_OFFSET + 6) continue;
    // コースに近いほど密に、遠いほどまばらに
    const keep = d < 70 ? 0.55 : d < 160 ? 0.4 : 0.22;
    if (r() > keep) continue;
    spots.push({ x, z, d, kind: r() < 0.55 ? 0 : 1, s: 0.8 + r() * 0.9, rot: r() * 6.28 });
  }

  const pine = spots.filter((s) => s.kind === 0);
  const round = spots.filter((s) => s.kind === 1);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  const makeSet = (list, trunkGeo, leafGeos, trunkH, leafY, name) => {
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const leaves = leafGeos.map((g) => new THREE.InstancedMesh(g.geo, leafMat, list.length));
    list.forEach((s, i) => {
      dummy.position.set(s.x, trunkH * s.s * 0.5 - 0.1, s.z);
      dummy.rotation.set(0, s.rot, 0);
      dummy.scale.set(s.s, s.s, s.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      leafGeos.forEach((lg, k) => {
        dummy.position.set(s.x, (leafY + lg.y) * s.s - 0.1, s.z);
        dummy.scale.set(s.s * lg.sx, s.s * lg.sy, s.s * lg.sx);
        dummy.updateMatrix();
        leaves[k].setMatrixAt(i, dummy.matrix);
        // 緑の色味に個体差(夕日で暖かく)
        col.setHSL(0.27 + (r() - 0.5) * 0.06, 0.45 + r() * 0.15, 0.2 + r() * 0.1);
        leaves[k].setColorAt(i, col);
      });
    });
    const nearLimit = 90;
    for (const m of [trunks, ...leaves]) {
      m.castShadow = list.some((s) => s.d < nearLimit);
      m.name = name;
      group.add(m);
    }
  };

  // エリア(450m四方)ごとに分けて作る → 画面の外にあるエリアは描かない(軽くなる)
  const CELL = 450;
  const byCell = (list) => {
    const m = new Map();
    for (const s of list) {
      const key = Math.floor(s.x / CELL) + ',' + Math.floor(s.z / CELL);
      if (!m.has(key)) m.set(key, []);
      m.get(key).push(s);
    }
    return [...m.values()];
  };
  const pineGeo = new THREE.CylinderGeometry(0.25, 0.4, 3, 6);
  const pineLeaves = [
    { geo: new THREE.ConeGeometry(2.6, 5.5, 7), y: 4.2, sx: 1, sy: 1 },
    { geo: new THREE.ConeGeometry(1.9, 4.5, 7), y: 7.2, sx: 1, sy: 1 },
  ];
  const roundGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.4, 6);
  const roundLeaves = [{ geo: new THREE.IcosahedronGeometry(2.6, 1), y: 5.0, sx: 1, sy: 0.9 }];
  for (const list of byCell(pine)) makeSet(list, pineGeo, pineLeaves, 3, 0, 'pine');
  for (const list of byCell(round)) makeSet(list, roundGeo, roundLeaves, 3.4, 0, 'round');
  return group;
}

// ---------- 街灯 ----------
export function createLampPosts(track) {
  const group = new THREE.Group();
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.18, 9, 8);
  const armGeo = new THREE.BoxGeometry(0.15, 0.15, 2.6);
  const headGeo = new THREE.BoxGeometry(0.6, 0.12, 1.0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x555a63, roughness: 0.5, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 2.2 });

  const list = [];
  const step = Math.round(70 / track.ds);
  for (let i = 0, k = 0; i < track.N; i += step, k++) {
    const side = k % 2 ? 1 : -1;
    list.push({ i, side });
  }
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, list.length);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, list.length);
  const heads = new THREE.InstancedMesh(headGeo, headMat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach(({ i, side }, n) => {
    const off = WALL_OFFSET + 2.2;
    const cx = track.x[i] + track.nx[i] * side * off;
    const cz = track.z[i] + track.nz[i] * side * off;
    // 腕がコース側に伸びるように向きを決める
    const ang = Math.atan2(-track.nx[i] * side, -track.nz[i] * side);
    q.setFromAxisAngle(up, ang);
    p.set(cx, 4.5, cz);
    m.compose(p, new THREE.Quaternion(), s); poles.setMatrixAt(n, m);
    const dirx = -track.nx[i] * side, dirz = -track.nz[i] * side;
    p.set(cx + dirx * 1.3, 9, cz + dirz * 1.3);
    m.compose(p, q, s); arms.setMatrixAt(n, m);
    p.set(cx + dirx * 2.4, 8.9, cz + dirz * 2.4);
    m.compose(p, q, s); heads.setMatrixAt(n, m);
  });
  for (const mesh of [poles, arms, heads]) { mesh.frustumCulled = false; group.add(mesh); }
  poles.castShadow = true;
  return group;
}

// ---------- 遠景:街のビル群 ----------
function makeFacadeTextures() {
  // 窓の絵を2枚(通常の色 / 光る窓だけ)同じ配置で描く
  const W = 128, H = 256;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cMap = mk(), cEm = mk();
  const gm = cMap.getContext('2d'), ge = cEm.getContext('2d');
  gm.fillStyle = '#39425a'; gm.fillRect(0, 0, W, H);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  const r = rng(77);
  for (let y = 6; y < H - 6; y += 12) {
    for (let x = 6; x < W - 6; x += 12) {
      const lit = r() < 0.38;
      gm.fillStyle = lit ? '#ffd48a' : '#1f2635';
      gm.fillRect(x, y, 7, 7);
      if (lit) { ge.fillStyle = `rgb(${200 + r() * 55},${150 + r() * 60},${70 + r() * 40})`; ge.fillRect(x, y, 7, 7); }
    }
  }
  const mkTex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: mkTex(cMap, true), emissive: mkTex(cEm, true) };
}

export function createSkyline(track) {
  const group = new THREE.Group();
  const { map, emissive } = makeFacadeTextures();
  const mat = new THREE.MeshStandardMaterial({
    map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 1.1,
    roughness: 0.6, metalness: 0.2,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4a505c, roughness: 0.9 });
  let cx = 0, cz = 0;
  for (let i = 0; i < track.N; i++) { cx += track.x[i]; cz += track.z[i]; }
  cx /= track.N; cz /= track.N;
  const r = rng(314);
  // 街は太陽と反対側〜横の方角に広がる(夕日を背にした街並みが映える)
  const count = 85;
  for (let n = 0; n < count; n++) {
    const clusterAngle = [0.6, 2.4, 3.9, 5.2][n % 4];
    const ang = clusterAngle + (r() - 0.5) * 1.5;
    const dist = 780 + r() * 360;
    const w = 26 + r() * 40, d = 26 + r() * 40;
    const h = 50 + Math.pow(r(), 2.2) * 230;
    const geo = new THREE.BoxGeometry(w, h, d);
    // 窓の大きさが同じになるよう、UVを大きさに合わせて広げる
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (w / 60), uv.getY(k) * (h / 100));
    const m = new THREE.Mesh(geo, mat);
    m.position.set(cx + Math.cos(ang) * dist, h / 2 - 2, cz + Math.sin(ang) * dist);
    m.rotation.y = r() * Math.PI;
    group.add(m);
    if (r() < 0.4) { // 屋上の設備
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.4, 6, d * 0.4), roofMat);
      roof.position.set(m.position.x, h - 2 + 3, m.position.z);
      roof.rotation.y = m.rotation.y;
      group.add(roof);
    }
    if (h > 170) { // 高いビルには赤い航空障害灯
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false }));
      lamp.position.set(m.position.x, h - 2 + 2, m.position.z);
      group.add(lamp);
    }
  }
  return group;
}

// ---------- 遠景:山並み ----------
export function createMountains(track) {
  const group = new THREE.Group();
  let cx = 0, cz = 0;
  for (let i = 0; i < track.N; i++) { cx += track.x[i]; cz += track.z[i]; }
  cx /= track.N; cz /= track.N;
  const r = rng(2024);
  const layers = [
    { dist: 2300, count: 22, h: [260, 520], top: new THREE.Color(0x6b6a92), base: new THREE.Color(0xe9b496) },
    { dist: 1900, count: 18, h: [160, 330], top: new THREE.Color(0x57587c), base: new THREE.Color(0xe2a98d) },
  ];
  for (const L of layers) {
    for (let n = 0; n < L.count; n++) {
      const ang = (n / L.count) * Math.PI * 2 + (r() - 0.5) * 0.25;
      const h = L.h[0] + r() * (L.h[1] - L.h[0]);
      const rad = 260 + r() * 260;
      const geo = new THREE.ConeGeometry(rad, h, 7, 3);
      // 山頂に向かって色を濃く(麓は空の色になじむ)
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const c = new THREE.Color();
      for (let k = 0; k < pos.count; k++) {
        const t = THREE.MathUtils.clamp((pos.getY(k) + h / 2) / h, 0, 1);
        c.copy(L.base).lerp(L.top, Math.pow(t, 0.7));
        colors[k * 3] = c.r; colors[k * 3 + 1] = c.g; colors[k * 3 + 2] = c.b;
        // 山肌にでこぼこ
        if (t > 0.05 && t < 0.98) {
          pos.setX(k, pos.getX(k) * (1 + (r() - 0.5) * 0.18));
          pos.setZ(k, pos.getZ(k) * (1 + (r() - 0.5) * 0.18));
        }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
      m.position.set(cx + Math.cos(ang) * L.dist, h / 2 - 30, cz + Math.sin(ang) * L.dist);
      m.rotation.y = r() * 6;
      group.add(m);
    }
  }
  return group;
}

// ---------- 観客席(スタート直線の横) ----------
export function createGrandstand(track) {
  const holder = new THREE.Group();
  holder.position.set(track.x[0], 0, track.z[0]);
  holder.rotation.y = track.heading[0];

  const crowd = canvasTexture(512, 128, (g, w, h) => {
    const r = rng(11);
    g.fillStyle = '#2b2f3a'; g.fillRect(0, 0, w, h);
    const cols = ['#e84545', '#f2c230', '#3b82d6', '#f4f4f4', '#2fb36b', '#ee7fb0', '#ff8a2e'];
    for (let y = 4; y < h; y += 8) for (let x = 3; x < w; x += 7) {
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      g.beginPath(); g.arc(x + r() * 2, y, 2.4, 0, 6.3); g.fill();
      g.fillStyle = '#e8c9a8'; g.beginPath(); g.arc(x + r() * 2, y - 3.6, 1.6, 0, 6.3); g.fill();
    }
  });
  crowd.colorSpace = THREE.SRGBColorSpace;
  crowd.repeat.set(6, 1);
  const fanMat = new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8a8d94, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd9dde6, roughness: 0.5, metalness: 0.3 });
  const LEN = 96, X0 = WALL_OFFSET + 8;
  const left = 1; // 左側(ローカル +x)
  for (let t = 0; t < 6; t++) {
    // 段(コンクリート)
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.3, LEN), concrete);
    step.position.set(left * (X0 + t * 3.0), 0.65 + t * 1.3, 8);
    step.castShadow = true; step.receiveShadow = true;
    holder.add(step);
    // 観客(絵を貼った板をコース側に向けて立てる)
    const fan = new THREE.Mesh(new THREE.PlaneGeometry(LEN, 1.25), fanMat);
    fan.rotation.y = -Math.PI / 2;
    fan.position.set(left * (X0 + t * 3.0 - 0.9), 1.3 + t * 1.3 + 0.62, 8);
    holder.add(fan);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(22, 0.5, LEN + 4), roofMat);
  roof.position.set(left * (X0 + 8), 11.8, 8);
  roof.castShadow = true;
  holder.add(roof);
  for (const z of [-38, -13, 13, 38, 54]) {
    for (const x of [X0 - 1.5, X0 + 17]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 11, 0.5), concrete);
      pillar.position.set(left * x, 5.6, 8 + z);
      holder.add(pillar);
    }
  }
  return holder;
}

// ---------- 広告看板 ----------
export function createBillboards(track) {
  const group = new THREE.Group();
  const texts = [
    ['OMONMA', '#ff4d2e'], ['TURBO', '#1f6fd6'], ['SPEED OIL', '#f0b400'],
    ['RACER', '#18a35a'], ['DRIFT', '#7a35d6'], ['MAX GRIP', '#e84a8a'],
  ];
  const mkTex = ([text, col]) => canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = col; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    for (let x = -h; x < w; x += 46) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 24, h); g.lineTo(x + 24 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    g.fillStyle = '#fff';
    g.font = 'italic 900 78px "Arial Black", Impact, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
  });
  const textures = texts.map(mkTex);
  textures.forEach((t) => { t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; });
  const post = new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.6, metalness: 0.5 });
  const step = Math.round(115 / track.ds);
  let n = 0;
  for (let i = Math.round(60 / track.ds); i < track.N; i += step, n++) {
    const side = n % 2 ? 1 : -1;
    const tex = textures[n % textures.length];
    const off = WALL_OFFSET + 5;
    const cx = track.x[i] + track.nx[i] * side * off, cz = track.z[i] + track.nz[i] * side * off;
    const ang = Math.atan2(-track.nx[i] * side, -track.nz[i] * side); // コース側を向く
    const board = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18 }));
    board.position.set(cx, 3.6, cz);
    board.rotation.y = ang;
    board.castShadow = true;
    group.add(board);
    for (const dx of [-5.5, 5.5]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.6, 0.3), post);
      const px = cx + Math.cos(ang) * dx, pz = cz - Math.sin(ang) * dx;
      p.position.set(px, 1.8, pz);
      group.add(p);
    }
  }
  return group;
}
