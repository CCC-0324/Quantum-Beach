# 部件文件

每個部件一份 `docs/modules/<module>.md`（`<module>` = `m<id>-<name>`，例：`m5-plants.md`），
由該部件的開發者撰寫、完成時更新。整合者與其他部件**只讀這份文件**就要能使用你的部件。

| 部件 | 文件 | 狀態 |
|---|---|---|
| M0 Core 契約 | [m0-core.md](m0-core.md) | ✅ 完成 |
| M1 渲染引擎 | [m1-render.md](m1-render.md) | ✅ 完成 |
| M2 場景 | `m2-scene.md` | 未開始 |
| M3 角色 | `m3-character.md` | 未開始 |
| M4 椰子樹 | `m4-trees.md` | 未開始 |
| M5 植物 | `m5-plants.md` | 未開始 |
| M6 物件 | `m6-objects.md` | 未開始 |
| M7 動物 | `m7-animals.md` | 未開始 |
| M8 特效 | `m8-fx.md` | 未開始 |
| M9 遊戲邏輯 | `m9-logic.md` | 未開始 |
| M10 UI | `m10-ui.md` | 未開始 |

各部件的工作範圍與 v1.1 參考段落寫在 `src/<folder>/README.md`。

---

## 模板（複製以下內容到 `docs/modules/<module>.md`）

````markdown
# M<id> <名稱>

> 一句話說明這個部件畫什麼 / 做什麼。

- 分支：`m<id>-<name>`
- 資料夾：`src/<folder>/`
- 測試台：`test/<module>.html`
- 截圖：`docs/screens/<module>/`
- v1.1 參考：§ xx（行號約 nnnn）、§ yy

## 截圖

| 白天 | 夜晚 |
|---|---|
| ![](../screens/<module>/<module>-day.png) | ![](../screens/<module>/<module>-night.png) |

## State 契約

這個部件**讀取**的狀態（欄位名稱沿用 v1.1；M9 會產生完全相同的形狀）。

```js
// v1.1 變數名：coconutTrees（§ 10、§ 11）
coconutTrees: Array<{
  gx: number,          // 整數格
  gy: number,
  shakeAnim: null | { born: number /* ms，time.nowMs */, dur: number /* ms */ },
}>
```

- 每個欄位的單位（格、ms、v1.1 螢幕 px…）與值域。
- 與 v1.1 不同的地方（新增欄位、換算方式）要明確標示，並說明 M9 該怎麼產生。
- 這個部件發出 / 訂閱的事件：

| 事件 | payload | 何時 |
|---|---|---|
| `trees:shakeEnd` | `{ gx, gy }` | 搖晃動畫播完 |

## 對外 API

```js
import { createTreesView } from './src/trees/treesView.js';
const view = createTreesView(ctx, { /* options */ });
view.sync(state, dtMs, nowMs);   // state = { coconutTrees }
view.dispose();
```

- 每個匯出函式 / 選項的說明與預設值。
- 使用的材質（`ctx.materials.toon({...})` 的參數）、`darkAnchor`、是否 `ignoreDarkness`。
- 使用的 GLB / 貼圖路徑（相對於專案根目錄）。
- 效能：draw call 數、instance 上限、各品質等級的差異。

## 測試台

- 開啟方式：`test/<module>.html`（`?time=night&player=9,8` 等參數）。
- 假 state 怎麼產生、GUI 有哪些控制項。
- 截圖指令：
  ```bash
  node tools/screenshot.mjs test/<module>.html --all-times
  ```

## 已知限制

- 與 v1.1 不同或尚未完成的地方。
- 效能或視覺上的取捨。

## 契約變更請求

（沒有就寫「無」。格式見 ARCHITECTURE.md § 17。）
````
