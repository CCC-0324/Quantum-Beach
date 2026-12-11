# M4 樹木（椰子樹）

載入 `assets/models/palm.glb`，每張地圖 0–3 棵，隨風擺動，擋住角色時變半透明。程式從原型拆出。

## State 契約

```
state.maps[i].gen.trees   [{ x, y, s, r, ph }]   格座標、縮放、旋轉、擺動相位
state.player              遮擋判斷用
```

`state.trees`（Set 'x,y'）由邏輯用來擋路，畫面不讀。

## 公開 API

```js
import { createTreesView, PALM_TINT } from '../src/trees/index.js';
const trees = createTreesView(ctx);   // { object3d, ready, sync, dispose }
```

- 材質用 `fromGLTF(..., { transparent: true, darkAt: 'object' })`，整棵樹依所在格判斷夜晚明暗。
- 每棵樹的材質獨立（因為要個別調透明度）。遮擋時透明度 0.38，只處理目前地圖。

## 測試頁

尚未建立；目前用 `index.html` 檢查。

## 已知限制

- 待做：掉椰子、砍樹。
- 樹多時可改 InstancedMesh（目前每圖最多 3 棵，不需要）。
