// ═══════════════════════════════════════════════════════════════════════════
// src/core/view.js — View 介面（M0 Core 契約）
// ───────────────────────────────────────────────────────────────────────────
// 每一種美術是一個 View。遊戲邏輯只產生「狀態物件」，View 只讀狀態、更新畫面。
//
//   export function createCrabView(ctx) {
//     const object3d = new Group();
//     ...
//     return {
//       object3d,
//       sync(state, dtMs, nowMs) { ... },   // 每幀呼叫；不得修改 state
//       dispose() { ... },                  // 釋放自己建立的 geometry / texture
//     };
//   }
//
// ctx（ViewContext）內容：
//   scene      THREE.Scene（通常不需要直接用；把 object3d 交給呼叫端加入場景）
//   world      core/world.js 的地圖容器（tileAt、gridToWorld、quantum…）
//   materials  render/materials.js（toon、glow、hologram、waterSurface、uniforms…）
//   assets     core/assets.js（instantiate GLB）
//   quality    render/quality.js 目前的品質設定（唯讀）
//   events     core/events.js 事件匯流排
//   time       core/time.js 遊戲時鐘（nowMs、dtMs、paused、dayCycle）
//
// 規則（詳見 docs/ARCHITECTURE.md）：
//   1. View 不得修改 state，也不得呼叫遊戲邏輯；需要回報（例如動畫播完）時 emit 事件。
//   2. 材質一律從 ctx.materials 取得，不得自行 new 原生材質。
//   3. 重複物件用 InstancedMesh；共用 geometry 與 material。
//   4. dispose() 釋放自己建立的 geometry / texture / RenderTarget，並把 object3d
//      從父節點移除。共用材質屬於 materials.js，不要 dispose。
//   5. object3d 的根節點請保持在原點、不要自行設定 rotation（harness 轉盤模式會用到）；
//      移動請改子節點或 InstancedMesh 的 instanceMatrix。
// ═══════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} ViewContext
 * @property {import('three').Scene} scene
 * @property {ReturnType<typeof import('./world.js').createWorld>} world
 * @property {any} materials
 * @property {ReturnType<typeof import('./assets.js').createAssets>} assets
 * @property {any} quality
 * @property {ReturnType<typeof import('./events.js').createEvents>} events
 * @property {any} time
 */

/**
 * @typedef {Object} View
 * @property {import('three').Object3D} object3d
 * @property {(state: any, dtMs: number, nowMs: number) => void} sync
 * @property {() => void} dispose
 */

/** 檢查一個物件是否符合 View 介面；不符合時丟出清楚的錯誤訊息 */
export function assertView(view, name = 'view') {
  const problems = [];
  if (!view || typeof view !== 'object') problems.push('必須回傳物件');
  else {
    if (!view.object3d || !view.object3d.isObject3D) problems.push('object3d 必須是 THREE.Object3D');
    if (typeof view.sync !== 'function') problems.push('缺少 sync(state, dtMs, nowMs)');
    if (typeof view.dispose !== 'function') problems.push('缺少 dispose()');
  }
  if (problems.length) throw new Error(`[view] ${name} 不符合 View 介面：${problems.join('；')}`);
  return view;
}

/**
 * 釋放一棵 Object3D 樹建立的 geometry（預設不碰材質，因為材質是共用的）。
 * @param {import('three').Object3D} root
 * @param {{ geometries?: boolean, materials?: boolean, textures?: boolean }} [opts]
 */
export function disposeObject3D(root, opts = {}) {
  const { geometries = true, materials = false, textures = false } = opts;
  if (!root) return;
  root.traverse((o) => {
    if (geometries && o.geometry) o.geometry.dispose();
    if (o.isInstancedMesh && typeof o.dispose === 'function') o.dispose();
    if (materials && o.material) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        if (textures) for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
        m.dispose();
      }
    }
  });
  root.removeFromParent();
}

/**
 * 把多個 View 合成一個（例如一個部件內有好幾種子 View）。
 * 每個子 View 收到相同的 state；如需不同的 state 請自行包一層。
 */
export function combineViews(object3d, views) {
  for (const v of views) object3d.add(v.object3d);
  return {
    object3d,
    sync(state, dtMs, nowMs) { for (const v of views) v.sync(state, dtMs, nowMs); },
    dispose() { for (const v of views) v.dispose(); object3d.removeFromParent(); },
  };
}
