// ═══════════════════════════════════════════════════════════════════════════
// src/scene/terrain.js — 地形網格 + TSL 程序紋理
// ───────────────────────────────────────────────────────────────────────────
// ‧ 依地形分 4 個合併 mesh（sand / grass / stone / seabed），每個一個 draw call。
// ‧ 正面（A）與背面（B，翻轉過場用）共用同一份 geometry，只有材質的量子係數不同：
//     A：q = uQuantum      B：q = 1 − uQuantum
// ‧ 程序紋理一律以「靜止座標」（geometry 的 position，翻轉時隨地圖一起轉）計算：
//     沙地：細顆粒、風紋、靠海側漸深成濕沙、靠草偏淺（v1.1 __sandProximityOffset）
//     草地：色塊斑駁、蕨葉紋（v1.1 __patternGrass）、靠沙地邊緣零星沙點
//     石地：晶體裂紋（v1.1 __patternStone）、斑點
//     海床：沙紋、深處變暗、淺海焦散光紋（只在一般世界）
// ‧ v1.1 的每格色偏（__tileColorOffset）以頂點屬性 aOffset 帶入，同種地形之間平滑內插。
// ‧ 量子配色：保留紋理的明度變化、換成 COLOR_QUANTUM 色相（quantumRecolor）。
// ‧ 側面明暗交給光照（太陽從螢幕右上 → +X 面亮、+Z 面暗）；材質只加往下變暗的漸層。
// ‧ 材質由 ctx.materials.toon({ unique: true }) 取得，改 colorNode 後經 materials.adopt()
//   套上夜晚遮罩；暗度錨點用靜止座標 xz（翻轉中夜晚光圈跟著地圖走）。
// ═══════════════════════════════════════════════════════════════════════════
import { BufferGeometry, BufferAttribute, Mesh, Group } from 'three/webgpu';
import {
  attribute, positionGeometry, positionLocal, float, vec2, vec3, vec4, mix, smoothstep, step, texture,
  sin, cos, floor, fract, abs, dot, length, clamp, max, uniform,
} from 'three/tsl';
import { buildTerrainGeometry, TERRAIN_GROUPS } from './terrainGeometry.js';
import { SCENE_COLORS as C, QUANTUM_TOP } from './palette.js';
import {
  srgb, toLinear, luma, hash12, hash22, valueNoise, fbm3, worley2, fieldUV, decodeSD, finalizeMaterial, detailFade,
} from './tslUtil.js';
import { FIELD_SD_RANGE, FIELD_DEPTH_RANGE } from './fields.js';

/** 線段距離 */
const sdSegment = (p, a, b) => {
  const pa = p.sub(a), ba = b.sub(a);
  const h = clamp(dot(pa, ba).div(dot(ba, ba)), 0, 1);
  return length(pa.sub(ba.mul(h)));
};

/** 量子配色：保留明度變化（相對參考色的明度比），換成量子色相 */
const quantumRecolor = (colN, refN, qBase) => qBase.mul(clamp(luma(colN).div(max(luma(refN), 0.001)), 0.35, 1.6));

/**
 * 建立某一組地形的材質。
 * @param {any} mats  ctx.materials
 * @param {'sand'|'grass'|'stone'|'seabed'} group
 * @param {import('three').Texture} fieldTex
 * @param {any} sideQ  量子係數節點（A 面 uQuantum、B 面 1 − uQuantum）
 */
function makeTerrainMaterial(mats, group, fieldTex, sideQ) {
  const U = mats.uniforms;
  const m = mats.toon({ color: '#ffffff', unique: true, name: `m2-terrain-${group}` });
  m.flatShading = true;

  const q = sideQ;
  const aYQ = attribute('aYQ', 'float');
  m.positionNode = vec3(positionLocal.x, mix(positionLocal.y, aYQ, q), positionLocal.z);

  const P = positionGeometry;
  const xz = P.xz;
  const kind = attribute('aKind', 'float');
  const off = attribute('aOffset', 'float').div(255);
  const top = attribute('aTop', 'vec2');
  const ttype = attribute('aType', 'float');
  const yNow = mix(P.y, aYQ, q);
  const topNow = mix(top.x, top.y, q);
  const below = max(topNow.sub(yNow), 0);
  const isWall = step(0.5, kind).mul(step(kind, 1.5));
  const isBottom = step(1.5, kind);

  const f = texture(fieldTex, fieldUV(xz));
  const sdLand = decodeSD(f.r, FIELD_SD_RANGE);
  const depth = f.g.mul(FIELD_DEPTH_RANGE);
  const sdGrass = decodeSD(f.b, FIELD_SD_RANGE);
  const sdSand = decodeSD(f.a, FIELD_SD_RANGE);

  // 側面：往下變暗 + 水平地層紋
  const wallAO = float(1).sub(smoothstep(0.0, 1.5, below).mul(0.42));
  const strata = valueNoise(vec2(xz.x.add(xz.y).mul(1.7), yNow.mul(11))).sub(0.5).mul(0.08);
  const lip = float(1).sub(smoothstep(0.0, 0.07, below)); // 頂緣（倒角下方一小段）

  let colN, refN, qBase;

  if (group === 'sand') {
    const top0 = srgb(C.sand.top).add(off);
    const g = hash12(floor(xz.mul(26)));
    const fine = valueNoise(xz.mul(30)).sub(0.5).mul(0.07).mul(detailFade(xz, 30));
    const grains = step(0.93, g).mul(-0.1).add(step(g, 0.04).mul(0.06)).mul(detailFade(xz, 26));
    const r = sin(dot(xz, vec2(0.83, 0.55)).mul(34).add(valueNoise(xz.mul(2.2)).mul(5.0)));
    const ripple = smoothstep(0.55, 1.0, r).mul(0.05).sub(smoothstep(-1.0, -0.55, r).mul(0.025)).mul(detailFade(xz, 8));
    // 濕沙：靠海約半格逐漸變深；邊緣以雜訊打散，岸邊最後一小段更深（剛被浪打濕）
    const wetD = sdLand.negate().add(valueNoise(xz.mul(3.3)).sub(0.5).mul(0.22));
    const wet = float(1).sub(smoothstep(0.08, 0.78, wetD)).mul(step(sdLand, 0.08))
      .add(float(1).sub(smoothstep(0.0, 0.12, wetD)).mul(0.35)).min(1);
    const nearGrass = float(1).sub(smoothstep(0.0, 0.8, sdGrass)).mul(0.03);
    const dry = top0.mul(float(1).add(fine).add(grains).add(nearGrass).add(ripple.mul(float(1).sub(wet))));
    const wetC = srgb(C.sand.wet).add(off.mul(0.6)).mul(float(1).add(fine.mul(0.6)).add(grains.mul(0.5)));
    const topCol = mix(dry, wetC, wet.mul(0.8));
    const side = mix(srgb(C.sand.side), srgb('#a3804f'), smoothstep(0.35, 1.3, below)).add(off)
      .mul(wallAO).mul(float(1).add(strata).add(fine.mul(0.5)));
    colN = mix(mix(topCol, side, isWall), srgb(C.base), isBottom);
    refN = srgb(C.sand.top);
    qBase = srgb(QUANTUM_TOP['1']);
  } else if (group === 'grass') {
    const top0 = srgb(C.grass.top).add(off);
    const mott = fbm3(xz.mul(1.25));
    const patch = smoothstep(0.32, 0.7, mott);
    const fine = valueNoise(xz.mul(22)).sub(0.5).mul(0.09).mul(detailFade(xz, 22));
    let col = mix(top0.mul(0.9), top0.mul(1.1).add(vec3(0.02, 0.03, 0.0)), patch).mul(float(1).add(fine));
    // 蕨葉紋：每 0.6u 一格，一根主莖 + 3 片側葉（v1.1 PATTERN_STYLE[2] = 12% 深綠）
    const cs = 1 / 0.6;
    const cell = floor(xz.mul(cs));
    const lp = fract(xz.mul(cs)).sub(0.5);
    const h = hash22(cell);
    const ang = h.x.mul(6.2832);
    const dir = vec2(cos(ang), sin(ang));
    const nrm = vec2(dir.y.negate(), dir.x);
    const a = h.yx.sub(0.5).mul(0.22);
    const b = a.add(dir.mul(0.34));
    let d = sdSegment(lp, a, b);
    for (let l = 0; l < 3; l++) {
      const t = 0.3 + l * 0.25;
      const s = l % 2 === 0 ? 1 : -1;
      const base = mix(a, b, t);
      d = d.min(sdSegment(lp, base, base.add(nrm.mul(0.11 * s))));
    }
    const fernOn = step(0.35, hash12(cell.add(vec2(7.0, 3.0)))); // 部分格子沒有蕨葉
    const fern = float(1).sub(smoothstep(0.018, 0.036, d)).mul(fernOn).mul(detailFade(xz, 16));
    col = mix(col, srgb(C.grass.vein), fern.mul(0.16));
    // 靠沙地邊緣的零星沙點
    const nearSand = float(1).sub(smoothstep(0.0, 0.36, sdSand));
    const spk = step(float(1).sub(nearSand.mul(0.3)), hash12(floor(xz.mul(20)))).mul(detailFade(xz, 20).mul(0.6).add(0.4));
    const topCol = mix(col, srgb(C.sand.top).mul(0.97), spk.mul(0.9));
    const side = mix(srgb(C.grass.side).add(off), srgb(C.grass.soil), smoothstep(0.22, 0.5, below))
      .mul(wallAO).mul(float(1).add(strata).add(fine.mul(0.5)));
    const sideWithLip = mix(side, top0.mul(0.92), lip.mul(0.8));
    colN = mix(mix(topCol, sideWithLip, isWall), srgb(C.base), isBottom);
    refN = srgb(C.grass.top);
    qBase = srgb(QUANTUM_TOP['2']);
  } else if (group === 'stone') {
    const top0 = srgb(C.stone.top).add(off);
    const w = worley2(xz.mul(3.1));
    const edge = w.y.sub(w.x);
    const crackMask = smoothstep(0.42, 0.62, valueNoise(xz.mul(1.6).add(vec2(9.1, 2.3))));
    const crack = float(1).sub(smoothstep(0.0, 0.055, edge)).mul(crackMask).mul(detailFade(xz, 24).mul(0.6).add(0.4));
    const sp = hash12(floor(xz.mul(16)));
    const specks = step(0.9, sp).mul(-0.12).add(step(sp, 0.06).mul(0.07)).mul(detailFade(xz, 16));
    const mott = fbm3(xz.mul(2.1)).sub(0.5).mul(0.14);
    let col = top0.mul(float(1).add(mott).add(specks));
    col = mix(col, srgb(C.stone.crack), crack.mul(0.45));
    const layers = sin(yNow.mul(38).add(valueNoise(xz.mul(3)).mul(3))).mul(0.035);
    const side = srgb(C.stone.side).add(off).mul(wallAO).mul(float(1).add(strata.mul(1.5)).add(layers).add(specks.mul(0.6)));
    colN = mix(mix(col, side, isWall), srgb(C.base), isBottom);
    refN = srgb(C.stone.top);
    qBase = srgb(QUANTUM_TOP['3']);
  } else { // seabed
    const deepK = smoothstep(0.45, 1.35, depth);
    const bed = mix(srgb(C.seabed.shallow), srgb(C.seabed.deep), deepK);
    const r = sin(dot(xz, vec2(0.6, 0.8)).mul(21).add(valueNoise(xz.mul(3.0)).mul(4.0)));
    const tex = float(1).add(r.mul(0.045)).add(valueNoise(xz.mul(24)).sub(0.5).mul(0.06).mul(detailFade(xz, 24)))
      .add(step(0.95, hash12(floor(xz.mul(14)))).mul(-0.12).mul(detailFade(xz, 14)));
    // 焦散光紋（一般世界的淺海）：兩層 domain-warp 的 Worley 邊緣，交會處更亮，整體再以低頻雜訊打散
    const t = U.uTime.mul(0.001);
    const p = xz.mul(2.1);
    const warp = vec2(
      valueNoise(p.mul(0.7).add(vec2(t.mul(0.25), 0.0))),
      valueNoise(p.mul(0.7).add(vec2(5.2, t.mul(-0.2)))),
    ).sub(0.5).mul(1.6);
    const w1 = worley2(p.add(warp).add(vec2(t.mul(0.15), t.mul(0.05))));
    const w2 = worley2(p.mul(1.31).sub(warp.mul(0.8)).add(vec2(t.mul(-0.07), t.mul(0.13))));
    const e1 = float(1).sub(smoothstep(0.0, 0.3, w1.y.sub(w1.x)));
    const e2 = float(1).sub(smoothstep(0.0, 0.3, w2.y.sub(w2.x)));
    const c1 = e1.mul(e1), c2 = e2.mul(e2);
    const patchy = smoothstep(0.2, 0.8, valueNoise(xz.mul(0.6).add(vec2(t.mul(0.05), 0.0)))).mul(0.55).add(0.45);
    const caus = c1.mul(0.5).add(c2.mul(0.4)).add(c1.mul(c2).mul(0.9)).mul(patchy);
    const causAmt = float(1).sub(smoothstep(0.3, 1.1, depth)).mul(float(1).sub(isWall)).mul(float(1).sub(isBottom));
    // 水下吸收：越深越偏青藍（讓上方半透明水面的顏色更飽和）
    const absorb = mix(vec3(1, 1, 1), vec3(0.5, 0.8, 0.92), smoothstep(0.0, 0.45, depth));
    const topCol = bed.mul(tex).mul(absorb).add(vec3(0.8, 1.0, 0.95).mul(caus.mul(0.34).mul(causAmt)));
    const side = mix(srgb(C.seabed.side), srgb(C.seabed.deep).mul(0.8), smoothstep(0.2, 1.2, below)).mul(wallAO).mul(float(1).add(strata))
      .mul(mix(vec3(1, 1, 1), vec3(0.45, 0.72, 0.88), smoothstep(0.0, 0.45, depth)));
    colN = mix(mix(topCol, side, isWall), srgb(C.base), isBottom);
    refN = bed;
    // 量子世界：水格是平地，淺海亮紫、深海深紫黑；紋理只保留沙紋明暗（不含焦散）
    qBase = mix(srgb(QUANTUM_TOP['-1']), srgb(QUANTUM_TOP['0']), step(-0.5, ttype));
    const colQ0 = mix(qBase.mul(tex), qBase.mul(wallAO).mul(float(1).add(strata)), isWall);
    const colQ = mix(colQ0, srgb(C.base), isBottom);
    const out = mix(colN, colQ, q);
    return finalizeMaterial(mats, m, { colorNode: vec4(toLinear(out), 1), darkAnchor: positionGeometry.xz });
  }

  const colQ = mix(quantumRecolor(colN, refN, qBase), srgb(C.base), isBottom);
  const out = mix(colN, colQ, q);
  return finalizeMaterial(mats, m, { colorNode: vec4(toLinear(out), 1), darkAnchor: positionGeometry.xz });
}

function makeGeometry(data) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(data.position, 3));
  g.setAttribute('aYQ', new BufferAttribute(data.aYQ, 1));
  g.setAttribute('aOffset', new BufferAttribute(data.aOffset, 1));
  g.setAttribute('aTop', new BufferAttribute(data.aTop, 2));
  g.setAttribute('aKind', new BufferAttribute(data.aKind, 1));
  g.setAttribute('aType', new BufferAttribute(data.aType, 1));
  g.setIndex(new BufferAttribute(data.index, 1));
  g.computeVertexNormals(); // flatShading 會改用導數法線；這份只給需要 normal 屬性的節點備用
  g.computeBoundingSphere();
  return g;
}

/**
 * @param {any} ctx  ViewContext
 * @param {{ fieldTex: import('three').Texture }} tex
 */
export function createTerrain(ctx, tex) {
  const mats = ctx.materials;
  const U = mats.uniforms;
  const qA = U.uQuantum;
  const qB = float(1).sub(U.uQuantum);

  const sides = { A: new Group(), B: new Group() };
  sides.A.name = 'M2-Terrain-A';
  sides.B.name = 'M2-Terrain-B';
  const materials = { A: {}, B: {} };
  const meshes = { A: {}, B: {} };
  for (const g of TERRAIN_GROUPS) {
    materials.A[g] = makeTerrainMaterial(mats, g, tex.fieldTex, qA);
    materials.B[g] = makeTerrainMaterial(mats, g, tex.fieldTex, qB);
    for (const s of ['A', 'B']) {
      const mesh = new Mesh(new BufferGeometry(), materials[s][g]);
      mesh.name = `M2-${g}-${s}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      sides[s].add(mesh);
      meshes[s][g] = mesh;
    }
  }

  let geometries = {};

  return {
    sides,
    meshes,
    materials,
    /** 依地圖重建 geometry（舊 geometry 全部 dispose） */
    build(map, offsets) {
      const data = buildTerrainGeometry(map, offsets);
      for (const g of TERRAIN_GROUPS) {
        geometries[g]?.dispose();
        const d = data[g];
        geometries[g] = d.vertexCount ? makeGeometry(d) : new BufferGeometry();
        for (const s of ['A', 'B']) {
          meshes[s][g].geometry = geometries[g];
          meshes[s][g].visible = d.vertexCount > 0;
        }
      }
      return data;
    },
    /** 統計（測試台顯示用） */
    stats() {
      let v = 0, t = 0;
      for (const g of TERRAIN_GROUPS) {
        const geo = geometries[g];
        if (!geo || !geo.index) continue;
        v += geo.attributes.position.count; t += geo.index.count / 3;
      }
      return { vertices: v, triangles: t };
    },
    dispose() {
      for (const g of TERRAIN_GROUPS) geometries[g]?.dispose();
      geometries = {};
      for (const s of ['A', 'B']) for (const g of TERRAIN_GROUPS) materials[s][g].dispose();
      sides.A.removeFromParent();
      sides.B.removeFromParent();
    },
  };
}
