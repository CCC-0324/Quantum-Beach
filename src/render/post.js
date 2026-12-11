// ═══════════════════════════════════════════════════════════════════════════
// src/render/post.js — 後製管線（TSL RenderPipeline）
// ───────────────────────────────────────────────────────────────────────────
//   場景（含 toon 輪廓線）→ tilt-shift（依螢幕 Y 的帶狀模糊，焦點帶跟隨玩家）
//   + bloom（只取 MRT 的 emissive 緩衝：只有發光物會發光）→ 飽和度補償 → vignette（輕微）
//   → AgX tone mapping + sRGB（RenderPipeline 最後統一套用）
//
// ‧ 輪廓線：採用 three/webgpu 的 toonOutlinePass（inverted hull，同一個場景 pass 內
//   為每個 toon 物件多畫一次背面外擴）的子類別，差異：
//     1. 每個材質自己的輪廓色（偏深的同色相，而非統一純黑）與寬度倍率；
//     2. 輪廓同樣套用夜晚黑暗遮罩（全黑區不會留下輪廓剪影）；
//     3. 螢幕空間固定像素寬（細線），不隨縮放變粗。
//   只有 materials.toon()（userData.qb.outline = true）的不透明材質會有輪廓。
// ‧ 品質：low 關閉輪廓/bloom/tilt-shift；med/high 見 quality.js。
// ═══════════════════════════════════════════════════════════════════════════
import { RenderPipeline, ToonOutlinePassNode, PassNode } from 'three/webgpu';
import {
  pass, mrt, output, emissive, uniform, vec2, vec3, vec4, float, screenUV, screenSize, smoothstep, abs, length,
  saturation,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/** 後製預設值（暫定、可調；與 docs/ART_DIRECTION.md 同步） */
export const POST_DEFAULTS = Object.freeze({
  bloomStrength: 0.9,
  bloomRadius: 0.35,
  bloomThreshold: 0.15,   // 作用在 emissive 緩衝上；非發光物本來就不進 bloom
  tiltShift: 0.6,         // 0..1，模糊強度
  tiltShiftMaxPx: 7,      // 強度 1 時的最大模糊半徑（CSS 像素）
  tiltShiftBand: 0.14,    // 焦點帶半寬（螢幕高度比例）
  tiltShiftFalloff: 0.32, // 從清晰到最大模糊的過渡距離（螢幕高度比例）
  vignette: 0.22,         // 0..1
  saturation: 1.22,       // tone mapping 前的飽和度補償（AgX 會壓低飽和度）
  outlinePx: 1.25,        // 輪廓線寬（CSS 像素）
});

/** 依材質設定畫輪廓的 toonOutlinePass 子類別 */
class DioramaOutlinePassNode extends ToonOutlinePassNode {
  static get type() { return 'DioramaOutlinePassNode'; }

  constructor(scene, camera, materials, samples) {
    // 父類別會建立一個預設輪廓材質（不使用），參數只是為了讓它能正常建構
    super(scene, camera, vec3(0, 0, 0), float(0.003), float(1));
    this.qbMaterials = materials;
    this.options = { samples };
  }

  updateBefore(frame) {
    const { renderer } = frame;
    const prev = renderer.getRenderObjectFunction();
    const mats = this.qbMaterials;
    renderer.setRenderObjectFunction((object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId) => {
      if (object.isMesh && material.wireframe !== true && material.userData?.qb?.outline === true) {
        const om = mats.outlineFor(material);
        if (om) renderer.renderObject(object, scene, camera, geometry, om, group, lightsNode, clippingContext, passId);
      }
      renderer.renderObject(object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId);
    });
    PassNode.prototype.updateBefore.call(this, frame);
    renderer.setRenderObjectFunction(prev);
  }
}

/**
 * @param {{ renderer: any, scene: any, camera: any, quality: any, materials: any }} opts
 */
export function createPost({ renderer, scene, camera, quality, materials }) {
  const u = {
    bloomStrength: uniform(POST_DEFAULTS.bloomStrength),
    bloomRadius: uniform(POST_DEFAULTS.bloomRadius),
    bloomThreshold: uniform(POST_DEFAULTS.bloomThreshold),
    tiltShift: uniform(POST_DEFAULTS.tiltShift),
    tiltShiftMaxPx: uniform(POST_DEFAULTS.tiltShiftMaxPx),
    tiltShiftBand: uniform(POST_DEFAULTS.tiltShiftBand),
    tiltShiftFalloff: uniform(POST_DEFAULTS.tiltShiftFalloff),
    focusY: uniform(0.5),
    vignette: uniform(POST_DEFAULTS.vignette),
    saturation: uniform(POST_DEFAULTS.saturation),
    pixelRatio: uniform(1),
  };

  const pipeline = new RenderPipeline(renderer);
  let scenePass = null, bloomPass = null;
  let built = null;

  function build() {
    scenePass?.dispose();
    bloomPass?.dispose();
    const s = quality.settings;
    const samples = s.antialias ? 4 : 0;
    scenePass = s.outline
      ? new DioramaOutlinePassNode(scene, camera, materials, samples)
      : pass(scene, camera, { samples });
    if (s.bloom) scenePass.setMRT(mrt({ output, emissive }));

    const color = scenePass.getTextureNode('output');
    let result = color;

    // ── tilt-shift：Vogel disk 取樣，半徑依「與焦點帶的螢幕 Y 距離」變化 ──
    const N = s.tiltShiftSamples | 0;
    if (N > 0) {
      const dist = abs(screenUV.y.sub(u.focusY));
      const amount = smoothstep(u.tiltShiftBand, u.tiltShiftBand.add(u.tiltShiftFalloff), dist).mul(u.tiltShift);
      const radius = amount.mul(u.tiltShiftMaxPx).mul(u.pixelRatio).div(screenSize);
      let acc = vec4(0);
      const GOLDEN = 2.399963229728653;
      for (let i = 0; i < N; i++) {
        const r = Math.sqrt((i + 0.5) / N);
        const a = i * GOLDEN;
        acc = acc.add(color.sample(screenUV.add(vec2(Math.cos(a) * r, Math.sin(a) * r).mul(radius))));
      }
      result = acc.div(N);
    }

    // ── bloom：只吃 emissive 緩衝 ──
    if (s.bloom) {
      const emissiveTex = scenePass.getTextureNode('emissive');
      bloomPass = bloom(emissiveTex, u.bloomStrength, u.bloomRadius, u.bloomThreshold);
      result = vec4(result.rgb.add(bloomPass.rgb), 1);
    } else {
      bloomPass = null;
    }

    // ── 飽和度補償（AgX 前）──
    result = vec4(saturation(result.rgb, u.saturation), 1);

    // ── vignette ──
    if (s.vignette) {
      const d = length(screenUV.sub(0.5)).mul(1.35);
      const vig = float(1).sub(smoothstep(0.45, 1.0, d).mul(u.vignette));
      result = vec4(result.rgb.mul(vig), 1);
    }

    pipeline.outputNode = result;
    pipeline.needsUpdate = true;
    built = { outline: s.outline, bloom: s.bloom, tilt: N, vignette: s.vignette, samples };
  }
  build();

  const post = {
    pipeline,
    uniforms: u,
    get scenePass() { return scenePass; },
    get built() { return { ...built }; },
    /** 目前參數（GUI 綁定用）；改值後會即時反映到 uniform */
    params: {
      get bloomStrength() { return u.bloomStrength.value; }, set bloomStrength(v) { u.bloomStrength.value = v; },
      get bloomRadius() { return u.bloomRadius.value; }, set bloomRadius(v) { u.bloomRadius.value = v; },
      get bloomThreshold() { return u.bloomThreshold.value; }, set bloomThreshold(v) { u.bloomThreshold.value = v; },
      get tiltShift() { return u.tiltShift.value; }, set tiltShift(v) { u.tiltShift.value = v; },
      get tiltShiftMaxPx() { return u.tiltShiftMaxPx.value; }, set tiltShiftMaxPx(v) { u.tiltShiftMaxPx.value = v; },
      get tiltShiftBand() { return u.tiltShiftBand.value; }, set tiltShiftBand(v) { u.tiltShiftBand.value = v; },
      get tiltShiftFalloff() { return u.tiltShiftFalloff.value; }, set tiltShiftFalloff(v) { u.tiltShiftFalloff.value = v; },
      get vignette() { return u.vignette.value; }, set vignette(v) { u.vignette.value = v; },
      get saturation() { return u.saturation.value; }, set saturation(v) { u.saturation.value = v; },
      get outlinePx() { return materials.outlineCssPx; }, set outlinePx(v) { materials.outlineCssPx = v; },
    },
    /** 焦點帶中心（螢幕 UV y，0 = 上、1 = 下） */
    setFocusY(y) { u.focusY.value = Math.min(1.2, Math.max(-0.2, y)); },
    /** 品質改變時重建 */
    rebuild: build,
    render(pixelRatio = 1) {
      u.pixelRatio.value = pixelRatio;
      pipeline.render();
    },
    dispose() {
      scenePass?.dispose();
      bloomPass?.dispose();
      pipeline.dispose();
    },
  };
  materials.outlineCssPx = POST_DEFAULTS.outlinePx;
  return post;
}
