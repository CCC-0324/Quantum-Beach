// ═══════════════════════════════════════════════════════════════════════════
// geometry/meat.js — 帶骨肉塊（v1.1 § 15 drawMeatObject；海鷗、螃蟹、漁網掉落物）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 凹凸的肉塊（橙紅、帶油花與焦痕）＋ 從一側伸出的骨頭（骨幹 + 末端兩顆關節球）。
// ‧ 長軸沿 +X：肉塊在 -X 側、骨頭朝 +X 斜上伸出。總長約 1，幾何中心在肉塊中央附近。
// ═══════════════════════════════════════════════════════════════════════════
import { IcosahedronGeometry, CylinderGeometry, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise3, fbm3, smoothstep } from '../lib/rng.js';
import { MeshBuilder, rgb, mixRgb } from '../lib/geo.js';

const MEAT = rgb(0xc8622a);
const MEAT_DARK = rgb(0x8a3a10);
const MEAT_LIGHT = rgb(0xe08850);
const FAT = rgb(0xf2d2b0);
const BONE = rgb(0xeee0c0);
const BONE_SHADE = rgb(0xc4ad7f);

export function createMeatGeometry() {
  const mb = new MeshBuilder();

  // 肉塊：扁卵形 icosphere + 雜訊擾動
  let ico = new IcosahedronGeometry(1, 3);
  ico.deleteAttribute('uv'); ico.deleteAttribute('normal');
  ico = mergeVertices(ico);
  const P = ico.getAttribute('position');
  const v = new Vector3();
  const base = mb.vertexCount;
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const n = fbm3(v.x * 1.6, v.y * 1.6, v.z * 1.6, 61, 3);
    v.multiplyScalar(1 + n * 0.14);
    // 肉塊形狀：往骨頭方向（+X）收窄，像雞腿
    const taper = 1 - smoothstep(-0.2, 1, v.x) * 0.35;
    v.set(v.x * 0.42 - 0.12, v.y * 0.3 * taper, v.z * 0.34 * taper);
    // 顏色：油花紋 + 焦痕 + 頂面受光
    const marble = Math.pow(Math.abs(noise3(v.x * 9, v.y * 9, v.z * 9, 7)), 3);
    const sear = smoothstep(0.2, 0.7, noise3(v.x * 5 + 3, v.y * 5, v.z * 5, 13));
    let c = mixRgb(MEAT, MEAT_LIGHT, smoothstep(-0.1, 0.3, v.y) * 0.5);
    c = mixRgb(c, MEAT_DARK, sear * 0.6);
    c = mixRgb(c, FAT, smoothstep(0.08, 0.25, marble) * 0.75);
    mb.vertex(v.x, v.y, v.z, c);
  }
  const I = ico.index.array;
  for (let i = 0; i < I.length; i += 3) mb.tri(base + I[i], base + I[i + 1], base + I[i + 2]);
  ico.dispose();

  // 骨幹：從肉塊伸出，斜上
  const boneDir = new Vector3(1, 0.42, 0.08).normalize();
  const boneStart = new Vector3(0.18, 0.02, 0);
  const boneLen = 0.42;
  const cyl = new CylinderGeometry(1, 1.12, 1, 10, 4);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), boneDir);
  const mid = boneStart.clone().addScaledVector(boneDir, boneLen / 2);
  mb.addGeometry(cyl, {
    matrix: new Matrix4().compose(mid, q, new Vector3(0.052, boneLen, 0.052)),
    color: (p) => mixRgb(BONE, BONE_SHADE, smoothstep(0.05, -0.08, p.y - mid.y) * 0.6),
  });
  cyl.dispose();

  // 關節球（末端兩顆，v1.1 造型）
  const ball = new IcosahedronGeometry(1, 2);
  const end = boneStart.clone().addScaledVector(boneDir, boneLen);
  const side = new Vector3().crossVectors(boneDir, new Vector3(0, 1, 0)).normalize();
  for (const [off, s] of [[0.055, 0.075], [-0.055, 0.068]]) {
    const c = end.clone().addScaledVector(side, off).addScaledVector(boneDir, 0.01);
    mb.addGeometry(ball, {
      matrix: new Matrix4().compose(c, new Quaternion(), new Vector3(s, s, s)),
      color: (p) => mixRgb(BONE, BONE_SHADE, smoothstep(0.03, -0.06, p.y - c.y) * 0.5),
    });
  }
  // 肉與骨交界的一圈白色筋膜
  mb.addGeometry(ball, {
    matrix: new Matrix4().compose(boneStart.clone().addScaledVector(boneDir, 0.02), q, new Vector3(0.08, 0.04, 0.08)),
    color: FAT,
  });
  ball.dispose();

  const g = mb.build();
  return g;
}
