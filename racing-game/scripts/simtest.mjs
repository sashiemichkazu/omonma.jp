// 計算部分のヘッドレステスト(ブラウザ不要): npm run sim
import { buildTrack, gridSlot, WALL_OFFSET } from '../src/sim/track.js';
import { createVehicle, stepVehicle } from '../src/sim/vehicle.js';
import { Race, TOTAL_LAPS } from '../src/sim/race.js';
import { Driver, buildSpeedProfile } from '../src/sim/ai.js';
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

// 3. 周回判定:車を中心線に沿って一定速度で動かし、周回数とラップタイムを確認
{
  const race = new Race(track, [{ id: 'p', name: 'YOU', isPlayer: true, driver: null }]);
  const laps = [];
  race.on('lap', (c, n, t) => laps.push([n, t]));
  let finished = false;
  race.on('finish', () => { finished = true; });
  race.start();
  const c = race.player;
  const speed = 40; // m/s 一定
  const L = track.length;
  const startS = c.cp; // 負(ライン手前)
  let sPos = startS;
  const dt = 1 / 120;
  for (let k = 0; k < 120 * 200 && !finished; k++) {
    sPos += speed * dt;
    const sm = ((sPos % L) + L) % L;
    const i = Math.floor(sm / track.ds) % track.N;
    c.v.x = track.x[i]; c.v.z = track.z[i]; c.v.h = track.heading[i];
    c.v.vx = Math.sin(c.v.h) * speed; c.v.vz = Math.cos(c.v.h) * speed;
    race.step(dt, { throttle: 0, brake: 0, steer: 0 });
    // step 内で物理が動くので位置を戻す(周回判定だけを確認したい)
  }
  check('3周でゴールになる', finished && laps.length === TOTAL_LAPS, `(${laps.length}周)`);
  const expect = L / speed;
  const lap2 = laps[1] ? laps[1][1] : 0;
  check('ラップタイムが正しい', Math.abs(lap2 - expect) < 0.5, `(${lap2.toFixed(2)}s / 期待 ${expect.toFixed(2)}s)`);
  check('順位は1位', c.rank === 1);

  // 逆走してもラップ数が増えない
  race.reset(); race.start();
  const c2 = race.player; let back = 0;
  for (let k = 0; k < 120 * 20; k++) {
    back -= 30 * dt;
    const sm = (((c2.prevS + back) % L) + L) % L;
    const i = Math.floor(sm / track.ds) % track.N;
    c2.v.x = track.x[i]; c2.v.z = track.z[i]; c2.v.h = track.heading[i] + Math.PI;
    c2.v.vx = -Math.sin(track.heading[i]) * 30; c2.v.vz = -Math.cos(track.heading[i]) * 30;
    race.step(dt, { throttle: 0, brake: 0, steer: 0 });
  }
  check('逆走ではラップが進まない', c2.lapsDone === 0 && c2.wrongWay);
}

// 4. CPU車3台+自動運転の自分で3周のレースをして、挙動を確かめる
{
  const profile = buildSpeedProfile(track);
  const mk = (skill, lane, phase) => new Driver(track, profile, { skill, lane, phase });
  const me = mk(0.97, 0, 0);
  const race = new Race(track, [
    { id: 'p', name: 'YOU', isPlayer: true, driver: null },
    { id: 'a', name: 'RIVAL-A', driver: mk(0.97, -3, 1) },
    { id: 'b', name: 'RIVAL-B', driver: mk(0.94, 3, 2) },
    { id: 'c', name: 'RIVAL-C', driver: mk(0.91, 0, 3) },
  ]);
  const stats = new Map(race.cars.map((c) => [c.id, { wall: 0, grass: 0, maxLat: 0 }]));
  race.on('impact', (c, imp, kind) => { if (kind === 'wall') stats.get(c.id).wall++; });
  race.start();
  const dt = 1 / 120;
  let k = 0;
  for (; k < 120 * 400 && race.finishCount < 4; k++) {
    race.step(dt, me.drive(race.player, race));
    for (const c of race.cars) {
      const s = stats.get(c.id);
      if (c.v.onGrass) s.grass++;
      s.maxLat = Math.max(s.maxLat, Math.abs(c.st.lat));
    }
  }
  console.log(`  レース時間 ${race.time.toFixed(1)} s`);
  for (const c of [...race.cars].sort((a, b) => a.rank - b.rank)) {
    const s = stats.get(c.id);
    console.log(`   ${c.rank}位 ${c.name.padEnd(8)} 合計 ${c.finishTime.toFixed(1)}s  ラップ [${c.lapTimes.map((t) => t.toFixed(1)).join(', ')}]  壁${s.wall}回 芝${(s.grass * dt).toFixed(1)}s 最大ずれ${s.maxLat.toFixed(1)}m`);
  }
  check('全車3周ゴールできる', race.cars.every((c) => c.finished));
  check('CPUは壁にあまり当たらない', race.cars.filter(c => !c.isPlayer).every((c) => stats.get(c.id).wall <= 6), '');
  check('CPUは芝生にほぼ出ない', race.cars.every((c) => stats.get(c.id).grass * dt < 4));
  const t = race.cars.map((c) => c.finishTime);
  check('順位に差がつく', Math.max(...t) - Math.min(...t) > 1);
}

console.log(failed ? `\n${failed} 件失敗` : '\n全部OK');
process.exit(failed ? 1 : 0);
