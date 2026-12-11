// ═══════════════════════════════════════════════════════════════════════════
// src/scene/rain.js — GPU 雨（v1.1 § 00.5 下雨系統的畫面部分）
// ───────────────────────────────────────────────────────────────────────────
// 何時下雨（每 60 s、5%、持續 18–42 s）屬於遊戲邏輯；本模組只負責畫，
// 由 setRain(intensity) / state.rain 控制：intensity 0 = 不下、0..1 = 小雨～大雨。
//   ‧ 雨滴數 = 55 + 250·i（v1.1 rainTargetCount）× quality.particleScale
//   ‧ 落速倍率 = 0.85 + 0.6·i（v1.1 rainSpeedMul）
//   ‧ 全域不透明度每 60fps 幀往目標逼近 5%（v1.1 rainAlpha），雨絲 alpha 0.55·0.9
//   ‧ 顏色：白天 rgba(215,230,248)、夜晚 rgba(175,200,230)；不套用夜晚染黑（自行控制色調）
//   ‧ 雨只落在地圖範圍內（v1.1 以地圖菱形裁切）：以「沿視線投影到地面的位置」判斷，
//     落在 VOID 或地圖外的部分不畫。
//
// 實作：完全在 GPU 上計算，CPU 每幀只更新幾個 uniform。
//   ‧ 雨絲：InstancedMesh（每個 instance 一條細長 quad，aSeed 決定一切）。
//     每滴雨以週期 period = H / speed 循環；第 k 個週期的落點 xz = hash(seed, k)，
//     落點高度從逐格貼圖（tileTex）讀取，所以雨滴剛好落在地面/水面上。
//     雨量變化時以「週期開始時抽籤」決定此週期是否出現 → 不會在半空中突然消失。
//   ‧ 水花：第二個 InstancedMesh，與雨絲一一對應，在雨滴上一個週期的落點播放：
//     陸地 = 螢幕平面上的上半弧（v1.1），水面 = 水平擴散的漣漪圈。
// ═══════════════════════════════════════════════════════════════════════════
import { BufferGeometry, BufferAttribute, InstancedMesh, InstancedBufferAttribute } from 'three/webgpu';
import {
  attribute, uniform, float, vec2, vec3, vec4, mix, smoothstep, step, texture, floor, fract, sin, dot,
  normalize, cross, length, abs, max, clamp, varying, uv, atan,
} from 'three/tsl';
import { COLS, ROWS, HALF_COLS, HALF_ROWS, WATER_Y } from '../core/units.js';
import { CAMERA_OFFSET_DIR, SCREEN_RIGHT, SCREEN_UP } from '../render/camera.js';
import { SCENE_COLORS as C, hexToRGB } from './palette.js';
import { finalizeMaterial } from './tslUtil.js';
import { TILE_Y_MIN, TILE_Y_SPAN } from './fields.js';

/** 雨滴上限（大雨 305 滴 × 餘裕） */
export const RAIN_MAX = 640;
/** 雨滴落下的高度（world unit）：要夠高才能蓋滿畫面上方 */
const FALL_H = 11;
/** v1.1 像素 → unit：垂直螢幕像素 / (39.6 × cos30°) */
const PX_V = 39.6 * Math.cos(Math.PI / 6);
const PX = 39.6;

const lin = (hex) => hexToRGB(hex).map((c) => c ** 2.2);

// ── TSL 小工具 ──
const h11 = (x) => fract(sin(x.mul(12.9898).add(4.1414)).mul(43758.5453));
const h21 = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));

/**
 * 共用：計算某個 instance 在「第 k 週期」的落點（xz、y、是否為水、是否有效）。
 */
function landingAt(tileTex, seed, k) {
  const rx = h21(vec2(seed.x.mul(97.3).add(k.mul(0.731)), seed.y.mul(13.1).add(k.mul(1.37))));
  const rz = h21(vec2(seed.y.mul(41.7).add(k.mul(1.913)), seed.z.mul(77.9).add(k.mul(0.517))));
  const x = rx.mul(COLS).sub(HALF_COLS + 0.5);
  const z = rz.mul(ROWS).sub(HALF_ROWS + 0.5);
  const tuv = vec2(x.add(HALF_COLS + 0.5).div(COLS), z.add(HALF_ROWS + 0.5).div(ROWS));
  const tile = texture(tileTex, tuv, float(0));
  const y = tile.r.mul(TILE_Y_SPAN).add(TILE_Y_MIN);
  return { x, z, y, water: tile.g, valid: tile.a, lottery: h21(vec2(seed.w.mul(53.1).add(k.mul(0.173)), seed.x.mul(9.7))) };
}

/** 沿視線投影到 y = WATER_Y 平面的 xz（ortho 鏡頭 → 與 v1.1 的螢幕空間裁切等價） */
function groundXZ(P) {
  const V = CAMERA_OFFSET_DIR;
  return P.xz.sub(vec2(V.x, V.z).mul(P.y.sub(WATER_Y).div(V.y)));
}

export function createRain(ctx, tex) {
  const mats = ctx.materials;
  const U = mats.uniforms;
  const uAlpha = uniform(0);       // 全域不透明度（淡入淡出）
  const uDensity = uniform(0);     // 0..1：此刻應出現的雨滴比例
  const uRainT = uniform(0);       // 雨的時鐘：∫ 落速倍率 dt（秒）→ 改變雨量時雨滴不跳動

  // ── 雨絲 ──
  const streakGeo = new BufferGeometry();
  // aCorner：x = 0（頭）..1（尾）、y = −1..1（寬）
  streakGeo.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
  streakGeo.setAttribute('aCorner', new BufferAttribute(new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), 2));
  streakGeo.setIndex([0, 2, 1, 1, 2, 3]);
  const seeds = new Float32Array(RAIN_MAX * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  const seedAttr = new InstancedBufferAttribute(seeds, 4);
  streakGeo.setAttribute('aSeed', seedAttr);

  const streakMat = mats.unlit({ unique: true, transparent: true, depthWrite: false, ignoreDarkness: true, name: 'm2-rain' });
  {
    const seed = attribute('aSeed', 'vec4');
    const corner = attribute('aCorner', 'vec2');
    const vy = seed.y.mul(6).add(8);              // 8–14 px/frame
    const vx = seed.z.mul(1.1).add(1.4);          // 1.4–2.5 px/frame
    const lenPx = seed.w.mul(11).add(9);          // 9–20 px
    const speed = vy.mul(60 / PX_V);              // unit/s（落速倍率已累積在 uRainT 內）
    const period = float(FALL_H).div(speed);
    const cyc = uRainT.div(period).add(seed.x.mul(7.31));
    const k = floor(cyc);
    const c = fract(cyc);
    const L = landingAt(tex.tileTex, seed, k);
    // 風偏：v1.1 每幀往螢幕右方 vx px → 世界中沿 SCREEN_RIGHT
    const drift = vx.div(vy).mul(PX_V / PX);    // 每單位落下高度的水平位移
    const SR = vec3(SCREEN_RIGHT.x, 0, SCREEN_RIGHT.z);
    const rem = float(1).sub(c).mul(FALL_H);      // 離落點還有多高
    const head = vec3(L.x, L.y, L.z).add(vec3(0, 1, 0).mul(rem)).sub(SR.mul(drift.mul(rem)));
    const dir = normalize(vec3(SR.x.mul(drift), float(-1), SR.z.mul(drift)));
    const len = lenPx.div(PX_V);
    const V = vec3(CAMERA_OFFSET_DIR.x, CAMERA_OFFSET_DIR.y, CAMERA_OFFSET_DIR.z);
    const side = normalize(cross(dir, V));
    const width = 1.6 / PX;
    const show = step(L.lottery, uDensity).mul(L.valid);
    const P = head.sub(dir.mul(len.mul(corner.x))).add(side.mul(corner.y.mul(width * 0.5)));
    // 不顯示的雨滴縮成一點
    streakMat.positionNode = mix(head, P, show);
    const gxz = varying(groundXZ(P), 'vRainGround');
    const vFade = varying(show.mul(smoothstep(FALL_H, FALL_H * 0.72, rem)), 'vRainFade');
    const vAcross = varying(corner.y, 'vRainAcross');
    // 裁切：投影到地面的位置要在地圖內、而且不是 VOID
    const guv = vec2(gxz.x.add(HALF_COLS + 0.5).div(COLS), gxz.y.add(HALF_ROWS + 0.5).div(ROWS));
    const inside = step(0, guv.x).mul(step(guv.x, 1)).mul(step(0, guv.y)).mul(step(guv.y, 1));
    const valid = texture(tex.tileTex, clamp(guv, 0.001, 0.999)).a;
    const soft = float(1).sub(abs(vAcross)).mul(0.5).add(0.5);
    const [dr, dg, db] = lin(C.rain.day);
    const [nr, ng, nb] = lin(C.rain.night);
    const col = mix(vec3(dr, dg, db), vec3(nr, ng, nb), step(0.5, U.uNight));
    const a = uAlpha.mul(0.55 * 0.9).mul(inside).mul(valid).mul(vFade).mul(soft);
    finalizeMaterial(mats, streakMat, { colorNode: vec4(col, a), ignoreDarkness: true });
  }
  const streaks = new InstancedMesh(streakGeo, streakMat, RAIN_MAX);
  streaks.name = 'M2-rain';
  streaks.frustumCulled = false;
  streaks.renderOrder = 20;
  streaks.count = 0;

  // ── 水花 / 漣漪 ──
  const splashGeo = new BufferGeometry();
  splashGeo.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
  splashGeo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  splashGeo.setIndex([0, 1, 2, 2, 1, 3]);
  splashGeo.setAttribute('aSeed', seedAttr);
  const splashMat = mats.unlit({ unique: true, transparent: true, depthWrite: false, ignoreDarkness: true, name: 'm2-rain-splash' });
  {
    const seed = attribute('aSeed', 'vec4');
    const vy = seed.y.mul(6).add(8);
    const speed = vy.mul(60 / PX_V);
    const period = float(FALL_H).div(speed);
    const cyc = uRainT.div(period).add(seed.x.mul(7.31));
    const k = floor(cyc);
    const age = fract(cyc).mul(period);                          // 秒，自上一次落地
    const L = landingAt(tex.tileTex, seed, k.sub(1));
    const life = h11(seed.z.mul(31.7).add(k)).mul(7).add(9).div(60); // 9–16 幀
    const isW = step(0.5, L.water);
    const lifeW = life.mul(2.2);                                 // 漣漪留久一點
    const lf = mix(life, lifeW, isW);
    const p = clamp(age.div(lf), 0, 1);
    const show = step(L.lottery, uDensity).mul(L.valid).mul(step(age, lf));
    const cu = uv().sub(0.5).mul(2);
    // 陸地：螢幕平面的 quad；水面：水平 quad
    const R = 0.26; // quad 半徑（unit）
    const SRv = vec3(SCREEN_RIGHT.x, SCREEN_RIGHT.y, SCREEN_RIGHT.z);
    const SUv = vec3(SCREEN_UP.x, SCREEN_UP.y, SCREEN_UP.z);
    const landOff = SRv.mul(cu.x.mul(R)).add(SUv.mul(cu.y.mul(R)));
    const waterOff = vec3(cu.x.mul(R), 0.006, cu.y.mul(R));
    const center = vec3(L.x, L.y.add(0.004), L.z);
    splashMat.positionNode = center.add(mix(landOff, waterOff, isW).mul(show));
    const vP = varying(p, 'vSplashP');
    const vW = varying(isW, 'vSplashW');
    const vShow = varying(show, 'vSplashShow');
    const d = uv().sub(0.5).mul(2 * R);                 // unit
    const r = length(d);
    // 陸地：半徑 1.5 + 4p px 的上半弧（v1.1 arc 1.08π–1.92π，canvas y 向下 → 上方）
    const rrL = vP.mul(4).add(1.5).div(PX);
    const ang = atan(d.y, d.x);                           // 0 = 右、π/2 = 上
    const upper = smoothstep(0.08 * Math.PI, 0.14 * Math.PI, ang).mul(float(1).sub(smoothstep(0.86 * Math.PI, 0.92 * Math.PI, ang)));
    const arcL = float(1).sub(smoothstep(0.35 / PX, 1.1 / PX, abs(r.sub(rrL)))).mul(upper);
    const aL = float(1).sub(vP).mul(0.5);
    // 水面：擴散的漣漪圈（世界平面上的圓 = 螢幕上 2:1 橢圓，同 v1.1 視覺）
    const rrW = vP.mul(0.17).add(0.035);
    const ringW = float(1).sub(smoothstep(0.006, 0.016, abs(r.sub(rrW))));
    const aW = float(1).sub(vP).mul(float(1).sub(vP)).mul(0.55);
    const shape = mix(arcL.mul(aL), ringW.mul(aW), vW);
    const [dr, dg, db] = lin('#e1eefc');               // v1.1 rgba(225,238,252)
    const [nr, ng, nb] = lin('#b9d2ee');               // v1.1 rgba(185,210,238)
    const col = mix(vec3(dr, dg, db), vec3(nr, ng, nb), step(0.5, U.uNight));
    const a = shape.mul(max(uAlpha, 0.1)).mul(vShow).mul(0.9);
    finalizeMaterial(mats, splashMat, { colorNode: vec4(col, a), ignoreDarkness: true });
  }
  const splashes = new InstancedMesh(splashGeo, splashMat, RAIN_MAX);
  splashes.name = 'M2-rain-splash';
  splashes.frustumCulled = false;
  splashes.renderOrder = 19;
  splashes.count = 0;

  let intensity = 0;     // 目標雨量
  let alpha = 0;         // 目前全域不透明度
  let density = 0;       // 目前雨滴比例（平滑）
  let clock = 0;         // 秒

  const api = {
    streaks, splashes,
    get intensity() { return intensity; },
    get alpha() { return alpha; },
    set(i) { intensity = Math.min(1, Math.max(0, Number(i) || 0)); },
    /**
     * @param {number} dtMs
     * @param {boolean} enabled  false = 量子世界 / 翻轉中（雨淡出）
     */
    update(dtMs, enabled) {
      const dt = Math.min(100, Math.max(0, dtMs || 0));
      clock += (dt / 1000) * (0.85 + 0.6 * intensity);
      const on = enabled && intensity > 0;
      const k = 1 - Math.pow(1 - 0.05, dt / (1000 / 60));
      alpha += ((on ? 1 : 0) - alpha) * k;
      if (!on && alpha < 0.02) alpha = 0;
      const scale = ctx.quality?.settings?.particleScale ?? 1;
      const want = on ? Math.round((55 + 250 * intensity) * scale) : 0;
      // 雨滴比例平滑變化；每滴雨只在週期開始時抽籤 → 不會在半空中消失
      const targetDensity = want / RAIN_MAX;
      density += (targetDensity - density) * Math.min(1, k * 2);
      // 全部 instance 都畫（640 條 quad 的成本可忽略），每滴雨是否出現由 shader 依 density 抽籤
      const n = alpha > 0 ? RAIN_MAX : 0;
      streaks.count = n;
      splashes.count = n;
      streaks.visible = splashes.visible = n > 0;
      uAlpha.value = alpha;
      uDensity.value = density;
      uRainT.value = clock;
    },
    dispose() {
      streakGeo.dispose(); splashGeo.dispose();
      streakMat.dispose(); splashMat.dispose();
      streaks.dispose(); splashes.dispose();
      streaks.removeFromParent(); splashes.removeFromParent();
    },
  };
  return api;
}
