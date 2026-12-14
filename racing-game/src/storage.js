// ベストタイムをブラウザ(localStorage)に保存する
const KEY = 'omonma-racer-best-v1';

export function loadBest() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { total: null, lap: null };
    const d = JSON.parse(raw);
    return {
      total: typeof d.total === 'number' ? d.total : null,
      lap: typeof d.lap === 'number' ? d.lap : null,
    };
  } catch {
    return { total: null, lap: null };
  }
}

export function saveBest(best) {
  try {
    localStorage.setItem(KEY, JSON.stringify(best));
  } catch {
    /* 保存できない環境(プライベートモードなど)では何もしない */
  }
}
