// ████████████████████████████████████████████████████████████
// src/logic/mapgen.js — 地形生成（純邏輯，不碰 three）
//   照搬原型 § 01（＝v1.1 § 17 的規則）：雜訊高度 → 平滑（相鄰最多差 1 階）→ 每種地形至少 3 格寬；
//   換地圖時與上一張地圖的邊界縫合（BLEND 1 / .75 / .40，最外一排鎖定）；再依規則種椰子樹。
//   輸出 gen = { map: number[ROWS][COLS], seed, trees: [{x,y,r,s,ph}], treeSet: Set<'x,y'> }。
//   畫面端用 seed 重算每格的色差雜訊（core/rng.js tileNoiseFor），所以 gen 不帶函式也能存檔。
// ████████████████████████████████████████████████████████████
import { COLS, ROWS } from '../core/units.js';
import { makePRNG, buildNoise2D } from '../core/rng.js';

const DIRS8 = [
  {dx:1,dy:0},{dx:-1,dy:0},{dx:0,dy:1},{dx:0,dy:-1},
  {dx:1,dy:1},{dx:1,dy:-1},{dx:-1,dy:1},{dx:-1,dy:-1}
];
// 任一格不得比 8 方向鄰格高超過 1 階
export function smoothTerrainMap(map, locked) {
  let changed = true;
  while (changed) {
    changed = false;
    for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLS; gx++) {
      if (locked && locked.has(`${gx},${gy}`)) continue;
      for (const {dx, dy} of DIRS8) {
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        if (map[gy][gx] - map[ny][nx] > 1) { map[gy][gx] = map[ny][nx] + 1; changed = true; break; }
      }
    }
  }
}
// 每種地形至少 3 格寬才能過渡
export function enforceMinBandWidth(map, locked) {
  const MIN_BAND = 3;
  let changed = true, iters = 0;
  while (changed && iters < 40) {
    changed = false; iters++;
    for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLS; gx++) {
      if (locked && locked.has(`${gx},${gy}`)) continue;
      const t = map[gy][gx];
      let dominated = false;
      for (const {dx, dy} of DIRS8) {
        for (let s = 1; s <= MIN_BAND; s++) {
          const nx = gx + dx * s, ny = gy + dy * s;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) break;
          const nt = map[ny][nx];
          if (nt === t) continue;
          if (nt < t - 1) { map[gy][gx] = t - 1; dominated = true; }
          else if (nt > t + 1) { map[gy][gx] = t + 1; dominated = true; }
          break;
        }
        if (dominated) { changed = true; break; }
      }
    }
    smoothTerrainMap(map, locked);
  }
}
// 地圖生成（邊界縫合版）。exitSide=null 為第一張地圖
export function generateMapWithBorder(exitSide, borderEdge, seed = (Math.random() * 0xFFFFFFFF) | 0) {
  const rndSeed = seed | 0;
  const n1 = buildNoise2D(makePRNG(rndSeed ^ 0xAABBCC), 16);
  const n2 = buildNoise2D(makePRNG(rndSeed ^ 0x112233),  8);
  const n3 = buildNoise2D(makePRNG(rndSeed ^ 0xDEADBEEF), 32);
  const raw = Array.from({length: ROWS}, (_, gy) =>
    Array.from({length: COLS}, (_, gx) => {
      const n = n1(gx*.18, gy*.18)*.55 + n2(gx*.35, gy*.35)*.25 + n3(gx*.08, gy*.08)*.20;
      const h = ((gx - gy) / (COLS + ROWS)) * 1.8 + n * 0.7;
      return h < -0.7 ? -1 : h < -0.15 ? 0 : h < 0.67 ? 1 : h < 0.95 ? 2 : 3;
    }));
  smoothTerrainMap(raw);
  enforceMinBandWidth(raw);
  if (!exitSide || !borderEdge) return withPalms({ map: raw, seed: rndSeed >>> 0 });

  const BLEND = [1.0, 0.75, 0.40];
  const prng = makePRNG(rndSeed ^ 0xC0FFEE);
  const blendTile = (oldT, newT, k) => (oldT === newT ? oldT : (prng() < k ? oldT : newT));
  for (let depth = 0; depth < BLEND.length; depth++) {
    const k = BLEND[depth];
    if (exitSide === 'right')       { const c = depth;            for (let gy = 0; gy < ROWS; gy++) raw[gy][c] = blendTile(borderEdge[gy], raw[gy][c], k); }
    else if (exitSide === 'left')   { const c = COLS - 1 - depth; for (let gy = 0; gy < ROWS; gy++) raw[gy][c] = blendTile(borderEdge[gy], raw[gy][c], k); }
    else if (exitSide === 'bottom') { const r = depth;            for (let gx = 0; gx < COLS; gx++) raw[r][gx] = blendTile(borderEdge[gx], raw[r][gx], k); }
    else if (exitSide === 'top')    { const r = ROWS - 1 - depth; for (let gx = 0; gx < COLS; gx++) raw[r][gx] = blendTile(borderEdge[gx], raw[r][gx], k); }
  }
  const locked = new Set();
  if (exitSide === 'right')       for (let gy = 0; gy < ROWS; gy++) locked.add(`0,${gy}`);
  else if (exitSide === 'left')   for (let gy = 0; gy < ROWS; gy++) locked.add(`${COLS-1},${gy}`);
  else if (exitSide === 'bottom') for (let gx = 0; gx < COLS; gx++) locked.add(`${gx},0`);
  else if (exitSide === 'top')    for (let gx = 0; gx < COLS; gx++) locked.add(`${gx},${ROWS-1}`);
  smoothTerrainMap(raw, locked);
  enforceMinBandWidth(raw, locked);
  return withPalms({ map: raw, seed: rndSeed >>> 0 });
}
// ── 椰子樹分布（同原版 QB）──
// 每張圖 0 棵 10%、1 棵 50%、2 棵 30%、3 棵 10%；只種在沙地，離地圖邊至少 2 格、
// 離任何海格超過 5 格、旁邊一圈沒有草地、避開出生點，樹與樹之間至少隔 5 格。椰子樹擋路。
export function withPalms(gen) {
  const map = gen.map, rng = makePRNG((gen.seed ^ 0x43545245) | 0);
  const roll = rng() * 100;
  const want = roll < 10 ? 0 : roll < 20 ? 3 : roll < 50 ? 2 : 1;
  const at = (x, y) => (x < 0 || y < 0 || x >= COLS || y >= ROWS) ? null : map[y][x];
  // 第一張圖的出生點（同 findLandSpawnNear）
  let spawn = null;
  outer: for (let r = 0; r < Math.max(ROWS, COLS); r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
      const x = Math.floor(COLS * .55) + dx, y = Math.floor(ROWS * .45) + dy, t = at(x, y);
      if (t === 1 || t === 2) { spawn = { x, y }; break outer; }
    }
  const cand = [];
  for (let gy = 2; gy < ROWS - 2; gy++) for (let gx = 2; gx < COLS - 2; gx++) {
    if (map[gy][gx] !== 1) continue;
    if (spawn && Math.abs(spawn.x - gx) <= 1 && Math.abs(spawn.y - gy) <= 1) continue;
    let ok = true;
    for (let dy = -5; dy <= 5 && ok; dy++) for (let dx = -5; dx <= 5 && ok; dx++) { const t = at(gx + dx, gy + dy); if (t !== null && t <= 0) ok = false; }
    for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1 && ok; dx++) if (at(gx + dx, gy + dy) === 2) ok = false;
    if (ok) cand.push({ x: gx, y: gy });
  }
  const trees = [];
  for (let n = 0; trees.length < want && cand.length && n < cand.length * 4; n++) {
    const c = cand[Math.floor(rng() * cand.length)];
    if (trees.some(t => Math.abs(t.x - c.x) <= 4 && Math.abs(t.y - c.y) <= 4)) continue;
    trees.push({ x: c.x, y: c.y, r: rng() * Math.PI * 2, s: 0.92 + rng() * 0.16, ph: rng() * 100 });
  }
  gen.trees = trees;
  gen.treeSet = new Set(trees.map(t => t.x + ',' + t.y));
  return gen;
}
export function extractEdge(map, side) {
  if (side === 'right')  return Array.from({length: ROWS}, (_, gy) => map[gy][COLS - 1]);
  if (side === 'left')   return Array.from({length: ROWS}, (_, gy) => map[gy][0]);
  if (side === 'bottom') return Array.from({length: COLS}, (_, gx) => map[ROWS - 1][gx]);
  if (side === 'top')    return Array.from({length: COLS}, (_, gx) => map[0][gx]);
}
