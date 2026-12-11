// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/SharkView.js — M7a 鯊魚 View
// ───────────────────────────────────────────────────────────────────────────
// 讀 v1.1 的 `shark`（鯊魚系統；null = 不在場上）。GLB 原點在水線、體軸在水下 0.36u，
// 所以平常只露出背鰭：patrol → Swim、charge → Dash、sink → Bite → Drag（一路往深處沉）。
// 背鰭水紋（v1.1 drawSharkTrails）＝水面上擴散淡出的圓環（FadeBuckets，屬本 View）。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, Vector3, Matrix4, Quaternion, RingGeometry, MathUtils } from 'three';
import { WATER_Y, SEABED_Y, TERRAIN } from '../../core/units.js';
import { AnimController, FadeBuckets, damp, dampAngle, followPos, gridAngleToYaw, loadAnimal, makeRandom, wrapAngle } from './common.js';

export const SHARK_MODEL = 'assets/models/shark.glb';
export const SHARK_OUTLINES = { Skin: '#1d3247' };

export const SHARK_CONFIG = {
  swimDepth: 0.36,          // GLB 已內建：體軸在水線下 0.36u（背鰭尖露出約 0.22u）
  sinkDepth: 1.9,           // sink 結束時體軸深度
  sinkMs: 900,              // v1.1 SHARK_SINK_MS
  biteMs: 680,              // 進入 sink 後播 Bite 的時間，之後 Drag
  normalSpeed: 0.012,       // v1.1 SHARK_NORMAL_SPEED（格/幀）→ Swim timeScale 1
  trailEveryMs: 80,         // v1.1 SHARK_TRAIL_INTERVAL（charge 時 ×0.4）
  finOffset: 0.03,          // 背鰭相對中心往後的距離（水紋生成點）
  bellyClearance: 0.58,     // 原點（水線）到腹部底的距離：海床高於「原點 − 此值」時整隻抬高，不穿進海床
  maxRings: 90,
  wakeColor: '#e6f4fb',
  wakeOpacity: 0.6,
};
const ONE_SHOTS = ['Bite'];

/** v1.1 shark → 動作（純函式）。sinkElapsedMs：進入 sink 後的毫秒數。 */
export function sharkActionFor(shark, sinkElapsedMs = 0) {
  if (shark.phase === 'sink') return sinkElapsedMs < SHARK_CONFIG.biteMs ? { name: 'Bite', fade: 0.08 } : { name: 'Drag', fade: 0.2 };
  if (shark.phase === 'charge') return { name: 'Dash', fade: 0.2 };
  const k = (shark.speed || SHARK_CONFIG.normalSpeed) / SHARK_CONFIG.normalSpeed;
  return { name: 'Swim', fade: 0.3, timeScale: MathUtils.clamp(0.6 + 0.4 * k, 0.8, 2.2) };
}

/**
 * @param {any} ctx ViewContext
 */
export function createSharkView(ctx) {
  const cfg = SHARK_CONFIG;
  const rand = makeRandom(2203);
  const object3d = new Group();
  object3d.name = 'M7a_Shark';
  const body = new Group();
  body.name = 'SharkBody';
  body.visible = false;
  object3d.add(body);
  const ringGeo = new RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
  const wake = new FadeBuckets(ctx, ringGeo, {
    color: cfg.wakeColor, maxOpacity: cfg.wakeOpacity, levels: 6, capacity: cfg.maxRings, name: 'm7aSharkWake', renderOrder: 3,
  }).addTo(object3d);
  const rings = [];               // { x, z, ageMs, lifeMs, size, grow, alpha }

  let model = null, anim = null, socket = null, override = null;
  const pos = new Vector3();
  const tgt = new Vector3();
  let yaw = 0, roll = 0, has = false, depth = 0, lastRef = null, lift = 0;
  let sinkStartLocal = null, lastTrailMs = 0, clockMs = 0, prevPhase = null;

  const ready = (async () => {
    const inst = await loadAnimal(ctx, SHARK_MODEL, SHARK_OUTLINES);
    model = inst.scene;
    body.add(model);
    anim = new AnimController(model, inst.animations, { oneShots: ONE_SHOTS });
    socket = model.getObjectByName('socket_jaw');
  })();

  function spawnRing(x, z, { size = 0.12, grow = 0.5, lifeMs = 1400, alpha = 0.55 } = {}) {
    if (rings.length >= cfg.maxRings) rings.shift();
    rings.push({ x, z, ageMs: 0, lifeMs, size, grow, alpha });
  }

  const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3();
  function updateRings(dtMs) {
    wake.begin();
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.ageMs += dtMs;
      const t = r.ageMs / r.lifeMs;
      if (t >= 1) { rings.splice(i, 1); continue; }
      const s = r.size + r.grow * t;            // 3D 水面上的正圓（v1.1 的扁橢圓是等角投影造成的）
      _p.set(r.x, WATER_Y + 0.012, r.z);
      _s.set(s, 1, s);
      wake.push(_m.compose(_p, _q, _s), (r.alpha / cfg.wakeOpacity) * (1 - t));
    }
    wake.end();
  }

  /**
   * @param {object|null} shark  v1.1 shark（sinkStart 與 nowMs 同一時鐘）
   * @param {number} dtMs
   * @param {number} nowMs
   */
  function sync(shark, dtMs, nowMs) {
    clockMs += dtMs;
    const dt = Math.min(dtMs, 100) / 1000;
    updateRings(dtMs);
    if (!model) return;
    if (!shark) { body.visible = false; has = false; prevPhase = null; sinkStartLocal = null; lastRef = null; return; }
    if (shark !== lastRef) { has = false; lastRef = shark; }
    body.visible = true;

    // ── sink 計時：優先用 v1.1 的 sinkStart（與 nowMs 同一時鐘），否則用本地計時 ──
    ctx.world.gridToWorld(shark.gx, shark.gy, tgt);
    if (shark.phase === 'sink' && prevPhase !== 'sink') {
      sinkStartLocal = clockMs;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        spawnRing(tgt.x + Math.cos(a) * 0.22, tgt.z + Math.sin(a) * 0.22, { size: 0.18, grow: 1.0, lifeMs: 1000, alpha: 0.5 });
      }
      spawnRing(tgt.x, tgt.z, { size: 0.3, grow: 1.6, lifeMs: 1300, alpha: 0.6 });
    }
    if (shark.phase !== 'sink') sinkStartLocal = null;
    prevPhase = shark.phase;
    const sinkElapsed = shark.phase === 'sink'
      ? (shark.sinkStart && nowMs >= shark.sinkStart ? nowMs - shark.sinkStart : clockMs - sinkStartLocal) : 0;

    // ── 位置／深度（GLB 原點＝水線；depth 為額外下沉量） ──
    let targetDepth = 0;
    if (shark.phase === 'sink') {
      const t = MathUtils.clamp(sinkElapsed / cfg.sinkMs, 0, 1);
      targetDepth = (cfg.sinkDepth - cfg.swimDepth) * t * t * (3 - 2 * t);
    }
    depth = has ? damp(depth, targetDepth, 10, dt) : targetDepth;
    const bob = shark.phase === 'sink' ? 0 : Math.sin(clockMs * 0.004 + (shark.born || 0)) * 0.025;
    tgt.y = WATER_Y - depth + bob;
    // 淺海（海床 -0.25）放不下 0.36u 深的體軸：抬高到腹部貼著海床上方（背部露出水面，像在淺灘衝刺）
    const tile = ctx.world.tileAt(Math.round(shark.gx), Math.round(shark.gy));
    const bed = tile === TERRAIN.SHALLOW ? SEABED_Y[0] : tile === TERRAIN.DEEP ? SEABED_Y[-1] : null;
    if (bed !== null) tgt.y = Math.max(tgt.y, bed + cfg.bellyClearance);
    tgt.y += lift;
    if (!has) pos.copy(tgt);
    followPos(pos, tgt, 14, dt, 3);

    const prevYaw = yaw;
    const ty = gridAngleToYaw(shark.angle || 0);
    yaw = has ? dampAngle(yaw, ty, shark.phase === 'charge' ? 9 : 4, dt) : ty;
    const yawRate = dt > 0 ? wrapAngle(yaw - prevYaw) / dt : 0;
    roll = damp(roll, MathUtils.clamp(-yawRate * 0.25, -0.35, 0.35), 4, dt);
    has = true;
    body.position.copy(pos);
    body.rotation.set(0, yaw, roll, 'YXZ');

    // ── 動作 ──
    if (override?.scrub !== undefined) anim.scrub(override.name, override.scrub, { fade: 0 });
    else if (override) anim.play(override.name, { fade: override.fade, timeScale: override.timeScale ?? 1 });
    else {
      const a = sharkActionFor(shark, sinkElapsed);
      anim.play(a.name, { fade: a.fade, timeScale: a.timeScale ?? 1, restart: a.name === 'Bite' && anim.currentName !== 'Bite' });
    }
    anim.update(dtMs);

    // ── 背鰭水紋 ──
    const interval = shark.phase === 'charge' ? cfg.trailEveryMs * 0.4 : cfg.trailEveryMs;
    if (shark.phase !== 'sink' && clockMs - lastTrailMs > interval) {
      lastTrailMs = clockMs;
      spawnRing(pos.x - Math.sin(yaw) * cfg.finOffset, pos.z - Math.cos(yaw) * cfg.finOffset,
        shark.phase === 'charge'
          // 衝刺：水紋短命、擴散快 → 讀起來是一道迅速消散的尾流，而不是一串圈圈
          ? { lifeMs: 420 + rand() * 160, size: 0.1, grow: 0.95, alpha: 0.3 }
          : { lifeMs: 800 + rand() * 400, size: 0.08, grow: 0.65, alpha: 0.26 });
    }
  }

  return {
    object3d,
    sync,
    ready,
    playAction(name, o = {}) {
      override = name ? { name, fade: 0.25, ...o } : null;
      if (anim && name) anim.play(name, { ...override, restart: true });
    },
    scrubAction(name, t01) { override = name ? { name, scrub: t01 } : null; },
    /** 測試台：整隻往上抬（看水下的身體）；遊戲中保持 0 */
    get lift() { return lift; },
    set lift(v) { lift = v || 0; },
    get actions() { return anim ? anim.names : []; },
    get currentAction() { return anim ? anim.currentName : null; },
    /** 咬合點：主程式可把玩家掛上去做「拖下水」 */
    getSocket() { return socket; },
    get wakeCount() { return rings.length; },
    dispose() {
      if (anim) anim.dispose();
      wake.dispose();
      ringGeo.dispose();
      object3d.removeFromParent();
    },
  };
}
