// ████████████████████████████████████████████████████████████
// src/core/rng.js — 決定性亂數與數學小工具（邏輯層與畫面層共用，不 import three.js）
//   同一個 seed 必得同樣結果：地圖、色偏、裝飾都由 seed 推導，狀態裡只需存 seed。
// ████████████████████████████████████████████████████████████

/** mulberry32 變形（同 v1.1 § 17 makePRNG）→ 回傳 () => [0,1) */
export function makePRNG(seed) {
  let s = seed;
  return () => {
    s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const smoothstep01 = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;

/** 可平鋪的 2D value noise（同 v1.1 buildNoise2D）→ (x, y) => [-1, 1] */
export function buildNoise2D(rng, size) {
  const g = Array.from({ length: size }, () => Array.from({ length: size }, () => rng() * 2 - 1));
  const ss = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = ((Math.floor(x) % size) + size) % size, yi = ((Math.floor(y) % size) + size) % size;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const xi1 = (xi + 1) % size, yi1 = (yi + 1) % size;
    return lerp(lerp(g[yi][xi], g[yi][xi1], ss(xf)), lerp(g[yi1][xi], g[yi1][xi1], ss(xf)), ss(yf));
  };
}
/** 每張地圖的格子色偏雜訊（v1.1 tileNoise），由地圖 seed 推導。 */
export function tileNoiseFor(seed) { return buildNoise2D(makePRNG((seed | 0) ^ 0xC010C0), 16); }
