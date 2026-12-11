# M9 遊戲邏輯

不碰 three。目前放原型的規則：地形生成、移動、邊界保護、轉場、點擊尋路。v1.1 其他規則之後移入這裡。

## State 契約

完整欄位見 `docs/ARCHITECTURE.md` 第 6 節。重點：

```
state.player     { gx, gy, fx, fy, tx, ty, t, frame, dir, y, yFrom, walk, moving, swim }
state.map        MAP[gy][gx]，-1..3
state.trees      Set('x,y')
state.maps       [{ key, gen, offset }]
state.edgeArm    邊界保護狀態
state.transition 'fade' | 'pan'
```

## 公開 API

```js
import { createGame, MOVE_SPEED } from '../src/logic/game.js';
const game = createGame({ events, clock, seed });
game.start(); game.update(dtMs);
game.input.keyDown(key, repeat); game.input.keyUp(key); game.input.tap(gx, gy);
game.input.toggleTransition(); game.input.toggleTilt();

import { generateMapWithBorder } from '../src/logic/mapgen.js';
```

- 移動：每秒 6.2 格，深海 ×0.78；高低差小跳 0.16。
- 計時類（淡黑、冷卻、氣泡、漣漪）用固定 60 Hz 步進，移動與平移是連續的。
- 一次性的畫面效果用事件送出（見 M8）。

## 已知限制

- 還沒移植：v1.1 的物品、生存數值、動物 AI、量子地圖、存檔。
