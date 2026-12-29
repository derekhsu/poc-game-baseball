// 觀戰：開關、進出、轉送，以及觀戰者不可影響比賽。
// 經由 gameServer 收送訊息，與真正的連線走同一條路（含錯誤處理與心跳），但不開連接埠。
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../gameServer');
const { readConfig } = require('../config');
const { getRoom, countSpectators } = require('../room');
const { lastMessage, messagesOfType } = require('./helpers/fakeWs');

const HEARTBEAT_MS = 1000;
const PITCH = { pitchType: 'slider', targetX: 0.2, targetY: 0, speed: 0.5 };
const COUNT = { strikes: 0, balls: 0, outs: 0 };
const LIVE_TYPES = ['pitch:incoming', 'hit:result', 'count:update', 'inning:switch', 'game:over'];

function setup(env = {}) {
  const logs = [];
  const game = createGameServer({ config: readConfig({ HEARTBEAT_MS: String(HEARTBEAT_MS), ...env }), log: (line) => logs.push(line) });
  const join = ({ isLoaded = true } = {}) => {
    const ws = {
      readyState: 1,
      sent: [],
      closed: 0,
      breakSend: false,
      send(raw) {
        if (ws.breakSend) throw new Error('送不出去');
        const msg = JSON.parse(raw);
        // 公開房間列表隨時會到，不參與順序的比對；由 roomList.test.js 測試
        if (msg.type !== 'room:list') ws.sent.push(msg);
      },
      close() { ws.closed += 1; ws.readyState = 2; },
      say: (type, payload = {}) => game.receive(ws, JSON.stringify({ type, ...payload })),
      types: () => ws.sent.map((msg) => msg.type).filter((type) => type !== 'heartbeat'),
      clear: () => { ws.sent.length = 0; },
    };
    game.accept(ws);
    if (isLoaded) ws.say('player:loaded');
    return ws;
  };

  // 房主建房並開放觀戰，還在等待對手
  const openRoom = () => {
    const host = join();
    host.say('room:create');
    const { roomId } = lastMessage(host);
    host.say('room:set_spectating', { enabled: true });
    return { host, room: getRoom(roomId), watchId: lastMessage(host).watchId };
  };
  const watch = (watchId) => {
    const ws = join();
    ws.say('room:spectate', { watchId });
    return ws;
  };
  // 開放觀戰、有 watchers 個觀戰者的比賽，並清掉已收到的訊息
  const startMatch = (watchers = 1) => {
    const opened = openRoom();
    const spectators = Array.from({ length: watchers }, () => watch(opened.watchId));
    const guest = join();
    guest.say('room:join', { roomId: opened.room.id });
    for (const ws of [opened.host, guest, ...spectators]) ws.clear();
    return { ...opened, guest, spectators };
  };
  return { game, join, openRoom, watch, startMatch, logs };
}

// 由目前的投手與打者打完一球（沒揮棒的好球）
function playStrike(room) {
  room.pitcher.say('pitch:throw', PITCH);
  room.batter.say('pitch:no_swing');
}

function assertStillPlaying({ host, guest, room }) {
  assert.equal(getRoom(room.id), room);
  for (const ws of [host, guest]) {
    assert.equal(ws.closed, 0);
    assert.equal(messagesOfType(ws, 'opponent:disconnected').length, 0);
  }
  const before = room.count.strikes;
  playStrike(room);
  assert.equal(room.count.strikes, before + 1);
}

let env;
beforeEach(() => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  env = setup();
});
afterEach(() => {
  env.game.close();
  mock.timers.reset();
});

describe('觀戰的開關', () => {
  it('預設關閉；房主開啟後得到觀戰代碼，與房間代碼無關', () => {
    const host = env.join();
    host.say('room:create');
    const { roomId } = lastMessage(host);
    assert.equal(messagesOfType(host, 'room:spectating').length, 0);
    host.say('room:set_spectating', { enabled: true });
    const { watchId, ...rest } = lastMessage(host);
    assert.deepEqual(rest, { type: 'room:spectating', enabled: true, watching: 0 });
    assert.ok(watchId.length >= 12);
    assert.notEqual(watchId, roomId);
  });

  it('重複開啟時代碼不變；關閉後舊代碼失效，再開啟換一組', () => {
    const { host, watchId } = env.openRoom();
    host.say('room:set_spectating', { enabled: true });
    assert.equal(lastMessage(host).watchId, watchId);

    const spectator = env.watch(watchId);
    host.say('room:set_spectating', { enabled: false });
    assert.deepEqual(lastMessage(host), { type: 'room:spectating', enabled: false, watching: 0 });
    assert.deepEqual(lastMessage(spectator), { type: 'spectate:ended', reason: 'closed' });
    assert.equal(countSpectators(), 0);

    host.say('room:set_spectating', { enabled: true });
    assert.notEqual(lastMessage(host).watchId, watchId);
    assert.equal(lastMessage(env.watch(watchId)).error, 'spectate_not_found');
  });

  it('只有房主能開關，而且只能在等待對手時；不是布林值就忽略', () => {
    const { host, guest, room, spectators, watchId } = env.startMatch();
    for (const ws of [host, guest, spectators[0], env.join()]) {
      ws.say('room:set_spectating', { enabled: false });
      assert.equal(room.watchId, watchId);
    }
    assert.equal(room.spectators.size, 1);

    const waiting = env.join();
    waiting.say('room:create');
    for (const enabled of [undefined, 1, 'true']) waiting.say('room:set_spectating', { enabled });
    assert.equal(lastMessage(waiting).type, 'room:created');
  });
});

describe('進場', () => {
  it('等待時進場，之後依序收到載入中、開始的快照；玩家得知人數', () => {
    const { host, room, watchId } = env.openRoom();
    const spectator = env.watch(watchId);
    const state = { type: 'spectate:state', half: 'top', count: COUNT, score: { host: 0, guest: 0 }, winner: null, names: { host: null, guest: null }, stance: 0 };
    assert.deepEqual(lastMessage(spectator), { ...state, state: 'waiting' });
    assert.equal(lastMessage(host).watching, 1);

    const guest = env.join({ isLoaded: false });
    guest.say('room:join', { roomId: room.id });
    assert.deepEqual(lastMessage(spectator), { ...state, state: 'loading' });
    assert.deepEqual(guest.types(), ['room:loading', 'room:spectating']);
    guest.say('player:loaded');
    assert.deepEqual(lastMessage(spectator), { ...state, state: 'pitcher_turn' });
    assert.deepEqual(guest.types().slice(2), ['game:ready', 'room:spectating']);
    assert.equal(spectator.types().includes('game:ready'), false);
  });

  it('比賽中進場得到目前的計數；換局、結束後進場也一樣', () => {
    const match = env.startMatch(0);
    playStrike(match.room);
    match.room.pitcher.say('pitch:throw', PITCH);
    const inFlight = lastMessage(env.watch(match.watchId));
    assert.equal(inFlight.state, 'ball_in_flight');
    assert.equal(inFlight.count.strikes, 1);
    assert.equal('pitchType' in inFlight, false);

    match.room.batter.say('pitch:no_swing');
    for (let i = 0; i < 7; i += 1) playStrike(match.room);
    assert.equal(lastMessage(env.watch(match.watchId)).half, 'bottom');
    for (let i = 0; i < 9; i += 1) playStrike(match.room);
    const over = lastMessage(env.watch(match.watchId));
    assert.equal(over.state, 'game_over');
    assert.equal(over.winner, 'draw');
  });

  it('代碼不存在、沒開放或不是字串時都是同一個錯誤，也不能用房間代碼', () => {
    const { room } = env.openRoom();
    const closed = env.join();
    closed.say('room:create');
    for (const watchId of [undefined, null, '', 'nope', 5, {}, room.id, lastMessage(closed).roomId]) {
      assert.deepEqual(lastMessage(env.watch(watchId)), { type: 'spectate:error', error: 'spectate_not_found' });
    }
  });

  it('重複送出只更新快照，不重複計算人數', () => {
    const { host, spectators: [spectator], room, watchId } = env.startMatch();
    playStrike(room);
    host.clear();
    spectator.say('room:spectate', { watchId });
    assert.equal(lastMessage(spectator).count.strikes, 1);
    assert.equal(room.spectators.size, 1);
    assert.deepEqual(host.types(), []);
  });

  it('玩家不能觀戰，自己的比賽不受影響', () => {
    const match = env.startMatch(0);
    for (const ws of [match.host, match.guest]) {
      ws.say('room:spectate', { watchId: match.watchId });
      assert.deepEqual(lastMessage(ws), { type: 'spectate:error', error: 'already_playing' });
    }
    assertStillPlaying(match);
  });

  it('每場與全站都有人數上限，額滿時不影響玩家；有人離開後可以再進場', () => {
    env.game.close();
    env = setup({ MAX_SPECTATORS_PER_ROOM: '2', MAX_SPECTATORS: '3' });
    const first = env.openRoom();
    const second = env.openRoom();
    const watching = [first, first, second].map(({ watchId }) => env.watch(watchId));
    const full = { type: 'spectate:error', error: 'spectate_full' };
    assert.deepEqual(lastMessage(env.watch(first.watchId)), full); // 這一場額滿
    assert.deepEqual(lastMessage(env.watch(second.watchId)), full); // 全站額滿
    // 已經在看的人不受額滿影響，仍可更新快照
    watching[0].say('room:spectate', { watchId: first.watchId });
    assert.equal(lastMessage(watching[0]).type, 'spectate:state');

    const player = env.join();
    player.say('room:create');
    assert.equal(lastMessage(player).type, 'room:created');

    env.game.leave(watching[0]);
    assert.equal(lastMessage(env.watch(second.watchId)).type, 'spectate:state');
  });
});

describe('轉送', () => {
  it('觀戰者收到的內容與玩家相同，打者先收到球路', () => {
    const { host, guest, room, spectators: [spectator] } = env.startMatch();
    const order = [];
    for (const [name, ws] of Object.entries({ host, guest, spectator })) {
      const { send } = ws;
      ws.send = (raw) => { order.push(name); send(raw); };
    }
    host.say('pitch:throw', PITCH);
    assert.deepEqual(order, ['guest', 'host', 'spectator']);
    assert.deepEqual(lastMessage(spectator), { type: 'pitch:incoming', ...PITCH, stance: 0 });

    guest.say('swing:attempt', { timing: 1, directionX: 0.2, directionY: 0, power: 0 });
    for (let i = 0; i < 18; i += 1) playStrike(room);
    const live = (ws) => ws.sent.filter((msg) => ['hit:result', 'count:update', 'inning:switch', 'game:over'].includes(msg.type));
    assert.equal(room.state, 'game_over');
    assert.deepEqual(live(spectator), live(host));
    assert.deepEqual(live(spectator), live(guest));
  });

  it('觀戰者拿不到房間代碼與打者的揮棒，非房主與觀戰者拿不到觀戰代碼', () => {
    const { host, guest, room, spectators: [spectator], watchId } = env.startMatch();
    host.say('pitch:throw', PITCH);
    guest.say('swing:attempt', { timing: 0.123, directionX: 0, directionY: 0, power: 0.777 });
    env.watch(watchId); // 人數改變，再通知一次玩家
    const late = env.watch(watchId);
    host.say('pitch:throw', PITCH);
    for (const ws of [spectator, late]) {
      const text = JSON.stringify(ws.sent);
      for (const secret of [room.id, watchId, room.matchId, '0.123', '0.777', 'watchId', 'roomId']) assert.equal(text.includes(secret), false, secret);
      for (const type of ws.types()) assert.ok([...LIVE_TYPES, 'spectate:state'].includes(type), type);
    }
    assert.equal(JSON.stringify(guest.sent).includes(watchId), false);
    assert.equal(lastMessage(guest).type, 'pitch:incoming');
    assert.deepEqual(messagesOfType(guest, 'room:spectating').at(-1), { type: 'room:spectating', enabled: true, watching: 3 });
  });

  it('沒有開放觀戰時，玩家收到的訊息與原本相同', () => {
    const [host, guest] = [env.join(), env.join()];
    host.say('room:create');
    guest.say('room:join', { roomId: lastMessage(host).roomId });
    playStrike(getRoom(host.sent.find((msg) => msg.roomId).roomId));
    assert.deepEqual(host.types(), ['room:created', 'game:ready', 'pitch:confirmed', 'hit:result', 'count:update']);
    assert.deepEqual(guest.types(), ['game:ready', 'pitch:incoming', 'hit:result', 'count:update']);
  });
});

describe('觀戰者不可影響比賽', () => {
  it('觀戰者送出的投打與開關都無效', () => {
    const { host, guest, room, spectators: [spectator] } = env.startMatch();
    spectator.say('pitch:throw', PITCH);
    assert.equal(room.state, 'pitcher_turn');
    host.say('pitch:throw', PITCH);
    spectator.say('swing:attempt', { timing: 1, directionX: 0.2, directionY: 0, power: 0 });
    spectator.say('pitch:no_swing');
    spectator.say('room:set_spectating', { enabled: false });
    assert.equal(room.state, 'ball_in_flight');
    assert.equal(messagesOfType(guest, 'hit:result').length, 0);
    assert.equal(room.spectators.size, 1);
  });

  it('觀戰者載入完模型不會讓還沒準備好的比賽開始', () => {
    const { room, watchId } = env.openRoom();
    env.join({ isLoaded: false }).say('room:join', { roomId: room.id });
    const spectator = env.join({ isLoaded: false });
    spectator.say('room:spectate', { watchId });
    spectator.say('player:loaded');
    assert.equal(room.state, 'loading');
  });

  const LEAVE = {
    離線: ({ game }, ws) => game.leave(ws),
    建立房間: (_, ws) => ws.say('room:create'),
    加入別的房間: ({ openRoom }, ws) => ws.say('room:join', { roomId: openRoom().room.id }),
    改看別場: ({ openRoom }, ws) => ws.say('room:spectate', { watchId: openRoom().watchId }),
    改看不存在的比賽: (_, ws) => ws.say('room:spectate', { watchId: 'nope' }),
  };
  for (const [name, leave] of Object.entries(LEAVE)) {
    it(`觀戰者${name}：從名單移除，比賽照常`, () => {
      const match = env.startMatch(2);
      const [spectator, other] = match.spectators;
      leave(env, spectator);
      assert.deepEqual([...match.room.spectators], [other]);
      assert.equal(messagesOfType(match.host, 'room:spectating').at(-1).watching, 1);
      spectator.clear();
      assertStillPlaying(match);
      assert.equal(spectator.types().some((type) => LIVE_TYPES.includes(type)), false);
      assert.equal(other.types().at(-1), 'count:update');
    });
  }

  it('想加入的房間不存在時，留在原本的觀戰', () => {
    const { room, spectators: [spectator] } = env.startMatch();
    spectator.say('room:join', { roomId: 'NOPE' });
    assert.equal(room.spectators.size, 1);
  });

  it('加入房間成為玩家後，不再是觀戰者', () => {
    const { room, watchId } = env.openRoom();
    const spectator = env.watch(watchId);
    spectator.say('room:join', { roomId: room.id });
    assert.equal(room.batter, spectator);
    assert.equal(room.spectators.size, 0);
    spectator.clear();
    room.pitcher.say('pitch:throw', PITCH);
    assert.deepEqual(spectator.types(), ['pitch:incoming']); // 只收到打者那一份
  });

  it('觀戰者送不出去時，玩家與其他觀戰者照常，心跳後移除', () => {
    const match = env.startMatch(3);
    const [broken, ...others] = match.spectators;
    broken.breakSend = true;
    assertStillPlaying(match);
    for (const ws of [match.guest, ...others]) {
      assert.deepEqual(ws.types().filter((type) => LIVE_TYPES.includes(type)), ['pitch:incoming', 'hit:result', 'count:update']);
    }
    assert.deepEqual(env.logs, []);
    const everyone = [match.host, match.guest, ...others];
    for (let i = 0; i < 3; i += 1) {
      mock.timers.tick(HEARTBEAT_MS);
      for (const ws of everyone) ws.say('heartbeat');
    }
    assert.equal(match.room.spectators.size, 2);
    assertStillPlaying(match);
  });
});

describe('玩家之間的隔離', () => {
  for (const [name, brokenRole, otherRole] of [['打者', 'guest', 'host'], ['投手', 'host', 'guest']]) {
    it(`${name}的連線送不出去時不會踢掉另一方；要求關閉該連線，關閉後才通知對手`, () => {
      const match = env.startMatch();
      const [broken, other] = [match[brokenRole], match[otherRole]];
      broken.breakSend = true;
      playStrike(match.room);
      assert.equal(match.room.count.strikes, 1);
      assert.equal(other.closed, 0);
      assert.equal(messagesOfType(other, 'opponent:disconnected').length, 0);
      assert.ok(broken.closed > 0);

      env.game.leave(broken); // 關閉事件
      assert.equal(lastMessage(other).type, 'opponent:disconnected');
      assert.deepEqual(lastMessage(match.spectators[0]), { type: 'spectate:ended', reason: 'player_left' });
    });
  }

  it('沒有關閉事件時由心跳收尾，對手不會一直等，其他連線的心跳也照常', () => {
    const { host, guest, room } = env.startMatch(0);
    guest.breakSend = true;
    guest.close = () => { throw new Error('關不掉'); }; // 仍是 OPEN，心跳也送不出去
    host.say('pitch:throw', PITCH);
    guest.close = () => {};
    for (let i = 0; i < 3; i += 1) {
      mock.timers.tick(HEARTBEAT_MS);
      host.say('heartbeat');
    }
    assert.equal(messagesOfType(host, 'opponent:disconnected').length, 1);
    assert.ok(messagesOfType(host, 'heartbeat').length >= 3);
    assert.equal(getRoom(room.id), undefined);
  });
});

describe('房間結束', () => {
  it('玩家中途離開或等待中房主離開：觀戰者得知中止', () => {
    const { guest, spectators, room } = env.startMatch(2);
    playStrike(room); // 第一球前 guest 離開房間會保留，見 keepRoom.test.js
    env.game.leave(guest);
    for (const ws of spectators) assert.deepEqual(ws.sent.at(-1), { type: 'spectate:ended', reason: 'player_left' });

    const { host, watchId } = env.openRoom();
    const spectator = env.watch(watchId);
    env.game.leave(host);
    assert.equal(lastMessage(spectator).reason, 'player_left');
    assert.equal(countSpectators(), 0);
  });

  it('打完後玩家離開：先收到 game:over，再得知結束；之後離線不影響任何人', () => {
    const { host, room, spectators: [spectator] } = env.startMatch();
    for (let i = 0; i < 18; i += 1) playStrike(room);
    host.say('room:create');
    assert.deepEqual(spectator.types().slice(-2), ['game:over', 'spectate:ended']);
    assert.equal(lastMessage(spectator).reason, 'finished');
    env.game.leave(spectator);
    assert.equal(lastMessage(host).type, 'room:created');
  });
});
