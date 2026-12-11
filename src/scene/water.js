// ████████████████████████████████████████████████████████████
// src/scene/water.js — 海面（原型 § 03 / § 04）
//   makeDepthTexture(hFn)：海面深度／離岸距離貼圖（R 深度、G 離岸距離、B 陸地），深度先模糊約半格
//   acquireWater / releaseWater：海面材質池，換地圖時重複使用，不必重新編譯 shader（鏡頭平移不頓）
//   makeWaterSides(hFn)：微縮模型「玻璃側邊」，鏡頭看得到的南、東兩側的海水剖面
//   hFn(x, z)：地圖區域座標（左上角 = 0，1 格 = 1）的海床／地面高度
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { COLS, ROWS, WATER_Y } from '../core/units.js';
import { smoothstep01 as ss01 } from '../core/rng.js';
import { waterSurface } from '../render/materials.js';

export function makeDepthTexture(hFn) {
  const R = 8, W = COLS * R, H = ROWS * R;
  const depth = new Float32Array(W * H), land = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const h = hFn((i + 0.5) / R, (j + 0.5) / R);
    depth[j * W + i] = WATER_Y - h;
    land[j * W + i] = h >= WATER_Y ? 1 : 0;
  }
  const MAXR = 12, offs = [];
  for (let dy = -MAXR; dy <= MAXR; dy++) for (let dx = -MAXR; dx <= MAXR; dx++) {
    const d = Math.hypot(dx, dy); if (d <= MAXR) offs.push([dx, dy, d]);
  }
  offs.sort((a, b) => a[2] - b[2]);
  const blurPass = (src, dx, dy, rad) => {
    const out = new Float32Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let sum = 0;
      for (let r = -rad; r <= rad; r++) {
        const x = Math.min(W - 1, Math.max(0, i + dx * r)), y = Math.min(H - 1, Math.max(0, j + dy * r));
        sum += Math.max(0, src[y * W + x]);
      }
      out[j * W + i] = sum / (2 * rad + 1);
    }
    return out;
  };
  const depthB = blurPass(blurPass(depth, 1, 0, 5), 0, 1, 5);
  for (let k = 0; k < W * H; k++) if (!land[k]) depth[k] = depthB[k];
  const data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    let dist = MAXR;
    if (land[k]) dist = 0;
    else for (const [dx, dy, d] of offs) {
      const x = i + dx, y = j + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (land[y * W + x]) { dist = Math.max(0, d - 0.5); break; }
    }
    data[k * 4] = Math.round(255 * Math.min(1, Math.max(0, depth[k] / 0.8)));
    data[k * 4 + 1] = Math.round(255 * Math.min(1, (dist / R) / 1.5));
    data[k * 4 + 2] = land[k] * 255;
    data[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

const pool = [];
/** 取一份海面材質（{ material, offset, setDepthTexture }） */
export function acquireWater(tex) {
  const w = pool.pop() ?? waterSurface({ depthTexture: tex });
  w.setDepthTexture(tex); w.offset.value.set(0, 0);
  return w;
}
export function releaseWater(w) { pool.push(w); }

const _topS = new THREE.Color('#4cc4e6'), _topD = new THREE.Color('#2a77ad'), _deep = new THREE.Color('#123f68');
export function makeWaterSides(hFn, material) {
  const p = [], c = [];
  const cT0 = new THREE.Color(), cT1 = new THREE.Color(), cB = new THREE.Color();
  const E = 0.004;
  const samples = n => { const a = []; for (let k = 0; k < n; k++) a.push(k + 0.001, k + 0.999); a.push(n); return a; };
  const edges = [
    { n: COLS, f: s => [s, ROWS + E], g: s => [s, ROWS - 0.001] },   // 鏡頭固定從 +x/+z 看：只做南、東兩側
    { n: ROWS, f: s => [COLS + E, s], g: s => [COLS - 0.001, s] },
  ];
  for (const ed of edges) {
    const ss = samples(ed.n);
    for (let k = 0; k < ss.length - 1; k++) {
      const s0 = ss[k], s1 = ss[k + 1];
      const [x0, z0] = ed.f(s0), [x1, z1] = ed.f(s1);
      const h0 = Math.min(WATER_Y, hFn(...ed.g(s0))), h1 = Math.min(WATER_Y, hFn(...ed.g(s1)));
      if (h0 >= WATER_Y && h1 >= WATER_Y) continue;
      const t0 = cT0.copy(_topS).lerp(_topD, ss01((WATER_Y - h0 - 0.1) / 0.5)), t1 = cT1.copy(_topS).lerp(_topD, ss01((WATER_Y - h1 - 0.1) / 0.5));
      const b0 = cB.copy(t0).lerp(_deep, ss01((WATER_Y - h0) / 0.7)).clone();
      const b1 = cB.copy(t1).lerp(_deep, ss01((WATER_Y - h1) / 0.7)).clone();
      p.push(x0, WATER_Y, z0, x1, WATER_Y, z1, x0, h0, z0, x1, WATER_Y, z1, x1, h1, z1, x0, h0, z0);
      c.push(t0.r, t0.g, t0.b, t1.r, t1.g, t1.b, b0.r, b0.g, b0.b, t1.r, t1.g, t1.b, b1.r, b1.g, b1.b, b0.r, b0.g, b0.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const m = new THREE.Mesh(g, material); m.renderOrder = 1;
  return m;
}
