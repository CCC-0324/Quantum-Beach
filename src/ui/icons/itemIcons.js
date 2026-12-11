// M10 UI — 背包物品圖示：SVG 佔位圖 + 物品顯示資料
// M6a 模型尚未合併前，背包格先用這組 SVG。造形對應 v1.1 § 09 的 Canvas 小圖示，
// 改成微縮模型的光影（上方主光、柔和漸層、地面接觸陰影），之後被 3D 預覽圖取代時位置與比例一致。

/** 物品顯示資料（只有呈現用的名稱；耐久上限沿用 v1.1 的 10） */
export const ITEM_META = Object.freeze({
  knife: { label: '貝殼碎片刀' },
  sharp_knife: { label: '尖碎片刀', maxDurability: 10 },
  vine: { label: 'S形馬鞍藤' },
  yarn: { label: '椰子纖維' },
  laser: { label: '沙堡雷射' },
});

export function itemLabel(type) {
  return ITEM_META[type]?.label ?? String(type);
}

const SHADOW = `
  <radialGradient id="sh" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#02101c" stop-opacity=".5"/>
    <stop offset="1" stop-color="#02101c" stop-opacity="0"/>
  </radialGradient>`;

const svg = (defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs>${SHADOW}${defs}</defs>${body}</svg>`;

const SHELL_GRADIENT = `
  <linearGradient id="shell" x1="0.2" y1="0" x2="0.8" y2="1">
    <stop offset="0" stop-color="#fdf6e1"/>
    <stop offset=".5" stop-color="#e4d5aa"/>
    <stop offset="1" stop-color="#b79a5f"/>
  </linearGradient>`;

/** type → SVG 字串 */
export const ITEM_SVG = Object.freeze({
  // 貝殼碎片刀：三角形貝殼碎片，帶生長紋
  knife: svg(SHELL_GRADIENT, `
    <ellipse cx="32" cy="52" rx="17" ry="4.4" fill="url(#sh)"/>
    <path d="M42 10C45 22 45 34 43 46L18 43C24 32 32 20 42 10Z" fill="url(#shell)" stroke="#8a7040" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M38.5 18C34.5 25 29.5 32 24.5 38.5M41.5 26C37.8 31.5 34 37 30.5 43M43 35.5C41 38.5 39.2 41.2 37.5 44" fill="none" stroke="#a48852" stroke-opacity=".55" stroke-width="1.1" stroke-linecap="round"/>
    <path d="M40.6 15C42.4 23 42.4 31 41 38" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.7" stroke-linecap="round"/>`),

  // 尖碎片刀：細長、尖端帶冷色閃光
  sharp_knife: svg(SHELL_GRADIENT, `
    <ellipse cx="31" cy="53" rx="15" ry="4" fill="url(#sh)"/>
    <path d="M47 7C42 20 36.5 34 31.5 49L21.5 46C29.5 33 38 19 47 7Z" fill="url(#shell)" stroke="#8a7040" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M40 24C36 31 32.5 37 29 44" fill="none" stroke="#a48852" stroke-opacity=".5" stroke-width="1" stroke-linecap="round"/>
    <path d="M45 11.5C40.5 23 36 34.5 31 45.5" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M48 2.5l1.1 3.9 3.9 1.1-3.9 1.1-1.1 3.9-1.1-3.9-3.9-1.1 3.9-1.1Z" fill="#eaf8ff"/>
    <circle cx="48" cy="7.5" r="3.5" fill="#bfe8ff" opacity=".35"/>`),

  // S 形馬鞍藤：圓柱藤莖 + 兩片羊蹄狀葉
  vine: svg(`
    <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8fd36f"/><stop offset="1" stop-color="#3d8c30"/>
    </linearGradient>`, `
    <ellipse cx="32" cy="53" rx="18" ry="4.2" fill="url(#sh)"/>
    <path d="M15 47C41 45 21 22 48 15" fill="none" stroke="#2a6a20" stroke-width="5.4" stroke-linecap="round"/>
    <path d="M15 47C41 45 21 22 48 15" fill="none" stroke="#5cae45" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M17 45.6C37 43.6 22 24 45 16.4" fill="none" stroke="#b6ec96" stroke-opacity=".75" stroke-width="1" stroke-linecap="round"/>
    <path d="M0 0C-7-1.5-10.5-8.5-7-13 -4.6-15.6-1.2-13.4 0-10.8 1.2-13.4 4.6-15.6 7-13 10.5-8.5 7-1.5 0 0Z" transform="translate(30 35) rotate(-38)" fill="url(#leaf)" stroke="#2c6a22" stroke-width="1.1" stroke-linejoin="round"/>
    <path d="M0 0V-10" transform="translate(30 35) rotate(-38)" stroke="#2c6a22" stroke-opacity=".6" stroke-width=".9"/>
    <path d="M0 0C-5-1-7.5-6-5-9.3-3.3-11.2-.9-9.6 0-7.7.9-9.6 3.3-11.2 5-9.3 7.5-6 5-1 0 0Z" transform="translate(41 20) rotate(28)" fill="url(#leaf)" stroke="#2c6a22" stroke-width="1" stroke-linejoin="round"/>`),

  // 椰子纖維：一束深淺咖啡色細絲，中段綁一圈
  yarn: svg('', `
    <ellipse cx="32" cy="52" rx="19" ry="4.4" fill="url(#sh)"/>
    <g fill="none" stroke-linecap="round">
      <path d="M11 41C22 31 35 45 53 31" stroke="#5e3912" stroke-width="2.6"/>
      <path d="M12 36C24 28 36 40 52 26" stroke="#8c5a24" stroke-width="2.3"/>
      <path d="M13 45C26 37 38 47 51 37" stroke="#a87538" stroke-width="2.1"/>
      <path d="M15 32C26 26 38 36 49 22" stroke="#c49a5a" stroke-width="1.7"/>
      <path d="M14 48C28 43 40 49 54 41" stroke="#7a4b1c" stroke-width="1.9"/>
      <path d="M17 38.5C29 32.5 36 40.5 48 30" stroke="#e0c189" stroke-width="1.1"/>
      <path d="M51 31C55.5 29 57.5 25 58.5 21.5" stroke="#a87538" stroke-width="1.1"/>
      <path d="M11 41C8.5 43 7 46 7 49" stroke="#8c5a24" stroke-width="1.1"/>
      <path d="M49 22C51 19 54 18 56.5 18.5" stroke="#c49a5a" stroke-width=".9"/>
    </g>
    <path d="M30.5 29.5C33.6 33.5 34.6 39.5 33.4 46" fill="none" stroke="#3f240b" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M31.4 30.8C33.7 34 34.4 38.6 33.6 43" fill="none" stroke="#8a5a28" stroke-width="1" stroke-linecap="round"/>`),

  // 沙堡雷射：三層沙堡 + 頂端金色光芒
  laser: svg(`
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#fff6c2" stop-opacity=".95"/>
      <stop offset=".45" stop-color="#ffd24a" stop-opacity=".45"/>
      <stop offset="1" stop-color="#ffb800" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sand" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fdeec2"/><stop offset=".62" stop-color="#ecd699"/><stop offset="1" stop-color="#c4a663"/>
    </linearGradient>`, `
    <ellipse cx="32" cy="54" rx="20" ry="4.5" fill="url(#sh)"/>
    <circle cx="32" cy="13" r="13" fill="url(#glow)"/>
    <g stroke="#ffcf3a" stroke-width="2" stroke-linecap="round">
      <path d="M32 2.5V9.5"/><path d="M25 4.5L27.8 10.5"/><path d="M39 4.5L36.2 10.5"/>
    </g>
    <path d="M13 53V39h4.5v-3.5h4.5V39h4.5v-3.5h11V39h4.5v-3.5h4.5V39H51v14Z" fill="url(#sand)" stroke="#a88a4e" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M21 39V25h3.5v-3h4v3h7v-3h4v3H43v14Z" fill="url(#sand)" stroke="#a88a4e" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M26.5 25V14h11v11Z" fill="url(#sand)" stroke="#a88a4e" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M28.5 53v-6.5a3.5 3.5 0 0 1 7 0V53Z" fill="#a8874c"/>
    <path d="M14.5 40.5h35M22.5 26.5h19M28 15.5h8" stroke="#fff" stroke-opacity=".55" stroke-width="1"/>
    <rect x="30.4" y="29" width="3.2" height="5" rx="1.2" fill="#9b7b42"/>`),
});

/** 未知物品：量子球 + 問號 */
export const UNKNOWN_ITEM_SVG = svg(`
  <radialGradient id="orb" cx="40%" cy="35%" r="65%">
    <stop offset="0" stop-color="#f2fbff"/><stop offset=".5" stop-color="#8fd3ff"/><stop offset="1" stop-color="#2d6fa8"/>
  </radialGradient>`, `
  <ellipse cx="32" cy="52" rx="14" ry="4" fill="url(#sh)"/>
  <circle cx="32" cy="30" r="15" fill="url(#orb)" stroke="#d6f0ff" stroke-opacity=".8" stroke-width="1.2"/>
  <circle cx="32" cy="30" r="20" fill="none" stroke="#9fdcff" stroke-opacity=".5" stroke-dasharray="3 4"/>
  <path d="M27.5 25.5a4.5 4.5 0 1 1 6.4 4.1c-1.3.6-1.9 1.4-1.9 2.6v1" fill="none" stroke="#0e3354" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="32" cy="37.6" r="1.7" fill="#0e3354"/>`);
