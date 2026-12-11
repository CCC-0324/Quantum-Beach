// ═══════════════════════════════════════════════════════════════════════════
// src/scene/tslUtil.js — M2 共用的 TSL 工具（雜訊、色彩、場貼圖取樣、材質收尾）
// ═══════════════════════════════════════════════════════════════════════════
import { Color } from 'three/webgpu';
import {
  Fn, float, vec2, vec3, fract, floor, sin, dot, mix, max, min, sqrt, pow, clamp, fwidth, smoothstep,
} from 'three/tsl';
import { COLS, ROWS, HALF_COLS, HALF_ROWS } from '../core/units.js';
import { hexToRGB } from './palette.js';

/** sRGB hex → vec3（仍是 sRGB 數值；最後再用 toLinear 轉換） */
export const srgb = (hex) => { const [r, g, b] = hexToRGB(hex); return vec3(r, g, b); };

/** 近似 sRGB → 線性（gamma 2.2；與 materials.js「暗 x% → (1-x)^2.2」相同近似） */
export const toLinear = (c) => pow(max(c, vec3(0)), vec3(2.2));

/** 明度（sRGB 數值上的 Rec.709 權重） */
export const luma = (c) => dot(c, vec3(0.2126, 0.7152, 0.0722));

/** 2D → [0,1) 雜湊 */
export const hash12 = Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)))
  .setLayout({ name: 'qbHash12', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

/** 2D → 2D [0,1) 雜湊 */
export const hash22 = Fn(([p]) => fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))).mul(43758.5453)))
  .setLayout({ name: 'qbHash22', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] });

/** 2D value noise，[0,1] */
export const valueNoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const a = hash12(i);
  const b = hash12(i.add(vec2(1, 0)));
  const c = hash12(i.add(vec2(0, 1)));
  const d = hash12(i.add(vec2(1, 1)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}).setLayout({ name: 'qbValueNoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

/** 3 階 fbm，[0,1] */
export const fbm3 = Fn(([p]) => valueNoise(p).mul(0.5)
  .add(valueNoise(p.mul(2.03).add(vec2(17.1, 3.7))).mul(0.3))
  .add(valueNoise(p.mul(4.11).add(vec2(5.3, 41.9))).mul(0.2)))
  .setLayout({ name: 'qbFbm3', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

/** 2D Worley：回傳 (F1, F2) 距離 */
export const worley2 = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const F1 = float(8).toVar();
  const F2 = float(8).toVar();
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      const o = vec2(x, y);
      const r = o.add(hash22(i.add(o))).sub(f);
      const d = dot(r, r);
      F2.assign(min(F2, max(F1, d)));
      F1.assign(min(F1, d));
    }
  }
  return vec2(sqrt(F1), sqrt(F2));
}).setLayout({ name: 'qbWorley2', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] });

/** world xz → 場貼圖 uv（見 fields.js） */
export const fieldUV = (xz) => vec2(
  xz.x.add(HALF_COLS + 0.5).div(COLS),
  xz.y.add(HALF_ROWS + 0.5).div(ROWS),
);

/** 0..1 編碼的有號距離 → 格（範圍 ±range） */
export const decodeSD = (v, range) => v.sub(0.5).mul(2 * range);

/**
 * 細節淡出係數（ART_DIRECTION：高頻細節縮小後會閃爍）。
 * freq = 每 unit 的格數；當一格小於約 4 px 時開始淡出、小於約 1.7 px 時完全消失。
 * @param {any} xz  world/靜止座標 xz（fragment）
 */
export const detailFade = (xz, freq) => {
  const upp = fwidth(xz.x).add(fwidth(xz.y)).mul(0.5); // unit / pixel
  return float(1).sub(smoothstep(0.25, 0.6, upp.mul(freq)));
};

/** 夾在 0..1 */
export const sat = (x) => clamp(x, 0, 1);

/**
 * 材質收尾：設定 colorNode / emissiveNode，交給 materials.adopt() 套上夜晚黑暗遮罩。
 * （adopt 是 docs/ARCHITECTURE.md 規定的「部件自寫 TSL 材質」逃生口。）
 * 也補上 emissive 欄位：bloom 的 MRT 會讀 material.emissive。
 */
export function finalizeMaterial(mats, m, { colorNode, emissiveNode, ...adoptOpts }) {
  if (!m.emissive) m.emissive = new Color(0x000000);
  // MeshBasicNodeMaterial（unlit）沒有 emissiveIntensity：若讓 three 走預設的
  // materialEmissive（color × emissiveIntensity）會得到 NaN，bloom 的 MRT 會把整個畫面染黑。
  // 一律給明確的 emissiveNode。
  if (m.emissiveIntensity === undefined) m.emissiveIntensity = 1;
  if (colorNode) m.colorNode = colorNode;
  m.emissiveNode = emissiveNode || vec3(0, 0, 0);
  return mats.adopt(m, { outline: false, ...adoptOpts });
}
