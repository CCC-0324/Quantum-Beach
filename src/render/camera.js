// ═══════════════════════════════════════════════════════════════════════════
// src/render/camera.js — 固定等角正交鏡頭（偏航 45°、俯角 30°）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 俯角 30° 正好讓地面菱形呈 2:1 比例（等同 v1.1 的 TW:TH = 56:28）。
// ‧ 只能縮放（0.8×–2.5×），不能旋轉。
// ‧ 縮放 1× 時 20×18 地圖剛好填滿 16:9 畫面，構圖同 v1.1 的 1280×720
//   （包含 v1.1 地圖略偏左下的位置）。非 16:9 時以「包含」方式適配。
// ‧ 放大時鏡頭平滑跟隨 setFollowTarget(vec3) 指定的點（通常是玩家），
//   並夾在地圖範圍內，不會露出太多地圖外的背景。
// ═══════════════════════════════════════════════════════════════════════════
import { OrthographicCamera, Vector3, MathUtils } from 'three/webgpu';
import {
  CAMERA_YAW_DEG, CAMERA_PITCH_DEG, VIEW_WIDTH_UNITS, VIEW_HEIGHT_UNITS,
  HALF_COLS, HALF_ROWS, TOP_Y, V1_PX_PER_UNIT,
} from '../core/units.js';

export const MIN_ZOOM = 0.8;
export const MAX_ZOOM = 2.5;
const CAMERA_DISTANCE = 60;

const yaw = MathUtils.degToRad(CAMERA_YAW_DEG);
const pitch = MathUtils.degToRad(CAMERA_PITCH_DEG);
/** 從 target 指向鏡頭的單位向量 = normalize(d, h, d) */
export const CAMERA_OFFSET_DIR = new Vector3(
  Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch),
).normalize();
/** 螢幕右方向（世界座標） */
export const SCREEN_RIGHT = new Vector3(1, 0, -1).normalize();
/** 螢幕上方向（世界座標，垂直於視線，y 分量為正） */
export const SCREEN_UP = new Vector3(
  -Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw),
).normalize();

/**
 * v1.1 構圖：地圖中心 (gx 9.5, gy 8.5, 高度 10px) 在 1280×720 畫布上位於
 * (637.5, 381)，相對畫布中心偏 (-2.5px, +21px)。換算成 world 的預設 target。
 */
function computeDefaultTarget() {
  const ox = 1280 / 2.1, oy = Math.floor((720 - (20 + 18) * 14) / 2) + 45; // v1.1 __MAP_OX/OY
  const sx = ox + (HALF_COLS - HALF_ROWS) * 28 - 640;          // 相對畫布中心（px，右為正）
  const sy = oy + (HALF_COLS + HALF_ROWS) * 14 - 10 - 360;      // （px，下為正）
  const p = new Vector3(0, TOP_Y[1], 0);
  // p 在畫面上應位於 (sx, sy)：target = p - right*sx + up*sy（皆換成 world unit）
  return p
    .addScaledVector(SCREEN_RIGHT, -sx / V1_PX_PER_UNIT)
    .addScaledVector(SCREEN_UP, sy / V1_PX_PER_UNIT);
}
export const DEFAULT_TARGET = computeDefaultTarget();

/**
 * @param {{ rendererCtl: any, zoom?: number }} opts
 */
export function createCameraRig(opts) {
  const { rendererCtl } = opts;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  camera.name = 'IsoCamera';

  const target = DEFAULT_TARGET.clone();
  const desired = new Vector3();
  const tmp = new Vector3();
  let aspect = 16 / 9;
  let followTarget = null;

  // 地圖在「螢幕座標」（相對 DEFAULT_TARGET，單位 world unit）中的範圍
  const mapBounds = (() => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [-HALF_COLS - 0.5, HALF_COLS + 0.5]) {
      for (const z of [-HALF_ROWS - 0.5, HALF_ROWS + 0.5]) {
        for (const y of [-0.3, TOP_Y[3]]) {
          tmp.set(x, y, z).sub(DEFAULT_TARGET);
          const sx = tmp.dot(SCREEN_RIGHT), sy = tmp.dot(SCREEN_UP);
          minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
          minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
        }
      }
    }
    return { minX, maxX, minY, maxY };
  })();

  const rig = {
    camera,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    /** 目前縮放（平滑後） */
    zoom: opts.zoom ?? 1,
    /** 目標縮放 */
    targetZoom: opts.zoom ?? 1,
    /** 目前鏡頭注視點（world） */
    target,
    /** 鏡頭跟隨的平滑時間常數（ms） */
    followTauMs: 160,
    zoomTauMs: 90,

    setZoom(z, immediate = false) {
      this.targetZoom = MathUtils.clamp(z, MIN_ZOOM, MAX_ZOOM);
      if (immediate) { this.zoom = this.targetZoom; this._applyProjection(); }
    },
    zoomBy(factor) { this.setZoom(this.targetZoom * factor); },

    /** 設定跟隨點（會保留參考，每幀讀取；傳 null 取消） */
    setFollowTarget(vec3) { followTarget = vec3 || null; },

    /** 縮放 1× 時的可視高度（world unit） */
    baseViewHeight() {
      return Math.max(VIEW_HEIGHT_UNITS, VIEW_WIDTH_UNITS / aspect);
    },

    _applyProjection() {
      const h = this.baseViewHeight() / this.zoom;
      const w = h * aspect;
      camera.left = -w / 2; camera.right = w / 2;
      camera.top = h / 2; camera.bottom = -h / 2;
      camera.updateProjectionMatrix();
    },

    _computeDesiredTarget(out) {
      out.copy(DEFAULT_TARGET);
      if (!followTarget) return out;
      const h = this.baseViewHeight() / this.zoom, w = h * aspect;
      tmp.copy(followTarget).sub(DEFAULT_TARGET);
      const fx = tmp.dot(SCREEN_RIGHT), fy = tmp.dot(SCREEN_UP);
      const clampAxis = (v, mn, mx, half) => (mx - mn <= 2 * half ? (mn + mx) / 2 : MathUtils.clamp(v, mn + half, mx - half));
      const cx = clampAxis(fx, mapBounds.minX, mapBounds.maxX, w / 2);
      const cy = clampAxis(fy, mapBounds.minY, mapBounds.maxY, h / 2);
      // 1×（看得到整張地圖）時維持 v1.1 構圖；放大到約 1.35× 以上才完全跟隨
      const k = MathUtils.smoothstep(this.zoom, 1.0, 1.35);
      out.addScaledVector(SCREEN_RIGHT, cx * k).addScaledVector(SCREEN_UP, cy * k);
      return out;
    },

    /** 每幀呼叫 */
    update(dtMs) {
      const az = 1 - Math.exp(-dtMs / this.zoomTauMs);
      this.zoom += (this.targetZoom - this.zoom) * az;
      if (Math.abs(this.targetZoom - this.zoom) < 1e-4) this.zoom = this.targetZoom;
      this._applyProjection();
      this._computeDesiredTarget(desired);
      const af = 1 - Math.exp(-dtMs / this.followTauMs);
      target.lerp(desired, af);
      camera.position.copy(target).addScaledVector(CAMERA_OFFSET_DIR, CAMERA_DISTANCE);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    },

    /** 立即跳到目標（不平滑），例如切換地圖後 */
    snap() {
      this.zoom = this.targetZoom;
      this._applyProjection();
      this._computeDesiredTarget(target);
      camera.position.copy(target).addScaledVector(CAMERA_OFFSET_DIR, CAMERA_DISTANCE);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    },

    /** world → NDC（-1..1，y 向上） */
    worldToNdc(v, out = new Vector3()) {
      return out.copy(v).project(camera);
    },
    /** world → 螢幕 UV（0..1，原點左上，y 向下；與 TSL screenUV 相同） */
    worldToScreenUV(v, out = { x: 0, y: 0 }) {
      tmp.copy(v).project(camera);
      out.x = tmp.x * 0.5 + 0.5;
      out.y = 0.5 - tmp.y * 0.5;
      return out;
    },

    /**
     * 綁定滑鼠滾輪與雙指 pinch 縮放。回傳解除綁定函式。
     * 單指/滑鼠拖曳不處理（留給遊戲點擊）。
     */
    attachControls(dom) {
      const onWheel = (e) => {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        rig.zoomBy(Math.exp(-dy * 0.0015));
      };
      const pointers = new Map();
      let pinchStart = 0, pinchZoom = 1;
      const dist = () => {
        const [a, b] = [...pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
      };
      const onDown = (e) => {
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2) { pinchStart = dist(); pinchZoom = rig.targetZoom; }
      };
      const onMove = (e) => {
        if (!pointers.has(e.pointerId)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2 && pinchStart > 0) rig.setZoom(pinchZoom * (dist() / pinchStart));
      };
      const onUp = (e) => {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinchStart = 0;
      };
      dom.addEventListener('wheel', onWheel, { passive: false });
      dom.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      return () => {
        dom.removeEventListener('wheel', onWheel);
        dom.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
    },

    dispose() { /* 無 GPU 資源 */ },
  };

  rendererCtl.onResize((w, h) => { aspect = w / h; rig._applyProjection(); });
  rig.snap();
  return rig;
}
