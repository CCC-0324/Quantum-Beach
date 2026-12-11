// M10 UI — 過場層：淡黑（fade）與白閃（flash）
// v1.1 以每幀固定增減 opacity；這裡改用 Web Animations API 以毫秒計時，與幀率無關，並回傳 Promise。
// 預設時間對應 v1.1：淡黑每段約 370ms（0.045/幀 × 60fps），白閃淡入約 185ms、淡出約 480ms。

import { h } from '../core/dom.js';

export const FADE_MS = 370;
export const FLASH_MS = 660;
const FLASH_PEAK = 0.28; // 白閃在總時長 28% 處達到全白（v1.1：淡入 0.09/幀、淡出 0.035/幀）

function createOpacityAnimator(el) {
  let current = null;

  function stop() {
    if (!current) return;
    const anim = current;
    current = null;
    anim.cancel();
  }

  /**
   * 從目前（可能是動畫中途）的不透明度動到目標值。
   * 被新的動畫打斷時，舊的 Promise 以 false 結束；正常完成為 true。
   */
  function run(keyframes, ms, easing) {
    const from = parseFloat(getComputedStyle(el).opacity) || 0;
    stop();
    const frames = keyframes(from);
    const to = frames[frames.length - 1].opacity;
    if (!(ms > 0) || typeof el.animate !== 'function') {
      el.style.opacity = String(to);
      return Promise.resolve(true);
    }
    el.style.opacity = String(from);
    el.style.willChange = 'opacity';
    const anim = el.animate(frames, { duration: ms, easing, fill: 'forwards' });
    current = anim;
    return new Promise((resolve) => {
      let settled = false;
      anim.onfinish = () => {
        if (settled) return;
        settled = true;
        el.style.opacity = String(to);
        el.style.willChange = '';
        if (current === anim) current = null;
        anim.cancel(); // 移除 fill 效果，改由 inline style 保持最終值
        resolve(true);
      };
      anim.oncancel = () => {
        if (settled) return;
        settled = true;
        resolve(false);
      };
    });
  }

  return { run, stop, get opacity() { return parseFloat(getComputedStyle(el).opacity) || 0; } };
}

export function createOverlays() {
  const fadeEl = h('div', { class: 'qb-fade', 'aria-hidden': 'true' });
  const flashEl = h('div', { class: 'qb-flash', 'aria-hidden': 'true' });
  const fader = createOpacityAnimator(fadeEl);
  const flasher = createOpacityAnimator(flashEl);

  /** toBlack=true 淡入黑畫面，false 從黑畫面淡出 */
  function fade(toBlack, ms = FADE_MS) {
    const target = toBlack ? 1 : 0;
    return fader.run((from) => [{ opacity: from }, { opacity: target }], ms, 'ease-in-out');
  }

  /** 淡入黑 → 執行 midpoint（可 async，例如切地圖）→ 淡出 */
  async function transition(midpoint, { inMs = FADE_MS, outMs = FADE_MS } = {}) {
    await fade(true, inMs);
    try {
      if (typeof midpoint === 'function') await midpoint();
    } finally {
      await fade(false, outMs);
    }
  }

  /** 白色閃光：快速變白再慢慢退去 */
  function flash(ms = FLASH_MS) {
    return flasher.run(
      (from) => [
        { opacity: from, easing: 'ease-out' },
        { opacity: 1, offset: FLASH_PEAK, easing: 'ease-in-out' },
        { opacity: 0 },
      ],
      ms,
      'linear',
    );
  }

  return {
    fadeEl,
    flashEl,
    fade,
    transition,
    flash,
    stop() {
      fader.stop();
      flasher.stop();
    },
    getState: () => ({ fade: fader.opacity, flash: flasher.opacity }),
  };
}
