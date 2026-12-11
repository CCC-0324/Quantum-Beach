// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/SeagullView.js — M7a 海鷗 View
// ───────────────────────────────────────────────────────────────────────────
// 讀 v1.1 的 `seagull` 物件（§14；null = 不在場上）：依 state 切換動作（crossfade）、
// 插值位置／朝向、依 altitude 決定高度並傾斜轉彎、地面陰影隨高度縮小變淡、
// 嘴上 socket_beak 掛叼著的螃蟹／魚／椰子纖維、死亡時羽毛散開。
// state 契約與動作對照見 docs/modules/m7a-rigged-animals.md。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Group, Mesh, SphereGeometry, ConeGeometry, CylinderGeometry, PlaneGeometry, Vector3, Color, MathUtils,
} from 'three';
import { v1ElevPxToUnits } from '../../core/units.js';
import {
  AnimController, createBlobShadow, damp, dampAngle, followPos, gridAngleToYaw, groundAt, loadAnimal,
  makeRadialTexture, makeRandom, wrapAngle,
} from './common.js';

export const SEAGULL_MODEL = 'assets/models/seagull.glb';
/** 輪廓色（同色相深色；ART_DIRECTION §4） */
export const SEAGULL_OUTLINES = { Feather: '#46505c', Beak: '#7a3f12' };

export const SEAGULL_CONFIG = {
  flyHeight: v1ElevPxToUnits(75),   // altitude = 1 的離地高度（v1.1 飛行高度 75px ≈ 2.18u）
  shadowRadius: 0.3,
  shadowOpacity: [0.34, 0.07],      // altitude 0 → 1
  shadowScale: [1.0, 0.42],
  landAnimBelow: 0.35,              // landing 中 altitude 低於此值才播 Land（觸地前張翼減速）
  walkSpeed: 0.15,                  // 地面移動速度（u/s）超過 → Walk
  deadLingerMs: 1600,               // seagull 變成 null 後屍體停留時間
};
const ONE_SHOTS = ['Land', 'TakeOff', 'Dead_Fall'];
const PERCHED = new Set(['perching', 'nest_pickup', 'nest_drop', 'nest_smoke', 'nest_crouch', 'nest_sweep']);
const CARRY = new Set(['flying_out_with_crab', 'flying_out_with_fish', 'nest_carry']);
const GROUND_MOVERS = new Set(['nest_to_fiber', 'nest_to_sweep', 'nest_to_smoke', 'nest_to_nest']);

/**
 * v1.1 狀態 → 動作（純函式；測試台與文件共用）。
 * mem：View 自己保留的少量記憶 { takeoffFromGround, groundSpeed, timeMs, phaseMs }。
 * @returns {{ name: string, fade?: number, timeScale?: number }}
 */
export function seagullActionFor(sg, mem = {}) {
  const s = sg.state;
  const alt = sg.altitude || 0;
  const cfg = SEAGULL_CONFIG;
  if (s === 'dead') return { name: 'Dead_Fall', fade: 0.1 };
  if (PERCHED.has(s)) return mem.groundSpeed > cfg.walkSpeed ? { name: 'Walk' } : { name: 'Perch_Idle', fade: 0.3 };
  if (s === 'landing') return alt < cfg.landAnimBelow ? { name: 'Land', fade: 0.2 } : { name: 'Fly_Glide', fade: 0.4 };
  if (s === 'taking_off' || s === 'nest_flee') {
    if (mem.takeoffFromGround && alt < 0.55) return { name: 'TakeOff', fade: 0.12 };
    return { name: 'Fly_Flap', timeScale: sg.scaredSpeed ? 1.5 : 1.0 };
  }
  if (s === 'hunting' || s === 'fishing_dive') return { name: 'Dive', fade: 0.15 };
  if (CARRY.has(s)) return { name: 'Carry', timeScale: s === 'nest_carry' ? 1.2 : 1.35 };
  if (GROUND_MOVERS.has(s) && alt < 0.05) return mem.groundSpeed > cfg.walkSpeed ? { name: 'Walk' } : { name: 'Perch_Idle' };
  if (s === 'circling' || s === 'nest_circle') {
    // 盤旋：以滑翔為主，每 ~5.2 秒拍 1.3 秒翅膀
    const cyc = (((mem.timeMs || 0) + (mem.phaseMs || 0)) / 1000) % 5.2;
    return cyc < 1.3 ? { name: 'Fly_Flap', fade: 0.35 } : { name: 'Fly_Glide', fade: 0.45 };
  }
  return { name: 'Fly_Flap', timeScale: sg.scaredSpeed ? 1.5 : 1.0 };   // flying_in / flying_out / 其他飛行
}

/**
 * @param {any} ctx ViewContext
 * @returns {import('../../core/view.js').View & { ready: Promise<void>, playAction(name: string|null, o?: any): void,
 *   actions: string[], currentAction: string|null, getSocket(): any }}
 */
export function createSeagullView(ctx) {
  const cfg = SEAGULL_CONFIG;
  const rand = makeRandom(1407);
  const object3d = new Group();
  object3d.name = 'M7a_Seagull';
  const body = new Group();            // 移動／轉向的是子節點（根節點留在原點）
  body.name = 'SeagullBody';
  body.visible = false;
  object3d.add(body);
  const blobTex = makeRadialTexture();
  const blob = createBlobShadow(ctx, cfg.shadowRadius, blobTex);
  object3d.add(blob.mesh);

  // 叼著的道具與羽毛（小零件：不畫輪廓）
  const geos = [];
  const own = (g) => { geos.push(g); return g; };
  const featherGeo = own(new PlaneGeometry(0.07, 0.025));
  const featherMats = ['#f2f0ea', '#e4e7e9', '#c9d0d6', '#9aa7b3'].map((c) => ctx.materials.toon({
    color: c, side: 'double', outline: false, name: 'm7aFeather',
  }));
  const props = { crab: null, crabAnim: null, fish: null, fishBody: null, fishHue: null, fiber: null };
  const feathers = [];

  let model = null, anim = null, socket = null;
  const pos = new Vector3(), target = new Vector3(), lastPos = new Vector3(), ground = new Vector3();
  const mem = { prevState: null, takeoffFromGround: false, groundSpeed: 0, timeMs: 0, phaseMs: rand() * 5000 };
  let yaw = 0, bank = 0, baseY = 0, hasPose = false, override = null, lastRef = null;
  let dead = null;                      // { vy, groundY, lingerMs }

  const ready = (async () => {
    const inst = await loadAnimal(ctx, SEAGULL_MODEL, SEAGULL_OUTLINES);
    model = inst.scene;
    model.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });   // 用地面陰影斑表現高度
    body.add(model);
    anim = new AnimController(model, inst.animations, { oneShots: ONE_SHOTS });
    socket = model.getObjectByName('socket_beak');
    props.fish = makeFish();
    props.fiber = makeFiber();
    socket.add(props.fish, props.fiber);
    // 叼著的螃蟹：重用 crab.glb（縮小、播 Flee 當掙扎）
    const crab = await loadAnimal(ctx, 'assets/models/crab.glb', { Shell: '#5a1c0e' });
    const cm = crab.scene;
    cm.scale.setScalar(0.62);
    cm.rotation.set(-1.25, Math.PI, 0);
    cm.position.set(0, -0.05, 0);
    cm.traverse((o) => { if (o.name === 'Crab_Cannibal_Mesh') o.visible = false; if (o.isMesh) o.castShadow = false; });
    props.crab = cm;
    props.crabAnim = new AnimController(cm, crab.animations);
    props.crabAnim.play('Flee', { fade: 0, timeScale: 0.6 });
    socket.add(cm);
    hideProps();
  })();

  function makeFish() {
    const g = new Group();
    g.name = 'CarryFish';
    const b = new Mesh(own(new SphereGeometry(1, 12, 8)), ctx.materials.toon({ color: '#2f8fb0', name: 'm7aFish' }));
    b.scale.set(0.035, 0.03, 0.09);
    const tail = new Mesh(own(new ConeGeometry(0.035, 0.06, 4)), ctx.materials.toon({ color: '#5fb3cc', outline: false, name: 'm7aFishTail' }));
    tail.rotation.x = Math.PI / 2;
    tail.position.z = -0.11;
    tail.scale.set(1, 1, 0.25);
    g.add(b, tail);
    props.fishBody = b;
    g.rotation.x = 1.25;               // 頭被叼住、身體下垂
    g.position.set(0, -0.06, 0.01);
    return g;
  }

  function makeFiber() {
    const g = new Group();
    g.name = 'CarryFiber';
    const geo = own(new CylinderGeometry(0.004, 0.004, 0.09, 4));
    const cols = ['#7a4b1e', '#96643a', '#5f3a16', '#af824b'];
    for (let i = 0; i < 9; i++) {
      const m = new Mesh(geo, ctx.materials.toon({ color: cols[i % 4], outline: false, name: 'm7aFiber' }));
      const a = (i / 9) * Math.PI * 2 + i * 1.3;
      m.position.set(Math.cos(a) * 0.02, -0.03, Math.sin(a) * 0.02);
      m.rotation.set(Math.sin(a) * 0.9, 0, Math.cos(a) * 0.9);
      g.add(m);
    }
    g.position.set(0, -0.02, 0);
    return g;
  }

  function hideProps() {
    for (const k of ['crab', 'fish', 'fiber']) if (props[k]) props[k].visible = false;
  }

  function spawnFeathers() {
    for (let i = 0; i < 8; i++) {
      const m = new Mesh(featherGeo, featherMats[i % 4]);
      m.castShadow = false;
      m.position.copy(pos).add(new Vector3(0, 0.2, 0));
      const a = rand() * Math.PI * 2;
      m.userData = {
        v: new Vector3(Math.cos(a) * 0.8, 1.2 + rand(), Math.sin(a) * 0.8),
        spin: new Vector3(rand() * 6, rand() * 6, rand() * 6), life: 1.1 + rand() * 0.5,
      };
      object3d.add(m);
      feathers.push(m);
    }
  }

  function updateFeathers(dt) {
    for (let i = feathers.length - 1; i >= 0; i--) {
      const f = feathers[i];
      const u = f.userData;
      u.life -= dt;
      u.v.y -= 2.2 * dt;
      u.v.multiplyScalar(Math.exp(-1.8 * dt));
      f.position.addScaledVector(u.v, dt);
      f.rotation.x += u.spin.x * dt;
      f.rotation.y += u.spin.y * dt;
      f.scale.setScalar(Math.max(0.001, Math.min(1, u.life / 0.4)));   // 以縮小代替淡出（toon 不透明）
      if (u.life <= 0) { f.removeFromParent(); feathers.splice(i, 1); }
    }
  }

  function setShadow(groundY, hasGround) {
    if (!hasGround) { blob.hide(); return; }
    const k = MathUtils.clamp((pos.y - groundY) / cfg.flyHeight, 0, 1);
    blob.set(pos.x, groundY, pos.z, MathUtils.lerp(cfg.shadowScale[0], cfg.shadowScale[1], k),
      MathUtils.lerp(cfg.shadowOpacity[0], cfg.shadowOpacity[1], k));
  }

  function stepDeadFall(dt) {
    // 從當時高度以重力落到地面（Dead_Fall 動作本身處理側翻）
    if (pos.y > dead.groundY + 1e-3) {
      dead.vy -= 9.0 * dt;
      pos.y = Math.max(dead.groundY, pos.y + dead.vy * dt);
    }
    body.position.copy(pos);
    bank = damp(bank, 0, 6, dt);
    body.rotation.set(0, yaw, bank, 'YXZ');
    setShadow(dead.groundY, dead.hasGround);
  }

  /**
   * @param {object|null} sg  v1.1 seagull
   * @param {number} dtMs
   */
  function sync(sg, dtMs) {
    const dt = Math.min(dtMs, 100) / 1000;
    updateFeathers(dt);
    if (!model) return;
    mem.timeMs += dtMs;
    if (props.crab && props.crab.visible) props.crabAnim.update(dtMs);

    if (!sg) {
      // 被移除：剛死亡的話屍體停留一下再縮小消失
      if (dead && dead.lingerMs > 0) {
        dead.lingerMs -= dtMs;
        stepDeadFall(dt);
        model.scale.setScalar(Math.max(0.001, Math.min(1, dead.lingerMs / 300)));
        anim.update(dtMs);
        if (dead.lingerMs <= 0) { body.visible = false; blob.hide(); dead = null; model.scale.setScalar(1); }
      } else {
        body.visible = false;
        blob.hide();
      }
      hasPose = false;
      mem.prevState = null;
      lastRef = null;
      return;
    }
    if (sg !== lastRef) { hasPose = false; lastRef = sg; }
    body.visible = true;
    model.scale.setScalar(1);

    // ── 位置：地表（水格＝水面）＋ altitude × 飛行高度 ──
    const alt = sg.altitude || 0;
    const hasGround = groundAt(ctx.world, sg.gx, sg.gy, ground);
    // 飛越不同高度的地形時底線平滑過渡（站立時直接貼地）
    baseY = hasPose ? damp(baseY, ground.y, alt > 0.1 ? 4 : 30, dt) : ground.y;
    target.set(ground.x, baseY + alt * cfg.flyHeight + (sg.state === 'nest_crouch' ? -0.05 : 0), ground.z);

    if (sg.state === 'dead') {
      if (!dead) {
        dead = { vy: 0, lingerMs: cfg.deadLingerMs, groundY: ground.y, hasGround };
        if (!hasPose) pos.copy(target);
        spawnFeathers();
        hideProps();
      }
      stepDeadFall(dt);
    } else {
      dead = null;
      if (!hasPose) { pos.copy(target); lastPos.copy(target); }
      followPos(pos, target, 18, dt);
    }

    const moved = Math.hypot(pos.x - lastPos.x, pos.z - lastPos.z);
    mem.groundSpeed = damp(mem.groundSpeed, dt > 0 ? moved / dt : 0, 8, dt);
    lastPos.copy(pos);

    // ── 朝向：flightAngle（格座標角度）；站著時沿用最後的朝向 ──
    const perched = PERCHED.has(sg.state);
    let targetYaw = yaw;
    if (!perched && sg.state !== 'dead' && sg.flightAngle !== undefined) targetYaw = gridAngleToYaw(sg.flightAngle);
    else if (!hasPose) targetYaw = gridAngleToYaw(sg.landFacingRight === false ? Math.PI * 0.75 : -Math.PI * 0.25);
    if (sg.state !== 'dead') {
      const prevYaw = yaw;
      yaw = hasPose ? dampAngle(yaw, targetYaw, 7, dt) : targetYaw;
      const yawRate = dt > 0 ? wrapAngle(yaw - prevYaw) / dt : 0;
      const bankTarget = alt > 0.2 && !perched ? MathUtils.clamp(-yawRate * 0.45, -0.55, 0.55) : 0;
      bank = damp(bank, bankTarget, 5, dt);
      body.position.copy(pos);
      body.rotation.set(0, yaw, bank, 'YXZ');
    }
    hasPose = true;

    // ── 動作 ──
    if (mem.prevState !== sg.state) {
      if (sg.state === 'taking_off' || sg.state === 'nest_flee') mem.takeoffFromGround = alt < 0.15;
      mem.prevState = sg.state;
    }
    if (override?.scrub !== undefined) {
      anim.scrub(override.name, override.scrub, { fade: 0 });
    } else if (override) {
      anim.play(override.name, { fade: override.fade, timeScale: override.timeScale ?? 1 });
    } else {
      const a = seagullActionFor(sg, mem);
      const restart = a.name === 'TakeOff' && anim.currentName !== 'TakeOff';
      anim.play(a.name, { fade: a.fade ?? 0.25, timeScale: a.timeScale ?? 1, restart });
    }
    anim.update(dtMs);

    // ── 叼著的東西 ──
    props.fish.visible = !!sg.carryingFish && sg.state === 'flying_out_with_fish';
    if (props.fish.visible && sg.carryingFish.hue !== undefined && sg.carryingFish.hue !== props.fishHue) {
      props.fishHue = sg.carryingFish.hue;
      const c = new Color().setHSL(props.fishHue / 360, 0.7, 0.45);
      props.fishBody.material = ctx.materials.toon({ color: '#' + c.getHexString(), name: 'm7aFish' });
    }
    if (props.crab) props.crab.visible = !!sg.carryingCrab && sg.state === 'flying_out_with_crab';
    props.fiber.visible = !!sg.carryingFiber;

    if (sg.state !== 'dead') setShadow(baseY, hasGround);
  }

  return {
    object3d,
    sync,
    ready,
    /** 測試台：強制播放某動作（null 取消，回到依 state 決定）。 */
    playAction(name, opts = {}) {
      override = name ? { name, fade: 0.25, ...opts } : null;
      if (anim && name) anim.play(name, { ...override, restart: true });
    },
    /** 測試台：停在某動作的某個時間點（0..1），截圖用 */
    scrubAction(name, t01) { override = name ? { name, scrub: t01 } : null; },
    get actions() { return anim ? anim.names : []; },
    get currentAction() { return anim ? anim.currentName : null; },
    /** 嘴部插槽（主程式可掛其他道具） */
    getSocket() { return socket; },
    dispose() {
      if (anim) anim.dispose();
      if (props.crabAnim) props.crabAnim.dispose();
      for (const f of feathers) f.removeFromParent();
      feathers.length = 0;
      for (const g of geos) g.dispose();
      blob.dispose();
      blobTex.dispose();
      object3d.removeFromParent();
    },
  };
}
