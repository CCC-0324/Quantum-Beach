// ═══════════════════════════════════════════════════════════════════════════
// src/scene/fields.js — 由 MAP 建立連續的「場」貼圖資料（純 JS，不碰 three.js）
// ───────────────────────────────────────────────────────────────────────────
// 地形是逐格的整數，但很多外觀需要連續的量（浪花沿著平滑曲線、濕沙漸層、
// 水色依深度漸變），所以在 CPU 上算出解析度 FIELD_RES（每格 8 texel）的貼圖：
//
//   R：陸地/水域的有號距離（格）。水中為「到最近陸地的距離」(+)，
//      陸地上為「到最近水格的距離」(−)。浪花、濕沙、岸邊淺色使用。
//   G：平滑後的水深（world unit）。0 = 陸地，淺海 ≈ 0.47、深海 ≈ 1.42。水色與海床使用。
//   B：草地的有號距離（草地內 −、外 +）。沙地靠草變淺使用。
//   A：沙地的有號距離（沙地內 −、外 +）。草地靠沙的零星沙點使用。
//
// 編碼：有號距離夾在 ±FIELD_SD_RANGE 格後線性映射到 0..255（128 ≈ 0）；
//       水深 / FIELD_DEPTH_RANGE 映射到 0..255。
// 貼圖座標：texel (i, j) 中心對應格子座標 fx = (i + .5) / RES − .5（gx 格的範圍是 gx±0.5）。
//   world (x, z) → uv = ((x + HALF_COLS + .5) / COLS, (z + HALF_ROWS + .5) / ROWS)。
// 地圖外與 VOID（-2）格不算陸地也不算水：地圖邊緣不會出現浪花。
// ═══════════════════════════════════════════════════════════════════════════
import { COLS, ROWS, TOP_Y, SEABED_Y, WATER_Y, BASE_Y } from '../core/units.js';

export const FIELD_RES = 8;
export const FIELD_SD_RANGE = 2;     // 有號距離的編碼範圍（格）
export const FIELD_DEPTH_RANGE = 1.5; // 水深的編碼範圍（world unit）
export const FIELD_W = COLS * FIELD_RES;
export const FIELD_H = ROWS * FIELD_RES;

const isLand = (t) => t >= 1;
const isWater = (t) => t === 0 || t === -1;

/**
 * 到某類格子集合的距離（格），以每格 1×1 的正方形計算。
 * cls(t) 為 true 的格子算「在集合內」；other(t) 為 true 的格子算「集合外」（其他忽略）。
 * 回傳有號距離：在集合內 → −(到 other 的距離)，在 other 內 → +(到集合的距離)；
 * 兩者皆非（VOID）→ +range。
 */
function signedDistanceField(map, cls, other, range) {
  const rows = map.length, cols = map[0].length;
  const W = cols * FIELD_RES, H = rows * FIELD_RES;
  const out = new Float32Array(W * H);
  const R = Math.ceil(range) + 1;
  for (let j = 0; j < H; j++) {
    const fz = (j + 0.5) / FIELD_RES - 0.5;
    const gz = Math.min(rows - 1, Math.max(0, Math.round(fz)));
    for (let i = 0; i < W; i++) {
      const fx = (i + 0.5) / FIELD_RES - 0.5;
      const gx = Math.min(cols - 1, Math.max(0, Math.round(fx)));
      const t = map[gz][gx];
      const inside = cls(t);
      const target = inside ? other : cls;
      if (!inside && !other(t)) { out[j * W + i] = range; continue; }
      let best = range;
      for (let dz = -R; dz <= R; dz++) {
        const ny = gz + dz;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -R; dx <= R; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= cols) continue;
          if (!target(map[ny][nx])) continue;
          const ex = Math.max(Math.abs(fx - nx) - 0.5, 0);
          const ez = Math.max(Math.abs(fz - ny) - 0.5, 0);
          const d = Math.hypot(ex, ez);
          if (d < best) best = d;
        }
      }
      out[j * W + i] = inside ? -best : best;
    }
  }
  return out;
}

/** 可分離 box blur（就地），radius 以 texel 計；passes 次數越多越接近高斯 */
function blur(field, W, H, radius, passes = 2) {
  if (radius <= 0) return field;
  const tmp = new Float32Array(field.length);
  const n = radius * 2 + 1;
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        let s = 0;
        for (let k = -radius; k <= radius; k++) s += field[j * W + Math.min(W - 1, Math.max(0, i + k))];
        tmp[j * W + i] = s / n;
      }
    }
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        let s = 0;
        for (let k = -radius; k <= radius; k++) s += tmp[Math.min(H - 1, Math.max(0, j + k)) * W + i];
        field[j * W + i] = s / n;
      }
    }
  }
  return field;
}

/** 每格的水深（world unit）：水面 − 海床；陸地與 VOID 為 0 */
export function tileWaterDepth(t) {
  if (t === 0 || t === -1) return WATER_Y - SEABED_Y[t];
  return 0;
}

/**
 * 建立場貼圖資料。
 * @param {number[][]} map
 * @param {Uint8Array} [target]  可傳入既有的 RGBA 緩衝重複使用（長度 FIELD_W*FIELD_H*4）
 * @returns {{ width:number, height:number, data:Uint8Array }}
 */
export function buildFieldData(map, target) {
  const rows = map.length, cols = map[0].length;
  const W = cols * FIELD_RES, H = rows * FIELD_RES;
  const range = FIELD_SD_RANGE;

  const sdLand = blur(signedDistanceField(map, isLand, isWater, range), W, H, 2, 1);
  const sdGrass = blur(signedDistanceField(map, (t) => t === 2, (t) => t >= -1 && t !== 2, range), W, H, 2, 1);
  const sdSand = blur(signedDistanceField(map, (t) => t === 1, (t) => t >= -1 && t !== 1, range), W, H, 2, 1);

  // 水深：先逐 texel 填入所在格的水深，再模糊成平滑漸層
  const depth = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    const gz = Math.min(rows - 1, Math.max(0, Math.round((j + 0.5) / FIELD_RES - 0.5)));
    for (let i = 0; i < W; i++) {
      const gx = Math.min(cols - 1, Math.max(0, Math.round((i + 0.5) / FIELD_RES - 0.5)));
      depth[j * W + i] = tileWaterDepth(map[gz][gx]);
    }
  }
  blur(depth, W, H, 4, 2);

  const data = target && target.length === W * H * 4 ? target : new Uint8Array(W * H * 4);
  const encSD = (v) => Math.round(Math.min(1, Math.max(0, v / (2 * range) + 0.5)) * 255);
  for (let k = 0; k < W * H; k++) {
    data[k * 4 + 0] = encSD(sdLand[k]);
    data[k * 4 + 1] = Math.round(Math.min(1, Math.max(0, depth[k] / FIELD_DEPTH_RANGE)) * 255);
    data[k * 4 + 2] = encSD(sdGrass[k]);
    data[k * 4 + 3] = encSD(sdSand[k]);
  }
  return { width: W, height: H, data };
}

/** 頂面高度的編碼範圍（rain.js 從 tile 貼圖解碼落點高度用） */
export const TILE_Y_MIN = BASE_Y;
export const TILE_Y_SPAN = 3.0;

/**
 * 逐格資料（COLS×ROWS，RGBA8，nearest）：
 *   R：雨滴落點高度（陸地 = 頂面、水格 = 水面）編碼 (y − TILE_Y_MIN) / TILE_Y_SPAN
 *   G：是否為水格（255 = 水）
 *   B：地形種類 + 2（0..5）× 40
 *   A：255 = 地圖內有效格；0 = VOID
 */
export function buildTileData(map, target) {
  const rows = map.length, cols = map[0].length;
  const data = target && target.length === cols * rows * 4 ? target : new Uint8Array(cols * rows * 4);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const t = map[gy][gx];
      const k = (gy * cols + gx) * 4;
      const valid = t >= -1 && t <= 3;
      const y = valid ? (isWater(t) ? WATER_Y : TOP_Y[t]) : BASE_Y;
      data[k] = Math.round(Math.min(1, Math.max(0, (y - TILE_Y_MIN) / TILE_Y_SPAN)) * 255);
      data[k + 1] = isWater(t) ? 255 : 0;
      data[k + 2] = (t + 2) * 40;
      data[k + 3] = valid ? 255 : 0;
    }
  }
  return { width: cols, height: rows, data };
}
