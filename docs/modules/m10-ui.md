# M10 UI — 介面模組契約

> 資料夾：`src/ui/`　測試台：`test/ui.html`　截圖：`docs/screens/m10/`
> 來源：v1.1（`index.html`）開頭的 `<style>` 與 HTML、§ 09 背包 UI 更新、§ 30 標題畫面與紀錄碼的 UI 部分。

UI 是疊在遊戲 canvas 上的 DOM 圖層，**只負責顯示與發出事件，不含任何遊戲邏輯**。
遊戲把狀態「推」給 UI（`setInventory`、`setButtons`…），玩家的操作由 UI 轉成事件（`ui:dropItem`、`ui:useNet`…）丟回給遊戲，由遊戲決定要不要執行。

> ⚠️ 撰寫本模組時，repo 中還沒有 `docs/ARCHITECTURE.md`、`docs/ART_DIRECTION.md`、M1 engine 與 M6a 模型。
> 下面「待對齊」一節列出因此做的假設；那兩份文件進來後，若規則不同，以它們為準再調整。

---

## 1. 檔案結構

```
src/ui/
├─ index.js                     createUI()（唯一入口）＋ 對外 re-export
├─ styles.js                    全部 CSS（設計 token 集中在 .qb-ui 的 CSS 變數），注入一次
├─ core/
│  ├─ emitter.js                UI_EVENTS 常數、events 參數轉接（{emit} / EventTarget / 函式）
│  └─ dom.js                    h()、SVG 工具、動畫 class 重播、點擊後釋放焦點
├─ components/
│  ├─ inventory.js              背包欄（1–10 格）
│  ├─ actionButtons.js          右上功能按鈕：量子錨點 / 漁網 / 量子兔
│  ├─ overlays.js               淡黑 fade、白閃 flash
│  ├─ titleScreen.js            標題畫面
│  └─ saveCode.js               紀錄碼按鈕（右下 !）＋ 紀錄碼彈窗
└─ icons/
   ├─ buttonIcons.js            按鈕 SVG（沿用 v1.1 造形）
   ├─ itemIcons.js              物品 SVG 佔位圖 ＋ 物品名稱 ITEM_META
   ├─ iconResolver.js           背包圖示來源：先放 SVG，再換成 provider 的圖
   └─ modelIconRenderer.js      3D 模型 → 離屏渲染 → 圖片快取（THREE 由外部注入）
```

- 純 ES module、無打包步驟即可執行；`src/ui/` **不 import three.js**（3D 預覽圖產生器由呼叫端注入 `THREE`）。
- 所有 class 以 `qb-` 開頭；樣式以 `<style id="qb-ui-styles">` 注入，同一份文件只注入一次。

---

## 2. 建立與整合

```js
import { createUI, UI_EVENTS } from './src/ui/index.js';

const ui = createUI(document.getElementById('game'), bus);   // bus：遊戲的事件匯流排
ui.showTitle({ progress: 0 });
```

### `createUI(rootEl, events, options?) → ui`

| 參數 | 說明 |
| --- | --- |
| `rootEl` | 覆蓋 canvas 的容器。**建議傳 canvas 的父元素**（UI 圖層是它的子元素、`pointer-events:none`，canvas 照常收得到點擊）。若傳 `document.body`，圖層改用 `position:fixed`。若 `rootEl` 是 `position:static` 會被設成 `relative`。若你另外做一個蓋在 canvas 上的專用 div，請自行給它 `pointer-events:none`。 |
| `events` | 接受三種形式：有 `emit(name, payload)` 的物件、`EventTarget`（以 `CustomEvent` 派送，payload 在 `detail`）、或函式 `(name, payload) => void`。傳 `null` 表示不派送（單獨預覽 UI）。其他型別會丟 `TypeError`。監聽端拋錯不會中斷 UI（以 `reportError` 回報）。 |
| `options.title` | 標題名稱，預設 `'Quantum-Beach'`。 |
| `options.iconProvider` | 背包物品圖片來源，見 §5。 |
| `options.itemLabels` | 覆寫物品顯示名稱 `{ type: '名稱' }`。 |

頁面需有 `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`，HUD 才會避開瀏海／圓角（使用 `env(safe-area-inset-*)`）。

### 輸入隔離（避免 UI 操作誤觸遊戲）

- UI 上可互動元素的 `pointer*`、`mouse*`、`touch*`、`click`、`wheel`、`contextmenu` 事件**不會冒泡到 UI 圖層之外**：遊戲綁在 `window`／`document` 上的點擊、觸控監聽不會因為按 UI 而觸發（例如點按鈕時角色不會走過去）。
- 紀錄碼輸入框的 `keydown/keyup/keypress` 不外傳：打字時不會觸發 WASD 等快捷鍵。
- 用滑鼠／觸控點完按鈕後會釋放焦點，鍵盤事件照常送到遊戲，空白鍵不會再次按到 UI 按鈕；用 Tab 操作時保留焦點與焦點框。

---

## 3. API

所有方法都可重複呼叫、只更新有變的部分。

### 背包

| 方法 | 說明 |
| --- | --- |
| `setInventory(items, capacity, opts?)` | `items`：陣列，元素為物品 type 字串（`'knife'`）或物件 `{ type, durability?, maxDurability?, label? }`，`null` 為空格。`capacity`：0–10。`opts.visible`（預設 `capacity > 0`）、`opts.blocked`（同 `setDropBlocked`）。超過容量的物品不顯示並在主控台警告。 |
| `setDropBlocked(blocked)` | 玩家周圍 8 格都被佔用、無法丟出時傳 `true`：所有有物品的格子顯示紅框（v1.1 `refreshInventoryBlockedState`）。 |
| `setIconProvider(fn \| null)` | 更換物品圖示來源（見 §5），背包會立即重新取圖。 |

- 版面同 v1.1：靠右、在按鈕欄左邊，`row-reverse + wrap`、每排 5 格，格數增加時往左延伸；DOM 倒序插入，因此**第 0 格在最左、最後一格靠近錨點**。容量 6–10 時第二排的排列也與 v1.1 完全相同（例：容量 10 → 上排 5–9、下排 0–4）。
- 耐久度條：`durability ≥ 0` 時顯示；`≤ 20%` 變紅（v1.1：尖碎片刀上限 10、≤ 2 變紅）。`durability` 為 `-1` 或未提供＝不顯示。`sharp_knife` 預設上限 10。
- 內建物品：`knife`（貝殼碎片刀）、`sharp_knife`（尖碎片刀）、`vine`（S形馬鞍藤）、`yarn`（椰子纖維）、`laser`（沙堡雷射）。未知 type 顯示量子球問號圖示。

### 功能按鈕

| 方法 | 說明 |
| --- | --- |
| `setButtons({ anchor?, net?, rabbit?, saveCode? })` | 部分更新。值可為 `true`／`'enabled'`（顯示可按）、`'disabled'`（顯示但停用、半透明、不發事件）、`false`／`'hidden'`（隱藏）、或 `{ visible?, disabled?, label? }`（未給的欄位沿用目前值；`label` 覆寫提示文字，`null` 還原預設）。`saveCode` 只有顯示／隱藏。未知 key 會在主控台警告。 |

位置固定、不遞補（v1.1）：錨點 `top 14`、漁網 `top 66`、量子兔 `top 118`（皆 `right 14`）；紀錄碼按鈕在右下角。
預設提示文字：錨點「傳送回錨定地圖」／停用時「已在錨定地圖」，漁網「撒漁網」／「漁網使用中」，量子兔「召喚量子兔」／「目前無法召喚量子兔」。

### 過場

| 方法 | 回傳 | 說明 |
| --- | --- | --- |
| `fade(toBlack, ms = 370)` | `Promise<boolean>` | `true` 淡入黑、`false` 由黑轉回。從目前（可能是中途）的不透明度開始。被下一次 `fade` 打斷時舊的 Promise 以 `false` 結束。 |
| `transition(midpoint, { inMs = 370, outMs = 370 }?)` | `Promise<void>` | 變黑 → `await midpoint()`（切地圖、移玩家）→ 轉回。等同 v1.1 `startFadeTransition(cb)`。 |
| `flash(ms = 660)` | `Promise<boolean>` | 白色閃光：在 28% 處全白，再慢慢退去（v1.1：淡入 ≈185ms、淡出 ≈480ms）。 |

時間以毫秒計（Web Animations API），與幀率無關。過場層 `pointer-events:none`；過場期間是否忽略輸入由遊戲決定（v1.1 檢查 `fadeState`）。

### 標題畫面

| 方法 | 說明 |
| --- | --- |
| `showTitle({ progress? }?)` | 顯示標題畫面（預設不顯示，遊戲開機時呼叫）。 |
| `hideTitle({ ms = 600 }?) → Promise<boolean>` | 淡出後移除；淡出一開始就拿掉背景模糊（v1.1 同樣作法，避免合成成本）。 |
| `setTitleProgress(p)` | 0–1。**到 1 才可開始**（與 v1.1 相同：圖片載完前點擊無效），未完成時名稱與播放鍵呈半透明。 |
| `showCodeError()` | 紀錄碼不合法時由遊戲呼叫：清空輸入框、紅色 ✕ 閃爍（200ms × 4）、輸入框輕微抖動。 |
| `setTitleCode(code)` | 預填輸入框。 |

輸入框只接受 Base32 字元：自動轉大寫並濾掉 `A–Z、2–7` 以外的字元，最多 20 字。Enter 等同播放鍵。

### 紀錄碼

| 方法 | 說明 |
| --- | --- |
| `showSaveCode(code)` | 打開紀錄碼彈窗。點紀錄碼＝複製（成功：綠框 ✓）；點彈窗外或按 Esc＝關閉。 |
| `hideSaveCode()` | 由遊戲關閉彈窗（不發 `ui:saveCodeClosed`）。 |

剪貼簿：優先 `navigator.clipboard`，失敗時改用 `execCommand('copy')`；仍失敗則反白紀錄碼讓玩家手動複製，事件帶 `ok:false`。

### 其他

| 方法 | 說明 |
| --- | --- |
| `setViewportInsets({ top, right, bottom, left })` | 若畫布有 letterbox，HUD 依此內縮對齊畫布邊緣（v1.1 `repositionHUD`）。單位 px。 |
| `getState()` | 目前狀態快照（除錯／測試用）。 |
| `destroy()` | 移除圖層與所有監聽、停止動畫。 |
| `el` / `events` | UI 圖層根元素 / `UI_EVENTS` 常數。 |

---

## 4. 事件（UI → 遊戲）

| 事件 | payload | 何時發出 | 遊戲端對應（v1.1） |
| --- | --- | --- | --- |
| `ui:dropItem` | `{ index, item, blocked }` | 點有物品的背包格。`blocked` 為 UI 目前顯示的紅框狀態（紅框時 UI 另外抖動格子）。 | `dropInventorySlot(index)`；遊戲仍須自行判斷能否丟出 |
| `ui:slotHover` | `{ index, item }` | 指標移到有物品的格子 | v1.1 在 mouseenter 時重算 `isDropBlocked()` → 可在此呼叫 `setDropBlocked` |
| `ui:useAnchor` | `{}` | 點量子錨點（可按時） | `teleportToAnchor()` |
| `ui:useNet` | `{}` | 點漁網（可按時） | `castFishingNet()` |
| `ui:useRabbit` | `{}` | 點量子兔（可按時） | `summonQuantumRabbit()` |
| `ui:startNew` | `{}` | 點標題名稱（進度到 1 後） | `startGame(null)` |
| `ui:submitCode` | `{ code }` | ▶ 或 Enter，輸入非空且進度到 1 | `decodeSaveCode(code)` → 合法 `startGame(state)`＋`hideTitle()`；不合法 `showCodeError()` |
| `ui:requestSaveCode` | `{}` | 點右下 ! | `showSaveCode(encodeSaveCode())` |
| `ui:saveCodeCopied` | `{ code, ok }` | 點紀錄碼複製後 | （可選）音效／提示 |
| `ui:saveCodeClosed` | `{}` | 玩家關閉彈窗 | （可選） |

停用或隱藏的按鈕、空的背包格、未就緒的標題畫面**不發事件**。事件名稱請用 `UI_EVENTS` 常數。

### v1.1 → 新 API 對照

| v1.1 | 新寫法 |
| --- | --- |
| `updateInventoryHUD()` | `ui.setInventory(items, playerHasBackpack ? capacity : 0)` |
| `refreshInventoryBlockedState()` | `ui.setDropBlocked(isDropBlocked())` |
| `updateNetButtonState()` / `updateRabbitButtonState()` | `ui.setButtons({ net: locked ? 'disabled' : true })` 等 |
| `anchorBtn.style.opacity = '0.35'`（已在錨定地圖） | `ui.setButtons({ anchor: 'disabled' })` |
| `showSaveCodeBtnIfNeeded()` / `hideSaveCodeBtn()` | `ui.setButtons({ saveCode: playerHasBackpack && gameStarted })` |
| `startFadeTransition(cb)` / `tickFade()` | `ui.transition(cb)` |
| `startFlash()` / `tickFlash()` | `ui.flash()` |
| `checkImageProgress()` 更新進度條 | `ui.setTitleProgress(loaded / total)` |

---

## 5. 背包物品圖示：SVG 佔位 → 3D 預覽圖

每格先**立即**顯示 SVG 佔位圖（`icons/itemIcons.js`，微縮模型光影），若有 `iconProvider` 再非同步換成它回傳的圖片（淡入替換）。provider 簽名：`(type) => string | null | Promise<string | null>`，回傳圖片網址；`null` 或失敗則保留 SVG。結果依 type 快取。

M6a 合併後的接法：

```js
import * as THREE from 'three';
import { createModelIconRenderer } from './src/ui/index.js';

const itemIcons = createModelIconRenderer({
  THREE,
  getModel: (type) => /* M6a：回傳該物品的 Object3D（或 Promise），沒有模型回傳 null */,
  renderer: engine.renderer,   // 選填：共用遊戲的 WebGLRenderer（不另開 WebGL context）
});
ui.setIconProvider(itemIcons.provider);
await itemIcons.preload(['knife', 'sharp_knife', 'vine', 'yarn', 'laser']);   // 選填：載入畫面時預先產生
```

- 取景：固定微縮俯角（仰角 32°、方位 38°、FOV 24°），依模型投影外框自動置中縮放，底部加柔和接觸陰影；輸出 96px（2× 超取樣）PNG（blob URL）。
- 共用 renderer 時畫到 render target 再讀回，畫完還原 render target、clear color、autoClear、XR 狀態；不傳則自建一個小 renderer，閒置 4 秒後釋放 context。兩種路徑輸出一致（已在測試台比對）。
- `getModel` 回傳的物件若已掛在場景上會先 clone；本模組不 dispose 模型的 geometry／material（可能與遊戲共用）。
- `clear()` 清快取（模型更新後），之後再呼叫一次 `ui.setIconProvider(itemIcons.provider)`；`dispose()` 釋放一切，之前先 `ui.setIconProvider(null)`。

---

## 6. 視覺與版面

- **設計 token**：`styles.js` 開頭 `.qb-ui` 的 CSS 變數（冰藍 `--qb-ice`、量子青 `--qb-cyan`、沙金 `--qb-warm`、玻璃底色、模糊量、圓角、命中區域…）。`ART_DIRECTION.md` 定案後只需改這裡。
- **毛玻璃**：`backdrop-filter: blur(12px) saturate(140%)` ＋ 上緣高光、內陰影；不支援 `backdrop-filter` 的瀏覽器退回較不透明的底色。
- **量子光暈**：按鈕外圈冰藍光暈、內部虛線環緩慢旋轉；紀錄碼按鈕呼吸閃爍。`prefers-reduced-motion` 時停止裝飾動畫。
- **資訊架構不變**：有物品的格子保留 v1.1 的暖色（沙金）邊框與 hover 框；空格為凹陷玻璃托盤；紅框＝無法丟出。
- **層級**（低→高）：場景 → 淡黑 → 白閃 → HUD（背包／按鈕）→ 紀錄碼彈窗 → 標題畫面。HUD 在過場時保持可見（v1.1 中錨點等按鈕本來就在淡黑層之上）。
- **觸控**：所有可互動元素命中區域 ≥ 44×44px（背包格外框 44px、內部面板內縮 3px；紀錄碼按鈕外觀 36px、命中區 44px）；`touch-action: manipulation` 避免雙擊縮放；長按按鈕不跳系統選單；hover 樣式只在 `(hover: hover)` 裝置生效。輸入框字級 16px，iOS 聚焦時不會自動放大。
- **直／橫向**：HUD 寬度固定 282px（含按鈕欄），320px 寬的手機也放得下；標題字級 `clamp(30px, 7.6vw, 54px)`，高度 ≤ 430px（手機橫向）時縮小間距。

---

## 7. 測試台 `test/ui.html`

```bash
python3 -m http.server 8000      # 在 repo 根目錄；ES module 需要 HTTP，不能用 file://
# 開啟 http://localhost:8000/test/ui.html
```

- three.js（0.187.0）與 lil-gui（0.21.0）以 import map 從 jsDelivr 載入。
- 左側 GUI 可切換：背包容量／物品數／耐久／紅框／圖示來源（SVG、3D 共用 renderer、3D 獨立 renderer）、三顆按鈕的可按／停用／隱藏、紀錄碼按鈕、fade／transition／flash 與時間、標題畫面（顯示、隱藏、模擬載入、進度、錯誤）、紀錄碼彈窗、「顯示命中區域」（虛線標出每個可互動元素並列出小於 44px 者）、`getState()`。
- 「模擬遊戲端回應事件」開啟時，測試台會像遊戲一樣回應 UI 事件（丟出物品、傳送過場、漁網冷卻、量子兔白閃、6 碼以上的紀錄碼視為合法）。下方事件紀錄顯示 UI 發出的每個事件。
- 網址參數：`?preset=hud|blocked|empty|title|title-ready|title-error|savecode|icons3d`、`&gui=0`（隱藏 GUI）、`&log=0`（隱藏事件紀錄）。
- 背景是**替代場景**（M1 engine demo 尚未合併）：頁內 `buildStandInStage()` 畫一座微縮小島。engine 合併後把它換成 engine demo，UI 部分不用改。3D 圖示模式用的是頁內的 stub 模型（`makeStubModel()`），只用來驗證離屏渲染流程，M6a 合併後改傳 M6a 模型。

---

## 8. 截圖（`docs/screens/m10/`）

| 檔案 | 內容 |
| --- | --- |
| `desktop-hud.png` | 1440×900 @2x，背包 10 格（7 件）、錨點／漁網可按、量子兔停用、紀錄碼按鈕 |
| `desktop-hud-closeup.png` / `desktop-hud-hover-closeup.png` | HUD 特寫、滑鼠停在物品上 |
| `desktop-blocked-closeup.png` | 無法丟出：紅框 |
| `desktop-icons3d-closeup.png` | 3D 預覽圖（stub 模型，共用 renderer） |
| `desktop-title.png` / `desktop-title-error-closeup.png` | 標題畫面（已輸入紀錄碼）／錯誤 ✕ |
| `desktop-savecode-copied.png` | 紀錄碼彈窗，已複製 |
| `desktop-testbench.png` | 測試台（GUI、事件紀錄、命中區域標示） |
| `mobile-portrait-*.png` | iPhone 13 直向（390×844）：HUD、標題、紀錄碼 |
| `mobile-landscape-*.png` | iPhone 13 橫向（844×390）：HUD、標題 |

---

## 9. 待對齊（因 ARCHITECTURE.md／ART_DIRECTION.md 尚未存在而做的假設）

1. **模組格式**：純 ES module、相對路徑 import、無打包步驟；UI 核心不依賴 three.js。若架構規定 Vite／bare import，只需調整測試台的 import map。
2. **事件匯流排**：`createUI` 接受 `{emit}`、`EventTarget` 或函式三種形式，事件名 `ui:<動詞>`。若架構有固定的 bus 介面，可再收斂。
3. **配色／字型**：沿用 v1.1 的冰藍＋沙金，加上毛玻璃與量子青光暈；正式色票進來後改 `styles.js` 的 token。
4. **背包第二排順序**：完全照 v1.1（容量 6–10 時，後面的格子在上排）。若想改成「第一排 0–4、第二排 5–9」，只要改 `inventory.js` 的插入順序。
5. **M6a 介面**：假設 M6a 能依物品 type 產生 `THREE.Object3D`；實際函式名稱合併後再接上 `getModel`。
6. **死亡／重新開始畫面**（v1.1 `#restart-btn`）不在本次範圍。
