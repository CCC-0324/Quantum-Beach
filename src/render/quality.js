// ████████████████████████████████████████████████████████████
// src/render/quality.js — 品質分級 low / med / high
//   預設：桌機 high（＝原型的設定）、行動裝置 med。網址 ?q=low|med|high 可強制。
//   設定物件是唯讀資料；要切換品質請呼叫 applyQuality（測試台的 GUI 會做）。
// ████████████████████████████████████████████████████████████
export const QUALITY = Object.freeze({
  low:  Object.freeze({ name: 'low',  pixelRatioMax: 1.0,  shadows: false, shadowMapSize: 1024, shadowRadius: 1, post: false, tiltShift: false, bloom: false, blurSigma: 2, blurScale: 0.5, antialias: false }),
  med:  Object.freeze({ name: 'med',  pixelRatioMax: 1.25, shadows: true,  shadowMapSize: 1024, shadowRadius: 2, post: true,  tiltShift: true,  bloom: false, blurSigma: 3, blurScale: 0.5, antialias: true }),
  high: Object.freeze({ name: 'high', pixelRatioMax: 1.5,  shadows: true,  shadowMapSize: 2048, shadowRadius: 3, post: true,  tiltShift: true,  bloom: true,  blurSigma: 4, blurScale: 0.5, antialias: true }),
});

export function isMobile() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
}

/** 依網址參數與裝置決定品質 */
export function pickQuality(search = location.search) {
  const q = new URLSearchParams(search).get('q');
  if (q && QUALITY[q]) return QUALITY[q];
  return isMobile() ? QUALITY.med : QUALITY.high;
}
