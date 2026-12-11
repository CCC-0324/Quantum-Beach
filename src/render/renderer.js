// ████████████████████████████████████████████████████████████
// src/render/renderer.js — WebGPURenderer 初始化
//   瀏覽器不支援 WebGPU 時 three.js 自動退回 WebGL2；網址 ?webgl=1（或 ?webgl）強制 WebGL2。
//   色調：Neutral tone mapping、sRGB 輸出（原型定案；提示詞寫 AgX，見 ARCHITECTURE 差異表）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';

export function wantsWebGL(search = location.search) {
  const p = new URLSearchParams(search);
  return p.has('webgl') && p.get('webgl') !== '0';
}

/**
 * @param {{ quality, container?: HTMLElement, forceWebGL?: boolean, onResize?: Function }} opts
 * @returns {Promise<{ renderer: THREE.WebGPURenderer, backend: 'WebGPU'|'WebGL2', setQuality(q), dispose() }>}
 */
export async function createRenderer({ quality, container = document.body, forceWebGL = wantsWebGL(), onResize } = {}) {
  const renderer = new THREE.WebGPURenderer({ antialias: quality.antialias, forceWebGL });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatioMax));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;        // WebGPU 版的 PCF 已是柔和陰影
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.prepend(renderer.domElement);
  await renderer.init();
  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  const handlers = new Set(onResize ? [onResize] : []);
  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    for (const h of handlers) h(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  return {
    renderer, backend,
    onResize(fn) { handlers.add(fn); return () => handlers.delete(fn); },
    setQuality(q) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatioMax));
      renderer.shadowMap.enabled = q.shadows;
      resize();
    },
    dispose() { window.removeEventListener('resize', resize); renderer.setAnimationLoop(null); renderer.dispose(); },
  };
}
