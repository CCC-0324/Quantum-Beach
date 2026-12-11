// ═══════════════════════════════════════════════════════════════════════════
// src/scene/highlight.js — 格子四角括號高亮 + 製作提示框與浮動箭頭
// ───────────────────────────────────────────────────────────────────────────
// v1.1 對照：
//   ‧ 懸停（§ 20 drawTile）：四個角各一個 L，臂長 = 邊長 × 0.3；
//       一般 = 白色（v1.1 透明，3D 版依需求改為白色）線寬 2.2 px；
//       投擲模式 = rgba(255,120,60,.92) 線寬 3 px。
//   ‧ 提示框（drawBasketCraftHint / drawNetCraftHint / drawSandcastleHint）：
//       臂長 10 px（≈ 邊長 0.32）、線寬 2 px；
//       綠 rgba(60,220,80,.85)（可製作籃子）、藍 rgba(70,160,255,.85)（可製作漁網）、
//       白 rgba(255,255,255,.92)（可蓋沙堡）；
//       格子上方 18 px 處有 16×10 px 的向下三角箭頭，sin(now·0.0025)·5 px 上下浮動。
// 實作：括號 = 1 個 InstancedMesh（每格一片 quad，L 形在 fragment 內算），
//       箭頭 = 1 個 InstancedMesh（螢幕平面的三角形 + 外框），兩者各 1 draw call。
// 夜晚：依所在格的黑暗程度變暗（darkAnchor = 'object'，同 v1.1 畫在格子上）。
// ═══════════════════════════════════════════════════════════════════════════
import {
  BufferGeometry, BufferAttribute, InstancedMesh, InstancedBufferAttribute, Matrix4,
} from 'three/webgpu';
import {
  attribute, uv, float, vec2, vec4, min, abs, max, step, smoothstep, fwidth, uniform, sin, vec3,
  positionLocal,
} from 'three/tsl';
import { TOP_Y, HALF_COLS, HALF_ROWS } from '../core/units.js';
import { SCREEN_RIGHT, SCREEN_UP } from '../render/camera.js';
import { hexToRGB } from './palette.js';
import { finalizeMaterial } from './tslUtil.js';

const PX = 39.6;           // v1.1 像素 / unit（螢幕平面）
const EDGE_PX = Math.hypot(28, 14); // v1.1 菱形邊長 ≈ 31.3 px
const MARGIN = 0.08;       // quad 比格子大一點，讓線寬能跨出邊緣

/** 高亮種類 → 樣式（rgba 0..1、臂長比例、線寬 px） */
export const HIGHLIGHT_STYLES = Object.freeze({
  normal: { rgba: [1, 1, 1, 0.85], arm: 0.3, widthPx: 2.2 },
  throw: { rgba: [1, 120 / 255, 60 / 255, 0.92], arm: 0.3, widthPx: 3.0 },
  basket: { rgba: [60 / 255, 220 / 255, 80 / 255, 0.85], arm: 10 / EDGE_PX, widthPx: 2.0,
    arrowFill: [40 / 255, 210 / 255, 70 / 255, 0.92], arrowStroke: [10 / 255, 80 / 255, 20 / 255, 0.7] },
  net: { rgba: [70 / 255, 160 / 255, 1, 0.85], arm: 10 / EDGE_PX, widthPx: 2.0,
    arrowFill: [55 / 255, 150 / 255, 1, 0.92], arrowStroke: [15 / 255, 55 / 255, 120 / 255, 0.7] },
  sandcastle: { rgba: [1, 1, 1, 0.92], arm: 10 / EDGE_PX, widthPx: 2.0,
    arrowFill: [1, 1, 1, 0.95], arrowStroke: [120 / 255, 120 / 255, 120 / 255, 0.7] },
});
/** 提示種類的別名 */
export const HINT_ALIASES = Object.freeze({ green: 'basket', blue: 'net', white: 'sandcastle' });
export const HINT_TYPES = Object.freeze(['basket', 'net', 'sandcastle']);

const lin = (c) => c ** 2.2;

function bracketGeometry() {
  const g = new BufferGeometry();
  const h = 0.5 + MARGIN;
  g.setAttribute('position', new BufferAttribute(new Float32Array([-h, 0, -h, h, 0, -h, -h, 0, h, h, 0, h]), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

/** 箭頭：外框三角（aFill = 0）+ 內部三角（aFill = 1），位於螢幕平面；原點 = 箭頭上緣中點 */
function arrowGeometry() {
  const R = SCREEN_RIGHT, Up = SCREEN_UP;
  const pt = (x, y) => [R.x * x / PX + Up.x * y / PX, R.y * x / PX + Up.y * y / PX, R.z * x / PX + Up.z * y / PX];
  const o = 1.2; // 外框寬 px
  const outer = [pt(-8 - o * 1.6, o * 0.8), pt(8 + o * 1.6, o * 0.8), pt(0, -10 - o * 1.9)];
  const inner = [pt(-8 + 0.4, -0.3), pt(8 - 0.4, -0.3), pt(0, -10 + 0.8)];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([...outer.flat(), ...inner.flat()]), 3));
  g.setAttribute('aFill', new BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 1]), 1));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(18).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex([0, 2, 1, 3, 5, 4]);
  return g;
}

export function createHighlight(ctx) {
  const mats = ctx.materials;
  const MAX = 4;
  const uNow = uniform(0);

  // ── 括號 ──
  const bGeo = bracketGeometry();
  const bColor = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  const bShape = new InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  bGeo.setAttribute('aColor', bColor);
  bGeo.setAttribute('aShape', bShape);
  const bMat = mats.unlit({ unique: true, transparent: true, depthWrite: false, name: 'm2-highlight', darkAnchor: 'object' });
  {
    const col = attribute('aColor', 'vec4');
    const shape = attribute('aShape', 'vec2'); // (臂長比例, 半線寬 unit)
    const p = uv().mul(1 + 2 * MARGIN).sub(MARGIN); // 格子局部 0..1
    const hw = shape.y;
    const arm = shape.x;
    const ex = min(abs(p.x), abs(p.x.sub(1)));     // 到左右邊的距離
    const ez = min(abs(p.y), abs(p.y.sub(1)));
    const alongX = min(p.x, float(1).sub(p.x));    // 沿水平邊、離角落的距離
    const alongZ = min(p.y, float(1).sub(p.y));
    const aa = fwidth(p.x).add(fwidth(p.y)).mul(0.75);
    const segV = float(1).sub(smoothstep(hw.sub(aa), hw.add(aa), ex))
      .mul(float(1).sub(smoothstep(arm.sub(aa), arm.add(aa), alongZ))).mul(step(alongZ.negate(), hw));
    const segH = float(1).sub(smoothstep(hw.sub(aa), hw.add(aa), ez))
      .mul(float(1).sub(smoothstep(arm.sub(aa), arm.add(aa), alongX))).mul(step(alongX.negate(), hw));
    const mask = max(segV, segH);
    finalizeMaterial(mats, bMat, { colorNode: vec4(col.rgb, col.a.mul(mask)), darkAnchor: 'object' });
  }
  const brackets = new InstancedMesh(bGeo, bMat, MAX);
  brackets.name = 'M2-highlight';
  brackets.frustumCulled = false;
  brackets.renderOrder = 30;
  brackets.count = 0;

  // ── 箭頭 ──
  const aGeo = arrowGeometry();
  const aFillC = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  const aStrokeC = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  aGeo.setAttribute('aFillColor', aFillC);
  aGeo.setAttribute('aStrokeColor', aStrokeC);
  const aMat = mats.unlit({ unique: true, transparent: true, depthWrite: false, name: 'm2-hint-arrow', darkAnchor: 'object' });
  {
    const isFill = attribute('aFill', 'float');
    const fillC = attribute('aFillColor', 'vec4');
    const strokeC = attribute('aStrokeColor', 'vec4');
    const c = fillC.mul(isFill).add(strokeC.mul(float(1).sub(isFill)));
    // 浮動：sin(now·0.0025)·5 px（v1.1 螢幕 y 向下 → 往 SCREEN_UP 的反方向）
    const bob = sin(uNow.mul(0.0025)).mul(-5 / PX);
    aMat.positionNode = positionLocal.add(vec3(SCREEN_UP.x, SCREEN_UP.y, SCREEN_UP.z).mul(bob));
    finalizeMaterial(mats, aMat, { colorNode: c, darkAnchor: 'object' });
  }
  aMat.depthTest = false; // 提示箭頭是 UI，永遠看得到
  const arrows = new InstancedMesh(aGeo, aMat, MAX);
  arrows.name = 'M2-hint-arrow';
  arrows.frustumCulled = false;
  arrows.renderOrder = 31;
  arrows.count = 0;

  const M = new Matrix4();
  let hover = null;                 // { gx, gy, mode }
  const hints = { basket: null, net: null, sandcastle: null };
  let tileAt = () => -2;
  let dirty = true;

  function topOf(gx, gy) {
    const t = tileAt(gx, gy);
    if (t < -1 || t > 3) return null;
    return TOP_Y[t];
  }

  function rebuild() {
    dirty = false;
    let nb = 0, na = 0;
    const put = (gx, gy, style, withArrow) => {
      const y = topOf(gx, gy);
      if (y === null) return;
      const x = gx - HALF_COLS, z = gy - HALF_ROWS;
      M.makeTranslation(x, y + 0.012, z);
      brackets.setMatrixAt(nb, M);
      const [r, g, b, a] = style.rgba;
      bColor.setXYZW(nb, lin(r), lin(g), lin(b), a);
      bShape.setXY(nb, style.arm, (style.widthPx / PX) * 0.5 * 1.4); // 3D 版略加粗（tilt-shift 會糊掉細線）
      nb++;
      if (withArrow && style.arrowFill) {
        // 箭頭上緣 = 菱形上角（HH = 14 px）再往上 18 px
        const up = (14 + 18) / PX;
        M.makeTranslation(x + SCREEN_UP.x * up, y + SCREEN_UP.y * up, z + SCREEN_UP.z * up);
        arrows.setMatrixAt(na, M);
        const f = style.arrowFill, s = style.arrowStroke;
        aFillC.setXYZW(na, lin(f[0]), lin(f[1]), lin(f[2]), f[3]);
        aStrokeC.setXYZW(na, lin(s[0]), lin(s[1]), lin(s[2]), s[3]);
        na++;
      }
    };
    for (const type of HINT_TYPES) {
      const h = hints[type];
      if (h) put(h.gx, h.gy, HIGHLIGHT_STYLES[type], true);
    }
    if (hover) put(hover.gx, hover.gy, HIGHLIGHT_STYLES[hover.mode === 'throw' ? 'throw' : 'normal'], false);
    brackets.count = nb;
    arrows.count = na;
    brackets.instanceMatrix.needsUpdate = true;
    arrows.instanceMatrix.needsUpdate = true;
    bColor.needsUpdate = true; bShape.needsUpdate = true;
    aFillC.needsUpdate = true; aStrokeC.needsUpdate = true;
  }

  const same = (a, b) => (a === b) || (a && b && a.gx === b.gx && a.gy === b.gy && a.mode === b.mode);

  return {
    brackets, arrows,
    /** 地圖改變（高度可能變）時呼叫 */
    setTileAt(fn) { tileAt = fn; dirty = true; },
    /** gx < 0 或 mode 為 null/'none' → 清除 */
    setHover(gx, gy, mode = 'normal') {
      const next = (gx == null || gx < 0 || gy < 0 || mode === null || mode === 'none') ? null : { gx, gy, mode };
      if (!same(next, hover)) { hover = next; dirty = true; }
    },
    setHint(type, gx, gy) {
      const key = HINT_ALIASES[type] || type;
      if (!(key in hints)) { console.warn(`[scene] setHint: 未知的提示種類「${type}」`); return; }
      const next = (gx == null || gx < 0) ? null : { gx, gy };
      if (!same(next, hints[key])) { hints[key] = next; dirty = true; }
    },
    get hover() { return hover; },
    get hints() { return hints; },
    update(nowMs, visible) {
      uNow.value = nowMs;
      if (dirty) rebuild();
      brackets.visible = visible && brackets.count > 0;
      arrows.visible = visible && arrows.count > 0;
    },
    dispose() {
      bGeo.dispose(); aGeo.dispose();
      bMat.dispose(); aMat.dispose();
      brackets.dispose(); arrows.dispose();
      brackets.removeFromParent(); arrows.removeFromParent();
    },
  };
}


