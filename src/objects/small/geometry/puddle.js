// ═══════════════════════════════════════════════════════════════════════════
// geometry/puddle.js — 小水灘（v1.1 § 08b drawPuddle）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 不規則輪廓的薄片，貼在石地頂面。兩個幾何：
//     rim   ：比水面大一圈的濕石暈（深灰、半透明）
//     water ：水面本體（淡藍、反光、淡入由材質處理）
// ‧ uv：x = 到中心的相對距離（0 中心、1 邊緣），y = 角度 / 2π，供 TSL 做邊緣漸層。
// ‧ 半徑約 1（實際大小由 instance 縮放），y = 0。
// ═══════════════════════════════════════════════════════════════════════════
import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu';
import { mulberry32, noise3 } from '../lib/rng.js';

export const PUDDLE_VARIANTS = 3;

function outlineFn(variant) {
  const rand = mulberry32(8807 + variant * 3301);
  const s = Math.floor(rand() * 1000);
  const a1 = rand() * 6.28, a2 = rand() * 6.28;
  return (th) => 1
    + 0.12 * noise3(Math.cos(th) * 1.2, Math.sin(th) * 1.2, 0.5, s)
    + 0.06 * Math.sin(th * 2 + a1)
    + 0.04 * Math.sin(th * 3 + a2);
}

function blob(variant, scale, rings, segs, y) {
  const R = outlineFn(variant);
  const pos = [], uv = [], nor = [], idx = [];
  pos.push(0, y, 0); uv.push(0, 0); nor.push(0, 1, 0);
  for (let k = 1; k <= rings; k++) {
    const rr = k / rings;
    for (let i = 0; i < segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const r = R(th) * rr * scale;
      // 等角鏡頭下 v1.1 的水灘是 13×7 的橢圓 → 3D 裡是圓，所以 x/z 等比
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
      uv.push(rr, i / segs);
      nor.push(0, 1, 0);
    }
  }
  for (let i = 0; i < segs; i++) idx.push(0, 1 + ((i + 1) % segs), 1 + i);
  for (let k = 1; k < rings; k++) {
    const a0 = 1 + (k - 1) * segs, b0 = 1 + k * segs;
    for (let i = 0; i < segs; i++) {
      const i2 = (i + 1) % segs;
      idx.push(a0 + i, a0 + i2, b0 + i2, a0 + i, b0 + i2, b0 + i);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** @param {number} variant 0..2 */
export function createPuddleGeometry(variant) {
  return {
    rim: blob(variant, 1.18, 3, 48, 0),
    water: blob(variant, 1.0, 4, 48, 0.004),
  };
}
