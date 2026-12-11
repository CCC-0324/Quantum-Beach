# M6b 結構物

> 玩家蓋出來或插在地上的「結構物」：沙堡（1–5 級）、沙城牆、雷射沙堡、磨刀石（含提示框）、
> 量子錨點、海鷗巢與築巢纖維堆、量子小人疊的沙塊。全部程式生成（SDF 網格 + 程式幾何），不用貼圖檔。

- 分支：`m6b-structures`
- 資料夾：`src/objects/structures/`
- 測試台：`test/structures.html`（命名依任務指定；§15 慣例為 `test/m6b-structures.html`）
- 截圖：`docs/screens/m6b/`
- v1.1 參考（`reference/Quantum-Beach_v1.1.html`）：§ 01 `drawQuantumAnchor`、§ 01c `drawSandcastle` / `drawCastleBody`、
  § 01d `drawSandWall`、§ 01e `drawQPSandBlock` / `drawSingleQPGlow`、§ 01f `drawLaserCastleObject`、
  `buildWhetstone` / `drawWhetstone` / `drawWhetstoneIndicator`、§ 14 `drawSeagullNest` / `drawNestFiberPile`

## 截圖

| 白天 | 夜晚 |
|---|---|
| ![](../screens/m6b/m6b-structures-day.png) | ![](../screens/m6b/m6b-structures-night.png) |
| ![](../screens/m6b/m6b-structures-zoom1-day.png) | ![](../screens/m6b/m6b-structures-zoom1-night.png) |
| 沙堡 1–5 級＋雷射沙堡物件 ![](../screens/m6b/m6b-structures-levels-day.png) | 發光物（雷射模式沙堡、雷射沙堡、錨點、量子沙塊）![](../screens/m6b/m6b-structures-glow-night.png) |
| 沙城牆接合（直／L／T／十字、高低交錯）![](../screens/m6b/m6b-structures-walls-day.png) | 沙城牆崩塌（動畫中段）![](../screens/m6b/m6b-structures-collapse-day.png) |

特寫（2× 裁切）：

| | |
|---|---|
| ![](../screens/m6b/m6b-closeup-castle5-day.png) 5 級沙堡 | ![](../screens/m6b/m6b-closeup-laser-night.png) 雷射沙堡（夜） |
| ![](../screens/m6b/m6b-closeup-anchor-night.png) 量子錨點（夜） | ![](../screens/m6b/m6b-closeup-qp-night.png) 量子沙塊（夜） |
| ![](../screens/m6b/m6b-closeup-nest-day.png) 海鷗巢＋纖維堆 | ![](../screens/m6b/m6b-closeup-whetstone-day.png) 磨刀石＋提示框 |

另有 `m6b-structures-dusk.png`、`m6b-structures-zoom1-dusk.png`、`m6b-structures-glow-day.png`、`m6b-closeup-qp-day.png`。

## State 契約

全部欄位名稱沿用 v1.1 的全域變數；時間戳一律是**遊戲時間 ms**（`time.nowMs`，v1.1 是 `performance.now()`）。
View 只讀 state；缺少的欄位視為 `null` / 空陣列。

```js
// § 01c：沙堡（level 1–5）
sandcastle: null | { gx, gy, level: 1..5 },
sandcastleGlowStart?: number,     // 選用：升層光芒起點（ms）。省略時 View 偵測 level 變大或沙堡出現就自己播
// § 01f：雷射
laserActive: boolean,             // 沙堡進入雷射模式（5 級＋量子小人合體）：沙堡換成雷射外觀
laserCastle: null | { gx, gy },   // 雷射沙堡「地面物件」（可拾取／放下），含堡頂量子小人剪影
laserBeam?: null | { fromGx, fromGy, toGx, toGy, startTime },   // 射擊瞬間：裝置閃亮 400ms、小人舉手
// § 01d：沙城牆
sandWalls: Array<{ gx, gy, born }>,   // born = 建立時刻（ms）→ 由地面長出 250ms
// 磨刀石（石地上）
whetstone: null | { gx, gy, variant: 0|1|2, flipX: boolean, scale: 0.85..1.15 },
whetstoneIndicator: null | { gx, gy },   // 玩家帶刀站在旁邊時的提示框
// § 01：量子錨點
quantumAnchor: null | { gx, gy, born },  // born 後 420ms 內水晶從上方落下插入
// § 14：海鷗巢
seagullNest: null | { gx, gy },          // 已建成的巢
nestPlan: null | { nestGx, nestGy, delivered: 0..5, builtNest: boolean, ... },
                                          // !builtNest 且 delivered > 0 → 在築巢格顯示纖維堆（delivered×5 條纖維）
// § 01e：量子小人疊的沙塊
qpSandBlocks: Array<{ gx, gy, count: 1..5, fadeT: number }>,   // fadeT：-1 不淡化；0→1 淡出中
```

- `sandWalls` 的「沿路徑離沙堡的距離」由 View 自己用 BFS 算（從沙堡格出發、四方向相連），
  不需要邏輯層提供。斷開的段落沿用斷開前的距離；從未連通的段以 `(gx+gy)` 奇偶決定高低（同 v1.1）。
- **崩塌**＝某段從 `sandWalls` 消失（與前一幀比較）。同一幀沙堡消失/換位或 `world.version` 改變（換地圖）
  時視為換圖，直接移除、不播崩塌。v1.1 升層時「牆全部崩塌＋沙堡 level+1」會自然播出崩塌＋升層光芒。
- `qpSandBlocks` 每格最多 5 塊；`sandcastle` 與 `laserActive` 同時存在時沙堡變成雷射外觀（量子小人由量子小人
  自己的 View 畫，站在 `LASER_PLATFORM_Y`；`laserCastle` 物件則自帶小人剪影）。

### 事件（`ctx.events`）

| 事件 | payload | 何時 |
|---|---|---|
| `sandcastle:levelup` | `{ gx, gy, level, x, y, z }` | 偵測到升層（或沙堡出現），光芒開始 |
| `sandcastle:laser` | `{ gx, gy, x, y, z }` | 沙堡進入雷射模式 |
| `sandwall:collapse` | `{ gx, gy, x, y, z, height }` | 一段牆開始崩塌 → **M8 噴沙粒子用**（xyz = 牆段底部中心 world 座標，height = 牆高 u） |
| `sandwall:gone` | `{ gx, gy, x, y, z }` | 該段崩塌動畫結束（約 700ms） |

## 對外 API

```js
import { createStructuresView, LASER_PLATFORM_Y, castleHeight, CASTLE } from '../src/objects/structures/index.js';

const view = createStructuresView(ctx);   // 一個 View 畫全部結構物
scene.add(view.object3d);
view.sync(state, dtMs, nowMs);            // 每幀
await view.prebuild();                    // 選用：見下
view.dispose();
```

| 匯出 | 說明 |
|---|---|
| `createStructuresView(ctx)` | 回傳 `{ object3d, sync, dispose, prebuild }`。`object3d` 留在原點、不旋轉。 |
| `view.prebuild()` | Promise。用 `requestIdleCallback` 分 14 批把所有沙堡等級、牆、雷射版的網格建好（每批 ≤ ~400ms，總計約 1.3s 單執行緒）。`createStructuresView` 會自動在閒置時開始；測試台與截圖可 `await`。沒建好時第一次需要的網格會當下同步建立（可能卡一下）。 |
| `LASER_PLATFORM_Y` | 雷射模式堡頂平台高度（相對地面，1.305u）：量子小人 View 把小人放在這裡。 |
| `castleHeight(level)` | 各等級沙堡最高點（u）：L1 0.92、L2–3 1.02、L4 1.27、L5 1.62。給特效／UI 定位用。 |
| `CASTLE` | 沙堡尺寸常數（主樓半寬 0.22、塔位置 ±0.22、外圍矮牆半寬 0.43…）。 |

### 外觀與尺寸

| 物件 | 做法 | 尺寸 |
|---|---|---|
| 沙堡 | SDF（主樓＋城垛、四角錐狀圓塔、拱門、窗與箭孔、底座沙堆）→ naive surface nets 網格；濕沙外觀全部烘進**頂點色**（越低越濕、模具刮痕、壓痕凹槽變暗、碎邊變亮、少量沙粒色差）。各級＝部件組合：L1 主樓＋桶狀圓頂；L2＋中央圓塔、旗；L3＋外圍矮城牆（城垛＋城門）；L4 尖頂改滴落式＋第 3 層小塔；L5＋尖塔大旗、貝殼卵石裝飾。旗子＝漂流木旗桿＋三角旗（InstancedMesh，依 `uWind` 方向飄動）。 | 寬約 0.65u（L3 起外牆 0.86u）；高度同 v1.1（主樓 22px ≈ 0.64u）見 `castleHeight` |
| 雷射沙堡 | L5 去尖塔＋堡頂量子裝置：金色 hologram 晶體、glow 核心（脈動）、兩道交錯旋轉的 glow 光環、加法光暈；塔身 3 組 glow 環狀能量紋依序往上流動；地面加法能量圈。整座 `ignoreDarkness`。`laserCastle` 物件另有 hologram 量子小人。 | 同 L5 |
| 沙城牆 | 每段＝格心短柱＋往相連方向延伸到共用邊中點的臂（同 v1.1 的 quad 作法），直線／L／T／十字自動接合。高、低兩種高度 × 柱／臂 = 4 個 InstancedMesh。崩塌：一段碎成 2–3 層 ×（格心 1 塊＋每個相連方向 2 塊）的沙塊（InstancedMesh，上限 640），彈開→落地→沉入沙中。 | 厚 0.2u；低 0.19u、高 0.34u，再乘週期 7 段的緩慢起伏與每格 ±3.5% |
| 磨刀石 | SDF 圓角石板，頂面磨平略凹，順長邊的細磨痕＋深色刮痕（頂點色）、側面青苔斑。3 種 variant、`flipX`、`scale`。提示框＝格子四角 L 形深灰框（`unlit`，v1.1 `rgba(80,80,80,0.85)`）。 | 約 0.5–0.6 × 0.3 × 0.12u |
| 量子錨點 | 拉長的八面體水晶（hologram）斜插在小沙堆裡、內含 glow 核心；地面 glow 脈衝光圈（週期 2s，半徑 0.35→0.61u，透明度 0.55·(1−0.6·pulse)，同 v1.1）＋加法地面輝光。 | 水晶高 0.5u |
| 海鷗巢 | SDF 淺碗（沿圓周的纖維紋）＋ 28 條外圈彎曲纖維、6 條翹起毛邊、5 根分叉小枝（TubeGeometry 合併、頂點色）。外觀依格子 seed（v1.1 `gx·53 + gy·29`）。 | 外徑約 0.9u、高 0.2u |
| 纖維堆 | 25 條纖維一次建好，`drawRange` 顯示前 `delivered×5` 條；越後送達的越高；底下深色地面斑隨 delivered 變大。 | 0.3–0.6u |
| 量子沙塊 | 圓角方塊（v1.1 邊長 1/6 格、每塊 0.087u 高、每層微小旋轉）。白天：飽和金色 hologram；夜晚：交叉淡入較亮的 hologram ＋ 底部加法金色光暈（透明度 0.25+0.35·nightFactor）。整組 `ignoreDarkness`。 | 0.167u 見方 |

### 材質（全部來自 `ctx.materials`）

| 用途 | 工廠與參數 | 夜晚 |
|---|---|---|
| 沙堡濕沙 | `toon({ color:'#fff', vertexColors:true, outlineColor:'#5b4429', darkAnchor:'object' })` | 依沙堡底部中心整座變暗（L5 高 1.6u） |
| 沙城牆／錨點沙堆濕沙 | `toon({ color:'#fff', vertexColors:true, outlineColor:'#5b4429' })` | fragment |
| 旗／旗桿 | `toon({ color:'#e0553d', side:'double', darkAnchor:'object' })`、`toon({ color:'#8b6a44', darkAnchor:'object' })` | object |
| 雷射沙堡濕沙、旗、旗桿 | 同上＋`ignoreDarkness:true`，濕沙另加 `emissive:'#ffcc66', emissiveIntensity:0.06` | 不受遮罩 |
| 晶體、量子小人 | `hologram({ color:'#ffd36a', ignoreDarkness:true, ... })` | 不受遮罩、進 bloom |
| 核心、光環、能量紋、錨點光圈 | `glow({ unique:true, ... })`（每幀改 `opacity` 做脈動） | 不受遮罩、進 bloom |
| 光暈、地面能量圈、升層光芒、沙塊底光 | `unlit({ map:<程式生成的圓形貼圖>, blending:'additive', ignoreDarkness:true })` | 不受遮罩（不進 bloom） |
| 磨刀石 | `toon({ color:'#fff', vertexColors:true, outlineColor:'#26302a' })`；提示框 `unlit({ color:'#505050', opacity:0.85 })` | fragment |
| 巢、纖維 | `toon({ color:'#fff', vertexColors:true, outlineColor:'#2e1a0a' })`；地面斑 `unlit({ map, color:'#1a1008', opacity:0.6 })` | fragment |
| 量子沙塊 | `hologram({ color:'#ffab1f', opacity:0.8, unique:true, ignoreDarkness:true })`（白天）／`hologram({ color:'#ffe08a', unique:true, ... })`（夜晚） | 不受遮罩 |

沒有用 `adopt()`，沒有自訂 TSL。唯一自建的貼圖是 64×64 的圓形／環形 `DataTexture`（`common.js` 的 `makeRadialTexture`），由各 View 自己 dispose。

### 效能

- 網格建立（Node 量測）：沙堡部件 base 380ms、cones 200ms、shells 165ms、其他 10–90ms；牆 20–45ms。
  依部件快取、等級之間共用，全部建好約 1.3s（`prebuild` 在閒置時分批進行）。L1 約 2.4 萬、L5 約 4.6 萬頂點。
  快取由所有 `createStructuresView` 共用，最後一個 View dispose 時釋放。
- draw call（測試台 glow 預設：雷射模式 5 級沙堡＋雷射沙堡物件＋13 段牆＋其他全部）：43 個 mesh
  （沙堡兩座 27、牆 4、錨點 5、巢 3、沙塊 2、磨刀石 2），輪廓 pass 另加 toon 物件的份。
  牆、旗、沙塊、崩塌沙塊都是 InstancedMesh，數量不影響 draw call。
- 品質等級沒有差異（網格解析度固定）；low 沒有輪廓、陰影、bloom（引擎處理）。

## 測試台

- `test/structures.html`：10×10 測試地圖（後方石地、草地，中間沙地，前方淺海／深海）。
- URL 參數（另見 harness 的 `?time= ?zoom= ?player= ?turntable= ?shot= ?tilt=`）：
  - `?preset=overview|levels|walls|collapse|glow`：預設場景（`levels`：L1–L5＋雷射沙堡物件；
    `collapse`：開啟後 0.3s 讓 9 段牆崩塌，`shot=1` 時停在動畫中段；`glow`：L5 雷射模式＋提示框）。
  - `?show=all|castle|laser|walls|whetstone|anchor|nest|qp`：只顯示該物件、鏡頭放大跟隨、轉盤繞它旋轉。
  - `?level=1..5`、`?delivered=0..5`。
- GUI「部件」資料夾：
  - 沙堡：顯示、等級 1–5、升層（牆全崩＋光芒）、雷射模式、雷射沙堡物件、射擊。
  - 沙城牆：點擊模式（畫牆：點沙地格加／減；崩塌：點牆）、示範路徑、隨機崩塌一段、全部崩塌。
  - 錨點／巢／沙塊／磨刀石：顯示開關、重新插入錨點、築巢進度 delivered、沙塊淡出、磨刀石 variant／flipX／scale、提示框。
  - 晝夜／展示：白天／黃昏／夜晚／自動，置中展示。
- 截圖指令：
  ```bash
  node tools/screenshot.mjs test/structures.html docs/screens/m6b/m6b-structures.png --all-times --zoom 2
  node tools/screenshot.mjs test/structures.html docs/screens/m6b/m6b-structures-zoom1.png --all-times --zoom 1
  node tools/screenshot.mjs test/structures.html docs/screens/m6b/m6b-structures-glow-night.png --time night --params "preset=glow&tilt=0.3"
  ```
  （`levels`／`walls`／`collapse` 同理，`--params "preset=…"`。特寫是 `?show=…` 以 deviceScaleFactor 2 截圖後裁切。）
- 驗證：上述截圖指令（WebGL2）全部以 0 結束、console 無錯誤；`--webgpu --params preset=glow` 也以 0 結束、畫面與 WebGL2 一致；自動化操作測試（畫牆、崩塌、`sandwall:collapse`／`gone`、
  升層、雷射、切換展示、dispose）無錯誤。

## 已知限制

- **提示框是簡易版**：M2 的提示框尚未完成，磨刀石提示框先用格子四角 L 形框（`whetstone.js` 的
  `makeTileBracketGeometry`）。M2 完成後應改用共用的提示框（見契約變更請求）。
- **沙粒子不在這裡**：崩塌只做牆體碎塊與消失動畫，噴沙粒子由 M8 訂閱 `sandwall:collapse` 產生。
- 沙堡高度沿用 v1.1（主樓 0.64u、L5 1.62u），比 ART_DIRECTION §6 建議的「1 層 0.25u 高」高；
  以 v1.1 構圖為準（沙堡在 v1.1 就是約半個角色高的地標）。
- `flipX` 以 +90° 旋轉實作（不用負縮放，避免反轉面向與輪廓），長邊方向與 v1.1 鏡像一致。
- 量子沙塊淡出以「最淡的那一塊」決定整組材質透明度（v1.1 一律全部同時淡出），個別沙塊另以縮小表現。
- `unlit` 加法光暈不進 bloom（引擎的 bloom 只讀 emissive 緩衝），只有 glow／hologram／emissive 部分會暈開。
- 濕沙的沙粒色差只在頂點色（約 1–2cm 間距），刻意不做高頻貼圖（ART_DIRECTION §7）。
- AgX tone mapping 會壓縮暗色疊加：纖維堆地面斑用較強的 0.6 不透明度才看得出來。
- 雷射模式的沙堡（`laserActive`）**不**畫量子小人（由量子小人自己的 View 畫在 `LASER_PLATFORM_Y`）；
  `laserCastle` 地面物件則自帶小人剪影（v1.1 `drawLaserCastleObject` 也是如此）。

## 契約變更請求

```
### 契約變更請求
- 檔案：src/core/（新增）或 src/render/
- 需求：共用的「格子提示框」工具（例如 createTileHintFrame(ctx) → Object3D，四角 L 形框或描邊），
        供 M2（懸停／目標格）、M6b（磨刀石提示框）、M10 共用
- 理由：§15.6 不可 import 別的部件；目前 M6b 自己做了一份簡易版，風格可能與 M2 不一致
- 暫時做法：src/objects/structures/whetstone.js 的 makeTileBracketGeometry（合併後可刪）
- 影響：只新增工具，不改既有 API
```

```
### 契約變更請求
- 檔案：docs/ARCHITECTURE.md §8.4、docs/modules/README.md
- 需求：事件表收錄 sandcastle:levelup、sandcastle:laser、sandwall:collapse、sandwall:gone（M8 會訂閱 sandwall:collapse）；
        部件表加一列「M6b 結構物 → m6b-structures.md」
- 理由：跨部件事件與文件索引（部件不能改這兩個檔案）
- 影響：只有文件
```
