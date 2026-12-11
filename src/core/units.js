// ████████████████████████████████████████████████████████████
// src/core/units.js — 全專案唯一的尺度與座標來源
//   1 格 = 1 world unit；three.js Y 軸朝上；時間一律毫秒。
//   所有數值以「QB 3D 地形原型」實測定案的值為準（見 docs/ARCHITECTURE.md §4）。
//   本檔不 import three.js，邏輯層與畫面層都能用。
// ████████████████████████████████████████████████████████████

// ── 地圖尺寸（同 v1.1 § 00）──
export const COLS = 20;
export const ROWS = 18;

// ── v1.1 的 2D 常數（只供對照／換算，3D 不直接用）──
export const TW = 56, TH = 28;
export const ELEV = { '-1': 10, '0': 10, '1': 10, '2': 20, '3': 30 };

// ── 地形種類（同 v1.1）──
export const TERRAIN = Object.freeze({ DEEP: -1, SHALLOW: 0, SAND: 1, GRASS: 2, STONE: 3 });
export const TERRAIN_KEYS = ['-1', '0', '1', '2', '3'];
export const OUTSIDE = -2;          // tileAt 在地圖外回傳的值（同 v1.1）

// ── 高度（原型定案值）──
// 陸地格：方塊頂面高度。水格：海床頂面高度（水面另見 WATER_Y）。
export const TILE_TOP = Object.freeze({ '-1': -0.55, '0': 0.0, '1': 0.28, '2': 0.56, '3': 0.84 });
export const WATER_Y = 0.17;        // 海面高度（略低於沙灘頂面）
export const BASE_Y = -1.15;        // 微縮模型底座（土層底部）
export const SWIM_Y = WATER_Y - 0.46; // 深海中角色腳底高度（約半身入水）
export const SLOPE_W = 0.85;        // 淺海→深海交界的海床斜坡寬度（格），只畫在深海格內
export const SEABED_Y = Object.freeze({ '0': TILE_TOP['0'], '-1': TILE_TOP['-1'] });

/** 地形「看得到的頂面」高度：陸地＝方塊頂面；水格＝水面。 */
export function topY(type) {
  const t = +type;
  if (t === -1 || t === 0) return WATER_Y;
  return TILE_TOP[t] ?? 0;
}
/** 海床（水格）或方塊頂面（陸地）高度。 */
export function groundY(type) { return TILE_TOP[+type] ?? 0; }
/** 角色站在這種地形上時腳底的高度：深海＝游泳高度，淺海＝海床（水約到腰），陸地＝頂面。 */
export function standY(type) {
  const t = +type;
  if (t === -1) return SWIM_Y;
  return TILE_TOP[t] ?? 0;
}

// ── 格子 ↔ world ──
// 地圖中心在原點；格子中心 x = gx - (COLS-1)/2、z = gy - (ROWS-1)/2。
// 因為 COLS、ROWS 都是偶數，格子邊界剛好落在整數座標上（例：gx=0 佔 x∈[-10,-9]）。
export const HALF_X = (COLS - 1) / 2;   // 9.5
export const HALF_Z = (ROWS - 1) / 2;   // 8.5

/**
 * 格子 → world。type 省略時 y = 0；給 type 時 y = standY(type)（角色／物件放置高度）。
 * @returns {{x:number, y:number, z:number}}
 */
export function gridToWorld(gx, gy, type) {
  return { x: gx - HALF_X, y: type === undefined ? 0 : standY(type), z: gy - HALF_Z };
}
/** world → 最近的格子（可能在地圖外，需自行檢查範圍）。 */
export function worldToGrid(x, z) {
  return { gx: Math.round(x + HALF_X), gy: Math.round(z + HALF_Z) };
}
export function inBounds(gx, gy) { return gx >= 0 && gy >= 0 && gx < COLS && gy < ROWS; }

// ── 方向（同 v1.1）──
// dir 0 = gy-1（D／→，螢幕右上）、1 = gx+1（S／↓，螢幕右下）、2 = gy+1（A／←，螢幕左下）、3 = gx-1（W／↑，螢幕左上）
export const DIR_STEP = Object.freeze({ 0: [0, -1], 1: [1, 0], 2: [0, 1], 3: [-1, 0] });
/** glTF 模型預設面向 +Z；回傳讓模型面向 dir 的 rotation.y。 */
export function dirToYaw(dir) { return [Math.PI, Math.PI / 2, 0, -Math.PI / 2][dir & 3]; }

// ── 鏡頭（固定等角，同 v1.1 的 2:1 菱形）──
export const CAMERA_YAW_DEG = 45;
export const CAMERA_PITCH_DEG = 30;
// 鏡頭位於 target + CAM_DIR * 距離，CAM_DIR ∝ (1, √2·tan30°, 1)，即 (d, h, d)
export const CAM_DIR = (() => {
  const v = [1, Math.SQRT2 * Math.tan(Math.PI / 6), 1];
  const l = Math.hypot(...v);
  return Object.freeze(v.map(c => c / l));
})();

// ── 比例參考表（world unit；原型定案者標 ✓，其餘為暫定）──
export const SCALE = Object.freeze({
  characterHeight: 1.8,   // ✓ 小野人約 1.8 格（GLB 縮放 1.76）
  characterGlbScale: 1.76,// ✓
  palmHeight: 3.7,        // ✓ 椰子樹約 3.7 格、樹冠約 3 格寬（GLB 縮放 1.15 × 每棵 0.92–1.08）
  palmGlbScale: 1.15,     // ✓
  crabWidth: 0.35,        //   暫定
  gullWingspan: 1.0,      //   暫定
  rabbit: 0.45,           //   暫定
  shark: 2.2,             //   暫定
});

// ── 時間（毫秒）──
export const DAY_MS = 300000, TRANS_MS = 10000, NIGHT_MS = 30000;   // 同 v1.1 § 00b
export const CYCLE_MS = DAY_MS + TRANS_MS + NIGHT_MS + TRANS_MS;
export const LOGIC_STEP_MS = 1000 / 60;   // 邏輯固定 60Hz（同原型）
