# M5 植物（`src/plants/`）

> 狀態：**未開始**（佔位說明，由 M5 的開發對話取代成實際內容）。

> 草叢、馬鞍藤（ipomoea）、草海桐（scaevola），以及草地被踩壓的效果。

## 範圍

- **草地草叢**：草地格上的程式生成草葉（InstancedMesh、`wind`），玩家走過會被壓低再彈回（§ 16 草地踩壓）。
- **馬鞍藤**（`ipomoeas`，§ 08）：沙地上的藤蔓與紫色喇叭花（花色 `#d77fde` → `#a946c4`），可被割下（`cutVines`）。
- **草海桐**（`scaevolaPlants`）：灌木，0–3 顆果實（`fruitCount`），被搖晃（`shakeAnim`）。
- 全部用 `materials.toon({ wind, ... })`，低矮植物 `darkAnchor: 'fragment'` 即可。
- 數量依 `ctx.quality.settings.particleScale` 調整。

## v1.1 參考

§ 08 藤蔓、§ 16 地面視覺裝飾（草地踩壓、沙粒閃光的草地部分）、草海桐段（搜尋 `scaevolaPlants`）。

## State 契約（初稿）

```js
ipomoeas: Array<{ gx, gy, leaves: [...], flowers: [...] }>      // leaves/flowers 是 v1.1 繪圖用的隨機參數
scaevolaPlants: Array<{ gx, gy, ox, oy, scale, fruitCount, fruitSeeds, leafVar, flipX, shakeAnim, lastGrowTime }>
cutVines: Array<{ gx, gy }>          // 割下的藤蔓（地上物件，可能歸 M6；與 M6 協調後寫進文件）
player                               // 踩壓：玩家所在/經過的草地格
```

草葉位置等純視覺隨機值可由 View 依 `(gx, gy)` 雜湊產生，不需要邏輯提供。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m5-plants.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m5-plants.html --all-times` 截圖到
   `docs/screens/m5-plants/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m5-plants.md`、
   分支 `m5-plants` 開 PR 到 `main`。
4. 只改：`src/plants/`、`test/m5-plants.html`、`docs/modules/m5-plants.md`、`docs/screens/m5-plants/`。
   需要改 core/render → PR 說明寫「契約變更請求」。
