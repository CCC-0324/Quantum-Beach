// ████████████████████████████████████████████████████████████
// src/trees/index.js — M4 樹木 View：椰子樹（GLB，原型定案）
//   createTreesView(ctx) → { object3d, ready: Promise, sync(state, dtMs, nowMs), dispose() }
//   State 契約（只讀）：state.maps[].gen.trees: [{ x, y, r, s, ph }]（格座標、旋轉、縮放、擺動相位）
//                       state.maps[].offset；state.player（遮擋判斷用）
//   每棵約 3.7 格高（PALM_SCALE 1.15 × s）；隨風擺（整棵微擺、葉子與椰子擺得多一點）；
//   角色走到樹後面、畫面上被樹蓋住時，樹淡到 0.38（只對目前地圖）。
//   夜晚遮罩用 darkAt:'object'：整棵樹依「所在格」決定明暗，看不見的樹就是全黑（v1.1 規則）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { vec3, color, mix, max, dot, vertexColor } from 'three/tsl';
import { SCALE, TILE_TOP, gridToWorld } from '../core/units.js';

export const PALM_URL = 'assets/models/palm.glb';
export const PALM_SCALE = SCALE.palmGlbScale;      // 1.15
// 色相往 QB 的草綠、木頭棕靠：[目標色, 往目標色靠的比例, 最暗下限]
export const PALM_TINT = Object.freeze({ PalmLeaf: ['#6cba68', 0.65, 0.42], PalmTrunk: ['#a8763f', 0.35, 0.3], Coconut: ['#7a5232', 0.3, 0.25] });
const LUMA = vec3(0.2126, 0.7152, 0.0722);
const CHARACTER_H = 1.8 * SCALE.characterGlbScale / 1.76;

const _Y = new THREE.Vector3(0, 1, 0), WIND = new THREE.Vector3(0.6, 0, 0.8).normalize(), _ax = new THREE.Vector3().crossVectors(_Y, WIND);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _loc = new THREE.Vector3(), _wp = new THREE.Vector3();
const EL_SIN = 0.5, EL_COS = Math.sqrt(3) / 2;     // 鏡頭俯角 30°

export function createTreesView(ctx) {
  const { materials, assets } = ctx;
  const object3d = new THREE.Group(); object3d.name = 'trees';
  const groups = new Map();       // map key → { group, palms[] }
  let template = null, templateMats = [];

  const ready = (async () => {
    try {
      template = (await assets.instance(PALM_URL)).scene;
      templateMats = materials.fromGLTF(template, {
        castShadow: true, receiveShadow: true, transparent: true, darkAt: 'object',
        colorFor(src, name) {
          const cfg = PALM_TINT[name] || ['#888888', 0, 0];
          const tint = color(cfg[0]);
          const vc = src.vertexColors ? vertexColor().xyz : tint;
          const toned = tint.mul(dot(vc, LUMA).div(dot(tint, LUMA)));
          return max(mix(vc, toned, cfg[1]), tint.mul(cfg[2]));
        },
      });
      template.traverse(o => { if (o.isMesh) o.userData.sharedGeo = true; });
    } catch (e) { console.warn('椰子樹模型載入失敗：', e); }
  })();

  function makePalm(tr) {
    const holder = new THREE.Group();
    const o = template.clone(true), mats = [];
    o.traverse(c => { if (c.isMesh) { c.material = c.material.clone(); mats.push(c.material); } });
    holder.add(o);
    const w = gridToWorld(tr.x, tr.y);
    holder.position.set(w.x, TILE_TOP['1'], w.z);
    holder.scale.setScalar(PALM_SCALE * tr.s);
    const fr = o.getObjectByName('Fronds'), co = o.getObjectByName('Coconuts');
    holder.userData = { tr, mats, fr, co, fr0: fr && fr.quaternion.clone(), co0: co && co.quaternion.clone(), fade: 1 };
    return holder;
  }

  return {
    object3d, ready,
    sync(state, dtMs, nowMs) {
      if (!template) return;
      const keep = new Set();
      const curKey = state.maps.length ? state.maps[state.maps.length - 1].key : null;
      for (const entry of state.maps) {
        keep.add(entry.key);
        let g = groups.get(entry.key);
        if (!g) {
          g = { group: new THREE.Group(), palms: [] };
          for (const tr of entry.gen.trees || []) { const p = makePalm(tr); g.group.add(p); g.palms.push(p); }
          groups.set(entry.key, g); object3d.add(g.group);
        }
        g.group.position.set(entry.offset.x, 0, entry.offset.z);
      }
      for (const [key, g] of groups) if (!keep.has(key)) {
        object3d.remove(g.group); for (const p of g.palms) for (const m of p.userData.mats) m.dispose();
        groups.delete(key);
      }
      // 風吹搖晃 ＋ 遮擋半透明（原型 updatePalms）
      const dt = dtMs / 1000, t = nowMs / 1000, P = state.player, off = state.mapOffset;
      const pw = gridToWorld(P.gx, P.gy);
      const pp = { x: pw.x + off.x, y: P.y, z: pw.z + off.z };
      const pUp0 = pp.y * EL_COS - (pp.x + pp.z) / Math.SQRT2 * EL_SIN, pH = CHARACTER_H * EL_COS;
      for (const [key, g] of groups) for (const o of g.palms) {
        const d = o.userData, ph = d.tr.ph, gust = 0.65 + 0.35 * Math.sin(t * 0.45 + ph * 0.2), a = 0.5;
        _q.setFromAxisAngle(_Y, d.tr.r);
        _q2.setFromAxisAngle(_ax, a * gust * (0.025 + 0.012 * Math.sin(t * 1.6 + ph)));
        o.quaternion.copy(_q2).multiply(_q);
        _loc.copy(_ax).applyAxisAngle(_Y, -d.tr.r);
        if (d.fr) d.fr.quaternion.copy(d.fr0).premultiply(_q2.setFromAxisAngle(_loc, a * gust * (0.06 + 0.05 * Math.sin(t * 2.1 + ph * 1.3))));
        if (d.co) d.co.quaternion.copy(d.co0).premultiply(_q2.setFromAxisAngle(_loc, a * gust * (0.03 + 0.02 * Math.sin(t * 2.1 + ph * 1.3 - 0.4))));
        o.getWorldPosition(_wp);
        const k = o.scale.x;
        const inFront = (_wp.x + _wp.z) > (pp.x + pp.z) + 0.3;
        const dxs = Math.abs((_wp.x - _wp.z) - (pp.x - pp.z)) / Math.SQRT2;
        const tUp0 = _wp.y * EL_COS - (_wp.x + _wp.z) / Math.SQRT2 * EL_SIN;
        const trunkHit = dxs < 0.25 * k + 0.35, crownHit = dxs < 1.45 * k + 0.3;
        const lo = pUp0, hi = pUp0 + pH;
        const overlapTrunk = hi > tUp0 && lo < tUp0 + 2.3 * k * EL_COS;
        const overlapCrown = hi > tUp0 + 1.9 * k * EL_COS && lo < tUp0 + 3.4 * k * EL_COS;
        const hide = key === curKey && inFront && ((trunkHit && overlapTrunk) || (crownHit && overlapCrown));
        d.fade += ((hide ? 0.38 : 1) - d.fade) * Math.min(1, dt * 8);
        for (const m of d.mats) m.opacity = d.fade;
      }
    },
    get palms() { return [...groups.values()].flatMap(g => g.palms); },
    dispose() {
      for (const g of groups.values()) for (const p of g.palms) for (const m of p.userData.mats) m.dispose();
      groups.clear(); templateMats.forEach(m => m.dispose()); object3d.removeFromParent();
    },
  };
}
