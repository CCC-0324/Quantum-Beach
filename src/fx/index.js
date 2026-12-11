// ████████████████████████████████████████████████████████████
// src/fx/index.js — M8 特效 View：濕腳印、漣漪、水花、氣泡（原型 § 07 簡化版）
//   createFxView(ctx) → { object3d, sync(state, dtMs), prewarm(group), clear(), dispose() }
//   由事件驅動（src/logic/game.js 發出）：
//     'fx:footprint' { x, y, h, tile, yaw }   'fx:ripple' { x, y, strength }
//     'fx:splash' { x, y }   'fx:bubble' { x, y }   'fx:clear'
//   x,y 為目前地圖的格座標；特效群組跟著 state.mapOffset 移動（平移轉場時跟著地圖走）。
//   物件池：材質與網格重複使用，避免走路時重新編譯 shader 造成頓一下。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { WATER_Y, gridToWorld } from '../core/units.js';

export const FOOT_COL = Object.freeze({ 1: 0x7a6040, 2: 0x2b4a3a, 3: 0x464e5e });

export function createFxView(ctx) {
  const { materials, events } = ctx;
  const object3d = new THREE.Group(); object3d.name = 'fx';
  const ringGeo = new THREE.RingGeometry(0.86, 1.0, 40); ringGeo.rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 16); discGeo.rotateX(-Math.PI / 2);
  const dropGeo = new THREE.SphereGeometry(1, 8, 6);
  const list = [], free = new Map(), allMats = [];

  function take(geo) {
    const arr = free.get(geo);
    if (arr && arr.length) return arr.pop();
    const mat = materials.unlit({ transparent: true, depthWrite: false });
    allMats.push(mat);
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 2;
    return { mesh, mat };
  }
  function release(it) {
    it.mesh.removeFromParent();
    let arr = free.get(it.mesh.geometry);
    if (!arr) free.set(it.mesh.geometry, arr = []);
    arr.push({ mesh: it.mesh, mat: it.mat });
  }
  function spawn(geo, hex, opacity, life, update) {
    const { mesh, mat } = take(geo);
    mat.color.setHex(hex); mat.opacity = opacity;
    mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0, 0); mesh.scale.set(1, 1, 1);
    object3d.add(mesh);
    const it = { mesh, mat, life, age: 0, opacity, update, data: {} };
    list.push(it); return it;
  }
  const W = (x, y) => gridToWorld(x, y);

  function footprint({ x, y, h, tile, yaw }) {
    if (tile < 1) return;
    const p = W(x, y);
    const it = spawn(discGeo, FOOT_COL[tile], 0.78, 3.0 * (0.85 + Math.random() * 0.3), (it, k) => {
      it.mat.opacity = k < 0.3 ? 0.78 : 0.78 * (1 - (k - 0.3) / 0.7);
    });
    it.mesh.position.set(p.x, h + 0.006, p.z); it.mesh.scale.set(0.1, 1, 0.16); it.mesh.rotation.y = yaw;
  }
  function ripple({ x, y, strength = 1 }) {
    const p = W(x, y);
    for (let r = 0; r < 2; r++) {
      const it = spawn(ringGeo, 0xd2f3ff, 0, 2.6 * (0.8 + Math.random() * 0.4), (it, k) => {
        const kk = Math.max(0, k - r * 0.18) / (1 - r * 0.18);
        const s = 0.06 + kk * 0.95 * (r ? 0.6 : 1);
        it.mesh.scale.set(s, 1, s);
        it.mat.opacity = kk <= 0 ? 0 : 0.6 * strength * (1 - kk) * (1 - kk);
      });
      it.mesh.position.set(p.x, WATER_Y + 0.03, p.z);
    }
  }
  function splash({ x, y }) {
    const c = W(x, y), n = 4 + (Math.random() * 7 | 0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 1.2, r = 0.025 + Math.random() * 0.03;
      const it = spawn(dropGeo, 0xbfe8ff, 0.9, 0.5 + Math.random() * 0.4, (it, k, dt) => {
        const d = it.data; d.vy -= 9.0 * dt;
        it.mesh.position.x += d.vx * dt; it.mesh.position.z += d.vz * dt; it.mesh.position.y += d.vy * dt;
        it.mat.opacity = 0.9 * (1 - k);
      });
      it.data.vx = Math.cos(a) * sp; it.data.vz = Math.sin(a) * sp; it.data.vy = 2.0 + Math.random() * 1.6;
      it.mesh.position.set(c.x + (Math.random() - .5) * 0.2, WATER_Y + 0.05, c.z + (Math.random() - .5) * 0.2);
      it.mesh.scale.setScalar(r);
    }
    const crown = spawn(ringGeo, 0x9ad8ff, 0.7, 0.35, (it, k) => {
      const s = 0.05 + k * 0.45; it.mesh.scale.set(s, 1, s); it.mat.opacity = 0.7 * (1 - k);
    });
    crown.mesh.position.set(c.x, WATER_Y + 0.04, c.z);
  }
  function bubble({ x, y }) {
    const c = W(x, y);
    const it = spawn(dropGeo, 0xe6fbff, 0.85, 1.2 + Math.random() * 0.8, (it, k) => {
      const s = it.data.r * (0.4 + k * 0.8); it.mesh.scale.set(s, s * 0.6, s);
      it.mat.opacity = k > 0.85 ? 0.85 * (1 - (k - 0.85) / 0.15) : 0.85;
    });
    it.data.r = 0.03 + Math.random() * 0.04;
    it.mesh.position.set(c.x + (Math.random() - .5) * 0.5, WATER_Y + 0.02, c.z + (Math.random() - .5) * 0.25);
  }
  function clear() { for (const it of list) release(it); list.length = 0; }

  const offs = events ? [
    events.on('fx:footprint', footprint), events.on('fx:ripple', ripple), events.on('fx:splash', splash),
    events.on('fx:bubble', bubble), events.on('fx:clear', clear),
  ] : [];

  return {
    object3d, footprint, ripple, splash, bubble, clear,
    get count() { return list.length; },
    sync(state, dtMs) {
      if (state && state.mapOffset) object3d.position.set(state.mapOffset.x, 0, state.mapOffset.z);
      const dt = dtMs / 1000;
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i]; it.age += dt;
        if (it.age >= it.life) { release(it); list.splice(i, 1); continue; }
        it.update(it, it.age / it.life, dt);
      }
    },
    /** 啟動時先做好一批，跟場景一起預先編譯（回傳暫時掛上的網格，編譯完由呼叫端移除） */
    prewarm(group) {
      const made = [];
      for (const [geo, n] of [[ringGeo, 40], [discGeo, 20], [dropGeo, 48]]) for (let i = 0; i < n; i++) made.push(take(geo));
      for (const o of made) { release(o); o.mat.opacity = 0.01; o.mesh.position.set(0, -30, 0); group.add(o.mesh); }
    },
    dispose() {
      offs.forEach(off => typeof off === 'function' && off());
      clear(); ringGeo.dispose(); discGeo.dispose(); dropGeo.dispose(); allMats.forEach(m => m.dispose());
      object3d.removeFromParent();
    },
  };
}
