# M4 椰子樹（`src/trees/`）

> 狀態：**未開始**（佔位說明，由 M4 的開發對話取代成實際內容）。

> 程式生成的椰子樹（樹幹、羽狀葉、樹上的椰子），風吹擺動、被搖晃動畫、椰子落下。

## 範圍

- 高 `SCALE.coconutTreeHeight = 5`u，參考 `reference/coconuttree.png`。樹幹彎曲、環紋；
  羽狀葉用 `toon({ wind, side: 'double', outline: false })`。
- 同一張地圖的樹共用 geometry / material（InstancedMesh 或少量變體 × instance）。
- 搖晃動畫（`shakeAnim`）、椰子掉落拋物線與彈跳（`fallingCoconuts`；落地後由 M6 畫 `coconuts`）。
- **夜晚規則**：`darkAnchor: 'object'`，原點在樹根。v1.1 在 `nightPhase === 'night'` 時，
  玩家看不見（切比雪夫距離 ≥ 3）的樹每秒隨機換位（`updateQuantumTrees`）。換位由 M9 決定，
  View 只要在 state 改變時立即移動即可——**移動當下必須是全黑的**。
  樹很高，可能以黑色剪影擋住亮區（ARCHITECTURE §18），請在模組文件說明你的處理。

## v1.1 參考

§ 10 物件生成、§ 11 椰子樹系統、§ 12 椰子落下、`updateQuantumTrees`。

## State 契約（初稿）

```js
coconutTrees: Array<{ gx, gy, shakeAnim: null | { born /* ms */, dur /* ms */ } }>
fallingCoconuts: Array<{ tgx, tgy, landOx, landOy, born, duration, phase: 'falling'|'bouncing'|'done', ... }>
```

`landOx/landOy` 是 v1.1 螢幕 px，用 `v1PxToUnits` 換算（或在模組文件定義 world 單位的新欄位）。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m4-trees.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m4-trees.html --all-times` 截圖到
   `docs/screens/m4-trees/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m4-trees.md`、
   分支 `m4-trees` 開 PR 到 `main`。
4. 只改：`src/trees/`、`test/m4-trees.html`、`docs/modules/m4-trees.md`、`docs/screens/m4-trees/`。
   需要改 core/render → PR 說明寫「契約變更請求」。
