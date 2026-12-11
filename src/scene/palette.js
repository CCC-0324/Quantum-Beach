// ═══════════════════════════════════════════════════════════════════════════
// src/scene/palette.js — M2 場景色票（v1.1 § 00 COLOR / COLOR_QUANTUM / PATTERN_STYLE）
// ───────────────────────────────────────────────────────────────────────────
// ‧ V1_COLOR / V1_COLOR_QUANTUM / V1_PATTERN_STYLE：v1.1 原值，僅供參考與對照。
// ‧ SCENE_COLORS：3D 版實際使用的顏色（sRGB hex）。頂面沿用 v1.1；側面改由光照
//   產生明暗（太陽從螢幕右上照來 → +X 面亮、+Z 面暗，與 v1.1 left 暗 / right 亮相同），
//   所以側面只給「材質本色」，比 v1.1 的 left/right 亮。
// ‧ 量子配色：保留紋理（明度變化），只換色相 → 見 terrain.js 的 quantumRecolor。
// ═══════════════════════════════════════════════════════════════════════════

/** v1.1 COLOR（原值） */
export const V1_COLOR = Object.freeze({
  '-1': { top: '#0b2f52', left: '#061c33', right: '#092540' },
  '0': { top: '#38bdf8', left: '#0369a1', right: '#0284c7' },
  '1': { top: '#f5dfa0', left: '#b5935a', right: '#d4aa6a' },
  '2': { top: '#5cd67a', left: '#1a7a35', right: '#22a048' },
  '3': { top: '#c8cdd4', left: '#5a6070', right: '#8a909a' },
});

/** v1.1 COLOR_QUANTUM（原值）：深紫黑 / 亮紫 / 霓虹粉 / 琥珀金 / 天藍 */
export const V1_COLOR_QUANTUM = Object.freeze({
  '-1': { top: '#1a0a3e', left: '#0d0520', right: '#12072b' },
  '0': { top: '#a855f7', left: '#7c3aed', right: '#8b5cf6' },
  '1': { top: '#f472b6', left: '#db2777', right: '#ec4899' },
  '2': { top: '#fbbf24', left: '#d97706', right: '#f59e0b' },
  '3': { top: '#38bdf8', left: '#0284c7', right: '#0ea5e9' },
});

/** v1.1 草地/石地圖紋色（原值） */
export const V1_PATTERN_STYLE = Object.freeze({
  '2': 'rgba(20,90,40,0.12)',
  '3': 'rgba(90,100,130,0.15)',
});

/** 3D 版場景色票（sRGB hex；頂面以 docs/ART_DIRECTION.md § 2.1 的 3D 基本色為準） */
export const SCENE_COLORS = Object.freeze({
  sand: {
    top: '#f2d79b',        // ART_DIRECTION 2.1 的 3D 基本色（v1.1 COLOR[1].top #f5dfa0）
    wet: '#c9a96e',        // 靠海濕沙
    side: '#e2c58a',       // 側面本色（光照再壓暗）
    grainDark: '#b8975e',
  },
  grass: {
    top: '#62c97c',        // ART_DIRECTION 3D 基本色（v1.1 COLOR[2].top #5cd67a）
    light: '#7fe08e',
    dark: '#3fb862',
    vein: '#145a28',       // v1.1 PATTERN_STYLE[2] 的顏色
    side: '#3fae5c',
    soil: '#8c6a43',       // 側面下方土層
  },
  stone: {
    top: '#bcc2ca',        // ART_DIRECTION 3D 基本色（v1.1 COLOR[3].top #c8cdd4）
    crack: '#5a6482',      // v1.1 PATTERN_STYLE[3] 的顏色
    side: '#aab0ba',
  },
  seabed: {
    shallow: '#d9c38d',    // 淺海海床（ART_DIRECTION）
    deep: '#2c4a5a',       // 深海海床（ART_DIRECTION）
    side: '#b49c6c',
  },
  base: '#4a3a2a',         // 底座底面
  water: {
    shore: '#8fe6f2',      // 岸邊極淺處
    shallow: '#38bdf8',    // v1.1 COLOR[0].top（ART_DIRECTION 同）
    deep: '#1b4f7a',       // ART_DIRECTION 深海水色（v1.1 COLOR[-1].top #0b2f52）
    foam: '#ffffff',
  },
  sparkle: '#fffbe6',      // v1.1 rgba(230,230,220)，提亮給 bloom
  rain: { day: '#d7e6f8', night: '#afc8e6' },      // v1.1 雨絲色
  whirlpool: {
    dark: '#0a1432',       // rgba(10,20,50)
    arm: '#3264aa',        // rgba(50,100,170)
    core: '#050c23',       // rgba(5,12,35)
    ripple: '#4682c8',     // rgba(70,130,200)
  },
  highlight: {
    normal: '#ffffff',     // 懸停（一般）
    throw: '#ff783c',      // rgba(255,120,60) 投擲模式
    green: '#3cdc50',      // rgba(60,220,80) 可製作籃子
    blue: '#46a0ff',       // rgba(70,160,255) 可製作漁網
    white: '#ffffff',      // 可蓋沙堡
  },
});

/** 量子配色（頂面色；側面由光照壓暗）——直接取 v1.1 COLOR_QUANTUM.top */
export const QUANTUM_TOP = Object.freeze({
  '-1': V1_COLOR_QUANTUM['-1'].top,
  '0': V1_COLOR_QUANTUM['0'].top,
  '1': V1_COLOR_QUANTUM['1'].top,
  '2': V1_COLOR_QUANTUM['2'].top,
  '3': V1_COLOR_QUANTUM['3'].top,
});

/** hex → [r, g, b]（0..1，sRGB） */
export function hexToRGB(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
