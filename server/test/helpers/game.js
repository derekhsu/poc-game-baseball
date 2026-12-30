// 組成後的遊戲伺服器加假連線，搭配模擬計時器（含 Date）。排隊與用量的測試共用。
const { mock } = require('node:test');
const { createGameServer } = require('../../gameServer');
const { readConfig } = require('../../config');
const { getRoom } = require('../../room');
const { lastMessage, messagesOfType } = require('./fakeWs');

const HEARTBEAT_MS = 1000;
const PITCH = { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };

function setupGame(env = {}, options = {}) {
  const logs = [];
  const clients = new Set();
  const game = createGameServer({
    config: readConfig({ HEARTBEAT_MS: String(HEARTBEAT_MS), MESSAGE_BURST: '100000', ...env }),
    log: (line) => logs.push(line),
    ...options,
  });

  const connect = ({ loaded = true, address } = {}) => {
    const ws = {
      readyState: 1,
      sent: [],
      closed: null,
      send(raw) { ws.sent.push(JSON.parse(raw)); },
      close(...args) {
        ws.closed ??= args;
        ws.readyState = 3;
        clients.delete(ws);
      },
      say: (type, payload = {}) => game.receive(ws, JSON.stringify({ type, ...payload })),
      leave() {
        ws.readyState = 3;
        clients.delete(ws);
        game.leave(ws);
      },
      last: (type) => messagesOfType(ws, type).at(-1),
      all: (type) => messagesOfType(ws, type),
    };
    clients.add(ws);
    game.accept(ws, undefined, address);
    if (!ws.closed && loaded) ws.say('player:loaded');
    return ws;
  };

  const create = (ws = connect(), queue = true) => {
    ws.say('room:create', queue ? { queue: true } : {});
    return ws;
  };
  const roomOf = (ws) => getRoom(ws._roomId);
  /** 建立房間並讓另一人加入，比賽開始 */
  const match = (host = connect()) => {
    create(host);
    const guest = connect();
    guest.say('room:join', { roomId: lastMessage(host).roomId });
    return { host, guest, room: roomOf(host) };
  };
  /** 好球帶中央、不揮棒，打到結束 */
  const playOut = (room) => {
    while (room.state !== 'game_over') {
      room.pitcher.say(PITCH.type, PITCH);
      room.batter.say('pitch:no_swing');
    }
  };
  /** 時間一個心跳一個心跳地前進，還連著的用戶端每次回覆 */
  const advance = (ms) => {
    for (let passed = 0; passed < ms; passed += HEARTBEAT_MS) {
      mock.timers.tick(HEARTBEAT_MS);
      for (const ws of [...clients]) ws.say('heartbeat');
    }
  };

  return { game, logs, connect, create, match, playOut, advance, roomOf };
}

module.exports = { setupGame, HEARTBEAT_MS, PITCH };
