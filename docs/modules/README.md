# 部件說明範本

每個部件複製這份範本，存成 `docs/modules/m<編號>-<名稱>.md`。

---

# M? 部件名稱

一兩句話說明這個部件畫什麼、做什麼。

## State 契約

這個部件讀哪些 state 欄位（欄位名稱沿用 v1.1，例如 `player.gx`、`trees`、`crabs[i].x`）。
新增的欄位寫清楚型別、單位（格、毫秒）、由誰寫入。

```
state.xxx   [{ x, y, ... }]   說明
```

監聽或送出的事件：

| 事件 | 內容 | 方向 |
|---|---|---|

## 公開 API

```js
import { createXxxView } from '../src/xxx/index.js';
const view = createXxxView(ctx);   // { object3d, sync(state, dtMs, nowMs), dispose(), ready? }
```

其他匯出的常數或函式。

## 測試頁

`test/<名稱>.html`：說明畫面上有什麼、GUI 有哪些控制項。

截圖：`docs/screens/m?/` 白天、夜晚各一張。

## 已知限制

- 還沒做的、已知的問題、效能注意事項。

## 契約變更請求（如有）

需要改 `src/core/` 或 `src/render/` 的地方，寫在這裡並在 PR 中提出。
