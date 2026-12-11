// ═══════════════════════════════════════════════════════════════════════════
// src/fx/index.js — M8 特效 View（契約：docs/modules/m8-fx.md）
// ───────────────────────────────────────────────────────────────────────────
//   const fx = createFxView(ctx);                 // ctx = ViewContext（ARCHITECTURE § 7）
//   ctx.stage.add(fx.object3d);                   // 或 harness ctx.addView(fx, () => state)
//   fx.emit('splash', { gx: 9, gy: 12, variant: 'pebble' });   // 一次性特效（整合時由事件呼叫）
//   fx.sync(state, dtMs, nowMs);                  // 每幀；持續性特效由 state 驅動
//   fx.dispose();
//
// ‧ 粒子沿用 v1.1 的設計：View 自己持有的裸陣列 / ring buffer，不進 entity registry。
// ‧ 持續性特效讀 v1.1 同名狀態：laserBeam、energyShields、exclamationState、
//   playerThirst / playerHunger / playerResting、rainActive / rainAlpha …
// ‧ 材質：自寫 TSL 材質（GPU 粒子需在頂點階段自行計算位置），全部經 ctx.materials.adopt()。
// ‧ 時間一律 ms（ARCHITECTURE § 2）；速度等「每秒」的量以 u/s 表示。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import {
  gridToWorld as unitsGridToWorld, worldToCell, dirToYaw, v1ElevPxToUnits, SCALE, TERRAIN, topY,
} from '../core/units.js';
import { createPools } from './core/pools.js';
import { LaserBeams } from './persistent/LaserBeams.js';
import { EnergyShields } from './persistent/EnergyShields.js';
import { HeadIcons, layoutIcons } from './persistent/HeadIcons.js';
import { createRain } from './persistent/Rain.js';
import { makeRand } from './presets/util.js';
import { footprint, ripple, scorch } from './presets/ground.js';
import { bubble, splash, drip, dripDrop } from './presets/water.js';
import { smoke } from './presets/smoke.js';
import { burst, feather } from './presets/debris.js';
import { sparkle, laserImpact, shieldSparks } from './presets/glow.js';

export { SHAPE, FLOOR } from './core/layout.js';
export { layoutIcons } from './persistent/HeadIcons.js';

const PARTICLE_PRESETS = {
  footprint, ripple, scorch, bubble, splash, drip, smoke, burst, feather, sparkle, laserImpact, shieldSparks,
};

/** emit() 接受的所有 preset 名稱 */
export const FX_PRESETS = Object.freeze([
  ...Object.keys(PARTICLE_PRESETS), 'laserBeam', 'energyShield', 'exclaim',
]);

// v1.1 常數
export const LASER_BEAM_DURATION = 800;   // ms
export const SHIELD_DURATION = 500;       // ms（v1.1 energyShields 的 duration）
const SURVIVAL_SHOW_BELOW = 8;            // v1.1 § 23：playerThirst / playerHunger < 8 時顯示
const SINK_PX = { '-1': 40, '0': 10 };    // v1.1 drawPlayer / drawSurvivalIcons 的下沉量（px）

const REBASE_AFTER_MS = 1_800_000;        // 30 分鐘：重設 GPU 時鐘原點，維持 float32 精度
const SHIELD_FADE_MS = 300;
const _v = new Vector3();

/**
 * @param {import('../core/view.js').ViewContext} ctx  必須有 materials；world / quality 建議提供
 * @param {object} [opts]
 * @param {(actorId:any, socket:'socket_head'|'socket_body', out:Vector3) => boolean} [opts.resolveSocket]
 *        取角色 socket 的 world 座標（M3 完成後由整合者提供）；回傳 false 時改用 state.player 推算
 * @param {() => number} [opts.random]           亂數 [0,1)（預設 Math.random）
 * @param {number} [opts.headHeight]             state.player 推算頭頂時的高度（預設 SCALE.characterHeight）
 * @param {number} [opts.iconLift=0.28]          頭頂到圖示的距離（u）
 * @param {number} [opts.laserFromHeight=1.1]    雷射起點在沙堡格頂面上方的高度（u，待 M6 沙堡模型確定）
 * @param {number} [opts.shieldHeight=0.5]       能量盾中心在格頂面上方的高度（u）
 * @param {number} [opts.shieldRadius=0.55]      能量盾半徑（u）
 * @param {boolean} [opts.rain=true]            false = 不畫雨（整合時若改用 M2 的雨，避免畫兩次）
 * @param {Partial<{sprite:number, glow:number, ground:number, chunk:number}>} [opts.capacity]
 */
export function createFxView(ctx, opts = {}) {
  if (!ctx || !ctx.materials) throw new Error('[M8 fx] createFxView(ctx)：ctx 必須是 ViewContext（需要 ctx.materials）');
  const { materials, world, quality } = ctx;

  const object3d = new Group();
  object3d.name = 'FxView';

  /** View 時鐘：第一次 sync 的 nowMs 為原點（ms） */
  const uMs = uniform(0).setName('uFxMs');
  const pools = createPools({ materials, uMs, capacity: opts.capacity });
  const lasers = new LaserBeams({ materials, uMs });
  const shields = new EnergyShields({ materials, uMs });
  const icons = new HeadIcons({ materials });
  for (const p of Object.values(pools)) object3d.add(p.mesh);
  object3d.add(lasers.mesh, shields.mesh, icons.mesh);

  const rand = makeRand(opts.random);
  const headHeight = opts.headHeight ?? SCALE.characterHeight;
  const iconLift = opts.iconLift ?? 0.28;
  const laserFromHeight = opts.laserFromHeight ?? 1.1;
  const shieldHeight = opts.shieldHeight ?? 0.5;
  const shieldRadius = opts.shieldRadius ?? 0.55;

  let epochMs = null;   // nowMs at the first sync
  let t = 0;            // view time (ms since epoch)
  let disposed = false;
  let lastState = null;

  // 裸陣列 / Map：v1.1 風格的暫態狀態，由這個 View 自己持有
  const pending = [];           // 第一次 sync 之前的 emit
  const emitters = [];          // 滴水發射器
  const oneShotLasers = [];     // emit('laserBeam')
  const oneShotShields = [];    // emit('energyShield')
  const oneShotIcons = [];      // emit('exclaim')
  const shieldRecs = new Map(); // state.energyShields 項目 → 繪製紀錄
  let laserSeen = null;         // { key, t0 }：state.laserBeam 換新光柱時觸發衝擊特效

  // ── 座標工具 ─────────────────────────────────────────────────────────────
  const tileAt = (gx, gy) => (world ? world.tileAt(Math.round(gx), Math.round(gy)) : TERRAIN.SAND);
  /** 格子座標（可小數）→ world，y = 該格頂面 + h */
  function gridPos(gx, gy, h = 0) {
    const o = { x: 0, y: 0, z: 0 };
    if (world) world.gridToWorld(gx, gy, o); else unitsGridToWorld(gx, gy, TERRAIN.SAND, o);
    o.y += h;
    return o;
  }
  /** 位置參數：[x,y,z]、{x,y,z}（world）或 {gx, gy, h}（格子；y = 頂面 + h） */
  function toWorld(v) {
    if (!v) return null;
    if (Array.isArray(v)) return { x: v[0], y: v[1], z: v[2] };
    if (typeof v === 'object') {
      if (typeof v.gx === 'number' && typeof v.gy === 'number') return gridPos(v.gx, v.gy, v.h ?? 0);
      return { x: v.x ?? 0, y: v.y ?? 0, z: v.z ?? 0 };
    }
    return null;
  }
  function readPos(params, key = 'pos', fallback = { x: 0, y: 0, z: 0 }) {
    const v = toWorld(params?.[key]);
    if (v) return v;
    if (key === 'pos' && params) {
      if (typeof params.gx === 'number' && typeof params.gy === 'number') return gridPos(params.gx, params.gy, params.h ?? 0);
      if (typeof params.x === 'number') return { x: params.x, y: params.y ?? 0, z: params.z ?? 0 };
    }
    return fallback;
  }
  const _cell = { gx: 0, gy: 0 };
  function typeAtWorld(x, z) { worldToCell(x, z, _cell); return tileAt(_cell.gx, _cell.gy); }
  /** world (x, z) 所在格的頂面高度；VOID 或沒有 world 時回傳 fallback */
  function floorAt(x, z, fallback) {
    if (!world) return fallback;
    const type = typeAtWorld(x, z);
    return type === TERRAIN.VOID ? fallback : topY(type);
  }

  // ── preset 介面（presets/*.js 只透過它寫入粒子） ─────────────────────────
  const fx = {
    get t() { return t; },
    rand,
    /** 數量 × quality.settings.particleScale（至少 1） */
    n(count) {
      const k = quality?.settings?.particleScale ?? 1;
      return Math.max(1, Math.round(count * k));
    },
    pos: readPos,
    floorAt,
    typeAt: typeAtWorld,
    dirToYaw,
    sprite: (d) => pools.sprite.spawn(t, d),
    glow: (d) => pools.glow.spawn(t, d),
    ground: (d) => pools.ground.spawn(t, d),
    chunk: (d) => pools.chunk.spawn(t, d),
    addEmitter: (e) => { emitters.push({ ...e, endT: t + e.durationMs, dur: e.durationMs, acc: 0 }); },
  };
  const rain = opts.rain === false ? null : createRain(fx, world);

  // ── 角色位置 ─────────────────────────────────────────────────────────────
  function sinkOf(gx, gy) {
    const px = SINK_PX[tileAt(gx, gy)];
    return px ? v1ElevPxToUnits(px) : 0;
  }
  /** 角色 socket 的 world 座標：先問 opts.resolveSocket，再用 state.player 推算（actorId 'player'） */
  function actorSocket(actorId, socket, out) {
    if (actorId == null) return false;
    if (opts.resolveSocket && opts.resolveSocket(actorId, socket, out) === true) return true;
    const pl = lastState?.player;
    if (actorId === 'player' && pl && typeof pl.gx === 'number') {
      const p = gridPos(pl.gx, pl.gy);
      const k = socket === 'socket_head' ? 1 : 0.55;
      out.set(p.x, p.y + headHeight * k - sinkOf(pl.gx, pl.gy), p.z);
      return true;
    }
    return false;
  }
  function playerPos() {
    const pl = lastState?.player;
    return pl && typeof pl.gx === 'number' ? gridPos(pl.gx, pl.gy) : null;
  }

  // ── 能量盾 ───────────────────────────────────────────────────────────────
  function shieldHitDir(rec, from) {
    const f = toWorld(from);
    const d = f ? { x: f.x - rec.pos.x, y: (f.y + 0.4) - rec.pos.y, z: f.z - rec.pos.z } : { x: 0, y: 0.3, z: 1 };
    const len = Math.hypot(d.x, d.y, d.z) || 1;
    return { x: d.x / len, y: d.y / len, z: d.z / len };
  }
  function makeShield(pos, radius, bornT, durMs, from) {
    const rec = { pos, radius, born: bornT, base: 0.55, hits: [], removed: bornT + Math.max(durMs - SHIELD_FADE_MS, 120) };
    const dir = shieldHitDir(rec, from);
    rec.hits.push({ dir, t: bornT });
    shieldSparks(fx, { pos: { x: pos.x + dir.x * radius, y: pos.y + dir.y * radius, z: pos.z + dir.z * radius }, nx: dir.x, ny: dir.y, nz: dir.z });
    return rec;
  }

  // ── 一次性 emit ──────────────────────────────────────────────────────────
  function emitNow(preset, params) {
    const fn = PARTICLE_PRESETS[preset];
    if (fn) return fn(fx, params);
    switch (preset) {
      case 'laserBeam': {
        const from = readPos(params, 'from', null), to = readPos(params, 'to', null);
        if (!from || !to) return 0;
        oneShotLasers.push({ from, to, t0: t, dur: params.durationMs ?? LASER_BEAM_DURATION, width: params.width, seed: rand(0, 10) });
        return params.impact === false ? 1 : 1 + laserImpact(fx, { pos: to }) + scorch(fx, { pos: to });
      }
      case 'energyShield': {
        const base = readPos(params);
        const pos = params.pos ? base : { x: base.x, y: base.y + shieldHeight, z: base.z };
        oneShotShields.push(makeShield(pos, params.radius ?? shieldRadius, t, params.durationMs ?? SHIELD_DURATION, params.from ?? playerPos()));
        return 1;
      }
      case 'exclaim': {
        oneShotIcons.push({ actorId: params.actorId ?? null, pos: params.actorId == null ? readPos(params) : null, startMs: t });
        return 1;
      }
      default:
        if (!emitNow.warned?.has(preset)) {
          (emitNow.warned ??= new Set()).add(preset);
          console.warn(`[M8 fx] 未知的 preset「${preset}」。可用：${FX_PRESETS.join(', ')}`);
        }
        return 0;
    }
  }

  function shiftTimes(dt) {
    epochMs += dt;
    t -= dt;
    for (const p of Object.values(pools)) p.rebase(dt);
    for (const e of emitters) e.endT -= dt;
    for (const l of oneShotLasers) l.t0 -= dt;
    if (laserSeen) laserSeen.t0 -= dt;
    for (const rec of [...oneShotShields, ...shieldRecs.values()]) {
      rec.born -= dt; rec.removed -= dt;
      for (const h of rec.hits) h.t -= dt;
    }
    for (const i of oneShotIcons) i.startMs -= dt;
  }

  const toT = (ms) => ms - epochMs;

  // ── 每幀：持續性系統 ─────────────────────────────────────────────────────
  function syncDrips(dtMs) {
    for (let i = emitters.length - 1; i >= 0; i--) {
      const e = emitters[i];
      if (t >= e.endT) { emitters.splice(i, 1); continue; }
      const pos = actorSocket(e.actorId, e.socket, _v) ? { x: _v.x, y: _v.y, z: _v.z } : e.pos;
      if (!pos) continue;
      const remaining = (e.endT - t) / e.dur;
      // v1.1 startBodyDrip：深海 1.0、淺海 0.65 強度，越接近結束越稀疏
      e.acc += fx.n(34) * e.intensity * (0.35 + 0.65 * remaining) * (dtMs / 1000);
      const floorY = e.floorY ?? floorAt(pos.x, pos.z, pos.y - 0.6);
      while (e.acc >= 1) { dripDrop(fx, pos, floorY, e.scale, e.radius); e.acc -= 1; }
    }
  }

  /** v1.1 laserBeam = { fromGx, fromGy, toGx, toGy, startTime } */
  function syncLasers(st) {
    const beams = [];
    const lb = st?.laserBeam;
    if (lb && typeof lb.fromGx === 'number') {
      const startMs = typeof lb.startTime === 'number' ? lb.startTime : null;
      const key = startMs ?? `${lb.fromGx},${lb.fromGy}>${lb.toGx},${lb.toGy}`;
      const from = gridPos(lb.fromGx, lb.fromGy, lb.fromH ?? laserFromHeight);
      const to = gridPos(lb.toGx, lb.toGy, lb.toH ?? 0.04);
      if (!laserSeen || laserSeen.key !== key) {
        laserSeen = { key, t0: startMs != null ? toT(startMs) : t };
        // 新光柱：命中點衝擊光 + 焦痕（v1.1 發射時同時推入 laserScorches）
        if (t - laserSeen.t0 < LASER_BEAM_DURATION) {
          laserImpact(fx, { pos: to });
          scorch(fx, { pos: to });
        }
      }
      if (t <= laserSeen.t0 + LASER_BEAM_DURATION) {
        beams.push({ from, to, t0: laserSeen.t0, dur: LASER_BEAM_DURATION, seed: (Math.abs(laserSeen.t0) % 997) / 97 });
      }
    } else {
      laserSeen = null;
    }
    for (let i = oneShotLasers.length - 1; i >= 0; i--) {
      const l = oneShotLasers[i];
      if (t > l.t0 + l.dur) oneShotLasers.splice(i, 1);
      else beams.push(l);
    }
    lasers.write(beams);
  }

  /** v1.1 energyShields = [{ gx, gy, born, duration }]（3D 版選填 fromGx / fromGy：命中方向） */
  function syncShields(st) {
    const live = new Set();
    for (const s of st?.energyShields ?? []) {
      if (!s || typeof s.gx !== 'number') continue;
      live.add(s);
      if (!shieldRecs.has(s)) {
        const bornT = typeof s.born === 'number' ? toT(s.born) : t;
        const pos = gridPos(s.gx, s.gy, shieldHeight);
        const from = typeof s.fromGx === 'number' ? gridPos(s.fromGx, s.fromGy) : playerPos();
        shieldRecs.set(s, makeShield(pos, s.radius ?? shieldRadius, bornT, s.duration ?? SHIELD_DURATION, from));
      }
    }
    for (const [key, rec] of shieldRecs) {
      if (!live.has(key) && rec.removed > t) rec.removed = t;
      if (t > rec.removed + SHIELD_FADE_MS + 50) shieldRecs.delete(key);
    }
    const out = [...shieldRecs.values()];
    for (let i = oneShotShields.length - 1; i >= 0; i--) {
      const r = oneShotShields[i];
      if (t > r.removed + SHIELD_FADE_MS + 50) oneShotShields.splice(i, 1);
      else out.push(r);
    }
    shields.write(out);
  }

  /**
   * v1.1 exclamationState = { born }、playerThirst / playerHunger（< 8 顯示，≤ 0 危急）、
   * playerResting（休息時隱藏飢渴圖示）。
   */
  function syncIcons(st) {
    const entries = [];
    const headAnchor = (actorId, pos) => {
      if (actorSocket(actorId, 'socket_head', _v)) return { x: _v.x, y: _v.y + iconLift, z: _v.z };
      const p = toWorld(pos);
      return p ? { x: p.x, y: p.y + headHeight + iconLift, z: p.z } : null;
    };
    const player = st?.player && typeof st.player.gx === 'number' ? headAnchor('player') : null;
    if (player) {
      if (!st.playerResting) {
        const th = st.playerThirst, hu = st.playerHunger;
        if (typeof th === 'number' && th < SURVIVAL_SHOW_BELOW) entries.push({ key: 'player', kind: 'thirst', critical: th <= 0, startMs: 0, anchor: player });
        if (typeof hu === 'number' && hu < SURVIVAL_SHOW_BELOW) entries.push({ key: 'player', kind: 'hunger', critical: hu <= 0, startMs: 0, anchor: player });
      }
      const ex = st.exclamationState;
      if (ex && typeof ex.born === 'number') entries.push({ key: 'player', kind: 'exclaim', startMs: toT(ex.born), anchor: player });
    }
    for (const ic of oneShotIcons) {
      const anchor = headAnchor(ic.actorId, ic.pos);
      ic.entry = anchor ? { key: String(ic.actorId ?? `pos:${anchor.x},${anchor.z}`), kind: 'exclaim', startMs: ic.startMs, anchor } : null;
      if (ic.entry) entries.push(ic.entry);
    }
    const { items, expired } = layoutIcons(entries, t);
    for (let i = oneShotIcons.length - 1; i >= 0; i--) {
      const ic = oneShotIcons[i];
      if (!ic.entry ? t - ic.startMs > 5000 : expired.has(ic.entry)) oneShotIcons.splice(i, 1);
    }
    icons.write(items);
  }

  // ── 對外 API ─────────────────────────────────────────────────────────────
  return {
    object3d,

    /**
     * 觸發一次性特效。任何時候都可呼叫（第一次 sync 之前會排隊，於第一次 sync 時補發）。
     * @param {string} preset FX_PRESETS 之一
     * @param {object} [params] 見 docs/modules/m8-fx.md「emit presets」
     * @returns {number} 產生的粒子 / 實例數（未知 preset 或排隊中回傳 0）
     */
    emit(preset, params = {}) {
      if (disposed) return 0;
      if (epochMs === null) { pending.push([preset, params]); return 0; }
      return emitNow(preset, params);
    },

    /**
     * 推進時間並由 state 驅動持續性特效。不修改 state。
     * @param {object} state 遊戲狀態（v1.1 欄位名稱，見模組文件「State 契約」）
     * @param {number} dtMs
     * @param {number} nowMs 遊戲時間（time.nowMs）；state 內的時間戳必須是同一個時鐘
     */
    sync(state, dtMs, nowMs) {
      if (disposed) return;
      if (epochMs === null) epochMs = nowMs;
      t = toT(nowMs);
      if (t > REBASE_AFTER_MS) shiftTimes(t - 1000);
      uMs.value = t;
      lastState = state ?? null;

      if (pending.length) for (const [p, params] of pending.splice(0)) emitNow(p, params);

      const dt = Math.min(100, Math.max(0, dtMs ?? 16.7));
      syncDrips(dt);
      syncLasers(state);
      syncShields(state);
      syncIcons(state);
      rain?.update(state, dt);
      for (const p of Object.values(pools)) p.flush(t);
    },

    /** 清掉所有暫態特效（換地圖 / 重生） */
    clear() {
      for (const p of Object.values(pools)) p.clear();
      emitters.length = 0;
      oneShotLasers.length = 0;
      oneShotShields.length = 0;
      oneShotIcons.length = 0;
      shieldRecs.clear();
      laserSeen = null;
      pending.length = 0;
      rain?.reset();
      lasers.write([]);
      shields.write([]);
      icons.write([]);
    },

    /** 除錯 / 測試：可見的 fx mesh 數（= fx draw calls）與存活數 */
    stats() {
      const meshes = object3d.children.filter((m) => m.visible);
      const live = {};
      for (const [k, p] of Object.entries(pools)) live[k] = p.liveCount(t);
      return {
        drawCalls: meshes.length,
        visible: meshes.map((m) => m.name),
        live,
        lasers: lasers.geometry.instanceCount,
        shields: shields.geometry.instanceCount,
        icons: icons.geometry.instanceCount,
        emitters: emitters.length,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      object3d.removeFromParent();
      for (const p of Object.values(pools)) p.dispose();
      lasers.dispose();
      shields.dispose();
      icons.dispose();
      emitters.length = 0;
      pending.length = 0;
    },
  };
}
