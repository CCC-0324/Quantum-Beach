# M3 角色（`src/character/`）

> 狀態：**未開始**（佔位說明，由 M3 的開發對話取代成實際內容）。

> 玩家角色：Blender 腳本建模 → GLB（含骨架與動畫）→ CharacterView。

## 範圍

- **Blender 腳本** `tools/blender/character.py`（`blender -b -P`，可重複執行輸出
  `assets/models/character.glb`）。共用工具（匯出、材質命名、骨架、動畫輔助）放 `tools/blender/lib/`，
  **M7 動物會沿用**，請寫好說明。
- 參考 `reference/savage.png`（4×4：列 = dir、欄 = 走路 4 幀）：原始人造型、深棕頭髮與鬍子、草裙。
- 高 `SCALE.characterHeight = 1.6`u，面向 **+Z**，原點在**兩腳中間的地面**。
- 材質名稱依 ARCHITECTURE §9.4：`Skin`、`Hair`、`Beard`、`Skirt`、`Eye`、`EyeWhite`…
- 動畫（名稱建議）：`Idle`、`Walk`（一步一格）、`HoldPebble`/`HoldWood`（`cssavage.png`、`wtsavage.png`）、
  `ThrowPebble`/`ThrowWood`（`rcssavage.png`、`rwtsavage.png`）、`Rest`（躺下，`lsavage.png`）、
  `Swim`（淺海下沉、深海只露頭）。
- **CharacterView**：位置 = `gridToWorld(player.gx, player.gy)`（gx/gy 是插值中的小數），
  朝向 `dirToYaw(player.dir)`，依狀態切換動畫；在水中下沉
  （v1.1：淺海 10px ≈ `v1ElevPxToUnits(10)`、深海 40px）；`playerDrawAlpha` 淡入淡出。

## v1.1 參考

§ 21 玩家繪製、§ 06 投擲、§ 22 生存（沉水）、§ 24 輸入、`updateRest`（休息）。

## State 契約（初稿）

```js
player = { gx, gy, tx, ty, frame, dir }   // gx/gy 往 tx/ty 插值；dir 0..3（ARCHITECTURE §5.4）
playerHoldingPebble: boolean
playerHoldingWood: boolean
playerResting: boolean
throwAnim: null | { ... }                 // v1.1 § 06
playerDrawAlpha: number                   // 0..1（量子過場）
```

`frame` 是 v1.1 的 60fps 幀計數；3D 版走路動畫請用 `nowMs` 與「是否移動中」（`|tx-gx|>0.01`）驅動。

## 注意

- `fromGLTF` 預設 `darkAnchor: 'object'`：整個角色依原點變暗，原點一定要在腳底。
- 角色在夜晚是光圈中心，永遠在可見範圍內。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m3-character.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m3-character.html --all-times` 截圖到
   `docs/screens/m3-character/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m3-character.md`、
   分支 `m3-character` 開 PR 到 `main`。
4. 只改：`src/character/`、`test/m3-character.html`、`docs/modules/m3-character.md`、`docs/screens/m3-character/`、`tools/blender/`（含 `lib/`）、`assets/models/character.glb`。
   需要改 core/render → PR 說明寫「契約變更請求」。
