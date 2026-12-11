# M7a 骨架動物（海鷗、螃蟹、兔子、鯊魚）

v1.1（`index.html`，QS-R59a）中四種野生動物的 3D 版本：Blender 腳本建模＋綁骨＋動作 → GLB → three.js View。
View **只讀** v1.1 原本的狀態物件（欄位名稱、單位、狀態字串都不改），依狀態選動作、插值位置與朝向，並負責動物專屬的地面效果（陰影、蟹洞、足跡、鯊魚水紋）。

| 交付 | 路徑 |
|---|---|
| Blender 腳本 | `tools/blender/animal_kit.py`（共用）、`tools/blender/build_{seagull,crab,rabbit,shark}.py` |
| 模型 | `assets/models/{seagull,crab,rabbit,shark}.glb` |
| three.js | `src/animals/rigged/`（`index.js` 匯總、每種動物一個 View、`common.js`、`crabDecals.js`） |
| 測試台 | `test/animals-rigged.html`（＋ `animals-rigged.js`、`animals-rigged-sim.js`） |
| 截圖 | `docs/screens/m7a/` |

> **前置文件不存在。** 任務要求先讀的 `docs/ARCHITECTURE.md`、`docs/ART_DIRECTION.md`、`tools/blender/README.md`（M3 Blender 工具庫）在本分支建立時，repo 的任何分支／PR 都還沒有。
> 因此：(1) Blender 端以 `tools/blender/animal_kit.py` 作為 M7a 自用的最小工具集，介面刻意保持小而獨立，M3 進來後可替換內部實作；(2) 美術規格（toon 三階、描邊色、比例）依任務描述與 v1.1 畫面自訂，集中在本文件「美術參數」一節，日後以 ART_DIRECTION 為準調整；(3) 主程式整合點（場景、座標轉換、地形高度）全部經由 `ctx` 注入，不假設 M0 的實作。沒有建立或修改其他部件擁有的檔案。

---

## 1. 整合方式

```js
import { createRiggedAnimalsView } from './src/animals/rigged/index.js';

const animals = createRiggedAnimalsView({
  scene,                                   // 必要：動物加到這個 Object3D 底下
  gridToWorld: (gx, gy, out) => out.set(gx, 0, gy),   // v1.1 格座標 → 世界（預設即此）
  groundHeight: (gx, gy) => tileTopY(gx, gy),          // 地表高度（沙 / 草 / 石不同高）
  waterLevel: 0,
});
await animals.ready;                       // 四個 GLB 載入完成

// 每幀（v1.1 邏輯跑完之後）：
animals.update({ seagull, crabs, crabTrails, crabFootprintFrame, restRabbit, shark }, dt, performance.now());
animals.setNight(nightAmount);             // 0 = 白天、1 = 夜晚（只影響不受光的特效，如鯊魚水紋）
```

`update(state, dt, now)`：`dt` 秒（動作播放、平滑用）；`now` 毫秒，必須與 v1.1 寫進 `shark.sinkStart`、`seagull.deathTime` 的 `performance.now()` 同一時鐘（不給時鯊魚 sink 計時改用 View 自己的時鐘）。state 中缺的欄位當作 `null`（該動物不顯示）。

### ctx 欄位

| 欄位 | 型別 | 預設 | 說明 |
|---|---|---|---|
| `scene` | `THREE.Object3D` | — | 必要 |
| `gridToWorld` | `(gx, gy, out?) => Vector3` | `x=gx, y=0, z=gy` | 只用其 x/z；朝向也經由它換算，所以任何映射（含鏡像）都成立 |
| `groundHeight` | `(gx, gy) => number` | `0` | 動物站立／陰影／decal 的 y |
| `waterLevel` | `number` | `0` | 鯊魚深度與水紋的基準 |
| `assetBase` | `string` | `assets/models/`（相對模組解析） | GLB 目錄 |
| `loader` | `GLTFLoader` | 共用一個 | 可傳主程式的 loader（例如掛 meshopt/KTX2） |
| `toon` | `{ gradientMap?, outline?, outlineColor?, makeMaterial?(src, mesh) }` | 三階 toon＋描邊 | `makeMaterial` 可完全替換材質（M0/M3 的共用 toon shader） |
| `castShadow` | `bool` | `false` | 預設用 blob 陰影（貼近 v1.1 的橢圓影子）；開啟則 mesh 也投 shadow map |

### 每個 View 的公開介面

`createRiggedAnimalsView` 回傳 `{ seagull, crabs, rabbit, shark, views, ready, update, setNight, dispose }`；各 View：

| 成員 | 說明 |
|---|---|
| `object3d` | 根節點（`M7a_Seagull` / `M7a_Crabs` / `M7a_Rabbit` / `M7a_Shark`） |
| `ready` | Promise |
| `update(state, dt, now)` | 單獨使用時呼叫（crabs 另收 `{ trails, footprintFrame }`） |
| `playAction(name \| null, opts?)` | 強制播放某動作（測試台／過場用）；`null` 回到依狀態自動對應 |
| `actions` / `currentAction` | 動作名稱清單／目前動作 |
| `getSocket()` | 海鷗 `socket_beak`、鯊魚 `socket_jaw`（主程式可把物件或玩家掛上去） |
| `crabs.instances()` | 每隻螃蟹的內部實例（除錯用） |

另外匯出純函式 `seagullActionFor(sg, mem)`、`rabbitActionFor(r, idleTime)`、`sharkActionFor(shark, sinkElapsedMs)`，以及可調參數物件 `SEAGULL_CONFIG`、`CRAB_CONFIG`、`RABBIT_CONFIG`、`SHARK_CONFIG`、`DECAL_CONFIG`。

M7b 量子兔共用兔子 GLB：`createRabbitView(ctx, { material })` 直接換材質（整隻兔子只有一個 mesh／一個材質）。

---

## 2. 狀態契約（View 讀取的 v1.1 欄位）

座標皆為 v1.1 格座標（浮點，可超出地圖）。View 不寫回任何欄位。

### 2.1 海鷗 `seagull`（v1.1 §14，`let seagull` L6947、`updateSeagull` L7764、`drawSeagullAt` L8022）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置 |
| `altitude` | 0..1，高度 = `groundHeight + altitude × flyHeight`（`flyHeight` 2.6u ≈ v1.1 的 75px） |
| `state` | 選動作（下表） |
| `flightAngle` | 飛行朝向 `atan2(dgy, dgx)`，經 `gridToWorld` 換成 yaw |
| `landFacingRight` | 首幀就停在地上時推回朝向 |
| `scaredSpeed` | 驚飛時拍翅加速（timeScale 1.5） |
| `carryingCrab` / `carryingFish{hue}` / `carryingFiber` | 嘴上的道具（迷你 crab.glb 掙扎、魚、纖維），掛在 `socket_beak` |
| `deathTime` | （經 `state==='dead'` 判斷）死亡：羽毛噴散、從當時高度落地；v1.1 400ms 後把 `seagull` 設 null，View 讓屍體再停留 `deadLinger` 秒後縮小消失 |

| v1.1 `state` | 動作 |
|---|---|
| `flying_in`, `flying_out`, 其他飛行 | `Fly_Flap`（`scaredSpeed` → ×1.5） |
| `circling`, `nest_circle` | `Fly_Glide`，約每 5 秒插入 1.3 秒 `Fly_Flap` |
| `landing` | `altitude ≥ 0.35` → `Fly_Glide`；`< 0.35` → `Land` |
| `perching`, `nest_pickup`, `nest_drop`, `nest_sweep`, `nest_smoke`, `nest_crouch` | 地面速度 > 0.15 u/s → `Walk`，否則 `Perch_Idle` |
| `taking_off`, `nest_flee` | 從地面起飛（進入時 altitude < 0.15）且 altitude < 0.55 → `TakeOff`；之後 `Fly_Flap` |
| `hunting`, `fishing_dive` | `Dive` |
| `flying_out_with_crab`, `flying_out_with_fish`, `nest_carry` | `Carry` |
| `nest_to_*`（貼地移動） | altitude < 0.05 時同 perching 規則 |
| `dead` | `Dead_Fall` |

轉彎時依 yaw 變化率傾斜（bank，最多 ±0.55 rad）；地面 blob 陰影隨高度縮小（1 → 0.45）並變淡（0.34 → 0.07）。

### 2.2 螃蟹 `crabs[]`、`crabTrails`、`crabFootprintFrame`（v1.1 §17.5，L9344–9652、`killCrab` L8491）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置；移動向量決定側行方向（模型左右軸對齊移動方向，取轉動較小的一側，`Walk_Side` timeScale 帶正負號） |
| `bx, by` | 洞口位置（洞口 decal 常駐） |
| `state` | `hidden` / `peeking` / `lookout` / `wander` / `flee` |
| `_captured` | 進入 `hidden` 時為真 → 被海鷗叼走，立即消失（海鷗嘴上出現迷你螃蟹） |
| `captureCooldown` | 進入 `hidden` 時 > 0 且未被叼走 → 被打死（`killCrab`）：`Dead` 翻肚，停留 2.2 秒後縮小消失 |
| `cannibal` 或 `variant === 'cannibal'` | 食人蟹變種（**v1.1 沒有此欄位，是提議的擴充**；見 §4） |
| `crabTrails[i][]` = `{ gx, gy, born }` | 足跡點（v1.1 點同時帶螢幕 `x, y`，View 只用 `gx, gy`） |
| `crabFootprintFrame` | 足跡年齡 = `crabFootprintFrame − born`；前 70% 壽命不透明度固定，之後線性淡出（壽命 1800 幀，同 v1.1） |

| 狀態轉換 | 視覺 |
|---|---|
| → `peeking` | 從洞口開始 `Burrow_Out`，播到 32% 停格（只露眼睛）＝ v1.1 探頭 |
| `peeking` → `lookout` | `Burrow_Out` 繼續播完 → `Idle` |
| `wander` | 移動中 `Walk_Side`（速度 ÷ 0.84 u/s 為 timeScale）；停下 `Idle`，每 3.5–7 秒揮一次 `Pinch` |
| `flee` | `Flee`（v1.1 逃跑速度 0.22 格/幀，通常一兩幀就回到洞口） |
| → `hidden`（逃回） | 位置收回洞口並播 `Burrow_In`（×1.7），播完隱藏 |
| → `hidden`（`_captured`） | 立即隱藏 |
| → `hidden`（`captureCooldown`>0） | `Dead` |

沒有給 `crabTrails` 時 View 依同樣規則（wander 中每 0.18 格一點）自產足跡。`crabs` 陣列物件換掉（換地圖）時整批重建。

### 2.3 休息陪伴白兔 `restRabbit`（v1.1 §17.6，L1465、`updateRestRabbit` L13965、`drawWhiteRabbitBody` L14119）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置（v1.1 跳躍中已由 hopT 插值） |
| `sx, sy, tx, ty` | 本次跳躍起訖 → 朝向 |
| `hopState`, `hopT` | `hopping` 時用 `hopT` **直接刷**動作時間（`Hop` / `Hop_Long` 內含跳躍弧線＋擠壓拉伸），與邏輯位置逐格同步 |
| `mode` | `roam` / `eatFruit` / `flee` / `vanish` |
| `vanishT` | 0..1，縮小消失（鑽進草叢） |
| `pose`（選用） | `'idle' \| 'sit' \| 'lie'` 強制姿勢（v1.1 沒有；給 M7b／劇情用） |

| 條件 | 動作 |
|---|---|
| `mode` = `flee` / `vanish` | `Hop_Long`（flee 依 hopT 刷；vanish 停在最後一格並縮小） |
| `hopState` = `hopping` | `Hop`（依 hopT 刷） |
| `mode` = `eatFruit` | `Sit` |
| 原地停留 > 4 秒 | `Lie`（陪伴休息） |
| 原地停留 > 1.6 秒 | `Sit` |
| 其他 | `Idle`（嗅聞、耳朵動） |

### 2.4 鯊魚 `shark`（v1.1 L11844、`updateShark` L12003、`drawSharkFin` L12288、`drawSharkTrails` L12401）

| 欄位 | 用途 |
|---|---|
| `gx, gy` | 位置 |
| `angle` | 游動方向 → yaw（巡邏時平滑 4/s、衝刺 9/s；轉彎時 roll） |
| `speed` | `patrol` 時 `Swim` 的 timeScale（以 `SHARK_NORMAL_SPEED` 0.012 為 1） |
| `phase` | `patrol` → `Swim`；`charge` → `Dash`；`sink` → `Bite`（前 680ms）→ `Drag` |
| `sinkStart` | sink 計時（與 `now` 同時鐘）；900ms（`SHARK_SINK_MS`）內從 0.36u 深度沉到 1.9u |
| `born` | 上下起伏的相位 |

常態中軸在水面下 0.36u，只有背鰭（約 0.22u）露出水面。背鰭後方每 80ms（衝刺時 32ms）在水面產生一個擴散、變淡的橢圓水紋（v1.1 `drawSharkTrails` 的 3D 版）；進入 sink 時一圈水花。`getSocket()` 回傳 `socket_jaw`，主程式可把玩家掛上去做「拖下水」（測試台即如此示範）。

---

## 3. 資產規格

共通：1u = 1 格；Blender Z-up、面向 −Y → glTF/three.js Y-up、面向 +Z；單一 skinned mesh（螃蟹兩個）、一個材質（Principled＋頂點色 `COLOR_0`），頂點屬性 `POSITION, NORMAL, COLOR_0, JOINTS_0, WEIGHTS_0`；動作 30fps，循環動作首尾相同；只保留真的有用到的 location/scale 軌（多數骨骼只有 rotation）。

| 動物 | 大小 | 骨骼 | 動作（幀數 @30fps） | 插槽 | GLB |
|---|---|---|---|---|---|
| 海鷗 | 翼展 1.0u | 17：root, body, neck, head, tail, wing_upper/fore/hand.L/R, thigh/shin/foot.L/R | Fly_Flap 20、Fly_Glide 60、Land 36、Perch_Idle 90、Walk 24、TakeOff 30、Dive 24、Carry 24、Dead_Fall 30 | `socket_beak` | 149.1 KB |
| 螃蟹 | 寬 0.35u | 26：root, body, eye.L/R, leg1–4 a/b .L/R, arm/claw/finger.L/R（大螯在螃蟹右側 = −X） | Idle 60、Walk_Side 18、Burrow_In 30、Burrow_Out 42、Pinch 30、Flee 10、Dead 27 | — | 329.3 KB（含食人蟹 mesh） |
| 兔子 | 0.45u | 15：root, hips, chest, head, tail, ear/ear_tip.L/R, front.L/R, thigh/foot.L/R | Idle 90、Hop 12、Hop_Long 18、Sit 60、Lie 90 | — | 127.7 KB |
| 鯊魚 | 2.2u | 10：root, spine0, head, jaw, spine1–3, tail, pec.L/R | Swim 60、Dash 18、Bite 24、Drag 36 | `socket_jaw` | 144.3 KB |

全部 < 600 KB。One-shot（LoopOnce＋停在最後一格）：海鷗 `Land`、`TakeOff`、`Dead_Fall`；螃蟹 `Burrow_In`、`Burrow_Out`、`Dead`；鯊魚 `Bite`。其餘循環。

配色（頂點色）：海鷗白身、灰背灰翅、黑翼尖、黃喙紅點、橘腳；螃蟹橘紅殼、淺色腹、大小螯、8 腳、眼柄；兔子白色圓身、長耳粉紅內耳；鯊魚灰藍背、白腹（反蔭蔽）、明顯背鰭、5 道鰓裂、口內與牙齒。

### 美術參數（待 ART_DIRECTION 定案後統一）

- toon 三階：`[0.60, 0.82, 1.00]`（Blender 預覽 `TOON_BANDS` 與 three.js `TOON_STEPS` 相同）。
- 反殼描邊色 `#2b2420`；物件空間寬度：海鷗 0.0045、螃蟹 0.0025、兔子 0.0032、鯊魚 0.011。three.js 描邊是同一骨架的第二個 SkinnedMesh（背面、沿蒙皮後法線外推），所以動作中也跟著變形。
- 地面陰影：blob（徑向漸層），不靠 shadow map。

---

## 4. 食人蟹變種：Blender 第二個 mesh（不在 three.js 做參數變形）

**決定：** `crab.glb` 內有兩個 mesh——`Crab_Mesh`（一般）與 `Crab_Cannibal_Mesh`（更暗的紅、殼緣／殼頂／螯／膝的尖刺、黃眼），**綁在同一副骨架、共用同一組動作**。three.js 依 `cannibal` 切換 mesh 可見性，並把模型整體放大 `CRAB_CONFIG.cannibalScale = 1.6`。

**理由：**
1. 尖刺是新增的幾何，參數變形（頂點位移／縮放）做不出來；在 shader 裡長刺或執行期加 mesh 都要另外處理蒙皮權重。
2. 同一骨架＝七個動作直接共用，不必複製動畫資料；Blender 端兩個 mesh 共用骨架與動作，GLB 只多出一份頂點資料（約 +120 KB，總計 329 KB 仍在預算內）。
3. 「更大」用整體縮放即可，不影響造型；縮放倍率在 three.js 可調，不用重出模型。
4. 描邊 mesh 掛在各自的 mesh 底下，切換可見性時一起切換。

v1.1 沒有食人蟹，所以這是**提議的擴充欄位**：螃蟹物件上 `cannibal: true`（或 `variant: 'cannibal'`）。

---

## 5. 座標與朝向

- 預設 `gridToWorld`：`x = gx, z = gy`。鏡頭放在 (+x, +y, +z) 方向看向原點時，螢幕方向與 v1.1 等角投影一致（gx 增加 → 右下、gy 增加 → 左下）。
- 朝向一律由 v1.1 的格座標角度經 `gridToWorld` 換算（`gridAngleToYaw`），主程式改映射不用改 View。
- v1.1 的高度（px）換算：TH=28px、HH=14 → 1 格 ≈ 28px 斜向；海鷗 altitude 1 = 75px ≈ 2.6u。

---

## 6. 重建模型與預覽圖

需要 Blender 5.0（`blender` 執行檔，或 `pip install bpy`＝Blender as a Python module，Python 3.11）：

```bash
blender -b -P tools/blender/build_seagull.py -- [--no-render] [--out DIR] [--screens DIR]
```

或

```bash
python tools/blender/build_seagull.py
```

每支腳本：建模 → 綁骨 → 動作 → 匯出 `assets/models/<animal>.glb` → （未加 `--no-render` 時）toon＋描邊 EEVEE 算圖 `docs/screens/m7a/blender_<animal>_{lineup,hero}.png`。無頭環境算 EEVEE 需要 EGL（Debian/Ubuntu：`libegl1 libgl1-mesa-dri`）。

`docs/screens/m7a/*.png` 已轉為 256 色調色盤 PNG（toon 畫面肉眼無差、檔案約 1/3）。重算後若要同樣處理：

```bash
python -c "import glob;from PIL import Image;[Image.open(f).convert('RGB').quantize(256,method=Image.Quantize.MEDIANCUT).save(f,optimize=True) for f in glob.glob('docs/screens/m7a/*.png')]"
```

`animal_kit.py` 提供：`MeshBuilder`（橢球、放樣 loft、錐體，部件以剛性或沿鏈混合指定權重）、`build_armature`、`add_socket`、`Pose`／`Rig`（以骨架空間軸描述旋轉，自動換成 bone-local）、`make_action`（逐格取樣 pose 函式、修正四元數符號、刪掉沒用到的 loc/scale 軌）、`export_glb`、預覽用 `toon_material`／`make_outline`／`lineup`。

---

## 7. 測試台 `test/animals-rigged.html`

```bash
python3 -m http.server 8000
```

然後開 `http://localhost:8000/test/animals-rigged.html`（three r187 由 jsDelivr CDN 載入，importmap 在 HTML 內）。

- **狀態機模擬**：`animals-rigged-sim.js` 移植 v1.1 的 `updateSeagull`（不含築巢）、`updateCrabs`、`updateRestRabbit`、鯊魚 patrol/charge/sink，常數照抄，60Hz 固定步進，產生與 v1.1 同欄位的 state。「自動劇本」會輪流讓海鷗飛入→盤旋→降落（每 3 隻有一隻去捕魚、一隻去抓螃蟹）、玩家休息／起身（兔子出現／逃跑）、玩家下水（鯊魚衝刺→拖下水）。也有手動按鈕：海鷗飛入／捕魚／抓螃蟹／驚飛／打死、螃蟹出洞／驚嚇／打死、食人蟹、鯊魚重生／驚走、速度、暫停、單步、鏡頭跟隨。
- **動作展示**：每種動物固定在場上，每個動作一個按鈕（`playAction`），「↺ 自動」回到依狀態對應；鯊魚可浮上水面看全身。
- **畫面**：晝↔夜、轉盤（OrbitControls autoRotate）、描邊開關、水面不透明度。
- HUD 即時顯示每隻動物的 v1.1 state → 目前動作。`window.bench` 提供 `advance(sec)`、`advanceUntil(pred)`、`snap(kind)` 等自動化介面。

地形、水面、玩家膠囊只是測試台的替身（正式地形／水／角色屬其他部件）。

---

## 8. 截圖（`docs/screens/m7a/`）

| 檔案 | 內容 |
|---|---|
| `blender_<animal>_lineup.png` | Blender toon 預覽：每個動作的代表姿勢（螃蟹含食人蟹） |
| `blender_<animal>_hero.png` | Blender 單隻特寫 |
| `three_actions_<animal>.png` | three.js 測試台「動作展示」：每個動作一格 |
| `three_states_<animal>.png` | three.js 狀態機模擬：v1.1 state → 動作的實際畫面 |
| `three_overview_day.png` / `three_overview_night.png` | 全場（白天／夜晚） |
| `three_bench_sim.png` / `three_bench_showcase.png` / `three_bench_night.png` | 測試台 GUI |

---

## 9. 驗證與已知限制

已驗證（headless Chromium＋SwiftShader，Playwright 驅動 `window.bench`）：四種動物所有 25 個動作在 three.js 中正確播放；模擬中每個狀態轉換對應到預期動作（見 `three_states_*.png` 的 HUD）；全程無 console error。GLB 結構（skin、joints、`COLOR_0`、動作名稱、插槽）以腳本檢查過。

尚未處理／需整合時確認：
- 海鷗築巢狀態（`nest_*`）有動作對應，但測試台模擬沒有移植築巢流程，只做了程式層面的對應。
- 鯊魚水下身體的可見度取決於正式水面材質；測試台的水是半透明平面（不透明度可調）。
- 螃蟹 `Flee` 在 v1.1 速度下通常只出現一兩幀（逃跑幾乎是瞬間回洞）；動作本身完整，若主程式放慢逃跑速度就會看到。
- 日後 M3 Blender 工具庫、M0 的 toon 共用材質進來時：Blender 端替換 `animal_kit.py` 內部、three.js 端用 `ctx.toon.makeMaterial` 接上即可，GLB 與狀態契約不變。
