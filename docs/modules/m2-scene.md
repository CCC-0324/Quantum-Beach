# M2 場景（地形、海面）

畫一張地圖：階梯方塊地形、淺海到深海的海床斜坡、海面（原型 shader）、海水側面、底座、草叢與小石子。程式從原型的 `buildView` 拆出。

## State 契約

```
state.maps   [{ key, gen: { map, seed, trees }, offset: {x, z} }]   要畫的地圖；平移轉場時有 2 張
```

`map[gy][gx]` 為 -1..3（深海、淺海、沙、草、石）。每張地圖的小細節（草叢、石頭裂痕）用 `gen.seed` 產生，同一張地圖每次畫出來都一樣。

## 公開 API

```js
import { createSceneView } from '../src/scene/index.js';
const scene = createSceneView(ctx);   // { object3d, sync(state), groundAt(x, z), mapView(key), current(), dispose() }

import { buildMapView, TERRAIN_COLOR } from '../src/scene/map-view.js';
const mv = buildMapView(gen);         // { group, water, setOffset(x, z), ground(x, z), dispose() }
```

- `terrain-materials.js`：五種地形的程序化 TSL 顏色（沙粒、草紋、石頭裂痕），座標用地圖角落座標，花紋與原型完全相同。
- `water.js`：海面深度貼圖、海面網格池（轉場時重複利用）、海水側面。
- 地圖群組內部用「角落座標」（0..COLS），群組放在 `(-COLS/2 + offset.x, 0, -ROWS/2 + offset.z)`。

## 測試頁

尚未建立獨立測試頁；目前用 `index.html` 檢查（`?seed=12345` 固定地圖）。

## 已知限制

- 待做：量子地圖配色、草叢隨風搖晃、沙粒閃光。
- 每張地圖約 170 ms 建立（在 Node 量測，不含 shader 編譯）。
