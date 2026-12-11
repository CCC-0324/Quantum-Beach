// ═══════════════════════════════════════════════════════════════════════════
// src/render/renderer.js — WebGPURenderer 初始化
// ───────────────────────────────────────────────────────────────────────────
// ‧ three/webgpu 的 WebGPURenderer：瀏覽器支援 WebGPU 時用 WebGPU，否則自動退回 WebGL2。
// ‧ URL 參數 ?webgl=1 強制走 WebGL2 後端（截圖工具與舊裝置測試用）。
// ‧ AgX tone mapping、sRGB 輸出（tone mapping 與色彩轉換在後製管線最後套用）。
// ‧ 視窗 resize：自動調整畫布與 pixelRatio，並通知 onResize 監聽者。
// ═══════════════════════════════════════════════════════════════════════════
import { WebGPURenderer, AgXToneMapping, SRGBColorSpace, PCFShadowMap } from 'three/webgpu';

/**
 * @param {{ container?: HTMLElement, canvas?: HTMLCanvasElement, quality: any, forceWebGL?: boolean }} opts
 */
export async function createRenderer(opts) {
  const params = new URLSearchParams(location.search);
  const forceWebGL = opts.forceWebGL ?? (params.get('webgl') === '1');
  const container = opts.container ?? document.body;
  const quality = opts.quality;

  const renderer = new WebGPURenderer({
    canvas: opts.canvas,
    antialias: false, // MSAA 由場景 pass 控制（見 post.js）
    alpha: false,
    forceWebGL,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = !!quality.settings.shadows;
  renderer.shadowMap.type = PCFShadowMap; // r187 的 WebGPURenderer 已移除 PCFSoft；柔和度由 shadow.radius 控制
  renderer.setClearColor(0x000000, 1);

  await renderer.init();

  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  if (!canvas.parentElement) container.appendChild(canvas);

  const listeners = new Set();
  const state = { width: 1, height: 1 };

  function resize() {
    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    state.width = w; state.height = h;
    renderer.setPixelRatio(quality.pixelRatio());
    renderer.setSize(w, h, false);
    for (const fn of listeners) fn(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  const backend = renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2';

  return {
    renderer,
    canvas,
    /** 'webgpu' | 'webgl2' */
    backend,
    get width() { return state.width; },
    get height() { return state.height; },
    /** 註冊 resize 監聽（立即以目前尺寸呼叫一次）；回傳取消函式 */
    onResize(fn) { listeners.add(fn); fn(state.width, state.height); return () => listeners.delete(fn); },
    resize,
    /** 品質改變時呼叫 */
    applyQuality() {
      renderer.shadowMap.enabled = !!quality.settings.shadows;
      resize();
    },
    dispose() {
      window.removeEventListener('resize', resize);
      listeners.clear();
      renderer.dispose();
    },
  };
}
