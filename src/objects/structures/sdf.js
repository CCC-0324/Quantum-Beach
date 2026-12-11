// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/sdf.js — SDF 建模工具（M6b 結構物共用）
// ───────────────────────────────────────────────────────────────────────────
// 沙堡、沙城牆、磨刀石等「手堆／手捏」的形體用 SDF（signed distance field）
// 描述：圓角方塊、圓柱、圓頂以 smooth union 融合，再疊加壓模痕與邊緣微崩
// 的雜訊位移，最後用 naive surface nets 轉成三角網格，法線取 SDF 梯度。
//
// ‧ 只在建立 geometry 時執行一次（結果會快取），不在每幀執行。
// ‧ 所有函式都是純數學；只有 meshSDF() 會建立 three.js BufferGeometry。
// ‧ 距離單位 = world unit（1 格 = 1u）。
// ═══════════════════════════════════════════════════════════════════════════
import { BufferGeometry, Float32BufferAttribute, Color } from 'three';

// ── 雜訊（決定性；同樣的 seed 產生同樣的形狀）──────────────────────────────
/** 整數格點雜湊 → [0, 1) */
export function hash3(i, j, k, seed = 0) {
  let h = (i * 374761393 + j * 668265263 + k * 1440662683 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h, 2654435761);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** 一維雜湊（給隨機參數用） */
export function hash1(n, seed = 0) { return hash3(n | 0, 17, 31, seed); }

const smooth5 = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** 3D value noise → [-1, 1] */
export function vnoise(x, y, z, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = smooth5(x - ix), fy = smooth5(y - iy), fz = smooth5(z - iz);
  const h = (a, b, c) => hash3(ix + a, iy + b, iz + c, seed);
  const x00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * fx;
  const x10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * fx;
  const x01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * fx;
  const x11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * fx;
  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return (y0 + (y1 - y0) * fz) * 2 - 1;
}

/** 碎形雜訊（2–4 octave）→ 約 [-1, 1] */
export function fbm(x, y, z, octaves = 3, seed = 0) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let o = 0; o < octaves; o++) {
    s += a * vnoise(x * f, y * f, z * f, seed + o * 101);
    n += a; a *= 0.5; f *= 2.03;
  }
  return s / n;
}

// ── 基本形體（皆回傳有號距離；內部為負）──────────────────────────────────
/** 圓角方塊：中心 (cx,cy,cz)、半邊長 (bx,by,bz)、圓角 r */
export function sdRoundBox(x, y, z, cx, cy, cz, bx, by, bz, r) {
  const qx = Math.abs(x - cx) - bx + r;
  const qy = Math.abs(y - cy) - by + r;
  const qz = Math.abs(z - cz) - bz + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.hypot(ox, oy, oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/** 直立圓柱（可上窄下寬）：底面中心 (cx,y0,cz)、高 h、底半徑 r0、頂半徑 r1、圓角 rr */
export function sdTaperCyl(x, y, z, cx, y0, cz, h, r0, r1, rr = 0) {
  const t = Math.min(1, Math.max(0, (y - y0) / h));
  const r = r0 + (r1 - r0) * t - rr;
  const dxz = Math.hypot(x - cx, z - cz) - r;
  const dy = Math.abs(y - (y0 + h / 2)) - h / 2 + rr;
  const ox = Math.max(dxz, 0), oy = Math.max(dy, 0);
  // 側面因斜率造成的距離誤差在此尺度可忽略
  return Math.hypot(ox, oy) + Math.min(Math.max(dxz, dy), 0) - rr;
}

/** 橢球（近似距離）：中心、半軸 */
export function sdEllipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
}

/** 球 */
export function sdSphere(x, y, z, cx, cy, cz, r) {
  return Math.hypot(x - cx, y - cy, z - cz) - r;
}

/** 直立圓錐（尖頂）：底面中心 (cx,y0,cz)、高 h、底半徑 r */
export function sdCone(x, y, z, cx, y0, cz, h, r) {
  return sdTaperCyl(x, y, z, cx, y0, cz, h, r, 0.0, 0);
}

/** 水平線段膠囊（樹枝／纖維等細長物） */
export function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, r) {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const t = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * t, pay - bay * t, paz - baz * t) - r;
}

// ── 布林運算 ──────────────────────────────────────────────────────────────
/** smooth union（polynomial smin），k = 融合半徑 */
export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
/** smooth subtraction：從 a 挖掉 b */
export function ssub(a, b, k) { return -smin(-a, b, k); }
/** smooth intersection */
export function sint(a, b, k) { return -smin(-a, -b, k); }

// ── 顏色工具（sRGB hex → 線性 RGB 陣列，給頂點色使用）───────────────────
const _c = new Color();
/** '#rrggbb' 或 0xrrggbb → [r, g, b]（線性工作色彩空間，可直接寫入 color attribute） */
export function lin(hex) {
  _c.set(hex);
  return [_c.r, _c.g, _c.b];
}
/** 線性插值兩個顏色陣列 */
export function mixRGB(a, b, t, out = [0, 0, 0]) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };

// ── Naive surface nets ────────────────────────────────────────────────────
/**
 * 把 SDF 轉成三角網格。
 * @param {(x:number,y:number,z:number)=>number} sdf   有號距離函式
 * @param {{
 *   min: number[], max: number[],             // 取樣範圍（world unit）
 *   res: number,                               // 每 1u 的取樣數
 *   color?: (x:number,y:number,z:number,nx:number,ny:number,nz:number,out:number[])=>number[],
 *   smoothIters?: number,                      // 頂點拉普拉斯平滑次數（0 = 不平滑）
 * }} opts
 * @returns {BufferGeometry}  position / normal /（可選）color，已建立 index
 */
export function meshSDF(sdf, opts) {
  const h = 1 / opts.res;
  const [x0, y0, z0] = opts.min;
  const nx = Math.max(2, Math.ceil((opts.max[0] - x0) / h));
  const ny = Math.max(2, Math.ceil((opts.max[1] - y0) / h));
  const nz = Math.max(2, Math.ceil((opts.max[2] - z0) / h));
  const NX = nx + 1, NY = ny + 1, NZ = nz + 1;
  const field = new Float32Array(NX * NY * NZ);

  // 1) 取樣（粗到細：先每 S 格取一次，離表面夠遠的粗 cell 內直接沿用粗值的符號）
  const S = 4;
  const cx = Math.ceil(nx / S) + 1, cy = Math.ceil(ny / S) + 1, cz = Math.ceil(nz / S) + 1;
  const coarse = new Float32Array(cx * cy * cz);
  for (let k = 0, q = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++, q++) coarse[q] = sdf(x0 + i * S * h, y0 + j * S * h, z0 + k * S * h);
    }
  }
  // 粗 cell 的 8 角皆同號且 |d| 大於 cell 對角線 → 整格必定在同一側（SDF 約 1-Lipschitz）
  const far = new Float32Array((cx - 1) * (cy - 1) * (cz - 1));
  const safe = S * h * 2.0;
  for (let k = 0, q = 0; k < cz - 1; k++) {
    for (let j = 0; j < cy - 1; j++) {
      for (let i = 0; i < cx - 1; i++, q++) {
        let mn = Infinity, mx = -Infinity;
        for (let c = 0; c < 8; c++) {
          const v = coarse[(i + (c & 1)) + cx * ((j + ((c >> 1) & 1)) + cy * (k + ((c >> 2) & 1)))];
          if (v < mn) mn = v; if (v > mx) mx = v;
        }
        far[q] = mn > safe ? mn : mx < -safe ? mx : 0; // 0 = 需要細取樣
      }
    }
  }
  let p = 0;
  for (let k = 0; k < NZ; k++) {
    const z = z0 + k * h;
    const ck = Math.min(cz - 2, (k / S) | 0);
    for (let j = 0; j < NY; j++) {
      const y = y0 + j * h;
      const cj = Math.min(cy - 2, (j / S) | 0);
      for (let i = 0; i < NX; i++, p++) {
        const ci = Math.min(cx - 2, (i / S) | 0);
        const fv = far[ci + (cx - 1) * (cj + (cy - 1) * ck)];
        field[p] = fv !== 0 ? fv : sdf(x0 + i * h, y, z);
      }
    }
  }
  const F = (i, j, k) => field[i + NX * (j + NY * k)];

  // 2) 每個有符號變化的 cell 放一個頂點（邊交點的平均）
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const EDGES = [
    [0, 0, 0, 1, 0, 0], [0, 1, 0, 1, 1, 0], [0, 0, 1, 1, 0, 1], [0, 1, 1, 1, 1, 1],
    [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [0, 0, 1, 0, 1, 1], [1, 0, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 1], [1, 0, 0, 1, 0, 1], [0, 1, 0, 0, 1, 1], [1, 1, 0, 1, 1, 1],
  ];
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let inside = 0, outside = 0;
        for (let c = 0; c < 8; c++) {
          if (F(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1)) < 0) inside++; else outside++;
        }
        if (inside === 0 || outside === 0) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const e of EDGES) {
          const a = F(i + e[0], j + e[1], k + e[2]);
          const b = F(i + e[3], j + e[4], k + e[5]);
          if ((a < 0) === (b < 0)) continue;
          const t = a / (a - b);
          sx += e[0] + (e[3] - e[0]) * t;
          sy += e[1] + (e[4] - e[1]) * t;
          sz += e[2] + (e[5] - e[2]) * t;
          n++;
        }
        cellVert[i + nx * (j + ny * k)] = pos.length / 3;
        pos.push(x0 + (i + sx / n) * h, y0 + (j + sy / n) * h, z0 + (k + sz / n) * h);
      }
    }
  }

  // 3) 每條有符號變化的格線邊，連接周圍 4 個 cell 的頂點成四邊形
  const index = [];
  const C = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) ? -1 : cellVert[i + nx * (j + ny * k)];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 0; k < NZ; k++) {
    for (let j = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        const v = F(i, j, k) < 0;
        // x 邊（u=y, v=z）
        if (i < nx && v !== (F(i + 1, j, k) < 0)) {
          quad(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !v);
        }
        // y 邊（u=z, v=x）
        if (j < ny && v !== (F(i, j + 1, k) < 0)) {
          quad(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !v);
        }
        // z 邊（u=x, v=y）
        if (k < nz && v !== (F(i, j, k + 1) < 0)) {
          quad(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !v);
        }
      }
    }
  }

  // 4) 選擇性平滑（消除 surface nets 的階梯感），之後再依 SDF 投影回表面
  const vcount = pos.length / 3;
  const P = new Float32Array(pos);
  const iters = opts.smoothIters ?? 1;
  if (iters > 0) {
    const nbr = buildNeighbors(index, vcount);
    const tmp = new Float32Array(P.length);
    for (let it = 0; it < iters; it++) {
      for (let v = 0; v < vcount; v++) {
        const list = nbr[v];
        if (!list || !list.length) { tmp[v * 3] = P[v * 3]; tmp[v * 3 + 1] = P[v * 3 + 1]; tmp[v * 3 + 2] = P[v * 3 + 2]; continue; }
        let ax = 0, ay = 0, az = 0;
        for (const u of list) { ax += P[u * 3]; ay += P[u * 3 + 1]; az += P[u * 3 + 2]; }
        const inv = 1 / list.length;
        tmp[v * 3] = P[v * 3] * 0.5 + ax * inv * 0.5;
        tmp[v * 3 + 1] = P[v * 3 + 1] * 0.5 + ay * inv * 0.5;
        tmp[v * 3 + 2] = P[v * 3 + 2] * 0.5 + az * inv * 0.5;
      }
      P.set(tmp);
    }
  }

  // 5) 法線（SDF 梯度）＋ 投影回零等值面 ＋ 頂點色
  const N = new Float32Array(P.length);
  const COL = opts.color ? new Float32Array(P.length) : null;
  const e = h * 0.5;
  const out = [0, 0, 0];
  for (let v = 0; v < vcount; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    let gx = sdf(x + e, y, z) - sdf(x - e, y, z);
    let gy = sdf(x, y + e, z) - sdf(x, y - e, z);
    let gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    let len = Math.hypot(gx, gy, gz) || 1;
    gx /= len; gy /= len; gz /= len;
    // 一步牛頓投影，讓平滑後的頂點貼回表面（最多移動半格）
    const d = sdf(x, y, z);
    const step = Math.max(-h * 0.5, Math.min(h * 0.5, d));
    x -= gx * step; y -= gy * step; z -= gz * step;
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    N[v * 3] = gx; N[v * 3 + 1] = gy; N[v * 3 + 2] = gz;
    if (COL) {
      opts.color(x, y, z, gx, gy, gz, out);
      COL[v * 3] = out[0]; COL[v * 3 + 1] = out[1]; COL[v * 3 + 2] = out[2];
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(N, 3));
  if (COL) geo.setAttribute('color', new Float32BufferAttribute(COL, 3));
  geo.setIndex(index);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function buildNeighbors(index, vcount) {
  const sets = new Array(vcount);
  const add = (a, b) => { (sets[a] || (sets[a] = new Set())).add(b); };
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    add(a, b); add(b, a); add(b, c); add(c, b); add(a, c); add(c, a);
  }
  const out = new Array(vcount);
  for (let v = 0; v < vcount; v++) out[v] = sets[v] ? [...sets[v]] : null;
  return out;
}
