# M8 特效（`src/fx/`）

> 狀態：**完成，待審**（分支 `m8-fx`）。完整契約、效能數據與 v1.1 對照見 [`docs/modules/m8-fx.md`](../../docs/modules/m8-fx.md)。

> 短暫的視覺效果與頭頂圖示：足跡、漣漪、水花、身上滴水、水泡、煙霧、碎片、羽毛、金色閃光、
> 雷射光柱與焦痕、能量盾、驚嘆號、飢渴警示、雨。

## 用法

```js
import { createFxView, FX_PRESETS } from './src/fx/index.js';

const fx = createFxView(ctx);              // ctx.materials 必須；ctx.world / ctx.quality 建議
stage.add(fx.object3d);
fx.sync(state, dtMs, nowMs);               // 每幀：持續性特效由 state 驅動
fx.emit('splash', { gx: 9, gy: 12, variant: 'pebble' });   // 一次性特效（M9 在事件發生時呼叫）
fx.dispose();
```

- **emit presets**：`footprint` `ripple` `bubble` `splash`（enter / pebble / tentacle / shark）`drip`
  `smoke`（normal / quantum / meat / vine）`burst`（crab / shell / sand）`feather` `sparkle` `scorch`，
  另有 `laserBeam` `energyShield` `exclaim` 三個一次性版本。位置用 `gx`/`gy`（格子，可小數；`h` = 頂面上方高度）或 `pos`（world `{x,y,z}` / `[x,y,z]`）。
- **state（沿用 v1.1 名稱）**：`player`、`exclamationState`、`playerThirst` / `playerHunger` / `playerResting`、
  `laserBeam`、`energyShields`、`rainActive` / `rainAlpha` / `rainTargetCount` / `rainSpeedMul`。
- 粒子沿用 v1.1 的設計：View 自己持有的裸陣列（GPU ring buffer），不進 entity registry、不放進 state。

## 檔案

| 檔案 | 內容 |
|---|---|
| `index.js` | `createFxView`、preset 分派、state 驅動的持續性特效、角色 socket 推算 |
| `core/layout.js` | 粒子資料格式（每顆 28 float）、形狀 / 落地模式代號 |
| `core/GpuParticlePool.js` | InstancedBufferGeometry ring buffer（只上傳變動區段）＋ 位置在 GPU 計算的材質基底 |
| `core/nodes.js` | TSL：粒子運動（解析解）、看板 / 貼地 / 立體碎塊的位置、各形狀的片段 |
| `core/pools.js` | 4 個共用粒子池：`sprite`、`glow`、`ground`、`chunk`（全部經 `materials.adopt`） |
| `presets/*.js` | 各 preset 的參數（v1.1 的顏色、數量、壽命換算成 3D） |
| `persistent/LaserBeams.js` | 金色光柱（800ms） |
| `persistent/EnergyShields.js` | 球形能量盾＋命中漣漪 |
| `persistent/HeadIcons.js`、`iconAtlas.js` | 頭頂 toon 圖示（驚嘆號閃 3 次、飢渴彈跳） |
| `persistent/Rain.js` | § 00.5 雨：斜落雨絲＋落地小水環，夜晚依位置變暗 |

## 效能與夜晚

- 全部特效同時出現最多 **7 個 draw call**（4 個粒子池 + 光柱 + 能量盾 + 圖示），沒有特效時 0。
- 數量 × `quality.settings.particleScale`。
- 夜晚：一般粒子依位置變暗（全黑區看不見）；發光類（金色閃光、量子煙、光柱、能量盾、頭頂圖示）`ignoreDarkness`。

## 測試台

`test/m8-fx.html`：每個 preset 的觸發鈕與參數、持續性特效、壓力測試、晝夜；
`?selftest=1` 跑 24 項自我檢查，`?scene=…` 是截圖用的展示場景（見模組文件）。
