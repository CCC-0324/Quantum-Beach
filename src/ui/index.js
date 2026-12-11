// ████████████████████████████████████████████████████████████
// src/ui/index.js — M10 介面（目前只有原型已有的部分）
//   createHud({ game, backend })    DOM：左上按鈕（轉場 P、景深 B）、渲染後端標籤、底部說明、淡黑遮罩、錯誤畫面
//   createEdgeHintView(ctx)         3D：邊界待命時，地圖外側一個會呼吸的黃色箭頭（View 介面）
//   HUD 只讀 state；按鈕呼叫 game.input.*。樣式在 index.html 的 <style>。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { WATER_Y, standY, gridToWorld } from '../core/units.js';

export const HELP_TEXT = 'WASD／方向鍵／點擊移動 · 滾輪或雙指縮放';
export const EDGE_TEXT = '再往這個方向走一次（重按方向鍵或再點一下地圖外）就會前往下一個區域';

/** 顯示致命錯誤（例如瀏覽器不支援 WebGPU 也不支援 WebGL2） */
export function showError(msg) {
  let el = document.getElementById('err');
  if (!el) { el = document.createElement('div'); el.id = 'err'; document.body.appendChild(el); }
  el.style.display = 'flex'; el.textContent = msg;
}

export function createHud({ game, backend } = {}) {
  const $ = id => document.getElementById(id);
  const btnTrans = $('btnTrans'), btnTilt = $('btnTilt'), help = $('help'), fade = $('fade-overlay'), be = $('backend');
  if (be && backend) be.textContent = '渲染：' + backend;
  if (btnTrans) btnTrans.onclick = () => game.input.toggleTransition();
  if (btnTilt) btnTilt.onclick = () => game.input.toggleTilt();
  let edgeOn = null, lastTrans = null, lastTilt = null;
  return {
    setBackend(b) { if (be) be.textContent = '渲染：' + b; },
    /** 每幀：同步按鈕文字、淡黑遮罩、說明文字 */
    sync(state, isTransitioning) {
      if (state.transition !== lastTrans && btnTrans) { lastTrans = state.transition; btnTrans.innerHTML = `轉場：${state.transition === 'fade' ? '淡黑' : '鏡頭平移'}<kbd>P</kbd>`; }
      if (state.tilt !== lastTilt && btnTilt) { lastTilt = state.tilt; btnTilt.innerHTML = `景深：${state.tilt ? '開' : '關'}<kbd>B</kbd>`; }
      if (fade) fade.style.opacity = state.fade.alpha;
      const on = !!state.edgeArm && !isTransitioning;
      if (on !== edgeOn && help) { edgeOn = on; help.textContent = on ? EDGE_TEXT : HELP_TEXT; help.classList.toggle('edge', on); }
    },
    dispose() { if (btnTrans) btnTrans.onclick = null; if (btnTilt) btnTilt.onclick = null; },
  };
}

const SIDE_VEC = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
export function createEdgeHintView(ctx) {
  const sh = new THREE.Shape();
  sh.moveTo(0.34, 0); sh.lineTo(-0.12, 0.3); sh.lineTo(-0.02, 0); sh.lineTo(-0.12, -0.3); sh.closePath();
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2);          // 平躺在地面，箭頭指向 +x
  const m = ctx.materials.unlit({ color: 0xffd24a, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, ignoreDarkness: true, name: 'EdgeHint' });
  const mesh = new THREE.Mesh(g, m); mesh.visible = false; mesh.renderOrder = 10; mesh.name = 'edgeHint';
  return {
    object3d: mesh,
    sync(state, dtMs, nowMs, isTransitioning = false) {
      const arm = state.edgeArm, on = !!arm && !isTransitioning;
      mesh.visible = on;
      if (!on) return;
      const [vx, vz] = SIDE_VEC[arm.side];
      const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);
      const d = 0.78 + pulse * 0.14;
      const t = state.map[arm.y] ? state.map[arm.y][arm.x] : 1;
      const y = Math.max(standY(t), WATER_Y) + 0.05;
      const w = gridToWorld(arm.x + vx * d, arm.y + vz * d);
      mesh.position.set(w.x + state.mapOffset.x, y, w.z + state.mapOffset.z);
      mesh.rotation.y = Math.atan2(-vz, vx);
      mesh.scale.setScalar(1.45 + pulse * 0.2);
      m.opacity = 0.7 + pulse * 0.3;
    },
    dispose() { g.dispose(); m.dispose(); mesh.removeFromParent(); },
  };
}
