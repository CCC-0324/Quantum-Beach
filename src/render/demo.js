// ═══════════════════════════════════════════════════════════════════════════
// src/render/demo.js — 引擎示範場景（test/engine.html 與目前的 index.html 共用）
// ───────────────────────────────────────────────────────────────────────────
// 展示：toon 方塊（3 階柔和光照 + 輪廓線）、glow 球（bloom、夜間不受遮罩）、
// hologram 膠囊（fresnel）、風吹的 instanced 草叢、
// darkAnchor 'object' 與 'fragment' 的差異（傾斜柱）。
// 這也是「部件如何寫一個 View」的最小範例。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Group, Mesh, InstancedMesh, BoxGeometry, SphereGeometry, CapsuleGeometry, ConeGeometry, Matrix4, Quaternion,
  Vector3, Euler,
} from 'three/webgpu';
import { TEST_AREA } from '../core/harness.js';
import { disposeObject3D } from '../core/view.js';

/**
 * 示範 View：state = { bob: boolean }（只讀）。
 * @param {import('../core/view.js').ViewContext} ctx
 */
export function createEngineDemoView(ctx) {
  const { world, materials } = ctx;
  const object3d = new Group();
  object3d.name = 'EngineDemo';
  const geos = [];
  const g = (geo) => { geos.push(geo); return geo; };
  const at = (lx, ly, out = new Vector3()) => world.gridToWorld(TEST_AREA.gx0 + lx, TEST_AREA.gy0 + ly, out);

  // ── toon 方塊 ──
  const cubeGeo = g(new BoxGeometry(0.55, 0.55, 0.55));
  const cubes = [
    { lx: 0, ly: 1, color: '#9b7ede' },   // 石地
    { lx: 1, ly: 3, color: '#f4c84a' },   // 草地
    { lx: 2, ly: 5, color: '#e5604f' },   // 沙地
    { lx: 5, ly: 5, color: '#f5f1e8' },   // 淺海（半浸水）
  ];
  for (const c of cubes) {
    const m = new Mesh(cubeGeo, materials.toon({ color: c.color }));
    at(c.lx, c.ly, m.position);
    m.position.y += 0.275 - (c.lx === 5 ? 0.25 : 0);
    m.rotation.y = 0.35;
    m.castShadow = m.receiveShadow = true;
    object3d.add(m);
  }

  // ── glow 球（夜間發光、不受遮罩）──
  const glowGroup = new Group();
  const core = new Mesh(g(new SphereGeometry(0.16, 24, 16)), materials.glow({ color: '#ffcf6b', intensity: 3.5 }));
  const halo = new Mesh(g(new SphereGeometry(0.3, 24, 16)), materials.glow({ color: '#ff9f43', intensity: 0.6 }));
  glowGroup.add(core, halo);
  at(5, 2, glowGroup.position);
  glowGroup.position.y += 0.75;
  object3d.add(glowGroup);

  // ── hologram 膠囊（量子類）──
  const holo = new Mesh(g(new CapsuleGeometry(0.2, 0.55, 8, 20)), materials.hologram({ color: '#fbbf24' }));
  at(4, 4, holo.position);
  holo.position.y += 0.5;
  object3d.add(holo);

  // ── 風吹草叢（InstancedMesh + wind，共用 geometry/material）──
  const tuftGeo = g(new ConeGeometry(0.05, 0.42, 5));
  tuftGeo.translate(0, 0.21, 0);
  const tuftMat = materials.toon({ color: '#3f9e5a', wind: 0.12, windHeight: 0.42, outline: false });
  const grassCells = [];
  world.forEachTile((gx, gy, t) => { if (t === 2) grassCells.push([gx, gy]); });
  const perCell = 7;
  const tufts = new InstancedMesh(tuftGeo, tuftMat, grassCells.length * perCell);
  const m4 = new Matrix4(), q = new Quaternion(), s = new Vector3(), p = new Vector3();
  let i = 0, seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const [gx, gy] of grassCells) {
    for (let k = 0; k < perCell; k++) {
      world.gridToWorld(gx + (rnd() - 0.5) * 0.85, gy + (rnd() - 0.5) * 0.85, p);
      world.gridToWorld(gx, gy, s); p.y = s.y;
      q.setFromEuler(new Euler((rnd() - 0.5) * 0.3, rnd() * Math.PI, (rnd() - 0.5) * 0.3));
      const sc = 0.7 + rnd() * 0.6;
      s.set(sc, sc, sc);
      tufts.setMatrixAt(i++, m4.compose(p, q, s));
    }
  }
  tufts.castShadow = true;
  tufts.receiveShadow = true;
  object3d.add(tufts);

  // ── darkAnchor 示範：往玩家方向傾斜的高柱 ──
  // 預設假玩家在測試區 (3,4)。柱子底部在切比雪夫距離 3 的格子（夜晚全黑），
  // 柱頂伸進距離 2 的格子上方。'object' 柱整根保持全黑；'fragment' 柱的頂端會被看見。
  const pillarGeo = g(new BoxGeometry(0.16, 2.2, 0.16));
  pillarGeo.translate(0, 1.1, 0); // 原點在底部中心（'object' 錨點的要求）
  const lean = (0.62);
  const pObj = new InstancedMesh(pillarGeo, materials.toon({ color: '#d98e4a', darkAnchor: 'object', name: 'pillarObject' }), 2);
  const placePillar = (lx, ly, dirX, dirZ, idx, mesh) => {
    at(lx, ly, p);
    q.setFromEuler(new Euler(dirZ * lean, 0, -dirX * lean));
    m4.compose(p, q, new Vector3(1, 1, 1));
    if (mesh.isInstancedMesh) mesh.setMatrixAt(idx, m4);
    else { mesh.position.copy(p); mesh.quaternion.copy(q); }
  };
  placePillar(6, 2, -1, 0, 0, pObj);   // 往 -gx 傾斜（InstancedMesh、object 錨點）
  placePillar(6, 6, -1, -1, 1, pObj);  // 往 -gx-gy 傾斜
  pObj.castShadow = true;
  object3d.add(pObj);
  const pFrag = new Mesh(pillarGeo, materials.toon({ color: '#4ab3d9', darkAnchor: 'fragment', name: 'pillarFragment' }));
  placePillar(0, 6, 1, 0, 0, pFrag);   // 往 +gx 傾斜（fragment 錨點：頂端會漏光）
  pFrag.castShadow = true;
  object3d.add(pFrag);
  const pMesh = new Mesh(pillarGeo, materials.toon({ color: '#d98e4a', darkAnchor: 'object', name: 'pillarObject' }));
  placePillar(1, 0, 0, 1, 0, pMesh);   // 一般 Mesh、object 錨點（往 +gy 傾斜）
  pMesh.castShadow = true;
  object3d.add(pMesh);

  const baseY = glowGroup.position.y;
  return {
    object3d,
    sync(state, dtMs, nowMs) {
      const bob = state?.bob !== false;
      glowGroup.position.y = baseY + (bob ? Math.sin(nowMs * 0.002) * 0.08 : 0);
      holo.rotation.y = nowMs * 0.0008;
    },
    dispose() {
      for (const geo of geos) geo.dispose();
      tufts.dispose(); pObj.dispose();
      disposeObject3D(object3d, { geometries: false });
    },
  };
}

/** 給 createHarness 的 setup */
export function setupEngineDemo(ctx) {
  const state = { bob: true };
  const view = createEngineDemoView(ctx);
  ctx.addView(view, state, 'EngineDemoView');
  return { view, state };
}
