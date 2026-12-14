// コースの見た目:路面・縁石・壁・スタートライン・ゲート。テクスチャもすべてコードで描く。
import * as THREE from 'three';
import { TRACK_WIDTH, HALF_WIDTH, WALL_OFFSET } from '../sim/track.js';

export const KERB_WIDTH = 1.7;

function canvasTexture(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 乱数(毎回同じ見た目になるように固定シード)
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function makeAsphaltTexture(anisotropy = 8) {
  const t = canvasTexture(512, 512, (g, w, h) => {
    const r = rng(7);
    g.fillStyle = '#3d3f45';
    g.fillRect(0, 0, w, h);
    // 細かい粒
    for (let i = 0; i < 26000; i++) {
      const v = 50 + Math.floor(r() * 50);
      g.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + r() * 0.35})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
    // タイヤで磨かれた走行ライン(少し暗く)
    for (const cx of [0.3, 0.7]) {
      const grad = g.createLinearGradient((cx - 0.12) * w, 0, (cx + 0.12) * w, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0.16)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect((cx - 0.12) * w, 0, 0.24 * w, h);
    }
    // 継ぎ目(横線)
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(0, 0, w, 2);
    // 外側の白線
    g.fillStyle = 'rgba(235,235,230,0.92)';
    g.fillRect(w * 0.025, 0, w * 0.012, h);
    g.fillRect(w * 0.963, 0, w * 0.012, h);
    // 中央の破線
    g.fillStyle = 'rgba(235,235,230,0.8)';
    g.fillRect(w * 0.494, 0, w * 0.012, h * 0.3);
  });
  t.anisotropy = anisotropy;
  return t;
}

function makeBarrierTexture(anisotropy = 8) {
  const t = canvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8202a'; g.fillRect(0, 0, w / 2, h);
    // 上端に明るいハイライト、下に影
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,255,255,0.25)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(w / 2 - 1, 0, 2, h); g.fillRect(0, 0, 2, h);
  });
  t.anisotropy = anisotropy;
  return t;
}

function makeCheckerTexture() {
  return canvasTexture(256, 64, (g, w, h) => {
    const n = 16, sz = w / n;
    for (let y = 0; y < 4; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = (x + y) % 2 ? '#f2f2f2' : '#141414';
      g.fillRect(x * sz, y * sz, sz, sz);
    }
  }, false);
}

function makeBannerTexture(text, bg = '#12151c') {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // 市松のふち
    const sz = 16;
    for (let x = 0; x < w / sz; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#ffffff' : '#111111';
      g.fillRect(x * sz, y * sz, sz, sz);
      g.fillRect(x * sz, h - (y + 1) * sz, sz, sz);
    }
    g.fillStyle = '#ffffff';
    g.font = 'italic 900 92px "Arial Black", Impact, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
    g.fillStyle = '#ff3b2f';
    g.fillRect(w * 0.1, h / 2 + 46, w * 0.8, 5);
  }, false);
}

/** コースのメッシュ一式を作ってグループで返す */
export function createTrackMeshes(track, anisotropy = 8) {
  const group = new THREE.Group();
  const { N, ds } = track;

  // ---------- 路面 ----------
  {
    const pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx = [];
    for (let k = 0; k <= N; k++) {
      const i = k % N;
      const vv = (k * ds) / TRACK_WIDTH;
      const cx = track.x[i], cz = track.z[i], nx = track.nx[i], nz = track.nz[i];
      // 左端 / 右端
      pos.set([cx + nx * HALF_WIDTH, 0.02, cz + nz * HALF_WIDTH], k * 6);
      pos.set([cx - nx * HALF_WIDTH, 0.02, cz - nz * HALF_WIDTH], k * 6 + 3);
      uv.set([0, vv, 1, vv], k * 4);
      if (k < N) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // 法線が下向きにならないよう強制的に上向きにする
    const nrm = g.attributes.normal;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    const tex = makeAsphaltTexture(anisotropy);
    const road = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.92, metalness: 0.0,
    }));
    road.receiveShadow = true;
    // 3角形の向き(表裏)はどちら向きでも描けるように
    road.material.side = THREE.DoubleSide;
    group.add(road);
  }

  // ---------- 縁石(赤白) ----------
  for (const side of [1, -1]) {
    const pos = [], col = [], idx = [];
    const red = new THREE.Color(0xd42a2a), white = new THREE.Color(0xf4f4f4);
    for (let k = 0; k <= N; k++) {
      const i = k % N;
      const c = Math.floor(k / 3) % 2 ? red : white;
      const cx = track.x[i], cz = track.z[i];
      const nx = track.nx[i] * side, nz = track.nz[i] * side;
      const a = HALF_WIDTH - 0.05, b = HALF_WIDTH + KERB_WIDTH;
      pos.push(cx + nx * a, 0.035, cz + nz * a, cx + nx * b, 0.035, cz + nz * b);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (k < N) { const q = k * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const nrm = []; for (let i = 0; i < pos.length / 3; i++) nrm.push(0, 1, 0);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.6, side: THREE.DoubleSide,
    }));
    m.receiveShadow = true;
    group.add(m);
  }

  // ---------- 壁(コンクリートバリア) ----------
  {
    const tex = makeBarrierTexture(anisotropy);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, side: THREE.DoubleSide });
    for (const side of [1, -1]) {
      const pos = [], uv = [], idx = [];
      const H = 1.15, T = 0.55;
      for (let k = 0; k <= N; k++) {
        const i = k % N;
        const cx = track.x[i], cz = track.z[i];
        const nx = track.nx[i] * side, nz = track.nz[i] * side;
        const u = (k * ds) / 8;
        // 内側の下 → 内側の上 → 外側の上 → 外側の下
        pos.push(cx + nx * WALL_OFFSET, 0, cz + nz * WALL_OFFSET);
        pos.push(cx + nx * WALL_OFFSET, H, cz + nz * WALL_OFFSET);
        pos.push(cx + nx * (WALL_OFFSET + T), H, cz + nz * (WALL_OFFSET + T));
        pos.push(cx + nx * (WALL_OFFSET + T), 0, cz + nz * (WALL_OFFSET + T));
        uv.push(u, 0, u, 1, u, 1, u, 0);
        if (k < N) {
          const q = k * 4;
          for (let s = 0; s < 3; s++) {
            idx.push(q + s, q + s + 1, q + 4 + s, q + s + 1, q + 5 + s, q + 4 + s);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    }
  }

  // ---------- スタートライン+ゲート ----------
  {
    const i0 = 0;
    const holder = new THREE.Group();
    holder.position.set(track.x[i0], 0, track.z[i0]);
    holder.rotation.y = track.heading[i0];
    group.add(holder);

    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(TRACK_WIDTH, 4),
      new THREE.MeshStandardMaterial({ map: makeCheckerTexture(), roughness: 0.7 })
    );
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.045;
    line.receiveShadow = true;
    holder.add(line);

    const steel = new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.5, metalness: 0.6 });
    const span = TRACK_WIDTH + 6;
    for (const sx of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.4, 1.2), steel);
      pylon.position.set(sx * (span / 2), 4.2, 0);
      pylon.castShadow = true;
      holder.add(pylon);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.9, 1.6, 1.2), steel);
    beam.position.set(0, 8.4, 0);
    beam.castShadow = true;
    holder.add(beam);
    // 看板(表と裏)
    const bannerMat = new THREE.MeshStandardMaterial({
      map: makeBannerTexture('START / FINISH'), emissive: 0xffffff,
      emissiveMap: null, emissiveIntensity: 0.0, roughness: 0.6,
    });
    for (const dir of [1, -1]) {
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(span - 1.5, 1.4), bannerMat);
      banner.position.set(0, 8.4, 0.62 * dir);
      banner.rotation.y = dir === 1 ? 0 : Math.PI;
      holder.add(banner);
    }
    // 信号風のライト列
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff8a30, emissiveIntensity: 2 });
    for (let k = -3; k <= 3; k++) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), lampMat);
      lamp.position.set(k * 3.2, 7.4, 0.2);
      holder.add(lamp);
    }
  }

  return group;
}
