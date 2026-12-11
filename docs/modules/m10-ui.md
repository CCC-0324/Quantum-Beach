# M10 介面

原型的按鈕（轉場、景深）、操作說明、淡黑遮罩、錯誤訊息、邊界箭頭（3D）。

## State 契約

```
state.transition, state.tilt, state.fade.alpha, state.edgeArm
```

## 公開 API

```js
import { createHud, createEdgeHintView, showError, HELP_TEXT } from '../src/ui/index.js';
const hud = createHud({ game, backend });   // { sync(state, isTransitioning) }
const edge = createEdgeHintView(ctx);       // View：邊界箭頭，unlit 0xffd24a、不受夜晚影響
```

DOM 在 `index.html`。截圖模式（`?shot=1`）會隱藏按鈕與說明。

## 已知限制

- 待做：v1.1 的生存數值列、背包、對話。
