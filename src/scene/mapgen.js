// ═══════════════════════════════════════════════════════════════════════════
// src/scene/mapgen.js — 地形生成引擎（v1.1 § 17 / § 18 的純邏輯移植）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 不 import three.js：遊戲邏輯（M9）與 node 腳本都能直接使用。
// ‧ 同樣的種子 → 與 v1.1 完全相同的 MAP（逐格相同）。
//   v1.1 的種子是 generateMapWithBorder 內的 rndSeed（int32），
//   它存成 cachedMapSeedNum = rndSeed >>> 0（uint32）。本檔一律以 uint32 表示種子，
//   內部再轉回 int32；兩者對 XOR / makePRNG 的結果完全相同。
// ‧ 對照驗證：node src/scene/dev/verify-mapgen.mjs（直接執行 v1.1 原始碼比對）。
//
//   import { generateMap, extractEdge } from './mapgen.js';
//   const a = generateMap({ seed: 12345 });                       // 第一張地圖
//   const b = generateMap({ exitSide: 'right', borderEdge: extractEdge(a.map, 'right') });
//   b.map[gy][gx]  // -1 深海、0 淺海、1 沙地、2 草地、3 石地
// ═══════════════════════════════════════════════════════════════════════════
import { COLS, ROWS } from '../core/units.js';

// ── 工具（v1.1 § 17 原樣）───────────────────────────────────────────────────

/** 字串 → uint32 雜湊（v1.1 seedFromString） */
export function seedFromString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(31, h) + str.charCodeAt(i) | 0;
  return h >>> 0;
}

/** mulberry32 PRNG（v1.1 makePRNG）→ () => [0, 1) */
export function makePRNG(seed) {
  let s = seed;
  return () => {
    s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function smoothstep(t) { return t * t * (3 - 2 * t); }
export function lerp(a, b, t) { return a + (b - a) * t; }

/** size×size 的值雜訊格點，雙線性 + smoothstep 內插（v1.1 buildNoise2D）→ (x, y) => [-1, 1] */
export function buildNoise2D(rng, size) {
  const g = Array.from({ length: size }, () => Array.from({ length: size }, () => rng() * 2 - 1));
  return (x, y) => {
    const xi = Math.floor(x) % size, yi = Math.floor(y) % size, xf = x - Math.floor(x), yf = y - Math.floor(y);
    const xi1 = (xi + 1) % size, yi1 = (yi + 1) % size;
    return lerp(lerp(g[yi][xi], g[yi][xi1], smoothstep(xf)), lerp(g[yi1][xi], g[yi1][xi1], smoothstep(xf)), smoothstep(yf));
  };
}

// ── 種子 ──────────────────────────────────────────────────────────────────

/** 隨機種子（uint32），與 v1.1 `(Math.random() * 0xFFFFFFFF) | 0` 同分布 */
export function randomSeed() {
  return ((Math.random() * 0xFFFFFFFF) | 0) >>> 0;
}

/**
 * 使用者輸入 → uint32 種子。
 * 純數字（含負數、0x 開頭）直接當種子；其他字串用 seedFromString 雜湊。
 * @param {string|number} input
 */
export function parseSeed(input) {
  if (typeof input === 'number' && Number.isFinite(input)) return (input | 0) >>> 0;
  const s = String(input ?? '').trim();
  if (/^-?\d+$/.test(s)) return (Number(s) | 0) >>> 0;
  if (/^0x[0-9a-f]+$/i.test(s)) return (parseInt(s, 16) | 0) >>> 0;
  return seedFromString(s);
}

// ── 地形降階平滑（v1.1 smoothTerrainMap）──────────────────────────────────
// 地形等級：-1(深海) < 0(淺海) < 1(沙灘) < 2(草地) < 3(石地)
// 規則：任一格不得比「8方向（含對角）」鄰格高超過 1 階；重複掃描直到穩定。
const DIRS8 = [
  { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 },
  { dx: 1, dy: 1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }, { dx: -1, dy: -1 },
];

/**
 * @param {number[][]} map  就地修改
 * @param {Set<string>} [locked]  "gx,gy" 鎖定格（不修改）
 */
export function smoothTerrainMap(map, locked) {
  const rows = map.length, cols = map[0].length;
  let changed = true;
  while (changed) {
    changed = false;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        if (locked && locked.has(`${gx},${gy}`)) continue;
        for (const { dx, dy } of DIRS8) {
          const nx = gx + dx, ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          if (map[gy][gx] - map[ny][nx] > 1) {
            map[gy][gx] = map[ny][nx] + 1;
            changed = true;
            break;
          }
        }
      }
    }
  }
}

// ── 最小帶寬強制（v1.1 enforceMinBandWidth）──────────────────────────────
// 每格往 8 方向掃 MIN_BAND 格，若遇到差距 ≥ 2 階的地形就把自己升/降一階，
// 讓過渡帶撐寬到至少 MIN_BAND 格；每輪後重跑 smoothTerrainMap。最多 40 輪。
export const MIN_BAND = 3;

/**
 * @param {number[][]} map  就地修改
 * @param {Set<string>} [locked]
 */
export function enforceMinBandWidth(map, locked) {
  const rows = map.length, cols = map[0].length;
  let changed = true;
  let iters = 0;
  while (changed && iters < 40) {
    changed = false;
    iters++;
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        if (locked && locked.has(`${gx},${gy}`)) continue;
        const t = map[gy][gx];
        let dominated = false;
        for (const { dx, dy } of DIRS8) {
          for (let step = 1; step <= MIN_BAND; step++) {
            const nx = gx + dx * step, ny = gy + dy * step;
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) break;
            const nt = map[ny][nx];
            if (nt === t) continue;
            if (nt < t - 1) { map[gy][gx] = t - 1; dominated = true; }
            else if (nt > t + 1) { map[gy][gx] = t + 1; dominated = true; }
            break;
          }
          if (dominated) { changed = true; break; }
        }
      }
    }
    smoothTerrainMap(map, locked);
  }
}

// ── 地圖生成（v1.1 generateMapWithBorder，種子改由參數傳入）──────────────

/** 邊界繼承強度：格0 = 完全繼承、格1 = 75% 舊、格2 = 40% 舊 */
export const BORDER_BLEND = Object.freeze([1.0, 0.75, 0.40]);

/** 穿越方向 → 對面方向（v1.1 OPPOSITE） */
export const OPPOSITE = Object.freeze({ right: 'left', left: 'right', bottom: 'top', top: 'bottom' });

/** 出口邊（v1.1 exitSide）。right = gx+1 方向、bottom = gy+1 方向。 */
export const EXIT_SIDES = Object.freeze(['right', 'left', 'bottom', 'top']);

/**
 * 產生一張地圖（v1.1 generateMapWithBorder 的確定性版本）。
 * @param {Object} [opts]
 * @param {number|string} [opts.seed]  uint32 種子（或任何 parseSeed 可接受的值）；省略 = 隨機
 * @param {'right'|'left'|'bottom'|'top'|null} [opts.exitSide]  舊地圖的出口邊；null = 第一張地圖
 * @param {number[]} [opts.borderEdge]  舊地圖出口邊的地形列（extractEdge(oldMap, exitSide)）
 * @param {number} [opts.cols=COLS]
 * @param {number} [opts.rows=ROWS]
 * @returns {{ map: number[][], seed: number, exitSide: string|null }}
 */
export function generateMap(opts = {}) {
  const cols = opts.cols ?? COLS, rows = opts.rows ?? ROWS;
  const seed = opts.seed === undefined || opts.seed === null ? randomSeed() : parseSeed(opts.seed);
  const exitSide = opts.exitSide || null;
  const borderEdge = opts.borderEdge || null;
  const rndSeed = seed | 0; // v1.1 的 rndSeed 是 int32

  const n1 = buildNoise2D(makePRNG(rndSeed ^ 0xAABBCC), 16);
  const n2 = buildNoise2D(makePRNG(rndSeed ^ 0x112233), 8);
  const n3 = buildNoise2D(makePRNG(rndSeed ^ 0xDEADBEEF), 32);

  // 純噪聲地圖：左上（gx 小、gy 大）偏海、右下偏陸
  const raw = Array.from({ length: rows }, (_, gy) =>
    Array.from({ length: cols }, (_, gx) => {
      const n = n1(gx * .18, gy * .18) * .55 + n2(gx * .35, gy * .35) * .25 + n3(gx * .08, gy * .08) * .20;
      const h = ((gx - gy) / (cols + rows)) * 1.8 + n * 0.7;
      return h < -0.7 ? -1 : h < -0.15 ? 0 : h < 0.67 ? 1 : h < 0.95 ? 2 : 3;
    }));

  smoothTerrainMap(raw);
  enforceMinBandWidth(raw);

  if (!exitSide || !borderEdge) return { map: raw, seed, exitSide: null };

  // ── 邊界繼承 + 2 格過渡漸變（整數地形，以機率決定取舊或新）──
  const prng = makePRNG(rndSeed ^ 0xC0FFEE);
  const blendTile = (oldT, newT, strength) => (oldT === newT ? oldT : (prng() < strength ? oldT : newT));

  for (let depth = 0; depth < BORDER_BLEND.length; depth++) {
    const strength = BORDER_BLEND[depth];
    if (exitSide === 'right') {          // 舊圖右側穿出 → 新圖左側（col 0）為入口
      const col = depth;
      for (let gy = 0; gy < rows; gy++) raw[gy][col] = blendTile(borderEdge[gy], raw[gy][col], strength);
    } else if (exitSide === 'left') {    // 舊圖左側穿出 → 新圖右側為入口
      const col = cols - 1 - depth;
      for (let gy = 0; gy < rows; gy++) raw[gy][col] = blendTile(borderEdge[gy], raw[gy][col], strength);
    } else if (exitSide === 'bottom') {  // 舊圖下側穿出 → 新圖上側（row 0）為入口
      const row = depth;
      for (let gx = 0; gx < cols; gx++) raw[row][gx] = blendTile(borderEdge[gx], raw[row][gx], strength);
    } else if (exitSide === 'top') {     // 舊圖上側穿出 → 新圖下側為入口
      const row = rows - 1 - depth;
      for (let gx = 0; gx < cols; gx++) raw[row][gx] = blendTile(borderEdge[gx], raw[row][gx], strength);
    }
  }

  // depth 0（完全繼承）的格子鎖定，避免被平滑降階
  const borderLocked = new Set();
  if (exitSide === 'right') for (let gy = 0; gy < rows; gy++) borderLocked.add(`0,${gy}`);
  else if (exitSide === 'left') for (let gy = 0; gy < rows; gy++) borderLocked.add(`${cols - 1},${gy}`);
  else if (exitSide === 'bottom') for (let gx = 0; gx < cols; gx++) borderLocked.add(`${gx},0`);
  else if (exitSide === 'top') for (let gx = 0; gx < cols; gx++) borderLocked.add(`${gx},${rows - 1}`);

  smoothTerrainMap(raw, borderLocked);
  enforceMinBandWidth(raw, borderLocked);
  return { map: raw, seed, exitSide };
}

/**
 * v1.1 簽名相容版：generateMapWithBorder(exitSide, borderEdge[, seed]) → MAP
 * （v1.1 內部用 Math.random() 取種子；這裡可額外傳入 seed。）
 */
export function generateMapWithBorder(exitSide, borderEdge, seed) {
  return generateMap({ seed, exitSide, borderEdge }).map;
}

/** 抽取地圖某邊的地形列（v1.1 extractEdge） */
export function extractEdge(map, side) {
  const rows = map.length, cols = map[0].length;
  if (side === 'right') return Array.from({ length: rows }, (_, gy) => map[gy][cols - 1]);
  if (side === 'left') return Array.from({ length: rows }, (_, gy) => map[gy][0]);
  if (side === 'bottom') return Array.from({ length: cols }, (_, gx) => map[rows - 1][gx]);
  if (side === 'top') return Array.from({ length: cols }, (_, gx) => map[0][gx]);
  throw new Error(`[mapgen] extractEdge: 未知的邊 ${side}`);
}

/**
 * 接續下一張地圖（v1.1 crossMapBoundary 的地圖部分）。
 * @param {number[][]} prevMap
 * @param {'right'|'left'|'bottom'|'top'} exitSide  玩家從哪一邊出去
 * @param {number|string} [seed]
 */
export function generateNextMap(prevMap, exitSide, seed) {
  return generateMap({ seed, exitSide, borderEdge: extractEdge(prevMap, exitSide) });
}

/**
 * 穿越邊界後玩家在新地圖的入口格（v1.1 crossMapBoundary：鏡像邊 + 保留沿邊座標）。
 * 是否可走（物件阻擋）由遊戲邏輯另外判斷。
 */
export function entryCell(exitSide, edgeCoord, cols = COLS, rows = ROWS) {
  let nx = 0, ny = 0;
  if (exitSide === 'right') { nx = 0; ny = edgeCoord; }
  if (exitSide === 'left') { nx = cols - 1; ny = edgeCoord; }
  if (exitSide === 'bottom') { nx = edgeCoord; ny = 0; }
  if (exitSide === 'top') { nx = edgeCoord; ny = rows - 1; }
  return { gx: Math.max(0, Math.min(cols - 1, nx)), gy: Math.max(0, Math.min(rows - 1, ny)) };
}

/** 從 (sx, sy) 向外找最近的沙地/草地（v1.1 findLandSpawnNear，第一張地圖出生點用） */
export function findLandSpawnNear(map, sx, sy) {
  const rows = map.length, cols = map[0].length;
  const tile = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? -2 : map[y][x]);
  for (let r = 0; r < Math.max(rows, cols); r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
      const t = tile(sx + dx, sy + dy);
      if (t === 1 || t === 2) return { gx: sx + dx, gy: sy + dy };
    }
  }
  return { gx: sx, gy: sy };
}

/** 第一張地圖的出生點（v1.1 initFirstMap：從 (COLS*.55, ROWS*.45) 找沙地/草地） */
export function firstMapSpawn(map) {
  const rows = map.length, cols = map[0].length;
  return findLandSpawnNear(map, Math.floor(cols * .55), Math.floor(rows * .45));
}

// ── 每格色偏（v1.1 § 20：tileNoise、__tileColorOffset、__sandProximityOffset）──

/** 格子顏色深淺用的獨立雜訊源（v1.1 tileNoise = buildNoise2D(makePRNG(rndSeed ^ 0xC010C0), 16)） */
export function makeTileNoise(seed) {
  return buildNoise2D(makePRNG((seed | 0) ^ 0xC010C0), 16);
}

/**
 * 每格色偏（v1.1 __tileColorOffset）：tileNoise(gx*0.45, gy*0.45) * 14，
 * 單位是 0–255 的 RGB 加減量（三通道同加）。索引 gy * cols + gx。
 */
export function tileColorOffsets(seed, cols = COLS, rows = ROWS) {
  const noise = makeTileNoise(seed);
  const out = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) out[y * cols + x] = noise(x * 0.45, y * 0.45) * 14;
  return out;
}

/**
 * 沙地鄰近地形色偏（v1.1 __sandProximityOffset）：只算沙地。
 * 5×5 範圍內（切比雪夫）最近草地 ≤1 格 +10、=2 格 +5；最近水格 ≤1 格 −10、=2 格 −5。
 */
export function sandProximityOffsets(map) {
  const rows = map.length, cols = map[0].length;
  const out = new Float32Array(cols * rows);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      if (map[gy][gx] !== 1) continue;
      let minDistGrass = 99, minDistWater = 99;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = gx + dx, ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const nt = map[ny][nx];
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          if (nt === 2 && dist < minDistGrass) minDistGrass = dist;
          if ((nt === 0 || nt === -1) && dist < minDistWater) minDistWater = dist;
        }
      }
      let off = 0;
      if (minDistGrass <= 1) off += 10; else if (minDistGrass === 2) off += 5;
      if (minDistWater <= 1) off -= 10; else if (minDistWater === 2) off -= 5;
      out[gy * cols + gx] = off;
    }
  }
  return out;
}

/**
 * v1.1 實際套用在頂面/側面的色偏（buildPatternAtlas / __flipTileColor）：
 *   沙地 = tileOffset * 0.25 + sandProximity；草地/石地 = tileOffset；水格 = 0（水色另算）。
 * @returns {Float32Array} 索引 gy * cols + gx，單位 0–255
 */
export function appliedColorOffsets(map, seed) {
  const rows = map.length, cols = map[0].length;
  const tco = tileColorOffsets(seed, cols, rows);
  const prox = sandProximityOffsets(map);
  const out = new Float32Array(cols * rows);
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const i = gy * cols + gx, t = map[gy][gx];
    out[i] = t === 1 ? tco[i] * 0.25 + prox[i] : t >= 2 ? tco[i] : 0;
  }
  return out;
}

/** v1.1 _offsetHex：hex 三通道各加 offset（夾在 0–255），回傳 [r, g, b]（0–255） */
export function offsetRGB(hex, offset) {
  const h = hex.replace('#', '');
  const c = (i) => Math.min(255, Math.max(0, parseInt(h.slice(i, i + 2), 16) + offset)) | 0;
  return [c(0), c(2), c(4)];
}

/** 格子雜湊（v1.1 沙粒/草紋/石紋共用的起始雜湊） */
export function cellHash(gx, gy, seed) {
  return (gx * 374761393 + gy * 668265263 + (seed >>> 0)) | 0;
}

/** 地圖統計（測試台顯示用） */
export function mapStats(map) {
  const counts = { '-1': 0, '0': 0, '1': 0, '2': 0, '3': 0 };
  for (const row of map) for (const t of row) counts[t] = (counts[t] || 0) + 1;
  return counts;
}
