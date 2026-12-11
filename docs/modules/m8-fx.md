# M8 特效

濕腳印、漣漪、水花、氣泡。全部由事件觸發，用物件池，材質是 `materials.unlit`。程式從原型拆出。

## State 契約

只讀 `state.mapOffset`（特效群組跟著目前地圖走）。

| 事件 | 內容 | 方向 |
|---|---|---|
| `fx:footprint` | `{ x, y, h, tile, yaw }` | 邏輯 → 特效 |
| `fx:ripple` | `{ x, y, strength }` | 邏輯 → 特效 |
| `fx:splash` | `{ x, y }` | 邏輯 → 特效 |
| `fx:bubble` | `{ x, y }` | 邏輯 → 特效 |
| `fx:clear` | — | 換地圖時清空 |

## 公開 API

```js
import { createFxView, FOOT_COL } from '../src/fx/index.js';
const fx = createFxView(ctx);   // { object3d, sync, prewarm(group), dispose }
```

`prewarm` 讓 shader 在第一次走路前就編譯好，避免卡頓。

## 已知限制

- 待做：滴水、沙粒閃光、量子特效。
