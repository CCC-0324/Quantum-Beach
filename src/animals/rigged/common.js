// M7a 骨架動物 — 共用工具：ctx 解析、GLB 載入快取、toon 化＋描邊、動作控制（crossfade）、平滑、地面陰影。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const DEFAULT_ASSET_BASE = new URL('../../../assets/models/', import.meta.url).href;

/** 與 tools/blender/animal_kit.py 的 TOON_BANDS 相同的三階明暗。 */
export const TOON_STEPS = [0.6, 0.82, 1.0];
export const OUTLINE_COLOR = 0x2b2420;

/**
 * 解析 ctx（由 M0/主程式提供；缺的欄位用預設值，測試台可直接傳 { scene }）。
 *   scene        THREE.Object3D   動物加入的父節點（必要）
 *   assetBase    string           GLB 目錄（預設 assets/models/）
 *   gridToWorld  (gx, gy, out?) => Vector3   v1.1 格座標 → 世界座標（預設 x=gx、z=gy、y=0）
 *   groundHeight (gx, gy) => number          地表高度（預設 0）
 *   waterLevel   number                       水面高度（預設 0）
 *   loader       GLTFLoader                   可共用主程式的 loader
 *   toon         { gradientMap?, outline?: bool, outlineColor?, makeMaterial?(srcMat, mesh) }
 *   castShadow   bool                          動物是否投射 shadow map（預設 false：用 blob 陰影，貼近 v1.1）
 */
export function resolveCtx(ctx = {}) {
  if (ctx.__m7aResolved) return ctx;
  const toon = { outline: true, outlineColor: OUTLINE_COLOR, ...(ctx.toon || {}) };
  if (!toon.gradientMap) toon.gradientMap = toonGradient();
  return {
    ...ctx,
    __m7aResolved: true,
    scene: ctx.scene,
    assetBase: ctx.assetBase || DEFAULT_ASSET_BASE,
    gridToWorld: ctx.gridToWorld || ((gx, gy, out = new THREE.Vector3()) => out.set(gx, 0, gy)),
    groundHeight: ctx.groundHeight || (() => 0),
    waterLevel: ctx.waterLevel ?? 0,
    loader: ctx.loader || sharedLoader(),
    toon,
    castShadow: !!ctx.castShadow,
  };
}

let _loader = null;
function sharedLoader() {
  if (!_loader) _loader = new GLTFLoader();
  return _loader;
}

const _gltfCache = new Map();
/** 同一 URL 只下載／解析一次；各實例用 instantiate() 複製。 */
export function loadGLTF(c, file) {
  const url = new URL(file, c.assetBase.endsWith('/') ? c.assetBase : c.assetBase + '/').href;
  if (!_gltfCache.has(url)) {
    _gltfCache.set(url, new Promise((resolve, reject) => c.loader.load(url, resolve, undefined, reject)));
  }
  return _gltfCache.get(url);
}

/** 複製一份可獨立播放動作的模型（共用 geometry 與轉換後的材質）。 */
export function instantiate(c, gltf, { outlineWidth = 0.004 } = {}) {
  if (!gltf.userData.m7aToonified) {
    toonify(gltf.scene, c, outlineWidth);
    gltf.userData.m7aToonified = true;
  }
  const model = cloneSkinned(gltf.scene);
  // SkeletonUtils.clone 會把描邊 mesh 也複製，但需重新綁到新骨架（clone 已處理 skeleton 對應）
  model.traverse((o) => {
    if (o.isSkinnedMesh) o.frustumCulled = false;
  });
  return model;
}

// ── toon 材質與描邊 ─────────────────────────────────────────
let _gradient = null;
export function toonGradient() {
  if (_gradient) return _gradient;
  const data = new Uint8Array(TOON_STEPS.map((v) => Math.round(v * 255)));
  _gradient = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  _gradient.minFilter = _gradient.magFilter = THREE.NearestFilter;
  _gradient.generateMipmaps = false;
  _gradient.needsUpdate = true;
  return _gradient;
}

const _toonCache = new WeakMap();
function toonFor(src, c, mesh) {
  if (c.toon.makeMaterial) return c.toon.makeMaterial(src, mesh);
  let m = _toonCache.get(src);
  if (!m) {
    m = new THREE.MeshToonMaterial({
      color: src.color ? src.color.clone() : new THREE.Color(1, 1, 1),
      vertexColors: !!mesh.geometry.attributes.color,
      gradientMap: c.toon.gradientMap,
    });
    m.name = (src.name || 'M_Animal') + '_Toon';
    _toonCache.set(src, m);
  }
  return m;
}

/** 反殼描邊（背面、沿蒙皮後法線外推，物件空間寬度）。 */
export function makeOutlineMaterial(color = OUTLINE_COLOR, width = 0.004) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.name = 'M_Outline';
  m.userData.uOutline = { value: width };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uOutline = m.userData.uOutline;
    sh.vertexShader = 'uniform float uOutline;\n' + sh.vertexShader.replace(
      '#include <skinning_vertex>',
      '#include <skinning_vertex>\n#if defined( USE_SKINNING ) || defined( USE_ENVMAP )\n  transformed += normalize( objectNormal ) * uOutline;\n#endif',
    );
  };
  m.customProgramCacheKey = () => 'm7a-outline';
  return m;
}

export function toonify(root, c, outlineWidth = 0.004) {
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const olMat = c.toon.outline ? makeOutlineMaterial(c.toon.outlineColor, outlineWidth) : null;
  for (const o of meshes) {
    o.material = toonFor(o.material, c, o);
    o.castShadow = c.castShadow;
    o.receiveShadow = false;
    o.frustumCulled = false;
    if (olMat && o.isSkinnedMesh) {
      const ol = new THREE.SkinnedMesh(o.geometry, olMat);
      ol.name = o.name + '_Outline';
      ol.frustumCulled = false;
      ol.castShadow = false;
      // 掛在原 mesh 底下：visible 跟著原 mesh（食人蟹切換 mesh 時描邊一起切換）
      o.add(ol);
      ol.bind(o.skeleton, o.bindMatrix);
    }
  }
}

/** 設定所有描邊寬度（測試台 GUI 用）。 */
export function setOutline(root, { visible, width } = {}) {
  root.traverse((o) => {
    if (o.isSkinnedMesh && o.material && o.material.name === 'M_Outline') {
      if (visible !== undefined) o.visible = visible;
      if (width !== undefined) o.material.userData.uOutline.value = width;
    }
  });
}

// ── 動作控制 ────────────────────────────────────────────────
/**
 * AnimController：一個 AnimationMixer＋具名 action，play() 以 crossfade 切換。
 *   oneShots：只播一次並停在最後一格的動作名稱。
 */
export class AnimController {
  constructor(root, clips, { oneShots = [] } = {}) {
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    for (const clip of clips) {
      const a = this.mixer.clipAction(clip);
      if (oneShots.includes(clip.name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions[clip.name] = a;
    }
    this.current = null;
    this.currentName = null;
  }

  has(name) { return !!this.actions[name]; }

  /** 切到 name（已在播且未要求 restart → 只更新 timeScale）。 */
  play(name, { fade = 0.25, timeScale = 1, restart = false } = {}) {
    const next = this.actions[name];
    if (!next) return null;
    if (next === this.current && !restart) {
      next.paused = false;
      next.timeScale = timeScale;
      return next;
    }
    const prev = this.current;
    next.reset();
    next.enabled = true;
    next.paused = false;
    next.timeScale = timeScale;
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next) {
      if (fade > 0) next.crossFadeFrom(prev, fade, false);
      else prev.stop();
    } else if (prev === next && fade > 0) {
      next.fadeIn(fade);
    }
    this.current = next;
    this.currentName = name;
    return next;
  }

  /** 以 0..1 直接指定動作時間（暫停播放；用於兔子 hopT 同步、螃蟹探頭停格）。 */
  scrub(name, t01, { fade = 0.12 } = {}) {
    const a = this.play(name, { fade });
    if (!a) return null;
    a.paused = true;
    a.time = THREE.MathUtils.clamp(t01, 0, 1) * a.getClip().duration;
    return a;
  }

  /** 目前動作進度 0..1。 */
  progress() {
    const a = this.current;
    if (!a) return 0;
    return a.time / a.getClip().duration;
  }

  /** one-shot 是否播完。 */
  finished() {
    const a = this.current;
    return !!a && a.loop === THREE.LoopOnce && a.time >= a.getClip().duration - 1e-3;
  }

  update(dt) { this.mixer.update(dt); }

  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.mixer.getRoot()); }
}

// ── 平滑與角度 ──────────────────────────────────────────────
export function damp(a, b, lambda, dt) { return a + (b - a) * (1 - Math.exp(-lambda * dt)); }

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function dampAngle(a, b, lambda, dt) { return a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt)); }

/** 平滑跟隨目標位置；距離過大（瞬移／換圖）直接跳過去。 */
export function followPos(cur, target, lambda, dt, snapDist = 3) {
  if (cur.distanceToSquared(target) > snapDist * snapDist) cur.copy(target);
  else cur.lerp(target, 1 - Math.exp(-lambda * dt));
  return cur;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
/**
 * v1.1 的格座標角度（atan2(dgy, dgx)）→ three.js 的 yaw（模型正面 +Z）。
 * 透過 gridToWorld 計算，所以 ctx 的座標對應如何定義都成立。
 */
export function gridAngleToYaw(c, gx, gy, angle) {
  c.gridToWorld(gx, gy, _a);
  c.gridToWorld(gx + Math.cos(angle), gy + Math.sin(angle), _b);
  return Math.atan2(_b.x - _a.x, _b.z - _a.z);
}

/** 格座標位移 (dgx, dgy) → yaw；位移太小回傳 null。 */
export function gridDeltaToYaw(c, gx, gy, dgx, dgy) {
  if (Math.abs(dgx) + Math.abs(dgy) < 1e-5) return null;
  return gridAngleToYaw(c, gx, gy, Math.atan2(dgy, dgx));
}

export function worldAt(c, gx, gy, out = new THREE.Vector3()) {
  c.gridToWorld(gx, gy, out);
  return out;
}

// ── 地面 blob 陰影 ──────────────────────────────────────────
let _blobTex = null;
function blobTexture() {
  if (_blobTex) return _blobTex;
  const s = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.75)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  _blobTex = new THREE.CanvasTexture(cv);
  return _blobTex;
}

const _blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
export function makeBlobShadow(radius = 0.2, opacity = 0.3) {
  const m = new THREE.Mesh(_blobGeo, new THREE.MeshBasicMaterial({
    map: blobTexture(), color: 0x000000, transparent: true, opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  m.name = 'BlobShadow';
  m.scale.setScalar(radius * 2);
  m.renderOrder = 1;
  m.userData.baseRadius = radius;
  return m;
}

export function setBlob(blob, x, y, z, scale = 1, opacity = 0.3) {
  blob.position.set(x, y + 0.006, z);
  blob.scale.setScalar(blob.userData.baseRadius * 2 * scale);
  blob.material.opacity = opacity;
  blob.visible = opacity > 0.003;
}
