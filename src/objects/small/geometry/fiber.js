// ═══════════════════════════════════════════════════════════════════════════
// geometry/fiber.js — 椰子纖維：一小團棕色細絲（v1.1 § 12 drawCottonYarn）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 一團 = 約 50 條沿扁橢球面纏繞的細絲（蓬鬆的團身）＋ 6~8 縷鬆脫的短毛邊，
//   全部是細管（4 邊形截面）合併成一個幾何，整團再用 InstancedMesh 複製。
// ‧ 絲的粗細依 v1.1 筆畫寬（1.8~2.8px / 56px 格寬）換算後略減，遠看仍讀得出「一團」。
// ‧ 色盤沿用 v1.1 的 8 種深淺咖啡 / 米色。
// ‧ 直徑約 1（含毛邊；實際大小由 instance 縮放），底面貼齊 y=0。
// ═══════════════════════════════════════════════════════════════════════════
import { CatmullRomCurve3, CubicBezierCurve3, Vector3 } from 'three/webgpu';
import { mulberry32 } from '../lib/rng.js';
import { MeshBuilder, addTube, rgb, sitOnGround } from '../lib/geo.js';

export const FIBER_VARIANTS = 3;

/** v1.1 fiberColors（去掉 alpha） */
const FIBER_COLORS = [0x5a3714, 0x6e461c, 0x8c5f2d, 0xa5783c, 0xbe9655, 0xd2af6e, 0x643e16, 0x9b6932].map(rgb);

/** 團身的扁橢球半徑 */
const BODY = { x: 0.3, y: 0.15, z: 0.24 };

/**
 * @param {number} variant 0..2
 * @param {{ wraps?: number, strays?: number }} [opt]
 */
export function createFiberGeometry(variant, opt = {}) {
  const v = ((variant % FIBER_VARIANTS) + FIBER_VARIANTS) % FIBER_VARIANTS;
  const rand = mulberry32(7717 + v * 1543);
  const mb = new MeshBuilder();
  const pick = () => FIBER_COLORS[Math.floor(rand() * FIBER_COLORS.length)];
  const shadeOf = (col, k) => [col[0] * k, col[1] * k, col[2] * k];
  const cy = BODY.y * 0.92;                       // 團身中心高度（底部壓扁貼地）

  // ── 團身：沿橢球面纏繞的弧 ──────────────────────────────────────────────
  const wraps = opt.wraps ?? (46 + Math.floor(rand() * 10));
  const axis = new Vector3(), e1 = new Vector3(), e2 = new Vector3(), d = new Vector3();
  for (let i = 0; i < wraps; i++) {
    // 隨機大圓：法向 axis，起點方向 e1
    axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    e1.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(axis).normalize();
    e2.crossVectors(axis, e1);
    const span = 1.6 + rand() * 1.8;              // 弧長（rad）
    const a0 = rand() * Math.PI * 2;
    const shell = 0.72 + rand() * 0.36;           // 內外層
    const pts = [];
    const n = 7;
    for (let k = 0; k <= n; k++) {
      const a = a0 + (k / n) * span;
      d.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
      const jit = 1 + (rand() - 0.5) * 0.22;
      const x = d.x * BODY.x * shell * jit;
      const z = d.z * BODY.z * shell * jit;
      let y = cy + d.y * BODY.y * shell * jit;
      y = Math.max(y, 0.012 + rand() * 0.01);       // 底部壓在地上
      pts.push(new Vector3(x, y, z));
    }
    const curve = new CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    const col = pick();
    const k = 0.85 + rand() * 0.25;
    const r = 0.016 + rand() * 0.009;
    addTube(mb, curve, {
      segments: 14, radial: 4,
      radius: (t) => r * (0.75 + 0.25 * Math.sin(Math.PI * t)),
      color: () => shadeOf(col, k),
    });
  }

  // ── 毛邊：幾縷從團身鬆脫、末端垂到地上的短絲（太多太長遠看會像腳，故少而短）──
  const strays = opt.strays ?? (6 + Math.floor(rand() * 3));
  for (let i = 0; i < strays; i++) {
    const ang = rand() * Math.PI * 2;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const len = 0.06 + rand() * 0.12;
    const p0 = new Vector3(dx * BODY.x * 0.6, cy * (0.6 + rand() * 0.6), dz * BODY.z * 0.6);
    const edgeX = dx * BODY.x * 1.0, edgeZ = dz * BODY.z * 1.0;
    const curl = (rand() - 0.5) * 0.18;
    const p1 = new Vector3(edgeX - dz * curl, cy * 0.9 + rand() * 0.05, edgeZ + dx * curl);
    const p2 = new Vector3(edgeX + dx * len * 0.6 + dz * curl, 0.03 + rand() * 0.04, edgeZ + dz * len * 0.6 - dx * curl);
    const p3 = new Vector3(edgeX + dx * len, 0.012, edgeZ + dz * len);
    const col = pick();
    const k = 0.85 + rand() * 0.25;
    const r = 0.012 + rand() * 0.006;
    addTube(mb, new CubicBezierCurve3(p0, p1, p2, p3), {
      segments: 10, radial: 4,
      radius: (t) => r * (1 - t * 0.5),
      color: () => shadeOf(col, k),
    });
  }
  return sitOnGround(mb.build());
}
