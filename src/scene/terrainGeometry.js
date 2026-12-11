// ═══════════════════════════════════════════════════════════════════════════
// src/scene/terrainGeometry.js — 地形網格資料（純 JS，不碰 three.js）
// ───────────────────────────────────────────────────────────────────────────
// 每格 = 頂面 + 側面的方塊（底座延伸到 BASE_Y）：
//   ‧ 頂面是 5×5 頂點的格網（邊緣第二圈內縮 BEVEL），只有「鄰格較低」的邊/角才下沉
//     BEVEL 形成 45° 小倒角。同高的相鄰格共用相同位置的頂點 → 頂面無縫、沒有格線感。
//     角落頂點：與它相接的其他 3 格任一較低就下沉（兩格同高時判斷一致，不會裂縫）。
//   ‧ 側面只在鄰格較低（或地圖外、VOID）時產生，從倒角下緣往下到鄰格頂面（地圖外到 BASE_Y）。
//   ‧ 每個頂點同時記錄「一般世界」與「量子世界」兩種高度：量子地圖中水格視為平地，
//     頂面升到水面高度（v1.1 isWaterTile 在量子地圖回傳 false）。shader 依 uQuantum 選用。
//   ‧ 底面：每格一片朝下的 quad（翻轉過場時看得到板子底部）。
// 依地形分成 4 組（sand / grass / stone / seabed），各自合併成一個 mesh。
//
// 頂點屬性：
//   position (x, yNormal, z)  ‧ aYQ：量子世界的 y
//   aOffset：v1.1 每格色偏（0–255 單位；沙地 = 噪聲×0.25 + 鄰近色偏），以「同種地形」雙線性平滑
//   aTop (topNormal, topQuantum)：所屬格頂面高度（側面明暗漸層用）
//   aKind：0 = 頂面（含倒角）、1 = 側面、2 = 底面
//   aType：地形種類（-1..3）
// ═══════════════════════════════════════════════════════════════════════════
import { COLS, ROWS, TOP_Y, SEABED_Y, WATER_Y, BASE_Y, HALF_COLS, HALF_ROWS } from '../core/units.js';

/** 倒角大小（world unit） */
export const BEVEL = 0.06;
/** 頂面格網的局部座標 */
const OFFS = [-0.5, -0.5 + BEVEL, 0, 0.5 - BEVEL, 0.5];
/** 側面往下多延伸的量（藏進較低鄰格的頂面下，避免細縫） */
const WALL_OVERLAP = 0.02;

/** 地形 → 網格分組 */
export const TERRAIN_GROUPS = Object.freeze(['sand', 'grass', 'stone', 'seabed']);
export function groupOfType(t) {
  if (t === 1) return 'sand';
  if (t === 2) return 'grass';
  if (t === 3) return 'stone';
  if (t === 0 || t === -1) return 'seabed';
  return null;
}

const isValid = (t) => t >= -1 && t <= 3;

/** 格子頂面高度：mode 0 = 一般世界（水格 = 海床）、1 = 量子世界（水格 = 水面平地） */
export function tileTopY(t, mode) {
  if (t === 0 || t === -1) return mode ? WATER_Y : SEABED_Y[t];
  return TOP_Y[t];
}

class GroupBuilder {
  constructor() {
    this.pos = []; this.yq = []; this.off = []; this.top = []; this.kind = []; this.type = [];
    this.idx = [];
  }
  vertex(x, yN, z, yQ, off, topN, topQ, kind, type) {
    this.pos.push(x, yN, z); this.yq.push(yQ); this.off.push(off); this.top.push(topN, topQ);
    this.kind.push(kind); this.type.push(type);
    return this.yq.length - 1;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  finish() {
    const n = this.yq.length;
    return {
      vertexCount: n,
      position: new Float32Array(this.pos),
      aYQ: new Float32Array(this.yq),
      aOffset: new Float32Array(this.off),
      aTop: new Float32Array(this.top),
      aKind: new Float32Array(this.kind),
      aType: new Float32Array(this.type),
      index: n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx),
    };
  }
}

/**
 * @param {number[][]} map   MAP[gy][gx]
 * @param {Float32Array} offsets  appliedColorOffsets(map, seed)（索引 gy*COLS+gx）
 * @returns {Record<'sand'|'grass'|'stone'|'seabed', ReturnType<GroupBuilder['finish']>>}
 */
export function buildTerrainGeometry(map, offsets) {
  const rows = map.length, cols = map[0].length;
  const tileAt = (gx, gy) => (gx < 0 || gy < 0 || gx >= cols || gy >= rows ? -2 : map[gy][gx]);
  const nbTop = (gx, gy, mode) => { const t = tileAt(gx, gy); return isValid(t) ? tileTopY(t, mode) : -Infinity; };

  // 同種地形雙線性平滑的色偏
  const offsetAt = (x, z, t, ownIdx) => {
    const fx = x + HALF_COLS, fz = z + HALF_ROWS;
    const x0 = Math.floor(fx + 1e-6), z0 = Math.floor(fz + 1e-6);
    const tx = fx - x0, tz = fz - z0;
    let s = 0, w = 0;
    for (let dz = 0; dz <= 1; dz++) for (let dx = 0; dx <= 1; dx++) {
      const gx = x0 + dx, gy = z0 + dz;
      if (tileAt(gx, gy) !== t) continue;
      const ww = (dx ? tx : 1 - tx) * (dz ? tz : 1 - tz);
      s += ww * offsets[gy * cols + gx]; w += ww;
    }
    return w > 1e-6 ? s / w : offsets[ownIdx];
  };

  const builders = { sand: new GroupBuilder(), grass: new GroupBuilder(), stone: new GroupBuilder(), seabed: new GroupBuilder() };
  const gridY = [new Float32Array(25), new Float32Array(25)];

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const t = map[gy][gx];
      const g = groupOfType(t);
      if (!g) continue;
      const B = builders[g];
      const cx = gx - HALF_COLS, cz = gy - HALF_ROWS;
      const ownIdx = gy * cols + gx;
      const own = [tileTopY(t, 0), tileTopY(t, 1)];

      // ── 頂面格網高度（兩種模式）──
      for (let m = 0; m < 2; m++) {
        for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
          const ox = i === 0 ? -1 : i === 4 ? 1 : 0;
          const oz = j === 0 ? -1 : j === 4 ? 1 : 0;
          let lowest = Infinity;
          if (ox) lowest = Math.min(lowest, nbTop(gx + ox, gy, m));
          if (oz) lowest = Math.min(lowest, nbTop(gx, gy + oz, m));
          if (ox && oz) lowest = Math.min(lowest, nbTop(gx + ox, gy + oz, m));
          let drop = 0;
          if (lowest < own[m]) drop = Math.min(BEVEL, (own[m] - Math.max(lowest, BASE_Y)) * 0.8);
          gridY[m][j * 5 + i] = own[m] - drop;
        }
      }

      // ── 頂面 ──
      const v = new Array(25);
      for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
        const x = cx + OFFS[i], z = cz + OFFS[j];
        const k = j * 5 + i;
        v[k] = B.vertex(x, gridY[0][k], z, gridY[1][k], offsetAt(x, z, t, ownIdx), own[0], own[1], 0, t);
      }
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const k00 = j * 5 + i, k10 = k00 + 1, k01 = k00 + 5, k11 = k00 + 6;
        // 選擇高度差較小的對角線，讓單一下沉的角落獨立成一個三角形
        const dA = Math.abs(gridY[0][k00] - gridY[0][k11]) + Math.abs(gridY[1][k00] - gridY[1][k11]);
        const dB = Math.abs(gridY[0][k01] - gridY[0][k10]) + Math.abs(gridY[1][k01] - gridY[1][k10]);
        if (dA < dB) { B.tri(v[k00], v[k01], v[k11]); B.tri(v[k00], v[k11], v[k10]); }
        else { B.tri(v[k00], v[k01], v[k10]); B.tri(v[k10], v[k01], v[k11]); }
      }

      // ── 側面 ──（順序讓三角形朝外：+x 依 z 遞增、-x 依 z 遞減、+z 依 x 遞減、-z 依 x 遞增）
      const sides = [
        { dx: 1, dz: 0, ks: [4, 9, 14, 19, 24] },
        { dx: -1, dz: 0, ks: [20, 15, 10, 5, 0] },
        { dx: 0, dz: 1, ks: [24, 23, 22, 21, 20] },
        { dx: 0, dz: -1, ks: [0, 1, 2, 3, 4] },
      ];
      for (const s of sides) {
        const nb = [nbTop(gx + s.dx, gy + s.dz, 0), nbTop(gx + s.dx, gy + s.dz, 1)];
        const exposed = [nb[0] < own[0], nb[1] < own[1]];
        if (!exposed[0] && !exposed[1]) continue;
        const bottomY = (m, topY) => {
          if (!exposed[m]) return topY;
          return Math.max(BASE_Y, Number.isFinite(nb[m]) ? nb[m] - WALL_OVERLAP : BASE_Y);
        };
        const T = [], Bt = [];
        for (const k of s.ks) {
          const i = k % 5, j = (k / 5) | 0;
          const x = cx + OFFS[i], z = cz + OFFS[j];
          const off = offsetAt(x, z, t, ownIdx);
          T.push(B.vertex(x, gridY[0][k], z, gridY[1][k], off, own[0], own[1], 1, t));
          Bt.push(B.vertex(x, bottomY(0, gridY[0][k]), z, bottomY(1, gridY[1][k]), off, own[0], own[1], 1, t));
        }
        for (let q = 0; q < 4; q++) {
          B.tri(T[q], T[q + 1], Bt[q]);
          B.tri(Bt[q], T[q + 1], Bt[q + 1]);
        }
      }

      // ── 底面（朝下）──
      const off0 = offsets[ownIdx];
      const b00 = B.vertex(cx - 0.5, BASE_Y, cz - 0.5, BASE_Y, off0, own[0], own[1], 2, t);
      const b10 = B.vertex(cx + 0.5, BASE_Y, cz - 0.5, BASE_Y, off0, own[0], own[1], 2, t);
      const b01 = B.vertex(cx - 0.5, BASE_Y, cz + 0.5, BASE_Y, off0, own[0], own[1], 2, t);
      const b11 = B.vertex(cx + 0.5, BASE_Y, cz + 0.5, BASE_Y, off0, own[0], own[1], 2, t);
      B.tri(b00, b10, b01); B.tri(b10, b11, b01);
    }
  }

  const out = {};
  for (const g of Object.keys(builders)) out[g] = builders[g].finish();
  return out;
}

/**
 * 水面網格：所有水格的頂面（y = WATER_Y）+ 地圖邊緣（或 VOID 旁）的水體側面
 * （從海床頂到水面，像玻璃缸的側壁）。
 * 屬性：position、aKind（0 = 水面、1 = 側面）、aBedY（該格海床高度，側面漸層用）
 */
export function buildWaterGeometry(map) {
  const rows = map.length, cols = map[0].length;
  const tileAt = (gx, gy) => (gx < 0 || gy < 0 || gx >= cols || gy >= rows ? -2 : map[gy][gx]);
  const isW = (t) => t === 0 || t === -1;
  const pos = [], kind = [], bed = [], idx = [];
  const vert = (x, y, z, k, b) => { pos.push(x, y, z); kind.push(k); bed.push(b); return kind.length - 1; };
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const t = map[gy][gx];
      if (!isW(t)) continue;
      const cx = gx - HALF_COLS, cz = gy - HALF_ROWS, by = SEABED_Y[t];
      const a = vert(cx - 0.5, WATER_Y, cz - 0.5, 0, by), b = vert(cx + 0.5, WATER_Y, cz - 0.5, 0, by);
      const c = vert(cx - 0.5, WATER_Y, cz + 0.5, 0, by), d = vert(cx + 0.5, WATER_Y, cz + 0.5, 0, by);
      idx.push(a, c, b, b, c, d);
      // 外側水壁：鄰格是地圖外或 VOID
      const sides = [
        { dx: 1, dz: 0, p: [[0.5, -0.5], [0.5, 0.5]] },
        { dx: -1, dz: 0, p: [[-0.5, 0.5], [-0.5, -0.5]] },
        { dx: 0, dz: 1, p: [[0.5, 0.5], [-0.5, 0.5]] },
        { dx: 0, dz: -1, p: [[-0.5, -0.5], [0.5, -0.5]] },
      ];
      for (const s of sides) {
        if (isValid(tileAt(gx + s.dx, gy + s.dz))) continue;
        const [p0, p1] = s.p;
        const t0 = vert(cx + p0[0], WATER_Y, cz + p0[1], 1, by), t1 = vert(cx + p1[0], WATER_Y, cz + p1[1], 1, by);
        const b0 = vert(cx + p0[0], by, cz + p0[1], 1, by), b1 = vert(cx + p1[0], by, cz + p1[1], 1, by);
        idx.push(t0, t1, b0, b0, t1, b1);
      }
    }
  }
  const n = kind.length;
  return {
    vertexCount: n,
    position: new Float32Array(pos),
    aKind: new Float32Array(kind),
    aBedY: new Float32Array(bed),
    index: n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx),
  };
}

/**
 * 沙地閃光點（v1.1 § 16 drawSandGrains 的雜湊與分布，原樣移植）：
 * 每格 3–5 顆候選，落在菱形內的才保留；flicker 相位 = h % 10（JS 餘數，含負值）。
 * 螢幕像素偏移 (rx, ry) → 格子偏移：fx = (rx/HW + ry/HH)/2、fy = (ry/HH − rx/HW)/2。
 * @returns {{ x:number, z:number, y:number, phase:number }[]}
 */
export function sandGrainPoints(map, seed) {
  const rows = map.length, cols = map[0].length;
  const HW = 28, HH = 14;
  const out = [];
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      if (map[gy][gx] !== 1) continue;
      let h = (gx * 374761393 + gy * 668265263 + (seed >>> 0)) | 0;
      const count = 3 + (Math.abs(h) % 3);
      for (let i = 0; i < count; i++) {
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        const rx = (h % 56) - 28;
        const ry = ((h >> 5) % 28) - 14;
        if (Math.abs(rx) * 14 + Math.abs(ry) * 28 <= 28 * 14) {
          const px = rx + 1.5, py = ry + 1.5; // 3×3 方塊中心
          const fx = (px / HW + py / HH) / 2, fy = (py / HH - px / HW) / 2;
          out.push({ x: gx + fx - HALF_COLS, z: gy + fy - HALF_ROWS, y: TOP_Y[1], phase: h % 10 });
        }
      }
    }
  }
  return out;
}

export { COLS, ROWS };
