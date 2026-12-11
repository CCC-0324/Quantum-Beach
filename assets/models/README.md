# assets/models/

Blender 腳本輸出的 GLB（**不要手動編輯 GLB**；改 `tools/blender/` 的腳本後重新輸出）。

| 檔案 | 負責部件 | 腳本 |
|---|---|---|
| `character.glb` | M3 | `tools/blender/character.py` |
| `seagull.glb`、`crab.glb`、`rabbit.glb`、`shark.glb` | M7 | `tools/blender/<animal>.py` |

規範（ARCHITECTURE §5、§9.4）：

- 1 Blender unit = 1 格；匯出 glTF 為 +Y 朝上、模型面向 **+Z**。
- 原點在模型**底部中心**（腳底 / 腹部接地點；鯊魚在水線）。
- 材質名稱依命名約定（`Skin`、`Hair`、`Feather`、`Shell`、`Fur`…），顏色放在 base color。
- 不要用貼圖、法線貼圖或 PBR 參數（會被換成 toon）；需要的話用頂點色。
- 動畫名稱寫在各部件的 `docs/modules/<module>.md`。
- 載入：`await ctx.assets.instantiate('assets/models/crab.glb')`（路徑相對專案根目錄）。
