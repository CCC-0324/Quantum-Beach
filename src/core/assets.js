// ═══════════════════════════════════════════════════════════════════════════
// src/core/assets.js — 資源載入（GLTFLoader 包裝、快取、Promise）
// ───────────────────────────────────────────────────────────────────────────
//   const assets = createAssets({ materials });
//   const crab = await assets.instantiate('assets/models/crab.glb');
//   scene.add(crab.scene);                       // 每次 instantiate 都是新的複本
//   const mixer = new AnimationMixer(crab.scene); // crab.animations 為共用的 AnimationClip
//
// ‧ 路徑一律相對於「專案根目錄」（index.html 所在處），不論頁面在哪個資料夾，
//   所以 GitHub Pages 子路徑也能用。
// ‧ 同一路徑只下載、解析一次；GLB 內的材質在第一次載入時依「材質名稱」
//   由 materials.fromGLTF() 換成 toon 材質（見 materials.js 命名約定），
//   之後所有複本共用 geometry 與 material。
// ‧ 複本用 SkeletonUtils.clone，SkinnedMesh 的骨架會正確複製。
// ═══════════════════════════════════════════════════════════════════════════
import { TextureLoader, SRGBColorSpace } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/** 專案根目錄（本檔位於 src/core/） */
export const PROJECT_ROOT = new URL('../../', import.meta.url);

/** 專案根目錄相對路徑 → 絕對 URL */
export function assetUrl(path) {
  return new URL(path.replace(/^\/+/, ''), PROJECT_ROOT).href;
}

/**
 * @param {{ materials?: any, onProgress?: (url:string, loaded:number, total:number) => void }} [opts]
 */
export function createAssets(opts = {}) {
  const gltfLoader = new GLTFLoader();
  const texLoader = new TextureLoader();
  /** @type {Map<string, Promise<any>>} */
  const gltfCache = new Map();
  /** @type {Map<string, Promise<any>>} */
  const texCache = new Map();

  const assets = {
    materials: opts.materials ?? null,

    url: assetUrl,

    /**
     * 載入 GLB/GLTF（快取）。回傳的 gltf 是共用原件，請勿直接加入場景；
     * 要放進場景請用 instantiate()。
     */
    loadGLTF(path) {
      const url = assetUrl(path);
      let p = gltfCache.get(url);
      if (!p) {
        p = gltfLoader.loadAsync(url, (e) => opts.onProgress?.(url, e.loaded, e.total))
          .then((gltf) => {
            if (assets.materials?.fromGLTF) assets.materials.fromGLTF(gltf.scene);
            gltf.scene.traverse((o) => {
              if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
            });
            return gltf;
          })
          .catch((err) => {
            gltfCache.delete(url); // 允許重試
            throw new Error(`[assets] 載入失敗 ${path}: ${err?.message ?? err}`);
          });
        gltfCache.set(url, p);
      }
      return p;
    },

    /**
     * 取得模型的新複本。
     * @returns {Promise<{ scene: import('three').Object3D, animations: import('three').AnimationClip[], gltf: any }>}
     */
    async instantiate(path) {
      const gltf = await assets.loadGLTF(path);
      return { scene: SkeletonUtils.clone(gltf.scene), animations: gltf.animations, gltf };
    },

    /** 載入貼圖（快取）。顏色貼圖預設 sRGB。 */
    loadTexture(path, { srgb = true } = {}) {
      const url = assetUrl(path);
      const key = url + (srgb ? '|srgb' : '|linear');
      let p = texCache.get(key);
      if (!p) {
        p = texLoader.loadAsync(url).then((t) => {
          if (srgb) t.colorSpace = SRGBColorSpace;
          return t;
        });
        texCache.set(key, p);
      }
      return p;
    },

    /** 預先載入多個 GLB */
    preload(paths) { return Promise.all(paths.map((p) => assets.loadGLTF(p))); },

    /** 釋放所有快取的 geometry 與貼圖（材質由 materials.js 擁有，不在這裡釋放） */
    async dispose() {
      for (const p of gltfCache.values()) {
        try {
          const gltf = await p;
          gltf.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        } catch { /* 載入失敗者略過 */ }
      }
      for (const p of texCache.values()) {
        try { (await p).dispose(); } catch { /* ignore */ }
      }
      gltfCache.clear();
      texCache.clear();
    },
  };
  return assets;
}
