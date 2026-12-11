// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/whetstone.js — 磨刀石（v1.1 buildWhetstone / drawWhetstone）
// ───────────────────────────────────────────────────────────────────────────
// state 欄位：
//   whetstone           { gx, gy, variant(0–2), flipX, scale(0.85–1.15) }  出現在石地上
//   whetstoneIndicator  { gx, gy } | null    玩家帶刀站在旁邊時的提示框
//
// 外觀：扁平的灰綠石塊，頂面是磨平的研磨面（較亮、略凹），
//       上面有順著長邊的細磨痕與幾道深色刮痕；側面較暗、帶青苔斑。
// 提示框：M2 的提示框尚未完成 → 先用簡易版（格子四角的深灰 L 形框，同 v1.1
//         drawWhetstoneIndicator 的 rgba(80,80,80,0.85)）。M2 完成後改用它的提示框。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, Mesh, BoxGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { meshSDF, sdRoundBox, vnoise, fbm, hash3, lin, mixRGB, clamp01, smoothstep } from './sdf.js';
import { cellPos } from './common.js';

const VARIANTS = [
  { lx: 0.27, lz: 0.155, h: 0.12, tilt: 0.05, yaw: -0.35 },
  { lx: 0.24, lz: 0.175, h: 0.14, tilt: -0.04, yaw: 0.25 },
  { lx: 0.3, lz: 0.135, h: 0.105, tilt: 0.03, yaw: -0.1 },
];

const STONE = {
  base: lin('#6f7f73'),
  dark: lin('#56645b'),
  moss: lin('#5f7651'),
  polished: lin('#a7b6aa'),
  streakLight: lin('#c9d3cb'),
  scratch: lin('#3d4741'),
};

function whetstoneSDF(P, seed) {
  return (x, y, z) => {
    let d = sdRoundBox(x, y, z, 0, P.h / 2 - 0.01, 0, P.lx, P.h / 2 + 0.01, P.lz, 0.05);
    if (d > 0.06) return d;
    d += vnoise(x * 6.5, y * 6.5, z * 6.5, seed) * 0.022 + fbm(x * 22, y * 22, z * 22, 2, seed + 4) * 0.005;
    // 研磨面：頂部被磨平、沿長邊略凹
    const top = P.h + P.tilt * z - 0.012 + 0.03 * (x * x) / (P.lx * P.lx);
    d = Math.max(d, y - top);
    // 細磨痕（很淺的幾何溝，主要靠顏色）
    if (y > top - 0.01) d += Math.max(0, Math.cos(z * 140 + vnoise(x * 4, 0, z * 4, seed + 9) * 2.5) - 0.6) * 0.0035;
    return Math.max(d, -0.03 - y);
  };
}

function whetstoneColor(P, seed) {
  return (x, y, z, nx, ny, nz, out) => {
    const top = P.h + P.tilt * z - 0.012 + 0.03 * (x * x) / (P.lx * P.lx);
    const polish = smoothstep(0.55, 0.92, ny) * smoothstep(-0.03, -0.006, y - top);
    // 側面：底色＋暗斑＋青苔
    const n = vnoise(x * 9, y * 9, z * 9, seed + 1);
    mixRGB(STONE.base, STONE.dark, clamp01(0.5 - n * 0.6 + (1 - smoothstep(0, P.h, y)) * 0.35), out);
    const moss = vnoise(x * 14, y * 14, z * 14, seed + 2);
    if (moss > 0.35 && ny < 0.8) mixRGB(out, STONE.moss, clamp01((moss - 0.35) * 2.5), out);
    // 研磨面
    if (polish > 0) {
      const tmp = [0, 0, 0];
      mixRGB(out, STONE.polished, polish, tmp);
      // 順著長邊（x 方向）的細磨痕
      const streak = Math.cos(z * 140 + vnoise(x * 4, 0, z * 4, seed + 9) * 2.5);
      if (streak > 0.55) mixRGB(tmp, STONE.streakLight, polish * (streak - 0.55) * 1.6, tmp);
      else if (streak < -0.85) mixRGB(tmp, STONE.dark, polish * 0.35, tmp);
      // 幾道斜向深色刮痕（v1.1 的深色折線）
      const sc = Math.abs((x * 0.55 + z) * 1.0 - 0.02) < 0.006 || Math.abs((x * 0.4 - z) - 0.05) < 0.005;
      if (sc && Math.abs(x) < P.lx * 0.7) mixRGB(tmp, STONE.scratch, polish * 0.6, tmp);
      out[0] = tmp[0]; out[1] = tmp[1]; out[2] = tmp[2];
    }
    const k = 0.95 + hash3(Math.floor(x * 160), Math.floor(y * 160), Math.floor(z * 160), seed) * 0.08;
    out[0] *= k; out[1] *= k; out[2] *= k;
    return out;
  };
}

const geoCache = new Map();
function getWhetstoneGeometry(variant) {
  const v = ((variant | 0) % 3 + 3) % 3;
  let g = geoCache.get(v);
  if (!g) {
    const P = VARIANTS[v];
    g = meshSDF(whetstoneSDF(P, 40 + v * 7), {
      min: [-P.lx - 0.06, -0.04, -P.lz - 0.06], max: [P.lx + 0.06, P.h + 0.05, P.lz + 0.06], res: 120,
      color: whetstoneColor(P, 40 + v * 7),
    });
    geoCache.set(v, g);
  }
  return g;
}
export function disposeWhetstoneGeometryCache() {
  for (const g of geoCache.values()) g.dispose();
  geoCache.clear();
}

/**
 * 格子四角的 L 形提示框 geometry（簡易版提示框，平放在地面上）。
 * @param {number} len  每邊長度（格）
 */
export function makeTileBracketGeometry(len = 0.3, width = 0.035, height = 0.012, inset = 0.04) {
  const parts = [];
  const c = 0.5 - inset;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const a = new BoxGeometry(len, height, width);
    a.translate(sx * (c - len / 2 + width / 2), height / 2, sz * c);
    const b = new BoxGeometry(width, height, len);
    b.translate(sx * c, height / 2, sz * (c - len / 2 + width / 2));
    parts.push(a, b);
  }
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

export function createWhetstoneView(ctx) {
  const { world, materials } = ctx;
  const object3d = new Group();
  object3d.name = 'Whetstone';
  const stoneMat = materials.toon({ color: '#ffffff', vertexColors: true, outlineColor: '#26302a', name: 'whetstone' });
  const hintMat = materials.unlit({ color: '#505050', opacity: 0.85, transparent: true, name: 'tileHintGray' });

  const mesh = new Mesh(getWhetstoneGeometry(0), stoneMat);
  mesh.name = 'Whetstone.body';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.visible = false;
  object3d.add(mesh);

  const bracketGeo = makeTileBracketGeometry();
  const hint = new Mesh(bracketGeo, hintMat);
  hint.name = 'Whetstone.hint';
  hint.visible = false;
  hint.renderOrder = 2;
  object3d.add(hint);

  let key = '';
  return {
    object3d,
    sync(state) {
      const ws = state.whetstone || null;
      if (!ws) { mesh.visible = false; key = ''; }
      else {
        const k = `${ws.gx},${ws.gy},${ws.variant},${ws.flipX},${ws.scale},${world.version}`;
        if (k !== key) {
          key = k;
          const v = ((ws.variant | 0) % 3 + 3) % 3;
          mesh.geometry = getWhetstoneGeometry(v);
          cellPos(world, ws.gx, ws.gy, mesh.position);
          mesh.position.y -= 0.01;
          // v1.1 的 flipX 是左右鏡像；3D 改為轉 90°（避免負縮放），效果同樣是「另一個朝向」
          mesh.rotation.set(0, VARIANTS[v].yaw + (ws.flipX ? Math.PI / 2 : 0), 0);
          mesh.scale.setScalar(Number.isFinite(ws.scale) ? ws.scale : 1);
        }
        mesh.visible = true;
      }
      const hi = state.whetstoneIndicator || null;
      if (hi) {
        cellPos(world, hi.gx, hi.gy, hint.position);
        hint.position.y += 0.004;
        hint.visible = true;
      } else hint.visible = false;
    },
    dispose() {
      bracketGeo.dispose();
      object3d.removeFromParent();
    },
  };
}
