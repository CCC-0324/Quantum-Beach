// ████████████████████████████████████████████████████████████
// src/logic/game.js — 遊戲狀態與規則（純邏輯，不碰 three、不碰 DOM）
//   照搬原型 § 06（地圖管理、轉場）、§ 08（一次一格移動、邊界保護、點擊路線）、§ 09 的輸入規則。
//   畫面端（各 View）只讀 state，絕不改它；輸入由 src/main.js 轉成 game.input.* 呼叫。
//   特效以事件通知（不直接生物件）：'fx:footprint' 'fx:ripple' 'fx:splash' 'fx:bubble' 'fx:clear'，
//   地圖變動：'map:changed'；所有座標都是「目前地圖」的格座標（可為小數），換成 world 用 core/units.gridToWorld + state.mapOffset。
//
//   state（欄位名沿用 v1.1／原型）：
//     maps: [{ key, gen, offset:{x,z} }]   畫面上要畫的地圖（平時 1 張；鏡頭平移轉場時 2 張）
//     map / trees(Set 'x,y') / gen          目前地圖
//     mapOffset: {x,z}                      目前地圖在 world 的位移（平移轉場期間不為 0）
//     player: { gx, gy, fx, fy, tx, ty, t, frame, dir, y, yFrom, walk, moving, swim }
//       gx,gy 畫面位置（格，小數）；fx,fy → tx,ty 正在走的這一格，t 0..1（1 = 站定）；y 腳底高度（world）
//     edgeArm: { side, x, y, t } | null     邊界待命（再往外一次才換地圖）
//     transition: 'fade' | 'pan'；fade: { state:'idle'|'fadein'|'fadeout', alpha }；pan: { t, dur, sx, sz, k } | null
//     cameraCenter: {x,z}                   鏡頭中心（平移轉場時移動）
//     clickGoal: {x,y} | null；tilt: boolean；mapId
// ████████████████████████████████████████████████████████████
import { COLS, ROWS, OUTSIDE, TILE_TOP, SWIM_Y, DIR_STEP, LOGIC_STEP_MS } from '../core/units.js';
import { smoothstep01, lerp } from '../core/rng.js';
import { generateMapWithBorder, extractEdge } from './mapgen.js';

export const MOVE_SPEED = 6.2;     // 格／秒（等速前進，連續按住時一格接一格不停頓）
export const SWIM_FACTOR = 0.78;   // 深海裡游得慢一點
export const FADE_SPEED = 0.045;   // 淡黑轉場每邏輯幀（同 v1.1）
export const PAN_MS = 850;         // 鏡頭平移轉場
export const MOVE_KEYS = Object.freeze({ w: 3, arrowup: 3, s: 1, arrowdown: 1, a: 2, arrowleft: 2, d: 0, arrowright: 0 });

/** 從 (sx,sy) 往外一圈一圈找最近的陸地（沙或草、沒有樹） */
export function findLandSpawnNear(map, trees, sx, sy) {
  const at = (x, y) => (x < 0 || y < 0 || x >= COLS || y >= ROWS) ? OUTSIDE : map[y][x];
  for (let r = 0; r < Math.max(ROWS, COLS); r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
      const t = at(sx + dx, sy + dy);
      if ((t === 1 || t === 2) && !trees.has((sx + dx) + ',' + (sy + dy))) return { x: sx + dx, y: sy + dy };
    }
  return { x: sx, y: sy };
}

/** 換地圖時新地圖的入口格 */
export function entryTile(exitSide, edgeCoord) {
  let nx, ny;
  if (exitSide === 'right') { nx = 0; ny = edgeCoord; }
  if (exitSide === 'left') { nx = COLS - 1; ny = edgeCoord; }
  if (exitSide === 'bottom') { nx = edgeCoord; ny = 0; }
  if (exitSide === 'top') { nx = edgeCoord; ny = ROWS - 1; }
  return { nx: Math.max(0, Math.min(COLS - 1, nx)), ny: Math.max(0, Math.min(ROWS - 1, ny)) };
}

/**
 * @param {{ events, clock?: () => number, seed?: number, generate?: Function }} o
 *   clock：輸入時間戳用（毫秒，預設 performance.now）；generate：可換掉地圖生成（測試用）
 */
export function createGame({ events, clock = () => performance.now(), seed, generate = generateMapWithBorder } = {}) {
  const state = {
    transition: 'fade', tilt: true, mapId: 0,
    gen: null, map: [], trees: new Set(), maps: [], mapOffset: { x: 0, z: 0 },
    player: { gx: 12, gy: 8, fx: 12, fy: 8, tx: 12, ty: 8, t: 1, frame: 0, dir: 1, y: 0.28, yFrom: 0.28, walk: 0, moving: false, swim: false },
    edgeArm: null, clickGoal: null,
    fade: { state: 'idle', alpha: 0 }, pan: null,
    cameraCenter: { x: 0, z: 0 },
  };
  const P = state.player;
  const held = new Set(), tapped = new Set(), pressT = new Map();
  let clickT = 0, boundaryCooldown = 0, footprintBudget = 0, stepFoot = 0, pendingTransition = null, acc = 0;
  const emit = (name, data) => events && events.emit(name, data);

  const tileAt = (gx, gy) => (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) ? OUTSIDE : (state.map[gy] ? state.map[gy][gx] : OUTSIDE);
  const isWalkable = (gx, gy) => tileAt(gx, gy) >= -1 && !state.trees.has(gx + ',' + gy);   // 椰子樹擋路
  const standHeightStep = (gx, gy) => { const t = tileAt(gx, gy); return t === -1 ? SWIM_Y : (TILE_TOP[t] ?? 0); };
  const standHeightAt = (x, z) => standHeightStep(Math.round(x), Math.round(z));
  /** 地面高度（格座標小數；同原型 view.ground：取所在方塊頂面） */
  const groundAt = (x, z) => {
    const gx = Math.min(COLS - 1, Math.max(0, Math.floor(x + 0.5))), gy = Math.min(ROWS - 1, Math.max(0, Math.floor(z + 0.5)));
    return TILE_TOP[state.map[gy][gx]];
  };
  const isTransitioning = () => state.fade.state !== 'idle' || state.pan !== null;

  let mapKey = 0;
  function installMap(gen, offset = { x: 0, z: 0 }) {
    state.gen = gen; state.map = gen.map; state.trees = gen.treeSet;
    state.mapId++;
    const entry = { key: ++mapKey, gen, offset: { ...offset } };
    state.maps.push(entry);
    state.mapOffset = entry.offset;
    emit('map:changed', { gen, key: entry.key });
    return entry;
  }
  function placePlayer(x, y) {
    P.gx = P.fx = P.tx = x; P.gy = P.fy = P.ty = y; P.t = 1;
    P.y = P.yFrom = standHeightAt(x, y);
    state.clickGoal = null; state.edgeArm = null;
  }

  function crossMapBoundary(exitSide, edgeCoord) {
    const edge = extractEdge(state.map, exitSide);
    if (state.transition === 'fade') {
      if (state.fade.state !== 'idle') return;
      pendingTransition = () => {
        const gen = generate(exitSide, edge);
        emit('fx:clear');
        state.maps.length = 0;
        installMap(gen);
        const { nx, ny } = entryTile(exitSide, edgeCoord);
        placePlayer(nx, ny);
      };
      state.fade.state = 'fadein'; state.fade.alpha = 0;
    } else {
      const gen = generate(exitSide, edge);
      const sx = exitSide === 'right' ? COLS : exitSide === 'left' ? -COLS : 0;
      const sz = exitSide === 'bottom' ? ROWS : exitSide === 'top' ? -ROWS : 0;
      emit('fx:clear');
      installMap(gen, { x: sx, z: sz });
      // 角色改用新地圖座標（世界位置不變），再往入口格走一格
      P.gx -= sx; P.gy -= sz;
      const { nx, ny } = entryTile(exitSide, edgeCoord);
      P.fx = P.gx; P.fy = P.gy; P.t = 0; P.yFrom = P.y;
      P.tx = nx; P.ty = ny;
      state.clickGoal = null;
      state.pan = { t: 0, dur: PAN_MS, sx, sz, k: 0 };
    }
  }
  function tickPan(dtMs) {
    const pan = state.pan; if (!pan) return;
    pan.t += dtMs;
    pan.k = smoothstep01(pan.t / pan.dur);
    state.cameraCenter.x = pan.sx * pan.k; state.cameraCenter.z = pan.sz * pan.k;
    if (pan.t >= pan.dur) {
      state.maps.shift();                                     // 舊地圖移除
      state.mapOffset.x = 0; state.mapOffset.z = 0;           // 新地圖歸位（同一個物件，畫面端讀到就跟著動）
      state.cameraCenter.x = 0; state.cameraCenter.z = 0;
      state.pan = null;
      emit('pan:done', { sx: pan.sx, sz: pan.sz });           // 鏡頭要跟著平移 -sx,-sz（畫面不跳）
    }
  }
  function tickFade() {
    const f = state.fade;
    if (f.state === 'idle') return;
    if (f.state === 'fadein') {
      f.alpha = Math.min(1, f.alpha + FADE_SPEED);
      if (f.alpha >= 1) { if (pendingTransition) { pendingTransition(); pendingTransition = null; } f.state = 'fadeout'; }
    } else {
      f.alpha = Math.max(0, f.alpha - FADE_SPEED);
      if (f.alpha <= 0) f.state = 'idle';
    }
  }

  function tryMove(dx, dy, dir, inputT = 0) {
    if (isTransitioning()) return false;
    P.dir = dir;
    const nx = P.tx + dx, ny = P.ty + dy;
    if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) {
      let exitSide, edgeCoord;
      if (nx < 0) { exitSide = 'left'; edgeCoord = P.ty; }
      else if (nx >= COLS) { exitSide = 'right'; edgeCoord = P.ty; }
      else if (ny < 0) { exitSide = 'top'; edgeCoord = P.tx; }
      else { exitSide = 'bottom'; edgeCoord = P.tx; }
      const arm = state.edgeArm;
      const armed = arm && arm.side === exitSide && arm.x === P.tx && arm.y === P.ty;
      if (!armed) {
        // 第一次碰到邊界：停下來待命，顯示「再往外就換地圖」的提示
        state.edgeArm = { side: exitSide, x: P.tx, y: P.ty, t: clock() };
        state.clickGoal = null;
        return false;
      }
      if (inputT > arm.t && boundaryCooldown <= 0) {
        boundaryCooldown = 30;
        state.edgeArm = null;
        held.clear(); tapped.clear(); state.clickGoal = null;
        crossMapBoundary(exitSide, edgeCoord);
      } else state.clickGoal = null;
      return false;
    }
    if (!isWalkable(nx, ny)) return false;
    const cT = tileAt(P.tx, P.ty), nT = tileAt(nx, ny);
    if (cT === 0 && nT === -1) emit('fx:splash', { x: nx, y: ny });
    if ((cT === 0 || cT === -1) && nT >= 1) footprintBudget = 7;
    if (footprintBudget > 0 && nT >= 1) {
      // 濕腳印：左右腳交替，偏離中線 0.19 格
      const side = stepFoot === 0 ? -1 : 1, yaw = [Math.PI, Math.PI / 2, 0, -Math.PI / 2][dir];
      const px = nx + Math.cos(yaw) * 0.19 * side, py = ny - Math.sin(yaw) * 0.19 * side;
      emit('fx:footprint', { x: px, y: py, h: groundAt(px, py), tile: nT, yaw });
      stepFoot = 1 - stepFoot; footprintBudget--;
    }
    if (nT === 0) emit('fx:ripple', { x: nx, y: ny, strength: 1 });
    if (nT === -1) emit('fx:ripple', { x: nx, y: ny, strength: 0.45 });
    P.yFrom = standHeightStep(P.tx, P.ty);
    P.fx = P.tx; P.fy = P.ty;
    P.tx = nx; P.ty = ny; P.t = 0;
    state.edgeArm = null;
    return true;
  }
  function pickKey() {
    let best = null, bt = -1;
    for (const set of [held, tapped]) for (const k of set) { const t = pressT.get(k) ?? 0; if (t > bt) { bt = t; best = k; } }
    return best;
  }
  function nextStepFromInput() {
    if (isTransitioning()) return false;
    const k = pickKey();
    tapped.clear();
    if (k) { state.clickGoal = null; const dir = MOVE_KEYS[k]; return tryMove(DIR_STEP[dir][0], DIR_STEP[dir][1], dir, pressT.get(k) ?? 0); }
    if (state.clickGoal) {
      const dir = planClickStep(state.clickGoal);
      if (dir < 0) { state.clickGoal = null; return false; }
      if (!tryMove(DIR_STEP[dir][0], DIR_STEP[dir][1], dir, clickT)) { state.clickGoal = null; return false; }
      return true;
    }
    return false;
  }
  // 點擊路線：以「步數最少、其次轉彎最少」做逐層 BFS（狀態＝格子＋面向），回傳下一步方向（-1＝不用走）
  // 目標在地圖外：先走到最靠近的邊界格，再往外一步（交給邊界保護處理）
  function planClickStep(goal) {
    const tx = Math.max(0, Math.min(COLS - 1, goal.x)), ty = Math.max(0, Math.min(ROWS - 1, goal.y));
    const sx = P.tx, sy = P.ty;
    if (goal.x < 0 && sx === 0) return 3;
    if (goal.x >= COLS && sx === COLS - 1) return 1;
    if (goal.y < 0 && sy === 0) return 0;
    if (goal.y >= ROWS && sy === ROWS - 1) return 2;
    if (sx === tx && sy === ty) {
      if (goal.x !== tx) return goal.x < 0 ? 3 : 1;
      if (goal.y !== ty) return goal.y < 0 ? 0 : 2;
      return -1;
    }
    const N = COLS * ROWS, INF = 1 << 29;
    const stp = new Int32Array(N * 4).fill(INF), trn = new Int32Array(N * 4).fill(INF), fst = new Int8Array(N * 4).fill(-1);
    const h0 = P.dir & 3;
    let front = [(sy * COLS + sx) * 4 + h0];
    stp[front[0]] = 0; trn[front[0]] = 0;
    for (let L = 0; front.length; L++) {
      const next = [];
      for (const st of front) {
        const cell = st >> 2, h = st & 3, cx = cell % COLS, cy = (cell / COLS) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = cx + DIR_STEP[d][0], ny = cy + DIR_STEP[d][1];
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || !isWalkable(nx, ny)) continue;
          const ns = (ny * COLS + nx) * 4 + d, nt = trn[st] + (d !== h ? 1 : 0), nf = L === 0 ? d : fst[st];
          if (stp[ns] === INF) { stp[ns] = L + 1; trn[ns] = nt; fst[ns] = nf; next.push(ns); }
          else if (stp[ns] === L + 1 && nt < trn[ns]) { trn[ns] = nt; fst[ns] = nf; }
        }
      }
      front = next;
    }
    let best = -1, bk = INF;
    for (let c = 0; c < N; c++) for (let d = 0; d < 4; d++) {
      const st = c * 4 + d; if (stp[st] === INF) continue;
      const cx = c % COLS, cy = (c / COLS) | 0, dist = Math.abs(cx - tx) + Math.abs(cy - ty);
      const k = dist * 1e6 + stp[st] * 1e3 + trn[st];
      if (k < bk) { bk = k; best = st; }
    }
    if (best < 0) return -1;
    const bc = best >> 2, bd = Math.abs(bc % COLS - tx) + Math.abs(((bc / COLS) | 0) - ty);
    const sd = Math.abs(sx - tx) + Math.abs(sy - ty);
    if (bd >= sd) return -1;
    return fst[best];
  }

  // 固定 60Hz 的邏輯幀（淡黑、冷卻、深海氣泡、水中漣漪）
  function logicStep() {
    tickFade();
    if (boundaryCooldown > 0) boundaryCooldown--;
    const cx = Math.round(P.gx), cy = Math.round(P.gy), curT = tileAt(cx, cy);
    if (curT === -1 && P.frame % 30 === 0) {
      const [fx_, fy_] = DIR_STEP[P.dir];
      const t2 = tileAt(cx + fx_, cy + fy_);
      if (t2 < 1 && t2 > -2) emit('fx:bubble', { x: cx + fx_, y: cy + fy_ });
    }
    if ((curT === 0 && P.frame % 75 === 0) || (curT === -1 && P.frame % 40 === 0)) emit('fx:ripple', { x: cx, y: cy, strength: curT === -1 ? 0.75 : 0.6 });
    P.frame++;
  }
  // 每個畫面幀推進移動：等速前進，走完一格立刻接下一格
  function updateMovement(dtMs) {
    let remain = dtMs / 1000, guard = 0;
    while (remain > 1e-6 && guard++ < 4) {
      if (P.t >= 1 && !nextStepFromInput()) break;
      const swim = tileAt(P.tx, P.ty) === -1 && tileAt(Math.round(P.fx), Math.round(P.fy)) === -1;
      const spd = MOVE_SPEED * (swim ? SWIM_FACTOR : 1);
      const need = (1 - P.t) / spd;
      if (remain >= need) { P.walk += 1 - P.t; P.t = 1; remain -= need; }
      else { P.walk += remain * spd; P.t += remain * spd; remain = 0; }
    }
    P.gx = lerp(P.fx, P.tx, P.t);
    P.gy = lerp(P.fy, P.ty, P.t);
    const yTo = standHeightAt(P.tx, P.ty);
    const tF = tileAt(Math.round(P.fx), Math.round(P.fy)), tT = tileAt(P.tx, P.ty);
    const slope = (tF === -1 || tT === -1) && tF <= 0 && tT <= 0;     // 淺海↔深海走斜坡，不用跳
    const hop = !slope && Math.abs(yTo - P.yFrom) > 0.01 ? 0.16 : 0;
    P.y = lerp(P.yFrom, yTo, smoothstep01(P.t)) + Math.sin(Math.PI * P.t) * hop;
    P.moving = P.t < 1 || held.size > 0;
    P.swim = tileAt(Math.round(P.gx), Math.round(P.gy)) === -1;
  }

  const game = {
    state,
    tileAt, isWalkable, standHeightAt, groundAt, isTransitioning,
    /** 第一張地圖 */
    start() {
      state.maps.length = 0;
      const gen = generate(null, null, seed);
      installMap(gen);
      const sp = findLandSpawnNear(gen.map, gen.treeSet, Math.floor(COLS * 0.55), Math.floor(ROWS * 0.45));
      placePlayer(sp.x, sp.y);
      return game;
    },
    /** 每個畫面幀呼叫一次（dtMs 已由 core/time 夾上限） */
    update(dtMs) {
      acc += dtMs;
      let n = 0;
      while (acc >= LOGIC_STEP_MS && n < 5) { logicStep(); acc -= LOGIC_STEP_MS; n++; }
      if (n === 5) acc = 0;
      updateMovement(dtMs);
      tickPan(dtMs);
    },
    placePlayer,
    input: {
      keyDown(key, repeat = false) {
        const k = key.toLowerCase();
        if (k === 'p') { game.input.toggleTransition(); return true; }
        if (k === 'b') { game.input.toggleTilt(); return true; }
        if (isTransitioning()) return false;
        if (k in MOVE_KEYS) { held.add(k); if (!repeat) { tapped.add(k); pressT.set(k, clock()); } return true; }
        return false;
      },
      keyUp(key) { held.delete(key.toLowerCase()); },
      blur() { held.clear(); tapped.clear(); },
      /** 點擊目標格（目前地圖格座標，可在地圖外） */
      tap(gx, gy) {
        if (isTransitioning()) return;
        state.clickGoal = { x: gx, y: gy }; clickT = clock();
      },
      toggleTransition() { state.transition = state.transition === 'fade' ? 'pan' : 'fade'; emit('ui:changed'); },
      toggleTilt() { state.tilt = !state.tilt; emit('ui:changed'); },
    },
  };
  return game;
}
