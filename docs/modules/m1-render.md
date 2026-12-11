# M1 渲染引擎

> WebGPURenderer（自動退回 WebGL2）+ 固定等角正交鏡頭 + toon 材質系統與夜晚遮罩 +
> 晝夜光照 + 後製（輪廓、bloom、tilt-shift、vignette）+ 品質分級。

- 分支：`m0-m1-foundation`
- 資料夾：`src/render/`
- 測試台：`test/engine.html`
- 截圖：`docs/screens/m1/`
- v1.1 參考：§ 00b（晝夜與夜晚遮罩）、fillStyle 變暗攔截器、§ 20（地板色階）、§ 25（主迴圈繪製順序）

規則的完整說明在 `docs/ARCHITECTURE.md` §6、§9–§12；美術數值在 `docs/ART_DIRECTION.md`。

## 截圖

| 白天 | 黃昏 | 夜晚 |
|---|---|---|
| ![](../screens/m1/engine-day.png) | ![](../screens/m1/engine-dusk.png) | ![](../screens/m1/engine-night.png) |

| 全圖構圖（縮放 1×，`?map=full`） | 夜晚放大 2.5× | WebGPU 後端（夜晚） |
|---|---|---|
| ![](../screens/m1/engine-fullmap-day.png) | ![](../screens/m1/engine-zoom-night.png) | ![](../screens/m1/engine-webgpu-night.png) |

畫面內容（`src/render/demo.js`）：4 個 toon 方塊（石、草、沙、淺海色）、發光球（glow + bloom）、
全息膠囊（hologram）、隨風擺動的草叢（InstancedMesh + `wind`）、4 根傾斜柱
（示範 `darkAnchor`：`'object'` 的柱子在 3 格外整根全黑；左下那根是 `'fragment'`，頂端伸進可見範圍會被看見）。
夜晚圖中發光球右半邊被擋住，是因為前方那根 `'object'` 柱子整根全黑（剪影，ARCHITECTURE §18）。
橘色倒錐 + 球是測試台的假玩家；夜晚光圈以它所在的格子為中心（可點擊/拖曳地形移動）。

## State 契約

M1 不讀遊戲狀態。主程式每幀提供：

| 呼叫 | 來源 |
|---|---|
| `cycle.update(nowMs)`（daynight 內部呼叫） | v1.1 `nightFactor` / `nightPhase`（同一個 `createDayCycle` 也交給 M9） |
| `materials.setPlayerCell(player.gx, player.gy)` | v1.1 `player`（內部四捨五入，同 `nightDarkAt`） |
| `lighting.setPlayerPosition(v)` | 玩家 world 座標（夜燈） |
| `cameraRig.setFollowTarget(v)` | 玩家 world 座標（放大時跟隨） |
| `post.setFocusY(cameraRig.worldToScreenUV(v).y)` | tilt-shift 焦點 |
| `materials.setQuantum(world.quantum ? 1 : 0)`、`cycle.setSuppressed(world.quantum)` | v1.1 `isQuantumMap` |

## 對外 API

### 建立順序（整合用最小主程式；`src/core/harness.js` 的 `buildHarness` 是完整範例）

```js
import { Scene, Vector3 } from 'three/webgpu';
import { createEvents } from './core/events.js';
import { createTime, createDayCycle } from './core/time.js';
import { createWorld } from './core/world.js';
import { createAssets } from './core/assets.js';
import { createQuality } from './render/quality.js';
import { createRenderer } from './render/renderer.js';
import { createMaterials } from './render/materials.js';
import { createCameraRig } from './render/camera.js';
import { createLighting } from './render/lighting.js';
import { createDayNight } from './render/daynight.js';
import { createPost } from './render/post.js';

const events = createEvents();
const quality = createQuality({ events });
const time = createTime();
const rendererCtl = await createRenderer({ container: document.body, quality });
const { renderer } = rendererCtl;
const scene = new Scene();
const materials = createMaterials({ events });
const world = createWorld({ events, map: MAP });
const cameraRig = createCameraRig({ rendererCtl, zoom: 1 });
world.camera = cameraRig.camera;
cameraRig.attachControls(rendererCtl.canvas);
const lighting = createLighting({ scene, quality });
materials.setSunDirection(lighting.sunDirection);
const cycle = createDayCycle(time.nowMs);
const daynight = createDayNight({ scene, time, lighting, materials, cycle });
const post = createPost({ renderer, scene, camera: cameraRig.camera, quality, materials });
const assets = createAssets({ materials });
events.on('quality:change', () => { rendererCtl.applyQuality(); lighting.applyQuality(); post.rebuild(); });

const ctx = { scene, world, materials, assets, quality, events, time };
// ...建立各部件 View，scene.add(view.object3d)...

const playerWorld = new Vector3();
renderer.setAnimationLoop(() => {
  time.tick(performance.now());
  daynight.update();                                    // 內部 cycle.update(time.nowMs)
  // logic.update(time.dtMs, time.nowMs, cycle);        // M9
  materials.setPlayerCell(player.gx, player.gy);
  world.gridToWorld(player.gx, player.gy, playerWorld);
  lighting.setPlayerPosition(playerWorld);
  cameraRig.setFollowTarget(playerWorld);
  materials.update(time, renderer.getPixelRatio());
  for (const v of views) v.sync(state, time.dtMs, time.nowMs);
  cameraRig.update(time.dtMs);
  post.setFocusY(cameraRig.worldToScreenUV(playerWorld).y);
  post.render(renderer.getPixelRatio());
});
```

### renderer.js

`await createRenderer({ container, canvas?, quality, forceWebGL? })` →
`{ renderer, canvas, backend: 'webgpu'|'webgl2', width, height, onResize(fn) → off, resize(), applyQuality(), dispose() }`。
AgX、sRGB 輸出、`PCFShadowMap`、清除色黑。`?webgl=1` 強制 WebGL2。

### camera.js

`createCameraRig({ rendererCtl, zoom = 1 })` →
`{ camera, zoom, targetZoom, target, followTauMs, zoomTauMs, setZoom(z, immediate?), zoomBy(f), setFollowTarget(v|null), update(dtMs), snap(), worldToNdc(v, out?), worldToScreenUV(v, out?), attachControls(dom) → detach, dispose() }`。
常數：`MIN_ZOOM 0.8`、`MAX_ZOOM 2.5`、`CAMERA_OFFSET_DIR`、`SCREEN_RIGHT`、`SCREEN_UP`、`DEFAULT_TARGET`。

### lighting.js

`createLighting({ scene, quality })` →
`{ group, sun, hemi, playerLight, sunDirection, setSunCenter(v), setPlayerPosition(v), applyQuality(), dispose() }`。
`SUN_DIRECTION = normalize(0.35, 1, -0.65)`。

### daynight.js

`createDayNight({ scene, time, lighting, materials, cycle? })` →
`{ cycle, update(), setTimeOverride(t|'day'|'dusk'|'night'|null), nightFactor, phase }`。
另外設定 `scene.backgroundNode`（v1.1 漸層 × `(1−nightFactor)^1.5`）與 `sun.shadow.intensity = 1 − nightFactor`。
沒給 `cycle` 時自己建立一個，並設定 `time.dayCycle`。

### materials.js

`createMaterials({ events? })` → 工廠與 uniforms，見 ARCHITECTURE §9：

```
uniforms { uNight, uPlayerXZ, uTime, uWind, uQuantum, uWaterY, uSunDir, ... }
toon(o) unlit(o) glow(o) hologram(o) waterSurface(o) fromGLTF(root, o) adopt(material, o) outlineFor(material)
nodes { darknessAt, brightnessAt, nightMul, objectOriginWorld, objectOriginLocal, windPosition }
gradientMap ramp setToonRamp(r)
setPlayerCell(gx, gy) playerCell setNight(f) setQuantum(q) setWind(x, z) setSunDirection(v)
outlineCssPx update(time, pixelRatio) dispose()
```

匯出常數 `REVEAL_MS = 180`。

### post.js

`createPost({ renderer, scene, camera, quality, materials })` →
`{ pipeline, uniforms, scenePass, built, params, setFocusY(y), rebuild(), render(pixelRatio), dispose() }`。
`params` 欄位見 ARCHITECTURE §11（`POST_DEFAULTS`）。

### quality.js

`createQuality({ level?, events? })` → `{ level, settings, pixelRatio(), set(level) }`；
`QUALITY_LEVELS`、`QUALITY_PRESETS`、`isMobileDevice()`。

## 驗證結果

- WebGL2（SwiftShader）：day / dusk / night，`q=low|med|high`，`--zoom 0.8 / 1 / 2`，console 無錯誤。
- WebGPU（SwiftShader WebGPU adapter，離屏讀回）：day / night 無錯誤，畫面與 WebGL2 一致。
- 夜晚遮罩像素量測（`tilt=0`、隱藏示範物件，每格中心 13×7 區塊的最大通道值）：
  距離 0 ≈ 198、距離 1 ≈ 99–188、距離 2 ≈ 19–70、**距離 ≥ 3 全為 0**
  （只有 2 格讀到 1：從半透明淺海看到隔壁距離 2 格的亮海床，見 ARCHITECTURE §18）。
- 縮放 1× 構圖：地圖中心 (637, 390) px（v1.1：(637.5, 381)）；`?map=full` 地圖寬 1065px（v1.1：1064px）。
- GLB：含 `Skin`、`Hair.001`、`Skirt` 的 SkinnedMesh 經 `fromGLTF` 轉成 toon（`darkAnchor: 'object'`、有輪廓），
  clone 共用材質，骨架彎曲可正常渲染。

## 已知限制

- 黑色剪影、透明水面透出鄰格（ARCHITECTURE §18）。
- 輪廓是 inverted hull：極薄的平面（葉片、紙片）沒有厚度可外擴，請設 `outline: false`。
- toon 物件在開啟輪廓時 draw call 加倍；大量重複物件請用 InstancedMesh（instance 共用一次輪廓 draw）。
- tilt-shift 是單 pass Vogel 取樣，強度很高時前景邊緣會有輕微光暈。
- 背景夜晚變黑是與 v1.1 刻意不同之處。
- `post.js` 繼承 three 內部的 `ToonOutlinePassNode`；升級 three 時需確認相容。

## 契約變更請求

無。
