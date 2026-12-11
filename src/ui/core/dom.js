// M10 UI — 小型 DOM 工具

/**
 * 建立元素。props：class / style(物件) / dataset / on<事件>(函式) / 其餘屬性。
 * 文字內容一律透過子節點（字串會變成 Text node），不經過 innerHTML。
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) el.append(child);
  }
  return el;
}

/** 由本模組內建（受信任）的 SVG 字串建立節點。不要傳入外部輸入。 */
export function svgFromMarkup(markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup.trim();
  return tpl.content.firstElementChild;
}

/** SVG 字串 → data URL，給 <img src> 使用。 */
export function svgToDataUrl(markup) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup.trim());
}

/** 重新觸發一次性的 CSS 動畫 class（例如抖動、彈出）。 */
export function replayClass(el, className) {
  el.classList.remove(className);
  // 讀取 offsetWidth 強制重排，讓同一個 class 能再次觸發動畫
  void el.offsetWidth;
  el.classList.add(className);
  const done = (e) => {
    if (e.target !== el) return;
    el.classList.remove(className);
    el.removeEventListener('animationend', done);
  };
  el.addEventListener('animationend', done);
}

/** 以滑鼠/觸控點擊後把焦點還給頁面，避免空白鍵/Enter 再次觸發按鈕或吃掉遊戲的鍵盤輸入。 */
export function releasePointerFocus(e) {
  if (e && e.detail > 0 && e.currentTarget && typeof e.currentTarget.blur === 'function') {
    e.currentTarget.blur();
  }
}

export function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}
