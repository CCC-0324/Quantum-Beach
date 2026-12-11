// M10 UI — 樣式
// 以 <style id="qb-ui-styles"> 注入一次，不需要打包工具處理 CSS。
// 所有 class 皆以 qb- 開頭，所有設計數值集中在 .qb-ui 的 CSS 變數（設計 token），
// 之後若 docs/ART_DIRECTION.md 有正式色票，只需要改這裡的變數。

const CSS = String.raw`
.qb-ui {
  /* ── 設計 token ── */
  --qb-font: 'Segoe UI', system-ui, -apple-system, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', Arial, sans-serif;
  --qb-mono: ui-monospace, 'SFMono-Regular', 'Cascadia Mono', Menlo, 'Courier New', monospace;
  --qb-text: #e6f3ff;
  --qb-ice: 196 230 255;          /* 冰藍（主要線條/光暈） */
  --qb-cyan: 120 214 255;         /* 量子青（強調光暈） */
  --qb-warm: 255 206 128;         /* 沙金（有物品的格子） */
  --qb-danger: 255 76 76;         /* 無法丟出 */
  --qb-ok: 110 240 180;           /* 已複製 */
  --qb-glass: rgba(16, 30, 50, 0.34);
  --qb-glass-strong: rgba(12, 24, 42, 0.56);
  --qb-glass-border: rgba(210, 236, 255, 0.26);
  --qb-blur: 12px;
  --qb-radius: 14px;
  --qb-slot-radius: 11px;
  --qb-hit: 44px;                 /* 觸控命中區域下限 */
  --qb-slot: 44px;                /* 背包格命中區（外框），內部面板內縮 3px */
  --qb-action-pitch: 52px;        /* 右上按鈕間距（v1.1：top 14 / 66 / 118） */
  --qb-gap: 14px;                 /* 與畫面邊緣的距離（v1.1 為 14px） */

  /* 遊戲可用 setViewportInsets() 讓 HUD 對齊 letterbox 後的畫布 */
  --qb-inset-top: 0px;
  --qb-inset-right: 0px;
  --qb-inset-bottom: 0px;
  --qb-inset-left: 0px;
  --qb-edge-top: calc(var(--qb-gap) + var(--qb-inset-top) + env(safe-area-inset-top, 0px));
  --qb-edge-right: calc(var(--qb-gap) + var(--qb-inset-right) + env(safe-area-inset-right, 0px));
  --qb-edge-bottom: calc(var(--qb-gap) + var(--qb-inset-bottom) + env(safe-area-inset-bottom, 0px));

  position: absolute;
  inset: 0;
  z-index: 20;
  pointer-events: none;
  font-family: var(--qb-font);
  color: var(--qb-text);
  -webkit-user-select: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  -webkit-font-smoothing: antialiased;
}
.qb-ui--fixed { position: fixed; }
:where(.qb-ui) *, :where(.qb-ui) *::before, :where(.qb-ui) *::after { box-sizing: border-box; }
.qb-ui [hidden] { display: none !important; }
.qb-ui [data-qb-interactive] { pointer-events: auto; }
/* 重設用 :where() 壓低權重（0,0,1），元件 class 才能覆寫字型、背景、間距 */
:where(.qb-ui) button {
  appearance: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
:where(.qb-ui) button:focus { outline: none; }
:where(.qb-ui) button:focus-visible { outline: 2px solid rgb(var(--qb-cyan) / 0.9); outline-offset: 2px; }

/* ── 毛玻璃面板（共用外觀） ── */
.qb-glass {
  background:
    linear-gradient(160deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04) 46%, rgb(var(--qb-cyan) / 0.07)),
    var(--qb-glass);
  border: 1px solid var(--qb-glass-border);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.22),
    inset 0 -1px 0 rgba(0, 10, 25, 0.16),
    0 4px 14px rgba(4, 12, 24, 0.26);
  -webkit-backdrop-filter: blur(var(--qb-blur)) saturate(140%);
  backdrop-filter: blur(var(--qb-blur)) saturate(140%);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .qb-glass { background-color: rgba(20, 36, 58, 0.74); }
}

/* ── 層級：場景 < 淡黑 < 白閃 < HUD < 紀錄碼彈窗 < 標題 ── */
.qb-fade, .qb-flash { position: absolute; inset: 0; opacity: 0; pointer-events: none; }
.qb-fade { z-index: 1; background: radial-gradient(130% 95% at 50% 45%, #061020 0%, #010307 62%, #000 100%); }
.qb-flash { z-index: 2; background: radial-gradient(120% 120% at 50% 50%, #ffffff 0%, #f6fbff 52%, #dcefff 100%); }
.qb-hud { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
.qb-popup { z-index: 4; }
.qb-title { z-index: 5; }

/* ════════════════ 背包欄 ════════════════
   與 v1.1 相同：靠右、在按鈕欄左側；row-reverse + wrap，每排 5 格，格數增加時往左延伸。 */
.qb-inventory {
  position: absolute;
  top: var(--qb-edge-top);
  right: calc(var(--qb-edge-right) + var(--qb-hit) + 4px);
  display: flex;
  flex-direction: row-reverse;
  flex-wrap: wrap;
  justify-content: flex-start;
  align-items: flex-start;
  max-width: calc(5 * var(--qb-slot));
}
.qb-slot {
  position: relative;
  flex: none;
  width: var(--qb-slot);
  height: var(--qb-slot);
  cursor: default;
}
.qb-slot__face {
  position: absolute;
  inset: 3px;
  display: grid;
  place-items: center;
  border-radius: var(--qb-slot-radius);
  overflow: hidden;
  transition: box-shadow 0.18s ease, border-color 0.18s ease, transform 0.18s ease;
}
/* 空格：凹陷的玻璃托盤 */
.qb-slot.is-empty .qb-slot__face {
  background:
    radial-gradient(120% 90% at 50% 0%, rgba(255, 255, 255, 0.10), transparent 60%),
    rgba(14, 28, 48, 0.26);
  border-color: rgba(220, 238, 255, 0.24);
  box-shadow:
    inset 0 2px 6px rgba(0, 8, 20, 0.30),
    inset 0 -1px 0 rgba(255, 255, 255, 0.08),
    0 2px 8px rgba(4, 12, 24, 0.18);
}
/* 有物品：沙金色邊與底光（沿用 v1.1 的暖色區分「有/無物品」） */
.qb-slot.is-filled { cursor: pointer; }
.qb-slot.is-filled .qb-slot__face {
  background:
    radial-gradient(90% 70% at 50% 85%, rgb(var(--qb-warm) / 0.26), transparent 70%),
    linear-gradient(160deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.03) 50%),
    rgba(30, 36, 44, 0.30);
  border-color: rgb(var(--qb-warm) / 0.62);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.24),
    inset 0 0 10px rgb(var(--qb-warm) / 0.14),
    0 3px 10px rgba(4, 12, 24, 0.26);
}
@media (hover: hover) {
  .qb-slot.is-filled:hover .qb-slot__face {
    transform: translateY(-1px);
    box-shadow:
      0 0 0 2px rgb(var(--qb-warm) / 0.92),
      inset 0 1px 0 rgba(255, 255, 255, 0.28),
      0 0 14px rgb(var(--qb-warm) / 0.40),
      0 5px 12px rgba(4, 12, 24, 0.30);
  }
}
.qb-slot.is-filled:active .qb-slot__face { transform: scale(0.96); }
/* 周圍 8 格已滿、無法丟出：紅框（一直顯示，與 v1.1 相同） */
.qb-ui .qb-slot.is-filled.is-blocked { cursor: not-allowed; }
.qb-ui .qb-slot.is-filled.is-blocked .qb-slot__face {
  border-color: rgb(var(--qb-danger) / 0.95);
  box-shadow:
    0 0 0 2px rgb(var(--qb-danger) / 0.95),
    0 0 12px rgb(var(--qb-danger) / 0.45),
    inset 0 0 10px rgb(var(--qb-danger) / 0.18);
  transform: none;
}
.qb-slot__icon {
  position: relative;
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 2px;
  pointer-events: none;
  -webkit-user-drag: none;
  filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.30));
  transition: opacity 0.22s ease;
}
.qb-slot__icon.is-swapping { opacity: 0; }
.qb-slot__dur {
  position: absolute;
  left: 6px;
  right: 6px;
  bottom: 3px;
  height: 3px;
  border-radius: 2px;
  background: rgba(0, 0, 0, 0.38);
  overflow: hidden;
}
.qb-slot__dur > i {
  display: block;
  height: 100%;
  width: calc(var(--qb-dur, 1) * 100%);
  border-radius: inherit;
  background: #48bb78;
  box-shadow: 0 0 4px rgba(72, 187, 120, 0.7);
}
.qb-slot__dur.is-low > i { background: #e53e3e; box-shadow: 0 0 4px rgba(229, 62, 62, 0.8); }
.qb-slot.is-new .qb-slot__face { animation: qb-pop 0.34s cubic-bezier(0.2, 1.4, 0.4, 1); }
.qb-slot.is-shake .qb-slot__face { animation: qb-shake 0.32s ease; }

/* ════════════════ 右上功能按鈕 ════════════════ */
.qb-action {
  position: absolute;
  right: var(--qb-edge-right);
  width: var(--qb-hit);
  height: var(--qb-hit);
  display: grid;
  place-items: center;
  transition: opacity 0.2s ease, filter 0.2s ease;
  filter: drop-shadow(0 0 6px rgb(var(--qb-ice) / 0.55));
}
.qb-action[data-slot="0"] { top: var(--qb-edge-top); }
.qb-action[data-slot="1"] { top: calc(var(--qb-edge-top) + var(--qb-action-pitch)); }
.qb-action[data-slot="2"] { top: calc(var(--qb-edge-top) + 2 * var(--qb-action-pitch)); }
.qb-action__puck {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(240, 248, 255, 0.80);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.30),
    inset 0 0 10px rgb(var(--qb-cyan) / 0.16),
    0 0 10px rgb(var(--qb-cyan) / 0.28);
}
/* 量子錨點：保留 v1.1 的鑽石外框 → 旋轉 45° 的圓角方形玻璃 */
.qb-action--anchor .qb-action__puck { inset: 6.5px; border-radius: 7px; transform: rotate(45deg); }
.qb-action__icon { position: relative; width: 100%; height: 100%; overflow: visible; }
@media (hover: hover) {
  .qb-action:not(.is-disabled):hover { filter: drop-shadow(0 0 12px rgb(var(--qb-ice) / 0.95)); }
  .qb-action:not(.is-disabled):hover .qb-action__puck { border-color: #fff; }
}
.qb-action:not(.is-disabled):active { transform: scale(0.94); }
.qb-action.is-disabled { opacity: 0.32; cursor: default; filter: none; }
.qb-action.is-disabled .qb-action__puck { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2); }
.qb-action.is-disabled .qb-spin { animation-play-state: paused; }

/* 虛線環緩慢旋轉（量子感），尊重「減少動態效果」設定 */
.qb-spin { transform-box: view-box; transform-origin: 50% 50%; animation: qb-spin 24s linear infinite; }
.qb-spin--rev { animation-direction: reverse; animation-duration: 30s; }

/* ════════════════ 紀錄碼按鈕（右下角 !） ════════════════ */
.qb-savecode-btn {
  position: absolute;
  right: var(--qb-edge-right);
  bottom: calc(var(--qb-edge-bottom) + 2px);
  width: var(--qb-hit);
  height: var(--qb-hit);
  display: grid;
  place-items: center;
}
.qb-savecode-btn__puck {
  position: relative;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  border-color: rgb(var(--qb-ice) / 0.55);
  opacity: 0.5;
  filter: drop-shadow(0 0 4px rgb(var(--qb-cyan) / 0.4));
  animation: qb-breathe 3.2s ease-in-out infinite;
  transition: opacity 0.3s, filter 0.3s;
}
.qb-savecode-btn__puck svg { width: 100%; height: 100%; }
@media (hover: hover) {
  .qb-savecode-btn:hover .qb-savecode-btn__puck {
    animation: none;
    opacity: 0.92;
    filter: drop-shadow(0 0 10px rgb(var(--qb-cyan) / 0.85));
  }
}

/* ════════════════ 紀錄碼彈窗 ════════════════ */
.qb-popup {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(2, 8, 18, 0.46);
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  opacity: 0;
  transition: opacity 0.18s ease;
}
.qb-popup.is-open { opacity: 1; }
.qb-popup__card {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-height: 52px;
  padding: 0 6px 0 18px;
  border-radius: var(--qb-radius);
  background:
    linear-gradient(160deg, rgba(255, 255, 255, 0.14), rgba(255, 255, 255, 0.03) 50%),
    var(--qb-glass-strong);
  border-width: 1.5px;
  cursor: copy;
  transform: translateY(4px) scale(0.98);
  transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}
.qb-popup.is-open .qb-popup__card { transform: none; }
.qb-popup__card:focus { outline: none; }
.qb-popup__card:focus-visible { outline: 2px solid rgb(var(--qb-cyan) / 0.9); outline-offset: 3px; }
@media (hover: hover) {
  .qb-popup__card:hover { border-color: rgba(255, 255, 255, 0.5); box-shadow: 0 0 18px rgb(var(--qb-cyan) / 0.3), 0 6px 20px rgba(0, 0, 0, 0.3); }
}
.qb-popup__code {
  font-family: var(--qb-mono);
  font-size: 17px;
  letter-spacing: 3px;
  color: #d6ecff;
  text-shadow: 0 0 10px rgb(var(--qb-cyan) / 0.45);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  -webkit-user-select: all;
  user-select: all;
}
.qb-popup__state {
  position: relative;
  flex: none;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
}
.qb-popup__state svg { position: absolute; width: 20px; height: 20px; transition: opacity 0.2s, transform 0.2s; }
.qb-popup__copy { opacity: 0.45; }
.qb-popup__ok { opacity: 0; transform: scale(0.6); color: rgb(var(--qb-ok)); }
.qb-popup__card.is-copied { border-color: rgb(var(--qb-ok) / 0.7); box-shadow: 0 0 16px rgb(var(--qb-ok) / 0.3); }
.qb-popup__card.is-copied .qb-popup__copy { opacity: 0; }
.qb-popup__card.is-copied .qb-popup__ok { opacity: 1; transform: none; }

/* ════════════════ 標題畫面 ════════════════ */
.qb-title {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background:
    radial-gradient(60% 45% at 50% 42%, rgb(var(--qb-cyan) / 0.14), transparent 70%),
    radial-gradient(140% 100% at 50% 50%, transparent 55%, rgba(2, 8, 18, 0.45) 100%),
    rgba(8, 18, 34, 0.46);
  -webkit-backdrop-filter: blur(10px) saturate(115%);
  backdrop-filter: blur(10px) saturate(115%);
  transition: opacity 0.6s ease;
}
/* 淡出時立刻拿掉模糊，避免合成成本拖慢畫面（v1.1 同樣作法） */
.qb-title.is-hiding { opacity: 0; pointer-events: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.qb-title__name {
  min-height: var(--qb-hit);
  margin-bottom: 26px;
  padding: 4px 16px;
  font-size: clamp(30px, 7.6vw, 54px);
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.15;
  white-space: nowrap;
  color: transparent;
  background: linear-gradient(180deg, #f6fcff 0%, #c8eaff 55%, #8fd3ff 100%);
  -webkit-background-clip: text;
  background-clip: text;
  filter: drop-shadow(0 0 14px rgb(var(--qb-cyan) / 0.55));
  opacity: 0.72;
  cursor: progress;
  transition: filter 0.25s ease, opacity 0.3s ease;
}
.qb-title.is-ready .qb-title__name { opacity: 1; cursor: pointer; }
@media (hover: hover) {
  .qb-title.is-ready .qb-title__name:hover { filter: drop-shadow(0 0 24px rgb(var(--qb-cyan) / 0.95)); }
}
.qb-title__progress {
  width: min(200px, 56vw);
  height: 4px;
  margin-bottom: 30px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.12);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
  overflow: hidden;
}
.qb-title__bar {
  width: calc(var(--qb-progress, 0) * 100%);
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, rgb(var(--qb-cyan) / 0.55), rgba(220, 244, 255, 0.95));
  box-shadow: 0 0 10px rgb(var(--qb-cyan) / 0.8);
  transition: width 0.3s ease;
}
.qb-title__code {
  display: flex;
  align-items: center;
  height: 50px;
  padding-left: 16px;
  border-radius: var(--qb-radius);
  transition: border-color 0.2s, box-shadow 0.2s;
}
.qb-title__code:focus-within {
  border-color: rgb(var(--qb-cyan) / 0.65);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 0 0 3px rgb(var(--qb-cyan) / 0.14), 0 0 18px rgb(var(--qb-cyan) / 0.25);
}
.qb-title__code.is-shake { animation: qb-shake 0.36s ease; }
.qb-title__input {
  width: min(176px, 46vw);
  height: 100%;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: #d6ecff;
  font-family: var(--qb-mono);
  font-size: 16px;                /* ≥16px：避免 iOS 聚焦時自動放大 */
  letter-spacing: 3px;
  text-transform: uppercase;
  caret-color: rgb(var(--qb-cyan));
  -webkit-user-select: text;
  user-select: text;
}
.qb-title__input::placeholder { color: rgba(255, 255, 255, 0.22); letter-spacing: 1px; }
.qb-title__x {
  width: 16px;
  color: #ff5a5a;
  font-size: 15px;
  font-weight: 700;
  text-align: center;
  text-shadow: 0 0 8px rgba(255, 70, 70, 0.7);
  opacity: 0;
  pointer-events: none;
}
.qb-title__x.is-blinking { animation: qb-blink 0.8s step-end 1; }
.qb-title__play {
  width: var(--qb-hit);
  height: var(--qb-hit);
  margin: 0 2px 0 4px;
  display: grid;
  place-items: center;
  border-radius: 11px;
  color: rgb(var(--qb-ice) / 0.78);
  transition: color 0.2s, background-color 0.2s;
}
.qb-title__play svg { width: 18px; height: 18px; filter: drop-shadow(0 0 6px rgb(var(--qb-cyan) / 0.6)); }
@media (hover: hover) {
  .qb-title__play:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
}
.qb-title:not(.is-ready) .qb-title__play { opacity: 0.5; cursor: progress; }

@media (max-height: 430px) {
  .qb-title__name { margin-bottom: 14px; }
  .qb-title__progress { margin-bottom: 18px; }
}

/* ── 動畫 ── */
@keyframes qb-spin { to { transform: rotate(360deg); } }
@keyframes qb-breathe { 0%, 100% { opacity: 0.42; } 50% { opacity: 0.62; } }
@keyframes qb-pop { 0% { transform: scale(0.6); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }
@keyframes qb-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-3px); }
  40% { transform: translateX(3px); }
  60% { transform: translateX(-2px); }
  80% { transform: translateX(2px); }
}
/* v1.1：紅色 ✕ 以 200ms 間隔閃爍，最後消失 */
@keyframes qb-blink { 0% { opacity: 1; } 25% { opacity: 0; } 50% { opacity: 1; } 75%, 100% { opacity: 0; } }

@media (prefers-reduced-motion: reduce) {
  .qb-spin, .qb-savecode-btn__puck { animation: none; }
  .qb-slot.is-new .qb-slot__face, .qb-slot.is-shake .qb-slot__face, .qb-title__code.is-shake { animation-duration: 0.01ms; }
}
`;

const STYLE_ID = 'qb-ui-styles';

/** 注入樣式（同一份文件只注入一次）。回傳 <style> 元素。 */
export function injectStyles(doc = document) {
  let el = doc.getElementById(STYLE_ID);
  if (!el) {
    el = doc.createElement('style');
    el.id = STYLE_ID;
    el.textContent = CSS;
    doc.head.append(el);
  }
  return el;
}

export const UI_CSS = CSS;
