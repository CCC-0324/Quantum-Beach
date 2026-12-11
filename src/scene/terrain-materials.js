// ████████████████████████████████████████████████████████████
// src/scene/terrain-materials.js — 地形程序化質感（原型 § 03，全部 TSL、不用貼圖）
//   沙地風紋＋濕沙邊、斑駁草地＋小花、石板石地（約 45% 格子無裂痕、青苔只在裂痕）、土層／岩層剖面、
//   深海海床斜坡。全部經由 render/materials.js 的 toon()，所以自動套用夜晚遮罩與水下色調。
//   注意：原型的世界座標以地圖左上角為原點；這裡用 MAP_P（world + 半張地圖）重現同一份紋路。
//   材質在第一次呼叫 getTerrainMaterials() 時建立，所有地圖共用（換圖不必重新編譯 shader）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, vec2, vec3, float, color, mix, smoothstep, sin, max, fract, dot, step, floor,
  positionWorld, normalLocal, positionGeometry, mx_noise_float, mx_worley_noise_vec2,
} from 'three/tsl';
import { COLS, ROWS, TILE_TOP, TERRAIN_KEYS } from '../core/units.js';
import { toon, unlit } from '../render/materials.js';

// 原型座標（地圖左上角 = 0）
const MAP_P = positionWorld.add(vec3(COLS / 2, 0, ROWS / 2));

// 土層剖面：微縮模型側面的條紋泥土
const soilNode = Fn(() => {
  const n = mx_noise_float(MAP_P.mul(vec3(2.0, 6.0, 2.0))).mul(0.18);
  const band = smoothstep(0.3, 0.7, fract(MAP_P.y.mul(3.0).add(n)));
  return mix(color('#6a4a31'), color('#8d6c4a'), band);
})();

// 每個方塊帶兩個 instanced attribute：tileColor（每格色偏）、tileNbr（四邊鄰格是否較低：x 北 -z、y 東 +x、z 南 +z、w 西 -x）
function edgeFactor(nb, width, jitter) {
  const g = positionGeometry;
  const f = (n, d) => n.mul(float(1).sub(smoothstep(0.0, width, d.add(jitter))));
  return max(max(f(nb.x, g.z.add(0.5)), f(nb.y, float(0.5).sub(g.x))), max(f(nb.z, float(0.5).sub(g.z)), f(nb.w, g.x.add(0.5))));
}

// 沙地：風吹出的細紋 + 細砂顆粒 + 零星貝殼碎與深色砂粒；靠水的邊是一圈顏色較深的濕沙
const sandTop = Fn(([tc, nb, wetAmt]) => {
  const p = MAP_P.xz;
  const warp = mx_noise_float(p.mul(1.3)).mul(2.4);
  const r = sin(p.x.mul(0.8).add(p.y.mul(0.5)).mul(13.0).add(warp));
  const wet = edgeFactor(nb, 0.32, mx_noise_float(p.mul(6.0)).mul(0.07)).mul(wetAmt);
  const dry = float(1).sub(wet);
  const crest = smoothstep(0.55, 1.0, r).mul(dry), trough = float(1).sub(smoothstep(-1.0, -0.25, r)).mul(dry);
  const grain = mx_noise_float(p.mul(34.0)).mul(0.12).add(mx_noise_float(p.mul(85.0)).mul(0.09));
  const col = tc.mul(float(1).add(grain).add(crest.mul(0.16)).sub(trough.mul(0.14))).toVar();
  col.assign(mix(col, color('#fff7e2'), step(0.42, mx_noise_float(p.mul(46.0).add(7.3))).mul(0.55)));
  col.assign(mix(col, color('#a8885a'), step(0.44, mx_noise_float(p.mul(58.0).add(31.7))).mul(0.5)));
  col.assign(mix(col, col.mul(vec3(0.58, 0.54, 0.48)), wet.mul(0.9)));
  return col;
});

// 草地：深淺兩種綠的大塊斑駁 + 細草紋 + 零星小白花、小黃花；往下掉的邊有一圈亮一點的草緣
const grassTop = Fn(([tc, nb]) => {
  const p = MAP_P.xz;
  const patch = mx_noise_float(p.mul(0.9)).mul(0.6).add(mx_noise_float(p.mul(2.7)).mul(0.3));
  const col = mix(tc.mul(vec3(0.5, 0.62, 0.56)), tc.mul(vec3(1.16, 1.08, 0.74)), smoothstep(-0.3, 0.3, patch)).toVar();
  const blade = mx_noise_float(p.mul(68.0));
  const streak = mx_noise_float(vec2(p.x.mul(130.0), p.y.mul(34.0)));
  col.assign(col.mul(float(1).add(blade.mul(0.28)).add(streak.mul(0.22))));
  const flower = step(0.3, mx_noise_float(p.mul(4.0).add(3.1))).mul(step(0.42, mx_noise_float(p.mul(24.0).add(9.0))));
  col.assign(mix(col, mix(color('#fff1a6'), color('#fbfbf6'), step(0.0, mx_noise_float(p.mul(7.0).add(1.7)))), flower.mul(0.92)));
  col.assign(mix(col, col.mul(1.3), edgeFactor(nb, 0.085, blade.mul(0.02)).mul(0.8)));
  return col;
});

// 石地：整塊岩面，偶有裂痕（45% 沒有、35% 一道左右、15% 兩道左右、5% 較多），青苔只長在裂痕裡
const stoneTop = Fn(([tc, nb]) => {
  const p = MAP_P.xz;
  const w = mx_worley_noise_vec2(p.mul(3.4));
  const seam = float(1).sub(smoothstep(0.03, 0.12, w.y.sub(w.x)));
  const h = fract(sin(dot(floor(p), vec2(127.1, 311.7))).mul(43758.5453));
  const thr = float(9.0).sub(step(0.45, h).mul(8.6)).sub(step(0.8, h).mul(0.14)).sub(step(0.95, h).mul(0.3));
  const crack = seam.mul(smoothstep(thr, thr.add(0.06), mx_noise_float(p.mul(1.9).add(23.0))));
  const tone = mx_noise_float(p.mul(1.7)).mul(0.18).add(float(1).sub(smoothstep(0.0, 0.5, w.x)).mul(0.05));
  const col = tc.mul(float(1).add(tone).add(mx_noise_float(p.mul(60.0)).mul(0.12))).toVar();
  col.assign(mix(col, color('#858b93'), step(0.4, mx_noise_float(p.mul(72.0).add(5.0))).mul(0.5)));
  const moss = smoothstep(0.05, 0.45, mx_noise_float(p.mul(1.4).add(11.0)));
  col.assign(mix(col, mix(color('#4a4f57'), color('#4d7d3f'), moss), crack.mul(0.92)));
  col.assign(mix(col, col.mul(1.12), edgeFactor(nb, 0.06, float(0)).mul(0.6)));
  return col;
});

// 石地側面：灰色岩層（取代土層）
const rockNode = Fn(() => {
  const n = mx_noise_float(MAP_P.mul(vec3(3.0, 9.0, 3.0))).mul(0.25);
  const band = smoothstep(0.25, 0.75, fract(MAP_P.y.mul(4.5).add(n)));
  return mix(color('#7c828a'), color('#a2a7ae'), band).mul(float(1).add(mx_noise_float(MAP_P.mul(40.0)).mul(0.05)));
})();

function makeTileMaterial(key) {
  const topY = TILE_TOP[key];
  const tc = attribute('tileColor', 'vec3'), nb = attribute('tileNbr', 'vec4');
  const wp = MAP_P;
  const topF = smoothstep(0.35, 0.85, normalLocal.y);
  const below = float(topY).sub(wp.y);
  const jag = mx_noise_float(vec2(wp.x.add(wp.z).mul(10.0), wp.y.mul(2.0))).mul(0.03);
  const bandTo = (bandCol, band, under) => mix(bandCol, under, smoothstep(band - 0.01, band + 0.01, below.add(jag)));
  let top, side;
  if (key === '1') { top = sandTop(tc, nb, float(1)); side = bandTo(tc.mul(0.86), 0.13, soilNode); }
  else if (key === '2') { top = grassTop(tc, nb); side = bandTo(tc.mul(0.7), 0.075, soilNode); }
  else if (key === '3') { top = stoneTop(tc, nb); side = rockNode; }
  else if (key === '0') { top = sandTop(tc, nb, float(0)); side = bandTo(tc.mul(0.84), 0.13, soilNode); }
  else { top = tc.mul(float(1).add(mx_noise_float(wp.xz.mul(20.0)).mul(0.06))); side = soilNode; }
  return toon({ colorNode: mix(side, top, topF), name: 'Tile' + key });
}

// 深海海床（含交界斜坡）：越高越接近淺海的濕沙色，越深越是深海海床色；地圖外緣的剖面是土層
function makeSeabedMaterial() {
  const wp = MAP_P, tc = attribute('tileColor', 'vec3');
  const grain = mx_noise_float(wp.xz.mul(20.0)).mul(0.06).add(mx_noise_float(wp.xz.mul(55.0)).mul(0.05));
  const deepCol = tc.mul(float(1).add(grain));
  const sand = color('#cdb482').mul(float(1).add(grain.mul(1.4)));
  const streak = mx_noise_float(vec2(wp.x.add(wp.z).mul(3.0), wp.y.mul(26.0))).mul(0.05);
  const k = smoothstep(-0.5, -0.04, wp.y.add(streak));
  const top = mix(deepCol, sand, k);
  return toon({ colorNode: mix(soilNode, top, smoothstep(0.3, 0.7, normalLocal.y)), name: 'Seabed' });
}

let cache = null;
/** 所有地圖共用的地形材質（第一次呼叫時建立） */
export function getTerrainMaterials() {
  if (cache) return cache;
  const tiles = {};
  for (const k of TERRAIN_KEYS) tiles[k] = makeTileMaterial(k);
  cache = {
    tiles,
    seabed: makeSeabedMaterial(),
    plinth: toon({ color: 0x8a6846, name: 'Plinth' }),
    grass: toon({ color: 0xffffff, name: 'GrassBlade' }),     // 每根草的顏色用 instanceColor
    pebble: toon({ color: 0xffffff, name: 'Pebble' }),
    waterSide: unlit({ vertexColors: true, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, name: 'WaterSide' }),
  };
  return cache;
}
