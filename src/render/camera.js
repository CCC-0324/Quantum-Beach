// ████████████████████████████████████████████████████████████
// src/render/camera.js — 固定等角正交鏡頭（偏航 45°、俯角 30°，同 v1.1 的 2:1 菱形）
//   只能縮放、不能旋轉。預設縮放讓整張 20×18 地圖（含底座）剛好填滿畫面。
//   縮放範圍 0.8×–3.5×（原型定案）；放大超過 1× 時鏡頭平滑跟隨 setFollowTarget 給的位置，
//   放大到 2.2× 時完全以跟隨目標為中心。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { COLS, ROWS, BASE_Y, CAM_DIR } from '../core/units.js';

export const ZOOM_MIN = 0.8, ZOOM_MAX = 3.5;
const DIR = new THREE.Vector3(...CAM_DIR);
const DIST = 80;

export function createCamera({ mapExtent = { cols: COLS, rows: ROWS, yMin: BASE_Y - 0.25, yMax: 1.0 } } = {}) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 300);
  const center = new THREE.Vector3(0, 0.2, 0);     // 目前地圖中心（換地圖平移時會移動）
  const target = center.clone();                   // 鏡頭實際看向的點
  const followPos = new THREE.Vector3();
  let hasFollow = false, zoom = 1, zoomTarget = 1, follow = 0, instant = false;
  const _want = new THREE.Vector3();

  function place() {
    camera.position.copy(target).addScaledVector(DIR, DIST);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }
  function fit() {
    const saved = target.clone();
    target.copy(center); place();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const hx = mapExtent.cols / 2, hz = mapExtent.rows / 2;
    for (const x of [-hx, hx]) for (const z of [-hz, hz]) for (const y of [mapExtent.yMin, mapExtent.yMax]) {
      const v = new THREE.Vector3(x, y, z).add(new THREE.Vector3(center.x, 0, center.z)).sub(center);
      const px = v.dot(right), py = v.dot(up);
      minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    const aspect = window.innerWidth / window.innerHeight;
    const needW = (maxX - minX) * 1.06, needH = (maxY - minY) * 1.10;
    const viewH = Math.max(needH, needW / aspect);
    const cy = (maxY + minY) / 2;                  // 讓模型垂直置中
    camera.left = -viewH * aspect / 2; camera.right = viewH * aspect / 2;
    camera.top = viewH / 2 + cy; camera.bottom = -viewH / 2 + cy;
    camera.updateProjectionMatrix();
    target.copy(saved); place();
  }

  const api = {
    camera, center, target,
    get zoom() { return zoom; },
    get zoomTarget() { return zoomTarget; },
    /** 0 = 全景（看整張地圖），1 = 完全跟隨 */
    get follow() { return follow; },
    setZoom(z) { zoomTarget = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)); },
    /** 立即套用縮放（截圖、測試用） */
    snapZoom(z) { api.setZoom(z); zoom = zoomTarget; camera.zoom = zoom; camera.updateProjectionMatrix(); },
    setFollowTarget(v) { if (v) { followPos.copy(v); hasFollow = true; } else hasFollow = false; },
    /** 換地圖鏡頭平移期間設 true：鏡頭直接到位、不做平滑（同原型） */
    setInstant(b) { instant = !!b; },
    /** 換地圖完成後把座標歸零時，鏡頭跟著平移（畫面不跳） */
    shift(dx, dz) { target.x += dx; target.z += dz; place(); },
    fit,
    update(dtMs) {
      const dt = dtMs / 1000;
      zoom += (zoomTarget - zoom) * Math.min(1, dt * 10);
      if (Math.abs(camera.zoom - zoom) > 1e-4) { camera.zoom = zoom; camera.updateProjectionMatrix(); }
      follow = hasFollow ? Math.min(1, Math.max(0, (zoom - 1) / 1.2)) : 0;
      _want.copy(center);
      if (follow > 0) _want.lerp(new THREE.Vector3(followPos.x, 0.2 + 0.55 * follow, followPos.z), follow);
      if (instant) target.copy(_want); else target.lerp(_want, Math.min(1, dt * 6));
      place();
    },
    /** 滑鼠滾輪 + 雙指 pinch 縮放。回傳解除函式。isPinching() 供點擊判斷用。 */
    attachControls(dom) {
      const pts = new Map(); let pinch = null;
      const onWheel = e => { e.preventDefault(); api.setZoom(zoomTarget * Math.exp(-e.deltaY * 0.0015)); };
      const onDown = e => {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoomTarget }; }
      };
      const onMove = e => {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; api.setZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d)); }
      };
      const onUp = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
      dom.addEventListener('wheel', onWheel, { passive: false });
      dom.addEventListener('pointerdown', onDown); dom.addEventListener('pointermove', onMove);
      dom.addEventListener('pointerup', onUp); dom.addEventListener('pointercancel', onUp);
      api.isPinching = () => pts.size >= 2;
      return () => {
        dom.removeEventListener('wheel', onWheel); dom.removeEventListener('pointerdown', onDown);
        dom.removeEventListener('pointermove', onMove); dom.removeEventListener('pointerup', onUp); dom.removeEventListener('pointercancel', onUp);
      };
    },
    isPinching: () => false,
    /** world 座標 → 螢幕像素（除錯、UI 錨點用） */
    toScreen(v) {
      const p = new THREE.Vector3(v.x, v.y, v.z).project(camera);
      return { x: (p.x + 1) / 2 * window.innerWidth, y: (1 - p.y) / 2 * window.innerHeight };
    },
  };
  fit();
  return api;
}
