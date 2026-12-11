# M7a 骨架動物

> 海鷗、螃蟹（含食人蟹）、白兔、鯊魚：Blender 腳本建模＋綁骨＋動作 → GLB；three.js View 依 v1.1 狀態切換動作（crossfade）、插值位置與朝向，並畫海鷗地面陰影、螃蟹洞口與足跡、鯊魚水紋。

- 分支：`m7a-rigged-animals`
- 資料夾：`src/animals/rigged/`（測試台邏輯在 `src/animals/rigged/bench/`，正式遊戲不需要）
- 測試台：`test/animals-rigged.html`
- 截圖：`docs/screens/m7a/`
- Blender：`tools/blender/build_{seagull,crab,rabbit,shark}.py`＋`tools/blender/animal_kit.py`
- GLB：`assets/models/{seagull,crab,rabbit,shark}.glb`
- v1.1 參考（`reference/Quantum-Beach_v1.1.html`）：§ 14 海鷗（`seagull`、`updateSeagull`、`drawSeagullAt`）、§ 17.5 螃蟹（`crabs`、`updateCrabs`、`drawOneCrabBurrow`、`drawCrabTrails`、`killCrab`）、§ 17.6 白兔（`restRabbit`、`updateRestRabbit`、`drawWhiteRabbitBody`）、鯊魚系統（`shark`、`updateShark`、`drawSharkFin`、`drawSharkTrails`、`SHARK_SINK_MS`）

## 截圖

| 白天 | 黃昏 | 夜晚 |
|---|---|---|
| ![](../screens/m7a/three_overview_day.png) | ![](../screens/m7a/three_overview_dusk.png) | ![](../screens/m7a/three_overview_night.png) |

| 檔案 | 內容 |
|---|---|
| `three_states_{seagull,crab,rabbit,shark}.png` | 狀態機模擬的關鍵狀態（標籤：v1.1 state → 動作），含夜晚 |
| `three_actions_{seagull,crab,rabbit,shark}.png` | 每個動作一隻並排（`?lineup=`），螃蟹含食人蟹；鯊魚抬出水面看全身 |
| `three_night_close.png` | 夜晚：只有玩家附近 2 格亮，動物依自己的位置變暗 |
| `blender_<animal>_{lineup,hero}.png` | Blender EEVEE 預覽（toon＋描邊）：所有動作、水面版鯊魚 |

## State 契約

View 只讀這些欄位（名稱沿用 v1.1；M9 產生相同形狀），不寫回任何欄位。座標是 v1.1 格座標（浮點，可超出地圖）。
時間一律毫秒：`sync(state, dtMs, nowMs)` 的 `nowMs` 與 state 裡的時間戳（`shark.sinkStart`）必須是同一個遊戲時鐘（`time.nowMs`）。

```js
// 匯總 View 讀取的 state（任何欄位缺少 / null ＝ 該動物不在場上）
{
  seagull:            null | Seagull,
  crabs:              null | Crab[],
  crabTrails:         undefined | { [crabIndex]: Array<{ gx, gy, born }> },
  crabFootprintFrame: number,          // v1.1 幀計數（足跡年齡 = crabFootprintFrame − born）
  restRabbit:         null | RestRabbit,
  shark:              null | Shark,
}
```

### 海鷗 `seagull`（v1.1 § 14）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置 |
| `altitude` | 0..1；高度 = 地表（水格為水面、地圖外為 `WATER_Y`）＋ `altitude × v1ElevPxToUnits(75)`（≈ 2.18u）。跨不同高度的地形時底線平滑過渡 |
| `state` | 選動作（下表） |
| `flightAngle` | 飛行方向（格座標角度 `atan2(dgy, dgx)`）→ yaw；依 yaw 變化率傾斜轉彎（±0.55 rad） |
| `landFacingRight` | 第一幀就停在地上時推回朝向 |
| `scaredSpeed` | 驚飛：拍翅 ×1.5 |
| `carryingCrab` / `carryingFish{hue}` / `carryingFiber` | 嘴上 `socket_beak` 的道具：迷你 crab.glb（播 `Flee` 掙扎）、魚（依 hue 上色）、纖維 |

| v1.1 `state` | 動作 |
|---|---|
| `flying_in`、`flying_out`、其他飛行 | `Fly_Flap`（`scaredSpeed` → ×1.5） |
| `circling`、`nest_circle` | `Fly_Glide`，約每 5.2 秒插入 1.3 秒 `Fly_Flap` |
| `landing` | altitude ≥ 0.35 → `Fly_Glide`；< 0.35 → `Land` |
| `perching`、`nest_pickup`、`nest_drop`、`nest_sweep`、`nest_smoke`、`nest_crouch` | 地面速度 > 0.15 u/s → `Walk`，否則 `Perch_Idle` |
| `taking_off`、`nest_flee` | 從地面起飛（進入時 altitude < 0.15）且 altitude < 0.55 → `TakeOff`；之後 `Fly_Flap` |
| `hunting`、`fishing_dive` | `Dive` |
| `flying_out_with_crab`、`flying_out_with_fish`、`nest_carry` | `Carry` |
| `nest_to_*`（貼地移動） | altitude < 0.05 時同 perching 規則 |
| `dead` | `Dead_Fall`：羽毛散開，從當時高度以重力落地；`seagull` 變成 null 後屍體再停留 1.6 秒並縮小消失 |

地面陰影：海鷗不投射 shadow map（高空的太陽陰影會偏得很遠），改用正下方的陰影斑，隨高度縮小（1 → 0.42）並變淡（0.34 → 0.07）；地圖外不畫。

### 螃蟹 `crabs[]`、`crabTrails`、`crabFootprintFrame`（v1.1 § 17.5）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置；移動方向決定側行（模型左右軸對齊移動方向，取轉動較小的一側，`Walk_Side` timeScale 帶正負號、依速度 ÷ 0.84 u/s） |
| `bx, by` | 洞口（decal 常駐；食人蟹的洞 ×1.25） |
| `state` | `hidden` / `peeking` / `lookout` / `wander` / `flee` |
| `_captured` | 進入 `hidden` 時為真 → 被海鷗叼走：立即消失 |
| `captureCooldown` | 進入 `hidden` 時 > 0 且沒被叼走 → 被打死（`killCrab`）：`Dead` 翻肚，停留 2.2 秒後縮小消失 |
| `cannibal: true` 或 `variant: 'cannibal'` | 食人蟹（**v1.1 沒有此欄位，是提議的擴充**；見下方「食人蟹」） |
| `crabTrails[i][]` = `{ gx, gy, born }` | 足跡點（v1.1 的點同時帶螢幕 `x, y`，View 只用 `gx, gy`；沒有 `gx` 的點略過） |
| `crabFootprintFrame` | 足跡年齡；前 70% 壽命濃度固定、之後線性淡出（壽命 1800 幀，同 v1.1） |

| 狀態轉換 | 視覺 |
|---|---|
| → `peeking` | 從洞口開始 `Burrow_Out`，播到 32% 停格（只露眼睛） |
| `peeking` → `lookout` | `Burrow_Out` 繼續播完 → `Idle` |
| `wander` | 移動中 `Walk_Side`；停下 `Idle`，每 3.5–7 秒揮一次 `Pinch` |
| `flee` | `Flee` |
| → `hidden`（逃回） | 收回洞口並播 `Burrow_In`（×1.7），播完隱藏 |
| → `hidden`（`_captured`） | 立即隱藏 |
| → `hidden`（`captureCooldown` > 0） | `Dead` |

沒有給 `crabTrails` 時，View 依同樣規則（wander 中每 0.18 格一點、30 秒壽命）自己記錄足跡。`crabs` 陣列物件換掉（換地圖）時整批重建（模型池重用，不閃爍）。

### 白兔 `restRabbit`（v1.1 § 17.6）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置（v1.1 跳躍中已依 hopT 插值） |
| `sx, sy, tx, ty` | 本次跳躍起訖 → 朝向 |
| `hopState`, `hopT` | `hopping` 時以 `hopT` **直接設定**動作時間（`Hop` / `Hop_Long` 內含跳躍弧線與擠壓拉伸），與邏輯位置同步 |
| `mode` | `roam` / `eatFruit` / `flee` / `vanish` |
| `vanishT` | 0..1，縮小消失（鑽進草叢） |
| `pose`（選用） | `'idle' | 'sit' | 'lie'` 強制姿勢（v1.1 沒有；給 M7b／劇情用） |

| 條件 | 動作 |
|---|---|
| `mode` = `flee` / `vanish` | `Hop_Long`（flee 依 hopT；vanish 停在最後一格並縮小） |
| `hopState` = `hopping` | `Hop`（依 hopT） |
| `mode` = `eatFruit` | `Sit` |
| 原地停留 > 4 秒 | `Lie` |
| 原地停留 > 1.6 秒 | `Sit` |
| 其他 | `Idle` |

### 鯊魚 `shark`（v1.1 鯊魚系統）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置 |
| `angle` | 游動方向（格座標角度）→ yaw（巡邏平滑 4/s、衝刺 9/s；轉彎時 roll） |
| `speed` | `patrol` 時 `Swim` 的 timeScale（`SHARK_NORMAL_SPEED` 0.012 為 1） |
| `phase` | `patrol` → `Swim`；`charge` → `Dash`；`sink` → `Bite`（前 680ms）→ `Drag` |
| `sinkStart` | sink 開始時間（與 `nowMs` 同時鐘；沒有就用 View 自己的計時）；900ms（`SHARK_SINK_MS`）內往下沉 |
| `born` | 上下起伏的相位 |

GLB 原點在水線、體軸在水下 0.36u，所以常態只有背鰭（約 0.22u）露出水面。淺海海床（`SEABED_Y[0]` = −0.25）放不下這個深度，View 會把鯊魚抬到腹部貼著海床上方（背部與尾鰭上緣露出，像在淺灘衝刺）；下沉也不會穿過海床。背鰭後方每 80ms（衝刺 32ms）在水面產生一個擴散淡出的圓環（v1.1 `drawSharkTrails` 的 3D 版；v1.1 的扁橢圓是等角投影造成的，3D 用正圓）；進入 sink 時一圈水花。

### 事件

無（View 不發出、不訂閱事件）。

## 對外 API

```js
import { createRiggedAnimalsView } from './src/animals/rigged/index.js';

const animals = createRiggedAnimalsView(ctx);       // 四種動物的匯總 View
stage.add(animals.object3d);                         // 根節點在原點、不旋轉（View 契約）
await animals.ready;                                 // 可省略：載入完成前 sync 不會出錯，只是看不到
animals.sync(state, time.dtMs, time.nowMs);          // 每幀
animals.dispose();
```

也可以單獨使用（各自也是 View；`ready` 為載入 Promise）：

| 匯出 | `sync` 的 state | 額外成員 |
|---|---|---|
| `createSeagullView(ctx)` | `seagull`（或 null） | `getSocket()` → `socket_beak` |
| `createCrabsView(ctx)` | `{ crabs, crabTrails?, crabFootprintFrame? }` | `instances()`（除錯）、`footprintCount` |
| `createRabbitView(ctx, opts)` | `restRabbit`（或 null） | `model` |
| `createSharkView(ctx)` | `shark`（或 null） | `getSocket()` → `socket_jaw`（把玩家掛上去做「拖下水」） |
| 純函式 | `seagullActionFor(sg, mem)`、`rabbitActionFor(r, idleMs)`、`sharkActionFor(shark, sinkElapsedMs)`、`isCannibal(cs)` | |
| 常數 | `SEAGULL_CONFIG`、`CRAB_CONFIG`、`RABBIT_CONFIG`、`SHARK_CONFIG`、`*_MODEL`（GLB 路徑） | |

每個 View 另有測試用的 `playAction(name | null, { fade, timeScale })`、`scrubAction(name, t01)`、`actions`、`currentAction`（遊戲中不需要）。

**M7b 量子兔**共用 `rabbit.glb`：`createRabbitView(ctx, { materials: { Fur: ctx.materials.hologram({...}), Eye: ... } })`（依 GLB 材質名稱換），或 `{ material }` 全部換成同一個。

### ctx 使用

- `ctx.assets.instantiate('assets/models/<animal>.glb')` 取得複本（SkeletonUtils.clone，骨架獨立）。
- `ctx.world.gridToWorld` / `tileAt` 取地表高度（水格＝`WATER_Y`）；地圖外視為海面。
- 不使用 `ctx.events`、`ctx.quality`。不加燈、不改背景／鏡頭。

### 材質

| 來源 | 材質 | 備註 |
|---|---|---|
| GLB（`fromGLTF` 依名稱轉 toon） | 海鷗 `Feather` `Beak` `Eye`；螃蟹 `Shell` `Eye`；兔子 `Fur` `Eye`；鯊魚 `Skin` `Eye` `Teeth` `Mouth` | 顏色全在頂點色（`COLOR_0`）、base color 白。`darkAnchor: 'object'`（原點在腳底中心／鯊魚水線）。`Eye`/`Teeth`/`Mouth` 不畫輪廓 |
| 輪廓色 | `Feather #46505c`、`Beak #7a3f12`、`Shell #5a1c0e`、`Fur #5e5852`、`Skin #1d3247` | 白色 base color 的自動輪廓會是灰色，所以 `loadAnimal()` 依名稱改用 `ctx.materials.toon({ …同設定, outlineColor })`（工廠快取、所有複本共用）。見「契約變更請求 1」 |
| 海鷗陰影斑 | `unlit({ color: '#000', map: 徑向貼圖, transparent, unique })` | 逐幀改 opacity（unique 材質） |
| 螃蟹洞口 | `toon({ map: canvas 貼圖, transparent, depthWrite: false, outline: false })` | 一個 InstancedMesh，跟沙地一樣受光 |
| 足跡、鯊魚水紋 | `unlit({ color, opacity: 分 6 級, transparent, depthWrite: false })` | `FadeBuckets`：每個透明度等級一個 InstancedMesh。見「契約變更請求 2」 |
| 羽毛、魚、纖維 | `toon({ color, outline: false })`（魚身有輪廓） | 小零件 |

沒有使用 `adopt()`、沒有自訂 TSL / GLSL。夜晚規則全由 materials 內建的遮罩處理（`three_overview_night.png`：玩家 2 格外全黑）。

### 效能（每隻）

| | draw call（不含陰影 pass） | 備註 |
|---|---|---|
| 海鷗 | 3 primitive ＋ 2 輪廓 ＋ 1 陰影斑 | 17 骨 |
| 螃蟹 | 2 primitive ＋ 1 輪廓（另一個 mesh 隱藏） | 26 骨；洞口 1 call（全部螃蟹共用）、足跡 ≤ 6 call |
| 兔子 | 2 ＋ 1 輪廓 | 15 骨 |
| 鯊魚 | 4 ＋ 1 輪廓 | 10 骨；水紋 ≤ 6 call（≤ 90 個圓環） |

蒙皮動物無法 instancing（各自的骨架與動作時間），數量少（v1.1 同時最多約 1 海鷗、5–8 螃蟹、1 兔、1 鯊）。蒙皮網格關閉視錐剔除（綁定姿勢的包圍球在俯衝、甩尾時不準）。

### GLB 規格

共通：1u = 1 格；Blender Z-up、面向 −Y → glTF Y-up、面向 +Z；原點在腳底中心（鯊魚在水線）；材質單面（封閉網格）；頂點屬性 `POSITION, NORMAL, COLOR_0, JOINTS_0, WEIGHTS_0`；動作 30fps、循環動作首尾相同、只保留有用到的 location/scale 軌。

| 動物 | 大小 | 骨骼 | 動作（幀 @30fps） | 插槽 | GLB |
|---|---|---|---|---|---|
| 海鷗 | 翼展 1.0u | 17：root, body, neck, head, tail, wing_upper/fore/hand.L/R, thigh/shin/foot.L/R | Fly_Flap 20、Fly_Glide 60、Land 36、Perch_Idle 90、Walk 24、TakeOff 30、Dive 24、Carry 24、Dead_Fall 30 | `socket_beak` | 151 KB |
| 螃蟹 | 寬 0.35u | 26：root, body, eye.L/R, leg1–4 a/b .L/R, arm/claw/finger.L/R（大螯在右側 −X） | Idle 60、Walk_Side 18、Burrow_In 30、Burrow_Out 42、Pinch 30、Flee 10、Dead 27 | — | 329 KB（含食人蟹 mesh） |
| 兔子 | 0.45u | 15：root, hips, chest, head, tail, ear/ear_tip.L/R, front.L/R, thigh/foot.L/R | Idle 90、Hop 12、Hop_Long 18、Sit 60、Lie 90 | — | 129 KB |
| 鯊魚 | 2.2u | 10：root, spine0, head, jaw, spine1–3, tail, pec.L/R | Swim 60、Dash 18、Bite 24、Drag 36 | `socket_jaw` | 148 KB |

全部 < 600 KB。只播一次並停在最後一格：海鷗 `Land` `TakeOff` `Dead_Fall`；螃蟹 `Burrow_In` `Burrow_Out` `Dead`；鯊魚 `Bite`。

### 食人蟹：Blender 第二個 mesh（不在 three.js 做參數變形）

`crab.glb` 有兩個 mesh——`Crab_Mesh` 與 `Crab_Cannibal_Mesh`（更深的紅、殼緣／殼頂／螯／膝的尖刺、黃眼），**綁同一副骨架、共用全部動作**；View 依 `cannibal` 切換可見性並整體放大 `CRAB_CONFIG.cannibalScale = 1.6`。

1. 尖刺是新增的幾何，參數變形（頂點位移／縮放）做不出來；執行期加 mesh 又要另外處理蒙皮權重。
2. 同一骨架＝七個動作直接共用，不必複製動畫資料；GLB 只多一份頂點資料（約 +120 KB）。
3. 「更大」用整體縮放即可，倍率在 three.js 可調，不用重出模型。

## 測試台

`test/animals-rigged.html`（`createHarness`，20×18 海灘：gx 0–4 深海、5–6 淺海、7–13 沙、14–19 草、右上角石頭）。

- **狀態機模擬**（預設）：`src/animals/rigged/bench/sim.js` 是 v1.1 動物邏輯的精簡移植（常數同名、60Hz 固定步進），產生與 v1.1 相同欄位的 state；自動劇本輪流讓海鷗飛入／捕魚／獵蟹、玩家休息與起身（兔子出現／逃跑）、玩家下水（鯊魚衝刺→拖下水）。harness 的假玩家就是模擬裡的玩家：點擊地形移動，未休息時會驚動動物。
- **動作展示**：四種動物固定在場上，GUI「部件 → 動作展示」每個動作一個按鈕（鏡頭自動對準），可搭配 harness 的轉盤、晝夜、縮放；鯊魚可抬出水面看全身。
- GUI「部件 → 狀態機模擬」：海鷗飛入／捕魚／俯衝抓螃蟹／驚飛／打死、螃蟹出洞／驚嚇／打死、食人蟹切換、玩家休息／起身、鯊魚重生／玩家下水／驚走；鏡頭跟隨任一動物。左下角 HUD 顯示每隻動物的 v1.1 state → 目前動作。
- URL 參數（另有 harness 的 `?time=` `?zoom=` `?turntable=1` 等）：

| 參數 | 說明 |
|---|---|
| `?mode=show` | 直接進動作展示 |
| `?scene=<名稱>` | 確定性情境（固定亂數種子快轉到條件成立後暫停，鏡頭與夜晚光圈對準主角）：`overview`、`gull-in`、`gull-land`、`gull-perch`、`gull-hunt`、`gull-carry`、`gull-fish`、`gull-dead`、`crab-peek`、`crab-wander`、`crab-flee`、`crab-dead`、`cannibal`、`rabbit`、`rabbit-flee`、`rabbit-lie`、`shark-patrol`、`shark-charge`、`shark-sink`（`&freeze=0` 快轉後繼續播） |
| `?lineup=<seagull\|crab\|rabbit\|shark>&pose=0..1` | 每個動作一隻並排（附名稱）；`pose` 停在動作的該時間點 |
| `?seed=<n>&ff=<秒>&freeze=1` | 自訂種子快轉 |
| `?focus=<animal>` | 鏡頭跟隨 |

截圖指令（全部 exit 0、無 console 錯誤）：

```bash
node tools/screenshot.mjs test/animals-rigged.html docs/screens/m7a/three_overview.png --all-times --zoom 1 --params "scene=overview"
```

```bash
node tools/screenshot.mjs test/animals-rigged.html out.png --zoom 2.5 --dpr 2 --params "lineup=crab&pose=0.35"
```

```bash
node tools/screenshot.mjs test/animals-rigged.html out.png --zoom 2.5 --dpr 2 --time night --params "scene=shark-sink"
```

`three_states_*.png` / `three_actions_*.png` 是上述單張截圖（`--dpr 2`）以主角為中心裁切後拼成的。`docs/screens/m7a/*.png` 都轉成 256 色調色盤 PNG（toon 畫面肉眼無差，檔案約 1/3）：

```bash
python -c "import glob;from PIL import Image;[Image.open(f).convert('RGB').quantize(256,method=Image.Quantize.MEDIANCUT).save(f,optimize=True) for f in glob.glob('docs/screens/m7a/*.png')]"
```

### 重建模型

需要 Blender 5.0（`blender` 執行檔，或 `pip install bpy`＝Blender as a Python module，Python 3.11）：

```bash
blender -b -P tools/blender/build_seagull.py -- [--no-render] [--out DIR] [--screens DIR]
```

```bash
python tools/blender/build_seagull.py --no-render
```

每支腳本：建模 → 綁骨 → 動作 → 匯出 `assets/models/<animal>.glb` →（未加 `--no-render` 時）toon＋描邊 EEVEE 算圖 `docs/screens/m7a/blender_<animal>_{lineup,hero}.png`。無頭環境算 EEVEE 需要 EGL（Debian/Ubuntu：`libegl1 libgl1-mesa-dri`）。

`animal_kit.py`：`MeshBuilder`（橢球、放樣 loft、錐體；部件以剛性或沿鏈混合指定權重；`use('Beak')` 切換材質槽）、`build_armature`、`add_socket`、`Pose`／`Rig`（以骨架空間軸描述旋轉，自動換成 bone-local）、`make_action`（逐格取樣 pose 函式、修正四元數符號、刪掉沒用到的 loc/scale 軌）、`export_glb`、預覽用 `toon_material`／`make_outline`／`lineup`。

## 已知限制

- **M3 的 `tools/blender/lib/` 還沒有內容**（只有預定說明），所以先用自己的 `tools/blender/animal_kit.py`（介面小而獨立）；M3 的工具庫進來後可換掉內部實作，腳本不必大改。
- **配色與 ART_DIRECTION 的差異**：螃蟹依需求做成「橘紅殼」（ART_DIRECTION 色票寫沙色 `#9b8e62`、眼與鉗尖 `#3d2a08`，眼與鉗尖已用深色）；鯊魚依需求做成「灰藍背」`#5c7c97`（色票為 v1.1 的 `#1a4a7a`/`#154080`，toon 暗部下太接近黑）。需要時只改 `build_crab.py` / `build_shark.py` 的 `PAL` / `C` 重出。
- 材質名稱與 `src/animals/README.md` 的建議略有不同：螃蟹沒有獨立的 `Claw`、鯊魚沒有 `Fin`/`Belly`（顏色在頂點色，分材質只會多 draw call）；鯊魚多了 `Teeth`/`Mouth`（不畫輪廓）。
- 海鷗、白兔的白色在 toon 暗部偏灰藍（受光方向決定），屬 M1 光照設定，未在 View 裡補償。
- 羽毛、白兔消失、死亡螃蟹都用「縮小」代替淡出（toon 不透明材質，不為少數物件開透明排序）。
- 鯊魚水紋在慢速巡邏時是同心圓（v1.1 同樣是在背鰭後方疊橢圓），衝刺時改成短命、擴散快的尾流。
- 食人蟹欄位（`cannibal` / `variant`）、白兔 `pose` 是提議的擴充，v1.1 沒有。
- 測試台模擬只移植了 M7a 需要的部分（沒有築巢、`fishes` 只給海鷗捕魚用）；正式邏輯屬 M9。
- 文件截圖都用 headless Chromium（SwiftShader WebGL2）拍；WebGPU 後端只用 `--webgpu` 驗證過總覽與 `lineup=seagull`（無錯誤、蒙皮與輪廓正常），沒在實機 GPU 上看過。

## 契約變更請求

### 1
- 檔案：src/render/materials.js（`fromGLTF`）
- 需求：頂點色 GLB 的輪廓色。例如讀 glTF 材質 `extras.outlineColor`，或 `fromGLTF(root, { outlineColors: { Shell: '#5a1c0e' } })`
- 理由：動物顏色全在頂點色、base color 是白色，自動輪廓色（基本色的深色版）一律變成灰色；ART_DIRECTION 要求「物件本身的深色系」
- 暫時做法：`src/animals/rigged/common.js` 的 `loadAnimal()` 依材質名稱改用 `ctx.materials.toon({ …同設定, outlineColor })`（合併後可刪）
- 影響：只新增選項，預設行為不變

### 2
- 檔案：src/render/materials.js（`unlit`）
- 需求：InstancedMesh 每個 instance 的不透明度（例如 `unlit({ instanceOpacity: true })` 讀 `InstancedBufferAttribute('instanceOpacity')`）
- 理由：足跡、水紋、腳印這類會各自淡出的小平面很常見（M8 特效、M5 也會用到）；不能寫 GLSL，用 `adopt()` 自寫又和其他材質不一致
- 暫時做法：`common.js` 的 `FadeBuckets`：透明度量化成 6 級、每級一個 InstancedMesh（多 5 個 draw call）
- 影響：只新增選項，預設行為不變
