// 車の運動モデル(画面に依存しない計算だけ)
//
// 座標: x, z が地面、y が上。
// 向き h(ラジアン)のとき、前方向は (sin h, cos h)、左方向は (cos h, -sin h)。
// h が増えると左に曲がる。
//
// 考え方:
//   速度を「前向き成分 vf」と「横向き成分 vl」に分ける。
//   横向き成分はタイヤのグリップで打ち消される(=普通に曲がれる)。
//   グリップの限界を超えると打ち消しきれず、横滑り(ドリフト)になる。

export const CAR = {
  VMAX: 72,        // 最高速の目安(m/s)。表示は ×3.6 で km/h
  ACC: 13.5,        // 発進時の加速(m/s²)
  BRAKE: 30,       // ブレーキの減速
  REV_ACC: 9,      // バック加速
  REV_MAX: 12,     // バックの最高速
  GRIP_RATE: 6.5,  // 横滑りを打ち消す強さ(大きいほどピタッと曲がる)
  GRIP_MAX: 36,    // タイヤが出せる横方向の限界加速(m/s²)
  RADIUS: 1.9,     // 衝突判定の円の半径
  LENGTH: 4.4,
  WIDTH: 1.9,
};

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const approach = (x, target, step) =>
  x < target ? Math.min(x + step, target) : Math.max(x - step, target);

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createVehicle(x = 0, z = 0, h = 0) {
  return {
    x, z, h,
    vx: 0, vz: 0,      // 世界座標での速度
    steer: 0,          // なめらかにしたハンドル量(-1〜1、左が+)
    yawRate: 0,        // 現在の回転速度
    // ↓毎フレーム計算される読み取り用の値
    vf: 0,             // 前向き速度
    vl: 0,             // 横向き速度(左が+)
    speed: 0,
    slip: 0,           // 横滑りの角度(絶対値)
    drifting: false,
    onGrass: false,
    braking: false,
    throttle: 0,
    wheelAngle: 0,     // タイヤの回転(見た目用)
    steerAngle: 0,     // 前輪の切れ角(見た目用)
    roll: 0,           // 車体の傾き(見た目用)
    pitch: 0,
  };
}

// 速度ごとの「ハンドルを最大に切ったときの回転速度」(AIも使う)
export function yawMax(av) {
  return (2.35 * clamp(av / 5, 0, 1)) / (1 + (av / 30) * (av / 30));
}

// input: { throttle:0..1, brake:0..1, steer:-1..1(左が+), handbrake:bool }
export function stepVehicle(v, input, dt) {
  const sinH = Math.sin(v.h), cosH = Math.cos(v.h);
  const fx = sinH, fz = cosH;       // 前
  const lx = cosH, lz = -sinH;      // 左
  let vf = v.vx * fx + v.vz * fz;
  let vl = v.vx * lx + v.vz * lz;
  const av = Math.abs(vf);
  const hand = !!input.handbrake;

  // --- ハンドル(キーボードでも急に切れないようにする) ---
  const targetSteer = clamp(input.steer, -1, 1);
  const rate = Math.abs(targetSteer) > Math.abs(v.steer) ? 5.5 : 8;
  // 高速ほどゆっくり切る
  v.steer = approach(v.steer, targetSteer, rate * dt / (1 + av / 55));

  // --- 前後の加速 ---
  let a = 0;
  const thr = clamp(input.throttle, 0, 1);
  const brk = clamp(input.brake, 0, 1);
  if (thr > 0) {
    if (vf > -0.5) {
      const k = clamp(vf / CAR.VMAX, 0, 1);
      a += CAR.ACC * thr * (1 - k * k);
    } else {
      a += CAR.BRAKE * thr; // バック中にアクセル → まずブレーキ
    }
  }
  if (brk > 0) {
    if (vf > 0.8) a -= CAR.BRAKE * brk;
    else if (vf > -CAR.REV_MAX) a -= CAR.REV_ACC * brk;
    else a += 0;
  }
  // 転がり抵抗・空気抵抗
  const sgn = vf > 0 ? 1 : -1;
  a -= vf * 0.018 + sgn * Math.min(0.9, av * 4);
  // ハンドブレーキ
  if (hand && av > 1) a -= sgn * 7;
  // 横滑りでスピードが削られる
  a -= sgn * Math.abs(vl) * 0.28;
  // コース外(芝生)
  if (v.onGrass) a -= vf * 0.55 + sgn * Math.min(3.2, av * 4);

  // --- 横方向のグリップ ---
  let gripMax = CAR.GRIP_MAX;
  let gripRate = CAR.GRIP_RATE;
  // ハンドルを大きく切るほどグリップが少し減る → 自然にドリフト気味に
  gripMax *= 1 - 0.16 * Math.abs(v.steer) * clamp(av / 40, 0, 1);
  if (hand) { gripMax *= 0.4; gripRate *= 0.4; }
  if (v.onGrass) { gripMax *= 0.7; gripRate *= 0.7; }
  // すでに大きく滑っているときはグリップがやや落ちる(滑り始めると滑りやすい)
  const slipNow = Math.atan2(Math.abs(vl), Math.max(av, 2));
  if (slipNow > 0.35) gripMax *= 0.88;

  let dvl = -vl * (1 - Math.exp(-gripRate * dt));
  const maxStep = gripMax * dt;
  dvl = clamp(dvl, -maxStep, maxStep);

  // --- 速度の更新 ---
  vf += a * dt;
  vl += dvl;
  // 前後の向きが入れ替わる微小速度で震えないように
  if (!input.throttle && !input.brake && Math.abs(vf) < 0.25) vf = 0;
  v.vx = fx * vf + lx * vl;
  v.vz = fz * vf + lz * vl;

  // --- 向きの更新(ここが「曲がる」) ---
  let yawTarget = v.steer * yawMax(av) * (vf >= 0 ? 1 : -1);
  // 滑りすぎているときはハンドルの効きが落ちる(スピン防止)
  const slipAbs = Math.atan2(Math.abs(vl), Math.max(av, 3));
  yawTarget *= clamp(1 - (slipAbs - 0.5) / 0.55, 0.2, 1);
  if (hand) yawTarget *= 1.6;
  // 車体が進行方向にそろおうとする力(安定性)
  const stab = hand ? 0.15 : 1.5;
  yawTarget += (stab * vl) / Math.max(av, 6) * (vf >= 0 ? 1 : 0);
  v.yawRate += (yawTarget - v.yawRate) * (1 - Math.exp(-9 * dt));
  v.h = wrapAngle(v.h + v.yawRate * dt);

  // --- 位置の更新 ---
  v.x += v.vx * dt;
  v.z += v.vz * dt;

  // --- 読み取り用の値 ---
  const nsin = Math.sin(v.h), ncos = Math.cos(v.h);
  v.vf = v.vx * nsin + v.vz * ncos;
  v.vl = v.vx * ncos - v.vz * nsin;
  v.speed = Math.hypot(v.vx, v.vz);
  v.slip = Math.atan2(Math.abs(v.vl), Math.max(Math.abs(v.vf), 3));
  v.drifting = Math.abs(v.vl) > 4.5 && v.speed > 12;
  v.braking = brk > 0 && vf > 0.8;
  v.throttle = thr;
  v.wheelAngle += (v.vf / 0.34) * dt;
  v.steerAngle = v.steer * 0.5;
  // 見た目の傾き(旋回で外側に傾く、加減速で前後に傾く)
  const rollT = clamp(-v.yawRate * v.vf * 0.0016, -0.07, 0.07);
  v.roll += (rollT - v.roll) * (1 - Math.exp(-8 * dt));
  const pitchT = clamp(-a * 0.0016, -0.05, 0.05);
  v.pitch += (pitchT - v.pitch) * (1 - Math.exp(-8 * dt));
}
