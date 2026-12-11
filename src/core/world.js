// ═══════════════════════════════════════════════════════════════════════════
// src/core/world.js — 地圖資料容器 + 點選格子（不 import three.js）
// ───────────────────────────────────────────────────────────────────────────
//   const world = createWorld();            // 20×18，預設全部淺海
//   world.setMap(MAP);                      // MAP[gy][gx]，數值為地形種類
//   world.tileAt(gx, gy)                    // 越界回傳 -2（同 v1.1）
//   world.gridToWorld(gx, gy, out)          // 依該格地形決定 y
//   world.camera = camera;                  // harness / 主程式設定
//   world.pickTile(ndcX, ndcY)              // → { gx, gy, type, point } | null
// 地圖只存「地形」。物件狀態屬於遊戲邏輯（M9），由各 View 讀取。
// ═══════════════════════════════════════════════════════════════════════════
import {
  COLS, ROWS, TERRAIN, BASE_Y, topY, gridToWorld as unitsGridToWorld, HALF_COLS, HALF_ROWS,
} from './units.js';

/**
 * @param {{ cols?: number, rows?: number, map?: number[][], fill?: number, events?: any }} [opts]
 */
export function createWorld(opts = {}) {
  const cols = opts.cols ?? COLS;
  const rows = opts.rows ?? ROWS;
  if (cols !== COLS || rows !== ROWS) {
    console.warn('[world] cols/rows 與 units.js 的 COLS/ROWS 不同；座標轉換仍以 units.js 為準。');
  }
  const fill = opts.fill ?? TERRAIN.SHALLOW;

  const world = {
    cols, rows,
    /** MAP[gy][gx]（與 v1.1 相同的索引順序） */
    map: makeMap(cols, rows, fill),
    /** 地圖每次改變 +1，View 可用來判斷是否需要重建 */
    version: 0,
    /** 是否為量子地圖（v1.1 isQuantumMap）；materials.uQuantum 依此切換配色 */
    quantum: false,
    /** pickTile 使用的鏡頭（THREE.Camera，duck-typed：需 matrixWorld、projectionMatrixInverse） */
    camera: null,
    events: opts.events ?? null,

    tileAt(gx, gy) {
      if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return TERRAIN.VOID;
      const row = this.map[gy];
      const v = row ? row[gx] : undefined;
      return v === undefined ? TERRAIN.VOID : v;
    },

    /** 該格頂面高度（水格 = 水面）；越界回傳 0 */
    topYAt(gx, gy) {
      const t = this.tileAt(Math.round(gx), Math.round(gy));
      return t === TERRAIN.VOID ? 0 : topY(t);
    },

    /** 格子（可為小數）→ world；y 取四捨五入後所在格的頂面高度 */
    gridToWorld(gx, gy, out) {
      const t = this.tileAt(Math.round(gx), Math.round(gy));
      return unitsGridToWorld(gx, gy, t === TERRAIN.VOID ? undefined : t, out);
    },

    setMap(map2d) {
      if (!Array.isArray(map2d) || map2d.length !== rows) throw new Error(`[world] setMap: 需要 ${rows} 列`);
      this.map = map2d.map((row, gy) => {
        if (!Array.isArray(row) || row.length !== cols) throw new Error(`[world] setMap: 第 ${gy} 列需要 ${cols} 欄`);
        return row.slice();
      });
      this._changed();
    },

    setTile(gx, gy, type) {
      if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return;
      if (this.map[gy][gx] === type) return;
      this.map[gy][gx] = type;
      this._changed();
    },

    setQuantum(q) {
      q = !!q;
      if (this.quantum === q) return;
      this.quantum = q;
      this._changed();
    },

    /** 走訪每一格 fn(gx, gy, type) */
    forEachTile(fn) {
      for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) fn(gx, gy, this.map[gy][gx]);
    },

    /**
     * 由螢幕 NDC 座標（-1..1，y 向上）點選格子。
     * 以每格「從底座到頂面」的 AABB 做 ray test（360 格，成本可忽略），
     * 取最靠近鏡頭的命中格；點到斷崖側面會選到該格。
     * @returns {{gx:number, gy:number, type:number, point:{x:number,y:number,z:number}} | null}
     */
    pickTile(ndcX, ndcY, camera) {
      const cam = camera || this.camera;
      if (!cam) { console.warn('[world] pickTile: 尚未設定 world.camera'); return null; }
      const ray = rayFromCamera(cam, ndcX, ndcY);
      if (!ray) return null;
      let best = null, bestT = Infinity;
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const type = this.map[gy][gx];
          if (type === TERRAIN.VOID) continue;
          const cx = gx - HALF_COLS, cz = gy - HALF_ROWS;
          const t = rayAABB(ray, cx - 0.5, BASE_Y, cz - 0.5, cx + 0.5, topY(type), cz + 0.5);
          if (t !== null && t < bestT) { bestT = t; best = { gx, gy, type }; }
        }
      }
      if (!best) return null;
      best.point = {
        x: ray.ox + ray.dx * bestT,
        y: ray.oy + ray.dy * bestT,
        z: ray.oz + ray.dz * bestT,
      };
      return best;
    },

    _changed() {
      this.version++;
      if (this.events) this.events.emit('world:change', { version: this.version });
    },
  };

  if (opts.map) world.setMap(opts.map);
  return world;
}

function makeMap(cols, rows, fill) {
  const m = [];
  for (let gy = 0; gy < rows; gy++) m.push(new Array(cols).fill(fill));
  return m;
}

// ── 純數學（避免依賴 three.js）──────────────────────────────────────────
function applyMat4(e, x, y, z, w) {
  // e：column-major（THREE.Matrix4.elements）
  return [
    e[0] * x + e[4] * y + e[8] * z + e[12] * w,
    e[1] * x + e[5] * y + e[9] * z + e[13] * w,
    e[2] * x + e[6] * y + e[10] * z + e[14] * w,
    e[3] * x + e[7] * y + e[11] * z + e[15] * w,
  ];
}

function unproject(cam, x, y, z) {
  const v = applyMat4(cam.projectionMatrixInverse.elements, x, y, z, 1);
  const w = v[3] || 1;
  const p = applyMat4(cam.matrixWorld.elements, v[0] / w, v[1] / w, v[2] / w, 1);
  return p;
}

/** 由 NDC 建立世界空間射線。WebGL（z∈[-1,1]）與 WebGPU（z∈[0,1]）都適用。 */
export function rayFromCamera(cam, ndcX, ndcY) {
  if (cam.updateMatrixWorld) cam.updateMatrixWorld();
  const a = unproject(cam, ndcX, ndcY, 0);
  const b = unproject(cam, ndcX, ndcY, 1);
  let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 1e-9)) return null;
  dx /= len; dy /= len; dz /= len;
  // 起點往後退，確保涵蓋鏡頭與 z=0 平面之間的物件
  const back = 1000;
  return { ox: a[0] - dx * back, oy: a[1] - dy * back, oz: a[2] - dz * back, dx, dy, dz };
}

/** slab 法 ray-AABB，命中回傳 t（≥0），否則 null */
export function rayAABB(r, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0, tmax = Infinity;
  const o = [r.ox, r.oy, r.oz], d = [r.dx, r.dy, r.dz];
  const mn = [minX, minY, minZ], mx = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < mn[i] || o[i] > mx[i]) return null;
    } else {
      let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}
