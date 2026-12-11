# M3 角色（小野人）

載入 `assets/models/caveman.glb`，換成 toon 材質（`materials.TINT`），播放 Run / Walk / Idle 動畫。程式從原型拆出。

## State 契約

```
state.player   { gx, gy, fx, fy, tx, ty, t, frame, dir, y, yFrom, walk, moving, swim }
state.mapOffset {x, z}
```

位置：`gridToWorld(gx, gy) + mapOffset`，高度 `player.y`。`dir` 對應 `dirToYaw`。

## 公開 API

```js
import { createCharacterView, CHARACTER_URL } from '../src/character/index.js';
const ch = createCharacterView(ctx);  // { object3d, ready, headHeight, animation, sync, dispose }
```

- 動畫：走路 Run（速度 2.2）、深海 Walk（1.5）、待機 Idle（深海 0.8）；轉身角度平滑。
- 載入失敗時顯示簡單的替代形體。

## 測試頁

尚未建立；目前用 `index.html` 檢查。

## 已知限制

- 待做：攻擊、揮手、從海裡上岸滴水。
- 輪廓線預設不開（`materials.outline` 對 SkinnedMesh 屬實驗性）。
