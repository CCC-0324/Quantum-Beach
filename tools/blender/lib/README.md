# tools/blender/lib/

Blender 建模腳本的共用工具（Python，`bpy`）。**由 M3（角色）建立與維護**，M7（動物）沿用；
M7 需要新增或修改這裡的功能時，在 PR 提出（或在自己的腳本內包一層）。

預定內容（M3 完成時更新這份說明）：

- 場景重置、單位設定（1 Blender unit = 1 格）。
- toon 用的命名材質（名稱 → base color），對應 ARCHITECTURE §9.4。
- 簡單骨架與權重輔助、動作（Action）建立與 NLA 匯出。
- glTF 匯出（+Y up、面向 +Z、只匯出選取、包含動畫）。

執行方式（建議）：

```bash
blender -b -P tools/blender/character.py -- --out assets/models/character.glb
```
