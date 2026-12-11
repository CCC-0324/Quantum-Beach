# M10 UI（`src/ui/`）

> 狀態：**未開始**（佔位說明，由 M10 的開發對話取代成實際內容）。

> HUD 與互動：生存圖示（口渴、飢餓、氧氣）、背包、按鈕、提示、過場淡黑、標題畫面與紀錄碼、
> 輸入（鍵盤 / 滑鼠 / 觸控）、懸停格高亮、飢渴警示圖示。

## 範圍

- HTML/CSS 疊在 canvas 上（DOM UI），或必要時用 three 物件（懸停格高亮、世界中的提示圖示）。
- 跟著物件的 UI 用 `cameraRig.worldToScreenUV(worldPos)` 定位（整合時由主程式把 cameraRig 交給 UI）。
- 輸入：鍵盤 `KEY_DIR`（`units.js`）、點擊格子 `world.pickTile(ndcX, ndcY)`、觸控；轉成命令交給 M9，
  UI 本身不改遊戲狀態。
- 懸停高亮：3D 的格子頂面框線（`materials.unlit`），依 v1.1 § 20 的樣式。
- 過場淡黑（§ 02）：全畫面 DOM 覆蓋即可。
- 行動裝置：觸控按鈕、safe-area、縮放手勢不要與 `cameraRig.attachControls` 衝突。

## v1.1 參考

§ 02 過場、§ 09 背包、§ 20 懸停高亮、§ 23 飢渴警示圖示、§ 24 輸入、§ 30 標題畫面與紀錄碼。

## State 契約（初稿）

```js
hoverTile: { gx, gy }                 // UI 自己產生（pickTile），也提供給 M9
playerThirst, playerHunger, playerOxygen   // 0..10
playerHasBackpack, playerCarryCapacity, playerCarryCount, playerInventoryItems
held: Set<string>                     // v1.1 按住的鍵（UI 產生）
```

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m10-ui.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m10-ui.html --all-times` 截圖到
   `docs/screens/m10-ui/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m10-ui.md`、
   分支 `m10-ui` 開 PR 到 `main`。
4. 只改：`src/ui/`、`test/m10-ui.html`、`docs/modules/m10-ui.md`、`docs/screens/m10-ui/`。
   需要改 core/render → PR 說明寫「契約變更請求」。
