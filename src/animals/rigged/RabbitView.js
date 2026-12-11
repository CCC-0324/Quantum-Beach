// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/RabbitView.js — M7a 兔子 View
// ───────────────────────────────────────────────────────────────────────────
// 讀 v1.1 的 `restRabbit`（§17.6 休息陪伴白兔；null = 不在場上）。
// Hop / Hop_Long 以 hopT 直接刷動作時間（動作內含跳躍弧線與擠壓拉伸），與邏輯位置 lerp(s→t) 同步。
// M7b 量子兔共用同一個 GLB：createRabbitView(ctx, { materials: { Fur, Eye } }) 換材質即可。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, Vector3 } from 'three';
import { AnimController, dampAngle, followPos, gridDeltaToYaw, groundAt, loadAnimal } from './common.js';

export const RABBIT_MODEL = 'assets/models/rabbit.glb';
export const RABBIT_OUTLINES = { Fur: '#5e5852' };

export const RABBIT_CONFIG = {
  sitAfterMs: 1600,     // 原地停留超過 → Sit
  lieAfterMs: 4000,     // 再更久 → Lie（陪伴休息）
};

/** v1.1 restRabbit → 動作（純函式）。idleMs：View 追蹤的原地停留時間。 */
export function rabbitActionFor(r, idleMs = 0) {
  if (r.mode === 'flee' || r.mode === 'vanish') {
    return { name: 'Hop_Long', scrub: r.mode === 'flee' && r.hopState === 'hopping' ? r.hopT : 1 };
  }
  if (r.hopState === 'hopping') return { name: 'Hop', scrub: r.hopT };
  if (r.pose === 'lie' || r.pose === 'sit' || r.pose === 'idle') return { name: r.pose[0].toUpperCase() + r.pose.slice(1) };
  if (r.mode === 'eatFruit') return { name: 'Sit' };
  if (idleMs > RABBIT_CONFIG.lieAfterMs) return { name: 'Lie', fade: 0.6 };
  if (idleMs > RABBIT_CONFIG.sitAfterMs) return { name: 'Sit', fade: 0.45 };
  return { name: 'Idle', fade: 0.2 };
}

/**
 * @param {any} ctx ViewContext
 * @param {{ materials?: Record<string, any>, material?: any, model?: string }} [opts]
 *   materials：材質名稱（Fur / Eye）→ ctx.materials 建立的材質（M7b 量子兔用 hologram 等）；
 *   material：全部 mesh 換成同一個材質。
 */
export function createRabbitView(ctx, opts = {}) {
  const object3d = new Group();
  object3d.name = 'M7a_Rabbit';
  const body = new Group();
  body.name = 'RabbitBody';
  body.visible = false;
  object3d.add(body);

  let model = null, anim = null, override = null;
  const pos = new Vector3();
  const tgt = new Vector3();
  let yaw = -Math.PI / 4, idleMs = 0, has = false, lastRef = null;

  const ready = (async () => {
    const inst = await loadAnimal(ctx, opts.model ?? RABBIT_MODEL, RABBIT_OUTLINES);
    model = inst.scene;
    if (opts.material || opts.materials) {
      model.traverse((o) => {
        if (!o.isMesh) return;
        const swap = (m) => opts.materials?.[m.name] ?? opts.material ?? m;
        o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      });
    }
    body.add(model);
    anim = new AnimController(model, inst.animations);
  })();

  /**
   * @param {object|null} r  v1.1 restRabbit
   * @param {number} dtMs
   */
  function sync(r, dtMs) {
    if (!model) return;
    const dt = Math.min(dtMs, 100) / 1000;
    if (!r) { body.visible = false; has = false; lastRef = null; return; }
    if (r !== lastRef) { has = false; idleMs = 0; lastRef = r; }
    body.visible = true;

    groundAt(ctx.world, r.gx, r.gy, tgt);
    if (!has) pos.copy(tgt);
    // 跳躍中的位置本來就由 hopT 逐幀 lerp，只做輕微平滑以免邏輯／繪製頻率不同時抖動
    followPos(pos, tgt, r.hopState === 'hopping' ? 40 : 20, dt, 2.5);

    if (r.hopState === 'hopping' || r.mode === 'flee') {
      const sx = r.sx ?? r.gx, sy = r.sy ?? r.gy;
      const y = gridDeltaToYaw((r.tx ?? r.gx) - sx, (r.ty ?? r.gy) - sy);
      if (y !== null) yaw = has ? dampAngle(yaw, y, 18, dt) : y;
    }
    has = true;
    body.position.copy(pos);
    body.rotation.y = yaw;

    // 消失：縮小（v1.1 為淡出＋縮小；toon 不透明，縮到 0 看起來像鑽進草叢）
    model.scale.setScalar(r.mode === 'vanish' ? Math.max(0.001, 1 - (r.vanishT || 0)) : 1);

    if (r.hopState === 'hopping') idleMs = 0; else idleMs += dtMs;
    const act = override || rabbitActionFor(r, idleMs);
    if (act.scrub !== undefined) anim.scrub(act.name, act.scrub, { fade: override ? 0 : 0.08 });
    else anim.play(act.name, { fade: act.fade ?? 0.2, timeScale: act.timeScale ?? 1 });
    anim.update(dtMs);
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
    get actions() { return anim ? anim.names : []; },
    get currentAction() { return anim ? anim.currentName : null; },
    get model() { return model; },
    dispose() {
      if (anim) anim.dispose();
      object3d.removeFromParent();
    },
  };
}
