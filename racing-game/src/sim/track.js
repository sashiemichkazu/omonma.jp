// コースの形(画面に依存しない計算だけ)
// 制御点を滑らかな曲線(Catmull-Rom)でつなぎ、等間隔の点列に直して使う。

export const TRACK_WIDTH = 26;            // 路面の幅
export const HALF_WIDTH = TRACK_WIDTH / 2;
export const WALL_OFFSET = HALF_WIDTH + 11; // 中心線から壁までの距離(路面の外に芝生の余白)

// 制御点 [x, z]。スタート直線は +z 向き(原点付近)。
const CONTROL = [
  [0, -90], [0, 70], [0, 190], [40, 275], [120, 318], [200, 300],
  [245, 250], [305, 238], [360, 278], [435, 305], [495, 265], [505, 180],
  [465, 105], [395, 85], [335, 40], [345, -35], [410, -95], [420, -175],
  [360, -235], [270, -240], [205, -195], [130, -180], [70, -215], [-5, -245],
  [-65, -200], [-50, -135],
];

const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (
    2 * p1 + (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

const SCALE = 0.8; // コース全体の大きさ(1周の長さを調整)

export function buildTrack(controlRaw = CONTROL, spacing = 2) {
  const control = controlRaw.map(([a, b]) => [a * SCALE, b * SCALE]);
  const n = control.length;
  // 1. 曲線を細かくサンプリング
  const dense = [];
  const PER = 60;
  for (let i = 0; i < n; i++) {
    const p0 = control[(i - 1 + n) % n], p1 = control[i];
    const p2 = control[(i + 1) % n], p3 = control[(i + 2) % n];
    for (let k = 0; k < PER; k++) {
      const t = k / PER;
      dense.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  // 2. 長さを測って等間隔に取り直す
  const D = dense.length;
  const cum = new Float64Array(D + 1);
  for (let i = 0; i < D; i++) {
    const a = dense[i], b = dense[(i + 1) % D];
    cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const total = cum[D];
  const N = Math.round(total / spacing);
  const ds = total / N;
  const x = new Float32Array(N), z = new Float32Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const target = i * ds;
    while (j < D - 1 && cum[j + 1] < target) j++;
    const a = dense[j], b = dense[(j + 1) % D];
    const seg = cum[j + 1] - cum[j] || 1;
    const f = (target - cum[j]) / seg;
    x[i] = a[0] + (b[0] - a[0]) * f;
    z[i] = a[1] + (b[1] - a[1]) * f;
  }
  // 3. 向き・法線・曲率
  const tx = new Float32Array(N), tz = new Float32Array(N);
  const nx = new Float32Array(N), nz = new Float32Array(N); // 左向き法線
  const heading = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N;
    let dx = x[b] - x[a], dz = z[b] - z[a];
    const l = Math.hypot(dx, dz);
    dx /= l; dz /= l;
    tx[i] = dx; tz[i] = dz;
    nx[i] = dz; nz[i] = -dx;
    heading[i] = Math.atan2(dx, dz);
  }
  const curv = new Float32Array(N); // 左カーブが +
  for (let i = 0; i < N; i++) {
    const a = (i - 2 + N) % N, b = (i + 2) % N;
    curv[i] = wrapAngle(heading[b] - heading[a]) / (4 * ds);
  }

  return { N, ds, length: total, x, z, tx, tz, nx, nz, heading, curv };
}

/**
 * 点 (px,pz) に一番近いコース上の点を探す。
 * hint(前回の番号)の近くだけ探すので速い。見失ったら全体を探す。
 * 結果は out に入る: i=番号, s=スタートからの距離, lat=中心線からのずれ(左が+), dist=距離
 */
export function nearestOnTrack(track, px, pz, hint, out) {
  const { N } = track;
  let best = -1, bestD = Infinity;
  const W = 24;
  if (hint >= 0) {
    for (let k = -W; k <= W; k++) {
      const i = (hint + k + N) % N;
      const dx = px - track.x[i], dz = pz - track.z[i];
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  if (best < 0 || bestD > 60 * 60) {
    best = -1; bestD = Infinity;
    for (let i = 0; i < N; i++) {
      const dx = px - track.x[i], dz = pz - track.z[i];
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  const dx = px - track.x[best], dz = pz - track.z[best];
  const along = dx * track.tx[best] + dz * track.tz[best];
  out.i = best;
  out.s = best * track.ds + along;
  out.lat = dx * track.nx[best] + dz * track.nz[best];
  out.dist = Math.sqrt(bestD);
  return out;
}

// コースの点 i から d メートル先の番号
export function indexAhead(track, i, d) {
  return (i + Math.round(d / track.ds) + track.N * 8) % track.N;
}

// スタート位置(グリッド): row=0 が先頭。lane は左右。
export function gridSlot(track, row, lane) {
  // スタートライン(番号0)の手前に並べる
  const back = 8 + row * 10 + lane * 4; // 千鳥(2列目は少し後ろ)
  const idx = (track.N - Math.round(back / track.ds)) % track.N;
  const off = (lane === 0 ? -1 : 1) * 4.2;
  return {
    x: track.x[idx] + track.nx[idx] * off,
    z: track.z[idx] + track.nz[idx] * off,
    h: track.heading[idx],
    s: idx * track.ds - track.length,
  };
}

// コースの検査用:最小旋回半径と、離れた区間が近づきすぎていないか
export function analyzeTrack(track) {
  let minR = Infinity, minRi = 0;
  for (let i = 0; i < track.N; i++) {
    const r = 1 / Math.max(Math.abs(track.curv[i]), 1e-6);
    if (r < minR) { minR = r; minRi = i; }
  }
  let minGap = Infinity;
  const skip = Math.round(150 / track.ds);
  for (let i = 0; i < track.N; i += 2) {
    for (let j = i + skip; j < track.N; j += 2) {
      if (track.N - (j - i) < skip) continue;
      const d = Math.hypot(track.x[i] - track.x[j], track.z[i] - track.z[j]);
      if (d < minGap) minGap = d;
    }
  }
  return { length: track.length, minR, minRi, minGap };
}
