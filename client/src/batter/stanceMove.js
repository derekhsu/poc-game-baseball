// 打者用按鍵移動站位的規則（不碰 DOM 與 store）：哪些鍵、什麼時候能移、按住時多快移一格。
import { STANCE_MAX } from '../scene/hitZone.js';

/** 按住超過這麼久才開始連續移動（毫秒），點一下只移一格 */
export const REPEAT_DELAY_MS = 200;
/** 兩次移動至少隔這麼久（毫秒）：每秒約 11 則訊息，不會超過伺服器的頻率上限。不用系統的重複按鍵 */
export const REPEAT_MS = 90;

const DIRECTIONS = { KeyA: -1, ArrowLeft: -1, KeyD: 1, ArrowRight: 1 };

/** 鍵盤事件 → 畫面上的 -1（左）、1（右）或 0（不相干）。用 code 判斷，輸入法開著也一樣；組合鍵不算 */
export function getStanceDirection({ code, metaKey, ctrlKey, altKey }) {
  if (metaKey || ctrlKey || altKey) return 0;
  return DIRECTIONS[code] ?? 0;
}

/** 投手投出前（沒有結果停留、沒有球在飛）才能移動；試揮的時機也相同 */
export function canMoveStance({ gamePhase, gameState, resultHold, activePlay }) {
  return gamePhase === 'playing' && gameState === 'pitcher_turn' && !resultHold && !activePlay;
}

/**
 * @param {object} options
 * @param {() => number} options.getStance 目前的站位
 * @param {() => boolean} options.canMove
 * @param {(stance: number) => void} options.move 站位真的改變時才呼叫
 * @param {() => number} options.now 毫秒
 */
export function createStanceMover({ getStance, canMove, move, now }) {
  let held = []; // 按著的鍵，最後按的在後面並以它為準
  let queue = []; // 按下了、還沒移的方向：每一次按下最少移一格，手放開了也一樣
  let timer = null;
  let movedAt = -Infinity;
  let repeatAt = 0; // 按住的鍵下一次自動移動的時間

  const stopTimer = () => {
    clearTimeout(timer);
    timer = null;
  };

  const step = (direction) => {
    const stance = getStance();
    const next = Math.min(Math.max(stance + direction, -STANCE_MAX), STANCE_MAX);
    if (next === stance) return;
    movedAt = now();
    move(next);
  };

  // 先補排隊的按下，再處理按住的連續移動；離上一次移動太近時等一下
  const run = () => {
    stopTimer();
    if (!canMove()) queue = []; // 投手投出了，還沒補的不算
    while (queue.length > 0 && now() >= movedAt + REPEAT_MS) {
      step(queue.shift());
      repeatAt = now() + REPEAT_DELAY_MS;
    }
    if (queue.length > 0) {
      timer = setTimeout(run, movedAt + REPEAT_MS - now());
      return;
    }
    if (held.length === 0) return;
    if (now() >= repeatAt) {
      if (canMove()) step(held.at(-1).direction);
      repeatAt = now() + REPEAT_MS;
    }
    timer = setTimeout(run, repeatAt - now());
  };

  return {
    press(code, direction) {
      held = [...held.filter((key) => key.code !== code), { code, direction }];
      queue.push(direction);
      run();
    },
    release(code) {
      const current = held.at(-1);
      held = held.filter((key) => key.code !== code);
      // 放開後回到仍按著的另一個鍵：和按下它一樣，先移一格
      if (held.length > 0 && held.at(-1) !== current) {
        queue.push(held.at(-1).direction);
        run();
      }
    },
    stop() {
      held = [];
      queue = [];
      stopTimer();
    },
  };
}
