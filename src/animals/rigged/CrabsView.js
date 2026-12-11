// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/CrabsView.js — M7a 螃蟹 View
// ───────────────────────────────────────────────────────────────────────────
// 讀 v1.1 的 `crabs` 陣列（§17.5）＋足跡 `crabTrails` / `crabFootprintFrame`。
// 每隻螃蟹：洞口 decal、側行（Walk_Side 依速度與方向調 timeScale）、探頭停格（peeking）、
// 鑽回洞（Burrow_In）、被打死（Dead → 停留後縮小）、被海鷗叼走（立即消失）、食人蟹變種。
// 食人蟹＝同一骨架上的第二個 mesh（Crab_Cannibal_Mesh）＋整體放大，理由見 docs/modules/m7a-rigged-animals.md。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, Vector3, MathUtils } from 'three';
import { AnimController, dampAngle, followPos, groundAt, loadAnimal, makeRandom, wrapAngle } from './common.js';
import { BurrowLayer, DECAL_CONFIG, FootprintLayer, footprintAlpha } from './crabDecals.js';

export const CRAB_MODEL = 'assets/models/crab.glb';
export const CRAB_OUTLINES = { Shell: '#5a1c0e' };

export const CRAB_CONFIG = {
  cannibalScale: 1.6,       // 食人蟹：第二個 mesh＋整體放大
  peekHold: 0.32,           // Burrow_Out 播到此進度停住（只露眼睛）＝ v1.1 peeking
  deadLingerMs: 2200,       // 被打死後屍體停留（之後 350ms 縮小消失）
  walkRef: 0.84,            // v1.1 CRAB_SPEED_NORMAL 0.014 格/幀 × 60 ≈ 0.84 u/s → Walk_Side timeScale 1
  pinchEveryMs: [3500, 7000], // 原地停留時偶爾揮螯
  selfTrailStep: 0.18,      // 沒有 crabTrails 時自行記錄足跡的間距（格）＝ v1.1
  selfTrailLifeMs: 30000,
  prewarm: 6,               // 預先載入的模型份數（超過時自動補）
};
const ONE_SHOTS = ['Burrow_In', 'Burrow_Out', 'Dead'];

export function isCannibal(cs) { return !!(cs && (cs.cannibal || cs.variant === 'cannibal')); }

/**
 * @param {any} ctx ViewContext
 */
export function createCrabsView(ctx) {
  const cfg = CRAB_CONFIG;
  const rand = makeRandom(5);
  const randIn = ([a, b]) => a + rand() * (b - a);
  const object3d = new Group();
  object3d.name = 'M7a_Crabs';
  const burrows = new BurrowLayer(ctx);
  object3d.add(burrows.mesh);
  const footprints = new FootprintLayer(ctx).addTo(object3d);

  // 模型池：先載入幾份備用，換圖重建時同步取用、舊實例的模型放回池中（不閃爍、可在同一幀內完成）
  const pool = [];              // { scene, animations }
  let refilling = null;
  let animations = null;
  let builtFor = null;          // 目前實例對應的 crabs 陣列（換圖時陣列物件會換掉 → 重建）
  let insts = [];
  const selfTrails = new Map();
  let clockMs = 0;
  let override = null;

  function refill(n) {
    if (!refilling) {
      refilling = (async () => {
        while (pool.length < n) pool.push(await loadAnimal(ctx, CRAB_MODEL, CRAB_OUTLINES));
        refilling = null;
      })();
    }
    return refilling;
  }
  const ready = refill(cfg.prewarm).then(() => { animations = pool[0].animations; });

  function makeInstance(cs, inst0) {
    const model = inst0.scene;
    const root = new Group();
    root.name = 'Crab';
    root.add(model);
    root.visible = false;
    object3d.add(root);
    return {
      cs, root, model,
      meshN: model.getObjectByName('Crab_Mesh'),
      meshC: model.getObjectByName('Crab_Cannibal_Mesh'),
      anim: new AnimController(model, inst0.animations, { oneShots: ONE_SHOTS }),
      pos: new Vector3(), lastPos: new Vector3(), yaw: rand() * Math.PI * 2,
      vis: 'hidden', prevState: null, deadMs: 0, idleMs: 0, nextPinchMs: randIn(cfg.pinchEveryMs), pinchMs: 0,
      walkDir: 1, speed: 0, init: false, lastTrail: null, burrowRot: rand() * Math.PI * 2,
    };
  }

  function releaseInstance(inst) {
    inst.anim.dispose();
    inst.model.removeFromParent();
    inst.root.removeFromParent();
    pool.push({ scene: inst.model, animations });
  }

  /** 依 crabs 重建實例；池不夠時先補池、回傳 false（下一幀再試） */
  function rebuild(crabs) {
    for (const i of insts) releaseInstance(i);
    insts = [];
    selfTrails.clear();
    const n = crabs ? crabs.length : 0;
    if (pool.length < n) { refill(n); builtFor = undefined; return false; }
    for (let i = 0; i < n; i++) insts.push(makeInstance(crabs[i], pool.pop()));
    builtFor = crabs;
    return true;
  }

  function setVariant(inst, cannibal) {
    if (inst.meshN) inst.meshN.visible = !cannibal;
    if (inst.meshC) inst.meshC.visible = cannibal;
    inst.model.scale.setScalar(cannibal ? cfg.cannibalScale : 1);
  }

  const _t = new Vector3();
  const _b = new Vector3();

  function updateOne(inst, cs, idx, dtMs) {
    const dt = dtMs / 1000;
    const st = cs.state;
    groundAt(ctx.world, cs.gx, cs.gy, _t);
    groundAt(ctx.world, cs.bx, cs.by, _b);
    setVariant(inst, isCannibal(cs));
    if (!inst.init) { inst.pos.copy(st === 'hidden' ? _b : _t); inst.lastPos.copy(inst.pos); inst.init = true; }

    // ── 狀態轉換 → 視覺狀態（hidden / emerging / out / burrowing / dead） ──
    if (inst.prevState !== st) {
      const prev = inst.prevState;
      if (st === 'hidden') {
        if (prev === null || cs._captured) inst.vis = 'hidden';           // 初始或被海鷗叼走：立即消失
        else if (cs.captureCooldown > 0) {                                // killCrab：原地死亡
          inst.vis = 'dead'; inst.deadMs = 0;
          inst.anim.play('Dead', { fade: 0.08, restart: true });
        } else {                                                          // 逃回洞口 → 鑽進去
          inst.vis = 'burrowing';
          inst.anim.play('Burrow_In', { fade: 0.12, timeScale: 1.7, restart: true });
        }
      } else if (st === 'peeking') {
        inst.vis = 'emerging';
        inst.pos.copy(_b);
        inst.anim.play('Burrow_Out', { fade: 0, restart: true });
      } else if (st === 'lookout' && inst.vis === 'emerging') {
        if (inst.anim.current) inst.anim.current.paused = false;          // 從探頭繼續爬出
      } else if (inst.vis !== 'emerging') {
        inst.vis = 'out';
      }
      inst.prevState = st;
    }

    // ── 位置 ──
    if (inst.vis === 'out' || inst.vis === 'emerging') followPos(inst.pos, _t, 20, dt, 2);
    else if (inst.vis === 'burrowing') followPos(inst.pos, _b, 12, dt, 2);
    const mx = inst.pos.x - inst.lastPos.x, mz = inst.pos.z - inst.lastPos.z;
    const sp = dt > 0 ? Math.hypot(mx, mz) / dt : 0;
    inst.speed += (sp - inst.speed) * (1 - Math.exp(-10 * dt));
    if (sp > 0.05 && inst.vis === 'out') {
      // 側行：讓移動方向對齊螃蟹的左右軸，取轉動較小的那一側
      const phi = Math.atan2(mx, mz);
      const yA = phi - Math.PI / 2, yB = phi + Math.PI / 2;
      const useA = Math.abs(wrapAngle(yA - inst.yaw)) <= Math.abs(wrapAngle(yB - inst.yaw));
      inst.yaw = dampAngle(inst.yaw, useA ? yA : yB, 9, dt);
      inst.walkDir = useA ? 1 : -1;
    }
    inst.lastPos.copy(inst.pos);
    inst.root.position.copy(inst.pos);
    inst.root.rotation.y = inst.yaw;

    // ── 足跡（沒有 crabTrails 時自行記錄；規則同 v1.1：wander 中每 0.18 格一點） ──
    if (st === 'wander' && inst.vis === 'out') {
      const lt = inst.lastTrail;
      if (!lt || Math.abs(cs.gx - lt.gx) + Math.abs(cs.gy - lt.gy) > cfg.selfTrailStep) {
        const arr = selfTrails.get(idx) || [];
        arr.push({ gx: cs.gx, gy: cs.gy, t: clockMs });
        selfTrails.set(idx, arr);
        inst.lastTrail = { gx: cs.gx, gy: cs.gy };
      }
    }

    // ── 動作 ──
    const a = inst.anim;
    if (override) {
      inst.vis = 'out';
      if (override.scrub !== undefined) a.scrub(override.name, override.scrub, { fade: 0 });
      else a.play(override.name, { fade: override.fade, timeScale: override.timeScale ?? 1 });
    } else if (inst.vis === 'emerging') {
      if (st === 'peeking' && a.current && a.progress() >= cfg.peekHold) a.current.paused = true;
      if (a.finished()) inst.vis = 'out';
    } else if (inst.vis === 'burrowing') {
      if (a.finished()) inst.vis = 'hidden';
    } else if (inst.vis === 'dead') {
      inst.deadMs += dtMs;
      if (inst.deadMs > cfg.deadLingerMs + 350) inst.vis = 'hidden';
    } else if (inst.vis === 'out') {
      if (st === 'flee') {
        a.play('Flee', { fade: 0.12, timeScale: 1.3 * inst.walkDir });
      } else if (inst.speed > 0.08) {
        inst.idleMs = 0;
        a.play('Walk_Side', { fade: 0.15, timeScale: MathUtils.clamp(inst.speed / cfg.walkRef, 0.6, 2.5) * inst.walkDir });
      } else {
        inst.idleMs += dtMs;
        if (inst.pinchMs > 0) {
          inst.pinchMs -= dtMs;
          a.play('Pinch', { fade: 0.2 });
        } else if (inst.idleMs > inst.nextPinchMs) {
          inst.idleMs = 0;
          inst.nextPinchMs = randIn(cfg.pinchEveryMs);
          inst.pinchMs = 1000;
          a.play('Pinch', { fade: 0.2, restart: true });
        } else {
          a.play('Idle', { fade: 0.25 });
        }
      }
    }
    a.update(dtMs);

    // ── 顯示 ──
    inst.root.visible = inst.vis !== 'hidden';
    let s = 1;
    if (inst.vis === 'dead' && inst.deadMs > cfg.deadLingerMs) s = Math.max(0.001, 1 - (inst.deadMs - cfg.deadLingerMs) / 350);
    inst.root.scale.setScalar(s);
  }

  const _p0 = new Vector3(), _p1 = new Vector3();
  function trailPoint(gx0, gy0, gx1, gy1, alpha) {
    groundAt(ctx.world, gx0, gy0, _p0);
    ctx.world.gridToWorld(gx1, gy1, _p1);
    return { x: _p0.x, y: _p0.y, z: _p0.z, dx: _p1.x - _p0.x, dz: _p1.z - _p0.z, alpha };
  }

  function collectFootprints(trails, frame) {
    const pts = [];
    if (trails) {
      for (const key in trails) {
        const arr = trails[key];
        for (let i = 1; i < arr.length; i++) {
          const p0 = arr[i - 1], p1 = arr[i];
          if (p0.gx === undefined || p1.gx === undefined) continue;   // v1.1 點同時帶螢幕 x/y 與 gx/gy；只用格座標
          const al = footprintAlpha(frame - p0.born);
          if (al > 0) pts.push(trailPoint(p0.gx, p0.gy, p1.gx, p1.gy, al));
        }
      }
    } else {
      for (const [, arr] of selfTrails) {
        while (arr.length && clockMs - arr[0].t > cfg.selfTrailLifeMs) arr.shift();
        for (let i = 1; i < arr.length; i++) {
          const ageFrames = ((clockMs - arr[i - 1].t) / 1000) * 60;
          pts.push(trailPoint(arr[i - 1].gx, arr[i - 1].gy, arr[i].gx, arr[i].gy,
            footprintAlpha(ageFrames, (cfg.selfTrailLifeMs / 1000) * 60)));
        }
      }
    }
    footprints.set(pts);
  }

  /**
   * state = { crabs, crabTrails?, crabFootprintFrame? }（v1.1 同名欄位；crabs 為 null/空 → 無螃蟹）。
   * 沒有 crabTrails 時 View 依 v1.1 規則自行記錄足跡。
   */
  function sync(state, dtMs) {
    if (!animations) return;
    const crabs = state?.crabs ?? null;
    clockMs += dtMs;
    if (crabs !== builtFor || (crabs && crabs.length !== insts.length)) {
      if (!rebuild(crabs)) return;
    }
    if (!crabs) { footprints.set([]); burrows.set([]); return; }
    const holes = [];
    for (let i = 0; i < crabs.length; i++) {
      updateOne(insts[i], crabs[i], i, Math.min(dtMs, 100));
      const cs = crabs[i];
      groundAt(ctx.world, cs.bx, cs.by, _b);
      holes.push({ x: _b.x, y: _b.y, z: _b.z, rot: insts[i].burrowRot, scale: isCannibal(cs) ? 1.25 : 1 });
    }
    burrows.set(holes);
    collectFootprints(state.crabTrails, state.crabFootprintFrame ?? 0);
  }

  return {
    object3d,
    sync,
    ready,
    /** 測試台：所有螃蟹強制播放某動作（null 取消） */
    playAction(name, opts = {}) {
      override = name ? { name, fade: 0.2, ...opts } : null;
      if (name) for (const i of insts) { i.vis = 'out'; i.root.visible = true; i.anim.play(name, { ...override, restart: true }); }
    },
    scrubAction(name, t01) { override = name ? { name, scrub: t01 } : null; },
    get actions() { return animations ? animations.map((a) => a.name) : []; },
    get currentAction() { return insts[0] ? insts[0].anim.currentName : null; },
    /** 測試／除錯：每隻螃蟹的視覺狀態 */
    instances: () => insts.map((i) => ({ vis: i.vis, action: i.anim.currentName, cannibal: i.meshC?.visible ?? false })),
    get footprintCount() { return footprints.count; },
    dispose() {
      for (const i of insts) i.anim.dispose();
      insts = [];
      pool.length = 0;
      burrows.dispose();
      footprints.dispose();
      object3d.removeFromParent();
    },
  };
}

export { DECAL_CONFIG };
