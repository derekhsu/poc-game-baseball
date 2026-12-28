// playtest/protocol.mjs
// 協定檢查：不開網頁，直接對伺服器送訊息，包含改過的用戶端才送得出的內容。每項約 10 秒。
//   node playtest/protocol.mjs --part flow      觀戰進場時機、偽造訊息、不洩漏代碼
//   node playtest/protocol.mjs --part ends      觀戰結束的原因、奇怪的代碼、人數（含等心跳逾時約 30 秒）
//   node playtest/protocol.mjs --part limits    每場與全站的觀戰人數上限
// 本機的 Node.js 伺服器用 --ws ws://localhost:8080。limits 會占滿名額，只能對自己啟動的伺服器執行。

import { parseArgs } from 'node:util';
import { check, run, sleep } from './lib.mjs';

const { values: options } = parseArgs({
  options: {
    ws: { type: 'string', default: 'ws://localhost:8293/ws' },
    part: { type: 'string', default: 'flow' },
  },
});
const STRIKE = { type: 'pitch:throw', pitchType: 'fastball', targetX: 0, targetY: 0, speed: 0.5 };
const SWING = { type: 'swing:attempt', timing: 1, directionX: 0, directionY: 0, power: 1 };
const PLAYER_ONLY = ['game:ready', 'room:loading', 'opponent:disconnected', 'room:spectating', 'room:created', 'pitch:confirmed'];

const clients = [];
async function connect(name) {
  const socket = new WebSocket(options.ws);
  const client = {
    name,
    log: [],
    raw: '',
    muted: false, // 不回心跳
    send: (message) => socket.send(JSON.stringify(typeof message === 'string' ? { type: message } : message)),
    close: () => socket.close(),
    isOpen: () => socket.readyState === WebSocket.OPEN,
    all: (type) => client.log.filter((m) => m.type === type),
    last: (type) => client.all(type).at(-1),
    async wait(type, nth = 1, ms = 5000) {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        if (client.all(type).length >= nth) return client.all(type)[nth - 1];
        await sleep(10);
      }
      throw new Error(`${name} 沒收到第 ${nth} 個 ${type}；收到 ${client.log.map((m) => m.type).join(', ')}`);
    },
  };
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.type === 'heartbeat') {
      if (!client.muted) client.send('heartbeat');
      return;
    }
    client.raw += `${event.data}\n`;
    client.log.push(message);
  });
  await new Promise((done, fail) => {
    socket.addEventListener('open', done);
    socket.addEventListener('error', () => fail(new Error(`連不上 ${options.ws}`)));
  });
  clients.push(client);
  return client;
}

async function openRoom() {
  const host = await connect('房主');
  host.send('room:create');
  const { roomId } = await host.wait('room:created');
  host.send({ type: 'room:set_spectating', enabled: true });
  const { watchId } = await host.wait('room:spectating');
  return { host, roomId, watchId };
}

async function watch(watchId, name = '觀眾') {
  const watcher = await connect(name);
  watcher.send({ type: 'room:spectate', watchId });
  await sleep(150);
  return watcher;
}

async function startMatch({ host, roomId }) {
  const guest = await connect('對手');
  guest.send({ type: 'room:join', roomId });
  await guest.wait('room:loading');
  host.send('player:loaded');
  guest.send('player:loaded');
  await guest.wait('game:ready');
  return guest;
}

async function throwPitch(pitcher, batter, targetX = 0) {
  const results = pitcher.all('hit:result').length;
  const incoming = batter.all('pitch:incoming').length;
  pitcher.send({ ...STRIKE, targetX });
  await batter.wait('pitch:incoming', incoming + 1);
  batter.send('pitch:no_swing');
  await pitcher.wait('hit:result', results + 1);
  await sleep(60);
}

const stateOf = (watcher) => watcher.last('spectate:state');

async function testFlow() {
  const room = await openRoom();
  const { host, roomId, watchId } = room;
  const early = await watch(watchId, '觀眾－等待中');
  check(stateOf(early)?.state === 'waiting', '等待對手時進場');
  check(host.last('room:spectating').watching === 1, '房主看到 1 人');

  const guest = await connect('對手');
  guest.send({ type: 'room:join', roomId });
  await guest.wait('room:loading');
  const loading = await watch(watchId, '觀眾－載入中');
  check(stateOf(loading)?.state === 'loading', '載入中進場');
  early.send('player:loaded');
  loading.send('player:loaded');
  host.send('player:loaded');
  await sleep(200);
  check(!guest.last('game:ready'), '觀眾與一位玩家回報載入完成，還不會開賽');
  guest.send('player:loaded');
  await guest.wait('game:ready');
  await sleep(100);
  check(stateOf(early).state === 'pitcher_turn', '開賽後觀眾收到快照');
  const { watching, watchId: leaked } = guest.last('room:spectating');
  check(watching === 2 && leaked === undefined, '對手看得到人數，但拿不到觀戰代碼');

  // 偽造的訊息要在「換成玩家送就有效」的狀態下送，才測得到
  const total = () => clients.reduce((sum, client) => sum + client.log.length, 0);
  let before = total();
  early.send(STRIKE);
  await sleep(250);
  check(total() === before, '輪到投手時，觀眾送 pitch:throw 無效');
  host.send(STRIKE);
  await guest.wait('pitch:incoming');
  const flying = await watch(watchId, '觀眾－球飛行中');
  check(stateOf(flying)?.state === 'ball_in_flight' && !flying.last('pitch:incoming'), '球飛行中進場，只有快照');
  before = total();
  early.send(SWING);
  early.send('pitch:no_swing');
  await sleep(250);
  check(total() === before, '球飛行中，觀眾送揮棒與不揮棒都無效');
  guest.send(SWING);
  await host.wait('hit:result');
  await sleep(100);

  const holding = await watch(watchId, '觀眾－停留中');
  const { strikes, balls, outs, score } = host.last('count:update');
  const { count, score: shown } = stateOf(holding);
  check(!holding.last('hit:result'), '結果停留時進場，不補播上一球');
  check(
    JSON.stringify([count, shown]) === JSON.stringify([{ strikes, balls, outs }, score]),
    '快照的計數與比分等於最新的 count:update',
  );

  await throwPitch(host, guest, 1.5);
  for (let i = 0; i < 20 && !host.last('inning:switch'); i += 1) await throwPitch(host, guest);
  const bottom = await watch(watchId, '觀眾－下半局');
  check(stateOf(bottom).half === 'bottom', '下半局進場');
  for (const client of [early, guest, host]) client.send({ type: 'room:set_spectating', enabled: false });
  await sleep(250);
  check(!early.last('spectate:ended'), '開賽後，誰都不能關閉觀戰');

  for (let i = 0; i < 30 && !host.last('game:over'); i += 1) await throwPitch(guest, host);
  check(JSON.stringify(early.last('game:over')) === JSON.stringify(host.last('game:over')), '觀眾收到相同的勝負');
  const late = await watch(watchId, '觀眾－結束後');
  check(stateOf(late)?.state === 'game_over' && stateOf(late).winner === host.last('game:over').winner, '結束後進場');

  for (const client of clients.filter((c) => c !== host)) {
    check(!client.raw.includes(roomId) && !client.raw.includes(watchId), `${client.name} 收到的訊息沒有房間代碼或觀戰代碼`);
  }
  for (const client of clients.filter((c) => c.name.startsWith('觀眾'))) {
    check(!client.log.some((m) => PLAYER_ONLY.includes(m.type)), `${client.name} 沒有收到玩家專用的訊息`);
  }
  host.close();
  check((await early.wait('spectate:ended')).reason === 'finished', '打完後玩家離開，原因是 finished');
  await sleep(150);
  check((await watch(watchId)).last('spectate:error')?.error === 'spectate_not_found', '舊的觀戰連結失效');
}

async function testEnds() {
  const endedBecause = async (watcher, reason, label) =>
    check((await watcher.wait('spectate:ended')).reason === reason, `${label}，原因是 ${reason}`);

  let room = await openRoom();
  let watcher = await watch(room.watchId);
  room.host.send({ type: 'room:set_spectating', enabled: false });
  await endedBecause(watcher, 'closed', '房主關閉觀戰');
  check((await watch(room.watchId)).last('spectate:error')?.error === 'spectate_not_found', '關閉後舊連結失效');
  room.host.send({ type: 'room:set_spectating', enabled: true });
  await sleep(200);
  const { watchId } = room.host.last('room:spectating');
  check(watchId && watchId !== room.watchId, '再次開啟會換新的代碼');

  for (const leaver of ['房主', '對手']) {
    room = await openRoom();
    const guest = await startMatch(room);
    watcher = await watch(room.watchId);
    (leaver === '房主' ? room.host : guest).close();
    await endedBecause(watcher, 'player_left', `比賽中${leaver}離開`);
  }
  room = await openRoom();
  watcher = await watch(room.watchId);
  room.host.close();
  await endedBecause(watcher, 'player_left', '等待中房主離開');

  room = await openRoom();
  const watching = () => room.host.last('room:spectating').watching;
  room.host.send({ type: 'room:spectate', watchId: room.watchId });
  await sleep(200);
  check(room.host.last('spectate:error')?.error === 'already_playing', '玩家不能觀戰自己的房間');
  watcher = await watch(room.watchId);
  watcher.send({ type: 'room:spectate', watchId: room.watchId });
  await sleep(200);
  check(watching() === 1, '重複送出觀戰不會重複計數');
  watcher.send('room:create');
  await watcher.wait('room:created');
  await sleep(200);
  check(watching() === 0, '觀眾自己開房後，原本房間的人數扣掉');

  const odd = await connect('奇怪的代碼');
  const values = [null, 123, {}, [], '', room.roomId, 'x'.repeat(100)];
  for (const value of values) odd.send({ type: 'room:spectate', watchId: value });
  await sleep(300);
  check(odd.all('spectate:error').length === values.length && odd.isOpen(), '奇怪的觀戰代碼一律找不到，連線不中斷');

  watcher = await watch(room.watchId);
  watcher.muted = true;
  const start = Date.now();
  while (watching() !== 0 && Date.now() - start < 45000) await sleep(200);
  check(watching() === 0, `不回心跳的觀眾在 ${((Date.now() - start) / 1000).toFixed(1)} 秒後移除`);
}

async function testLimits() {
  const PER_ROOM = 10; // server/config.js 的預設值
  const TOTAL = 40;
  const rooms = [];
  for (let i = 0; i <= TOTAL / PER_ROOM; i += 1) rooms.push(await openRoom());
  const isFull = (watcher) => watcher.last('spectate:error')?.error === 'spectate_full';

  const first = [];
  for (let i = 0; i < PER_ROOM; i += 1) first.push(await watch(rooms[0].watchId));
  check(first.every(stateOf) && isFull(await watch(rooms[0].watchId)), `每場 ${PER_ROOM} 人，下一位額滿`);
  first[0].close();
  await sleep(300);
  check(stateOf(await watch(rooms[0].watchId)), '有人離開後可以再進場');
  for (const room of rooms.slice(1, -1)) for (let i = 0; i < PER_ROOM; i += 1) await watch(room.watchId);
  check(isFull(await watch(rooms.at(-1).watchId)), `全站 ${TOTAL} 人，下一位額滿`);
  check(await startMatch(rooms.at(-1)), '觀戰額滿時，玩家仍可開賽');
}

const PARTS = { flow: testFlow, ends: testEnds, limits: testLimits };
await run(
  async () => {
    if (!PARTS[options.part]) throw new Error(`--part 只能是 ${Object.keys(PARTS).join('、')}`);
    await PARTS[options.part]();
  },
  async () => {
    for (const client of clients) client.close();
    await sleep(300);
  },
);
