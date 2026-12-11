// ═══════════════════════════════════════════════════════════════════════════
// src/objects/small/lib/rng.js — 可重現的雜湊 / 亂數 / 雜訊（M6a 內部用，不依賴 three.js）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 同一顆種子永遠產生同一個形狀：幾何變體、擺放角度都由這裡決定。
// ‧ hash2 / hash3 用來把「格子座標」或「物件欄位」變成穩定的亂數，
//   讓 View 不需要在 state 裡另外存角度。
// ═══════════════════════════════════════════════════════════════════════════

/** mulberry32：32-bit 種子 → () => [0, 1) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 整數雜湊（v1.1 也用相同的 imul 混合手法） */
export function hashInt(n) {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 兩個數字 → [0, 1)（可傳小數，會先放大取整） */
export function hash2(a, b, salt = 0) {
  const ia = Math.round(a * 1000) | 0;
  const ib = Math.round(b * 1000) | 0;
  return hashInt(ia * 374761393 + ib * 668265263 + salt * 2246822519) / 4294967296;
}

/** 三個數字 → [0, 1) */
export function hash3(a, b, c, salt = 0) {
  return hash2(a + c * 7.31, b - c * 3.17, salt + 911);
}

/** 字串 → 32-bit 種子 */
export function seedFromString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ── 3D value noise（平滑插值，足夠做石頭表面擾動與樹皮紋）────────────────
function lattice(ix, iy, iz, seed) {
  return hashInt(ix * 73856093 ^ iy * 19349663 ^ iz * 83492791 ^ seed) / 4294967296;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

/** 3D value noise，回傳 [-1, 1] */
export function noise3(x, y, z, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const c000 = lattice(ix, iy, iz, seed), c100 = lattice(ix + 1, iy, iz, seed);
  const c010 = lattice(ix, iy + 1, iz, seed), c110 = lattice(ix + 1, iy + 1, iz, seed);
  const c001 = lattice(ix, iy, iz + 1, seed), c101 = lattice(ix + 1, iy, iz + 1, seed);
  const c011 = lattice(ix, iy + 1, iz + 1, seed), c111 = lattice(ix + 1, iy + 1, iz + 1, seed);
  const x00 = lerp(c000, c100, u), x10 = lerp(c010, c110, u);
  const x01 = lerp(c001, c101, u), x11 = lerp(c011, c111, u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w) * 2 - 1;
}

/** 碎形 value noise（octaves 層），回傳約 [-1, 1] */
export function fbm3(x, y, z, seed = 0, octaves = 3) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(x * freq, y * freq, z * freq, seed + i * 1013);
    norm += amp; amp *= 0.5; freq *= 2.03;
  }
  return sum / norm;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export { lerp };
