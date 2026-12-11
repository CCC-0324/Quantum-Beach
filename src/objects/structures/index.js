// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/index.js — M6b 結構物 View（對外唯一入口）
// ───────────────────────────────────────────────────────────────────────────
//   import { createStructuresView } from '../src/objects/structures/index.js';
//   const view = createStructuresView(ctx);
//   scene.add(view.object3d);
//   view.sync(state, dtMs, nowMs);   // 每幀；state 契約見 docs/modules/m6b-structures.md
//   view.dispose();
//
// 包含：沙堡（level 1–5）、沙城牆、雷射沙堡、磨刀石（含提示框）、量子錨點、
//       海鷗巢與築巢纖維堆、量子沙塊。全部程式生成（SDF 網格 + 程式幾何）。
//
// 額外 API（選用）：
//   view.prebuild()  → Promise：在閒置時分批建立所有沙堡等級的網格（避免升級時卡頓）。
//                      createStructuresView 會自動呼叫；測試台／截圖可 await 它。
// 事件（ctx.events）：
//   'sandcastle:levelup' { gx, gy, level, x, y, z }   沙堡升層（光芒開始）
//   'sandcastle:laser'   { gx, gy, x, y, z }          沙堡進入雷射模式
//   'sandwall:collapse'  { gx, gy, x, y, z, height }  一段沙城牆開始崩塌（M8 噴沙粒子用）
//   'sandwall:gone'      { gx, gy, x, y, z }          崩塌動畫結束
// ═══════════════════════════════════════════════════════════════════════════
import { Group } from 'three/webgpu';
import { createSandcastleView } from './sandcastle.js';
import { createSandWallsView } from './sandWalls.js';
import { createWhetstoneView, disposeWhetstoneGeometryCache } from './whetstone.js';
import { createAnchorView } from './anchor.js';
import { createNestView } from './nest.js';
import { createQPBlocksView } from './qpBlocks.js';
import { PREBUILD_STEPS, disposeSandGeometryCache } from './sandGeometry.js';

export { LASER_PLATFORM_Y } from './sandcastle.js';
export { castleHeight, CASTLE } from './sandGeometry.js';

const EMPTY_STATE = Object.freeze({});
let liveViews = 0; // 共用 geometry 快取的使用者數

/**
 * @param {import('../../core/view.js').ViewContext} ctx
 * @returns {import('../../core/view.js').View & { prebuild: () => Promise<void> }}
 */
export function createStructuresView(ctx) {
  liveViews++;
  const object3d = new Group();
  object3d.name = 'M6b-Structures';
  const views = [
    createSandcastleView(ctx),
    createSandWallsView(ctx),
    createWhetstoneView(ctx),
    createAnchorView(ctx),
    createNestView(ctx),
    createQPBlocksView(ctx),
  ];
  for (const v of views) object3d.add(v.object3d);

  let disposed = false;
  let prebuildPromise = null;
  function prebuild() {
    if (prebuildPromise) return prebuildPromise;
    prebuildPromise = new Promise((resolve) => {
      let i = 0;
      const idle = typeof requestIdleCallback === 'function'
        ? (fn) => requestIdleCallback(fn, { timeout: 200 })
        : (fn) => setTimeout(fn, 16);
      const step = () => {
        if (disposed || i >= PREBUILD_STEPS.length) { resolve(); return; }
        PREBUILD_STEPS[i++]();
        idle(step);
      };
      idle(step);
    });
    return prebuildPromise;
  }
  prebuild();

  return {
    object3d,
    prebuild,
    sync(state, dtMs, nowMs) {
      const s = state || EMPTY_STATE;
      for (const v of views) v.sync(s, dtMs, nowMs);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const v of views) v.dispose();
      object3d.removeFromParent();
      liveViews--;
      if (liveViews <= 0) {
        liveViews = 0;
        disposeSandGeometryCache();
        disposeWhetstoneGeometryCache();
      }
    },
  };
}
