// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/common.js — M6b 內部共用小工具
// ───────────────────────────────────────────────────────────────────────────
// ‧ 格子定位、決定性亂數、程式產生的放射漸層貼圖（柔光用）、
//   面向鏡頭的 billboard（鏡頭角度固定：偏航 45°、俯角 30°，見 units.js）。
// ‧ 不建立材質；材質一律由 ctx.materials 取得。
// ═══════════════════════════════════════════════════════════════════════════
import {
  DataTexture, RGBAFormat, UnsignedByteType, LinearFilter, ClampToEdgeWrapping, SRGBColorSpace,
  Quaternion, Euler, Vector3, PlaneGeometry,
} from 'three/webgpu';
import { CAMERA_YAW_DEG, CAMERA_PITCH_DEG } from '../../core/units.js';

/** 格子 → world（y = 該格地形頂面）。out 可傳 Vector3 */
export function cellPos(world, gx, gy, out = new Vector3()) {
  world.gridToWorld(gx, gy, out);
  return out;
}

/** 決定性雜湊 → [0, 1)（同 v1.1 sr() 的用途：讓同一格的外觀固定） */
export function rand01(a, b = 0, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 1440662683) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInCubic = (t) => { t = clamp01(t); return t * t * t; };

/** 物件「生成」時的鍵值（gx,gy 與 born 合成），用來偵測 state 陣列的增減 */
export const cellKey = (gx, gy) => `${gx},${gy}`;

/**
 * 放射漸層貼圖（中心亮、邊緣透明；alpha 與亮度同步衰減）。
 * kind 'disc' = 實心柔光；'ring' = 環形柔光（內外都淡）。
 * 由呼叫端擁有並 dispose。
 */
export function makeRadialTexture(kind = 'disc', size = 64) { // kind: 'disc' | 'ring' | 'patch'
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
      const r = Math.hypot(dx, dy);
      let a;
      if (kind === 'ring') {
        const d = Math.abs(r - 0.78) / 0.2;
        a = Math.max(0, 1 - d * d);
      } else if (kind === 'patch') {
        // 平坦的實心圓斑、外緣柔化（地面陰影斑用）
        const t = Math.min(1, Math.max(0, (r - 0.55) / 0.45));
        a = 1 - t * t * (3 - 2 * t);
      } else {
        a = Math.max(0, 1 - r);
        a = a * a * (3 - 2 * a);
      }
      const v = Math.round(a * 255);
      const i = (y * size + x) * 4;
      data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = v;
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 平放在地面上的平面（XZ 平面、面朝 +Y） */
export function makeGroundPlane(w = 1, h = 1) {
  const g = new PlaneGeometry(w, h);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** 固定鏡頭的朝向（billboard 用） */
export const CAMERA_QUAT = new Quaternion().setFromEuler(
  new Euler(-CAMERA_PITCH_DEG * Math.PI / 180, CAMERA_YAW_DEG * Math.PI / 180, 0, 'YXZ'),
);

const _pq = new Quaternion();
/**
 * 讓 obj 面向鏡頭（抵銷父節點的旋轉，所以轉盤模式下也正確）。
 * 每幀對可見的 billboard 呼叫。
 */
export function faceCamera(obj) {
  if (obj.parent) {
    obj.parent.getWorldQuaternion(_pq);
    obj.quaternion.copy(_pq.invert()).multiply(CAMERA_QUAT);
  } else {
    obj.quaternion.copy(CAMERA_QUAT);
  }
}
