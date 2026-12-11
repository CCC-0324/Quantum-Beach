// ████████████████████████████████████████████████████████████
// src/core/view.js — View 介面（邏輯與畫面分離的唯一接點）
//
//   每一種「美術」都是一個 View 工廠：
//     createXxxView(ctx) → { object3d, sync(state, dtMs, nowMs), dispose() }
//
//   ctx = { scene, world, materials, assets, quality, events, time, camera, renderer }
//     scene     THREE.Scene（View 不要自己 add 到 scene；由呼叫端把 object3d 加進去）
//     world     src/core/world.js 的 world（地圖資料、tileAt、pickTile）
//     materials src/render/materials.js 的 materials（唯一的材質來源）
//     assets    src/core/assets.js（GLB 載入與快取）
//     quality   src/render/quality.js 目前的品質設定（唯讀）
//     events    src/core/events.js（一次性事件）
//     time      src/core/time.js（nowMs / dtMs）
//
//   規則：
//     1. sync 只「讀」state，不得修改 state（也不得把 three.js 物件塞回 state）。
//     2. 時間參數一律毫秒。
//     3. dispose 要釋放自己建立的 geometry / material / texture，並解除 events 訂閱。
//     4. View 若需要非同步載入（GLB），工廠可回傳 Promise（async createXxxView）。
// ████████████████████████████████████████████████████████████

/**
 * @typedef {Object} View
 * @property {import('three').Object3D} object3d
 * @property {(state:any, dtMs:number, nowMs:number) => void} sync
 * @property {() => void} dispose
 */

/** 開發用檢查：確認 View 形狀正確（測試台會自動呼叫）。 */
export function assertView(v, name = 'view') {
  const miss = ['object3d', 'sync', 'dispose'].filter(k => !(k in (v || {})));
  if (miss.length) throw new Error(`${name} 不符合 View 介面，缺少：${miss.join(', ')}`);
  if (typeof v.sync !== 'function' || typeof v.dispose !== 'function') throw new Error(`${name}.sync / dispose 必須是函式`);
  return v;
}

/** 開發用：包一層，在 sync 前後比對 state 是否被改動（只在 ?debug=1 時用，成本高）。 */
export function guardView(v, name = 'view') {
  const sync = v.sync.bind(v);
  return { ...v, sync(state, dtMs, nowMs) {
    const before = JSON.stringify(state, (k, x) => (typeof x === 'function' ? undefined : x));
    sync(state, dtMs, nowMs);
    const after = JSON.stringify(state, (k, x) => (typeof x === 'function' ? undefined : x));
    if (before !== after) console.warn(`[${name}] sync 修改了 state（View 只能讀 state）`);
  } };
}
