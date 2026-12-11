// ████████████████████████████████████████████████████████████
// src/render/post.js — 後製：scene → bloom（高門檻）→ tilt-shift → 微飽和 → 淡暗角
//   tilt-shift／飽和／暗角的公式與數值＝原型定案；bloom 為新增（門檻高，只抓 glow 與水面高光）。
//   對焦帶跟著玩家：focusOn(footWorld, headWorld, follow) 每幀呼叫，腳到頭都在清楚範圍內；
//   全景（follow = 0）時對焦在畫面中央。
//   品質 low：不跑後製（tilt-shift / bloom 關閉，只保留飽和與暗角，維持色調一致）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { Fn, uniform, pass, float, vec3, vec4, mix, smoothstep, abs, dot, length, screenUV } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export const POST_DEFAULTS = Object.freeze({
  tilt: 1, band: 0.10, fall: 0.32,          // tilt-shift（原型）
  saturation: 1.12, vignette: 0.22,         // 原型
  bloomStrength: 0.35, bloomRadius: 0.4, bloomThreshold: 1.3,
});

export function createPost(renderer, scene, camera, quality) {
  const u = {
    tilt: uniform(POST_DEFAULTS.tilt), focusY: uniform(0.5), band: uniform(POST_DEFAULTS.band), fall: uniform(POST_DEFAULTS.fall),
    saturation: uniform(POST_DEFAULTS.saturation), vignette: uniform(POST_DEFAULTS.vignette),
  };
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const sceneTex = scenePass.getTextureNode('output');
  let bloomNode = null, blurNode = null, q = quality;

  function build() {
    blurNode?.dispose?.(); bloomNode?.dispose?.(); blurNode = bloomNode = null;
    let base = sceneTex;
    if (q.post && q.bloom) {
      bloomNode = bloom(sceneTex, POST_DEFAULTS.bloomStrength, POST_DEFAULTS.bloomRadius, POST_DEFAULTS.bloomThreshold);
      base = sceneTex.add(bloomNode);
    }
    if (q.post && q.tiltShift) blurNode = gaussianBlur(base, float(1.4), q.blurSigma, { resolutionScale: q.blurScale });
    pipeline.outputNode = Fn(() => {
      const c = vec3(base.rgb).toVar();
      if (blurNode) {
        const amt = smoothstep(u.band, u.band.add(u.fall), abs(screenUV.y.sub(u.focusY))).mul(u.tilt);
        c.assign(mix(c, blurNode.rgb, amt));
      }
      const lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c.assign(mix(vec3(lum), c, u.saturation));
      const vig = float(1).sub(smoothstep(0.42, 0.9, length(screenUV.sub(0.5))).mul(u.vignette));
      return vec4(c.mul(vig), 1.0);
    })();
    pipeline.needsUpdate = true;
  }
  build();

  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  return {
    pipeline, uniforms: u,
    get bloom() { return bloomNode; },
    render() { pipeline.render(); },
    /** 對焦帶跟著玩家（原型 updateFocus）：foot/head 為 world 座標，follow 0..1 */
    focusOn(foot, head, follow) {
      camera.updateMatrixWorld();
      _a.copy(foot).project(camera); _b.copy(head).project(camera);
      const ya = 0.5 - _a.y * 0.5, yb = 0.5 - _b.y * 0.5;
      const mid = (ya + yb) / 2, half = Math.abs(ya - yb) / 2;
      const fy = 0.5 + (Math.min(0.8, Math.max(0.2, mid)) - 0.5) * follow;
      u.focusY.value += (fy - u.focusY.value) * 0.2;
      u.band.value = Math.max(0.10, Math.min(0.3, half + 0.04));
    },
    setTilt(v) { u.tilt.value = v; },
    setQuality(nq) { q = nq; build(); },
    dispose() { blurNode?.dispose?.(); bloomNode?.dispose?.(); pipeline.dispose(); },
  };
}
