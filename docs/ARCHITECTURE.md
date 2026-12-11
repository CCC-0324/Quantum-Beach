# Quantum-Beach 3D — 架構與開發契約

> **給新對話的你**：這份文件是唯一的共同契約。開發某個部件時，你只需要讀
> 這份文件、`docs/ART_DIRECTION.md`、你自己的資料夾（`src/<folder>/README.md`）與
> `docs/modules/<module>.md`。規則看不懂或不夠用時，**不要自己改 core/render**，
> 在 PR 說明寫「契約變更請求」（格式見 §17）。
>
> 藍本：`reference/Quantum-Beach_v1.1.html`（約 15,700 行單檔 Canvas 2D 版，**不要修改**）。
> 以 `§ 編號` 搜尋段落，行號只是約略值。

---

## 目錄

1. [專案目標](#1-專案目標)
2. [已定案決策（不可更改）](#2-已定案決策不可更改)
3. [資料夾結構](#3-資料夾結構)
4. [importmap 與版本](#4-importmap-與版本)
5. [座標與尺度（units.js）](#5-座標與尺度unitsjs)
6. [鏡頭（camera.js）](#6-鏡頭camerajs)
7. [View 介面與 ctx](#7-view-介面與-ctx)
8. [遊戲狀態、世界、時間、事件](#8-遊戲狀態世界時間事件)
9. [材質（materials.js）與夜晚規則](#9-材質materialsjs與夜晚規則)
10. [光照與晝夜](#10-光照與晝夜)
11. [後製](#11-後製)
12. [品質分級](#12-品質分級)
13. [測試台（harness.js）](#13-測試台harnessjs)
14. [截圖工具（tools/screenshot.mjs）](#14-截圖工具toolsscreenshotmjs)
15. [部件開發規則](#15-部件開發規則)
16. [部件清單與依賴](#16-部件清單與依賴)
17. [合併流程與契約變更請求](#17-合併流程與契約變更請求)
18. [已知限制與注意事項](#18-已知限制與注意事項)

---

## 1. 專案目標

把等角視角荒島求生網頁遊戲「Quantum-Beach」從 Canvas 2D（v1.1）重製成 three.js 3D，
**遊戲規則與玩法完全沿用 v1.1**，畫面換成微縮模型風（diorama）的 3D。

- 玩家一次走一格；地圖 20 欄 × 18 列，逐圖生成，走出邊界換下一張地圖。
- 晝夜循環：夜晚只看得見玩家周圍 2 格（玩法依賴這條規則，見 §9.3）。
- 十多個部件（M2–M10）由不同對話平行開發，最後整合。

## 2. 已定案決策（不可更改）

| 項目 | 決策 |
|---|---|
| 渲染器 | three.js 的 `three/webgpu`（`WebGPURenderer`），不支援 WebGPU 時自動退回 WebGL2。URL `?webgl=1` 強制 WebGL2。 |
| Shader | 一律用 **TSL** 撰寫（不寫 GLSL/WGSL 字串）。 |
| 美術風格 | 微縮模型風：柔和 toon 光照 + tilt-shift 景深 + 輕度 bloom（見 `ART_DIRECTION.md`）。 |
| 鏡頭 | 固定等角**正交**鏡頭，偏航 45°、俯角 30°（= v1.1 的 2:1 菱形），只能縮放、不能旋轉。 |
| 遊戲規則 | 沿用 v1.1：20×18、逐圖生成、一次一格、5 種地形固定高度（-1 深海、0 淺海、1 沙地、2 草地、3 石地）。 |
| 專案形式 | 多檔 ES modules，**無 build step**；three.js / lil-gui 以 importmap 從 jsDelivr 載入並鎖定版號。 |
| 分離 | 遊戲邏輯只產生狀態物件、**不碰 three.js**；每種美術是一個 View。 |
| 建模 | 角色與需要骨架的動物（海鷗、螃蟹、兔子、鯊魚）用 Blender 腳本建模輸出 GLB；地形、植物、小物件、海怪觸手、魚用程式生成。 |
| 時間單位 | 一律**毫秒**（含 shader 的 `uTime`）。 |
| 路徑 | 一律相對路徑，整個網站可放在 GitHub Pages 子路徑或任何靜態主機。 |

## 3. 資料夾結構

```
index.html                 主遊戲入口（目前載入 src/main.js 顯示引擎 demo）
src/main.js                主程式（整合階段才會改成完整遊戲）
src/core/                  M0 Core 契約（部件不得修改）
  units.js                 唯一的尺度與座標來源（不 import three）
  world.js                 地圖容器 + pickTile（不 import three）
  events.js                事件匯流排（不 import three）
  time.js                  遊戲時鐘 + 晝夜週期狀態機（不 import three）
  assets.js                GLTFLoader 包裝、快取
  view.js                  View 介面說明 + 工具函式
  harness.js               測試台框架
src/render/                M1 渲染引擎（部件不得修改）
  renderer.js camera.js lighting.js materials.js post.js daynight.js quality.js
  demo.js                  引擎示範 View（也是寫 View 的最小範例）
src/scene/                 M2 場景（地形、水面、海岸）
src/character/             M3 角色
src/trees/                 M4 椰子樹
src/plants/                M5 植物
src/objects/               M6 物件
src/animals/               M7 動物
src/fx/                    M8 特效
src/logic/                 M9 遊戲邏輯（不 import three）
src/ui/                    M10 UI
assets/models/             GLB（M3、M7 輸出）
tools/blender/lib/         Blender 共用工具（M3 建立，M7 沿用）
tools/screenshot.mjs       Playwright 截圖 + console 錯誤檢查
tools/serve.mjs            本機靜態伺服器
tools/lib/                 工具共用程式（靜態伺服器、PNG 編碼）
test/                      各部件測試台 html（test/engine.html 為範例）
docs/ARCHITECTURE.md       本文件
docs/ART_DIRECTION.md      美術方向
docs/modules/              每個部件一份 <module>.md（模板見 docs/modules/README.md）
docs/screens/<module>/     各部件的截圖
reference/                 v1.1 原版與精靈圖（不要修改）
package.json               只用來鎖定開發工具與離線用的 three/lil-gui 複本（npm install），網站本身不需要
```

## 4. importmap 與版本

鎖定版本：**three 0.187.0**、**lil-gui 0.21.0**（2026-12 npm 最新穩定版）。
每個 HTML（`index.html`、`test/*.html`）都放**完全相同**的 importmap：

```html
<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.webgpu.js",
    "three/webgpu": "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.webgpu.js",
    "three/tsl": "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.tsl.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/",
    "lil-gui": "https://cdn.jsdelivr.net/npm/lil-gui@0.21.0/dist/lil-gui.esm.min.js"
  }
}
</script>
```

- `three` 指向 `three.webgpu.js`，讓 addons（GLTFLoader 等）與我們的程式共用同一份 three。
- 匯入慣例：類別從 `'three/webgpu'`，TSL 函式從 `'three/tsl'`，addons 從 `'three/addons/...'`。
- r183 起 `PostProcessing` 已改名為 `RenderPipeline`；`PCFSoftShadowMap` 在 WebGPURenderer 已移除。
- 升級版本屬於契約變更（所有頁面與 `package.json` 一起改）。

新測試台頁面請複製 `test/engine.html`，只改 `<title>` 與 module script 內容。

## 5. 座標與尺度（units.js）

`src/core/units.js` 是**唯一**的尺度與座標來源，不 import three.js（邏輯層也用）。

### 5.1 世界座標

- 1 格 = 1 world unit；three.js **Y 軸朝上**。
- 格子 → world：`x = gx - (COLS-1)/2`、`z = gy - (ROWS-1)/2`（地圖中心在原點）。
- 鏡頭在 `target + (d, h, d)`，所以：

```
            螢幕上方
               ▲
   gx-1 (dir3) │ gy-1 (dir0)
        ↖      │      ↗
  ─────────────┼─────────────►  螢幕右方
        ↙      │      ↘
   gy+1 (dir2) │ gx+1 (dir1)
               │
   +Z 指向螢幕左下            +X 指向螢幕右下
```

| 函式 / 常數 | 說明 |
|---|---|
| `COLS=20`, `ROWS=18` | 地圖尺寸 |
| `TERRAIN` | `{VOID:-2, DEEP:-1, SHALLOW:0, SAND:1, GRASS:2, STONE:3}`；`tileAt` 越界回傳 -2 |
| `gridToWorld(gx, gy, type?, out?)` | 格子（可小數）→ `{x,y,z}`；`y = topY(type)`，省略 type 時 y=0。`out` 可傳 `THREE.Vector3`。查地圖用 `world.gridToWorld(gx, gy, out)` |
| `worldToGrid(x, z)` / `worldToCell(x, z)` | world → 小數格 / 四捨五入整數格 |
| `topY(type)` | 地形頂面高度 |
| `dirToYaw(dir)` | 玩家 dir → `rotation.y`（glTF 模型預設面向 **+Z**） |
| `vecToYaw(dx, dz)`, `stepToDir(dgx, dgy)` | 任意方向 → yaw；位移 → dir |
| `DIR_STEP[dir]` | dir → `[dgx, dgy]` |
| `KEY_DIR` | 鍵盤 → dir（見 5.4） |
| `chebyshev(a, b, c, d)`, `inBounds(gx, gy)`, `isWaterType(t)` | 工具 |
| `v1PxToUnits(px)`, `v1ElevPxToUnits(px)` | 移植 v1.1 像素偏移量用 |

### 5.2 高度（暫定、可調）

| 地形 | type | 頂面 `TOP_Y` | 海床 `SEABED_Y` | v1.1 ELEV |
|---|---|---|---|---|
| 深海 | -1 | 水面 0.22 | -1.2 | 10px |
| 淺海 | 0 | 水面 0.22 | -0.25 | 10px |
| 沙地 | 1 | 0.29 | — | 10px |
| 草地 | 2 | 0.58 | — | 20px |
| 石地 | 3 | 0.87 | — | 30px |

- `WATER_Y = 0.22`（材質 uniform `uWaterY` 同值）。`BASE_Y = -1.4`：地形底座底面（地圖邊緣側面延伸到這裡）。
- 換算依據：v1.1 一格寬 `TW=56px` = √2 u → **1u ≈ 39.6px**（`V1_PX_PER_UNIT`）；
  俯角 30° 下垂直 1u 在螢幕上是 0.866u，所以 v1.1 每 10px 高差 ≈ 0.29u。

### 5.3 比例參考（`SCALE`，暫定、可調）

| 物件 | 尺寸 (u) | 備註 |
|---|---|---|
| 角色身高 | 1.6 | v1.1 視覺約 2.3u，微縮風縮小 |
| 椰子樹高 | 5.0 | |
| 螃蟹寬 | 0.35 | |
| 海鷗翼展 | 1.0 | |
| 兔子高 | 0.45 | |
| 鯊魚長 | 2.2 | |

其他物件請以這張表為基準按比例決定，並寫進自己的模組文件。

### 5.4 方向與輸入（v1.1 § 24 / § 25）

| dir | 格子位移 | 螢幕方向 | 鍵盤 | `dirToYaw` |
|---|---|---|---|---|
| 0 | gy-1 | 右上 | → / D | π |
| 1 | gx+1 | 右下 | ↓ / S | π/2 |
| 2 | gy+1 | 左下 | ← / A | 0 |
| 3 | gx-1 | 左上 | ↑ / W | -π/2 |

v1.1 精靈圖 `reference/savage.png` 的第 n 列就是 dir n 的走路動畫（4 幀）。

## 6. 鏡頭（camera.js）

- `OrthographicCamera`，偏航 45°、俯角 30°（`CAMERA_OFFSET_DIR`）。
- 縮放 1× = v1.1 的 1280×720 構圖：可視寬 32.3u × 高 18.2u（`VIEW_WIDTH_UNITS/VIEW_HEIGHT_UNITS`），
  地圖中心位置與 v1.1 相同（略偏左下，`DEFAULT_TARGET`）。非 16:9 時以「包含」方式適配。
- 縮放範圍 0.8×–2.5×（滑鼠滾輪、雙指 pinch）。放大到約 1.35× 以上時平滑跟隨
  `setFollowTarget(vec3)` 指定的點，並夾在地圖範圍內。
- 其他 API：`setZoom(z, immediate)`、`zoomBy(f)`、`snap()`（換地圖後立即對準）、
  `worldToNdc(v)`、`worldToScreenUV(v)`（0..1、原點左上，給 UI 定位與 tilt-shift 焦點）、
  `attachControls(dom)`。
- 部件**不得**改鏡頭角度；需要螢幕座標（例如 UI 圖示跟著物件）請用 `worldToScreenUV`。

## 7. View 介面與 ctx

```js
// src/<folder>/xxxView.js
export function createCrabView(ctx) {
  const object3d = new Group();        // 根節點：留在原點、不要設定 rotation
  // ...用 ctx.materials 建材質、用 ctx.assets 載 GLB...
  return {
    object3d,
    sync(state, dtMs, nowMs) { /* 讀 state、更新 three 物件；不得修改 state */ },
    dispose() { /* 釋放自己建立的 geometry/texture，並 removeFromParent() */ },
  };
}
```

`ctx`（ViewContext）：

| 欄位 | 內容 |
|---|---|
| `scene` | `THREE.Scene`（通常不用；把 `object3d` 交給呼叫端加入） |
| `world` | `core/world.js`：`tileAt`、`gridToWorld`、`topYAt`、`quantum`、`version`… |
| `materials` | `render/materials.js` 工廠（§9） |
| `assets` | `core/assets.js`：`instantiate(path)`、`loadTexture(path)` |
| `quality` | `render/quality.js`：`level`、`settings`（唯讀） |
| `events` | `core/events.js` 事件匯流排 |
| `time` | `core/time.js`：`nowMs`、`dtMs`、`paused`、`dayCycle` |

規則：

1. View **只讀** state，不得修改；需要回報（動畫播完、粒子結束）時 `ctx.events.emit(...)`。
2. 材質一律 `ctx.materials.*`；不得 `new MeshStandardMaterial()` 等原生材質。
3. 重複物件用 `InstancedMesh`，共用 geometry 與 material。
4. `dispose()` 釋放自己建立的 geometry / texture / RenderTarget；**不要 dispose 共用材質**。
   `core/view.js` 有 `disposeObject3D(root)`（預設只釋放 geometry）。
5. 動畫用 `nowMs` / `dtMs`（遊戲時間，暫停時停止），不要用 `performance.now()`。
6. 不要直接改 `scene.background`、燈光、鏡頭、後製。
7. 一個 View 可以對應一種或一群物件（例如所有螃蟹一個 View，state 是陣列）。

`core/view.js` 也提供 `assertView(view)`（harness 會自動檢查）與 `combineViews(object3d, views)`。

## 8. 遊戲狀態、世界、時間、事件

### 8.1 State 契約

- 遊戲邏輯（M9）產生**普通 JS 物件**，欄位名稱**沿用 v1.1**，例如
  `player = { gx, gy, tx, ty, frame, dir }`、`coconutTrees[i] = { gx, gy, shakeAnim }`、
  `coconuts[i] = { gx, gy, ox, oy, state: 'whole'|'split'|'eaten' }`。
- v1.1 的 `ox/oy` 是**螢幕像素**偏移：View 端以 `v1PxToUnits` 換算，或在模組文件中定義新的 world 單位欄位。
- 每個部件在 `docs/modules/<module>.md` 寫明它讀取的 state 形狀（v1.1 變數名 + 欄位）。
  在 M9 完成之前，部件在測試台用**假 state** 驅動自己的 View。
- 時間戳欄位（v1.1 的 `born` 等）沿用 `performance.now()` 語意，但改用 `time.nowMs`。

### 8.2 world.js

```js
const world = createWorld({ map, events });   // map: MAP[gy][gx]
world.tileAt(gx, gy)          // 越界 -2
world.gridToWorld(gx, gy, out) // y = 所在格頂面
world.topYAt(gx, gy)
world.setMap(map) / setTile(gx, gy, t) / setQuantum(bool)   // 會 version++ 並 emit 'world:change'
world.forEachTile((gx, gy, t) => ...)
world.camera = camera;
world.pickTile(ndcX, ndcY)    // → { gx, gy, type, point } | null
```

`pickTile` 以每格「從 `BASE_Y` 到頂面」的 AABB 做 ray test（360 格，成本可忽略），取最靠近鏡頭者，
所以點到斷崖側面也會選到該格；水格的頂面是水面。

### 8.3 time.js

- `createTime()`：`tick(performance.now())` 每幀由主迴圈呼叫；`nowMs`（遊戲時間）、`dtMs`
  （上限 100ms）、`pause()/resume()`、`timeScale`。
- `createDayCycle(startMs)`：v1.1 晝夜狀態機（白天 300000ms → 轉換 10000ms → 夜晚 30000ms →
  轉換 10000ms）。`update(nowMs)` 後讀 `phase`（`'day'|'toNight'|'night'|'toDay'`）與
  `nightFactor`（0..1）。`setOverride(t|'day'|'dusk'|'night'|null)`（debug）、
  `setSuppressed(true)`（量子地圖恆為白天）、`reset(nowMs)`。
- 整合時由主程式建立**一個** dayCycle，同時交給邏輯與 `createDayNight({ cycle })`。
  邏輯（例如夜晚椰子樹瞬移只在 `phase === 'night'`）讀同一個 cycle。

### 8.4 事件（events.js）

`on(type, fn) → off`、`off`、`once`、`emit(type, payload)`、`clear`。命名 `'<領域>:<動作>'`。

| 事件 | payload | 發出者 |
|---|---|---|
| `world:change` | `{ version }` | world.js |
| `quality:change` | `{ level, settings }` | quality.js |
| `harness:pick` | `{ gx, gy, type, point }` | 測試台（點擊地形） |

部件新增的事件寫在自己的模組文件；跨部件使用的事件在整合時收錄到這張表。

## 9. 材質（materials.js）與夜晚規則

**所有部件共用、最重要的檔案。** 部件只能從這裡拿材質，夜晚遮罩與風格才會一致。

### 9.1 工廠

回傳的材質**預設共享**：參數相同就拿到同一個實例（利於合併 draw call）。
**不要修改回傳的材質**；要不同外觀就給不同參數，或加 `unique: true`。
參數裡含貼圖或 TSL 節點時自動視為 unique。

| 工廠 | 用途 | 主要參數（預設值） |
|---|---|---|
| `toon(o)` | 一般物件（MeshToonNodeMaterial，3 階柔和漸層、受光、有輪廓） | `color('#fff')`、`emissive`、`emissiveIntensity(1)`、`ignoreDarkness(false)`、`darkAnchor('fragment')`、`wind(0)`、`windHeight(1)`、`windFreq(1)`、`map`、`vertexColors`、`transparent`、`opacity(1)`、`alphaTest`、`side('front'\|'back'\|'double')`、`outline(不透明時 true)`、`outlineColor(自動：同色相深色)`、`outlineWidth(1)`、`quantumColor`、`flatShading`、`depthWrite`、`name`、`unique` |
| `unlit(o)` | 不受光的平面色（足跡、陰影斑、簡單粒子） | `color`、`opacity`、`transparent`、`blending('normal'\|'additive')`、`map`、`vertexColors`、`ignoreDarkness`、`darkAnchor`、`depthWrite`、`side` |
| `glow(o)` | 加法混合、進 bloom 的發光物（夜間發光） | `color('#ffd27a')`、`intensity(2)`、`opacity(1)`、`ignoreDarkness(true)`、`pulse(0)`、`pulseFreq(1)` |
| `hologram(o)` | fresnel 半透明 + 掃描線（量子類物件） | `color('#7dd3fc')`、`opacity(0.28)`、`rim(1.4)`、`rimPower(2.2)`、`intensity(1.2)`、`scanlines(true)`、`ignoreDarkness(false)` |
| `waterSurface(o)` | 受光、半透明、微波光的水面（M2 會擴充） | `color('#38bdf8')`、`quantumColor`、`opacity(0.78)`、`shimmer(0.08)`、`waveScale(1.6)`、`waveSpeed(1)` |
| `fromGLTF(root, o)` | GLB 材質依名稱換成 toon（assets.js 自動呼叫） | `darkAnchor('object')`、`ignoreDarkness(false)` |
| `adopt(material, o)` | **逃生口**：部件自寫的 TSL NodeMaterial 套上夜晚遮罩 | `ignoreDarkness`、`darkAnchor`、`outline`、`outlineColor`、`outlineWidth` |

- `wind`：以 mesh（或 InstancedMesh 每個 instance）原點以上的高度為權重做二次彎曲擺動，
  方向/強度由全域 `uWind` 決定。植物、樹葉、布料使用。
- `quantumColor`：量子地圖配色，`uQuantum` 從 0 → 1 時內插過去（M2 的地形使用）。
- `emissive` 會寫進 bloom 用的 emissive 緩衝；只有發光的東西才該設定。
- `adopt` 只在 factories 做不到時使用，並在模組文件寫明原因。

### 9.2 共用 uniforms（`materials.uniforms`）

| uniform | 型別 | 說明 | 誰寫入 |
|---|---|---|---|
| `uNight` | float | nightFactor 0..1 | daynight.js |
| `uPlayerXZ` | vec2 | 玩家**所在格中心**的 world xz（已四捨五入） | `materials.setPlayerCell(gx, gy)` |
| `uTime` | float | 遊戲時間 **ms** | `materials.update(time)` |
| `uWind` | vec2 | 風向量（world xz，方向×強度；強度 1 = 正常） | `materials.setWind(x, z)` |
| `uQuantum` | float | 量子地圖配色 0..1 | `materials.setQuantum(q)` |
| `uWaterY` | float | 水面高度 0.22 | 常數 |
| `uSunDir` | vec3 | 指向太陽的方向 | `materials.setSunDirection(v)` |

每幀由主迴圈（或 harness）呼叫：`materials.setPlayerCell(player.gx, player.gy)`、
`materials.update(time, pixelRatio)`。

### 9.3 夜晚黑暗遮罩（必須與 v1.1 一致）

v1.1 § 00b `nightDarkAt`：

```
c = max(|gx - round(player.gx)|, |gy - round(player.gy)|)   // 切比雪夫格距
base = c ≤ 1 ? 0.30 : c == 2 ? 0.70 : 1.00                   // 暗 30% / 70% / 全黑
darkness = base × nightFactor
```

3D 版在每個材質的 shader 內實作（`materials.nodes.darknessAt`）：

- `c` 以片段（或物件原點，見下）的 **world xz** 對玩家所在格中心計算，是連續值。
- 三段之間用 **0.35 格寬的 smoothstep**，過渡帶放在**內側**：`smoothstep(1.15, 1.5, c)`、
  `smoothstep(2.15, 2.5, c)`。因此切比雪夫格距 ≥ 3 的格子內，所有片段都是**精確的 0**
  （像素量測結果見 `docs/modules/m1-render.md`「驗證結果」）。
- 「暗 x%」在 v1.1 是 sRGB 顏色乘 (1−x)；這裡換算成線性空間乘 `(1−darkness)^2.2`，
  再乘到材質的 diffuse 與 emissive（toon/Lambert 光照對 diffuse 是線性的，等同乘最終顏色）。
- 玩家換格時：新進入可見範圍的區域在 `REVEAL_MS = 180ms` 內淡入；變暗的區域**立即**變暗
  （淡入只會延後揭露，不會提早）。
- **全黑必須是真正的黑**（v1.1 有「看不見的椰子樹會瞬移」的機制），所以引擎保證：
  - 輪廓線也套用同一個遮罩；
  - 背景在夜晚漸暗到純黑（v1.1 背景不變暗，3D 版刻意改變，避免黑色剪影襯在藍色背景上）；
  - 太陽陰影強度 = 1 − nightFactor，全夜時沒有影子（看不見的物件不能用影子洩漏位置）；
  - 玩家夜燈不投影，且它照亮的顏色同樣被遮罩乘掉。
- `ignoreDarkness: true`：不受遮罩影響（量子小人、雷射沙堡、沙地閃光、量子兔等夜間發光物，
  對應 v1.1 的 `__bypassDarken` / `__NO_DARK_SKIP`）。
- `darkAnchor`：
  - `'fragment'`（預設）：逐片段依自身 world xz。適合地形、貼地小物件、特效。
  - `'object'`：整個 mesh 依其原點（InstancedMesh 依每個 instance 原點）決定暗度，
    等同 v1.1 的 `ndAt(obj.gx, obj.gy)`。**高大或會跨格的物件（椰子樹、角色、動物）必須用
    `'object'`**，否則例如樹冠伸進可見範圍時會被看見（`test/engine.html` 的傾斜柱示範了差異）。
    mesh 的原點要放在物件**底部中心**。GLB 經 `fromGLTF` 轉換時預設就是 `'object'`。
  - 也可傳一個 TSL `vec2` 節點自訂錨點。

### 9.4 GLB 材質命名約定

GLB 內材質的**名稱**決定轉換方式（忽略大小寫、空白、`_`、`-` 與 Blender 的 `.001` 後綴）；
顏色取自 GLB 的 base color（含貼圖、頂點色），透明度、雙面、emissive 也會沿用。

| 名稱 | 處理 |
|---|---|
| `Skin` `Hair` `Beard` `Skirt` `Cloth` `Rope` `Bark` `Wood` `Stone` `Sand` `Feather` `Beak` `Shell` `Fur` `Fin` `Claw` `Belly` | toon，有輪廓 |
| `Leaf` | toon，雙面 |
| `Eye` `EyeWhite` `Pupil` `Teeth` `Tongue` `Mouth` | toon，**無輪廓**（小部件加輪廓會變髒） |
| `Glow` `Emissive` | toon + emissive（= base color，進 bloom） |
| 其他 | toon，console 警告一次（請改名或提出契約變更） |

需要新名稱（例如 `Nail`）時在 PR 提出契約變更請求。

### 9.5 輪廓線

- 做法：**inverted hull**，透過 `three/webgpu` 的 `toonOutlinePass` 子類別（`post.js`）
  在同一個場景 pass 內為每個 toon 物件多畫一次背面外擴的殼。
  - 選它而不是「每個 View 自己加一個 hull mesh」：自動支援 SkinnedMesh / InstancedMesh /
    風吹位移，部件不需要額外物件；代價是 toon 物件 draw call 加倍（low 品質關閉）。
  - 與原版 toonOutlinePass 的差異：每個材質自己的輪廓色（預設為基本色的**深色同色相**，
    不是純黑）與寬度倍率；輪廓也套夜晚遮罩；**螢幕空間固定像素寬**（預設 1.25 CSS px），
    不隨縮放變粗。
- 只有不透明的 `toon()` 材質有輪廓；`outline: false` 可關閉（地形內部、草葉、眼睛等）。
- 只描外輪廓（silhouette），不描內部折線。

### 9.6 TSL 工具（`materials.nodes`）

`darknessAt(xz)`、`brightnessAt(xz)`、`nightMul({ ignoreDarkness, darkAnchor })`、
`objectOriginWorld()`、`objectOriginLocal()`、`windPosition({ wind, windHeight, windFreq })`。
寫自訂 TSL 材質時用它們，再經 `adopt()`。

### 9.7 toon 漸層

3 階柔和漸層（64 texel 的 gradient map）：暗部 0.42 / 中間 0.72 / 亮部 1.0，
門檻在 N·L 映射值 0.40 與 0.66，邊緣柔和 ±0.035。`setToonRamp({...})` 可調（測試台 GUI 有滑桿）。
投影（cast shadow）**降到暗部色階**而不是變黑（`receivedShadowNode`），所以影子與背光面同色調，
背光面也不會出現 PCF 雜點。

## 10. 光照與晝夜

### lighting.js

- 太陽：`DirectionalLight`，方向 `SUN_DIRECTION = normalize(0.35, 1.0, -0.65)`（螢幕右上方），
  頂面最亮、右側面（+X 面）中間調、左側面（+Z 面）暗部，與 v1.1 COLOR 表的 top/right/left 一致。
  陰影涵蓋整張地圖（含 5u 的樹），`PCFShadowMap` + `shadow.radius = 3`，解析度依品質。
- 半球環境光：天空藍白 / 地面沙色。
- 玩家夜燈：暖色 `PointLight`，`setPlayerPosition(v)` 跟隨玩家（高 1.3u），只在夜晚亮、不投影。

### daynight.js

- `createDayNight({ scene, time, lighting, materials, cycle? })`：每幀 `update()`。
- 依 nightFactor 內插（`DAYNIGHT_KEYS`）：

| nightFactor | 太陽 | 強度 | 天空 / 地面 | 環境強度 | 夜燈 |
|---|---|---|---|---|---|
| 0 白天 | `#fff1dc` 暖白 | 2.4 | `#d8ecff` / `#e6d3a8` | 1.1 | 0 |
| 0.5 黃昏 | `#ff9a52` 橘 | 1.5 | `#f0a37c` / `#5c4057` | 0.75 | 1.5 |
| 1 夜晚 | `#5b7bc4` 深藍 | 0.25 | `#3a5596` / `#1c2440` | 0.7 | 7.0 |

- 背景：v1.1 漸層 `rgb(15,39,68)` → `rgb(46,96,128)`（畫面上方 → 60% 高），乘 `(1−nightFactor)^1.5`。
- `setTimeOverride(t)`：`0..1` 或 `'day'|'dusk'|'night'`，`null` 恢復。

## 11. 後製

`createPost(...)` 建立 TSL `RenderPipeline`：

```
場景 pass（MSAA、toon 輪廓）
  ├─ output  → tilt-shift（Vogel disk 取樣；半徑依「與焦點帶的螢幕 Y 距離」變化）
  └─ emissive（MRT）→ bloom（只有發光物會發光）
→ 相加 → 飽和度補償 → vignette → AgX tone mapping + sRGB
```

| 參數 | 預設 | 說明 |
|---|---|---|
| `tiltShift` | 0.6 | 模糊強度 0..1 |
| `tiltShiftMaxPx` | 7 | 強度 1 時最大半徑（CSS px） |
| `tiltShiftBand` | 0.14 | 焦點帶半寬（螢幕高度比例） |
| `tiltShiftFalloff` | 0.32 | 清晰 → 最大模糊的過渡距離 |
| `bloomStrength` / `bloomRadius` / `bloomThreshold` | 0.9 / 0.35 / 0.15 | 作用在 emissive 緩衝上 |
| `saturation` | 1.22 | AgX 會壓低飽和度，tone mapping 前補償 |
| `vignette` | 0.22 | 輕微暗角 |
| `outlinePx` | 1.25 | 輪廓線寬（CSS px） |

- 焦點帶中心跟隨玩家的螢幕 Y（`post.setFocusY(cameraRig.worldToScreenUV(playerWorld).y)`）。
- `post.params.*` 可即時調整；`post.rebuild()` 在品質改變時重建。

## 12. 品質分級

`createQuality()`：行動裝置預設 `med`，桌機 `high`；`?q=low|med|high` 覆寫；`quality.set(level)`
會 emit `quality:change`。

| 設定 | low | med | high |
|---|---|---|---|
| pixelRatio 上限 | 1 | 1.5 | 2 |
| MSAA | 關 | 4× | 4× |
| 陰影 | 關 | 1024 | 2048 |
| 輪廓線 | 關 | 開 | 開 |
| bloom | 關 | 開 | 開 |
| tilt-shift 取樣數 | 0（關） | 8 | 16 |
| vignette | 開 | 開 | 開 |
| `particleScale`（給部件參考的數量倍率） | 0.4 | 0.7 | 1 |

部件可以讀 `ctx.quality.settings.particleScale` 或 `level` 調整細節量，並訂閱 `quality:change`。

## 13. 測試台（harness.js）

```html
<!-- test/m5-plants.html：複製 test/engine.html 的 head（含 importmap） -->
<script type="module">
import { createHarness } from '../src/core/harness.js';
import { createGrassView } from '../src/plants/grassView.js';

const state = { grassTiles: [{ gx: 8, gy: 7 }] };   // 假 state（M9 完成前）

createHarness({
  title: 'M5 植物',
  zoom: 2.0,                         // 預設 2.0（8×8 測試地形剛好入鏡）
  // map: MAP,                       // 自訂地圖（預設為內建 8×8 測試地形）
  // terrain: false,                  // 不畫內建測試地形（例如 M2 要放自己的地形）
  async setup(ctx) {
    ctx.addView(createGrassView(ctx), () => state, 'GrassView');   // 每幀自動 sync
  },
  update(dtMs, nowMs, ctx) { /* 可改假 state */ },
  gui(folder, ctx) { folder.add(state.grassTiles[0], 'gx', 0, 19, 1); },
});
</script>
```

一行建立 renderer、camera、lighting、post、daynight、lil-gui、測試地形與假玩家。

**內建測試地形**：地圖中央 8×8（`TEST_AREA = { gx0: 6, gy0: 5, size: 8 }`，格子 gx 6–13、gy 5–12），
5 種地形各占一條斜帶（後方石地 → 草地 → 沙地 → 淺海 → 前方深海），其餘格子為 VOID。
`?map=full` 改用 20×18 全圖測試島（縮放 1×，檢查構圖）。之後 M2 完成時，可在 setup 裡隱藏
`ctx.terrain.group` 並改放 M2 的真實地形 View。

**ctx 額外欄位**：`renderer`、`rendererCtl`、`camera`、`cameraRig`、`lighting`、`post`、`daynight`、
`stage`（View 加在這裡；轉盤模式會旋轉它的子節點）、`terrain`、`grid`、`player`（假玩家
`{gx, gy, dir}`）、`playerWorld`（Vector3）、`marker`、`gui`、`testArea`、`views`、`addView(view, state, name)`、
`shot`、`dispose()`。`window.__harness` 指向 ctx（debug 用）。

**內建 GUI**：時間（自動 v1.1 週期 / 手動滑桿 白天↔黃昏↔夜晚、時間倍率、暫停）、鏡頭縮放與跟隨、
品質與後製參數（tilt-shift、bloom、vignette、飽和度、輪廓寬）、轉盤模式與轉速、格線、測試地形開關、
假玩家位置（滑桿；或在地形上**點擊/拖曳**移動夜晚光圈中心）、資訊（後端、fps、draw calls）。
setup 傳入的 `gui(folder, ctx)` 會加在「部件」資料夾。

**URL 參數**：`?webgl=1`、`?q=low|med|high`、`?shot=1`（隱藏 GUI/標題，截圖用）、
`?time=day|dusk|night|0..1`、`?zoom=1.8`、`?player=9,8`、`?turntable=1`、`?grid=1`、`?tilt=0..1`、
`?terrain=0`、`?map=full`、`?offscreen=1`（畫到 RenderTarget，供 `window.__captureFrame()` 讀回）。

setup 完成並渲染 6 幀後設定 `window.__ready = true`；錯誤會顯示在畫面左下並寫入 `window.__errors`。

本機開發：`npm run serve`（或 `node tools/serve.mjs`、`python3 -m http.server`），開
`http://127.0.0.1:8080/test/engine.html`。

## 14. 截圖工具（tools/screenshot.mjs）

```bash
npm install            # 只需一次：安裝鎖定版本的 three / lil-gui 供離線使用
node tools/screenshot.mjs test/engine.html docs/screens/m1/engine-day.png --time day
node tools/screenshot.mjs test/engine.html docs/screens/m1/engine.png --all-times
node tools/screenshot.mjs test/m5-plants.html --time night --zoom 1.6 --params "player=9,9&grid=1"
```

| 選項 | 說明 |
|---|---|
| `<頁面>` `[輸出.png]` | 輸出省略時為 `docs/screens/<頁面名>/<頁面名>-<time>.png` |
| `--time day\|dusk\|night\|0..1` | 預設 day |
| `--all-times` | 依序輸出 day / dusk / night（檔名自動加 `-day` 等） |
| `--zoom <n>` | 鏡頭縮放 |
| `--q low\|med\|high` | 預設 high |
| `--size 1280x720`、`--dpr 1` | 視窗大小、deviceScaleFactor |
| `--params "k=v&..."` | 額外 URL 參數 |
| `--wait <ms>`、`--timeout <ms>` | `__ready` 後再等待（預設 600）、等待上限（預設 60000） |
| `--webgpu` | 走 WebGPU 後端（見下） |
| `--allow-errors` | 有 console error 仍以 0 結束 |

- 開啟 `<頁面>?webgl=1&shot=1&time=..&q=..`，等 `window.__ready`，截圖；
  印出 console warning/error，**有 error 或 pageerror 時以非 0 結束**（兼做「console 無錯誤」檢查）。
- jsDelivr 上的 three / lil-gui 請求若 `node_modules` 有相同版本（`npm install` 後），改由本機供應
  （離線、CI、沙箱都能跑）。
- 預設用 chromium + SwiftShader（`--use-angle=swiftshader`）跑 WebGL2。
- `--webgpu`：用 SwiftShader 的 WebGPU adapter；headless 無法呈現到畫布，所以頁面以
  `?offscreen=1` 畫到 RenderTarget，工具讀回像素存 PNG（只含 3D 畫面）。SwiftShader 很慢
  （每張約 25 秒，可加 `--timeout 200000`），但能驗證 WGSL 路徑。

## 15. 部件開發規則

0. 以下 `<module>` 指部件代號 `m<id>-<name>`（例：`m5-plants`），分支、測試台、模組文件、截圖資料夾都用同一個代號
   （M0/M1 例外：文件為 `m0-core.md`、`m1-render.md`，截圖在 `docs/screens/m1/`）。
1. 每個部件**只能修改**：自己的 `src/<folder>/`、`test/<module>.html`、`docs/modules/<module>.md`、
   `docs/screens/<module>/`，以及自己負責的 `assets/` 與 `tools/` 檔案（例如 M3 的
   `tools/blender/`、`assets/models/character.glb`）。
2. 需要修改 `src/core/` 或 `src/render/` 時**不得直接改**；在 PR 說明寫「契約變更請求」（§17），
   整合時統一處理。暫時需要的功能請在自己的資料夾內做（例如包一層工具函式）。
3. 材質一律從 `materials.js` 取得，不得自行 new 原生材質（夜晚遮罩與風格才能統一）。
   自寫 TSL 材質必須經 `materials.adopt()`，並在模組文件說明原因。
4. 重複物件用 `InstancedMesh`、共用 geometry 與 material；`dispose()` 確實釋放。
5. 高大或跨格的物件用 `darkAnchor: 'object'`，原點放在底部中心。
6. 不 import 別的部件的檔案（共用需求提出契約變更，移到 core）。例外：M7 可使用 M3 建立的
   `tools/blender/lib/`。
7. 遊戲邏輯（M9）與 `src/core/` 的 units/world/events/time 不得 import three.js。
8. 時間一律 ms，動畫用 `time.nowMs/dtMs`；尺寸以 `units.js` 的 `SCALE` 為基準。
9. **每個部件完成時**：
   - 測試台 `test/<module>.html` 可單獨執行、console 無錯誤
     （`node tools/screenshot.mjs test/<module>.html --all-times` 以 0 結束）；
   - 用截圖工具輸出白天與夜晚截圖到 `docs/screens/<module>/`；
   - 更新 `docs/modules/<module>.md`（State 契約、對外 API、測試台、已知限制）。
10. 分支命名 `m<id>-<name>`（例：`m5-plants`），完成後開 PR 到 `main`。

## 16. 部件清單與依賴

| ID | 名稱 | 資料夾 | 測試台 | v1.1 參考段落 | 主要 v1.1 狀態 | 依賴 |
|---|---|---|---|---|---|---|
| M0 | Core 契約 | `src/core/` | `test/engine.html` | § 00, § 19 | `MAP`, `player` | — |
| M1 | 渲染引擎 | `src/render/` | `test/engine.html` | § 00b, § 20, § 25 | `nightFactor` | M0 |
| M2 | 場景（地形、水面、海岸泡沫、量子配色） | `src/scene/` | `test/m2-scene.html` | § 00, § 00q, § 17, § 20, § 20b, § 22.7 | `MAP`, `tileNoise`, `isQuantumMap`, `wavePhase` | M0 M1 |
| M3 | 角色（Blender → GLB、動畫） | `src/character/`、`tools/blender/` | `test/m3-character.html` | § 21, § 06, § 22（沉水） | `player`, `playerHoldingPebble`, `playerHoldingWood`, `playerResting`, `throwAnim`, `playerDrawAlpha` | M0 M1 |
| M4 | 椰子樹（程式生成） | `src/trees/` | `test/m4-trees.html` | § 10, § 11, § 12 | `coconutTrees`, `fallingCoconuts`（落下動畫；落地後成為 M6 的 `coconuts`） | M0 M1 |
| M5 | 植物（草叢、馬鞍藤、草海桐） | `src/plants/` | `test/m5-plants.html` | § 08, § 16, 草海桐段 | `ipomoeas`, `scaevolaPlants`, 草地踩壓 | M0 M1 |
| M6 | 物件（石、木、貝殼、椰子、籃子、漁網、肉、沙堡、錨點…） | `src/objects/` | `test/m6-objects.html` | § 01, § 01c, § 01d, § 01f, § 05, § 05b, § 07, § 08, § 08b, § 15 | `pebbleObjects`, `woodObjects`, `shellObjects`, `shellShards`, `coconuts`, `cutVines`, `cottonYarnObjects`, `basketObjects`, `meatObjects`, `sandcastle`, `sandWalls`, `quantumAnchor`, `groundNet`, `deployedNet`, `puddles`, `whetstone`, `laserCastle` | M0 M1 |
| M7 | 動物（海鷗、螃蟹、兔子、鯊魚：GLB；魚、海怪觸手：程式） | `src/animals/` | `test/m7-animals.html` | § 04, § 14, § 17.5, § 17.6, § 22.5, § 22.7（鯊魚） | `seagull`, `crabs`, `fishes`, `shark`, `seaMonster`, `activeRabbit`, `groundRabbit`, `restRabbit` | M0 M1，Blender 工具沿用 M3 |
| M8 | 特效（足跡、漣漪、水花、煙霧、閃光、雨、雷射…） | `src/fx/` | `test/m8-fx.html` | § 00.5, § 03, § 13, § 16, 爆裂碎片段, § 01e, § 01f | `footprints`, `ripples`, `splashDrops`, `bodyDroplets`, `surfaceBubbles`, `coconutSmokes`, 雨 | M0 M1 |
| M9 | 遊戲邏輯（不碰 three.js） | `src/logic/` | `test/m9-logic.html`（可用文字/2D 顯示） | 全部規則段落 | 全部 | M0 |
| M10 | UI（HUD、生存圖示、背包、按鈕、標題畫面、輸入、懸停高亮） | `src/ui/` | `test/m10-ui.html` | § 02, § 09, § 20（懸停高亮）, § 23, § 24, § 30 | `hoverTile`, `playerThirst`, `playerHunger`, `playerOxygen`, `playerInventoryItems`, `playerHasBackpack`, `held`（按住的鍵） | M0 M1（輸入命令交給 M9） |

- M2–M8、M10 可平行開發，各自用假 state。M7 的 GLB 部分建議在 M3 建好 `tools/blender/lib/` 之後開始；
  魚與觸手可先做。
- 整合（`src/main.js`、`index.html`）由整合者負責：建立 world/cycle/logic → 建立所有 View →
  每幀 `logic.update` → `view.sync`。

## 17. 合併流程與契約變更請求

1. 從 `main` 開分支 `m<id>-<name>`，只改自己的檔案（§15）。
2. 完成條件（§15.9）達成後開 PR 到 `main`。PR 說明包含：做了什麼、截圖（`docs/screens/<module>/`）、
   已知限制、**契約變更請求**（如有）。
3. 整合者合併順序：M0/M1 → 各部件（彼此檔案不重疊，可依任意順序）→ 契約變更（統一修改
   core/render 與本文件）→ 整合 `src/main.js`。
4. 契約變更請求格式（寫在 PR 說明）：

```
### 契約變更請求
- 檔案：src/render/materials.js
- 需求：toon() 需要 `rimLight` 參數（量子兔的輪廓光）
- 理由：hologram 不受光、toon 沒有邊緣光；用 adopt() 自己寫會和其他材質不一致
- 暫時做法：在 src/animals/rabbitMaterial.js 用 adopt() 包一層（合併後可刪）
- 影響：只新增參數，預設行為不變
```

## 18. 已知限制與注意事項

- **黑色剪影**：夜晚全黑區的物件若擋在亮區前方（螢幕上較低），會以黑色剪影遮住後方亮的地面
  （v1.1 的繪製順序也有同樣現象）。椰子樹瞬移等「不能被看見」的規則若要更嚴格，需在邏輯層
  （M9）額外判斷螢幕遮擋，或由 M4 在提案中處理。`test/engine.html` 的傾斜柱可觀察。
- **透明水面**：透過半透明水面會看到後方（沿視線更遠處）的海床/物件，它們依**自己**的位置變暗，
  所以全黑格的水面下可能透出隔壁亮格的海床（不洩漏隱藏物件）。
- AgX 會壓低飽和度；後製有 `saturation` 補償（預設 1.22）。調色請以實際截圖為準。
- headless 環境的 WebGPU 無法呈現到畫布，截圖工具的 `--webgpu` 改走離屏讀回（§14）。
  真正的 Chrome（有 GPU）會直接呈現到畫布。
- 正交鏡頭下 `hologram` 的 fresnel 以 `normalView.z` 近似。
- `ToonOutlinePassNode` 是 three 的內部類別，升級 three 時要確認 `post.js` 的子類別仍相容。
- 材質的 `colorNode` 內以 `materialReference(..., material)` 綁定材質本身：陰影 pass 會沿用
  colorNode 卻換成陰影材質，若不綁定會讀不到 `color`。自寫材質請比照。
