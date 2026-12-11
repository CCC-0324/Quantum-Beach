// M7a 兔子 View：讀 v1.1 的 `restRabbit`（§17.6 休息陪伴白兔）。
// Hop/Hop_Long 以 hopT 直接刷動作時間（動作內含跳躍弧線＋擠壓拉伸），與邏輯位置 lerp(sx→tx) 完全同步。
// M7b 量子兔共用：createRabbitView(ctx, { material }) 可直接換材質。
import * as THREE from 'three';
import {
  AnimController, dampAngle, followPos, gridDeltaToYaw, instantiate, loadGLTF, makeBlobShadow,
  resolveCtx, setBlob,
} from './common.js';

export const RABBIT_CONFIG = {
  file: 'rabbit.glb',
  outline: 0.0032,
  sitAfter: 1.6,      // 原地停留超過此秒數 → Sit
  lieAfter: 4.0,      // 再更久 → Lie（陪伴休息）
  hopHeight: { roam: 0.17, eatFruit: 0.2, flee: 0.3 },   // 與 build_rabbit.py 動作內的弧線一致（陰影用）
};

/** v1.1 restRabbit → 動作（純函式）。idleTime：view 追蹤的原地停留秒數。 */
export function rabbitActionFor(r, idleTime = 0) {
  if (r.mode === 'flee' || r.mode === 'vanish') return { name: 'Hop_Long', scrub: r.mode === 'flee' && r.hopState === 'hopping' ? r.hopT : 1 };
  if (r.hopState === 'hopping') return { name: 'Hop', scrub: r.hopT };
  if (r.pose === 'lie' || r.pose === 'sit' || r.pose === 'idle') return { name: r.pose[0].toUpperCase() + r.pose.slice(1) };
  if (r.mode === 'eatFruit') return { name: 'Sit' };
  if (idleTime > RABBIT_CONFIG.lieAfter) return { name: 'Lie', fade: 0.6 };
  if (idleTime > RABBIT_CONFIG.sitAfter) return { name: 'Sit', fade: 0.45 };
  return { name: 'Idle', fade: 0.2 };
}

export function createRabbitView(ctxIn, { material = null, file = RABBIT_CONFIG.file } = {}) {
  const c = resolveCtx(ctxIn);
  const cfg = RABBIT_CONFIG;
  const group = new THREE.Group();
  group.name = 'M7a_Rabbit';
  c.scene.add(group);
  const blob = makeBlobShadow(0.17, 0);
  c.scene.add(blob);

  let model = null, anim = null, override = null;
  const pos = new THREE.Vector3();
  const tgt = new THREE.Vector3();
  let yaw = -Math.PI / 4, idleTime = 0, has = false, lastRef = null;

  const ready = (async () => {
    const gltf = await loadGLTF(c, file);
    model = instantiate(c, gltf, { outlineWidth: cfg.outline });
    if (material) model.traverse((o) => { if (o.isMesh && o.material.name !== 'M_Outline') o.material = material; });
    group.add(model);
    anim = new AnimController(model, gltf.animations);
    group.visible = false;
  })();

  function update(r, dt) {
    if (!model) return;
    if (!r) { group.visible = false; blob.visible = false; has = false; lastRef = null; return; }
    if (r !== lastRef) { has = false; idleTime = 0; lastRef = r; }
    group.visible = true;

    c.gridToWorld(r.gx, r.gy, tgt);
    const ground = c.groundHeight(Math.round(r.gx), Math.round(r.gy));
    tgt.y = ground;
    if (!has) pos.copy(tgt);
    // 跳躍中的位置本來就由 hopT 逐幀 lerp，只做輕微平滑避免邏輯/繪製頻率不同時抖動
    followPos(pos, tgt, r.hopState === 'hopping' ? 40 : 20, dt, 2.5);

    if (r.hopState === 'hopping' || r.mode === 'flee') {
      const y = gridDeltaToYaw(c, r.sx ?? r.gx, r.sy ?? r.gy, (r.tx ?? r.gx) - (r.sx ?? r.gx), (r.ty ?? r.gy) - (r.sy ?? r.gy));
      if (y !== null) yaw = has ? dampAngle(yaw, y, 18, dt) : y;
    }
    has = true;
    group.position.copy(pos);
    group.rotation.y = yaw;

    // 消失：縮小（v1.1 為淡出＋縮小一半；3D 直接縮到 0，看起來像鑽進草叢）
    const s = r.mode === 'vanish' ? Math.max(0.001, 1 - (r.vanishT || 0)) : 1;
    model.scale.setScalar(s);

    if (r.hopState === 'hopping') idleTime = 0; else idleTime += dt;
    const act = override || rabbitActionFor(r, idleTime);
    if (!override && act.scrub !== undefined) anim.scrub(act.name, act.scrub, { fade: 0.08 });
    else anim.play(act.name, { fade: act.fade ?? 0.2, timeScale: act.timeScale ?? 1 });
    anim.update(dt);

    const H = cfg.hopHeight[r.mode] ?? cfg.hopHeight.roam;
    const hopH = r.hopState === 'hopping' ? Math.sin(Math.PI * (r.hopT || 0)) * H : 0;
    setBlob(blob, pos.x, ground, pos.z, (1 - 0.4 * Math.min(1, hopH / 0.16)) * s, 0.3 * s);
  }

  return {
    kind: 'rabbit',
    object3d: group,
    ready,
    update,
    playAction(name, opts = {}) { override = name ? { name, fade: 0.25, restart: true, ...opts } : null; if (anim && name) anim.play(name, override); },
    get actions() { return anim ? Object.keys(anim.actions) : []; },
    get currentAction() { return anim ? anim.currentName : null; },
    get model() { return model; },
    dispose() { c.scene.remove(group, blob); if (anim) anim.dispose(); },
  };
}

