// ████████████████████████████████████████████████████████████
// src/main.js — index.html 的進入點：把 Core、渲染引擎、邏輯與各 View 接起來
//   畫面與玩法＝原型「QB 3D 地形原型」，另外加上晝夜循環（同 v1.1：白天 5 分鐘、夜晚 30 秒）。
//   網址參數：?webgl=1 強制 WebGL2、?q=low|med|high 品質、?time=day|dusk|night 固定時段、
//            ?seed=數字 固定第一張地圖、?zoom=1.5 初始縮放、?shot=1 截圖模式（隱藏介面）。
//   這個檔只做「接線」，不放規則（規則在 src/logic）也不放美術（美術在各 View）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { COLS, ROWS, gridToWorld } from './core/units.js';
import { createEvents } from './core/events.js';
import { createTime } from './core/time.js';
import { createAssets } from './core/assets.js';
import { createWorld, clientToNdc } from './core/world.js';
import { assertView } from './core/view.js';
import { pickQuality } from './render/quality.js';
import { createRenderer } from './render/renderer.js';
import { createCamera } from './render/camera.js';
import { createLighting } from './render/lighting.js';
import { createPost } from './render/post.js';
import { createDayNight } from './render/daynight.js';
import materials from './render/materials.js';
import { createGame, MOVE_KEYS } from './logic/game.js';
import { createSceneView } from './scene/index.js';
import { acquireWater, releaseWater } from './scene/water.js';
import { createCharacterView } from './character/index.js';
import { createTreesView } from './trees/index.js';
import { createFxView } from './fx/index.js';
import { createHud, createEdgeHintView, showError } from './ui/index.js';

const params = new URLSearchParams(location.search);
const SHOT = params.has('shot');
if (SHOT) document.body.classList.add('shot');

async function main() {
  const quality = pickQuality();
  let R;
  try { R = await createRenderer({ quality }); }
  catch (e) { showError('這個瀏覽器無法啟動 WebGPU 或 WebGL2：' + e.message); throw e; }
  const { renderer, backend } = R;

  const scene = new THREE.Scene();
  const sky = materials.createSky(scene);
  const cam = createCamera();
  const lighting = createLighting(scene, quality);
  const post = createPost(renderer, scene, cam.camera, quality);
  const daynight = createDayNight();
  if (params.get('time')) daynight.setTimeOverride(params.get('time'));
  const time = createTime(), events = createEvents(), assets = createAssets();
  const world = createWorld({ camera: cam.camera });
  R.onResize(() => cam.fit());

  const seed = params.has('seed') ? Number(params.get('seed')) | 0 : undefined;
  const game = createGame({ events, seed }).start();
  const S = game.state;
  world.offset = S.mapOffset;

  const ctx = { scene, world, materials, assets, quality, events, time, camera: cam.camera, renderer };
  const sceneView = assertView(createSceneView(ctx), 'scene');
  const character = assertView(createCharacterView(ctx), 'character');
  const trees = assertView(createTreesView(ctx), 'trees');
  const fx = assertView(createFxView(ctx), 'fx');
  const edgeHint = assertView(createEdgeHintView(ctx), 'edgeHint');
  for (const v of [sceneView, character, trees, fx, edgeHint]) scene.add(v.object3d);
  const hud = createHud({ game, backend });

  events.on('map:changed', () => world.setMap(S.map, { blockers: S.trees }));
  world.setMap(S.map, { blockers: S.trees });
  events.on('pan:done', ({ sx, sz }) => { world.offset = S.mapOffset; cam.shift(-sx, -sz); });

  // ── 輸入：鍵盤 → game.input；點一下（沒拖曳、不是雙指）→ 點擊移動；滾輪／雙指縮放交給 camera ──
  window.addEventListener('keydown', e => { if (game.input.keyDown(e.key, e.repeat) && e.key.toLowerCase() in MOVE_KEYS) e.preventDefault(); });
  window.addEventListener('keyup', e => game.input.keyUp(e.key));
  window.addEventListener('blur', () => game.input.blur());
  const cvs = renderer.domElement;
  cam.attachControls(cvs);
  let tapCandidate = null;
  cvs.addEventListener('pointerdown', e => { tapCandidate = cam.isPinching() ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }; });
  cvs.addEventListener('pointermove', e => { if (cam.isPinching()) tapCandidate = null; });
  cvs.addEventListener('pointerup', e => {
    if (tapCandidate && tapCandidate.id === e.pointerId && Math.hypot(e.clientX - tapCandidate.x, e.clientY - tapCandidate.y) < 10) {
      const n = clientToNdc(cvs, e.clientX, e.clientY);
      const g = world.pickPlane(n.x, n.y, S.player.y);      // 打在角色腳底高度的平面（可點地圖外，給換地圖用）
      if (g) game.input.tap(g.gx, g.gy);
    }
    tapCandidate = null;
  });
  cvs.addEventListener('pointercancel', () => { tapCandidate = null; });
  if (params.has('zoom')) cam.snapZoom(Number(params.get('zoom')) || 1);

  // ── 等模型載入、先把材質都編譯好，避免第一次出現時卡頓（同原型）──
  await Promise.all([character.ready, trees.ready]);
  const frame = (dtMs) => {
    sceneView.sync(S, dtMs, time.nowMs);
    trees.sync(S, dtMs, time.nowMs);
    character.sync(S, dtMs, time.nowMs);
    fx.sync(S, dtMs, time.nowMs);
    edgeHint.sync(S, dtMs, time.nowMs, game.isTransitioning());
    hud.sync(S, game.isTransitioning());
    // 鏡頭：中心跟著轉場平移；放大時跟隨角色
    cam.center.set(S.cameraCenter.x, 0.2, S.cameraCenter.z);
    cam.setInstant(!!S.pan);
    const pp = character.object3d.position;
    cam.setFollowTarget(pp);
    cam.update(dtMs);
    lighting.update(cam.target, pp);
    post.focusOn(new THREE.Vector3(pp.x, Math.max(pp.y, 0), pp.z), new THREE.Vector3(pp.x, Math.max(pp.y, 0) + character.headHeight, pp.z), cam.follow);
    post.setTilt(S.tilt ? 1 : 0);
    // 晝夜與夜晚遮罩：遮罩以「玩家所在格中心」為準（同 v1.1 Math.round(player.gx)）
    daynight.update(time.nowMs).apply({ lighting, sky, uniforms: materials.U });
    const c = gridToWorld(Math.round(S.player.gx), Math.round(S.player.gy));
    materials.updateUniforms({ nowMs: time.nowMs, playerTileCenter: { x: c.x + S.mapOffset.x, z: c.z + S.mapOffset.z } });
  };
  frame(0);
  const warm = new THREE.Group(); scene.add(warm);
  fx.prewarm(warm);
  const spare = acquireWater(sceneView.current.water.depthTexture);   // 第二份海面材質（平移轉場時兩張地圖同時在畫面上）
  const spareMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), spare.material);
  spareMesh.position.set(0, -30, 0); warm.add(spareMesh);
  try { await renderer.compileAsync(scene, cam.camera); } catch (e) { console.warn('預先編譯略過：', e); }
  post.render();
  scene.remove(warm); spareMesh.geometry.dispose(); releaseWater(spare);
  for (const o of warm.children.slice()) warm.remove(o);

  let readyFrames = 0;
  renderer.setAnimationLoop(now => {
    const dtMs = time.tick(now);
    game.update(dtMs);
    frame(dtMs);
    post.render();
    if (++readyFrames === 3) window.__ready = true;
  });

  // 測試／除錯用：在主控台可用 __qb 查看狀態
  window.__qb = {
    state: S, game, backend, time, daynight, materials, camera: cam, post, world,
    get map() { return S.map; },
    get busy() { return game.isTransitioning(); },
    get trees() { return S.gen.trees; },
    get palms() { return trees.palms; },
    setZoom: z => cam.setZoom(z),
    setPlayer(gx, gy) { game.placePlayer(gx, gy); },
    setTime: t => daynight.setTimeOverride(t),
    tileScreen(gx, gy) {
      const w = gridToWorld(gx, gy);
      return cam.toScreen({ x: w.x + S.mapOffset.x, y: game.standHeightAt(gx, gy), z: w.z + S.mapOffset.z });
    },
    ready: true,
  };
}

main().catch(e => { console.error(e); if (!document.getElementById('err')?.textContent) showError('啟動失敗：' + e.message); });
