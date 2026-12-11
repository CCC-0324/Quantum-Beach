// ═══════════════════════════════════════════════════════════════════════════
// geometry/wood.js — 漂流木段（v1.1 § 05b；原 wt.png 精靈圖改為程式生成）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 長軸沿 +X，主幹 -0.5..+0.5、含斷口碎片與側枝總長約 1.2；粗端在 -X、細端在 +X（保留 v1.1 棍棒剪影）。
// ‧ 略彎的中心線、縱向樹皮溝紋與節瘤、兩端鋸齒斷口露出淺色木心與年輪。
// ‧ 頂點色已是最終顏色（instanceColor 用白色）。
// ‧ 變體 0..3 對應 v1.1 woodFrameIdx：拾取、投擲後 frameIdx 不變 → 形狀不變。
// ═══════════════════════════════════════════════════════════════════════════
import { CatmullRomCurve3, Vector3 } from 'three/webgpu';
import { mulberry32, noise3, smoothstep, clamp } from '../lib/rng.js';
import { MeshBuilder, addTube, addTriFacing, rgb, mixRgb } from '../lib/geo.js';

export const WOOD_VARIANTS = 4;

// 色票（sRGB hex → 線性）
const BARK_DARK = rgb(0x5a3118);
const BARK_MID = rgb(0x8a5530);
const BARK_LIGHT = rgb(0xa8774b);
const BARK_SILVER = rgb(0xb79a7c); // 被海水曬白的部分
const HEART = rgb(0xe8d2a2);
const HEART_RING = rgb(0xc9a56e);
const HEART_DARK = rgb(0xa77a45);

/**
 * @param {number} variant 0..3
 * @param {{ segments?: number, radial?: number }} [opt]
 */
export function createWoodGeometry(variant, opt = {}) {
  const v = ((variant % WOOD_VARIANTS) + WOOD_VARIANTS) % WOOD_VARIANTS;
  const seed = 4111 + v * 6151;
  const rand = mulberry32(seed);
  const seg = opt.segments ?? 22;
  const rad = opt.radial ?? 12;

  // 略彎的中心線（在 XZ 平面彎、Y 方向微微起伏）
  const bend = (rand() - 0.5) * 0.16;
  const bend2 = (rand() - 0.5) * 0.08;
  const pts = [];
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const x = -0.5 + t;
    const z = Math.sin(t * Math.PI) * bend + Math.sin(t * Math.PI * 2) * bend2;
    const y = Math.sin(t * Math.PI) * 0.015 * (rand() - 0.3);
    pts.push(new Vector3(x, y, z));
  }
  const curve = new CatmullRomCurve3(pts, false, 'centripetal');

  // 半徑：粗端 0.085 → 細端 0.045，加上節瘤
  const r0 = 0.082 + rand() * 0.012, r1 = 0.044 + rand() * 0.008;
  const knots = [];
  const knotCount = 2 + Math.floor(rand() * 2);
  for (let k = 0; k < knotCount; k++) {
    knots.push({ t: 0.12 + rand() * 0.5, th: rand() * Math.PI * 2, s: 0.25 + rand() * 0.25 });
  }
  const grooveFreq = 7 + Math.floor(rand() * 3);
  const radius = (t, th) => {
    const taper = r0 + (r1 - r0) * smoothstep(0, 1, t);
    let r = taper * (1 + 0.06 * Math.sin(t * 9 + seed));
    // 縱向樹皮溝（沿長度方向的細溝，帶雜訊扭曲）
    const g = Math.sin(th * grooveFreq + noise3(t * 4, th, 0, seed) * 1.8);
    r *= 1 - 0.07 * Math.pow(Math.abs(g), 4);
    r *= 1 + 0.035 * noise3(t * 14, Math.cos(th) * 2, Math.sin(th) * 2, seed + 3);
    // 節瘤
    for (const kn of knots) {
      const dt = (t - kn.t) / 0.05;
      let dth = Math.abs(th - kn.th); dth = Math.min(dth, Math.PI * 2 - dth) / 0.55;
      const d2 = dt * dt + dth * dth;
      if (d2 < 4) r *= 1 + kn.s * Math.exp(-d2 * 1.4);
    }
    return r;
  };
  const color = (t, th) => {
    const g = Math.sin(th * grooveFreq + noise3(t * 4, th, 0, seed) * 1.8);
    const groove = Math.pow(Math.abs(g), 4);
    const n = noise3(t * 6, Math.cos(th) * 1.5, Math.sin(th) * 1.5, seed + 11) * 0.5 + 0.5;
    let c = mixRgb(BARK_MID, BARK_LIGHT, n * 0.8);
    // 朝上的那面被曬白（漂流木特徵）
    const up = Math.cos(th);
    c = mixRgb(c, BARK_SILVER, clamp(up, 0, 1) * 0.35 * (0.6 + n * 0.4));
    c = mixRgb(c, BARK_DARK, groove * 0.75);
    for (const kn of knots) {
      const dt = (t - kn.t) / 0.04;
      let dth = Math.abs(th - kn.th); dth = Math.min(dth, Math.PI * 2 - dth) / 0.4;
      const d2 = dt * dt + dth * dth;
      if (d2 < 1.2) c = mixRgb(c, BARK_DARK, (1 - d2 / 1.2) * 0.8); // 節瘤中心的深色疤
    }
    return c;
  };

  const mb = new MeshBuilder();
  const brokenCap = (ring, center, outward) => addBrokenEnd(mb, ring, center, outward, rand);
  addTube(mb, curve, { segments: seg, radial: rad, radius, color, capStart: brokenCap, capEnd: brokenCap });

  // 變體 1、3 多一根斷掉的小側枝
  if (v === 1 || v === 3) {
    const t = 0.35 + rand() * 0.2;
    const base = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const side = new Vector3(-tan.z, 0.55, tan.x).normalize().multiplyScalar(v === 1 ? 1 : -1);
    side.y = 0.35 + rand() * 0.3; side.normalize();
    const dir = side.clone().addScaledVector(tan, 0.6).normalize();
    const p0 = base.clone().addScaledVector(dir, -0.02);
    const p1 = base.clone().addScaledVector(dir, 0.09);
    const p2 = base.clone().addScaledVector(dir, 0.16).add(new Vector3(0, -0.01, 0));
    const branch = new CatmullRomCurve3([p0, p1, p2]);
    const br = 0.026;
    addTube(mb, branch, {
      segments: 5, radial: 7,
      radius: (tt) => br * (1 - tt * 0.35),
      color: (tt, th) => mixRgb(BARK_MID, BARK_DARK, Math.pow(Math.abs(Math.sin(th * 4)), 4) * 0.6),
      capEnd: (ring, center, outward) => addBrokenEnd(mb, ring, center, outward, rand, 0.6),
    });
  }

  const g = mb.build();
  return g;
}

/**
 * 鋸齒斷口：外圈樹皮 → 內圈淺色木心（含年輪），部分頂點沿長軸凸出成木刺。
 * @param {MeshBuilder} mb
 * @param {Vector3[]} ring 管末端那一圈（最後一點與第一點重複）
 * @param {Vector3} center
 * @param {Vector3} outward 斷口朝外方向（長軸方向）
 * @param {() => number} rand
 * @param {number} [jag] 鋸齒幅度倍率
 */
function addBrokenEnd(mb, ring, center, outward, rand, jag = 1) {
  const n = ring.length - 1;
  const dir = outward.clone().normalize();
  // 斷面估計半徑
  let rAvg = 0;
  for (let j = 0; j < n; j++) rAvg += ring[j].distanceTo(center);
  rAvg /= n;
  const levels = [1.0, 0.82, 0.55, 0.25];
  const ringIds = [];
  // level 0：沿用外圈位置（獨立頂點，讓斷面有自己的法線）
  for (let L = 0; L < levels.length; L++) {
    const k = levels[L];
    const ids = [];
    for (let j = 0; j < n; j++) {
      const off = ring[j].clone().sub(center);
      const p = center.clone().addScaledVector(off, k);
      // 鋸齒：越內圈凸得越多、越不規則
      let push = 0;
      if (L > 0) {
        const spike = rand();
        push = (spike * spike) * rAvg * 0.9 * jag * (0.4 + L * 0.25);
        if (spike > 0.88) push += rAvg * 0.9 * jag; // 偶爾一根長木刺
      }
      p.addScaledVector(dir, push);
      let col;
      if (L === 0) col = mixRgb(BARK_DARK, BARK_MID, 0.3);
      else if (L === 1) col = HEART_DARK;
      else col = L % 2 === 0 ? HEART : HEART_RING;
      ids.push(mb.vertex(p.x, p.y, p.z, col, dir.x, dir.y, dir.z));
    }
    ringIds.push(ids);
  }
  const cp = center.clone().addScaledVector(dir, rAvg * 0.35 * jag * rand());
  const cId = mb.vertex(cp.x, cp.y, cp.z, HEART_RING, dir.x, dir.y, dir.z);
  for (let L = 0; L < ringIds.length - 1; L++) {
    const A = ringIds[L], B = ringIds[L + 1];
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      addTriFacing(mb, A[j], A[j2], B[j2], dir);
      addTriFacing(mb, A[j], B[j2], B[j], dir);
    }
  }
  const last = ringIds[ringIds.length - 1];
  for (let j = 0; j < n; j++) addTriFacing(mb, cId, last[j], last[(j + 1) % n], dir);
}
