// ═══════════════════════════════════════════════════════════════════════════
// src/objects/small/materials.js — M6a 的材質集合（全部經由 ctx.materials 取得 / 收編）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 一般物件（鵝卵石、木頭、纖維、籃子、肉）：ctx.materials.toon({ vertexColors })，共享材質。
// ‧ 下列需要自訂 TSL 節點，依 ARCHITECTURE 規則用 NodeMaterial 撰寫後經 materials.adopt()
//   套上夜晚遮罩（原因記在 docs/modules/m6a-small-objects.md §自訂材質）：
//     pearl        貝殼 / 碎片刀：toon + 視角相關的珠光（乘在 diffuse 上，不進 bloom）
//     waterCut     浮木、水中肉：水線以下染成水色、水線一圈淡色泡沫邊
//     net(mode)    漁網：頂點動畫（收束→展開、攤平、碗狀下沉、浮沉）+ waterCut
//     puddleWater  水灘水面：淡藍、反光條紋、逐 instance 淡入（instanced attribute）
//     puddleRim    水灘外圈濕石暈
//     shadowBlob   飛行物的地面圓影（逐 instance 透明度）
// ‧ 所有材質的夜晚暗度錨點都是 'object'：同 v1.1 ndAt(obj.gx, obj.gy)，
//   一個小物件整顆依所在格染黑，不會在格線上被切成兩半。
// ‧ 共享材質屬於 ctx.materials；adopt() 收編的材質也由 materials.dispose() 統一釋放，
//   本部件的 dispose() 不碰材質。
// ═══════════════════════════════════════════════════════════════════════════
import { MeshToonNodeMaterial, MeshBasicNodeMaterial, DoubleSide } from 'three/webgpu';
import {
  uniform, float, vec2, vec3, vec4, abs, max, min, mix, smoothstep, pow, sin, cos, fract, clamp,
  positionLocal, positionWorld, normalView, normalWorld, attribute, length, dot, uv, texture, vertexColor, Fn,
} from 'three/tsl';

const DARK = { darkAnchor: 'object' };
const FOAM = vec3(0.78, 0.9, 0.96);

/**
 * @param {any} mats ctx.materials（render/materials.js 的實例）
 */
export function createSmallMaterials(mats) {
  const U = mats.uniforms;

  /**
   * toon 的投影處理（照抄 render/materials.js 內部的 toonReceivedShadow，它沒有放進 materials.nodes）：
   * 被遮住的地方降到「暗部色階」而不是變黑，與 toon() 工廠的材質一致。
   * → 契約變更請求：把它公開成 materials.nodes.toonReceivedShadow，合併後改用公開版。
   */
  const toonShadow = Fn(([shadow]) => {
    const nl = dot(normalWorld, U.uSunDir);
    const r = texture(mats.gradientMap, vec2(nl.mul(0.5).add(0.5), 0.5)).r;
    const floorK = U.uRampShadow.div(max(r, 1e-3)).min(1);
    return mix(floorK, float(1), shadow);
  });
  /** 自寫 toon 材質的共同設定 */
  const baseToon = (name) => {
    const m = new MeshToonNodeMaterial();
    m.name = name;
    m.gradientMap = mats.gradientMap;
    m.receivedShadowNode = toonShadow;
    return m;
  };
  const T = U.uTime;

  // ── 共享 toon ────────────────────────────────────────────────────────────
  const toonVC = (name, extra = {}) => mats.toon({ color: '#ffffff', vertexColors: true, name, ...DARK, ...extra });
  const pebble = toonVC('m6a_pebble', { outlineColor: '#3b3c40' });
  const wood = toonVC('m6a_wood', { outlineColor: '#3a2210' });
  const fiber = toonVC('m6a_fiber', { outline: false });
  const basket = toonVC('m6a_basket', { outlineColor: '#3a2410', outlineWidth: 0.8 });
  const meat = toonVC('m6a_meat', { outlineColor: '#5a2208' });

  // ── 珠光（貝殼 / 碎片刀）───────────────────────────────────────────────
  function makePearl(name, strength, outlineColor) {
    const m = baseToon(name);
    m.vertexColors = true;
    m.color.set('#ffffff');
    // 正交鏡頭：normalView.z ≈ 正對程度。邊緣與斜面出現淡彩虹色帶，並隨時間極緩慢流動。
    // 珠光乘在 diffuse（受 toon 光照與夜晚遮罩），不寫 emissive，因此不會進 bloom。
    const facing = clamp(abs(normalView.z), 0, 1);
    const fres = pow(float(1).sub(facing), 1.4);
    const band = fract(fres.mul(1.6).add(positionLocal.x.mul(5.0)).add(positionLocal.z.mul(3.3)).add(T.mul(0.00004)));
    const tau = Math.PI * 2;
    const irid = vec3(
      cos(band.mul(tau)).mul(0.5).add(0.5),
      cos(band.mul(tau).sub(2.09)).mul(0.5).add(0.5),
      cos(band.mul(tau).sub(4.19)).mul(0.5).add(0.5),
    );
    const pastel = mix(vec3(1.0, 0.94, 0.96), irid, 0.55).mul(1.25);
    const k = fres.mul(strength).add(strength * 0.25).min(1);
    m.colorNode = vec4(mix(vec3(1, 1, 1), pastel, k), 1);
    return mats.adopt(m, { ...DARK, outline: true, outlineColor });
  }
  const pearl = makePearl('m6a_shell_pearl', 0.6, '#7a5a4c');
  const shardPearl = makePearl('m6a_shard_pearl', 0.45, '#5c4a2c');

  // ── 水線切分（浮木、水中肉、撒網）──────────────────────────────────────
  // 回傳 { colorMul, foam }：colorMul 乘在頂點色上（水下偏藍偏暗），foam 為水線泡沫邊的權重
  function waterCutNodes(posW = positionWorld) {
    const notQuantum = float(1).sub(U.uQuantum);
    const below = smoothstep(U.uWaterY.add(0.004), U.uWaterY.sub(0.03), posW.y).mul(notQuantum);
    const depthK = smoothstep(U.uWaterY, U.uWaterY.sub(0.25), posW.y);
    const tint = mix(vec3(0.55, 0.74, 0.82), vec3(0.32, 0.48, 0.6), depthK);
    const colorMul = mix(vec3(1, 1, 1), tint, below);
    const foam = float(1).sub(smoothstep(0.0, 0.014, abs(posW.y.sub(U.uWaterY)))).mul(notQuantum);
    return { colorMul, foam, below };
  }
  /** 頂點色 × 水線切分 → 泡沫邊（淡藍白，畫在 diffuse 上，不進 bloom） */
  function waterCutColor() {
    const { colorMul, foam } = waterCutNodes();
    return vec4(mix(vertexColor(0).rgb.mul(colorMul), FOAM, foam.mul(0.7)), 1);
  }
  function makeWaterCut(name, outlineColor) {
    const m = baseToon(name);
    m.vertexColors = false;          // 頂點色由 waterCutColor() 自己讀，才能把泡沫邊混成淡色
    m.colorNode = waterCutColor();
    return mats.adopt(m, { ...DARK, outline: true, outlineColor });
  }
  const woodFloat = makeWaterCut('m6a_wood_float', '#3a2210');
  const meatFloat = makeWaterCut('m6a_meat_float', '#5a2208');

  // ── 漁網 ───────────────────────────────────────────────────────────────
  /**
   * 每張網一個材質（地上 / 拋擲中 / 撒在淺海各一），各自的 uniforms 由 View 每幀寫入。
   *   uOpen  0 = 收束成團、1 = 完全攤開
   *   uSpin  繞 Y 軸旋轉（rad）
   *   uBowl  中心下沉深度（撒網：網中央沉入水裡，外緣浮在水面附近）
   *   uTiltX, uTiltZ  傾斜（y += x·tiltX + z·tiltZ）
   *   uWave  外緣波動幅度
   *   uSeed  波動相位
   */
  function makeNet(name) {
    const u = {
      uOpen: uniform(1), uSpin: uniform(0), uBowl: uniform(0),
      uTiltX: uniform(0), uTiltZ: uniform(0),
      uWave: uniform(0), uSeed: uniform(0),
    };
    const aNet = attribute('aNet', 'vec3');
    const r0 = aNet.x, theta = aNet.y, kind = aNet.z;
    const open = u.uOpen;
    const s = mix(float(0.2), float(1.0), open);
    // 收束時像倒掛的傘（外緣、配重往下垂），攤開時壓平
    const hang = float(1).sub(open).mul(r0).mul(0.95);
    const flutter = sin(theta.mul(5).add(T.mul(0.011)).add(u.uSeed)).mul(r0).mul(u.uWave);
    const weightDrop = kind.equal(2).select(float(0.015), float(0));
    const bowl = u.uBowl.mul(float(1).sub(r0.mul(r0)));
    const p = positionLocal;
    let x = p.x.mul(s), z = p.z.mul(s);
    let y = p.y.sub(hang).add(flutter).sub(bowl).sub(weightDrop.mul(open));
    // 傾斜
    y = y.add(x.mul(u.uTiltX)).add(z.mul(u.uTiltZ));
    // 旋轉
    const cs = cos(u.uSpin), sn = sin(u.uSpin);
    const xr = x.mul(cs).sub(z.mul(sn));
    const zr = x.mul(sn).add(z.mul(cs));
    const m = baseToon(name);
    m.vertexColors = false;          // 頂點色由 waterCutColor() 讀取
    m.side = DoubleSide;
    m.positionNode = vec3(xr, y, zr);
    m.colorNode = waterCutColor();
    // 網線很細，輪廓線會讓它變粗糊成一片；輪廓交給配重與鉛繩的深色頂點色
    mats.adopt(m, { ...DARK, outline: false });
    return { material: m, u };
  }

  // ── 水灘 ───────────────────────────────────────────────────────────────
  /**
   * @param {any} fadeNode 逐 instance 的淡入值 0..1（instancedBufferAttribute 節點）
   */
  function makePuddleWater(fadeNode) {
    const m = new MeshBasicNodeMaterial();
    m.name = 'm6a_puddle_water';
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
    const r = uv().x;                                 // 0 中心 → 1 邊緣
    const deep = vec3(0.012, 0.11, 0.24);             // v1.1 rgba(18,95,135)（線性）
    const main = vec3(0.016, 0.3, 0.52);              // v1.1 rgba(32,148,190)
    const shallow = vec3(0.09, 0.58, 0.78);           // v1.1 rgba(85,200,230)
    let col = mix(deep, main, smoothstep(0.0, 0.55, r));
    col = mix(col, shallow, smoothstep(0.55, 0.95, r).mul(0.6));
    // 天空倒影：斜向的淡亮帶，隨時間緩慢滑動；再加細碎閃光
    const pw = positionWorld.xz;
    const streak = smoothstep(0.75, 1.0, sin(dot(pw, vec2(2.4, -1.3)).mul(3.2).add(T.mul(0.0011))).mul(0.5).add(0.5));
    const glint = smoothstep(0.93, 1.0, sin(pw.x.mul(37).add(T.mul(0.004))).mul(sin(pw.y.mul(41).sub(T.mul(0.0031)))));
    col = col.add(vec3(0.75, 0.88, 0.95).mul(streak.mul(0.35).add(glint.mul(0.6)).mul(float(1).sub(r.mul(0.6)))));
    const edge = float(1).sub(smoothstep(0.82, 1.0, r));
    const alpha = mix(float(0.62), float(0.82), float(1).sub(r)).mul(edge).mul(fadeNode);
    m.colorNode = vec4(col, alpha);
    return mats.adopt(m, { ...DARK, outline: false });
  }
  function makePuddleRim(fadeNode) {
    const m = new MeshBasicNodeMaterial();
    m.name = 'm6a_puddle_rim';
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
    const r = uv().x;
    // 外圈濕石：v1.1 rgba(50,58,68,0.35)，往外淡出
    const alpha = smoothstep(1.0, 0.7, r).mul(0.42).mul(fadeNode);
    m.colorNode = vec4(vec3(0.03, 0.04, 0.055), alpha);
    return mats.adopt(m, { ...DARK, outline: false });
  }

  // ── 飛行物圓影 ───────────────────────────────────────────────────────────
  function makeShadowBlob(alphaNode) {
    const m = new MeshBasicNodeMaterial();
    m.name = 'm6a_shadow_blob';
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
    const r = length(uv().sub(0.5)).mul(2);
    const a = smoothstep(1.0, 0.25, r).mul(alphaNode);
    m.colorNode = vec4(vec3(0, 0, 0), a);
    return mats.adopt(m, { ...DARK, outline: false });
  }

  return {
    pebble, wood, fiber, basket, meat,
    pearl, shardPearl, woodFloat, meatFloat,
    makeNet, makePuddleWater, makePuddleRim, makeShadowBlob,
  };
}
