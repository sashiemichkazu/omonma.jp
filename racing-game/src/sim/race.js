// レースの進行:周回判定・ラップタイム・順位・衝突処理(画面に依存しない)
import { gridSlot } from './track.js';
import { createVehicle, stepVehicle } from './vehicle.js';
import { createTrackState, updateTrackState, collideWalls, collideCars } from './world.js';

export const TOTAL_LAPS = 3;

export class Race {
  /**
   * @param track   コース
   * @param entries [{ id, name, color, isPlayer, driver }]  driver はAI(isPlayerならnull)
   */
  constructor(track, entries) {
    this.track = track;
    this.cars = entries.map((e) => ({
      ...e,
      v: createVehicle(),
      st: createTrackState(),
      cp: 0, prevS: 0,
      lapsDone: 0, lapStart: 0, lapTimes: [],
      finished: false, finishTime: 0, rank: 1,
      wrongWay: false, lastImpact: 0,
    }));
    this.listeners = { lap: [], finish: [], impact: [] };
    this.reset();
  }

  on(type, fn) { this.listeners[type].push(fn); }
  emit(type, ...args) { for (const f of this.listeners[type]) f(...args); }

  // スタート前の整列
  reset() {
    this.time = 0;
    this.running = false;
    this.allFinished = false;
    this.finishCount = 0;
    const L = this.track.length;
    this.cars.forEach((c, n) => {
      // 並び順: 先頭は自分(プレイヤー)、続けてCPUを2列に並べる
      const slot = gridSlot(this.track, Math.floor(n / 2), n % 2);
      c.v = createVehicle(slot.x, slot.z, slot.h);
      c.st = createTrackState();
      updateTrackState(this.track, c.v, c.st);
      c.prevS = ((c.st.s % L) + L) % L;
      c.cp = c.prevS - L;     // スタートラインの手前なのでマイナスから始まる
      c.lapsDone = 0;
      c.lapStart = 0;
      c.lapTimes = [];
      c.bestLap = Infinity;
      c.finished = false;
      c.finishTime = 0;
      c.wrongWay = false;
      c.lastImpact = 0;
      if (c.driver) c.driver.reset();
    });
    this.updateRanks();
  }

  start() { this.running = true; this.time = 0; }

  // 1回分の物理ステップ。playerInput はプレイヤーの操作
  step(dt, playerInput) {
    const track = this.track;
    this.lastDt = dt;
    if (this.running) this.time += dt;

    for (const c of this.cars) {
      let input;
      if (!this.running) {
        input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
      } else if (c.isPlayer) {
        input = c.finished ? { throttle: 0, brake: 0.35, steer: 0, handbrake: false } : playerInput;
      } else {
        input = c.driver.drive(c, this);
      }
      if (this.running || c.v.speed > 0.01) {
        stepVehicle(c.v, input, dt);
      }
      updateTrackState(track, c.v, c.st);
      const imp = collideWalls(track, c.v, c.st);
      if (imp > 0) {
        c.lastImpact = imp;
        if (imp > 3) this.emit('impact', c, imp, 'wall');
      }
      this.trackProgress(c);
    }

    // 車どうしの衝突
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const imp = collideCars(cs[i].v, cs[j].v);
      if (imp > 3) {
        if (cs[i].isPlayer) this.emit('impact', cs[i], imp, 'car');
        else if (cs[j].isPlayer) this.emit('impact', cs[j], imp, 'car');
      }
    }
    this.updateRanks();
  }

  // 進んだ距離を積み上げ、ゴールラインを通過したか判定
  trackProgress(c) {
    const L = this.track.length;
    let s = ((c.st.s % L) + L) % L;
    let d = s - c.prevS;
    if (d < -L / 2) d += L;       // ラインを越えて 0 に戻った
    else if (d > L / 2) d -= L;   // 逆走でラインを戻った
    const before = c.cp;
    c.cp += d;
    c.prevS = s;

    // 逆走の検出(進行方向と反対向きに速く動いている)
    const i = c.st.i;
    const along = c.v.vx * this.track.tx[i] + c.v.vz * this.track.tz[i];
    c.wrongWay = along < -4;

    if (c.finished) return;
    const lapsNow = c.cp >= 0 ? Math.floor(c.cp / L) : 0;
    if (lapsNow > c.lapsDone) {
      // ラインを越えた瞬間の時刻を、前フレームとの差から補間して精度を上げる
      const lineCp = lapsNow * L;
      const frac = d !== 0 ? (c.cp - lineCp) / d : 0;
      const tCross = this.time - frac * (this.lastDt || 0);
      c.lapsDone = lapsNow;
      const lapTime = tCross - c.lapStart;
      c.lapStart = tCross;
      c.lapTimes.push(lapTime);
      const isBest = lapTime < c.bestLap;
      if (isBest) c.bestLap = lapTime;
      if (lapsNow >= TOTAL_LAPS) {
        c.finished = true;
        c.finishTime = tCross;
        this.finishCount++;
        this.emit('lap', c, lapsNow, lapTime, isBest);
        this.emit('finish', c);
      } else {
        this.emit('lap', c, lapsNow, lapTime, isBest);
      }
    }
  }

  updateRanks() {
    const order = this.order || (this.order = this.cars.slice());
    order.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.cp - a.cp;
    });
    order.forEach((c, i) => { c.rank = i + 1; });
  }

  get player() { return this.cars.find((c) => c.isPlayer); }

  // 表示用:今何周目か(1〜TOTAL_LAPS)
  lapOf(c) { return Math.min(TOTAL_LAPS, c.lapsDone + 1); }
  // いまのラップの経過時間
  currentLapTime(c) { return c.finished ? c.lapTimes[c.lapTimes.length - 1] : Math.max(0, this.time - c.lapStart); }
}
