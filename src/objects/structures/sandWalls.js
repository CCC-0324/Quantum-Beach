// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/sandWalls.js — 沙城牆（v1.1 § 01d drawSandWall）
// ───────────────────────────────────────────────────────────────────────────
// state 欄位：
//   sandWalls   [{ gx, gy, born }]   沙城牆段（born = 生成時刻，遊戲時間 ms）
//   sandcastle  { gx, gy, level }    牆會往沙堡方向接合
//
// 外觀：
//   ‧ 薄牆（厚 0.2 格）。每段 = 格心短柱 + 往「相連方向」延伸到共用邊中點的臂，
//     所以直線、L 彎、T、十字都自動接合（同 v1.1 的 quads 作法）。
//   ‧ 高度依「沿路徑離沙堡的距離 d」週期起伏：d 奇數 = 高（城垛）、偶數 = 低，
//     再疊一道週期 7 段的緩慢起伏與每格固定的微小差異（手堆感）。
//     段落斷開（不再連回沙堡）時沿用斷開前的 d，凹凸相位不會整段翻轉；
//     從未連通過的段則以 (gx+gy) 奇偶決定（與 v1.1 現行版本相同）。
//   ‧ 新段：由地面長出（250ms）。
//   ‧ 崩塌：段落從 state 消失時，牆體碎成十來個沙塊，彈開、落地、沉入沙中消失
//     （約 700ms）。碎沙粒子由 M8 負責：開始時 emit 'sandwall:collapse'，
//     結束時 emit 'sandwall:gone'。
//     沙堡同時消失／換位、或地圖改變（world.version）時視為換圖，不播崩塌。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Group, InstancedMesh, Object3D, Vector3, Quaternion, DynamicDrawUsage,
} from 'three/webgpu';
import { getWallGeometry, getLumpGeometry, WALL } from './sandGeometry.js';
import { cellPos, cellKey, rand01, easeOutCubic, easeInCubic } from './common.js';

export const WALL_GROW_MS = 250;
export const WALL_COLLAPSE_MS = 700;
const LUMP_CAP = 640;
const DIRS = [[1, 0, 0], [-1, 0, Math.PI], [0, 1, -Math.PI / 2], [0, -1, Math.PI / 2]]; // dgx, dgy, yaw
const SAND_OUTLINE = '#5b4429';

export function createSandWallsView(ctx) {
  const { world, materials, events } = ctx;
  const object3d = new Group();
  object3d.name = 'SandWalls';
  const mat = materials.toon({ color: '#ffffff', vertexColors: true, outlineColor: SAND_OUTLINE, name: 'wetSand' });

  // InstancedMesh 依需要建立／擴充
  const posts = [null, null];
  const arms = [null, null];
  let lumps = null;
  let postCap = 0;

  function makeIM(geo, cap, name) {
    const m = new InstancedMesh(geo, mat, cap);
    m.name = name;
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.castShadow = m.receiveShadow = true;
    m.count = 0;
    m.frustumCulled = false;
    object3d.add(m);
    return m;
  }
  function ensureCapacity(n) {
    if (n <= postCap) return;
    const cap = Math.max(32, Math.ceil(n * 1.5));
    for (let h = 0; h < 2; h++) {
      if (posts[h]) { posts[h].removeFromParent(); posts[h].dispose(); }
      if (arms[h]) { arms[h].removeFromParent(); arms[h].dispose(); }
      posts[h] = makeIM(getWallGeometry('post', h), cap, `SandWalls.post${h}`);
      arms[h] = makeIM(getWallGeometry('arm', h), cap * 4, `SandWalls.arm${h}`);
    }
    postCap = cap;
  }
  function ensureLumps() {
    if (!lumps) lumps = makeIM(getLumpGeometry(), LUMP_CAP, 'SandWalls.lumps');
    return lumps;
  }

  // ── 狀態 ──
  /** 上一幀的牆段：key → { gx, gy, born, hi, sy, dirs:[dirIndex] } */
  let prev = new Map();
  /** 路徑距離快取：key → { born, d }（段落斷開後沿用） */
  const phaseCache = new Map();
  let prevCastleKey = null;
  let prevWorldVersion = world.version;
  let signature = '';
  /** 進行中的崩塌 [{ key, gx, gy, start, base:Vector3, pieces:[...] , emittedEnd }] */
  const collapses = [];

  const _o = new Object3D();
  const _q = new Quaternion();
  const _v = new Vector3();
  const _up = new Vector3(0, 1, 0);

  function pathDistances(walls, castle, set) {
    const dist = new Map();
    if (!castle) return dist;
    const q = [];
    for (const [dx, dy] of DIRS) {
      const k = cellKey(castle.gx + dx, castle.gy + dy);
      if (set.has(k) && !dist.has(k)) { dist.set(k, 1); q.push(set.get(k)); }
    }
    for (let i = 0; i < q.length; i++) {
      const w = q[i];
      const d = dist.get(cellKey(w.gx, w.gy));
      for (const [dx, dy] of DIRS) {
        const k = cellKey(w.gx + dx, w.gy + dy);
        if (set.has(k) && !dist.has(k)) { dist.set(k, d + 1); q.push(set.get(k)); }
      }
    }
    return dist;
  }

  function startCollapse(info, nowMs) {
    const base = cellPos(world, info.gx, info.gy, new Vector3());
    const H = WALL.heights[info.hi] * info.sy;
    const layers = H > 0.26 ? 3 : 2;
    const pieces = [];
    const seed = info.gx * 131 + info.gy * 17 + (info.born | 0);
    let n = 0;
    const addPiece = (lx, ly, lz) => {
      const r = (k) => rand01(seed, n, k);
      // 向外（遠離格心）的水平速度 + 少量向上
      const ox = lx + (r(1) - 0.5) * 0.04, oz = lz + (r(2) - 0.5) * 0.04;
      const len = Math.hypot(ox, oz) || 1;
      const sp = 0.25 + r(3) * 0.55;
      pieces.push({
        p: new Vector3(ox, ly, oz),
        v: new Vector3((ox / len) * sp + (r(4) - 0.5) * 0.3, 0.2 + r(5) * 0.5, (oz / len) * sp + (r(6) - 0.5) * 0.3),
        axis: new Vector3(r(7) - 0.5, r(8) - 0.5, r(9) - 0.5).normalize(),
        spin: (r(10) - 0.5) * 14,
        s: 1.45 + r(11) * 0.45,
        delay: r(12) * 90,
        rest: false,
      });
      n++;
    };
    for (let l = 0; l < layers; l++) {
      const y = (H / layers) * (l + 0.5);
      addPiece(0, y, 0);
      for (const di of info.dirs) {
        const [dx, dy] = DIRS[di];
        addPiece(dx * 0.22, y, dy * 0.22);
        addPiece(dx * 0.4, y, dy * 0.4);
      }
    }
    collapses.push({ key: cellKey(info.gx, info.gy), gx: info.gx, gy: info.gy, start: nowMs, base, pieces, endEmitted: false });
    events?.emit('sandwall:collapse', { gx: info.gx, gy: info.gy, x: base.x, y: base.y, z: base.z, height: H });
  }

  function rebuild(list, nowMs) {
    ensureCapacity(list.length);
    const cnt = [[0, 0], [0, 0]]; // [hi][post, arm]
    let growing = false;
    for (const info of list) {
      const grow = info.born !== undefined && nowMs - info.born >= 0 && nowMs - info.born < WALL_GROW_MS
        ? easeOutCubic((nowMs - info.born) / WALL_GROW_MS) : 1;
      if (grow < 1) growing = true;
      const sy = info.sy * Math.max(0.05, grow);
      cellPos(world, info.gx, info.gy, _o.position);
      _o.quaternion.identity();
      _o.scale.set(1, sy, 1);
      _o.updateMatrix();
      posts[info.hi].setMatrixAt(cnt[info.hi][0]++, _o.matrix);
      for (const di of info.dirs) {
        _o.quaternion.setFromAxisAngle(_up, DIRS[di][2]);
        _o.updateMatrix();
        arms[info.hi].setMatrixAt(cnt[info.hi][1]++, _o.matrix);
      }
    }
    for (let h = 0; h < 2; h++) {
      if (!posts[h]) continue;
      posts[h].count = cnt[h][0];
      arms[h].count = cnt[h][1];
      posts[h].instanceMatrix.needsUpdate = true;
      arms[h].instanceMatrix.needsUpdate = true;
    }
    return growing;
  }

  function animateCollapses(nowMs, dtMs) {
    if (!collapses.length) { if (lumps) lumps.count = 0; return; }
    const L = ensureLumps();
    const dt = Math.min(50, Math.max(0, dtMs)) / 1000;
    let n = 0;
    for (let ci = collapses.length - 1; ci >= 0; ci--) {
      const c = collapses[ci];
      const t = nowMs - c.start;
      if (t >= WALL_COLLAPSE_MS) {
        if (!c.endEmitted) events?.emit('sandwall:gone', { gx: c.gx, gy: c.gy, x: c.base.x, y: c.base.y, z: c.base.z });
        collapses.splice(ci, 1);
      }
    }
    for (const c of collapses) {
      const t = nowMs - c.start;
      const sink = easeInCubic((t - 380) / (WALL_COLLAPSE_MS - 380));
      for (const p of c.pieces) {
        if (n >= LUMP_CAP) break;
        const tl = t - p.delay;
        if (tl > 0 && !p.rest) {
          p.v.y -= 4.2 * dt;
          p.p.addScaledVector(p.v, dt);
          const floor = 0.035 * p.s;
          if (p.p.y <= floor) { p.p.y = floor; p.v.set(0, 0, 0); p.rest = true; }
        }
        const shake = tl <= 0 ? Math.sin(t * 0.9 + p.s * 10) * 0.004 : 0;
        _o.position.set(c.base.x + p.p.x + shake, c.base.y + p.p.y - sink * 0.08, c.base.z + p.p.z);
        if (tl > 0) _q.setFromAxisAngle(p.axis, (p.spin * Math.min(tl, 400)) / 1000);
        else _q.identity();
        _o.quaternion.copy(_q);
        _o.scale.setScalar(p.s * (1 - sink));
        _o.updateMatrix();
        L.setMatrixAt(n++, _o.matrix);
      }
    }
    L.count = n;
    L.instanceMatrix.needsUpdate = true;
  }

  return {
    object3d,
    sync(state, dtMs, nowMs) {
      const walls = Array.isArray(state.sandWalls) ? state.sandWalls : [];
      const castle = state.sandcastle || null;
      const castleKey = castle ? cellKey(castle.gx, castle.gy) : null;
      const mapChanged = world.version !== prevWorldVersion || castleKey !== prevCastleKey;

      // 目前牆段集合
      const set = new Map();
      for (const w of walls) set.set(cellKey(w.gx, w.gy), w);
      const dist = pathDistances(walls, castle, set);
      const connects = (gx, gy) => set.has(cellKey(gx, gy)) || (castle && castle.gx === gx && castle.gy === gy);

      const cur = new Map();
      const list = [];
      for (const w of walls) {
        const key = cellKey(w.gx, w.gy);
        if (cur.has(key)) continue;
        let d = dist.get(key);
        const cached = phaseCache.get(key);
        if (d !== undefined) phaseCache.set(key, { born: w.born, d });
        else if (cached && cached.born === w.born) d = cached.d;
        else d = (castle ? (w.gx + w.gy - castle.gx - castle.gy) : (w.gx + w.gy + 1)) & 1 ? 1 : 2;
        const hi = (d & 1) === 1 ? 1 : 0;
        const wave = 1 + 0.07 * Math.sin((d * Math.PI * 2) / 7);
        const sy = wave * (0.96 + rand01(w.gx, w.gy, 5) * 0.07);
        const dirs = [];
        for (let i = 0; i < 4; i++) if (connects(w.gx + DIRS[i][0], w.gy + DIRS[i][1])) dirs.push(i);
        const info = { gx: w.gx, gy: w.gy, born: w.born, hi, sy, dirs };
        cur.set(key, info);
        list.push(info);
      }

      // 崩塌偵測
      if (!mapChanged) {
        for (const [key, info] of prev) {
          if (!cur.has(key)) startCollapse(info, nowMs);
        }
      } else {
        collapses.length = 0;
      }
      for (const key of [...phaseCache.keys()]) if (!cur.has(key)) phaseCache.delete(key);

      // 重建 instance（牆段組成改變、或有段落正在長出時）
      const sig = (castleKey || '-') + '|' + world.version + '|' + list.map((i) => `${i.gx},${i.gy},${i.hi},${i.dirs.join('')}`).join(';');
      const anyGrowing = list.some((i) => i.born !== undefined && nowMs - i.born >= 0 && nowMs - i.born < WALL_GROW_MS + 40);
      if (sig !== signature || anyGrowing) {
        rebuild(list, nowMs);
        signature = anyGrowing ? '' : sig;
      }

      animateCollapses(nowMs, dtMs);

      prev = cur;
      prevCastleKey = castleKey;
      prevWorldVersion = world.version;
    },
    dispose() {
      for (let h = 0; h < 2; h++) { posts[h]?.dispose(); arms[h]?.dispose(); }
      lumps?.dispose();
      object3d.removeFromParent();
    },
  };
}
