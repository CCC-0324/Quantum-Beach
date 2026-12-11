// ═══════════════════════════════════════════════════════════════════════════
// src/scene/sparkle.js — 沙地閃光（v1.1 § 16 drawSandGrains）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 位置、數量、閃爍相位完全沿用 v1.1 的雜湊（terrainGeometry.sandGrainPoints）。
// ‧ 閃爍：f = sin(wavePhase·3 + h%10)；f > 0.95 時亮，亮度 (f − 0.9)·8（≈ 每 0.87 s 閃 87 ms）。
// ‧ 夜晚不受黑暗遮罩影響（v1.1 __bypassDarken）→ 黑夜裡的沙地會閃爍。
// ‧ 1 個 InstancedMesh（glow 材質：加法混合、進 bloom），四芒星形小方片永遠面向鏡頭
//   （鏡頭不旋轉，所以方片直接建在螢幕平面上：SCREEN_RIGHT × SCREEN_UP）。
// ═══════════════════════════════════════════════════════════════════════════
import { BufferGeometry, BufferAttribute, InstancedMesh, InstancedBufferAttribute, Matrix4 } from 'three/webgpu';
import { uv, attribute, float, vec3, abs, length, smoothstep, sin, max } from 'three/tsl';
import { SCREEN_RIGHT, SCREEN_UP } from '../render/camera.js';
import { sandGrainPoints } from './terrainGeometry.js';
import { SCENE_COLORS as C } from './palette.js';
import { hexToRGB } from './palette.js';
import { finalizeMaterial } from './tslUtil.js';
import { WAVE_PHASE_PER_MS } from './water.js';

/** 星形方片邊長（world unit）；v1.1 是 3×3 px（≈ 0.076 u），加上光芒放大 */
const SIZE = 0.17;
const MAX_GRAINS = 20 * 18 * 5;

function makeQuad() {
  const g = new BufferGeometry();
  const r = SCREEN_RIGHT, u = SCREEN_UP, h = SIZE / 2;
  const P = [];
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    P.push(r.x * a * h + u.x * b * h, r.y * a * h + u.y * b * h + 0.012, r.z * a * h + u.z * b * h);
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  return g;
}

export function createSparkles(ctx) {
  const mats = ctx.materials;
  const U = mats.uniforms;
  const m = mats.glow({ unique: true, color: C.sparkle, intensity: 1, name: 'm2-sand-sparkle' });
  const d = uv().sub(0.5);
  const core = float(1).sub(smoothstep(0.0, 0.13, length(d)));
  const rayX = float(1).sub(smoothstep(0.0, 0.035, abs(d.y))).mul(float(1).sub(smoothstep(0.08, 0.5, abs(d.x))));
  const rayY = float(1).sub(smoothstep(0.0, 0.035, abs(d.x))).mul(float(1).sub(smoothstep(0.08, 0.5, abs(d.y))));
  const shape = max(core, max(rayX, rayY).mul(0.8));
  const phase = attribute('aPhase', 'float');
  const f = sin(U.uTime.mul(WAVE_PHASE_PER_MS * 3).add(phase));
  const on = smoothstep(0.945, 0.955, f).mul(f.sub(0.9).mul(8));
  const [r, g, b] = hexToRGB(C.sparkle).map((c) => c ** 2.2);
  const emissiveNode = vec3(r, g, b).mul(shape.mul(on).mul(1.9));
  finalizeMaterial(mats, m, { emissiveNode, ignoreDarkness: true });

  const geo = makeQuad();
  const phases = new Float32Array(MAX_GRAINS);
  const phaseAttr = new InstancedBufferAttribute(phases, 1);
  geo.setAttribute('aPhase', phaseAttr);
  const mesh = new InstancedMesh(geo, m, MAX_GRAINS);
  mesh.name = 'M2-sand-sparkle';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  const M = new Matrix4();

  return {
    mesh,
    build(map, seed) {
      const pts = sandGrainPoints(map, seed);
      const n = Math.min(MAX_GRAINS, pts.length);
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        M.makeTranslation(p.x, p.y, p.z);
        mesh.setMatrixAt(i, M);
        phases[i] = p.phase;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      phaseAttr.needsUpdate = true;
      return n;
    },
    dispose() {
      geo.dispose();
      m.dispose();
      mesh.dispose();
      mesh.removeFromParent();
    },
  };
}
