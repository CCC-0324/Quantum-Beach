// M7a 鯊魚 View：讀 v1.1 的 `shark`（line ~11840 鯊魚系統）。
// 常態：中軸在水面下 swimDepth，只露背鰭；patrol→Swim、charge→Dash、sink→Bite→Drag（一路往深處沉）。
// 背鰭水紋（v1.1 drawSharkTrails）改為水面上的擴散圓環，屬本 View。
import * as THREE from 'three';
import { AnimController, damp, dampAngle, followPos, gridAngleToYaw, instantiate, loadGLTF, resolveCtx, wrapAngle } from './common.js';

export const SHARK_CONFIG = {
  file: 'shark.glb',
  outline: 0.011,
  swimDepth: 0.36,          // 中軸在水面下的深度（背鰭尖 +0.585 → 露出約 0.22u）
  sinkDepth: 1.9,           // sink 結束時的深度
  sinkMs: 900,              // v1.1 SHARK_SINK_MS
  normalSpeed: 0.012,       // v1.1 SHARK_NORMAL_SPEED（格/幀）→ Swim timeScale 1
  trailEveryMs: 80,         // v1.1 SHARK_TRAIL_INTERVAL（charge 時 ×0.4）
  finOffset: 0.03,          // 背鰭相對中心往後的距離（水紋生成點）
  maxRings: 70,
};
const ONE_SHOTS = ['Bite'];

/** v1.1 shark → 動作（純函式）。sinkElapsed：進入 sink 後的毫秒數。 */
export function sharkActionFor(shark, sinkElapsed = 0, biteMs = 800) {
  if (shark.phase === 'sink') return sinkElapsed < biteMs * 0.85 ? { name: 'Bite', fade: 0.08 } : { name: 'Drag', fade: 0.2 };
  if (shark.phase === 'charge') return { name: 'Dash', fade: 0.2 };
  const k = (shark.speed || SHARK_CONFIG.normalSpeed) / SHARK_CONFIG.normalSpeed;
  return { name: 'Swim', fade: 0.3, timeScale: THREE.MathUtils.clamp(0.6 + 0.4 * k, 0.8, 2.2) };
}

let _ringGeo = null;
function ringGeo() {
  if (!_ringGeo) _ringGeo = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
  return _ringGeo;
}

export function createSharkView(ctxIn) {
  const c = resolveCtx(ctxIn);
  const cfg = SHARK_CONFIG;
  const group = new THREE.Group();
  group.name = 'M7a_Shark';
  c.scene.add(group);
  const rings = new THREE.Group();
  rings.name = 'M7a_SharkWake';
  c.scene.add(rings);

  let model = null, anim = null, socket = null, override = null;
  const pos = new THREE.Vector3();
  const tgt = new THREE.Vector3();
  let yaw = 0, roll = 0, has = false, depth = cfg.swimDepth;
  let sinkStartLocal = null, lastTrail = 0, clockMs = 0, night = 0, prevPhase = null;
  const pool = [];

  const ready = (async () => {
    const gltf = await loadGLTF(c, cfg.file);
    model = instantiate(c, gltf, { outlineWidth: cfg.outline });
    group.add(model);
    anim = new AnimController(model, gltf.animations, { oneShots: ONE_SHOTS });
    socket = model.getObjectByName('socket_jaw');
    group.visible = false;
  })();

  function spawnRing(x, z, { size = 0.12, grow = 0.5, life = 1.4, alpha = 0.32 } = {}) {
    let r = pool.find((m) => !m.visible);
    if (!r) {
      if (pool.length >= cfg.maxRings) r = pool.reduce((a, b) => (a.userData.age / a.userData.life > b.userData.age / b.userData.life ? a : b));
      else {
        r = new THREE.Mesh(ringGeo(), new THREE.MeshBasicMaterial({
          color: 0xdcf0ff, transparent: true, depthWrite: false, opacity: 0,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        }));
        r.renderOrder = 3;
        rings.add(r);
        pool.push(r);
      }
    }
    r.visible = true;
    r.position.set(x, c.waterLevel + 0.01, z);
    r.userData = { age: 0, life, size, grow, alpha };
    r.scale.setScalar(size);
  }

  function updateRings(dt) {
    for (const r of pool) {
      if (!r.visible) continue;
      const u = r.userData;
      u.age += dt;
      const t = u.age / u.life;
      if (t >= 1) { r.visible = false; continue; }
      r.scale.set(u.size + u.grow * t, 1, (u.size + u.grow * t) * 0.62);   // 與 v1.1 一樣略扁（rx>ry）
      r.material.opacity = u.alpha * (1 - t) * (1 - night * 0.6);
    }
  }

  function update(shark, dt, now) {
    clockMs += dt * 1000;
    updateRings(dt);
    if (!model) return;
    if (!shark) { group.visible = false; has = false; prevPhase = null; sinkStartLocal = null; return; }
    group.visible = true;

    // ── sink 計時：優先用 v1.1 的 sinkStart（與 now 同一時鐘），否則用本地計時 ──
    if (shark.phase === 'sink' && prevPhase !== 'sink') {
      sinkStartLocal = clockMs;
      c.gridToWorld(shark.gx, shark.gy, tgt);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        spawnRing(tgt.x + Math.cos(a) * 0.22, tgt.z + Math.sin(a) * 0.22, { size: 0.18, grow: 1.0, life: 1.0, alpha: 0.5 });
      }
      spawnRing(tgt.x, tgt.z, { size: 0.3, grow: 1.6, life: 1.3, alpha: 0.6 });
    }
    if (shark.phase !== 'sink') sinkStartLocal = null;
    prevPhase = shark.phase;
    const sinkElapsed = shark.phase === 'sink'
      ? (now !== undefined && shark.sinkStart ? now - shark.sinkStart : clockMs - sinkStartLocal) : 0;

    // ── 位置／深度 ──
    c.gridToWorld(shark.gx, shark.gy, tgt);
    let targetDepth = cfg.swimDepth;
    if (shark.phase === 'sink') {
      const t = THREE.MathUtils.clamp(sinkElapsed / cfg.sinkMs, 0, 1);
      targetDepth = THREE.MathUtils.lerp(cfg.swimDepth, cfg.sinkDepth, t * t * (3 - 2 * t));
    }
    depth = has ? damp(depth, targetDepth, 10, dt) : targetDepth;
    const bob = Math.sin(clockMs * 0.004 + (shark.born || 0)) * 0.025;
    tgt.y = c.waterLevel - depth + (shark.phase === 'sink' ? 0 : bob);
    if (!has) pos.copy(tgt);
    followPos(pos, tgt, 14, dt, 3);

    const prevYaw = yaw;
    const ty = gridAngleToYaw(c, shark.gx, shark.gy, shark.angle || 0);
    yaw = has ? dampAngle(yaw, ty, shark.phase === 'charge' ? 9 : 4, dt) : ty;
    const yawRate = dt > 0 ? wrapAngle(yaw - prevYaw) / dt : 0;
    roll = damp(roll, THREE.MathUtils.clamp(-yawRate * 0.25, -0.35, 0.35), 4, dt);
    has = true;
    group.position.copy(pos);
    group.rotation.set(0, yaw, roll, 'YXZ');

    // ── 動作 ──
    if (override) anim.play(override.name, { fade: override.fade, timeScale: override.timeScale ?? 1 });
    else {
      const a = sharkActionFor(shark, sinkElapsed);
      anim.play(a.name, { fade: a.fade, timeScale: a.timeScale ?? 1, restart: a.name === 'Bite' && anim.currentName !== 'Bite' });
    }
    anim.update(dt);

    // ── 背鰭水紋 ──
    const interval = shark.phase === 'charge' ? cfg.trailEveryMs * 0.4 : cfg.trailEveryMs;
    if (shark.phase !== 'sink' && clockMs - lastTrail > interval) {
      lastTrail = clockMs;
      const back = cfg.finOffset;
      spawnRing(pos.x - Math.sin(yaw) * back, pos.z - Math.cos(yaw) * back,
        { life: 1.0 + Math.random() * 0.5, size: 0.1, grow: shark.phase === 'charge' ? 0.4 : 0.5 });
    }
  }

  return {
    kind: 'shark',
    object3d: group,
    ready,
    update,
    setNight(n) { night = n; },
    playAction(name, opts = {}) { override = name ? { name, fade: 0.25, ...opts } : null; if (anim && name) anim.play(name, { ...override, restart: true }); },
    get actions() { return anim ? Object.keys(anim.actions) : []; },
    get currentAction() { return anim ? anim.currentName : null; },
    /** 咬合點：主程式可把玩家掛上去做「拖下水」。 */
    getSocket() { return socket; },
    dispose() { c.scene.remove(group, rings); if (anim) anim.dispose(); },
  };
}
