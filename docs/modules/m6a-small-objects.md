# M6a 地面小物件

> 地上（和水面上）可拾取的小東西：鵝卵石、漂流木與浮木、貝殼與碎片刀、椰子纖維、籃子、漁網
> （地上 / 拋擲中 / 撒在淺海）、帶骨肉、小水灘，以及**投擲中**飛行的石頭與木頭。全部用程式生成，
> 重複物件一律 `InstancedMesh`。

- 分支：`m6a-small-objects`
- 資料夾：`src/objects/small/`
- 測試台：`test/small-objects.html`
- 截圖：`docs/screens/m6a/`
- v1.1 參考（`reference/Quantum-Beach_v1.1.html`）：
  § 05 `drawPebbleObject`（行 3838）、§ 05b `drawWoodObject`（4005）/ `drawFloatingWoods`（4094）、
  § 06 `drawThrowAnim`（3429）/ `drawSecondaryThrows`（3775）、§ 07 `drawShellObject`（5599）/
  `drawShellShard`（5682）、§ 08 `drawBasketObject`（4797）、§ 08b `drawNetMesh`（5094）/
  `drawGroundNet`（5131）/ `drawNetThrowAnim`（5238）/ `drawDeployedNet`（5285）、
  `createPuddle` / `drawPuddle`（5379 / 5387）、§ 12 `drawCottonYarn`（6101）、§ 15 `drawMeatObject`（8586）。

> **與 M6 的分工**：`src/objects/README.md` 的 M6 範圍拆成兩半，本部件（M6a）只做上面這些。
> 地上的椰子（`coconuts`）、`cutVines`、沙堡 / 沙城牆、量子錨點、磨刀石、雷射沙堡**不在**這裡。
> 檔名依任務指派（`test/small-objects.html`、`docs/screens/m6a/`），與 ARCHITECTURE §15 的
> `<module>` 命名略有不同。

## 截圖

| 白天（全部物件，飛行物凍結在 t = 0.45） | 夜晚（玩家 2 格外全黑） |
|---|---|
| ![](../screens/m6a/small-objects-day.png) | ![](../screens/m6a/small-objects-night.png) |
| 黃昏 | 白天近景（縮放 3×，橘色倒錐 = 假玩家，約角色一半高） |
| ![](../screens/m6a/small-objects-dusk.png) | ![](../screens/m6a/small-objects-day-zoom.png) |
| 夜晚近景（縮放 3×） | |
| ![](../screens/m6a/small-objects-night-zoom.png) | |

單物件特寫（`?closeup=<名稱>`，轉盤）：

| | | | |
|---|---|---|---|
| ![](../screens/m6a/closeup-pebble.png) 鵝卵石 | ![](../screens/m6a/closeup-wood.png) 漂流木 | ![](../screens/m6a/closeup-woodFloat.png) 浮木 | ![](../screens/m6a/closeup-shell0.png) 螺旋貝 |
| ![](../screens/m6a/closeup-shell1.png) 扇貝 | ![](../screens/m6a/closeup-shell2.png) 蛤蜊 | ![](../screens/m6a/closeup-shard.png) 碎片刀 | ![](../screens/m6a/closeup-shardSharp.png) 磨利碎片刀 |
| ![](../screens/m6a/closeup-yarn.png) 椰子纖維 | ![](../screens/m6a/closeup-basket.png) 籃子 | ![](../screens/m6a/closeup-meat.png) 帶骨肉 | ![](../screens/m6a/closeup-meatWater.png) 水中的肉 |
| ![](../screens/m6a/closeup-netGround.png) 地上的網 | ![](../screens/m6a/closeup-netThrow.png) 拋擲中的網 | ![](../screens/m6a/closeup-netDeployed.png) 撒在淺海的網 | ![](../screens/m6a/closeup-puddle.png) 小水灘 |
| ![](../screens/m6a/closeup-flyWood.png) 飛行中的木頭 | ![](../screens/m6a/closeup-flyPebble.png) 飛行中的石頭 | ![](../screens/m6a/net-throw-sequence.png) 撒網時序 t = 0.1 / 0.35 / 0.6 / 0.9 | ![](../screens/m6a/held.png) `makeHeldMesh` 木頭 / 石頭 |

## State 契約

欄位名稱沿用 v1.1；**M9 照 v1.1 產生即可**，下面標「3D 新增」的欄位是選用的（有就用，沒有就從 v1.1 的像素欄位反推）。
所有時間戳（`born` 等）與 `sync(state, dtMs, nowMs)` 的 `nowMs` 必須是**同一個時鐘**（`time.nowMs`）。
陣列欄位也接受 `Set`；缺少的欄位視為空。`sync()` **只讀**，不會修改 state。

### 單位

- `gx, gy`：格子座標（整數；飛行物的 3D 新增欄位可為小數）。
- `ox, oy`、`landOx, landOy`：v1.1 **螢幕像素**偏移（等角投影下的落點偏移）。以等角反解換成格子偏移
  （`v1OffsetToGrid`：`dgx = (ox/28 + oy/14)/2`、`dgy = (oy/14 − ox/28)/2`），不是 `v1PxToUnits` 的純水平換算。
- `startX/startY/endX/endY`：v1.1 1280×720 畫布座標（px）。
- 時間：ms。

### 地上物件

```js
// § 05 鵝卵石
pebbleObjects: Array<{
  gx, gy, ox?, oy?,
  shade: 171..175,      // 決定顏色深淺（5 階冷灰）與形狀變體；同 shade 永遠同外觀
  sRx?: 4, sRy?: 3,     // v1.1 橢圓半徑 px：水平尺寸 × sRx/4、高度 × sRy/3
  angle?: 0,            // 額外 yaw（rad），疊加在依格子 hash 的隨機朝向上
}>

// § 05b 漂流木（frameIdx 0..3 = v1.1 wt.png 的 4 個擺向 → 4 種形狀 + 4 個偏角）
woodObjects: Array<{ gx, gy, frameIdx: 0..3, ox?, oy? }>

// § 05b 浮木（v1.1 時序：sinking 500ms 不畫 → rising 700ms 由水下升起 → floating 上下浮動並微傾）
floatingWoods: Array<{
  gx, gy, frameIdx: 0..3, born,
  phase: 'sinking' | 'rising' | 'floating',
  riseStart?, floatStart?,   // 3D 新增（選用）：沒有時以 born + 500 / born + 1200 推算（v1.1 就是這樣切換）
  lastRipple?,               // 不使用（漣漪是 M8）
}>

// § 07 貝殼：variant 0 = 螺旋（法螺）、1 = 扇貝、2 = 蛤蜊（v1.1 buildShellObjects 註解）
shellObjects: Array<{ gx, gy, ox?, oy?, variant: 0..2 }>

// § 07 碎片刀：isSharp（磨利過）是細長刀片，否則是近直角的鈍三角碎片
shellShards: Array<{ gx, gy, ox?, oy?, angle?: number /* yaw rad；省略時依格子 hash */, isSharp?, durability? }>

// § 12 椰子纖維（一小團，形狀依格子 hash 從 3 種變體挑）
cottonYarnObjects: Array<{ gx, gy, ox?, oy? }>

// § 08 籃子（v1.1 有輕微上下浮動提示可拾取 → 這裡也有）
basketObjects: Array<{ gx, gy }>

// § 15 肉（海鷗、螃蟹掉落；收網 80% 產生 inWater 的肉 → 浮在水面上搖晃）
meatObjects: Array<{ gx, gy, ox?, oy?, inWater?: boolean }>

// 小水灘（v1.1 createPuddle：撒網落在乾淨石地、下雨）
puddles: Array<{ gx, gy, born, fadeDur: number /* >0 時 alpha = (now − born) / fadeDur 淡入；0 = 立即顯示 */ }>
```

### 漁網（§ 08b）

```js
groundNet:    null | { gx, gy }                         // 地上待拾取：攤平的網 + 邊緣配重
netThrowAnim: null | {                                  // 拋擲中：580ms，邊飛邊展開
  startX, startY, endX, endY, tgx, tgy, born, duration /* 580 */, done,
  fromGx?, fromGy?, fromH?, toGx?, toGy?, toH?,         // 3D 新增（選用），見下方「飛行物」
}
deployedNet:  null | { gx, gy, born, lastRipple? }       // 撒在淺海：約 1/4 露出水面、載浮載沉
```

- 拋擲中的網：`openness = min(1, 1.5t)`、自轉 `t · 0.8π`（同 v1.1）；弧高 `52 + |dx|·0.16` px 換算成 world。
- 撒在淺海：碗狀下沉 + 傾斜方向緩慢繞圈 + ±0.015u 浮沉，露出水面的面積約 20–30%，輪流從不同側浮出。
  水面以下的部分由材質染成水色（`waterCut`，見下方自訂材質）。

### 飛行物（§ 06，給 M11 / 整合者）

`throwAnim` 與 `secondaryThrows` 中 `done !== true` 的項目會畫出飛行中的石頭或木頭，並在地面畫一個
隨高度變淡變小的圓影。

```js
throwAnim: null | {                    // 主投擲（玩家丟出）
  // v1.1 欄位
  startX, startY, endX, endY,          // px；startY 已含手部高度（−20）
  tgx, tgy, landOx?, landOy?,          // 目標格與落點偏移（px）
  born, duration,                      // 石頭 520、木頭 540（v1.1 THROW_DURATION 等）
  done, phase?,                        // phase === 'landed' 時不畫（v1.1 實際上沒有設定它）
  shade,                               // 石頭顏色（同 pebbleObjects.shade）
  isWood?, woodFrameIdx?,              // 木頭：主投擲轉 2 圈、二次彈飛 1.5 圈（v1.1）
  arcScale?,                           // 弧高倍率（v1.1 secondary 有用）
  // 3D 新增（選用，建議 M9 / M11 填入）
  fromGx?, fromGy?,                    // 起點格（可為小數，例如玩家位置）
  fromH?,                              // 起點離地高度 u（預設：主投擲 0.62 = 手部、二次彈飛 0.08、撒網 0.66）
  toGx?, toGy?,                        // 落點格（含偏移，可為小數；有它就忽略 landOx/landOy）
  toH?,                                // 落點離地高度 u（例如打到椰子樹冠；預設 0）
}
secondaryThrows: Array<同上形狀>       // 二次彈飛（打到石頭 / 木頭後彈開）
```

- **有 3D 欄位時**：起點 = `fromGx/fromGy` 的地面高度 + `fromH`；終點 = `toGx/toGy`（沒有則 `tgx/tgy` + 落點偏移）。
- **只有 v1.1 像素欄位時**：起點由 `startX/startY` 等角反解（逐一嘗試 5 種地形高度，取反解格子與地形吻合者）；
  `endY` 若比「正常落點」高出 6px 以上（v1.1 的 `coconutCanopyOffsetY`），差值換算成終點高度。
- 弧高沿用 v1.1 公式（主 `55 + |dx|·0.18`、二次 `arcScale·(20 + |dx|·0.15)`、網 `52 + |dx|·0.16` px）
  並以 `v1ElevPxToUnits` 換算；水平位置在起訖點間線性內插，`y = 線性 + sin(πt)·arc`。
- 長軸對齊水平前進方向，繞側向軸翻滾（木頭 4π / 3π，石頭 3π）。
- 也可以直接用匯出的 `resolveThrow(a, world, THROW_K.main)` + `throwPoint(r, t)` 取得同一條拋物線
  （例如 M3 要讓角色手部或 M8 的落點水花對準）。

### 事件

無（不發出也不訂閱）。浮木與撒網的漣漪（`lastRipple`）屬於 M8。

## 對外 API

```js
import { createSmallObjectsView, SMALL_SIZES } from './src/objects/small/index.js';

const small = createSmallObjectsView(ctx);
stage.add(small.object3d);                 // 根節點留在原點、不旋轉
small.sync(state, dtMs, nowMs);            // 每幀；state 形狀見上
const rock = small.makeHeldMesh('pebble', { shade: 173 });   // 給 M3 掛在 socket_hand
const club = small.makeHeldMesh('wood', { frameIdx: 2 });
// …換手 / 丟出時：
club.removeFromParent(); club.userData.dispose();
small.dispose();
```

| 匯出 | 說明 |
|---|---|
| `createSmallObjectsView(ctx)` | → `{ object3d, sync(state, dtMs, nowMs), dispose(), makeHeldMesh(kind, opts), stats }` |
| `makeHeldMesh('pebble', { shade })` | 回傳 `Group`：石頭，**原點在石頭中心**，大小同地上的石頭。 |
| `makeHeldMesh('wood', { frameIdx })` | 回傳 `Group`：漂流木，**長軸 +Y、粗端朝上、原點在握把**（細端附近，同 v1.1 `wtsavage.png` 拿棍子的方式）。 |
| `group.userData.dispose()` | 釋放手持模型（只釋放 InstancedMesh，幾何與材質屬於 View）。`small.dispose()` 時會一併釋放所有手持模型，之後它們就失效。 |
| `stats` | 除錯用：每個池目前的 instance 數、三張網是否顯示。 |
| `SMALL_SIZES` | 尺寸表（見下）。 |
| `FLOAT_SINK_DELAY` `FLOAT_RISE_DURATION` `FLOAT_BOB_PERIOD` | v1.1 浮木時序常數（500 / 700 / 1800 ms）。 |
| `resolveThrow` `throwPoint` `THROW_K` `v1OffsetToGrid` | 投擲拋物線與 v1.1 像素偏移換算（見上）。 |
| `pebbleVariantFromShade` `pebbleTintFromShade` | shade → 形狀變體 / 顏色。 |

其他規則：`makeHeldMesh` 不支援的 `kind` 會丟例外；手持模型不受 `sync()` 影響，由持有者自己擺放。

### 尺寸（`SMALL_SIZES`，依 ART_DIRECTION §6）

| 物件 | 實際大小 |
|---|---|
| 鵝卵石 | 長 0.26u、高 0.08u（`sRx/sRy` 再縮放） |
| 漂流木 / 浮木 | 長 0.84u / 0.71u |
| 貝殼 | 螺旋 0.2u、扇貝 0.18u、蛤蜊 0.16u |
| 碎片刀 | 鈍片 0.16u、磨利 0.22u |
| 椰子纖維 | 團身約 0.3u（含毛邊約 0.5u） |
| 籃子 | 寬 0.45u、含提把高 0.55u |
| 帶骨肉 | 長 0.36u |
| 漁網 | 地上 / 拋擲 半徑 0.43u、撒在淺海 0.38u（v1.1 rx 17 / 15px） |
| 小水灘 | 半徑約 0.33u（外圈濕石 × 1.18） |

### 材質

全部經過 `ctx.materials`；夜晚暗度錨點一律 `darkAnchor: 'object'`（同 v1.1 `ndAt(obj.gx, obj.gy)`：
一個小物件整顆依所在格變暗，不會在格線上被切成兩半；飛行物依它當下的 xz）。沒有任何材質 `ignoreDarkness`。

| 物件 | 材質 |
|---|---|
| 鵝卵石、漂流木、籃子、地上的肉 | `toon({ color: '#ffffff', vertexColors: true, darkAnchor: 'object', outlineColor })`，共享；鵝卵石用 instanceColor 上色 |
| 椰子纖維 | 同上但 `outline: false`（細絲加輪廓會糊成一團，ART_DIRECTION §4 小於 0.08u 的零件） |
| 貝殼、碎片刀 | 自訂 `pearl`（adopt） |
| 浮木、水中的肉 | 自訂 `waterCut`（adopt） |
| 漁網 ×3 | 自訂 `net`（adopt，`outline: false`） |
| 小水灘水面 / 外圈濕石、飛行物圓影 | 自訂 `MeshBasicNodeMaterial`（adopt，透明、不寫深度） |

#### 自訂材質（`materials.adopt()` 的原因）

ARCHITECTURE §15.3 要求說明原因：

1. **`pearl`（貝殼、碎片刀）**：珠光是「依視角（`normalView.z`）變化的淡彩虹色帶」，toon 工廠沒有
   視角相關的顏色節點。珠光**乘在 diffuse** 上（受 toon 光照與夜晚遮罩），不寫 emissive，所以不會進 bloom。
2. **`waterCut`（浮木、水中的肉）**：依片段的 world y 把水線以下染成水色、水線一圈淡色泡沫邊，
   物件才看得出「浮在水面上」；toon 工廠沒有依高度變色的參數。量子地圖（`uQuantum`）時關閉。
3. **`net`（漁網）**：一份網格幾何 + `positionNode` 頂點動畫做出三種狀態（收束成團 → 展開、碗狀下沉、
   傾斜、外緣波動、自轉），由每張網自己的 uniforms 控制；同時套 `waterCut`。DoubleSide、`outline: false`
   （網線很細，輪廓會糊成一片；輪廓交給深色的鉛繩與配重）。
4. **小水灘**：逐 instance 的淡入值（`instancedDynamicBufferAttribute`）+ 依半徑的深淺水色、
   緩慢滑動的天空倒影與細碎閃光（v1.1 的深 / 中 / 淺三色）；`unlit` 工廠沒有逐 instance 透明度。
   水面 `polygonOffset` 避免與地面 z-fighting。
5. **飛行物圓影**：逐 instance 透明度（離地越高越淡越小，v1.1 `0.25 × (1 − 0.3t)`）。

自寫的 toon 材質都設了 `receivedShadowNode`（投影降到暗部色階，與 `toon()` 一致）；
目前是照抄 `render/materials.js` 內部的 `toonReceivedShadow`（見契約變更請求）。

### 效能

- 每種幾何變體一個 `InstancedMesh` 池（共 27 個池 + 3 張網），count 為 0 的池不顯示也不畫。
  一般場景約 15–20 個 draw call（toon 物件另有輪廓 pass）。
- 池的容量會自動加倍成長；矩陣與顏色沒變時不重新上傳。小水灘（96）與圓影（48）是固定容量
  （逐 instance 屬性）。
- 幾何（三角形）：鵝卵石 320 ×5、木頭 700–815 ×4、貝殼 4.2k–5.8k ×3、碎片 476 ×2、
  纖維約 6k ×3、籃子 12.6k、網 9.5k、肉 960、水灘 576。全部在 View 建立時生成一次（約 64k 三角形），
  `dispose()` 釋放。
- 各品質等級沒有差異（輪廓 pass 在 low 由引擎關閉）。

## 測試台

- 開啟：`test/small-objects.html`（本機 `npm run serve` 後開 `http://127.0.0.1:8080/test/small-objects.html`）。
- 地圖：中央 10×10，後高前低（石 → 草 → 沙 → 淺海 → 深海）。假 state 的欄位與 v1.1 相同，
  並以一個迷你邏輯模擬 v1.1 的時序：投擲落地 / 落水 → 浮木 sinking → rising → floating、
  打到石頭 / 木頭 → 二次彈飛、撒網落淺海 → `deployedNet`、落乾淨石地 → 小水灘、收網 → 80% 漂浮的肉、下雨 → 淡入水灘。
- URL 參數（另有 harness 的 `?time= ?zoom= ?player= ?q= ?webgl=1 ?turntable=1 …`）：

| 參數 | 說明 |
|---|---|
| `?seed=7` | 生成種子 |
| `?showcase=1` | 一次擺出全部狀態（含飛行中的石頭、木頭、二次彈飛、拋擲中的網） |
| `?freeze=0.45` | 把所有飛行物凍結在拋物線的 t（截圖用） |
| `?closeup=<名稱>` | 單物件特寫（自動轉盤）：`pebble` `pebbleVeined` `wood` `woodFloat` `shell0` `shell1` `shell2` `shard` `shardSharp` `yarn` `basket` `meat` `meatWater` `netGround` `netThrow` `netDeployed` `puddle` `flyWood` `flyPebble` |
| `?ct=0.5` | 飛行物特寫（`flyWood` `flyPebble` `netThrow`）凍結的 t |
| `?held=wood` | 在假玩家手邊預覽 `makeHeldMesh('pebble' \| 'wood')`，並以握點為軸擺動 |

- GUI（「部件」資料夾）：
  - **生成數量與種子**：種子、每種物件的數量（含浮木、漂浮的肉、小水灘）、重新生成。
  - **水面測試**：地上的網 / 撒在淺海的網開關、撒網（拋擲）、收網、自動撒網 / 收網、
    木頭丟進水裡（浮木 sinking → rising → floating 全流程）、下雨水灘（3 秒淡入）。
  - **投擲測試**：丟石頭 / 丟木頭、連續投擲、彈飛機率、「只用 v1.1 像素欄位」（測試反解）、
    凍結飛行於 t、一次擺出全部（showcase）。
  - **特寫（轉盤）**：物件、縮放、飛行物凍結 t。
  - **手持模型（makeHeldMesh）**、**統計**（各池 instance 數）。
  - 晝夜、轉盤、品質等在 harness 內建的資料夾。
- 截圖：

```bash
node tools/screenshot.mjs test/small-objects.html docs/screens/m6a/small-objects.png --all-times --params "showcase=1&freeze=0.45"
```

```bash
node tools/screenshot.mjs test/small-objects.html docs/screens/m6a/closeup-shell0.png --size 480x480 --params "closeup=shell0"
```

## 已知限制

- **鵝卵石顏色依 ART_DIRECTION**（`#8e939c` / `#757982` / `#5a5e68` 的 5 階冷灰）而不是 v1.1 的
  `rgb(g, g−4, g−5)` 淺暖灰（v1.1 的 shade 只差 1–4，3D 裡放大成看得出的深淺）。
- **貝殼**：v1.1 三個 variant 都畫成同一個法螺（只差傾角）；依任務改成三種造型（螺旋 / 扇貝 / 蛤蜊）。
- 浮木與水中的肉在測試台的半透明測試水面下看得到水下部分（被水色蓋住）；M2 的真實水面若更不透明，
  露出水面的比例不變。
- 投擲拋物線的終點高度取目標格的地形高度；落點若在 VOID（地圖外）以沙地高度計。
- 撒在淺海的網、浮木、水中的肉的水線切分以 `uWaterY`（0.22）為準，不跟 M2 的波浪起伏。
- 飛行物圓影是假影子（透明圓斑），夜晚依物件所在格一樣被遮罩，不會洩漏位置。
- 透過 `resolveThrow` 的快取以狀態物件本身為 key；同一個投擲物件在飛行中若換地圖，拋物線不會重算。

## 契約變更請求

```
### 契約變更請求
- 檔案：src/render/materials.js
- 需求：把內部的 toonReceivedShadow 放進 materials.nodes（例如 nodes.toonReceivedShadow）
- 理由：部件經 adopt() 自寫的 MeshToonNodeMaterial 沒有它，投影會變黑，與 toon() 不一致
- 暫時做法：src/objects/small/materials.js 照抄同一段 TSL（使用 uniforms.uSunDir、uRampShadow 與 gradientMap）
- 影響：只新增匯出，預設行為不變
```
