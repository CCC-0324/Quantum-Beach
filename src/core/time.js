// ═══════════════════════════════════════════════════════════════════════════
// src/core/time.js — 遊戲時鐘 + 晝夜週期狀態機（不依賴 three.js）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 時間單位一律毫秒。
// ‧ nowMs 是「遊戲時間」：暫停時不前進，所以動畫與邏輯都應使用 time.nowMs，
//   不要直接呼叫 performance.now()。
// ‧ 晝夜週期常數沿用 v1.1 § 00b：白天 300000ms → 轉換 10000ms → 夜晚 30000ms
//   → 轉換 10000ms → 循環。週期只產生狀態（phase、nightFactor），
//   燈光與材質的反應在 src/render/daynight.js。
// ═══════════════════════════════════════════════════════════════════════════

/** 單幀 dt 上限（ms），避免切換分頁回來時暴衝 */
export const MAX_DT_MS = 100;

/**
 * 建立遊戲時鐘。
 * @param {{ startMs?: number }} [opts]
 */
export function createTime(opts = {}) {
  const time = {
    /** 遊戲時間（ms），暫停時不前進 */
    nowMs: opts.startMs ?? 0,
    /** 這一幀的遊戲時間差（ms），暫停時為 0 */
    dtMs: 0,
    /** 已渲染幀數 */
    frame: 0,
    paused: false,
    /** 時間倍率（debug 用；1 = 正常） */
    timeScale: 1,
    _lastReal: null,

    /** 每幀呼叫一次（harness / 主迴圈負責），傳入 performance.now() */
    tick(realNowMs) {
      if (this._lastReal === null) this._lastReal = realNowMs;
      let realDt = realNowMs - this._lastReal;
      this._lastReal = realNowMs;
      if (!(realDt >= 0)) realDt = 0;
      if (realDt > MAX_DT_MS) realDt = MAX_DT_MS;
      this.dtMs = this.paused ? 0 : realDt * this.timeScale;
      this.nowMs += this.dtMs;
      this.frame++;
      return this.dtMs;
    },
    pause() { this.paused = true; },
    resume() { this.paused = false; },
    setPaused(p) { this.paused = !!p; },
  };
  return time;
}

// ── 晝夜週期（v1.1 § 00b）────────────────────────────────────────────────
export const NIGHT_DAY_MS = 300000;   // 白天持續 5 分鐘
export const NIGHT_TRANS_MS = 10000;  // 白天/夜晚轉換 10 秒
export const NIGHT_NIGHT_MS = 30000;  // 夜晚持續 30 秒
export const DAY_CYCLE_MS = NIGHT_DAY_MS + NIGHT_TRANS_MS + NIGHT_NIGHT_MS + NIGHT_TRANS_MS;

/** @typedef {'day'|'toNight'|'night'|'toDay'} NightPhase */

/**
 * 晝夜週期狀態機。行為與 v1.1 updateNightCycle 相同。
 *   const cycle = createDayCycle(time.nowMs);
 *   cycle.update(time.nowMs);   // 每幀
 *   cycle.nightFactor            // 0 = 全白天、1 = 全夜晚
 *   cycle.phase                  // 'day' | 'toNight' | 'night' | 'toDay'
 * 量子地圖恆為白天：由邏輯層呼叫 cycle.setSuppressed(true)。
 */
export function createDayCycle(startMs = 0) {
  const cycle = {
    /** @type {NightPhase} */
    phase: 'day',
    phaseStart: startMs,
    nightFactor: 0,
    /** debug 覆寫：null = 依時間運作；0..1 = 固定 nightFactor */
    override: null,
    /** true 時強制白天（量子地圖） */
    suppressed: false,

    update(nowMs) {
      if (this.override !== null) {
        const t = this.override;
        this.nightFactor = t;
        this.phase = t <= 0 ? 'day' : t >= 1 ? 'night' : 'toNight';
        return this;
      }
      const el = nowMs - this.phaseStart;
      switch (this.phase) {
        case 'day':
          this.nightFactor = 0;
          if (el >= NIGHT_DAY_MS) { this.phase = 'toNight'; this.phaseStart = nowMs; }
          break;
        case 'toNight':
          this.nightFactor = Math.min(1, el / NIGHT_TRANS_MS);
          if (el >= NIGHT_TRANS_MS) { this.nightFactor = 1; this.phase = 'night'; this.phaseStart = nowMs; }
          break;
        case 'night':
          this.nightFactor = 1;
          if (el >= NIGHT_NIGHT_MS) { this.phase = 'toDay'; this.phaseStart = nowMs; }
          break;
        default: // toDay
          this.nightFactor = Math.max(0, 1 - el / NIGHT_TRANS_MS);
          if (el >= NIGHT_TRANS_MS) { this.nightFactor = 0; this.phase = 'day'; this.phaseStart = nowMs; }
      }
      if (this.suppressed) this.nightFactor = 0;
      return this;
    },

    /** 回到白天起點（新遊戲 / 過場） */
    reset(nowMs) {
      this.phase = 'day'; this.phaseStart = nowMs; this.nightFactor = 0;
    },

    /**
     * debug：固定時間。t 可為 0..1（0 白天、0.5 黃昏、1 夜晚）、
     * 'day' | 'dusk' | 'night'，或 null 解除覆寫。
     */
    setOverride(t) {
      if (t === null || t === undefined) { this.override = null; return; }
      if (t === 'day') t = 0; else if (t === 'dusk') t = 0.5; else if (t === 'night') t = 1;
      t = Number(t);
      this.override = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : null;
    },

    setSuppressed(s) { this.suppressed = !!s; },
  };
  return cycle;
}
