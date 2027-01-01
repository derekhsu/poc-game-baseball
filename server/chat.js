// 比賽中的文字聊天：伺服器只轉送，不儲存，內容不可寫進任何紀錄與錯誤文字。
// 發言者的身分與名字只取自連線，不看訊息內容。
const { cleanText } = require('./nickname');
const { createRateLimit } = require('./rateLimit');
const { getRoomByWs, sendTo } = require('./room');

const MAX_CHAT_LENGTH = 60; // 以碼位計
// 玩家可連發 5 則，之後每秒 1 則；觀戰者可連發 2 則，之後每 3 秒 1 則
const PLAYER_LIMIT = { perSec: 1, burst: 5 };
const SPECTATOR_LIMIT = { perSec: 1 / 3, burst: 2 };
const PLAYER_STATES = new Set(['pitcher_turn', 'ball_in_flight', 'game_over']);
const SPECTATOR_STATES = new Set(['pitcher_turn', 'ball_in_flight']); // 結果畫面只剩兩位玩家

/**
 * 轉送一則聊天訊息給兩位玩家與觀戰者。不在場、狀態不對或沒有內容時忽略；
 * 太頻繁或觀戰者在打完後送出時只回覆送出的人，不關閉連線。
 * @param {object} ws 送出的連線
 * @param {unknown} value 訊息的 text
 */
function sendChat(ws, value) {
  const room = ws._watching || getRoomByWs(ws);
  if (!room) return;
  const isSpectator = Boolean(ws._watching);
  // 打完後觀戰者的畫面可能還在播最後一球：要告訴他沒送出，不可默默丟掉
  const isEnded = isSpectator && room.state === 'game_over';
  if (!(isEnded || (isSpectator ? SPECTATOR_STATES : PLAYER_STATES).has(room.state))) return;
  const text = cleanText(value, MAX_CHAT_LENGTH);
  if (text === null) return; // 在扣額度之前：被忽略的訊息不算
  if (isEnded) {
    sendTo(ws, 'chat:rejected', { reason: 'ended' }); // 不扣額度
    return;
  }

  // 額度跟著連線與身分，建立後不重設：重送 room:spectate 或換房都不會補滿
  const key = isSpectator ? '_spectatorChat' : '_playerChat';
  ws[key] ??= createRateLimit(isSpectator ? SPECTATOR_LIMIT : PLAYER_LIMIT);
  if (!ws[key]()) {
    sendTo(ws, 'chat:rejected', { reason: 'too_fast' });
    return;
  }

  const message = {
    from: isSpectator ? 'spectator' : ws._seat,
    name: ws._name ?? null,
    ...(ws._verified && { verified: true }),
    text,
  };
  // 先送玩家再送觀戰者；送出的人多一個 you，等收到才顯示
  // 打完後的話只給兩位玩家；觀戰者的連線可能還開著（在播最後一球，或改過的用戶端不關）
  const audience = room.state === 'game_over' ? [] : room.spectators;
  for (const target of [room.pitcher, room.batter, ...audience]) {
    sendTo(target, 'chat:message', target === ws ? { ...message, you: true } : message);
  }
}

module.exports = { MAX_CHAT_LENGTH, sendChat };
