// ═══════════════════════════════════════════════════════════════════════════
// geometry/pebble.js — 鵝卵石：頂點擾動的扁圓多面體（v1.1 § 05 drawPebbleObject）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 單位尺寸：水平半徑約 1、高度約 0.5，底面貼齊 y=0。實際大小由 instance 縮放決定。
// ‧ 頂點色：灰階基底 × 細微斑點；veined=true 時多一條淺色石英細紋。
//   整體色調由 instanceColor（pebbleTintFromShade）決定。
// ‧ 灰階深淺（v1.1 的 shade）由 instanceColor 乘上去，所以這裡的頂點色接近白色。
// ═══════════════════════════════════════════════════════════════════════════
import { IcosahedronGeometry } from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, fbm3, noise3, smoothstep } from '../lib/rng.js';
import { MeshBuilder, sitOnGround, Vector3 } from '../lib/geo.js';

/** 鵝卵石幾何變體數量（v1.1 shade 有 5 種值：171..175，正好一對一） */
export const PEBBLE_VARIANTS = 5;

/** 各變體的參數：扁平度、長寬比、凹凸量、是否有細紋 */
const VARIANT_PARAMS = [
  { flat: 0.50, stretch: 1.25, bump: 0.10, veined: false },
  { flat: 0.42, stretch: 1.05, bump: 0.08, veined: true },
  { flat: 0.56, stretch: 1.40, bump: 0.12, veined: false },
  { flat: 0.46, stretch: 1.15, bump: 0.07, veined: false },
  { flat: 0.52, stretch: 1.30, bump: 0.11, veined: true },
];

/**
 * @param {number} variant 0..PEBBLE_VARIANTS-1
 * @param {{ detail?: number }} [opt] detail：icosahedron 細分（預設 3；手持特寫可用 4）
 */
export function createPebbleGeometry(variant, opt = {}) {
  const vp = VARIANT_PARAMS[((variant % PEBBLE_VARIANTS) + PEBBLE_VARIANTS) % PEBBLE_VARIANTS];
  const seed = 1009 + variant * 7919;
  const rand = mulberry32(seed);
  let base = new IcosahedronGeometry(1, opt.detail ?? 3);
  base.deleteAttribute('uv');
  base.deleteAttribute('normal');
  base = mergeVertices(base);

  // 細紋平面：隨機法線、通過中心附近
  const veinN = new Vector3(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).normalize();
  const veinOff = (rand() - 0.5) * 0.4;
  const vein2N = new Vector3(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).normalize();

  const P = base.getAttribute('position');
  const v = new Vector3();
  const mb = new MeshBuilder();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    // 大尺度擾動（讓輪廓不規則）＋ 小尺度擾動（表面凹凸）
    const big = fbm3(v.x * 1.3 + seed * 0.01, v.y * 1.3, v.z * 1.3, seed, 2);
    const small = noise3(v.x * 4.5, v.y * 4.5, v.z * 4.5, seed + 77);
    const r = 1 + big * vp.bump * 1.6 + small * vp.bump * 0.25;
    v.multiplyScalar(r);
    // 拉長 + 壓扁（鵝卵石是被海浪磨圓的扁卵形）
    v.x *= vp.stretch;
    v.y *= vp.flat;
    // 底部再壓平一點，穩穩躺在地上
    if (v.y < 0) v.y *= 0.65;

    // 頂點色：接近白色的灰，讓 instanceColor 決定深淺
    const speck = noise3(v.x * 9, v.y * 9, v.z * 9, seed + 5) * 0.06 + noise3(v.x * 21, v.y * 21, v.z * 21, seed + 9) * 0.03;
    let g = 0.92 + speck;
    // 頂面略亮（被太陽曬淡）
    g += smoothstep(-0.2, 0.5, v.y) * 0.04;
    let col = [g, g * 0.985, g * 0.97];
    if (vp.veined) {
      const d = Math.abs(v.dot(veinN) - veinOff);
      const d2 = Math.abs(v.dot(vein2N) + veinOff * 0.5);
      const vein = Math.max(1 - smoothstep(0.02, 0.07, d), (1 - smoothstep(0.01, 0.035, d2)) * 0.6);
      col = [col[0] + (1.18 - col[0]) * vein, col[1] + (1.16 - col[1]) * vein, col[2] + (1.12 - col[2]) * vein];
    }
    mb.vertex(v.x, v.y, v.z, col);
  }
  const I = base.index.array;
  for (let i = 0; i < I.length; i += 3) mb.tri(I[i], I[i + 1], I[i + 2]);
  base.dispose();
  return sitOnGround(mb.build());
}

/**
 * v1.1 shade（約 171..175）→ 幾何變體。拾取、投擲後 shade 不變，所以形狀也不變。
 * 非整數或範圍外的 shade 也能得到穩定結果。
 */
export function pebbleVariantFromShade(shade) {
  const s = Math.round(Number.isFinite(shade) ? shade : 173);
  return ((s % PEBBLE_VARIANTS) + PEBBLE_VARIANTS) % PEBBLE_VARIANTS;
}

/**
 * v1.1 shade（171~175）→ 顏色倍率（線性空間，乘在 ≈0.92 的頂點灰上）。
 * 色票依 ART_DIRECTION §2.2「鵝卵石 #8e939c / #757982 / #5a5e68」與其間的兩個中間色，
 * 冷灰、5 階深淺，和石地 #bcc2ca 分得開；同 shade 永遠同顏色。
 * （v1.1 本身是 rgb(g, g-4, g-5) 的淺暖灰，差距只有 1~4，3D 改依美術方向。）
 * @returns {[number, number, number]}
 */
const PEBBLE_TINTS = [
  [0.243, 0.259, 0.299], // #82868f
  [0.193, 0.208, 0.243], // #757982
  [0.294, 0.317, 0.361], // #8e939c
  [0.111, 0.122, 0.150], // #5a5e68
  [0.150, 0.163, 0.193], // #686c75
];
export function pebbleTintFromShade(shade) {
  const s = Number.isFinite(shade) ? shade : 173;
  const t = PEBBLE_TINTS[((Math.round(s) % 5) + 5) % 5];
  const k = 1 + (s - Math.round(s)) * 0.1;      // 小數 shade：±5% 明度
  return [t[0] * k, t[1] * k, t[2] * k];
}
