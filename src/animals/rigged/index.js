// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/index.js — M7a 骨架動物匯總 View
// ───────────────────────────────────────────────────────────────────────────
//   const animals = createRiggedAnimalsView(ctx);
//   stage.add(animals.object3d);              // 或 harness 的 ctx.addView(animals, () => state)
//   await animals.ready;                      // （可省略；載入前 sync 不會出錯，只是看不到）
//   每幀：animals.sync(state, dtMs, nowMs);
// state 欄位一律沿用 v1.1：{ seagull, crabs, crabTrails, crabFootprintFrame, restRabbit, shark }
// （詳見 docs/modules/m7a-rigged-animals.md）。也可以單獨使用各動物的 View。
// ═══════════════════════════════════════════════════════════════════════════
import { Group } from 'three';
import { createSeagullView } from './SeagullView.js';
import { createCrabsView } from './CrabsView.js';
import { createRabbitView } from './RabbitView.js';
import { createSharkView } from './SharkView.js';

/**
 * @param {any} ctx ViewContext
 * @param {{ rabbit?: object }} [opts]  rabbit：傳給 createRabbitView 的選項
 */
export function createRiggedAnimalsView(ctx, opts = {}) {
  const object3d = new Group();
  object3d.name = 'M7a_RiggedAnimals';
  const seagull = createSeagullView(ctx);
  const crabs = createCrabsView(ctx);
  const rabbit = createRabbitView(ctx, opts.rabbit);
  const shark = createSharkView(ctx);
  const views = { seagull, crabs, rabbit, shark };
  for (const v of Object.values(views)) object3d.add(v.object3d);

  return {
    object3d,
    ...views,
    views,
    ready: Promise.all([seagull.ready, crabs.ready, rabbit.ready, shark.ready]).then(() => undefined),
    sync(state, dtMs, nowMs) {
      const s = state || {};
      seagull.sync(s.seagull ?? null, dtMs, nowMs);
      crabs.sync(s, dtMs, nowMs);
      rabbit.sync(s.restRabbit ?? null, dtMs, nowMs);
      shark.sync(s.shark ?? null, dtMs, nowMs);
    },
    dispose() {
      for (const v of Object.values(views)) v.dispose();
      object3d.removeFromParent();
    },
  };
}

export { createSeagullView, seagullActionFor, SEAGULL_CONFIG, SEAGULL_MODEL } from './SeagullView.js';
export { createCrabsView, CRAB_CONFIG, CRAB_MODEL, isCannibal } from './CrabsView.js';
export { createRabbitView, rabbitActionFor, RABBIT_CONFIG, RABBIT_MODEL } from './RabbitView.js';
export { createSharkView, sharkActionFor, SHARK_CONFIG, SHARK_MODEL } from './SharkView.js';
export { AnimController } from './common.js';
