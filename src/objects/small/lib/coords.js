// ═══════════════════════════════════════════════════════════════════════════
// src/objects/small/lib/coords.js — v1.1 像素欄位 → 3D 座標、投擲拋物線（不依賴 three.js）
// ───────────────────────────────────────────────────────────────────────────
// v1.1 的物件狀態有些欄位是「螢幕像素」：
//   ox, oy / landOx, landOy ：落點在格子內的視覺偏移（px）
//   startX, startY, endX, endY ：投擲動畫的起訖點（1280×720 畫布座標）
// 3D 版優先讀格子欄位（fromGx/fromGy…，見 docs/modules/m6a-small-objects.md），
// 沒有時才用這裡的換算從像素反推，讓 v1.1 原封不動的狀態也能顯示。
// ═══════════════════════════════════════════════════════════════════════════
import { topY, v1ElevPxToUnits, gridToWorld } from '../../../core/units.js';

// v1.1 § 00 / § 19 常數
export const V1 = Object.freeze({
  HW: 28, HH: 14,
  ELEV: { '-1': 10, '0': 10, '1': 10, '2': 20, '3': 30 },
  MAP_OX: 1280 / 2.1,
  MAP_OY: Math.floor((720 - (20 + 18) * 14) / 2) + 45,
});

/** v1.1 螢幕像素偏移 (ox, oy) → 格子偏移 (dgx, dgy)（等角投影反解） */
export function v1OffsetToGrid(ox, oy, out = { dgx: 0, dgy: 0 }) {
  const a = (ox || 0) / V1.HW, b = (oy || 0) / V1.HH;
  out.dgx = (a + b) / 2;
  out.dgy = (b - a) / 2;
  return out;
}

/** v1.1 toScreen（給反解與測試用） */
export function v1ToScreen(gx, gy, type) {
  return { x: V1.MAP_OX + (gx - gy) * V1.HW, y: V1.MAP_OY + (gx + gy) * V1.HH - (V1.ELEV[type] ?? 0) };
}

/**
 * v1.1 螢幕點 → 格子座標。liftPx 是該點在地面以上的像素高度（例如玩家手部 20px）。
 * 地形高度未知，所以逐一嘗試 5 種地形，挑「反解出的格子正好是該地形」的答案。
 * @param {{ tileAt: (gx:number, gy:number) => number }} world
 */
export function v1ScreenToGrid(x, y, liftPx, world, out = { gx: 0, gy: 0, type: 1 }) {
  let best = null;
  for (const t of [3, 2, 1, 0, -1]) {
    const yy = y + liftPx + V1.ELEV[t];
    const a = (x - V1.MAP_OX) / V1.HW;           // gx - gy
    const b = (yy - V1.MAP_OY) / V1.HH;          // gx + gy
    const gx = (a + b) / 2, gy = (b - a) / 2;
    const tt = world.tileAt(Math.round(gx), Math.round(gy));
    if (tt === t || (V1.ELEV[tt] !== undefined && V1.ELEV[tt] === V1.ELEV[t])) { best = { gx, gy, type: tt }; break; }
    if (!best) best = { gx, gy, type: tt };
  }
  out.gx = best.gx; out.gy = best.gy; out.type = best.type;
  return out;
}

/** v1.1 弧高像素 → world 高度 */
export const arcPxToUnits = (px) => v1ElevPxToUnits(px);

/** 地形頂面高度（越界或 VOID 視為沙地高度，避免物件掉到底座下） */
export function groundY(world, gx, gy) {
  const t = world.tileAt(Math.round(gx), Math.round(gy));
  return t < -1 ? topY(1) : topY(t);
}

/**
 * 解析一筆投擲（throwAnim / secondaryThrows 的元素 / netThrowAnim）成 3D 拋物線參數。
 * @param {any} a        v1.1 狀態物件
 * @param {any} world    core/world
 * @param {{ liftPx: number, fromH: number, arcBasePx: number, arcPerPx: number, endLiftPx?: number }} k
 *        liftPx：v1.1 起點相對地面的像素高（主投擲 20、二次彈飛 4、撒網 22）
 *        fromH ：3D 起點離地高度（world unit），有 fromGx 時使用
 * @returns {{ sx:number, sy:number, sz:number, ex:number, ey:number, ez:number, arc:number,
 *             dirX:number, dirZ:number, tgx:number, tgy:number }}
 */
export function resolveThrow(a, world, k, out = {}) {
  // ── 終點：目標格 + 落點偏移 ──
  const off = v1OffsetToGrid(a.landOx ?? 0, a.landOy ?? 0);
  const egx = (a.toGx ?? a.tgx) + (a.toGx !== undefined ? 0 : off.dgx);
  const egy = (a.toGy ?? a.tgy) + (a.toGy !== undefined ? 0 : off.dgy);
  const tType = world.tileAt(Math.round(a.tgx), Math.round(a.tgy));
  let endH = a.toH ?? 0;
  if (a.toH === undefined && Number.isFinite(a.endY)) {
    // v1.1 會把終點拉高到椰子樹冠等位置：與「正常落點」的像素差就是額外高度
    const p = v1ToScreen(a.tgx, a.tgy, tType);
    const normalY = p.y - (k.endLiftPx ?? 4) + (a.landOy ?? 0);
    const extraPx = normalY - a.endY;
    if (extraPx > 6) endH = v1ElevPxToUnits(extraPx);
  }
  // ── 起點 ──
  let sgx, sgy, startH;
  if (Number.isFinite(a.fromGx) && Number.isFinite(a.fromGy)) {
    sgx = a.fromGx; sgy = a.fromGy; startH = a.fromH ?? k.fromH;
  } else if (Number.isFinite(a.startX) && Number.isFinite(a.startY)) {
    const g = v1ScreenToGrid(a.startX, a.startY, k.liftPx, world);
    sgx = g.gx; sgy = g.gy; startH = v1ElevPxToUnits(k.liftPx);
  } else {
    sgx = egx; sgy = egy; startH = k.fromH;
  }
  const sw = gridToWorld(sgx, sgy);
  const ew = gridToWorld(egx, egy);
  out.sx = sw.x; out.sz = sw.z; out.sy = groundY(world, sgx, sgy) + startH;
  out.ex = ew.x; out.ez = ew.z; out.ey = groundY(world, a.tgx, a.tgy) + endH;
  // ── 弧高：沿用 v1.1 公式（像素 → world）──
  const dxPx = Math.abs((egx - egy) - (sgx - sgy)) * V1.HW;
  out.arc = arcPxToUnits((a.arcScale ?? 1) * (k.arcBasePx + dxPx * k.arcPerPx));
  const dx = out.ex - out.sx, dz = out.ez - out.sz;
  const len = Math.hypot(dx, dz) || 1;
  out.dirX = dx / len; out.dirZ = dz / len;
  out.tgx = a.tgx; out.tgy = a.tgy;
  return out;
}

/** 拋物線上 t（0..1）的位置 */
export function throwPoint(p, t, out = { x: 0, y: 0, z: 0 }) {
  out.x = p.sx + (p.ex - p.sx) * t;
  out.z = p.sz + (p.ez - p.sz) * t;
  out.y = p.sy + (p.ey - p.sy) * t + Math.sin(Math.PI * t) * p.arc;
  return out;
}

/** 投擲類型常數（v1.1 drawThrowAnim / drawSecondaryThrows / drawNetThrowAnim） */
export const THROW_K = Object.freeze({
  main: { liftPx: 20, fromH: 0.62, arcBasePx: 55, arcPerPx: 0.18 },
  secondary: { liftPx: 4, fromH: 0.08, arcBasePx: 20, arcPerPx: 0.15 },
  net: { liftPx: 22, fromH: 0.66, arcBasePx: 52, arcPerPx: 0.16, endLiftPx: 2 },
});
