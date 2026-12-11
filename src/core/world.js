// ████████████████████████████████████████████████████████████
// src/core/world.js — 地圖資料容器 + 點選格子
//   MAP：ROWS × COLS 的二維陣列（MAP[gy][gx]，值為 -1..3，同 v1.1）
//   offset：目前地圖在 world 的位移（換地圖鏡頭平移時，新地圖暫時接在舊地圖旁邊）
//   pickTile(ndcX, ndcY)：用每格的「方塊 AABB」（底座到頂面）做 ray test，回傳最近的 {gx, gy} 或 null
//   pickPlane(ndcX, ndcY, y)：射線打水平面，回傳格子座標（可在地圖外，給「點地圖外換圖」用）
// ████████████████████████████████████████████████████████████
import { Raycaster, Vector2, Vector3, Box3, Plane } from 'three/webgpu';
import { COLS, ROWS, OUTSIDE, BASE_Y, topY, gridToWorld, worldToGrid, inBounds } from './units.js';

export function createWorld({ camera = null } = {}) {
  const ray = new Raycaster(), ndc = new Vector2(), box = new Box3(), hit = new Vector3(), plane = new Plane();
  const world = {
    MAP: [],
    trees: new Set(),          // 'gx,gy' 擋路物件（目前只有椰子樹；之後各部件可再加）
    offset: { x: 0, z: 0 },
    camera,
    setCamera(c) { world.camera = c; },
    setMap(map, { blockers } = {}) { world.MAP = map; if (blockers) world.trees = blockers; },
    tileAt(gx, gy) { if (!inBounds(gx, gy)) return OUTSIDE; return world.MAP[gy] ? world.MAP[gy][gx] : OUTSIDE; },
    /** 格子中心（含目前地圖位移）的 world 座標；y = 角色站立高度。 */
    tileCenter(gx, gy) {
      const p = gridToWorld(gx, gy, world.tileAt(gx, gy) === OUTSIDE ? undefined : world.tileAt(gx, gy));
      p.x += world.offset.x; p.z += world.offset.z; return p;
    },
    pickTile(ndcX, ndcY) {
      if (!world.camera || !world.MAP.length) return null;
      ray.setFromCamera(ndc.set(ndcX, ndcY), world.camera);
      let best = null, bestD = Infinity;
      for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLS; gx++) {
        const t = world.MAP[gy][gx], c = gridToWorld(gx, gy);
        const x = c.x + world.offset.x, z = c.z + world.offset.z;
        box.min.set(x - 0.5, BASE_Y, z - 0.5); box.max.set(x + 0.5, topY(t), z + 0.5);
        if (ray.ray.intersectBox(box, hit)) {
          const d = hit.distanceToSquared(ray.ray.origin);
          if (d < bestD) { bestD = d; best = { gx, gy }; }
        }
      }
      return best;
    },
    pickPlane(ndcX, ndcY, y = 0) {
      if (!world.camera) return null;
      ray.setFromCamera(ndc.set(ndcX, ndcY), world.camera);
      plane.set(new Vector3(0, 1, 0), -y);
      if (!ray.ray.intersectPlane(plane, hit)) return null;
      return worldToGrid(hit.x - world.offset.x, hit.z - world.offset.z);
    },
  };
  return world;
}

/** DOM 座標 → NDC（-1..1） */
export function clientToNdc(el, clientX, clientY) {
  const r = el.getBoundingClientRect();
  return { x: ((clientX - r.left) / r.width) * 2 - 1, y: -((clientY - r.top) / r.height) * 2 + 1 };
}
