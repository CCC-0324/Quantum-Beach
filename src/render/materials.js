// ═══════════════════════════════════════════════════════════════════════════
// src/render/materials.js — 所有部件共用的材質工廠（TSL）
// ───────────────────────────────────────────────────────────────────────────
// 規則：部件不得自行 new 原生材質；一律從這裡取得，夜晚遮罩與風格才會一致。
//
//   const mats = ctx.materials;
//   const sand = mats.toon({ color: '#f2d79b' });
//   const lamp = mats.glow({ color: '#ffd27a', intensity: 3 });
//   const ghost = mats.hologram({ color: '#7dd3fc' });
//
// ‧ 回傳的材質「預設共享」：相同參數會拿到同一個材質（利於合併 draw call）。
//   不要修改回傳的材質；需要不同外觀請用不同參數，或傳 unique: true 取得獨立材質。
// ‧ 夜晚黑暗遮罩（v1.1 § 00b 規則）內建在每個材質：
//     c = 與玩家所在格的切比雪夫格距（以 world xz 計算）
//     c ≤ 1 → 暗 30%、c = 2 → 暗 70%、c ≥ 3 → 全黑，再乘 nightFactor。
//     三段之間有 0.35 格寬的 smoothstep；過渡帶放在「內側」，
//     所以切比雪夫格距 ≥ 3 的格子內，任何片段都是精確的 0（真正的黑）。
//   「暗 x%」是 v1.1 在 sRGB 上乘 (1-x)；這裡換算成線性空間乘 (1-x)^2.2。
// ‧ ignoreDarkness: true 的材質不受遮罩影響（夜間發光物）。
// ‧ darkAnchor：'fragment'（預設，逐片段依 world xz）或 'object'
//   （整個 mesh 依其原點、InstancedMesh 依每個 instance 的原點決定暗度，
//    等同 v1.1 的 ndAt(obj.gx, obj.gy)。高大、會跨格的物件（椰子樹）必須用 'object'，
//    否則樹冠伸進可見範圍時會被看見）。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Node, Color, Vector2, Vector3, DataTexture, RGBAFormat, UnsignedByteType, LinearFilter, ClampToEdgeWrapping,
  NoColorSpace, FrontSide, BackSide, DoubleSide, AdditiveBlending, NormalBlending,
  MeshToonNodeMaterial, MeshBasicNodeMaterial, NodeMaterial,
} from 'three/webgpu';
import {
  uniform, float, vec2, vec3, vec4, abs, max, min, mix, smoothstep, step, pow, sin, cos, fract, floor,
  positionWorld, positionLocal, normalLocal, normalView, modelWorldMatrix, modelViewMatrix,
  cameraProjectionMatrix, referenceAttribute, vertexStage, materialReference, texture, uv,
  screenSize, normalize, length, dot, clamp, hash, normalWorld, Fn,
} from 'three/tsl';
import { WATER_Y, NIGHT_EDGE_WIDTH, gridToWorld } from '../core/units.js';

/** 揭露淡入時間（ms）：玩家換格時，新進入可見範圍的格子用這段時間淡入；變暗則立即生效 */
export const REVEAL_MS = 180;

// ═══════════════════════════════════════════════════════════════════════════
// 物件原點節點：'object' 暗度錨點與風吹相對高度使用
// ═══════════════════════════════════════════════════════════════════════════
class ObjectOriginNode extends Node {
  static get type() { return 'QBObjectOriginNode'; }
  /** @param {'world'|'local'} space */
  constructor(space = 'world') {
    super('vec3');
    this.space = space;
  }
  setup(builder) {
    const obj = builder.object;
    const o = vec4(0, 0, 0, 1);
    // InstancedMesh：取每個 instance 的原點（instanceMatrix 第 4 欄）
    const local = (obj && obj.isInstancedMesh)
      ? referenceAttribute('instanceMatrix', 'mat4').mul(o)
      : o;
    if (this.space === 'local') return vertexStage(local.xyz);
    return vertexStage(modelWorldMatrix.mul(local).xyz);
  }
}
/** 物件（或 instance）原點的 world 座標，vec3 */
export const objectOriginWorld = () => new ObjectOriginNode('world');
/** 物件（或 instance）原點在 mesh local 空間的座標，vec3（非 instanced 時為 0） */
export const objectOriginLocal = () => new ObjectOriginNode('local');

// ═══════════════════════════════════════════════════════════════════════════
// 工廠
// ═══════════════════════════════════════════════════════════════════════════

/**
 * @param {{ events?: any }} [opts]
 */
export function createMaterials(opts = {}) {
  // ── 共用 uniforms ────────────────────────────────────────────────────────
  const uniforms = {
    /** 0 = 全白天、1 = 全夜晚（daynight.js 每幀寫入） */
    uNight: uniform(0).setName('uNight'),
    /** 玩家所在格中心的 world xz（已四捨五入到格子；用 setPlayerCell 設定） */
    uPlayerXZ: uniform(new Vector2(0, 0)).setName('uPlayerXZ'),
    /** 遊戲時間（ms） */
    uTime: uniform(0).setName('uTime'),
    /** 風：world xz 平面上的向量（方向 × 強度，強度 1 = 正常） */
    uWind: uniform(new Vector2(0.92, 0.38)).setName('uWind'),
    /** 量子地圖配色開關（0..1，可做過場內插） */
    uQuantum: uniform(0).setName('uQuantum'),
    /** 水面高度 */
    uWaterY: uniform(WATER_Y).setName('uWaterY'),
    // 內部：揭露淡入用
    uPrevPlayerXZ: uniform(new Vector2(0, 0)).setName('uPrevPlayerXZ'),
    uReveal: uniform(1).setName('uReveal'),
    // 輪廓線寬（裝置像素）
    uOutlinePx: uniform(1.5).setName('uOutlinePx'),
    // 指向太陽的單位向量（world）；lighting.js 建立時寫入
    uSunDir: uniform(new Vector3(0.35, 1, -0.65).normalize()).setName('uSunDir'),
    // toon 暗部色階（setToonRamp 同步）
    uRampShadow: uniform(0.42).setName('uRampShadow'),
  };
  const U = uniforms;

  // ── 夜晚遮罩 ────────────────────────────────────────────────────────────
  const W = NIGHT_EDGE_WIDTH;
  const levelAt = (xz, center) => {
    const d = abs(xz.sub(center));
    const c = max(d.x, d.y);
    const l1 = mix(float(0.30), float(0.70), smoothstep(float(1.5 - W), float(1.5), c));
    return mix(l1, float(1.0), smoothstep(float(2.5 - W), float(2.5), c));
  };
  /** 染黑程度 0..1（已乘 nightFactor） */
  const darknessAt = (xz) => {
    const cur = levelAt(xz, U.uPlayerXZ);
    const prev = levelAt(xz, U.uPrevPlayerXZ);
    return max(cur, mix(prev, cur, U.uReveal)).mul(U.uNight);
  };
  /** 線性亮度乘數：1 = 原色、0 = 真正的黑 */
  const brightnessAt = (xz) => {
    const d = darknessAt(xz);
    return pow(max(float(1).sub(d), 0.0), float(2.2)).mul(step(d, float(0.9995)));
  };
  const anchorXZ = (darkAnchor) => {
    if (darkAnchor && darkAnchor.isNode) return darkAnchor;          // 自訂 vec2 節點
    if (darkAnchor === 'object') return objectOriginWorld().xz;
    return positionWorld.xz;
  };
  /** 依選項回傳亮度乘數節點（ignoreDarkness 時為 1） */
  const nightMul = ({ ignoreDarkness = false, darkAnchor = 'fragment' } = {}) =>
    (ignoreDarkness ? float(1) : brightnessAt(anchorXZ(darkAnchor)));

  // ── 3 階柔和 toon 漸層 ─────────────────────────────────────────────────
  const RAMP_W = 64;
  const rampData = new Uint8Array(RAMP_W * 4);
  const gradientMap = new DataTexture(rampData, RAMP_W, 1, RGBAFormat, UnsignedByteType);
  gradientMap.minFilter = LinearFilter;
  gradientMap.magFilter = LinearFilter;
  gradientMap.wrapS = gradientMap.wrapT = ClampToEdgeWrapping;
  gradientMap.generateMipmaps = false;
  gradientMap.colorSpace = NoColorSpace;
  gradientMap.name = 'ToonRamp3';
  /** 目前的 toon 漸層設定（可由 setToonRamp 調整） */
  const ramp = { shadow: 0.42, mid: 0.72, light: 1.0, t1: 0.40, t2: 0.66, soft: 0.035 };
  function setToonRamp(next = {}) {
    Object.assign(ramp, next);
    const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < RAMP_W; i++) {
      const x = (i + 0.5) / RAMP_W;
      let v = ramp.shadow;
      v += (ramp.mid - ramp.shadow) * ss(ramp.t1 - ramp.soft, ramp.t1 + ramp.soft, x);
      v += (ramp.light - ramp.mid) * ss(ramp.t2 - ramp.soft, ramp.t2 + ramp.soft, x);
      const b = Math.round(Math.min(1, Math.max(0, v)) * 255);
      rampData.set([b, b, b, 255], i * 4);
    }
    gradientMap.needsUpdate = true;
    U.uRampShadow.value = ramp.shadow;
  }
  setToonRamp();

  /**
   * toon 的投影處理：被遮住的地方降到「暗部色階」（與背光面同色調），而不是變黑。
   * 背光面本來就在暗部色階，因此不再受 PCF 取樣雜訊影響（不會出現點狀 acne）。
   * 最終亮度 = ramp(N·L) × mix(暗部 / ramp(N·L), 1, shadow)
   */
  const toonReceivedShadow = Fn(([shadow]) => {
    const nl = dot(normalWorld, U.uSunDir);
    const r = texture(gradientMap, vec2(nl.mul(0.5).add(0.5), 0.5)).r;
    const floorK = U.uRampShadow.div(max(r, 1e-3)).min(1);
    return mix(floorK, float(1), shadow);
  });

  // ── 共用工具 ────────────────────────────────────────────────────────────
  const toColor = (c) => (c === null || c === undefined ? null : (c.isColor ? c.clone() : new Color(c)));
  const colorKey = (c) => (c === null || c === undefined ? '' : (c.isColor ? '#' + c.getHexString() : String(c)));
  const cache = new Map();
  /** 所有由本工廠建立的材質（dispose 用） */
  const owned = new Set();
  const warnedNames = new Set();

  function cached(kind, opts, keyFields, build) {
    const nodeLike = Object.values(opts).some((v) => v && (v.isNode || v.isTexture));
    if (opts.unique || nodeLike) {
      const m = build();
      owned.add(m);
      return m;
    }
    const key = kind + '|' + keyFields.map((k) => {
      const v = opts[k];
      return k + '=' + (v && v.isColor ? colorKey(v) : JSON.stringify(v ?? null));
    }).join('|');
    let m = cache.get(key);
    if (!m) { m = build(); cache.set(key, m); owned.add(m); }
    return m;
  }

  /** 風吹位移節點（以 mesh 原點以上的高度為權重，二次曲線彎曲） */
  function windPosition({ wind, windHeight = 1, windFreq = 1 }) {
    const originL = objectOriginLocal();
    const originW = objectOriginWorld();
    const h = max(positionLocal.y.sub(originL.y), 0.0).div(windHeight);
    const bend = h.mul(h).min(1.5);
    const phase = dot(originW.xz, vec2(0.71, 1.37)).add(positionLocal.x.mul(0.6));
    const t = U.uTime.mul(0.001 * windFreq);
    const sway = sin(t.mul(1.7).add(phase)).mul(0.65).add(sin(t.mul(3.9).add(phase.mul(1.9))).mul(0.35));
    const off = vec3(U.uWind.x, 0, U.uWind.y).mul(sway.mul(wind).mul(bend));
    return positionLocal.add(off);
  }

  /** 依名稱/參數產生輪廓色：同色相、偏暗而非純黑 */
  function autoOutlineColor(base) {
    const hsl = { h: 0, s: 0, l: 0 };
    base.getHSL(hsl);
    return new Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.9 + 0.1), Math.max(0.07, hsl.l * 0.28));
  }

  // ═════════════════════════════════════════════════════════════════════
  // toon：主要材質（基於 MeshToonNodeMaterial）
  // ═════════════════════════════════════════════════════════════════════
  /**
   * @param {Object} o
   * @param {string|number|Color} [o.color='#ffffff']   基本色（sRGB hex）
   * @param {string|number|Color} [o.emissive]          自發光色（會進 bloom）
   * @param {number} [o.emissiveIntensity=1]
   * @param {boolean} [o.ignoreDarkness=false]          不受夜晚遮罩影響
   * @param {'fragment'|'object'|Node} [o.darkAnchor='fragment']
   * @param {number} [o.wind=0]          風吹擺幅（world unit，於 windHeight 高度處）；0 = 不擺動
   * @param {number} [o.windHeight=1]    擺幅達到 wind 的高度（相對 mesh/instance 原點）
   * @param {number} [o.windFreq=1]      擺動頻率倍率
   * @param {import('three').Texture} [o.map]   顏色貼圖（sRGB）
   * @param {boolean} [o.vertexColors=false]
   * @param {boolean} [o.transparent=false]
   * @param {number} [o.opacity=1]
   * @param {number} [o.alphaTest=0]
   * @param {'front'|'back'|'double'} [o.side='front']
   * @param {boolean} [o.outline]        預設：不透明時 true、透明時 false
   * @param {string|number|Color} [o.outlineColor]  預設：基本色的深色版
   * @param {number} [o.outlineWidth=1]  輪廓寬度倍率
   * @param {string|number|Color} [o.quantumColor]  量子地圖時的顏色（uQuantum 內插）
   * @param {boolean} [o.flatShading=false]
   * @param {boolean} [o.depthWrite]
   * @param {string} [o.name]
   * @param {boolean} [o.unique=false]   不使用共享快取
   */
  function toon(o = {}) {
    const opts = {
      color: '#ffffff', emissive: null, emissiveIntensity: 1, ignoreDarkness: false, darkAnchor: 'fragment',
      wind: 0, windHeight: 1, windFreq: 1, map: null, vertexColors: false, transparent: false, opacity: 1,
      alphaTest: 0, side: 'front', outline: undefined, outlineColor: null, outlineWidth: 1, quantumColor: null,
      flatShading: false, depthWrite: undefined, name: '', unique: false, ...o,
    };
    return cached('toon', opts, [
      'color', 'emissive', 'emissiveIntensity', 'ignoreDarkness', 'darkAnchor', 'wind', 'windHeight', 'windFreq',
      'vertexColors', 'transparent', 'opacity', 'alphaTest', 'side', 'outline', 'outlineColor', 'outlineWidth',
      'quantumColor', 'flatShading', 'depthWrite', 'name',
    ], () => buildToon(opts));
  }

  function sideOf(s) { return s === 'double' || s === DoubleSide ? DoubleSide : s === 'back' || s === BackSide ? BackSide : FrontSide; }

  function buildToon(opts) {
    const m = new MeshToonNodeMaterial();
    m.name = opts.name || 'toon';
    m.gradientMap = gradientMap;
    m.receivedShadowNode = toonReceivedShadow;
    m.color.copy(toColor(opts.color));
    if (opts.map) m.map = opts.map;
    m.vertexColors = !!opts.vertexColors;
    m.transparent = !!opts.transparent;
    m.opacity = opts.opacity;
    m.alphaTest = opts.alphaTest;
    m.side = sideOf(opts.side);
    m.flatShading = !!opts.flatShading;
    if (opts.depthWrite !== undefined) m.depthWrite = opts.depthWrite;

    const mul = nightMul(opts);
    // 顏色：materialColor 已含 map；量子配色以 uQuantum 內插
    let rgb = vec3(materialReference('color', 'color', m));
    let alpha = float(1);
    if (opts.map) {
      const tx = texture(opts.map, uv());
      rgb = rgb.mul(tx.rgb);
      alpha = tx.a;
    }
    if (opts.quantumColor !== null && opts.quantumColor !== undefined) {
      const q = toColor(opts.quantumColor);
      rgb = mix(rgb, vec3(q.r, q.g, q.b), U.uQuantum);
    }
    m.colorNode = vec4(rgb.mul(mul), alpha);

    if (opts.emissive !== null && opts.emissive !== undefined) {
      m.emissive.copy(toColor(opts.emissive));
      m.emissiveIntensity = opts.emissiveIntensity;
      m.emissiveNode = vec3(materialReference('emissive', 'color', m))
        .mul(materialReference('emissiveIntensity', 'float', m)).mul(mul);
    } else {
      m.emissive.set(0x000000);
    }

    if (opts.wind) m.positionNode = windPosition(opts);

    const base = toColor(opts.color);
    m.userData.qb = {
      kind: 'toon',
      outline: opts.outline !== undefined ? !!opts.outline : !opts.transparent,
      outlineColor: opts.outlineColor ? toColor(opts.outlineColor) : autoOutlineColor(base),
      outlineWidth: opts.outlineWidth,
      ignoreDarkness: !!opts.ignoreDarkness,
      darkAnchor: opts.darkAnchor,
    };
    return m;
  }

  // ═════════════════════════════════════════════════════════════════════
  // unlit：不受光的平面色（足跡、陰影斑、簡單粒子）。仍有夜晚遮罩。
  // ═════════════════════════════════════════════════════════════════════
  function unlit(o = {}) {
    const opts = {
      color: '#ffffff', opacity: 1, transparent: false, blending: 'normal', map: null, vertexColors: false,
      ignoreDarkness: false, darkAnchor: 'fragment', depthWrite: undefined, side: 'front', name: '', unique: false, ...o,
    };
    return cached('unlit', opts, ['color', 'opacity', 'transparent', 'blending', 'vertexColors', 'ignoreDarkness',
      'darkAnchor', 'depthWrite', 'side', 'name'], () => {
      const m = new MeshBasicNodeMaterial();
      m.name = opts.name || 'unlit';
      m.color.copy(toColor(opts.color));
      if (opts.map) m.map = opts.map;
      m.vertexColors = !!opts.vertexColors;
      m.transparent = !!opts.transparent || opts.opacity < 1 || opts.blending === 'additive';
      m.opacity = opts.opacity;
      m.side = sideOf(opts.side);
      m.blending = opts.blending === 'additive' ? AdditiveBlending : NormalBlending;
      m.depthWrite = opts.depthWrite !== undefined ? opts.depthWrite : !m.transparent;
      const mul = nightMul(opts);
      let rgb = vec3(materialReference('color', 'color', m));
      let alpha = float(1);
      if (opts.map) { const tx = texture(opts.map, uv()); rgb = rgb.mul(tx.rgb); alpha = tx.a; }
      m.colorNode = vec4(rgb.mul(mul), alpha);
      m.userData.qb = { kind: 'unlit', outline: false, ignoreDarkness: !!opts.ignoreDarkness, darkAnchor: opts.darkAnchor };
      return m;
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // glow：加法混合 + 進 bloom 的發光材質（預設不受夜晚遮罩影響）
  // ═════════════════════════════════════════════════════════════════════
  function glow(o = {}) {
    const opts = {
      color: '#ffd27a', intensity: 2, opacity: 1, ignoreDarkness: true, darkAnchor: 'fragment',
      pulse: 0, pulseFreq: 1, side: 'front', name: '', unique: false, ...o,
    };
    return cached('glow', opts, ['color', 'intensity', 'opacity', 'ignoreDarkness', 'darkAnchor', 'pulse',
      'pulseFreq', 'side', 'name'], () => {
      const m = new MeshBasicNodeMaterial();
      m.name = opts.name || 'glow';
      m.transparent = true;
      m.blending = AdditiveBlending;
      m.depthWrite = false;
      m.side = sideOf(opts.side);
      m.color.set(0x000000);
      m.emissive = toColor(opts.color); // MeshBasicNodeMaterial 沒有 emissive 欄位，掛上供參考
      const c = toColor(opts.color);
      let k = float(opts.intensity * opts.opacity);
      if (opts.pulse) k = k.mul(float(1 - opts.pulse).add(sin(U.uTime.mul(0.006 * opts.pulseFreq)).mul(0.5).add(0.5).mul(opts.pulse)));
      m.colorNode = vec4(0, 0, 0, 1);
      m.emissiveNode = vec3(c.r, c.g, c.b).mul(k).mul(nightMul(opts));
      m.userData.qb = { kind: 'glow', outline: false, ignoreDarkness: !!opts.ignoreDarkness, darkAnchor: opts.darkAnchor };
      return m;
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // hologram：fresnel 半透明 + 掃描線（量子類物件）
  // ═════════════════════════════════════════════════════════════════════
  function hologram(o = {}) {
    const opts = {
      color: '#7dd3fc', opacity: 0.28, rim: 1.4, rimPower: 2.2, intensity: 1.2, scanlines: true,
      ignoreDarkness: false, darkAnchor: 'fragment', side: 'front', name: '', unique: false, ...o,
    };
    return cached('hologram', opts, ['color', 'opacity', 'rim', 'rimPower', 'intensity', 'scanlines',
      'ignoreDarkness', 'darkAnchor', 'side', 'name'], () => {
      const m = new MeshBasicNodeMaterial();
      m.name = opts.name || 'hologram';
      m.transparent = true;
      m.depthWrite = false;
      m.side = sideOf(opts.side);
      m.color.set(0x000000);
      const c = toColor(opts.color);
      // 正交鏡頭的視線在 view space 為 +Z，以 normalView.z 近似 fresnel
      const fres = pow(float(1).sub(abs(normalView.z)).clamp(0, 1), float(opts.rimPower));
      let scan = float(1);
      if (opts.scanlines) {
        scan = sin(positionWorld.y.mul(48).sub(U.uTime.mul(0.004))).mul(0.5).add(0.5).mul(0.35).add(0.65);
      }
      const mul = nightMul(opts);
      const alpha = clamp(float(opts.opacity).add(fres.mul(opts.rim * 0.5)), 0, 1).mul(scan);
      m.colorNode = vec4(0, 0, 0, alpha);
      m.emissiveNode = vec3(c.r, c.g, c.b).mul(float(0.55).add(fres.mul(opts.rim))).mul(opts.intensity).mul(scan).mul(mul);
      m.userData.qb = { kind: 'hologram', outline: false, ignoreDarkness: !!opts.ignoreDarkness, darkAnchor: opts.darkAnchor };
      return m;
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // waterSurface：受光、半透明的水面（M2 會再加泡沫/漣漪）
  // ═════════════════════════════════════════════════════════════════════
  function waterSurface(o = {}) {
    const opts = {
      color: '#38bdf8', quantumColor: null, opacity: 0.78, shimmer: 0.08, waveScale: 1.6, waveSpeed: 1,
      ignoreDarkness: false, name: '', unique: false, ...o,
    };
    return cached('water', opts, ['color', 'quantumColor', 'opacity', 'shimmer', 'waveScale', 'waveSpeed',
      'ignoreDarkness', 'name'], () => {
      const m = new MeshToonNodeMaterial();
      m.name = opts.name || 'waterSurface';
      m.gradientMap = gradientMap;
      m.receivedShadowNode = toonReceivedShadow;
      m.transparent = opts.opacity < 1;
      m.opacity = opts.opacity;
      m.depthWrite = false;
      m.color.copy(toColor(opts.color));
      const p = positionWorld.xz.mul(opts.waveScale);
      const t = U.uTime.mul(0.001 * opts.waveSpeed);
      const w = sin(p.x.mul(1.3).add(t.mul(1.1))).add(sin(p.y.mul(1.7).sub(t.mul(0.8))))
        .add(sin(p.x.add(p.y).mul(0.9).add(t.mul(1.6)))).div(3);
      let rgb = vec3(materialReference('color', 'color', m));
      if (opts.quantumColor) { const q = toColor(opts.quantumColor); rgb = mix(rgb, vec3(q.r, q.g, q.b), U.uQuantum); }
      rgb = rgb.mul(float(1).add(w.mul(opts.shimmer)));
      m.colorNode = vec4(rgb.mul(nightMul(opts)), 1);
      m.emissive.set(0x000000);
      m.userData.qb = { kind: 'water', outline: false, ignoreDarkness: !!opts.ignoreDarkness, darkAnchor: 'fragment' };
      return m;
    });
  }

  // ═════════════════════════════════════════════════════════════════════
  // 輪廓線材質（post.js 的 outline pass 使用；部件不需要直接呼叫）
  // ═════════════════════════════════════════════════════════════════════
  const outlineCache = new WeakMap();
  /** 取得某個 toon 材質對應的 inverted-hull 輪廓材質；不需要輪廓時回傳 null */
  function outlineFor(original) {
    const qb = original.userData?.qb;
    if (!qb || qb.outline !== true || original.transparent || original.visible === false) return null;
    let om = outlineCache.get(original);
    if (om) return om;
    om = new NodeMaterial();
    om.name = (original.name || 'toon') + '_outline';
    om.side = BackSide;
    om.isMeshToonOutlineMaterial = true;
    if (original.positionNode) om.positionNode = original.positionNode;
    // 螢幕空間固定寬度：把頂點沿「法線在螢幕上的方向」推出 N 個像素
    const mvp = cameraProjectionMatrix.mul(modelViewMatrix);
    const pos = mvp.mul(vec4(positionLocal, 1));
    const pos2 = mvp.mul(vec4(positionLocal.add(normalLocal), 1));
    const d = pos2.xy.div(pos2.w).sub(pos.xy.div(pos.w));
    const dir = d.div(max(length(d), 1e-5));
    const px = U.uOutlinePx.mul(qb.outlineWidth ?? 1);
    const offset = dir.mul(px).mul(2).div(screenSize).mul(pos.w);
    om.vertexNode = vec4(pos.xy.add(offset), pos.z, pos.w);
    const oc = qb.outlineColor;
    om.colorNode = vec4(vec3(oc.r, oc.g, oc.b).mul(nightMul(qb)), 1);
    om.fog = false;
    outlineCache.set(original, om);
    owned.add(om);
    original.addEventListener('dispose', () => { om.dispose(); outlineCache.delete(original); });
    return om;
  }

  // ═════════════════════════════════════════════════════════════════════
  // GLB 材質轉換（依材質名稱）
  // ═════════════════════════════════════════════════════════════════════
  /**
   * 材質命名約定：GLB 內的材質名稱（Blender 自動加的 .001 後綴會被忽略、大小寫不拘）
   * 決定轉換方式；顏色取自 GLB 的 base color（含貼圖、頂點色）。
   */
  const GLTF_PRESETS = {
    skin: {}, hair: {}, beard: {}, skirt: {}, cloth: {}, rope: {}, leaf: { side: 'double' }, bark: {},
    wood: {}, stone: {}, sand: {}, feather: {}, beak: {}, shell: {}, fur: {}, fin: {}, claw: {}, belly: {},
    teeth: { outline: false }, tongue: { outline: false }, mouth: { outline: false },
    eye: { outline: false }, eyewhite: { outline: false }, pupil: { outline: false },
    glow: { glow: true }, emissive: { glow: true },
  };

  /**
   * 走訪 GLB 場景，依材質名稱把原生材質換成 toon 材質（就地替換）。
   * @param {import('three').Object3D} root
   * @param {{ darkAnchor?: 'fragment'|'object', ignoreDarkness?: boolean }} [o]
   *        GLB 模型代表單一遊戲物件，預設 darkAnchor = 'object'（同 v1.1 依物件所在格染黑）
   */
  function fromGLTF(root, o = {}) {
    const conv = new Map();
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      const out = list.map((src) => {
        if (src.userData?.qb) return src;
        let m = conv.get(src);
        if (m) return m;
        const raw = (src.name || '').replace(/\.\d+$/, '');
        const key = raw.toLowerCase().replace(/[\s_-]/g, '');
        const preset = GLTF_PRESETS[key];
        if (!preset && !warnedNames.has(raw)) {
          warnedNames.add(raw);
          console.warn(`[materials] GLB 材質「${raw || '(未命名)'}」不在命名約定中，以一般 toon 處理（見 docs/ARCHITECTURE.md §材質命名約定）`);
        }
        const p = preset || {};
        const color = src.color ? src.color.clone() : new Color('#ffffff');
        const base = {
          color,
          map: src.map || null,
          vertexColors: !!src.vertexColors,
          transparent: !!src.transparent,
          opacity: src.opacity ?? 1,
          alphaTest: src.alphaTest || 0,
          side: src.side === DoubleSide ? 'double' : (p.side || 'front'),
          darkAnchor: o.darkAnchor ?? 'object',
          ignoreDarkness: o.ignoreDarkness ?? false,
          name: raw || 'gltf',
        };
        if (p.outline !== undefined) base.outline = p.outline;
        const hasEmissive = src.emissive && (src.emissive.r + src.emissive.g + src.emissive.b) > 0;
        if (p.glow || hasEmissive) {
          base.emissive = hasEmissive ? src.emissive.clone() : color.clone();
          base.emissiveIntensity = src.emissiveIntensity ?? 1;
        }
        m = toon(base);
        conv.set(src, m);
        src.dispose();
        return m;
      });
      obj.material = Array.isArray(obj.material) ? out : out[0];
    });
    return root;
  }

  // ═════════════════════════════════════════════════════════════════════
  // 進階逃生口：部件自己用 TSL 寫的 NodeMaterial 必須經過 adopt() 套上夜晚遮罩
  // （需要在 docs/modules/<module>.md 註明原因）
  // ═════════════════════════════════════════════════════════════════════
  function adopt(material, o = {}) {
    const mul = nightMul(o);
    if (material.colorNode) {
      const c = material.colorNode;
      material.colorNode = vec4(vec4(c).rgb.mul(mul), vec4(c).a);
    } else {
      material.colorNode = vec4(vec3(materialReference('color', 'color', material)).mul(mul), 1);
    }
    if (material.emissiveNode) material.emissiveNode = vec3(material.emissiveNode).mul(mul);
    material.userData.qb = { kind: 'adopted', outline: !!o.outline, outlineColor: toColor(o.outlineColor || '#222222'),
      outlineWidth: o.outlineWidth ?? 1, ignoreDarkness: !!o.ignoreDarkness, darkAnchor: o.darkAnchor ?? 'fragment' };
    owned.add(material);
    return material;
  }

  // ═════════════════════════════════════════════════════════════════════
  // 每幀更新
  // ═════════════════════════════════════════════════════════════════════
  const _w = { x: 0, y: 0, z: 0 };
  let playerCell = null;

  const api = {
    uniforms,
    gradientMap,
    ramp,
    setToonRamp,
    toon, unlit, glow, hologram, waterSurface,
    fromGLTF, adopt, outlineFor,
    /** TSL 工具：給進階材質使用 */
    nodes: { darknessAt, brightnessAt, nightMul, objectOriginWorld, objectOriginLocal, windPosition },

    /**
     * 設定玩家位置（格子座標，可為小數；內部會四捨五入，同 v1.1 Math.round(player.gx)）。
     * 換格時新可見的格子在 REVEAL_MS 內淡入，變暗的格子立即變暗。
     */
    setPlayerCell(gx, gy) {
      const cx = Math.round(gx), cy = Math.round(gy);
      if (playerCell && playerCell.gx === cx && playerCell.gy === cy) return;
      gridToWorld(cx, cy, undefined, _w);
      if (playerCell) {
        U.uPrevPlayerXZ.value.copy(U.uPlayerXZ.value);
        U.uReveal.value = 0;
      } else {
        U.uPrevPlayerXZ.value.set(_w.x, _w.z);
        U.uReveal.value = 1;
      }
      U.uPlayerXZ.value.set(_w.x, _w.z);
      playerCell = { gx: cx, gy: cy };
    },
    /** 目前的玩家格 */
    get playerCell() { return playerCell ? { ...playerCell } : null; },

    setNight(f) { U.uNight.value = Math.min(1, Math.max(0, f)); },
    setQuantum(q) { U.uQuantum.value = typeof q === 'number' ? q : (q ? 1 : 0); },
    setWind(x, z) { U.uWind.value.set(x, z); },
    /** 太陽方向（指向太陽的 world 向量）；lighting.js 會呼叫 */
    setSunDirection(v) { U.uSunDir.value.copy(v).normalize(); },
    /** 輪廓線寬（CSS 像素）；pixelRatio 由 post.js 換算 */
    outlineCssPx: 1.25,

    /** 每幀呼叫（harness / 主迴圈負責） */
    update(time, pixelRatio = 1) {
      U.uTime.value = time.nowMs;
      if (U.uReveal.value < 1) U.uReveal.value = Math.min(1, U.uReveal.value + (time.dtMs || 16) / REVEAL_MS);
      U.uOutlinePx.value = api.outlineCssPx * pixelRatio;
    },

    dispose() {
      for (const m of owned) m.dispose();
      owned.clear();
      cache.clear();
      gradientMap.dispose();
    },
  };
  return api;
}
