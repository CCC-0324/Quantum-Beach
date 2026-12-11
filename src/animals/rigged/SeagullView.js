// M7a 海鷗 View：讀 v1.1 的 `seagull` 物件（§14），切換動作、插值位置／朝向、地面陰影隨高度縮小變淡、
// 嘴上插槽 socket_beak 掛螃蟹／魚／椰子纖維。state 契約見 docs/modules/m7a-rigged-animals.md。
import * as THREE from 'three';
import {
  AnimController, damp, dampAngle, followPos, gridAngleToYaw, instantiate, loadGLTF, makeBlobShadow,
  resolveCtx, setBlob, wrapAngle,
} from './common.js';

export const SEAGULL_CONFIG = {
  file: 'seagull.glb',
  flyHeight: 2.6,          // altitude=1 的離地高度（v1.1 75px ≈ 2.6u）
  outline: 0.0045,
  shadowRadius: 0.32,
  shadowOpacity: [0.34, 0.07],   // altitude 0 → 1
  shadowScale: [1.0, 0.45],
  landAnimBelow: 0.35,     // landing 狀態下 altitude 低於此值才播 Land（觸地前張翼減速）
  walkSpeed: 0.15,         // 地面移動速度（u/s）超過此值 → Walk
  deadLinger: 1.6,         // 被移除（seagull=null）後屍體停留秒數
};
const ONE_SHOTS = ['Land', 'TakeOff', 'Dead_Fall'];
const PERCHED = new Set(['perching', 'nest_pickup', 'nest_drop', 'nest_smoke', 'nest_crouch', 'nest_sweep']);
const CARRY = new Set(['flying_out_with_crab', 'flying_out_with_fish', 'nest_carry']);
const GROUND_MOVERS = new Set(['nest_to_fiber', 'nest_to_sweep', 'nest_to_smoke', 'nest_to_nest']);

/**
 * v1.1 狀態 → 動作名稱（純函式，測試台與文件共用）。
 * mem：view 自己保留的少量記憶（上一個狀態、起飛起點高度、地面速度）。
 */
export function seagullActionFor(sg, mem = {}) {
  const s = sg.state;
  const alt = sg.altitude || 0;
  if (s === 'dead') return { name: 'Dead_Fall', fade: 0.1 };
  if (PERCHED.has(s)) return mem.groundSpeed > SEAGULL_CONFIG.walkSpeed ? { name: 'Walk' } : { name: 'Perch_Idle', fade: 0.3 };
  if (s === 'landing') return alt < SEAGULL_CONFIG.landAnimBelow ? { name: 'Land', fade: 0.2 } : { name: 'Fly_Glide', fade: 0.4 };
  if (s === 'taking_off' || s === 'nest_flee') {
    if (mem.takeoffFromGround && alt < 0.55) return { name: 'TakeOff', fade: 0.12 };
    return { name: 'Fly_Flap', timeScale: sg.scaredSpeed ? 1.5 : 1.0 };
  }
  if (s === 'hunting' || s === 'fishing_dive') return { name: 'Dive', fade: 0.15 };
  if (CARRY.has(s)) return { name: 'Carry', timeScale: s === 'nest_carry' ? 1.2 : 1.35 };
  if (GROUND_MOVERS.has(s) && alt < 0.05) return mem.groundSpeed > SEAGULL_CONFIG.walkSpeed ? { name: 'Walk' } : { name: 'Perch_Idle' };
  if (s === 'circling' || s === 'nest_circle') {
    // 盤旋：滑翔為主、每 ~5 秒拍幾下翅膀
    const cyc = ((mem.time || 0) + (mem.phase || 0)) % 5.2;
    return cyc < 1.3 ? { name: 'Fly_Flap', fade: 0.35 } : { name: 'Fly_Glide', fade: 0.45 };
  }
  return { name: 'Fly_Flap', timeScale: sg.scaredSpeed ? 1.5 : 1.0 };   // flying_in / flying_out / 其他飛行
}

export function createSeagullView(ctxIn) {
  const c = resolveCtx(ctxIn);
  const cfg = SEAGULL_CONFIG;
  const group = new THREE.Group();
  group.name = 'M7a_Seagull';
  c.scene.add(group);
  const blob = makeBlobShadow(cfg.shadowRadius, 0);
  c.scene.add(blob);

  let model = null, anim = null, socket = null;
  const props = { crab: null, fish: null, fiber: null };
  const pos = new THREE.Vector3();
  const target = new THREE.Vector3();
  const lastPos = new THREE.Vector3();
  const mem = { prevState: null, takeoffFromGround: false, groundSpeed: 0, time: 0, phase: Math.random() * 5 };
  let yaw = 0, bank = 0, hasPose = false, override = null;
  let dead = null;        // { t, vy, linger }
  const feathers = [];

  const ready = (async () => {
    const gltf = await loadGLTF(c, cfg.file);
    model = instantiate(c, gltf, { outlineWidth: cfg.outline });
    group.add(model);
    anim = new AnimController(model, gltf.animations, { oneShots: ONE_SHOTS });
    socket = model.getObjectByName('socket_beak');
    props.fish = makeFish();
    props.fiber = makeFiber();
    socket.add(props.fish, props.fiber);
    // 叼著的螃蟹：重用 crab.glb（縮小、掙扎的 Flee 動作）
    try {
      const crab = await loadGLTF(c, 'crab.glb');
      const cm = instantiate(c, crab, { outlineWidth: 0.0025 });
      cm.scale.setScalar(0.62);
      cm.rotation.set(-1.25, Math.PI, 0);
      cm.position.set(0, -0.05, 0.0);
      cm.traverse((o) => { if (o.name === 'Crab_Cannibal_Mesh') o.visible = false; });
      const ca = new AnimController(cm, crab.animations);
      ca.play('Flee', { fade: 0, timeScale: 0.6 });
      props.crab = cm;
      props.crabAnim = ca;
      socket.add(cm);
    } catch (e) { console.warn('[M7a] crab prop unavailable', e); }
    hideProps();
    group.visible = false;
  })();

  function hideProps() {
    for (const k of ['crab', 'fish', 'fiber']) if (props[k]) props[k].visible = false;
  }

  function spawnFeathers() {
    const geo = new THREE.PlaneGeometry(0.07, 0.025);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshToonMaterial({
        color: ['#f6f7f8', '#e9edf0', '#cfd6dc', '#a3b0bd'][i % 4], side: THREE.DoubleSide,
        gradientMap: c.toon.gradientMap, transparent: true,
      }));
      m.position.copy(pos).add(new THREE.Vector3(0, 0.2, 0));
      const a = Math.random() * Math.PI * 2;
      m.userData.v = new THREE.Vector3(Math.cos(a) * 0.8, 1.2 + Math.random(), Math.sin(a) * 0.8);
      m.userData.spin = new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      m.userData.life = 1.1 + Math.random() * 0.5;
      c.scene.add(m);
      feathers.push(m);
    }
  }

  function updateFeathers(dt) {
    for (let i = feathers.length - 1; i >= 0; i--) {
      const f = feathers[i];
      f.userData.life -= dt;
      f.userData.v.y -= 2.2 * dt;
      f.userData.v.multiplyScalar(Math.exp(-1.8 * dt));
      f.position.addScaledVector(f.userData.v, dt);
      f.rotation.x += f.userData.spin.x * dt;
      f.rotation.y += f.userData.spin.y * dt;
      f.material.opacity = Math.min(1, f.userData.life / 0.4);
      if (f.userData.life <= 0) {
        c.scene.remove(f);
        f.material.dispose();
        feathers.splice(i, 1);
      }
    }
  }

  function update(sg, dt, now) {
    updateFeathers(dt);
    if (!model) return;
    mem.time += dt;
    if (props.crabAnim && props.crab.visible) props.crabAnim.update(dt);

    if (!sg) {
      // 被移除：若剛死亡，屍體停留一下再縮小消失
      if (dead && dead.linger > 0) {
        dead.linger -= dt;
        stepDeadFall(dt);
        const k = Math.min(1, dead.linger / 0.3);
        model.scale.setScalar(Math.max(0.001, k));
        anim.update(dt);
        if (dead.linger <= 0) { group.visible = false; blob.visible = false; dead = null; model.scale.setScalar(1); }
      } else {
        group.visible = false;
        blob.visible = false;
      }
      hasPose = false;
      mem.prevState = null;
      return;
    }
    group.visible = true;
    model.scale.setScalar(1);

    // ── 位置／朝向 ──
    const alt = sg.altitude || 0;
    c.gridToWorld(sg.gx, sg.gy, target);
    const ground = c.groundHeight(sg.gx, sg.gy);
    target.y = ground + alt * cfg.flyHeight + (sg.state === 'nest_crouch' ? -0.05 : 0);

    if (sg.state === 'dead') {
      if (!dead) {
        dead = { vy: 0, linger: cfg.deadLinger, ground };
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

    const perched = PERCHED.has(sg.state);
    let targetYaw = yaw;
    if (!perched && sg.state !== 'dead' && sg.flightAngle !== undefined) {
      targetYaw = gridAngleToYaw(c, sg.gx, sg.gy, sg.flightAngle);
    } else if (!hasPose) {
      // 首幀就是站姿：用 landFacingRight（v1.1 螢幕左右）推回一個朝向
      targetYaw = gridAngleToYaw(c, sg.gx, sg.gy, sg.landFacingRight === false ? Math.PI * 0.75 : -Math.PI * 0.25);
    }
    const prevYaw = yaw;
    yaw = hasPose ? dampAngle(yaw, targetYaw, 7, dt) : targetYaw;
    const yawRate = dt > 0 ? wrapAngle(yaw - prevYaw) / dt : 0;
    const bankTarget = (alt > 0.2 && !perched) ? THREE.MathUtils.clamp(-yawRate * 0.45, -0.55, 0.55) : 0;
    bank = damp(bank, bankTarget, 5, dt);
    group.position.copy(pos);
    group.rotation.set(0, yaw, 0, 'YXZ');
    group.rotation.z = bank;
    hasPose = true;

    // ── 動作 ──
    if (mem.prevState !== sg.state) {
      if (sg.state === 'taking_off' || sg.state === 'nest_flee') mem.takeoffFromGround = alt < 0.15;
      mem.prevState = sg.state;
    }
    if (override) {
      anim.play(override.name, { fade: override.fade, timeScale: override.timeScale ?? 1 });
    } else {
      const a = seagullActionFor(sg, mem);
      const restart = a.name === 'TakeOff' && anim.currentName !== 'TakeOff';
      anim.play(a.name, { fade: a.fade ?? 0.25, timeScale: a.timeScale ?? 1, restart });
    }
    anim.update(dt);

    // ── 叼著的東西 ──
    if (props.fish) props.fish.visible = !!sg.carryingFish && sg.state === 'flying_out_with_fish';
    if (props.fish && props.fish.visible && sg.carryingFish.hue !== undefined) {
      props.fish.userData.body.material.color.setHSL(sg.carryingFish.hue / 360, 0.7, 0.45);
    }
    if (props.crab) props.crab.visible = !!sg.carryingCrab && sg.state === 'flying_out_with_crab';
    if (props.fiber) props.fiber.visible = !!sg.carryingFiber;

    // ── 地面陰影：隨高度縮小、變淡 ──
    const k = THREE.MathUtils.clamp((pos.y - ground) / cfg.flyHeight, 0, 1);
    setBlob(blob, pos.x, ground, pos.z,
      THREE.MathUtils.lerp(cfg.shadowScale[0], cfg.shadowScale[1], k),
      THREE.MathUtils.lerp(cfg.shadowOpacity[0], cfg.shadowOpacity[1], k));
  }

  function stepDeadFall(dt) {
    // 從當時高度以重力落到地面（Dead_Fall 動作本身處理側躺）
    const ground = dead.ground ?? 0;
    if (pos.y > ground + 1e-3) {
      dead.vy -= 9.0 * dt;
      pos.y = Math.max(ground, pos.y + dead.vy * dt);
    }
    group.position.copy(pos);
    group.rotation.z = damp(group.rotation.z, 0, 6, dt);
    const k = THREE.MathUtils.clamp((pos.y - ground) / cfg.flyHeight, 0, 1);
    setBlob(blob, pos.x, ground, pos.z, THREE.MathUtils.lerp(1, 0.45, k), THREE.MathUtils.lerp(0.34, 0.07, k));
  }

  return {
    kind: 'seagull',
    object3d: group,
    ready,
    update,
    /** 測試台：強制播放某動作（null 取消）。 */
    playAction(name, opts = {}) { override = name ? { name, fade: 0.25, restart: true, ...opts } : null; if (anim && name) anim.play(name, override); },
    get actions() { return anim ? Object.keys(anim.actions) : []; },
    get currentAction() { return anim ? anim.currentName : null; },
    getSocket() { return socket; },
    dispose() {
      c.scene.remove(group, blob);
      for (const f of feathers) c.scene.remove(f);
      if (anim) anim.dispose();
    },
  };
}

// ── 叼著的小道具（簡易 toon 幾何；正式魚模型由其他部件提供時可替換） ──
function makeFish() {
  const g = new THREE.Group();
  g.name = 'CarryFish';
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshToonMaterial({ color: 0x2f8fb0 }));
  body.scale.set(0.035, 0.03, 0.09);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.06, 4), new THREE.MeshToonMaterial({ color: 0x5fb3cc }));
  tail.rotation.x = Math.PI / 2;
  tail.position.z = -0.11;
  tail.scale.set(1, 1, 0.25);
  g.add(body, tail);
  g.userData.body = body;
  g.rotation.x = 1.25;      // 頭被叼住、身體下垂
  g.position.set(0, -0.06, 0.01);
  return g;
}

function makeFiber() {
  const g = new THREE.Group();
  g.name = 'CarryFiber';
  const cols = [0x7a4b1e, 0x96643a, 0x5f3a16, 0xaf824b];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 4), new THREE.MeshToonMaterial({ color: cols[i % 4] }));
    const a = (i / 9) * Math.PI * 2 + i * 1.3;
    m.position.set(Math.cos(a) * 0.02, -0.03, Math.sin(a) * 0.02);
    m.rotation.set(Math.sin(a) * 0.9, 0, Math.cos(a) * 0.9);
    g.add(m);
  }
  g.position.set(0, -0.02, 0);
  return g;
}
