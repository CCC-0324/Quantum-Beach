// M10 UI — 3D 物品預覽圖（離屏渲染 → 圖片快取）
// 用遊戲的 3D 模型（M6a）在離屏場景中以微縮模型的角度拍一張小圖，轉成圖片網址快取起來，
// 給背包格使用。本檔不 import three：由呼叫端注入 THREE，UI 核心因此不依賴 three.js，
// 也不假設專案用 import map 或打包工具。
//
// 用法：
//   const icons = createModelIconRenderer({ THREE, getModel: (type) => m6a.createItem(type) });
//   ui.setIconProvider(icons.provider);
//
// getModel(type) 回傳 THREE.Object3D（或其 Promise）；回傳 null 表示此物品沒有模型（保留 SVG 佔位圖）。
// 若回傳的物件已掛在其他場景（有 parent），這裡會 clone 一份，不會把它從原場景搬走。
// 本模組不會 dispose 模型的 geometry / material（它們可能與遊戲共用）。

/**
 * @param {object} opts
 * @param {typeof import('three')} opts.THREE
 * @param {(type: string) => any} opts.getModel
 * @param {number} [opts.size=96]          輸出圖片邊長（px）。背包格顯示約 38 CSS px，96 足夠 2.5x 螢幕。
 * @param {number} [opts.supersample=2]    超取樣倍率（先畫大再縮小，邊緣平滑）
 * @param {object} [opts.renderer]         共用遊戲的 WebGLRenderer（不另開 WebGL context）；省略則自建一個並在閒置後釋放
 * @param {number} [opts.elevationDeg=32]  相機仰角（微縮模型俯角）
 * @param {number} [opts.azimuthDeg=38]    相機方位角
 * @param {number} [opts.fovDeg=24]        小視角 → 接近等角的微縮感
 * @param {number} [opts.padding=1.12]     取景留白
 * @param {boolean} [opts.contactShadow=true] 在模型底部畫柔和接觸陰影
 * @param {number} [opts.idleDisposeMs=4000] 自建 renderer 閒置多久後釋放
 */
export function createModelIconRenderer({
  THREE,
  getModel,
  size = 96,
  supersample = 2,
  renderer: sharedRenderer = null,
  elevationDeg = 32,
  azimuthDeg = 38,
  fovDeg = 24,
  padding = 1.12,
  contactShadow = true,
  idleDisposeMs = 4000,
} = {}) {
  if (!THREE) throw new TypeError('createModelIconRenderer: 需要傳入 THREE');
  if (typeof getModel !== 'function') throw new TypeError('createModelIconRenderer: 需要 getModel(type)');

  const px = Math.round(size * supersample);
  const cache = new Map();      // type → Promise<string | null>
  const objectUrls = new Set();
  let ownRenderer = null;
  let renderTarget = null;
  let idleTimer = 0;
  let queue = Promise.resolve();
  let disposed = false;

  // ── 拍攝用場景：冷色天光 + 暖色主光 + 冰藍輪廓光（與微縮海灘的光線一致） ──
  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xe4f2ff, 0xc9ad78, 1.25);
  const key = new THREE.DirectionalLight(0xfff0d8, 2.0);
  key.position.set(-3, 6, 4);
  const rim = new THREE.DirectionalLight(0x9fd8ff, 1.2);
  rim.position.set(4, 2.5, -5);
  scene.add(hemi, key, rim);
  const camera = new THREE.PerspectiveCamera(fovDeg, 1, 0.01, 100);
  const box = new THREE.Box3();
  const sphere = new THREE.Sphere();
  const tmp = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const target = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
  const halfFov = THREE.MathUtils.degToRad(fovDeg) / 2;

  function placeCamera(dist, r) {
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.near = Math.max(1e-4, dist - r * 2);
    camera.far = dist + r * 2;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** 投影 bbox 角點，回傳 NDC 範圍 */
  function projectedBounds(points) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      tmp.copy(p).project(camera);
      minX = Math.min(minX, tmp.x); maxX = Math.max(maxX, tmp.x);
      minY = Math.min(minY, tmp.y); maxY = Math.max(maxY, tmp.y);
    }
    return { minX, minY, maxX, maxY };
  }

  // 依模型的投影外框取景（細長物件也能填滿格子），再算出接觸陰影的位置與大小
  function frame(object) {
    box.setFromObject(object);
    if (box.isEmpty()) return null;
    box.getBoundingSphere(sphere);
    const r = Math.max(sphere.radius, 1e-4);
    const { min, max } = box;
    corners.forEach((c, i) => c.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
    const el = THREE.MathUtils.degToRad(elevationDeg);
    const az = THREE.MathUtils.degToRad(azimuthDeg);
    dir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    target.copy(sphere.center);
    let dist = r / Math.sin(halfFov); // 先用外接球保證整個模型入鏡
    for (let i = 0; i < 4; i++) {
      placeCamera(dist, r);
      const b = projectedBounds(corners);
      const extent = Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2;
      const halfH = dist * Math.tan(halfFov);
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(right, ((b.minX + b.maxX) / 2) * halfH).addScaledVector(up, ((b.minY + b.maxY) / 2) * halfH);
      dist *= Math.max(0.05, extent * padding);
    }
    placeCamera(dist, r);
    // 模型底面四角投影 → 陰影橢圓
    const bottom = projectedBounds(corners.filter((_, i) => !(i & 2)));
    const toPx = (x) => (x * 0.5 + 0.5) * size;
    tmp.set(sphere.center.x, min.y, sphere.center.z).project(camera);
    return {
      sx: toPx(tmp.x),
      sy: (1 - (tmp.y * 0.5 + 0.5)) * size,
      rx: Math.max(size * 0.18, Math.min(size * 0.46, ((bottom.maxX - bottom.minX) / 2) * (size / 2) * 0.85)),
    };
  }

  function ensureOwnRenderer() {
    if (!ownRenderer) {
      const canvas = document.createElement('canvas');
      ownRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
      ownRenderer.setPixelRatio(1);
      ownRenderer.outputColorSpace = THREE.SRGBColorSpace;
      ownRenderer.toneMapping = THREE.NoToneMapping;
      ownRenderer.setClearColor(0x000000, 0);
    }
    ownRenderer.setSize(px, px, false);
    return ownRenderer;
  }

  // 自建 renderer：直接畫在它自己的 canvas 上，同一個 task 內 drawImage 出來
  function renderWithOwn() {
    const r = ensureOwnRenderer();
    r.render(scene, camera);
    return r.domElement;
  }

  // 共用遊戲的 renderer：畫到 render target 再讀回像素，畫完還原所有狀態
  function renderWithShared() {
    const r = sharedRenderer;
    if (!renderTarget) {
      renderTarget = new THREE.WebGLRenderTarget(px, px);
      renderTarget.texture.colorSpace = THREE.SRGBColorSpace;
    }
    const prev = {
      target: r.getRenderTarget(),
      clearColor: r.getClearColor(new THREE.Color()),
      clearAlpha: r.getClearAlpha(),
      autoClear: r.autoClear,
      xr: r.xr ? r.xr.enabled : false,
      shadowAuto: r.shadowMap ? r.shadowMap.autoUpdate : false,
    };
    try {
      if (r.xr) r.xr.enabled = false;
      r.setRenderTarget(renderTarget);
      r.setClearColor(0x000000, 0);
      r.autoClear = true;
      r.clear(true, true, true);
      r.render(scene, camera);
      const pixels = new Uint8Array(px * px * 4);
      r.readRenderTargetPixels(renderTarget, 0, 0, px, px, pixels);
      // WebGL 的 y 軸朝上，翻轉成圖片座標
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = px;
      const ctx = canvas.getContext('2d');
      const image = ctx.createImageData(px, px);
      const row = px * 4;
      for (let y = 0; y < px; y++) {
        image.data.set(pixels.subarray((px - 1 - y) * row, (px - y) * row), y * row);
      }
      ctx.putImageData(image, 0, 0);
      return canvas;
    } finally {
      r.setRenderTarget(prev.target);
      r.setClearColor(prev.clearColor, prev.clearAlpha);
      r.autoClear = prev.autoClear;
      if (r.xr) r.xr.enabled = prev.xr;
      if (r.shadowMap) r.shadowMap.autoUpdate = prev.shadowAuto;
    }
  }

  function compose(source, shadow) {
    const out = document.createElement('canvas');
    out.width = out.height = size;
    const ctx = out.getContext('2d');
    if (contactShadow && shadow) {
      const ry = shadow.rx * 0.3;
      ctx.save();
      ctx.translate(shadow.sx, Math.min(size - ry - 1, shadow.sy + ry * 0.2));
      ctx.scale(1, ry / shadow.rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, shadow.rx);
      g.addColorStop(0, 'rgba(2, 16, 28, 0.42)');
      g.addColorStop(1, 'rgba(2, 16, 28, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, shadow.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, px, px, 0, 0, size, size);
    return out;
  }

  function toUrl(canvas) {
    return new Promise((resolve) => {
      if (typeof canvas.toBlob !== 'function') return resolve(canvas.toDataURL('image/png'));
      canvas.toBlob((blob) => {
        if (!blob) return resolve(canvas.toDataURL('image/png'));
        const url = URL.createObjectURL(blob);
        objectUrls.add(url);
        resolve(url);
      }, 'image/png');
    });
  }

  function scheduleIdleDispose() {
    if (sharedRenderer || !ownRenderer) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(releaseOwnRenderer, idleDisposeMs);
  }

  function releaseOwnRenderer() {
    clearTimeout(idleTimer);
    if (!ownRenderer) return;
    ownRenderer.dispose();
    ownRenderer.forceContextLoss();
    ownRenderer = null;
  }

  async function renderType(type) {
    let object = await getModel(type);
    if (!object || disposed) return null;
    if (object.parent) object = object.clone(true);
    scene.add(object);
    try {
      object.updateMatrixWorld(true);
      const shadow = frame(object);
      if (!shadow) return null;
      const source = sharedRenderer ? renderWithShared() : renderWithOwn();
      return await toUrl(compose(source, shadow));
    } finally {
      scene.remove(object);
      scheduleIdleDispose();
    }
  }

  const api = {
    /** type → Promise<圖片網址 | null>；同一 type 只渲染一次。 */
    get(type) {
      if (disposed) return Promise.resolve(null);
      let pending = cache.get(type);
      if (!pending) {
        // 逐一排隊渲染：共用同一個離屏場景，避免非同步交錯
        pending = queue.then(() => renderType(type));
        queue = pending.catch(() => {});
        pending = pending.catch((err) => {
          cache.delete(type);
          throw err;
        });
        cache.set(type, pending);
      }
      return pending;
    },
    /** 直接交給 ui.setIconProvider() 使用 */
    provider: (type) => api.get(type),
    /** 預先渲染一批物品（例如載入畫面時） */
    preload(types) {
      return Promise.all(types.map((t) => api.get(t).catch(() => null)));
    },
    /**
     * 清除快取（模型更新後重新產生）。舊圖片網址不會被撤銷，畫面上的圖示不受影響；
     * 之後請再呼叫一次 ui.setIconProvider(icons.provider) 讓背包重新取圖。
     */
    clear() {
      cache.clear();
    },
    /** 釋放所有資源（含已產生的圖片網址）。之後請先 ui.setIconProvider(null)。 */
    dispose() {
      disposed = true;
      cache.clear();
      for (const url of objectUrls) URL.revokeObjectURL(url);
      objectUrls.clear();
      releaseOwnRenderer();
      if (renderTarget) renderTarget.dispose();
      renderTarget = null;
    },
  };
  return api;
}
