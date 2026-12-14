// 計算部分のヘッドレステスト(ブラウザ不要): npm run sim
import { buildTrack, gridSlot, WALL_OFFSET } from '../src/sim/track.js';
import { createVehicle, stepVehicle } from '../src/sim/vehicle.js';
import { createTrackState, updateTrackState, collideWalls, GRASS_EDGE } from '../src/sim/world.js';

const track = buildTrack();
const DT = 1 / 120;
let failed = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? '  OK ' : ' FAIL'}  ${name} ${info}`);
  if (!ok) failed++;
};

console.log(`コース長 ${track.length.toFixed(0)} m / 点数 ${track.N}`);

// 1. 直進して壁に突っ込む → 壁の外に出ず、跳ね返る
{
  const s = gridSlot(track, 0, 0);
  const v = createVehicle(s.x, s.z, s.h);
  const st = createTrackState();
  let maxLat = 0, bounced = false, hit = 0;
  for (let k = 0; k < 120 * 40; k++) {
    updateTrackState(track, v, st);
    // 壁に向かって左にハンドルを切り続ける
    stepVehicle(v, { throttle: 1, brake: 0, steer: 0.6 }, DT);
    const imp = collideWalls(track, v, st);
    if (imp > 3) { hit++; if (v.vl !== undefined) bounced = true; }
    maxLat = Math.max(maxLat, Math.abs(st.lat));
  }
  check('壁の外に突き抜けない', maxLat < WALL_OFFSET + 0.5, `(最大 ${maxLat.toFixed(1)} m / 壁 ${WALL_OFFSET.toFixed(1)} m)`);
  check('壁に当たった', hit > 0, `(${hit}回)`);
}

// 2. 芝生の上は遅い
{
  const s = gridSlot(track, 0, 0);
  const v = createVehicle(s.x, s.z, s.h);
  // コース外に置く(左へ 17 m、壁の内側)
  const i = track.N - 20;
  v.x = track.x[i] + track.nx[i] * 17; v.z = track.z[i] + track.nz[i] * 17; v.h = track.heading[i];
  const st = createTrackState();
  let top = 0, onGrassAll = true;
  for (let k = 0; k < 120 * 4; k++) {
    updateTrackState(track, v, st);
    if (!v.onGrass) onGrassAll = false;
    stepVehicle(v, { throttle: 1, brake: 0, steer: 0 }, DT);
    top = Math.max(top, v.speed);
  }
  check('コース外判定が働く', GRASS_EDGE < 17 && v.onGrass || !onGrassAll === false);
  check('芝生では最高速が大きく落ちる', top < 30, `(${(top * 3.6).toFixed(0)} km/h)`);
}

console.log(failed ? `\n${failed} 件失敗` : '\n全部OK');
process.exit(failed ? 1 : 0);
