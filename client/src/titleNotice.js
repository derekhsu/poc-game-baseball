// client/src/titleNotice.js
// 房主把分頁放在背景等人時，有人加入就改分頁標題提醒他；沒發現的話，加入的人會一直等他投球。
// 直接由訊息觸發，不經過元件：背景分頁收得到訊息，但畫面不會更新。由 socket.js 使用。

export const JOINED_TITLE = '對手已加入！';
export const TURN_TITLE = '輪到你了！';

/** @param {{ title: string, hidden: boolean }} page 瀏覽器的 document */
export function createTitleNotice(page) {
  const original = page.title;
  const clear = () => {
    if (page.title !== original) page.title = original;
  };

  return {
    /**
     * 每收到一則訊息、改變 gamePhase 之前呼叫。只有等待對手的房主會在 waiting 收到這兩種訊息。
     * isTurn：這一則表示排隊輪到了
     */
    received(type, gamePhase, { isTurn = false } = {}) {
      if (!page.hidden) return;
      if (isTurn) page.title = TURN_TITLE;
      else if (gamePhase === 'waiting' && (type === 'room:loading' || type === 'game:ready')) page.title = JOINED_TITLE;
    },
    /** 分頁切到背景或回到前景 */
    visibilityChanged() {
      if (!page.hidden) clear();
    },
    /** 房間已經不在：提醒過時了 */
    clear,
  };
}
