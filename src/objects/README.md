# M6 物件（`src/objects/`）

> 狀態：**未開始**（佔位說明，由 M6 的開發對話取代成實際內容）。

> 地上可互動的小物件：鵝卵石、漂流木、貝殼與碎片刀、地上的椰子、藤蔓/毛線、籃子、漁網、肉、沙堡、沙城牆、
> 量子錨點、水窪、磨刀石、雷射沙堡。

## 範圍

- 每種物件一個 View（或一個 View 管多種），全部 InstancedMesh。尺寸參考 ART_DIRECTION §6。
- 漂流木參考 `reference/wt.png`（4 個朝向 `frameIdx`）；鵝卵石有 `shade`、`sRx/sRy`、`angle`。
- 椰子三態：`whole` / `split` / `eaten`。
- 沙堡分層、沙城牆生長（`born`）、雷射沙堡與量子小人相關的發光部分用 `glow` 或 `emissive`，
  `ignoreDarkness: true`（v1.1 `__NO_DARK_SKIP`）。
- 量子錨點：v1.1 § 01 的發光標記。

## v1.1 參考

§ 01 量子錨點、§ 01c 沙堡、§ 01d 沙城牆、§ 01f 雷射沙堡、§ 05 鵝卵石、§ 05b 木頭、§ 07 貝殼、
§ 08 藤蔓與籃子、§ 08b 漁網、§ 12（地上椰子）、§ 15 肉。

## State 契約（初稿）

```js
pebbleObjects:     Array<{ gx, gy, ox, oy, shade, sRx, sRy, angle }>
woodObjects:       Array<{ gx, gy, frameIdx, ox, oy }>
shellObjects:      Array<{ gx, gy, ox, oy, variant }>
shellShards:       Array<{ gx, gy, ox, oy, angle }>          // 碎片刀
coconuts:          Array<{ gx, gy, ox, oy, state: 'whole'|'split'|'eaten' }>
cutVines:          Array<{ gx, gy }>
cottonYarnObjects: Array<{ gx, gy }>
basketObjects:     Array<{ gx, gy }>
meatObjects:       Array<{ gx, gy, ox, oy, inWater? }>
sandcastle:        null | { gx, gy }        // 另有 sandcastleSpot（待蓋標示）
sandWalls:         Array<{ gx, gy, born }>
quantumAnchor:     null | { gx, gy, born }
groundNet:         null | { gx, gy }
deployedNet:       null | { gx, gy, born, lastRipple }
puddles:           Array<{ gx, gy, born, fadeDur }>
whetstone:         null | { ... }           // 見 v1.1 § 07
laserCastle:       null | { gx, gy }
```

`ox/oy` 是 v1.1 螢幕 px 偏移，用 `v1PxToUnits` 換算。被丟出去飛行中的物件（`throwAnim`）由 M3 角色持有、
落地後才出現在這些陣列；飛行軌跡請與 M3、M8 在文件中協調（建議歸 M6：`createThrownObjectView`）。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m6-objects.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m6-objects.html --all-times` 截圖到
   `docs/screens/m6-objects/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m6-objects.md`、
   分支 `m6-objects` 開 PR 到 `main`。
4. 只改：`src/objects/`、`test/m6-objects.html`、`docs/modules/m6-objects.md`、`docs/screens/m6-objects/`。
   需要改 core/render → PR 說明寫「契約變更請求」。
