// M10 UI — 背包欄（v1.1 § 09 的 UI 部分）
// 1–10 格；每排 5 格，靠右對齊、格數增加時往左延伸（row-reverse + wrap，DOM 倒序插入，與 v1.1 相同）。
// 點有物品的格子 → 發出 ui:dropItem；是否真的丟得出去由遊戲判斷，UI 只依 setDropBlocked() 顯示紅框。

import { h, replayClass, releasePointerFocus } from '../core/dom.js';
import { UI_EVENTS } from '../core/emitter.js';
import { ITEM_META, itemLabel } from '../icons/itemIcons.js';

export const MAX_SLOTS = 10;

/** items 可為 'knife' 或 { type, durability?, maxDurability?, label? }；null 代表空格 */
export function normalizeItem(item) {
  if (item == null || item === '') return null;
  if (typeof item === 'string') return { type: item };
  if (typeof item === 'object' && typeof item.type === 'string') return { ...item };
  throw new TypeError(`setInventory: 無法辨識的物品 ${JSON.stringify(item)}`);
}

export function createInventory({ emit, icons, labels = {} }) {
  const el = h('div', { class: 'qb-inventory', role: 'group', 'aria-label': '背包', hidden: true });
  const slots = [];
  const state = { items: [], capacity: 0, visible: false, blocked: false };

  const labelOf = (item) => item.label ?? labels[item.type] ?? itemLabel(item.type);

  function makeSlot(index) {
    const img = h('img', { class: 'qb-slot__icon', alt: '', draggable: 'false', decoding: 'async', hidden: true });
    const bar = h('i');
    const dur = h('div', { class: 'qb-slot__dur', hidden: true }, bar);
    const face = h('div', { class: 'qb-slot__face qb-glass' }, img, dur);
    const btn = h('button', {
      class: 'qb-slot is-empty',
      type: 'button',
      'data-qb-interactive': '',
      'data-index': index,
    }, face);
    const slot = { index, btn, img, dur, bar, item: null, iconToken: 0 };
    btn.addEventListener('click', (e) => {
      releasePointerFocus(e);
      if (!slot.item) return;
      if (state.blocked) replayClass(btn, 'is-shake');
      emit(UI_EVENTS.DROP_ITEM, { index, item: slot.item.type, blocked: state.blocked });
    });
    btn.addEventListener('pointerenter', () => {
      if (slot.item) emit(UI_EVENTS.SLOT_HOVER, { index, item: slot.item.type });
    });
    return slot;
  }

  function swapIcon(slot, url, token) {
    const probe = new Image();
    probe.decoding = 'async';
    probe.src = url;
    const apply = () => {
      if (slot.iconToken !== token) return;
      slot.img.classList.add('is-swapping');
      requestAnimationFrame(() => {
        if (slot.iconToken !== token) return;
        slot.img.src = url;
        slot.img.dataset.source = 'provider';
        slot.img.classList.remove('is-swapping');
      });
    };
    (probe.decode ? probe.decode() : Promise.resolve()).then(apply, () => {});
  }

  function setIcon(slot, type) {
    const token = ++slot.iconToken;
    slot.img.src = icons.placeholder(type);
    slot.img.dataset.source = 'placeholder';
    slot.img.hidden = false;
    const pending = icons.resolve(type);
    if (pending) pending.then((url) => url && swapIcon(slot, url, token));
  }

  function renderSlot(slot, item, animate) {
    const prevType = slot.item?.type ?? null;
    const type = item?.type ?? null;
    slot.item = item;
    slot.btn.classList.toggle('is-filled', !!item);
    slot.btn.classList.toggle('is-empty', !item);
    slot.btn.classList.toggle('is-blocked', !!item && state.blocked);

    if (type !== prevType) {
      if (type) {
        setIcon(slot, type);
        if (animate) replayClass(slot.btn, 'is-new');
      } else {
        slot.iconToken++;
        slot.img.hidden = true;
        slot.img.removeAttribute('src');
      }
    }

    // 耐久度條（v1.1：尖碎片刀，上限 10，≤2 變紅；-1 或未提供 = 不顯示）
    const max = item?.maxDurability ?? ITEM_META[type]?.maxDurability ?? 10;
    const hasDur = !!item && Number.isFinite(item.durability) && item.durability >= 0;
    slot.dur.hidden = !hasDur;
    if (hasDur) {
      const ratio = Math.min(1, Math.max(0, item.durability / max));
      slot.dur.style.setProperty('--qb-dur', ratio.toFixed(3));
      slot.dur.classList.toggle('is-low', item.durability <= max * 0.2);
    }

    if (item) {
      const label = labelOf(item);
      const durText = hasDur ? `，耐久 ${item.durability}/${max}` : '';
      slot.btn.title = label;
      slot.btn.setAttribute('aria-label', state.blocked ? `${label}${durText}（周圍沒有空位，無法丟出）` : `丟出${label}${durText}`);
      slot.btn.setAttribute('aria-disabled', state.blocked ? 'true' : 'false');
    } else {
      slot.btn.removeAttribute('title');
      slot.btn.setAttribute('aria-label', '空格');
      slot.btn.setAttribute('aria-disabled', 'true');
    }
  }

  function setInventory(items = [], capacity = 0, opts = {}) {
    if (!Array.isArray(items)) throw new TypeError('setInventory: items 必須是陣列');
    const cap = Math.max(0, Math.min(MAX_SLOTS, Math.floor(Number(capacity) || 0)));
    const normalized = items.slice(0, cap).map(normalizeItem);
    if (items.length > cap) {
      console.warn(`[ui] setInventory：物品數 ${items.length} 超過容量 ${cap}，多出的不顯示`);
    }
    if (typeof opts.blocked === 'boolean') state.blocked = opts.blocked;
    const visible = opts.visible ?? cap > 0;
    const prevCap = state.capacity;
    const animate = state.visible && visible;

    while (slots.length < cap) slots.push(makeSlot(slots.length));
    if (cap !== prevCap) {
      // row-reverse：倒序插入，視覺上第 0 格在最左、最後一格靠近錨點側（與 v1.1 相同）
      el.replaceChildren(...slots.slice(0, cap).reverse().map((s) => s.btn));
      if (animate) for (let i = prevCap; i < cap; i++) replayClass(slots[i].btn, 'is-new');
    }
    for (let i = 0; i < cap; i++) renderSlot(slots[i], normalized[i] ?? null, animate);
    for (let i = cap; i < slots.length; i++) {
      slots[i].item = null;
      slots[i].iconToken++;
    }

    state.items = normalized.map((it) => it && { ...it });
    state.capacity = cap;
    state.visible = visible && cap > 0;
    el.hidden = !state.visible;
  }

  function setDropBlocked(blocked) {
    state.blocked = !!blocked;
    for (let i = 0; i < state.capacity; i++) renderSlot(slots[i], slots[i].item, false);
  }

  // 換了圖示來源（例如 M6a 模型載入完成）→ 重新取圖
  icons.onChange(() => {
    for (let i = 0; i < state.capacity; i++) {
      const slot = slots[i];
      if (slot.item) setIcon(slot, slot.item.type);
    }
  });

  return {
    el,
    setInventory,
    setDropBlocked,
    getState: () => ({
      items: state.items.map((it) => it && { ...it }),
      capacity: state.capacity,
      visible: state.visible,
      blocked: state.blocked,
    }),
  };
}
