// 画面表示(HUD・ミニマップ・カウントダウン・リザルト)
import { TOTAL_LAPS } from './sim/race.js';

const $ = (id) => document.getElementById(id);

export function fmt(t) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`;
}

const ORD = ['', 'ST', 'ND', 'RD', 'TH'];

export class UI {
  constructor(track, cars) {
    this.el = {
      hud: $('hud'), lap: $('lap'), tTotal: $('tTotal'), tLap: $('tLap'), laplist: $('laplist'),
      pos: $('pos'), speed: $('speed'), bar: $('bar'), bestTotal: $('bestTotal'), bestLap: $('bestLap'),
      drift: $('drift'), count: $('count'), toast: $('toast'), wrong: $('wrong'),
      title: $('title'), titleRec: $('titleRec'), result: $('result'), rTitle: $('rTitle'), rTotal: $('rTotal'),
      rRank: $('rRank'), rNew: $('rNew'), rTable: $('rTable'), rLaps: $('rLaps'),
      speedlines: $('speedlines'), flashred: $('flashred'), muteTag: $('muteTag'), map: $('mapCanvas'),
    };
    this.cache = {};
    this.cars = cars;
    // 速度バー(20個の目盛り)
    for (let i = 0; i < 24; i++) {
      const d = document.createElement('i');
      if (i > 15) d.className = 'hotseg'; else if (i > 9) d.className = 'midseg';
      this.el.bar.appendChild(d);
    }
    this.segs = [...this.el.bar.children];
    this.buildMap(track);
    this.toastTimer = 0;
    this.redTimer = 0;
  }

  // 値が変わったときだけ書き換える(無駄なDOM更新を避ける)
  set(key, el, text) {
    if (this.cache[key] !== text) { this.cache[key] = text; el.textContent = text; }
  }
  setHTML(key, el, html) {
    if (this.cache[key] !== html) { this.cache[key] = html; el.innerHTML = html; }
  }

  // ---------- ミニマップ ----------
  buildMap(track) {
    const size = 320, pad = 22;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < track.N; i++) {
      x0 = Math.min(x0, track.x[i]); x1 = Math.max(x1, track.x[i]);
      z0 = Math.min(z0, track.z[i]); z1 = Math.max(z1, track.z[i]);
    }
    const scale = (size - pad * 2) / Math.max(x1 - x0, z1 - z0);
    const ox = (size - (x1 - x0) * scale) / 2, oz = (size - (z1 - z0) * scale) / 2;
    this.mapT = (x, z) => [ox + (x - x0) * scale, size - (oz + (z - z0) * scale)]; // 上が +z
    const base = document.createElement('canvas');
    base.width = base.height = size;
    const g = base.getContext('2d');
    g.lineJoin = 'round'; g.lineCap = 'round';
    const path = () => {
      g.beginPath();
      for (let i = 0; i <= track.N; i += 2) {
        const [px, py] = this.mapT(track.x[i % track.N], track.z[i % track.N]);
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
    };
    g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 16; path(); g.stroke();
    g.strokeStyle = '#c9ced8'; g.lineWidth = 10; path(); g.stroke();
    g.strokeStyle = '#4b5160'; g.lineWidth = 6; path(); g.stroke();
    // スタートライン
    const [sx, sy] = this.mapT(track.x[0], track.z[0]);
    g.fillStyle = '#fff'; g.fillRect(sx - 9, sy - 2, 18, 4);
    this.mapBase = base;
    this.mapCtx = this.el.map.getContext('2d');
  }

  drawMap(race) {
    const g = this.mapCtx;
    g.clearRect(0, 0, 320, 320);
    g.drawImage(this.mapBase, 0, 0);
    // 他の車 → 自分の順に描く(自分が一番上)
    const ordered = [...race.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const c of ordered) {
      const [px, py] = this.mapT(c.v.x, c.v.z);
      const col = '#' + c.color.toString(16).padStart(6, '0');
      g.beginPath();
      g.arc(px, py, c.isPlayer ? 11 : 8, 0, Math.PI * 2);
      g.fillStyle = col; g.fill();
      g.lineWidth = c.isPlayer ? 4 : 3;
      g.strokeStyle = c.isPlayer ? '#fff' : 'rgba(0,0,0,0.6)';
      g.stroke();
    }
  }

  // ---------- タイトル ----------
  showTitle(best) {
    this.el.title.classList.add('on');
    this.el.titleRec.textContent = best.total != null
      ? `ベスト: ${fmt(best.total)}  /  ベストラップ: ${fmt(best.lap)}`
      : 'まだ記録がありません。最初のタイムを刻もう!';
  }
  hideTitle() { this.el.title.classList.remove('on'); }

  showHud(on) { this.el.hud.classList.toggle('on', on); }

  // ---------- カウントダウン / メッセージ ----------
  countdown(text, go = false) {
    const e = this.el.count;
    e.textContent = text;
    e.className = 'num';
    void e.offsetWidth; // アニメーションをやり直す
    e.className = 'num ' + (go ? 'go pop' : 'pop');
  }

  toast(main, sub = '') {
    const e = this.el.toast;
    e.innerHTML = main + (sub ? `<span class="sub">${sub}</span>` : '');
    e.className = 'num';
    void e.offsetWidth;
    e.className = 'num show';
  }

  flashRed() { this.redTimer = 0.35; }

  muteTag(muted) {
    const e = this.el.muteTag;
    e.textContent = muted ? '🔇 音オフ (Mで切替)' : '🔊 音オン';
    e.classList.add('on');
    clearTimeout(this._mt);
    this._mt = setTimeout(() => e.classList.remove('on'), 1400);
  }

  // ---------- 毎フレームの更新 ----------
  update(race, best, dt) {
    const p = race.player;
    const v = p.v;
    const kmh = Math.round(v.speed * 3.6);
    this.set('speed', this.el.speed, String(kmh));
    // 速度バー
    const on = Math.round((Math.min(1, v.speed / 70)) * this.segs.length);
    if (this.cache.segOn !== on) {
      this.cache.segOn = on;
      this.segs.forEach((seg, i) => seg.classList.toggle('on', i < on));
    }

    const lap = race.lapOf(p);
    this.setHTML('lap', this.el.lap, `${lap}<small>/${TOTAL_LAPS}</small>`);
    this.set('tTotal', this.el.tTotal, fmt(race.running || p.finished ? (p.finished ? p.finishTime : race.time) : 0));
    this.set('tLap', this.el.tLap, fmt(race.running || p.finished ? race.currentLapTime(p) : 0));
    const lapBest = Math.min(...p.lapTimes, Infinity);
    this.setHTML('laplist', this.el.laplist, p.lapTimes.map((t, i) =>
      `<div class="row ${t === lapBest ? 'best' : ''}">L${i + 1} ${fmt(t)}</div>`).join(''));
    this.setHTML('pos', this.el.pos, `${p.rank}<small>${ORD[p.rank] || 'TH'} / ${race.cars.length}</small>`);
    this.set('bestTotal', this.el.bestTotal, fmt(best.total));
    this.set('bestLap', this.el.bestLap, fmt(best.lap));

    // 演出
    const ratio = Math.min(1, v.speed / 70);
    this.el.speedlines.style.opacity = String(Math.max(0, (ratio - 0.55) * 1.6).toFixed(2));
    this.el.drift.style.opacity = v.drifting && !v.onGrass ? '1' : '0';
    this.el.wrong.classList.toggle('on', p.wrongWay && v.speed > 6);
    if (this.redTimer > 0) {
      this.redTimer -= dt;
      this.el.flashred.style.opacity = String(Math.max(0, this.redTimer / 0.35).toFixed(2));
    } else if (this.cache.red !== 0) {
      this.el.flashred.style.opacity = '0';
    }
    this.drawMap(race);
  }

  // ---------- リザルト ----------
  showResult(race, best, newRecord) {
    const p = race.player;
    this.el.result.classList.add('on');
    this.updateResult(race, best, newRecord);
  }
  hideResult() { this.el.result.classList.remove('on'); }
  updateResult(race, best, newRecord) {
    const p = race.player;
    const word = ['', '優勝!', '2位', '3位', '4位'][p.rank];
    this.set('rTitle', this.el.rTitle, p.rank === 1 ? 'WINNER!' : 'FINISH!');
    this.set('rTotal', this.el.rTotal, fmt(p.finishTime));
    this.set('rRank', this.el.rRank, `${p.rank}位 / ${race.cars.length}台  ${p.rank === 1 ? '— 優勝!' : ''}`);
    this.setHTML('rNew', this.el.rNew, newRecord.total ? '<span class="newrec num">NEW RECORD!</span>'
      : newRecord.lap ? '<span class="newrec num">BEST LAP!</span>' : '');
    const rows = [...race.cars].sort((a, b) => a.rank - b.rank).map((c) => {
      const t = c.finished ? fmt(c.finishTime) : '走行中…';
      const name = c.isPlayer ? 'YOU' : c.name;
      const dot = `<span style="display:inline-block;width:1.2vmin;height:1.2vmin;border-radius:50%;background:#${c.color.toString(16).padStart(6, '0')};margin-right:1vmin"></span>`;
      return `<tr class="${c.isPlayer ? 'me' : ''}"><td class="num">${c.rank}</td><td>${dot}${name}</td><td class="num">${t}</td></tr>`;
    }).join('');
    this.setHTML('rTable', this.el.rTable, rows);
    const lapBest = Math.min(...p.lapTimes);
    this.setHTML('rLaps', this.el.rLaps, p.lapTimes.map((t, i) =>
      `<span class="${t === lapBest ? 'best' : ''}">L${i + 1} ${fmt(t)}</span>`).join('　'));
  }
}
