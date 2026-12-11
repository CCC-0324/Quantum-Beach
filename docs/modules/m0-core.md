# M0 Core 契約

> 所有部件共用的「不碰畫面」基礎：尺度與座標、地圖容器、事件、時間與晝夜狀態機、
> 資源載入、View 介面，以及測試台框架。

- 分支：`m0-m1-foundation`
- 資料夾：`src/core/`
- 測試台：`test/engine.html`（與 M1 共用）
- v1.1 參考：§ 00（地圖常數）、§ 00b（晝夜）、§ 19（座標轉換）、§ 24（輸入方向）

規則與用法的完整說明在 `docs/ARCHITECTURE.md` §5、§7、§8、§13。這份文件是 API 索引。

## 檔案

| 檔案 | three.js | 內容 |
|---|---|---|
| `units.js` | ❌ | 尺度、座標、方向、v1.1 換算（唯一來源） |
| `world.js` | ❌（鴨子型別讀鏡頭矩陣） | 地圖容器、`pickTile` |
| `events.js` | ❌ | 事件匯流排 |
| `time.js` | ❌ | 遊戲時鐘、v1.1 晝夜狀態機 |
| `view.js` | 只用型別 | View 介面 JSDoc、`assertView`、`disposeObject3D`、`combineViews` |
| `assets.js` | ✅ | GLTFLoader 包裝（快取、材質轉換、clone） |
| `harness.js` | ✅ | 測試台框架 |

## units.js

```js
import {
  COLS, ROWS, TERRAIN, TERRAIN_TYPES, TERRAIN_NAMES,
  WATER_Y, TOP_Y, SEABED_Y, BASE_Y, SCALE,
  V1_TW, V1_TH, V1_PX_PER_UNIT, VERTICAL_SCREEN_SCALE, v1PxToUnits, v1ElevPxToUnits,
  CAMERA_YAW_DEG, CAMERA_PITCH_DEG, VIEW_WIDTH_UNITS, VIEW_HEIGHT_UNITS,
  DIR, DIR_STEP, KEY_DIR, dirToYaw, vecToYaw, stepToDir,
  HALF_COLS, HALF_ROWS, topY, isWaterType, gridToWorld, worldToGrid, worldToCell,
  chebyshev, inBounds, nightBaseDarkness, NIGHT_EDGE_WIDTH,
} from '../core/units.js';
```

| 名稱 | 值 / 簽名 |
|---|---|
| `TERRAIN` | `{ VOID:-2, DEEP:-1, SHALLOW:0, SAND:1, GRASS:2, STONE:3 }` |
| `TOP_Y` | `{ -1:0.22, 0:0.22, 1:0.29, 2:0.58, 3:0.87 }` |
| `SEABED_Y` | `{ -1:-1.2, 0:-0.25 }` |
| `WATER_Y` / `BASE_Y` | 0.22 / -1.4 |
| `SCALE` | `{ characterHeight:1.6, coconutTreeHeight:5.0, crabWidth:0.35, seagullWingspan:1.0, rabbitHeight:0.45, sharkLength:2.2 }` |
| `gridToWorld(gx, gy, type?, out?)` | → `{x, y, z}`（`out` 可為 Vector3） |
| `worldToGrid(x, z, out?)` | → `{gx, gy}`（小數） |
| `worldToCell(x, z)` | → `{gx, gy}`（四捨五入） |
| `dirToYaw(dir)` | 0→π、1→π/2、2→0、3→-π/2（glTF 面向 +Z） |
| `vecToYaw(dx, dz)` | world 方向 → yaw |
| `stepToDir(dgx, dgy)` | 格子位移 → dir（非單位步時取主要軸，同 v1.1 `moveTowardIso`） |
| `DIR_STEP` | `[[0,-1],[1,0],[0,1],[-1,0]]` |
| `KEY_DIR` | `ArrowRight/d → 0`、`ArrowDown/s → 1`、`ArrowLeft/a → 2`、`ArrowUp/w → 3` |
| `v1PxToUnits(px)` | v1.1 螢幕水平像素 → u（÷39.6） |
| `v1ElevPxToUnits(px)` | v1.1 垂直高差像素 → u（÷39.6÷cos30°） |
| `nightBaseDarkness(c)` | v1.1 的 0.3 / 0.7 / 1（整數切比雪夫距離） |

## world.js

```js
const world = createWorld({ map, events, fill: 0 /* 沒給 map 時的填充（預設淺海） */ });
```

| 成員 | 說明 |
|---|---|
| `map` | `MAP[gy][gx]`（v1.1 相同排列） |
| `version` | 每次 `setMap/setTile/setQuantum` 加 1；View 可用來判斷是否重建 |
| `quantum` | 是否為量子地圖（對應 v1.1 `isQuantumMap`） |
| `camera` | 設定後 `pickTile` 可省略鏡頭參數 |
| `tileAt(gx, gy)` | 整數格；越界回傳 -2（同 v1.1） |
| `topYAt(gx, gy)` / `gridToWorld(gx, gy, out)` | 依地圖類型的頂面高度 |
| `setMap(map)` / `setTile(gx, gy, t)` / `setQuantum(q)` | emit `world:change` |
| `forEachTile(fn)` | `fn(gx, gy, type)` |
| `pickTile(ndcX, ndcY, camera?)` | → `{gx, gy, type, point:{x,y,z}}` 或 `null` |

另外匯出 `rayFromCamera(camera, ndcX, ndcY)` 與 `rayAABB(origin, dir, min, max)`（給需要自訂點選的部件）。

## events.js

`createEvents()` → `{ on(type, fn) → off, off, once, emit(type, payload), clear() }`。
監聽器拋錯會被 catch 並 `console.error`，不會中斷其他監聽器。

## time.js

```js
const time = createTime();          // { nowMs, dtMs, frame, paused, timeScale, tick(realNow), pause(), resume(), setPaused(b) }
const cycle = createDayCycle(time.nowMs);
cycle.update(time.nowMs);           // → cycle.phase, cycle.nightFactor
cycle.setOverride('night');         // 或 0..1，null 恢復
cycle.setSuppressed(true);          // 量子地圖：恆為白天
cycle.reset(time.nowMs);            // 換地圖等需要重新計時時
```

常數：`NIGHT_DAY_MS = 300000`、`NIGHT_TRANS_MS = 10000`、`NIGHT_NIGHT_MS = 30000`、
`DAY_CYCLE_MS = 350000`、`MAX_DT_MS = 100`。

## assets.js

```js
const assets = createAssets({ materials, onProgress });
const { scene, animations } = await assets.instantiate('assets/models/crab.glb');  // SkeletonUtils.clone，材質共用
const gltf = await assets.loadGLTF('assets/models/crab.glb');   // 快取；第一次載入時 materials.fromGLTF() 轉材質
const tex = await assets.loadTexture('assets/textures/x.png', { srgb: true });
await assets.preload(['assets/models/a.glb', ...]);
assetUrl('assets/models/a.glb');    // 相對專案根目錄 → 絕對 URL（GitHub Pages 子路徑也正確）
```

路徑一律**相對於專案根目錄**（不是相對於 html 頁面），由 `assets.js` 的 `import.meta.url` 解析。
載入時所有 mesh 設定 `castShadow = receiveShadow = true`。

## view.js

- `@typedef ViewContext`、`@typedef View`（見 ARCHITECTURE §7）。
- `assertView(view, name)`：缺 `object3d/sync/dispose` 時拋錯。
- `disposeObject3D(root, { geometries = true, materials = false, textures = false })`。
- `combineViews(object3d, views)` → 一個 View：子 View 的 `object3d` 加到 `object3d` 底下，一起 sync/dispose。

## harness.js

見 ARCHITECTURE §13。匯出：`createHarness(opts)`、`TEST_AREA`、`TEST_TERRAIN_COLORS`、
`makeTestMap()`、`makeFullTestMap()`、`createTestTerrain(world, materials)`。

## 已知限制

- `world.pickTile` 不考慮物件（樹、角色）遮擋，只測地形柱。
- `time.dtMs` 上限 100ms（分頁切回來時不會一次跳很多）；需要真實經過時間的邏輯用 `nowMs` 差值。
- `units.js` 的高度與 `SCALE` 是暫定值；調整屬於契約變更。

## 契約變更請求

無（本部件即契約本身）。
