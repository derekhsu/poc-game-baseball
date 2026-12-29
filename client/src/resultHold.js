// client/src/resultHold.js
// 結果停留：判定後讓大字停一段時間，期間會換掉畫面的訊息先排隊，時間到才依序處理。
// 球飛出去時，等球落地（結果確定）才出大字，計數也跟著排隊，比分才不會先跳。
// 不碰 DOM 與 WebSocket，可用 node:test 的模擬計時器測試；由 socket.js 使用。
import { FIELD_VIEW_SEC, SWING_CONTACT_SEC } from './scene/pitchTiming.js';

/** 球沒有飛出去時的停留時間（毫秒） */
export const RESULT_HOLD_MS = 1500;
const REVEAL_MIN_SEC = FIELD_VIEW_SEC + 0.1; // 大字最早出現的時間：計時器可能比畫面早一兩格，所以比切換鏡頭晚一點
const REVEAL_HOLD_MS = 1000; // 球飛出去時，大字出現後再停留的時間
const FOUL_MAX_SEC = 1.2; // 界外不必等球落地

/**
 * 一個結果的停留時間與大字出現的時刻（毫秒，從收到結果起算）。
 * @param {object} result hit:result 的內容
 * @returns {{ holdMs: number, revealMs: number | null }} revealMs 為 null 表示大字立刻出現
 */
export function getHoldTimes({ outcome, play }) {
  if (!play) return { holdMs: RESULT_HOLD_MS, revealMs: null };
  const sec = outcome === 'foul' ? Math.min(play.sec, FOUL_MAX_SEC) : play.sec;
  // 兩端用同一個算式，大字與比分才會同時出現；打者畫面的球可能早 SWING_CONTACT_SEC 飛出，不另外扣掉。
  // 很快落地的球也要等切到球場鏡頭才出大字，否則字會先在原本的鏡頭上閃一下
  const revealMs = Math.max(SWING_CONTACT_SEC + sec, REVEAL_MIN_SEC) * 1000;
  return { holdMs: revealMs + REVEAL_HOLD_MS, revealMs };
}

// 停留期間要等的訊息。計數（count:update）只有球飛出去時才等，其餘立刻更新
const WAITING_TYPES = new Set(['inning:switch', 'game:over', 'pitch:incoming']);
// 已經有訊息在排隊時，這些也要跟著排，順序才不會顛倒。其餘（斷線、新的一場等）一律立刻處理
const ORDERED_TYPES = new Set([...WAITING_TYPES, 'pitch:confirmed', 'hit:result', 'count:update', 'batter:moved']);

/**
 * @param {object} options
 * @param {(msg: { type: string }) => void} options.handle 處理一則訊息；收到結果時由它呼叫 begin
 * @param {() => void} [options.onReveal] 球落地、該出大字了；begin 有給 revealMs 時才會呼叫
 * @param {() => void} options.onEnd 停留結束，在處理排隊的訊息之前呼叫
 */
export function createResultHold({ handle, onReveal, onEnd }) {
  let timer = null; // 停留中才有值
  let revealTimer = null;
  let holdsCount = false; // 這次停留連計數也要等
  let queue = [];

  const mustWait = (msg) =>
    timer !== null && (WAITING_TYPES.has(msg.type) || (holdsCount && msg.type === 'count:update'));

  const stopTimers = () => {
    clearTimeout(timer);
    clearTimeout(revealTimer);
    timer = null;
    revealTimer = null;
  };

  const end = () => {
    stopTimers();
    onEnd();
    // 排隊的訊息可能又開始一次停留，這時後面的繼續等
    while (queue.length > 0 && !mustWait(queue[0])) handle(queue.shift());
  };

  return {
    /** 收到一則訊息：立刻處理，或排隊等停留結束 */
    receive(msg) {
      if (mustWait(msg) || (queue.length > 0 && ORDERED_TYPES.has(msg.type))) queue.push(msg);
      else handle(msg);
    },
    /**
     * 開始停留 holdMs 毫秒；停留中再呼叫就重新計時。
     * 有 revealMs 時（球飛出去），到那一刻才呼叫 onReveal，計數也排隊到停留結束。
     */
    begin(holdMs, revealMs = null) {
      stopTimers();
      holdsCount = revealMs !== null;
      if (holdsCount) revealTimer = setTimeout(onReveal, revealMs);
      timer = setTimeout(end, holdMs);
    },
    /** 取消兩個計時器並丟掉排隊的訊息，不會呼叫 onReveal 與 onEnd */
    cancel() {
      stopTimers();
      queue = [];
    },
  };
}
