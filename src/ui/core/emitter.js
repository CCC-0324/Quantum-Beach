// M10 UI — 事件出口
// UI 不含遊戲邏輯：所有玩家操作只轉成事件丟給 createUI 的 events 參數，由遊戲端決定怎麼處理。

/** UI 對外發出的所有事件名稱（契約見 docs/modules/m10-ui.md） */
export const UI_EVENTS = Object.freeze({
  DROP_ITEM: 'ui:dropItem',               // { index, item, blocked }
  SLOT_HOVER: 'ui:slotHover',             // { index, item }
  USE_ANCHOR: 'ui:useAnchor',             // {}
  USE_NET: 'ui:useNet',                   // {}
  USE_RABBIT: 'ui:useRabbit',             // {}
  START_NEW: 'ui:startNew',               // {}
  SUBMIT_CODE: 'ui:submitCode',           // { code }
  REQUEST_SAVE_CODE: 'ui:requestSaveCode',// {}
  SAVE_CODE_COPIED: 'ui:saveCodeCopied',  // { code, ok }
  SAVE_CODE_CLOSED: 'ui:saveCodeClosed',  // {}
});

/**
 * 把各種常見的事件匯流排形式統一成 emit(name, payload)。
 * 支援：
 *   - 有 emit(name, payload) 的物件（EventEmitter / mitt / 自製 bus）
 *   - EventTarget（以 CustomEvent 派送，payload 放在 detail）
 *   - 單一函式 (name, payload) => void
 *   - null / undefined（不派送，方便單獨預覽 UI）
 */
export function toEmitter(events) {
  let send;
  if (events == null) send = () => {};
  else if (typeof events === 'function') send = (name, payload) => events(name, payload);
  else if (typeof events.emit === 'function') send = (name, payload) => events.emit(name, payload);
  else if (typeof events.dispatchEvent === 'function') {
    send = (name, payload) => events.dispatchEvent(new CustomEvent(name, { detail: payload }));
  } else {
    throw new TypeError('createUI: events 必須是 { emit } 物件、EventTarget 或函式');
  }
  // 監聽端拋出的錯誤不能中斷 UI 自己的狀態更新；交給 reportError 讓它仍會出現在主控台/錯誤回報。
  return (name, payload = {}) => {
    try {
      send(name, payload);
    } catch (err) {
      (globalThis.reportError ?? console.error)(err);
    }
  };
}
