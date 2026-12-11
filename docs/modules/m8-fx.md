# M8 特效

> 短暫的視覺效果與頭頂圖示：足跡、漣漪、水花、身上滴水、水泡、煙霧、碎片、羽毛、金色閃光、
> 雷射光柱與焦痕、能量盾、驚嘆號、飢渴警示、雨。全部建立在一套共用的 GPU 粒子系統上。

- 分支：`m8-fx`
- 資料夾：`src/fx/`
- 測試台：`test/m8-fx.html`
- 截圖：`docs/screens/m8/`（使用者指定的資料夾；檔名用部件代號 `m8-fx-*`）
- v1.1 參考：§ 03 地面特效引擎（`addFootprint`/`drawFootprint`、`addRipple`/`drawRipplesAt`、水面氣泡、
  `addSplash`、`drawBodyDroplets`）、§ 13 煙霧（`addCoconutSmoke`、錨點煙、`drawMeatSmokes`、`drawVineSmokes`）、
  爆裂碎片（`drawCrabBursts`、`drawShellFragments`、沙堡爆裂）、`drawPebbleSplashes`、§ 14 海鷗死亡羽毛、
  § 01e `drawQPSparkles`、§ 01f `drawLaserBeam`/`drawLaserScorches`/`drawEnergyShields`、
  § 22.5 觸手水花、§ 22.7 鯊魚水花、`drawExclamation`、§ 23 `drawSurvivalIcons`、§ 00.5 下雨

## 截圖

| 白天 | 夜晚 |
|---|---|
| ![](../screens/m8/m8-fx-day.png) | ![](../screens/m8/m8-fx-night.png) |
| ![](../screens/m8/m8-fx-laser-day.png) | ![](../screens/m8/m8-fx-laser-night.png) |
| ![](../screens/m8/m8-fx-water-day.png) | ![](../screens/m8/m8-fx-water-night.png) |
| ![](../screens/m8/m8-fx-rain-day.png) | ![](../screens/m8/m8-fx-rain-night.png) |

| 檔案 | 內容 |
|---|---|
| `m8-fx-day / dusk / night.png` | 總覽（縮放 2×）：足跡、煙、螃蟹爆裂、鵝卵石水花、漣漪、金色閃光、雷射＋能量盾、滴水、頭頂圖示 |
| `m8-fx-zoom1-day.png` | 總覽，縮放 1× |
| `m8-fx-water-*.png` | 水花 4 種（enter / pebble / tentacle / shark）、水泡（含缺氧紅色）、漣漪、站在淺海的角色滴水 |
| `m8-fx-smoke-day.png` | 煙霧 4 種：normal（左）、quantum（後）、meat（右）、vine（前） |
| `m8-fx-debris-day.png` | 螃蟹 / 沙堡 / 貝殼爆裂（toon 立體碎塊）與羽毛 |
| `m8-fx-laser-*.png` | 金色光柱、命中光、焦痕、能量盾與命中漣漪 |
| `m8-fx-icons-day.png` | 驚嘆號 + 口渴（危急）+ 飢餓，跟隨角色頭頂（縮放 2.5×） |
| `m8-fx-footprints-day.png` | 足跡由石地 → 草地 → 沙地（顏色依格子自動決定），右側為濕腳印 |
| `m8-fx-rain-*.png` | 大雨（305 滴）：斜落雨絲＋落地小水環；夜晚依位置變暗 |
| `m8-fx-stress-day.png` | 壓力測試：每幀全部 preset ×2、45 幀＋大雨 → fx draw calls **+7**（預算 15） |

## State 契約

粒子類特效（足跡、漣漪、水花、滴水、水泡、煙、碎片、羽毛、閃光、焦痕）沿用 v1.1 的設計：
**由 View 自己持有的裸陣列 / ring buffer**，不進 entity registry，也不出現在 state 裡；
M9 在事件發生時呼叫 `emit()`（見「對外 API」）。粒子的隨機細節由 View 產生。

持續性特效**由 state 驅動**，這個部件讀取下列狀態（欄位名稱沿用 v1.1；時間戳是 `time.nowMs`，
與傳給 `sync` 的 `nowMs` 同一個時鐘）：

```js
// v1.1：player（§ 00）— 頭頂圖示 / 驚嘆號 / 滴水的位置
player: { gx: number, gy: number }        // 小數格（插值中）；在淺海 / 深海時依 v1.1 下沉 10px / 40px

// v1.1：exclamationState（drawExclamation）— 頭頂驚嘆號，閃 3 次（280ms 一個半週期）後消失
exclamationState: null | { born: number /* ms */ }       // count / visible 欄位不需要，View 由 born 計算

// v1.1：§ 23 drawSurvivalIcons — 頭頂飢渴警示
playerThirst: number    // 0..THIRST_MAX(10)；< 8 顯示水滴，≤ 0 危急（紅色、快速跳動）
playerHunger: number    // 0..HUNGER_MAX；< 8 顯示雞腿，≤ 0 危急
playerResting: boolean  // true 時隱藏飢渴圖示（驚嘆號照常）

// v1.1：laserBeam（§ 01f）— 金色光柱 800ms（LASER_BEAM_DURATION）
laserBeam: null | {
  fromGx: number, fromGy: number,   // 雷射沙堡所在格；起點高度 = 格頂面 + opts.laserFromHeight
  toGx: number, toGy: number,       // 命中格
  startTime: number,                // ms；換新的 startTime = 新的一道光柱（觸發命中光＋焦痕）
  fromH?: number, toH?: number,     // 3D 新增（選填）：起點 / 終點離格頂面的高度（u）
}

// v1.1：energyShields（§ 01f）— 投擲物打到雷射沙堡時的能量盾（3D 版是球形＋命中漣漪）
energyShields: Array<{
  gx: number, gy: number,           // 沙堡所在格；中心 = 格頂面 + opts.shieldHeight
  born: number, duration: number,   // ms（v1.1 為 500）
  fromGx?: number, fromGy?: number, // 3D 新增（選填）：投擲物來的方向；省略時朝向 player
}>                                  // v1.1 的 particles 欄位不需要（火花由 View 產生）

// v1.1：§ 00.5 下雨
rainActive: boolean                 // 是否補充雨滴（雨停後既有雨滴自然落完）
rainAlpha: number                   // 0..1，邏輯端平滑後的不透明度
rainTargetCount?: number            // 55（小雨）..305（大雨），預設 180；× particleScale
rainSpeedMul?: number               // 0.85..1.45，預設 1
```

- 與 v1.1 的差異：v1.1 的特效狀態以**螢幕像素**存放（`ripples[i].x/y`、`rainDrops`…）。3D 版不放進 state，
  一律以 `emit()` 的格子座標（`gx`, `gy`）或 world 座標觸發。
- `laserScorches` 不需要傳：每道新光柱會自動在命中點產生焦痕（v1.1 發射時同時推入兩者）。
- 這個部件**不發出、也不訂閱**事件（驚嘆號、光柱的結束時間由 v1.1 邏輯自己清除 state）。

## 對外 API

```js
import { createFxView, FX_PRESETS } from './src/fx/index.js';

const fx = createFxView(ctx, { /* options，見下表 */ });   // ctx = ViewContext（ARCHITECTURE § 7）
stage.add(fx.object3d);
fx.sync(state, dtMs, nowMs);                // 每幀；不修改 state
fx.emit('splash', { gx: 9, gy: 12, variant: 'pebble' });   // 一次性特效 → 回傳產生的粒子數
fx.clear();                                 // 換地圖 / 重新開始：清掉所有暫態特效
fx.stats();                                 // 除錯：{ drawCalls, visible, live, lasers, shields, icons, emitters }
fx.dispose();                               // 釋放 geometry / 材質 / 貼圖，從父節點移除（可重複呼叫）
```

`ctx` 用到：`materials`（必須）、`world`（格子 → 高度、雨的落點；建議）、`quality`（`settings.particleScale`；建議）。

| options | 預設 | 說明 |
|---|---|---|
| `resolveSocket(actorId, socket, out)` | — | 取角色 socket 的 world 座標（`'socket_head'` 頭頂圖示、`'socket_body'` 滴水），寫入 `out`（Vector3）並回傳 `true`。M3 完成後由整合者提供；沒有或回傳 `false` 時，`actorId === 'player'` 以 `state.player` 推算 |
| `headHeight` | `SCALE.characterHeight`（1.6） | 由 `state.player` 推算時的頭頂高度 |
| `iconLift` | 0.28 | 頭頂到圖示的距離（u） |
| `laserFromHeight` | 1.1 | 光柱起點在沙堡格頂面上方的高度（待 M6 雷射沙堡模型確定後調整） |
| `shieldHeight` / `shieldRadius` | 0.5 / 0.55 | 能量盾中心高度與半徑 |
| `random` | `Math.random` | 亂數（測試台用固定種子） |
| `rain` | `true` | `false` = 不畫雨。M2（CCC-0324/Quantum-Beach#4）也做了雨；ARCHITECTURE 的部件表把雨分給 M8，整合時二選一，避免畫兩次 |
| `capacity` | `{ sprite: 8192, glow: 4096, ground: 2048, chunk: 2048 }` | 各粒子池上限（ring buffer，滿了覆寫最舊的） |

### emit presets

位置參數一律可用 **`gx, gy`（格子，可小數；y = 該格頂面，`h` = 再往上的高度）** 或 `pos`
（`[x,y,z]` / `{x,y,z}` world / `{gx, gy, h}`）。全部接受 `scale`（預設 1）。數量會乘
`quality.settings.particleScale`（low 0.4 / med 0.7 / high 1）。時間參數一律 ms。

| preset | 主要參數 | 外觀 | v1.1 來源 |
|---|---|---|---|
| `footprint` | `yaw`（rad，0 = +Z）或 `dir`（0..3）、`foot`（0/1，省略時自動交替）、`surface`（省略時依格子：沙/草/石，其他 `wet`）、`lifeMs`（1500±15%） | 貼地腳印（腳掌＋腳趾），30% 後淡出 | § 03 `addFootprint` / `drawFootprint` |
| `ripple` | `lifeMs`（3000±20%） | 水面同心圓：外圈擴張變細，15% 後出現內圈 | § 03 `addRipple` / `drawRipplesAt` |
| `bubble` | `count`（1）、`spread`（0.3）、`critical` | 上浮水泡；`critical` = 缺氧紅色＋紅光 | § 03 `surfaceBubbles` |
| `splash` | `variant`：`enter` / `pebble` / `tentacle` / `shark`、`count`、`ripple`（false 可關） | 速度拉伸的水滴（落回水面消失）＋冠狀水環；觸手 / 鯊魚另有白色泡沫 | `addSplash`、`addPebbleSplash`、`spawnEmergeSplash`、`sharkSplashes` |
| `drip` | `actorId`（`'player'`）或位置、`intensity`（深海 1.0、淺海 0.65）、`durationMs`（700）、`radius`（0.3）、`socket` | 身上滴水，跟著角色移動（CPU 發射器＋GPU 水滴） | § 03 `startBodyDrip` / `drawBodyDroplets` |
| `smoke` | `variant`：`normal` / `quantum` / `meat` / `vine` | toon 煙團；quantum = 藍白／青／淡紫＋光暈＋星光；meat = 暖棕＋肉屑；vine = 綠灰＋葉片 | § 13、錨點煙、`drawMeatSmokes`、`drawVineSmokes` |
| `burst` | `variant`：`crab` / `shell` / `sand`、`dir`（貝殼碎片的扇形方向 yaw）、`count` | toon 立體碎塊（落地後縮小消失）＋碎片／沙塵 | `drawCrabBursts`、`drawShellFragments`、沙堡爆裂 |
| `feather` | `h`（鳥的高度）、`floorY`（預設：該格頂面）、`count` | 白灰羽毛擺盪、旋轉、飄落 | § 14 海鷗死亡 |
| `sparkle` | `count`（6）、`spread`、`color` | 金色四芒星＋光暈（發光，進 bloom） | § 01e `drawQPSparkles` |
| `scorch` | `lifeMs`（3000） | 雷射焦痕：熱光冷卻成暗紅＋細煙（光柱會自動呼叫） | § 01f `drawLaserScorches` |
| `laserImpact` | — | 命中光＋火花（光柱會自動呼叫） | § 01f 命中光圈 |
| `shieldSparks` | `nx/ny/nz` | 青色能量火花（能量盾會自動呼叫） | `energyShields` 粒子 |
| `laserBeam` | `from`、`to`（位置參數）、`durationMs`（800）、`width`、`impact` | 不經 state 的一次性光柱＋命中特效 | § 01f |
| `energyShield` | 位置、`radius`、`from`、`durationMs`（500） | 不經 state 的一次性能量盾 | § 01f |
| `exclaim` | `actorId` 或位置 | 不經 state 的一次性驚嘆號（閃 3 次） | `startExclamation` |

**v1.1 事件 → 整合時的呼叫**

| v1.1 事件 | M8 呼叫 |
|---|---|
| 上岸後的前 7 步（`footprintBudget`） | `emit('footprint', { gx, gy, dir })` |
| 走進淺海格 | `emit('ripple', { gx, gy })` |
| 淺海 → 深海 | `emit('splash', { gx, gy, variant: 'enter' })` |
| 深海 → 淺海／淺海 → 陸地 | `emit('drip', { actorId: 'player', intensity: 1.0 / 0.65 })` |
| 深海中每 30 幀 | `emit('bubble', { gx, gy, critical: playerOxygen <= 0 })` |
| 椰子落地／錨點落地／吃肉／割藤蔓 | `emit('smoke', { gx, gy, variant: 'normal' / 'quantum' / 'meat' / 'vine' })` |
| 打死螃蟹／砸碎貝殼／擊毀沙堡或城牆 | `emit('burst', { gx, gy, variant: 'crab' / 'shell' / 'sand', dir })` |
| 鵝卵石落水 | `emit('splash', { gx, gy, variant: 'pebble' })` |
| 海怪浮出／鯊魚攻擊 | `emit('splash', { gx, gy, variant: 'tentacle' / 'shark' })` |
| 海鷗被打死 | `emit('feather', { gx, gy, h: 海鷗高度 })` |
| 量子小人瞬移 | `emit('sparkle', { gx, gy })`（舊位置） |
| 沙堡雷射發射、投擲物打到沙堡、驚嘆號、飢渴、下雨 | 只要維持 v1.1 的 state（見「State 契約」） |
| 換地圖／重新開始 | `fx.clear()` |

### 材質（為什麼用 `adopt()`）

GPU 粒子在頂點階段從 instance 資料算出位置（面向鏡頭的 billboard、貼地 decal、翻滾的碎塊），
沒有任何 `materials.js` 工廠能表達，所以這個部件自寫 TSL 材質（`FxNodeMaterial` = `MeshBasicNodeMaterial`、
`FxToonMaterial` = `MeshToonNodeMaterial` 的子類別，只多一個 `setupPositionView` 掛鉤），
**每一個都經過 `ctx.materials.adopt()`** 套上夜晚遮罩：

| mesh | 材質 | 夜晚（ARCHITECTURE § 9.3） | 說明 |
|---|---|---|---|
| `fx:sprite` | `FxNodeMaterial`，alpha 混合 | `darkAnchor` = 粒子中心（整顆一起變暗） | 煙、水滴、水泡、羽毛、碎片、雨 |
| `fx:glow` | `FxNodeMaterial`，加法混合，**emissive**（進 bloom） | `ignoreDarkness` | 閃光、光暈、命中光、火花（v1.1 畫在 `ndClear()` 之後，不受染黑） |
| `fx:ground` | `FxNodeMaterial`，alpha 混合，polygonOffset | `darkAnchor` = 片段 world xz | 足跡、漣漪、水環、焦痕（離頂面 0.006u） |
| `fx:chunk` | `FxToonMaterial`（`materials.gradientMap` 同一條 3 階漸層，受太陽／黃昏／夜燈影響） | `darkAnchor` = 粒子中心 | 立體碎塊；不畫輪廓（< 0.15u，ART_DIRECTION § 4） |
| `fx:laserBeams` | `FxNodeMaterial`，加法，emissive | `ignoreDarkness` | 光柱 |
| `fx:energyShields` | `FxNodeMaterial`，alpha 混合 | `ignoreDarkness` | 能量盾 |
| `fx:headIcons` | `FxNodeMaterial`，貼圖（程式繪製的 toon 圖示 atlas），`depthTest: false` | `ignoreDarkness` | 頭頂圖示（玩家永遠在光圈內） |

不加燈、不改背景／後製；不投影、不受影（`castShadow` / `receiveShadow` 皆為 false）。

### 效能

- **Draw call**：4 個粒子池 + 光柱 + 能量盾 + 圖示 = **最多 7**，與粒子數量無關；沒有特效時 mesh 隱藏 = **0**。
  自我檢查的壓力測試（每幀全部 preset ×2、90 幀＋大雨，存活粒子峰值約 6,400）實測 **+7**（預算 15）。
- **CPU**：粒子只在產生時寫一次 28 個 float（ring buffer，只上傳變動區段）；之後的位置、旋轉、大小、顏色、
  淡出、落地全部在 GPU 以解析解計算（含線性阻力的拋物線）。
- 透明材質都設 `forceSinglePass`（雙面透明物件不會被拆成兩個 pass）。
- 數量 × `particleScale`：low 0.4 / med 0.7 / high 1（emit 當下讀取，切換品質立即生效）。
- 時間：GPU 時鐘是相對第一次 `sync` 的 ms，每 30 分鐘重設原點以維持 float32 精度。

## 測試台

- 開啟：`test/m8-fx.html`（`npm run serve` 後 `http://127.0.0.1:8080/test/m8-fx.html`），可加 harness 參數
  `?time=night&player=9,9&zoom=2.5`。
- 假 state：`player` 直接用 harness 的假玩家（點擊 / 拖曳地形移動）；其餘欄位由 GUI 控制。測試台把假玩家標記換成
  1.6u 的角色替身，並放了雷射沙堡（石地）與量子小人（草地）替身。
- GUI「部件」資料夾：
  - **Presets**：每個 preset 一個觸發鈕；可選「點擊地形觸發」的 preset（請同時關閉 harness 的「點擊/拖曳地形移動」）。
  - **Preset 參數**：scale、地表、水泡數量／危急、水花種類、滴水強度／時間、煙霧種類、爆裂種類、閃光數量。
  - **持續性（state 驅動）**：`exclamationState`、`playerThirst`、`playerHunger`、`playerResting`、`laserBeam`、
    `energyShields`、雷射自動連發、`rainActive` 與雨量。
  - **壓力測試**：全部觸發 ×1 / ×20、每幀連發、清除。
  - **資訊**：fx draw calls（預算 15）、各池存活數、▶ 量測（renderer.info，fx 隱藏／顯示兩幀相減）。
  - 晝夜：harness 內建「時間（晝夜）」資料夾。
- `?scene=overview|water|smoke|debris|laser|icons|footprints|rain|stress`：固定步進（33ms）的展示場景，跑完後暫停，
  截圖可重現（固定亂數種子）。
- `?selftest=1`：頁內自我檢查（每個 preset 都產生粒子、7 個 mesh 都出現、壓力測試 draw calls ≤ 15、state 驅動的
  光柱／能量盾／圖示與它們的結束、休息時隱藏飢渴圖示、閒置 0 draw call、particleScale、dispose），
  失敗以 `console.error` 回報，截圖工具會以非 0 結束。目前 **24/24 通過**。
- 指令：
  ```bash
  node tools/screenshot.mjs test/m8-fx.html --all-times                       # 預設場景，console 無錯誤
  node tools/screenshot.mjs test/m8-fx.html docs/screens/m8/selftest.png --params "selftest=1" --timeout 240000
  node tools/screenshot.mjs test/m8-fx.html docs/screens/m8/m8-fx.png --all-times --params "scene=overview"
  node tools/screenshot.mjs test/m8-fx.html docs/screens/m8/m8-fx-water-day.png --zoom 2.5 --params "scene=water"
  ```
  （`selftest.png` 只是檢查用，不必提交。）

## 已知限制

- **角色 socket**：M3 尚未完成，頭頂圖示與滴水預設以 `state.player` 推算（格頂面 + 1.6u，水中依 v1.1 下沉）。
  M3 提供 socket 後，整合者傳入 `opts.resolveSocket` 即可跟隨動畫（見契約變更請求）。
- **雷射起點高度**（`laserFromHeight` 1.1u）與能量盾位置／大小是暫定值，待 M6 的雷射沙堡模型確定後調整。
- 雨是 3D 世界空間的雨滴：落在真正的格子頂面上；v1.1 是螢幕空間覆蓋層並裁切在地圖菱形內，3D 版的雨滴在空中時
  可能出現在地圖上方的背景前（高度 3–5.5u）。
- 夜晚：非發光粒子依位置變暗（全黑區看不見）；v1.1 的暫態特效畫在 `ndClear()` 之後、夜裡不變暗，
  3D 版依 ART_DIRECTION「全黑區不可見（發光物以外）」改成只有發光類（`fx:glow`、光柱、能量盾、圖示）不受影響。
- 粒子不做彼此間的深度排序（每個池一個 draw call）；同一個池內的半透明粒子重疊時順序依產生先後，
  煙霧／水滴的 alpha 不高，實際看不出差異。
- 落地只判斷「產生時決定的 floorY」（不做逐格碰撞）；跨越高低差的碎片會停在起點格的高度。
- headless 的 WebGPU（SwiftShader）無法呈現到畫布：截圖與自我檢查都走 WebGL2；WebGPU 路徑請在有 GPU 的
  Chrome 開測試台確認（材質全是 TSL，兩個後端共用）。

## 契約變更請求

```
### 契約變更請求 1
- 檔案：src/core/view.js（ViewContext）
- 需求：ctx 增加 sockets 服務：ctx.sockets.get(actorId, 'socket_head' | 'socket_body', outVec3) → boolean
- 理由：M8 的頭頂圖示與滴水要跟隨角色骨架上的點；部件之間不能互相 import（§15.6），
        由 M3 註冊、M8 查詢最乾淨
- 暫時做法：createFxView(ctx, { resolveSocket }) 選項；沒有時以 state.player 推算（格頂面 + SCALE.characterHeight）
- 影響：只新增欄位，預設行為不變
```

```
### 契約變更請求 2
- 檔案：src/render/materials.js
- 需求：adopt() 或新工廠支援「自訂 view-space 頂點位置」（例如 o.positionView 節點），
        或正式允許部件以 NodeMaterial 子類別覆寫 setupPositionView 後 adopt()
- 理由：GPU 粒子（billboard / 貼地 decal / 翻滾碎塊）的位置在頂點階段由 instance 資料計算，
        positionNode（local 空間）無法表達面向鏡頭的四邊形
- 暫時做法：src/fx/core/GpuParticlePool.js 的 FxNodeMaterial / FxToonMaterial 子類別 + adopt()
- 影響：無（只是把目前的做法寫進契約）
```
