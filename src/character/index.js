// ████████████████████████████████████████████████████████████
// src/character/index.js — M3 角色 View：小野人（GLB 骨架 + Idle／Walk／Run，原型定案）
//   createCharacterView(ctx) → { object3d, ready: Promise, sync(state, dtMs, nowMs), dispose(), headHeight }
//   State 契約（只讀）：state.player { gx, gy, y, dir, walk, moving, swim } + state.mapOffset { x, z }
//   動作：陸地移動用 Run（timeScale 2.2；角色每秒 6.2 格，走路太慢）；深海移動用放慢的 Walk（1.5）；
//         站著 Idle（深海 0.8）。起步／停下、轉向都平滑（這些是畫面狀態，存在 View 裡，不回寫 state）。
//   GLB 載入失敗時用程序化佔位小人（同原型）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { SCALE, dirToYaw, gridToWorld } from '../core/units.js';

export const CHARACTER_URL = 'assets/models/caveman.glb';
export const CAVEMAN_SCALE = SCALE.characterGlbScale;      // 1.76 → 身高約 1.8 格
export const HEAD_HEIGHT = 1.85 * CAVEMAN_SCALE / 1.76;    // 腳底到頭頂（tilt-shift 對焦帶用）

function buildPlaceholder(materials) {
  const body = new THREE.Group();
  const skin = materials.toon({ color: 0xd29a6a }), cloth = materials.toon({ color: 0x4f8a35 });
  const hair = materials.toon({ color: 0x3a2818 }), eye = materials.toon({ color: 0x161616 });
  const geos = [];
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    m.castShadow = true; body.add(m); geos.push(geo); return m;
  };
  add(new THREE.CapsuleGeometry(0.15, 0.26, 4, 12), skin, 0, 0.30, 0);
  add(new THREE.CylinderGeometry(0.165, 0.19, 0.13, 12), cloth, 0, 0.21, 0);
  add(new THREE.SphereGeometry(0.16, 18, 14), skin, 0, 0.66, 0);
  add(new THREE.SphereGeometry(0.17, 18, 14), hair, 0, 0.73, -0.02, 1, 0.62, 1);
  add(new THREE.SphereGeometry(0.024, 8, 6), eye, -0.06, 0.66, 0.145);
  add(new THREE.SphereGeometry(0.024, 8, 6), eye, 0.06, 0.66, 0.145);
  add(new THREE.CapsuleGeometry(0.045, 0.18, 3, 8), skin, -0.19, 0.36, 0).rotation.z = 0.25;
  add(new THREE.CapsuleGeometry(0.045, 0.18, 3, 8), skin, 0.19, 0.36, 0).rotation.z = -0.25;
  body.userData.dispose = () => { geos.forEach(g => g.dispose()); [skin, cloth, hair, eye].forEach(m => m.dispose()); };
  return body;
}

export function createCharacterView(ctx) {
  const { materials, assets } = ctx;
  const root = new THREE.Group(); root.name = 'character';
  let body = buildPlaceholder(materials); root.add(body);
  const anim = { model: null, mixer: null, actions: {}, cur: null, mats: [] };
  let yaw = Math.PI / 2, moveAmt = 0, yawInit = false;

  function play(name, fade = 0.18) {
    const a = anim.actions[name]; if (!a || anim.cur === a) return;
    a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.play();
    if (anim.cur) anim.cur.crossFadeTo(a, fade, false);
    anim.cur = a;
  }

  const ready = (async () => {
    try {
      const { scene: model, animations } = await assets.instance(CHARACTER_URL);
      model.scale.setScalar(CAVEMAN_SCALE);
      anim.mats = materials.fromGLTF(model, { castShadow: true });
      model.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
      anim.mixer = new THREE.AnimationMixer(model);
      for (const c of animations) anim.actions[c.name] = anim.mixer.clipAction(c);
      anim.model = model;
      root.remove(body); body.userData.dispose?.(); body = new THREE.Group(); root.add(body);
      root.add(model);
      play('Idle', 0);
    } catch (e) { console.warn('小野人模型載入失敗，改用佔位小人：', e); }
  })();

  return {
    object3d: root, ready, headHeight: HEAD_HEIGHT,
    get animation() { return anim; },
    sync(state, dtMs, nowMs) {
      const p = state.player, off = state.mapOffset, dt = dtMs / 1000;
      moveAmt += ((p.moving ? 1 : 0) - moveAmt) * Math.min(1, dt * 12);      // 起步、停下都漸變
      const ph = p.walk * 1.75;                                              // 依走過的距離推進步伐
      const walkBob = anim.model ? 0 : Math.abs(Math.sin(ph)) * 0.05 * moveAmt;
      const swimBob = p.swim ? Math.sin(nowMs * 0.0036) * 0.025 * (1 - moveAmt) : 0;
      if (anim.mixer) {
        if (p.moving) {
          if (p.swim) { play('Walk'); anim.cur.timeScale = 1.5; }
          else { play('Run'); anim.cur.timeScale = 2.2; }
        } else { play('Idle', 0.22); anim.cur.timeScale = p.swim ? 0.8 : 1; }
        anim.mixer.update(dt);
      }
      const w = gridToWorld(p.gx, p.gy);
      root.position.set(w.x + off.x, p.y + walkBob + swimBob, w.z + off.z);
      const yawT = dirToYaw(p.dir);
      if (!yawInit) { yaw = yawT; yawInit = true; }
      let d = yawT - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      yaw += d * (1 - Math.exp(-dt * 18));
      root.rotation.y = yaw;
      body.rotation.z = Math.sin(ph) * 0.08 * moveAmt;
    },
    dispose() {
      body.userData.dispose?.();
      anim.mixer?.stopAllAction();
      anim.mats.forEach(m => m.dispose());
      root.removeFromParent();
    },
  };
}
