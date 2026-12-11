// M7a 螃蟹 View：讀 v1.1 的 `crabs` 陣列（§17.5）＋足跡 `crabTrails`/`crabFootprintFrame`。
// 每隻螃蟹：洞口 decal、側行走路、探頭停格、躲回洞、被打死（屍體停留後縮小）、被海鷗抓走（立即消失）、食人蟹變種。
import * as THREE from 'three';
import {
  AnimController, followPos, instantiate, loadGLTF, makeBlobShadow, resolveCtx, setBlob, dampAngle, wrapAngle,
} from './common.js';
import { DECAL_CONFIG, FootprintLayer, createBurrowDecal, footprintAlpha } from './crabDecals.js';

export const CRAB_CONFIG = {
  file: 'crab.glb',
  outline: 0.0025,
  cannibalScale: 1.6,       // 食人蟹：同一骨架、第二個 mesh，再整體放大
  peekHold: 0.32,           // Burrow_Out 播到此進度停住（只露眼睛）＝ v1.1 peeking
  deadLinger: 2.2,          // 被打死後屍體停留秒數（之後 0.35 秒縮小消失）
  walkRef: 0.84,            // v1.1 CRAB_SPEED_NORMAL 0.014 格/幀 × 60 ≈ 0.84 u/s → Walk_Side timeScale 1
  pinchEvery: [3.5, 7.0],   // 原地停留時偶爾揮螯的間隔（秒）
  selfTrailStep: 0.18,      // 未提供 crabTrails 時，自行記錄足跡的間距（格）
  selfTrailLife: 30,        // 秒
};
const ONE_SHOTS = ['Burrow_In', 'Burrow_Out', 'Dead'];

export function isCannibal(cs) { return !!(cs && (cs.cannibal || cs.variant === 'cannibal')); }

export function createCrabsView(ctxIn) {
  const c = resolveCtx(ctxIn);
  const cfg = CRAB_CONFIG;
  const group = new THREE.Group();
  group.name = 'M7a_Crabs';
  c.scene.add(group);
  const footprints = new FootprintLayer();
  group.add(footprints.mesh);

  let gltf = null;
  let list = null;              // 上一次的 crabs 陣列（換圖時陣列物件會換掉 → 重建）
  let insts = [];
  const selfTrails = new Map(); // 未提供 crabTrails 時的自產足跡
  let clock = 0;
  let override = null;

  const ready = loadGLTF(c, cfg.file).then((g) => { gltf = g; });

  function makeInstance(cs) {
    const model = instantiate(c, gltf, { outlineWidth: cfg.outline });
    const meshN = model.getObjectByName('Crab_Mesh');
    const meshC = model.getObjectByName('Crab_Cannibal_Mesh');
    const root = new THREE.Group();
    root.add(model);
    group.add(root);
    const burrow = createBurrowDecal();
    group.add(burrow);
    const blob = makeBlobShadow(0.14, 0);
    group.add(blob);
    const inst = {
      cs, root, model, meshN, meshC, burrow, blob,
      anim: new AnimController(model, gltf.animations, { oneShots: ONE_SHOTS }),
      pos: new THREE.Vector3(), lastPos: new THREE.Vector3(), yaw: Math.random() * Math.PI * 2,
      vis: 'hidden', prevState: null, deadT: 0, idleT: 0, nextPinch: rand(cfg.pinchEvery), pinchT: 0, walkDir: 1,
      speed: 0, init: false, lastTrail: null,
    };
    root.visible = false;
    return inst;
  }

  function removeInstance(inst) {
    group.remove(inst.root, inst.burrow, inst.blob);
    inst.anim.dispose();
  }

  function rebuild(crabs) {
    for (const i of insts) removeInstance(i);
    insts = (crabs || []).map(makeInstance);
    list = crabs;
    selfTrails.clear();
  }

  function setVariant(inst, cannibal) {
    if (inst.meshN) inst.meshN.visible = !cannibal;
    if (inst.meshC) inst.meshC.visible = cannibal;
    inst.model.scale.setScalar(cannibal ? cfg.cannibalScale : 1);
  }

  const _t = new THREE.Vector3();
  const _b = new THREE.Vector3();

  function updateOne(inst, cs, idx, dt) {
    const st = cs.state;
    c.gridToWorld(cs.gx, cs.gy, _t);
    _t.y = c.groundHeight(cs.gx, cs.gy);
    c.gridToWorld(cs.bx, cs.by, _b);
    _b.y = c.groundHeight(cs.bx, cs.by);
    inst.burrow.position.set(_b.x, _b.y + 0.003, _b.z);
    setVariant(inst, isCannibal(cs));
    if (!inst.init) { inst.pos.copy(st === 'hidden' ? _b : _t); inst.lastPos.copy(inst.pos); inst.init = true; }

    // ── 狀態轉換 → 視覺狀態 ──
    if (inst.prevState !== st) {
      const prev = inst.prevState;
      if (st === 'hidden') {
        if (prev === null) inst.vis = 'hidden';
        else if (cs._captured) inst.vis = 'hidden';                         // 被海鷗叼走：立即消失
        else if (cs.captureCooldown > 0) {                                  // killCrab：原地死亡
          inst.vis = 'dead'; inst.deadT = 0;
          inst.anim.play('Dead', { fade: 0.08, restart: true });
        } else {                                                            // 逃回洞口 → 鑽進去
          inst.vis = 'burrowing';
          inst.anim.play('Burrow_In', { fade: 0.12, timeScale: 1.7, restart: true });
        }
      } else if (st === 'peeking') {
        inst.vis = 'emerging';
        inst.pos.copy(_b);
        inst.anim.play('Burrow_Out', { fade: 0, restart: true });
      } else if (st === 'lookout' && inst.vis === 'emerging') {
        if (inst.anim.current) inst.anim.current.paused = false;            // 從探頭繼續爬出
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

    // ── 足跡（未提供 crabTrails 時自行記錄；規則同 v1.1：wander 中每 0.18 格一點） ──
    if (st === 'wander' && inst.vis === 'out') {
      const lt = inst.lastTrail;
      if (!lt || Math.abs(cs.gx - lt.gx) + Math.abs(cs.gy - lt.gy) > cfg.selfTrailStep) {
        const arr = selfTrails.get(idx) || [];
        arr.push({ gx: cs.gx, gy: cs.gy, t: clock });
        selfTrails.set(idx, arr);
        inst.lastTrail = { gx: cs.gx, gy: cs.gy };
      }
    }

    // ── 動作 ──
    const a = inst.anim;
    if (override) {
      inst.vis = 'out';
      a.play(override.name, { fade: override.fade, timeScale: override.timeScale ?? 1 });
    } else if (inst.vis === 'emerging') {
      if (st === 'peeking' && a.current && a.progress() >= cfg.peekHold) a.current.paused = true;
      if (a.finished()) inst.vis = 'out';
    } else if (inst.vis === 'burrowing') {
      if (a.finished()) inst.vis = 'hidden';
    } else if (inst.vis === 'dead') {
      inst.deadT += dt;
      if (inst.deadT > cfg.deadLinger + 0.35) inst.vis = 'hidden';
    } else if (inst.vis === 'out') {
      if (st === 'flee') {
        a.play('Flee', { fade: 0.12, timeScale: 1.3 * inst.walkDir });
      } else if (inst.speed > 0.08) {
        inst.idleT = 0;
        a.play('Walk_Side', { fade: 0.15, timeScale: THREE.MathUtils.clamp(inst.speed / cfg.walkRef, 0.6, 2.5) * inst.walkDir });
      } else {
        inst.idleT += dt;
        if (inst.pinchT > 0) {
          inst.pinchT -= dt;
          a.play('Pinch', { fade: 0.2 });
        } else if (inst.idleT > inst.nextPinch) {
          inst.idleT = 0;
          inst.nextPinch = rand(cfg.pinchEvery);
          inst.pinchT = 1.0;
          a.play('Pinch', { fade: 0.2, restart: true });
        } else {
          a.play('Idle', { fade: 0.25 });
        }
      }
    }
    a.update(dt);

    // ── 顯示／陰影 ──
    const visible = inst.vis !== 'hidden';
    inst.root.visible = visible;
    let s = 1;
    if (inst.vis === 'dead' && inst.deadT > cfg.deadLinger) s = Math.max(0.001, 1 - (inst.deadT - cfg.deadLinger) / 0.35);
    inst.root.scale.setScalar(s);
    const under = inst.vis === 'emerging' || inst.vis === 'burrowing';
    const k = isCannibal(cs) ? cfg.cannibalScale : 1;
    setBlob(inst.blob, inst.pos.x, inst.pos.y, inst.pos.z, k * s, visible && !under ? 0.28 : 0);
  }

  function collectFootprints(trails, frame) {
    const pts = [];
    if (trails) {
      for (const key in trails) {
        const arr = trails[key];
        for (let i = 1; i < arr.length; i++) {
          const p0 = arr[i - 1], p1 = arr[i];
          if (p0.gx === undefined || p1.gx === undefined) continue;   // v1.1 點同時帶螢幕 x/y 與格座標 gx/gy；只用格座標
          const al = footprintAlpha(frame - p0.born);
          if (al <= 0) continue;
          pts.push(trailPoint(p0.gx, p0.gy, p1.gx, p1.gy, al));
        }
      }
    } else {
      for (const [, arr] of selfTrails) {
        while (arr.length && clock - arr[0].t > cfg.selfTrailLife) arr.shift();
        for (let i = 1; i < arr.length; i++) {
          const age = (clock - arr[i - 1].t) * 60;
          pts.push(trailPoint(arr[i - 1].gx, arr[i - 1].gy, arr[i].gx, arr[i].gy,
            footprintAlpha(age, cfg.selfTrailLife * 60)));
        }
      }
    }
    footprints.set(pts);
  }

  const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3();
  function trailPoint(gx0, gy0, gx1, gy1, alpha) {
    c.gridToWorld(gx0, gy0, _p0);
    c.gridToWorld(gx1, gy1, _p1);
    return { x: _p0.x, y: c.groundHeight(gx0, gy0), z: _p0.z, dx: _p1.x - _p0.x, dz: _p1.z - _p0.z, alpha };
  }

  /**
   * crabs：v1.1 crabs 陣列；opts.trails = crabTrails、opts.footprintFrame = crabFootprintFrame（可省略 → 自產足跡）。
   */
  function update(crabs, dt, now, opts = {}) {
    if (!gltf) return;
    clock += dt;
    if (crabs !== list || (crabs && crabs.length !== insts.length)) rebuild(crabs);
    if (!crabs) { footprints.set([]); return; }
    for (let i = 0; i < crabs.length; i++) updateOne(insts[i], crabs[i], i, dt);
    collectFootprints(opts.trails, opts.footprintFrame ?? 0);
  }

  return {
    kind: 'crabs',
    object3d: group,
    ready,
    update,
    playAction(name, opts = {}) {
      override = name ? { name, fade: 0.2, restart: true, ...opts } : null;
      if (name) for (const i of insts) { i.vis = 'out'; i.anim.play(name, override); }
    },
    get actions() { return gltf ? gltf.animations.map((a) => a.name) : []; },
    get currentAction() { return insts[0] ? insts[0].anim.currentName : null; },
    instances: () => insts,
    dispose() { for (const i of insts) removeInstance(i); c.scene.remove(group); },
  };
}

function rand([a, b]) { return a + Math.random() * (b - a); }
export { DECAL_CONFIG };
