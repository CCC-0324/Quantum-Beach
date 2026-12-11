// ═══════════════════════════════════════════════════════════════════════════
// src/render/quality.js — 品質分級 low / med / high
// ───────────────────────────────────────────────────────────────────────────
// ‧ 行動裝置預設 med，桌機預設 high；URL 參數 ?q=low|med|high 可覆寫。
// ‧ 執行中切換：quality.set('low')，會 emit 'quality:change'（harness 會重建後製與陰影）。
// ‧ 部件可以讀 quality.level / quality.settings 決定細節量（例如粒子數），但不要改它。
// ═══════════════════════════════════════════════════════════════════════════

export const QUALITY_LEVELS = Object.freeze(['low', 'med', 'high']);

/** 各級設定。數值暫定、可調（調整時同步更新 docs/ARCHITECTURE.md 的表格）。 */
export const QUALITY_PRESETS = Object.freeze({
  low: Object.freeze({
    maxPixelRatio: 1,
    antialias: false,      // 場景 pass 的 MSAA
    shadows: false,
    shadowMapSize: 0,
    outline: false,        // toon 輪廓線
    bloom: false,
    tiltShiftSamples: 0,   // 0 = 關閉 tilt-shift
    vignette: true,
    particleScale: 0.4,    // 給特效/植物部件參考的數量倍率
  }),
  med: Object.freeze({
    maxPixelRatio: 1.5,
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    outline: true,
    bloom: true,
    tiltShiftSamples: 8,
    vignette: true,
    particleScale: 0.7,
  }),
  high: Object.freeze({
    maxPixelRatio: 2,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    outline: true,
    bloom: true,
    tiltShiftSamples: 16,
    vignette: true,
    particleScale: 1,
  }),
});

export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iPadOS 13+ 回報為 Macintosh
  return /Macintosh/.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
}

/**
 * @param {{ level?: string, events?: any }} [opts]
 */
export function createQuality(opts = {}) {
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  let level = opts.level || params.get('q') || (isMobileDevice() ? 'med' : 'high');
  if (!QUALITY_LEVELS.includes(level)) level = 'med';

  const quality = {
    level,
    settings: QUALITY_PRESETS[level],
    events: opts.events ?? null,
    /** 依品質上限計算實際 pixelRatio */
    pixelRatio() {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      return Math.min(dpr, this.settings.maxPixelRatio);
    },
    set(next) {
      if (!QUALITY_LEVELS.includes(next) || next === this.level) return;
      this.level = next;
      this.settings = QUALITY_PRESETS[next];
      this.events?.emit('quality:change', { level: next, settings: this.settings });
    },
  };
  return quality;
}
