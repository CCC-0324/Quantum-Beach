// M10 UI — 開場標題畫面（v1.1 § 30 的 UI 部分）
// 名稱（點擊 = 全新開始）、載入進度條、紀錄碼輸入框、播放鍵、錯誤時閃爍的紅色 ✕。
// 紀錄碼是否合法由遊戲判斷：UI 發出 ui:submitCode，遊戲不接受時呼叫 showCodeError()。

import { h, svgFromMarkup, clamp01, replayClass, releasePointerFocus } from '../core/dom.js';
import { UI_EVENTS } from '../core/emitter.js';
import { PLAY_ICON } from '../icons/buttonIcons.js';

export const TITLE_FADE_MS = 600;
const CODE_MAX_LENGTH = 20;
const CODE_FILTER = /[^A-Z2-7]/g; // v1.1 紀錄碼為 Base32（A–Z、2–7）

export function createTitleScreen({ emit, name = 'Quantum-Beach' }) {
  const nameEl = h('button', {
    class: 'qb-title__name',
    type: 'button',
    'data-qb-interactive': '',
    'aria-label': `${name}：開始新遊戲`,
  }, name);
  const bar = h('div', { class: 'qb-title__bar' });
  const progress = h('div', {
    class: 'qb-title__progress',
    role: 'progressbar',
    'aria-label': '載入進度',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': '0',
  }, bar);
  const input = h('input', {
    class: 'qb-title__input',
    type: 'text',
    maxlength: CODE_MAX_LENGTH,
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
    inputmode: 'text',
    enterkeyhint: 'go',
    placeholder: '────────',
    'aria-label': '紀錄碼',
    'data-qb-interactive': '',
  });
  const errorX = h('span', { class: 'qb-title__x', 'aria-hidden': 'true' }, '✕');
  const play = h('button', {
    class: 'qb-title__play',
    type: 'button',
    'aria-label': '以紀錄碼開始',
    'data-qb-interactive': '',
  }, svgFromMarkup(PLAY_ICON));
  const codeWrap = h('div', { class: 'qb-title__code qb-glass' }, input, errorX, play);
  const live = h('span', { class: 'qb-sr-only', 'aria-live': 'polite', style: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' } });
  const el = h('div', { class: 'qb-title', role: 'dialog', 'aria-label': name, hidden: true }, nameEl, progress, codeWrap, live);

  const state = { visible: false, progress: 0, ready: false };
  let hideTimer = 0;
  let hideResolve = null;

  function setProgress(p) {
    state.progress = clamp01(p);
    state.ready = state.progress >= 1;
    el.style.setProperty('--qb-progress', state.progress.toFixed(4));
    progress.setAttribute('aria-valuenow', String(Math.round(state.progress * 100)));
    el.classList.toggle('is-ready', state.ready);
  }

  function submit() {
    const code = input.value.trim();
    if (!code) {
      input.focus();
      return;
    }
    if (!state.ready) return; // v1.1：資源載完前不開始
    emit(UI_EVENTS.SUBMIT_CODE, { code });
  }

  nameEl.addEventListener('click', (e) => {
    releasePointerFocus(e);
    if (!state.ready) return;
    emit(UI_EVENTS.START_NEW, {});
  });
  play.addEventListener('click', (e) => {
    releasePointerFocus(e);
    submit();
  });
  input.addEventListener('input', () => {
    // 只留 Base32 字元並轉大寫，盡量保留游標位置
    const before = input.value;
    const caret = input.selectionStart ?? before.length;
    const cleaned = before.toUpperCase().replace(CODE_FILTER, '');
    if (cleaned !== before) {
      const removedBeforeCaret = before.slice(0, caret).length - before.slice(0, caret).toUpperCase().replace(CODE_FILTER, '').length;
      input.value = cleaned;
      const pos = Math.max(0, caret - removedBeforeCaret);
      input.setSelectionRange(pos, pos);
    }
  });
  // 輸入框的按鍵不往外傳，避免打字時觸發遊戲快捷鍵（WASD 等）
  for (const type of ['keydown', 'keyup', 'keypress']) {
    input.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === 'keydown' && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        submit();
      }
    });
  }

  function show({ progress: p } = {}) {
    clearTimeout(hideTimer);
    if (hideResolve) {
      hideResolve(false);
      hideResolve = null;
    }
    if (p !== undefined) setProgress(p);
    el.hidden = false;
    el.classList.remove('is-hiding');
    state.visible = true;
  }

  function hide({ ms = TITLE_FADE_MS } = {}) {
    if (!state.visible) return Promise.resolve(true);
    state.visible = false;
    input.blur();
    el.classList.add('is-hiding');
    el.style.transitionDuration = `${Math.max(0, ms)}ms`;
    return new Promise((resolve) => {
      hideResolve = resolve;
      hideTimer = setTimeout(() => {
        el.hidden = true;
        el.style.transitionDuration = '';
        hideResolve = null;
        resolve(true);
      }, Math.max(0, ms) + 50);
    });
  }

  /** 紀錄碼不合法：清空輸入並讓紅色 ✕ 閃爍（v1.1：200ms × 4） */
  function showCodeError() {
    input.value = '';
    replayClass(errorX, 'is-blinking');
    replayClass(codeWrap, 'is-shake');
    live.textContent = '';
    live.textContent = '紀錄碼無效';
  }

  function setCode(code = '') {
    input.value = String(code).toUpperCase().replace(CODE_FILTER, '').slice(0, CODE_MAX_LENGTH);
  }

  setProgress(0);

  return {
    el,
    show,
    hide,
    setProgress,
    showCodeError,
    setCode,
    destroy() {
      clearTimeout(hideTimer);
    },
    getState: () => ({ ...state, code: input.value }),
  };
}
