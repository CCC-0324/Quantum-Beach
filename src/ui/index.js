// M10 UI — 對外入口
// DOM 疊在遊戲 canvas 上。UI 只負責顯示與發出事件，不含任何遊戲邏輯。
// 契約：docs/modules/m10-ui.md

import { h } from './core/dom.js';
import { toEmitter, UI_EVENTS } from './core/emitter.js';
import { injectStyles } from './styles.js';
import { createIconResolver } from './icons/iconResolver.js';
import { createInventory } from './components/inventory.js';
import { createActionButtons } from './components/actionButtons.js';
import { createOverlays } from './components/overlays.js';
import { createTitleScreen } from './components/titleScreen.js';
import { createSaveCode } from './components/saveCode.js';

export { UI_EVENTS } from './core/emitter.js';
export { ITEM_META } from './icons/itemIcons.js';
export { placeholderIconUrl } from './icons/iconResolver.js';
export { createModelIconRenderer } from './icons/modelIconRenderer.js';

// UI 上可互動元素的指標/觸控事件不再往外傳，遊戲綁在 window / document 的輸入不會誤觸（例如點按鈕時角色移動）
const SWALLOWED_EVENTS = [
  'pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'click', 'dblclick',
  'touchstart', 'touchmove', 'touchend', 'contextmenu', 'wheel',
];

/**
 * @param {HTMLElement} rootEl  覆蓋在 canvas 上的容器（UI 會在裡面建立一個鋪滿的圖層）
 * @param {{ emit(name, payload): void } | EventTarget | ((name, payload) => void) | null} events
 * @param {object} [options]
 * @param {string} [options.title='Quantum-Beach']   標題畫面名稱
 * @param {(type: string) => string | null | Promise<string | null>} [options.iconProvider]  背包物品圖片來源
 * @param {Record<string, string>} [options.itemLabels]  覆寫物品名稱
 */
export function createUI(rootEl, events, options = {}) {
  if (!rootEl || rootEl.nodeType !== 1) throw new TypeError('createUI: rootEl 必須是 DOM 元素');
  const doc = rootEl.ownerDocument;
  injectStyles(doc);
  const emit = toEmitter(events);

  const layer = h('div', { class: 'qb-ui', 'data-qb-ui': '' });
  if (rootEl === doc.body || rootEl === doc.documentElement) {
    layer.classList.add('qb-ui--fixed');
  } else if (getComputedStyle(rootEl).position === 'static') {
    rootEl.style.position = 'relative';
  }

  const icons = createIconResolver({ provider: options.iconProvider });
  const overlays = createOverlays();
  const inventory = createInventory({ emit, icons, labels: options.itemLabels });
  const actions = createActionButtons({ emit });
  const saveCode = createSaveCode({ emit, doc });
  const title = createTitleScreen({ emit, name: options.title });

  const hud = h('div', { class: 'qb-hud' }, inventory.el, ...actions.els, saveCode.button);
  layer.append(overlays.fadeEl, overlays.flashEl, hud, saveCode.popup, title.el);
  rootEl.append(layer);

  const swallow = (e) => {
    if (e.target instanceof Element && e.target.closest('[data-qb-interactive]')) e.stopPropagation();
  };
  for (const type of SWALLOWED_EVENTS) layer.addEventListener(type, swallow);
  // 長按按鈕不跳出系統選單（紀錄碼文字除外，保留手動複製）
  const noMenu = (e) => {
    if (e.target instanceof Element && !e.target.closest('.qb-popup__code, .qb-title__input')) e.preventDefault();
  };
  layer.addEventListener('contextmenu', noMenu);

  let destroyed = false;

  const api = {
    /** UI 圖層根元素 */
    el: layer,
    /** 事件名稱常數 */
    events: UI_EVENTS,

    // ── 背包 ──
    /**
     * @param {Array<string | {type, durability?, maxDurability?, label?} | null>} items
     * @param {number} capacity 0–10；0 = 隱藏背包欄（尚未取得背包）
     * @param {{ visible?: boolean, blocked?: boolean }} [opts]
     */
    setInventory(items, capacity, opts) {
      inventory.setInventory(items, capacity, opts);
    },
    /** 玩家周圍 8 格都被佔用、無法丟出物品 → 有物品的格子顯示紅框 */
    setDropBlocked(blocked) {
      inventory.setDropBlocked(blocked);
    },
    /** 更換物品圖示來源（例如 M6a 載入後換成 3D 預覽圖）；傳 null 回到 SVG 佔位圖 */
    setIconProvider(provider) {
      icons.setProvider(provider);
    },

    // ── 功能按鈕 ──
    /**
     * 部分更新：{ anchor, net, rabbit, saveCode }
     * 值：true | false | 'enabled' | 'disabled' | 'hidden' | { visible?, disabled?, label? }
     * saveCode 只有顯示/隱藏（true/false 或 { visible }）。
     */
    setButtons(next = {}) {
      if (!next || typeof next !== 'object') throw new TypeError('setButtons: 參數必須是物件');
      actions.setButtons(next);
      if ('saveCode' in next) {
        const v = next.saveCode;
        saveCode.setButtonVisible(typeof v === 'object' && v !== null ? v.visible ?? false : v === true || v === 'enabled');
      }
      for (const key of Object.keys(next)) {
        if (key !== 'saveCode' && !actions.keys.includes(key)) console.warn(`[ui] setButtons：未知的按鈕「${key}」`);
      }
    },

    // ── 過場 ──
    /** 淡黑：toBlack=true 變黑、false 由黑轉回；回傳 Promise<boolean>（被打斷為 false） */
    fade: (toBlack, ms) => overlays.fade(toBlack, ms),
    /** 變黑 → await midpoint() → 轉回 */
    transition: (midpoint, opts) => overlays.transition(midpoint, opts),
    /** 白色閃光；回傳 Promise<boolean> */
    flash: (ms) => overlays.flash(ms),

    // ── 標題畫面 ──
    showTitle: (opts) => title.show(opts),
    hideTitle: (opts) => title.hide(opts),
    /** 0–1；到 1 才能開始（與 v1.1 相同：圖片載完前點擊無效） */
    setTitleProgress: (p) => title.setProgress(p),
    /** 遊戲判定紀錄碼不合法時呼叫：清空輸入框、紅色 ✕ 閃爍 */
    showCodeError: () => title.showCodeError(),
    /** 預填紀錄碼輸入框 */
    setTitleCode: (code) => title.setCode(code),

    // ── 紀錄碼 ──
    showSaveCode: (code) => saveCode.show(code),
    hideSaveCode: () => saveCode.hide(),

    // ── 版面 ──
    /** HUD 對齊 letterbox 後的畫布：與視窗邊緣的額外距離（px） */
    setViewportInsets({ top = 0, right = 0, bottom = 0, left = 0 } = {}) {
      layer.style.setProperty('--qb-inset-top', `${top}px`);
      layer.style.setProperty('--qb-inset-right', `${right}px`);
      layer.style.setProperty('--qb-inset-bottom', `${bottom}px`);
      layer.style.setProperty('--qb-inset-left', `${left}px`);
    },

    /** 目前狀態快照（除錯 / 測試用） */
    getState() {
      return {
        inventory: inventory.getState(),
        buttons: { ...actions.getState(), saveCode: { visible: saveCode.getState().buttonVisible } },
        overlays: overlays.getState(),
        title: title.getState(),
        saveCode: saveCode.getState(),
      };
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      overlays.stop();
      title.destroy();
      saveCode.destroy();
      for (const type of SWALLOWED_EVENTS) layer.removeEventListener(type, swallow);
      layer.removeEventListener('contextmenu', noMenu);
      layer.remove();
    },
  };
  return api;
}
