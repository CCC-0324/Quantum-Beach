# M2 場景

> 地形方塊（沙／草／石／海床）、半透明水面與海岸浪花、沙地閃光、雨、深海漩渦、格子高亮，
> 以及量子地圖配色與翻轉過場；另含 v1.1 地形生成引擎的純邏輯移植（`mapgen.js`）。

- 分支：`m2-scene`
- 資料夾：`src/scene/`
- 測試台：`test/scene.html`（依任務指示命名；§16 的名稱是 `test/m2-scene.html`，見「已知限制」）
- 截圖：`docs/screens/m2/`
- v1.1 參考：§ 00（行號約 377，`COLOR`、`COLOR_QUANTUM`、`PATTERN_STYLE`）、§ 00q（約 454）、
  § 00.5 下雨（約 553）、§ 03 波浪參數（約 2165）、§ 16 沙粒閃光（約 8759）、§ 17 地形生成（約 9124）、
  § 20 地板格子與懸停高亮（約 10039）、§ 20b 海岸泡沫（約 10287）、§ 22.5 深海漩渦（約 10824）、
  § 22.7 量子地圖與翻轉（約 11518）

## 截圖

| 白天 | 夜晚 |
|---|---|
| ![](../screens/m2/m2-scene-day.png) | ![](../screens/m2/m2-scene-night.png) |

| 白天近景 | 夜晚近景（沙地閃光） |
|---|---|
| ![](../screens/m2/m2-day-zoom.png) | ![](../screens/m2/m2-night-zoom.png) |

| 下雨 | 夜晚下雨 |
|---|---|
| ![](../screens/m2/m2-rain.png) | ![](../screens/m2/m2-rain-night.png) |

| 量子地圖 | 翻轉過場（t = 0.35） |
|---|---|
| ![](../screens/m2/m2-quantum.png) | ![](../screens/m2/m2-flip.png) |

| 高亮（投擲模式 + 三種提示 + 漩渦） | 黃昏 |
|---|---|
| ![](../screens/m2/m2-highlights.png) | ![](../screens/m2/m2-scene-dusk.png) |

## State 契約

`sync(state, dtMs, nowMs)` 讀取的欄位。**全部可省略**：state 中「有出現」（`!== undefined`）的欄位每幀
覆蓋對應 setter 的值；沒出現的欄位沿用 setter（測試台、其他部件可只用 setter）。View 不修改 state，
也不寫入 `ctx.world`。

```js
{
  // ── 地圖 ──（v1.1 MAP、cachedMapSeedNum）
  MAP: number[][],        // 或 map；MAP[gy][gx]：-1 深海、0 淺海、1 沙、2 草、3 石（20×18）
                          // 陣列「參照」改變才重建；省略時跟著 ctx.world（world.version 改變且地圖不同才重建）
  mapSeed: number,        // 或 seed；uint32。只影響每格色偏與沙粒閃光位置（v1.1 用同一個種子）

  // ── 量子地圖 ──（v1.1 isQuantumMap、worldFlip；§ 00q / § 22.7）
  isQuantumMap: boolean,  // 或 quantum；省略時跟著 ctx.world.quantum / setQuantum()（以最後一次變更為準）
  worldFlip: null | {
    phase: 'out' | 'flip' | 'in',
    t: number,            // 該階段進度 0..1
    toQuantum: boolean,   // 翻往哪個世界
  },

  // ── 深海漩渦 ──（v1.1 deepSeaWhirlpool；§ 22.5）
  deepSeaWhirlpool: null | { gx, gy, born? /* ms，time.nowMs；省略 = 設定當下，500 ms 淡入 */ },   // 或 whirlpool

  // ── 高亮 ──（v1.1 hoverTile；§ 20 drawTile）
  hoverTile: null | { gx, gy, mode?: 'normal' | 'throw' },
  throwMode: boolean,     // hoverTile.mode 省略時：true → 橘色投擲括號

  // ── 製作提示框 ──（v1.1 drawBasketCraftHint / drawNetCraftHint / drawSandcastleHint）
  hints: {
    basket?: null | { gx, gy },      // 綠框（別名 green）
    net?: null | { gx, gy },         // 藍框（別名 blue）
    sandcastle?: null | { gx, gy },  // 白框（別名 white）
  },

  // ── 雨 ──（v1.1 rainActive / rainIntensity；§ 00.5）
  rain: number | null | { intensity: number },   // 0 = 不下，0..1 小雨～大雨
}
```

與 v1.1 的差異、給 M9 的說明：

- **`tileNoise` 不需要提供**：每格色偏由 `appliedColorOffsets(map, seed)` 依 v1.1 的雜湊算出（同 v1.1）。
- **`wavePhase` 不需要提供**：v1.1 每 60fps 幀 +0.04，這裡用 `materials.uniforms.uTime`（ms）× 0.0024
  （匯出為 `WAVE_PHASE_PER_MS`），水面、浪花、沙地閃光共用。
- **`worldFlip`**：v1.1 的 `worldFlip` 以幀數計時；這裡改成「階段 + 進度」。M9 也可以不自己計時，
  改呼叫 `view.playFlip(toQuantum, onMidpoint)`（內部時間軸，時序見下）。翻轉中整個地圖（含水、漩渦）
  一起轉，`isQuantumMap` 在翻轉中**不讀**（由 `toQuantum` 推得前後世界）。
- **雨**：何時下雨（每 60 s 5% 機率、持續 18–42 s）是邏輯；本部件只畫。v1.1 的 `rainAlpha`
  淡入淡出（每幀逼近 5%）在本部件內做，M9 只要給目標強度。量子世界與翻轉中不畫雨。
- **`hoverTile`**：§16 把懸停高亮列在 M10；本次任務把高亮畫在 M2（括號必須貼合地形高度、跟著翻轉隱藏）。
  M10 只需要產生 `hoverTile` / `throwMode`。一般模式的括號是**白色**（v1.1 透明不畫，依任務需求改）。
- 夜晚黑暗、晝夜光照由 M1 處理，不必放進 state。

### 事件

| 事件 | payload | 何時 |
|---|---|---|
| `scene:flip` | `{ phase: 'out'\|'flip'\|'in', toQuantum }` | 翻轉進入新階段 |
| `scene:flip` | `{ phase: 'end' }` | 翻轉結束（下一幀沒有 worldFlip） |
| `scene:flip-mid` | `{ toQuantum }` | 翻到 90°（t = 0.5，v1.1 換背面貼圖的時刻）；`playFlip` 的 onMidpoint 同時呼叫 |

訂閱：無（`ctx.world` 用輪詢 `version` / `quantum`，不依賴 `world:change`）。

## 對外 API

```js
import { createSceneView } from './src/scene/index.js';   // 或 './src/scene/sceneView.js'

const scene = createSceneView(ctx);          // ctx.world 已有地圖時立即建好
ctx.addView(scene, () => state);             // 或每幀 scene.sync(state, dtMs, nowMs)

scene.buildMap(MAP, seed);                   // 換地圖：重用 buffer／貼圖，舊 geometry 全部 dispose
scene.setQuantum(true);                      // 直接切換量子配色（無過場）
await scene.playFlip(true, () => { /* 翻到 90°：換地圖、換玩家位置… */ });  // → true；被新的翻轉打斷 → false
scene.setRain(0.6);                          // 0..1
scene.setHover(gx, gy, 'normal' | 'throw');  // setHover(null) 清除
scene.setHint('basket' | 'net' | 'sandcastle', gx, gy);   // gx = null 清除；也接受 'green'/'blue'/'white'
scene.setWhirlpool(gx, gy);                  // gx = null 清除
scene.info;                                  // { triangles, vertices, grains, stats, buildMs, quantum, flipping, rain, rainAlpha }
scene.map; scene.seed;
scene.dispose();                             // 釋放所有 geometry / 材質 / 貼圖，從父節點移除
```

`createSceneView(ctx)` 需要 `ctx.materials`；`ctx.world`、`ctx.events`、`ctx.quality` 可選
（沒有 world 就用 `buildMap`／state 驅動）。

**翻轉過場**（`FLIP_TIMING = { outMs: 267, flipMs: 900, inMs: 267 }`，對應 v1.1 16／54／16 幀）：
`'out'`（玩家淡出，玩家由 M3 依 worldFlip 處理）→ `'flip'`（地圖繞螢幕水平軸 `FLIP_AXIS = (1,0,−1)/√2`
旋轉 0 → 180°，畫面上方往後倒，中途縮小 10%）→ `'in'`。背面（新世界）與正面共用 geometry，
材質只差量子係數 `q = 1 − uQuantum`，所以翻轉中兩個世界同時正確上色。翻完 `uQuantum` 設為新世界、
節點歸零。翻轉中沙地閃光、高亮、雨隱藏（同 v1.1 renderWorldFlip 只畫格子）；其他部件請讀
`state.worldFlip` 或聽 `scene:flip` 自行隱藏。

**節點**（`scene.object3d` 留在原點、不旋轉）：

```
object3d
 ├─ flipPivot（(0, BASE_Y, 0)；翻轉時旋轉）
 │   ├─ sideA：地形×4、水、漩渦、沙地閃光、高亮括號、提示箭頭
 │   └─ sideBRot（轉 180°）→ sideB：地形×4、水、漩渦（翻轉時才顯示；換地圖後預熱 3 幀）
 └─ 雨絲、水花（世界座標）
```

**其他匯出**（`src/scene/index.js`）：

| 匯出 | 說明 |
|---|---|
| `generateMap({ seed?, exitSide?, borderEdge? })` | v1.1 § 17 地形生成，同種子逐格相同。回傳 `{ map, seed, exitSide }` |
| `generateNextMap(prevMap, exitSide, seed?)` | 走出邊界的下一張地圖（延續邊緣） |
| `extractEdge`、`entryCell`、`firstMapSpawn`、`findLandSpawnNear` | 邊緣延續、入口、出生點（v1.1 同名邏輯） |
| `randomSeed`、`parseSeed`、`seedFromString`、`EXIT_SIDES`、`OPPOSITE`、`mapStats` | 種子工具、方向、統計 |
| `tileColorOffsets`、`sandProximityOffsets`、`appliedColorOffsets` | v1.1 每格色偏 |
| `mountSceneTerrain(ctx, opts)` | 讓其他部件的測試台用真實地形（見下） |
| `SCENE_COLORS`、`QUANTUM_TOP`、`V1_COLOR`、`V1_COLOR_QUANTUM` | 調色盤 |
| `HIGHLIGHT_STYLES`、`HINT_TYPES`、`RAIN_MAX`、`WHIRLPOOL_RADIUS`、`WAVE_PHASE_PER_MS`、`FLIP_TIMING`、`FLIP_AXIS` | 常數 |

`mapgen.js` 不 import three.js，M9 與 node 腳本可直接使用。對照驗證：
`node src/scene/dev/verify-mapgen.mjs [N]`（直接執行 v1.1 原始碼比對，300 個種子 × 5 張連續地圖全部相同）。

**其他測試台用真實地形**（harness 不改，在自己的 setup 裡一行）：

```js
import { mountSceneTerrain } from '../src/scene/testTerrain.js';
createHarness({ title: '…', async setup(ctx) {
  const terrain = mountSceneTerrain(ctx, { seed: 12345, gui: true });  // → { view, map, seed, regenerate(seed?), dispose() }
  // world.setMap、隱藏內建方塊地形、addView、假玩家移到出生點；?seed= ?quantum=1 ?rain= 可覆蓋
}});
```

選項：`seed`、`map`（直接給地圖）、`gui`（加「M2 真實地形」資料夾）、`quantum`、`rain`、
`movePlayer`（預設 true；`false` 不動假玩家）、`state`（每幀呼叫，回傳額外 state，例如 `hoverTile`）。

### 材質

全部由 `ctx.materials` 取得，自寫的 TSL 節點經 `materials.adopt()`（`src/scene/tslUtil.js` 的
`finalizeMaterial`，`outline: false`）。**用 adopt() 的原因**：地形與水的顏色是程序紋理
（雜湊／value noise／worley／距離場貼圖），還有 `positionNode`（量子世界水格變平地）與
`normalNode`（水波），工廠的參數無法表達。

| 物件 | 工廠 | darkAnchor | 說明 |
|---|---|---|---|
| 地形（沙、草、石、海床各 1） | `toon({ unique: true, flatShading: true })` | `positionGeometry.xz`（逐片段、靜止座標，翻轉時遮罩跟著地圖走） | colorNode：細沙粒、風紋、濕沙帶、草地斑駁與蕨葉紋、石地裂紋、海床水深與焦散；positionNode：`aYQ` 量子高度 |
| 水面 | `waterSurface({ unique: true })`，transparent、depthWrite false | `positionGeometry.xz` | 深度配色、正弦波法線、呼吸浪花帶、岸線白邊、高光與細碎反光（emissive，進 bloom） |
| 漩渦 | `unlit({ unique: true, transparent })` | `'object'` | 極座標畫環、螺旋臂、中心、漣漪 |
| 沙地閃光 | `glow({ unique: true })` | — `ignoreDarkness: true` | v1.1 `__bypassDarken`：夜裡也會閃 |
| 雨絲、水花 | `unlit({ unique: true, transparent })` | — `ignoreDarkness: true` | 自己控制夜晚色調（v1.1 rgba(175,200,230)） |
| 高亮括號、提示箭頭 | `unlit({ unique: true, transparent })` | `'object'` | 提示箭頭 depthTest false |

GLB／貼圖：無（全部程序生成）。內部 DataTexture 兩張：場貼圖 160×144（到陸地／草地／沙地的距離與平滑水深）、
逐格貼圖 20×18（落點高度、類型），換地圖時原地更新。

### 效能

| 品質 | 本部件 draw call | 說明 |
|---|---|---|
| low | 11 | 無陰影；雨滴 × 0.4 |
| med / high | 17 | 含陰影 pass；雨滴 × 0.7 / × 1 |

（測試台：雨 0.8、漩渦、三種提示框、懸停括號全開；以整個畫面的 draw call 減去隱藏本部件時的數量。）

- 地形約 13.5k 三角形（每格頂面 5×5 網格，側面只在外露處生成）；水面、雨、高亮都是 1 個 mesh／InstancedMesh。
- 雨：最多 `RAIN_MAX = 640` 滴，CPU 每幀只更新 uniform；`55 + 250·i` × `quality.settings.particleScale`。
- 換地圖（`buildMap`）約 35–65 ms（SwiftShader 軟體渲染下量測）；連換 20 張地圖後
  `renderer.info.memory` 不變（無洩漏）。

## 測試台

- 開啟：`test/scene.html`。URL 參數：`seed=<種子>`、`quantum=1`、`rain=<0..1>`、`whirlpool=1`、
  `hover=gx,gy`、`throw=1`、`hints=1`、`flip=<0..1>`（凍結在翻轉中的某個進度）、`player=gx,gy`，
  以及 harness 的 `time=day|dusk|night`、`zoom=`、`q=low|med|high`、`webgl=1`。
- 預設種子 `7776458`（深海、淺海、沙、草、石都有）。地圖用 `generateMap` 產生；假 state 由 GUI 組成。
- GUI：
  - **地圖**：種子輸入、隨機、出口方向 + 「走出邊界（延續）」、地圖統計
  - **世界／天氣**：量子地圖（直接切換）、播放翻轉、雨量、晝夜（harness）、深海漩渦
  - **高亮**：滑鼠懸停（`world.pickTile`）、一般／投擲模式、三種提示框
  - **統計**：三角形、沙粒閃光數、重建時間（ms）
- `window.__scene`（View）、`window.__ctx`（harness ctx）可在 console 操作。
- 截圖指令：
  ```bash
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-scene.png --all-times --zoom 1.1
  ```
  其他截圖：
  ```bash
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-day-zoom.png --time day --zoom 2.2 --params "player=9,10"
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-night-zoom.png --time night --zoom 1.9 --params "player=9,10"
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-rain.png --time day --zoom 1.5 --wait 1500 --params "rain=0.9&player=9,10"
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-rain-night.png --time night --zoom 1.9 --wait 1500 --params "rain=0.9&player=9,10"
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-quantum.png --time day --zoom 1.1 --params "quantum=1"
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-flip.png --time day --zoom 1.1 --params "flip=0.35"
  node tools/screenshot.mjs test/scene.html docs/screens/m2/m2-highlights.png --time day --zoom 1.9 --params "hints=1&hover=9,9&throw=1&whirlpool=1&player=9,9"
  ```
- 已驗證：`--all-times` 以 0 結束（WebGL2）；`--webgpu` 也無錯誤。

## 已知限制

- **命名**：測試台 `test/scene.html`、截圖 `docs/screens/m2/` 依任務指示；ARCHITECTURE §15/§16 的慣例是
  `test/m2-scene.html`、`docs/screens/m2-scene/`。整合時要統一的話改名並更新本文件的路徑即可（沒有程式引用這些路徑）。
- **翻轉的背面何時出現**：v1.1 是 2D 壓扁，翻到 90° 才換背面；3D 版是真的繞螢幕水平軸旋轉，鏡頭俯角 30°，
  所以轉過約 30° 就開始看到背面（物理上正確）。`onMidpoint` / `scene:flip-mid` 仍在 t = 0.5。
- **翻轉中其他部件的物件**不會跟著地圖轉：請依 `state.worldFlip` 隱藏（同 v1.1 只畫格子）。
- **漩渦**比 v1.1 大 1.3 倍（3D 斜視下原尺寸太小看不清）。
- **一般懸停括號**為白色（v1.1 透明）。
- **細節隨縮放淡出**：沙粒、蕨葉紋、石地斑點等高頻紋理依螢幕像素密度（fwidth）淡出，避免縮小時閃爍
  （ART_DIRECTION 禁止高頻雜訊），所以縮小時表面較平滑。
- **雨是真的 3D 雨**：雨絲沿世界 −Y 落下、往螢幕右側飄，水花落在實際地面／水面高度；
  裁切以「投影到地面的位置」是否在地圖內判斷，邊緣附近與 v1.1 的菱形裁切略有不同。
- **時間**：翻轉、雨的淡入淡出用 `dtMs`／`nowMs`（遊戲時間，dt 上限 100 ms），在很慢的機器上會比實際時間長。
- **透明水面**：見 ARCHITECTURE §18；水下物件依自己的位置變暗。

## 契約變更請求

```
### 契約變更請求 1
- 檔案：src/render/materials.js
- 需求：unlit()／hologram() 產生的 MeshBasicNodeMaterial 預設給 emissiveNode = vec3(0)（或 emissiveIntensity = 1）
- 理由：草稿階段發現 MeshBasicNodeMaterial 有 emissive 顏色但沒有 emissiveIntensity，
        後製的 emissive MRT 會讀到 NaN，bloom 把 NaN 擴散成整個畫面全黑。現在的 foundation 沒重現，
        但只要有人在 unlit 材質上設定 emissive 就會踩到
- 暫時做法：src/scene/tslUtil.js 的 finalizeMaterial 自己補 emissive／emissiveIntensity／emissiveNode
- 影響：只補預設值，視覺不變
```

```
### 契約變更請求 2
- 檔案：docs/ARCHITECTURE.md §8.4
- 需求：事件表加入 scene:flip { phase, toQuantum }、scene:flip-mid { toQuantum }
- 理由：M3（玩家淡出淡入）、M6／M7（翻轉中隱藏物件）需要知道翻轉階段；也可以直接讀 state.worldFlip
- 暫時做法：事件已由 M2 發出
- 影響：只新增
```

```
### 契約變更請求 3（可選）
- 檔案：src/core/harness.js、§15 規則 6
- 需求：createHarness({ terrain: 'scene' }) 選項，內部呼叫 mountSceneTerrain；或明文允許各測試台 import src/scene/testTerrain.js
- 理由：任務要求「在你的模組內提供掛載函式」讓其他部件測試台用真實地形；但 §15 規則 6 禁止 import 別的部件
- 暫時做法：src/scene/testTerrain.js 的 mountSceneTerrain(ctx)，各測試台自行 import（只用於 test/）
- 影響：只新增；不用的測試台不受影響
```
