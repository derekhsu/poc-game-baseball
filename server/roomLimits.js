// 占用名額的限制（規格 docs/plans/2026-12-30-match-queue-design.md 第 4 節）：
// 有人排隊時等對手太久的房間，以及沒有進展的比賽，預告後關閉。
// 不設計時器：呼叫端在每則訊息、連線離開與心跳之後呼叫 next，時鐘由外部傳入。不可使用 node: 模組。

/** 用戶端收到預告後才開始倒數，多等這麼久，伺服器才不會比畫面早關 */
const CLOSE_GRACE_MS = 1000;
const LIVE_STATES = new Set(['loading', 'pitcher_turn', 'ball_in_flight']);

/**
 * @param {object} options 秒數；省略代表沒有限制
 * @param {(room: object, type: string, payload: object) => void} options.notify 送給房間裡的玩家
 */
function createRoomLimits({ waitingLimitSec = Infinity, closingNoticeSec = 60, idleLimitSec = Infinity, idleNoticeSec = 30, notify }) {
  const RULES = {
    // since 是起算的時間：等對手從房間建立（或對手離開）起，比賽從最後一次進展起
    waiting: { since: (room) => room.createdAt, warnAfter: waitingLimitSec, noticeSec: closingNoticeSec },
    idle: { since: (room) => room.progressAt, warnAfter: Math.max(idleLimitSec - idleNoticeSec, 0), noticeSec: idleNoticeSec },
  };

  const reasonOf = (room, hasQueue) => {
    if (room.state === 'waiting') return hasQueue ? 'waiting' : null;
    return LIVE_STATES.has(room.state) ? 'idle' : null;
  };

  /**
   * 取消失效的預告、發出新的預告。有該關閉的房間時回傳一間（等最久的），呼叫端關閉後再呼叫一次：
   * 一次只關一間，空出的名額給了排隊的人之後，其他房間可能不必關了。
   * @returns {{ room: object, reason: 'waiting' | 'idle' } | null}
   */
  function next(rooms, hasQueue, now) {
    let due = null;
    for (const room of rooms) {
      const reason = reasonOf(room, hasQueue);
      const { closing } = room;
      // 原因消失，或起算的時間變了（有進展、重新起算）
      if (closing && (closing.reason !== reason || closing.since !== RULES[reason].since(room))) {
        room.closing = null;
        notify(room, 'room:closing', { reason: closing.reason, sec: null });
      }
      if (!reason) continue;
      const rule = RULES[reason];
      if (!room.closing) {
        if (now - rule.since(room) < rule.warnAfter * 1000) continue;
        room.closing = { reason, since: rule.since(room), at: now + rule.noticeSec * 1000 };
        notify(room, 'room:closing', { reason, sec: rule.noticeSec });
      } else if (now >= room.closing.at + CLOSE_GRACE_MS && (!due || room.closing.since < due.room.closing.since)) {
        due = { room, reason };
      }
    }
    return due;
  }

  return { next };
}

module.exports = { createRoomLimits, CLOSE_GRACE_MS };
