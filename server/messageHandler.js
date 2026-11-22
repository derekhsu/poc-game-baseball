// server/messageHandler.js
const { createRoom, joinRoom, getRoomByWs, removePlayer, broadcast, sendTo } = require('./room');
const { resolveAtBat, applyResult, determineWinner } = require('./gameEngine');

function handleMessage(ws, msg) {
  switch (msg.type) {
    case 'room:create': {
      const room = createRoom(ws);
      // seat 一律取自連線的 _seat（由 room.js 指定），不在這裡寫死
      sendTo(ws, 'room:created', { roomId: room.id, role: 'pitcher', seat: ws._seat });
      break;
    }
    case 'room:join': {
      const result = joinRoom(msg.roomId, ws);
      if (result.error) {
        sendTo(ws, 'room:error', { error: result.error });
        return;
      }
      const room = result.room;
      // 建立方可能在等待期間斷線，此時 room.pitcher 為 null（sendTo 會略過）
      sendTo(room.pitcher, 'game:ready', { role: 'pitcher', seat: room.pitcher?._seat });
      sendTo(room.batter, 'game:ready', { role: 'batter', seat: room.batter._seat });
      break;
    }
    case 'pitch:throw': {
      const room = getRoomByWs(ws);
      if (!room || room.state !== 'pitcher_turn') return;
      room.currentPitch = { type: msg.pitchType, targetX: msg.targetX, targetY: msg.targetY };
      room.state = 'ball_in_flight';
      sendTo(room.batter, 'pitch:incoming', {
        pitchType: msg.pitchType,
        targetX: msg.targetX,
        targetY: msg.targetY,
        speed: msg.speed,
      });
      sendTo(room.pitcher, 'pitch:confirmed', {});
      break;
    }
    case 'swing:attempt': {
      const room = getRoomByWs(ws);
      if (!room || room.state !== 'ball_in_flight') return;
      resolvePitch(room, { timing: msg.timing, directionX: msg.directionX });
      break;
    }
    case 'pitch:no_swing': {
      const room = getRoomByWs(ws);
      if (!room || room.state !== 'ball_in_flight') return;
      resolvePitch(room, null);
      break;
    }
  }
}

/**
 * 判定目前這一球的結果、更新計數並廣播給雙方；第三個出局時接著處理換局或比賽結束。
 * 呼叫前須先確認房間狀態為 ball_in_flight。
 * @param {object} room 房間（見 room.js 的 createRoom）
 * @param {{ timing: number, directionX: number } | null} swing 揮棒資料；未揮棒時為 null
 * @returns {void}
 */
function resolvePitch(room, swing) {
  const pitch = room.currentPitch;
  const { outcome, label } = resolveAtBat(pitch, swing);
  const { count, event } = applyResult(room.count, outcome, room.battingSeat);
  room.count = count;
  room.state = 'pitcher_turn';

  broadcast(room, 'hit:result', { outcome, label });
  broadcast(room, 'count:update', {
    strikes: count.strikes,
    balls: count.balls,
    outs: count.outs,
    score: count.score,
  });

  if (event === 'inning_over') handleInningOver(room);
}

function handleInningOver(room) {
  if (room.half === 'top') {
    // 換攻守
    room.half = 'bottom';
    room.count.outs = 0;
    room.count.strikes = 0;
    room.count.balls = 0;
    const tmp = room.pitcher;
    room.pitcher = room.batter;
    room.batter = tmp;
    // 打擊方的席位跟著角色一起反轉；比分以席位為鍵，score 本身不動
    room.battingSeat = room.battingSeat === 'host' ? 'guest' : 'host';
    room.pitcher._role = 'pitcher';
    room.batter._role = 'batter';
    room.state = 'pitcher_turn';
    broadcast(room, 'inning:switch', { half: 'bottom', score: room.count.score });
  } else {
    // 遊戲結束
    room.state = 'game_over';
    const score = room.count.score;
    broadcast(room, 'game:over', { winner: determineWinner(score), score });
  }
}

function handleDisconnect(ws) {
  const room = removePlayer(ws);
  if (!room) return;
  const other = room.pitcher || room.batter;
  if (other) sendTo(other, 'opponent:disconnected', {});
}

module.exports = { handleMessage, handleInningOver, handleDisconnect };
