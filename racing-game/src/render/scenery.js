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
  while (spots.length < 2600 && tries < 40000) {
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
      m.frustumCulled = false;
      group.add(m);
    }
  };

  makeSet(
    pine,
    new THREE.CylinderGeometry(0.25, 0.4, 3, 6),
    [
      { geo: new THREE.ConeGeometry(2.6, 5.5, 8), y: 4.2, sx: 1, sy: 1 },
      { geo: new THREE.ConeGeometry(1.9, 4.5, 8), y: 7.2, sx: 1, sy: 1 },
    ],
    3, 0, 'pine'
  );
  makeSet(
    round,
    new THREE.CylinderGeometry(0.28, 0.42, 3.4, 6),
    [
      { geo: new THREE.IcosahedronGeometry(2.6, 1), y: 5.0, sx: 1, sy: 0.9 },
    ],
    3.4, 0, 'round'
  );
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
