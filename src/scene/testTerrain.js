// ═══════════════════════════════════════════════════════════════════════════
// src/scene/testTerrain.js — 讓其他部件的測試台使用「真實地形」
// ───────────────────────────────────────────────────────────────────────────
// harness 本身不改；在自己的測試台 setup 裡呼叫一行即可：
//
//   import { mountSceneTerrain } from '../src/scene/testTerrain.js';
//   createHarness({
//     title: '…', zoom: 1.2,
//     async setup(ctx) {
//       const terrain = mountSceneTerrain(ctx, { seed: 12345 });   // 或 { gui: true }
//       …（自己的 View）
//     },
//   });
//
// 做的事：
//   1. 以 mapgen 產生地圖（同 v1.1 § 17；指定 seed 時每次相同），ctx.world.setMap(map)
//   2. 隱藏 harness 內建的方塊測試地形（ctx.terrain.group.visible = false）
//   3. 建立 M2 場景 View 並 ctx.addView 加入 stage（之後跟著 ctx.world 自動重建）
//   4. 假玩家移到出生點（v1.1 firstMapSpawn）
//   5. 可選：在 harness GUI 加一個「M2 真實地形」資料夾（種子、隨機、量子、雨）
// 也可以用 URL 參數覆蓋：?seed=123、?quantum=1、?rain=0.6
// ═══════════════════════════════════════════════════════════════════════════
import { generateMap, firstMapSpawn, randomSeed, parseSeed } from './mapgen.js';
import { createSceneView } from './sceneView.js';

/**
 * @param {any} ctx  harness 的 ctx
 * @param {{ seed?: number|string, map?: number[][], gui?: boolean, quantum?: boolean, rain?: number,
 *           movePlayer?: boolean, state?: () => any }} [opts]
 *        state：額外提供給場景 View 的狀態（hoverTile、hints、deepSeaWhirlpool…），每幀呼叫
 * @returns {{ view: ReturnType<typeof createSceneView>, map: number[][], seed: number,
 *            regenerate(seed?: number|string): void, dispose(): void }}
 */
export function mountSceneTerrain(ctx, opts = {}) {
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const ui = {
    seed: params.get('seed') ?? (opts.seed !== undefined ? String(opts.seed) : String(randomSeed())),
    quantum: params.get('quantum') === '1' || !!opts.quantum,
    rain: params.get('rain') !== null ? Number(params.get('rain')) : (opts.rain ?? 0),
  };
  const view = createSceneView(ctx);
  const out = { view, map: null, seed: 0, regenerate, dispose };

  function regenerate(seedInput = ui.seed) {
    let map, seed;
    if (opts.map && seedInput === ui.seed && !out.map) {
      map = opts.map; seed = parseSeed(seedInput);
    } else {
      const g = generateMap({ seed: seedInput });
      map = g.map; seed = g.seed;
    }
    ui.seed = String(seed);
    out.map = map; out.seed = seed;
    ctx.world.setMap(map);
    view.buildMap(map, seed);
    if (opts.movePlayer !== false && ctx.player) {
      const sp = firstMapSpawn(map);
      ctx.player.gx = sp.gx; ctx.player.gy = sp.gy;
    }
  }

  if (ctx.terrain?.group) ctx.terrain.group.visible = false;
  regenerate(ui.seed);
  view.setQuantum(ui.quantum);
  view.setRain(ui.rain);
  ctx.addView(view, () => (opts.state ? opts.state() : {}), 'M2 scene');

  if (opts.gui && ctx.gui) {
    const f = ctx.gui.addFolder('M2 真實地形');
    f.add(ui, 'seed').name('種子').onFinishChange((v) => regenerate(v));
    f.add({ random: () => regenerate(String(randomSeed())) }, 'random').name('🎲 隨機地圖');
    f.add(ui, 'quantum').name('量子地圖').onChange((v) => view.setQuantum(v));
    f.add(ui, 'rain', 0, 1, 0.01).name('雨量').onChange((v) => view.setRain(v));
  }

  function dispose() {
    view.dispose();
    const i = ctx.views?.findIndex((e) => e.view === view);
    if (i >= 0) ctx.views.splice(i, 1);
    if (ctx.terrain?.group) ctx.terrain.group.visible = true;
  }
  return out;
}
