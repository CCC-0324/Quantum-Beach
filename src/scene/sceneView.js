// ═══════════════════════════════════════════════════════════════════════════
// src/scene/sceneView.js — M2 場景 View：地形 + 水 + 沙地閃光 + 雨 + 漩渦 + 高亮 + 翻轉過場
// ───────────────────────────────────────────────────────────────────────────
//   const scene = createSceneView(ctx);
//   ctx.addView(scene, () => state);       // 或自己每幀 scene.sync(state, dtMs, nowMs)
//   scene.buildMap(MAP, seed);             // 換地圖（舊 geometry 全部 dispose）
//   scene.setQuantum(true);                // 量子配色（水格變平地、無水效果）
//   await scene.playFlip(true, () => …);   // 翻轉過場；onMidpoint 在翻到 90° 時呼叫
//   scene.setRain(0.6);                    // 雨量 0..1
//   scene.setHover(gx, gy, 'normal'|'throw'); scene.setHint('basket'|'net'|'sandcastle', gx, gy | null)
// state 契約見 docs/modules/m2-scene.md；setter 與 state 擇一使用：state 中「有出現」的欄位
// 每幀覆蓋 setter 的值，沒出現的欄位沿用 setter。ctx.world.quantum 改變時視同 setQuantum()。
// View 不修改 state，也不寫入 ctx.world。
//
// 節點結構（根節點保持在原點、不旋轉；harness 轉盤模式會設定根節點的 rotation.y）：
//   object3d
//    ├─ flipPivot（位於 (0, BASE_Y, 0)，翻轉時繞螢幕水平軸 (1,0,−1)/√2 旋轉）
//    │   ├─ sideA（正面：q = uQuantum）地形×4、水、漩渦、沙地閃光、高亮
//    │   └─ sideBRot（繞同一軸轉 180°）
//    │       └─ sideB（背面：q = 1 − uQuantum）地形×4、水、漩渦 —— 與正面共用 geometry
//    └─ rain（世界座標，不隨翻轉）
//
// 翻轉時序（v1.1 § 22.7）：'out' 16 幀（267 ms，玩家淡出）→ 'flip' 54 幀（900 ms，角度
// 線性 0 → π，上方往後倒）→ 'in' 16 幀（267 ms，玩家淡入）。翻轉期間只畫地形（同 v1.1
// renderWorldFlip 只畫格子）：雨、閃光、高亮隱藏；其他部件請讀 state.worldFlip 或監聽
// 'scene:flip' 事件自行隱藏。v1.1 在翻到 90°（cosA < 0）時換成背面貼圖 → onMidpoint 也在
// t = 0.5 呼叫；翻完後 uQuantum 設為新世界、pivot 歸零（正面顯示新世界）。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Group, DataTexture, RGBAFormat, UnsignedByteType, LinearFilter, NearestFilter, ClampToEdgeWrapping,
  NoColorSpace, Vector3, Quaternion,
} from 'three/webgpu';
import { BASE_Y, COLS, ROWS } from '../core/units.js';
import { appliedColorOffsets, mapStats } from './mapgen.js';
import { buildFieldData, buildTileData, FIELD_W, FIELD_H } from './fields.js';
import { createTerrain } from './terrain.js';
import { createWater } from './water.js';
import { createSparkles } from './sparkle.js';
import { createRain } from './rain.js';
import { createWhirlpool } from './whirlpool.js';
import { createHighlight } from './highlight.js';

/** 翻轉時序（ms；v1.1 以 60 fps 幀數定義） */
export const FLIP_TIMING = Object.freeze({ outMs: 16 * 1000 / 60, flipMs: 54 * 1000 / 60, inMs: 16 * 1000 / 60 });
/** 翻轉軸：螢幕水平方向（world） */
export const FLIP_AXIS = new Vector3(1, 0, -1).normalize();

function sameMap(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let y = 0; y < a.length; y++) {
    const ra = a[y], rb = b[y];
    if (!ra || !rb || ra.length !== rb.length) return false;
    for (let x = 0; x < ra.length; x++) if (ra[x] !== rb[x]) return false;
  }
  return true;
}

function makeDataTexture(w, h, filter, name) {
  const t = new DataTexture(new Uint8Array(w * h * 4), w, h, RGBAFormat, UnsignedByteType);
  t.minFilter = filter;
  t.magFilter = filter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.colorSpace = NoColorSpace;
  t.flipY = false;
  t.name = name;
  t.needsUpdate = true;
  return t;
}

/**
 * @param {any} ctx ViewContext（需要 materials、world；events、quality 可選）
 */
export function createSceneView(ctx) {
  const mats = ctx.materials;
  const U = mats.uniforms;
  const events = ctx.events;

  // ── 共用資料貼圖（換地圖時就地更新，不重建）──
  const fieldTex = makeDataTexture(FIELD_W, FIELD_H, LinearFilter, 'M2-field');
  const tileTex = makeDataTexture(COLS, ROWS, NearestFilter, 'M2-tiles');
  const shared = { fieldTex, tileTex };

  // ── 節點 ──
  const object3d = new Group();
  object3d.name = 'M2-SceneView';
  const flipPivot = new Group();
  flipPivot.name = 'M2-flipPivot';
  flipPivot.position.set(0, BASE_Y, 0);
  const sideA = new Group();
  sideA.name = 'M2-sideA';
  sideA.position.set(0, -BASE_Y, 0);
  const sideBRot = new Group();
  sideBRot.name = 'M2-sideB-rot';
  sideBRot.quaternion.setFromAxisAngle(FLIP_AXIS, Math.PI);
  const sideB = new Group();
  sideB.name = 'M2-sideB';
  sideB.position.set(0, -BASE_Y, 0);
  sideBRot.add(sideB);
  flipPivot.add(sideA, sideBRot);
  object3d.add(flipPivot);

  // ── 子系統 ──
  const terrain = createTerrain(ctx, shared);
  for (const m of Object.values(terrain.meshes.A)) sideA.add(m);
  for (const m of Object.values(terrain.meshes.B)) sideB.add(m);
  const water = createWater(ctx, shared);
  sideA.add(water.meshes.A);
  sideB.add(water.meshes.B);
  const whirlpool = createWhirlpool(ctx);
  sideA.add(whirlpool.meshes.A);
  sideB.add(whirlpool.meshes.B);
  const sparkles = createSparkles(ctx);
  sideA.add(sparkles.mesh);
  const highlight = createHighlight(ctx);
  sideA.add(highlight.brackets, highlight.arrows);
  const rain = createRain(ctx, shared);
  object3d.add(rain.streaks, rain.splashes);

  // ── 狀態 ──
  let map = null;
  let seed = 0;
  let builtWorldVersion = -1;
  let builtStateMap = null;
  let warmFrames = 0;          // 換地圖後幾幀讓背面也畫一次（預先編譯 shader）
  let quantum = false;         // 目前顯示的世界（翻轉中 = 翻轉前的世界）
  let manualQuantum = false;
  let lastWorldQuantum = ctx.world ? ctx.world.quantum : undefined;
  let lastNow = 0;
  let lastFlipPhase = null;
  let midFired = false;
  /** 內部翻轉時間軸：{ toQuantum, startMs, onMidpoint, resolve } */
  let flipAnim = null;
  const info = { triangles: 0, vertices: 0, grains: 0, stats: null, buildMs: 0 };

  const tileAt = (gx, gy) => {
    if (!map || gx < 0 || gy < 0 || gy >= map.length || gx >= map[0].length) return -2;
    return map[gy][gx];
  };
  highlight.setTileAt(tileAt);

  function buildMap(newMap, newSeed = 0) {
    const t0 = performance.now();
    map = newMap.map((r) => r.slice());
    seed = newSeed >>> 0;
    const offsets = appliedColorOffsets(map, seed);
    terrain.build(map, offsets);
    water.build(map);
    info.grains = sparkles.build(map, seed);
    buildFieldData(map, fieldTex.image.data);
    fieldTex.needsUpdate = true;
    buildTileData(map, tileTex.image.data);
    tileTex.needsUpdate = true;
    highlight.setTileAt(tileAt);
    const st = terrain.stats();
    info.triangles = st.triangles;
    info.vertices = st.vertices;
    info.stats = mapStats(map);
    info.buildMs = performance.now() - t0;
    warmFrames = 3;
    // 與 ctx.world 的地圖相同 → 記下版本，sync 時不必再重建
    if (ctx.world?.map && sameMap(ctx.world.map, map)) builtWorldVersion = ctx.world.version;
    // 漩渦格若已不是深海就清掉
    const wp = whirlpool.current;
    if (wp && tileAt(wp.gx, wp.gy) !== -1) whirlpool.set(null, lastNow);
    return info;
  }

  function setQuantum(q) {
    manualQuantum = !!q;
  }

  function playFlip(toQuantum, onMidpoint) {
    if (flipAnim) flipAnim.resolve(false);
    return new Promise((resolve) => {
      flipAnim = { toQuantum: !!toQuantum, startMs: null, onMidpoint, resolve };
    });
  }

  /** 由內部時間軸產生 v1.1 形式的 worldFlip 狀態 */
  function internalFlipState(nowMs) {
    if (!flipAnim) return null;
    if (flipAnim.startMs === null) flipAnim.startMs = nowMs;
    const e = nowMs - flipAnim.startMs;
    const { outMs, flipMs, inMs } = FLIP_TIMING;
    if (e < outMs) return { phase: 'out', t: e / outMs, toQuantum: flipAnim.toQuantum };
    if (e < outMs + flipMs) return { phase: 'flip', t: (e - outMs) / flipMs, toQuantum: flipAnim.toQuantum };
    if (e < outMs + flipMs + inMs) return { phase: 'in', t: (e - outMs - flipMs) / inMs, toQuantum: flipAnim.toQuantum };
    return { phase: 'done', t: 1, toQuantum: flipAnim.toQuantum };
  }

  const _q = new Quaternion();

  function sync(state = {}, dtMs = 16, nowMs = performance.now()) {
    lastNow = nowMs;
    state = state || {};

    // ── 地圖：state.MAP / state.map 優先，否則跟著 ctx.world ──
    const sMap = state.MAP ?? state.map;
    if (sMap && sMap !== builtStateMap) {
      builtStateMap = sMap;
      buildMap(sMap, state.mapSeed ?? state.seed ?? seed);
    } else if (!sMap && ctx.world && ctx.world.version !== builtWorldVersion) {
      builtWorldVersion = ctx.world.version;
      // world.setQuantum 也會讓 version +1：地圖沒變就不重建
      if (!map || !sameMap(ctx.world.map, map)) buildMap(ctx.world.map, state.mapSeed ?? ctx.world.seed ?? seed);
    }

    // ── 世界（量子）與翻轉 ──
    // ctx.world.quantum 改變時跟著切換（與 setQuantum() 以「最後一次變更」為準）
    if (ctx.world && ctx.world.quantum !== lastWorldQuantum) {
      lastWorldQuantum = ctx.world.quantum;
      manualQuantum = !!lastWorldQuantum;
    }
    let wantQuantum = manualQuantum;
    if (state.isQuantumMap !== undefined) wantQuantum = !!state.isQuantumMap;
    else if (state.quantum !== undefined) wantQuantum = !!state.quantum;

    let wf = internalFlipState(nowMs);
    if (wf && wf.phase === 'done') {
      const anim = flipAnim;
      flipAnim = null;
      if (!midFired) { midFired = true; anim.onMidpoint?.(); events?.emit('scene:flip-mid', { toQuantum: anim.toQuantum }); }
      manualQuantum = anim.toQuantum;
      if (state.isQuantumMap === undefined && state.quantum === undefined) wantQuantum = anim.toQuantum;
      anim.resolve(true);
      wf = null;
    }
    if (!wf && state.worldFlip) wf = state.worldFlip;

    let angle = 0, dip = 1;
    let flipping = false;     // 'flip' 階段（兩面都要畫）
    let warmB = warmFrames > 0;
    if (wf) {
      if (wf.phase === 'out') {
        quantum = !wf.toQuantum;           // 還在舊世界
        warmB = true;
      } else if (wf.phase === 'flip') {
        quantum = !wf.toQuantum;
        flipping = true;
        const t = Math.min(1, Math.max(0, wf.t));
        angle = -t * Math.PI;               // 負角度：畫面上方往後倒（v1.1）
        dip = 1 - 0.1 * Math.sin(Math.PI * t);
        if (t >= 0.5 && !midFired) {
          midFired = true;
          flipAnim?.onMidpoint?.();
          events?.emit('scene:flip-mid', { toQuantum: wf.toQuantum });
        }
      } else {
        quantum = !!wf.toQuantum;           // 'in'：新世界
      }
      if (wf.phase !== lastFlipPhase) {
        events?.emit('scene:flip', { phase: wf.phase, toQuantum: wf.toQuantum });
        if (wf.phase === 'out') midFired = false;
      }
      lastFlipPhase = wf.phase;
    } else {
      if (lastFlipPhase) events?.emit('scene:flip', { phase: 'end' });
      lastFlipPhase = null;
      midFired = false;
      quantum = wantQuantum;
    }

    const qv = quantum ? 1 : 0;
    if (typeof mats.setQuantum === 'function') mats.setQuantum(qv); else U.uQuantum.value = qv;

    flipPivot.quaternion.copy(_q.setFromAxisAngle(FLIP_AXIS, angle));
    flipPivot.scale.setScalar(dip);
    // 背面：翻轉中正常大小；預熱時縮成一點（畫但看不到 → 先編譯 pipeline）
    sideBRot.visible = flipping || warmB;
    sideB.scale.setScalar(flipping ? 1 : 1e-4);
    if (warmFrames > 0) warmFrames--;

    // ── 水 / 漩渦 ──
    water.update(qv, flipping || warmB);
    const wpState = state.deepSeaWhirlpool !== undefined ? state.deepSeaWhirlpool : (state.whirlpool !== undefined ? state.whirlpool : undefined);
    if (wpState !== undefined) whirlpool.set(wpState, nowMs);
    whirlpool.update(nowMs, flipping || warmB);

    // ── 沙地閃光、高亮（翻轉期間隱藏）──
    const calm = !wf || wf.phase === 'in' || wf.phase === 'done';
    sparkles.mesh.visible = calm && info.grains > 0;
    if (state.hoverTile !== undefined) {
      const h = state.hoverTile;
      const mode = state.throwMode ? 'throw' : 'normal';
      if (h && h.gx >= 0) highlight.setHover(h.gx, h.gy, h.mode ?? mode); else highlight.setHover(null);
    }
    if (state.hints !== undefined) {
      const hs = state.hints || {};
      for (const k of ['basket', 'net', 'sandcastle']) {
        const v = hs[k] ?? hs[{ basket: 'green', net: 'blue', sandcastle: 'white' }[k]];
        highlight.setHint(k, v ? v.gx : null, v ? v.gy : null);
      }
    }
    highlight.update(nowMs, calm);

    // ── 雨（量子世界沒有雨；翻轉期間不畫）──
    if (state.rain !== undefined) rain.set(typeof state.rain === 'number' ? state.rain : (state.rain ? state.rain.intensity ?? 1 : 0));
    rain.update(dtMs, !quantum && !wf);
    if (wf && wf.phase !== 'in') { rain.streaks.visible = false; rain.splashes.visible = false; }
  }

  // 初次：若 world 已有地圖就先建好（harness 的 setup 階段就能看到）
  if (ctx.world?.map) { builtWorldVersion = ctx.world.version; buildMap(ctx.world.map, ctx.world.seed ?? 0); }

  return {
    object3d,
    sync,
    buildMap,
    setQuantum,
    playFlip,
    setRain: (i) => rain.set(i),
    setHover: (gx, gy, mode = 'normal') => highlight.setHover(gx, gy, mode),
    setHint: (type, gx, gy) => highlight.setHint(type, gx, gy),
    setWhirlpool: (gx, gy) => whirlpool.set(gx == null || gx < 0 ? null : { gx, gy }, lastNow),
    /** 唯讀資訊（測試台顯示用） */
    get info() { return { ...info, quantum, flipping: !!flipAnim, rain: rain.intensity, rainAlpha: rain.alpha }; },
    get map() { return map; },
    get seed() { return seed; },
    /** 內部節點（除錯 / 其他部件的測試台用） */
    parts: { terrain, water, sparkles, rain, whirlpool, highlight, flipPivot, sideA, sideB, fieldTex, tileTex },
    dispose() {
      if (flipAnim) { flipAnim.resolve(false); flipAnim = null; }
      terrain.dispose();
      water.dispose();
      whirlpool.dispose();
      sparkles.dispose();
      highlight.dispose();
      rain.dispose();
      fieldTex.dispose();
      tileTex.dispose();
      object3d.removeFromParent();
    },
  };
}
