# Quantum-Beach 3D 架構說明

這份文件是所有後續開發的唯一入口。接手某個部件時，只要讀這份文件和你自己的資料夾（`src/<部件>/`、`docs/modules/<部件>.md`），就能開工。

---

## 1. 目標

把 v1.1 的等角島嶼生存遊戲（`reference/Quantum-Beach_v1.1.html`，Canvas 2D，約 15,700 行）重做成 three.js 3D。

- 玩法規則沿用 v1.1（20×18 格、一張一張生成地圖、一次走一格、五種高度、晝夜與黑暗遮罩）。
- 畫面是「微縮模型」風格：柔和卡通光影、tilt-shift 景深、淡淡的光暈。
- **場景、角色、椰子樹、移動手感以目前的 3D 原型為準**（「QB 3D 地形原型」）。v1.1 只當規則參考，不參照它的場景外觀。
- 每個部件可以由不同的人（或不同的 Claude 對話）獨立開發，彼此只透過 Core 契約溝通。

## 2. 已定案的技術決策

| 項目 | 決定 |
|---|---|
| 渲染 | `three/webgpu`（WebGPURenderer），瀏覽器不支援時自動退回 WebGL2；網址 `?webgl=1` 強制 WebGL2 |
| Shader | 全部用 TSL（`three/tsl`），不寫 GLSL/WGSL 字串 |
| 版本 | three **0.187.0**、lil-gui **0.21.0**（2026-12-11 查 npm 的最新穩定版），importmap 從 jsDelivr 載入，鎖定版本 |
| 建置 | 沒有建置步驟。多檔 ES modules，所有路徑相對，放在 GitHub Pages 子路徑也能跑 |
| 鏡頭 | 固定等角正交鏡頭，偏航 45°、俯角 30°（等於 v1.1 的 2:1 菱形），只能縮放 |
| 邏輯／畫面 | 完全分離。邏輯只產生 state 物件、不碰 three；每一種美術是一個 View，只讀 state |
| 模型 | 角色與有骨架的動物（海鷗、螃蟹、兔子、鯊魚）用 Blender 腳本產生 GLB；其他全部程序化 |
| 時間 | 一律毫秒（`dtMs`、`nowMs`） |
| 色調 | NeutralToneMapping、sRGB 輸出（原型定案） |

## 3. 資料夾結構

```
index.html                 遊戲本體（進入點 src/main.js）
src/
  main.js                  接線：Core + 渲染 + 邏輯 + 各 View（不放規則、不放美術）
  core/        M0          契約：units / world / events / time / assets / view / harness / rng
  render/      M1          渲染引擎：renderer / camera / lighting / materials / post / daynight / quality
  logic/       M9          遊戲規則：mapgen（地形生成）/ game（移動、邊界、轉場、輸入）
  scene/       M2          地形、海面、草叢小石子
  character/   M3          小野人
  trees/       M4          椰子樹
  plants/      M5          （待做）
  objects/     M6          （待做）
  animals/     M7          （待做）
  fx/          M8          腳印、漣漪、水花、氣泡
  ui/          M10         按鈕、說明、淡黑遮罩、邊界箭頭
assets/models/             GLB（caveman.glb、palm.glb）
tools/
  screenshot.mjs           Playwright 截圖
  blender/lib/             Blender 腳本共用函式（待做）
test/                      每個部件一個測試頁（engine.html 是 M1 的）
docs/
  ARCHITECTURE.md          本文件
  ART_DIRECTION.md         美術方向
  modules/                 每個部件的說明（README.md 是範本）
  screens/<部件>/          截圖
reference/                 v1.1 原始檔與圖片（不要改）
```

## 4. 與提示詞不同、以原型為準的地方

提示詞的數值與原型不同時，一律以原型為準（原型的行為不得退步）。

| 項目 | 提示詞 | 實際採用（原型） |
|---|---|---|
| 地形頂面高度 TOP_Y | 暫定值 | 深海海床 -0.55、淺海海床 0、沙 0.28、草 0.56、石 0.84；海面 0.17；底座底 -1.15 |
| 角色身高 | 約 1.6 | 約 **1.8** 格（GLB 縮放 1.76），涉水時水面約到腰 |
| 椰子樹高 | 約 5.0 | 約 **3.7** 格（GLB 縮放 1.15 × 每棵 0.92–1.08），樹冠約 3 格寬 |
| 縮放範圍 | 0.8–2.5× | **0.8–3.5×**；超過 1× 開始跟隨角色，2.2× 完全跟隨 |
| Tone mapping | AgX | **Neutral** |
| 太陽方向 | 畫面右上（v1.1 右側面較亮） | **畫面左上**（世界 (-10, 15, 6.5)，+Z 那一面較亮） |
| 輪廓線 | 細深色輪廓 | 已實作 inverted hull，但**預設不開**（原型沒有輪廓線） |
| Bloom | 高門檻 | 新增，門檻 1.3、強度 0.35，只有 high 品質開；一般表面不會發光 |
| tilt-shift | 對焦帶跟著玩家 | 原型公式：對焦帶 0.10–0.30、漸層 0.32、模糊 sigma 4、半解析度；B 鍵開關 |
| 解析度 | 依品質 | 最高 pixelRatio 1.5（原型） |
| 移動 | 一次一格 | 原型手感：每秒 6.2 格、深海 ×0.78、高低差小跳 0.16、淺海↔深海斜坡不跳 |
| 邊界 | 換地圖 | 邊界保護：走到邊緣先停，再往外一次（重按方向鍵或再點地圖外）才換圖 |
| 轉場 | — | 淡黑（同 v1.1）與鏡頭平移兩種，P 鍵切換 |
| 點擊移動 | — | 最短路、步數相同時轉彎最少，會繞過椰子樹；可點地圖外換圖 |
| 晝夜 | 新增 | 原型沒有晝夜；這次加上，數值同 v1.1（白天 300000、轉換 10000、夜晚 30000 ms） |
| 材質名稱 | Skin、Hair、Beard、Skirt… | 用 GLB 實際的名稱（Skin、SkinNose、Hair、Beard、Leaf、LeafDark、Vine、Wood、WoodKnot、EyeWhite、Iris、Mouth；椰子樹 PalmLeaf、PalmTrunk、Coconut） |
| `reference/` | 已存在 | repo 原本沒有，這次把根目錄的 v1.1 `index.html` 與圖片移進 `reference/` |
| 額外檔案 | — | `src/core/rng.js`（亂數與雜訊）、`src/main.js`（接線）、`src/logic/`（先放原型的規則） |

## 5. 單位與比例

- 1 格 = 1 world unit，Y 朝上。
- 地圖中心在原點。格子中心：`x = gx - (COLS-1)/2`、`z = gy - (ROWS-1)/2`（`gridToWorld`）。COLS、ROWS 都是偶數，所以格子邊界落在整數上。
- 畫面方向（同 v1.1）：`gx+1` 往畫面右下，`gy+1` 往畫面左下。鏡頭在 `target + (d, h, d)`。
- 方向 `dir`：0 = gy-1（D／→）、1 = gx+1（S／↓）、2 = gy+1（A／←）、3 = gx-1（W／↑）。
- glTF 模型預設面向 +Z；`dirToYaw(dir)` 回傳讓模型面向該方向的 `rotation.y`。

| 常數（`src/core/units.js`） | 值 | 說明 |
|---|---|---|
| `COLS × ROWS` | 20 × 18 | 地圖大小 |
| `TILE_TOP` | -1: -0.55、0: 0、1: 0.28、2: 0.56、3: 0.84 | 方塊頂面（水格是海床） |
| `WATER_Y` | 0.17 | 海面 |
| `BASE_Y` | -1.15 | 底座（土層底部） |
| `SWIM_Y` | WATER_Y - 0.46 | 深海裡角色腳底高度 |
| `SLOPE_W` | 0.85 | 淺海→深海海床斜坡寬度（只畫在深海格內） |
| `SCALE.characterHeight` | 1.8 | ✓ 原型定案 |
| `SCALE.palmHeight` | 3.7 | ✓ 原型定案 |
| `SCALE.crabWidth` / `gullWingspan` / `rabbit` / `shark` | 0.35 / 1.0 / 0.45 / 2.2 | 暫定，M7 可提出修改 |

函式：`gridToWorld(gx, gy, type?)`、`worldToGrid(x, z)`、`topY(type)`（陸地＝頂面、水＝海面）、`groundY(type)`、`standY(type)`、`dirToYaw(dir)`、`inBounds(gx, gy)`。

## 6. View 介面與 ctx

每一種美術都是一個 View 工廠：

```js
export function createXxxView(ctx) {
  return {
    object3d,                         // 交給呼叫端加進 scene
    sync(state, dtMs, nowMs) { },     // 每幀呼叫；只讀 state
    dispose() { },                    // 釋放自己建立的 geometry / material / texture、解除事件
  };
}
```

`ctx = { scene, world, materials, assets, quality, events, time, camera, renderer }`

| 欄位 | 內容 |
|---|---|
| `world` | `core/world.js`：`MAP`、`tileAt`、`pickTile(ndcX, ndcY)`、`pickPlane(ndcX, ndcY, y)`、`offset` |
| `materials` | `render/materials.js`（唯一的材質來源，見第 7 節） |
| `assets` | `core/assets.js`：`loadGLTF(path)`（快取）、`instance(path)`（含骨架的獨立複本） |
| `quality` | 目前品質設定（唯讀） |
| `events` | `core/events.js`：`on / off / once / emit`（一次性事件；持續資料放 state） |
| `time` | `core/time.js`：`nowMs`、`dtMs` |

規則：sync 不得修改 state；需要的畫面狀態（例如轉身的平滑角度）存在 View 自己身上。載入 GLB 的 View 可以提供 `ready` Promise。

### 目前的 state（`src/logic/game.js`）

```
state.maps        [{ key, gen: { map, seed, trees }, offset: {x, z} }]   要畫的地圖（平移轉場時 2 張）
state.map         目前地圖 MAP[gy][gx]（-1..3）
state.trees       Set('x,y')  擋路的格子
state.mapOffset   {x, z}  目前地圖在 world 的位移
state.player      { gx, gy, fx, fy, tx, ty, t, frame, dir, y, yFrom, walk, moving, swim }
state.edgeArm     { side, x, y, t } | null
state.transition  'fade' | 'pan'；state.fade { state, alpha }；state.pan { t, dur, sx, sz, k } | null
state.cameraCenter {x, z}；state.clickGoal；state.tilt；state.mapId
```

一次性事件：`fx:footprint { x, y, h, tile, yaw }`、`fx:ripple { x, y, strength }`、`fx:splash { x, y }`、`fx:bubble { x, y }`、`fx:clear`、`map:changed`、`pan:done { sx, sz }`。座標都是目前地圖的格座標。

## 7. 材質（`src/render/materials.js`）

**所有部件只能從這裡拿材質**，不要自己 `new` 原生材質。原因：夜晚黑暗遮罩是玩法規則，必須每個材質都套用。

| API | 用途 |
|---|---|
| `toon({ color, colorNode, emissive, emissiveIntensity, ignoreDarkness, darkAt, underwater, vertexColors, wind, transparent, opacity, side })` | 一般物件。MeshToonNodeMaterial + 原型的漸層（背光面 0、受光面三階） |
| `unlit({ color, colorNode, vertexColors, transparent, opacity, opacityNode, ignoreDarkness, ... })` | 不受光（特效、剖面）；沒給 colorNode 時可在執行期改 `material.color` |
| `glow({ color, intensity, opacity, ignoreDarkness = true })` | 加法發光，亮度 > 1 給 bloom |
| `hologram({ color, power, intensity, opacity, ignoreDarkness = true })` | fresnel 半透明（量子類） |
| `waterSurface({ depthTexture })` | 正式海面（原型 shader）；回傳 `{ material, offset, setDepthTexture }` |
| `outline(mesh, { color, width })` | inverted hull 輪廓線（掛在 mesh 底下） |
| `fromGLTF(root, { tint, colorFor, transparent, darkAt, castShadow, ... })` | 把 GLB 的材質依名稱換成 toon |
| `nightMask(colorNode, opts)`、`underwater(colorNode)` | 自訂 TSL 顏色節點時用（toon / unlit 已內建） |
| `U` | 共用 uniforms：`night`、`playerXZ`、`time`（ms）、`timeSec`、`wind`、`quantum`、`waterY` |
| `createSky(scene)` | 背景漸層，晝夜由 `daynight.apply` 驅動 |

### 夜晚黑暗遮罩（必須與 v1.1 § 00b 一致）

- c = 片段與「玩家所在格中心」的切比雪夫格距。
- c ≤ 1 → 暗 30%；c = 2 → 暗 70%；c ≥ 3 → **全黑**；再乘上 nightFactor。
- 1↔2 的過渡以 1.5 為中心、寬 0.35；2↔3 的過渡落在 2.15–2.5，所以第 3 圈以外一定是真正的黑（v1.1 有「看不見的椰子樹會瞬移」，不能被看見）。
- `U.playerXZ` 要給玩家「所在格」的中心（同 v1.1 用 `Math.round(player.gx)`）。
- 高大的物件（樹）用 `darkAt: 'object'`，整個物件依所在格判斷明暗。InstancedMesh 只能用預設的逐片段判斷。
- 夜間發光物用 `ignoreDarkness: true`。
- 側面會往格子內收 0.02 再判斷，因為方塊側面剛好落在格線上。

### GLB 材質命名約定

GLB 的材質名稱決定 toon 顏色。`materials.TINT` 有的名稱用表中顏色，沒有的用 GLB 自己的 base color；GLB 的頂點色（手刷明暗）會乘上去。現有名稱：Skin、SkinNose、Hair、Beard、Leaf、LeafDark、Vine、Wood、WoodKnot、EyeWhite、Iris、Mouth、Eye、Skirt。新角色或動物（Feather、Beak、Shell、Fur…）請在 PR 的「契約變更請求」提出要加進 TINT 的顏色。

### 輪廓線

評估過 `toonOutlinePass` 與 inverted hull，選 **inverted hull**：
- toonOutlinePass 會把整個場景再畫一次、所有東西都描邊、顏色只有一種，也不會跟著夜晚遮罩變黑。
- inverted hull 可以只描想要的物件、線寬以 world unit 指定、會套夜晚遮罩。SkinnedMesh 的 hull 會綁同一副骨架（實驗性）。
- 規格：細（預設 0.012）、深棕色 `#2a2420`，不要純黑。預設不開，維持原型的樣子。

## 8. 品質分級（`src/render/quality.js`）

| 品質 | pixelRatio 上限 | 陰影 | tilt-shift | bloom |
|---|---|---|---|---|
| low | 1.0 | 關 | 關 | 關 |
| med | 1.25 | 1024、半徑 2 | 開（sigma 3） | 關 |
| high | 1.5 | 2048、半徑 3 | 開（sigma 4） | 開 |

桌機預設 high（＝原型），行動裝置預設 med，網址 `?q=low|med|high` 可強制。

## 9. 晝夜（`src/render/daynight.js`）

白天 300000 → 轉換 10000 → 夜晚 30000 → 轉換 10000 ms，循環。輸出 `nightFactor`（0..1）與 `phase`。燈光從白天暖白 → 黃昏橘 → 夜晚深藍內插，夜晚玩家身上有暖色小點光源。`setTimeOverride('day' | 'dusk' | 'night' | 毫秒 | null)` 可固定時段；遊戲與測試頁都支援 `?time=day|dusk|night`。

## 10. 測試台（`src/core/harness.js`）

```js
import { createHarness } from '../src/core/harness.js';
await createHarness({
  title: 'M4 椰子樹',
  async setup(ctx) { const v = createTreesView(ctx); ctx.root.add(v.object3d); await v.ready; this.v = v; },
  update(dtMs, nowMs, ctx) { this.v.sync(ctx.state, dtMs, nowMs); },
  gui(gui, ctx) { /* 自己的控制項 */ },
});
```

- 內建 8×8 測試地形（五種地形）、假玩家（夜晚遮罩中心，可拖曳）、時段、縮放、品質、tilt-shift、bloom、turntable、格線。
- `ctx.state` 是假的遊戲狀態，欄位和正式的一樣（player、maps、mapOffset、map）。
- 測試頁的 importmap 照抄 `test/engine.html`。

## 11. 截圖

```
npm install
npx playwright install chromium
node tools/screenshot.mjs test/engine.html docs/screens/m1/engine-day.png --time day
node tools/screenshot.mjs test/engine.html docs/screens/m1/engine-night.png --time night
```

參數：`--time day|dusk|night`、`--zoom 1.4`、`--size 1280x720`、`--q med`、`--seed 12345`（遊戲頁）、`--webgpu`（預設用 WebGL2 + SwiftShader，沒有 GPU 也能跑）。頁面有 console 錯誤時結束碼為 1。需要網路（jsDelivr）。

## 12. 部件開發規則

1. 只改自己的檔案：`src/<部件>/`、`test/<部件>.html`、`docs/modules/<部件>.md`、`docs/screens/<部件>/`，以及自己的 `assets/`、`tools/` 檔案。
2. 需要改 `src/core/` 或 `src/render/` 時，不要直接改，在 PR 裡寫一段「**契約變更請求**」說明要改什麼、為什麼。
3. 材質只能從 `materials.js` 拿。
4. 大量重複的東西用 InstancedMesh，共用 geometry 與 material；dispose 要確實。
5. 完成條件：
   - 測試頁單獨開啟可以跑，console 沒有錯誤；
   - 白天、夜晚各一張截圖放進 `docs/screens/<部件>/`；
   - 更新 `docs/modules/<部件>.md`（照 `docs/modules/README.md` 的範本）。
6. 分支 `m<編號>-<名稱>`（例：`m4-trees`），PR 到 main。

## 13. 部件清單與相依

| 編號 | 部件 | 資料夾 | 依賴 | 狀態 |
|---|---|---|---|---|
| M0 | Core 契約 | `src/core` | — | ✓ 這次完成 |
| M1 | 渲染引擎 | `src/render` | M0 | ✓ 這次完成 |
| M2 | 場景（地形、海面） | `src/scene` | M0、M1 | 原型已拆入；待加：量子地圖配色、草叢搖晃、沙粒閃光 |
| M3 | 角色 | `src/character` | M0、M1、Blender | 原型已拆入；待加：攻擊、揮手、滴水 |
| M4 | 樹木 | `src/trees` | M0、M1 | 原型已拆入；待加：掉椰子、砍樹 |
| M5 | 植物 | `src/plants` | M0、M1 | 待做 |
| M6 | 物件 | `src/objects` | M0、M1 | 待做 |
| M7 | 動物 | `src/animals` | M0、M1、Blender | 待做（海鷗、螃蟹、兔子、鯊魚） |
| M8 | 特效 | `src/fx` | M0、M1 | 原型已拆入（腳印、漣漪、水花、氣泡） |
| M9 | 遊戲邏輯 | `src/logic` | M0 | 原型規則已拆入；待移植 v1.1 其他規則 |
| M10 | 介面 | `src/ui` | M0、M9 | 原型已拆入（按鈕、說明、淡黑、邊界箭頭） |

## 14. 合併流程

1. 從 main 開分支 `m<編號>-<名稱>`。
2. 完成第 12 節的完成條件。
3. 開 PR 到 main，說明：做了什麼、截圖、已知限制、有沒有「契約變更請求」。
4. 有契約變更時，先合併 M0／M1 的變更，再合併部件。
5. 合併後 GitHub Pages 會更新根目錄的 `index.html`。
