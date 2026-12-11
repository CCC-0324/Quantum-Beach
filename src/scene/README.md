# M2 場景（`src/scene/`）

> 狀態：**完成**（分支 `m2-scene`）。使用方式、State 契約、API 見 [`docs/modules/m2-scene.md`](../../docs/modules/m2-scene.md)；
> 測試台 `test/scene.html`。以下為原始範圍說明。

## 檔案

| 檔案 | 內容 |
|---|---|
| `index.js` | 公開入口（re-export） |
| `sceneView.js` | `createSceneView(ctx)`：組裝下列子系統、state 同步、量子配色、翻轉過場 |
| `mapgen.js` | v1.1 § 17 地形生成純邏輯移植（不 import three.js）；`dev/verify-mapgen.mjs` 對照驗證 |
| `palette.js` | v1.1 `COLOR`／`COLOR_QUANTUM`／`PATTERN_STYLE` 與 3D 調色 |
| `fields.js` | 距離場／逐格貼圖資料（浪花、濕沙、水深、雨的落點） |
| `terrainGeometry.js` | 地形與水面幾何（倒角、只產生外露側面）、沙粒閃光位置 |
| `terrain.js` | 地形 4 個 mesh + TSL 程序紋理 |
| `water.js` | 水面：深度配色、波浪法線、浪花、高光 |
| `sparkle.js` | 沙地閃光（v1.1 § 16） |
| `rain.js` | GPU 雨絲與水花（v1.1 § 00.5） |
| `whirlpool.js` | 深海漩渦（v1.1 § 22.5） |
| `highlight.js` | 懸停括號、製作提示框與箭頭（v1.1 § 20） |
| `tslUtil.js` | TSL 小工具（雜訊、場貼圖解碼、`finalizeMaterial` → `materials.adopt`） |
| `testTerrain.js` | `mountSceneTerrain(ctx)`：其他部件測試台使用真實地形 |

> 地形方塊、海床、水面、海岸泡沫、地圖邊緣，以及量子地圖的配色切換。

## 範圍

- **地形**：依 `world.map` 建立 20×18 格的地形柱（頂面高度 `TOP_Y`，側面延伸到 `BASE_Y`）。
  格子顏色深淺變化（v1.1 `tileNoise`）、草地/石地紋路（v1.1 `PATTERN_STYLE`）。
  建議每張地圖合併成少數幾個 mesh（或依地形類型 InstancedMesh），`world.version` 改變時重建。
- **水**：淺海/深海的海床（`SEABED_Y`）與水面（`WATER_Y`），波光（v1.1 `wavePhase`）。
  可從 `materials.waterSurface()` 開始；需要更多參數請提契約變更。
- **海岸泡沫**（§ 20b）：水格與陸地交界的白色浪花線，隨時間起伏。
- **量子地圖**（§ 00q、§ 22.7）：`world.quantum` 為 true 時用 `COLOR_QUANTUM` 配色
  （`toon({ quantumColor })` + `materials.setQuantum`）；翻轉過場（v1.1 `worldFlip`）。
  量子地圖中水格視為平地（v1.1 `isWaterTile`）。
- 懸停高亮屬於 M10。測試台的內建地形（`ctx.terrain`）在你的測試台可用 `createHarness({ terrain: false })` 關掉。

## v1.1 參考

§ 00（`COLOR`、`COLOR_QUANTUM`、`PATTERN_STYLE`）、§ 00q、§ 17 地形生成、§ 19、§ 20 地板繪製、
§ 20b 海岸泡沫、§ 22.7 量子地圖。

## State 契約（初稿）

```js
world.map          // MAP[gy][gx]：-1 深海、0 淺海、1 沙、2 草、3 石
world.version      // 地圖改變時 +1
world.quantum      // v1.1 isQuantumMap
worldFlip          // null | { phase: 'out'|'flip'|'in', t, toQuantum }（v1.1 § 00q）
tileNoise          // v1.1 的格子雜訊：M2 可自行用 (gx, gy) 雜湊產生，不必由邏輯提供
```

## 注意

- 地形是 `darkAnchor: 'fragment'`（逐片段），夜晚 3 格外必須全黑。
- 地形內部（相鄰格之間被擋住的側面）不要產生，也不要輪廓（`outline: false`，改用頂面邊緣的細線或色差表現格子）。
- 多張地圖會頻繁切換（走出邊界），重建要快、`dispose` 要確實。

## 開始之前

1. 讀 `docs/ARCHITECTURE.md`（必讀 §5 座標、§7 View、§9 材質與夜晚規則、§13 測試台、§15 開發規則）
   與 `docs/ART_DIRECTION.md`。
2. 複製 `test/engine.html` 成 `test/m2-scene.html`，用 `createHarness` 加上你的 View 與假 state。
3. 完成時：測試台無 console 錯誤、`node tools/screenshot.mjs test/m2-scene.html --all-times` 截圖到
   `docs/screens/m2-scene/`、依 `docs/modules/README.md` 模板寫 `docs/modules/m2-scene.md`、
   分支 `m2-scene` 開 PR 到 `main`。
4. 只改：`src/scene/`、`test/m2-scene.html`、`docs/modules/m2-scene.md`、`docs/screens/m2-scene/`。
   需要改 core/render → PR 說明寫「契約變更請求」。
