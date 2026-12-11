// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/qpBlocks.js — 量子小人疊的沙塊（v1.1 § 01e drawQPSandBlock / drawSingleQPGlow）
// ───────────────────────────────────────────────────────────────────────────
// state 欄位：
//   qpSandBlocks  [{ gx, gy, count(1–5), fadeT }]
//                 fadeT：-1 = 不淡化；0→1 = 淡化中（v1.1 玩家起身時全部一起 0.5 秒淡出）
//
// 外觀：金色半透明的沙方塊（hologram；邊稜因 fresnel 發亮），每格最多疊 5 塊。
//       尺寸沿用 v1.1：邊長 1/6 格（QP_BLOCK_SIZE 0.167）、每塊厚 3px ≈ 0.087u。
//       夜晚：方塊改用較亮的 hologram（交叉淡入，對應 v1.1「夜晚金色亮邊」），
//       底部出現金色橢圓光暈（v1.1 drawSingleQPGlow，透明度 0.25 + 0.35·nightFactor）。
//       整組不受夜晚遮罩（v1.1 __NO_DARK_SKIP 的 qpBlock / qpGlow）。
// 限制：淡出以「所有沙塊中最淡的那塊」決定材質透明度（v1.1 一律整體同時淡出），
//       個別沙塊另以縮小表現。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, InstancedMesh, Object3D, Color, DynamicDrawUsage } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { cellPos, makeRadialTexture, makeGroundPlane, rand01 } from './common.js';

export const QP_BLOCK_SIZE = 0.167; // v1.1：佔格子比例
export const QP_BLOCK_H = 0.087;    // v1.1：每層 3px
export const QP_MAX_STACK = 5;

export function createQPBlocksView(ctx) {
  const { world, materials } = ctx;
  const object3d = new Group();
  object3d.name = 'QPSandBlocks';

  const blockGeo = new RoundedBoxGeometry(QP_BLOCK_SIZE, QP_BLOCK_H * 0.94, QP_BLOCK_SIZE, 2, 0.016);
  const glowGeo = makeGroundPlane(1, 1);
  const discTex = makeRadialTexture('disc');

  const dayMat = materials.hologram({
    // 白天背景是淺沙色：要更不透明、更飽和的金色才讀得出來
    color: '#ffab1f', opacity: 0.8, rim: 1.4, rimPower: 1.4, intensity: 1.1, ignoreDarkness: true,
    unique: true, name: 'qpBlockDay',
  });
  const nightMat = materials.hologram({
    color: '#ffe08a', opacity: 0.5, rim: 2.6, rimPower: 1.3, intensity: 2.4, ignoreDarkness: true,
    unique: true, name: 'qpBlockNight',
  });
  const glowMat = materials.unlit({
    map: discTex, color: new Color(1.6, 1.25, 0.5), blending: 'additive', ignoreDarkness: true,
    depthWrite: false, name: 'qpGroundGlow',
  });

  let cap = 0;
  let dayMesh = null, nightMesh = null, glowMesh = null;
  function ensure(nBlocks, nCells) {
    if (nBlocks <= cap && glowMesh && nCells <= glowMesh.instanceMatrix.count) return;
    const c = Math.max(32, Math.ceil(nBlocks * 1.5));
    for (const m of [dayMesh, nightMesh, glowMesh]) if (m) { m.removeFromParent(); m.dispose(); }
    dayMesh = new InstancedMesh(blockGeo, dayMat, c);
    dayMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    nightMesh = new InstancedMesh(blockGeo, nightMat, c);
    nightMesh.instanceMatrix = dayMesh.instanceMatrix; // 共用同一份 instance 矩陣
    glowMesh = new InstancedMesh(glowGeo, glowMat, c);
    glowMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    for (const m of [dayMesh, nightMesh, glowMesh]) { m.frustumCulled = false; m.count = 0; }
    dayMesh.name = 'QPSandBlocks.day'; nightMesh.name = 'QPSandBlocks.night'; glowMesh.name = 'QPSandBlocks.glow';
    glowMesh.renderOrder = 1;
    dayMesh.renderOrder = nightMesh.renderOrder = 4;
    object3d.add(glowMesh, dayMesh, nightMesh);
    cap = c;
  }

  const _o = new Object3D();
  return {
    object3d,
    sync(state, dtMs, nowMs) {
      const blocks = Array.isArray(state.qpSandBlocks) ? state.qpSandBlocks : [];
      let n = 0;
      for (const b of blocks) n += Math.max(0, Math.min(QP_MAX_STACK, b.count | 0));
      if (n === 0) { if (dayMesh) dayMesh.count = nightMesh.count = glowMesh.count = 0; return; }
      ensure(n, blocks.length);

      const nf = materials.uniforms?.uNight?.value ?? 0;
      let i = 0, gi = 0, minAlpha = 1;
      for (const b of blocks) {
        const count = Math.max(0, Math.min(QP_MAX_STACK, b.count | 0));
        if (count === 0) continue;
        const alpha = b.fadeT >= 0 ? Math.max(0, 1 - b.fadeT) : 1;
        if (alpha <= 0) continue;
        minAlpha = Math.min(minAlpha, alpha);
        const s = 0.8 + 0.2 * alpha;
        cellPos(world, b.gx, b.gy, _o.position);
        const baseY = _o.position.y;
        const yaw = (rand01(b.gx, b.gy, 7) - 0.5) * 0.3;
        for (let k = 0; k < count; k++) {
          _o.position.y = baseY + QP_BLOCK_H * (k + 0.5) * s;
          // 每層略微錯位旋轉（手疊感），並輕微上下呼吸
          _o.rotation.set(0, yaw + (rand01(b.gx, b.gy, k) - 0.5) * 0.18, 0);
          _o.scale.setScalar(s);
          _o.updateMatrix();
          dayMesh.setMatrixAt(i++, _o.matrix);
        }
        // 底部光暈（v1.1：半徑 HW·0.55 ≈ 0.39u）
        _o.position.y = baseY + 0.006;
        _o.rotation.set(0, 0, 0);
        _o.scale.set(0.82, 1, 0.82);
        _o.updateMatrix();
        glowMesh.setMatrixAt(gi++, _o.matrix);
      }
      dayMesh.count = nightMesh.count = i;
      glowMesh.count = gi;
      dayMesh.instanceMatrix.needsUpdate = true;
      glowMesh.instanceMatrix.needsUpdate = true;

      // 晝夜交叉淡入；淡出時整體透明度一起下降
      dayMat.opacity = (1 - nf) * minAlpha;
      nightMat.opacity = nf * minAlpha;
      dayMesh.visible = dayMat.opacity > 0.002;
      nightMesh.visible = nightMat.opacity > 0.002;
      glowMat.opacity = nf > 0 ? (0.25 + 0.35 * nf) * minAlpha * (0.9 + 0.1 * Math.sin(nowMs * 0.004)) : 0;
      glowMesh.visible = glowMat.opacity > 0.002;
    },
    dispose() {
      for (const m of [dayMesh, nightMesh, glowMesh]) m?.dispose();
      blockGeo.dispose();
      glowGeo.dispose();
      discTex.dispose();
      object3d.removeFromParent();
    },
  };
}
