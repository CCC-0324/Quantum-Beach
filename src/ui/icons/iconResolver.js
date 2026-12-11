// M10 UI — 物品圖示來源
// 每個背包格先立即顯示 SVG 佔位圖；若設定了 provider（例如 3D 預覽圖產生器），
// 再非同步換成 provider 回傳的圖片網址。結果依 type 快取，換 provider 時清除並通知背包重畫。

import { svgToDataUrl } from '../core/dom.js';
import { ITEM_SVG, UNKNOWN_ITEM_SVG } from './itemIcons.js';

const placeholderCache = new Map();

/** 物品 SVG 佔位圖的 data URL（同步、永遠可用） */
export function placeholderIconUrl(type) {
  let url = placeholderCache.get(type);
  if (!url) {
    url = svgToDataUrl(ITEM_SVG[type] ?? UNKNOWN_ITEM_SVG);
    placeholderCache.set(type, url);
  }
  return url;
}

/**
 * @param {{ provider?: (type: string) => (string | null | Promise<string | null>) }} [opts]
 */
export function createIconResolver({ provider = null } = {}) {
  let current = provider;
  let cache = new Map();
  const listeners = new Set();

  return {
    placeholder: placeholderIconUrl,

    /** 取得 provider 的圖片網址；沒有 provider 或失敗時回傳 null（保留佔位圖）。 */
    resolve(type) {
      if (!current) return null;
      let pending = cache.get(type);
      if (!pending) {
        const source = current;
        pending = Promise.resolve()
          .then(() => source(type))
          .then((url) => (typeof url === 'string' && url ? url : null))
          .catch((err) => {
            console.warn(`[ui] 物品圖示「${type}」產生失敗，改用 SVG 佔位圖`, err);
            return null;
          });
        cache.set(type, pending);
      }
      return pending;
    },

    setProvider(fn) {
      current = typeof fn === 'function' ? fn : null;
      cache = new Map();
      for (const listener of listeners) listener();
    },

    hasProvider() {
      return current != null;
    },

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
