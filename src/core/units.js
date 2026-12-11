// ═══════════════════════════════════════════════════════════════════════════
// src/core/units.js — 唯一的尺度與座標來源（M0 Core 契約）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 本檔不得 import three.js：遊戲邏輯（src/logic/）也會使用它。
// ‧ 1 格 = 1 world unit，three.js Y 軸朝上。
// ‧ 格子 (gx, gy) → world：x = gx - (COLS-1)/2，z = gy - (ROWS-1)/2。
// ‧ 螢幕方向（與 v1.1 相同）：gx+1 → 螢幕右下、gy+1 → 螢幕左下。
//   鏡頭位於 target + (d, h, d)，所以 +X 指向螢幕右下、+Z 指向螢幕左下。
// ‧ 時間單位一律毫秒（ms）。
// 標示「暫定、可調」的數值只能在整合時統一修改（見 docs/ARCHITECTURE.md）。
// ═══════════════════════════════════════════════════════════════════════════

/** 地圖尺寸（沿用 v1.1） */
export const COLS = 20;
export const ROWS = 18;

/** 地形種類（數值沿用 v1.1 MAP 內容；-2 = 地圖外，tileAt 越界回傳值） */
export const TERRAIN = Object.freeze({
  VOID: -2,
  DEEP: -1,     // 深海
  SHALLOW: 0,   // 淺海
  SAND: 1,      // 沙地
  GRASS: 2,     // 草地
  STONE: 3,     // 石地
});
export const TERRAIN_TYPES = Object.freeze([-1, 0, 1, 2, 3]);
export const TERRAIN_NAMES = Object.freeze({ '-1': 'deep', '0': 'shallow', '1': 'sand', '2': 'grass', '3': 'stone' });

/** 水面高度（深海與淺海共用；暫定、可調） */
export const WATER_Y = 0.22;

/**
 * 各地形「頂面」高度（暫定、可調）。水格回傳水面高度。
 * 換算依據：v1.1 ELEV = {-1:10, 0:10, 1:10, 2:20, 3:30}px，每 10px 高差 ≈ 0.29u。
 */
export const TOP_Y = Object.freeze({ '-1': WATER_Y, '0': WATER_Y, '1': 0.29, '2': 0.58, '3': 0.87 });

/** 海床高度（暫定、可調） */
export const SEABED_Y = Object.freeze({ '-1': -1.2, '0': -0.25 });

/** 地形底座的底面高度（所有地形方塊延伸到這裡；暫定、可調，M2 可提出修改） */
export const BASE_Y = -1.4;

/**
 * 物件比例參考表（暫定、可調），單位 world unit。
 * v1.1 角色視覺約 2.3u；微縮風縮小為 1.6u。
 */
export const SCALE = Object.freeze({
  characterHeight: 1.6,
  coconutTreeHeight: 5.0,
  crabWidth: 0.35,
  seagullWingspan: 1.0,
  rabbitHeight: 0.45,
  sharkLength: 2.2,
});

// ── v1.1 像素 ↔ world 換算（移植 v1.1 的像素偏移量時使用）─────────────
/** v1.1 的地磚尺寸（px） */
export const V1_TW = 56;
export const V1_TH = 28;
/** v1.1 在 1280×720 畫布上，1 world unit 對應的螢幕水平像素（= TW / √2） */
export const V1_PX_PER_UNIT = V1_TW / Math.SQRT2; // ≈ 39.6
/** 鏡頭俯角 30° 下，世界垂直 1u 在螢幕上的長度（u） */
export const VERTICAL_SCREEN_SCALE = Math.cos(Math.PI / 6); // ≈ 0.866
/** v1.1 螢幕水平像素 → world unit */
export function v1PxToUnits(px) { return px / V1_PX_PER_UNIT; }
/** v1.1 的高度像素（ELEV、往上的 y 偏移）→ world 垂直高度 */
export function v1ElevPxToUnits(px) { return px / (V1_PX_PER_UNIT * VERTICAL_SCREEN_SCALE); }

// ── 鏡頭幾何（camera.js 使用；其他部件只讀）───────────────────────────────
export const CAMERA_YAW_DEG = 45;
export const CAMERA_PITCH_DEG = 30;
/** 縮放 1× 時的可視範圍（world unit），等同 v1.1 的 1280×720 畫布 */
export const VIEW_WIDTH_UNITS = 1280 / V1_PX_PER_UNIT;  // ≈ 32.3
export const VIEW_HEIGHT_UNITS = 720 / V1_PX_PER_UNIT;  // ≈ 18.2

// ── 方向 ─────────────────────────────────────────────────────────────────
/**
 * 玩家 dir（v1.1 定義）：0 = gy-1、1 = gx+1、2 = gy+1、3 = gx-1。
 * 螢幕上：0 = 右上、1 = 右下、2 = 左下、3 = 左上。
 */
export const DIR = Object.freeze({ GY_MINUS: 0, GX_PLUS: 1, GY_PLUS: 2, GX_MINUS: 3 });
/** dir → 格子位移 [dgx, dgy] */
export const DIR_STEP = Object.freeze([[0, -1], [1, 0], [0, 1], [-1, 0]]);

/**
 * 鍵盤 → 格子位移（v1.1 § 24/§ 25）。
 * ↑/W：gx-1（dir 3，螢幕左上）  ↓/S：gx+1（dir 1，螢幕右下）
 * ←/A：gy+1（dir 2，螢幕左下）  →/D：gy-1（dir 0，螢幕右上）
 */
export const KEY_DIR = Object.freeze({
  ArrowUp: 3, w: 3, W: 3,
  ArrowDown: 1, s: 1, S: 1,
  ArrowLeft: 2, a: 2, A: 2,
  ArrowRight: 0, d: 0, D: 0,
});

const DIR_YAW = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];

/**
 * dir → 繞 Y 軸的旋轉角（rad），給 object3d.rotation.y 使用。
 * glTF 模型預設面向 +Z；dir 2（gy+1 = +Z）為 0。
 */
export function dirToYaw(dir) { return DIR_YAW[((dir % 4) + 4) % 4]; }

/** 任意 world 平面向量 (dx, dz) → yaw（模型面向 +Z 時） */
export function vecToYaw(dx, dz) { return Math.atan2(dx, dz); }

/** 格子位移 → dir（不是單位位移時取主要軸，等同 v1.1 moveTowardIso） */
export function stepToDir(dgx, dgy) {
  if (Math.abs(dgx) >= Math.abs(dgy)) return dgx >= 0 ? 1 : 3;
  return dgy >= 0 ? 2 : 0;
}

// ── 座標轉換 ─────────────────────────────────────────────────────────────
export const HALF_COLS = (COLS - 1) / 2; // 9.5
export const HALF_ROWS = (ROWS - 1) / 2; // 8.5

/** 地形種類 → 頂面高度（未知種類回傳 0） */
export function topY(type) {
  const y = TOP_Y[type];
  return y === undefined ? 0 : y;
}

/** 是否為水格（深海或淺海） */
export function isWaterType(type) { return type === 0 || type === -1; }

/**
 * 格子座標（可為小數，例如移動中的插值位置）→ world 座標。
 * @param {number} gx
 * @param {number} gy
 * @param {number} [type] 地形種類；省略時 y = 0。要查地圖請用 world.gridToWorld(gx, gy)。
 * @param {{x:number,y:number,z:number}} [out] 可傳入 THREE.Vector3 以免配置新物件
 * @returns {{x:number,y:number,z:number}}
 */
export function gridToWorld(gx, gy, type, out) {
  const o = out || { x: 0, y: 0, z: 0 };
  o.x = gx - HALF_COLS;
  o.y = type === undefined ? 0 : topY(type);
  o.z = gy - HALF_ROWS;
  return o;
}

/**
 * world (x, z) → 格子座標（小數，未四捨五入）。
 * 取得所在格請用 Math.round(gx)、Math.round(gy)，或 worldToCell。
 */
export function worldToGrid(x, z, out) {
  const o = out || { gx: 0, gy: 0 };
  o.gx = x + HALF_COLS;
  o.gy = z + HALF_ROWS;
  return o;
}

/** world (x, z) → 所在格（整數） */
export function worldToCell(x, z, out) {
  const o = out || { gx: 0, gy: 0 };
  o.gx = Math.round(x + HALF_COLS);
  o.gy = Math.round(z + HALF_ROWS);
  return o;
}

/** 兩格的切比雪夫距離（v1.1 夜晚規則與互動範圍使用） */
export function chebyshev(gx1, gy1, gx2, gy2) {
  return Math.max(Math.abs(gx1 - gx2), Math.abs(gy1 - gy2));
}

/** 格子是否在地圖內 */
export function inBounds(gx, gy) {
  return gx >= 0 && gy >= 0 && gx < COLS && gy < ROWS;
}

// ── 夜晚黑暗規則（與 v1.1 nightDarkAt 相同；materials.js 的 shader 版必須一致）──
/** 切比雪夫格距 → 基礎染黑程度（0 = 原色、1 = 全黑），尚未乘 nightFactor */
export function nightBaseDarkness(cheb) {
  if (cheb <= 1) return 0.30;
  if (cheb === 2) return 0.70;
  return 1.0;
}
/** 夜晚過渡帶寬度（格），三段之間的 smoothstep 寬度 */
export const NIGHT_EDGE_WIDTH = 0.35;
