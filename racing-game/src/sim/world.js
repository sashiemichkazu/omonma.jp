// 衝突の計算:壁・コース外(芝生)・車どうし(画面に依存しない)
import { nearestOnTrack, WALL_OFFSET, HALF_WIDTH } from './track.js';
import { CAR } from './vehicle.js';

export const KERB = 1.7;                 // 縁石の幅(ここまでは「コース内」)
export const GRASS_EDGE = HALF_WIDTH + KERB;

export function createTrackState() {
  return { hint: -1, i: 0, s: 0, lat: 0, dist: 0 };
}

// コース上のどこにいるかを更新し、コース外かどうかを v.onGrass に入れる
export function updateTrackState(track, v, st) {
  nearestOnTrack(track, v.x, v.z, st.hint, st);
  st.hint = st.i;
  v.onGrass = Math.abs(st.lat) > GRASS_EDGE;
}

const _tmp = { i: 0, s: 0, lat: 0, dist: 0 };

/**
 * 壁との衝突。車の前と後ろの2点で判定して、跳ね返す。
 * 戻り値: 衝突の強さ(m/s)。0なら当たっていない。
 */
export function collideWalls(track, v, st) {
  const sinH = Math.sin(v.h), cosH = Math.cos(v.h);
  let strongest = 0;
  const R = 1.0;
  for (const d of [1.45, -1.45]) {
    const px = v.x + sinH * d, pz = v.z + cosH * d;
    nearestOnTrack(track, px, pz, st.i, _tmp);
    const over = Math.abs(_tmp.lat) + R - WALL_OFFSET;
    if (over <= 0) continue;
    // 壁の外向きの向き
    const sgn = _tmp.lat > 0 ? 1 : -1;
    const ox = track.nx[_tmp.i] * sgn, oz = track.nz[_tmp.i] * sgn;
    // めり込みを押し戻す
    v.x -= ox * over;
    v.z -= oz * over;
    // 壁に向かう速度成分
    const vn = v.vx * ox + v.vz * oz;
    if (vn > 0) {
      const e = 0.42; // 跳ね返り係数
      const jn = (1 + e) * vn;
      v.vx -= ox * jn;
      v.vz -= oz * jn;
      // 壁をこする摩擦で少し減速
      const tx = -oz, tz = ox;
      const vt = v.vx * tx + v.vz * tz;
      v.vx -= tx * vt * 0.12;
      v.vz -= tz * vt * 0.12;
      // 当たった位置が前か後ろかで、車体がくるっと回る
      const lever = d;
      const cross = (sinH * oz - cosH * ox) * lever; // 前向き×法線
      v.yawRate += cross * jn * 0.05;
      if (vn > strongest) strongest = vn;
    }
  }
  return strongest;
}

// 車どうしの衝突(円2つで近似)。戻り値: 衝突の強さ
const OFF = [1.1, -1.1];
const CR = 1.0;
export function collideCars(a, b) {
  const as = Math.sin(a.h), ac = Math.cos(a.h), bs = Math.sin(b.h), bc = Math.cos(b.h);
  // ざっくり遠ければ判定しない
  const rough = Math.hypot(a.x - b.x, a.z - b.z);
  if (rough > 6.5) return 0;
  let strongest = 0;
  for (const da of OFF) for (const db of OFF) {
    const ax = a.x + as * da, az = a.z + ac * da;
    const bx = b.x + bs * db, bz = b.z + bc * db;
    let dx = bx - ax, dz = bz - az;
    const dist = Math.hypot(dx, dz);
    const minD = CR * 2;
    if (dist >= minD || dist < 1e-4) continue;
    dx /= dist; dz /= dist;
    const over = minD - dist;
    // 半分ずつ押し離す
    a.x -= dx * over * 0.5; a.z -= dz * over * 0.5;
    b.x += dx * over * 0.5; b.z += dz * over * 0.5;
    // 相対速度の法線成分
    const rv = (b.vx - a.vx) * dx + (b.vz - a.vz) * dz;
    if (rv < 0) {
      const e = 0.3;
      const j = (-(1 + e) * rv) * 0.5;
      a.vx -= dx * j; a.vz -= dz * j;
      b.vx += dx * j; b.vz += dz * j;
      // 少し回転も
      a.yawRate += (as * dz - ac * dx) * da * j * 0.03;
      b.yawRate -= (bs * dz - bc * dx) * db * j * 0.03;
      if (-rv > strongest) strongest = -rv;
    }
  }
  return strongest;
}
