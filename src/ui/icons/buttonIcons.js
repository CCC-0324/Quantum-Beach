// M10 UI — 功能按鈕圖示（沿用 v1.1 的 SVG 造形）
// v1.1 的外框（錨點鑽石、漁網/量子兔的白色外圓）改由 CSS 的毛玻璃底座 .qb-action__puck 繪製，
// 這裡只保留內部圖形。座標沿用 v1.1（中心 25,25），以 0.9 倍縮放置中到 48×48 的 viewBox，
// 讓圖形在 44px 按鈕中的視覺大小與 v1.1 相同。

const wrap = (inner) =>
  `<svg class="qb-action__icon" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">` +
  `<g transform="translate(24 24) scale(0.9) translate(-25 -25)">${inner}</g></svg>`;

/** 量子錨點（等角鑽石：內虛線鑽石 + 中心點） */
export const ANCHOR_ICON = wrap(`
  <polygon class="qb-spin qb-spin--rev" points="25,8 42,25 25,42 8,25" fill="none"
    stroke="rgba(180,220,255,0.6)" stroke-width="1.1" stroke-dasharray="3,4"/>
  <circle cx="25" cy="25" r="9" fill="rgba(140,210,255,0.10)"/>
  <circle cx="25" cy="25" r="4" fill="rgba(180,220,255,0.85)" stroke="rgba(255,255,255,0.75)" stroke-width="1"/>
`);

/** 漁網（虛線同心圓 + 8 條放射網線 + 配重珠） */
export const NET_ICON = wrap(`
  <circle class="qb-spin" cx="25" cy="25" r="14.5" fill="none"
    stroke="rgba(180,220,255,0.55)" stroke-width="1" stroke-dasharray="3,4"/>
  <g stroke="rgba(190,226,255,0.82)" stroke-width="1.25" stroke-linecap="round">
    <line x1="25" y1="25" x2="25" y2="5"/>
    <line x1="25" y1="25" x2="39.1" y2="10.9"/>
    <line x1="25" y1="25" x2="45" y2="25"/>
    <line x1="25" y1="25" x2="39.1" y2="39.1"/>
    <line x1="25" y1="25" x2="25" y2="45"/>
    <line x1="25" y1="25" x2="10.9" y2="39.1"/>
    <line x1="25" y1="25" x2="5" y2="25"/>
    <line x1="25" y1="25" x2="10.9" y2="10.9"/>
  </g>
  <circle cx="25" cy="25" r="4" fill="rgba(180,220,255,0.85)" stroke="rgba(255,255,255,0.7)" stroke-width="1"/>
  <g fill="rgba(214,234,255,0.92)">
    <circle cx="25" cy="5" r="2"/><circle cx="39.1" cy="10.9" r="2"/>
    <circle cx="45" cy="25" r="2"/><circle cx="39.1" cy="39.1" r="2"/>
    <circle cx="25" cy="45" r="2"/><circle cx="10.9" cy="39.1" r="2"/>
    <circle cx="5" cy="25" r="2"/><circle cx="10.9" cy="10.9" r="2"/>
  </g>
`);

/** 量子兔（兔子頭） */
export const RABBIT_ICON = wrap(`
  <circle class="qb-spin" cx="25" cy="25" r="15" fill="none"
    stroke="rgba(180,220,255,0.5)" stroke-width="1" stroke-dasharray="3,4"/>
  <g stroke="rgba(255,255,255,0.88)" stroke-width="1.4" stroke-linejoin="round">
    <ellipse cx="20" cy="13.5" rx="3.4" ry="9" fill="rgba(205,236,255,0.94)" transform="rotate(-12 20 13.5)"/>
    <ellipse cx="30" cy="13.5" rx="3.4" ry="9" fill="rgba(205,236,255,0.94)" transform="rotate(12 30 13.5)"/>
    <ellipse cx="25" cy="30" rx="11" ry="10" fill="rgba(172,216,255,0.95)"/>
  </g>
  <ellipse cx="20" cy="13.5" rx="1.3" ry="6" fill="rgba(120,180,255,0.88)" transform="rotate(-12 20 13.5)"/>
  <ellipse cx="30" cy="13.5" rx="1.3" ry="6" fill="rgba(120,180,255,0.88)" transform="rotate(12 30 13.5)"/>
  <ellipse cx="25" cy="27" rx="7" ry="3" fill="rgba(255,255,255,0.22)"/>
  <circle cx="21" cy="29" r="1.8" fill="rgba(0,240,255,0.98)"/>
  <circle cx="29" cy="29" r="1.8" fill="rgba(0,240,255,0.98)"/>
  <circle cx="25" cy="33.5" r="1.5" fill="rgba(120,200,255,0.95)"/>
`);

/** 紀錄碼按鈕（量子風格 !）；用路徑畫驚嘆號，不依賴字型 */
export const SAVECODE_ICON = `
<svg viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <circle class="qb-spin" cx="18" cy="18" r="11.5" fill="none"
    stroke="rgba(150,210,255,0.45)" stroke-width="0.9" stroke-dasharray="2.5,3.5"/>
  <rect x="16.2" y="9.5" width="3.6" height="11" rx="1.8" fill="rgba(196,230,255,0.95)"/>
  <circle cx="18" cy="25" r="2.1" fill="rgba(196,230,255,0.95)"/>
</svg>`;

/** 標題畫面播放鍵 ▶（圓角三角形） */
export const PLAY_ICON = `
<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6 3.6c0-.9 1-1.5 1.8-1L16.4 8.9c.8.5.8 1.7 0 2.2L7.8 17.4c-.8.5-1.8-.1-1.8-1Z" fill="currentColor"/>
</svg>`;

/** 紀錄碼彈窗：複製提示 / 已複製 ✓ */
export const COPY_ICON = `
<svg class="qb-popup__copy" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <rect x="6.5" y="6.5" width="10" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/>
  <path d="M13.5 4.5V4a1.8 1.8 0 0 0-1.8-1.8H5.3A1.8 1.8 0 0 0 3.5 4v8.2A1.8 1.8 0 0 0 5.3 14h.7" fill="none" stroke="currentColor" stroke-width="1.5"/>
</svg>`;

export const CHECK_ICON = `
<svg class="qb-popup__ok" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M4 10.5l3.8 3.8L16 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
