// ████████████████████████████████████████████████████████████
// src/core/time.js — 遊戲時鐘（毫秒）
//   nowMs：遊戲時間（暫停時不前進）；dtMs：本幀經過時間（上限 100ms，避免切回分頁時暴衝）
//   realMs：真實時間（performance.now）。scale 可做慢動作。
// ████████████████████████████████████████████████████████████
export function createTime({ maxDtMs = 100 } = {}) {
  let last = null;
  const t = {
    nowMs: 0, dtMs: 0, realMs: 0, paused: false, scale: 1, frame: 0,
    /** 每幀呼叫一次（傳 requestAnimationFrame 的時間戳或 performance.now()） */
    tick(realNow = performance.now()) {
      const raw = last === null ? 0 : Math.min(maxDtMs, Math.max(0, realNow - last));
      last = realNow; t.realMs = realNow;
      t.dtMs = t.paused ? 0 : raw * t.scale;
      t.nowMs += t.dtMs; t.frame++;
      return t.dtMs;
    },
    pause() { t.paused = true; },
    resume() { t.paused = false; },
    setScale(s) { t.scale = Math.max(0, s); },
  };
  return t;
}
