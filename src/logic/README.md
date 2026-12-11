# M9 遊戲邏輯（`src/logic/`）

> 狀態：**未開始**（佔位說明，由 M9 的開發對話取代成實際內容）。

> 把 v1.1 的全部遊戲規則移植成**不碰 three.js** 的狀態機：地圖生成、移動、物件、生物 AI、
> 生存、晝夜相關規則、量子地圖、存檔碼。

## 範圍

- `src/logic/` **不得 import three.js**（也不 import `src/render/`）；只能用 `src/core/` 的 units / world / events / time。
- 對外：`createGame({ world, events, time, cycle, rng? })` → `{ state, update(dtMs, nowMs), input(command) }`（建議）。
  `state` 欄位名稱沿用 v1.1（各部件的 README 有初稿），每個 View 讀其中一部分。
- **時間換算**：v1.1 以 60fps「幀」計步（`player.frame++`、`hideTimer: 420` 幀、`lerpSpeed 0.28`/幀）。
  3D 版一律用 ms：計時器 × 16.67ms；每幀插值改成 `k = 1 - (1 - 0.28) ** (dtMs / 16.67)`。
- 晝夜：用主程式給的同一個 `cycle`（`createDayCycle`），夜晚判斷用 `cycle.phase === 'night'`。
- 夜晚可見性（椰子樹瞬移等）用 `units.chebyshev` 與四捨五入的玩家格（同 `materials.setPlayerCell`）。
- 輸入：M10 把鍵盤 / 點擊 / 觸控轉成命令（例如 `{ type: 'move', dir }`、`{ type: 'click', gx, gy }`），由 M9 處理。
- 地圖生成要可重現（seed），換圖時 `world.setMap()`。
- 測試台可以用 2D canvas / 文字顯示 state，也可以用 harness + 簡單方塊。建議寫無頭測試（node 直接 import）。

## v1.1 參考

全部規則段落；主迴圈 § 25（`update()` 的呼叫順序）、§ 17 地形生成、§ 18 地圖管理、§ 22 生存、§ 24 輸入、§ 30 紀錄碼。

## 注意

- 所有 `performance.now()` 改為 `time.nowMs`（暫停時遊戲時間停止）。
- `Math.random()` 建議改成可注入的 rng，方便測試與重播。
- 純視覺的狀態（`wavePhase`、繪圖用隨機參數）可以留給 View 自己算，在文件中註明。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m9-logic.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m9-logic.html --all-times` 截圖到
   `docs/screens/m9-logic/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m9-logic.md`、
   分支 `m9-logic` 開 PR 到 `main`。
4. 只改：`src/logic/`、`test/m9-logic.html`、`docs/modules/m9-logic.md`、`docs/screens/m9-logic/`。
   需要改 core/render → PR 說明寫「契約變更請求」。
