// ████████████████████████████████████████████████████████████
// src/core/assets.js — GLB 載入（GLTFLoader 包裝、快取、Promise）
//   路徑一律相對於「呼叫端提供的 base」，預設是網站根目錄（index.html 所在處）。
//   同一路徑只會下載一次；每次 load 回傳的是快取 gltf 的 scene 複本（SkeletonUtils.clone，骨架可獨立）。
//   材質替換不在這裡做：拿到 scene 後交給 materials.fromGLTF()。
// ████████████████████████████████████████████████████████████
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export function createAssets({ base } = {}) {
  // base 預設為此檔往上兩層（src/core → 網站根目錄），不受頁面所在資料夾影響
  const root = base ?? new URL('../../', import.meta.url).href;
  const loader = new GLTFLoader();
  const cache = new Map();
  const resolve = path => new URL(path, root).href;
  return {
    root, resolve,
    /** 載入並快取 gltf（回傳原始 gltf，勿直接修改其 scene；需要獨立複本請用 instance）。 */
    loadGLTF(path) {
      const url = resolve(path);
      if (!cache.has(url)) cache.set(url, loader.loadAsync(url).catch(e => { cache.delete(url); throw e; }));
      return cache.get(url);
    },
    /** 回傳 { scene, animations }，scene 為可獨立操作的複本（含骨架）。 */
    async instance(path) {
      const g = await this.loadGLTF(path);
      return { scene: cloneSkinned(g.scene), animations: g.animations, gltf: g };
    },
    /** 從 ArrayBuffer 解析（例如內嵌 base64），不快取。 */
    parse(buffer) { return loader.parseAsync(buffer, ''); },
    dispose() { cache.clear(); },
  };
}
