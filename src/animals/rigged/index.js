// M7a 骨架動物 — 匯總入口。
//   const animals = createRiggedAnimalsView(ctx);
//   await animals.ready;
//   每幀：animals.update({ seagull, crabs, crabTrails, crabFootprintFrame, restRabbit, shark }, dt, now);
// state 欄位一律沿用 v1.1（見 docs/modules/m7a-rigged-animals.md）；dt 秒、now 毫秒（與 v1.1 performance.now 同一時鐘）。
import { resolveCtx } from './common.js';
import { createSeagullView } from './SeagullView.js';
import { createCrabsView } from './CrabsView.js';
import { createRabbitView } from './RabbitView.js';
import { createSharkView } from './SharkView.js';

export function createRiggedAnimalsView(ctxIn) {
  const ctx = resolveCtx(ctxIn);
  const seagull = createSeagullView(ctx);
  const crabs = createCrabsView(ctx);
  const rabbit = createRabbitView(ctx);
  const shark = createSharkView(ctx);
  const views = { seagull, crabs, rabbit, shark };

  return {
    ...views,
    views,
    ready: Promise.all([seagull.ready, crabs.ready, rabbit.ready, shark.ready]),
    update(state, dt, now) {
      if (!state) return;
      seagull.update(state.seagull ?? null, dt, now);
      crabs.update(state.crabs ?? null, dt, now, { trails: state.crabTrails, footprintFrame: state.crabFootprintFrame });
      rabbit.update(state.restRabbit ?? null, dt, now);
      shark.update(state.shark ?? null, dt, now);
    },
    /** 0 = 白天、1 = 夜晚（模型本身跟著場景光；這裡只調整不受光的特效，如水紋）。 */
    setNight(n) { shark.setNight(n); },
    dispose() { for (const v of Object.values(views)) v.dispose(); },
  };
}

export { createSeagullView, seagullActionFor, SEAGULL_CONFIG } from './SeagullView.js';
export { createCrabsView, CRAB_CONFIG, isCannibal } from './CrabsView.js';
export { createRabbitView, rabbitActionFor, RABBIT_CONFIG } from './RabbitView.js';
export { createSharkView, sharkActionFor, SHARK_CONFIG } from './SharkView.js';
export { AnimController, resolveCtx, setOutline, TOON_STEPS } from './common.js';
