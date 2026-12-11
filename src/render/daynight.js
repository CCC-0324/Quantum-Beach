// ═══════════════════════════════════════════════════════════════════════════
// src/render/daynight.js — 晝夜：燈光、背景與材質 uniform 的反應
// ───────────────────────────────────────────────────────────────────────────
// ‧ 週期常數沿用 v1.1（白天 300000ms、轉換 10000ms、夜晚 30000ms），
//   狀態機本體在 core/time.js 的 createDayCycle（遊戲邏輯也能用，不依賴 three.js）。
// ‧ 輸出 nightFactor（0..1）與 phase；依 nightFactor 內插：
//     白天暖白 → 黃昏橘 → 夜晚深藍、極弱；夜晚在玩家身上加一盞暖色點光源。
// ‧ 背景：沿用 v1.1 的藍色漸層，夜晚漸暗到純黑（確保全黑區的物件剪影不會襯在背景上）。
// ‧ debug：setTimeOverride(t)，t = 0..1（0 白天、0.5 黃昏、1 夜晚）、
//   'day' | 'dusk' | 'night'，或 null 恢復依時間運作。
// ═══════════════════════════════════════════════════════════════════════════
import { Color } from 'three/webgpu';
import { uniform, vec3, mix, screenUV, smoothstep, float } from 'three/tsl';
import { createDayCycle } from '../core/time.js';

/** 關鍵幀（t = nightFactor）。顏色為 sRGB hex，強度為 three.js 物理單位。暫定、可調。 */
export const DAYNIGHT_KEYS = [
  { t: 0.0, sun: '#fff1dc', sunI: 2.4, sky: '#d8ecff', ground: '#e6d3a8', hemiI: 1.1, player: 0 },
  { t: 0.5, sun: '#ff9a52', sunI: 1.5, sky: '#f0a37c', ground: '#5c4057', hemiI: 0.75, player: 1.5 },
  { t: 1.0, sun: '#5b7bc4', sunI: 0.25, sky: '#3a5596', ground: '#1c2440', hemiI: 0.7, player: 7.0 },
];

/** v1.1 背景漸層（rgb(15,39,68) → rgb(46,96,128)，畫面上方 → 60% 高度） */
const BG_TOP = new Color('rgb(15,39,68)');
const BG_BOTTOM = new Color('rgb(46,96,128)');

const _c1 = new Color(), _c2 = new Color();
function lerpKey(f, field, out) {
  const k = DAYNIGHT_KEYS;
  let i = 0;
  while (i < k.length - 2 && f > k[i + 1].t) i++;
  const a = k[i], b = k[i + 1];
  const u = Math.min(1, Math.max(0, (f - a.t) / (b.t - a.t)));
  if (out) {
    _c1.set(a[field]); _c2.set(b[field]);
    return out.copy(_c1).lerp(_c2, u);
  }
  return a[field] + (b[field] - a[field]) * u;
}

/**
 * @param {{ scene: any, time: any, lighting: any, materials: any, cycle?: any }} opts
 */
export function createDayNight({ scene, time, lighting, materials, cycle }) {
  const dayCycle = cycle || createDayCycle(time.nowMs);
  time.dayCycle = dayCycle;

  // 背景：螢幕空間漸層 × (1 - nightFactor)
  const uBgDim = uniform(1);
  const top = vec3(BG_TOP.r, BG_TOP.g, BG_TOP.b);
  const bottom = vec3(BG_BOTTOM.r, BG_BOTTOM.g, BG_BOTTOM.b);
  scene.backgroundNode = mix(top, bottom, smoothstep(float(0), float(0.6), screenUV.y)).mul(uBgDim);

  const dn = {
    cycle: dayCycle,
    get nightFactor() { return dayCycle.nightFactor; },
    get phase() { return dayCycle.phase; },
    setTimeOverride(t) { dayCycle.setOverride(t); dn.update(); },
    /** 每幀呼叫 */
    update() {
      dayCycle.update(time.nowMs);
      const f = dayCycle.nightFactor;
      lerpKey(f, 'sun', lighting.sun.color);
      lighting.sun.intensity = lerpKey(f, 'sunI');
      lerpKey(f, 'sky', lighting.hemi.color);
      lerpKey(f, 'ground', lighting.hemi.groundColor);
      lighting.hemi.intensity = lerpKey(f, 'hemiI');
      lighting.playerLight.intensity = lerpKey(f, 'player');
      lighting.playerLight.visible = f > 0.001;
      // 夜晚完全時陰影強度為 0（看不見的物件不能用影子洩漏位置）
      lighting.sun.shadow.intensity = 1 - f;
      uBgDim.value = Math.pow(1 - f, 1.5);
      materials.setNight(f);
      return dn;
    },
  };
  dn.update();
  return dn;
}
