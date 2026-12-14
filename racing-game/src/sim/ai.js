// CPUのライバル車の運転(画面に依存しない)
// プレイヤーと同じ車の運動モデルを使い、「アクセル・ブレーキ・ハンドル」だけを出力する。
//   1. コースの曲がり具合から「ここは何km/hまで出せるか」の速度表を作る(手前からブレーキがかかるように)
//   2. 少し先の目標点に向かってハンドルを切る
import { indexAhead } from './track.js';
import { yawMax, wrapAngle } from './vehicle.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// 各地点の「出してよい速度」の表を作る
export function buildSpeedProfile(track, aLat = 28, vTop = 70, brake = 24) {
  const { N, ds } = track;
  const v = new Float32Array(N);
  const W = 9; // 前後 W 点(約18m)の中でいちばんきついカーブに合わせる
  for (let i = 0; i < N; i++) {
    let k = 0;
    for (let w = -W; w <= W; w++) k = Math.max(k, Math.abs(track.curv[(i + w + N) % N]));
    v[i] = Math.min(vTop, Math.sqrt(aLat / Math.max(k, 1e-4)));
  }
  // カーブの手前で減速できるよう、後ろ向きに2周なぞって制限をかける
  for (let pass = 0; pass < 2; pass++) {
    for (let i = N - 1; i >= 0; i--) {
      const next = v[(i + 1) % N];
      v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * brake * ds));
    }
  }
  return v;
}

export class Driver {
  /**
   * @param track
   * @param profile  buildSpeedProfile の結果
   * @param opts     { skill: 0.9〜1.0(速さ), lane: 走る位置(中心線からのずれ m), wobble: ゆらぎ }
   */
  constructor(track, profile, opts = {}) {
    this.track = track;
    this.profile = profile;
    this.skill = opts.skill ?? 0.95;
    this.lane = opts.lane ?? 0;
    this.wobble = opts.wobble ?? 2.5;
    this.phase = opts.phase ?? 0;
    this.reset();
  }

  reset() {
    this.laneNow = this.lane;
    this.stuckTime = 0;
    this.reverseTime = 0;
    this.avoid = 0;
  }

  drive(car, race) {
    const { track, profile } = this;
    const v = car.v;
    const i = car.st.i;
    const speed = Math.max(0, v.vf);
    const dtGuess = race.lastDt || 1 / 120;

    // ---- 走る位置(ゆるやかに蛇行させて、全員が同じ線を走らないようにする)----
    let laneWant = this.lane + Math.sin(car.cp * 0.011 + this.phase) * this.wobble;

    // ---- 前の車を避ける ----
    let avoidWant = 0;
    for (const o of race.cars) {
      if (o === car) continue;
      let ahead = o.cp - car.cp;
      if (ahead > 0 && ahead < 22) {
        const latDiff = o.st.lat - car.st.lat;
        if (Math.abs(latDiff) < 3.6) {
          // 空いている側によける
          avoidWant = latDiff > 0 ? -4.2 : 4.2;
          if (Math.abs(car.st.lat) > 8) avoidWant = car.st.lat > 0 ? -4.2 : 4.2;
        }
      }
    }
    this.avoid += (avoidWant - this.avoid) * (1 - Math.exp(-2.5 * dtGuess));
    laneWant = clamp(laneWant + this.avoid, -8.5, 8.5);
    this.laneNow += (laneWant - this.laneNow) * (1 - Math.exp(-1.5 * dtGuess));

    // ---- 目標点(少し先)----
    const look = clamp(6 + speed * 0.38, 8, 34);
    const j = indexAhead(track, i, look);
    const tx = track.x[j] + track.nx[j] * this.laneNow;
    const tz = track.z[j] + track.nz[j] * this.laneNow;
    const ang = Math.atan2(tx - v.x, tz - v.z);
    const err = wrapAngle(ang - v.h);

    // 曲率に合わせた回転速度 → ハンドル量
    const curvature = (2 * Math.sin(err)) / Math.max(look, 1);
    const wantYaw = curvature * Math.max(speed, 4);
    const ym = yawMax(Math.max(speed, 4));
    let steer = clamp(wantYaw / ym, -1, 1);
    // 横滑り中は逆ハンドルで立て直す
    steer += clamp(-v.vl * 0.02, -0.25, 0.25);
    steer = clamp(steer, -1, 1);

    // ---- 速度 ----
    // いまの少し先の「出してよい速度」を目標にする
    const ahead = indexAhead(track, i, 4 + speed * 0.1);
    let target = profile[ahead] * this.skill;

    // ゆるい追い上げ/引き離し(プレイヤーとの差で速度を少し調整)
    const pl = race.player;
    if (pl && !pl.finished) {
      const gap = car.cp - pl.cp; // +ならCPUが前
      if (gap > 120) target *= 0.94;
      else if (gap > 50) target *= 0.98;
      else if (gap < -90) target *= 1.05;
      else if (gap < -40) target *= 1.02;
    }
    if (car.finished) target = Math.min(target, 25);

    const dv = target - speed;
    let throttle = clamp(dv / 3.5, 0, 1);
    let brake = clamp(-dv / 5, 0, 1);
    if (dv > -1.5) brake = 0;
    // ハンドルを大きく切るときは少しアクセルを緩める
    if (Math.abs(steer) > 0.85 && speed > 25) throttle *= 0.7;

    // ---- 立ち往生(壁にはまった)から脱出 ----
    if (v.speed < 2.0 && race.running) this.stuckTime += dtGuess; else this.stuckTime = 0;
    if (this.stuckTime > 1.8 && this.reverseTime <= 0) this.reverseTime = 1.2;
    if (this.reverseTime > 0) {
      this.reverseTime -= dtGuess;
      this.stuckTime = 0;
      return { throttle: 0, brake: 1, steer: -steer, handbrake: false };
    }

    return { throttle, brake, steer, handbrake: false };
  }
}
