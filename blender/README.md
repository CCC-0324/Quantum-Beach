# 原始人角色：Blender 腳本

`caveman.py` 用程式完成整個流程：建模、綁骨架、權重、烘焙動作、匯出 GLB。不需要手動操作 Blender。

## 重新產生 GLB

用 Blender（4.2 以上，已用 5.3 測過）：

```bash
blender -b -P blender/caveman.py -- --out models/caveman.glb
```

或安裝 `bpy` 模組（Python 3.13）後直接執行：

```bash
pip install bpy
python blender/caveman.py --out models/caveman.glb --blend caveman.blend --preview previews/
```

`--blend` 會另存 .blend 檔，`--preview` 會用 Cycles 算幾張預覽圖。

## 內容

- 模型：身體、四肢、頭髮、鬍子用 metaball 生成再減面；頭、眼睛、鼻子用球體；葉子裙和藤腰帶、木棍是程式組出的網格。頂點色存有烘焙的環境光遮蔽（AO）。
- 骨架：21 根骨頭（root、hips、spine、chest、neck、head、hair1–2、左右 upper_arm/forearm/hand、thigh/shin/foot，以及握棍用的 prop.R）。
- 動作（30 fps）：Idle 3.0s、Walk 0.67s、Run 0.53s、Attack 1.0s（單次）、Wave 1.6s。走路和跑步用雙骨 IK 讓腳踩穩地面，原地播放。
- 與步伐相符的移動速度存在 Armature 節點的 extras：`walk_speed` 0.425 m/s、`run_speed` 1.30 m/s，另有 `attack_hit_time`（揮棍命中的秒數）。three.js 裡在 `userData` 讀得到。
- 座標：匯出後角色面向 +Z、Y 軸朝上，身高約 1 公尺。

## 測試頁

`models/test.html` 是等角視角的海灘地圖測試頁，會讀同資料夾的 `caveman.glb`。要用本機伺服器開啟（直接開檔案無法 fetch）：

```bash
cd models && python3 -m http.server 8000
```

然後開 http://localhost:8000/test.html 。
