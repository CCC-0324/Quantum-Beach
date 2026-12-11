// ████████████████████████████████████████████████████████████
// src/scene/index.js — M2 場景 View：地形、海面、裝飾
//   createSceneView(ctx) → { object3d, sync(state, dtMs, nowMs), dispose(), groundAt(x, z), mapView(key) }
//   State 契約（由 src/logic/game.js 提供，View 只讀）：
//     state.maps: [{ key, gen: { map, seed, trees }, offset: { x, z } }]  平時 1 張，鏡頭平移轉場時 2 張
//   每張地圖第一次出現時建立畫面，從 state.maps 消失時釋放（材質共用、海面材質進池）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { COLS, ROWS } from '../core/units.js';
import { buildMapView } from './map-view.js';

export { buildMapView, TERRAIN_COLOR } from './map-view.js';
export { getTerrainMaterials } from './terrain-materials.js';

export function createSceneView(ctx) {
  const object3d = new THREE.Group(); object3d.name = 'scene';
  const views = new Map();   // key → map view
  let current = null;

  const api = {
    object3d,
    sync(state) {
      const keep = new Set();
      for (const entry of state.maps) {
        keep.add(entry.key);
        let v = views.get(entry.key);
        if (!v) { v = buildMapView(entry.gen); views.set(entry.key, v); object3d.add(v.group); }
        v.setOffset(entry.offset.x, entry.offset.z);
      }
      for (const [key, v] of views) if (!keep.has(key)) { object3d.remove(v.group); v.dispose(); views.delete(key); }
      const last = state.maps[state.maps.length - 1];
      current = last ? views.get(last.key) : null;
    },
    /** 目前地圖的地面高度（x,z 為 world 座標，扣掉地圖位移後的置中座標） */
    groundAt(x, z, offset = { x: 0, z: 0 }) {
      return current ? current.ground(x - offset.x + COLS / 2, z - offset.z + ROWS / 2) : 0;
    },
    mapView(key) { return views.get(key); },
    get current() { return current; },
    dispose() { for (const v of views.values()) { object3d.remove(v.group); v.dispose(); } views.clear(); },
  };
  return api;
}
