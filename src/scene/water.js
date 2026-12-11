// ═══════════════════════════════════════════════════════════════════════════
// src/scene/water.js — 水面（淺海與深海共用一張水面，1 個 draw call）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 幾何：所有水格頂面（y = WATER_Y）+ 地圖邊緣的水體側壁（buildWaterGeometry）。
// ‧ 水色依「平滑水深」（場貼圖 G）：岸邊亮青 → 淺海天藍 → 深海深藍；越深越不透明。
//   半透明，水下物件（玩家下半身、魚、鯊魚）與淺海海床的焦散都看得到。
//   另外保留 v1.1 的逐格明暗起伏 sin(wavePhase + gx·.7 + gy·.5)（改成連續座標）。
// ‧ 波浪：幾個方向正弦的解析梯度 → 法線（normalNode，view space）；toon 光照在波背上
//   形成柔和色帶，再加 half-vector 高光（自發光，會進 bloom）。
// ‧ 浪花：沿「到陸地的距離」等值線（場貼圖 R，連續曲線）畫白色泡沫帶：
//     1) 岸線上一條細細的常駐白邊；
//     2) 一條會呼吸的浪花帶：沿岸各段有不同的週期與相位（同 v1.1 每條邊 rate 0.6–1.4），
//        t = sin(wavePhase·rate + phase)；t ≥ −0.15 時可見，透明度 (t+.15)/1.15，
//        位置隨 t 由外往岸邊推進（浪打上岸），邊緣被雜訊切碎成泡沫。
//   wavePhase 與 v1.1 相同：每 60fps 幀 +0.04 → uTime(ms) × 0.0024。
// ‧ 量子世界：水面完全不顯示（透明度 × (1 − q)；q = 1 時直接隱藏 mesh）。
// ═══════════════════════════════════════════════════════════════════════════
import { BufferGeometry, BufferAttribute, Mesh } from 'three/webgpu';
import {
  attribute, positionGeometry, float, vec2, vec3, vec4, mix, smoothstep, step, texture,
  sin, cos, dot, normalize, max, abs, clamp, floor, fract, length, transformNormalToView,
} from 'three/tsl';
import { WATER_Y } from '../core/units.js';
import { SUN_DIRECTION } from '../render/lighting.js';
import { CAMERA_OFFSET_DIR } from '../render/camera.js';
import { buildWaterGeometry } from './terrainGeometry.js';
import { SCENE_COLORS as C } from './palette.js';
import { srgb, toLinear, hash12, valueNoise, fieldUV, decodeSD, finalizeMaterial, detailFade } from './tslUtil.js';
import { FIELD_SD_RANGE, FIELD_DEPTH_RANGE } from './fields.js';

/** v1.1 wavePhase（弧度）每毫秒的增量：0.04 / (1000/60) */
export const WAVE_PHASE_PER_MS = 0.0024;

/** 一組方向波：方向、波數、角頻率、振幅 */
const WAVES = [
  { d: [0.94, 0.34], k: 3.1, w: 1.30, a: 0.050 },
  { d: [-0.42, 0.91], k: 4.3, w: 1.70, a: 0.034 },
  { d: [0.63, -0.78], k: 6.7, w: 2.30, a: 0.020 },
  { d: [-0.88, -0.47], k: 9.2, w: 2.90, a: 0.012 },
];

function makeWaterMaterial(mats, fieldTex, sideQ) {
  const U = mats.uniforms;
  const m = mats.waterSurface({ unique: true, opacity: 0.99, name: 'm2-water' });
  m.transparent = true;
  m.opacity = 1;
  m.depthWrite = false;

  const P = positionGeometry;
  const xz = P.xz;
  const kind = attribute('aKind', 'float');
  const bedY = attribute('aBedY', 'float');
  const isSide = step(0.5, kind);

  const f = texture(fieldTex, fieldUV(xz));
  const sd = decodeSD(f.r, FIELD_SD_RANGE);
  const s = max(sd, 0);                         // 到陸地的距離（格）
  const depth = f.g.mul(FIELD_DEPTH_RANGE);     // 平滑水深
  const tMs = U.uTime;
  const t = tMs.mul(0.001);
  const wavePhase = tMs.mul(WAVE_PHASE_PER_MS);

  // ── 波浪法線（解析梯度）──
  let gx = float(0), gz = float(0), hsum = float(0);
  for (const w of WAVES) {
    const arg = dot(xz, vec2(w.d[0], w.d[1])).mul(w.k).add(t.mul(w.w));
    const c = cos(arg).mul(w.a * w.k);
    gx = gx.add(c.mul(w.d[0]));
    gz = gz.add(c.mul(w.d[1]));
    hsum = hsum.add(sin(arg).mul(w.a));
  }
  // 低頻雜訊讓波紋不規則；岸邊（極淺）波浪較弱
  const nmod = valueNoise(xz.mul(0.9).add(vec2(t.mul(0.07), t.mul(-0.05)))).mul(0.9).add(0.35);
  const amp = nmod.mul(smoothstep(0.0, 0.35, s).mul(0.6).add(0.4));
  const nLocal = normalize(vec3(gx.mul(amp).negate(), 1, gz.mul(amp).negate()));
  m.normalNode = transformNormalToView(mix(nLocal, vec3(0, 1, 0), isSide));

  // ── 水色 ──
  const shallowK = smoothstep(0.02, 0.42, depth);
  const deepK = smoothstep(0.55, 1.25, depth);
  // v1.1 逐格明暗：淺海 rgb(28,150+v*12,195+v*12)、深海 rgb(13+v*10, 26+v*20, 71+v*10)
  const vS = sin(wavePhase.mul(1.2).sub(xz.x.mul(0.9)).add(xz.y.mul(0.6)));
  const vD = sin(wavePhase.add(xz.x.mul(0.7)).add(xz.y.mul(0.5)));
  const shallowC = srgb(C.water.shallow).add(vec3(0, 12, 12).div(255).mul(vS));
  const deepC = srgb(C.water.deep).add(vec3(10, 20, 10).div(255).mul(vD));
  let col = mix(mix(srgb(C.water.shore), shallowC, shallowK), deepC, deepK);
  col = col.mul(float(1).add(hsum.mul(1.2)));
  let alpha = mix(mix(float(0.42), float(0.72), shallowK), float(0.92), deepK);

  // ── 浪花 ──
  // 沿岸分段的呼吸參數（低頻雜訊 → 連續、但每段不同）
  const segN = valueNoise(xz.mul(0.55).add(vec2(3.7, 1.3)));
  const rate = segN.mul(0.8).add(0.6);                         // 0.6–1.4
  const ph = valueNoise(xz.mul(0.45).add(vec2(11.2, 7.9))).mul(6.2832 * 2);
  const breath = sin(wavePhase.mul(rate).add(ph));             // −1..1
  const visible = clamp(breath.add(0.15).div(1.15), 0, 1);
  // 浪花帶位置：t 由低到高時從 0.42 格推進到 0.12 格（打上岸）
  const wob = sin(wavePhase.mul(1.8).add(xz.x.mul(5.3)).add(xz.y.mul(4.1))).mul(0.025)
    .add(valueNoise(xz.mul(7.0).add(vec2(t.mul(0.4), 0))).sub(0.5).mul(0.06));
  const center = mix(float(0.42), float(0.13), breath.mul(0.5).add(0.5)).add(wob);
  const bandW = float(0.045).add(visible.mul(0.03));
  const band = float(1).sub(smoothstep(bandW.mul(0.5), bandW, abs(s.sub(center))));
  // 泡沫碎點：浪花帶內被雜訊切碎
  const bubbles = mix(float(0.6), smoothstep(0.32, 0.62, valueNoise(xz.mul(22).add(vec2(t.mul(0.6), t.mul(-0.3))))), detailFade(xz, 22));
  const trail = smoothstep(0.0, 0.5, center.sub(s)).mul(float(1).sub(smoothstep(0.0, 0.18, center.sub(s))))
    .mul(step(s, center)).mul(bubbles).mul(0.5);             // 浪花後方（靠岸側）殘留的泡沫
  const foamBreath = max(band.mul(mix(float(0.55), float(1), bubbles)), trail).mul(visible);
  // 岸線常駐白邊
  const edgeN = valueNoise(xz.mul(14).add(vec2(0, t.mul(0.5))));
  const shoreLine = float(1).sub(smoothstep(0.03, 0.075 + 0.03, s.add(edgeN.mul(0.03))));
  const foam = clamp(max(foamBreath.mul(0.95), shoreLine.mul(0.9)), 0, 1).mul(step(sd, FIELD_SD_RANGE - 0.05));
  const foamTop = foam.mul(float(1).sub(isSide));
  col = mix(col, srgb(C.water.foam), foamTop.mul(0.92));
  alpha = mix(alpha, float(0.88), foamTop);   // ART_DIRECTION：浪花白色、透明 0.7–0.85

  // ── 側壁（地圖邊緣的玻璃缸感）──
  const sideK = clamp(float(WATER_Y).sub(P.y).div(max(float(WATER_Y).sub(bedY), 0.01)), 0, 1);
  const sideCol = mix(mix(shallowC, deepC, deepK), deepC.mul(0.55), sideK);
  col = mix(col, sideCol, isSide);
  alpha = mix(alpha, mix(float(0.55), float(0.85), sideK), isSide);

  // ── 高光 ──
  // 1) 柔和反光：波面朝向 half-vector 時略微提亮（畫在底色裡，不進 bloom）
  // 2) 閃爍碎光：細格子裡的小亮點，只在波面朝向太陽的地方、隨機閃一下（自發光，進 bloom）
  const L = vec3(SUN_DIRECTION.x, SUN_DIRECTION.y, SUN_DIRECTION.z);
  const V = vec3(CAMERA_OFFSET_DIR.x, CAMERA_OFFSET_DIR.y, CAMERA_OFFSET_DIR.z);
  const H = normalize(L.add(V));
  const ndh = dot(nLocal, H);
  const notFoam = float(1).sub(isSide).mul(float(1).sub(foamTop));
  const sheen = smoothstep(0.9, 0.965, ndh).mul(0.1).mul(notFoam).mul(float(1).sub(deepK.mul(0.6)));
  col = col.add(vec3(sheen));
  const GS = 9.0; // 碎光格子密度（每 unit）
  const gc = floor(xz.mul(GS));
  const gh = hash12(gc);
  const gp = fract(xz.mul(GS)).sub(0.5).sub(vec2(hash12(gc.add(7.1)), hash12(gc.add(3.3))).sub(0.5).mul(0.6));
  const flick = smoothstep(0.9, 0.99, sin(t.mul(gh.mul(2.5).add(1.5)).add(gh.mul(60))));
  const dotShape = float(1).sub(smoothstep(0.0, 0.11, length(vec2(gp.x.mul(0.6), gp.y))));
  const glint = dotShape.mul(flick).mul(smoothstep(0.83, 0.93, ndh.add(gh.sub(0.5).mul(0.06))))
    .mul(notFoam).mul(smoothstep(0.08, 0.3, s)).mul(float(1).sub(deepK.mul(0.75)));

  // ── 量子世界：整個水面淡出 ──
  const keep = float(1).sub(sideQ);
  const colorNode = vec4(toLinear(col), alpha.mul(keep));
  const emissiveNode = vec3(1.0, 0.98, 0.9).mul(glint.mul(1.1)).mul(keep);
  return finalizeMaterial(mats, m, { colorNode, emissiveNode, darkAnchor: positionGeometry.xz });
}

/**
 * @param {any} ctx
 * @param {{ fieldTex: import('three').Texture }} tex
 */
export function createWater(ctx, tex) {
  const mats = ctx.materials;
  const U = mats.uniforms;
  const materials = {
    A: makeWaterMaterial(mats, tex.fieldTex, U.uQuantum),
    B: makeWaterMaterial(mats, tex.fieldTex, float(1).sub(U.uQuantum)),
  };
  const meshes = {};
  for (const s of ['A', 'B']) {
    const mesh = new Mesh(new BufferGeometry(), materials[s]);
    mesh.name = `M2-water-${s}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    mesh.visible = false;
    meshes[s] = mesh;
  }
  let geometry = new BufferGeometry();
  let hasWater = false;

  return {
    meshes,
    materials,
    build(map) {
      const d = buildWaterGeometry(map);
      geometry.dispose();
      geometry = new BufferGeometry();
      if (d.vertexCount) {
        geometry.setAttribute('position', new BufferAttribute(d.position, 3));
        geometry.setAttribute('aKind', new BufferAttribute(d.aKind, 1));
        geometry.setAttribute('aBedY', new BufferAttribute(d.aBedY, 1));
        const n = new Float32Array(d.vertexCount * 3);
        for (let i = 0; i < d.vertexCount; i++) n[i * 3 + 1] = 1;
        geometry.setAttribute('normal', new BufferAttribute(n, 3));
        geometry.setIndex(new BufferAttribute(d.index, 1));
        geometry.computeBoundingSphere();
      }
      hasWater = d.vertexCount > 0;
      meshes.A.geometry = geometry;
      meshes.B.geometry = geometry;
    },
    /** 每幀：依量子狀態決定是否需要畫（q = 1 的那一面不畫，省 draw call） */
    update(quantum, flipping) {
      meshes.A.visible = hasWater && quantum < 1;
      meshes.B.visible = hasWater && flipping && quantum > 0;
    },
    dispose() {
      geometry.dispose();
      materials.A.dispose();
      materials.B.dispose();
      meshes.A.removeFromParent();
      meshes.B.removeFromParent();
    },
  };
}
