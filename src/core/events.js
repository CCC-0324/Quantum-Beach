// ═══════════════════════════════════════════════════════════════════════════
// src/core/events.js — 極簡事件匯流排（不依賴 three.js）
// ───────────────────────────────────────────────────────────────────────────
//   const events = createEvents();
//   const off = events.on('tile:click', ({ gx, gy }) => { ... });
//   events.emit('tile:click', { gx: 3, gy: 4 });
//   off();
// 事件名稱慣例：'<領域>:<動作>'，全小寫，例如 'player:step'、'tree:teleport'。
// 已定義的核心事件見 docs/ARCHITECTURE.md §事件。
// ═══════════════════════════════════════════════════════════════════════════

export function createEvents() {
  /** @type {Map<string, Set<Function>>} */
  const map = new Map();

  function on(type, fn) {
    let set = map.get(type);
    if (!set) { set = new Set(); map.set(type, set); }
    set.add(fn);
    return () => off(type, fn);
  }

  function off(type, fn) {
    const set = map.get(type);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) map.delete(type);
  }

  function once(type, fn) {
    const wrap = (payload) => { off(type, wrap); fn(payload); };
    return on(type, wrap);
  }

  function emit(type, payload) {
    const set = map.get(type);
    if (!set) return;
    // 複製一份，避免監聽器在回呼中 off 造成迭代問題
    for (const fn of [...set]) {
      try { fn(payload); }
      catch (err) { console.error(`[events] listener for "${type}" threw`, err); }
    }
  }

  function clear(type) {
    if (type === undefined) map.clear();
    else map.delete(type);
  }

  return { on, off, once, emit, clear };
}
