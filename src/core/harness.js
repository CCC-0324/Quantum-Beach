// ═══════════════════════════════════════════════════════════════════════════
// src/core/harness.js — 部件測試台框架
// ───────────────────────────────────────────────────────────────────────────
//   import { createHarness } from '../src/core/harness.js';
//   createHarness({
//     title: 'M5 植物',
//     async setup(ctx) {                    // 建立 View、加到 ctx.stage
//       const view = createGrassView(ctx);
//       ctx.stage.add(view.object3d);
//       ctx.views.push({ view, state: () => myFakeState });
//     },
//     update(dtMs, nowMs) { ... },          // 每幀（可省略）
//     gui(gui, ctx) { ... },                // 在「部件」資料夾加控制項（可省略）
//   });
//
// 一行建立：renderer、camera、lighting、post、daynight、lil-gui、8×8 測試地形、
// 假玩家（夜晚光圈中心）。ctx 內容見 docs/ARCHITECTURE.md §測試台。
//
// URL 參數：?webgl=1 ?q=low|med|high ?shot=1 ?time=day|dusk|night|0..1
//           ?zoom=1.8 ?player=9,8 ?turntable=1 ?grid=1 ?tilt=0..1 ?terrain=0
//           ?map=full（20×18 全圖測試島，預設縮放 1×，檢查構圖用）
//           ?offscreen=1（畫到 RenderTarget，供 window.__captureFrame() 讀回；截圖工具 --webgpu 使用）
// 場景就緒（setup 完成並渲染數幀）後設定 window.__ready = true（截圖工具等待它）。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Scene, Group, Mesh, InstancedMesh, RenderTarget, Vector2, BoxGeometry, PlaneGeometry, ConeGeometry, SphereGeometry,
  Matrix4, Vector3, BufferGeometry, Float32BufferAttribute, LineSegments, LineBasicNodeMaterial,
} from 'three/webgpu';
import GUI from 'lil-gui';
import { createEvents } from './events.js';
import { createTime } from './time.js';
import { createWorld } from './world.js';
import { createAssets } from './assets.js';
import { assertView } from './view.js';
import {
  COLS, ROWS, TERRAIN, TOP_Y, SEABED_Y, BASE_Y, WATER_Y, HALF_COLS, HALF_ROWS, gridToWorld, topY,
} from './units.js';
import { createQuality, QUALITY_LEVELS } from '../render/quality.js';
import { createRenderer } from '../render/renderer.js';
import { createCameraRig, MIN_ZOOM, MAX_ZOOM } from '../render/camera.js';
import { createLighting } from '../render/lighting.js';
import { createMaterials } from '../render/materials.js';
import { createPost } from '../render/post.js';
import { createDayNight } from '../render/daynight.js';

/** 測試地形區域：8×8，置於地圖中央（格子 gx 6..13、gy 5..12） */
export const TEST_AREA = Object.freeze({ gx0: 6, gy0: 5, size: 8 });

/** 測試地形用的暫定配色（真實地形由 M2 負責；色票見 docs/ART_DIRECTION.md） */
export const TEST_TERRAIN_COLORS = Object.freeze({
  '-1': { water: '#1b4f7a', bed: '#2c4a5a' },
  '0': { water: '#38bdf8', bed: '#d9c38d' },
  '1': { top: '#f2d79b' },
  '2': { top: '#62c97c' },
  '3': { top: '#bcc2ca' },
});

/**
 * 建立 8×8 測試地形地圖：5 種地形各占一條斜帶（後高前低：石→草→沙→淺海→深海）。
 * 其餘格子為 VOID（-2）。
 */
export function makeTestMap() {
  const map = [];
  for (let gy = 0; gy < ROWS; gy++) map.push(new Array(COLS).fill(TERRAIN.VOID));
  const { gx0, gy0, size } = TEST_AREA;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = x + y; // 0..14，螢幕上由上到下
      const type = s <= 2 ? 3 : s <= 5 ? 2 : s <= 8 ? 1 : s <= 11 ? 0 : -1;
      map[gy0 + y][gx0 + x] = type;
    }
  }
  return map;
}

/**
 * 20×18 全圖測試島（?map=full）：用來檢查縮放 1× 的構圖（地圖剛好填滿 16:9）。
 * 由中心向外：石→草→沙→淺海→深海，邊緣加一點確定性雜訊。
 */
export function makeFullTestMap() {
  const map = [];
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let gy = 0; gy < ROWS; gy++) {
    const row = [];
    for (let gx = 0; gx < COLS; gx++) {
      const dx = (gx - HALF_COLS) / (COLS / 2), dy = (gy - HALF_ROWS) / (ROWS / 2);
      const d = Math.hypot(dx, dy) + (hash(gx, gy) - 0.5) * 0.18;
      row.push(d < 0.22 ? 3 : d < 0.42 ? 2 : d < 0.62 ? 1 : d < 0.82 ? 0 : -1);
    }
    map.push(row);
  }
  return map;
}

/** 以簡單方塊建立地形（每種地形一個 InstancedMesh）。回傳 { group, rebuild(), dispose() } */
export function createTestTerrain(world, materials) {
  const group = new Group();
  group.name = 'TestTerrain';
  const box = new BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0); // 底面在 y = 0，方便以 scale.y 拉高
  const plane = new PlaneGeometry(1, 1);
  plane.rotateX(-Math.PI / 2);
  const meshes = [];
  const m4 = new Matrix4();
  const p = { x: 0, y: 0, z: 0 };

  function rebuild() {
    for (const m of meshes) { m.removeFromParent(); m.dispose(); }
    meshes.length = 0;
    const cells = { '-1': [], '0': [], '1': [], '2': [], '3': [] };
    world.forEachTile((gx, gy, t) => { if (cells[t]) cells[t].push([gx, gy]); });
    const addInstanced = (geo, mat, list, matrixFn, name, shadows = true) => {
      if (!list.length) return;
      const im = new InstancedMesh(geo, mat, list.length);
      im.name = name;
      list.forEach(([gx, gy], i) => { gridToWorld(gx, gy, undefined, p); im.setMatrixAt(i, matrixFn(p, gx, gy)); });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = shadows; im.receiveShadow = true;
      group.add(im);
      meshes.push(im);
    };
    for (const t of [1, 2, 3]) {
      const mat = materials.toon({ color: TEST_TERRAIN_COLORS[t].top, name: `testTerrain${t}`, outlineWidth: 0.8 });
      const h = TOP_Y[t] - BASE_Y;
      addInstanced(box, mat, cells[t], (q) => m4.makeScale(1, h, 1).setPosition(q.x, BASE_Y, q.z), `terrain_${t}`);
    }
    for (const t of [0, -1]) {
      const bed = materials.toon({ color: TEST_TERRAIN_COLORS[t].bed, name: `testSeabed${t}`, outline: false });
      const h = SEABED_Y[t] - BASE_Y;
      addInstanced(box, bed, cells[t], (q) => m4.makeScale(1, h, 1).setPosition(q.x, BASE_Y, q.z), `seabed_${t}`);
      const water = materials.waterSurface({ color: TEST_TERRAIN_COLORS[t].water, opacity: t === -1 ? 0.9 : 0.72, name: `testWater${t}` });
      addInstanced(plane, water, cells[t], (q) => m4.makeTranslation(q.x, WATER_Y, q.z), `water_${t}`, false);
    }
  }
  rebuild();
  return {
    group,
    rebuild,
    dispose() {
      for (const m of meshes) m.dispose();
      box.dispose(); plane.dispose();
      group.removeFromParent();
    },
  };
}

/** 格線（每格頂面的方框）；除錯用，不受夜晚遮罩影響 */
function createGrid(world) {
  const mat = new LineBasicNodeMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
  const lines = new LineSegments(new BufferGeometry(), mat);
  lines.name = 'GridLines';
  lines.renderOrder = 10;
  let builtVersion = -1;
  function rebuild() {
    const pos = [];
    world.forEachTile((gx, gy, t) => {
      if (t === TERRAIN.VOID) return;
      const x = gx - HALF_COLS, z = gy - HALF_ROWS, y = topY(t) + 0.004;
      const a = [x - 0.5, y, z - 0.5], b = [x + 0.5, y, z - 0.5], c = [x + 0.5, y, z + 0.5], d = [x - 0.5, y, z + 0.5];
      pos.push(...a, ...b, ...b, ...c, ...c, ...d, ...d, ...a);
    });
    lines.geometry.dispose();
    lines.geometry = new BufferGeometry();
    lines.geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
    builtVersion = world.version;
  }
  return {
    lines,
    update() { if (lines.visible && builtVersion !== world.version) rebuild(); },
    dispose() { lines.geometry.dispose(); mat.dispose(); lines.removeFromParent(); },
  };
}

const STYLE = `
html,body{margin:0;height:100%;overflow:hidden;background:#000;font-family:'Segoe UI',system-ui,sans-serif}
#qb-app{position:fixed;inset:0}
#qb-title{position:fixed;left:12px;top:10px;color:#fff;font-size:13px;background:rgba(0,0,0,.45);
  padding:6px 12px;border-radius:14px;pointer-events:none;user-select:none;line-height:1.35}
#qb-title b{font-size:14px}
#qb-error{position:fixed;left:12px;bottom:12px;right:12px;max-height:40%;overflow:auto;color:#fff;
  background:rgba(160,20,20,.9);font:12px/1.4 monospace;padding:10px;border-radius:8px;white-space:pre-wrap;display:none;z-index:10}
.qb-shot .lil-gui,.qb-shot #qb-title{display:none!important}
`;

/**
 * @param {Object} opts
 * @param {string} [opts.title]
 * @param {(ctx:any) => (void|Promise<void>)} [opts.setup]
 * @param {(dtMs:number, nowMs:number, ctx:any) => void} [opts.update]
 * @param {(gui:any, ctx:any) => void} [opts.gui]
 * @param {boolean} [opts.terrain=true]   顯示內建測試地形
 * @param {number} [opts.zoom=2.0]        預設縮放（8×8 測試地形剛好入鏡）
 * @param {{gx:number, gy:number}} [opts.player]  假玩家初始位置
 * @param {number[][]} [opts.map]         自訂地圖（取代測試地形的地圖資料）
 */
export async function createHarness(opts = {}) {
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot') === '1';
  const title = opts.title ?? 'Quantum-Beach 測試台';
  document.title = title;

  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  if (shot) document.documentElement.classList.add('qb-shot');
  const app = document.createElement('div');
  app.id = 'qb-app';
  document.body.appendChild(app);
  const titleEl = document.createElement('div');
  titleEl.id = 'qb-title';
  document.body.appendChild(titleEl);
  const errorEl = document.createElement('div');
  errorEl.id = 'qb-error';
  document.body.appendChild(errorEl);
  const showError = (msg) => {
    errorEl.style.display = 'block';
    errorEl.textContent += (errorEl.textContent ? '\n' : '') + msg;
    window.__errors = window.__errors || [];
    window.__errors.push(String(msg));
  };
  window.addEventListener('error', (e) => showError(`Error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => showError(`Unhandled: ${e.reason?.stack || e.reason}`));

  try {
    return await buildHarness(opts, { params, shot, title, app, titleEl, showError });
  } catch (err) {
    showError(err?.stack || String(err));
    window.__error = String(err);
    throw err;
  }
}

async function buildHarness(opts, env) {
  const { params, shot, title, app, titleEl } = env;
  const events = createEvents();
  const quality = createQuality({ events });
  const time = createTime();
  const rendererCtl = await createRenderer({ container: app, quality });
  const { renderer } = rendererCtl;
  const scene = new Scene();
  scene.name = 'HarnessScene';
  const materials = createMaterials({ events });
  const fullMap = params.get('map') === 'full';
  const world = createWorld({ events, map: opts.map ?? (fullMap ? makeFullTestMap() : makeTestMap()) });
  const cameraRig = createCameraRig({ rendererCtl, zoom: Number(params.get('zoom')) || (fullMap ? 1 : opts.zoom || 2.0) });
  world.camera = cameraRig.camera;
  cameraRig.attachControls(rendererCtl.canvas);
  const lighting = createLighting({ scene, quality });
  lighting.setSunCenter(new Vector3(0, 0, 0));
  materials.setSunDirection(lighting.sunDirection);
  const daynight = createDayNight({ scene, time, lighting, materials });
  const post = createPost({ renderer, scene, camera: cameraRig.camera, quality, materials });
  const assets = createAssets({ materials });

  const stage = new Group();
  stage.name = 'Stage';
  scene.add(stage);

  // ── 測試地形 ──
  const terrain = createTestTerrain(world, materials);
  scene.add(terrain.group);
  terrain.group.visible = opts.terrain !== false && params.get('terrain') !== '0';
  events.on('world:change', () => terrain.rebuild());

  // ── 格線 ──
  const grid = createGrid(world);
  scene.add(grid.lines);
  grid.lines.visible = params.get('grid') === '1';

  // ── 假玩家（夜晚光圈中心）──
  const pp = (params.get('player') || '').split(',').map(Number);
  const player = {
    gx: Number.isFinite(pp[0]) && pp.length === 2 ? pp[0] : (opts.player?.gx ?? TEST_AREA.gx0 + 3),
    gy: Number.isFinite(pp[1]) && pp.length === 2 ? pp[1] : (opts.player?.gy ?? TEST_AREA.gy0 + 4),
    dir: 2,
  };
  const playerWorld = new Vector3();
  const marker = new Group();
  marker.name = 'FakePlayerMarker';
  const markerMat = materials.toon({ color: '#ff7a59', name: 'fakePlayer' });
  const cone = new Mesh(new ConeGeometry(0.16, 0.45, 12), markerMat);
  cone.rotation.x = Math.PI; // 倒錐（尖端朝下）
  cone.position.y = 0.3;
  const head = new Mesh(new SphereGeometry(0.13, 16, 12), markerMat);
  head.position.y = 0.62;
  cone.castShadow = head.castShadow = true;
  marker.add(cone, head);
  scene.add(marker);

  // ── 時間 ──
  const tParam = params.get('time');
  if (tParam !== null) daynight.setTimeOverride(tParam);

  // ── ctx ──
  const ctx = {
    // View 契約要求的欄位
    scene, world, materials, assets, quality, events, time,
    // 測試台額外提供
    renderer, rendererCtl, camera: cameraRig.camera, cameraRig, lighting, post, daynight,
    stage, terrain, grid, player, playerWorld, marker, gui: null, testArea: TEST_AREA,
    /** 由 harness 每幀呼叫 sync 的 View 清單：{ view, state: any | () => any } */
    views: [],
    shot,
    /** 方便：註冊一個 View 並加到 stage */
    addView(view, state, name = 'view') {
      assertView(view, name);
      stage.add(view.object3d);
      ctx.views.push({ view, state });
      return view;
    },
  };
  window.__harness = ctx;

  // ── 點擊 / 拖曳移動假玩家 ──
  const ui = {
    clickMovesPlayer: true,
    turntable: params.get('turntable') === '1',
    turntableSpeed: 0.6, // rad/s
    timeMode: tParam !== null ? 'manual' : 'auto',
    timeT: daynight.nightFactor,
    followPlayer: true,
    showMarker: true,
  };
  const canvas = rendererCtl.canvas;
  const activePointers = new Set();
  let dragging = false;
  const pickAt = (e) => {
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    return world.pickTile(nx, ny);
  };
  canvas.addEventListener('pointerdown', (e) => {
    activePointers.add(e.pointerId);
    if (activePointers.size > 1) { dragging = false; return; }
    if (e.button !== 0) return;
    const hit = pickAt(e);
    if (hit) {
      events.emit('harness:pick', hit);
      if (ui.clickMovesPlayer) { player.gx = hit.gx; player.gy = hit.gy; dragging = true; }
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging || activePointers.size > 1) return;
    const hit = pickAt(e);
    if (hit) { player.gx = hit.gx; player.gy = hit.gy; }
  });
  const endPointer = (e) => { activePointers.delete(e.pointerId); if (activePointers.size === 0) dragging = false; };
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);

  // ── GUI ──
  const gui = new GUI({ title });
  ctx.gui = gui;
  const fTime = gui.addFolder('時間（晝夜）');
  const phaseInfo = { phase: '', nightFactor: 0 };
  fTime.add(ui, 'timeMode', { '自動（v1.1 週期）': 'auto', '手動': 'manual' }).name('模式').onChange((m) => {
    if (m === 'auto') daynight.setTimeOverride(null); else daynight.setTimeOverride(ui.timeT);
  });
  fTime.add(ui, 'timeT', 0, 1, 0.01).name('白天 ← 黃昏 → 夜晚').listen().onChange((t) => {
    ui.timeMode = 'manual'; daynight.setTimeOverride(t);
  });
  const setT = (t) => { ui.timeMode = 'manual'; ui.timeT = t; daynight.setTimeOverride(t); };
  fTime.add({ day: () => setT(0) }, 'day').name('☀ 白天');
  fTime.add({ dusk: () => setT(0.5) }, 'dusk').name('🌇 黃昏');
  fTime.add({ night: () => setT(1) }, 'night').name('🌙 夜晚');
  fTime.add(phaseInfo, 'phase').name('phase').listen().disable();
  fTime.add(phaseInfo, 'nightFactor', 0, 1).name('nightFactor').listen().disable();
  fTime.add(time, 'timeScale', 0, 50, 0.5).name('時間倍率');
  fTime.add(time, 'paused').name('暫停');

  const fCam = gui.addFolder('鏡頭');
  fCam.add(cameraRig, 'targetZoom', MIN_ZOOM, MAX_ZOOM, 0.01).name('縮放').listen();
  fCam.add(ui, 'followPlayer').name('放大時跟隨假玩家').onChange((v) => cameraRig.setFollowTarget(v ? playerWorld : null));

  const fQ = gui.addFolder('品質 / 後製');
  const qProxy = { level: quality.level };
  fQ.add(qProxy, 'level', QUALITY_LEVELS).name('品質').onChange((lv) => quality.set(lv));
  const postParams = post.params;
  fQ.add(postParams, 'tiltShift', 0, 1, 0.01).name('tilt-shift 強度');
  fQ.add(postParams, 'tiltShiftMaxPx', 0, 16, 0.5).name('tilt-shift 最大半徑 px');
  fQ.add(postParams, 'tiltShiftBand', 0, 0.5, 0.01).name('焦點帶半寬');
  fQ.add(postParams, 'bloomStrength', 0, 3, 0.01).name('bloom 強度');
  fQ.add(postParams, 'bloomThreshold', 0, 1, 0.01).name('bloom 閾值');
  fQ.add(postParams, 'vignette', 0, 1, 0.01).name('vignette');
  fQ.add(postParams, 'saturation', 0, 2, 0.01).name('飽和度補償');
  fQ.add(postParams, 'outlinePx', 0, 4, 0.05).name('輪廓線寬 px');
  fQ.close();

  const fView = gui.addFolder('檢視');
  fView.add(ui, 'turntable').name('轉盤模式（stage 物件自轉）');
  fView.add(ui, 'turntableSpeed', -3, 3, 0.05).name('轉速 rad/s');
  fView.add(grid.lines, 'visible').name('顯示格線');
  fView.add(terrain.group, 'visible').name('顯示測試地形');

  const fPlayer = gui.addFolder('假玩家（夜晚光圈中心）');
  fPlayer.add(player, 'gx', 0, COLS - 1, 1).listen();
  fPlayer.add(player, 'gy', 0, ROWS - 1, 1).listen();
  fPlayer.add(ui, 'clickMovesPlayer').name('點擊/拖曳地形移動');
  fPlayer.add(ui, 'showMarker').name('顯示標記');

  const fInfo = gui.addFolder('資訊');
  const info = { backend: rendererCtl.backend, fps: 0, drawCalls: 0 };
  fInfo.add(info, 'backend').disable();
  fInfo.add(info, 'fps').listen().disable();
  fInfo.add(info, 'drawCalls').listen().disable();
  fInfo.close();

  events.on('quality:change', () => {
    rendererCtl.applyQuality();
    lighting.applyQuality();
    post.rebuild();
    updateTitle();
  });

  if (shot) gui.hide();
  cameraRig.setFollowTarget(playerWorld);
  if (params.get('tilt') !== null) postParams.tiltShift = Number(params.get('tilt'));

  function updateTitle() {
    titleEl.innerHTML = `<b>${title}</b><br>${rendererCtl.backend.toUpperCase()} · q=${quality.level} · ${info.fps} fps`;
  }
  updateTitle();

  // ── 部件 setup ──
  if (opts.setup) await opts.setup(ctx);
  if (opts.gui) opts.gui(gui.addFolder('部件'), ctx);
  for (const { view } of ctx.views) assertView(view);

  // ── 離屏模式（headless WebGPU 無法呈現到畫布時，由截圖工具讀回像素）──
  const _size = new Vector2();
  const offscreen = params.get('offscreen') === '1' ? new RenderTarget(1, 1, { depthBuffer: false }) : null;
  if (offscreen) {
    offscreen.texture.name = 'HarnessOffscreen';
    /** 讀回最近一幀：{ width, height, rowBytes, flipY, data: base64 RGBA8（sRGB） } */
    window.__captureFrame = async () => {
      const w = offscreen.width, h = offscreen.height;
      const px = await renderer.readRenderTargetPixelsAsync(offscreen, 0, 0, w, h);
      const bytes = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return { width: w, height: h, rowBytes: bytes.length / h, flipY: rendererCtl.backend !== 'webgpu', data: btoa(bin) };
    };
  }

  // ── 主迴圈 ──
  let framesAfterSetup = 0;
  let fpsAcc = 0, fpsFrames = 0;
  let turntableAngle = 0;
  const tickFrame = () => {
    const now = performance.now();
    const dt = time.tick(now);
    daynight.update();
    phaseInfo.phase = daynight.phase;
    phaseInfo.nightFactor = daynight.nightFactor;
    if (ui.timeMode === 'manual') ui.timeT = daynight.nightFactor;

    materials.setPlayerCell(player.gx, player.gy);
    world.gridToWorld(player.gx, player.gy, playerWorld);
    lighting.setPlayerPosition(playerWorld);
    marker.position.copy(playerWorld);
    marker.visible = ui.showMarker;
    materials.update(time, renderer.getPixelRatio());

    if (opts.update) opts.update(time.dtMs, time.nowMs, ctx);
    for (const entry of ctx.views) {
      const st = typeof entry.state === 'function' ? entry.state() : entry.state;
      entry.view.sync(st, time.dtMs, time.nowMs);
    }

    if (ui.turntable) turntableAngle += (ui.turntableSpeed * dt) / 1000;
    for (const child of stage.children) child.rotation.y = ui.turntable ? turntableAngle : 0;

    grid.update();
    cameraRig.update(time.dtMs || 16);
    post.setFocusY(cameraRig.worldToScreenUV(playerWorld).y);
    if (offscreen) {
      renderer.getDrawingBufferSize(_size);
      if (offscreen.width !== _size.x || offscreen.height !== _size.y) offscreen.setSize(_size.x, _size.y);
      renderer.setRenderTarget(offscreen);
      post.render(renderer.getPixelRatio());
      renderer.setRenderTarget(null);
    } else {
      post.render(renderer.getPixelRatio());
    }

    info.drawCalls = renderer.info.render.drawCalls ?? renderer.info.render.calls ?? 0;
    fpsAcc += dt; fpsFrames++;
    if (fpsAcc >= 500) { info.fps = Math.round((fpsFrames * 1000) / fpsAcc); fpsAcc = 0; fpsFrames = 0; updateTitle(); }
    framesAfterSetup++;
    if (framesAfterSetup === 6) window.__ready = true;
  };
  renderer.setAnimationLoop(tickFrame);
  ctx.dispose = () => {
    renderer.setAnimationLoop(null);
    for (const { view } of ctx.views) view.dispose();
    terrain.dispose();
    grid.dispose();
    post.dispose();
    lighting.dispose();
    materials.dispose();
    rendererCtl.dispose();
    gui.destroy();
  };
  return ctx;
}
