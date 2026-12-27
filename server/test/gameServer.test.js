// 組成後的遊戲伺服器：心跳計時器何時停止、揮棒紀錄失敗不影響比賽、重新建立時清掉舊房間。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../gameServer');
const { readConfig } = require('../config');
const { countRooms } = require('../room');
const { lastMessage, messagesOfType } = require('./helpers/fakeWs');

const HEARTBEAT_MS = 1000;

function setup(options = {}) {
  const logs = [];
  const game = createGameServer({
    config: readConfig({ HEARTBEAT_MS: String(HEARTBEAT_MS) }),
    log: (line) => logs.push(line),
    ...options,
  });
  const join = () => {
    const ws = {
      readyState: 1,
      sent: [],
      closed: null,
      send(raw) { ws.sent.push(JSON.parse(raw)); },
      close(...args) { ws.closed = args; ws.readyState = 2; },
      say: (msg) => game.receive(ws, JSON.stringify(msg)),
    };
    game.accept(ws);
    ws.say({ type: 'player:loaded' });
    return ws;
  };
  return { game, join, logs };
}

const beats = (ws) => messagesOfType(ws, 'heartbeat').length;

describe('gameServer', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('沒有人連線時停掉心跳計時器，有人再連上時重新開始', () => {
    const stop = mock.method(globalThis, 'clearInterval');
    const { game, join } = setup();
    const first = join();
    mock.timers.tick(HEARTBEAT_MS);
    assert.equal(beats(first), 2); // 接受時一次，間隔到了一次
    assert.equal(stop.mock.callCount(), 0);

    game.leave(first);
    mock.timers.tick(HEARTBEAT_MS);
    assert.equal(stop.mock.callCount(), 1);
    stop.mock.restore();

    const second = join();
    mock.timers.tick(HEARTBEAT_MS);
    assert.equal(beats(second), 2);
    game.close();
  });

  it('揮棒紀錄丟出例外時，比賽照常進行', () => {
    const { game, join, logs } = setup({ onSwing: () => { throw new Error('磁碟已滿'); } });
    const [host, guest] = [join(), join()];
    host.say({ type: 'room:create' });
    guest.say({ type: 'room:join', roomId: lastMessage(host).roomId });
    for (let i = 1; i <= 2; i += 1) {
      host.say({ type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 });
      guest.say({ type: 'pitch:no_swing' });
      assert.equal(lastMessage(host).strikes, i);
      assert.equal(lastMessage(guest).strikes, i);
    }
    assert.deepEqual(logs, ['揮棒紀錄失敗：磁碟已滿', '揮棒紀錄失敗：磁碟已滿']);
    assert.equal(host.closed, null);
    game.close();
  });

  it('重新建立時清掉之前留下的房間', () => {
    const { game, join } = setup();
    join().say({ type: 'room:create' });
    assert.equal(countRooms(), 1);
    game.close();
    setup();
    assert.equal(countRooms(), 0);
  });

  it('停止服務時通知所有連線，之後不再送心跳', () => {
    const { game, join } = setup();
    const ws = join();
    game.close();
    assert.deepEqual(ws.closed, [4004, 'server_shutdown']);
    ws.readyState = 1;
    mock.timers.tick(HEARTBEAT_MS * 5);
    assert.equal(beats(ws), 1);
  });
});
