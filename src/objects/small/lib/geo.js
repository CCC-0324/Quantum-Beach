// ═══════════════════════════════════════════════════════════════════════════
// src/objects/small/lib/geo.js — 程序幾何工具（M6a 內部用）
// ───────────────────────────────────────────────────────────────────────────
// 所有小物件幾何都用這裡的 MeshBuilder 組出來：
//   ‧ 只輸出 position / normal / color 三個屬性（顏色是頂點色，材質需開 vertexColors）
//   ‧ 可附加任意 BufferGeometry（會轉成相同格式）、管狀體（半徑可變）、蓋子
//   ‧ build() 回傳 indexed BufferGeometry，法線可選擇重算
// ═══════════════════════════════════════════════════════════════════════════
import { BufferGeometry, Float32BufferAttribute, Vector3, Matrix4, Matrix3, Color } from 'three/webgpu';

const _v = new Vector3();
const _n = new Vector3();
const _c = new Color();

export class MeshBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.idx = [];
  }

  get vertexCount() { return this.pos.length / 3; }

  /** 新增一個頂點，回傳索引。color 可為 THREE.Color 或 [r,g,b] */
  vertex(x, y, z, color, nx = 0, ny = 1, nz = 0) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    if (Array.isArray(color)) this.col.push(color[0], color[1], color[2]);
    else this.col.push(color.r, color.g, color.b);
    return this.vertexCount - 1;
  }

  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }

  /**
   * 附加一個 BufferGeometry（可為 indexed 或 non-indexed）。
   * @param {BufferGeometry} geom
   * @param {{ matrix?: Matrix4, color?: Color|number[]|((p:Vector3,i:number)=>Color|number[]) }} [opt]
   */
  addGeometry(geom, opt = {}) {
    const m = opt.matrix || null;
    const nm = m ? new Matrix3().getNormalMatrix(m) : null;
    const P = geom.getAttribute('position');
    const N = geom.getAttribute('normal');
    const C = geom.getAttribute('color');
    const base = this.vertexCount;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i);
      if (m) _v.applyMatrix4(m);
      if (N) { _n.fromBufferAttribute(N, i); if (nm) _n.applyMatrix3(nm).normalize(); } else _n.set(0, 1, 0);
      let col;
      if (typeof opt.color === 'function') col = opt.color(_v, i);
      else if (opt.color) col = opt.color;
      else if (C) col = _c.fromBufferAttribute(C, i);
      else col = [1, 1, 1];
      this.vertex(_v.x, _v.y, _v.z, col, _n.x, _n.y, _n.z);
    }
    if (geom.index) {
      const I = geom.index.array;
      for (let i = 0; i < I.length; i++) this.idx.push(base + I[i]);
    } else {
      for (let i = 0; i < P.count; i++) this.idx.push(base + i);
    }
    return this;
  }

  /** 附加另一個 builder 的內容 */
  append(other) {
    const base = this.vertexCount;
    this.pos.push(...other.pos); this.nor.push(...other.nor); this.col.push(...other.col);
    for (const i of other.idx) this.idx.push(base + i);
    return this;
  }

  /**
   * @param {{ computeNormals?: boolean }} [opt] computeNormals 預設 true（依三角形重算平滑法線）
   */
  build(opt = {}) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    if (opt.computeNormals !== false) g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * 沿曲線產生管狀體（半徑可隨長度與角度變化）。
 * @param {MeshBuilder} mb
 * @param {import('three').Curve<Vector3>} curve
 * @param {{
 *   segments: number, radial: number,
 *   radius: (t:number, theta:number) => number,
 *   color: (t:number, theta:number) => number[]|Color,
 *   frames?: { tangents: Vector3[], normals: Vector3[], binormals: Vector3[] },
 *   capStart?: false | ((ring: number[], center: Vector3, tangent: Vector3) => void),
 *   capEnd?: false | ((ring: number[], center: Vector3, tangent: Vector3) => void),
 * }} o
 * @returns {{ rings: Vector3[][], frames: any }} 每圈的世界座標（給蓋子用）
 */
export function addTube(mb, curve, o) {
  const seg = o.segments, rad = o.radial;
  const frames = o.frames || curve.computeFrenetFrames(seg, false);
  const rings = [];
  const ringIdx = [];
  const p = new Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, p);
    const N = frames.normals[i], B = frames.binormals[i];
    const ring = [], idx = [];
    for (let j = 0; j <= rad; j++) {
      const th = (j / rad) * Math.PI * 2;
      const r = o.radius(t, th);
      const cx = Math.cos(th), sx = Math.sin(th);
      const nx = N.x * cx + B.x * sx, ny = N.y * cx + B.y * sx, nz = N.z * cx + B.z * sx;
      const vx = p.x + nx * r, vy = p.y + ny * r, vz = p.z + nz * r;
      ring.push(new Vector3(vx, vy, vz));
      idx.push(mb.vertex(vx, vy, vz, o.color(t, th), nx, ny, nz));
    }
    rings.push(ring); ringIdx.push(idx);
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rad; j++) {
      const a = ringIdx[i][j], b = ringIdx[i + 1][j], c = ringIdx[i + 1][j + 1], d = ringIdx[i][j + 1];
      mb.quad(a, d, c, b); // 法線朝外（T × dθ 方向為 −N，故反向排列）
    }
  }
  if (o.capStart) { curve.getPointAt(0, p); o.capStart(rings[0], p.clone(), frames.tangents[0].clone().negate()); }
  if (o.capEnd) { curve.getPointAt(1, p); o.capEnd(rings[seg], p.clone(), frames.tangents[seg].clone()); }
  return { rings, frames };
}

/**
 * 簡單平蓋：以 ring（世界座標，最後一點與第一點重複）與中心組成扇形。
 * @param {MeshBuilder} mb
 * @param {Vector3[]} ring
 * @param {Vector3} center
 * @param {Vector3} outward 蓋子朝外的方向（決定三角形繞向）
 * @param {number[]|Color} color
 */
export function addFlatCap(mb, ring, center, outward, color) {
  const n = ring.length - 1;
  const c = mb.vertex(center.x, center.y, center.z, color, outward.x, outward.y, outward.z);
  const ids = [];
  for (let j = 0; j < n; j++) ids.push(mb.vertex(ring[j].x, ring[j].y, ring[j].z, color, outward.x, outward.y, outward.z));
  for (let j = 0; j < n; j++) addTriFacing(mb, c, ids[j], ids[(j + 1) % n], outward);
}

/** 加一個三角形，保證法線大致朝向 dir */
export function addTriFacing(mb, a, b, c, dir) {
  const P = mb.pos;
  const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
  const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
  const vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * dir.x + ny * dir.y + nz * dir.z >= 0) mb.tri(a, b, c); else mb.tri(a, c, b);
}

/** 把 [r,g,b] 或 hex 轉成 [r,g,b]（線性空間，供頂點色使用） */
export function rgb(hexOrArr) {
  if (Array.isArray(hexOrArr)) return hexOrArr;
  _c.setHex(hexOrArr); // three 的 Color.setHex 會把 sRGB 轉成線性（ColorManagement 啟用時）
  return [_c.r, _c.g, _c.b];
}

/** 兩色線性混合 */
export function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** 顏色乘上亮度 */
export function scaleRgb(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }

/** 將幾何平移到底面貼齊 y=0（物件放在地面用） */
export function sitOnGround(geom) {
  geom.computeBoundingBox();
  const minY = geom.boundingBox.min.y;
  geom.translate(0, -minY, 0);
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

export { Vector3, Matrix4, Color };
