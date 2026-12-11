# M7 動物（`src/animals/`）

> 狀態：**未開始**（佔位說明，由 M7 的開發對話取代成實際內容）。

> 海鷗、螃蟹、兔子、鯊魚（Blender → GLB，有骨架動畫），魚群與海怪觸手（程式生成）。

## 範圍

- **GLB**（`tools/blender/<animal>.py` → `assets/models/<animal>.glb`，用 M3 的 `tools/blender/lib/`）：
  - 海鷗：翼展 1.0u，飛行 / 盤旋 / 降落 / 啄食 / 叼纖維。材質 `Feather`、`Beak`、`Eye`。
  - 螃蟹：寬 0.35u，躲洞 / 探頭 / 張望 / 漫步 / 逃跑。材質 `Shell`、`Claw`、`Eye`。
  - 兔子：高 0.45u，跳躍；量子兔（`activeRabbit`、`groundRabbit`）發光、`ignoreDarkness`；白兔（`restRabbit`）。材質 `Fur`。
  - 鯊魚：長 2.2u，背鰭露出水面巡游。材質 `Skin`、`Fin`、`Belly`。
- **程式生成**：魚群（`fishes`，水面下、會潛水 `diveAlpha`、逃竄）、海怪觸手（§ 22.5，從水中伸出的觸手，骨架可用程式 Skeleton）。
- 動物依 `darkAnchor: 'object'`（GLB 預設）；魚在水下也必須遵守夜晚規則。

## v1.1 參考

§ 04 魚群、§ 14 海鷗、§ 17.5 螃蟹、§ 17.6 量子兔、§ 22.5 海怪、§ 22.7 鯊魚（搜尋 `shark`）、白兔（搜尋 `restRabbit`）。

## State 契約（初稿）

```js
fishes:      Array<{ gx, gy, angle, targetAngle, speed, fleeing, vanishing, diving, diveAlpha, bodyLen, bodyW, hue, ... }>
crabs:       Array<{ bx, by, gx, gy, tx, ty, state: 'hidden'|'peeking'|'lookout'|'wander'|'flee', dir, frame, legPhase, ... }>
seagull:     null | { gx, gy, altitude, state, wingPhase, flightAngle, landFacingRight, carryingFiber, ... }
shark:       null | { ... }          // v1.1 § 22.7
seaMonster:  null | { ... }          // v1.1 § 22.5
activeRabbit, groundRabbit: null | { gx, gy, frame, ... }
restRabbit:  null | { gx, gy, sx, sy, tx, ty, hopState, hopT, timer, facingRight, frame, mode, vanishT }
```

`bodyLen/bodyW`（魚）是 v1.1 px，用 `v1PxToUnits` 換算。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m7-animals.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m7-animals.html --all-times` 截圖到
   `docs/screens/m7-animals/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m7-animals.md`、
   分支 `m7-animals` 開 PR 到 `main`。
4. 只改：`src/animals/`、`test/m7-animals.html`、`docs/modules/m7-animals.md`、`docs/screens/m7-animals/`、`tools/blender/`（動物腳本，沿用 M3 的 `lib/`，不改 `lib/`）、`assets/models/<animal>.glb`。
   需要改 core/render → PR 說明寫「契約變更請求」。
