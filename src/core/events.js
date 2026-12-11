// ████████████████████████████████████████████████████████████
// src/core/events.js — 極簡事件匯流排（on / off / emit / once）
//   邏輯層用 emit 通知「一次性事件」（腳印、水花、換地圖…），View 用 on 接收。
//   持續性的資料一律放在 state 物件裡，不要用事件傳。
// ████████████████████████████████████████████████████████████
export function createEvents() {
  const map = new Map();
  const api = {
    on(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); return () => api.off(type, fn); },
    off(type, fn) { const s = map.get(type); if (s) s.delete(fn); },
    once(type, fn) { const off = api.on(type, (...a) => { off(); fn(...a); }); return off; },
    emit(type, payload) {
      const s = map.get(type); if (!s) return;
      for (const fn of [...s]) { try { fn(payload); } catch (e) { console.error(`[events] ${type}`, e); } }
    },
    clear() { map.clear(); },
  };
  return api;
}
