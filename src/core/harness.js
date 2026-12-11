// ████████████████████████████████████████████████████████████
// src/core/harness.js — 測試台：每個部件的 test/<module>.html 都用它
//
//   import { createHarness } from '../src/core/harness.js';
//   createHarness({
//     title: 'M4 椰子樹',
//     terrain: true,                         // 內建 8×8 測試地形（五種地形都有），預設 true
//     async setup(ctx) { ... ctx.root.add(view.object3d) ... },   // 可回傳 Promise（等 GLB）
//     update(dtMs, nowMs, ctx) { view.sync(ctx.state, dtMs, nowMs) },
//     gui(gui, ctx) { gui.add(...) },        // 加自己的 lil-gui 控制項
//   });
//
//   ctx = { scene, root, renderer, backend, camera, cam, lighting, post, daynight, world, materials, assets,
//           quality, events, time, gui, state, player, terrain }
//     root     加入你的物件的群組（turntable 模式會轉它）
//     state    假的遊戲狀態：{ player: { gx, gy, y, dir, walk, moving, swim }, maps: [], mapOffset: {x:0,z:0}, map }
//              map 是內建 8×8 地形（MAP[gy][gx]），座標系與正式遊戲相同（1 格 = 1 單位、地圖中心在原點）
//     player   假玩家：{ gx, gy, position: Vector3, marker }；夜晚遮罩以它所在格為中心
//
//   內建 GUI：時段（循環／白天／黃昏／夜晚＋時間滑桿）、縮放、品質、tilt-shift 強度、bloom、turntable、格線、
//            假玩家位置（滑桿，或在畫面上按住滑鼠拖曳）。
//   網址參數：?webgl=1、?q=low|med|high、?time=day|dusk|night、?zoom=1.6、?shot=1（截圖模式：藏 GUI，
//            準備好後設 window.__ready = true，tools/screenshot.mjs 會等這個）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import GUI from 'lil-gui';
import { COLS, ROWS, TILE_TOP, BASE_Y, WATER_Y, CYCLE_MS, standY } from './units.js';
import { createEvents } from './events.js';
import { createTime } from './time.js';
import { createAssets } from './assets.js';
import { createWorld, clientToNdc } from './world.js';
import { QUALITY, pickQuality } from '../render/quality.js';
import { createRenderer } from '../render/renderer.js';
import { createCamera, ZOOM_MIN, ZOOM_MAX } from '../render/camera.js';
import { createLighting } from '../render/lighting.js';
import { createPost } from '../render/post.js';
import { createDayNight, TIME_PRESETS } from '../render/daynight.js';
import materials from '../render/materials.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// 8×8 測試地形：左上深海 → 右下石地，五種都有，交界有高低落差
export const TEST_MAP = [
  [-1, -1, -1, 0, 0, 1, 1, 1],
  [-1, -1, 0, 0, 1, 1, 1, 2],
  [-1, 0, 0, 1, 1, 1, 2, 2],
  [0, 0, 1, 1, 1, 2, 2, 2],
  [0, 1, 1, 1, 2, 2, 2, 3],
  [1, 1, 1, 2, 2, 2, 3, 3],
  [1, 1, 2, 2, 2, 3, 3, 3],
  [1, 2, 2, 2, 3, 3, 3, 3],
];
const TEST_N = 8;
const TERRAIN_HEX = { '-1': 0x4a6b7d, '0': 0xd9c38c, '1': 0xf2d99c, '2': 0x6cba68, '3': 0xc0c4c9 };
// 測試地形的格子 → world（中心在原點）
export const testGridToWorld = (gx, gy) => ({ x: gx - (TEST_N - 1) / 2, z: gy - (TEST_N - 1) / 2 });

function buildTestTerrain() {
  const group = new THREE.Group(); group.name = 'testTerrain';
  const geos = [], mats = [];
  for (const key of Object.keys(TERRAIN_HEX)) {
    const cells = [];
    TEST_MAP.forEach((row, gy) => row.forEach((t, gx) => { if (String(t) === key) cells.push([gx, gy]); }));
    if (!cells.length) continue;
    const h = TILE_TOP[key] - BASE_Y;
    const geo = new RoundedBoxGeometry(1, h, 1, 3, 0.06); geos.push(geo);
    const mat = materials.toon({ color: TERRAIN_HEX[key], name: 'TestTile' + key }); mats.push(mat);
    const im = new THREE.InstancedMesh(geo, mat, cells.length);
    const m4 = new THREE.Matrix4();
    cells.forEach(([gx, gy], i) => { const w = testGridToWorld(gx, gy); im.setMatrixAt(i, m4.makeTranslation(w.x, BASE_Y + h / 2, w.z)); });
    im.castShadow = im.receiveShadow = true;
    group.add(im);
  }
  // 海面（簡化版：半透明，不是正式的海面 shader）
  const wGeo = new THREE.PlaneGeometry(TEST_N, TEST_N); wGeo.rotateX(-Math.PI / 2); geos.push(wGeo);
  const wMat = materials.unlit({ color: 0x2cb4e0, transparent: true, opacity: 0.62, name: 'TestWater' }); mats.push(wMat);
  const water = new THREE.Mesh(wGeo, wMat); water.position.y = WATER_Y; water.renderOrder = 1; group.add(water);
  const plGeo = new THREE.BoxGeometry(TEST_N, 0.24, TEST_N); geos.push(plGeo);
  const plMat = materials.toon({ color: 0x8a6846, name: 'TestPlinth' }); mats.push(plMat);
  const plinth = new THREE.Mesh(plGeo, plMat); plinth.position.y = BASE_Y - 0.12; plinth.receiveShadow = true; group.add(plinth);
  group.userData.dispose = () => { geos.forEach(g => g.dispose()); mats.forEach(m => m.dispose()); };
  return group;
}

export async function createHarness(opts = {}) {
  const params = new URLSearchParams(location.search);
  const SHOT = params.has('shot');
  const useTerrain = opts.terrain !== false;
  let quality = pickQuality();
  document.title = (opts.title ? opts.title + ' · ' : '') + 'QB 測試台';

  let R;
  try { R = await createRenderer({ quality }); }
  catch (e) { document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#1e3a5f;color:#fff">無法啟動 WebGPU / WebGL2：${e.message}</div>`); throw e; }
  const { renderer, backend } = R;
  const scene = new THREE.Scene();
  const sky = materials.createSky(scene);
  const extent = useTerrain ? { cols: TEST_N, rows: TEST_N, yMin: BASE_Y - 0.25, yMax: 1.6 } : (opts.extent ?? undefined);
  const cam = createCamera(extent ? { mapExtent: extent } : {});
  const lighting = createLighting(scene, quality);
  const post = createPost(renderer, scene, cam.camera, quality);
  const daynight = createDayNight();
  const time = createTime(), events = createEvents(), assets = createAssets();
  const world = createWorld({ camera: cam.camera });
  R.onResize(() => cam.fit());

  const root = new THREE.Group(); root.name = 'harnessRoot'; scene.add(root);
  const terrain = useTerrain ? buildTestTerrain() : null;
  if (terrain) scene.add(terrain);
  const grid = new THREE.GridHelper(TEST_N, TEST_N, 0x335566, 0x557788); grid.position.y = 0.88; grid.visible = false; scene.add(grid);

  // 假玩家：小膠囊，所在格就是夜晚遮罩的中心
  const tileAt = (gx, gy) => (TEST_MAP[gy] && TEST_MAP[gy][gx] !== undefined) ? TEST_MAP[gy][gx] : -2;
  const markerMat = materials.toon({ color: 0xe2a57a, name: 'FakePlayer' });
  const marker = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.5, 4, 12), markerMat);
  marker.geometry.translate(0, 0.41, 0); marker.castShadow = true; scene.add(marker);
  const player = { gx: 4, gy: 3, position: new THREE.Vector3(), marker, visible: true };
  const state = {
    player: { gx: 4, gy: 3, y: 0, dir: 1, walk: 0, moving: false, swim: false, t: 1, tx: 4, ty: 3 },
    maps: [], mapOffset: { x: 0, z: 0 }, map: TEST_MAP, trees: new Set(), edgeArm: null,
  };
  function placePlayer(gx, gy) {
    player.gx = Math.max(0, Math.min(TEST_N - 1, Math.round(gx))); player.gy = Math.max(0, Math.min(TEST_N - 1, Math.round(gy)));
    const t = tileAt(player.gx, player.gy), w = testGridToWorld(player.gx, player.gy), y = standY(t);
    player.position.set(w.x, y, w.z); marker.position.copy(player.position);
    Object.assign(state.player, { gx: player.gx, gy: player.gy, tx: player.gx, ty: player.gy, y, swim: t === -1 });
  }
  placePlayer(player.gx, player.gy);

  const ctx = { scene, root, renderer, backend, camera: cam.camera, cam, lighting, post, daynight, world, materials, assets,
    quality, events, time, gui: null, state, player, terrain, placePlayer, testGridToWorld, tileAt, TEST_MAP };

  // ── GUI ──
  const gui = new GUI({ title: (opts.title || 'QB 測試台') + ` · ${backend}` });
  ctx.gui = gui;
  const P = {
    時段: params.get('time') || '循環', 時間: 0, 縮放: Number(params.get('zoom')) || 1, 品質: quality.name,
    景深: 1, bloom: 0.35, turntable: false, 格線: false, 假玩家: true, 玩家gx: player.gx, 玩家gy: player.gy, 時間倍速: 1,
  };
  const applyTime = () => {
    if (P.時段 === '循環') daynight.setTimeOverride(null);
    else if (P.時段 === '自訂') daynight.setTimeOverride(P.時間);
    else daynight.setTimeOverride({ 白天: 'day', 黃昏: 'dusk', 夜晚: 'night' }[P.時段] ?? P.時段);
  };
  const fT = gui.addFolder('晝夜');
  fT.add(P, '時段', ['循環', '白天', '黃昏', '夜晚', '自訂', 'day', 'dusk', 'night']).onChange(applyTime);
  fT.add(P, '時間', 0, CYCLE_MS, 100).name('時間（ms，自訂）').onChange(() => { P.時段 = '自訂'; applyTime(); fT.controllersRecursive().forEach(c => c.updateDisplay()); });
  fT.add(P, '時間倍速', 0, 60, 1).onChange(v => time.setScale(v));
  const fV = gui.addFolder('畫面');
  fV.add(P, '縮放', ZOOM_MIN, ZOOM_MAX, 0.01).onChange(v => cam.setZoom(v));
  fV.add(P, '品質', Object.keys(QUALITY)).onChange(v => { quality = QUALITY[v]; ctx.quality = quality; R.setQuality(quality); lighting.setQuality(quality); post.setQuality(quality); });
  fV.add(P, '景深', 0, 1, 0.01).name('tilt-shift 強度').onChange(v => post.setTilt(v));
  fV.add(P, 'bloom', 0, 2, 0.01).onChange(v => { if (post.bloom) post.bloom.strength.value = v; });
  fV.add(P, 'turntable');
  fV.add(P, '格線').onChange(v => { grid.visible = v; });
  const fP = gui.addFolder('假玩家（夜晚遮罩中心，可在畫面上拖曳）');
  fP.add(P, '假玩家').name('顯示').onChange(v => { marker.visible = v; });
  const cgx = fP.add(P, '玩家gx', 0, TEST_N - 1, 1).onChange(v => placePlayer(v, player.gy));
  const cgy = fP.add(P, '玩家gy', 0, TEST_N - 1, 1).onChange(v => placePlayer(player.gx, v));
  if (opts.gui) opts.gui(gui, ctx);
  if (SHOT) gui.hide();
  applyTime();
  if (P.縮放 !== 1) cam.snapZoom(P.縮放);

  // 在畫面上拖曳假玩家（只在沒按 Shift 時；Shift+拖曳留給部件自己用）
  const cvs = renderer.domElement;
  cam.attachControls(cvs);
  let dragging = false;
  const dragTo = e => {
    const n = clientToNdc(cvs, e.clientX, e.clientY);
    const g = world.pickPlane(n.x, n.y, 0.3);
    if (!g) return;
    // world.pickPlane 回傳正式地圖（20×18）的格座標，換成 8×8 測試地形的格座標
    placePlayer(g.gx - (COLS - TEST_N) / 2, g.gy - (ROWS - TEST_N) / 2);
    P.玩家gx = player.gx; P.玩家gy = player.gy; cgx.updateDisplay(); cgy.updateDisplay();
  };
  cvs.addEventListener('pointerdown', e => { if (e.button === 0 && !e.shiftKey && !cam.isPinching()) { dragging = true; dragTo(e); } });
  cvs.addEventListener('pointermove', e => { if (dragging && !cam.isPinching()) dragTo(e); });
  window.addEventListener('pointerup', () => { dragging = false; });

  if (opts.setup) await opts.setup(ctx);

  const frame = dtMs => {
    if (P.turntable) root.rotation.y += dtMs * 0.0004;
    cam.setFollowTarget(player.position);
    cam.update(dtMs);
    lighting.update(cam.target, player.position);
    post.focusOn(player.position, player.position.clone().setY(player.position.y + 1.85), cam.follow);
    daynight.update(time.nowMs).apply({ lighting, sky, uniforms: materials.U });
    materials.updateUniforms({ nowMs: time.nowMs, playerTileCenter: { x: player.position.x, z: player.position.z } });
    if (opts.update) opts.update(dtMs, time.nowMs, ctx);
  };
  frame(0);
  try { await renderer.compileAsync(scene, cam.camera); } catch (e) { console.warn('預先編譯略過：', e); }
  let n = 0;
  renderer.setAnimationLoop(now => {
    const dt = time.tick(now);
    frame(dt);
    post.render();
    if (++n === 4) { window.__ready = true; events.emit('harness:ready'); }
  });
  window.__harness = ctx;
  return ctx;
}

export { TIME_PRESETS };
