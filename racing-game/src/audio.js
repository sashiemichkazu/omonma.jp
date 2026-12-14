// 音(Web Audio)。音声ファイルは使わず、すべて波形をコードで作る。
//  - エンジン音: のこぎり波+矩形波+低音を重ね、回転数に合わせて高さを変える(ギア段もある)
//  - タイヤ音(ドリフト): ノイズをバンドパスで絞って「キュー」という音に
//  - 芝生・風・衝突・カウントダウン・ファンファーレ

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ギアごとの上限速度(m/s)。エンジン音の高さを「速度とギア」から決めるのに使う
const GEAR_TOP = [15, 27, 39, 51, 62, 76];

function gearRpm(speed, prev) {
  // ヒステリシス付きでギアを決める
  let g = prev.gear;
  while (g < GEAR_TOP.length - 1 && speed > GEAR_TOP[g] * 0.97) g++;
  while (g > 0 && speed < GEAR_TOP[g - 1] * 0.72) g--;
  const lo = g === 0 ? 0 : GEAR_TOP[g - 1] * 0.62;
  const hi = GEAR_TOP[g];
  const rpm = clamp((speed - lo) / (hi - lo), 0, 1);
  return { gear: g, rpm: 0.2 + 0.8 * rpm };
}

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
    this.state = { gear: 0, rpm: 0.2 };
    this.rivals = [];
  }

  // ユーザーの操作(キー・クリック)のあとに呼ぶ必要がある
  init(rivalCount = 3) {
    if (this.ready) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);

    // ノイズ素材(2秒をループ)
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { // ピンクノイズ(柔らかい)に近づける
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913;
      data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25;
    }
    this.whiteBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const wd = this.whiteBuf.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;

    this.buildEngine();
    this.buildTires();
    this.buildAmbient();
    for (let i = 0; i < rivalCount; i++) this.rivals.push(this.buildRival());
    this.ready = true;
    if (ctx.state === 'suspended') ctx.resume();
  }

  noiseSource(white = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = white ? this.whiteBuf : this.noiseBuf;
    s.loop = true;
    s.loopStart = Math.random();
    s.start();
    return s;
  }

  // ---------- エンジン ----------
  buildEngine() {
    const ctx = this.ctx;
    const saw = ctx.createOscillator(); saw.type = 'sawtooth';
    const sq = ctx.createOscillator(); sq.type = 'square';
    const sub = ctx.createOscillator(); sub.type = 'triangle';
    const gSaw = ctx.createGain(); gSaw.gain.value = 0.5;
    const gSq = ctx.createGain(); gSq.gain.value = 0.22;
    const gSub = ctx.createGain(); gSub.gain.value = 0.55;
    // ひずませて太い音に
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = (i / 255) * 2 - 1; curve[i] = Math.tanh(x * 2.4); }
    shaper.curve = curve;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5;
    const out = ctx.createGain(); out.gain.value = 0;
    saw.connect(gSaw); sq.connect(gSq); sub.connect(gSub);
    gSaw.connect(shaper); gSq.connect(shaper); gSub.connect(shaper);
    shaper.connect(lp); lp.connect(out); out.connect(this.master);
    // 小刻みな振動(エンジンのガサつき)
    const lfo = ctx.createOscillator(); lfo.frequency.value = 22;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.08;
    lfo.connect(lfoGain); lfoGain.connect(out.gain);
    saw.start(); sq.start(); sub.start(); lfo.start();
    this.engine = { saw, sq, sub, lp, out, lfo };
  }

  // ---------- タイヤ・芝・風 ----------
  buildTires() {
    const ctx = this.ctx;
    const n1 = this.noiseSource(true), n2 = this.noiseSource(true);
    const bp1 = ctx.createBiquadFilter(); bp1.type = 'bandpass'; bp1.Q.value = 9; bp1.frequency.value = 1500;
    const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.Q.value = 14; bp2.frequency.value = 2600;
    const g1 = ctx.createGain(); g1.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0;
    n1.connect(bp1); bp1.connect(g1); g1.connect(this.master);
    n2.connect(bp2); bp2.connect(g2); g2.connect(this.master);
    // 音程をゆらして「キュルル」感を出す
    const wob = ctx.createOscillator(); wob.frequency.value = 13;
    const wobG = ctx.createGain(); wobG.gain.value = 140;
    wob.connect(wobG); wobG.connect(bp1.frequency); wob.start();
    this.tire = { bp1, bp2, g1, g2 };
  }

  buildAmbient() {
    const ctx = this.ctx;
    // 芝生のガタガタ
    const nr = this.noiseSource();
    const lpr = ctx.createBiquadFilter(); lpr.type = 'lowpass'; lpr.frequency.value = 500;
    const gr = ctx.createGain(); gr.gain.value = 0;
    nr.connect(lpr); lpr.connect(gr); gr.connect(this.master);
    // 風
    const nw = this.noiseSource();
    const bpw = ctx.createBiquadFilter(); bpw.type = 'bandpass'; bpw.frequency.value = 700; bpw.Q.value = 0.6;
    const gw = ctx.createGain(); gw.gain.value = 0;
    nw.connect(bpw); bpw.connect(gw); gw.connect(this.master);
    this.rumble = { g: gr, lp: lpr };
    this.wind = { g: gw, bp: bpw };
  }

  // ---------- ライバル車のエンジン(遠くの音) ----------
  buildRival() {
    const ctx = this.ctx;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.5;
    const g = ctx.createGain(); g.gain.value = 0;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const mix = ctx.createGain(); mix.gain.value = 0.5;
    o1.connect(mix); o2.connect(mix); mix.connect(lp); lp.connect(g);
    if (pan) { g.connect(pan); pan.connect(this.master); } else g.connect(this.master);
    o1.start(); o2.start();
    return { o1, o2, lp, g, pan, state: { gear: 0, rpm: 0.2 } };
  }

  // ---------- 毎フレーム ----------
  update(race, camera, dt) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const p = race.player, v = p.v;
    const speed = Math.abs(v.vf);
    const throttle = v.throttle;

    // エンジン回転数
    const gr = gearRpm(speed, this.state);
    this.state.gear = gr.gear;
    let target = gr.rpm;
    if (speed < 10) target = Math.max(target, 0.22 + throttle * 0.5); // 発進時の空ぶかし
    else target -= (1 - throttle) * 0.06;
    // 変速のときにストンと落ちる
    if (gr.gear !== this._lastGear) { if (this._lastGear != null && gr.gear > this._lastGear) this.state.rpm -= 0.22; this._lastGear = gr.gear; }
    this.state.rpm += (target - this.state.rpm) * (1 - Math.exp(-11 * dt));
    const rpm = this.state.rpm;
    const f = 36 + rpm * 165;
    const e = this.engine;
    e.saw.frequency.setTargetAtTime(f, t, 0.03);
    e.sq.frequency.setTargetAtTime(f * 2.005, t, 0.03);
    e.sub.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    e.lp.frequency.setTargetAtTime(380 + rpm * 1900 + throttle * 1500, t, 0.05);
    e.lfo.frequency.setTargetAtTime(14 + rpm * 40, t, 0.05);
    const running = race.running || p.finished;
    const vol = (running ? 0.25 : 0.12) + 0.2 * throttle + 0.08 * rpm;
    e.out.gain.setTargetAtTime(p.finished && speed < 2 ? 0.05 : vol, t, 0.06);

    // タイヤの鳴き
    const slide = clamp((Math.abs(v.vl) - 3.2) / 8, 0, 1) * clamp(speed / 14, 0, 1);
    const lock = v.braking && speed > 28 ? clamp((speed - 28) / 40, 0, 0.5) : 0;
    const squeal = v.onGrass ? 0 : Math.max(slide, lock);
    this.tire.g1.gain.setTargetAtTime(squeal * 0.33, t, 0.05);
    this.tire.g2.gain.setTargetAtTime(squeal * squeal * 0.2, t, 0.05);
    this.tire.bp1.frequency.setTargetAtTime(1100 + Math.min(1, speed / 60) * 900, t, 0.1);
    this.tire.bp2.frequency.setTargetAtTime(2200 + slide * 900, t, 0.1);

    // 芝生・風
    this.rumble.g.gain.setTargetAtTime(v.onGrass ? clamp(speed / 30, 0, 1) * 0.5 : 0, t, 0.08);
    this.rumble.lp.frequency.setTargetAtTime(250 + speed * 8, t, 0.1);
    const r = clamp(speed / 70, 0, 1);
    this.wind.g.gain.setTargetAtTime(r * r * 0.22, t, 0.1);
    this.wind.bp.frequency.setTargetAtTime(400 + r * 1400, t, 0.1);

    // ライバルのエンジン(近いほど大きく、左右に振る)
    camera.updateMatrixWorld();
    const e0 = camera.matrixWorld.elements; // 右ベクトル = 列0
    const rx = e0[0], rz = e0[2];
    let k = 0;
    for (const c of race.cars) {
      if (c.isPlayer) continue;
      const rv = this.rivals[k++];
      if (!rv) continue;
      const dx = c.v.x - v.x, dz = c.v.z - v.z;
      const dist = Math.hypot(dx, dz);
      const gr2 = gearRpm(Math.abs(c.v.vf), rv.state);
      rv.state.gear = gr2.gear;
      rv.state.rpm += (gr2.rpm - rv.state.rpm) * (1 - Math.exp(-8 * dt));
      // ドップラー効果(近づくと高く、遠ざかると低く)
      const closing = dist > 0.1 ? -((c.v.vx - v.vx) * dx + (c.v.vz - v.vz) * dz) / dist : 0;
      const dop = 1 + clamp(closing / 340, -0.12, 0.12);
      const ff = (34 + rv.state.rpm * 150) * dop;
      rv.o1.frequency.setTargetAtTime(ff, t, 0.05);
      rv.o2.frequency.setTargetAtTime(ff * 1.5, t, 0.05);
      rv.lp.frequency.setTargetAtTime(300 + rv.state.rpm * 1200, t, 0.05);
      const near = clamp(1 - dist / 90, 0, 1);
      rv.g.gain.setTargetAtTime(race.running ? near * near * 0.32 : 0, t, 0.08);
      if (rv.pan) rv.pan.pan.setTargetAtTime(clamp((dx * rx + dz * rz) / 25, -1, 1), t, 0.05);
    }
  }

  // ---------- 効果音 ----------
  tone(freq, dur, { type = 'square', vol = 0.25, at = 0, slideTo = null } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  countBeep() { this.tone(520, 0.2, { type: 'square', vol: 0.22 }); }
  goBeep() { this.tone(1040, 0.55, { type: 'square', vol: 0.26 }); this.tone(1040 * 1.5, 0.55, { type: 'triangle', vol: 0.15 }); }
  lapBeep() { this.tone(880, 0.12, { type: 'triangle', vol: 0.25 }); this.tone(1320, 0.18, { type: 'triangle', vol: 0.25, at: 0.11 }); }
  finishFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone(n, 0.28, { type: 'square', vol: 0.18, at: i * 0.13 }));
    this.tone(1046.5, 0.9, { type: 'triangle', vol: 0.2, at: notes.length * 0.13 });
  }

  impact(strength) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const k = clamp(strength / 25, 0.15, 1);
    const src = ctx.createBufferSource(); src.buffer = this.whiteBuf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400 + 1200 * k;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5 * k + 0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.3);
    this.tone(95, 0.25, { type: 'sine', vol: 0.55 * k + 0.1, slideTo: 38 });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ready) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.6, this.ctx.currentTime, 0.03);
    return this.muted;
  }
}
