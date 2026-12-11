// M10 UI — 紀錄碼按鈕（右下角 !）與紀錄碼彈窗（v1.1 § 30 的 UI 部分）
// 按鈕 → 發出 ui:requestSaveCode，遊戲編碼後呼叫 showSaveCode(code)。
// 彈窗：點紀錄碼 = 複製（成功顯示綠框 ✓）；點彈窗外 / Esc = 關閉。

import { h, svgFromMarkup, releasePointerFocus } from '../core/dom.js';
import { UI_EVENTS } from '../core/emitter.js';
import { SAVECODE_ICON, COPY_ICON, CHECK_ICON } from '../icons/buttonIcons.js';

const COPIED_MS = 1200;

async function copyText(text, doc) {
  try {
    if (navigator.clipboard?.writeText && globalThis.isSecureContext !== false) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 權限被拒或非安全來源 → 改用舊方法
  }
  const ta = doc.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-1000px;left:0;opacity:0;';
  doc.body.append(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = doc.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

export function createSaveCode({ emit, doc = document }) {
  const button = h('button', {
    class: 'qb-savecode-btn',
    type: 'button',
    title: '紀錄碼',
    'aria-label': '顯示紀錄碼',
    'data-qb-interactive': '',
    hidden: true,
  }, h('span', { class: 'qb-savecode-btn__puck qb-glass' }, svgFromMarkup(SAVECODE_ICON)));

  const codeEl = h('span', { class: 'qb-popup__code' });
  const stateEl = h('span', { class: 'qb-popup__state', 'aria-hidden': 'true' }, svgFromMarkup(COPY_ICON), svgFromMarkup(CHECK_ICON));
  // 用 div[role=button] 而非 <button>：按鈕內的文字在部分瀏覽器無法選取，複製失敗時需要能手動選字
  const card = h('div', {
    class: 'qb-popup__card qb-glass',
    role: 'button',
    tabindex: '0',
    'aria-label': '複製紀錄碼',
    'data-qb-interactive': '',
  }, codeEl, stateEl);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      card.click();
    }
  });
  const popup = h('div', {
    class: 'qb-popup',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': '紀錄碼',
    'data-qb-interactive': '',
    hidden: true,
  }, card);

  const state = { buttonVisible: false, open: false, code: '' };
  let copiedTimer = 0;
  let closeTimer = 0;

  button.addEventListener('click', (e) => {
    releasePointerFocus(e);
    emit(UI_EVENTS.REQUEST_SAVE_CODE, {});
  });

  card.addEventListener('click', async (e) => {
    e.stopPropagation();
    const code = state.code;
    const ok = await copyText(code, doc);
    if (ok) {
      // 點擊時 user-select:all 會順便反白文字；複製成功就不需要反白
      const sel = doc.getSelection?.();
      if (sel && sel.anchorNode && card.contains(sel.anchorNode)) sel.removeAllRanges();
      card.classList.add('is-copied');
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => card.classList.remove('is-copied'), COPIED_MS);
    } else {
      // 無法寫入剪貼簿：選取文字，讓玩家可以長按/右鍵自行複製
      const sel = doc.getSelection?.();
      if (sel) {
        const range = doc.createRange();
        range.selectNodeContents(codeEl);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
    emit(UI_EVENTS.SAVE_CODE_COPIED, { code, ok });
  });

  popup.addEventListener('click', (e) => {
    if (e.target === popup) close(true);
  });

  const onKey = (e) => {
    if (state.open && e.key === 'Escape') {
      e.stopPropagation();
      close(true);
    }
  };
  doc.addEventListener('keydown', onKey, true);

  function show(code) {
    clearTimeout(closeTimer);
    state.code = String(code ?? '');
    state.open = true;
    codeEl.textContent = state.code;
    card.classList.remove('is-copied');
    popup.hidden = false;
    requestAnimationFrame(() => popup.classList.add('is-open'));
  }

  function close(byUser = false) {
    if (!state.open) return;
    state.open = false;
    popup.classList.remove('is-open');
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!state.open) popup.hidden = true;
    }, 200);
    if (byUser) emit(UI_EVENTS.SAVE_CODE_CLOSED, {});
  }

  function setButtonVisible(visible) {
    state.buttonVisible = !!visible;
    button.hidden = !state.buttonVisible;
  }

  return {
    button,
    popup,
    show,
    hide: () => close(false),
    setButtonVisible,
    destroy() {
      clearTimeout(copiedTimer);
      clearTimeout(closeTimer);
      doc.removeEventListener('keydown', onKey, true);
    },
    getState: () => ({ ...state }),
  };
}
