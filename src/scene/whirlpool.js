// ═══════════════════════════════════════════════════════════════════════════
// src/scene/whirlpool.js — 深海漩渦（v1.1 § 22.5 drawDeepSeaWhirlpool）
// ───────────────────────────────────────────────────────────────────────────
// 一片貼在深海格水面上的圓形 quad，整個漩渦在 shader 內以極座標畫出：
//   ‧ 5 圈暗色同心環（外淡內濃）           rgba(10,20,50)
//   ‧ 4 條 1.5 圈的螺旋臂，緩慢旋轉 now·0.0008   rgba(50,100,170)
//   ‧ 中心暗渦，亮度隨 sin(now·0.003) 脈動      rgba(5,12,35)
//   ‧ 2 道向外擴散的漣漪，週期 2500 ms         rgba(70,130,200)
//   ‧ 生成時 500 ms 淡入
// 尺寸換算：v1.1 環半徑 rx = 3..14 px（等角投影的橢圓 2:1 = 地面上的圓）
//   → 14 px / 39.6 px·unit⁻¹ ≈ 0.35 unit；3D 斜視下偏小，放大 SCALE = 1.3 → 半徑 ≈ 0.46 unit。
// 量子世界也保留漩渦（回程入口），翻轉時兩面都有。
// ═══════════════════════════════════════════════════════════════════════════
import { PlaneGeometry, Mesh } from 'three/webgpu';
import {
  uv, uniform, float, vec4, mix, smoothstep, sin, cos, atan, length, fract, max, abs, clamp, pow,
} from 'three/tsl';
import { WATER_Y, HALF_COLS, HALF_ROWS } from '../core/units.js';
import { SCENE_COLORS as C } from './palette.js';
import { srgb, toLinear, finalizeMaterial } from './tslUtil.js';

const PX = 39.6; // v1.1 像素 / unit
/** 3D 版放大倍率：深海水面比 v1.1 的平塗色亮且有波紋，原尺寸太小看不清楚 */
const SCALE = 1.3;
/** 漩渦外半徑（world unit） */
export const WHIRLPOOL_RADIUS = (14 * SCALE) / PX;
const QUAD = WHIRLPOOL_RADIUS * 2 * 1.35;

function makeWhirlpoolMaterial(mats, uFade, uNow) {
  const m = mats.unlit({ unique: true, transparent: true, depthWrite: false, name: 'm2-whirlpool', darkAnchor: 'object' });
  m.depthWrite = false;
  m.transparent = true;
  // uv → 以中心為原點、單位 = px（v1.1 尺度）
  const R = (QUAD / 2 * PX) / SCALE;                 // quad 半徑（v1.1 px）
  const p = uv().sub(0.5).mul(2 * R);
  const r = length(p);
  const th = atan(p.y, p.x);
  const now = uNow;
  const rot = now.mul(0.0008);

  // 暗色同心環：rx = 3 + f·11、線寬 2 + 2f、alpha (0.25 + 0.35(1−f))·0.8·0.9
  let ringA = float(0);
  for (let ring = 1; ring <= 5; ring++) {
    const f = ring / 5;
    const rr = 3 + f * 11;
    const w = (2 + f * 2) * 0.5;
    const a = Math.min(1, (0.25 + 0.35 * (1 - f)) * 0.8 * 0.9 * 1.3);
    ringA = max(ringA, float(1).sub(smoothstep(w * 0.6, w + 0.6, abs(r.sub(rr)))).mul(a));
  }
  // 底色：圈內淡淡的暗色填滿（3D 版補一層，讓漩渦在亮水面上讀得出來）
  const fill = float(1).sub(smoothstep(9, 15, r)).mul(0.4);
  let col = srgb(C.whirlpool.dark);
  let alpha = max(ringA, fill);

  // 螺旋臂：角度 = armOff + t·3π、半徑 = 1 + 12t  →  t = (r − 1)/12
  const tArm = clamp(r.sub(1).div(12), 0, 1);
  const phase = th.sub(rot).sub(tArm.mul(Math.PI * 3));
  const arm = pow(cos(phase.mul(4)).mul(0.5).add(0.5), float(12))
    .mul(smoothstep(0.5, 1.5, r)).mul(float(1).sub(smoothstep(12.5, 13.8, r)));
  const armA = arm.mul(0.85);
  col = mix(col, srgb(C.whirlpool.arm), armA.div(max(alpha.add(armA), 0.001)));
  alpha = alpha.add(armA.mul(float(1).sub(alpha)));

  // 中心暗渦
  const pulse = sin(now.mul(0.003)).mul(0.5).add(0.5);
  const coreA = float(1).sub(smoothstep(0, 5, r)).mul(float(0.35).add(pulse.mul(0.15))).mul(0.95).mul(1.6);
  col = mix(col, srgb(C.whirlpool.core), clamp(coreA, 0, 1));
  alpha = alpha.add(clamp(coreA, 0, 1).mul(float(1).sub(alpha)));

  // 漣漪
  let ripA = float(0);
  for (let k = 0; k < 2; k++) {
    const rt = fract(now.div(2500).add(k * 0.5));
    const rr = rt.mul(10).add(4);
    const a = float(1).sub(rt).mul(float(1).sub(rt)).mul(0.45 * 0.8);
    ripA = max(ripA, float(1).sub(smoothstep(0.4, 1.1, abs(r.sub(rr)))).mul(a));
  }
  col = mix(col, srgb(C.whirlpool.ripple), ripA.div(max(alpha.add(ripA), 0.001)));
  alpha = alpha.add(ripA.mul(float(1).sub(alpha)));

  alpha = alpha.mul(uFade).mul(float(1).sub(smoothstep(R * 0.92, R, r)));
  return finalizeMaterial(mats, m, { colorNode: vec4(toLinear(col), alpha), darkAnchor: 'object' });
}

/**
 * @param {any} ctx
 */
export function createWhirlpool(ctx) {
  const mats = ctx.materials;
  const uFade = uniform(0);
  const uNow = uniform(0);
  const geo = new PlaneGeometry(QUAD, QUAD);
  geo.rotateX(-Math.PI / 2);
  const mat = makeWhirlpoolMaterial(mats, uFade, uNow);
  const meshes = {};
  for (const s of ['A', 'B']) {
    const mesh = new Mesh(geo, mat);
    mesh.name = `M2-whirlpool-${s}`;
    mesh.renderOrder = 3;
    mesh.visible = false;
    meshes[s] = mesh;
  }
  let current = null; // { gx, gy, born }

  return {
    meshes,
    /** 設定（或清除）漩渦；born 省略時以 nowMs 為生成時間（淡入 500 ms） */
    set(wp, nowMs) {
      if (!wp) { current = null; meshes.A.visible = meshes.B.visible = false; return; }
      if (current && current.gx === wp.gx && current.gy === wp.gy) return;
      current = { gx: wp.gx, gy: wp.gy, born: wp.born ?? nowMs };
      for (const s of ['A', 'B']) {
        meshes[s].position.set(wp.gx - HALF_COLS, WATER_Y + 0.004, wp.gy - HALF_ROWS);
      }
    },
    get current() { return current; },
    update(nowMs, flipping) {
      if (!current) { meshes.A.visible = meshes.B.visible = false; return; }
      uNow.value = nowMs;
      uFade.value = Math.min(1, Math.max(0, (nowMs - current.born) / 500));
      meshes.A.visible = true;
      meshes.B.visible = !!flipping;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      meshes.A.removeFromParent();
      meshes.B.removeFromParent();
    },
  };
}
