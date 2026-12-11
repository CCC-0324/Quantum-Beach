// M10 UI — 右上功能按鈕：量子錨點、漁網、量子兔
// 位置固定（v1.1：top 14 / 66 / 118，right 14），某顆隱藏時其他按鈕不會遞補，保持肌肉記憶。
// 三種狀態：hidden（不顯示）、enabled（可按）、disabled（半透明、不發事件）。

import { h, svgFromMarkup, releasePointerFocus } from '../core/dom.js';
import { UI_EVENTS } from '../core/emitter.js';
import { ANCHOR_ICON, NET_ICON, RABBIT_ICON } from '../icons/buttonIcons.js';

export const ACTION_DEFS = Object.freeze([
  { key: 'anchor', slot: 0, event: UI_EVENTS.USE_ANCHOR, label: '傳送回錨定地圖', disabledLabel: '已在錨定地圖', icon: ANCHOR_ICON },
  { key: 'net', slot: 1, event: UI_EVENTS.USE_NET, label: '撒漁網', disabledLabel: '漁網使用中', icon: NET_ICON },
  { key: 'rabbit', slot: 2, event: UI_EVENTS.USE_RABBIT, label: '召喚量子兔', disabledLabel: '目前無法召喚量子兔', icon: RABBIT_ICON },
]);

/**
 * 按鈕狀態可寫成：
 *   true / 'enabled'   → 顯示且可按
 *   'disabled'         → 顯示但停用
 *   false / 'hidden'   → 隱藏
 *   { visible?, disabled?, label? } → 部分更新（未提供的欄位沿用目前值）
 */
export function normalizeButtonState(value, prev = { visible: false, disabled: false, label: null }) {
  if (value === true || value === 'enabled') return { ...prev, visible: true, disabled: false };
  if (value === false || value === 'hidden') return { ...prev, visible: false, disabled: false };
  if (value === 'disabled') return { ...prev, visible: true, disabled: true };
  if (value && typeof value === 'object') {
    return {
      visible: value.visible ?? prev.visible,
      disabled: value.disabled ?? prev.disabled,
      label: value.label !== undefined ? value.label : prev.label,
    };
  }
  throw new TypeError(`setButtons: 無法辨識的按鈕狀態 ${JSON.stringify(value)}`);
}

export function createActionButtons({ emit }) {
  const buttons = new Map();

  for (const def of ACTION_DEFS) {
    const puck = h('span', { class: 'qb-action__puck qb-glass', 'aria-hidden': 'true' });
    const el = h('button', {
      class: `qb-action qb-action--${def.key}`,
      type: 'button',
      'data-qb-interactive': '',
      'data-action': def.key,
      'data-slot': def.slot,
      hidden: true,
    }, puck, svgFromMarkup(def.icon));
    const entry = { def, el, state: { visible: false, disabled: false, label: null } };
    el.addEventListener('click', (e) => {
      releasePointerFocus(e);
      if (!entry.state.visible || entry.state.disabled) return;
      emit(def.event, {});
    });
    buttons.set(def.key, entry);
    apply(entry);
  }

  function apply(entry) {
    const { el, def, state } = entry;
    el.hidden = !state.visible;
    el.classList.toggle('is-disabled', state.disabled);
    el.setAttribute('aria-disabled', state.disabled ? 'true' : 'false');
    const label = state.label ?? (state.disabled ? def.disabledLabel : def.label);
    el.title = label;
    el.setAttribute('aria-label', label);
  }

  /** 只更新有提供的按鈕；未知的 key 交還給呼叫端處理 */
  function setButtons(next) {
    for (const [key, value] of Object.entries(next)) {
      const entry = buttons.get(key);
      if (!entry || value === undefined) continue;
      entry.state = normalizeButtonState(value, entry.state);
      apply(entry);
    }
  }

  return {
    els: [...buttons.values()].map((b) => b.el),
    keys: [...buttons.keys()],
    setButtons,
    getState: () => Object.fromEntries([...buttons].map(([k, b]) => [k, { ...b.state }])),
  };
}
