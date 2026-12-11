// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/anchor.js — 量子錨點（v1.1 § 01 drawQuantumAnchor）
// ───────────────────────────────────────────────────────────────────────────
// state 欄位：
//   quantumAnchor  { gx, gy, born }   插在沙地上的錨點（born = 生成時刻，遊戲時間 ms）
//
// 外觀：一顆拉長的菱形水晶（等角菱形信標），下尖端插進沙地、周圍一圈被擠起的小沙堆；
//       水晶內有發光核心，地面有每 2 秒一次的脈衝光圈（v1.1：半徑 14→24px、
//       透明度 0.55×(1-0.6×pulse)）。水晶與光圈為 glow / hologram（不受夜晚遮罩、進 bloom）；
//       小沙堆是一般沙地材質（夜晚照常變暗）。
//       剛生成（born 400ms 內）時水晶從上方落下插進沙中。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, Mesh, OctahedronGeometry, RingGeometry, Color } from 'three/webgpu';
import { getMoundGeometry } from './sandGeometry.js';
import { cellPos, clamp01, easeInCubic, makeRadialTexture, makeGroundPlane } from './common.js';

export const ANCHOR_PULSE_MS = 2000;
const PLANT_MS = 420;

export function createAnchorView(ctx) {
  const { world, materials } = ctx;
  const object3d = new Group();
  object3d.name = 'QuantumAnchor';
  const root = new Group();
  root.visible = false;
  object3d.add(root);

  const own = [];
  const g = (geo) => { own.push(geo); return geo; };

  // 小沙堆
  const mound = new Mesh(getMoundGeometry(), materials.toon({ color: '#ffffff', vertexColors: true, outlineColor: '#5b4429', name: 'wetSand' }));
  mound.receiveShadow = true;
  mound.castShadow = true;
  root.add(mound);

  // 水晶（低多邊形 → hologram 的 fresnel 會在稜線上發亮）
  const crystalPivot = new Group();
  crystalPivot.rotation.set(0.06, 0, -0.08); // 微斜插入
  root.add(crystalPivot);
  const crystalGeo = g(new OctahedronGeometry(0.105, 0).scale(1, 2.45, 1));
  const crystal = new Mesh(crystalGeo, materials.hologram({
    color: '#7cc8ff', opacity: 0.5, rim: 2.2, rimPower: 1.8, intensity: 1.6, ignoreDarkness: true, name: 'anchorCrystal',
  }));
  crystal.position.y = 0.235;
  crystalPivot.add(crystal);
  const coreMat = materials.glow({ color: '#d6efff', intensity: 3.0, unique: true, name: 'anchorCore' });
  const core = new Mesh(g(new OctahedronGeometry(0.045, 0).scale(1, 2.3, 1)), coreMat);
  core.position.y = 0.25;
  crystalPivot.add(core);

  // 脈衝光圈（地面）
  const ringMat = materials.glow({ color: '#78c8ff', intensity: 2.2, unique: true, name: 'anchorPulseRing' });
  const ring = new Mesh(g(new RingGeometry(0.93, 1.0, 72).rotateX(-Math.PI / 2)), ringMat);
  ring.position.y = 0.012;
  ring.renderOrder = 3;
  root.add(ring);
  // 柔和的地面輝光
  const discTex = makeRadialTexture('disc');
  const padMat = materials.unlit({
    map: discTex, color: new Color(0.55, 1.0, 1.6), blending: 'additive', ignoreDarkness: true, depthWrite: false, name: 'anchorPad',
  });
  const pad = new Mesh(g(makeGroundPlane(1, 1)), padMat);
  pad.position.y = 0.008;
  pad.renderOrder = 2;
  root.add(pad);

  let key = '';
  return {
    object3d,
    sync(state, dtMs, nowMs) {
      const a = state.quantumAnchor || null;
      if (!a) { root.visible = false; key = ''; return; }
      const k = `${a.gx},${a.gy},${world.version}`;
      if (k !== key) { key = k; cellPos(world, a.gx, a.gy, root.position); }
      root.visible = true;
      const born = Number.isFinite(a.born) ? a.born : 0;
      const age = nowMs - born;
      const t = (((age % ANCHOR_PULSE_MS) + ANCHOR_PULSE_MS) % ANCHOR_PULSE_MS) / ANCHOR_PULSE_MS;
      const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);

      // 插入動畫：從 0.7u 高處落下
      const drop = age >= 0 && age < PLANT_MS ? (1 - easeInCubic(age / PLANT_MS)) * 0.7 : 0;
      crystalPivot.position.y = drop;
      mound.scale.setScalar(age >= 0 && age < PLANT_MS ? 0.4 + 0.6 * clamp01(age / PLANT_MS) : 1);

      core.rotation.y = nowMs * 0.0012;
      coreMat.opacity = 0.7 + 0.3 * pulse;
      // v1.1：ringR = 14 + pulse·10 px → 0.35–0.61u；alpha = 0.55·(1 − 0.6·pulse)
      const ringR = 0.35 + 0.26 * pulse;
      ring.scale.setScalar(ringR);
      ringMat.opacity = 0.55 * (1 - pulse * 0.6);
      pad.scale.setScalar(0.75 + pulse * 0.25);
      padMat.opacity = 0.45 + 0.35 * pulse;
    },
    dispose() {
      for (const geo of own) geo.dispose();
      discTex.dispose();
      object3d.removeFromParent();
    },
  };
}
