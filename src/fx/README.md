# M8 特效（`src/fx/`）

> 狀態：**未開始**（佔位說明，由 M8 的開發對話取代成實際內容）。

> 短暫的視覺效果：足跡、漣漪、水花、身上水滴、水泡、煙霧、閃光、碎片、雨、雷射光束…

## 範圍

- 粒子類一律 InstancedMesh（或 Points / Sprite with `materials.unlit`/`glow`），數量 × `quality.settings.particleScale`。
- 貼地效果（足跡、漣漪）用 `unlit` + `depthWrite: false`，放在頂面上方 0.005u 避免 z-fighting。
- 發光效果（閃光、雷射、量子煙霧）用 `glow`，夜晚是否可見依 v1.1（多數是 `ignoreDarkness`）。
- 雨（§ 00.5）：全畫面效果，但雨滴在夜晚也要依位置變暗。

## v1.1 參考

§ 00.5 下雨、§ 03 地面特效引擎（足跡、漣漪、水花、水滴、水泡）、§ 13 煙霧、§ 16 沙粒閃光、
螃蟹爆裂碎片段、§ 01e 量子小人（瞬移閃光）、§ 01f 沙堡雷射。

## State 契約（初稿）

```js
footprints:     Array<{ gx, gy, foot, dir, type, alpha, born, maxLifetime }>
ripples:        Array<{ x, y, born, duration }>         // x/y 是 v1.1 螢幕 px！請在文件中定義改用 gx/gy
splashDrops, bodyDroplets, surfaceBubbles: Array<...>   // v1.1 § 03
coconutSmokes:  Array<{ gx, gy, born, duration, particles, isAnchor? }>
rain:           v1.1 § 00.5 的雨狀態
```

很多 v1.1 特效狀態以**螢幕像素**存放；請在模組文件中定義 3D 版欄位（格子或 world 座標），M9 照此產生。
粒子的隨機細節可由 View 自行產生（state 只需事件 + 起點 + 時間）。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m8-fx.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m8-fx.html --all-times` 截圖到
   `docs/screens/m8-fx/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m8-fx.md`、
   分支 `m8-fx` 開 PR 到 `main`。
4. 只改：`src/fx/`、`test/m8-fx.html`、`docs/modules/m8-fx.md`、`docs/screens/m8-fx/`。
   需要改 core/render → PR 說明寫「契約變更請求」。
